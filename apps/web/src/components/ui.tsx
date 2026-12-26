import Link from 'next/link';
import { ChevronLeft } from 'lucide-react';
import type { CSSProperties, ReactNode } from 'react';

/*
 * Shared presentational primitives for the operations console.
 *
 * Contrast floor: `ink-dim` (#9fb0c2 on #131b25 ≈ 7.2:1) is the lightest tone
 * permitted for text that carries meaning. `ink-faint` is for decoration and
 * placeholders only — never for a value the operator needs to read.
 *
 * Colours come exclusively from the semantic tokens in globals.css. No page
 * should reference a raw palette class like `slate-700`.
 */

export function PageHeader({
  title,
  subtitle,
  eyebrow,
  actions,
  back,
}: {
  title: string;
  subtitle?: string;
  eyebrow?: string;
  actions?: ReactNode;
  /** The page one level up. Set on every page that is not in the main menu. */
  back?: { href: string; label: string };
}) {
  return (
    <header className="relative flex flex-wrap items-end justify-between gap-4 border-b border-line pb-5">
      <div className="min-w-0">
        {back && (
          <Link
            href={back.href}
            className="btn -ml-1 mb-2 flex w-fit items-center gap-1 rounded-lg pr-2 text-sm font-medium text-ink-dim transition-colors hover:text-ink"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden />
            {back.label}
          </Link>
        )}
        {eyebrow && (
          <p className="eyebrow mb-2 inline-flex items-center gap-2 text-accent">
            <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-accent" />
            {eyebrow}
          </p>
        )}
        <h1 className="text-xl font-semibold tracking-tight text-ink sm:text-2xl">{title}</h1>
        {subtitle && <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-ink-dim">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

export function Card({
  children,
  className = '',
  title,
  description,
  aside,
}: {
  children: ReactNode;
  className?: string;
  title?: string;
  description?: string;
  aside?: ReactNode;
}) {
  return (
    <section
      className={`overflow-hidden rounded-xl border border-line bg-panel/95 shadow-[0_1px_0_0_rgba(255,255,255,0.04)_inset,0_12px_32px_-16px_rgba(0,0,0,0.75)] backdrop-blur-sm transition-colors ${className}`}
    >
      {(title || description || aside) && (
        <header className="flex flex-wrap items-start justify-between gap-3 border-b border-line bg-panel-2/40 px-5 py-4">
          <div className="min-w-0">
            {title && <h2 className="text-sm font-semibold tracking-tight text-ink">{title}</h2>}
            {description && <p className="mt-1 text-sm text-ink-dim">{description}</p>}
          </div>
          {aside}
        </header>
      )}
      {children}
    </section>
  );
}

const TONE_TEXT: Record<string, string> = {
  neutral: 'text-ink',
  positive: 'text-ok',
  warning: 'text-warn',
  critical: 'text-bad',
  info: 'text-info',
  accent: 'text-accent',
};

export function StatCard({
  label,
  value,
  hint,
  tone = 'neutral',
  live = false,
  href,
}: {
  label: string;
  value: number | string;
  hint?: string;
  tone?: keyof typeof TONE_TEXT;
  live?: boolean;
  href?: string;
}) {
  const inner = (
    <div className="group relative h-full overflow-hidden rounded-xl border border-line bg-panel/95 p-4 shadow-[0_1px_0_0_rgba(255,255,255,0.03)_inset] transition-all hover:border-line-bright hover:bg-panel-2/80">
      {/* Top hairline picks up the tone colour — a quiet way to code the tile. */}
      <span
        aria-hidden
        className={`absolute inset-x-0 top-0 h-px ${
          tone === 'neutral' ? 'bg-line-bright' : 'bg-current'
        } ${TONE_TEXT[tone]} opacity-80`}
      />
      <div className="flex items-center gap-1.5">
        <p className="eyebrow text-ink-faint">{label}</p>
        {live && (
          <span
            aria-label="live"
            className="live-dot ml-auto h-1.5 w-1.5 rounded-full bg-ok"
          />
        )}
      </div>
      <p className={`numeric mt-3 text-3xl font-semibold ${TONE_TEXT[tone]}`}>{value}</p>
      {hint && <p className="mt-1 text-xs text-ink-dim">{hint}</p>}
    </div>
  );

  if (href) {
    return (
      <Link href={href} className="block h-full rounded-xl focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
        {inner}
      </Link>
    );
  }
  return inner;
}

/*
 * Status badge. Every lifecycle and delivery status maps to one of four
 * signals so a scan of the page reads as a signal board: green good, amber
 * waiting, red wrong, grey inert.
 */
const BADGE_TONES: Record<string, string> = {
  ACTIVE: 'bg-ok-dim text-ok ring-ok/30',
  DELIVERED: 'bg-ok-dim text-ok ring-ok/30',
  APPROVED: 'bg-ok-dim text-ok ring-ok/30',
  RESOLVED: 'bg-ok-dim text-ok ring-ok/30',
  PAUSED: 'bg-warn-dim text-warn ring-warn/30',
  PENDING: 'bg-warn-dim text-warn ring-warn/30',
  PENDING_REVIEW: 'bg-warn-dim text-warn ring-warn/30',
  IN_PROGRESS: 'bg-info-dim text-info ring-info/30',
  MOVED: 'bg-info-dim text-info ring-info/30',
  CANCELLED: 'bg-bad-dim text-bad ring-bad/30',
  FAILED: 'bg-bad-dim text-bad ring-bad/30',
  OPEN: 'bg-bad-dim text-bad ring-bad/30',
  DRAFT: 'bg-idle-dim text-idle ring-idle/25',
  SKIPPED: 'bg-idle-dim text-idle ring-idle/25',
  ARCHIVED: 'bg-idle-dim text-idle ring-idle/25',
  EXPIRED: 'bg-idle-dim text-idle ring-idle/25',
  ADMIN: 'bg-accent-dim/40 text-accent ring-accent/30',
  MENTOR: 'bg-info-dim text-info ring-info/30',
  DELIVERY_AGENT: 'bg-idle-dim text-idle ring-idle/25',
};

export function Badge({ children }: { children: string }) {
  const tone = BADGE_TONES[children] ?? 'bg-idle-dim text-idle ring-idle/25';
  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-2 py-0.5 font-mono text-[0.6875rem] uppercase tracking-wider ring-1 ring-inset ${tone}`}
    >
      <span aria-hidden className="h-1 w-1 rounded-full bg-current" />
      {children.replace(/_/g, ' ')}
    </span>
  );
}

export function Table({ head, children }: { head: string[]; children: ReactNode }) {
  /*
   * Below 640px each row becomes a card and every cell prints its own column
   * heading (see `table.stacked-table` in globals.css) — a seven-column table
   * is otherwise only readable by dragging it sideways.
   *
   * The headings travel to CSS as custom properties on the <table> rather than
   * as an attribute on each cell. That keeps the markup identical at every
   * width, works whatever shape a page's row children take, and meant no
   * calling page had to change.
   *
   * JSON.stringify is what quotes the value: `content` needs a CSS string, and
   * it escapes any quote inside a heading the same way CSS does.
   */
  const columnLabels = Object.fromEntries(
    head.map((h, i) => [`--col-${i + 1}`, JSON.stringify(h ?? '')]),
  ) as CSSProperties;

  return (
    <div className="overflow-x-auto">
      <table className="stacked-table w-full border-collapse text-sm" style={columnLabels}>
        <thead>
          <tr className="border-b border-line bg-panel-2 text-left">
            {head.map((h) => (
              <th key={h} scope="col" className="eyebrow whitespace-nowrap px-5 py-3 text-ink-faint">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-line/70 text-ink-dim">{children}</tbody>
      </table>
    </div>
  );
}

export function Row({ children }: { children: ReactNode }) {
  return <tr className="align-top transition-colors hover:bg-panel-2/60">{children}</tr>;
}

export function Td({
  children,
  className = '',
  colSpan,
}: {
  children?: ReactNode;
  className?: string;
  colSpan?: number;
}) {
  return (
    <td colSpan={colSpan} className={`px-5 py-3 ${className}`}>
      {children}
    </td>
  );
}

export function EmptyState({ message, hint }: { message: string; hint?: string }) {
  return (
    <div className="px-5 py-14 text-center">
      {/* Dashed square reads as "slot with nothing in it" rather than an error. */}
      <div
        aria-hidden
        className="mx-auto mb-4 h-10 w-10 rounded-lg border border-dashed border-line-bright"
      />
      <p className="text-sm font-medium text-ink">{message}</p>
      {hint && <p className="mx-auto mt-1 max-w-sm text-sm text-ink-dim">{hint}</p>}
    </div>
  );
}

const BUTTON_VARIANTS = {
  primary:
    'bg-accent text-accent-ink hover:bg-accent-bright focus-visible:outline-accent font-semibold',
  secondary:
    'bg-surface-2 text-ink ring-1 ring-inset ring-line-bright hover:bg-panel-2 hover:ring-ink-faint focus-visible:outline-ink-faint',
  danger:
    'bg-bad-dim text-bad ring-1 ring-inset ring-bad/40 hover:bg-bad hover:text-surface focus-visible:outline-bad',
  ghost: 'text-ink-dim hover:bg-panel-2 hover:text-ink focus-visible:outline-ink-faint',
};

export function Button({
  children,
  variant = 'primary',
  type = 'submit',
  name,
  value,
  className = '',
  title,
  ...props
}: {
  children: ReactNode;
  variant?: keyof typeof BUTTON_VARIANTS;
  type?: 'submit' | 'button';
  name?: string;
  value?: string;
  className?: string;
  title?: string;
} & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type={type}
      name={name}
      value={value}
      title={title}
      {...props}
      // `btn` carries the 44px touch minimum on coarse pointers only.
      className={`btn inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-sm transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 ${BUTTON_VARIANTS[variant]} ${className}`}
    >
      {children}
    </button>
  );
}

export function Field({
  label,
  name,
  type = 'text',
  required,
  defaultValue,
  placeholder,
  hint,
  step,
  min,
  max,
  autoComplete,
  inputMode,
  maxLength,
  className = '',
}: {
  label: string;
  name: string;
  type?: string;
  required?: boolean;
  defaultValue?: string | number;
  placeholder?: string;
  hint?: string;
  step?: string;
  min?: string | number;
  max?: string | number;
  autoComplete?: string;
  inputMode?: 'text' | 'numeric' | 'email' | 'tel';
  maxLength?: number;
  className?: string;
}) {
  return (
    <label className="block">
      <span className="mb-1.5 flex items-baseline gap-1 text-sm font-medium text-ink">
        {label}
        {required && (
          <span className="text-accent" aria-hidden>
            *
          </span>
        )}
      </span>
      <input
        name={name}
        type={type}
        step={step}
        min={min}
        max={max}
        required={required}
        defaultValue={defaultValue}
        placeholder={placeholder}
        autoComplete={autoComplete}
        inputMode={inputMode}
        maxLength={maxLength}
        className={`field ${className}`}
      />
      {hint && <span className="mt-1.5 block text-xs text-ink-dim">{hint}</span>}
    </label>
  );
}

export function TextArea({
  label,
  name,
  defaultValue,
  placeholder,
  rows = 3,
}: {
  label: string;
  name: string;
  defaultValue?: string;
  placeholder?: string;
  rows?: number;
}) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-medium text-ink">{label}</span>
      <textarea
        name={name}
        rows={rows}
        defaultValue={defaultValue}
        placeholder={placeholder}
        className="field resize-y"
      />
    </label>
  );
}

export function Select({
  label,
  name,
  options,
  defaultValue,
}: {
  label: string;
  name: string;
  options: { value: string; label: string }[];
  defaultValue?: string;
}) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-medium text-ink">{label}</span>
      <select name={name} defaultValue={defaultValue} className="field">
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

/** Inline banner, used to state plainly when something is not yet wired up. */
export function Notice({
  children,
  tone = 'info',
}: {
  children: ReactNode;
  tone?: 'info' | 'warning';
}) {
  const tones = {
    info: 'bg-info-dim/50 text-ink ring-info/25 before:bg-info',
    warning: 'bg-warn-dim/50 text-ink ring-warn/25 before:bg-warn',
  };
  return (
    <div
      className={`relative overflow-hidden rounded-lg px-4 py-3 pl-5 text-sm ring-1 ring-inset before:absolute before:inset-y-0 before:left-0 before:w-1 before:content-[''] ${tones[tone]}`}
    >
      {children}
    </div>
  );
}

/** Horizontal strip of figures — the console's summary bar. */
export function MetricStrip({
  items,
}: {
  items: { label: string; value: string; tone?: keyof typeof TONE_TEXT }[];
}) {
  return (
    <div className="grid grid-cols-2 gap-px bg-line lg:grid-cols-4">
      {items.map((m) => (
        <div key={m.label} className="bg-panel px-5 py-4">
          <p className="eyebrow text-ink-faint">{m.label}</p>
          <p className={`numeric mt-2 text-xl font-semibold ${TONE_TEXT[m.tone ?? 'neutral']}`}>
            {m.value}
          </p>
        </div>
      ))}
    </div>
  );
}

/* ----------------------------------------------------------- formatters --- */

export function metres(m?: number | null) {
  if (m == null) return '—';
  return m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m)} m`;
}

export function duration(s?: number | null) {
  if (s == null) return '—';
  const h = Math.floor(s / 3600);
  const min = Math.round((s % 3600) / 60);
  return h > 0 ? `${h}h ${min}m` : `${min}m`;
}

export function when(d?: Date | null) {
  if (!d) return '—';
  return new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(d);
}

/** Coordinates in the console's monospace convention. */
export function coords(lat: number, lng: number) {
  return `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
}
