/**
 * CI entry point: run one eval suite for the current commit, append the run to
 * the history artifact, and fail the build if the regression gate does not hold.
 *
 *   npm run eval -- --suite legal-time-entry
 *   npm run eval -- --suite claim-extraction --prompt v3        # reproduces a gate failure
 *   npm run eval -- --suite legal-time-entry --mode live        # real API calls (needs keys)
 *
 * Flags
 *   --suite <id>         legal-time-entry | claim-extraction            (required)
 *   --prompt <id>        prompt version under test                      (default: latest)
 *   --mode <m>           simulate | live                                (default: simulate)
 *   --commit <sha>       commit label                                   (default: $GITHUB_SHA or "local")
 *   --message <text>     commit message stored in the artifact
 *   --history <path>     previous artifact used as baseline             (default: public/data/<suite>.json)
 *   --out <path>         where to write the updated artifact            (default: eval-artifacts/<suite>.json)
 *   --threshold <0..1>   minimum pass rate for the gate model           (default: suite setting, 0.85)
 *   --max-drop <0..1>    max pass-rate drop vs. baseline                (default: suite setting, 0.05)
 *   --gate-model <id>    model whose pass rate gates the build          (default: claude-sonnet)
 *
 * Live mode reads ANTHROPIC_API_KEY, OPENAI_API_KEY and GROQ_API_KEY; models without a key are skipped.
 * Exit code: 0 gate passed, 1 gate failed, 2 usage or runtime error.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { parseArgs } from 'node:util';
import { MODELS, SUITES, SUITE_IDS } from '../src/eval/suites/index.ts';
import { evaluateGate, findRun, flips, summarize } from '../src/eval/metrics.ts';
import { runCaseLive, simulateRun } from '../src/eval/runner.ts';
import type { CaseResult, ModelDef, Provider, Run, SuiteArtifact, SuiteId } from '../src/eval/types.ts';

const { values: arg } = parseArgs({
  options: {
    suite: { type: 'string' },
    prompt: { type: 'string' },
    mode: { type: 'string', default: 'simulate' },
    commit: { type: 'string' },
    message: { type: 'string' },
    history: { type: 'string' },
    out: { type: 'string' },
    threshold: { type: 'string' },
    'max-drop': { type: 'string' },
    'gate-model': { type: 'string' },
  },
});

function usage(msg: string): never {
  console.error(`error: ${msg}\n\nusage: npm run eval -- --suite <${SUITE_IDS.join('|')}> [--prompt v1..v4] [--mode simulate|live]`);
  process.exit(2);
}

const KEY_ENV: Record<Provider, string> = { anthropic: 'ANTHROPIC_API_KEY', openai: 'OPENAI_API_KEY', groq: 'GROQ_API_KEY' };

async function pool<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i]);
      }
    }),
  );
  return out;
}

async function main(): Promise<number> {
  if (!arg.suite || !SUITE_IDS.includes(arg.suite as SuiteId)) usage('--suite is required');
  if (arg.mode !== 'simulate' && arg.mode !== 'live') usage('--mode must be simulate or live');
  const suite = SUITES[arg.suite as SuiteId];
  const version = arg.prompt ? suite.prompts.find((p) => p.id === arg.prompt) : suite.prompts.at(-1);
  if (!version) usage(`unknown prompt version "${arg.prompt}" (have ${suite.prompts.map((p) => p.id).join(', ')})`);

  const gate = {
    model: arg['gate-model'] ?? suite.gate.model,
    threshold: arg.threshold ? Number(arg.threshold) : suite.gate.threshold,
    maxDrop: arg['max-drop'] ? Number(arg['max-drop']) : suite.gate.maxDrop,
  };
  if (!MODELS.some((m) => m.id === gate.model)) usage(`unknown gate model "${gate.model}"`);
  if (![gate.threshold, gate.maxDrop].every((n) => Number.isFinite(n) && n >= 0 && n <= 1)) usage('--threshold and --max-drop must be between 0 and 1');

  const sha = (arg.commit ?? process.env.GITHUB_SHA ?? 'local').slice(0, 7);
  const historyPath = arg.history ?? `public/data/${suite.id}.json`;
  const outPath = arg.out ?? `eval-artifacts/${suite.id}.json`;

  // Baseline = the most recent commit in the history artifact that is not this one.
  const history: SuiteArtifact | null = existsSync(historyPath) ? (JSON.parse(readFileSync(historyPath, 'utf8')) as SuiteArtifact) : null;
  const prior = history ? history.commits.filter((c) => c.sha !== sha) : [];
  const baselineCommit = prior.at(-1) ?? null;
  const baselineRun = history && baselineCommit ? findRun(history, baselineCommit.sha, gate.model) : undefined;
  const baselineRate = baselineRun ? summarize(baselineRun.results).passRate : null;

  // Run every model over every case.
  const runs: Run[] = [];
  if (arg.mode === 'simulate') {
    for (const m of MODELS) runs.push(simulateRun(suite, m, version, sha));
  } else {
    const key = (m: ModelDef): string | undefined => process.env[KEY_ENV[m.provider]];
    const judgeModel = MODELS.find((m) => m.provider !== 'groq' && key(m));
    if (!key(MODELS.find((m) => m.id === gate.model)!)) usage(`live mode needs ${KEY_ENV[MODELS.find((m) => m.id === gate.model)!.provider]} for the gate model`);
    for (const m of MODELS) {
      const apiKey = key(m);
      if (!apiKey) {
        console.warn(`skip ${m.label}: ${KEY_ENV[m.provider]} is not set`);
        continue;
      }
      const results = await pool(suite.cases, 4, (c): Promise<CaseResult> =>
        runCaseLive(suite, c, m, version, { apiKey, judge: judgeModel ? { model: judgeModel, apiKey: key(judgeModel)! } : undefined }),
      );
      runs.push({ commit: sha, model: m.id, results });
    }
  }

  const gated = summarize(runs.find((r) => r.model === gate.model)!.results);
  const result = evaluateGate(gate, gated.passRate, baselineRate);

  // Write the updated history artifact (this is what the workbench UI loads).
  const artifact: SuiteArtifact = {
    schemaVersion: 1,
    sample: arg.mode === 'simulate',
    mode: arg.mode === 'simulate' ? 'simulated' : 'live',
    generatedBy: 'scripts/run-eval.ts',
    suite: { id: suite.id, name: suite.name, description: suite.description, passScore: suite.passScore, criteria: suite.criteria, failureModes: suite.failureModes, gate },
    models: MODELS,
    commits: [
      ...prior,
      {
        sha,
        message: arg.message ?? `eval run for ${sha}`,
        author: process.env.GITHUB_ACTOR ?? 'local',
        date: new Date().toISOString().slice(0, 10),
        promptVersion: version.id,
        promptLabel: version.label,
        gate: result,
      },
    ],
    cases: suite.cases,
    runs: [...(history?.runs.filter((r) => r.commit !== sha) ?? []), ...runs],
  };
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, JSON.stringify(artifact));

  // Report.
  const pct = (n: number): string => `${(n * 100).toFixed(1)}%`;
  const rows = runs.map((r) => {
    const m = MODELS.find((x) => x.id === r.model)!;
    const s = summarize(r.results);
    const base = history && baselineCommit ? findRun(history, baselineCommit.sha, r.model) : undefined;
    const delta = base ? (s.passRate - summarize(base.results).passRate) * 100 : null;
    const f = flips(base, r);
    return {
      model: m.label + (m.id === gate.model ? ' (gate)' : ''),
      pass: pct(s.passRate),
      delta: delta === null ? '—' : `${delta >= 0 ? '+' : ''}${delta.toFixed(1)} pts`,
      regressed: f.regressed.length ? `${f.regressed.length} (${f.regressed.slice(0, 4).join(', ')}${f.regressed.length > 4 ? ', …' : ''})` : '—',
      p95: `${Math.round(s.p95LatencyMs)} ms`,
      cost: `$${s.costPer1k.toFixed(2)}`,
    };
  });

  console.log(`\n${suite.name} · ${sha} · prompt ${version.id} (${version.label}) · ${arg.mode}`);
  console.log(`baseline: ${baselineCommit ? `${baselineCommit.sha} at ${pct(baselineRate ?? 0)}` : 'none'}\n`);
  console.table(rows);
  console.log(result.passed ? `\n✓ GATE PASSED — ${pct(result.passRate)} ≥ ${pct(gate.threshold)}` : `\n✗ GATE FAILED — ${result.reasons.join('; ')}`);
  console.log(`artifact: ${outPath}`);

  if (process.env.GITHUB_STEP_SUMMARY) {
    const md = [
      `### ${result.passed ? '✅' : '❌'} ${suite.name} — gate ${result.passed ? 'passed' : 'failed'}`,
      `Commit \`${sha}\` · prompt \`${version.id}\` (${version.label}) · baseline ${baselineCommit ? `\`${baselineCommit.sha}\` at ${pct(baselineRate ?? 0)}` : 'none'}`,
      '',
      '| Model | Pass rate | Δ vs baseline | Regressed cases | p95 latency | Cost / 1K runs |',
      '| --- | --- | --- | --- | --- | --- |',
      ...rows.map((r) => `| ${r.model} | ${r.pass} | ${r.delta} | ${r.regressed} | ${r.p95} | ${r.cost} |`),
      '',
      ...result.reasons.map((r) => `- ${r}`),
      '',
    ].join('\n');
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, md);
  }

  return result.passed ? 0 : 1;
}

main().then(
  (code) => process.exit(code),
  (err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(2);
  },
);
