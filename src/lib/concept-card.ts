import { PRACTICE_ARRAY, PRACTICE_TARGET } from './problem';
import type { WorkedSolution } from './types';

export const CONCEPT_CARD_SUMMARY = `
Binary Search Concept Card (Source of Truth):
- Learning objective: Explain how Binary Search works on a sorted array, trace changes to its search boundaries (low and high), and identify the position of a target element.
- Algorithm (ascending sorted array, 0-based indexing):
  1. Initialise low = 0 and high = n - 1 (last index).
  2. Calculate mid = floor((low + high) / 2).
  3. Compare array[mid] with target:
     - If array[mid] == target: target found at mid.
     - If array[mid] < target: search right half by setting low = mid + 1.
     - If array[mid] > target: search left half by setting high = mid - 1.
  4. Repeat while low <= high. If low > high, target is not present.
- Important points: Input must be sorted in ascending order; 0-based indexing; each iteration eliminates ~half the remaining search range; Time complexity O(log n); Auxiliary space O(1); distinct elements assumed.
- Practice problem: Array = [${PRACTICE_ARRAY.join(', ')}], Target = ${PRACTICE_TARGET}.
- Reference trace:
  - Iteration 1: low = 0, high = 8, mid = 4, array[4] = 23. 31 > 23 -> set low = 5.
  - Iteration 2: low = 5, high = 8, mid = 6, array[6] = 38. 31 < 38 -> set high = 5.
  - Iteration 3: low = 5, high = 5, mid = 5, array[5] = 31. Target found at index 5.
  - Final result: mid sequence 4, 6, 5; found at index 5; 3 middle elements inspected.
- Evaluation checkpoints:
  1. Initial values of low (0) and high (8).
  2. Mid index and array[mid] in each iteration (mid 4->23, mid 6->38, mid 5->31).
  3. How low or high updates after each comparison (low=5, then high=5).
  4. Final index where target is found (5).
  5. Number of middle elements inspected (3).
- Suggested hint progression:
  - Hint 1: Guide the learner to calculate the first middle index using floor((low + high) / 2) and compare its value with the target.
  - Hint 2: Help the learner narrow the remaining search range by updating low or high based on the comparison, without revealing the final answer.
`.trim();

export const WORKED_SOLUTION: WorkedSolution = {
  steps: [
    {
      iteration: 1,
      low: 0,
      high: 8,
      mid: 4,
      arrayMid: 23,
      decision: '31 is greater than 23. Set low = 5.',
    },
    {
      iteration: 2,
      low: 5,
      high: 8,
      mid: 6,
      arrayMid: 38,
      decision: '31 is smaller than 38. Set high = 5.',
    },
    {
      iteration: 3,
      low: 5,
      high: 5,
      mid: 5,
      arrayMid: 31,
      decision: 'Target found at index 5.',
    },
  ],
  target: PRACTICE_TARGET,
  foundIndex: 5,
  inspections: 3,
  summary:
    'Start with low = 0 and high = 8. Iteration 1 checks mid = 4 (23 < 31), so low becomes 5. Iteration 2 checks mid = 6 (38 > 31), so high becomes 5. Iteration 3 checks mid = 5 (31 == 31), finding the target at index 5 after 3 middle-element inspections.',
};
