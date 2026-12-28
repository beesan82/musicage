// `strings` 弦 (design spec §9.1, back pattern; 2026-12-23). Thirteen thin
// horizontal strings (a koto's) are stretched over the print area. Every beat
// sets them trembling by about a pixel; a strong beat plucks one of them: it
// swings wider, turns amber and a node (a point of light) runs along it from
// one end to the other. One string sounds at a time.
//
// The light: the plucked string's ink gives way to amber at the same opacity,
// and only the pluck's flash (gone with the beat engine's pulse, FLASH_DECAY_MS)
// is brighter than a string at rest. Nothing here reads the volume into a size:
// the bands only tell a strong beat from a weak one.
//
// Pure worklets; StringsPattern.tsx only moves shared values with them. Every
// time below is on the pattern's own clock, which moves only while a string
// does, except the onsets (stage clock).

import { BACK_OPACITY_MAX } from '../discipline';
import type { VisualizerBudget, VisualizerPresence } from '../discipline';
import { bandTarget, clamp01, flashAt, frameDt, KICK_LOW_MIN, KICK_REFRACTORY_MS } from '../follow';
import { REACH_MAX, reachOf } from '../link';

export const STRINGS_COUNT = 13;
/** The longest a string is drawn, px: the print area of the widest iPhone (440 pt less its margins). */
export const STRINGS_MAX_WIDTH = 392;
/** Segments a string is drawn with. */
export const STRINGS_SEGMENTS = 12;
/** How far a string's rest height may stand from even spacing, in gaps. */
export const STRINGS_JITTER = 0.18;

/** The tremble every beat gives, px, and how long it lasts, ms. */
export const STRINGS_BEAT_AMP = 1;
export const STRINGS_BEAT_LIFE_MS = 700;
/** The plucked string's swing, px. */
export const STRINGS_PLUCK_AMP = 4;
/**
 * The setting's `bold`: more strings, each swinging twice as far. The first and
 * the last keep STRINGS_BOLD_INSET more off the edges, for their swing.
 */
export const STRINGS_BOLD_COUNT = 19;
export const STRINGS_BOLD_BEAT_AMP = 2;
export const STRINGS_BOLD_PLUCK_AMP = 8;
const STRINGS_BOLD_INSET = 8;
/** How long a pluck lasts (the node's run from end to end), ms. */
export const STRINGS_PLUCK_LIFE_MS = 780;
/** The amber turns back to ink over the end of a pluck, ms. */
export const STRINGS_FADE_MS = 200;
/** A tremble's decay, ms, and how often a string swings, per second. */
const DECAY_MS = 200;
const SWING_HZ = 7;
/** How fast the mean strength of the beats follows them (the share of each new one). */
const MEAN_SHARE = 0.25;
/** Below this beat confidence the tremble weakens in proportion. */
const CONFIDENT = 0.5;

/** The lantern's amber. */
export const STRINGS_AMBER = 'rgb(255, 181, 81)';

type Area = { left: number; right: number; top: number; bottom: number };

/** 0..1 from the song's seed and an index, neighbours unrelated. */
function unit(seed: number, index: number): number {
  'worklet';
  let v = seed ^ Math.imul(index + 1, 0x9e3779b9);
  v = Math.imul(v ^ (v >>> 16), 0x85ebca6b);
  v = Math.imul(v ^ (v >>> 13), 0xc2b2ae35);
  return ((v ^ (v >>> 16)) >>> 0) / 0x1_0000_0000;
}

/** How many strings are stretched. */
export function stringsCount(bold?: boolean): number {
  'worklet';
  return bold === true ? STRINGS_BOLD_COUNT : STRINGS_COUNT;
}

/** Where the strings lie: top to bottom, half a gap clear of the edges but for the seed's small jitter. */
export function stringsGeometry(seed: number, area: Area, bold: boolean = false) {
  const width = Math.min(STRINGS_MAX_WIDTH, area.right - area.left);
  const count = stringsCount(bold);
  const inset = bold ? STRINGS_BOLD_INSET : 0;
  const gap = (area.bottom - area.top - 2 * inset) / count;
  return {
    x: (area.left + area.right - width) / 2,
    width,
    ys: Array.from(
      { length: count },
      (_, i) => area.top + inset + gap * (i + 0.5 + STRINGS_JITTER * (2 * unit(seed, i) - 1)),
    ),
  };
}

/** The string pluck number `index` sounds: the seed's choice, never the one before (`previous`, −1 for none). */
export function stringsPick(seed: number, index: number, previous: number, bold?: boolean): number {
  'worklet';
  const count = stringsCount(bold);
  const u = unit(seed, count + index);
  if (!(previous >= 0)) return Math.floor(u * count);
  return (previous + 1 + Math.floor(u * (count - 1))) % count;
}

