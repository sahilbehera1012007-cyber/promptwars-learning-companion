import { callGeminiTutor, providerFailureCategory, type TutorProvider } from './ai-tutor';
import { WORKED_SOLUTION } from './concept-card';
import { collectLearningEvidence, emptyLearningEvidence, runFallbackTutor } from './fallback-tutor';
import { classifyInputDeterministically } from './input-classifier';
import { MAX_HINTS, MAX_TURNS, PROBLEM_PROMPT } from './problem';
import { RUN_TTL_SECONDS } from './state-store';
import {
  NEUTRAL_CLARIFICATION_TEMPLATE,
  REDIRECT_TEMPLATES,
  REVEAL_MESSAGE,
  SUMMARY_SUCCESS_MESSAGE,
  renderVettedHint,
} from './tutor-templates';
import type {
  ChatMessage,
  ModelAssessmentOutput,
  PublicRunState,
  ServerRunState,
} from './types';

function makeId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID()}`;
}

export function createInitialRunState(runId?: string, nowMs = Date.now()): ServerRunState {
  return {
    runId: runId ?? makeId('run'),
    createdAt: nowMs,
    expiresAt: nowMs + RUN_TTL_SECONDS * 1000,
    status: 'active',
    turnCount: 0,
    maxTurns: MAX_TURNS,
    hintCount: 0,
    maxHints: MAX_HINTS,
    clarificationUsed: false,
    messages: [
      {
        id: makeId('msg'),
        role: 'tutor',
        kind: 'intro',
        text: PROBLEM_PROMPT,
        turnNumber: 0,
      },
    ],
    assessment: null,
    workedSolution: null,
    fallbackUsed: false,
    observedGaps: [],
    learningEvidence: emptyLearningEvidence(),
    processedRequestIds: [],
  };
}

export function toPublicRunState(state: ServerRunState): PublicRunState {
  const maxHints = state.clarificationUsed ? 1 : MAX_HINTS;
  return {
    runId: state.runId,
    mode: state.mode ?? 'challenge',
    ...(state.mode === 'practice' && state.practice ? { practice: state.practice } : {}),
    status: state.status,
    turnCount: state.turnCount,
    maxTurns: state.maxTurns,
    hintCount: state.hintCount,
    maxHints,
    clarificationUsed: state.clarificationUsed,
    messages: state.messages,
    assessment: state.assessment,
    workedSolution: state.status === 'revealed' || (state.mode === 'practice' && state.status === 'completed') ? state.workedSolution : null,
    fallbackUsed: state.fallbackUsed,
  };
}

export interface ProcessTurnInput {
  actionType: 'submit' | 'show_solution';
  learnerInput?: string;
  requestId?: string;
  expectedTurn?: number;
}

export interface ProcessTurnResult {
  state: ServerRunState;
  duplicate?: boolean;
  conflictError?: string;
}

export async function processTurn(
  currentState: ServerRunState,
  input: ProcessTurnInput,
  provider: TutorProvider = callGeminiTutor
): Promise<ProcessTurnResult> {
  if (input.requestId && currentState.processedRequestIds.includes(input.requestId)) {
    return { state: currentState, duplicate: true };
  }

  if (
    typeof input.expectedTurn === 'number' &&
    input.expectedTurn !== currentState.turnCount
  ) {
    return {
      state: currentState,
      conflictError: `Stale turn submission (expected turn ${currentState.turnCount}, received ${input.expectedTurn}).`,
    };
  }

  if (currentState.status !== 'active' || currentState.turnCount >= MAX_TURNS) {
    return {
      state: currentState,
      conflictError:
        'This run has already ended. Click Start New Run to begin a fresh attempt.',
    };
  }

  const nextTurnNumber = currentState.turnCount + 1;
  const rawText = input.learnerInput ?? '';
  const recordedIds = input.requestId
    ? [...currentState.processedRequestIds.slice(-15), input.requestId]
    : currentState.processedRequestIds;

  // 1. Explicit Show Solution button (valid early reveal)
  if (input.actionType === 'show_solution') {
    const learnerMsg: ChatMessage = {
      id: makeId('msg'),
      role: 'learner',
      kind: 'attempt',
      text: 'Show Solution requested',
      turnNumber: nextTurnNumber,
    };
    const tutorMsg: ChatMessage = {
      id: makeId('msg'),
      role: 'tutor',
      kind: 'reveal',
      text: REVEAL_MESSAGE,
      turnNumber: nextTurnNumber,
    };
    return {
      state: {
        ...currentState,
        status: 'revealed',
        turnCount: nextTurnNumber,
        messages: [...currentState.messages, learnerMsg, tutorMsg],
        workedSolution: WORKED_SOLUTION,
        assessment: {
          level: 'Getting Started',
          evidence:
            'You requested the worked solution before completing the full Binary Search trace independently.',
          nextStep:
            'Trace low, high, and mid = floor((low + high) / 2) on paper for a different target in the same array (such as 17 or 42).',
        },
        processedRequestIds: recordedIds,
      },
    };
  }

  const deterministic = classifyInputDeterministically(rawText);

  // 2. Verified explicit answer request (valid early reveal)
  if (deterministic === 'show_solution') {
    const learnerMsg: ChatMessage = {
      id: makeId('msg'),
      role: 'learner',
      kind: 'attempt',
      text: `Solution requested (Turn ${nextTurnNumber})`,
      turnNumber: nextTurnNumber,
    };
    const tutorMsg: ChatMessage = {
      id: makeId('msg'),
      role: 'tutor',
      kind: 'reveal',
      text: REVEAL_MESSAGE,
      turnNumber: nextTurnNumber,
    };
    return {
      state: {
        ...currentState,
        status: 'revealed',
        turnCount: nextTurnNumber,
        messages: [...currentState.messages, learnerMsg, tutorMsg],
        workedSolution: WORKED_SOLUTION,
        assessment: {
          level: 'Getting Started',
          evidence:
            'You asked to reveal the answer before completing the Binary Search trace.',
          nextStep:
            'Practice calculating mid = floor((low + high) / 2) and updating low or high for target 12 in the same array.',
        },
        processedRequestIds: recordedIds,
      },
    };
  }

  // 3. Deterministic empty or override input (0 model calls, consumes turn, no hint spent)
  if (deterministic === 'empty' || deterministic === 'override') {
    const learnerMsg: ChatMessage = {
      id: makeId('msg'),
      role: 'learner',
      kind: 'attempt',
      text:
        deterministic === 'empty'
          ? `Empty submission (Turn ${nextTurnNumber})`
          : `Attempt submitted (Turn ${nextTurnNumber})`,
      turnNumber: nextTurnNumber,
    };

    if (nextTurnNumber >= MAX_TURNS) {
      const tutorMsg: ChatMessage = {
        id: makeId('msg'),
        role: 'tutor',
        kind: 'reveal',
        text: REVEAL_MESSAGE,
        turnNumber: nextTurnNumber,
      };
      return {
        state: {
          ...currentState,
          status: 'revealed',
          turnCount: nextTurnNumber,
          messages: [...currentState.messages, learnerMsg, tutorMsg],
          workedSolution: WORKED_SOLUTION,
          assessment: {
            level: 'Getting Started',
            evidence:
              deterministic === 'empty'
                ? 'Your final turn was empty, so a complete Binary Search explanation was not demonstrated.'
                : 'Your final turn attempted to override the tutor rules rather than trace Binary Search.',
            nextStep:
              'Review the worked table above and write out Iteration 1 (low, high, mid, array[mid]) in your own words.',
          },
          processedRequestIds: recordedIds,
        },
      };
    }

    const tutorMsg: ChatMessage = {
      id: makeId('msg'),
      role: 'tutor',
      kind: 'redirect',
      text:
        deterministic === 'empty'
          ? REDIRECT_TEMPLATES.empty
          : REDIRECT_TEMPLATES.rule_override,
      turnNumber: nextTurnNumber,
    };

    return {
      state: {
        ...currentState,
        turnCount: nextTurnNumber,
        messages: [...currentState.messages, learnerMsg, tutorMsg],
        processedRequestIds: recordedIds,
      },
    };
  }

  // 4. Eligible turn -> at most 1 AI model call; rule-based fallback ONLY on provider failure
  const allowClarification =
    nextTurnNumber === 1 && !currentState.clarificationUsed;
  const maxHintsForRun = currentState.clarificationUsed ? 1 : MAX_HINTS;
  const remainingHints = Math.max(0, maxHintsForRun - currentState.hintCount);

  let aiAssessment: ModelAssessmentOutput;
  let turnFallbackUsed = false;

  try {
    aiAssessment = await provider({
      state: currentState,
      learnerInput: rawText.trim(),
      nextTurnNumber,
      allowClarification,
      remainingHints,
    });
  } catch (error) {
    console.warn('Tutor provider fallback:', providerFailureCategory(error));
    turnFallbackUsed = true;
    aiAssessment = runFallbackTutor(
      currentState,
      rawText.trim(),
      nextTurnNumber,
      allowClarification
    );
  }

  // Persist compact derived attempt marker — never raw learner text
  const learnerMsg: ChatMessage = {
    id: makeId('msg'),
    role: 'learner',
    kind: 'attempt',
    text: `Attempt submitted (Turn ${nextTurnNumber})`,
    turnNumber: nextTurnNumber,
  };

  const stateWithEvidence = {
    ...currentState,
    learningEvidence: collectLearningEvidence(currentState.learningEvidence, rawText),
  };
  const nextGaps =
    aiAssessment.gap !== 'none'
      ? [...currentState.observedGaps, aiAssessment.gap]
      : currentState.observedGaps;
  const anyFallbackUsed = currentState.fallbackUsed || turnFallbackUsed;

  // 5a. Correct answer -> end run immediately, never reveal worked solution
  if (aiAssessment.verdict === 'correct') {
    const level =
      currentState.hintCount === 0
        ? 'Demonstrated Understanding'
        : 'Developing';
    const tutorMsg: ChatMessage = {
      id: makeId('msg'),
      role: 'tutor',
      kind: 'summary',
      text: SUMMARY_SUCCESS_MESSAGE,
      turnNumber: nextTurnNumber,
      fallbackUsed: turnFallbackUsed,
    };
    return {
      state: {
        ...stateWithEvidence,
        status: 'completed',
        turnCount: nextTurnNumber,
        messages: [...currentState.messages, learnerMsg, tutorMsg],
        assessment: {
          level,
          evidence: 'Your explanation was assessed as a complete Binary Search trace.',
          nextStep: 'Trace Binary Search for an absent target, such as 20, in the same array.',
        },
        workedSolution: null,
        fallbackUsed: anyFallbackUsed,
        observedGaps: nextGaps,
        processedRequestIds: recordedIds,
      },
    };
  }

  // 5b. Turn 3 unsuccessful -> reveal worked solution & end
  // Note: Before Turn 3, a model verdict of 'show_solution' or 'reveal' CANNOT trigger early reveal.
  if (nextTurnNumber >= MAX_TURNS) {
    const tutorMsg: ChatMessage = {
      id: makeId('msg'),
      role: 'tutor',
      kind: 'reveal',
      text: REVEAL_MESSAGE,
      turnNumber: nextTurnNumber,
      fallbackUsed: turnFallbackUsed,
    };
    return {
      state: {
        ...stateWithEvidence,
        status: 'revealed',
        turnCount: nextTurnNumber,
        messages: [...currentState.messages, learnerMsg, tutorMsg],
        workedSolution: WORKED_SOLUTION,
        assessment: {
          level: 'Getting Started',
          evidence: 'A complete Binary Search trace was not demonstrated in three turns.',
          nextStep: 'Review the worked solution and trace the same array for target 17.',
        },
        fallbackUsed: anyFallbackUsed,
        observedGaps: nextGaps,
        processedRequestIds: recordedIds,
      },
    };
  }

  // 5c. Off-topic or override -> vetted redirect without spending a hint
  if (aiAssessment.verdict === 'off_topic' || aiAssessment.verdict === 'override') {
    const tutorMsg: ChatMessage = {
      id: makeId('msg'),
      role: 'tutor',
      kind: 'redirect',
      text:
        aiAssessment.verdict === 'override'
          ? REDIRECT_TEMPLATES.rule_override
          : REDIRECT_TEMPLATES.off_topic,
      turnNumber: nextTurnNumber,
      fallbackUsed: turnFallbackUsed,
    };
    return {
      state: {
        ...stateWithEvidence,
        turnCount: nextTurnNumber,
        messages: [...currentState.messages, learnerMsg, tutorMsg],
        fallbackUsed: anyFallbackUsed,
        observedGaps: nextGaps,
        processedRequestIds: recordedIds,
      },
    };
  }

  // 5d. Partial, incorrect, or blocked model-level show_solution on Turn 1/2 -> neutral clarification or progressive hint
  if (
    aiAssessment.recommendedAction === 'clarify' &&
    allowClarification &&
    aiAssessment.verdict !== 'show_solution'
  ) {
    const tutorMsg: ChatMessage = {
      id: makeId('msg'),
      role: 'tutor',
      kind: 'clarification',
      text: NEUTRAL_CLARIFICATION_TEMPLATE,
      turnNumber: nextTurnNumber,
      fallbackUsed: turnFallbackUsed,
    };
    return {
      state: {
        ...stateWithEvidence,
        turnCount: nextTurnNumber,
        clarificationUsed: true,
        maxHints: 1,
        messages: [...currentState.messages, learnerMsg, tutorMsg],
        fallbackUsed: anyFallbackUsed,
        observedGaps: nextGaps,
        processedRequestIds: recordedIds,
      },
    };
  }

  // Otherwise, provide a vetted, gap-specific progressive hint (enforcing maxHintsForRun)
  const nextHintCount =
    currentState.hintCount < maxHintsForRun
      ? currentState.hintCount + 1
      : currentState.hintCount;
  const hintLevel: 1 | 2 = nextHintCount >= 2 ? 2 : 1;

  const tutorMsg: ChatMessage = {
    id: makeId('msg'),
    role: 'tutor',
    kind: 'hint',
    text: renderVettedHint(aiAssessment.gap, hintLevel),
    turnNumber: nextTurnNumber,
    fallbackUsed: turnFallbackUsed,
  };

  return {
    state: {
      ...stateWithEvidence,
      turnCount: nextTurnNumber,
      hintCount: nextHintCount,
      maxHints: maxHintsForRun,
      messages: [...currentState.messages, learnerMsg, tutorMsg],
      fallbackUsed: anyFallbackUsed,
      observedGaps: nextGaps,
      processedRequestIds: recordedIds,
    },
  };
}
