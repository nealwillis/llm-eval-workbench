import { useEffect, useRef, useState } from 'react';
import type { ViewProps } from '../App.tsx';
import type { CaseResult, ModelDef } from '../eval/types.ts';
import { runCaseLive } from '../eval/runner.ts';
import { SUITES } from '../eval/suites/index.ts';
import { Badge, Card, PassBadge, Segmented, Select } from '../components/ui.tsx';
import { ms } from '../lib/format.ts';
import { Verdict } from './Inspector.tsx';

type Byo = 'anthropic' | 'openai';
const DEFAULT_MODEL: Record<Byo, string> = { anthropic: 'claude-sonnet-5-5', openai: 'gpt-4o-mini' };

export default function Byok({ artifact }: ViewProps) {
  const suite = SUITES[artifact.suite.id];
  const [provider, setProvider] = useState<Byo>('anthropic');
  const [modelId, setModelId] = useState(DEFAULT_MODEL.anthropic);
  // The key lives in React state only: never written to localStorage, cookies, the URL or any server of ours.
  const [apiKey, setApiKey] = useState('');
  const [caseId, setCaseId] = useState(suite.cases[0].id);
  const [versionId, setVersionId] = useState(suite.prompts.at(-1)!.id);
  const [llmJudge, setLlmJudge] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<CaseResult | null>(null);
  const abort = useRef<AbortController | null>(null);

  useEffect(() => () => abort.current?.abort(), []);

  const c = suite.cases.find((x) => x.id === caseId)!;
  const version = suite.prompts.find((p) => p.id === versionId)!;
  const prompt = suite.buildPrompt(c, version);
  const host = provider === 'anthropic' ? 'api.anthropic.com' : 'api.openai.com';

  const run = async (): Promise<void> => {
    const model: ModelDef = { id: 'byok', label: modelId, provider, apiModel: modelId.trim(), inputPer1M: 0, outputPer1M: 0 };
    abort.current = new AbortController();
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      setResult(await runCaseLive(suite, c, model, version, { apiKey: apiKey.trim(), judge: llmJudge ? { model, apiKey: apiKey.trim() } : undefined, signal: abort.current.signal }));
    } catch (e) {
      if (!(e instanceof DOMException && e.name === 'AbortError')) setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid gap-4 lg:grid-cols-[380px_1fr]">
      <div className="space-y-4">
        <Card title="Run one case live" hint="Optional. Everything else in this app works without a key.">
          <div className="space-y-4 px-5 pb-5 pt-4">
            <div role="note" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs leading-relaxed text-emerald-950">
              <strong className="font-semibold">Your key stays in this browser tab.</strong> It is held in memory only, never saved to storage, and sent only to <span className="font-mono">{host}</span> over HTTPS as the auth header of your own request. This site has no backend. Reloading or closing the tab discards it.
            </div>

            <div className="flex items-center justify-between">
              <span className="text-xs text-slate-500">Provider</span>
              <Segmented
                label="Provider"
                value={provider}
                onChange={(p) => {
                  setProvider(p);
                  setModelId(DEFAULT_MODEL[p]);
                }}
                options={[
                  { value: 'anthropic', label: 'Anthropic' },
                  { value: 'openai', label: 'OpenAI' },
                ]}
              />
            </div>

            <label className="block text-xs text-slate-500">
              API key
              <div className="mt-1 flex gap-2">
                <input
                  type="password"
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  placeholder={provider === 'anthropic' ? 'sk-ant-…' : 'sk-…'}
                  autoComplete="off"
                  spellCheck={false}
                  data-1p-ignore
                  data-lpignore="true"
                  className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 shadow-sm"
                />
                <button type="button" disabled={!apiKey} onClick={() => setApiKey('')} className="shrink-0 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-default disabled:text-slate-300">
                  Forget
                </button>
              </div>
            </label>

            <label className="block text-xs text-slate-500">
              Model id
              <input value={modelId} onChange={(e) => setModelId(e.target.value)} spellCheck={false} className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 shadow-sm" />
            </label>

            <div className="flex flex-col gap-3">
              <Select label="Test case" value={caseId} onChange={setCaseId} options={suite.cases.map((x) => ({ value: x.id, label: `${x.id} · ${x.title.slice(0, 38)}` }))} />
              <Select label="Prompt version" value={versionId} onChange={setVersionId} options={suite.prompts.map((p) => ({ value: p.id, label: `${p.id} · ${p.label}` }))} />
            </div>

            <label className="flex items-start gap-2 text-xs text-slate-700">
              <input type="checkbox" checked={llmJudge} onChange={(e) => setLlmJudge(e.target.checked)} className="mt-0.5 size-3.5 accent-indigo-600" />
              <span>
                Score “{suite.criteria.find((x) => x.llmJudged)?.label}” with an LLM judge <span className="text-slate-500">(one extra call on the same key)</span>
              </span>
            </label>

            <div className="flex gap-2">
              <button type="button" disabled={busy || !apiKey.trim() || !modelId.trim()} onClick={run} className="flex-1 rounded-lg bg-indigo-600 px-3 py-2 text-[13px] font-semibold text-white shadow-sm hover:bg-indigo-700 disabled:cursor-default disabled:bg-slate-200 disabled:text-slate-500">
                {busy ? 'Running…' : apiKey.trim() ? 'Run case' : 'Paste a key to run'}
              </button>
              {busy && (
                <button type="button" onClick={() => abort.current?.abort()} className="rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium hover:bg-slate-50">
                  Cancel
                </button>
              )}
            </div>
          </div>
        </Card>
      </div>

      <div className="space-y-4">
        <Card title="Request preview" hint={`Exactly what is sent to ${host} for ${c.id}.`}>
          <div className="grid gap-3 px-5 pb-5 pt-4 md:grid-cols-2">
            <div>
              <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500">System · {version.id}</div>
              <pre className="max-h-56 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-slate-50 p-3 font-mono text-[11.5px] leading-relaxed text-slate-800">{prompt.system}</pre>
            </div>
            <div>
              <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500">User</div>
              <pre className="max-h-56 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-slate-50 p-3 font-mono text-[11.5px] leading-relaxed text-slate-800">{prompt.user}</pre>
            </div>
          </div>
        </Card>

        <Card title="Live result" action={result ? <PassBadge pass={result.pass} /> : busy ? <Badge tone="info">Running</Badge> : undefined}>
          <div className="px-5 pb-5 pt-4" aria-live="polite">
            {error && (
              <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs leading-relaxed text-rose-900">
                <strong className="font-semibold">The request failed.</strong> {error}
                <div className="mt-1 text-rose-800">Check the key, the model id and that your account allows browser (CORS) requests, then run again.</div>
              </div>
            )}
            {!result && !error && (
              <p className="py-6 text-center text-[13px] text-slate-500">{busy ? 'Calling the model, then the judge…' : 'Run a case to see the raw output, per-criterion scores and the judge rationale here.'}</p>
            )}
            {result && (
              <>
                <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-slate-950 p-3 font-mono text-[12px] leading-relaxed text-slate-100">{result.output}</pre>
                <div className="mt-2 text-[11px] tabular-nums text-slate-500">
                  {ms(result.latencyMs)} · {result.inputTokens} in / {result.outputTokens} out tokens · weighted score {result.score.toFixed(2)}
                </div>
                <Verdict artifact={artifact} result={result} />
              </>
            )}
          </div>
        </Card>
      </div>
    </div>
  );
}
