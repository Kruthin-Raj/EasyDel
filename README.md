# EasyDel — Delivery Agent Route Management Platform

**Your 5:30 AM delivery beat, captured once and shared with anyone.**

Built on an **open, free-first mapping stack** — **OpenStreetMap + MapLibre GL +
OSRM** — with Google Maps / Waze / Apple Maps used only as an optional secondary
external turn-by-turn handoff, never as the core routing or map engine.

---

## Why EasyDel exists (the story)

If you have ever covered an early-morning **newspaper, milk, meal-box, or
neighbourhood parcel beat**, you already know standard map apps are not enough.
Pin-dropping an address does not tell a rider that *“Green Residency’s main
gate is padlocked before 06:30 — use the blue side wicket gate”*, *“leave 2
copies with the watchman and 1 fruit box on floor 2, unit 204”*, or *“customer is
back from trip today — resume morning drop.”*

Normally, all of that local beat knowledge lives only inside one regular
delivery rider’s head. When a friend covers your beat or a new rider joins, they
spend mornings calling in the dark, missing doors, and counting bags by hand.

**EasyDel turns tacit beat knowledge into a live, shareable, offline-ready
delivery companion:**

1. **Capture the beat once — however you prefer.**
   Ride the round and tap **Record** to log GPS pins, doorstep photos, access
   clues, and item counts on a live **MapLibre + OpenStreetMap** trail — or
   build routes in seconds by pasting **Google / Apple / Waze / OSM map links**,
   importing a **CSV**, or picking from your **Active Locations**.
2. **Share any route or stop with an 8-character code.**
   Want someone else to cover your beat tomorrow? Hand them one short,
   unambiguous code (no ambiguous `0/O` or `1/I/L`). No admin dispatchers, no
   tracking spreadsheets — peers import the route or individual stop into their
   own private workspace immediately.
3. **Memorize the houses before you roll out.**
   Before starting the morning shift, step through **Memorize & Quiz Mode**:
   house photos, gate notes, exact drop quantities, and the **OpenStreetMap +
   OSRM** route map let new riders practice every stop until they know the whole
   streak by heart.
4. **Deliver smoothly — even in signal dead zones.**
   Open **Start Route** to preview the full **MapLibre + OSRM** road path, then
   work stops in optimised order with live OSRM next-stop routing, north-up /
   heading-up map rotation, geofence checks, *"still in your bag"* remainder
   reminders, next-visit reminders for tomorrow, and full **offline support** on
   Android: your routes, round and sign-in are kept on the phone (SQLite + Android
   Keystore), and deliveries sync automatically once signal returns.

### How it helps & why try installing it

- **No expensive map API lock-in:** Core maps and road optimisation run on OpenStreetMap, MapLibre GL, and OSRM (self-hostable anytime).
- **Private & peer-friendly:** Your delivery runs, history, and personal notes stay strictly yours — built as a companion tool for riders, never fleet surveillance.
- **Try the Android APK in 30 seconds:** Grab the latest `app-release.apk` from **GitHub Releases** (or `/download-app` on your deployed site), enable *Install from unknown apps*, and tap **Continue without login** to test the built-in `DEMO2026` route offline right away—or enter any teammate’s 8-character share code.

---

## Project status

Verified against live builds, database migrations, and automated checks as of
**29 Nov 2026**:

| Component | Status | Detail |
|---|---|---|
| `apps/web` | ✅ **Working** | Full Next.js 16 App Router console + `/api/mobile/*` JSON APIs |
| Supabase Postgres | ✅ Migrated | 11 migrations, 20 models, 7 enums (`packages/database`) |
| Supabase Storage | ✅ Working | Private bucket (`delivery-proofs`), short-lived signed URLs for checkpoint photos |
| Route optimiser | ✅ Working | Nearest-neighbour + 2-opt, OSRM road distances & geometry; works for all active locations |
| Auth | ✅ Working | Self-hosted scrypt passwords, email OTP, password reset, optional Google OAuth, mobile Bearer tokens + Guest Mode |
| `apps/mobile` | ✅ **Working** | Expo 57 / React Native 0.86 offline-first Android app + WatermelonDB SQLite + embedded MapLibre/OSM + OSRM maps |
| CI & APK Pipeline | ✅ Working | GitHub Actions `PR Checks` + `Build Android APK` workflow + `/download-app` + `/api/app-release` |
| `apps/api` (NestJS) | ⚠️ Legacy / unused | Web and mobile talk directly to Postgres and `/api/mobile/*` in `apps/web` |
| `packages/ui`, `packages/validation` | ❌ Empty | `package.json` only |

