import { useEffect, useMemo, useState } from 'react';
import type { SuiteArtifact, SuiteId } from './eval/types.ts';
import { summarize } from './eval/metrics.ts';
import { useArtifact } from './lib/data.ts';
import type { Summaries } from './components/charts.tsx';
import { Badge } from './components/ui.tsx';
import Overview from './views/Overview.tsx';
import Matrix from './views/Matrix.tsx';
import Inspector from './views/Inspector.tsx';
import Byok from './views/Byok.tsx';

export type Tab = 'overview' | 'matrix' | 'cases' | 'byok';

export interface Filters {
  status: 'all' | 'pass' | 'fail';
  mode: string;
  regressionsOnly: boolean;
  query: string;
}

export interface ViewProps {
  artifact: SuiteArtifact;
  summaries: Summaries;
  commitIdx: number;
  setCommitIdx: (i: number) => void;
  focusModel: string;
  setFocusModel: (id: string) => void;
  filters: Filters;
  setFilters: (f: Filters) => void;
  goTo: (t: Tab) => void;
}

const NO_FILTERS: Filters = { status: 'all', mode: 'all', regressionsOnly: false, query: '' };

const SUITE_TABS: { id: SuiteId; label: string; sub: string }[] = [
  { id: 'legal-time-entry', label: 'Legal Time-Entry Extraction', sub: 'Suite A · 30 cases' },
  { id: 'claim-extraction', label: 'Expert Interview Claim Extraction', sub: 'Suite B · 30 cases' },
];

const TABS: { id: Tab; label: string }[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'matrix', label: 'Model comparison' },
  { id: 'cases', label: 'Case inspector' },
  { id: 'byok', label: 'Live BYOK runner' },
];

export default function App() {
  const [suiteId, setSuiteId] = useState<SuiteId>('legal-time-entry');
  const [tab, setTab] = useState<Tab>('overview');
  const [commitSel, setCommitSel] = useState<number | null>(null);
  const [focusModel, setFocusModel] = useState('claude-sonnet');
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const { artifact, error } = useArtifact(suiteId);

  useEffect(() => {
    setCommitSel(null);
    setFilters(NO_FILTERS);
  }, [suiteId]);

  const summaries = useMemo<Summaries>(() => {
    const out: Summaries = {};
    if (artifact) for (const r of artifact.runs) (out[r.commit] ??= {})[r.model] = summarize(r.results);
    return out;
  }, [artifact]);

  const commitIdx = artifact ? Math.min(commitSel ?? artifact.commits.length - 1, artifact.commits.length - 1) : 0;
  const props: ViewProps | null = artifact && { artifact, summaries, commitIdx, setCommitIdx: setCommitSel, focusModel, setFocusModel, filters, setFilters, goTo: setTab };

  return (
    <div className="min-h-screen">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-[1400px] items-center gap-3 px-6 pt-3.5">
          <span aria-hidden className="grid size-7 place-items-center rounded-lg bg-indigo-950">
            <svg viewBox="0 0 32 32" className="size-5">
              <path d="M7 21l6-7 4 4 8-10" fill="none" stroke="#a5b4fc" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </span>
          <h1 className="text-[15px] font-semibold tracking-tight">LLM Eval Workbench</h1>
          <Badge tone="warn" title="Model outputs in the bundled artifacts are simulated. The judge, metrics and CI gate are the real pipeline code.">
            Sample benchmark runs · simulated models
          </Badge>
          <div className="ml-auto flex items-center gap-4 text-xs text-slate-500">
            <span className="hidden md:inline">100% static · no backend</span>
            <a href="https://github.com/nealwillis/llm-eval-workbench" target="_blank" rel="noreferrer" className="font-medium text-slate-700 underline-offset-2 hover:underline">
              GitHub ↗
            </a>
          </div>
        </div>

        <div className="mx-auto flex max-w-[1400px] flex-wrap items-end gap-x-6 gap-y-2 px-6 pt-3">
          <div role="tablist" aria-label="Eval suite" className="flex gap-1.5 pb-2.5">
            {SUITE_TABS.map((s) => (
              <button
                key={s.id}
                role="tab"
                type="button"
                aria-selected={s.id === suiteId}
                data-suite={s.id}
                onClick={() => setSuiteId(s.id)}
                className={`rounded-lg border px-3 py-1.5 text-left transition-colors ${s.id === suiteId ? 'border-indigo-600 bg-indigo-50' : 'border-slate-200 bg-white hover:border-slate-300'}`}
              >
                <span className={`block text-[10.5px] ${s.id === suiteId ? 'text-indigo-700' : 'text-slate-500'}`}>{s.sub}</span>
                <span className={`block text-[13px] font-semibold ${s.id === suiteId ? 'text-indigo-950' : 'text-slate-800'}`}>{s.label}</span>
              </button>
            ))}
          </div>

          <nav aria-label="Views" className="ml-auto flex gap-1">
            {TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                data-tab={t.id}
                aria-current={t.id === tab ? 'page' : undefined}
                onClick={() => setTab(t.id)}
                className={`-mb-px border-b-2 px-3 pb-3 pt-2 text-[13px] font-medium transition-colors ${t.id === tab ? 'border-indigo-600 text-indigo-700' : 'border-transparent text-slate-600 hover:text-slate-900'}`}
              >
                {t.label}
              </button>
            ))}
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-[1400px] px-6 py-5">
        {error && (
          <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900">
            {error}. Run <code className="font-mono">npm run samples</code> to regenerate the sample artifacts.
          </div>
        )}
        {!artifact && !error && <div className="py-24 text-center text-sm text-slate-500">Loading eval artifact…</div>}
        {props && tab === 'overview' && <Overview {...props} />}
        {props && tab === 'matrix' && <Matrix {...props} />}
        {props && tab === 'cases' && <Inspector key={suiteId} {...props} />}
        {props && tab === 'byok' && <Byok key={suiteId} {...props} />}
      </main>

      <footer className="mx-auto max-w-[1400px] px-6 pb-8 text-[11px] leading-relaxed text-slate-500">
        All activity items, transcripts, matters and people are synthetic. Model outputs in the bundled artifacts come from a seeded simulator; prices are illustrative list prices. Scores, rationales, metrics and gate results are computed by the same judge and CI code that ships in this repo.
      </footer>
    </div>
  );
}
