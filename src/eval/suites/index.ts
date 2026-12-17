import type { ModelDef, SuiteDef, SuiteId } from '../types.ts';
import legal from './legal.ts';
import claims from './claims.ts';

export const SUITES: Record<SuiteId, SuiteDef> = {
  'legal-time-entry': legal,
  'claim-extraction': claims,
};

export const SUITE_IDS = Object.keys(SUITES) as SuiteId[];

/** Prices are illustrative list prices (USD per 1M tokens) used to cost the sample runs. */
export const MODELS: ModelDef[] = [
  { id: 'claude-sonnet', label: 'Claude Sonnet', provider: 'anthropic', apiModel: 'claude-sonnet-5-5', inputPer1M: 3, outputPer1M: 15 },
  { id: 'gpt-4o-mini', label: 'GPT-4o-mini', provider: 'openai', apiModel: 'gpt-4o-mini', inputPer1M: 0.15, outputPer1M: 0.6 },
  { id: 'llama-3.3-70b', label: 'Llama-3.3-70B', provider: 'groq', apiModel: 'llama-3.3-70b-versatile', inputPer1M: 0.59, outputPer1M: 0.79 },
];
