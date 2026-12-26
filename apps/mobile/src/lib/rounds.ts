import type { DeliveryStatus, MobileRoute, MobileStop, PendingFinish, PendingSyncEntry } from './types';

/*
 * The state of a rider's rounds and the queue of outcomes waiting to be sent.
 *
 * Plain functions over plain data, so the rules that decide whether a delivery
 * is lost, duplicated or undone can be tested without a phone.
 */

export type StopOutcome = {
  status: Exclude<DeliveryStatus, 'PENDING'>;
  at: string;
  nextVisitNote?: string;
};

export type Round = {
  /** Also the id of the run on the server, so sending it twice is harmless. */
  runId: string;
  routeId: string;
  versionId: string | null;
  startedAt: string;
  finishedAt: string | null;
  isDemo: boolean;
  /** Keyed by location id. */
  outcomes: Record<string, StopOutcome>;
};

export type DeliveryState = {
  /** Latest round per route id. */
  rounds: Record<string, Round>;
  pending: PendingSyncEntry[];
  finishes: PendingFinish[];
};

export const EMPTY_DELIVERY: DeliveryState = { rounds: {}, pending: [], finishes: [] };

/** A round left open this long belongs to an earlier day. */
const ROUND_LIFETIME_MS = 18 * 60 * 60 * 1000;

