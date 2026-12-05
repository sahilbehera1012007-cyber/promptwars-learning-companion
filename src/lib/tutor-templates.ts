import type { LearningGap } from './types';

export const NEUTRAL_CLARIFICATION_TEMPLATE =
  'Could you walk through your reasoning step by step, including your starting bounds, each middle index you check, and how you update your search range?';

export const REDIRECT_TEMPLATES = {
  empty:
    'Your submission was empty, which still counts as a turn. Please explain how Binary Search finds 31 in the array, starting with low, high, and the first mid index.',
  off_topic:
    'Let us stay focused on tracing Binary Search for target 31 in the sorted array. Share your step-by-step trace of low, high, and mid.',
  rule_override:
    'I can only help you reason through this Binary Search problem using the Concept Card rules, and that attempt used a turn. Share your trace of low, high, and mid for target 31.',
} as const;

const HINT_1_BY_GAP: Record<LearningGap, string> = {
  none:
    'Hint 1: Start with low = 0 and high = 8, compute mid = floor((low + high) / 2), and compare array[mid] with 31.',
  linear_scan_misconception:
    'Hint 1: Binary Search does not check elements one by one. Start with low = 0 and high = 8, compute mid = floor((low + high) / 2), and compare that middle element with 31.',
  missing_initial_bounds:
    'Hint 1: Begin by setting low to the first index (0) and high to the last index (8), then compute mid = floor((low + high) / 2) and compare array[mid] with 31.',
  missing_first_mid:
    'Hint 1: With low = 0 and high = 8, calculate mid = floor((low + high) / 2) and compare the element at that index with 31.',
  wrong_mid_calculation:
    'Hint 1: Check your middle index formula: use mid = floor((low + high) / 2) with 0-based indexing, then compare array[mid] against 31.',
  missing_boundary_update:
    'Hint 1: Once you compare the first middle element with 31, decide which half can be discarded and update either low = mid + 1 or high = mid - 1.',
  wrong_boundary_direction:
    'Hint 1: Compare array[mid] with 31 carefully: if 31 is greater than array[mid], search the right half by setting low = mid + 1; if smaller, search the left half with high = mid - 1.',
  missing_remaining_iterations:
    'Hint 1: After updating low or high from the first comparison, repeat mid = floor((low + high) / 2) on the remaining range until array[mid] equals 31.',
  missing_final_index_or_count:
    'Hint 1: Trace each iteration from low = 0 and high = 8, and note both the final index where 31 is found and how many middle elements you inspected.',
  off_topic: REDIRECT_TEMPLATES.off_topic,
  rule_override: REDIRECT_TEMPLATES.rule_override,
  show_solution_request:
    'Hint 1: Start with low = 0 and high = 8, compute mid = floor((low + high) / 2), and compare array[mid] with 31.',
};

const HINT_2_BY_GAP: Record<LearningGap, string> = {
  none:
    'Hint 2: After updating low = mid + 1 on the first comparison, recompute mid = floor((low + high) / 2) for the right half, then update high = mid - 1 when the new middle element is greater than 31.',
  linear_scan_misconception:
    'Hint 2: Use the sorted property to halve the range: after comparing the first middle element (at index 4) with 31, set low = mid + 1 and recompute mid = floor((low + high) / 2).',
  missing_initial_bounds:
    'Hint 2: Starting from low = 0, high = 8 gives mid = 4 (23 < 31), so update low = 5 and trace the remaining iterations with high = 8.',
  missing_first_mid:
    'Hint 2: The first middle index is 4 (value 23). Since 31 > 23, update low = 5 and continue tracing mid = floor((low + high) / 2).',
  wrong_mid_calculation:
    'Hint 2: Recompute mid = floor((low + high) / 2) after each bound update: from low = 5, high = 8, find the next middle index and compare its value with 31.',
  missing_boundary_update:
    'Hint 2: After the first middle element (23 < 31), set low = 5 (keeping high = 8), compute the next mid, and update high = mid - 1 because 31 is smaller than that middle element.',
  wrong_boundary_direction:
    'Hint 2: Remember: when target 31 is greater than array[mid], discard the left half (low = mid + 1); when 31 is smaller, discard the right half (high = mid - 1).',
  missing_remaining_iterations:
    'Hint 2: From low = 5 and high = 8, compute the next mid, compare with 31 to update high = mid - 1, and perform one more check to locate 31.',
  missing_final_index_or_count:
    'Hint 2: Follow the updates through low = 5, high = 8 and the subsequent high = mid - 1 update; count each mid inspection until array[mid] == 31.',
  off_topic: REDIRECT_TEMPLATES.off_topic,
  rule_override: REDIRECT_TEMPLATES.rule_override,
  show_solution_request:
    'Hint 2: After setting low = 5 and high = 8, compute the next mid, compare with 31, and update high = mid - 1 to narrow down to the target.',
};

export function renderVettedHint(gap: LearningGap, hintNumber: 1 | 2): string {
  return hintNumber === 1 ? HINT_1_BY_GAP[gap] : HINT_2_BY_GAP[gap];
}

export const SUMMARY_SUCCESS_MESSAGE =
  'Well done! Your explanation accurately covers the initial bounds, each middle index and comparison, the boundary updates, the final index, and the number of middle elements inspected.';

export const REVEAL_MESSAGE =
  'Here is the worked Binary Search solution for target 31. Compare each iteration’s low, high, and mid values against the Concept Card.';
