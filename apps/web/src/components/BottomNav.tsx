'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { CircleDot, House, Menu, Play, Route as RouteIcon } from 'lucide-react';
import { quickTabFor, type QuickTab } from '@/lib/nav-active';

const TABS: { id: QuickTab; label: string; href: string; icon: typeof House }[] = [
  { id: 'home', label: 'Home', href: '/', icon: House },
  { id: 'routes', label: 'Routes', href: '/routes', icon: RouteIcon },
  { id: 'deliver', label: 'Deliver', href: '/deliver', icon: Play },
  { id: 'record', label: 'Record', href: '/record', icon: CircleDot },
];

/*
 * Phone-only tab bar, within thumb reach. It sits in the page's flex column
 * instead of floating over it, so it can never cover a delivery button.
 */
export default function BottomNav({ onMore, moreOpen }: { onMore: () => void; moreOpen: boolean }) {
  const current = quickTabFor(usePathname());

  const item = (active: boolean) =>
    `flex min-h-14 w-full flex-col items-center justify-center gap-1 text-xs font-medium transition-colors ${
      active ? 'text-accent' : 'text-ink-dim hover:text-ink'
    }`;

  return (
    <nav
      aria-label="Quick"
      className="z-30 shrink-0 border-t border-line bg-surface-2 pb-[env(safe-area-inset-bottom)] lg:hidden"
    >
      <ul className="grid grid-cols-5">
        {TABS.map((tab) => (
          <li key={tab.id}>
            <Link
              href={tab.href}
              aria-current={current === tab.id ? 'page' : undefined}
              className={item(current === tab.id)}
            >
              <tab.icon className="h-5 w-5" aria-hidden />
              {tab.label}
            </Link>
          </li>
        ))}
        <li>
          <button
            type="button"
            onClick={onMore}
            aria-haspopup="true"
            aria-expanded={moreOpen}
            className={item(current === 'more')}
          >
            <Menu className="h-5 w-5" aria-hidden />
            More
          </button>
        </li>
      </ul>
    </nav>
  );
}