**Tests:** `158` web unit + integration Vitest tests across `12` files (`pnpm --filter web test`), `13` mobile tests (`pnpm --filter mobile test`), plus ESLint (`0` errors), database & web/mobile TypeScript checks, Next.js production build, Expo web export check, and CI E2E scripts (`apps/web/tests/e2e/isolation.mjs`, `apps/web/tests/e2e/features.mjs`).

### What works end to end

Each of these flows is implemented and tested across web and mobile:

- **Sign up → email OTP → sign in → password reset** (plus optional Google OAuth and mobile Guest Mode `"Continue without login"`). Passwords are scrypt-hashed locally; codes and reset tokens are stored SHA-256 hashed, expire, and are single-use.
- **Day one: record a round by driving it.** Live MapLibre + OpenStreetMap map, GPS trail, checkpoints per house with photo, package type, quantity, notes, entrance/security clues, and a note for next visit.
- **Peer route & location sharing via 8-character codes.** Every route and saved location has a unique 8-character Base-31 code (`ABCDEFGHJKMNPQRSTUVWXYZ23456789`). Anyone can preview via code or `/share/[code]`, save to their private list, or clone an editable copy. Every signed-in rider has equal capabilities (no admin route-assignment or live fleet surveillance).
- **Memorize before delivering.** Interactive flashcard deck + **Quiz Mode**, progress bar, house photos, keyboard shortcuts (`ArrowLeft`/`ArrowRight`/`Space` on web), and OpenStreetMap + OSRM overview map across web and mobile.
- **Day two: run the route.** Pre-start **MapLibre + OpenStreetMap + OSRM** overview map on the **Start route** screen, live **RunMap** with OSRM road path, north-up/heading-up toggle, geofence check, bag remainder reminder, mark delivered / skip / fail with reason, undo outcomes, report problem, and cancel while keeping recorded outcomes. Optional external Google Maps links remain strictly secondary.
- **The photo taken on day one appears on the stop card on day two**, served through a short-lived signed URL.
- **Build routes from pasted map links or active locations.** Parse Google, Apple, Waze, OpenStreetMap links, or plain coordinates (including shortened `maps.app.goo.gl`), or build directly from `ACTIVE` saved locations (automatically assigning a default package item when none exists).
- **Edit routes & manage locations.** Add stops by map link, 8-char code, or saved locations; remove stops; pause/resume locations; edit item quantities; re-optimise. Every route edit writes a new immutable `RouteVersion`; history never changes retroactively.
- **Offline mobile app & direct APK download.** Keep the workspace and unsent deliveries in on-device SQLite for low-connectivity beats, deliver offline with idempotent `/api/mobile/runs/sync`, view embedded MapLibre + OSM + OSRM maps (`OsmRouteMap`, with offline SVG fallback), and download APKs via `/download-app`.

### Architectural note

The Next.js app (`apps/web`) talks to **Postgres directly** via Server Components and Server Actions for browser sessions and exposes Bearer-authenticated `/api/mobile/*` JSON endpoints for `apps/mobile`. Every rider operates as an independent peer with strict per-user isolation (`createdById` / `SavedRoute`) rather than admin-assigned driver hierarchies.

---

## Architecture

```
EasyDel/                        pnpm workspace + turborepo
├── apps/
│   ├── web/                    Next.js 16 (App Router) — Web platform + /api/mobile/* BFF
│   ├── mobile/                 Expo 57 / React Native — Offline-first Android delivery app
│   └── api/                    NestJS 12 (ESM, nodenext) — legacy unused API scaffold
└── packages/
    ├── database/               Prisma schema + shared PrismaClient + 11 migrations
    ├── routing/                RoutingProvider interface + OSRMRoutingProvider
    ├── types/                  Shared TypeScript types
    ├── ui/                     (empty — planned shared components)
    └── validation/             (empty — planned shared Zod/DTO schemas)
```

### Mapping stack (deliberately Google-free)

| Concern | Implementation | Swappable via |
|---|---|---|
| Geo data | OpenStreetMap | — |
| Rendering | MapLibre GL (with OSM raster & offline SVG fallback) | `NEXT_PUBLIC_MAP_STYLE_URL` / `MAP_STYLE_URL` |
| Routing / optimization | OSRM (`/route` & `/trip`) | `RoutingProvider` / `OSRM_URL` |
| Geocoding | Nominatim (planned; GPS / map links active today) | `GEOCODING_URL` |
| Turn-by-turn | Optional secondary external handoff to Google Maps / Waze / Apple Maps | user choice |

Routing is abstracted behind `RoutingProvider` in `packages/routing/src/index.ts`,
so Valhalla or a commercial provider can be added without touching UI code.