/** A damped swing `ageMs` after it was set off, −1..1: from rest at 0 to exactly 0 at `lifeMs`. */
export function stringsSwing(ageMs: number, lifeMs: number): number {
  'worklet';
  if (!(ageMs > 0) || !(ageMs < lifeMs)) return 0;
  return Math.exp(-ageMs / DECAY_MS) * (1 - ageMs / lifeMs) * Math.sin((2 * Math.PI * SWING_HZ * ageMs) / 1000);
}

/** The numbers the strings run on (patternState.ts holds one shared value for each). */
export interface StringsValues {
  /** The pattern's own clock, ms. */
  clock: number;
  /** When the last beat set the strings trembling; −1 for none. */
  beatAtMs: number;
  /** How strongly, 0..REACH_MAX. */
  strength: number;
  /** When the last pluck was; −1 for none. */
  pluckAtMs: number;
  /** The string it sounded; −1 for none. */
  pluckString: number;
  /** Plucks so far: the next one's number. */
  pluckCount: number;
  /** The last pluck's swing, 1..REACH_MAX. */
  pluckReach: number;
  /** The mean strength of the beats so far; 0 before the first. */
  mean: number;
  onsetSeenAtMs: number;
  /** The last pluck on the stage clock; 0 for none. */
  pluckOnsetAtMs: number;
}

export function stringsStart(): StringsValues {
  return {
    clock: 0,
    beatAtMs: -1,
    strength: 0,
    pluckAtMs: -1,
    pluckString: -1,
    pluckCount: 0,
    pluckReach: 1,
    mean: 0,
    onsetSeenAtMs: 0,
    pluckOnsetAtMs: 0,
  };
}

export interface StringsInput {
  onsetAtMs: number;
  low: number;
  mid: number;
  confidence: number;
  silence: number;
  gain: number;
  /** A surge's reach (link.ts). */
  reach?: number;
  /** A kime landing due this frame (link.ts takeKime); 0 for none. */
  kimeAtMs?: number;
}

/** Whether something set off at `atMs` is still moving at `clock`. */
export function stringsAlive(atMs: number, clock: number, lifeMs: number): boolean {
  'worklet';
  return atMs >= 0 && clock - atMs < lifeMs;
}

/**
 * One frame. A new onset with sound sets every string trembling, weaker while
 * the beat is unsure. It also plucks a string if it is a strong one: its low
 * or mid band reads at least KICK_LOW_MIN and no less than the beats so far on
 * average, and the pluck before has run out. A kime landing plucks once
 * whatever the beat's strength, unless a pluck was less than
 * KICK_REFRACTORY_MS before. In silence nothing new starts and what moves runs
 * out; then `settled`: the frame changed nothing but the onset seen.
 */
export function stringsFrame(
  from: StringsValues,
  seed: number,
  input: StringsInput,
  dtMs: number,
  bold?: boolean,
): StringsValues & { settled: boolean } {
  'worklet';
  // Spelled out: an object spread may compile to a helper the UI runtime lacks.
  const next = {
    clock: from.clock,
    beatAtMs: from.beatAtMs,
    strength: from.strength,
    pluckAtMs: from.pluckAtMs,
    pluckString: from.pluckString,
    pluckCount: from.pluckCount,
    pluckReach: from.pluckReach,
    mean: from.mean,
    onsetSeenAtMs: from.onsetSeenAtMs,
    pluckOnsetAtMs: from.pluckOnsetAtMs,
    settled: false,
  };
  const sound = input.silence < 0.5;
  const reach = reachOf(input.reach);
  const onset = input.onsetAtMs;
  const fresh = Number.isFinite(onset) && onset > from.onsetSeenAtMs;
  if (fresh) next.onsetSeenAtMs = onset;

  const moving =
    stringsAlive(from.beatAtMs, from.clock, STRINGS_BEAT_LIFE_MS) ||
    stringsAlive(from.pluckAtMs, from.clock, STRINGS_PLUCK_LIFE_MS);
  if (moving) next.clock = from.clock + frameDt(dtMs);

  const sure = clamp01(input.confidence / CONFIDENT);
  const beat = fresh && sound && sure > 0;
  let pluckOnset = 0;
  if (beat) {
    next.beatAtMs = next.clock;
    next.strength = sure * reach;
    const low = bandTarget(input.low, input.silence, input.gain);
    const mid = bandTarget(input.mid, input.silence, input.gain);
    const reading = low > mid ? low : mid;
    const rested = from.pluckOnsetAtMs <= 0 || onset - from.pluckOnsetAtMs >= STRINGS_PLUCK_LIFE_MS;
    if (rested && reading >= KICK_LOW_MIN && reading >= from.mean) pluckOnset = onset;
    next.mean = from.mean > 0 ? from.mean + (reading - from.mean) * MEAN_SHARE : reading;
  }
  const kime = input.kimeAtMs ?? 0;
  if (
    pluckOnset === 0 && kime > 0 && sound &&
    (from.pluckOnsetAtMs <= 0 || Math.abs(kime - from.pluckOnsetAtMs) >= KICK_REFRACTORY_MS)
  ) {
    pluckOnset = kime;
  }
  if (pluckOnset > 0) {
    next.pluckAtMs = next.clock;
    next.pluckString = stringsPick(seed, from.pluckCount, from.pluckString, bold);
    next.pluckCount = from.pluckCount + 1;
    next.pluckReach = reach;
    next.pluckOnsetAtMs = pluckOnset;
  }
  next.settled = !moving && !beat && pluckOnset === 0;
  return next;
}

