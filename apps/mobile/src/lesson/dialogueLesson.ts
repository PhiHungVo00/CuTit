/** RN uses the same reviewed branching dialogue data and A6 engine as Web. */
import { dialogueForLesson, type Dialogue } from '../../../../packages/content/src/course/dialogues';
import type { Lesson, Unit } from '../../../../packages/content/src/course/course';
import { findNode, runStep, scoreRun, type StepResult } from '../../../../packages/exercises/src/dialogue/engine';
import type { SessionOutcome } from './SessionRunner';

/** Release app never shows a draft roleplay or a retired lesson/unit. */
export function reviewedDialogueForLesson(unit: Unit, lesson: Lesson): Dialogue | undefined {
  if (unit.inactive || lesson.inactive || (unit.group === 'intro' && !unit.reviewed)) return undefined;
  return dialogueForLesson(unit.id, lesson, { includeUnreviewed: false });
}

/** Limit the additional filter to dialogue lessons; ordinary curriculum is unchanged. */
export function dialogueContentVisible(unit: Unit, lesson: Lesson): boolean {
  return !lesson.roleplay || reviewedDialogueForLesson(unit, lesson) !== undefined;
}

export const dialogueStepCorrect = (r: StepResult) => r.honorificOk && r.next !== 'end-retry';

export interface DialogueRun {
  readonly nodeId: string;
  readonly pending: { index: number; result: StepResult } | null;
  readonly steps: readonly StepResult[];
  readonly choices: readonly { nodeId: string; index: number }[];
  readonly end: 'end-ok' | 'end-retry' | null;
}

export function startDialogue(dialogue: Dialogue): DialogueRun | null {
  if (!dialogue.reviewed) return null;
  // Invalid/inactive content must never produce a synthetic completion.
  try { findNode(dialogue, dialogue.start); } catch { return null; }
  return { nodeId: dialogue.start, pending: null, steps: [], choices: [], end: null };
}

export function chooseDialogueOption(dialogue: Dialogue, run: DialogueRun, index: number): DialogueRun | null {
  if (!dialogue.reviewed || run.end || run.pending || !Number.isInteger(index)) return null;
  try {
    const result = runStep(dialogue, run.nodeId, index);
    if (result.next !== 'end-ok' && result.next !== 'end-retry') findNode(dialogue, result.next);
    return { ...run, pending: { index, result }, steps: [...run.steps, result],
      choices: [...run.choices, { nodeId: run.nodeId, index }] };
  } catch { return null; }
}

export function advanceDialogue(run: DialogueRun): DialogueRun | null {
  if (run.end || !run.pending) return null;
  const next = run.pending.result.next;
  return next === 'end-ok' || next === 'end-retry'
    ? { ...run, pending: null, end: next }
    : { ...run, pending: null, nodeId: next };
}

/** Same 10-point mapping as Web LessonDialogue; failed branches are never a completed lesson. */
export function dialogueSessionOutcome(dialogue: Dialogue, run: DialogueRun): SessionOutcome | null {
  if (!dialogue.reviewed || run.end !== 'end-ok' || run.pending || !run.choices.length ||
      run.steps.length !== run.choices.length) return null;
  // Re-run the recorded choices from the reviewed start. Never grant a
  // completion from an arbitrary final flag, a forged score, or a retry path.
  let node = dialogue.start;
  const actual: StepResult[] = [];
  try {
    for (const [i, choice] of run.choices.entries()) {
      if (choice.nodeId !== node || !Number.isInteger(choice.index) ||
          node === 'end-ok' || node === 'end-retry') return null;
      const step = runStep(dialogue, node, choice.index);
      const stored = run.steps[i];
      if (step.next !== stored.next || step.graded !== stored.graded || step.honorificOk !== stored.honorificOk) return null;
      actual.push(step);
      node = step.next;
    }
  } catch { return null; }
  if (node !== 'end-ok') return null;
  const { honorificScore } = scoreRun(actual);
  const total = 10;
  return {
    total, firstTryCorrect: Math.round(honorificScore * total), accuracy: honorificScore,
    skipped: 0, pending: 0, pendingSpeak: 0, mistakes: [], weakTones: [],
  };
}
