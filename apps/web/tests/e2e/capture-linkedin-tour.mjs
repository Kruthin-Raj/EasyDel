#!/usr/bin/env node
/**
 * LinkedIn Visual Showcase & Automated Tour Capture for EasyDel.
 *
 * Captures high-resolution screenshots (desktop 1440x900 + mobile 390x844)
 * across the full rider journey and records a continuous MP4 video tour
 * (using system Chrome + Playwright ffmpeg).
 *
 * All showcase database rows are tagged with `easydel-showcase@easydel.invalid`
 * and deleted automatically when the script completes.
 *
 * Usage:
 *   node tests/e2e/capture-linkedin-tour.mjs
 */

import { chromium, devices } from '@playwright/test';
import { PrismaClient } from '@prisma/client';
import { spawn } from 'node:child_process';
import { randomBytes, scryptSync } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const WEB_ROOT = resolve(HERE, '..', '..');
const OUT_DIR = resolve(WEB_ROOT, 'tests', 'screenshots', 'linkedin');
const VIDEO_TMP = resolve(OUT_DIR, '.video-tmp');
const BASE = process.env.E2E_BASE_URL ?? 'http://127.0.0.1:3099';
const SHOWCASE_EMAIL = 'easydel-showcase@easydel.invalid';
const SHOWCASE_PASSWORD = 'ShowcasePass!2026';