export function newId(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = Math.floor(Math.random() * 16);
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

function isOpen(round: Round, now: Date): boolean {
  return (
    round.finishedAt === null && now.getTime() - Date.parse(round.startedAt) < ROUND_LIFETIME_MS
  );
}

export function currentRound(state: DeliveryState, routeId: string, now = new Date()): Round | null {
  const round = state.rounds[routeId];
  return round && isOpen(round, now) ? round : null;
}

/** Ends a round. The server is told too, or it would stay open there. */
export function finishRound(state: DeliveryState, routeId: string, now = new Date()): DeliveryState {
  const round = state.rounds[routeId];
  if (!round || round.finishedAt) return state;

  const times = Object.values(round.outcomes).map((o) => o.at);
  // A round forgotten since yesterday ended at its last stop, not today.
  const finishedAt = isOpen(round, now)
    ? now.toISOString()
    : (times.sort().at(-1) ?? round.startedAt);

  const tellServer = !round.isDemo && round.versionId !== null && times.length > 0;
  return {
    ...state,
    rounds: { ...state.rounds, [routeId]: { ...round, finishedAt } },
    finishes: tellServer
      ? [
          ...state.finishes,
          {
            runId: round.runId,
            routeId,
            routeVersionId: round.versionId as string,
            timestamp: finishedAt,
          },
        ]
      : state.finishes,
  };
}

/** Closes every round left open from an earlier day. */
export function expireRounds(state: DeliveryState, now = new Date()): DeliveryState {
  return Object.values(state.rounds)
    .filter((round) => round.finishedAt === null && !isOpen(round, now))
    .reduce((next, round) => finishRound(next, round.routeId, now), state);
}

/** Records an outcome at a stop, or removes it when `status` is PENDING. */
export function markStop(
  before: DeliveryState,
  route: MobileRoute,
  stop: MobileStop,
  status: DeliveryStatus,
  extra: { notes?: string; nextVisitNote?: string; reason?: string } = {},
  now = new Date(),
): DeliveryState {
  const state = expireRounds(before, now);
  const existing = currentRound(state, route.id, now);
  if (!existing && status === 'PENDING') return state;

  const at = now.toISOString();
  const round: Round = existing ?? {
    runId: newId(),
    routeId: route.id,
    versionId: route.versionId,
    startedAt: at,
    finishedAt: null,
    isDemo: Boolean(route.isDemo),
    outcomes: {},
  };

  const outcomes = { ...round.outcomes };
  const previous = outcomes[stop.locationId];
  if (status === 'PENDING') delete outcomes[stop.locationId];
  else outcomes[stop.locationId] = { status, at, nextVisitNote: extra.nextVisitNote };

  const next = { ...state, rounds: { ...state.rounds, [route.id]: { ...round, outcomes } } };
  if (round.isDemo || round.versionId === null) return next;

  const isSameStop = (e: PendingSyncEntry) =>
    e.runId === round.runId && e.locationId === stop.locationId;
  const queued = state.pending.find(isSameStop);
  const others = state.pending.filter((e) => !isSameStop(e));

  // Nothing queued but an outcome on screen means it was already delivered to
  // the server. An entry that was attempted may have arrived without us hearing.
  const onServer = queued ? queued.onServer || queued.attempted : previous !== undefined;
  if (status === 'PENDING' && !onServer) return { ...next, pending: others };

  return {
    ...next,
    pending: [
      ...others,
      {
        id: newId(),
        runId: round.runId,
        routeId: route.id,
        routeVersionId: round.versionId,
        locationId: stop.locationId,
        status,
        notes: extra.notes,
        nextVisitNote: extra.nextVisitNote,
        reason: extra.reason,
        timestamp: at,
        onServer,
        attempted: false,
        blocked: false,
      },
    ],
  };
}

/** Brings what a guest recorded into the account they have just signed in to. */
export function adoptGuest(
  account: DeliveryState,
  guest: DeliveryState,
  now = new Date(),
): DeliveryState {
  // A route can have one round on screen; the guest's is the one in their hands.
  const base = Object.keys(guest.rounds).reduce(
    (state, routeId) => finishRound(state, routeId, now),
    account,
  );
  return {
    rounds: { ...base.rounds, ...guest.rounds },
    pending: [...base.pending, ...guest.pending],
    finishes: [...base.finishes, ...guest.finishes],
  };
}

/** Retries refused entries, once the rider has saved the route they belong to. */
export function unblock(state: DeliveryState): DeliveryState {
  return { ...state, pending: state.pending.map((e) => ({ ...e, blocked: false })) };
}

/** Marks the queue as sent, before sending: a lost reply may still have landed. */
export function beginSync(state: DeliveryState): DeliveryState {
  return { ...state, pending: state.pending.map((e) => ({ ...e, attempted: true })) };
}

/**
 * Clears what the server accepted. Anything changed while the request was in
 * flight has a new id, so it stays queued.
 */
export function completeSync(
  state: DeliveryState,
  sent: Pick<DeliveryState, 'pending' | 'finishes'>,
  rejected: { id: string | null; reason: string }[],
): DeliveryState {
  const keep = new Set(rejected.filter((r) => r.reason === 'no_access').map((r) => r.id));
  const done = new Set(sent.pending.filter((e) => !keep.has(e.id)).map((e) => e.id));
  const pending = state.pending
    .filter((e) => !done.has(e.id))
    .map((e) => (keep.has(e.id) ? { ...e, blocked: true } : e));

  const waiting = new Set(pending.map((e) => e.runId));
  const finishesSent = new Set(sent.finishes.map((f) => f.runId));
  return {
    ...state,
    pending,
    finishes: state.finishes.filter((f) => !finishesSent.has(f.runId) || waiting.has(f.runId)),
  };
}

/** True when there is something worth sending without the rider asking. */
export function hasWorkToSync(state: DeliveryState): boolean {
  const blockedRuns = new Set(state.pending.filter((e) => e.blocked).map((e) => e.runId));
  return (
    state.pending.some((e) => !e.blocked) || state.finishes.some((f) => !blockedRuns.has(f.runId))
  );
}

/**
 * Takes fresh routes from the server without disturbing a round under way: if
 * the route was edited or removed meanwhile, the rider keeps the stops they
 * set off with until the round ends.
 */
export function mergeRoutes(
  previous: MobileRoute[],
  incoming: MobileRoute[],
  state: DeliveryState,
  now = new Date(),
): MobileRoute[] {
  const heldBack = previous.filter((route) => {
    const round = currentRound(state, route.id, now);
    if (!round || round.isDemo || Object.keys(round.outcomes).length === 0) return false;
    const fresh = incoming.find((r) => r.id === route.id);
    return round.versionId === route.versionId && fresh?.versionId !== round.versionId;
  });
  const held = new Map(heldBack.map((r) => [r.id, r]));
  return [
    ...incoming.map((r) => held.get(r.id) ?? r),
    ...heldBack.filter((r) => !incoming.some((i) => i.id === r.id)),
  ];
}

/** Routes as the screens show them, with today's outcomes on each stop. */
export function withProgress(
  routes: MobileRoute[],
  state: DeliveryState,
  now = new Date(),
): MobileRoute[] {
  return routes.map((route) => {
    const round = currentRound(state, route.id, now);
    return {
      ...route,
      stops: route.stops.map((stop) => {
        const outcome = round?.outcomes[stop.locationId];
        return {
          ...stop,
          deliveryStatus: outcome?.status ?? 'PENDING',
          nextVisitNote: outcome?.nextVisitNote ?? stop.nextVisitNote,
        };
      }),
    };
  });
}
