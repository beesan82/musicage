// What the rules read off each line before choosing anything: its text, its
// glyphs and how it repeats. Kept apart from the director so that kime.ts and
// lineTraits.ts can read it without an import cycle (ruleBasedDirector.ts
// re-exports it for its older callers).

/** How many times a line must recur to count as chorus-like (`accent`). */
export const MIN_ACCENT_REPEATS = 2;

/** What the rules read off one non-empty line before choosing anything. */
export interface Shape {
  text: string;
  chars: string[];
  /** Sung MIN_ACCENT_REPEATS times or more: chorus-like, accented on every appearance. */
  repeated: boolean;
  /** A repeated line's second or later appearance. */
  returning: boolean;
  /** A repeated line that opens a run of repeated lines (a structural peak). */
  chorusHead: boolean;
}

export function shapesOf(lines: readonly string[]): (Shape | null)[] {
  const counts = new Map<string, number>();
  for (const line of lines) {
    const t = line.trim();
    if (t) counts.set(t, (counts.get(t) ?? 0) + 1);
  }
  const seen = new Map<string, number>();
  let previousRepeated = false;
  return lines.map((line) => {
    const text = line.trim();
    if (!text) {
      // A blank line ends a section: what follows may open a new peak.
      previousRepeated = false;
      return null;
    }
    const appearance = (seen.get(text) ?? 0) + 1;
    seen.set(text, appearance);
    const repeated = (counts.get(text) ?? 0) >= MIN_ACCENT_REPEATS;
    const chorusHead = repeated && !previousRepeated;
    previousRepeated = repeated;
    return { text, chars: [...text], repeated, returning: repeated && appearance >= 2, chorusHead };
  });
}
