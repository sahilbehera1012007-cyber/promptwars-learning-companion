import { NextRequest, NextResponse } from 'next/server';
import { getSessionIdFromRequest, setSessionCookie, withDistributedRunLock } from '@/lib/session';
import { getStateStore } from '@/lib/state-store';
import { revealPracticeSolution, submitPracticeStep, type PracticeAnswer } from '@/lib/practice-engine';
import { toPublicRunState } from '@/lib/tutor-engine';

export async function POST(req: NextRequest) {
  let raw: unknown;
  try { raw = await req.json(); } catch { return NextResponse.json({ error: 'Invalid JSON.' }, { status: 400 }); }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return NextResponse.json({error:'Invalid step.'}, {status:400});
  const body = raw as Record<string, unknown>;
  const answer = body.answer as Record<string, unknown> | undefined;
  const reveal = body.action === 'show_solution';
  const validAnswer = answer && typeof answer === 'object' && !Array.isArray(answer) &&
      ['low','high','mid','value'].every(k => Number.isInteger(answer[k]) && (answer[k] as number) >= -1 && (answer[k] as number) <= 1000) &&
      ['left','right','found','absent'].includes(answer.choice as string);
  if (typeof body.expectedRunId !== 'string' || !Number.isInteger(body.expectedTurn) || !Number.isInteger(body.stepIndex) ||
      (body.action !== 'show_solution' && body.action !== 'submit') || (!reveal && !validAnswer)) {
    return NextResponse.json({error:'Complete every step field.'}, {status:400});
  }
  try {
    const store = getStateStore();
    const runId = getSessionIdFromRequest(req);
    if (!runId || runId !== body.expectedRunId) return NextResponse.json({error:'Exercise changed. Reload to continue.'},{status:409});
    const locked = await withDistributedRunLock(store, runId, async () => {
      const current = await store.get(runId);
      if (!current || current.mode !== 'practice' || !current.practice || current.status !== 'active') {
        return NextResponse.json({error:'This practice run has ended or expired. Start a new run.'},{status:409});
      }
      if (current.turnCount !== body.expectedTurn || current.practice.stepIndex !== body.stepIndex) {
        return NextResponse.json({error:'This step changed. Reload to continue.', state:toPublicRunState(current)},{status:409});
      }
      const next = reveal ? revealPracticeSolution(current) : submitPracticeStep(current, answer as unknown as PracticeAnswer);
      const committed = await store.commitTurn(runId, current.turnCount, next);
      if (!committed.ok) return NextResponse.json({error:'Run changed or expired. Start a new run.'},{status:409});
      const res = NextResponse.json(toPublicRunState(next), {headers:{'Cache-Control':'no-store'}});
      setSessionCookie(res, runId);
      return res;
    });
    return locked.locked ? locked.value : NextResponse.json({error:'Another step is being processed.'},{status:409});
  } catch {
    return NextResponse.json({error:'Practice service unavailable. Please try again.'},{status:503});
  }
}
