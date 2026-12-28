import { DEFAULT_INTENSITY } from '../settings/intensity';
import type { Intensity } from '../settings/intensity';
import type { FontKey } from '../typesetting/fonts';
import { fnv1a } from './hash';
import { halfVerticalIndex, keyLastFits, keySplitIndex, lineTraitsOf, TO_DOT_MAX_LENGTH, underGrowFits } from './lineTraits';
import type { LineTraits } from './lineTraits';
import { paletteFamilyFor, returningMark, sectionExitPalette } from './palettes';
import { shapesOf } from './shapes';
import type { Shape } from './shapes';
import {
  DEFAULT_IDLE_GLYPHS,
  NAMED_EXITS,
  type Camera,
  type Entrance,
  type Hold,
  type LineDirection,
  type LineExit,
  type Ornament,
  type Placement,
  type RepeatMode,
  type Size,
  type SongDirection,
} from './types';

export { MIN_ACCENT_REPEATS, shapesOf } from './shapes';
export type { Shape } from './shapes';

// The rules (design spec §4 "ルールベース", 2026-11-11 evening, and §9.3,
// build 15d-1): everything follows from the lines' text, their order and the
// song's seed; nothing is random and nothing listens to the room, so the same
// song with the same lyrics always gets the same directions. Volume never
// sets a size.
//
// Two passes. The first sets the type of each line (face, weight, size,
// orientation, emphasis, accent), as before 15d-1. The second sets how it
// moves and what it wears (entrance, hold, exit, placement, ornament,
// camera) under the §9.3 rules: each section draws from a palette fixed at
// its head (rule 1); the strong motions are kept for kime lines (rule 2); a
// repeated line comes back promoted or replayed, per song (rule 3); the
// parts that do not fit a line are dropped first, and the rest are weighed
// by the line's character, by how recently they were used and by their
// affinity with the line's set (rule 4); one ornament a line at most and one
// camera a section (rule 5). What the stage alone can know (the beat period,
// the back pattern, the line's display time) is checked by its fitGuard.

/** Every entrance the rules know (the vocabulary of design spec §4 and §9.2). */
export const ENTRANCE_POOL: readonly Entrance[] = [
  'cut',
  'drop',
  'rise',
  'scatter',
  'trace',
  'fade',
  'print',
  'gather',
  'slide',
  'kakejiku',
  'unroll',
  'under-lift',
  'kanji-first',
  'track-in',
  'track-out',
];
/** The quiet entrances: the only ones an ordinary line draws (§9.3 rule 2). */
const CALM_ENTRANCES: readonly Entrance[] = ['cut', 'fade', 'rise', 'print', 'trace', 'slide', 'track-in', 'track-out', 'under-lift', 'kanji-first'];
/** The strong motions (§9.3 rule 2, assets design §4.4): kime lines only. */
const STRONG_ENTRANCES: ReadonlySet<Entrance> = new Set<Entrance>(['drop', 'gather', 'scatter', 'kakejiku', 'unroll']);
/** A kime line's entrances (§9.3 rule 2). `scatter` is strong but no kime's: the rules never use it. */
const KIME_ENTRANCES: readonly Entrance[] = ['drop', 'gather', 'kakejiku', 'unroll', 'print'];
/** The holds a section may settle on (`shake` is a kime line's own; `under-grow` is given line by line). */
const SECTION_HOLDS: readonly Hold[] = ['still', 'pulse', 'drift', 'breathe', 'furin', 'notan'];
const PLACEMENT_POOL: readonly Placement[] = ['top-right', 'bottom-left', 'center', 'top-left', 'bottom-right'];
const CORNERS: ReadonlySet<Placement> = new Set<Placement>(['top-left', 'top-right', 'bottom-left', 'bottom-right']);
const EXIT_POOL: readonly LineExit[] = ['auto', ...NAMED_EXITS];
/** The ornaments an ordinary line's section may draw on (besides `none`). */
const SECTION_ORNAMENTS: readonly Ornament[] = ['rule', 'grid', 'numeral', 'colophon', 'seigaiha'];
const SIZE_ORDER: readonly Size[] = ['xs', 's', 'm', 'l', 'xl'];
const MINCHO_LIKE: ReadonlySet<FontKey> = new Set<FontKey>(['mincho', 'mincho-old', 'brush']);

const MAX_FONTS = 2;
const MAX_XL_LINES = 3;
/** A line this short may take xl as a short line, budget permitting. */
const XL_SHORT_LENGTH = 4;
/** A returning line this short may take xl (one xl column holds about eight). */
const XL_PEAK_LENGTH = 8;
/** Lines longer than this lie horizontal and never scatter or gather. */
const LONG_LENGTH = 20;
/** The longest line whose orientation is flipped to break a run of three. */
const FLIP_LENGTH = 14;
/** How many shown lines back an entrance is not repeated. */
export const ENTRANCE_MEMORY = 2;
/** For contrast, an ordinary line may step up to a size only if it is no longer than this. */
const CONTRAST_UP_LIMIT: Partial<Record<Size, number>> = { s: 32, m: 22, l: 14 };
// The brief says 0.5, but its own example line (4 kanji in 10 chars) must come out mincho.
const KANJI_MINCHO_RATIO = 0.4;
const HAN = /\p{Script=Han}/u;
const EXCLAIM = /[！!]/;

/** §9.3 rule 1: how many parts a section's palette holds per slot (`none` not counted). */
export const SECTION_PALETTE = { entrance: 3, exit: 2, hold: 1, ornament: 2, placement: 3, camera: 1 } as const;
/** §9.3 rule 1: the entrances a whole song uses. */
export const SONG_ENTRANCES_MAX = 6;
/** The ordinary lines' palettes stop taking new entrances here, leaving room for two of the kime's. */
const CALM_SONG_ENTRANCES_MAX = SONG_ENTRANCES_MAX - 2;
/** §9.2 item 5: a colophon at most this often in a section. */
export const COLOPHON_PER_SECTION = 2;
/** §9.3 rule 4: the fit gates the rules can read off the text. */
export const FURIN_MAX_GLYPHS = 10;
export const TRACK_MAX_GLYPHS = 14;
/** §9.3 rule 4: novelty — the last two shown lines' parts × 0.2, the 3rd to 6th × 0.6. */
const NOVELTY_NEAR = 0.2;
const NOVELTY_FAR = 0.6;
const NOVELTY_REACH = 6;
/** §9.3 rule 4: the affinity of an entrance with the line's set (1.2–1.3). */
const AFFINITY = 1.25;
/** §9.3 rule 4: the seeded wobble on every weight, 0.85 to 1. */
const JITTER_MIN = 0.85;
const KEY_SPLIT_MAX_SHARE = 0.4;
/** §9.3 rule 4 (owner, 2026-12-25): the share of a song's shown lines `under-grow` aims for. */
const UNDER_GROW_SHARE = 0.08;
/** ...but at least this many lines, so that a short song shows it too... */
const UNDER_GROW_MIN_LINES = 2;
/** ...and never more than this share. */
const UNDER_GROW_MAX_SHARE = 0.25;
/** A song of fewer shown lines keeps its section holds untouched. */
const UNDER_GROW_MIN_SONG = 5;
/**
 * §9.3 rule 4 (owner, 2026-12-26): the quiet entrances that seldom win a
 * palette slot. A song starts from the one its number of shown lines points
 * to, so that songs do not all bring in the same one.
 */
