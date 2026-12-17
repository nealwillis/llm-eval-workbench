import { useEffect, useMemo, useState } from 'react';
import type { ViewProps } from '../App.tsx';
import type { CaseResult, EvalCase, SuiteArtifact } from '../eval/types.ts';
import { findRun } from '../eval/metrics.ts';
import CommitPicker from '../components/CommitPicker.tsx';
import { Badge, Card, PassBadge, Segmented, Select, Sha } from '../components/ui.tsx';
import { diffTokens, type DiffToken } from '../lib/diff.ts';
import { ms, usd } from '../lib/format.ts';

interface Row {
  c: EvalCase;
  a: CaseResult;
  b: CaseResult;
  flip: 'regressed' | 'fixed' | null;
}

export default function Inspector({ artifact, commitIdx, setCommitIdx, focusModel, filters, setFilters }: ViewProps) {
  const { commits, models, suite, cases } = artifact;
  const [modelA, setModelA] = useState(focusModel);
  const [modelB, setModelB] = useState(models.find((m) => m.id !== focusModel)!.id);
  const [commitB, setCommitB] = useState('same');
  const [openId, setOpenId] = useState<string | null>(null);

  const commit = commits[commitIdx];
  const prev = commitIdx > 0 ? commits[commitIdx - 1] : null;
  const shaB = commitB === 'same' ? commit.sha : commitB;
  const modeLabel = (id: string | null): string => suite.failureModes.find((f) => f.id === id)?.label ?? '—';

  const rows = useMemo<Row[]>(() => {
    const byId = (sha: string, model: string): Map<string, CaseResult> => new Map(findRun(artifact, sha, model)?.results.map((r) => [r.caseId, r]));
    const A = byId(commit.sha, modelA);
    const B = byId(shaB, modelB);
    const P = prev ? byId(prev.sha, modelA) : null;
    return cases.map((c) => {
      const a = A.get(c.id)!;
      const was = P?.get(c.id)?.pass;
      return { c, a, b: B.get(c.id)!, flip: was === true && !a.pass ? 'regressed' : was === false && a.pass ? 'fixed' : null };
    });
  }, [artifact, cases, commit.sha, shaB, modelA, modelB, prev]);

  const q = filters.query.trim().toLowerCase();
  const visible = rows.filter(
    (r) =>
      (filters.status === 'all' || (filters.status === 'pass') === r.a.pass) &&
      (filters.mode === 'all' || r.a.failureMode === filters.mode) &&
      (!filters.regressionsOnly || r.flip === 'regressed') &&
      (!q || `${r.c.id} ${r.c.title} ${r.c.kind}`.toLowerCase().includes(q)),
  );
  const openIdx = visible.findIndex((r) => r.c.id === openId);
  const open = openIdx >= 0 ? visible[openIdx] : null;
  const label = (id: string): string => models.find((m) => m.id === id)!.label;
  const modelOpts = models.map((m) => ({ value: m.id, label: m.label }));
  const filtered = filters.status !== 'all' || filters.mode !== 'all' || filters.regressionsOnly || !!q;

  return (
    <div className="space-y-4">
      <Card>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-3 px-5 py-3.5">
          <CommitPicker artifact={artifact} value={commitIdx} onChange={setCommitIdx} />
          <Select label="Model A" value={modelA} onChange={setModelA} options={modelOpts} />
          <Select label="Model B" value={modelB} onChange={setModelB} options={modelOpts} />
          <Select label="B at" value={commitB} onChange={setCommitB} options={[{ value: 'same', label: 'same commit' }, ...commits.map((c) => ({ value: c.sha, label: `${c.sha} · ${c.promptVersion}` }))]} />
        </div>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-3 border-t border-slate-100 px-5 py-3">
          <Segmented
            label="Result filter"
            value={filters.status}
            onChange={(status) => setFilters({ ...filters, status })}
            options={[
              { value: 'all', label: 'All' },
              { value: 'pass', label: 'Passed' },
              { value: 'fail', label: 'Failed' },
            ]}
          />
          <Select label="Failure category" value={filters.mode} onChange={(mode) => setFilters({ ...filters, mode })} options={[{ value: 'all', label: 'Any' }, ...suite.failureModes.map((f) => ({ value: f.id, label: f.label }))]} />
          <label className={`inline-flex items-center gap-2 text-xs font-medium ${prev ? 'text-slate-700' : 'text-slate-400'}`} title={prev ? `Passed at ${prev.sha}, fails at ${commit.sha}` : 'No previous commit to compare against'}>
            <input type="checkbox" data-filter="regressions" disabled={!prev} checked={filters.regressionsOnly} onChange={(e) => setFilters({ ...filters, regressionsOnly: e.target.checked })} className="size-3.5 accent-indigo-600" />
            Regressions only
          </label>
          <input
            type="search"
            value={filters.query}
            onChange={(e) => setFilters({ ...filters, query: e.target.value })}
            placeholder="Search id or title"
            aria-label="Search cases"
            className="w-48 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs shadow-sm placeholder:text-slate-400"
          />
          <span className="ml-auto text-xs text-slate-500">
            {visible.length} of {rows.length} cases · filters apply to Model A ({label(modelA)})
            {filtered && (
              <button type="button" onClick={() => setFilters({ status: 'all', mode: 'all', regressionsOnly: false, query: '' })} className="ml-2 font-medium text-indigo-700 underline-offset-2 hover:underline">
                Clear
              </button>
            )}
          </span>
        </div>
      </Card>

      <Card>
        <div className="overflow-x-auto p-2">
          <table className="w-full text-left text-[13px]">
            <thead>
              <tr className="text-[11px] uppercase tracking-wide text-slate-500">
                <th className="px-3 py-2 font-medium">Case</th>
                <th className="px-3 py-2 font-medium">Input</th>
                <th className="px-3 py-2 font-medium normal-case tracking-normal">A · {label(modelA)}</th>
                <th className="px-3 py-2 font-medium normal-case tracking-normal">B · {label(modelB)}</th>
                <th className="px-3 py-2 font-medium">Failure category (A)</th>
                <th className="px-3 py-2 font-medium">vs {prev ? prev.sha : 'prev'}</th>
                <th className="px-3 py-2 text-right font-medium">Latency (A)</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((r) => (
                <tr key={r.c.id} data-clickable data-case={r.c.id} tabIndex={0} onClick={() => setOpenId(r.c.id)} onKeyDown={(e) => e.key === 'Enter' && setOpenId(r.c.id)} className={`border-t border-slate-100 ${r.c.id === openId ? 'bg-indigo-50/60' : 'hover:bg-slate-50'}`}>
                  <td className="whitespace-nowrap px-3 py-2 font-mono text-xs text-slate-600">{r.c.id}</td>
                  <td className="max-w-[420px] px-3 py-2">
                    <div className="truncate font-medium text-slate-900">{r.c.title}</div>
                    <div className="text-[11px] capitalize text-slate-500">{r.c.kind}</div>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2">
                    <PassBadge pass={r.a.pass} /> <span className="ml-1 text-xs tabular-nums text-slate-500">{r.a.score.toFixed(2)}</span>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2">
                    <PassBadge pass={r.b.pass} /> <span className="ml-1 text-xs tabular-nums text-slate-500">{r.b.score.toFixed(2)}</span>
                  </td>
                  <td className="px-3 py-2 text-xs text-slate-700">{r.a.failureMode ? modeLabel(r.a.failureMode) : <span className="text-slate-400">—</span>}</td>
                  <td className="px-3 py-2">{r.flip === 'regressed' ? <Badge tone="fail">▼ Regressed</Badge> : r.flip === 'fixed' ? <Badge tone="pass">▲ Fixed</Badge> : <span className="text-xs text-slate-400">—</span>}</td>
                  <td className="px-3 py-2 text-right text-xs tabular-nums text-slate-600">{ms(r.a.latencyMs)}</td>
                </tr>
              ))}
              {!visible.length && (
                <tr>
                  <td colSpan={7} className="px-3 py-12 text-center text-sm text-slate-500">
                    No cases match these filters at <span className="font-mono">{commit.sha}</span>.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {open && (
        <Detail
          artifact={artifact}
          row={open}
          a={{ label: label(modelA), sha: commit.sha }}
          b={{ label: label(modelB), sha: shaB }}
          position={`${openIdx + 1} of ${visible.length}`}
          onClose={() => setOpenId(null)}
          onStep={(d) => setOpenId(visible[(openIdx + d + visible.length) % visible.length].c.id)}
        />
      )}
    </div>
  );
}

function Detail({ artifact, row, a, b, position, onClose, onStep }: { artifact: SuiteArtifact; row: Row; a: { label: string; sha: string }; b: { label: string; sha: string }; position: string; onClose: () => void; onStep: (d: number) => void }) {
  const [da, db] = useMemo(() => diffTokens(row.a.output, row.b.output), [row]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowDown' || e.key === 'j') onStep(1);
      if (e.key === 'ArrowUp' || e.key === 'k') onStep(-1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, onStep]);

  return (
    <div className="fixed inset-0 z-20 flex justify-end">
      <button type="button" aria-label="Close inspector" onClick={onClose} className="absolute inset-0 cursor-default bg-slate-900/25" />
      <aside role="dialog" aria-modal="true" aria-label={`Case ${row.c.id}`} data-testid="diff-inspector" className="drawer relative flex h-full w-[min(1180px,94vw)] flex-col border-l border-slate-200 bg-slate-50 shadow-2xl">
        <header className="flex items-center gap-3 border-b border-slate-200 bg-white px-5 py-3">
          <span className="font-mono text-xs text-slate-500">{row.c.id}</span>
          <h2 className="min-w-0 flex-1 truncate text-sm font-semibold">{row.c.title}</h2>
          {row.flip === 'regressed' && <Badge tone="fail">▼ Regressed on this commit</Badge>}
          {row.flip === 'fixed' && <Badge tone="pass">▲ Fixed on this commit</Badge>}
          <span className="text-xs text-slate-500">{position}</span>
          <div className="flex gap-1">
            <button type="button" onClick={() => onStep(-1)} aria-label="Previous case" className="rounded-md border border-slate-200 bg-white px-2 py-1 text-xs hover:bg-slate-50">↑</button>
            <button type="button" onClick={() => onStep(1)} aria-label="Next case" className="rounded-md border border-slate-200 bg-white px-2 py-1 text-xs hover:bg-slate-50">↓</button>
            <button type="button" onClick={onClose} className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium hover:bg-slate-50">Close · Esc</button>
          </div>
        </header>

        <div className="flex-1 space-y-3 overflow-y-auto p-4">
          <div className="grid gap-3 md:grid-cols-2">
            <Pane title="Prompt / input" tag={row.c.kind}>
              <pre className="whitespace-pre-wrap break-words font-mono text-[12px] leading-relaxed text-slate-800">{row.c.input}</pre>
            </Pane>
            <Pane title="Expected rubric" tag={`pass bar ${artifact.suite.passScore.toFixed(2)}`}>
              <ol className="list-decimal space-y-1.5 pl-4 text-[12.5px] leading-relaxed text-slate-800">
                {row.c.rubric.map((line) => (
                  <li key={line} className="whitespace-pre-wrap">{line}</li>
                ))}
              </ol>
            </Pane>
          </div>

          <div className="grid gap-3 md:grid-cols-2">
            <Output artifact={artifact} side="A" who={a} result={row.a} tokens={da} />
            <Output artifact={artifact} side="B" who={b} result={row.b} tokens={db} />
          </div>
          <p className="text-[11px] text-slate-500">
            <mark className="rounded bg-amber-200/70 px-1 text-slate-900">Highlighted</mark> tokens differ between output A and output B. Use ↑ ↓ to step through the filtered cases.
          </p>
        </div>
      </aside>
    </div>
  );
}

function Pane({ title, tag, children }: { title: string; tag?: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white">
      <header className="flex items-center justify-between border-b border-slate-100 px-4 py-2">
        <h3 className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{title}</h3>
        {tag && <span className="text-[11px] capitalize text-slate-500">{tag}</span>}
      </header>
      <div className="p-4">{children}</div>
    </section>
  );
}

export function Verdict({ artifact, result }: { artifact: SuiteArtifact; result: Pick<CaseResult, 'criteria' | 'rationale' | 'pass' | 'score' | 'failureMode'> }) {
  return (
    <>
      <ul className="mt-3 flex flex-wrap gap-1.5">
        {artifact.suite.criteria.map((c) => {
          const r = result.criteria[c.id];
          return (
            <li key={c.id}>
              <Badge tone={r.pass ? 'pass' : 'fail'} title={`${c.description}${c.hard ? ' (hard criterion)' : ''}`}>
                {r.pass ? '✓' : '✗'} {c.label} {c.scale ? `${Math.round(r.score * c.scale)}/${c.scale}` : r.score.toFixed(2)}
              </Badge>
            </li>
          );
        })}
      </ul>
      <div className="mt-3 rounded-lg bg-slate-50 p-3">
        <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500">Judge rationale</div>
        <p className="whitespace-pre-wrap text-[12.5px] leading-relaxed text-slate-800">{result.rationale}</p>
      </div>
    </>
  );
}

function Output({ artifact, side, who, result, tokens }: { artifact: SuiteArtifact; side: string; who: { label: string; sha: string }; result: CaseResult; tokens: DiffToken[] }) {
  const mode = artifact.suite.failureModes.find((f) => f.id === result.failureMode);
  return (
    <section className={`rounded-xl border bg-white ${result.pass ? 'border-slate-200' : 'border-rose-200'}`}>
      <header className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-4 py-2">
        <h3 className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Model {side}</h3>
        <span className="text-[13px] font-semibold">{who.label}</span>
        <Sha>{who.sha}</Sha>
        <span className="ml-auto flex items-center gap-2">
          {mode && <Badge tone="warn">{mode.label}</Badge>}
          <PassBadge pass={result.pass} />
          <span className="text-xs font-medium tabular-nums">{result.score.toFixed(2)}</span>
        </span>
      </header>
      <div className="p-4">
        <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-slate-950 p-3 font-mono text-[12px] leading-relaxed text-slate-100">
          {tokens.map((t, i) =>
            t.changed ? (
              <mark key={i} className="rounded-sm bg-amber-300 text-slate-950">
                {t.text}
              </mark>
            ) : (
              t.text
            ),
          )}
        </pre>
        <div className="mt-2 text-[11px] tabular-nums text-slate-500">
          {ms(result.latencyMs)} · {result.inputTokens} in / {result.outputTokens} out tokens · {usd(result.costUsd * 1000)} per 1K runs
        </div>
        <Verdict artifact={artifact} result={result} />
      </div>
    </section>
  );
}
