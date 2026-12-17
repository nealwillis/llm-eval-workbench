import type { Provider } from './types.ts';

/** Minimal fetch-based chat clients. No SDKs, so the same code runs in Node (CI) and in the browser (BYOK). */

export interface LlmRequest {
  provider: Provider;
  apiKey: string;
  model: string;
  system: string;
  user: string;
  maxTokens?: number;
  signal?: AbortSignal;
}

export interface LlmResponse {
  text: string;
  inputTokens: number;
  outputTokens: number;
  latencyMs: number;
}

const OPENAI_COMPATIBLE: Record<Exclude<Provider, 'anthropic'>, string> = {
  openai: 'https://api.openai.com/v1/chat/completions',
  groq: 'https://api.groq.com/openai/v1/chat/completions',
};

async function failure(res: Response): Promise<Error> {
  let detail = '';
  try {
    const body = (await res.json()) as { error?: { message?: string } };
    detail = body.error?.message ?? '';
  } catch {
    /* non-JSON error body */
  }
  return new Error(`${res.status} ${res.statusText}${detail ? ` — ${detail}` : ''}`);
}

export async function callLlm(req: LlmRequest): Promise<LlmResponse> {
  const started = performance.now();
  const maxTokens = req.maxTokens ?? 1024;

  if (req.provider === 'anthropic') {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      signal: req.signal,
      headers: {
        'content-type': 'application/json',
        'x-api-key': req.apiKey,
        'anthropic-version': '2023-06-01',
        // Required for direct calls from a browser; harmless from Node.
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body: JSON.stringify({
        model: req.model,
        max_tokens: maxTokens,
        system: req.system,
        messages: [{ role: 'user', content: req.user }],
      }),
    });
    if (!res.ok) throw await failure(res);
    const data = (await res.json()) as {
      content: { type: string; text?: string }[];
      usage: { input_tokens: number; output_tokens: number };
    };
    return {
      text: data.content.map((b) => (b.type === 'text' ? (b.text ?? '') : '')).join(''),
      inputTokens: data.usage.input_tokens,
      outputTokens: data.usage.output_tokens,
      latencyMs: Math.round(performance.now() - started),
    };
  }

  const res = await fetch(OPENAI_COMPATIBLE[req.provider], {
    method: 'POST',
    signal: req.signal,
    headers: { 'content-type': 'application/json', authorization: `Bearer ${req.apiKey}` },
    body: JSON.stringify({
      model: req.model,
      max_completion_tokens: maxTokens,
      messages: [
        { role: 'system', content: req.system },
        { role: 'user', content: req.user },
      ],
    }),
  });
  if (!res.ok) throw await failure(res);
  const data = (await res.json()) as {
    choices: { message: { content: string | null } }[];
    usage?: { prompt_tokens: number; completion_tokens: number };
  };
  return {
    text: data.choices[0]?.message.content ?? '',
    inputTokens: data.usage?.prompt_tokens ?? 0,
    outputTokens: data.usage?.completion_tokens ?? 0,
    latencyMs: Math.round(performance.now() - started),
  };
}
