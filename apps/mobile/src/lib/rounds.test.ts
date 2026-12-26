import { describe, expect, it } from 'vitest';
import {
  adoptGuest,
  beginSync,
  completeSync,
  currentRound,
  EMPTY_DELIVERY,
  expireRounds,
  finishRound,
  hasWorkToSync,
  markStop,
  mergeRoutes,
  withProgress,
} from './rounds';
import type { MobileRoute, MobileStop } from './types';

const stop = (n: number) =>
  ({ id: `s${n}`, locationId: `loc${n}`, sequence: n, items: [], nextVisitNote: null }) as unknown as MobileStop;
const route = (over: Partial<MobileRoute> = {}) =>
  ({ id: 'r1', name: 'Beat', versionId: 'v1', stops: [stop(1), stop(2)], ...over }) as MobileRoute;

const T0 = new Date('2026-12-26T05:30:00Z');
const later = (minutes: number) => new Date(T0.getTime() + minutes * 60_000);
const status = (s: typeof EMPTY_DELIVERY, n: number, now = T0) =>
  withProgress([route()], s, now)[0].stops[n - 1].deliveryStatus;

describe('recording outcomes', () => {
  it('queues each stop once under a single run id', () => {
    let s = markStop(EMPTY_DELIVERY, route(), stop(1), 'DELIVERED', {}, T0);
    s = markStop(s, route(), stop(2), 'SKIPPED', {}, later(5));
    s = markStop(s, route(), stop(2), 'DELIVERED', {}, later(6));
    expect(s.pending).toHaveLength(2);
    expect(new Set(s.pending.map((e) => e.runId)).size).toBe(1);
    expect(s.pending[1].status).toBe('DELIVERED');
    expect(s.pending[0].timestamp).toBe(T0.toISOString());
  });

  it('never queues the demo route', () => {
    const s = markStop(EMPTY_DELIVERY, route({ isDemo: true }), stop(1), 'DELIVERED', {}, T0);
    expect(s.pending).toEqual([]);
    expect(currentRound(s, 'r1', T0)?.outcomes.loc1.status).toBe('DELIVERED');
    expect(finishRound(s, 'r1', T0).finishes).toEqual([]);
  });
});

describe('undo', () => {
  it('cancels a delivery that was never sent', () => {
    let s = markStop(EMPTY_DELIVERY, route(), stop(1), 'DELIVERED', {}, T0);
    s = markStop(s, route(), stop(1), 'PENDING', {}, later(1));
    expect(s.pending).toEqual([]);
    expect(status(s, 1)).toBe('PENDING');
  });

  it('tells the server when the delivery had already synced', () => {
    let s = markStop(EMPTY_DELIVERY, route(), stop(1), 'DELIVERED', {}, T0);
    s = beginSync(s);
    s = completeSync(s, s, []);
    expect(s.pending).toEqual([]);
    expect(status(s, 1)).toBe('DELIVERED');
    s = markStop(s, route(), stop(1), 'PENDING', {}, later(1));
    expect(s.pending.map((e) => e.status)).toEqual(['PENDING']);
  });

  it('tells the server when the reply was lost, even after re-marking and undoing again', () => {
    let s = beginSync(markStop(EMPTY_DELIVERY, route(), stop(1), 'DELIVERED', {}, T0));
    s = markStop(s, route(), stop(1), 'PENDING', {}, later(1));
    s = markStop(s, route(), stop(1), 'FAILED', {}, later(2));
    s = markStop(s, route(), stop(1), 'PENDING', {}, later(3));
    expect(s.pending.map((e) => e.status)).toEqual(['PENDING']);
  });

  it('survives an undo made while the request is in flight', () => {
    const sent = beginSync(markStop(EMPTY_DELIVERY, route(), stop(1), 'DELIVERED', {}, T0));
    const undone = markStop(sent, route(), stop(1), 'PENDING', {}, later(1));
    const after = completeSync(undone, sent, []);
    expect(after.pending.map((e) => e.status)).toEqual(['PENDING']);
  });
});

describe('syncing', () => {
  it('keeps entries the rider has no access to, without retrying them forever', () => {
    let s = beginSync(markStop(EMPTY_DELIVERY, route(), stop(1), 'DELIVERED', {}, T0));
    s = finishRound(s, 'r1', later(1));
    s = completeSync(s, s, [{ id: s.pending[0].id, reason: 'no_access' }]);
    expect(s.pending).toHaveLength(1);
    expect(s.finishes).toHaveLength(1);
    expect(hasWorkToSync(s)).toBe(false);
  });

  it('drops entries for stops that no longer exist', () => {
    let s = beginSync(markStop(EMPTY_DELIVERY, route(), stop(1), 'DELIVERED', {}, T0));
    s = completeSync(s, s, [{ id: s.pending[0].id, reason: 'gone' }]);
    expect(s.pending).toEqual([]);
  });
});

describe('signing in after recording as a guest', () => {
  it('keeps both sets of deliveries and closes the round it replaces', () => {
    const account = markStop(EMPTY_DELIVERY, route(), stop(1), 'DELIVERED', {}, T0);
    const guest = markStop(EMPTY_DELIVERY, route(), stop(2), 'FAILED', {}, later(10));
    const s = adoptGuest(account, guest, later(11));
    expect(s.pending).toHaveLength(2);
    expect(s.finishes.map((f) => f.runId)).toEqual([account.pending[0].runId]);
    expect(currentRound(s, 'r1', later(11))?.runId).toBe(guest.pending[0].runId);
  });
});

describe('one round per day', () => {
  it('starts fresh the next morning and closes yesterday at its last stop', () => {
    let s = markStop(EMPTY_DELIVERY, route(), stop(1), 'DELIVERED', {}, T0);
    const first = s.pending[0].runId;
    const tomorrow = later(24 * 60);
    expect(status(s, 1, tomorrow)).toBe('PENDING');
    s = markStop(s, route(), stop(1), 'DELIVERED', {}, tomorrow);
    expect(s.pending).toHaveLength(2);
    expect(s.pending[1].runId).not.toBe(first);
    expect(s.finishes).toEqual([
      { runId: first, routeId: 'r1', routeVersionId: 'v1', timestamp: T0.toISOString() },
    ]);
    expect(expireRounds(s, tomorrow)).toEqual(s);
  });

  it('allows a second round the same day after finishing', () => {
    let s = markStop(EMPTY_DELIVERY, route(), stop(1), 'DELIVERED', {}, T0);
    s = finishRound(s, 'r1', later(30));
    expect(status(s, 1, later(31))).toBe('PENDING');
    s = markStop(s, route(), stop(1), 'DELIVERED', {}, later(60));
    expect(new Set(s.pending.map((e) => e.runId)).size).toBe(2);
  });
});

describe('refreshing routes mid-round', () => {
  const edited = route({ versionId: 'v2', stops: [stop(2)] });

  it('keeps the stops the rider set off with', () => {
    const s = markStop(EMPTY_DELIVERY, route(), stop(1), 'DELIVERED', {}, T0);
    expect(mergeRoutes([route()], [edited], s, later(5))[0].versionId).toBe('v1');
    expect(mergeRoutes([route()], [], s, later(5))).toHaveLength(1);
  });

  it('takes the new version when no round is open', () => {
    const s = markStop(EMPTY_DELIVERY, route(), stop(1), 'DELIVERED', {}, T0);
    expect(mergeRoutes([route()], [edited], EMPTY_DELIVERY, T0)[0].versionId).toBe('v2');
    expect(mergeRoutes([route()], [edited], finishRound(s, 'r1', T0), T0)[0].versionId).toBe('v2');
  });
});