const RARE_ENTRANCES: readonly Entrance[] = ['rise', 'track-out', 'cut', 'track-in'];
/** The entrances that give way to them: the two the kanji lines ask for first. */
const COMMON_ENTRANCES: readonly Entrance[] = ['print', 'trace'];
/** A song already wearing a rare entrance on this many lines needs no more of it. */
const RARE_ENOUGH = 2;
/** One trade for this many shown lines... */
const RARE_TRADE_LINES = 5;
/** ...and at most this many in a song (one a section). */
const RARE_TRADES_MAX = 3;
/** One `condense` for this many shown lines. */
const CONDENSE_LINES = 8;
/** `subtle` keeps at most this share of the lines `normal` moves strongly. */
const SUBTLE_STRONG_SHARE = 0.5;
/** `bold` adds this share of them: as many again (owner, 2026-12-28; half of them before)... */
const BOLD_ADDED_SHARE = 1;
/** ...and at least this many, so that a song without a kime line shows it too. */
const BOLD_ADDED_MIN = 4;
/** `bold`'s xl budget for a song (owner, 2026-12-28), in place of MAX_XL_LINES. */
export const BOLD_XL_LINES_MAX = 6;
/** The entrances a whole song may use under `bold`: room for two strong ones more. */
export const BOLD_SONG_ENTRANCES_MAX = SONG_ENTRANCES_MAX + 2;

/** Whether an entrance moves the letter-spacing (gated by length and by the fold). */
function isTracking(e: Entrance): boolean {
  return e === 'track-in' || e === 'track-out';
}

/** A deterministic weight in [JITTER_MIN, 1] for `key`. */
function jitter(key: string): number {
  return JITTER_MIN + (1 - JITTER_MIN) * (fnv1a(key) / 0xffffffff);
}

/** The heaviest candidate (the first on a tie); undefined when there is none above 0. */
function heaviest<T>(weighted: readonly (readonly [T, number])[]): T | undefined {
  let best: T | undefined;
  let bestWeight = 0;
  for (const [item, weight] of weighted) {
    if (weight > bestWeight) {
      best = item;
      bestWeight = weight;
    }
  }
  return best;
}

/** The `n` heaviest candidates, heaviest first. */
function heaviestN<T>(weighted: readonly (readonly [T, number])[], n: number): T[] {
  return [...weighted]
    .filter(([, w]) => w > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, n)
    .map(([item]) => item);
}

/** §9.3 rule 4: how much a part's weight is kept, given the parts of the shown lines before (latest last). */
function novelty<T>(part: T, history: readonly T[]): number {
  const n = history.length;
  for (let back = 1; back <= Math.min(NOVELTY_REACH, n); back++) {
    if (history[n - back] === part) return back <= 2 ? NOVELTY_NEAR : NOVELTY_FAR;
  }
  return 1;
}

function ratio(chars: readonly string[], test: RegExp): number {
  if (chars.length === 0) return 0;
  return chars.filter((c) => test.test(c)).length / chars.length;
}

/** The size by length alone, before xl, returns and contrast. */
function baseSize(length: number): Size {
  if (length <= 12) return 'l';
  if (length <= 20) return 'm';
  if (length <= 30) return 's';
  return 'xs';
}

/** One step up for a returning line; xl only comes from the budget. */
function stepUp(size: Size): Size {
  return SIZE_ORDER[Math.min(SIZE_ORDER.indexOf(size) + 1, SIZE_ORDER.indexOf('l'))]!;
}

/** An ordinary line the same size as the line before: one step up if it is short enough, else one down (not below s). */
function contrast(size: Size, length: number): Size {
  const at = SIZE_ORDER.indexOf(size);
  const up = SIZE_ORDER[at + 1];
  const upLimit = up === undefined ? undefined : CONTRAST_UP_LIMIT[up];
  if (up !== undefined && up !== 'xl' && upLimit !== undefined && length <= upLimit) return up;
  if (at - 1 >= SIZE_ORDER.indexOf('s')) return SIZE_ORDER[at - 1]!;
  return size;
}

function limitFonts(wanted: FontKey, used: Set<FontKey>): FontKey {
  if (used.has(wanted) || used.size < MAX_FONTS) return wanted;
  // A third face is not allowed: pull it toward gothic, or a face already in use.
  return used.has('gothic') ? 'gothic' : [...used][0] ?? 'gothic';
}

/**
 * The entrances a line's character asks for first, best first. A Latin line
 * is read as Latin before it is read as long (design spec §4 lists them in
 * that order): long Latin lines are the only lines `rise` ranks on, and with
 * them read as long, the long lines' `print` and `fade` filled the song's
 * entrances before a short Latin line could bring `rise` in, so it never
 * appeared. What a long line must not do is gated apart (no `scatter` or
 * `gather`, no `track-in` / `track-out` past TRACK_MAX_GLYPHS).
 */
function characterEntrances(t: LineTraits): readonly Entrance[] {
  if (t.exclaim) return ['drop', 'cut', 'slide'];
  if (t.latinRatio >= 0.5) return ['slide', 'cut', 'rise'];
  if (t.length > LONG_LENGTH) return ['slide', 'print', 'fade'];
  if (t.hanRatio >= KANJI_MINCHO_RATIO) return ['print', 'trace', 'fade'];
  return [];
}

/** A returning line's emphasis: its first, middle and last kanji, or its first and last glyph. */
function peakEmphasis(chars: readonly string[]): number[] {
  const han = chars.flatMap((c, i) => (HAN.test(c) ? [i] : []));
  const visible = chars.flatMap((c, i) => (/\s/.test(c) ? [] : [i]));
  const picks =
    han.length > 0
      ? [han[0], han[Math.floor((han.length - 1) / 2)], han[han.length - 1]]
      : [visible[0], visible[visible.length - 1]];
  return [...new Set(picks.filter((i): i is number => i !== undefined))].sort((a, b) => a - b);
}

/** The repeat mode a song takes (§9.3 rule 3): from the seed alone. */
export function repeatModeFor(seed: string): RepeatMode {
  return fnv1a(`${seed}:repeat`) % 2 === 0 ? 'promote' : 'replay';
}

/**
 * Which lines are set xl (at most MAX_XL_LINES).
 *
 * `promote`: returning lines short enough first, the ones opening a chorus
 * before the rest, then in song order; what is left goes to the short lines
 * in song order.
 *
 * `replay` (§9.3 rule 3): the budget goes to the first appearance of a line
 * that opens a run of repeated lines, then to the short lines; a returning
 * line reproduces its first appearance, so a line takes the budget only if
 * every one of its appearances fits in it.
 */
