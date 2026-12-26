'use client';

import Link from 'next/link';
import { useEffect } from 'react';
import { TriangleAlert } from 'lucide-react';

/** Shown inside the console, so the menu stays usable when one page fails. */
export default function ConsoleError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="mx-auto w-full max-w-sm py-16 text-center">
      <TriangleAlert className="mx-auto h-8 w-8 text-warn" aria-hidden />
      <h1 className="mt-4 text-xl font-semibold text-ink">This page didn’t load</h1>
      <p className="mt-2 text-sm text-ink-dim">
        Check your signal and try again. Anything you already saved is safe.
      </p>
      <div className="mt-6 grid gap-2">
        <button
          type="button"
          onClick={() => retry()}
          className="btn inline-flex items-center justify-center rounded-lg bg-accent px-4 py-2.5 text-sm font-semibold text-accent-ink transition-colors hover:bg-accent-bright"
        >
          Try again
        </button>
        <Link
          href="/"
          className="btn inline-flex items-center justify-center rounded-lg bg-surface-2 px-4 py-2.5 text-sm font-medium text-ink ring-1 ring-inset ring-line-bright transition-colors hover:bg-panel-2"
        >
          Go to home
        </Link>
      </div>
    </div>
  );
}
