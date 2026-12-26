import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AppState, Platform } from 'react-native';
import { Q } from '@nozbe/watermelondb';
import { getDatabase } from '../database';
import Route from '../database/models/Route';
import Location from '../database/models/Location';
import RouteStop from '../database/models/RouteStop';
import * as api from '../lib/api';
import {
  adoptGuest,
  beginSync,
  completeSync,
  EMPTY_DELIVERY,
  expireRounds,
  finishRound as finishRoundIn,
  hasWorkToSync,
  markStop,
  mergeRoutes,
  unblock,
  withProgress,
  type DeliveryState,
} from '../lib/rounds';
import { loadJson, loadToken, saveJson, saveToken } from '../lib/storage';
import type {
  DashboardStats,
  DeliveryStatus,
  IssueSummary,
  MobileLocation,
  MobileLocationPreview,
  MobileRoute,
  MobileUser,
  PendingSyncEntry,
  RecentDeliverySummary,
  RecordedRoundSummary,
  RunSummary,
  UserPreferences,
} from '../lib/types';

const DEFAULT_API_URL =
  process.env.EXPO_PUBLIC_API_URL ||
  (Platform.OS === 'android' ? 'http://10.0.2.2:3000' : 'http://localhost:3000');

const DEFAULT_PREFS: UserPreferences = {
  geofenceMetres: 150,
  checkpointTypes: ['Large package', 'Small package', 'Fruit box', 'Newspaper', 'Milk', 'Food package'],
  defaultStartName: 'Depot',
  defaultStartLat: 13.6288,
  defaultStartLng: 79.4192,
  memorizeQuizDefault: false,
  memorizeAutoAdvance: true,
  showBagReminder: true,
  distanceUnit: 'metric',
};

export const DEMO_ROUTE: MobileRoute = {
  id: 'demo-morning-beat',
  name: 'Morning Paper Beat (Sample)',
  shareCode: 'DEMO2026',
  isOwner: false,
  isDemo: true,
  creatorName: 'EasyDel Demo',
  versionId: 'demo-v1',
  totalDistance: 2450,
  estimatedDuration: 680,
  startPoint: { name: 'Depot', latitude: 13.6279, longitude: 79.4184 },
  endPoint: { name: 'Depot', latitude: 13.6279, longitude: 79.4184 },
  routeGeometry: [
    [79.4184, 13.6279],
    [79.4188, 13.6285],
    [79.4192, 13.6288],
    [79.4204, 13.6296],
    [79.4211, 13.6305],
    [79.4218, 13.6311],
    [79.4227, 13.6324],
    [79.4234, 13.6335],
    [79.4241, 13.6342],
  ],
  stops: [
    {
      id: 'demo-stop-1',
      routeVersionId: 'demo-v1',
      locationId: 'demo-loc-1',
      locationShareCode: 'DMHOUSE1',
      sequence: 1,
      name: 'Green Residency Gate A',
      address: '12 Tilak Rd, Block A',
      latitude: 13.6288,
      longitude: 79.4192,
      floor: 'Ground',
      unit: 'Lobby',
      notes: 'Tuck inside blue mailbox on the left wall.',
      nextVisitNote: 'Ask guard for weekend extra copy.',
      entranceInstructions: 'Side wicket gate stays unlocked before 06:30.',
      securityInstructions: 'Ring bell once and wave to camera.',
      photoUrl: null,
      totalItems: 3,
      items: [
        {
          subscriptionId: 'demo-sub-1',
          customer: 'A. Sharma',
          productType: 'Morning Times',
          quantity: 2,
          specialInstructions: 'Plastic wrap on rainy days',
        },
        {
          subscriptionId: 'demo-sub-2',
          customer: 'Watchman Desk',
          productType: 'Milk 500ml',
          quantity: 1,
          specialInstructions: null,
        },
      ],
      deliveryStatus: 'PENDING',
    },
    {
      id: 'demo-stop-2',
      routeVersionId: 'demo-v1',
      locationId: 'demo-loc-2',
      locationShareCode: 'DMHOUSE2',
      sequence: 2,
      name: 'Lotus Corner Shop',
      address: '44 Market Cross St',
      latitude: 13.6311,
      longitude: 79.4218,
      floor: null,
      unit: 'Shutter #2',
      notes: 'Slide bundle under rolling shutter.',
      nextVisitNote: null,
      entranceInstructions: 'Step over brass rail beside flower stand.',
      securityInstructions: null,
      photoUrl: null,
      totalItems: 5,
      items: [
        {
          subscriptionId: 'demo-sub-3',
          customer: 'R. Patel',
          productType: 'Newspaper bundle',
          quantity: 5,
          specialInstructions: null,
        },
      ],
      deliveryStatus: 'PENDING',
    },
    {
      id: 'demo-stop-3',
      routeVersionId: 'demo-v1',
      locationId: 'demo-loc-3',
      locationShareCode: 'DMHOUSE3',
      sequence: 3,
      name: 'Sunview Apartments',
      address: '88 Park Avenue',
      latitude: 13.6342,
      longitude: 79.4241,
      floor: '2',
      unit: '204',
      notes: 'Hang cloth bag on door handle.',
      nextVisitNote: 'Customer back from trip today.',
      entranceInstructions: 'Code 4820# on keypad.',
      securityInstructions: null,
      photoUrl: null,
      totalItems: 2,
      items: [
        {
          subscriptionId: 'demo-sub-4',
          customer: 'M. Rao',
          productType: 'Fruit box',
          quantity: 2,
          specialInstructions: 'Keep upright',
        },
      ],
      deliveryStatus: 'PENDING',
    },
  ],
};

