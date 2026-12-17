import type { CaseResult, GateConfig, GateResult, Run, SuiteArtifact } from './types.ts';

export interface RunSummary {
  n: number;
  passed: number;
  passRate: number;
  avgScore: number;
  avgLatencyMs: number;
  p50LatencyMs: number;
  p95LatencyMs: number;
  costPer1k: number;
  avgInputTokens: number;
  avgOutputTokens: number;
  /** Pass rate per criterion id. */
  criteria: Record<string, number>;
  /** Failed-case count per failure-mode id. */
  failureModes: Record<string, number>;
}

const mean = (xs: number[]): number => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

/** Nearest-rank percentile. */
export function percentile(xs: number[], p: number): number {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1))];
}

export function summarize(results: CaseResult[]): RunSummary {
  const lat = results.map((r) => r.latencyMs);
  const criteria: Record<string, number> = {};
  const failureModes: Record<string, number> = {};
  for (const r of results) {
    for (const [id, c] of Object.entries(r.criteria)) criteria[id] = (criteria[id] ?? 0) + (c.pass ? 1 : 0);
    if (r.failureMode) failureModes[r.failureMode] = (failureModes[r.failureMode] ?? 0) + 1;
  }
  for (const id of Object.keys(criteria)) criteria[id] /= results.length;
  const passed = results.filter((r) => r.pass).length;
  return {
    n: results.length,
    passed,
    passRate: results.length ? passed / results.length : 0,
    avgScore: mean(results.map((r) => r.score)),
    avgLatencyMs: mean(lat),
    p50LatencyMs: percentile(lat, 50),
    p95LatencyMs: percentile(lat, 95),
    costPer1k: mean(results.map((r) => r.costUsd)) * 1000,
    avgInputTokens: mean(results.map((r) => r.inputTokens)),
    avgOutputTokens: mean(results.map((r) => r.outputTokens)),
    criteria,
    failureModes,
  };
}

export const findRun = (a: SuiteArtifact, commit: string, model: string): Run | undefined =>
  a.runs.find((r) => r.commit === commit && r.model === model);

/** The regression gate: an absolute floor plus a maximum commit-over-commit drop. */
export function evaluateGate(cfg: GateConfig, passRate: number, baselinePassRate: number | null): GateResult {
  const reasons: string[] = [];
  const pct = (n: number): string => `${(n * 100).toFixed(1)}%`;
  if (passRate < cfg.threshold) reasons.push(`pass rate ${pct(passRate)} is below the ${pct(cfg.threshold)} threshold`);
  if (baselinePassRate !== null && baselinePassRate - passRate > cfg.maxDrop + 1e-9) {
    reasons.push(`pass rate dropped ${((baselinePassRate - passRate) * 100).toFixed(1)} pts vs. baseline (max ${(cfg.maxDrop * 100).toFixed(1)})`);
  }
  return { passed: reasons.length === 0, passRate, baselinePassRate, reasons };
}

/** Case ids that flipped between two runs of the same model. */
export function flips(prev: Run | undefined, cur: Run | undefined): { regressed: string[]; fixed: string[] } {
  const regressed: string[] = [];
  const fixed: string[] = [];
  if (!prev || !cur) return { regressed, fixed };
  const before = new Map(prev.results.map((r) => [r.caseId, r.pass]));
  for (const r of cur.results) {
    const was = before.get(r.caseId);
    if (was === true && !r.pass) regressed.push(r.caseId);
    if (was === false && r.pass) fixed.push(r.caseId);
  }
  return { regressed, fixed };
}
