import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { db } from './db';
import { syncMobileRuns, type SyncEntry } from './mobile-sync';

const TAG = 'mobile-sync-test';
const emails = [`${TAG}-owner@easydel.invalid`, `${TAG}-stranger@easydel.invalid`];

let ownerId: string;
let strangerId: string;
let routeId: string;
let versionId: string;
let houseA: string;
let houseB: string;

async function clearRuns() {
  const runs = await db.routeRun.findMany({
    where: { driver: { email: { in: emails } } },
    select: { id: true },
  });
  const ids = runs.map((r) => r.id);
  await db.delivery.deleteMany({ where: { routeRunId: { in: ids } } });
  await db.routeRun.deleteMany({ where: { id: { in: ids } } });
}

async function cleanup() {
  await clearRuns();
  const mine = { createdBy: { email: { in: emails } } };
  await db.routeStop.deleteMany({ where: { routeVersion: { route: mine } } });
  await db.routeVersion.deleteMany({ where: { route: mine } });
  await db.route.deleteMany({ where: mine });
  await db.subscription.deleteMany({ where: { deliveryLocation: mine } });
  await db.deliveryLocation.deleteMany({ where: mine });
  await db.user.deleteMany({ where: { email: { in: emails } } });
}

beforeAll(async () => {
  await cleanup();
  const person = (email: string) =>
    db.user.create({
      data: { email, firstName: 'Sync', lastName: 'Test', role: 'DELIVERY_AGENT', emailVerified: true },
    });
  ownerId = (await person(emails[0])).id;
  strangerId = (await person(emails[1])).id;

  const house = async (name: string, items: [string, number][]) => {
    const location = await db.deliveryLocation.create({
      data: { name: `${TAG} ${name}`, address: '1 Test St', latitude: 13.6, longitude: 79.4, createdById: ownerId },
    });
    for (const [productType, quantity] of items) {
      await db.subscription.create({
        data: { deliveryLocationId: location.id, customerId: name, productType, quantity, frequency: 'DAILY' },
      });
    }
    return location.id;
  };
  houseA = await house('A', [['Large package', 3], ['Milk', 4]]);
  houseB = await house('B', [['Newspaper', 1]]);

  const route = await db.route.create({
    data: { name: `${TAG} beat`, status: 'ACTIVE', createdById: ownerId },
  });
  routeId = route.id;
  const version = await db.routeVersion.create({
    data: { routeId, versionNumber: 1, totalDistance: 100, estimatedDuration: 60 },
  });
  versionId = version.id;
  await db.routeStop.createMany({
    data: [houseA, houseB].map((deliveryLocationId, i) => ({
      routeVersionId: versionId,
      deliveryLocationId,
      sequence: i + 1,
    })),
  });
}, 60_000);

beforeEach(clearRuns);
afterAll(cleanup);

const minutesAgo = (n: number) => new Date(Date.now() - n * 60_000).toISOString();

function entry(runId: string | undefined, locationId: string, over: Partial<SyncEntry> = {}): SyncEntry {
  return {
    id: randomUUID(),
    runId,
    routeId,
    routeVersionId: versionId,
    locationId,
    status: 'DELIVERED',
    timestamp: minutesAgo(30),
    ...over,
  };
}

const deliveries = (runId: string) =>
  db.delivery.findMany({
    where: { routeRunId: runId },
    orderBy: { quantity: 'asc' },
    include: { subscription: true },
  });