/** String `index`'s swing at its middle, px: neighbours tremble opposite ways; the plucked one swings wider. */
export function stringsAmplitude(
  index: number,
  clock: number,
  beatAtMs: number,
  strength: number,
  pluckAtMs: number,
  pluckString: number,
  pluckReach: number,
  bold?: boolean,
): number {
  'worklet';
  const beatAmp = bold === true ? STRINGS_BOLD_BEAT_AMP : STRINGS_BEAT_AMP;
  const pluckAmp = bold === true ? STRINGS_BOLD_PLUCK_AMP : STRINGS_PLUCK_AMP;
  const tremble = beatAtMs < 0 ? 0 : beatAmp * strength * stringsSwing(clock - beatAtMs, STRINGS_BEAT_LIFE_MS);
  const pluck = index !== pluckString || pluckAtMs < 0
    ? 0
    : pluckAmp * pluckReach * stringsSwing(clock - pluckAtMs, STRINGS_PLUCK_LIFE_MS);
  return (index % 2 === 0 ? tremble : -tremble) + pluck;
}

/** A string at height `y` swung by `amplitude` at its middle, its ends fixed. */
export function stringsPoints(x: number, width: number, y: number, amplitude: number): { x: number; y: number }[] {
  'worklet';
  const points: { x: number; y: number }[] = [];
  for (let i = 0; i <= STRINGS_SEGMENTS; i += 1) {
    const u = i / STRINGS_SEGMENTS;
    points.push({ x: x + width * u, y: y + amplitude * Math.sin(Math.PI * u) });
  }
  return points;
}

/** How far the plucked string has turned amber `ageMs` after the pluck: 1, then to 0 over its last STRINGS_FADE_MS. */
export function stringsAmber(ageMs: number): number {
  'worklet';
  if (!(ageMs >= 0) || !(ageMs < STRINGS_PLUCK_LIFE_MS)) return 0;
  const left = STRINGS_PLUCK_LIFE_MS - ageMs;
  return left < STRINGS_FADE_MS ? left / STRINGS_FADE_MS : 1;
}

/** The amber string's opacity: a string's own (`rest`) and the pluck's flash up to `peak` on top. */
export function stringsAmberOpacity(ageMs: number, rest: number, peak: number): number {
  'worklet';
  return stringsAmber(ageMs) * (rest + (peak - rest) * flashAt(ageMs));
}

/** Where the node is along the string, 0..1 from the left; every other pluck runs back. */
export function stringsNodeAt(ageMs: number, pluckCount: number): number {
  'worklet';
  const run = clamp01(ageMs / STRINGS_PLUCK_LIFE_MS);
  return pluckCount % 2 === 1 ? run : 1 - run;
}

export function stringsLook(presence?: VisualizerPresence, bold?: boolean) {
  // Nineteen strings at the nameplate's own stroke would pass +2/255: finer and fainter there.
  if (bold === true && presence === 'plate') {
    return { stroke: 1.25, opacity: 0.185, peak: 0.55, node: 3, nodeOpacity: 0.6 };
  }
  return presence === 'plate'
    ? { stroke: 1.5, opacity: 0.225, peak: 0.55, node: 3, nodeOpacity: 0.6 }
    : { stroke: 1, opacity: 0.22, peak: BACK_OPACITY_MAX, node: 2.5, nodeOpacity: BACK_OPACITY_MAX };
}

/**
 * The worst case: every string at its longest and the node at its full
 * opacity; the flash is what the pluck adds to its one string. A string bent
 * into a half sine of height a over a width w is longer by at most
 * (πa)² / 4w.
 */
export function stringsBudget(presence?: VisualizerPresence, bold?: boolean): VisualizerBudget {
  const { stroke, opacity, peak, node, nodeOpacity } = stringsLook(presence, bold);
  const amp = bold === true ? STRINGS_BOLD_PLUCK_AMP + STRINGS_BOLD_BEAT_AMP : STRINGS_PLUCK_AMP + STRINGS_BEAT_AMP;
  const swing = Math.PI * amp * REACH_MAX;
  const area = (STRINGS_MAX_WIDTH + swing ** 2 / (4 * STRINGS_MAX_WIDTH)) * stroke;
  return {
    steadyInk: stringsCount(bold) * area * opacity + Math.PI * node ** 2 * nodeOpacity,
    flashArea: area,
    flashInk: area * (peak - opacity),
  };
}
