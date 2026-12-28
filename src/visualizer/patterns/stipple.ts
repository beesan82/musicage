// `stipple` 点描グリッド (design spec §9.1, back pattern; build 15b, drawn
// since the pattern-bias fix of 2026-12-09). STIPPLE_COLS × STIPPLE_ROWS dots
// stand evenly over the print area. A row's dots swell with its band, from
// STIPPLE_R_MIN to STIPPLE_R_MAX: the foot row listens to the low band, the
// top row to the high band (the band meter's blend, read upward). On each
// beat one swell runs up the grid from the foot to the top; the next beat
// starts it again from the foot (one at a time). Its swell is the pattern's
// beat flash: the swelling dots are lit in the flash's colour (the `accent`
// prop, between the ink and the accent by the surge), the light decaying like
// the beat's pulse while the swell itself runs on in the ink.
//
// What the light caps ask (discipline.ts): every dot at its largest radius at
// once stays under +3/255 on the smallest screen, so the dots' opacity is set
// from their number (STIPPLE_OPACITY), not at the back patterns' cap. A
// swell or a surge never makes a dot larger than STIPPLE_R_MAX.
//
// In silence the bands fall to nothing and the dots to their smallest; no
// swell starts (one under way runs out). Under reduced motion the grid is the
// still print of the smallest dots.
//
// The line's cut-out on the synced stage is the shared one (cutout.ts), as
// for `ripple`: the whole grid is drawn and the cut-out's soft edge erases it
// around the line, so the dots thin out toward the line and come back
// through the feather.
//
// Pure worklets; StipplePattern.tsx moves primitive shared values with them.
// The dots' places are fixed for a print area (built once, not per frame);
// a frame moves numbers only. No worklet here has a parameter default (the
// build 21 crash: a default cannot see the module's constants on the UI
// runtime; src/__tests__/workletSafety.test.ts).

import { meterBandAt } from '../../typesetting/bandMeter';
import type { VisualizerBudget, VisualizerPresence } from '../discipline';
import { bandTarget, clamp01, FLASH_DECAY_MS, follow, FOLLOW_SNAP, frameDt } from '../follow';
import { REACH_MAX, reachOf } from '../link';

/** Dots across the print area. */
export const STIPPLE_COLS = 12;
/** Rows of dots up the print area (0 at the foot). */
export const STIPPLE_ROWS = 24;
/** A dot's radius with no sound and at its fullest, px. */
export const STIPPLE_R_MIN = 1;
export const STIPPLE_R_MAX = 2.5;
/**
 * The dots' opacity. 288 dots at STIPPLE_R_MAX and the back cap 0.45 would
 * add 2.6/255 on a 375 × 667 screen, too close to the cap of 3 once the
 * swell's light is on top; 0.4 leaves room (2.3/255).
 */
export const STIPPLE_OPACITY = 0.4;
/** The rows follow their bands with this time constant, ms (the meter's). */
export const STIPPLE_TAU_MS = 120;
/** A beat's swell, added to a row's band reading at its peak (before the surge's reach). */
export const STIPPLE_WAVE_GAIN = 0.5;
/** The swell's half-width, as a share of the grid's height (about three rows). */
export const STIPPLE_WAVE_WIDTH = 0.12;
/** The swell runs the grid in this share of the beat's period … */
export const STIPPLE_WAVE_PERIOD_SHARE = 0.8;
/** … or in this long without a period, ms … */
export const STIPPLE_WAVE_MS = 400;
/** … and never faster or slower than these, ms. */
export const STIPPLE_WAVE_MIN_MS = 200;
export const STIPPLE_WAVE_MAX_MS = 600;
/** The beat confidence at which a beat's swell is whole; under it, weaker in proportion. */
export const STIPPLE_BEAT_CONFIDENCE = 0.5;
/** On the nameplate (design spec §9.6): larger dots, darker, under the nameplate's caps. */
export const STIPPLE_PLATE_R_MIN = 1.25;
export const STIPPLE_PLATE_R_MAX = 3;
export const STIPPLE_PLATE_OPACITY = 0.5;
/**
 * The setting's `bold`: dots about a third larger, at rest and at their
 * fullest, so each swell is twice the disc it was. Every dot at its fullest at
 * once must still keep under the caps, so they are fainter.
 */
export const STIPPLE_BOLD_R_MIN = 1.3;
export const STIPPLE_BOLD_R_MAX = 3.3;
export const STIPPLE_BOLD_OPACITY = 0.29;
export const STIPPLE_BOLD_PLATE_R_MIN = 1.7;
export const STIPPLE_BOLD_PLATE_R_MAX = 4;
export const STIPPLE_BOLD_PLATE_OPACITY = 0.38;

