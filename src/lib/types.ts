export type UnderstandingLevel =
  | 'Demonstrated Understanding'
  | 'Developing'
  | 'Getting Started';

export type RunStatus = 'active' | 'completed' | 'revealed';

export type MessageRole = 'tutor' | 'learner';

export type MessageKind =
  | 'intro'
  | 'attempt'
  | 'clarification'
  | 'hint'
  | 'redirect'
  | 'summary'
  | 'reveal';

export type LearningGap =
  | 'none'
  | 'linear_scan_misconception'
  | 'missing_initial_bounds'
  | 'missing_first_mid'
  | 'wrong_mid_calculation'
  | 'missing_boundary_update'
  | 'wrong_boundary_direction'
  | 'missing_remaining_iterations'
  | 'missing_final_index_or_count'
  | 'off_topic'
  | 'rule_override'
  | 'show_solution_request';

export interface ChatMessage {
  id: string;
  role: MessageRole;
  kind: MessageKind;
  text: string;
  turnNumber: number;
  fallbackUsed?: boolean;
}

export interface WorkedSolutionStep {
  iteration: number;
  low: number;
  high: number;
  mid: number;
  arrayMid: number;
  decision: string;
}

export interface WorkedSolution {
  steps: WorkedSolutionStep[];
  target: number;
  foundIndex: number;
  inspections: number;
  summary: string;
}

export interface AssessmentSummary {
  level: UnderstandingLevel;
  evidence: string;
  nextStep: string;
}

export interface PracticeProgress {
  exerciseId: string;
  stepIndex: number;
  mistakesOnStep: number;
  totalMistakes: number;
  feedback: string;
}

export interface PublicRunState {
  runId: string;
  mode?: 'challenge' | 'practice';
  practice?: PracticeProgress;
  status: RunStatus;
  turnCount: number;
  maxTurns: number;
  hintCount: number;
  maxHints: number;
  clarificationUsed: boolean;
  messages: ChatMessage[];
  assessment: AssessmentSummary | null;
  workedSolution: WorkedSolution | null;
  fallbackUsed: boolean;
}

// Bounded, derived signals only; never store learner-provided prose.
export interface LearningEvidence {
  initialBounds: boolean;
  firstMid: boolean;
  firstValue: boolean;
  secondMid: boolean;
  secondValue: boolean;
  thirdMid: boolean;
  thirdValue: boolean;
  lowUpdate: boolean;
  highUpdate: boolean;
  finalIndex: boolean;
  inspectionCount: boolean;
}

export interface ServerRunState extends PublicRunState {
  learningEvidence: LearningEvidence;
  createdAt: number;
  expiresAt: number;
  observedGaps: LearningGap[];
  processedRequestIds: string[];
}

export type ModelVerdict =
  | 'correct'
  | 'partial'
  | 'incorrect'
  | 'off_topic'
  | 'override'
  | 'show_solution';

export type ModelRecommendedAction =
  | 'summary'
  | 'clarify'
  | 'hint'
  | 'redirect'
  | 'reveal';

export interface ModelAssessmentOutput {
  verdict: ModelVerdict;
  gap: LearningGap;
  recommendedAction: ModelRecommendedAction;
  evidence: string;
  nextStep: string;
}
