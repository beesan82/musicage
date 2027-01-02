// The sway (design spec §9.2, 2027-01-02): the type moves as if it lay on
// water. Each beat sends one wave out from the middle of the block; it reaches
// a glyph later the farther out the glyph stands, so the glyphs never move
// together. Under the waves a slow swell runs outwards, as high as the sound
// is loud. A silent room lets the last waves run out and then nothing moves.
//
// The sway moves and tilts a glyph. It never changes its size: the sound does
// not scale the type (AGENTS.md), and the size on stage stays the one the line
// was set in.
//
// One field (useTypeSway.ts) drives every swaying block on the stage. What a
// glyph does with it is fixed when the block is laid out (swayGlyph), and only
// one number per glyph is derived on a frame (swayAt).
//
// Pure worklets, each declared before its callers (bandMeter.ts explains).

import type { Intensity } from '../settings/intensity';
import { bandTarget, clamp01, follow, frameDt, louderBand } from '../visualizer/follow';

/**
 * Where a block sways, from the faintest: the lyric sheet's body, the
 * nameplate's title, an ordinary synced line, a kime line.
 */
export type SwayKind = 'sheet' | 'plate' | 'soft' | 'strong';

/** A kind's reach at `normal`: the shift in em, its cap in px, the tilt in degrees. */
export const SWAY_SHAPE: Readonly<Record<SwayKind, { shiftEm: number; maxPx: number; tiltDeg: number }>> = {
  // The body is read, so it only shifts.
  sheet: { shiftEm: 0.07, maxPx: 1.6, tiltDeg: 0 },
  plate: { shiftEm: 0.04, maxPx: 2.4, tiltDeg: 0.8 },
  soft: { shiftEm: 0.045, maxPx: 3, tiltDeg: 1 },
  strong: { shiftEm: 0.08, maxPx: 5, tiltDeg: 1.8 },
};

/** The setting "演出の強さ" multiplies the shift, its cap and the tilt. */
export const SWAY_INTENSITY: Readonly<Record<Intensity, number>> = { subtle: 0.5, normal: 1, bold: 1.6 };

/** Waves kept at once; a beat never sends more (SWAY_WAVE_GAP_MS). */
export const SWAY_WAVES = 5;
/** Fields per wave in the flat table: when it was born (the field's clock; < 0 is empty), its strength 0..1. */
export const SWAY_FIELDS = 2;
/** No two waves closer than this, ms: a fast song sends one on every other beat. */
export const SWAY_WAVE_GAP_MS = 450;
/** How fast a wave spreads, px/s. */
export const SWAY_SPEED = 600;
/** A glyph farther out than a wave travels in this time moves as one at that distance, ms. */
export const SWAY_TRAVEL_MAX_MS = 900;
/** How long a glyph rocks once a wave has reached it, and one rock's length, ms. */
export const SWAY_ROCK_MS = 900;
export const SWAY_ROCK_PERIOD_MS = 600;
/** The swell's height against a full wave, its period (ms) and its wavelength (px). */
export const SWAY_SWELL = 0.35;
export const SWAY_SWELL_PERIOD_MS = 1800;
export const SWAY_SWELL_LENGTH = 220;
/** The follower of the sound the swell rides on, ms. */
export const SWAY_LEVEL_TAU_MS = 260;
/** A wave's strength while the beat is not trusted, as a share. */
export const SWAY_UNSURE = 0.6;

const TWO_PI = 2 * Math.PI;

export function emptyWaves(): number[] {
  return Array.from({ length: SWAY_WAVES * SWAY_FIELDS }, (_, i) => (i % SWAY_FIELDS === 0 ? -1 : 0));
}

/** One glyph's (or one piece's) fixed share in the sway. */
export interface SwayGlyph {
  /** Distance from the block's centre, px: how late a wave comes. */
  distance: number;
  /** The full shift, px. */
  dx: number;
  dy: number;
  /** The full tilt, degrees. */
  tiltDeg: number;
}

/**
 * The share of a glyph of `sizePx` centred at (x, y) in a block centred at
 * `centre`. It is pushed outwards and, more, across that direction, so a
 * horizontal row bobs and a column leans, instead of the letters closing up
 * on each other. The two halves of a block tilt opposite ways.
 */
