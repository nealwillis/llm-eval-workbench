import { useEffect, useRef, useState } from 'react';
import type { SuiteArtifact } from '../eval/types.ts';
import type { RunSummary } from '../eval/metrics.ts';
import { MODE_COLORS, MODEL_COLORS, ms, pct, usd } from '../lib/format.ts';

function useWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = useRef<T | null>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => setW(Math.floor(e.contentRect.width)));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

/** Push labels apart vertically so none overlap, keeping their order. */
function spread(ys: number[], gap: number, min: number, max: number): number[] {
  const order = ys.map((y, i) => ({ y, i })).sort((a, b) => a.y - b.y);
  for (let k = 1; k < order.length; k++) order[k].y = Math.max(order[k].y, order[k - 1].y + gap);
  const over = order.length ? order[order.length - 1].y - max : 0;
  if (over > 0) for (const o of order) o.y -= over;
  for (let k = order.length - 2; k >= 0; k--) order[k].y = Math.min(order[k].y, order[k + 1].y - gap);
  const out = new Array<number>(ys.length);
  for (const o of order) out[o.i] = Math.max(min, o.y);
  return out;
}

export type Summaries = Record<string, Record<string, RunSummary>>; // commit sha → model id → summary

/** Pass rate per model across commits, with the CI gate threshold and failed gates marked. */
export function PassRateChart({ artifact, summaries, selected, onSelect }: { artifact: SuiteArtifact; summaries: Summaries; selected: number; onSelect: (i: number) => void }) {
  const [ref, W] = useWidth<HTMLDivElement>();
  const H = 340;
  const m = { l: 44, r: 132, t: 18, b: 52 };
  const { commits, models, suite } = artifact;
  const all = commits.flatMap((c) => models.map((mo) => summaries[c.sha][mo.id].passRate));
  const lo = Math.max(0, Math.floor((Math.min(...all) - 0.05) * 10) / 10);
  const x = (i: number): number => m.l + ((W - m.l - m.r) * (i + 0.5)) / commits.length;
  const y = (v: number): number => m.t + (H - m.t - m.b) * (1 - (v - lo) / (1 - lo));
  const ticks: number[] = [];
  for (let t = lo; t <= 1.0001; t += 0.1) ticks.push(Math.round(t * 10) / 10);
  const last = commits.length - 1;
  const endY = spread(models.map((mo) => y(summaries[commits[last].sha][mo.id].passRate)), 15, m.t + 4, H - m.b);
  const band = (W - m.l - m.r) / commits.length;

  return (
    <div ref={ref} className="w-full">
      {W > 0 && (
        <svg width={W} height={H} role="img" aria-label="Pass rate by commit for each model">
          {ticks.map((t) => (
            <g key={t}>
              <line x1={m.l} x2={W - m.r} y1={y(t)} y2={y(t)} stroke="#e2e8f0" />
              <text x={m.l - 8} y={y(t) + 4} textAnchor="end" className="fill-slate-500 text-[11px]">
                {pct(t)}
              </text>
            </g>
          ))}
          <rect x={x(selected) - band / 2 + 4} y={m.t - 6} width={band - 8} height={H - m.t - m.b + 12} rx={6} fill="#eef2ff" />
          <line x1={m.l} x2={W - m.r} y1={y(suite.gate.threshold)} y2={y(suite.gate.threshold)} stroke="#be123c" strokeDasharray="5 4" strokeWidth={1.25} />
          <text x={m.l + 6} y={y(suite.gate.threshold) - 5} className="fill-rose-700 text-[10.5px] font-medium">
            CI gate {pct(suite.gate.threshold)}
          </text>

          {models.map((mo, mi) => {
            const pts = commits.map((c, i) => [x(i), y(summaries[c.sha][mo.id].passRate)] as const);
            return (
              <g key={mo.id}>
                <polyline points={pts.map((p) => p.join(',')).join(' ')} fill="none" stroke={MODEL_COLORS[mi]} strokeWidth={2} strokeLinejoin="round" />
                {pts.map(([px, py], i) => (
                  <circle key={i} cx={px} cy={py} r={i === selected ? 5 : 4} fill={MODEL_COLORS[mi]} stroke="#fff" strokeWidth={2}>
                    <title>{`${mo.label} @ ${commits[i].sha}: ${pct(summaries[commits[i].sha][mo.id].passRate, 1)}`}</title>
                  </circle>
                ))}
                <text x={W - m.r + 10} y={endY[mi] + 4} className="text-[11.5px] font-medium" fill={MODEL_COLORS[mi]}>
                  {mo.label} {pct(summaries[commits[last].sha][mo.id].passRate)}
                </text>
              </g>
            );
          })}

          {commits.map((c, i) => (
            <g key={c.sha}>
              <text x={x(i)} y={H - m.b + 22} textAnchor="middle" className={`font-mono text-[11px] ${i === selected ? 'fill-indigo-700 font-semibold' : 'fill-slate-600'}`}>
                {c.sha}
              </text>
              <text x={x(i)} y={H - m.b + 38} textAnchor="middle" className={`text-[10.5px] font-medium ${c.gate.passed ? 'fill-emerald-700' : 'fill-rose-700'}`}>
                {c.gate.passed ? '✓ gate passed' : '✗ gate failed'}
              </text>
              <rect x={x(i) - band / 2} y={0} width={band} height={H} fill="transparent" role="button" tabIndex={0} aria-label={`Select commit ${c.sha}`} onClick={() => onSelect(i)} onKeyDown={(e) => e.key === 'Enter' && onSelect(i)} style={{ cursor: 'pointer' }}>
                <title>{`${c.sha} — ${c.message}`}</title>
              </rect>
            </g>
          ))}
        </svg>
      )}
    </div>
  );
}

