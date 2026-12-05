import { NextRequest, NextResponse } from 'next/server';
import type { TutorProvider } from '@/lib/ai-tutor';
import {
  getSessionIdFromRequest,
  SessionConfigError,
  setSessionCookie,
  withDistributedRunLock,
} from '@/lib/session';
import {
  getStateStore,
  StateStoreUnavailableError,
  type StateStore,
} from '@/lib/state-store';
import { processTurn, toPublicRunState } from '@/lib/tutor-engine';

interface TurnRequestBody {
  actionType?: unknown;
  learnerInput?: unknown;
  requestId?: unknown;
  expectedTurn?: unknown;
  expectedRunId?: unknown;
}

export async function handleTurnPost(
  req: NextRequest,
  deps?: { store?: StateStore; provider?: TutorProvider }
): Promise<NextResponse> {
  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body' }, { status: 400 });
  }

  if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
    return NextResponse.json(
      { error: 'Request body must be a JSON object' },
      { status: 400 }
    );
  }

  const body = rawBody as TurnRequestBody;
  const actionType = body.actionType;
  if (actionType !== 'submit' && actionType !== 'show_solution') {
    return NextResponse.json({ error: 'Invalid actionType' }, { status: 400 });
  }

  if (body.learnerInput !== undefined && typeof body.learnerInput !== 'string') {
    return NextResponse.json({ error: 'learnerInput must be a string' }, { status: 400 });
  }
  if (typeof body.learnerInput === 'string' && body.learnerInput.length > 4000) {
    return NextResponse.json(
      { error: 'Input exceeds maximum length of 4000 characters' },
      { status: 400 }
    );
  }

  const requestId =
    typeof body.requestId === 'string' && body.requestId.trim().length > 0
      ? body.requestId.trim().slice(0, 100)
      : undefined;
  const expectedTurn =
    typeof body.expectedTurn === 'number' && Number.isInteger(body.expectedTurn)
      ? body.expectedTurn
      : undefined;

  let store: StateStore;
  let runId: string | null;
  try {
    store = deps?.store ?? getStateStore();
    runId = getSessionIdFromRequest(req);
  } catch (err) {
    if (err instanceof StateStoreUnavailableError || err instanceof SessionConfigError) {
      return NextResponse.json({ error: err.message }, { status: 503 });
    }
    return NextResponse.json({ error: 'State store unavailable' }, { status: 503 });
  }
  if (!runId) {
    return NextResponse.json(
      { error: 'Missing or invalid session. Please refresh or click Start New Run.' },
      { status: 409, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  if (body.expectedRunId !== undefined && body.expectedRunId !== runId) {
    return NextResponse.json({ error: 'Exercise changed. Reload to continue.' }, { status: 409 });
  }
  const lockResult = await withDistributedRunLock(store, runId, async () => {
    const latest = await store.get(runId);
    if (!latest) {
      return NextResponse.json(
        { error: 'Run expired or invalidated. Click Start New Run to begin.' },
        { status: 409, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    if (latest.mode === 'practice') {
      return NextResponse.json({ error: 'Use the practice step form for this exercise.' }, { status: 409 });
    }
    const result = await processTurn(
      latest,
      {
        actionType,
        learnerInput: typeof body.learnerInput === 'string' ? body.learnerInput : '',
        requestId,
        expectedTurn,
      },
      deps?.provider
    );

    if (result.conflictError) {
      return NextResponse.json(
        { error: result.conflictError, state: toPublicRunState(result.state) },
        { status: 409, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    if (!result.duplicate) {
      const committed = await store.commitTurn(runId, latest.turnCount, result.state);
      if (!committed.ok) {
        if (committed.reason === 'oversized') {
          return NextResponse.json(
            { error: 'Session state exceeded size limit.' },
            { status: 413, headers: { 'Cache-Control': 'no-store' } }
          );
        }
        if (committed.reason === 'expired') {
          return NextResponse.json(
            {
              error:
                'This run has expired (30-minute limit). Click Start New Run to begin a fresh attempt.',
            },
            { status: 409, headers: { 'Cache-Control': 'no-store' } }
          );
        }
        return NextResponse.json(
          { error: 'Concurrent turn conflict. Please retry.' },
          { status: 409, headers: { 'Cache-Control': 'no-store' } }
        );
      }
    }

    const res = NextResponse.json(toPublicRunState(result.state), {
      headers: { 'Cache-Control': 'no-store' },
    });
    setSessionCookie(res, result.state.runId);
    return res;
  });

  if (!lockResult.locked) {
    return NextResponse.json(
      { error: 'Another turn is currently being processed for this run.' },
      { status: 409, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  return lockResult.value;
}
