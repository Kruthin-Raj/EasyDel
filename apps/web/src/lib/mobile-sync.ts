import type { DeliveryStatus, RouteRun } from '@prisma/client';
import { db } from './db';
import { canAccessRoute } from './route-sharing';

/**
 * Applies delivery outcomes queued by the mobile app.
 *
 * Every step can be repeated safely. The app keeps its queue until it hears
 * back, so a reply lost in a dead zone means the same entries arrive twice.
 */

export type SyncEntry = {
  id?: string;
  /** Round id made up by the app. App versions before 1.1 do not send one. */
  runId?: string;
  routeId: string;
  routeVersionId: string;
  locationId: string;
  subscriptionId?: string;
  /** PENDING means "undo": remove whatever was recorded at this stop. */
  status: 'DELIVERED' | 'FAILED' | 'SKIPPED' | 'PENDING';
  notes?: string;
  nextVisitNote?: string;
  reason?: string;
  recordedDistance?: number | null;
  timestamp?: string;
};

export type SyncFinish = {
  runId: string;
  routeId: string;
  routeVersionId: string;
  timestamp?: string;
};

/**
 * no_access: the rider has not saved the route, so the app should keep the
 * entry. gone: the route or stop no longer exists, so retrying is pointless.
 */
export type SyncRejection = { id: string | null; reason: 'no_access' | 'gone' };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HOUR = 60 * 60 * 1000;
/** How long an open round stays "today's round" for apps that send no run id. */
const LEGACY_OPEN_MS = 18 * HOUR;
/** Grace for the same apps correcting a stop just after the round completed. */
const LEGACY_REOPEN_MS = HOUR / 2;
const MAX_AGE_MS = 60 * 24 * HOUR;

function clip(value: unknown, max: number): string | null {
  return typeof value === 'string' ? value.trim().slice(0, max) || null : null;
}

/** The phone's own time, unless its clock is clearly wrong. */
function happenedAt(raw: unknown): Date {
  const now = Date.now();
  const at = typeof raw === 'string' ? Date.parse(raw) : NaN;
  return Number.isFinite(at) && at <= now && at > now - MAX_AGE_MS ? new Date(at) : new Date(now);
}

async function loadVersion(routeId: string, versionId: string) {
  return db.routeVersion.findFirst({
    where: { id: versionId, routeId },
    select: {
      id: true,
      stops: {
        select: {
          deliveryLocationId: true,
          deliveryLocation: {
            select: {
              createdById: true,
              subscriptions: {
                where: { status: 'ACTIVE' },
                select: { id: true, quantity: true },
              },
            },
          },
        },
      },
    },
  });
}

async function findRun(
  userId: string,
  versionId: string,
  runId: string | null,
  /** When the outcome happened on the phone, which may be hours before it arrives. */
  at: Date,
): Promise<RouteRun | null | 'conflict'> {
  if (runId) {
    const run = await db.routeRun.findUnique({ where: { id: runId } });
    if (!run) return null;
    return run.driverId === userId && run.routeVersionId === versionId ? run : 'conflict';
  }
  const mine = { driverId: userId, routeVersionId: versionId };
  const open = await db.routeRun.findFirst({
    where: {
      ...mine,
      status: 'IN_PROGRESS',
      startedAt: { gt: new Date(at.getTime() - LEGACY_OPEN_MS), lte: at },
    },
    orderBy: { startedAt: 'desc' },
  });
  if (open) return open;
  return db.routeRun.findFirst({
    where: {
      ...mine,
      status: 'COMPLETED',
      // Never a round that began after this outcome: that is a different one.
      startedAt: { lte: at },
      endedAt: { gt: new Date(at.getTime() - LEGACY_REOPEN_MS) },
    },
    orderBy: { endedAt: 'desc' },
  });
}

async function createRun(userId: string, versionId: string, runId: string | null, startedAt: Date) {
  try {
    return await db.routeRun.create({
      data: {
        ...(runId ? { id: runId } : {}),
        routeVersionId: versionId,
        driverId: userId,
        status: 'IN_PROGRESS',
        startedAt,
      },
    });
  } catch (error) {
    // A retry that overlapped the first request created it a moment ago.
    const existing = await findRun(userId, versionId, runId, startedAt);
    if (existing && existing !== 'conflict') return existing;
    throw error;
  }
}

/** Closes a run once every deliverable stop has an outcome; reopens on undo. */
async function settleRun(
  run: RouteRun,
  version: NonNullable<Awaited<ReturnType<typeof loadVersion>>>,
) {
  const recorded = await db.delivery.findMany({
    where: { routeRunId: run.id },
    select: { timestamp: true, subscription: { select: { deliveryLocationId: true } } },
  });

  if (recorded.length === 0) {
    // Everything was undone. An empty open round would block the web console,
    // which allows one round at a time.
    const issues = await db.issue.count({ where: { routeRunId: run.id } });
    if (issues === 0) await db.routeRun.deleteMany({ where: { id: run.id } });
    return;
  }

  const covered = new Set(recorded.map((d) => d.subscription.deliveryLocationId));
  const complete = version.stops.every(
    (stop) =>
      covered.has(stop.deliveryLocationId) || stop.deliveryLocation.subscriptions.length === 0,
  );
  if (complete && run.status === 'IN_PROGRESS') {
    const last = Math.max(...recorded.map((d) => d.timestamp?.getTime() ?? 0));
    await db.routeRun.update({
      where: { id: run.id },
      data: { status: 'COMPLETED', endedAt: last > 0 ? new Date(last) : new Date() },
    });
  } else if (!complete && run.status === 'COMPLETED') {
    await db.routeRun.update({
      where: { id: run.id },
      data: { status: 'IN_PROGRESS', endedAt: null },
    });
  }
}

