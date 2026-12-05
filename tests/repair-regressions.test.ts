import { describe, expect, it } from 'vitest';
import { buildTutorPrompt, type TutorProvider } from '@/lib/ai-tutor';
import { runFallbackTutor } from '@/lib/fallback-tutor';
import { LocalMemoryStateStore, RUN_TTL_SECONDS } from '@/lib/state-store';
import { classifyInputDeterministically } from '@/lib/input-classifier';
import { createInitialRunState, processTurn } from '@/lib/tutor-engine';

const unavailable: TutorProvider = async () => { throw new Error('offline'); };
const hint: TutorProvider = async () => ({ verdict: 'partial', gap: 'missing_boundary_update', recommendedAction: 'hint', evidence: 'model prose', nextStep: 'model prose' });

describe('Repair regressions', () => {
  it('reveals only for affirmative solution requests and the explicit button', async () => {
    for (const text of ["Please don't show me the answer, just give me a hint.", 'I am stuck, can you help me?', 'Do not show the solution']) {
      const result = await processTurn(createInitialRunState(), { actionType: 'submit', learnerInput: text }, hint);
      expect(result.state.status).toBe('active');
      expect(result.state.workedSolution).toBeNull();
    }
    expect(classifyInputDeterministically('Show me the answer')).toBe('show_solution');
    expect(classifyInputDeterministically('Could you please show me the solution?')).toBe('show_solution');
    expect((await processTurn(createInitialRunState(), {actionType: 'show_solution'})).state.status).toBe('revealed');
  });

  it('redirects off-topic weather containing high and 8 without spending a hint', async () => {
    const r = await processTurn(createInitialRunState(), {actionType: 'submit', learnerInput: "What's the weather high at 8 today?"}, unavailable);
    expect(r.state.turnCount).toBe(1);
    expect(r.state.hintCount).toBe(0);
    expect(r.state.messages.at(-1)?.kind).toBe('redirect');
  });

  it('does not pass contradictions, missing steps or a bag of correct numbers', () => {
    const s = createInitialRunState();
    for (const text of [
      'low=0 high=8 mid=4 23 low=5 mid=6 38 high=5 mid=5 31 found at index 5 3 inspections. Actually mid is 2.',
      'low=0 high=8 mid=4 23 low=5 mid=6 38 high=5 mid=5 31 found at index 5 3 inspections.',
      'low=0 high=8 mid=4 (23<31 -> low=5).',
    ]) expect(runFallbackTutor(s, text, 1, false).verdict).not.toBe('correct');
    expect(runFallbackTutor(s, 'low=0, high=8. mid=4 (23<31 -> low=5). mid=6 (38>31 -> high=5). mid=5 (31==31). Found at index 5 after 3 inspections.', 1, false).verdict).toBe('correct');
  });

  it('carries bounded evidence into the next model prompt without persisting prose', async () => {
    const s = createInitialRunState();
    const privateText = 'I start with low 0 high 8, mid 4 PRIVATE_SENTINEL';
    const r = await processTurn(s, {actionType: 'submit', learnerInput: privateText}, hint);
    expect(r.state.learningEvidence.initialBounds).toBe(true);
    expect(r.state.learningEvidence.firstMid).toBe(true);
    expect(JSON.stringify(r.state)).not.toContain('PRIVATE_SENTINEL');
    const prompt = buildTutorPrompt({state:r.state, learnerInput:'Then I check the right half', nextTurnNumber:2, allowClarification:false, remainingHints:1}).userContent;
    expect(prompt).toContain('"initialBounds":true');
    expect(prompt).toContain('"firstMid":true');
    expect(prompt).not.toContain('PRIVATE_SENTINEL');
    const echoed: TutorProvider = async () => ({ verdict:'correct', gap:'none', recommendedAction:'summary', evidence:'PRIVATE_SENTINEL', nextStep:'PRIVATE_SENTINEL' });
    const final = await processTurn(r.state, {actionType:'submit', learnerInput:'answer'}, echoed);
    expect(JSON.stringify(final.state)).not.toContain('PRIVATE_SENTINEL');
  });

  it('preserves fixed expiry and rejects in-flight commit after reset', async () => {
    let now=1_700_000_000_000;
    const store=new LocalMemoryStateStore(() => now);
    const s=createInitialRunState('run_reset_regression',now);
    await store.create(s);
    const r=await processTurn(s,{actionType:'submit',learnerInput:'low 0 high 8 mid 4'},hint);
    now+=20*60_000;
    expect((await store.commitTurn(s.runId,0,r.state)).ok).toBe(true);
    expect((await store.get(s.runId))?.expiresAt).toBe(s.createdAt+RUN_TTL_SECONDS*1000);
    await store.delete(s.runId);
    expect((await store.commitTurn(s.runId,1,{...r.state,turnCount:2})).ok).toBe(false);
    const fresh=createInitialRunState('run_fresh_regression',now);
    await store.create(fresh);
    expect((await store.get(fresh.runId))?.turnCount).toBe(0);
    expect((await store.get(fresh.runId))?.learningEvidence).toEqual(createInitialRunState('run_other',now).learningEvidence);
  });
});
