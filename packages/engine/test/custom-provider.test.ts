import { afterEach, describe, expect, it, vi } from 'vitest';
import type { EngineConfig } from '../src/contracts.ts';
import { needsKey, providerLabel, modelFitsProvider } from '../src/config.ts';
import { balance } from '../src/ledger.ts';
import { callJson, providerHeaders, setEngineConfig, streamChat } from '../src/llm.ts';
import { fakeConfig, fakeCtx, tempDir } from './wp1-helpers.ts';

const dir = tempDir('bm-custom-');
const customConfig = (over: Partial<EngineConfig> = {}): EngineConfig =>
  fakeConfig(dir, {
    provider: 'custom',
    baseUrl: 'https://custom.test/v1',
    apiKey: 'sk-custom-secret-key',
    keySource: 'user-config',
    models: { fast: 'fast-model', reasoning: 'smart-model' },
    ...over,
  });

const sse = (...pieces: string[]): Response => new Response(
  pieces.map(p => `data: ${JSON.stringify({ choices: [{ delta: { content: p } }] })}\n\n`).join('')
    + `data: ${JSON.stringify({ choices: [], usage: { prompt_tokens: 10, completion_tokens: 5 } })}\n\ndata: [DONE]\n\n`,
  { headers: { 'content-type': 'text/event-stream' } },
);

describe('custom OpenAI-compatible provider', () => {
  afterEach(() => { vi.unstubAllGlobals(); setEngineConfig(null); });

  it('is a keyed provider whose model ids are taken as written', () => {
    expect(needsKey('custom')).toBe(true);
    expect(modelFitsProvider('anything/at-all', 'custom')).toBe(true);
    expect(providerLabel('custom')).toBe('Custom provider');
    const headers = providerHeaders(customConfig());
    expect(headers.Authorization).toBe('Bearer sk-custom-secret-key');
    expect(headers['HTTP-Referer']).toBeUndefined();
    expect(headers['X-BiliMind-Client']).toBeUndefined();
  });

  it('sends plain OpenAI fields when streaming, records spend as custom, and skips the balance lookup', async () => {
    const cfg = customConfig();
    const bodies: Record<string, unknown>[] = [];
    const headers: Record<string, string>[] = [];
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      bodies.push(JSON.parse(String(init.body)));
      headers.push(init.headers as Record<string, string>);
      return sse('Hello', ' there');
    });
    const pieces: string[] = [];
    const out = await streamChat(cfg, { stage: 'companion_ask', messages: [{ role: 'user', content: 'hi' }], onDelta: p => pieces.push(p) });
    expect(pieces.join('')).toBe('Hello there');
    expect(bodies).toHaveLength(1);
    expect(bodies[0]).toMatchObject({ model: 'fast-model', stream: true, stream_options: { include_usage: true }, temperature: 0.5, max_tokens: 8192 });
    expect(bodies[0]).not.toHaveProperty('usage');
    expect(bodies[0]).not.toHaveProperty('reasoning');
    expect(bodies[0]).not.toHaveProperty('provider');
    expect(headers[0]!.Authorization).toBe('Bearer sk-custom-secret-key');
    // Unknown custom model: falls back to the conservative price table.
    expect(out.cost_usd).toBeCloseTo((10 * 1.5 + 5 * 4) / 1e6, 9);

    const spent = await balance(cfg);
    expect(spent).toEqual({ usd: null, provider: 'custom' });
  });

  it('asks for JSON in the plain body and allows the smart model without the DeepSeek expensive-model gate', async () => {
    const cfg = customConfig();
    const bodies: Record<string, unknown>[] = [];
    vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
      bodies.push(JSON.parse(String(init.body)));
      return new Response(JSON.stringify({
        choices: [{ message: { content: '{"ok":true}' }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 12, completion_tokens: 8 },
      }), { headers: { 'content-type': 'application/json' } });
    });
    setEngineConfig(cfg);
    const out = await callJson<{ ok: boolean }>(fakeCtx(''), {
      stage: 'outline', system: 'sys', user: 'usr', schema: { type: 'object', required: ['ok'], properties: { ok: { type: 'boolean' } } }, model: 'smart-model', reasoning: true,
    });
    expect(out.data).toEqual({ ok: true });
    expect(bodies[0]).toMatchObject({ model: 'smart-model', response_format: { type: 'json_object' } });
    expect(bodies[0]).not.toHaveProperty('thinking');
    expect(bodies[0]).not.toHaveProperty('reasoning');
    expect(bodies[0]).not.toHaveProperty('usage');
    expect(bodies[0]).not.toHaveProperty('provider');
  });
});
