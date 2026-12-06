import { shapesOf } from './ruleBasedDirector';

// Kime lines (design spec §9.3 rule 2): (a) the line that opens a run of
// repeated lines, (b) a repeated line's second or later appearance, (c) a
// line ending in an exclamation mark. Read off the text and the order only,
// like the rest of the rules (no volume, no beat, no time).
//
// Build 15d-3 needs them for the back's answer to a kime landing (visualizer
// link.ts). The director's own use of them (strong motions kept for kime
// lines, `repeatMode`) is 15d-1, which is not in the tree yet; it should read
// the same function. Under `replay` (§9.3 rule 3) the kime of a run is its
// first appearance only; there is no `repeatMode` yet, so this is the
// `promote` reading.

const EXCLAIM_END = /[！!]$/u;

/** Which lines are kime lines; false for blank lines. */
export function kimeLines(lines: readonly string[]): boolean[] {
  return shapesOf(lines).map(
    (shape) => shape !== null && (shape.chorusHead || shape.returning || EXCLAIM_END.test(shape.text)),
  );
}

/**
 * Which kime lines the back answers: a kime line whose previous line was not
 * one (§9.3 rule 2, "when kime lines follow each other, the second keeps
 * still"). A blank line ends a run, so the first kime line of a new section
 * is answered. A chorus that comes back answers once, on its first line.
 */
export function backAnswerLines(lines: readonly string[]): boolean[] {
  const kime = kimeLines(lines);
  let previous = false;
  return kime.map((k) => {
    const answer = k && !previous;
    previous = k;
    return answer;
  });
}