const EMPTY_STATS: DashboardStats = {
  myRoutesCount: 0,
  locationsCount: 0,
  deliveredCount: 0,
  savedSharedCount: 0,
  trainingRoundsCount: 0,
  openIssuesCount: 0,
};

type MasteryMap = Record<string, 'got_it' | 'review'>;

type SavedSession = { user: MobileUser | null; isGuest: boolean; apiUrl: string | null };

type SavedWorkspace = {
  routes: MobileRoute[];
  locations: MobileLocation[];
  dashboardStats: DashboardStats;
  recentDeliveries: RecentDeliverySummary[];
  recordedRounds: RecordedRoundSummary[];
  runs: RunSummary[];
  issues: IssueSummary[];
  preferences: UserPreferences;
  activeRouteId: string;
  lastSyncedAt: string | null;
  masteryMap: MasteryMap;
};

/*
 * Saved data is kept apart per account. Two riders can share a phone, and one
 * must never send the other's deliveries under their own name.
 */
const GUEST = 'guest';
const SESSION_KEY = 'easydel.session';
const deliveryKey = (owner: string) => `easydel.delivery.${owner}`;
const workspaceKey = (owner: string) => `easydel.workspace.${owner}`;

/** Long enough to undo a mis-tap before it is sent. */
const AUTO_SYNC_DELAY_MS = 5_000;
const AUTO_SYNC_RETRY_MS = 60_000;

export type AppContextValue = {
  /** False until saved data has been read back from the phone. */
  hydrated: boolean;
  apiUrl: string;
  setApiUrl: (url: string) => void;
  user: MobileUser | null;
  token: string | null;
  isGuest: boolean;
  showAuthModal: boolean;
  authPromptReason: string | null;
  routes: MobileRoute[];
  locations: MobileLocation[];
  dashboardStats: DashboardStats;
  recentDeliveries: RecentDeliverySummary[];
  recordedRounds: RecordedRoundSummary[];
  runs: RunSummary[];
  issues: IssueSummary[];
  preferences: UserPreferences;
  activeRoute: MobileRoute;
  activeRouteId: string;
  setActiveRouteId: (id: string) => void;
  previewRoute: MobileRoute | null;
  previewLocation: MobileLocationPreview | null;
  pendingSync: PendingSyncEntry[];
  lastSyncedAt: string | null;
  masteryMap: Record<string, 'got_it' | 'review'>;
  markMastery: (stopId: string, state: 'got_it' | 'review') => void;
  enterAsGuest: () => void;
  signInSuccess: (user: MobileUser, token: string) => Promise<void>;
  signOut: () => void;
  openAuthModal: (reason: string, onAuthed?: (tok: string) => Promise<void>) => void;
  closeAuthModal: () => void;
  requireToken: (reason: string, action: (tok: string) => Promise<void>) => Promise<boolean>;
  refreshWorkspace: (overrideToken?: string) => Promise<void>;
  lookupCode: (code: string) => Promise<{ ok: boolean; kind?: 'route' | 'location'; message: string }>;
  savePreviewRoute: () => Promise<{ ok: boolean; message: string }>;
  savePreviewLocation: () => Promise<{ ok: boolean; message: string }>;
  recordStopStatus: (
    stopId: string,
    status: DeliveryStatus,
    extra?: { notes?: string; nextVisitNote?: string; reason?: string },
  ) => void;
  /** Saves the active shared route to the account, then sends its deliveries. */
  saveActiveRoute: () => Promise<{ ok: boolean; message: string }>;
  /** Ends the active route's round, so the next one starts clean. */
  finishRound: () => void;
  syncNow: () => Promise<{ ok: boolean; message: string }>;
};