/** Accuracy vs. cost (log x), bubble area ∝ p95 latency. */
export function TradeoffChart({ artifact, row }: { artifact: SuiteArtifact; row: Record<string, RunSummary> }) {
  const [ref, W] = useWidth<HTMLDivElement>();
  const H = 280;
  const m = { l: 48, r: 24, t: 18, b: 44 };
  const { models } = artifact;
  const costs = models.map((mo) => row[mo.id].costPer1k);
  const lx0 = Math.floor(Math.log10(Math.min(...costs)));
  const lx1 = Math.ceil(Math.log10(Math.max(...costs)));
  const rates = models.map((mo) => row[mo.id].passRate);
  const lo = Math.max(0, Math.floor((Math.min(...rates) - 0.12) * 10) / 10);
  const x = (c: number): number => m.l + ((W - m.l - m.r) * (Math.log10(c) - lx0)) / (lx1 - lx0);
  const y = (v: number): number => m.t + (H - m.t - m.b) * (1 - (v - lo) / (1 - lo));
  const maxP95 = Math.max(...models.map((mo) => row[mo.id].p95LatencyMs));
  const xt: number[] = [];
  for (let e = lx0; e <= lx1; e++) xt.push(10 ** e);
  const yt: number[] = [];
  for (let t = lo; t <= 1.0001; t += 0.1) yt.push(Math.round(t * 10) / 10);

  return (
    <div ref={ref} className="w-full">
      {W > 0 && (
        <svg width={W} height={H} role="img" aria-label="Pass rate versus cost per thousand runs; bubble size is p95 latency">
          {yt.map((t) => (
            <g key={t}>
              <line x1={m.l} x2={W - m.r} y1={y(t)} y2={y(t)} stroke="#e2e8f0" />
              <text x={m.l - 8} y={y(t) + 4} textAnchor="end" className="fill-slate-500 text-[11px]">
                {pct(t)}
              </text>
            </g>
          ))}
          {xt.map((t) => (
            <g key={t}>
              <line x1={x(t)} x2={x(t)} y1={m.t} y2={H - m.b} stroke="#f1f5f9" />
              <text x={x(t)} y={H - m.b + 16} textAnchor="middle" className="fill-slate-500 text-[11px]">
                ${t >= 1 ? t : t.toFixed(2)}
              </text>
            </g>
          ))}
          <text x={(m.l + W - m.r) / 2} y={H - 6} textAnchor="middle" className="fill-slate-500 text-[11px]">
            Cost per 1K runs (log scale) · bubble area = p95 latency
          </text>
          {models.map((mo, i) => {
            const s = row[mo.id];
            const r = 8 + 20 * Math.sqrt(s.p95LatencyMs / maxP95);
            const cx = x(s.costPer1k);
            const tx = Math.max(m.l + 78, Math.min(W - m.r - 78, cx));
            return (
              <g key={mo.id}>
                <circle cx={cx} cy={y(s.passRate)} r={r} fill={MODEL_COLORS[i]} fillOpacity={0.16} stroke={MODEL_COLORS[i]} strokeWidth={2}>
                  <title>{`${mo.label}: ${pct(s.passRate, 1)} pass · ${usd(s.costPer1k)} / 1K · p95 ${ms(s.p95LatencyMs)}`}</title>
                </circle>
                <circle cx={cx} cy={y(s.passRate)} r={2.5} fill={MODEL_COLORS[i]} />
                <text x={tx} y={y(s.passRate) + r + 15} textAnchor="middle" className="text-[11.5px] font-semibold" fill={MODEL_COLORS[i]}>
                  {mo.label}
                </text>
                <text x={tx} y={y(s.passRate) + r + 29} textAnchor="middle" className="fill-slate-600 text-[10.5px]">
                  {pct(s.passRate)} · {usd(s.costPer1k)} · {ms(s.p95LatencyMs)}
                </text>
              </g>
            );
          })}
        </svg>
      )}
    </div>
  );
}