function xlLines(shapes: readonly (Shape | null)[], mode: RepeatMode): Set<number> {
  const xl = new Set<number>();
  if (mode === 'promote') {
    const peaks = shapes
      .flatMap((shape, i) => (shape?.returning && shape.chars.length <= XL_PEAK_LENGTH ? [{ i, head: shape.chorusHead }] : []))
      .sort((a, b) => Number(b.head) - Number(a.head) || a.i - b.i);
    for (const { i } of peaks) if (xl.size < MAX_XL_LINES) xl.add(i);
    shapes.forEach((shape, i) => {
      if (shape && !shape.returning && shape.chars.length <= XL_SHORT_LENGTH && xl.size < MAX_XL_LINES) xl.add(i);
    });
    return xl;
  }
  const appearances = new Map<string, number[]>();
  shapes.forEach((shape, i) => {
    if (shape) appearances.set(shape.text, [...(appearances.get(shape.text) ?? []), i]);
  });
  const take = (shape: Shape) => {
    const all = appearances.get(shape.text) ?? [];
    if (xl.size + all.length > MAX_XL_LINES || all.some((i) => xl.has(i))) return;
    for (const i of all) xl.add(i);
  };
  shapes.forEach((shape) => {
    if (shape && shape.chorusHead && !shape.returning && shape.chars.length <= XL_PEAK_LENGTH) take(shape);
  });
  shapes.forEach((shape) => {
    if (shape && !shape.returning && shape.chars.length <= XL_SHORT_LENGTH) take(shape);
  });
  return xl;
}

/** The type of a line, set in the first pass. */
type LineType = Pick<LineDirection, 'font' | 'weight' | 'size' | 'orientation' | 'emphasis' | 'accent'>;

/**
 * The first pass: each line's type, the rules of design spec §4 (null for
 * blank lines), and each blank line's face. A blank line takes gothic, or a
 * face already in use, in song order like the rest (the two-face limit).
 */
function typeLines(
  shapes: readonly (Shape | null)[],
  mode: RepeatMode,
): { types: (LineType | null)[]; blankFonts: Map<number, FontKey> } {
  const xl = xlLines(shapes, mode);
  const usedFonts = new Set<FontKey>();
  const firstAt = new Map<string, number>();
  const shown: LineType[] = [];
  const types: (LineType | null)[] = [];
  const blankFonts = new Map<number, FontKey>();

  shapes.forEach((shape, i) => {
    if (shape === null) {
      const font = limitFonts('gothic', usedFonts);
      usedFonts.add(font);
      blankFonts.set(i, font);
      types.push(null);
      return;
    }
    const { text, chars, repeated, returning } = shape;
    const first = firstAt.get(text);
    if (first === undefined) firstAt.set(text, i);
    if (mode === 'replay' && returning && first !== undefined) {
      const copy = types[first]!;
      const replay = { ...copy, emphasis: [...copy.emphasis] };
      types.push(replay);
      shown.push(replay);
      return;
    }
    const length = chars.length;
    const previous = shown[shown.length - 1];
    const promoted = mode === 'promote' && returning;

    let wanted: FontKey;
    if (ratio(chars, HAN) >= KANJI_MINCHO_RATIO) wanted = 'mincho';
    else if (EXCLAIM.test(text) || repeated) wanted = 'gothic-heavy';
    else wanted = 'gothic';
    const font = limitFonts(wanted, usedFonts);
    usedFonts.add(font);

    // Size: the xl budget, a returning line one step up, an ordinary line
    // stepped away from the size of the line before it.
    let size: Size;
    if (xl.has(i)) size = 'xl';
    else if (promoted) size = stepUp(baseSize(length));
    else {
      size = baseSize(length);
      if (!repeated && previous?.size === size) size = contrast(size, length);
    }

    // Orientation: Latin and long lines lie down; the rest stand, except that
    // a third standing line in a row (short enough) lies down for a change.
    let orientation: LineDirection['orientation'];
    if (ratio(chars, /[A-Za-z0-9]/) >= 0.5 || length > LONG_LENGTH) orientation = 'horizontal';
    else {
      const lastTwo = shown.slice(-2);
      const run = lastTwo.length === 2 && lastTwo.every((s) => s.orientation === 'vertical');
      orientation = run && length <= FLIP_LENGTH ? 'horizontal' : 'vertical';
    }

    const firstHan = chars.findIndex((c) => HAN.test(c));
    const type: LineType = {
      font,
      weight: font === 'gothic-heavy' || (promoted && font === 'gothic') ? 'bold' : 'regular',
      size,
      orientation,
      emphasis: promoted ? peakEmphasis(chars) : firstHan >= 0 ? [firstHan] : [],
      // A line sung twice or more is "chorus-like" (design spec §4, 2026-11-07):
      // it takes the accent and joins the surge passages, every time.
      accent: repeated,
    };
    types.push(type);
    shown.push(type);
  });
  return { types, blankFonts };
}

/** The face most of the song is set in (the "main face" of the §9.3 fit gates). */
function mainFontOf(types: readonly (LineType | null)[]): FontKey | null {
  const tally = new Map<FontKey, number>();
  for (const t of types) if (t) tally.set(t.font, (tally.get(t.font) ?? 0) + 1);
  let best: FontKey | null = null;
  let most = 0;
  for (const [font, n] of tally) {
    if (n > most) {
      best = font;
      most = n;
    }
  }
  return best;
}

/** What a line is, for the second pass: its traits and its type. */
interface Line {
  t: LineTraits;
  type: LineType;
}

/** The second pass's view of the song. */
interface Song {
  seed: string;
  mode: RepeatMode;
  /** The main face is mincho-like (mincho, old mincho, brush): `seigaiha` fits, `kakejiku` and `furin` gain. */
  minchoMain: boolean;
}

/** §9.3 rule 4: `kakejiku` fits a vertical line, or a horizontal one long enough to run to several rows. */
function kakejikuFits(line: Line): boolean {
  return line.type.orientation === 'vertical' || line.t.length > LONG_LENGTH;
}

/** §9.3 rule 4: `furin` fits a vertical line of FURIN_MAX_GLYPHS glyphs or fewer, never a kime line. */
function furinFits(line: Line): boolean {
  return !line.t.kime && line.type.orientation === 'vertical' && line.t.length <= FURIN_MAX_GLYPHS;
}

/**
 * The weight of a quiet entrance for an ordinary line, before novelty,
 * placement and the wobble; 0 when it does not fit. The line's character
 * ranks its own entrances (1, 0.9, 0.8), the rest weigh 0.5; the set's
 * affinity raises print, trace and track-out for a standing line, slide and
 * track-in for a lying one (§9.3 rule 4). track-out is track-in's pair: the
 * one is raised where the other is not, so neither always outweighs the
 * other (with track-in alone raised, track-out never won a palette slot).
 */
function calmEntranceWeight(e: Entrance, line: Line): number {
  if (!CALM_ENTRANCES.includes(e)) return 0;
  if ((e === 'track-in' || e === 'track-out') && line.t.length > TRACK_MAX_GLYPHS) return 0;
  const ranked = characterEntrances(line.t);
  if (e === 'under-lift' || e === 'kanji-first') {
    if (line.t.kime) return 0;
    if (e === 'under-lift') {
      // Keep slide, cut and rise first on predominantly Latin lines (§4).
      const base = line.t.latinRatio >= 0.5 ? 0.39 : 0.6;
      return base * (line.type.orientation === 'horizontal' ? AFFINITY : 1);
    }
    if (line.t.hanCount < 2 || line.t.kanaCount < 2) return 0;
    const balanced = line.t.hanRatio >= 0.3 && line.t.hanRatio <= 0.6;
    return 0.5 * (line.type.orientation === 'vertical' ? AFFINITY : 1) * (balanced ? AFFINITY : 1);
  }
  const rank = ranked.indexOf(e);
  let w = rank >= 0 ? 1 - 0.1 * rank : 0.5;
  const vertical = line.type.orientation === 'vertical';
  if (vertical && (e === 'print' || e === 'trace' || e === 'track-out')) w *= AFFINITY;
  if (!vertical && (e === 'slide' || e === 'track-in')) w *= AFFINITY;
  // Track-in shares its horizontal and corner affinities with under-lift.
  return e === 'track-in' ? w * 1.05 : w;
}

