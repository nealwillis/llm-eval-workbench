import type { ViewProps } from '../App.tsx';
import { FailureBars, Meter, TradeoffChart } from '../components/charts.tsx';
import CommitPicker from '../components/CommitPicker.tsx';
import { Card, Dot, Sha } from '../components/ui.tsx';
import { MODE_COLORS, MODEL_COLORS, int, ms, pct, usd } from '../lib/format.ts';

export default function Matrix({ artifact, summaries, commitIdx, setCommitIdx }: ViewProps) {
  const { commits, models, suite } = artifact;
  const commit = commits[commitIdx];
  const row = summaries[commit.sha];
  const isBest = (pick: (id: string) => number, dir: 'max' | 'min', id: string): boolean => {
    const vals = models.map((x) => pick(x.id));
    return pick(id) === (dir === 'max' ? Math.max(...vals) : Math.min(...vals));
  };
  const cols: { label: string; get: (id: string) => number; fmt: (n: number) => string; dir: 'max' | 'min' }[] = [
    { label: 'Avg score', get: (id) => row[id].avgScore, fmt: (n) => n.toFixed(2), dir: 'max' },
    ...suite.criteria.map((c) => ({ label: c.label, get: (id: string) => row[id].criteria[c.id] ?? 0, fmt: (n: number) => pct(n), dir: 'max' as const })),
    { label: 'p50 latency', get: (id) => row[id].p50LatencyMs, fmt: ms, dir: 'min' },
    { label: 'p95 latency', get: (id) => row[id].p95LatencyMs, fmt: ms, dir: 'min' },
    { label: 'Cost / 1K runs', get: (id) => row[id].costPer1k, fmt: usd, dir: 'min' },
    { label: 'Tokens in / out', get: (id) => row[id].avgInputTokens + row[id].avgOutputTokens, fmt: int, dir: 'min' },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[13px] text-slate-600">
          Side-by-side at <Sha>{commit.sha}</Sha> — {commit.message}
        </p>
        <CommitPicker artifact={artifact} value={commitIdx} onChange={setCommitIdx} />
      </div>

      <Card title="Model comparison matrix" hint="Accuracy, latency and cost on the same 30 cases and prompt. Best value in each column is bold and marked ★.">
        <div className="overflow-x-auto px-2 pb-3 pt-2">
          <table className="w-full text-left text-[13px]">
            <thead>
              <tr className="align-bottom text-[11px] text-slate-500">
                <th className="px-3 py-2 font-medium">Model</th>
                <th className="w-56 px-3 py-2 font-medium">Pass rate</th>
                {cols.map((c) => (
                  <th key={c.label} className="px-3 py-2 text-right font-medium leading-tight">
                    {c.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {models.map((m, i) => (
                <tr key={m.id} className="border-t border-slate-100">
                  <td className="whitespace-nowrap px-3 py-3">
                    <span className="flex items-center gap-2 font-medium">
                      <Dot color={MODEL_COLORS[i]} />
                      {m.label}
                    </span>
                    <span className="ml-4 text-[11px] text-slate-500">
                      ${m.inputPer1M} / ${m.outputPer1M} per 1M
                    </span>
                  </td>
                  <td className="px-3 py-3">
                    <div className="flex items-center gap-2">
                      <span className={`w-[72px] shrink-0 whitespace-nowrap tabular-nums ${isBest((id) => row[id].passRate, 'max', m.id) ? 'font-semibold' : ''}`}>
                        {pct(row[m.id].passRate, 1)}
                        {isBest((id) => row[id].passRate, 'max', m.id) && <span className="text-amber-600"> ★</span>}
                      </span>
                      <Meter value={row[m.id].passRate} color={MODEL_COLORS[i]} />
                    </div>
                  </td>
                  {cols.map((c) => {
                    const top = isBest(c.get, c.dir, m.id);
                    return (
                      <td key={c.label} className={`whitespace-nowrap px-3 py-3 text-right tabular-nums ${top ? 'font-semibold text-slate-900' : 'text-slate-600'}`}>
                        {c.label === 'Tokens in / out' ? `${int(row[m.id].avgInputTokens)} / ${int(row[m.id].avgOutputTokens)}` : c.fmt(c.get(m.id))}
                        {top && <span className="text-amber-600"> ★</span>}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Accuracy vs. cost vs. p95 latency" hint="Up and to the left is better; smaller bubbles are faster.">
          <div className="px-3 pb-2 pt-2">
            <TradeoffChart artifact={artifact} row={row} />
          </div>
        </Card>

        <Card title="Failure-mode taxonomy" hint="Each failed case is filed under the first criterion it fails, in the judge's priority order.">
          <div className="px-5 pb-4 pt-4">
            <FailureBars artifact={artifact} row={row} />
            <table className="mt-4 w-full text-left text-xs">
              <thead>
                <tr className="text-[11px] text-slate-500">
                  <th className="py-1.5 font-medium">Failure mode</th>
                  {models.map((m) => (
                    <th key={m.id} className="py-1.5 text-right font-medium">
                      {m.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {suite.failureModes.map((fm, fi) => (
                  <tr key={fm.id} className="border-t border-slate-100">
                    <td className="py-1.5">
                      <span className="flex items-center gap-1.5 font-medium text-slate-800">
                        <span aria-hidden className="size-2.5 rounded-[3px]" style={{ background: MODE_COLORS[fi] }} />
                        {fm.label}
                      </span>
                      <span className="ml-4 text-[11px] text-slate-500">{fm.description}</span>
                    </td>
                    {models.map((m) => (
                      <td key={m.id} className="py-1.5 text-right tabular-nums text-slate-700">
                        {row[m.id].failureModes[fm.id] ?? 0}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </div>
    </div>
  );
}