/** Failed cases per model, stacked by failure mode. Bars share one count scale. */
export function FailureBars({ artifact, row }: { artifact: SuiteArtifact; row: Record<string, RunSummary> }) {
  const { models, suite } = artifact;
  const totals = models.map((mo) => Object.values(row[mo.id].failureModes).reduce((a, b) => a + b, 0));
  const max = Math.max(1, ...totals);
  return (
    <div>
      <div className="space-y-3">
        {models.map((mo, mi) => (
          <div key={mo.id} className="grid grid-cols-[108px_1fr_64px] items-center gap-3">
            <span className="text-xs font-medium text-slate-700">{mo.label}</span>
            <div className="flex h-6 gap-0.5">
              {suite.failureModes.map((fm, fi) => {
                const n = row[mo.id].failureModes[fm.id] ?? 0;
                if (!n) return null;
                return (
                  <div key={fm.id} title={`${mo.label} — ${fm.label}: ${n}`} className="flex items-center justify-center rounded-[3px] text-[11px] font-semibold text-white" style={{ width: `${(n / max) * 100}%`, background: MODE_COLORS[fi] }}>
                    {n}
                  </div>
                );
              })}
              {totals[mi] === 0 && <span className="self-center text-xs text-slate-400">no failures</span>}
            </div>
            <span className="text-right text-xs tabular-nums text-slate-500">
              {totals[mi]} of {row[mo.id].n}
            </span>
          </div>
        ))}
      </div>
      <ul className="mt-4 flex flex-wrap gap-x-4 gap-y-1.5 border-t border-slate-100 pt-3">
        {suite.failureModes.map((fm, fi) => (
          <li key={fm.id} title={fm.description} className="flex items-center gap-1.5 text-[11px] text-slate-600">
            <span aria-hidden className="size-2.5 rounded-[3px]" style={{ background: MODE_COLORS[fi] }} />
            {fm.label}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function Meter({ value, color = '#4f46e5' }: { value: number; color?: string }) {
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
      <div className="h-full rounded-full" style={{ width: `${Math.max(0, Math.min(1, value)) * 100}%`, background: color }} />
    </div>
  );
}
