/**
 * Small UI primitives in the shadcn/ui style (same anatomy and class
 * conventions), written directly on Tailwind so the plugin ships without the
 * Radix dependency tree.
 */
import { Check, Copy } from 'lucide-react';
import { useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import type { LiveStatus, RunPhase } from '../../shared/run-state';
import { cn } from '../lib/format';
import { RUN_PHASE, STATUS } from '../lib/status';

export function Card({ className, children }: { className?: string; children: ReactNode }) {
  return <section className={cn('rounded-xl border border-line bg-surface', className)}>{children}</section>;
}

export function CardHeader({
  title,
  subtitle,
  action,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <header className="flex items-start justify-between gap-3 px-4 pt-4 pb-2">
      <div className="min-w-0">
        <h2 className="text-sm font-semibold text-ink">{title}</h2>
        {subtitle && <p className="mt-0.5 text-xs text-ink-2">{subtitle}</p>}
      </div>
      {action}
    </header>
  );
}

type Variant = 'default' | 'accent' | 'outline' | 'ghost' | 'danger';

export function Button({
  variant = 'outline',
  size = 'md',
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: 'sm' | 'md' }) {
  return (
    <button
      {...props}
      className={cn(
        'inline-flex items-center justify-center gap-1.5 rounded-md font-medium whitespace-nowrap transition-colors',
        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
        'disabled:cursor-not-allowed disabled:opacity-45',
        size === 'sm' ? 'h-7 px-2.5 text-xs' : 'h-9 px-3.5 text-sm',
        variant === 'default' && 'bg-ink text-surface hover:opacity-90',
        variant === 'accent' && 'bg-accent text-white hover:opacity-90',
        variant === 'outline' && 'border border-line bg-surface text-ink hover:bg-surface-2',
        variant === 'ghost' && 'text-ink-2 hover:bg-surface-2 hover:text-ink',
        variant === 'danger' && 'bg-[var(--st-failed)] text-white hover:opacity-90',
        className,
      )}
    />
  );
}

export function Badge({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-1 rounded-md border border-line px-1.5 py-0.5 text-[11px] text-ink-2', className)}>
      {children}
    </span>
  );
}

/** Status shown as icon + label; the color sits on the icon, never on the text. */
export function StatusBadge({ status, compact }: { status: LiveStatus; compact?: boolean }) {
  const meta = STATUS[status];
  const Icon = meta.icon;
  return (
    <span className="inline-flex items-center gap-1.5 text-xs whitespace-nowrap text-ink">
      <Icon
        size={14}
        strokeWidth={2.25}
        style={{ color: meta.color }}
        className={cn(status === 'running' && 'animate-spin [animation-duration:2.5s]')}
        aria-hidden
      />
      {!compact && meta.label}
      {compact && <span className="sr-only">{meta.label}</span>}
    </span>
  );
}

export function PhaseBadge({ phase }: { phase: RunPhase }) {
  const meta = RUN_PHASE[phase];
  const Icon = meta.icon;
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-2.5 py-1 text-xs font-semibold tracking-wide text-ink uppercase">
      <Icon size={14} strokeWidth={2.5} style={{ color: meta.color }} className={cn(phase === 'running' && 'pulse')} aria-hidden />
      {meta.label}
    </span>
  );
}

export function Swatch({ color, className }: { color: string; className?: string }) {
  return <span className={cn('inline-block size-2.5 shrink-0 rounded-[3px]', className)} style={{ background: color }} aria-hidden />;
}

export function Input(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      {...props}
      className={cn(
        'h-8 rounded-md border border-line bg-surface px-2.5 text-sm text-ink placeholder:text-ink-3',
        'focus-visible:outline-2 focus-visible:outline-accent',
        props.className,
      )}
    />
  );
}

export function Select<T extends string>({
  value,
  onChange,
  options,
  label,
  className,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string }[];
  label: string;
  className?: string;
}) {
  return (
    <select
      aria-label={label}
      value={value}
      onChange={(e) => onChange(e.target.value as T)}
      className={cn(
        'h-8 rounded-md border border-line bg-surface px-2 text-sm text-ink focus-visible:outline-2 focus-visible:outline-accent',
        className,
      )}
    >
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

export function Segmented<T extends string | number>({
  value,
  onChange,
  options,
  label,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string }[];
  label: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-md border border-line bg-surface-2 p-0.5">
      {options.map((o) => (
        <button
          key={String(o.value)}
          role="radio"
          aria-checked={o.value === value}
          onClick={() => onChange(o.value)}
          className={cn(
            'h-6 rounded px-2 text-xs font-medium',
            o.value === value ? 'bg-surface text-ink shadow-sm' : 'text-ink-2 hover:text-ink',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function CopyButton({ text, label = 'Copy' }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <Button
      size="sm"
      variant="ghost"
      onClick={() => {
        void navigator.clipboard.writeText(text).then(() => {
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        });
      }}
    >
      {done ? <Check size={13} /> : <Copy size={13} />}
      {done ? 'Copied' : label}
    </Button>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="px-4 py-10 text-center text-sm text-ink-2">{children}</div>;
}

export function Dialog({
  open,
  onClose,
  title,
  children,
  footer,
  size = 'sm',
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  size?: 'sm' | 'lg';
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      aria-labelledby={titleId}
      className={cn(
        // overflow-hidden: browsers give a modal dialog overflow:auto; only the body below scrolls, so the
        // title and footer cannot scroll away and leave an empty band.
        'm-auto max-h-[calc(100vh-2rem)] flex-col overflow-hidden rounded-xl border border-line bg-surface p-0 text-ink shadow-xl open:flex',
        size === 'lg' ? 'w-[min(680px,94vw)]' : 'w-[min(440px,92vw)]',
      )}
    >
      {/* The title stays put; only the body scrolls. */}
      <h2 id={titleId} className="shrink-0 border-b border-line px-5 py-3.5 text-base font-semibold">
        {title}
      </h2>
      <div className="min-h-0 flex-1 overflow-y-auto px-5 pt-3 pb-5 text-sm text-ink-2">{children}</div>
      {footer && <div className="flex shrink-0 justify-end gap-2 border-t border-line px-5 py-3">{footer}</div>}
    </dialog>
  );
}

/** A label/value list for configuration-like data. */
export function KeyValues({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-[minmax(110px,auto)_1fr] gap-x-4 gap-y-1.5 text-sm">
      {items.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-ink-2">{k}</dt>
          <dd className="min-w-0 truncate text-ink tabular">{v ?? '–'}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Th({
  children,
  onClick,
  sorted,
  className,
}: {
  children?: ReactNode;
  onClick?: () => void;
  sorted?: 'asc' | 'desc' | false;
  className?: string;
}) {
  return (
    <th
      scope="col"
      aria-sort={sorted === 'asc' ? 'ascending' : sorted === 'desc' ? 'descending' : undefined}
      className={cn('px-3 py-2 text-left text-[11px] font-medium tracking-wide whitespace-nowrap text-ink-2 uppercase', className)}
    >
      {onClick ? (
        <button onClick={onClick} className="inline-flex items-center gap-1 uppercase hover:text-ink">
          {children}
          <span aria-hidden className="text-ink-3">
            {sorted === 'asc' ? '▲' : sorted === 'desc' ? '▼' : ''}
          </span>
        </button>
      ) : (
        children
      )}
    </th>
  );
}
