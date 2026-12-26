import Link from 'next/link';
import { MapPinOff } from 'lucide-react';

export const metadata = { title: 'Page not found — EasyDel' };

/*
 * The body colour is set by a utility class, so Next's default 404 (which
 * paints its own white page) looked like a different site with no way back.
 */
export default function NotFound() {
  return (
    <main className="flex min-h-dvh items-center justify-center p-6">
      <div className="w-full max-w-sm text-center">
        <MapPinOff className="mx-auto h-8 w-8 text-accent" aria-hidden />
        <h1 className="mt-4 text-xl font-semibold text-ink">We can’t find that page</h1>
        <p className="mt-2 text-sm text-ink-dim">
          The link may be old, or the route or location may have been removed.
        </p>
        <div className="mt-6 grid gap-2">
          <Link
            href="/"
            className="btn inline-flex items-center justify-center rounded-lg bg-accent px-4 py-2.5 text-sm font-semibold text-accent-ink transition-colors hover:bg-accent-bright"
          >
            Go to home
          </Link>
          <Link
            href="/routes"
            className="btn inline-flex items-center justify-center rounded-lg bg-surface-2 px-4 py-2.5 text-sm font-medium text-ink ring-1 ring-inset ring-line-bright transition-colors hover:bg-panel-2"
          >
            My routes
          </Link>
        </div>
      </div>
    </main>
  );
}
