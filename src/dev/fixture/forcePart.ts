import { NAMED_EXITS } from '../../direction/types';
import { ENTRANCE_POOL } from '../../direction/ruleBasedDirector';
import type {
  Camera,
  Entrance,
  Hold,
  LineDirection,
  LineExit,
  Ornament,
  Placement,
  SongDirection,
} from '../../direction/types';

// Development only (assets design §4.1, 段1): see one line part on stage
// without waiting for the rules to choose it, the way a visualizer pattern
// would be forced. Only the fixture song's direction goes through here
// (useFixturePlayback); the rule-based director and the recognized songs'
// directions never do, so the production choice is untouched.
//
// The forced part goes on every shown line of the fixture, except the two
// strong parts the validator forbids twice in a row (`scatter`, `shake`),
// which go on every other shown line (the lines between give up their own
// scatter or shake for `fade` or `still`). The stage's fitGuard still runs on the
// forced lines, so a part that does not fit the line's display time, the
// beat or the back pattern still gives way on stage, as it would in a song.

export type ForcedPart =
  | { slot: 'entrance'; part: Entrance }
  | { slot: 'hold'; part: Hold }
  | { slot: 'exit'; part: Exclude<LineExit, 'auto'> }
  | { slot: 'ornament'; part: Exclude<Ornament, 'none'> }
  | { slot: 'layout'; part: 'key-split' | 'half-vertical' }
  | { slot: 'camera'; part: Exclude<Camera, 'none'> };

const HOLDS: readonly Hold[] = ['still', 'pulse', 'drift', 'shake', 'breathe', 'furin', 'notan', 'under-grow'];
const ORNAMENTS: readonly Exclude<Ornament, 'none'>[] = [
  'rule',
  'frame',
  'grid',
  'circle',
  'numeral',
  'colophon',
  'seigaiha',
  'bouten',
];
const CORNERS: ReadonlySet<Placement> = new Set<Placement>(['top-left', 'top-right', 'bottom-left', 'bottom-right']);

/** Every part that can be forced, in the order the development pill steps through them. */
export const FORCEABLE_PARTS: readonly ForcedPart[] = [
  ...ENTRANCE_POOL.map((part): ForcedPart => ({ slot: 'entrance', part })),
  ...HOLDS.map((part): ForcedPart => ({ slot: 'hold', part })),
  ...NAMED_EXITS.map((part): ForcedPart => ({ slot: 'exit', part })),
  ...ORNAMENTS.map((part): ForcedPart => ({ slot: 'ornament', part })),
  { slot: 'layout', part: 'key-split' },
  { slot: 'layout', part: 'half-vertical' },
  { slot: 'camera', part: 'beat-breath' },
];

const SLOT_MARK: Record<ForcedPart['slot'], string> = {
  entrance: 'E',
  hold: 'H',
  exit: 'X',
  ornament: 'O',
  layout: 'L',
  camera: 'C',
};

/** The pill's label: `PART —` when nothing is forced, else `PART E drop` and the like. */
export function forcedPartLabel(forced: ForcedPart | null): string {
  return forced === null ? 'PART —' : `PART ${SLOT_MARK[forced.slot]} ${forced.part}`;
}

/** The next part after `forced`: none → the first part → … → the last part → none. */
export function nextForcedPart(forced: ForcedPart | null): ForcedPart | null {
  if (forced === null) return FORCEABLE_PARTS[0] ?? null;
  const at = FORCEABLE_PARTS.findIndex((p) => p.slot === forced.slot && p.part === forced.part);
  return at < 0 || at + 1 >= FORCEABLE_PARTS.length ? null : FORCEABLE_PARTS[at + 1]!;
}

function apply(line: LineDirection, forced: ForcedPart): LineDirection {
  switch (forced.slot) {
    case 'entrance':
      return { ...line, entrance: forced.part };
    case 'hold':
      return { ...line, hold: forced.part };
    case 'exit':
      return { ...line, exit: forced.part };
    case 'ornament': {
      const next: LineDirection = { ...line, ornament: forced.part };
      // A colophon takes the corner opposite the line: give it a corner to sit in.
      if (forced.part === 'colophon' && (line.placement === undefined || !CORNERS.has(line.placement))) {
        next.placement = 'top-left';
      }
      // A line with rubies takes neither a colophon nor a seigaiha (§9.3 rule 5).
      if ((forced.part === 'colophon' || forced.part === 'seigaiha') && next.ruby !== undefined) delete next.ruby;
      return next;
    }
    case 'layout':
      return { ...line, layout: forced.part };
    case 'camera':
      return { ...line, camera: forced.part };
  }
}

/**
 * The fixture direction with `forced` put on its shown lines (`texts` are
 * the fixture's line texts, one per direction line). `null` gives the
 * direction back as it is.
 */
export function forcePart(direction: SongDirection, texts: readonly string[], forced: ForcedPart | null): SongDirection {
  if (forced === null) return direction;
  const alternate =
    (forced.slot === 'entrance' && forced.part === 'scatter') || (forced.slot === 'hold' && forced.part === 'shake');
  let shown = 0;
  const lines = direction.lines.map((line, i) => {
    if ((texts[i] ?? '').trim() === '') return line;
    const take = !alternate || shown % 2 === 0;
    shown += 1;
    if (take) return apply(line, forced);
    // A line between two forced ones gives up its own scatter or shake, so
    // the forced part never lands twice in a row.
    if (forced.slot === 'entrance' && line.entrance === 'scatter') return { ...line, entrance: 'fade' as const };
    if (forced.slot === 'hold' && line.hold === 'shake') return { ...line, hold: 'still' as const };
    return line;
  });
  return { ...direction, lines };
}
