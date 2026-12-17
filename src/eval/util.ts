import type { CriterionResult, JudgeResult, SuiteDef } from './types.ts';

/** FNV-1a with a murmur-style finalizer: stable, seedable, dependency-free. */
export function hash32(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

/** Deterministic uniform in [0, 1) keyed by a string. */
export const unit = (key: string): number => hash32(key) / 4294967296;

export const round = (n: number, dp = 2): number => {
  const f = 10 ** dp;
  return Math.round(n * f) / f;
};

/** Every numeric figure in a text, normalised ("1,200" → "1200"). */
export function extractNumbers(text: string): string[] {
  return (text.match(/\d[\d,]*(?:\.\d+)?/g) ?? []).map((n) => n.replace(/,/g, ''));
}

export const normalize = (s: string): string =>
  s
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

export const words = (s: string): string[] => normalize(s).match(/[a-z0-9$%.']+/g) ?? [];

export function jaccard(a: string, b: string): number {
  const A = new Set(words(a));
  const B = new Set(words(b));
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const w of A) if (B.has(w)) inter++;
  return inter / (A.size + B.size - inter);
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

/** The whole output must be one JSON object: no prose, no code fences. */
export function parseStrict(raw: string): Obj | null {
  try {
    const v: unknown = JSON.parse(raw.trim());
    return isObj(v) ? v : null;
  } catch {
    return null;
  }
}

/** Best-effort recovery so the other criteria can still be scored. */
export function parseLenient(raw: string): Obj | null {
  const m = raw.match(/\{[\s\S]*\}/);
  return m ? parseStrict(m[0]) : null;
}

/** Combine per-criterion results into score, verdict, failure mode and rationale. */
export function finalize(suite: SuiteDef, criteria: Record<string, CriterionResult>): JudgeResult {
  let score = 0;
  for (const c of suite.criteria) score += c.weight * (criteria[c.id]?.score ?? 0);
  score = round(score, 3);
  const hardFail = suite.criteria.some((c) => c.hard && !criteria[c.id].pass);
  const pass = !hardFail && score >= suite.passScore;
  let failureMode: string | null = null;
  if (!pass) {
    const failing = suite.failureOrder.find((id) => !criteria[id].pass);
    failureMode = suite.criteria.find((c) => c.id === failing)?.failureMode ?? 'below_threshold';
  }
  const lines = suite.criteria.map((c) => `${criteria[c.id].pass ? '✓' : '✗'} ${c.label}: ${criteria[c.id].note}`);
  const verdict = pass
    ? `PASS — weighted score ${score.toFixed(2)} (bar ${suite.passScore.toFixed(2)}), all hard criteria satisfied.`
    : hardFail
      ? `FAIL — weighted score ${score.toFixed(2)}; a hard criterion failed, which fails the case regardless of score.`
      : `FAIL — weighted score ${score.toFixed(2)} is below the ${suite.passScore.toFixed(2)} bar.`;
  return { criteria, score, pass, failureMode, rationale: [verdict, ...lines].join('\n') };
}

/** Replace the heuristic score of the LLM-judged criterion with a real judge verdict. */
export function applyLlmJudge(suite: SuiteDef, base: JudgeResult, llmScore: number, llmNote: string): JudgeResult {
  const def = suite.criteria.find((c) => c.llmJudged);
  if (!def) return base;
  const s = Math.max(0, Math.min(1, llmScore));
  const bar = def.scale === 5 ? 0.6 : 0.7;
  return finalize(suite, {
    ...base.criteria,
    [def.id]: { score: round(s, 2), pass: s >= bar, note: `LLM judge: ${llmNote}` },
  });
}

export function parseJudgeResponse(text: string): { score: number; rationale: string } | null {
  const obj = parseStrict(text) ?? parseLenient(text);
  if (!obj || typeof obj.score !== 'number') return null;
  return { score: obj.score, rationale: typeof obj.rationale === 'string' ? obj.rationale : '' };
}