describe('syncMobileRuns', () => {
  it('records every customer at the stop with the ordered quantity and the real time', async () => {
    const runId = randomUUID();
    const at = minutesAgo(45);
    const result = await syncMobileRuns(ownerId, [entry(runId, houseA, { timestamp: at })]);
    expect(result).toEqual({ synced: 1, rejected: [] });

    const rows = await deliveries(runId);
    expect(rows.map((d) => [d.subscription.productType, d.quantity])).toEqual([
      ['Large package', 3],
      ['Milk', 4],
    ]);
    expect(rows.every((d) => d.timestamp?.toISOString() === at)).toBe(true);
  });

  it('counts nothing as handed over for a skipped or failed stop', async () => {
    const runId = randomUUID();
    await syncMobileRuns(ownerId, [
      entry(runId, houseA, { status: 'SKIPPED', reason: 'Skipped on beat' }),
      entry(runId, houseB, { status: 'FAILED' }),
    ]);
    expect((await deliveries(runId)).map((d) => d.quantity)).toEqual([0, 0, 0]);
  });

  it('completes the round after the last stop and reopens it on undo', async () => {
    const runId = randomUUID();
    const status = async () => (await db.routeRun.findUnique({ where: { id: runId } }))?.status;
    await syncMobileRuns(ownerId, [entry(runId, houseA)]);
    expect(await status()).toBe('IN_PROGRESS');
    await syncMobileRuns(ownerId, [entry(runId, houseB)]);
    expect(await status()).toBe('COMPLETED');

    await syncMobileRuns(ownerId, [entry(runId, houseB, { status: 'PENDING' })]);
    expect(await status()).toBe('IN_PROGRESS');
    expect(await deliveries(runId)).toHaveLength(2);

    // Undoing everything leaves no empty round behind to block the website.
    await syncMobileRuns(ownerId, [entry(runId, houseA, { status: 'PENDING' })]);
    expect(await status()).toBeUndefined();
  });

  it('is safe to send twice', async () => {
    const runId = randomUUID();
    const batch = [entry(runId, houseA), entry(runId, houseB)];
    await syncMobileRuns(ownerId, batch);
    await syncMobileRuns(ownerId, batch);
    expect(await deliveries(runId)).toHaveLength(3);
    expect(await db.routeRun.count({ where: { driverId: ownerId } })).toBe(1);
  });

  it('ends a round early when the rider finishes it', async () => {
    const runId = randomUUID();
    await syncMobileRuns(
      ownerId,
      [entry(runId, houseA)],
      [{ runId, routeId, routeVersionId: versionId, timestamp: minutesAgo(1) }],
    );
    expect((await db.routeRun.findUnique({ where: { id: runId } }))?.status).toBe('COMPLETED');
  });

  it('refuses routes the rider cannot see, and rounds that are not theirs', async () => {
    const runId = randomUUID();
    const mine = entry(runId, houseA);
    const theirs = entry(randomUUID(), houseA);
    expect((await syncMobileRuns(strangerId, [theirs])).rejected).toEqual([
      { id: theirs.id, reason: 'no_access' },
    ]);
    await syncMobileRuns(ownerId, [mine]);
    await syncMobileRuns(
      strangerId,
      [],
      [{ runId, routeId, routeVersionId: versionId }],
    );
    expect((await db.routeRun.findUnique({ where: { id: runId } }))?.status).toBe('IN_PROGRESS');
  });

  it('says which stops no longer exist and still saves the rest', async () => {
    const runId = randomUUID();
    const gone = entry(runId, randomUUID());
    const result = await syncMobileRuns(ownerId, [gone, entry(runId, houseB)]);
    expect(result).toEqual({ synced: 1, rejected: [{ id: gone.id, reason: 'gone' }] });
  });

  it('still accepts app versions that send no round id', async () => {
    await syncMobileRuns(ownerId, [entry(undefined, houseA)]);
    await syncMobileRuns(ownerId, [entry(undefined, houseB)]);
    await syncMobileRuns(ownerId, [entry(undefined, houseB, { status: 'FAILED' })]);
    const runs = await db.routeRun.findMany({ where: { driverId: ownerId } });
    expect(runs.map((r) => r.status)).toEqual(['COMPLETED']);
    expect(await deliveries(runs[0].id)).toHaveLength(3);
  });

  it('does not mix a late outcome from an old app into a later round', async () => {
    const later = randomUUID();
    await syncMobileRuns(ownerId, [entry(later, houseA), entry(later, houseB)]);
    await syncMobileRuns(ownerId, [
      entry(undefined, houseA, { status: 'FAILED', timestamp: minutesAgo(180) }),
    ]);
    expect((await deliveries(later)).every((d) => d.status === 'DELIVERED')).toBe(true);
    expect(await db.routeRun.count({ where: { driverId: ownerId } })).toBe(2);
  });

  it('ignores a phone clock set in the future', async () => {
    const runId = randomUUID();
    await syncMobileRuns(ownerId, [
      entry(runId, houseB, { timestamp: new Date(Date.now() + 86_400_000).toISOString() }),
    ]);
    const [row] = await deliveries(runId);
    expect(row.timestamp!.getTime()).toBeLessThanOrEqual(Date.now());
  });
}, 60_000);
