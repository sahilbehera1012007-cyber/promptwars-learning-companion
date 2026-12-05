import type { LearningEvidence, LearningGap, ModelAssessmentOutput, ServerRunState } from './types';

// Require actual Binary Search / array-search terminology — bare numbers like "3" or "31" alone are not domain-relevant
const DOMAIN_RELEVANCE_RE =
  /\b(binary\s*search|search|array|sorted|index|indices|idx|mid|middle|floor|half|halves|target|element|elements|inspect|inspected|iteration|iterations|bounds?|pointer)\b|\b(?:low|high)\s*(?:=|:|is)\s*\d+\b.*\b(?:low|high)\s*(?:=|:|is)\s*\d+\b/i;

const UNCERTAINTY_RE =
  /\?|\b(maybe|not|never|except|however|actually|unsure|i\s+think|i\s+guess|guess|probably|perhaps|might\s+be|could\s+be)\b/i;

export function evaluateCheckpoints(text: string): {
  isDomainRelevant: boolean;
  isUncertain: boolean;
  hasInit: boolean;
  hasMid4: boolean;
  hasVal23: boolean;
  hasMid6: boolean;
  hasVal38: boolean;
  hasMid5: boolean;
  hasVal31: boolean;
  hasLow5: boolean;
  hasHigh5: boolean;
  hasFinal5: boolean;
  hasInspections3: boolean;
  contradictionGap: LearningGap | null;
} {
  const lower = text.toLowerCase();
  const isDomainRelevant = DOMAIN_RELEVANCE_RE.test(lower);
  const isUncertain = UNCERTAINTY_RE.test(lower);

  const hasInit =
    /\blow\s*[:=]?\s*0\b/.test(lower) && /\bhigh\s*[:=]?\s*8\b/.test(lower);
  const hasMid4 =
    /\bmid\s*[:=]?\s*4\b/.test(lower) || /\b4,\s*6,\s*5\b/.test(lower);
  const hasVal23 = /\b23\b/.test(lower);
  const hasMid6 =
    /\bmid\s*[:=]?\s*6\b/.test(lower) || /\b4,\s*6,\s*5\b/.test(lower);
  const hasVal38 = /\b38\b/.test(lower);
  const hasMid5 =
    /\bmid\s*[:=]?\s*5\b/.test(lower) || /\b4,\s*6,\s*5\b/.test(lower);
  const hasVal31 = /\b31\b/.test(lower);
  const hasLow5 = /\blow\s*[:=]?\s*5\b/.test(lower);
  const hasHigh5 = /\bhigh\s*[:=]?\s*5\b/.test(lower);
  const hasFinal5 =
    /\b(found\s+at|final\s+index|target\s+index|position)\s*(?:index\s*)?[:=]?\s*5\b/.test(
      lower
    ) || /\bindex\s*[:=]?\s*5\b/.test(lower);
  const hasInspections3 =
    /\b(3|three)\s+(middle\s+)?(elements?|inspections?|checks?|iterations?|steps?)\b/.test(
      lower
    ) || /\binspected\s*[:=]?\s*3\b/.test(lower);

  // Contradiction checks
  const isLinearMisconception =
    /\b(one by one|linear|every element|from left to right|3,\s*8,\s*12)\b/.test(
      lower
    );
  const hasWrongMid = /\bmid\s*(?:[:=]|is|was|to)\s*(?![456]\b)\d+\b/.test(lower);
  const hasWrongLow = /\blow\s*(?:[:=]|is|was|to)\s*(?![05]\b)\d+\b/.test(lower);
  const hasWrongHigh = /\bhigh\s*(?:[:=]|is|was|to)\s*(?![58]\b)\d+\b/.test(lower);
  const hasWrongFinal =
    /\b(?:found at|final index|target index)\s*(?:index\s*)?[:=]?\s*(?!5\b)\d+\b/.test(
      lower
    );
  const hasWrongInspections =
    /\b(?!3\b|three\b)(\d+|one|two|four|five|six|seven|eight|nine)\s+(?:middle\s+)?(?:elements?\s+inspected|inspections?)\b/.test(
      lower
    );
  const hasWrongDirection =
    /\b(?:31\s*(?:is\s*)?(?:greater|>)\s*(?:than\s*)?23.{0,30}high\s*[:=]|31\s*(?:is\s*)?(?:smaller|less|<)\s*(?:than\s*)?38.{0,30}low\s*[:=])\b/.test(
      lower
    );
  const hasWrongArrayLookup =
    /\bmid\s*[:=]?\s*4\b\s*\(\s*(?!23\b)\d+\b/.test(lower) ||
    /\bmid\s*[:=]?\s*6\b\s*\(\s*(?!38\b)\d+\b/.test(lower) ||
    /\bmid\s*[:=]?\s*5\b\s*\(\s*(?!31\b)\d+\b/.test(lower) ||
    /\barray\[4\]\s*[:=]\s*(?!23\b)\d+\b/.test(lower) ||
    /\barray\[6\]\s*[:=]\s*(?!38\b)\d+\b/.test(lower) ||
    /\barray\[5\]\s*[:=]\s*(?!31\b)\d+\b/.test(lower);

  let contradictionGap: LearningGap | null = null;
  if (isLinearMisconception) contradictionGap = 'linear_scan_misconception';
  else if (hasWrongDirection) contradictionGap = 'wrong_boundary_direction';
  else if (hasWrongMid || hasWrongArrayLookup) contradictionGap = 'wrong_mid_calculation';
  else if (hasWrongLow || hasWrongHigh) contradictionGap = 'missing_boundary_update';
  else if (hasWrongFinal || hasWrongInspections) {
    contradictionGap = 'missing_final_index_or_count';
  }

  return {
    isDomainRelevant,
    isUncertain,
    hasInit,
    hasMid4,
    hasVal23,
    hasMid6,
    hasVal38,
    hasMid5,
    hasVal31,
    hasLow5,
    hasHigh5,
    hasFinal5,
    hasInspections3,
    contradictionGap,
  };
}

export function emptyLearningEvidence(): LearningEvidence {
  return { initialBounds: false, firstMid: false, firstValue: false,
    secondMid: false, secondValue: false, thirdMid: false, thirdValue: false,
    lowUpdate: false, highUpdate: false, finalIndex: false, inspectionCount: false };
}

export function collectLearningEvidence(previous: LearningEvidence | undefined, text: string): LearningEvidence {
  const result = { ...emptyLearningEvidence(), ...previous };
  const cp = evaluateCheckpoints(text);
  // Ambiguous or contradictory answers provide no reliable new evidence.
  if (!cp.isDomainRelevant || cp.isUncertain || cp.contradictionGap) return result;
  const current: LearningEvidence = {
    initialBounds: cp.hasInit, firstMid: cp.hasMid4, firstValue: cp.hasMid4 && cp.hasVal23,
    secondMid: cp.hasMid6, secondValue: cp.hasMid6 && cp.hasVal38,
    thirdMid: cp.hasMid5, thirdValue: cp.hasMid5 && cp.hasVal31,
    lowUpdate: cp.hasLow5, highUpdate: cp.hasHigh5,
    finalIndex: cp.hasFinal5, inspectionCount: cp.hasInspections3,
  };
  for (const key of Object.keys(current) as (keyof LearningEvidence)[]) {
    result[key] = result[key] || current[key];
  }
  return result;
}

export function runFallbackTutor(
  _state: ServerRunState,
  learnerInput: string,
  nextTurnNumber: number,
  allowClarification: boolean
): ModelAssessmentOutput {
  const cp = evaluateCheckpoints(learnerInput);

  if (!cp.isDomainRelevant) {
    return {
      verdict: 'off_topic',
      gap: 'off_topic',
      recommendedAction: nextTurnNumber >= 3 ? 'reveal' : 'redirect',
      evidence: 'The submitted message was unrelated to the Binary Search exercise.',
      nextStep:
        'Start by setting low = 0 and high = 8, then calculate the first middle index.',
    };
  }

  // Conservative fallback: a bag of correct numbers is not a trace. Require
  // each mid/value pairing and the comparisons leading to both updates.
  const text = learnerInput.toLowerCase();
  const linkedTrace =
    /\bmid\s*[:=]?\s*4\b\s*\(?\s*(?:array\[4\]\s*[:=]\s*)?23\s*(?:<|less than)\s*31\b[^.]{0,45}\blow\s*[:=]?\s*5\b/.test(text) &&
    /\bmid\s*[:=]?\s*6\b\s*\(?\s*(?:array\[6\]\s*[:=]\s*)?38\s*(?:>|greater than)\s*31\b[^.]{0,45}\bhigh\s*[:=]?\s*5\b/.test(text) &&
    /\bmid\s*[:=]?\s*5\b\s*\(?\s*(?:array\[5\]\s*[:=]\s*)?31\s*(?:==|=|equals?)\s*31\b/.test(text);
  const allCorrect =
    linkedTrace && !cp.isUncertain &&
    !cp.contradictionGap &&
    cp.hasInit &&
    cp.hasMid4 &&
    cp.hasVal23 &&
    cp.hasMid6 &&
    cp.hasVal38 &&
    cp.hasMid5 &&
    cp.hasVal31 &&
    cp.hasLow5 &&
    cp.hasHigh5 &&
    cp.hasFinal5 &&
    cp.hasInspections3;

  if (allCorrect) {
    return {
      verdict: 'correct',
      gap: 'none',
      recommendedAction: 'summary',
      evidence:
        'You correctly traced low=0, high=8, the mid sequence 4 (23), 6 (38), 5 (31), the boundary updates (low=5, high=5), final index 5, and 3 middle-element inspections.',
      nextStep:
        'Try tracing Binary Search on the same sorted array when the target is absent (for example, target 20) to see how low > high terminates the loop.',
    };
  }

  let gap: LearningGap;
  if (cp.contradictionGap) {
    gap = cp.contradictionGap;
  } else if (!cp.hasInit) {
    gap = 'missing_initial_bounds';
  } else if (!cp.hasMid4 || !cp.hasVal23) {
    gap = 'missing_first_mid';
  } else if (!cp.hasLow5 || !cp.hasHigh5) {
    gap = 'missing_boundary_update';
  } else if (!cp.hasMid6 || !cp.hasVal38 || !cp.hasMid5 || !cp.hasVal31) {
    gap = 'missing_remaining_iterations';
  } else {
    gap = 'missing_final_index_or_count';
  }

  const hasAnyDetail =
    cp.hasInit || cp.hasMid4 || cp.hasMid6 || cp.hasLow5 || cp.hasHigh5 || cp.hasFinal5;

  if (
    !hasAnyDetail &&
    !cp.contradictionGap &&
    learnerInput.trim().split(/\s+/).length < 6 &&
    allowClarification &&
    nextTurnNumber === 1
  ) {
    return {
      verdict: 'partial',
      gap,
      recommendedAction: 'clarify',
      evidence:
        'Your initial response was too brief to verify the starting bounds and middle-index trace.',
      nextStep:
        'Practice writing out low, high, and mid = floor((low + high) / 2) at each iteration.',
    };
  }

  if (nextTurnNumber >= 3) {
    return {
      verdict: cp.contradictionGap === 'linear_scan_misconception' ? 'incorrect' : 'partial',
      gap,
      recommendedAction: 'reveal',
      evidence: `Your attempts did not yet complete an unambiguous, consistent trace (${gap.replaceAll('_', ' ')}).`,
      nextStep:
        'Review how low = mid + 1 and high = mid - 1 halve the search range, then re-trace with target 17 in the same array.',
    };
  }

  return {
    verdict: cp.contradictionGap === 'linear_scan_misconception' ? 'incorrect' : 'partial',
    gap,
    recommendedAction: 'hint',
    evidence: `Incomplete, uncertain, or inconsistent trace (${gap.replaceAll('_', ' ')}).`,
    nextStep:
      'Practice computing mid = floor((low + high) / 2) and updating low or high after each comparison.',
  };
}
