import { DEFAULT_INTENSITY } from '../settings/intensity';
import type { Intensity } from '../settings/intensity';
import { kimeLines } from './kime';
import type { Entrance, Hold, LineDirection, LineExit, RepeatMode } from './types';

// Which synced lines sway like type on water (design spec §9.2, 2027-01-02;
// the motion itself is typesetting/glyphSway.ts). Chosen from the directions,
// the text and the order only, like the rest of the rules, and beside them:
// no field of LineDirection, so neither the rules' other parts nor a Muse
// score change for it.
//
// The sway has to turn up (builds 26 and 27 shipped parts nobody ever saw), so
// it is given by a count, not by chance: the first line that can sway does,
// and then one of every few.

/** How a synced line sways. */
export type LineSway = 'none' | 'soft' | 'strong';

/** One of every `soft` swayable lines sways; a kime line sways strongly once `strong` lines have passed since the last (0: never). */
export const SWAY_EVERY: Readonly<Record<Intensity, { soft: number; strong: number }>> = {
  subtle: { soft: 4, strong: 0 },
  normal: { soft: 2, strong: 5 },
  bold: { soft: 1, strong: 3 },
};

/** Holds that already swing or shake the block, or rule a line under it. */
const HELD: ReadonlySet<Hold> = new Set<Hold>(['furin', 'shake', 'under-grow']);
/** Entrances that show the line through a clip, which would cut a swaying glyph. */
const CLIPPED_IN: ReadonlySet<Entrance> = new Set<Entrance>(['kakejiku', 'unroll', 'under-lift']);
/** The exit that does the same. */
const CLIPPED_OUT: LineExit = 'under-sink';

/** Whether the line's other parts leave its glyphs free to sway. */
export function canSway(direction: LineDirection): boolean {
  return (
    !HELD.has(direction.hold) &&
    !CLIPPED_IN.has(direction.entrance) &&
    direction.exit !== CLIPPED_OUT &&
    // The dots stand beside their glyphs and do not move with them.
    direction.ornament !== 'bouten'
  );
}

export function swayLines(
  lines: readonly string[],
  directions: readonly LineDirection[],
  intensity: Intensity = DEFAULT_INTENSITY,
  repeatMode?: RepeatMode,
): LineSway[] {
  const every = SWAY_EVERY[intensity];
  const kime = kimeLines(lines, repeatMode);
  let sinceSway = Infinity;
  let sinceStrong = Infinity;
  return lines.map((text, i): LineSway => {
    const direction = directions[i];
    if (text.trim() === '') return 'none';
    sinceStrong += 1;
    if (direction === undefined || !canSway(direction)) return 'none';
    sinceSway += 1;
    if (kime[i] === true && every.strong > 0 && sinceStrong >= every.strong) {
      sinceSway = 0;
      sinceStrong = 0;
      return 'strong';
    }
    if (sinceSway < every.soft) return 'none';
    sinceSway = 0;
    return 'soft';
  });
}
