import { shapesOf } from './shapes';
import type { RepeatMode } from './types';

// Kime lines (design spec §9.3 rule 2): (a) the line that opens a run of
// repeated lines, (b) a repeated line's second or later appearance, (c) a
// line ending in an exclamation mark. Read off the text and the order only,
// like the rest of the rules (no volume, no beat, no time).
//
// The director (15d-1, ruleBasedDirector.ts) keeps its strong motions for
// these lines, and the back answers them (15d-3, visualizer link.ts). Under
// `replay` (§9.3 rule 3) a returning line reproduces its first appearance,
// so the kime of a run is its first appearance only: (b) drops out, and so
// does a returning line that opens a run or ends in "!".

const EXCLAIM_END = /[！!]$/u;

/** Which lines are kime lines; false for blank lines. Absent `repeatMode` reads as `promote`. */
export function kimeLines(lines: readonly string[], repeatMode: RepeatMode = 'promote'): boolean[] {
  return shapesOf(lines).map((shape) => {
    if (shape === null) return false;
    if (repeatMode === 'replay' && shape.returning) return false;
    return shape.chorusHead || shape.returning || EXCLAIM_END.test(shape.text);
  });
}

/**
 * Which kime lines the back answers: a kime line whose previous line was not
 * one (§9.3 rule 2, "when kime lines follow each other, the second keeps
 * still"). A blank line ends a run, so the first kime line of a new section
 * is answered. A chorus that comes back answers once, on its first line
 * (under `replay`, not at all: only its first appearance is a kime).
 */
export function backAnswerLines(lines: readonly string[], repeatMode: RepeatMode = 'promote'): boolean[] {
  const kime = kimeLines(lines, repeatMode);
  let previous = false;
  return kime.map((k) => {
    const answer = k && !previous;
    previous = k;
    return answer;
  });
}
