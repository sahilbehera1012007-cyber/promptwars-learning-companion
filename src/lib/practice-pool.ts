// Public, original problem descriptions. No answer traces are included here.
export type Difficulty = 'Easy' | 'Medium' | 'Hard';
export interface PracticeExercise {
  id: string;
  title: string;
  topic: string;
  difficulty: Difficulty;
  array: readonly number[];
  target: number;
  description: string;
  example: { array: readonly number[]; target: number; result: string; explanation: string };
}
const presentExample = { array:[4, 9, 15], target:9, result:'Index 1', explanation:'The middle value is 9, so the search ends immediately.' } as const;
const absentExample = { array:[4, 9, 15], target:7, result:'Not found', explanation:'The remaining range becomes empty after the comparisons.' } as const;
export const PRACTICE_EXERCISES: readonly PracticeExercise[] = [
  {id:'middle-match',title:'Find the middle',topic:'Binary Search',difficulty:'Easy',array:[2,5,9,13,17],target:9,description:'Trace a search where the first comparison may settle the answer.',example:presentExample},
  {id:'search-right',title:'Search the right half',topic:'Binary Search',difficulty:'Easy',array:[2,5,9,13,17,21,25],target:21,description:'Find the target by discarding the left half when the middle is too small.',example:presentExample},
  {id:'search-left',title:'Narrow the left half',topic:'Binary Search',difficulty:'Medium',array:[2,5,9,13,17,21,25,29,33],target:2,description:'Find a value at the beginning of the array by repeatedly narrowing left.',example:presentExample},
  {id:'last-element',title:'Reach the last index',topic:'Binary Search',difficulty:'Medium',array:[1,4,7,10,13,16,19,22,25],target:25,description:'Trace all comparisons needed to locate the last element.',example:presentExample},
  {id:'even-length',title:'Even-length search',topic:'Binary Search',difficulty:'Medium',array:[3,8,12,18,24,31],target:12,description:'Use floor rounding when the current range has an even number of values.',example:presentExample},
  {id:'left-interior',title:'Locate a left-side value',topic:'Binary Search',difficulty:'Medium',array:[1,6,11,16,21,26,31,36,41],target:11,description:'Find an interior value after changing direction within the remaining range.',example:presentExample},
  {id:'right-interior',title:'Locate a right-side value',topic:'Binary Search',difficulty:'Medium',array:[3,7,12,18,24,30,37,45,54],target:37,description:'Search a right-side range and account for every inspected middle.',example:presentExample},
  {id:'single-item',title:'One-element boundary',topic:'Binary Search',difficulty:'Easy',array:[14],target:14,description:'Apply the same bounds and middle formula to a single-element array.',example:presentExample},
  {id:'absent-between',title:'Missing between neighbours',topic:'Binary Search',difficulty:'Hard',array:[2,5,9,13,17,21,25,29,33],target:12,description:'The target may be absent. Continue until low exceeds high, then report not found.',example:absentExample},
  {id:'absent-below',title:'Missing below the range',topic:'Binary Search',difficulty:'Hard',array:[4,8,12,16,20,24,28],target:1,description:'Determine whether a target smaller than the values is present; explain termination.',example:absentExample},
  {id:'absent-above',title:'Missing above the range',topic:'Binary Search',difficulty:'Hard',array:[1,4,7,10,13,16,19,22],target:27,description:'Check the right edge carefully and identify when the remaining range is empty.',example:absentExample},
  {id:'absent-single',title:'Missing single value',topic:'Binary Search',difficulty:'Medium',array:[14],target:10,description:'Decide what happens when a one-element search does not match.',example:absentExample},
];
export function findPracticeExercise(id: string) {
  return PRACTICE_EXERCISES.find(exercise => exercise.id === id);
}
