import { NextResponse } from 'next/server';
import { getBearerUser } from '@/lib/auth';
import { syncMobileRuns, type SyncEntry, type SyncFinish } from '@/lib/mobile-sync';

export const maxDuration = 60;

/** Receives delivery outcomes the app queued on the road, possibly offline. */
export async function POST(request: Request) {
  const user = await getBearerUser(request);
  if (!user) {
    return NextResponse.json({ error: 'Please sign in to sync your deliveries.' }, { status: 401 });
  }

  let body: { entries?: SyncEntry[]; finished?: SyncFinish[] } | null;
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: 'Invalid sync payload.' }, { status: 400 });
  }

  const entries = Array.isArray(body?.entries) ? body.entries : [];
  const finished = Array.isArray(body?.finished) ? body.finished : [];
  return NextResponse.json(await syncMobileRuns(user.id, entries, finished));
}