export function swayGlyph(
  kind: SwayKind,
  intensity: Intensity,
  sizePx: number,
  x: number,
  y: number,
  centre: { x: number; y: number },
): SwayGlyph {
  const rx = x - centre.x;
  const ry = y - centre.y;
  const distance = Math.hypot(rx, ry);
  const { shiftEm, maxPx, tiltDeg } = SWAY_SHAPE[kind];
  const reach = Math.min(shiftEm * sizePx, maxPx) * SWAY_INTENSITY[intensity];
  if (!Number.isFinite(distance) || !Number.isFinite(reach)) return { distance: 0, dx: 0, dy: 0, tiltDeg: 0 };
  let ux = 0;
  let uy = 1;
  if (distance > 1) {
    const ox = rx / distance;
    const oy = ry / distance;
    const px = 0.6 * ox + 0.8 * Math.abs(oy);
    const py = 0.6 * oy + 0.8 * Math.abs(ox);
    const length = Math.hypot(px, py);
    if (length > 1e-6) {
      ux = px / length;
      uy = py / length;
    }
  }
  const side = rx < 0 || (rx === 0 && ry < 0) ? -1 : 1;
  return { distance, dx: ux * reach, dy: uy * reach, tiltDeg: side * tiltDeg * SWAY_INTENSITY[intensity] };
}

/** One wave at a glyph it reached `ageMs` ago: a rock that dies away, 0 before and after. */
export function swayRock(ageMs: number): number {
  'worklet';
  if (!(ageMs > 0) || ageMs >= SWAY_ROCK_MS) return 0;
  const left = 1 - ageMs / SWAY_ROCK_MS;
  return Math.sin((TWO_PI * ageMs) / SWAY_ROCK_PERIOD_MS) * left * left;
}

/** Whether the wave in slot `i` may still move a glyph somewhere at `clock`. */
export function swayWaveAlive(waves: readonly number[], i: number, clock: number): boolean {
  'worklet';
  const born = waves[i * SWAY_FIELDS] ?? -1;
  return born >= 0 && clock - born < SWAY_TRAVEL_MAX_MS + SWAY_ROCK_MS;
}

/**
 * How far a glyph `distance` px out is swayed now, −1..1 of its full share:
 * the waves that have reached it and the swell, held inside ±1. A broken
 * clock, level or table moves nothing.
 */
export function swayAt(distance: number, clock: number, level: number, waves: readonly number[]): number {
  'worklet';
  if (!Number.isFinite(clock) || !Number.isFinite(distance)) return 0;
  const travel = (distance / SWAY_SPEED) * 1000;
  const delay = travel > SWAY_TRAVEL_MAX_MS ? SWAY_TRAVEL_MAX_MS : travel;
  let sum =
    SWAY_SWELL *
    clamp01(level) *
    Math.sin(TWO_PI * (clock / SWAY_SWELL_PERIOD_MS - distance / SWAY_SWELL_LENGTH));
  for (let i = 0; i < SWAY_WAVES; i += 1) {
    if (!swayWaveAlive(waves, i, clock)) continue;
    sum += clamp01(waves[i * SWAY_FIELDS + 1] ?? 0) * swayRock(clock - waves[i * SWAY_FIELDS]! - delay);
  }
  const v = Math.tanh(sum);
  // At rest the swell is 0 times a sine of either sign: never hand out −0.
  return v === 0 ? 0 : v;
}

export interface SwayFrame {
  clock: number;
  level: number;
  /** The strength of the wave born this frame; 0 for none. */
  birth: number;
  onsetSeenAtMs: number;
  lastWaveAtMs: number;
  /** Nothing moves and nothing began: the frame changed nothing but the onset seen. */
  settled: boolean;
}

/**
 * One frame of the field. The clock runs only while something moves, so a
 * silent stage derives nothing. A beat (a new onset, with sound) sends a wave
 * as strong as the sound reads; silence sends none and lets the swell sink.
 */