export interface Area {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** How the dots are drawn at a presence. */
export interface StippleLook {
  rMin: number;
  rMax: number;
  opacity: number;
}

export function stippleLook(presence: VisualizerPresence = 'standard', bold: boolean = false): StippleLook {
  if (bold) {
    return presence === 'plate'
      ? { rMin: STIPPLE_BOLD_PLATE_R_MIN, rMax: STIPPLE_BOLD_PLATE_R_MAX, opacity: STIPPLE_BOLD_PLATE_OPACITY }
      : { rMin: STIPPLE_BOLD_R_MIN, rMax: STIPPLE_BOLD_R_MAX, opacity: STIPPLE_BOLD_OPACITY };
  }
  return presence === 'plate'
    ? { rMin: STIPPLE_PLATE_R_MIN, rMax: STIPPLE_PLATE_R_MAX, opacity: STIPPLE_PLATE_OPACITY }
    : { rMin: STIPPLE_R_MIN, rMax: STIPPLE_R_MAX, opacity: STIPPLE_OPACITY };
}

/** Row `row`'s height in the grid, 0 at the foot … 1 at the top. */
export function stippleRowAt(row: number): number {
  'worklet';
  return STIPPLE_ROWS <= 1 ? 0 : row / (STIPPLE_ROWS - 1);
}

/** Row `row`'s band reading: low at the foot, mid in the middle, high at the top. */
export function stippleBandAt(row: number, low: number, mid: number, high: number): number {
  'worklet';
  return clamp01(meterBandAt(stippleRowAt(row), clamp01(low), clamp01(mid), clamp01(high)));
}

/**
 * Where the swell's crest is, in grid heights, `progress` (0..1) into its run:
 * from STIPPLE_WAVE_WIDTH under the foot row to as far over the top row, so
 * it comes in and goes out without a jump.
 */
export function stippleCrest(progress: number): number {
  'worklet';
  const p = Number.isFinite(progress) ? (progress < 0 ? 0 : progress > 1 ? 1 : progress) : 1;
  return -STIPPLE_WAVE_WIDTH + (1 + 2 * STIPPLE_WAVE_WIDTH) * p;
}

/** How much of the swell reaches row `row`, 0..1: a tent STIPPLE_WAVE_WIDTH to each side of the crest. */
export function stippleSwellAt(row: number, progress: number): number {
  'worklet';
  if (!(progress >= 0) || progress >= 1) return 0;
  const d = Math.abs(stippleRowAt(row) - stippleCrest(progress));
  return d >= STIPPLE_WAVE_WIDTH ? 0 : 1 - d / STIPPLE_WAVE_WIDTH;
}

/**
 * A dot's radius for its band reading and the swell's share on its row (at
 * `strength`, 0..REACH_MAX): rMin … rMax, never past rMax however strong the
 * swell or the surge.
 */
export function stippleRadius(band: number, swell: number, strength: number, rMin: number, rMax: number): number {
  'worklet';
  const s = Number.isFinite(strength) ? (strength < 0 ? 0 : strength > REACH_MAX ? REACH_MAX : strength) : 0;
  const lo = Number.isFinite(rMin) && rMin > 0 ? rMin : 0;
  const hi = Number.isFinite(rMax) && rMax > lo ? rMax : lo;
  return lo + (hi - lo) * clamp01(clamp01(band) + STIPPLE_WAVE_GAIN * s * clamp01(swell));
}

/** How long a swell takes to run the grid for the beat's period, ms. */
export function stippleWaveMs(periodMs: number): number {
  'worklet';
  if (!(periodMs > 0) || !Number.isFinite(periodMs)) return STIPPLE_WAVE_MS;
  const ms = periodMs * STIPPLE_WAVE_PERIOD_SHARE;
  return ms < STIPPLE_WAVE_MIN_MS ? STIPPLE_WAVE_MIN_MS : ms > STIPPLE_WAVE_MAX_MS ? STIPPLE_WAVE_MAX_MS : ms;
}

export interface StippleState {
  low: number;
  mid: number;
  high: number;
  /** How far the swell has run, 0..1; 1 = no swell under way. */
  progress: number;
  /** How long the swell under way takes, ms (fixed when it starts). */
  waveMs: number;
  /** The swell's strength, 0..REACH_MAX (0 with none under way). */
  strength: number;
  /** The swell's light, 0..1, decaying like the beat flash. */
  flash: number;
  onsetSeenAtMs: number;
}

export interface StippleFrame extends StippleState {
  /** Nothing moved: the frame changed none of the values the dots are drawn from. */
  settled: boolean;
}

/**
 * One frame of the grid. The three followers head for their bands' readings
 * (0 in silence). A new onset from the beat engine, with sound, starts a
 * swell from the foot (over any under way) at the beat's confidence over
 * STIPPLE_BEAT_CONFIDENCE, widened by a surge's `reach` (link.ts); a guessed
 * beat barely swells and a beat of no confidence starts none. A kime landing
 * due this frame (`kime`) starts one at full strength. The swell's light
 * starts at the confidence's share (not widened by the surge: only its colour
 * follows the surge) and decays with the beat flash's time constant. The
 * swell runs at the speed fixed when it started and ends at the top. The
 * frame's time is capped, so a late frame never jumps.
 */
export function stippleFrame(
  state: StippleState,
  input: {
    low: number;
    mid: number;
    high: number;
    onsetAtMs: number;
    confidence: number;
    periodMs: number;
    silence: number;
    gain: number;
    reach?: number;
    kime?: boolean;
  },
  dtMs: number,
): StippleFrame {
  'worklet';
  const dt = frameDt(dtMs);
  const low = follow(state.low, bandTarget(input.low, input.silence, input.gain), dt, STIPPLE_TAU_MS);
  const mid = follow(state.mid, bandTarget(input.mid, input.silence, input.gain), dt, STIPPLE_TAU_MS);
  const high = follow(state.high, bandTarget(input.high, input.silence, input.gain), dt, STIPPLE_TAU_MS);
  const sound = input.silence < 0.5;
  const onset = Number.isFinite(input.onsetAtMs) && input.onsetAtMs > 0 && input.onsetAtMs > state.onsetSeenAtMs;
  const reach = reachOf(input.reach);

  let progress = Number.isFinite(state.progress) ? (state.progress < 0 ? 0 : state.progress > 1 ? 1 : state.progress) : 1;
  let waveMs = Number.isFinite(state.waveMs) && state.waveMs > 0 ? state.waveMs : STIPPLE_WAVE_MS;
  let strength = Number.isFinite(state.strength)
    ? state.strength < 0
      ? 0
      : state.strength > REACH_MAX
        ? REACH_MAX
        : state.strength
    : 0;
  let flash = Number.isFinite(state.flash) ? clamp01(state.flash) : 0;

  const share = input.kime === true ? 1 : onset ? clamp01(input.confidence / STIPPLE_BEAT_CONFIDENCE) : 0;
  if (sound && share > 0) {
    progress = 0;
    waveMs = stippleWaveMs(input.periodMs);
    strength = share * reach;
    flash = share;
  } else {
    if (progress < 1 && dt > 0) {
      progress += dt / waveMs;
      if (progress >= 1) progress = 1;
    }
    if (dt > 0) {
      flash *= Math.exp(-dt / FLASH_DECAY_MS);
      if (flash < FOLLOW_SNAP) flash = 0;
    }
  }
  if (progress >= 1) {
    progress = 1;
    strength = 0;
    flash = 0;
  }
  return {
    low,
    mid,
    high,
    progress,
    waveMs,
    strength,
    flash,
    onsetSeenAtMs: onset ? input.onsetAtMs : state.onsetSeenAtMs,
    settled:
      low === state.low &&
      mid === state.mid &&
      high === state.high &&
      progress === state.progress &&
      strength === state.strength &&
      flash === state.flash,
  };
}

/**
 * Row `row`'s dots (left to right), each inset from the area's edges by
 * `inset` (the largest radius), so no dot ever leaves the area. Built once per
 * print area, not per frame.
 */
export function stippleRowPoints(row: number, area: Area, inset: number): { x: number; y: number }[] {
  'worklet';
  const points: { x: number; y: number }[] = [];
  const pad = Number.isFinite(inset) && inset > 0 ? inset : 0;
  const width = area.right - area.left - 2 * pad;
  const height = area.bottom - area.top - 2 * pad;
  if (!(width >= 0) || !(height >= 0)) return points;
  const y = area.bottom - pad - height * stippleRowAt(row);
  for (let col = 0; col < STIPPLE_COLS; col += 1) {
    const x = area.left + pad + (STIPPLE_COLS <= 1 ? width / 2 : (width * col) / (STIPPLE_COLS - 1));
    points.push({ x, y });
  }
  return points;
}

/** The most rows the swell's tent can touch at once. */
export function stippleSwellRowsMax(): number {
  return Math.ceil(2 * STIPPLE_WAVE_WIDTH * (STIPPLE_ROWS - 1)) + 1;
}

/**
 * The worst case (discipline.ts): every dot at its largest radius at once
 * (more than any band and swell make), each a disc of that radius at the
 * look's opacity. The flash is the swell's light: the most rows its tent can
 * touch at once, each dot at the largest radius, lit at the look's opacity on
 * top of its ink.
 */
export function stippleBudget(presence: VisualizerPresence = 'standard', bold: boolean = false): VisualizerBudget {
  const look = stippleLook(presence, bold);
  const disc = Math.PI * look.rMax * look.rMax;
  const steadyInk = STIPPLE_COLS * STIPPLE_ROWS * disc * look.opacity;
  const flashArea = stippleSwellRowsMax() * STIPPLE_COLS * disc;
  return { steadyInk, flashArea, flashInk: flashArea * look.opacity };
}
