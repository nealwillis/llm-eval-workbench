import type { ViewProps } from '../App.tsx';
import { findRun, flips } from '../eval/metrics.ts';
import { Meter, PassRateChart } from '../components/charts.tsx';
import CommitPicker from '../components/CommitPicker.tsx';
import { Badge, Card, Delta, Dot, Segmented, Sha } from '../components/ui.tsx';
import { MODEL_COLORS, ms, pct, usd } from '../lib/format.ts';

export default function Overview({ artifact, summaries, commitIdx, setCommitIdx, focusModel, setFocusModel, filters, setFilters, goTo }: ViewProps) {
  const { commits, models, suite } = artifact;
  const commit = commits[commitIdx];
  const prev = commitIdx > 0 ? commits[commitIdx - 1] : null;
  const cur = summaries[commit.sha][focusModel];
  const was = prev ? summaries[prev.sha][focusModel] : null;
  const model = models.find((m) => m.id === focusModel)!;
  const flip = flips(prev ? findRun(artifact, prev.sha, focusModel) : undefined, findRun(artifact, commit.sha, focusModel));
  const rel = (a: number, b: number | undefined): number | null => (b ? ((a - b) / b) * 100 : null);

  const openCases = (regressionsOnly: boolean): void => {
    setFilters({ ...filters, status: regressionsOnly ? 'all' : 'fail', mode: 'all', regressionsOnly, query: '' });
    goTo('cases');
  };

  const kpis = [
    { label: 'Pass rate', value: pct(cur.passRate, 1), sub: `${cur.passed} of ${cur.n} cases`, delta: <Delta value={was ? (cur.passRate - was.passRate) * 100 : null} unit=" pts" goodWhen="up" /> },
    { label: 'Avg latency', value: ms(cur.avgLatencyMs), sub: `p95 ${ms(cur.p95LatencyMs)}`, delta: <Delta value={rel(cur.avgLatencyMs, was?.avgLatencyMs)} unit="%" goodWhen="down" /> },
    { label: 'Cost per 1K runs', value: usd(cur.costPer1k), sub: `${Math.round(cur.avgInputTokens)} in / ${Math.round(cur.avgOutputTokens)} out tokens`, delta: <Delta value={rel(cur.costPer1k, was?.costPer1k)} unit="%" goodWhen="down" /> },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-3xl text-[13px] leading-relaxed text-slate-600">{suite.description}</p>
        <div className="flex flex-wrap items-center gap-4">
          <CommitPicker artifact={artifact} value={commitIdx} onChange={setCommitIdx} />
          <Segmented label="Focus model" value={focusModel} onChange={setFocusModel} options={models.map((m, i) => ({ value: m.id, label: <span className="flex items-center gap-1.5"><Dot color={MODEL_COLORS[i]} />{m.label}</span> }))} />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {kpis.map((k) => (
          <Card key={k.label}>
            <div className="px-5 py-4">
              <div className="text-xs font-medium text-slate-500">{k.label}</div>
              <div className="mt-1.5 flex items-baseline gap-2">
                <span className="text-[26px] font-semibold leading-none tracking-tight">{k.value}</span>
                {k.delta}
              </div>
              <div className="mt-1.5 text-[11px] text-slate-500">
                {k.sub} · {prev ? <>vs <span className="font-mono">{prev.sha}</span></> : 'first commit'}
              </div>
            </div>
          </Card>
        ))}
        <Card>
          <div className="px-5 py-4">
            <div className="text-xs font-medium text-slate-500">Case flips vs previous commit</div>
            <div className="mt-1.5 flex items-baseline gap-3">
              <span className={`text-[26px] font-semibold leading-none tracking-tight ${flip.regressed.length ? 'text-rose-700' : ''}`}>{flip.regressed.length}</span>
              <span className="text-xs text-slate-600">regressed</span>
              <span className={`text-[26px] font-semibold leading-none tracking-tight ${flip.fixed.length ? 'text-emerald-700' : ''}`}>{flip.fixed.length}</span>
              <span className="text-xs text-slate-600">fixed</span>
            </div>
            <button type="button" disabled={!flip.regressed.length} onClick={() => openCases(true)} className="mt-1.5 text-[11px] font-medium text-indigo-700 underline-offset-2 hover:underline disabled:cursor-default disabled:text-slate-400 disabled:no-underline">
              {flip.regressed.length ? 'Inspect regressed cases →' : prev ? 'No regressions on this commit' : 'First commit — nothing to compare'}
            </button>
          </div>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Pass rate by commit" hint="Click a commit to inspect it. The dashed line is the CI gate for the gate model." className="lg:col-span-2">
          <div className="px-3 pb-2 pt-2">
            <PassRateChart artifact={artifact} summaries={summaries} selected={commitIdx} onSelect={setCommitIdx} />
          </div>
        </Card>

        <Card title="Selected commit" action={<Badge tone={commit.gate.passed ? 'pass' : 'fail'}>{commit.gate.passed ? '✓ CI gate passed' : '✗ CI gate failed'}</Badge>}>
          <div className="space-y-3 px-5 pb-5 pt-3 text-[13px]">
            <div>
              <Sha>{commit.sha}</Sha> <span className="text-xs text-slate-500">{commit.author} · {commit.date}</span>
              <p className="mt-1.5 font-medium leading-snug text-slate-900">{commit.message}</p>
              <p className="mt-1 text-xs text-slate-500">
                Prompt <span className="font-mono">{commit.promptVersion}</span> — {commit.promptLabel}
              </p>
            </div>
            <div className={`rounded-lg p-3 text-xs leading-relaxed ${commit.gate.passed ? 'bg-emerald-50 text-emerald-900' : 'bg-rose-50 text-rose-900'}`}>
              {commit.gate.passed ? (
                <>
                  Gate model at {pct(commit.gate.passRate, 1)}, above the {pct(suite.gate.threshold)} floor
                  {commit.gate.baselinePassRate !== null && ` and within ${pct(suite.gate.maxDrop)} of the previous commit`}.
                </>
              ) : (
                <ul className="list-disc space-y-0.5 pl-4">
                  {commit.gate.reasons.map((r) => (
                    <li key={r}>{r}</li>
                  ))}
                </ul>
              )}
            </div>
            <div>
              <div className="mb-1.5 text-xs font-medium text-slate-500">Criterion pass rate · {model.label}</div>
              <ul className="space-y-2">
                {suite.criteria.map((c) => {
                  const v = cur.criteria[c.id] ?? 0;
                  const d = was ? (v - (was.criteria[c.id] ?? 0)) * 100 : null;
                  return (
                    <li key={c.id} title={c.description}>
                      <div className="flex items-baseline justify-between gap-2 text-xs">
                        <span className="text-slate-700">{c.label}</span>
                        <span className="flex items-baseline gap-2">
                          <Delta value={d} unit=" pts" goodWhen="up" dp={0} />
                          <span className="w-9 text-right font-medium tabular-nums">{pct(v)}</span>
                        </span>
                      </div>
                      <div className="mt-1">
                        <Meter value={v} />
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          </div>
        </Card>
      </div>

      <Card title="Commit-over-commit regression deltas" hint="Pass rate per model with the change from the previous commit. Gate model is marked.">
        <div className="overflow-x-auto px-2 pb-2 pt-2">
          <table className="w-full text-left text-[13px]">
            <thead>
              <tr className="text-[11px] uppercase tracking-wide text-slate-500">
                <th className="px-3 py-2 font-medium">Commit</th>
                <th className="px-3 py-2 font-medium">Change</th>
                <th className="px-3 py-2 font-medium">CI gate</th>
                {models.map((m, i) => (
                  <th key={m.id} className="px-3 py-2 text-right font-medium normal-case tracking-normal">
                    <span className="inline-flex items-center gap-1.5 text-slate-700">
                      <Dot color={MODEL_COLORS[i]} />
                      {m.label}
                      {m.id === suite.gate.model && <span className="text-[10px] text-slate-400">gate</span>}
                    </span>
                  </th>
                ))}
                <th className="px-3 py-2 text-right font-medium">Cost / 1K</th>
                <th className="px-3 py-2 text-right font-medium">p95</th>
              </tr>
            </thead>
            <tbody>
              {commits.map((c, i) => {
                const p = i > 0 ? commits[i - 1] : null;
                const s = summaries[c.sha][focusModel];
                return (
                  <tr key={c.sha} data-clickable onClick={() => setCommitIdx(i)} className={`border-t border-slate-100 ${i === commitIdx ? 'bg-indigo-50/60' : 'hover:bg-slate-50'}`}>
                    <td className="px-3 py-2.5">
                      <Sha>{c.sha}</Sha>
                    </td>
                    <td className="max-w-[380px] px-3 py-2.5">
                      <div className="truncate text-slate-900">{c.message}</div>
                      <div className="text-[11px] text-slate-500">
                        {c.promptVersion} · {c.promptLabel}
                      </div>
                    </td>
                    <td className="px-3 py-2.5">
                      <Badge tone={c.gate.passed ? 'pass' : 'fail'} title={c.gate.reasons.join('; ') || 'Gate passed'}>
                        {c.gate.passed ? '✓ Passed' : '✗ Failed'}
                      </Badge>
                    </td>
                    {models.map((m) => {
                      const v = summaries[c.sha][m.id].passRate;
                      return (
                        <td key={m.id} className="px-3 py-2.5 text-right">
                          <span className="font-medium tabular-nums">{pct(v, 1)}</span>
                          <span className="ml-2 inline-block w-[68px] text-left">
                            <Delta value={p ? (v - summaries[p.sha][m.id].passRate) * 100 : null} unit=" pts" goodWhen="up" />
                          </span>
                        </td>
                      );
                    })}
                    <td className="px-3 py-2.5 text-right tabular-nums text-slate-700">{usd(s.costPer1k)}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-slate-700">{ms(s.p95LatencyMs)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="px-3 pb-1 pt-2 text-[11px] text-slate-500">Cost and p95 columns show {model.label}.</p>
        </div>
      </Card>
    </div>
  );
}