export function swayFrame(
  from: { clock: number; level: number; waves: readonly number[]; onsetSeenAtMs: number; lastWaveAtMs: number },
  input: { energy: number; low: number; silence: number; confidence: number; onsetAtMs: number; gain: number },
  dtMs: number,
): SwayFrame {
  'worklet';
  const dt = frameDt(dtMs);
  const target = bandTarget(louderBand(input.energy, input.low), input.silence, input.gain);
  const level = follow(from.level, target, dt, SWAY_LEVEL_TAU_MS);
  const onset = Number.isFinite(input.onsetAtMs) && input.onsetAtMs > from.onsetSeenAtMs;
  const due = from.lastWaveAtMs <= 0 || input.onsetAtMs - from.lastWaveAtMs >= SWAY_WAVE_GAP_MS;
  const birth = onset && due ? target * (input.confidence >= 0.5 ? 1 : SWAY_UNSURE) : 0;
  let moving = level > 0 || birth > 0;
  for (let i = 0; i < SWAY_WAVES && !moving; i += 1) moving = swayWaveAlive(from.waves, i, from.clock);
  return {
    clock: moving ? from.clock + dt : from.clock,
    level,
    birth,
    onsetSeenAtMs: onset ? input.onsetAtMs : from.onsetSeenAtMs,
    lastWaveAtMs: birth > 0 ? input.onsetAtMs : from.lastWaveAtMs,
    settled: !moving && from.level === 0,
  };
}

/** The table with a wave born at `clock`, in an empty slot or else in the oldest wave's. A new array. */
export function swayBirth(waves: readonly number[], clock: number, strength: number): number[] {
  'worklet';
  let slot = 0;
  let oldest = Infinity;
  for (let i = 0; i < SWAY_WAVES; i += 1) {
    const born = swayWaveAlive(waves, i, clock) ? waves[i * SWAY_FIELDS]! : -1;
    if (born < oldest) {
      oldest = born;
      slot = i;
    }
  }
  const next: number[] = [];
  for (let i = 0; i < SWAY_WAVES; i += 1) {
    next.push(i === slot ? clock : (waves[i * SWAY_FIELDS] ?? -1));
    next.push(i === slot ? strength : (waves[i * SWAY_FIELDS + 1] ?? 0));
  }
  return next;
}

/** A run of the lyric sheet's body, as far as the sway needs it. */
export interface SwayRun {
  text: string;
  x: number;
  y: number;
}

/**
 * About how many pieces a sheet's body is moved in. A piece never spans two
 * columns, so a text of many columns has some more. Each is a transform
 * written on every frame with sound, so a long lyric is kept to about this many.
 */
export const SWAY_PIECES = 48;

export interface SwayPiece {
  /** Indices into the runs, `from` inclusive, `to` exclusive. */
  from: number;
  to: number;
  /** About its centre, px. */
  x: number;
  y: number;
}

/**
 * The body cut into the pieces that move as one: a horizontal row whole; a
 * column glyph by glyph while the text is short, in longer and longer pieces
 * as it grows. A column is cut evenly, into the number of pieces that comes
 * nearest to the length aimed at, so no scrap of a glyph or two is left at its
 * foot to be moved on its own.
 */
export function swayPieces(runs: readonly SwayRun[], sizePx: number, vertical: boolean): SwayPiece[] {
  const aim = vertical ? Math.max(1, Math.ceil(runs.length / SWAY_PIECES)) : 1;
  const pieces: SwayPiece[] = [];
  const add = (from: number, to: number) => {
    const first = runs[from]!;
    const last = runs[to - 1]!;
    const along = vertical ? 0 : ([...first.text].length * sizePx) / 2;
    pieces.push({ from, to, x: (first.x + last.x) / 2 + along, y: (first.y + last.y) / 2 });
  };
  let start = 0;
  for (let i = 1; i <= runs.length; i += 1) {
    const previous = runs[i - 1]!;
    const run = runs[i];
    const sameColumn =
      run !== undefined && run.y > previous.y && Math.abs(run.x - previous.x) <= 1.2 * sizePx;
    if (sameColumn) continue;
    const length = i - start;
    const count = Math.max(1, Math.round(length / aim));
    for (let k = 0; k < count; k += 1) {
      add(start + Math.floor((length * k) / count), start + Math.floor((length * (k + 1)) / count));
    }
    start = i;
  }
  return pieces;
}