/**
 * The placement's affinity (§9.3 rule 4): a corner raises fade, rise and
 * track-in; the centre the kime's entrances and track-out (track-in's pair).
 */
function placementAffinity(e: Entrance, placement: Placement): number {
  if (CORNERS.has(placement)) return e === 'fade' || e === 'rise' || e === 'track-in' || e === 'under-lift' ? AFFINITY : 1;
  return e === 'drop' || e === 'gather' || e === 'kakejiku' || e === 'unroll' || e === 'track-out' ? AFFINITY : 1;
}

/** The weight of a kime entrance (§9.3 rule 2), before novelty and the wobble; 0 when it does not fit. */
function kimeEntranceWeight(e: Entrance, line: Line, song: Song): number {
  let w: number;
  switch (e) {
    case 'drop':
      w = line.t.exclaim ? 1.3 : 1;
      break;
    case 'gather':
      // A long line never scatters or gathers.
      w = line.t.length > LONG_LENGTH ? 0 : 0.9;
      break;
    case 'unroll':
      w = kakejikuFits(line) ? 0 : 1;
      break;
    case 'kakejiku':
      // §9.2 item 1: best in a song set in mincho or brush.
      w = !kakejikuFits(line) ? 0 : song.minchoMain ? 1.1 : 0.85;
      break;
    case 'print':
      w = 0.8;
      break;
    default:
      return 0;
  }
  // A kime line stands in the centre.
  return w * placementAffinity(e, 'center');
}

/** Exit gates and affinities (§4.4), before novelty and the seeded wobble. */
function exitWeight(x: LineExit, line: Line, entrance?: Entrance): number {
  switch (x) {
    case 'auto':
      return 1;
    case 'proof-delete':
      return 0.35 * (line.t.hanRatio >= KANJI_MINCHO_RATIO || line.t.long ? 2 : 1) * (line.t.sectionTail ? 1.5 : 1);
    case 'under-sink':
      return 0.75 * (line.t.sectionTail ? AFFINITY : 1) * (entrance === 'under-lift' ? 1.3 : 1);
    case 'key-last':
      return keyLastFits(line.t.chars, line.type.emphasis)
        ? 0.5 * (line.t.kime ? 2.25 : 1) * (line.t.returning ? 1.2 : 1)
        : 0;
    case 'to-dot':
      return line.t.length <= TO_DOT_MAX_LENGTH && !line.t.kime ? 1.15 : 0;
    case 'condense':
      return 0.3 * (line.type.orientation === 'vertical' ? 1.6 : 1) * (line.t.sectionTail ? 2 : 1);
  }
}

/** The weight of a hold a section may settle on, for one of its lines; 0 when it does not fit. */
function holdWeight(h: Hold, line: Line, song: Song): number {
  switch (h) {
    case 'breathe':
      // The base of an ordinary line's hold, more so for long lines (§9.2 item 3).
      return line.t.long ? 1.2 : 1;
    case 'still':
    case 'drift':
      return 0.75;
    case 'pulse':
      return 0.6;
    case 'notan':
      return MINCHO_LIKE.has(line.type.font) ? (line.t.long ? 1.35 : 1) : 0;
    case 'furin':
      return furinFits(line) ? (song.minchoMain ? 1.15 : 0.9) : 0;
    default:
      return 0;
  }
}

/** The weight of `none` against an ornament: an ornament has to outweigh it. */
const NONE_WEIGHT = 0.8;

/**
 * The weight of an ornament for an ordinary line (assets design §4.4, read
 * from §9.2), before novelty and the wobble; 0 when it does not fit.
 * `placement` is the line's, or null while the section's palette is made.
 */
function ornamentWeight(o: Ornament, line: Line, song: Song, placement: Placement | null): number {
  switch (o) {
    case 'none':
      return NONE_WEIGHT;
    case 'rule':
      return line.type.size === 'xl' ? 1.5 : 0.5;
    case 'grid':
      // The print area's grid behind large, short type.
      return (line.type.size === 'xl' || line.type.size === 'l') && line.t.length <= XL_PEAK_LENGTH ? 0.9 : 0.6;
    case 'numeral':
      return line.t.sectionHead ? 1.1 : 0.6;
    case 'colophon':
      // Only where the line sits in a corner (the opposite corner is free).
      if (placement !== null && !CORNERS.has(placement)) return 0;
      return line.t.hanRatio >= KANJI_MINCHO_RATIO ? 0.95 : 0.7;
    case 'seigaiha':
      if (!song.minchoMain) return 0;
      return line.t.sectionHead ? 1.1 : 0.7;
    default:
      return 0;
  }
}

/** A section's palette (§9.3 rule 1), fixed at its head. */
interface SectionPalette {
  entrances: Entrance[];
  exits: LineExit[];
  ornaments: Ornament[];
  placements: Placement[];
  camera: Camera;
  colophons: number;
}

/** What has been shown so far, slot by slot (latest last). */
interface History {
  entrance: Entrance[];
  exit: LineExit[];
  ornament: Ornament[];
  placement: Placement[];
}

/**
 * Sums a part's weight over the section's ordinary lines, with the section's
 * wobble: the parts that suit most of the section come first.
 */
function sectionScores<T extends string>(
  pool: readonly T[],
  lines: readonly Line[],
  weight: (part: T, line: Line) => number,
  key: string,
): [T, number][] {
  return pool.map((part) => {
    // A part that does not fit one of the lines still counts for the others.
    const sum = lines.reduce((acc, line) => acc + weight(part, line), 0);
    return [part, sum * jitter(`${key}:${part}`)];
  });
}

function sectionPalette(
  section: number,
  members: readonly Line[],
  song: Song,
  usedEntrances: Set<Entrance>,
): SectionPalette {
  const key = `${song.seed}:section${section}`;
  // The ordinary lines decide the palette; a section of kime lines only still
  // gets a hold and a camera for them.
  const ordinary = members.filter((l) => !l.t.kime && !(song.mode === 'replay' && l.t.returning));
  const deciding = ordinary.length > 0 ? ordinary : members;

  // Entrances: the best three, new ones only while the song has room.
  const entrances: Entrance[] = [];
  for (const [e] of sectionScores(CALM_ENTRANCES, deciding, calmEntranceWeight, `${key}:entrance`)
    .filter(([, w]) => w > 0)
    .sort((a, b) => b[1] - a[1])) {
    if (entrances.length >= SECTION_PALETTE.entrance) break;
    if (!usedEntrances.has(e) && usedEntrances.size >= CALM_SONG_ENTRANCES_MAX) continue;
    entrances.push(e);
    usedEntrances.add(e);
  }

  const exits = sectionExitPalette(sectionScores(EXIT_POOL, deciding, exitWeight, `${key}:exit`), SECTION_PALETTE.exit);

  const ornaments = heaviestN(
    sectionScores(SECTION_ORNAMENTS, deciding, (o, l) => ornamentWeight(o, l, song, null), `${key}:ornament`),
    SECTION_PALETTE.ornament,
  );
  const placements = heaviestN(
    PLACEMENT_POOL.map((p): [Placement, number] => [p, jitter(`${key}:placement:${p}`)]),
    SECTION_PALETTE.placement,
  );

  // The camera (§9.2 item 10, §9.3 rule 5): one a section, alike on every
  // line; the run of repeated lines breathes on the beat.
  const camera: Camera = members.every((l) => l.t.repeatSection) ? 'beat-breath' : 'none';

  return { entrances, exits, ornaments, placements, camera, colophons: 0 };
}