const AppContext = createContext<AppContextValue | null>(null);

async function cacheRoutesInWatermelon(routes: MobileRoute[]) {
  const db = getDatabase();
  if (!db) return;

  try {
    await db.write(async () => {
      for (const r of routes) {
        const existingRoutes = await db
          .get<Route>('routes')
          .query(Q.where('remote_id', r.id))
          .fetch();
        if (existingRoutes.length === 0) {
          await db.get<Route>('routes').create((rec) => {
            rec.remoteId = r.id;
            rec.name = r.name;
            rec.shareCode = r.shareCode;
            rec.versionId = r.versionId;
            rec.status = 'ACTIVE';
            rec.localSyncState = 'synced';
          });
        }

        for (const s of r.stops) {
          const existingLocs = await db
            .get<Location>('locations')
            .query(Q.where('remote_id', s.locationId))
            .fetch();
          if (existingLocs.length === 0) {
            await db.get<Location>('locations').create((loc) => {
              loc.remoteId = s.locationId;
              loc.name = s.name;
              loc.address = s.address;
              loc.latitude = s.latitude;
              loc.longitude = s.longitude;
              loc.shareCode = s.locationShareCode;
              loc.notes = s.notes;
              loc.nextVisitNote = s.nextVisitNote;
              loc.entranceInstructions = s.entranceInstructions;
              loc.photoUrl = s.photoUrl;
              loc.status = 'ACTIVE';
              loc.localSyncState = 'synced';
            });
          }

          const existingStops = await db
            .get<RouteStop>('route_stops')
            .query(Q.where('route_id', r.id), Q.where('location_id', s.locationId))
            .fetch();
          if (existingStops.length === 0) {
            await db.get<RouteStop>('route_stops').create((st) => {
              st.routeId = r.id;
              st.locationId = s.locationId;
              st.sequence = s.sequence;
              st.deliveryStatus = s.deliveryStatus ?? 'PENDING';
              st.itemsSummary = `${s.totalItems} items`;
              st.localSyncState = 'synced';
            });
          }
        }
      }
    });
  } catch (err) {
    console.warn('WatermelonDB cache skipped:', err);
  }
}

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [hydrated, setHydrated] = useState(false);
  const [owner, setOwner] = useState(GUEST);
  const [apiUrl, setApiUrl] = useState(DEFAULT_API_URL);
  const [user, setUser] = useState<MobileUser | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [isGuest, setIsGuest] = useState(false);

  const [showAuthModal, setShowAuthModal] = useState(false);
  const [authPromptReason, setAuthPromptReason] = useState<string | null>(null);
  const [pendingAfterAuth, setPendingAfterAuth] = useState<((tok: string) => Promise<void>) | null>(
    null,
  );

  const [routes, setRoutes] = useState<MobileRoute[]>([DEMO_ROUTE]);
  const [locations, setLocations] = useState<MobileLocation[]>([]);
  const [dashboardStats, setDashboardStats] = useState<DashboardStats>(EMPTY_STATS);
  const [recentDeliveries, setRecentDeliveries] = useState<RecentDeliverySummary[]>([]);
  const [recordedRounds, setRecordedRounds] = useState<RecordedRoundSummary[]>([]);
  const [runs, setRuns] = useState<RunSummary[]>([]);
  const [issues, setIssues] = useState<IssueSummary[]>([]);
  const [preferences, setPreferences] = useState<UserPreferences>(DEFAULT_PREFS);

  const [activeRouteId, setActiveRouteId] = useState<string>(DEMO_ROUTE.id);
  const [previewRoute, setPreviewRoute] = useState<MobileRoute | null>(null);
  const [previewLocation, setPreviewLocation] = useState<MobileLocationPreview | null>(null);
  const [delivery, setDelivery] = useState<DeliveryState>(EMPTY_DELIVERY);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [masteryMap, setMasteryMap] = useState<MasteryMap>({});
  const [syncAttempt, setSyncAttempt] = useState(0);

  // Mirrors for async code, which must act on the latest values rather than the
  // ones from the render it started in.
  const deliveryRef = useRef(delivery);
  const ownerRef = useRef(owner);
  const tokenRef = useRef(token);
  const pushing = useRef<Promise<void> | null>(null);

  /** Changes the delivery state and saves it at once, before anything can fail. */
  const updateDelivery = useCallback((change: (state: DeliveryState) => DeliveryState) => {
    const next = change(deliveryRef.current);
    if (next === deliveryRef.current) return;
    deliveryRef.current = next;
    setDelivery(next);
    saveJson(deliveryKey(ownerRef.current), next);
  }, []);

  const applyToken = useCallback((next: string | null) => {
    tokenRef.current = next;
    setToken(next);
    saveToken(next);
  }, []);

  /** Switches whose data is on screen, in one step so nothing is saved half-switched. */
  const showAccount = useCallback(
    (nextOwner: string, state: DeliveryState, saved: Partial<SavedWorkspace>) => {
      const list = saved.routes?.length ? saved.routes : [DEMO_ROUTE];
      ownerRef.current = nextOwner;
      deliveryRef.current = state;
      setOwner(nextOwner);
      setDelivery(state);
      setRoutes(list);
      setLocations(saved.locations ?? []);
      setDashboardStats(saved.dashboardStats ?? EMPTY_STATS);
      setRecentDeliveries(saved.recentDeliveries ?? []);
      setRecordedRounds(saved.recordedRounds ?? []);
      setRuns(saved.runs ?? []);
      setIssues(saved.issues ?? []);
      setPreferences({ ...DEFAULT_PREFS, ...saved.preferences });
      setLastSyncedAt(saved.lastSyncedAt ?? null);
      setMasteryMap(saved.masteryMap ?? {});
      setActiveRouteId(
        list.some((r) => r.id === saved.activeRouteId) ? saved.activeRouteId! : list[0].id,
      );
    },
    [],
  );

  // Read everything back when the app opens.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const [session, savedToken] = await Promise.all([
        loadJson<SavedSession>(SESSION_KEY),
        loadToken(),
      ]);
      const savedOwner = session?.user?.id ?? GUEST;
      const [savedDelivery, savedWorkspace] = await Promise.all([
        loadJson<DeliveryState>(deliveryKey(savedOwner)),
        loadJson<Partial<SavedWorkspace>>(workspaceKey(savedOwner)),
      ]);
      if (cancelled) return;
      showAccount(savedOwner, savedDelivery ?? EMPTY_DELIVERY, savedWorkspace ?? {});
      if (session?.apiUrl) setApiUrl(session.apiUrl);
      setUser(session?.user ?? null);
      setIsGuest(session?.isGuest ?? false);
      if (session?.user) {
        tokenRef.current = savedToken;
        setToken(savedToken);
      }
      setHydrated(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [showAccount]);

  useEffect(() => {
    if (!hydrated) return;
    // The built-in address is not saved, so an app update can still change it.
    const custom = apiUrl === DEFAULT_API_URL ? null : apiUrl;
    saveJson(SESSION_KEY, { user, isGuest, apiUrl: custom } satisfies SavedSession);
  }, [hydrated, user, isGuest, apiUrl]);

  useEffect(() => {
    if (!hydrated) return;
    saveJson(workspaceKey(owner), {
      routes,
      locations,
      dashboardStats,
      recentDeliveries,
      recordedRounds,
      runs,
      issues,
      preferences,
      activeRouteId,
      lastSyncedAt,
      masteryMap,
    } satisfies SavedWorkspace);
  }, [
    hydrated,
    owner,
    routes,
    locations,
    dashboardStats,
    recentDeliveries,
    recordedRounds,
    runs,
    issues,
    preferences,
    activeRouteId,
    lastSyncedAt,
    masteryMap,
  ]);

  /**
   * Forgets a token the server no longer accepts. The rider's routes and queue
   * stay put: they may be mid-round, and signing in again carries on from here.
   */
  const dropExpiredToken = useCallback(
    (err: unknown, usedToken: string) => {
      const expired = err instanceof api.ApiError && err.status === 401;
      if (expired && tokenRef.current === usedToken) applyToken(null);
      return expired;
    },
    [applyToken],
  );

  const refreshWorkspace = useCallback(
    async (overrideToken?: string) => {
      const tok = overrideToken ?? tokenRef.current;
      if (!tok) return;
      try {
        const res = await api.fetchWorkspace(apiUrl, tok);
        // The rider signed out or switched account while this was loading.
        if (tokenRef.current !== tok) return;
        const incoming = res.routes.length > 0 ? res.routes : [DEMO_ROUTE];
        setRoutes((prev) => mergeRoutes(prev, incoming, deliveryRef.current));
        setLocations(res.locations);
        setDashboardStats(res.dashboardStats);
        setRecentDeliveries(res.recentDeliveries);
        setRecordedRounds(res.recordedRounds);
        setRuns(res.runs);
        setIssues(res.issues);
        setPreferences(res.preferences);
        setLastSyncedAt(res.syncedAt);
        void cacheRoutesInWatermelon(incoming);
      } catch (err) {
        // Offline or unreachable server — keep local state seamlessly.
        dropExpiredToken(err, tok);
      }
    },
    [apiUrl, dropExpiredToken],
  );

  /** Sends the queue. Overlapping calls share one request. */
  const pushQueue = useCallback(
    (tok: string): Promise<void> => {
      if (pushing.current) return pushing.current;
      const run = async () => {
        const sentBy = ownerRef.current;
        updateDelivery((state) => beginSync(expireRounds(state)));
        const sent = deliveryRef.current;
        if (sent.pending.length === 0 && sent.finishes.length === 0) return;
        try {
          const res = await api.pushSyncQueue(apiUrl, tok, sent.pending, sent.finishes);
          const settle = (state: DeliveryState) => completeSync(state, sent, res.rejected ?? []);
          if (ownerRef.current === sentBy) {
            updateDelivery(settle);
          } else {
            // Signed out meanwhile: settle the copy that was put away.
            const stored = await loadJson<DeliveryState>(deliveryKey(sentBy));
            if (stored) saveJson(deliveryKey(sentBy), settle(stored));
          }
        } catch (err) {
          if (dropExpiredToken(err, tok)) {
            throw new Error('Your sign-in has expired. Sign in again to sync your deliveries.');
          }
          throw err;
        }
      };
      pushing.current = run().finally(() => {
        pushing.current = null;
      });
      return pushing.current;
    },
    [apiUrl, dropExpiredToken, updateDelivery],
  );

  // Send outcomes on their own shortly after they are recorded, and keep trying
  // through dead zones. A rider should not have to remember to press Sync.
  useEffect(() => {
    if (!hydrated || !token || !hasWorkToSync(delivery)) return;
    const timer = setTimeout(
      () => {
        pushQueue(token).then(
          () => setSyncAttempt(0),
          () => setSyncAttempt((n) => n + 1),
        );
      },
      syncAttempt === 0 ? AUTO_SYNC_DELAY_MS : AUTO_SYNC_RETRY_MS,
    );
    return () => clearTimeout(timer);
  }, [hydrated, token, delivery, syncAttempt, pushQueue]);

  // Fetch fresh routes when the app opens and whenever it comes back to the front.
  useEffect(() => {
    if (!hydrated || !token) return;
    void refreshWorkspace(token);
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      setSyncAttempt(0);
      updateDelivery((s) => expireRounds(s));
      void refreshWorkspace(token);
    });
    return () => sub.remove();
  }, [hydrated, token, refreshWorkspace, updateDelivery]);

  const enterAsGuest = useCallback(() => {
    setIsGuest(true);
    setUser(null);
    applyToken(null);
  }, [applyToken]);

  const signInSuccess = useCallback(
    async (nextUser: MobileUser, nextToken: string) => {
      const previousOwner = ownerRef.current;
      // Signing back in to the same account after it expired changes nothing.
      if (previousOwner !== nextUser.id) {
        const [savedDelivery, savedWorkspace] = await Promise.all([
          loadJson<DeliveryState>(deliveryKey(nextUser.id)),
          loadJson<Partial<SavedWorkspace>>(workspaceKey(nextUser.id)),
        ]);
        const account = savedDelivery ?? EMPTY_DELIVERY;
        const saved = savedWorkspace ?? {};
        if (previousOwner === GUEST) {
          const merged = adoptGuest(account, deliveryRef.current);
          showAccount(nextUser.id, merged, {
            ...saved,
            routes: mergeRoutes(routes, saved.routes ?? [], merged),
            activeRouteId,
            masteryMap: { ...saved.masteryMap, ...masteryMap },
          });
          saveJson(deliveryKey(nextUser.id), merged);
          saveJson(deliveryKey(GUEST), EMPTY_DELIVERY);
          saveJson(workspaceKey(GUEST), {});
        } else {
          showAccount(nextUser.id, account, saved);
        }
      }

      setUser(nextUser);
      applyToken(nextToken);
      setIsGuest(false);
      setShowAuthModal(false);
      setAuthPromptReason(null);

      if (pendingAfterAuth) {
        const fn = pendingAfterAuth;
        setPendingAfterAuth(null);
        await fn(nextToken);
      }
      await refreshWorkspace(nextToken);
    },
    [activeRouteId, applyToken, masteryMap, pendingAfterAuth, refreshWorkspace, routes, showAccount],
  );

  const signOut = useCallback(() => {
    const leaving = ownerRef.current;
    // Unsent deliveries stay saved under this account and go out when it signs
    // in again. Addresses and door codes do not stay on the phone.
    saveJson(workspaceKey(leaving), { masteryMap });
    showAccount(GUEST, EMPTY_DELIVERY, {});
    setUser(null);
    applyToken(null);
    setIsGuest(false);
    setPreviewRoute(null);
    setPreviewLocation(null);
  }, [applyToken, masteryMap, showAccount]);

  const openAuthModal = useCallback((reason: string, onAuthed?: (tok: string) => Promise<void>) => {
    setAuthPromptReason(reason);
    setPendingAfterAuth(() => onAuthed ?? null);
    setShowAuthModal(true);
  }, []);

  const closeAuthModal = useCallback(() => {
    setShowAuthModal(false);
    setAuthPromptReason(null);
    setPendingAfterAuth(null);
  }, []);

  const requireToken = useCallback(
    async (reason: string, action: (tok: string) => Promise<void>) => {
      if (!token) {
        openAuthModal(reason, action);
        return false;
      }
      await action(token);
      return true;
    },
    [openAuthModal, token],
  );

  const lookupCode = useCallback(
    async (codeRaw: string) => {
      const cleaned = codeRaw.trim().toUpperCase();
      if (cleaned === 'DEMO2026') {
        setPreviewLocation(null);
        setPreviewRoute(DEMO_ROUTE);
        setActiveRouteId(DEMO_ROUTE.id);
        return { ok: true, kind: 'route' as const, message: 'Sample route loaded!' };
      }

      try {
        const res = await api.lookupShareCode(apiUrl, codeRaw);
        if (res.kind === 'route') {
          const loaded: MobileRoute = { ...res.route, isOwner: false };
          setPreviewLocation(null);
          setPreviewRoute(loaded);
          setRoutes((prev) => {
            const next = prev.some((r) => r.id === loaded.id)
              ? prev.map((r) => (r.id === loaded.id ? loaded : r))
              : [loaded, ...prev];
            return mergeRoutes(prev, next, deliveryRef.current);
          });
          setActiveRouteId(loaded.id);
          void cacheRoutesInWatermelon([loaded]);
          return { ok: true, kind: 'route' as const, message: `Loaded “${loaded.name}”` };
        }
        setPreviewRoute(null);
        setPreviewLocation(res.location);
        return {
          ok: true,
          kind: 'location' as const,
          message: `Found location “${res.location.name}”`,
        };
      } catch (err) {
        return {
          ok: false,
          message: err instanceof Error ? err.message : 'Could not load that code.',
        };
      }
    },
    [apiUrl],
  );

  const savePreviewRoute = useCallback(async () => {
    if (!previewRoute?.shareCode || previewRoute.isDemo) {
      return { ok: false, message: 'Open a shared route by code first to save it to your account.' };
    }
    const targetCode = previewRoute.shareCode;

    try {
      const ran = await requireToken(
        'Sign in to save this route to your account and keep your stops synced.',
        async (tok) => {
          await api.saveCodeToAccount(apiUrl, tok, targetCode);
          updateDelivery(unblock);
          await refreshWorkspace(tok);
        },
      );
      if (!ran) return { ok: false, message: 'Please sign in to save this route.' };
      return { ok: true, message: `Saved “${previewRoute.name}” to your routes!` };
    } catch (err) {
      return { ok: false, message: err instanceof Error ? err.message : 'Could not save route.' };
    }
  }, [apiUrl, previewRoute, refreshWorkspace, requireToken, updateDelivery]);

  const savePreviewLocation = useCallback(async () => {
    if (!previewLocation?.shareCode) {
      return { ok: false, message: 'Open a shared location first.' };
    }
    const targetCode = previewLocation.shareCode;

    try {
      const ran = await requireToken(
        'Sign in to save this location to your personal address book.',
        async (tok) => {
          await api.saveCodeToAccount(apiUrl, tok, targetCode);
          await refreshWorkspace(tok);
        },
      );
      if (!ran) return { ok: false, message: 'Please sign in to save this location.' };
      return { ok: true, message: `Saved “${previewLocation.name}” to your locations!` };
    } catch (err) {
      return { ok: false, message: err instanceof Error ? err.message : 'Could not save location.' };
    }
  }, [apiUrl, previewLocation, refreshWorkspace, requireToken]);

  const markMastery = useCallback((stopId: string, state: 'got_it' | 'review') => {
    setMasteryMap((prev) => ({ ...prev, [stopId]: state }));
  }, []);

  const recordStopStatus = useCallback(
    (
      stopId: string,
      status: DeliveryStatus,
      extra?: { notes?: string; nextVisitNote?: string; reason?: string },
    ) => {
      const targetRoute = routes.find((r) => r.id === activeRouteId) ?? routes[0];
      const stop = targetRoute?.stops.find((s) => s.id === stopId);
      if (!targetRoute || !stop) return;
      updateDelivery((state) => markStop(state, targetRoute, stop, status, extra));
    },
    [activeRouteId, routes, updateDelivery],
  );

  const finishRound = useCallback(() => {
    const target = routes.find((r) => r.id === activeRouteId) ?? routes[0];
    if (target) updateDelivery((state) => finishRoundIn(state, target.id));
  }, [activeRouteId, routes, updateDelivery]);

  const syncNow = useCallback(async () => {
    try {
      const ran = await requireToken(
        'Sign in to sync your offline deliveries and pull saved routes.',
        async (tok) => {
          await pushQueue(tok);
          await refreshWorkspace(tok);
        },
      );
      if (!ran) return { ok: false, message: 'Sign in required to sync with server.' };
      if (deliveryRef.current.pending.some((e) => e.blocked)) {
        return {
          ok: false,
          message:
            'Some deliveries are on a route that is not saved to your account yet. Open that route and save it to sync them.',
        };
      }
      return { ok: true, message: 'All routes and deliveries synced.' };
    } catch (err) {
      return { ok: false, message: err instanceof Error ? err.message : 'Sync failed — queued offline.' };
    }
  }, [pushQueue, refreshWorkspace, requireToken]);

  const saveActiveRoute = useCallback(async () => {
    const code = (routes.find((r) => r.id === activeRouteId) ?? routes[0])?.shareCode;
    if (!code) return { ok: false, message: 'This route has no share code to save it with.' };
    try {
      await requireToken('Sign in to save this route and sync your deliveries.', async (tok) => {
        await api.saveCodeToAccount(apiUrl, tok, code);
        updateDelivery(unblock);
      });
    } catch (err) {
      return { ok: false, message: err instanceof Error ? err.message : 'Could not save route.' };
    }
    return syncNow();
  }, [activeRouteId, apiUrl, requireToken, routes, syncNow, updateDelivery]);

  const shownRoutes = useMemo(() => withProgress(routes, delivery), [routes, delivery]);
  const activeRoute =
    shownRoutes.find((r) => r.id === activeRouteId) ?? shownRoutes[0] ?? DEMO_ROUTE;

  return (
    <AppContext.Provider
      value={{
        hydrated,
        apiUrl,
        setApiUrl,
        user,
        token,
        isGuest,
        showAuthModal,
        authPromptReason,
        routes: shownRoutes,
        locations,
        dashboardStats,
        recentDeliveries,
        recordedRounds,
        runs,
        issues,
        preferences,
        activeRoute,
        activeRouteId: activeRoute.id,
        setActiveRouteId,
        previewRoute,
        previewLocation,
        pendingSync: delivery.pending,
        lastSyncedAt,
        masteryMap,
        markMastery,
        enterAsGuest,
        signInSuccess,
        signOut,
        openAuthModal,
        closeAuthModal,
        requireToken,
        refreshWorkspace,
        lookupCode,
        savePreviewRoute,
        savePreviewLocation,
        recordStopStatus,
        saveActiveRoute,
        finishRound,
        syncNow,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