export async function syncMobileRuns(
  userId: string,
  entries: SyncEntry[],
  finished: SyncFinish[] = [],
): Promise<{ synced: number; rejected: SyncRejection[] }> {
  const rejected: SyncRejection[] = [];
  let synced = 0;

  const groups = new Map<string, { runId: string | null; entries: SyncEntry[] }>();
  for (const entry of entries) {
    if (!entry?.routeVersionId || !entry.routeId || !entry.locationId) {
      rejected.push({ id: entry?.id ?? null, reason: 'gone' });
      continue;
    }
    const runId = entry.runId && UUID.test(entry.runId) ? entry.runId.toLowerCase() : null;
    const key = `${entry.routeId}|${entry.routeVersionId}|${runId ?? ''}`;
    const group = groups.get(key) ?? { runId, entries: [] };
    group.entries.push(entry);
    groups.set(key, group);
  }

  for (const { runId, entries: group } of groups.values()) {
    const { routeId, routeVersionId } = group[0];
    const rejectGroup = (reason: SyncRejection['reason']) =>
      group.forEach((entry) => rejected.push({ id: entry.id ?? null, reason }));

    const version = await loadVersion(routeId, routeVersionId);
    if (!version) {
      rejectGroup('gone');
      continue;
    }
    if (!(await canAccessRoute(userId, routeId))) {
      rejectGroup('no_access');
      continue;
    }

    const found = await findRun(userId, routeVersionId, runId, happenedAt(group[0].timestamp));
    if (found === 'conflict') {
      rejectGroup('gone');
      continue;
    }
    let run = found;

    for (const entry of group) {
      const stop = version.stops.find((s) => s.deliveryLocationId === entry.locationId);
      if (!stop) {
        rejected.push({ id: entry.id ?? null, reason: 'gone' });
        continue;
      }

      const atStop = { subscription: { deliveryLocationId: entry.locationId } };

      if (entry.status === 'PENDING') {
        if (run) await db.delivery.deleteMany({ where: { routeRunId: run.id, ...atStop } });
        synced++;
        continue;
      }

      const { subscriptions, createdById } = stop.deliveryLocation;
      if (subscriptions.length === 0) {
        rejected.push({ id: entry.id ?? null, reason: 'gone' });
        continue;
      }

      const at = happenedAt(entry.timestamp);
      run ??= await createRun(userId, routeVersionId, runId, at);
      const routeRunId = run.id;

      const status: DeliveryStatus =
        entry.status === 'FAILED' || entry.status === 'SKIPPED' ? entry.status : 'DELIVERED';
      const nextVisitNote = clip(entry.nextVisitNote, 1000);
      const outcome = {
        status,
        // On someone else's route the note cannot go on their location, so it
        // stays with this rider's delivery, which is where the web reads it.
        notes: clip(entry.notes, 1000) ?? nextVisitNote,
        reason: clip(entry.reason, 200),
        recordedDistance: Number.isFinite(entry.recordedDistance) ? entry.recordedDistance : null,
        timestamp: at,
      };

      // One row per customer at the stop, matching the web console.
      const existing = await db.delivery.findMany({
        where: { routeRunId, ...atStop },
        select: { id: true, subscriptionId: true },
      });
      await db.$transaction(
        subscriptions.map((sub) => {
          // A skipped or failed stop moved nothing, whatever was ordered.
          const data = { ...outcome, quantity: status === 'DELIVERED' ? sub.quantity : 0 };
          const row = existing.find((d) => d.subscriptionId === sub.id);
          return row
            ? db.delivery.update({ where: { id: row.id }, data })
            : db.delivery.create({
                data: { ...data, routeVersionId, routeRunId, subscriptionId: sub.id },
              });
        }),
      );

      if (nextVisitNote && createdById === userId) {
        await db.deliveryLocation.updateMany({
          where: { id: entry.locationId, createdById: userId },
          data: { nextVisitNote },
        });
      }
      synced++;
    }

    if (run) await settleRun(run, version);
  }

  for (const item of finished) {
    if (!item?.runId || !UUID.test(item.runId)) continue;
    await db.routeRun.updateMany({
      where: { id: item.runId.toLowerCase(), driverId: userId, status: 'IN_PROGRESS' },
      data: { status: 'COMPLETED', endedAt: happenedAt(item.timestamp) },
    });
  }

  return { synced, rejected };
}