/** A line that may take `under-grow`, with every line that changes along with it. */
interface UnderGrowCandidate {
  /** The line, and under `replay` its later appearances. */
  indices: readonly number[];
  weight: number;
}

/**
 * Which lines take `under-grow` in a song of `shownCount` lines: the heaviest
 * that fit the target, then, if the song is still short of it, heavier groups
 * of replays as far as the cap allows.
 */
function underGrowLines(candidates: readonly UnderGrowCandidate[], shownCount: number): number[] {
  if (shownCount < UNDER_GROW_MIN_SONG) return [];
  const cap = Math.floor(shownCount * UNDER_GROW_MAX_SHARE);
  const target = Math.min(cap, Math.max(UNDER_GROW_MIN_LINES, Math.round(shownCount * UNDER_GROW_SHARE)));
  const ranked = heaviestN(candidates.map((c) => [c, c.weight] as const), candidates.length);
  const chosen = new Set<number>();
  for (const limit of [target, cap]) {
    for (const { indices } of ranked) {
      if (chosen.size >= target) break;
      if (chosen.has(indices[0]!) || chosen.size + indices.length > limit) continue;
      for (const i of indices) chosen.add(i);
    }
  }
  return [...chosen];
}

/**
 * §9.3 rule 4 (owner, 2026-12-26): brings the rare parts in once every other
 * choice is made, so no choice above shifts and only the commonest parts
 * give way: `print` and `trace` for an entrance, `auto` for an exit. Kime
 * lines, and under `replay` every repeated line, stay as they are.
 */
function widenRareParts(all: readonly (Line | null)[], result: readonly LineDirection[], seed: string, mode: RepeatMode): void {
  const shown = all.flatMap((line) => (line === null ? [] : [line]));
  const directionOf = (line: Line) => result[line.t.index]!;
  const sections = new Map<number, { line: Line; at: number }[]>();
  shown.forEach((line, at) => {
    if (line.t.kime || (mode === 'replay' && line.t.repeated)) return;
    sections.set(line.t.section, [...(sections.get(line.t.section) ?? []), { line, at }]);
  });

  // Entrances: a section trades one part of its palette for a rare one, on
  // every line that wears it. The palette grows no larger, and the lines stay
  // as far apart as they were.
  const wearing = (e: Entrance) => shown.filter((line) => directionOf(line).entrance === e).length;
  const start = shown.length % RARE_ENTRANCES.length;
  const wanted = [...RARE_ENTRANCES.slice(start), ...RARE_ENTRANCES.slice(0, start)]
    .filter((e) => wearing(e) < RARE_ENOUGH)
    .slice(0, Math.min(RARE_TRADES_MAX, Math.floor(shown.length / RARE_TRADE_LINES)))
    // The ones with a gate of their own choose first, while there is most to choose from.
    .sort((a, b) => Number(isTracking(b)) - Number(isTracking(a)));
  const traded = new Set<number>();
  for (const rare of wanted) {
    if (wearing(rare) === 0 && new Set(shown.map((line) => directionOf(line).entrance)).size >= SONG_ENTRANCES_MAX) continue;
    const trades = [...sections].flatMap(([section, members]) => {
      if (traded.has(section)) return [];
      return COMMON_ENTRANCES.flatMap((common) => {
        const group = members.filter(({ line }) => directionOf(line).entrance === common);
        // The song keeps wearing the common part somewhere else.
        if (group.length === 0 || group.length >= wearing(common)) return [];
        const fits = group.every(({ line, at }) => {
          const near = shown.slice(Math.max(0, at - ENTRANCE_MEMORY), at + ENTRANCE_MEMORY + 1);
          return (
            calmEntranceWeight(rare, line) > 0 &&
            // A folded line takes no tracking (halfVerticalIndex).
            !(isTracking(rare) && directionOf(line).layout === 'half-vertical') &&
            near.every((other) => directionOf(other).entrance !== rare)
          );
        });
        if (!fits) return [];
        const suits = group.reduce(
          (sum, { line }) =>
            sum + calmEntranceWeight(rare, line) * placementAffinity(rare, directionOf(line).placement ?? 'center'),
          0,
        );
        const weight = (suits / group.length) * jitter(`${seed}:section${section}:rare:${rare}:${common}`);
        return [[{ section, group }, weight] as const];
      });
    });
    const trade = heaviest(trades);
    if (trade === undefined) continue;
    for (const { line } of trade.group) directionOf(line).entrance = rare;
    traded.add(trade.section);
  }

  // `condense`: one line at most in a section whose ordinary lines leave
  // plainly, so the section keeps to two exits and never pairs it with
  // `under-sink`.
  const target = Math.floor(shown.length / CONDENSE_LINES);
  let condensed = shown.filter((line) => directionOf(line).exit === 'condense').length;
  const endings = [...sections].flatMap(([section, members]) => {
    if (members.some(({ line }) => (directionOf(line).exit ?? 'auto') !== 'auto')) return [];
    return members.flatMap(({ line, at }) =>
      // A line that could fold keeps its exit: a fold and `condense` exclude each other.
      halfVerticalIndex(line.t.chars, directionOf(line)) >= 0
        ? []
        : [[{ section, line, at }, exitWeight('condense', line) * jitter(`${seed}:${line.t.index}:exit:rare`)] as const],
    );
  });
  const condensedSections = new Set<number>();
  for (const { section, line, at } of heaviestN(endings, endings.length)) {
    if (condensed >= target) break;
    if (condensedSections.has(section)) continue;
    if ([shown[at - 1], shown[at + 1]].some((other) => other !== undefined && directionOf(other).exit === 'condense')) continue;
    directionOf(line).exit = 'condense';
    condensedSections.add(section);
    condensed += 1;
  }
}

/** The shown lines up to ENTRANCE_MEMORY away from the one at `at`, itself left out. */
function linesNear(shown: readonly Line[], at: number): Line[] {
  return shown.filter((_, i) => i !== at && Math.abs(i - at) <= ENTRANCE_MEMORY);
}

/**
 * `subtle` (owner, 2026-12-27): keeps the strong motion on at most
 * SUBTLE_STRONG_SHARE of the lines that have one, and gives the rest a quiet
 * entrance and their section's hold. Under `replay` a repeated line is kept
 * or quieted together with every line that copies it.
 */
