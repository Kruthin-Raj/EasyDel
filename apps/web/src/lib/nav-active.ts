/** The five destinations a rider uses every day, pinned to the phone's bottom bar. */
export type QuickTab = 'home' | 'routes' | 'deliver' | 'record' | 'more';

/** Which bottom-bar tab a page belongs to. */
export function quickTabFor(pathname: string): QuickTab {
  if (pathname === '/') return 'home';
  if (pathname === '/deliver' || /^\/routes\/[^/]+\/run$/.test(pathname)) return 'deliver';
  if (/^\/(routes|share)(\/|$)/.test(pathname)) return 'routes';
  if (/^\/(record|training-routes)(\/|$)/.test(pathname)) return 'record';
  return 'more';
}

/** The menu entry to highlight: the most specific match, compared by whole segments. */
export function activeNavHref(pathname: string, hrefs: readonly string[]): string | undefined {
  if (quickTabFor(pathname) === 'deliver' && hrefs.includes('/deliver')) return '/deliver';
  return hrefs
    .filter((href) => pathname === href || (href !== '/' && pathname.startsWith(`${href}/`)))
    .sort((a, b) => b.length - a.length)[0];
}
