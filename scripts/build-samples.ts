/**
 * Regenerates the bundled sample artifacts in public/data/.
 *
 *   npm run samples
 *
 * Replays the CI pipeline across four simulated commits (one per prompt version)
 * for every suite, exactly as `run-eval.ts --append` would on four successive PRs.
 * Also asserts that every gold reference output scores 100% under the judge.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { MODELS, SUITES, SUITE_IDS } from '../src/eval/suites/index.ts';
import { evaluateGate, summarize } from '../src/eval/metrics.ts';
import { simulateRun } from '../src/eval/runner.ts';
import type { CommitInfo, Run, SuiteArtifact, SuiteId } from '../src/eval/types.ts';

const HISTORY: Record<SuiteId, Omit<CommitInfo, 'gate' | 'promptVersion' | 'promptLabel'>[]> = {
  'legal-time-entry': [
    { sha: 'a1f3c9e', message: 'feat(prompt): zero-shot time-entry extraction baseline', author: 'm.okafor', date: '2026-11-18' },
    { sha: '4be82d0', message: 'feat(prompt): add matter directory and few-shot example', author: 'm.okafor', date: '2026-11-24' },
    { sha: '9d07a51', message: 'perf(prompt): compress system prompt to cut input tokens', author: 'j.lindqvist', date: '2026-12-02' },
    { sha: 'e6c2b7f', message: 'fix(prompt): restore round-up rule, add JSON schema guard', author: 'j.lindqvist', date: '2026-12-09' },
  ],
  'claim-extraction': [
    { sha: '7c21e04', message: 'feat(prompt): baseline claim extraction with quotes', author: 's.ramanathan', date: '2026-11-17' },
    { sha: 'b93d5f8', message: 'feat(prompt): require verbatim, contiguous quote spans', author: 's.ramanathan', date: '2026-11-25' },
    { sha: '2ea6c1b', message: 'perf(context): truncate transcript to cut cost per run', author: 'd.achterberg', date: '2026-12-03' },
    { sha: 'f08a7d3', message: 'fix(context): restore full transcript, add quote self-check', author: 'd.achterberg', date: '2026-12-10' },
  ],
};

mkdirSync('public/data', { recursive: true });

for (const id of SUITE_IDS) {
  const suite = SUITES[id];

  for (const c of suite.cases) {
    const gold = suite.judge(c, c.reference);
    if (!gold.pass || gold.score < 0.999) throw new Error(`Gold reference for ${c.id} does not score 100%:\n${gold.rationale}`);
  }

  const runs: Run[] = [];
  const commits: CommitInfo[] = [];
  let baseline: number | null = null;

  HISTORY[id].forEach((h, i) => {
    const version = suite.prompts[i];
    const commitRuns = MODELS.map((m) => simulateRun(suite, m, version, h.sha));
    runs.push(...commitRuns);
    const gated = summarize(commitRuns.find((r) => r.model === suite.gate.model)!.results);
    commits.push({ ...h, promptVersion: version.id, promptLabel: version.label, gate: evaluateGate(suite.gate, gated.passRate, baseline) });
    baseline = gated.passRate;
  });

  const artifact: SuiteArtifact = {
    schemaVersion: 1,
    sample: true,
    mode: 'simulated',
    generatedBy: 'scripts/build-samples.ts',
    suite: { id, name: suite.name, description: suite.description, passScore: suite.passScore, criteria: suite.criteria, failureModes: suite.failureModes, gate: suite.gate },
    models: MODELS,
    commits,
    cases: suite.cases,
    runs,
  };
  writeFileSync(`public/data/${id}.json`, JSON.stringify(artifact));

  console.log(`\n${suite.name}`);
  for (const c of commits) {
    const row = MODELS.map((m) => {
      const s = summarize(runs.find((r) => r.commit === c.sha && r.model === m.id)!.results);
      return `${m.label} ${(s.passRate * 100).toFixed(0)}% $${s.costPer1k.toFixed(2)} ${Math.round(s.p95LatencyMs)}ms`;
    });
    console.log(`  ${c.sha} ${c.gate.passed ? 'PASS' : 'FAIL'}  ${row.join('  |  ')}`);
  }
}
