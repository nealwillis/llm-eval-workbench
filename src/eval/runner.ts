import type { CaseResult, EvalCase, ModelDef, PromptVersion, Run, SuiteDef } from './types.ts';
import { callLlm } from './providers.ts';
import { applyLlmJudge, parseJudgeResponse, unit } from './util.ts';

const tokens = (text: string): number => Math.ceil(text.length / 4);

const cost = (m: ModelDef, input: number, output: number): number =>
  (input * m.inputPer1M + output * m.outputPer1M) / 1_000_000;

/** Latency model for simulated runs: time-to-first-token + per-output-token decode, with a long tail. */
const LATENCY: Record<string, { base: number; perToken: number }> = {
  'claude-sonnet': { base: 640, perToken: 9.5 },
  'gpt-4o-mini': { base: 410, perToken: 6.2 },
  'llama-3.3-70b': { base: 170, perToken: 2.3 },
};

/**
 * Simulated model call. Which failure (if any) a case hits is a pure function of
 * (suite, case, model, prompt version), so reruns are reproducible and a case that
 * regresses on one commit regresses for a stable, inspectable reason.
 */
export function simulateCase(suite: SuiteDef, c: EvalCase, model: ModelDef, version: PromptVersion): CaseResult {
  const vi = suite.prompts.findIndex((p) => p.id === version.id);
  const key = `${suite.id}|${c.id}|${model.id}`;
  const difficulty = 0.45 + 1.3 * unit(`${suite.id}|${c.id}|difficulty`);
  const table = suite.sim.p[model.id] ?? suite.sim.p['gpt-4o-mini'];
  const mode = suite.sim.order.find((m) => unit(`${key}|${m}`) < (table[m]?.[vi] ?? 0) * difficulty) ?? null;
  const slip = unit(`${key}|slip|${version.id}`) < 0.12;

  const output = suite.sim.output(c, mode, model.id, slip);
  const prompt = suite.buildPrompt(c, version);
  const inputTokens = tokens(prompt.system) + tokens(prompt.user) + 12;
  const outputTokens = Math.round(tokens(output) * suite.sim.outputFactor[vi]);

  const l = LATENCY[model.id] ?? LATENCY['gpt-4o-mini'];
  const jitter = 0.8 + 0.55 * unit(`${key}|lat|${version.id}`);
  const tail = unit(`${key}|tail|${version.id}`) < 0.06 ? 1.9 : 1;
  const latencyMs = Math.round((l.base + l.perToken * outputTokens) * suite.sim.latencyFactor[vi] * jitter * tail);

  return { caseId: c.id, output, ...suite.judge(c, output), latencyMs, inputTokens, outputTokens, costUsd: cost(model, inputTokens, outputTokens) };
}

export interface LiveOptions {
  apiKey: string;
  /** Judge model for the LLM-judged criterion. Omit to keep the deterministic stand-in. */
  judge?: { model: ModelDef; apiKey: string };
  signal?: AbortSignal;
}

/** Real model call, deterministic checks, then (optionally) an LLM judge for the qualitative criterion. */
export async function runCaseLive(suite: SuiteDef, c: EvalCase, model: ModelDef, version: PromptVersion, opts: LiveOptions): Promise<CaseResult> {
  const prompt = suite.buildPrompt(c, version);
  const res = await callLlm({ provider: model.provider, apiKey: opts.apiKey, model: model.apiModel, ...prompt, signal: opts.signal });
  let verdict = suite.judge(c, res.text);

  if (opts.judge) {
    const jp = suite.buildJudgePrompt(c, res.text);
    const jr = await callLlm({ provider: opts.judge.model.provider, apiKey: opts.judge.apiKey, model: opts.judge.model.apiModel, ...jp, maxTokens: 300, signal: opts.signal });
    const parsed = parseJudgeResponse(jr.text);
    if (parsed) verdict = applyLlmJudge(suite, verdict, parsed.score, parsed.rationale);
  }

  return {
    caseId: c.id,
    output: res.text,
    ...verdict,
    latencyMs: res.latencyMs,
    inputTokens: res.inputTokens,
    outputTokens: res.outputTokens,
    costUsd: cost(model, res.inputTokens, res.outputTokens),
  };
}

export function simulateRun(suite: SuiteDef, model: ModelDef, version: PromptVersion, commit: string): Run {
  return { commit, model: model.id, results: suite.cases.map((c) => simulateCase(suite, c, model, version)) };
}
