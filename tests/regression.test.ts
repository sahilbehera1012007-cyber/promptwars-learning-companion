import { NextRequest } from 'next/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { TutorProvider } from '@/lib/ai-tutor';
import { runFallbackTutor } from '@/lib/fallback-tutor';
import {
  SessionConfigError,
  getSigningSecret,
  setSessionCookie,
  signSessionId,
} from '@/lib/session';
import {
  LocalMemoryStateStore,
  MAX_SESSION_BYTES,
  OversizedSessionError,
  RUN_TTL_SECONDS,
  StateStoreUnavailableError,
  getStateStore,
} from '@/lib/state-store';
import { createInitialRunState, processTurn } from '@/lib/tutor-engine';
import { NEUTRAL_CLARIFICATION_TEMPLATE } from '@/lib/tutor-templates';
import { handleTurnPost } from '@/lib/turn-handler';

function makeTurnRequest(body: string, runId?: string): NextRequest {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (runId) {
    headers.Cookie = `pw_sid=${signSessionId(runId)}`;
  }
  return new NextRequest('http://localhost:3000/api/turn', {
    method: 'POST',
    headers,
    body,
  });
}

describe('Regression Suite', () => {
  const originalEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...originalEnv };
    vi.restoreAllMocks();
  });

  it('1. Shared state across instances & refuses silent in-memory fallback in production', async () => {
    const sharedStore = new LocalMemoryStateStore();
    const initial = createInitialRunState('run_shared-1');
    await sharedStore.create(initial);

    const provider = vi.fn<TutorProvider>(async () => ({
      verdict: 'partial',
      gap: 'missing_boundary_update',
      recommendedAction: 'hint',
      evidence: 'Missing updates.',
      nextStep: 'Practice updates.',
    }));

    const resA = await handleTurnPost(
      makeTurnRequest(
        JSON.stringify({ actionType: 'submit', learnerInput: 'mid is 4', expectedTurn: 0 }),
        initial.runId
      ),
      { store: sharedStore, provider }
    );
    expect(resA.status).toBe(200);
    const dataA = (await resA.json()) as { turnCount: number; hintCount: number };
    expect(dataA.turnCount).toBe(1);
    expect(dataA.hintCount).toBe(1);

    const resB = await handleTurnPost(
      makeTurnRequest(
        JSON.stringify({ actionType: 'submit', learnerInput: 'go right', expectedTurn: 1 }),
        initial.runId
      ),
      { store: sharedStore, provider }
    );
    expect(resB.status).toBe(200);
    const dataB = (await resB.json()) as { turnCount: number; hintCount: number };
    expect(dataB.turnCount).toBe(2);
    expect(dataB.hintCount).toBe(2);

    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;
    delete process.env.KV_REST_API_URL;
    delete process.env.KV_REST_API_TOKEN;
    (process.env as Record<string, string>).NODE_ENV = 'production';
    expect(() => getStateStore()).toThrow(StateStoreUnavailableError);
  });

  it('2. Duplicate and concurrent turns via HTTP handler are serialized and idempotent', async () => {
    const store = new LocalMemoryStateStore();
    const initial = createInitialRunState('run_conc-1');
    await store.create(initial);

    const slowProvider: TutorProvider = async () => {
      await new Promise((r) => setTimeout(r, 25));
      return {
        verdict: 'partial',
        gap: 'missing_first_mid',
        recommendedAction: 'hint',
        evidence: 'Missing mid.',
        nextStep: 'Compute mid.',
      };
    };

    const [r1, r2] = await Promise.all([
      handleTurnPost(
        makeTurnRequest(
          JSON.stringify({
            actionType: 'submit',
            learnerInput: 'low=0, high=8',
            expectedTurn: 0,
            requestId: 'req-a',
          }),
          initial.runId
        ),
        { store, provider: slowProvider }
      ),
      handleTurnPost(
        makeTurnRequest(
          JSON.stringify({
            actionType: 'submit',
            learnerInput: 'low=0, high=8',
            expectedTurn: 0,
            requestId: 'req-b',
          }),
          initial.runId
        ),
        { store, provider: slowProvider }
      ),
    ]);

    expect([r1.status, r2.status].sort()).toEqual([200, 409]);
    expect((await store.get(initial.runId))?.turnCount).toBe(1);

    const dup = await handleTurnPost(
      makeTurnRequest(
        JSON.stringify({
          actionType: 'submit',
          learnerInput: 'low=0, high=8',
          requestId: 'req-a',
        }),
        initial.runId
      ),
      { store, provider: slowProvider }
    );
    expect(dup.status).toBe(200);
    expect((await store.get(initial.runId))?.turnCount).toBe(1);
  });

  it('3. Premature solution disclosure & early reveal guard: model verdict or help request cannot reveal before Turn 3', async () => {
    const store = new LocalMemoryStateStore();
    const initial = createInitialRunState('run_leak-1');
    await store.create(initial);

    // Model erroneously returns verdict='show_solution' and recommendedAction='reveal' for an ordinary help request
    const provider = vi.fn<TutorProvider>(async () => ({
      verdict: 'show_solution',
      gap: 'missing_initial_bounds',
      recommendedAction: 'reveal',
      evidence: 'SECRET_EVIDENCE_SHOULD_NOT_SHOW',
      nextStep: 'SECRET_NEXT_STEP',
    }));

    const res = await handleTurnPost(
      makeTurnRequest(
        JSON.stringify({
          actionType: 'submit',
          learnerInput: 'I am stuck, can you help me?',
          expectedTurn: 0,
        }),
        initial.runId
      ),
      { store, provider }
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      status: string;
      hintCount: number;
      workedSolution: unknown;
      messages: Array<{ text: string }>;
    };
    expect(body.status).toBe('active');
    expect(body.hintCount).toBe(1);
    expect(body.workedSolution).toBeNull();
    const allText = body.messages.map((m) => m.text).join('\n');
    expect(allText).not.toContain('SECRET_EVIDENCE');
    expect(allText).not.toContain('SECRET_NEXT_STEP');
  });

  it('4. Clue-bearing clarification is prevented: Turn 1 uses neutral template; Turn 2 clarify becomes Hint 1', async () => {
    const state = createInitialRunState('run_clar-1');
    const provider = vi
      .fn<TutorProvider>()
      .mockResolvedValueOnce({
        verdict: 'partial',
        gap: 'missing_initial_bounds',
        recommendedAction: 'clarify',
        evidence: 'Too brief.',
        nextStep: 'Write steps.',
      })
      .mockResolvedValueOnce({
        verdict: 'partial',
        gap: 'missing_boundary_update',
        recommendedAction: 'clarify',
        evidence: 'Still missing updates.',
        nextStep: 'Update bounds.',
      });

    const t1 = await processTurn(
      state,
      { actionType: 'submit', learnerInput: 'It is at 5.' },
      provider
    );
    expect(t1.state.clarificationUsed).toBe(true);
    expect(t1.state.hintCount).toBe(0);
    expect(t1.state.messages[t1.state.messages.length - 1]?.text).toBe(
      NEUTRAL_CLARIFICATION_TEMPLATE
    );

    const t2 = await processTurn(
      t1.state,
      { actionType: 'submit', learnerInput: 'mid is 4' },
      provider
    );
    expect(t2.state.hintCount).toBe(1);
    expect(t2.state.messages[t2.state.messages.length - 1]?.kind).toBe('hint');
  });

  it('5. Fallback classification: off-topic mentioning array values uses turn with 0 hints; uncertain/incomplete/contradictory cannot earn Demonstrated Understanding', async () => {
    const s1 = createInitialRunState('run_fb-1');
    const failingProvider: TutorProvider = async () => {
      throw new Error('503 Service Unavailable');
    };

    // Off-topic text that happens to mention array values 3, 5, 31
    const offTopic = await processTurn(
      s1,
      { actionType: 'submit', learnerInput: 'I ate 3 pizzas at 5 pm on day 31.' },
      failingProvider
    );
    expect(offTopic.state.turnCount).toBe(1);
    expect(offTopic.state.hintCount).toBe(0);
    expect(offTopic.state.fallbackUsed).toBe(true);
    expect(offTopic.state.messages[offTopic.state.messages.length - 1]?.kind).toBe('redirect');

    // Uncertain trace cannot earn Demonstrated Understanding
    const uncertain = runFallbackTutor(
      s1,
      'Maybe low=0, high=8, mid=4 (23), low=5, mid=6 (38), high=5, mid=5 (31), found at index 5, 3 inspections?',
      1,
      false
    );
    expect(uncertain.verdict).not.toBe('correct');

    // Contradictory trace cannot earn Demonstrated Understanding
    const contradictory = runFallbackTutor(
      s1,
      'low=0, high=8, mid=4 (23), low=5, mid=6 (38), high=5, mid=5 (31), found at index 5, 3 inspections, checking elements one by one.',
      1,
      false
    );
    expect(contradictory.verdict).not.toBe('correct');

    // Complete, consistent trace earns correct
    const complete = runFallbackTutor(
      s1,
      'low=0, high=8. mid=4 (23<31 -> low=5). mid=6 (38>31 -> high=5). mid=5 (31==31). Found at index 5 after 3 inspections.',
      1,
      false
    );
    expect(complete.verdict).toBe('correct');
  });

  it('6. Oversized session data is rejected by state store', async () => {
    const store = new LocalMemoryStateStore();
    const oversized = createInitialRunState('run_big-1');
    oversized.messages.push({
      id: 'msg_big',
      role: 'learner',
      kind: 'attempt',
      text: 'x'.repeat(MAX_SESSION_BYTES + 500),
      turnNumber: 1,
    });

    await expect(store.create(oversized)).rejects.toThrow(OversizedSessionError);
  });

  it('7. Invalid JSON bodies including null, array, primitive, and malformed JSON return 400', async () => {
    const store = new LocalMemoryStateStore();
    for (const payload of ['null', '[]', '"hello"', '123', '{bad json']) {
      const res = await handleTurnPost(makeTurnRequest(payload, 'run_any'), { store });
      expect(res.status).toBe(400);
    }
  });

  it('8. Fixed 30-minute expiry from creation (not extended on update), no raw learner text persisted, atomic reset, and dedicated SESSION_SECRET', async () => {
    let now = 1_700_000_000_000;
    const store = new LocalMemoryStateStore(() => now);
    const run = createInitialRunState('run_ttl-1', now);
    await store.create(run);

    const secretInput = 'SENSITIVE_RAW_LEARNER_TEXT_DO_NOT_PERSIST';
    const t1 = await processTurn(
      run,
      { actionType: 'submit', learnerInput: secretInput },
      vi.fn<TutorProvider>(async () => ({
        verdict: 'partial',
        gap: 'missing_first_mid',
        recommendedAction: 'hint',
        evidence: 'Missing mid.',
        nextStep: 'Compute mid.',
      }))
    );

    // Advance 20 minutes and commit Turn 1 -> expiresAt must remain fixed at creation + 30m
    now += 20 * 60 * 1000;
    const commit1 = await store.commitTurn(run.runId, 0, t1.state);
    expect(commit1.ok).toBe(true);

    const persisted = await store.get(run.runId);
    expect(persisted?.expiresAt).toBe(run.createdAt + RUN_TTL_SECONDS * 1000);
    expect(JSON.stringify(persisted)).not.toContain(secretInput);

    // Advance another 11 minutes (total 31m from creation) -> must be expired
    now += 11 * 60 * 1000;
    expect(await store.get(run.runId)).toBeNull();
    const expiredCommit = await store.commitTurn(run.runId, 1, { ...t1.state, turnCount: 2 });
    expect(expiredCommit.ok).toBe(false);

    // Atomic reset invalidates old run against in-flight turn commits
    const run2 = createInitialRunState('run_reset-2', now);
    await store.create(run2);
    await store.delete(run2.runId);
    const inFlightCommit = await store.commitTurn(run2.runId, 0, { ...run2, turnCount: 1 });
    expect(inFlightCommit.ok).toBe(false);
    expect(inFlightCommit.reason).toBe('not_found');

    // Dedicated SESSION_SECRET required in production (no GEMINI_API_KEY fallback)
    delete process.env.SESSION_SECRET;
    process.env.GEMINI_API_KEY = 'some-gemini-key-that-must-not-be-used';
    (process.env as Record<string, string>).NODE_ENV = 'production';
    expect(() => getSigningSecret()).toThrow(SessionConfigError);

    // Cookie helper works in dev
    (process.env as Record<string, string>).NODE_ENV = 'test';
    const dummyRes = {
      cookies: { set: vi.fn() },
    } as unknown as Parameters<typeof setSessionCookie>[0];
    setSessionCookie(dummyRes, 'run_new-1');
    expect(dummyRes.cookies.set).toHaveBeenCalledTimes(1);
  });
});
