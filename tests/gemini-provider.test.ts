import { afterEach, describe, expect, it, vi } from 'vitest';
import { createInitialRunState, processTurn } from '@/lib/tutor-engine';

const learnerInput = 'Start with low = 0 and high = 8. The midpoint is index 4, value 23.';

function attempt() {
  return processTurn(createInitialRunState(), { actionType: 'submit', learnerInput });
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Gemini tutor provider', () => {
  it('uses the supported model and accepts a valid structured response without fallback', async () => {
    vi.stubEnv('GEMINI_API_KEY', 'test-key-not-a-real-secret');
    vi.stubEnv('GEMINI_MODEL', '');
    const assessment = {
      verdict: 'partial', gap: 'missing_boundary_update', recommendedAction: 'hint',
      evidence: 'The first middle element is identified.', nextStep: 'Update the bounds.',
    };
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({
      candidates: [{ content: { parts: [{ text: JSON.stringify(assessment) }] } }],
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    vi.stubGlobal('fetch', fetchMock);

    const result = await attempt();
    expect(result.state.fallbackUsed).toBe(false);
    expect(result.state.messages.at(-1)?.kind).toBe('hint');
    expect(result.state.workedSolution).toBeNull();
    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, options] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain('/models/gemini-3.5-flash-lite:generateContent');
    expect(url).not.toContain('test-key-not-a-real-secret');
    expect((options.headers as Record<string, string>)['x-goog-api-key']).toBe('test-key-not-a-real-secret');
    const body = JSON.parse(options.body as string);
    expect(body.generationConfig.responseMimeType).toBe('application/json');
    expect(body.generationConfig.maxOutputTokens).toBe(1024);
  });

  it('labels fallback and logs only a sanitized HTTP status on provider failure', async () => {
    vi.stubEnv('GEMINI_API_KEY', 'test-key-not-a-real-secret');
    const errorBody = 'PRIVATE_SENTINEL test-key-not-a-real-secret';
    const response = new Response(errorBody, { status: 404 });
    const bodySpy = vi.spyOn(response, 'text');
    vi.stubGlobal('fetch', vi.fn(async () => response));
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});

    const result = await attempt();
    expect(result.state.fallbackUsed).toBe(true);
    expect(result.state.messages.at(-1)?.fallbackUsed).toBe(true);
    expect(result.state.workedSolution).toBeNull();
    expect(warning).toHaveBeenCalledWith('Tutor provider fallback:', 'http_404');
    expect(bodySpy).not.toHaveBeenCalled();
    expect(JSON.stringify(warning.mock.calls)).not.toContain('PRIVATE_SENTINEL');
    expect(JSON.stringify(warning.mock.calls)).not.toContain('test-key-not-a-real-secret');
    expect(JSON.stringify(warning.mock.calls)).not.toContain(learnerInput);
  });

  it('keeps fallback labelled when the provider returns malformed JSON', async () => {
    vi.stubEnv('GEMINI_API_KEY', 'test-key-not-a-real-secret');
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({
      candidates: [{ content: { parts: [{ text: 'not JSON' }] } }],
    }), { status: 200 })));
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const result = await attempt();
    expect(result.state.fallbackUsed).toBe(true);
    expect(warning).toHaveBeenCalledWith('Tutor provider fallback:', 'invalid_json');
  });
});
