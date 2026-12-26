import Link from 'next/link';
import { redirect } from 'next/navigation';
import { BookOpen, MapPin, Play } from 'lucide-react';
import { db } from '@/lib/db';
import { requireUser } from '@/lib/auth';
import { routeWhere } from '@/lib/scope';
import { Card, EmptyState, PageHeader } from '@/components/ui';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Deliver — EasyDel' };

/** One tap to deliver: resumes the open round, or asks which route to start. */
export default async function DeliverPage() {
  const user = await requireUser();

  const activeRun = await db.routeRun.findFirst({
    where: { driverId: user.id, status: 'IN_PROGRESS' },
    orderBy: { startedAt: 'desc' },
    select: { routeVersion: { select: { routeId: true } } },
  });
  if (activeRun) redirect(`/routes/${activeRun.routeVersion.routeId}/run`);

  const routes = await db.route.findMany({
    where: { ...(await routeWhere(user)), status: { not: 'ARCHIVED' } },
    orderBy: { updatedAt: 'desc' },
    select: {
      id: true,
      name: true,
      versions: {
        orderBy: { versionNumber: 'desc' },
        take: 1,
        select: { _count: { select: { stops: true } } },
      },
    },
  });
  const ready = routes
    .map((r) => ({ id: r.id, name: r.name, stops: r.versions[0]?._count.stops ?? 0 }))
    .filter((r) => r.stops > 0);

  return (
    <>
      <PageHeader title="Deliver" subtitle="Which route are you delivering today?" />

      {ready.length === 0 ? (
        <Card>
          <EmptyState
            message="No routes to deliver yet."
            hint="Open a route with a share code, or record your round once to create one."
          />
          <div className="flex flex-wrap justify-center gap-2 px-5 pb-8">
            <Link
              href="/share"
              className="btn inline-flex items-center justify-center rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-accent-ink transition-colors hover:bg-accent-bright"
            >
              Join by code
            </Link>
            <Link
              href="/record"
              className="btn inline-flex items-center justify-center rounded-lg bg-surface-2 px-4 py-2 text-sm font-medium text-ink ring-1 ring-inset ring-line-bright transition-colors hover:bg-panel-2"
            >
              Record a route
            </Link>
          </div>
        </Card>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {ready.map((r) => (
            <li key={r.id} className="rounded-xl border border-line bg-panel p-4">
              <p className="break-anywhere font-semibold text-ink">{r.name}</p>
              <p className="mt-1 flex items-center gap-1 text-sm text-ink-dim">
                <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden />
                {r.stops} stop{r.stops === 1 ? '' : 's'}
              </p>
              <div className="mt-4 grid grid-cols-2 gap-2">
                <Link
                  href={`/routes/${r.id}/memorize`}
                  className="btn inline-flex items-center justify-center gap-1.5 rounded-lg bg-surface-2 px-3 py-2 text-sm font-medium text-ink ring-1 ring-inset ring-line-bright transition-colors hover:bg-panel-2"
                >
                  <BookOpen className="h-4 w-4" aria-hidden />
                  Memorize
                </Link>
                <Link
                  href={`/routes/${r.id}/run`}
                  className="btn inline-flex items-center justify-center gap-1.5 rounded-lg bg-accent px-3 py-2 text-sm font-semibold text-accent-ink transition-colors hover:bg-accent-bright"
                >
                  <Play className="h-4 w-4" aria-hidden />
                  Start
                </Link>
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
