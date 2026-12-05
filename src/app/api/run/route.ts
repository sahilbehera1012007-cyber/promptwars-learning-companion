import { NextRequest, NextResponse } from 'next/server';
import {
  getSessionIdFromRequest,
  SessionConfigError,
  setSessionCookie,
} from '@/lib/session';
import { getStateStore, StateStoreUnavailableError } from '@/lib/state-store';
import { createInitialRunState, toPublicRunState } from '@/lib/tutor-engine';
import { createPracticeRunState } from '@/lib/practice-engine';
import { findPracticeExercise } from '@/lib/practice-pool';

export async function GET(req: NextRequest) {
  try {
    const store = getStateStore();
    const existingRunId = getSessionIdFromRequest(req);
    let state = existingRunId ? await store.get(existingRunId) : null;

    if (!state) {
      state = createInitialRunState();
      await store.create(state);
    }

    const res = NextResponse.json(toPublicRunState(state), {
      headers: { 'Cache-Control': 'no-store' },
    });
    setSessionCookie(res, state.runId);
    return res;
  } catch (err) {
    if (err instanceof StateStoreUnavailableError || err instanceof SessionConfigError) {
      return NextResponse.json({ error: err.message }, { status: 503 });
    }
    return NextResponse.json({ error: 'Failed to load run state' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  let exerciseId = 'challenge';
  if (req.headers.get('content-type')?.includes('application/json')) {
    let body: unknown;
    try { body = await req.json(); } catch { return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 }); }
    if (!body || typeof body !== 'object' || Array.isArray(body) ||
        typeof (body as { exerciseId?: unknown }).exerciseId !== 'string') {
      return NextResponse.json({ error: 'Choose a valid exercise.' }, { status: 400 });
    }
    exerciseId = (body as { exerciseId: string }).exerciseId;
    if (exerciseId !== 'challenge' && !findPracticeExercise(exerciseId)) {
      return NextResponse.json({ error: 'Unknown exercise.' }, { status: 400 });
    }
  }
  try {
    const store = getStateStore();
    const oldRunId = getSessionIdFromRequest(req);
    if (oldRunId) {
      await store.delete(oldRunId);
    }

    const fresh = exerciseId === 'challenge' ? createInitialRunState() : createPracticeRunState(exerciseId);
    await store.create(fresh);

    const res = NextResponse.json(toPublicRunState(fresh), {
      headers: { 'Cache-Control': 'no-store' },
    });
    setSessionCookie(res, fresh.runId);
    return res;
  } catch (err) {
    if (err instanceof StateStoreUnavailableError || err instanceof SessionConfigError) {
      return NextResponse.json({ error: err.message }, { status: 503 });
    }
    return NextResponse.json({ error: 'Failed to reset run state' }, { status: 500 });
  }
}
