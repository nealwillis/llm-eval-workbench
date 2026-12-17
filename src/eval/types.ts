/** Shared types for the eval pipeline (CLI), the bundled artifacts and the UI. */

export type SuiteId = 'legal-time-entry' | 'claim-extraction';
export type Provider = 'anthropic' | 'openai' | 'groq';

export interface CriterionDef {
  id: string;
  label: string;
  /** Contribution to the weighted 0–1 case score. Weights sum to 1. */
  weight: number;
  /** A hard criterion fails the whole case when it fails, regardless of score. */
  hard: boolean;
  /** Failure-mode bucket a failing case is filed under. */
  failureMode: string;
  description: string;
  /** Display scale: 5 renders the 0–1 score as "4/5". */
  scale?: number;
  /** Scored by the LLM judge in live mode (heuristic stand-in when simulated). */
  llmJudged?: boolean;
}

export interface FailureModeDef {
  id: string;
  label: string;
  description: string;
}

export interface ModelDef {
  id: string;
  label: string;
  provider: Provider;
  apiModel: string;
  /** USD per 1M tokens. Illustrative list prices used for the sample runs. */
  inputPer1M: number;
  outputPer1M: number;
}

export interface PromptVersion {
  id: string;
  label: string;
  system: string;
  /** Optional truncation of the case input, in characters. */
  maxInputChars?: number;
}

export interface LegalExpected {
  matterId: string;
  matterName: string;
  minutes: number;
  hours: number;
  keyPhrases: string[];
}

export interface ClaimsExpected {
  claims: { claim: string; quote: string }[];
}

export interface EvalCase {
  id: string;
  title: string;
  kind: string;
  /** The text handed to the model as the user turn. */
  input: string;
  expected: LegalExpected | ClaimsExpected;
  /** Human-readable rubric lines shown in the inspector. */
  rubric: string[];
  /** Gold output; must score 100% under the judge (enforced by build-samples). */
  reference: string;
}

export interface CriterionResult {
  score: number;
  pass: boolean;
  note: string;
}

export interface JudgeResult {
  criteria: Record<string, CriterionResult>;
  score: number;
  pass: boolean;
  failureMode: string | null;
  rationale: string;
}

export interface CaseResult extends JudgeResult {
  caseId: string;
  output: string;
  latencyMs: number;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
}

export interface GateConfig {
  /** Model whose pass rate gates the PR. */
  model: string;
  /** Minimum pass rate, 0–1. */
  threshold: number;
  /** Maximum allowed drop vs. the previous commit, 0–1. */
  maxDrop: number;
}

export interface GateResult {
  passed: boolean;
  passRate: number;
  baselinePassRate: number | null;
  reasons: string[];
}

export interface CommitInfo {
  sha: string;
  message: string;
  author: string;
  date: string;
  promptVersion: string;
  promptLabel: string;
  gate: GateResult;
}

export interface Run {
  commit: string;
  model: string;
  results: CaseResult[];
}

export interface SuiteArtifact {
  schemaVersion: 1;
  /** True for the bundled, simulated sample benchmark runs. */
  sample: boolean;
  mode: 'simulated' | 'live';
  generatedBy: string;
  suite: {
    id: SuiteId;
    name: string;
    description: string;
    passScore: number;
    criteria: CriterionDef[];
    failureModes: FailureModeDef[];
    gate: GateConfig;
  };
  models: ModelDef[];
  commits: CommitInfo[];
  cases: EvalCase[];
  runs: Run[];
}

export type SimMode = string;

/** A suite = cases + prompts + a judge. Everything else is generic. */
export interface SuiteDef {
  id: SuiteId;
  name: string;
  description: string;
  passScore: number;
  criteria: CriterionDef[];
  failureModes: FailureModeDef[];
  /** Order in which failing criteria are checked to pick the failure mode. */
  failureOrder: string[];
  gate: GateConfig;
  prompts: PromptVersion[];
  cases: EvalCase[];
  buildPrompt(c: EvalCase, v: PromptVersion): { system: string; user: string };
  /** Deterministic rubric checks. Pure; runs in Node and in the browser. */
  judge(c: EvalCase, rawOutput: string): JudgeResult;
  /** Prompt for the LLM judge that scores the `llmJudged` criterion. */
  buildJudgePrompt(c: EvalCase, rawOutput: string): { system: string; user: string };
  /** Simulated model: per model → failure mode → probability per prompt version. */
  sim: {
    order: SimMode[];
    p: Record<string, Record<SimMode, number[]>>;
    latencyFactor: number[];
    outputFactor: number[];
    output(c: EvalCase, mode: SimMode | null, modelId: string, slip: boolean): string;
  };
}