function thinStrongLines(
  all: readonly (Line | null)[],
  result: readonly LineDirection[],
  sectionHolds: ReadonlyMap<number, Hold>,
  seed: string,
  mode: RepeatMode,
): void {
  const shown = all.flatMap((line) => (line === null ? [] : [line]));
  const directionOf = (line: Line) => result[line.t.index]!;
  const strong = shown.filter((line) => isStrongLine(directionOf(line)));
  const groups = new Map<string, Line[]>();
  for (const line of strong) {
    const key = mode === 'replay' && line.t.repeated ? `text:${line.t.text}` : `line:${line.t.index}`;
    groups.set(key, [...(groups.get(key) ?? []), line]);
  }
  const ranked = heaviestN(
    [...groups.values()].map((group) => {
      const { chorusHead, returning, index } = group[0]!.t;
      return [group, (chorusHead || returning ? AFFINITY : 1) * jitter(`${seed}:${index}:subtle`)] as const;
    }),
    groups.size,
  );
  let room = Math.floor(strong.length * SUBTLE_STRONG_SHARE);
  const quieted = ranked.filter((group) => {
    if (group.length > room) return true;
    room -= group.length;
    return false;
  });

  for (const group of quieted.sort((a, b) => a[0]!.t.index - b[0]!.t.index)) {
    const first = group[0]!;
    let entrance = directionOf(first).entrance;
    if (isStrongEntrance(entrance)) {
      const wornBy = (lines: readonly Line[]) =>
        new Set(lines.filter((line) => !group.includes(line)).map((line) => directionOf(line).entrance));
      const near = wornBy(group.flatMap((line) => linesNear(shown, shown.indexOf(line))));
      const worn = wornBy(shown);
      const fitting = CALM_ENTRANCES.filter((e) => !near.has(e)).map((e): [Entrance, number] => [
        e,
        calmEntranceWeight(e, first) * placementAffinity(e, 'center') * jitter(`${seed}:${first.t.index}:subtle:${e}`),
      ]);
      entrance =
        heaviest(fitting.filter(([e]) => worn.has(e) || worn.size < SONG_ENTRANCES_MAX)) ?? heaviest(fitting) ?? 'fade';
    }
    for (const line of group) {
      const direction = directionOf(line);
      direction.entrance = entrance;
      if (direction.hold === 'shake') direction.hold = sectionHolds.get(line.t.section) ?? 'still';
    }
  }
}

/**
 * `bold` (owner, 2026-12-27): gives a strong entrance to lines that only just
 * miss one: a kime line that drew a quiet entrance, then a section's first
 * line, its last, then any other. Never beside another strong line, never the
 * same entrance within ENTRANCE_MEMORY lines. Under `replay` a repeated line
 * stays as it is, and a folded line keeps its entrance.
 */
function addStrongLines(all: readonly (Line | null)[], result: readonly LineDirection[], song: Song): void {
  const { seed, mode } = song;
  const shown = all.flatMap((line) => (line === null ? [] : [line]));
  const directionOf = (line: Line) => result[line.t.index]!;
  const strongAt = (at: number) => {
    const line = shown[at];
    return line !== undefined && isStrongLine(directionOf(line));
  };
  const candidates = shown.flatMap((line, at) => {
    const { t } = line;
    if (t.kimeFollows || (mode === 'replay' && t.repeated)) return [];
    if (strongAt(at) || directionOf(line).layout === 'half-vertical') return [];
    // The steps are wider than the wobble, so a later kind never goes first.
    const rank = t.kime ? 4 : t.sectionHead ? 3 : t.sectionTail ? 2 : 1;
    return [[at, rank * jitter(`${seed}:${t.index}:bold`)] as const];
  });
  const strongCount = shown.filter((_, at) => strongAt(at)).length;
  let left = Math.max(BOLD_ADDED_MIN, Math.ceil(strongCount * BOLD_ADDED_SHARE));
  for (const at of heaviestN(candidates, candidates.length)) {
    if (left === 0) break;
    if (strongAt(at - 1) || strongAt(at + 1)) continue;
    const line = shown[at]!;
    const near = new Set(linesNear(shown, at).map((other) => directionOf(other).entrance));
    const worn = new Set(shown.map((other) => directionOf(other).entrance));
    const entrance = heaviest(
      KIME_ENTRANCES.filter(
        (e) => isStrongEntrance(e) && !near.has(e) && (worn.has(e) || worn.size < BOLD_SONG_ENTRANCES_MAX),
      ).map((e): [Entrance, number] => [
        e,
        kimeEntranceWeight(e, line, song) * jitter(`${seed}:${line.t.index}:bold:${e}`),
      ]),
    );
    if (entrance === undefined) continue;
    directionOf(line).entrance = entrance;
    left -= 1;
  }
}

/**
 * `bold` (owner, 2026-12-28): sets more of the lines that move strongly in xl,
 * up to BOLD_XL_LINES_MAX in the song, kime lines before the rest. Only a line
 * short enough for xl, in a plain layout, and never beside another xl line.
 * Under `replay` a repeated line takes it with every line that copies it, or
 * not at all.
 */
function addXlLines(
  all: readonly (Line | null)[],
  result: readonly LineDirection[],
  seed: string,
  mode: RepeatMode,
): void {
  const shown = all.flatMap((line) => (line === null ? [] : [line]));
  const directionOf = (line: Line) => result[line.t.index]!;
  const xlAt = (at: number) => {
    const line = shown[at];
    return line !== undefined && directionOf(line).size === 'xl';
  };
  const fits = (line: Line) => {
    const { entrance, hold, layout } = directionOf(line);
    // `unroll` needs the line in one row, and an xl row holds about five
    // glyphs; `furin` and `under-grow` are laid out for the size they have.
    const limit = entrance === 'unroll' ? XL_SHORT_LENGTH : XL_PEAK_LENGTH;
    return (
      isStrongLine(directionOf(line)) &&
      line.t.length <= limit &&
      (layout === undefined || layout === 'plain') &&
      hold !== 'furin' &&
      hold !== 'under-grow'
    );
  };
  const groups = new Map<string, number[]>();
  shown.forEach((line, at) => {
    const key = mode === 'replay' && line.t.repeated ? `text:${line.t.text}` : `line:${line.t.index}`;
    groups.set(key, [...(groups.get(key) ?? []), at]);
  });
  const candidates = [...groups.values()].flatMap((group) => {
    if (group.some((at) => xlAt(at) || !fits(shown[at]!))) return [];
    const { kime, index } = shown[group[0]!]!.t;
    return [[group, (kime ? 2 : 1) * jitter(`${seed}:${index}:bold:xl`)] as const];
  });
  let left = BOLD_XL_LINES_MAX - shown.filter((_, at) => xlAt(at)).length;
  for (const group of heaviestN(candidates, candidates.length)) {
    if (group.length > left) continue;
    if (group.some((at) => xlAt(at - 1) || xlAt(at + 1) || group.includes(at + 1))) continue;
    for (const at of group) directionOf(shown[at]!).size = 'xl';
    left -= group.length;
  }
}

/**
 * Deterministic fallback direction used when no authored/AI direction exists.
 * The intensity (the setting "演出の強さ") works on the finished `normal`
 * direction: `subtle` changes entrances and `shake` only, `bold` entrances and
 * the size of the lines it sets in xl. Everything else is the same at every
 * intensity.
 */
