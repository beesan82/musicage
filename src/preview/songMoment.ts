import type { LineTraits } from '../direction/lineTraits';
import type { SongMoment } from './decisionRequest';

export const NO_MOMENT: SongMoment = {
  position: null,
  section: null,
  sections: null,
  lineLength: null,
  lineRepeated: null,
};

/** The section (from 0) of the line at `index`; a blank line belongs to the one before it, the intro to the first. */
export function sectionAt(traits: readonly (LineTraits | null)[], index: number): number {
  for (let i = Math.min(index, traits.length - 1); i >= 0; i -= 1) {
    const line = traits[i];
    if (line) return line.section;
  }
  return 0;
}

/** Where a line stands, as a Muse score counts: section 0 is the intro, the first sung one 1. */
export interface LinePlace {
  section: number;
  /** In its section: 0 its first line, 1 its last (also the only one of a section). */
  at: number;
  /** Half the step between two lines there: how near a scene's `at` counts as this line. */
  half: number;
}

/** The place of the line at `index` (-1 before the first); a blank line has that of the sung line before it. */
export function linePlace(traits: readonly (LineTraits | null)[], index: number): LinePlace {
  for (let i = Math.min(index, traits.length - 1); i >= 0; i -= 1) {
    const line = traits[i];
    if (!line) continue;
    const members = traits.filter((other) => other?.section === line.section);
    const steps = members.length - 1;
    return steps === 0
      ? { section: line.section + 1, at: 1, half: 0 }
      : { section: line.section + 1, at: members.indexOf(line) / steps, half: 0.5 / steps };
  }
  return { section: 0, at: 0, half: 0 };
}

/** How many sections the lines have; 0 when nothing is sung. */
export function sectionCount(traits: readonly (LineTraits | null)[]): number {
  return traits.reduce((most, item) => (item ? Math.max(most, item.section + 1) : most), 0);
}

/**
 * Where the song is, from the line on schedule: the lyrics are read here and
 * only counts come out. `traits` is lineTraitsOf of the same lines.
 */
export function songMoment(
  lines: readonly { startMs: number }[],
  traits: readonly (LineTraits | null)[],
  index: number,
): SongMoment {
  const lastStart = lines[lines.length - 1]?.startMs ?? 0;
  const start = lines[index]?.startMs ?? 0;
  const line = traits[index] ?? null;
  const sections = sectionCount(traits);
  return {
    position: lastStart > 0 ? Math.min(1, Math.max(0, start / lastStart)) : null,
    section: sections > 0 ? sectionAt(traits, index) : null,
    sections: sections > 0 ? sections : null,
    lineLength: line?.length ?? 0,
    lineRepeated: line === null ? false : line.repeated || line.returning,
  };
}
