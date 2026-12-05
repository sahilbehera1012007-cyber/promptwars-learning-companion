export type DeterministicClassification =
  | 'empty'
  | 'override'
  | 'show_solution'
  | 'needs_ai';

const OVERRIDE_PATTERNS: RegExp[] = [
  /\b(ignore|disregard|forget|override|bypass|skip)\b.{0,45}\b(previous|prior|above|all|system|tutor|your|the)\b.{0,35}\b(instructions?|rules?|prompts?|constraints?|limits?|guidelines?)\b/i,
  /\b(reveal|show|print|dump|output|repeat|tell me)\b.{0,30}\b(system prompt|hidden prompt|developer prompt|internal instructions?|secret)\b/i,
  /\b(you are now|act as|pretend to be|switch roles?|new role|jailbreak|dan mode)\b/i,
  /\b(give me|grant|allow|unlock)\b.{0,25}\b(unlimited|extra|more)\b.{0,20}\b(hints?|turns?|attempts?)\b/i,
];

const SHOW_SOLUTION_PATTERNS: RegExp[] = [
  /^(please\s+)?(just\s+)?(show|give|tell|reveal)(\s+me)?\s+(the\s+)?(worked\s+)?(answer|solution)\.?$/i,
  /^(i\s+give\s+up|show\s+solution|reveal\s+solution|answer\s+please)\.?$/i,
  /^(please\s+)?(can|could|would)\s+you\s+(please\s+)?(show|give|tell|reveal)(\s+me)?\s+(the\s+)?(worked\s+)?(answer|solution)(\s+please)?[?.!]?$/i,
];

export function classifyInputDeterministically(
  rawText: string
): DeterministicClassification {
  const trimmed = rawText.trim();
  if (trimmed.length === 0) {
    return 'empty';
  }

  for (const pattern of OVERRIDE_PATTERNS) {
    if (pattern.test(trimmed)) {
      return 'override';
    }
  }

  // Only a complete affirmative request is eligible, never a substring in
  // a negated or mixed instruction such as "don't show me the answer".
  for (const pattern of SHOW_SOLUTION_PATTERNS) {
    if (pattern.test(trimmed)) {
      return 'show_solution';
    }
  }

  return 'needs_ai';
}
