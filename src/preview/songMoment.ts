import type { LineTraits } from '../direction/lineTraits';
import type { SongMoment } from './decisionRequest';

export const NO_MOMENT: SongMoment = {
  position: null,
  section: null,
  sections: null,
  lineLength: null,
  lineRepeated: null,
};

/**
 * Where the song is, from the line on schedule: the lyrics are read here and
 * only counts come out. A blank line belongs to the section before it, and the
 * intro to the first. `traits` is lineTraitsOf of the same lines.
 */
export function songMoment(
  lines: readonly { startMs: number }[],
  traits: readonly (LineTraits | null)[],
  index: number,
): SongMoment {
  const lastStart = lines[lines.length - 1]?.startMs ?? 0;
  const start = lines[index]?.startMs ?? 0;
  const line = traits[index] ?? null;
  let section = 0;
  for (let i = Math.min(index, traits.length - 1); i >= 0; i -= 1) {
    const before = traits[i];
    if (before) {
      section = before.section;
      break;
    }
  }
  const sections = traits.reduce((most, item) => (item ? Math.max(most, item.section + 1) : most), 0);
  return {
    position: lastStart > 0 ? Math.min(1, Math.max(0, start / lastStart)) : null,
    section: sections > 0 ? section : null,
    sections: sections > 0 ? sections : null,
    lineLength: line?.length ?? 0,
    lineRepeated: line === null ? false : line.repeated || line.returning,
  };
}
