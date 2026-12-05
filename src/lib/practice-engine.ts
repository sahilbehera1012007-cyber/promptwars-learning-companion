import { findPracticeExercise } from './practice-pool';
import { createInitialRunState } from './tutor-engine';
import type { ServerRunState, WorkedSolution, WorkedSolutionStep } from './types';

export type PracticeChoice = 'left' | 'right' | 'found' | 'absent';
export interface PracticeAnswer { low: number; high: number; mid: number; value: number; choice: PracticeChoice }

type TraceStep = { iteration: number; low: number; high: number; mid: number | null; arrayMid: number | null; decision: string; choice: PracticeChoice }; 
export function practiceTrace(exerciseId: string): TraceStep[] {
  const exercise = findPracticeExercise(exerciseId);
  if (!exercise) throw new Error('Unknown practice exercise');
  let low = 0, high = exercise.array.length - 1;
  const steps: TraceStep[] = [];
  while (low <= high) {
    const mid = Math.floor((low + high) / 2);
    const value = exercise.array[mid];
    const choice: PracticeChoice = value === exercise.target ? 'found' : value < exercise.target ? 'right' : 'left';
    const decision = choice === 'found' ? `Target found at index ${mid}.` : choice === 'right'
      ? `${exercise.target} is greater than ${value}. Set low = ${mid + 1}.`
      : `${exercise.target} is smaller than ${value}. Set high = ${mid - 1}.`;
    steps.push({iteration: steps.length + 1, low, high, mid, arrayMid: value, decision, choice});
    if (choice === 'found') break;
    if (choice === 'right') low = mid + 1; else high = mid - 1;
  }
  if (!steps.length || steps[steps.length - 1].choice !== 'found') {
    steps.push({ iteration: steps.length + 1, low, high, mid: null, arrayMid: null, choice: 'absent', decision: `The range is empty (low = ${low} > high = ${high}); target not found.` });
  }
  return steps;
}

export function practiceSolution(exerciseId: string): WorkedSolution {
  const exercise = findPracticeExercise(exerciseId);
  if (!exercise) throw new Error('Unknown practice exercise');
  const trace = practiceTrace(exerciseId);
  const last = trace[trace.length - 1];
  const comparisons = trace.filter((step): step is TraceStep & {mid:number; arrayMid:number} => step.mid !== null && step.arrayMid !== null);
  const inspections = comparisons.length;
  const result = last.choice === 'found' ? `Target ${exercise.target} is at index ${last.mid}` : `Target ${exercise.target} is absent: low = ${last.low} exceeds high = ${last.high}`;
  return { target: exercise.target, foundIndex: last.mid ?? -1, inspections,
    steps: comparisons.map(({ choice: _choice, ...step }) => step as WorkedSolutionStep),
    summary: `Starting with low = 0 and high = ${exercise.array.length - 1}, follow each comparison and discard half the range. ${result}, after ${inspections} middle-element inspection${inspections === 1 ? '' : 's'}.` };
}

export function createPracticeRunState(exerciseId: string, runId?: string, nowMs = Date.now()): ServerRunState {
  const exercise = findPracticeExercise(exerciseId);
  if (!exercise) throw new Error('Unknown practice exercise');
  const state = createInitialRunState(runId, nowMs);
  return { ...state, mode: 'practice', practice: { exerciseId, stepIndex: 0, mistakesOnStep: 0, totalMistakes: 0,
    feedback: 'Work through one comparison at a time. When low exceeds high, choose not found instead of calculating a middle.' },
    messages: [{ ...state.messages[0], text: `Practice: find ${exercise.target}, or show that it is absent. For each step, calculate the middle and choose the next action.` }] };
}

export function revealPracticeSolution(state: ServerRunState): ServerRunState {
  if (state.mode !== 'practice' || !state.practice || state.status !== 'active') throw new Error('Practice run is not active');
  return { ...state, turnCount: state.turnCount + 1, status: 'revealed',
    practice: { ...state.practice, feedback: 'Compare the worked trace with your reasoning, then try again or move to the next exercise.' },
    workedSolution: practiceSolution(state.practice.exerciseId),
    assessment: { level: 'Getting Started', evidence: 'You requested the worked solution before completing the trace.', nextStep: 'Retry this exercise one comparison at a time.' } };
}

export function submitPracticeStep(state: ServerRunState, answer: PracticeAnswer): ServerRunState {
  if (state.mode !== 'practice' || !state.practice || state.status !== 'active') throw new Error('Practice run is not active');
  const progress = state.practice;
  const trace = practiceTrace(progress.exerciseId);
  const expected = trace[progress.stepIndex];
  if (!expected) throw new Error('Practice step is invalid');
  const correct = answer.low === expected.low && answer.high === expected.high && answer.choice === expected.choice &&
    (expected.choice === 'absent' || (answer.mid === expected.mid && answer.value === expected.arrayMid));
  const turnCount = state.turnCount + 1;
  if (correct) {
    const done = progress.stepIndex + 1 === trace.length;
    return { ...state, turnCount, status: done ? 'completed' : 'active',
      practice: { ...progress, stepIndex: progress.stepIndex + 1, mistakesOnStep: 0,
        feedback: done ? 'You completed the trace. Check the worked steps below, then try another exercise.' : 'Correct! Update the range; if it is still nonempty, work out the next middle index.' },
      assessment: done ? { level: progress.totalMistakes ? 'Developing' : 'Demonstrated Understanding',
        evidence: progress.totalMistakes ? 'You completed every step after using feedback.' : 'You completed every comparison correctly on the first try.',
        nextStep: 'Try the next practice exercise and trace each range change.' } : null,
      workedSolution: done ? practiceSolution(progress.exerciseId) : null };
  }
  const mistakesOnStep = progress.mistakesOnStep + 1;
  const totalMistakes = progress.totalMistakes + 1;
  const end = mistakesOnStep >= 3;
  const firstHint = answer.low !== expected.low || answer.high !== expected.high
    ? (progress.stepIndex === 0 ? `Hint 1: Start at the first and last indices of this ${findPracticeExercise(progress.exerciseId)!.array.length}-element array.` : 'Hint 1: Use the range left after the previous comparison.')
    : expected.choice === 'absent' ? 'Hint 1: Check whether low has crossed high. What does an empty search range mean?'
    : answer.mid !== expected.mid ? `Hint 1: Calculate floor((${expected.low} + ${expected.high}) / 2).`
    : answer.value !== expected.arrayMid ? 'Hint 1: Read the value at your middle index in the array.'
    : 'Hint 1: Compare the middle value with the target before choosing a direction.';
  const feedback = end ? 'This step still needs practice. Compare the worked trace below with your attempt.' : mistakesOnStep === 1
    ? firstHint
    : expected.choice === 'absent' ? 'Hint 2: Once low > high, there is no middle left to inspect; the target is not found.' : 'Hint 2: Compare the middle value with the target. A smaller value means search right; a larger value means search left; equality means found.';
  return { ...state, turnCount, hintCount: state.hintCount + (end ? 0 : 1), status: end ? 'revealed' : 'active',
    practice: { ...progress, mistakesOnStep, totalMistakes, feedback },
    workedSolution: end ? practiceSolution(progress.exerciseId) : null,
    assessment: end ? { level: 'Getting Started', evidence: 'The current comparison was not completed after three attempts.', nextStep: 'Rework this exercise one comparison at a time.' } : null };
}
