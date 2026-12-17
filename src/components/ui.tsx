import type { ReactNode } from 'react';

export function Card({ title, hint, action, children, className = '' }: { title?: string; hint?: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`rounded-xl border border-slate-200 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] ${className}`}>
      {title && (
        <header className="flex items-start justify-between gap-4 px-5 pt-4">
          <div>
            <h2 className="text-[13px] font-semibold tracking-tight text-slate-900">{title}</h2>
            {hint && <p className="mt-0.5 text-xs text-slate-500">{hint}</p>}
          </div>
          {action}
        </header>
      )}
      {children}
    </section>
  );
}

const TONES = {
  pass: 'bg-emerald-50 text-emerald-800 ring-emerald-600/20',
  fail: 'bg-rose-50 text-rose-800 ring-rose-600/20',
  warn: 'bg-amber-50 text-amber-900 ring-amber-600/25',
  info: 'bg-indigo-50 text-indigo-800 ring-indigo-600/20',
  neutral: 'bg-slate-100 text-slate-700 ring-slate-500/15',
} as const;

export function Badge({ tone = 'neutral', children, title }: { tone?: keyof typeof TONES; children: ReactNode; title?: string }) {
  return (
    <span title={title} className={`inline-flex items-center gap-1 whitespace-nowrap rounded-md px-1.5 py-0.5 text-[11px] font-medium ring-1 ring-inset ${TONES[tone]}`}>
      {children}
    </span>
  );
}

export const PassBadge = ({ pass }: { pass: boolean }) => <Badge tone={pass ? 'pass' : 'fail'}>{pass ? '✓ Pass' : '✗ Fail'}</Badge>;

/** Signed change with direction icon; colour says whether the change is good, never the sign alone. */
export function Delta({ value, unit, goodWhen, dp = 1 }: { value: number | null; unit: string; goodWhen: 'up' | 'down'; dp?: number }) {
  if (value === null) return <span className="text-xs text-slate-400">—</span>;
  const flat = Math.abs(value) < 10 ** -dp / 2;
  const good = flat ? null : value > 0 === (goodWhen === 'up');
  const cls = good === null ? 'text-slate-500' : good ? 'text-emerald-700' : 'text-rose-700';
  return (
    <span className={`inline-flex items-center gap-0.5 whitespace-nowrap text-xs font-medium ${cls}`}>
      <span aria-hidden>{flat ? '■' : value > 0 ? '▲' : '▼'}</span>
      {flat ? '0' : `${value > 0 ? '+' : '−'}${Math.abs(value).toFixed(dp)}`}
      {unit}
    </span>
  );
}

export function Segmented<T extends string>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode }[]; label: string }) {
  return (
    <div role="group" aria-label={label} className="inline-flex rounded-lg bg-slate-100 p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={o.value === value}
          onClick={() => onChange(o.value)}
          className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${o.value === value ? 'bg-white text-slate-900 shadow-sm ring-1 ring-slate-200' : 'text-slate-600 hover:text-slate-900'}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Select({ value, onChange, options, label }: { value: string; onChange: (v: string) => void; options: { value: string; label: string }[]; label: string }) {
  return (
    <label className="inline-flex items-center gap-1.5 text-xs text-slate-500">
      <span>{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)} className="rounded-lg border border-slate-200 bg-white py-1.5 pl-2 pr-7 text-xs font-medium text-slate-900 shadow-sm">
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

export const Dot = ({ color }: { color: string }) => <span aria-hidden className="inline-block size-2 shrink-0 rounded-full" style={{ background: color }} />;

export const Sha = ({ children }: { children: string }) => <code className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[11px] text-slate-700">{children}</code>;