function loadEnvLocal() {
  const file = resolve(WEB_ROOT, '.env.local');
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    if (!line || line.trimStart().startsWith('#') || !line.includes('=')) continue;
    const key = line.slice(0, line.indexOf('=')).trim();
    const val = line
      .slice(line.indexOf('=') + 1)
      .trim()
      .replace(/^["']|["']$/g, '');
    if (!(key in process.env)) process.env[key] = val;
  }
}

loadEnvLocal();
const db = new PrismaClient();

function hashPassword(password) {
  const salt = randomBytes(16);
  const key = scryptSync(password, salt, 64, { N: 65536, r: 8, p: 1, maxmem: 268435456 });
  return ['scrypt', 65536, 8, 1, salt.toString('base64'), key.toString('base64')].join('$');
}

async function waitForServer(url, timeoutMs = 45000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${url}/login`);
      if (res.ok || res.status === 200) return;
    } catch {
      // Wait for boot
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`Timed out waiting for Next.js server at ${url}`);
}

async function fetchOsrmGeometry(points) {
  const coords = points.map((p) => `${p.lng},${p.lat}`).join(';');
  const osrmBase = (process.env.OSRM_URL || 'https://router.project-osrm.org').replace(/\/$/, '');
  try {
    const res = await fetch(
      `${osrmBase}/route/v1/driving/${coords}?overview=full&geometries=geojson`,
      { signal: AbortSignal.timeout(7000) },
    );
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const r = data?.routes?.[0];
    if (r?.geometry?.coordinates?.length) {
      return {
        distance: r.distance ?? 4200,
        duration: r.duration ?? 780,
        legs: r.legs ?? [],
        geometry: JSON.stringify(r.geometry),
      };
    }
  } catch (err) {
    console.warn('OSRM fallback used for showcase fixture:', err.message);
  }
  return {
    distance: 4200,
    duration: 780,
    legs: [],
    geometry: JSON.stringify({
      type: 'LineString',
      coordinates: points.map((p) => [p.lng, p.lat]),
    }),
  };
}

async function cleanupShowcase() {
  const users = await db.user.findMany({
    where: { email: SHOWCASE_EMAIL },
    select: { id: true },
  });
  const userIds = users.map((u) => u.id);
  if (userIds.length === 0) return;

  const routes = await db.route.findMany({
    where: { createdById: { in: userIds } },
    select: { id: true },
  });
  const routeIds = routes.map((r) => r.id);

  const locs = await db.deliveryLocation.findMany({
    where: { createdById: { in: userIds } },
    select: { id: true },
  });
  const locIds = locs.map((l) => l.id);

  const runs = await db.routeRun.findMany({
    where: { driverId: { in: userIds } },
    select: { id: true },
  });
  const runIds = runs.map((r) => r.id);

  const versions = await db.routeVersion.findMany({
    where: { routeId: { in: routeIds } },
    select: { id: true },
  });
  const versionIds = versions.map((v) => v.id);

  const sessions = await db.trainingSession.findMany({
    where: { OR: [{ mentorId: { in: userIds } }, { traineeId: { in: userIds } }] },
    select: { id: true },
  });
  const sessionIds = sessions.map((s) => s.id);

  await db.auditLog.deleteMany({ where: { userId: { in: userIds } } });
  await db.issue.deleteMany({ where: { reportedBy: { in: userIds } } });
  await db.delivery.deleteMany({ where: { routeRunId: { in: runIds } } });
  await db.routeRun.deleteMany({ where: { id: { in: runIds } } });
  await db.savedRoute.deleteMany({ where: { userId: { in: userIds } } });
  await db.routeStop.deleteMany({ where: { routeVersionId: { in: versionIds } } });
  await db.routeVersion.deleteMany({ where: { id: { in: versionIds } } });
  await db.route.deleteMany({ where: { id: { in: routeIds } } });
  if (sessionIds.length > 0) {
    await db.trainingCheckpoint.deleteMany({ where: { trainingSessionId: { in: sessionIds } } });
    await db.trainingSession.deleteMany({ where: { id: { in: sessionIds } } });
  }
  await db.locationHistory.deleteMany({ where: { deliveryLocationId: { in: locIds } } });
  await db.subscription.deleteMany({ where: { deliveryLocationId: { in: locIds } } });
  await db.deliveryLocation.deleteMany({ where: { id: { in: locIds } } });
  await db.setting.deleteMany({ where: { key: { endsWith: userIds[0] } } });
  await db.user.deleteMany({ where: { id: { in: userIds } } });
}

async function setupShowcase() {
  await cleanupShowcase();

  const user = await db.user.create({
    data: {
      email: SHOWCASE_EMAIL,
      firstName: 'Arjun',
      lastName: 'Kumar',
      role: 'DELIVERY_AGENT',
      emailVerified: true,
      emailVerifiedAt: new Date(),
      passwordHash: hashPassword(SHOWCASE_PASSWORD),
    },
  });

  const depot = { name: 'Central Depot', lat: 13.6279, lng: 79.4184 };
  const stopsSpec = [
    {
      name: 'Green Residency Gate A',
      address: '12 Tilak Rd, Block A, Tirupati',
      lat: 13.6288,
      lng: 79.4192,
      floor: 'Ground',
      unit: 'Lobby',
      notes: 'Tuck newspapers inside the blue mailbox on the left wall.',
      nextVisitNote: 'Watchman requested 1 extra Sunday supplement today.',
      entranceInstructions: 'Side wicket gate stays unlocked before 06:30.',
      securityInstructions: 'Ring bell once and wave at gate camera.',
      shareCode: 'SCGRN201',
      item: 'Morning Times',
      qty: 2,
    },
    {
      name: 'Lotus Corner Shop',
      address: '44 Market Cross St, Tirupati',
      lat: 13.6311,
      lng: 79.4218,
      floor: null,
      unit: 'Shutter #2',
      notes: 'Slide bundle under rolling shutter.',
      nextVisitNote: null,
      entranceInstructions: 'Step over brass rail beside flower stand.',
      securityInstructions: null,
      shareCode: 'SCLOT202',
      item: 'Newspaper Bundle',
      qty: 5,
    },
    {
      name: 'Sunview Apartments',
      address: '88 Park Avenue, Tirupati',
      lat: 13.6342,
      lng: 79.4241,
      floor: '2',
      unit: '204',
      notes: 'Hang cloth bag on door handle.',
      nextVisitNote: 'Customer returned from travel — resume regular drop.',
      entranceInstructions: 'Keypad code 4820# on east lobby.',
      securityInstructions: 'Sign register if gate guard is on duty.',
      shareCode: 'SCSUN203',
      item: 'Organic Milk & Fruit Box',
      qty: 3,
    },
    {
      name: 'Sai Towers Block C',
      address: '19 Prakasam Rd, Tirupati',
      lat: 13.6365,
      lng: 79.4202,
      floor: '1',
      unit: 'Reception',
      notes: 'Place wrapped parcels on reception rack.',
      nextVisitNote: null,
      entranceInstructions: 'Ramp access on right side of main gate.',
      securityInstructions: 'Drop-off OTP unnecessary before 07:00.',
      shareCode: 'SCSAI204',
      item: 'Meal Subscription Box',
      qty: 3,
    },
    {
      name: 'Banyan Courtyard Homes',
      address: '7 Temple East St, Tirupati',
      lat: 13.6326,
      lng: 79.4158,
      floor: null,
      unit: 'Villa 4',
      notes: 'Leave dry on verandah bench.',
      nextVisitNote: null,
      entranceInstructions: 'Wooden latch opens inward.',
      securityInstructions: null,
      shareCode: 'SCBAN205',
      item: 'Daily Express',
      qty: 1,
    },
  ];

  const createdLocs = [];
  const createdSubs = [];
  for (const s of stopsSpec) {
    const loc = await db.deliveryLocation.create({
      data: {
        name: s.name,
        address: s.address,
        latitude: s.lat,
        longitude: s.lng,
        floor: s.floor,
        unit: s.unit,
        notes: s.notes,
        nextVisitNote: s.nextVisitNote,
        entranceInstructions: s.entranceInstructions,
        securityInstructions: s.securityInstructions,
        shareCode: s.shareCode,
        status: 'ACTIVE',
        createdById: user.id,
      },
    });
    const sub = await db.subscription.create({
      data: {
        deliveryLocationId: loc.id,
        customerId: s.name,
        productType: s.item,
        quantity: s.qty,
        frequency: 'DAILY',
        status: 'ACTIVE',
      },
    });
    createdLocs.push(loc);
    createdSubs.push(sub);
  }

  const osrm = await fetchOsrmGeometry([
    depot,
    ...stopsSpec.map((s) => ({ lat: s.lat, lng: s.lng })),
    depot,
  ]);

  const route = await db.route.create({
    data: {
      name: 'Morning Paper Beat — Zone A',
      shareCode: 'SHOW2026',
      status: 'ACTIVE',
      createdById: user.id,
      approvedById: user.id,
    },
  });

  const version = await db.routeVersion.create({
    data: {
      routeId: route.id,
      versionNumber: 1,
      startLocationName: depot.name,
      startLatitude: depot.lat,
      startLongitude: depot.lng,
      endLocationName: depot.name,
      endLatitude: depot.lat,
      endLongitude: depot.lng,
      totalDistance: osrm.distance,
      estimatedDuration: Math.round(osrm.duration),
      routeGeometry: osrm.geometry,
    },
  });

  for (let i = 0; i < createdLocs.length; i++) {
    await db.routeStop.create({
      data: {
        routeVersionId: version.id,
        deliveryLocationId: createdLocs[i].id,
        sequence: i + 1,
        distanceFromPrevious: osrm.legs[i]?.distance ?? 780,
        durationFromPrevious: Math.round(osrm.legs[i]?.duration ?? 140),
      },
    });
  }

  // Completed historical run so Delivery History & Reports show real completed metrics.
  const started = new Date(Date.now() - 1000 * 60 * 60 * 24);
  const ended = new Date(started.getTime() + 1000 * 60 * 24);
  const pastRun = await db.routeRun.create({
    data: {
      routeVersionId: version.id,
      driverId: user.id,
      status: 'COMPLETED',
      startedAt: started,
      endedAt: ended,
      startLatitude: depot.lat,
      startLongitude: depot.lng,
    },
  });

  for (let i = 0; i < createdSubs.length; i++) {
    await db.delivery.create({
      data: {
        routeVersionId: version.id,
        routeRunId: pastRun.id,
        subscriptionId: createdSubs[i].id,
        status: i === 4 ? 'SKIPPED' : 'DELIVERED',
        quantity: i === 4 ? 0 : createdSubs[i].quantity,
        reason: i === 4 ? 'Road maintenance' : null,
        notes: i === 0 ? 'Delivered cleanly at side gate' : null,
        timestamp: new Date(started.getTime() + (i + 1) * 180000),
        latitude: stopsSpec[i].lat,
        longitude: stopsSpec[i].lng,
        recordedDistance: 12,
      },
    });
  }

  return { user, route, pastRun };
}

async function waitForMapTiles(page, ms = 2200) {
  await page.waitForTimeout(ms);
}

async function main() {
  if (process.argv.includes('--cleanup')) {
    await cleanupShowcase();
    await db.$disconnect();
    console.log('Showcase database records cleaned.');
    return;
  }

  mkdirSync(OUT_DIR, { recursive: true });
  rmSync(VIDEO_TMP, { recursive: true, force: true });
  mkdirSync(VIDEO_TMP, { recursive: true });

  console.log('1/5 Setting up showcase data + OSRM road geometry...');
  const { route, pastRun } = await setupShowcase();

  console.log('2/5 Booting local Next.js server on', BASE);
  const port = new URL(BASE).port || '3099';
  const nextBin = resolve(WEB_ROOT, 'node_modules', 'next', 'dist', 'bin', 'next');
  const server = spawn(process.execPath, [nextBin, 'start', '-p', port], {
    cwd: WEB_ROOT,
    env: { ...process.env, NODE_ENV: 'production' },
    stdio: 'ignore',
  });

  let browser;
  try {
    await waitForServer(BASE);
    browser = await chromium.launch({ channel: 'chrome', headless: true });

    // --- Public pages first (signed out) ---
    console.log('3/5 Capturing public screens (/login, /download-app)...');
    const pubCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const pubPage = await pubCtx.newPage();

    await pubPage.goto(`${BASE}/login`, { waitUntil: 'networkidle' });
    await pubPage.waitForTimeout(600);
    await pubPage.screenshot({ path: resolve(OUT_DIR, '01-login.png') });

    await pubPage.goto(`${BASE}/download-app`, { waitUntil: 'networkidle' });
    await pubPage.waitForTimeout(800);
    await pubPage.screenshot({ path: resolve(OUT_DIR, '10-download-app.png') });
    await pubCtx.close();

    // --- Desktop signed-in tour WITH continuous video recording ---
    console.log('4/5 Capturing signed-in desktop screenshots + recording tour video...');
    const deskCtx = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      permissions: ['geolocation'],
      geolocation: { latitude: 13.6279, longitude: 79.4184, accuracy: 8 },
      recordVideo: { dir: VIDEO_TMP, size: { width: 1440, height: 900 } },
    });
    const page = await deskCtx.newPage();

    // Sign in visibly for the tour video
    await page.goto(`${BASE}/login`, { waitUntil: 'networkidle' });
    await page.locator('input[name="email"]').fill(SHOWCASE_EMAIL);
    await page.locator('input[name="password"]').fill(SHOWCASE_PASSWORD);
    await page.waitForTimeout(450);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.waitForURL(`${BASE}/`, { timeout: 25000 });
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(900);
    await page.screenshot({ path: resolve(OUT_DIR, '02-home-dashboard.png') });

    // Locations list
    await page.goto(`${BASE}/locations`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(900);
    await page.screenshot({ path: resolve(OUT_DIR, '03-locations.png') });

    // Create route from active locations
    await page.goto(`${BASE}/routes/new`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(900);
    await page.screenshot({ path: resolve(OUT_DIR, '04-new-route-builder.png') });

    // Route details + MapLibre + OSM + OSRM polyline + Share card
    await page.goto(`${BASE}/routes/${route.id}`, { waitUntil: 'networkidle' });
    await waitForMapTiles(page, 2600);
    await page.screenshot({ path: resolve(OUT_DIR, '05-route-detail-osm-osrm.png') });

    // Memorize console + route map
    await page.goto(`${BASE}/routes/${route.id}/memorize`, { waitUntil: 'networkidle' });
    await waitForMapTiles(page, 2400);
    await page.screenshot({ path: resolve(OUT_DIR, '06-memorize-flashcards.png') });

    // Toggle Quiz mode briefly in the video tour
    const quizBtn = page.getByRole('button', { name: /Test my memory/i });
    if (await quizBtn.count()) {
      await quizBtn.click();
      await page.waitForTimeout(1000);
      await page.getByRole('button', { name: /Reveal/i }).click().catch(() => {});
      await page.waitForTimeout(700);
    }

    // Start Route screen (pre-start MapLibre + OpenStreetMap + OSRM preview)
    await page.goto(`${BASE}/routes/${route.id}/run`, { waitUntil: 'networkidle' });
    await waitForMapTiles(page, 2500);
    await page.screenshot({ path: resolve(OUT_DIR, '07-start-route-prestart.png') });

    // Start run for live navigation frame in video + mobile capture
    await page.getByRole('button', { name: /Start run/i }).click();
    await page.getByText('Run in progress').waitFor({ timeout: 25000 });
    await page.waitForLoadState('networkidle');
    await waitForMapTiles(page, 2600);
    await page.screenshot({ path: resolve(OUT_DIR, '08-live-run-desktop.png') });

    // Completed run report
    await page.goto(`${BASE}/delivery-history/runs/${pastRun.id}`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(1200);
    await page.screenshot({ path: resolve(OUT_DIR, '09-delivery-report.png') });

    // Delivery reports summary
    await page.goto(`${BASE}/reports`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(1000);
    await page.screenshot({ path: resolve(OUT_DIR, '09b-reports.png') });

    const videoObj = page.video();
    await deskCtx.close();

    // --- Mobile-viewport capture of the Live Delivery Console ---
    console.log('5/5 Capturing mobile-viewport (390x844) live RunMap screen & encoding MP4...');
    const mobCtx = await browser.newContext({
      ...devices['iPhone 13'],
      permissions: ['geolocation'],
      geolocation: { latitude: 13.6287, longitude: 79.4191, accuracy: 6 },
    });
    const mob = await mobCtx.newPage();
    await mob.goto(`${BASE}/login`, { waitUntil: 'networkidle' });
    await mob.locator('input[name="email"]').fill(SHOWCASE_EMAIL);
    await mob.locator('input[name="password"]').fill(SHOWCASE_PASSWORD);
    await mob.getByRole('button', { name: 'Sign in' }).click();
    await mob.waitForURL(`${BASE}/`, { timeout: 25000 });
    await mob.goto(`${BASE}/routes/${route.id}/run`, { waitUntil: 'networkidle' });
    await waitForMapTiles(mob, 2600);
    await mob.screenshot({ path: resolve(OUT_DIR, '08b-live-run-mobile.png') });
    await mobCtx.close();

    // Save Playwright recorded WebM video tour directly for LinkedIn
    if (videoObj) {
      const webmPath = await videoObj.path();
      const videoOut = resolve(OUT_DIR, 'easydel-website-tour.webm');
      if (existsSync(webmPath)) {
        copyFileSync(webmPath, videoOut);
        console.log('Video tour saved:', videoOut);
      }
    }
    rmSync(VIDEO_TMP, { recursive: true, force: true });

    console.log('\nDone! LinkedIn screenshots & video saved under:\n ', OUT_DIR);
  } finally {
    if (browser) await browser.close().catch(() => {});
    server.kill('SIGTERM');
    await cleanupShowcase().catch((e) => console.error('Cleanup error:', e));
    await db.$disconnect();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