> **Production note:** the default `OSRM_URL` points at the public demo server
> `router.project-osrm.org`, and `GEOCODING_URL` at public Nominatim. **Both have
> strict usage policies and must not be used for production traffic.** Self-host
> before going live (see [Self-hosting](#self-hosting-routing--geocoding)).

---

## Prerequisites

| Tool | Version | Notes |
|---|---|---|
| Node.js | ≥ 18 (22.x tested) | |
| pnpm | 11.21.0 | `packageManager` is pinned — use pnpm, **not npm** |
| PostgreSQL | 15+ | Or a Supabase project (recommended) |
| Java | 17 | Only for local Android APK builds |
| Android SDK | — | Only for local APK builds; GitHub Actions / EAS handles cloud builds |

This is a **pnpm workspace**. Running `npm install` in a subdirectory will create
a competing lockfile and break resolution. Always install from the repo root.

---

## Setup

### 1. Install dependencies

```bash
pnpm install
```

### 2. Configure environment

```bash
cp .env.example .env
```

Then fill in `.env`. Every variable is documented in `.env.example`.

| Variable | Required for | Notes |
|---|---|---|
| `DATABASE_URL` | **web**, migrations | Supabase **pooled** connection (port 6543) |
| `DIRECT_URL` | migrations | Supabase **direct** connection (port 5432) — Prisma needs this for DDL |
| `SUPABASE_URL` | web | Storage & project base URL |
| `SUPABASE_ANON_KEY` | web | Safe client key |
| `SUPABASE_SERVICE_ROLE_KEY` | web server **only** | 🔴 **Never expose to any frontend bundle** |
| `JWT_SECRET` | web, mobile auth | Signs web session cookies & mobile Bearer tokens |
| `SMTP_HOST` … `SMTP_FROM` | web | Outbound email. Blank = verification codes printed to server console |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | web (optional) | Enables Google OAuth sign-in |
| `ROUTING_PROVIDER` | web, API | `OSRM` \| `VALHALLA` |
| `OSRM_URL` | web, API | Self-host for production |
| `GEOCODING_URL` | web, API | Self-host for production |
| `NEXT_PUBLIC_MAP_STYLE_URL` | web | MapLibre style JSON for the browser (falls back to Carto dark-matter & OSM raster tiles) |
| `MAP_STYLE_URL` | web / mobile env | MapLibre style JSON |
| `EXPO_PUBLIC_API_URL` | mobile | Live backend URL (must be LAN IP or HTTPS URL on a physical phone, not `localhost`) |
| `APK_DOWNLOAD_URL` / `GITHUB_RELEASE_REPO` | web (optional) | Direct Android APK override or GitHub Releases repo slug for `/download-app` |
| `STORAGE_BUCKET` | web | Supabase Storage bucket for checkpoint photos (`delivery-proofs`) |

`.env` is gitignored. Never commit it.

**The web app reads its own `apps/web/.env.local`**, not the root `.env`. At
minimum it needs `DATABASE_URL`, `DIRECT_URL`, and `JWT_SECRET`; `OSRM_URL` is
optional (the optimiser falls back to straight-line distance without it).

### 3. Generate the Prisma client

```bash
pnpm --filter @delivery/database db:generate
```

### 4. Apply the database schema

11 migrations exist in `packages/database/prisma/migrations` covering all 20
models. **Confirm you are pointed at a development database first** — this writes
DDL:

```bash
pnpm --filter @delivery/database db:deploy    # apply existing migrations
```

Use `db:migrate` only when you have *changed* `schema.prisma` and need a new
migration generated:

```bash
pnpm --filter @delivery/database db:migrate --name your_change
```

### 4b. Email (optional for local development)

Auth is self-hosted — Supabase is not in the authentication path, and there is
nothing to configure in its dashboard.

**With no SMTP configured**, verification codes are printed to the server
console instead of being emailed, and the UI says so. Signup works fully
locally without a mail server.

**For real delivery**, set `SMTP_HOST`/`SMTP_PORT`/`SMTP_USER`/`SMTP_PASSWORD`
in `apps/web/.env.local`. See **[docs/email-and-auth.md](./docs/email-and-auth.md)**
for provider settings and the full flow.

---

## Running locally

```bash
# Web platform + /api/mobile/*  → http://localhost:3000
pnpm --filter web dev

# Mobile (Expo)
pnpm --filter mobile start
```

Or run workspaces together via turborepo:

```bash
pnpm dev
```

### Verification commands

```bash
pnpm check:env                             # database, SMTP, and Supabase Storage connectivity check
pnpm --filter @delivery/database typecheck # ✅ passes
pnpm --filter web lint                     # ✅ passes (ESLint 9, 0 errors)
pnpm --filter web exec tsc --noEmit        # ✅ passes
pnpm --filter web test                     # ✅ 158 Vitest unit + integration tests pass
pnpm --filter mobile test                  # ✅ 13 offline queue + round tests pass
pnpm --filter web build                    # ✅ Next.js production build passes
pnpm --filter mobile exec tsc --noEmit     # ✅ passes
```

`pnpm check:env` connects to the database, SMTP server and Supabase Storage and
reports which one is misconfigured. It never prints a secret. Run it before
deploying — see [DEPLOY.md](./DEPLOY.md).

---

## Deploying & APK distribution

- **Web (`apps/web`):** Deploy to Vercel with root directory `apps/web` (or see [DEPLOY.md](./DEPLOY.md)).
- **Android APK (`apps/mobile`):** Build a signed direct-install APK via `.github/workflows/build-android-apk.yml` (runs `npx expo prebuild --platform android` + `./gradlew assembleRelease`) or `eas build -p android --profile preview`, upload `app-release.apk` to GitHub Releases, and `/download-app` resolves the latest release automatically.

---

## Self-hosting routing / geocoding

The public OSRM and Nominatim servers are rate-limited and **prohibited for
production use**. Self-host both before launch.

**OSRM** (example, India extract):

```bash
wget https://download.geofabrik.de/asia/india-latest.osm.pbf
docker run -t -v "${PWD}:/data" osrm/osrm-backend \
  osrm-extract -p /opt/car.lua /data/india-latest.osm.pbf
docker run -t -v "${PWD}:/data" osrm/osrm-backend osrm-partition /data/india-latest.osrm
docker run -t -v "${PWD}:/data" osrm/osrm-backend osrm-customize /data/india-latest.osrm
docker run -p 5000:5000 -v "${PWD}:/data" osrm/osrm-backend \
  osrm-routed --algorithm mld /data/india-latest.osrm
# then: OSRM_URL="http://localhost:5000"
```

**Nominatim:** use the `mediagis/nominatim` Docker image with the same extract,
then set `GEOCODING_URL`.

---

## TODO

Ordered by priority for future work:

### 🔴 Security & production hardening

- [ ] Self-host OSRM and Nominatim — the public demo servers prohibit production use
- [x] Rate-limit sign-in and mobile verification emails (`apps/web/src/lib/rate-limit.ts`)
- [ ] Rate-limit share-code lookups and web sign-up at edge/proxy level

### 🟠 Remaining functional enhancements

- [ ] **Address geocoding** — locations require map links, GPS, or CSV coordinates; forward plain-text street geocoding needs a self-hosted `Nominatim` `GeocodingProvider` + cache
- [ ] **.xlsx / .xls import** — `.csv` parses today; add a spreadsheet parser dependency for Excel files
- [ ] **Proof-of-delivery photos during runs** — extend checkpoint Supabase Storage photo uploads to run delivery confirmations
- [ ] **Auto-resume `PAUSED` locations** once `pauseUntil` passes (field is stored and displayed today)
- [ ] **Route templates & recurring schedules** (`RouteTemplate`, `Customer`)
- [ ] **Mobile enhancements** — `expo-task-manager` background GPS, `expo-camera` in-app capture, `expo-updates` OTA JS updates, and ABI splits (`arm64-v8a`) to reduce APK size below 50 MB

### ⚪ Project hygiene

- [ ] Populate `packages/ui` and `packages/validation` (currently `package.json` only)
- [ ] Archive or remove the unused legacy `apps/api` NestJS scaffold
- [ ] Docker Compose for local Postgres + OSRM + Nominatim

---

## Key business rule

Cancelling a subscription must **never** destroy delivery history.

A delivery location goes inactive **only when no active subscriptions remain**:

```
Green Residency — 5 newspaper subscriptions
  1 customer cancels  → location stays ACTIVE, that customer's delivery is removed
  all 5 cancel        → location becomes INACTIVE, drops from future routes
```

Historical routes are immutable. If yesterday's route had 20 stops and one
subscription is cancelled today, today's generated route has 19 stops — and
yesterday's history still shows 20. Prefer **archive** over **delete** everywhere.

---

## Contributing

- Branch off `main` / `add/feature` carefully. Never force-push shared history.
- Stage explicit paths — avoid `git add -A`.
- Every fix or feature needs a test. Never weaken an assertion for a green build.
- Never commit `.env`, secrets, tokens, or real customer data.
- Bind all SQL parameters — never concatenate caller input.

## License

Private / unpublished.