export function directSongByRules(
  lines: readonly string[],
  seed: string,
  intensity: Intensity = DEFAULT_INTENSITY,
): SongDirection {
  const mode = repeatModeFor(seed);
  const shapes = shapesOf(lines);
  const { types, blankFonts } = typeLines(shapes, mode);
  const traits = lineTraitsOf(lines, mode);
  const main = mainFontOf(types);
  const song: Song = { seed, mode, minchoMain: main !== null && MINCHO_LIKE.has(main) };

  const all: (Line | null)[] = traits.map((t, i) => (t === null ? null : { t, type: types[i]! }));
  const bySection = new Map<number, Line[]>();
  for (const line of all) if (line) bySection.set(line.t.section, [...(bySection.get(line.t.section) ?? []), line]);

  // Rank this strong layout across the song before the other slots are chosen.
  // A replay copies its first direction, so keep repeated texts out in that mode.
  const layoutCandidates = all.flatMap((line) => {
    if (line === null) return [];
    const { t, type } = line;
    if (!t.kime || t.kimeFollows || (mode === 'replay' && t.repeated) || keySplitIndex(t.chars, type) < 0) return [];
    const weight = (t.returning ? AFFINITY : 1) * jitter(`${seed}:${t.index}:layout:key-split`);
    return [[t.index, weight] as const];
  });
  const shownCount = all.filter((line) => line !== null).length;
  const keySplits = new Set(heaviestN(layoutCandidates, Math.floor(shownCount * KEY_SPLIT_MAX_SHARE)));

  const usedEntrances = new Set<Entrance>();
  const history: History = { entrance: [], exit: [], ornament: [], placement: [] };
  const palettes = new Map<number, SectionPalette>();
  const firstAt = new Map<string, number>();
  const result: LineDirection[] = [];

  const remember = (d: LineDirection) => {
    history.entrance.push(d.entrance);
    history.exit.push(d.exit ?? 'auto');
    history.ornament.push(d.ornament);
    history.placement.push(d.placement ?? 'center');
  };

  all.forEach((maybeLine, i) => {
    if (maybeLine === null) {
      result.push({
        font: blankFonts.get(i) ?? 'gothic',
        weight: 'regular',
        size: 'xs',
        orientation: 'vertical',
        entrance: 'fade',
        hold: 'still',
        emphasis: [],
        accent: false,
        ornament: 'none',
      });
      return;
    }
    const line: Line = maybeLine;
    const { t, type } = line;
    const first = firstAt.get(t.text);
    if (first === undefined) firstAt.set(t.text, i);

    // §9.3 rule 3, replay: the first appearance, exactly. Outside the
    // palette, novelty and the no-repeat rules, but what follows sees it.
    if (mode === 'replay' && t.returning && first !== undefined) {
      const copy = result[first]!;
      const replay: LineDirection = { ...copy, emphasis: [...copy.emphasis] };
      if (copy.ruby) replay.ruby = copy.ruby.map((r) => ({ ...r }));
      result.push(replay);
      remember(replay);
      return;
    }

    let palette = palettes.get(t.section);
    if (palette === undefined) {
      palette = sectionPalette(t.section, bySection.get(t.section) ?? [line], song, usedEntrances);
      palettes.set(t.section, palette);
    }

    const recent = history.entrance.slice(-ENTRANCE_MEMORY);
    const lineKey = `${seed}:${i}`;
    const fitsSong = (e: Entrance, max: number) => usedEntrances.has(e) || usedEntrances.size < max;
    /** Novelty for an entrance: the last two are out already; the 3rd to 6th back × 0.6. */
    const entranceNovelty = (e: Entrance) => (history.entrance.slice(-NOVELTY_REACH).includes(e) ? NOVELTY_FAR : 1);
    /** Any quiet entrance that fits and is not one of the last two, as the rules would weigh it. */
    const calmFallback = (placement: Placement, decor: Ornament = 'none'): Entrance =>
      heaviest(
        CALM_ENTRANCES.filter((e) => (e !== 'under-lift' || decor === 'none') && !recent.includes(e) && fitsSong(e, SONG_ENTRANCES_MAX)).map(
          (e): [Entrance, number] => [
            e,
            calmEntranceWeight(e, line) * placementAffinity(e, placement) * entranceNovelty(e) * jitter(`${lineKey}:entrance:${e}`),
          ],
        ),
      ) ??
      CALM_ENTRANCES.find((e) => !recent.includes(e) && usedEntrances.has(e) && calmEntranceWeight(e, line) > 0 && (e !== 'under-lift' || decor === 'none')) ??
      'fade';

    let placement: Placement;
    let entrance: Entrance;
    let hold: Hold;
    let ornament: Ornament;

    if (t.kime) {
      // §9.3 rule 2: a kime line stands in the centre, outside the palette.
      // Only the first of kime lines in a row takes a strong motion; the
      // next takes a quiet entrance, as its character asks.
      placement = 'center';
      const strongAllowed = !t.kimeFollows;
      if (strongAllowed) {
        // A returning line's wobble follows its text, so a chorus line leans
        // the same way each time it comes back (the last two shown still rule).
        const wobble = mode === 'promote' && t.returning ? `${seed}:${t.text}` : lineKey;
        entrance =
          heaviest(
            KIME_ENTRANCES.filter((e) => !recent.includes(e) && fitsSong(e, SONG_ENTRANCES_MAX)).map(
              (e): [Entrance, number] => [
                e,
                kimeEntranceWeight(e, line, song) * entranceNovelty(e) * jitter(`${wobble}:kime:${e}`),
              ],
            ),
          ) ?? calmFallback(placement);
      } else {
        entrance = calmFallback(placement);
      }
      usedEntrances.add(entrance);

      if (mode === 'promote' && t.returning) {
        hold = 'pulse';
        ornament = returningMark(t.text, song.minchoMain && MINCHO_LIKE.has(type.font) && type.emphasis.length > 0);
      } else {
        // The section's hold, or a cry's shake when it may move strongly.
        // Under `replay` a repeated line does not shake: its replays could
        // come right after it, and two shakes in a row are not allowed.
        const mayShake = strongAllowed && t.exclaim && !(mode === 'replay' && t.repeated);
        hold = mayShake && jitter(`${lineKey}:shake`) > jitter(`${lineKey}:hold`) ? 'shake' : 'still';
        const kimeOrnaments: [Ornament, number][] = [
          ['none', NONE_WEIGHT * jitter(`${lineKey}:ornament:none`)],
          ['rule', (type.size === 'xl' ? 1.5 : 0) * jitter(`${lineKey}:ornament:rule`)],
          ['seigaiha', (song.minchoMain ? 1 : 0) * novelty('seigaiha', history.ornament) * jitter(`${lineKey}:ornament:seigaiha`)],
        ];
        if (mode === 'replay') {
          // The mark the replays will carry with them.
          const mark = returningMark(t.text, false);
          kimeOrnaments.push([mark, 0.9 * novelty(mark, history.ornament) * jitter(`${lineKey}:ornament:mark`)]);
        }
        ornament = heaviest(kimeOrnaments) ?? 'none';
      }
    } else {
      // An ordinary line: the section's palette, a placement other than the
      // line before's, an entrance other than the last two shown.
      const lastPlacement = history.placement[history.placement.length - 1];
      placement =
        heaviest(
          palette.placements
            .filter((p) => p !== lastPlacement)
            .map((p): [Placement, number] => [p, jitter(`${lineKey}:placement:${p}`)]),
        ) ?? palette.placements[0] ?? 'center';

      const colophonRoom = palette.colophons < COLOPHON_PER_SECTION;
      ornament =
        heaviest(
          (['none', ...palette.ornaments] as Ornament[])
            .filter((o) => o !== 'colophon' || colophonRoom)
            .map((o): [Ornament, number] => [
              o,
              ornamentWeight(o, line, song, placement) *
                (o === 'none' ? 1 : novelty(o, history.ornament)) *
                jitter(`${lineKey}:ornament:${o}`),
            ]),
        ) ?? 'none';
      // Leave the line bare if its only eligible entrance supplies its own rule.
      const available = palette.entrances.filter(e => !recent.includes(e) && calmEntranceWeight(e, line) > 0);
      if (available.length === 1 && available[0] === 'under-lift') ornament = 'none';
      if (ornament === 'colophon') palette.colophons += 1;

      entrance =
        heaviest(
          available
            .filter((e) => e !== 'under-lift' || ornament === 'none')
            .map((e): [Entrance, number] => [
              e,
              calmEntranceWeight(e, line) * placementAffinity(e, placement) * entranceNovelty(e) * jitter(`${lineKey}:entrance:${e}`),
            ]),
        ) ?? calmFallback(placement, ornament);
      usedEntrances.add(entrance);

      hold = 'still';
    }

    // Kime lines can leave their section's palette for an emphasized ending.
    const exitCandidates: readonly LineExit[] = t.kime ? ['auto', 'key-last'] : palette.exits;
    const exit = heaviest(
      exitCandidates.map((x): [LineExit, number] => [
        x,
        exitWeight(x, line, entrance) * (x === 'auto' ? 1 : novelty(x, history.exit)) * jitter(`${lineKey}:exit:${x}`),
      ]),
    ) ?? 'auto';

    const direction: LineDirection = {
      ...type,
      emphasis: [...type.emphasis],
      entrance,
      hold,
      ornament,
      placement,
    };
    if (keySplits.has(i)) direction.layout = 'key-split';
    if (exit !== 'auto') direction.exit = exit;
    if (palette.camera !== 'none') direction.camera = palette.camera;
    result.push(direction);
    remember(direction);
  });

  // One hold a section, changed from the section before.
  let previousHold: Hold | null = null;
  const sectionHolds = new Map<number, Hold>();
  /** The lines wearing their section's hold (not a kime line's own shake or pulse). */
  const sectionHeld = new Set<number>();
  for (const [section, members] of bySection) {
    const fresh = members.filter(({ t }) => !(mode === 'replay' && t.returning));
    const ordinary = fresh.filter(({ t }) => !t.kime);
    const deciding = ordinary.length > 0 ? ordinary : fresh;
    const scores = sectionScores(
      SECTION_HOLDS,
      deciding,
      (part, line) => (part === previousHold ? 0 : holdWeight(part, line, song)),
      `${seed}:section${section}:hold`,
    ).filter(([part]) =>
      (part !== 'furin' && part !== 'notan') || members.every(line => holdWeight(part, line, song) > 0),
    );
    const hold = heaviest(scores) ?? 'still';
    sectionHolds.set(section, hold);
    // Replay-only sections do not choose a palette.
    if (fresh.length > 0) previousHold = hold;
    for (const { t } of members) {
      const direction = result[t.index]!;
      if (mode === 'replay' && t.returning) {
        direction.hold = result[firstAt.get(t.text)!]!.hold;
      } else if (direction.hold === 'still') {
        direction.hold = hold;
        sectionHeld.add(t.index);
      }
    }
  }

  // A replay must keep its first layout and cannot spend another section’s fold.
  const foldCandidates = (members: readonly Line[]) => members.flatMap(({ t }) => {
    if (t.kime || (mode === 'replay' && t.repeated)) return [];
    const direction = result[t.index]!;
    if (halfVerticalIndex(t.chars, direction) < 0) return [];
    return [[t.index, jitter(`${seed}:${t.index}:layout:half-vertical`)] as const];
  });

  // `under-grow` takes the place of the section's hold on a few lines of the
  // song. Entrances and exits have landed and stay as they are; an ordinary
  // line gives up its ornament only when bare lines alone fall short (every
  // bare line outweighs it), and a kime line never gives up its ornament.
  const growCandidates = all.flatMap((line): UnderGrowCandidate[] => {
    if (line === null || !sectionHeld.has(line.t.index)) return [];
    const { t } = line;
    const direction = result[t.index]!;
    const bare = underGrowFits(direction);
    if (!bare && (t.kime || !underGrowFits({ ...direction, ornament: 'none' }))) return [];
    const indices = mode === 'replay' && t.repeated
      ? all.flatMap((other) => (other?.t.text === t.text ? [other.t.index] : []))
      : [t.index];
    const foldsHere = indices.some((i) => foldCandidates(bySection.get(all[i]!.t.section)!).length > 0);
    const holdStaysVisible = bySection.get(t.section)!.some(
      ({ t: other }) => !indices.includes(other.index) && result[other.index]!.hold === direction.hold,
    );
    const weight =
      (bare ? 1 : 0.2) *
      (direction.entrance === 'under-lift' ? AFFINITY : 1) *
      (t.kime ? 0.7 : 1) *
      (foldsHere ? 0.7 : 1) *
      (holdStaysVisible ? 1 : 0.7) *
      jitter(`${seed}:${t.index}:hold:under-grow`);
    return [{ indices, weight }];
  });
  for (const i of underGrowLines(growCandidates, shownCount)) {
    result[i]!.hold = 'under-grow';
    result[i]!.ornament = 'none';
  }

  for (const members of bySection.values()) {
    if (members.some(({ t }) => result[t.index]!.hold === 'under-grow')) continue;
    const chosen = heaviest(foldCandidates(members));
    if (chosen !== undefined) result[chosen]!.layout = 'half-vertical';
  }

  widenRareParts(all, result, seed, mode);

  if (intensity === 'subtle') thinStrongLines(all, result, sectionHolds, seed, mode);
  if (intensity === 'bold') {
    addStrongLines(all, result, song);
    addXlLines(all, result, seed, mode);
  }

  // Colour and material come from the family the lyrics point to (visual overhaul spec §3a.3).
  const family = paletteFamilyFor(lines, seed);

  return {
    palette: { ...family.palette },
    texture: family.texture,
    tempoFeel: 'sway',
    idleGlyphs: DEFAULT_IDLE_GLYPHS,
    lines: result,
    repeatMode: mode,
  };
}

/** Whether an entrance is one of the strong motions (§9.3 rule 2). */
export function isStrongEntrance(e: Entrance): boolean {
  return STRONG_ENTRANCES.has(e);
}

/** Whether a line moves strongly: a strong entrance, or a cry's `shake`. */
export function isStrongLine(line: Pick<LineDirection, 'entrance' | 'hold'>): boolean {
  return isStrongEntrance(line.entrance) || line.hold === 'shake';
}
