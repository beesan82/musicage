// `wave` 波形の線 (design spec §9.1, foot pattern; build 15b). One continuous
// line made from the band envelopes, not the audio waveform (the ear passes
// features only), flowing right to left over about 3 s, with two faint
// after-lines behind it. Pure worklets: the renderer (WavePattern.tsx) only
// moves shared values with them.
//
// The history is written only when a sample is pushed (every WAVE_STEP_MS),
// never per frame; between pushes the line slides by a transform, and the
// presence (silence lays it on its base) scales it about its base. So a frame
// writes primitives only, and a settled room writes nothing at all.

import { footBandHeight, METER_MAX_HEIGHT } from '../../typesetting/bandMeter';
import { FOOT_OPACITY_MAX, PLATE_FOOT_OPACITY_MAX } from '../discipline';
import type { VisualizerBudget, VisualizerPresence } from '../discipline';
import { bandTarget, clamp01, follow, frameDt } from '../follow';

/** Samples across the row (the oldest at the left edge, the newest at the right). */
export const WAVE_SAMPLES = 64;
/** One sample per this, ms: 64 × 48 ≈ 3.07 s of history across the row. */
export const WAVE_STEP_MS = 48;
/** The level and the presence follow with this time constant, ms (the meter's). */
export const WAVE_TAU_MS = 120;
/** A sample moves at most this share of the travel from the one before (12 px of 36). */
export const WAVE_SLOPE_MAX = 1 / 3;
/** The line's base above the band's baseline, px (the meter's printed base). */
export const WAVE_BASE = 3;
/** Kept free under the band's top, px. */
export const WAVE_TOP_PAD = 1;
/** The travel of the line above its base, px. */
export const WAVE_SPAN = METER_MAX_HEIGHT - WAVE_BASE - WAVE_TOP_PAD;
/** How the line mixes the bands: low-leaning, so a kick lifts its head. */
export const WAVE_MIX = { low: 0.5, mid: 0.3, high: 0.2 } as const;
/** The main line and its two after-lines (each later by `lag` samples and lower by `scale`). */
export const WAVE_LINES = [
  { lag: 0, scale: 1, width: 1.5, opacity: FOOT_OPACITY_MAX },
  { lag: 2, scale: 0.82, width: 1, opacity: 0.3 },
  { lag: 4, scale: 0.64, width: 1, opacity: 0.16 },
] as const;
/**
 * The lines on the nameplate (design spec §9.6): the same three, twice as
 * thick and darker, in the nameplate's taller band.
 */
export const WAVE_PLATE_LINES = [
  { lag: 0, scale: 1, width: 3, opacity: PLATE_FOOT_OPACITY_MAX },
  { lag: 2, scale: 0.82, width: 2, opacity: 0.4 },
  { lag: 4, scale: 0.64, width: 2, opacity: 0.22 },
] as const;

/**
 * The setting's `bold`: four after-lines instead of two, trailing three times
 * as long behind the line. The band keeps its height, which the layout counts on.
 */
export const WAVE_BOLD_LINES = [
  { lag: 0, scale: 1, width: 2, opacity: FOOT_OPACITY_MAX },
  { lag: 3, scale: 0.84, width: 1.5, opacity: 0.36 },
  { lag: 6, scale: 0.68, width: 1.5, opacity: 0.27 },
  { lag: 9, scale: 0.52, width: 1.5, opacity: 0.19 },
  { lag: 12, scale: 0.36, width: 1.5, opacity: 0.12 },
] as const;
export const WAVE_BOLD_PLATE_LINES = [
  { lag: 0, scale: 1, width: 3, opacity: PLATE_FOOT_OPACITY_MAX },
  { lag: 3, scale: 0.84, width: 2, opacity: 0.4 },
  { lag: 6, scale: 0.68, width: 2, opacity: 0.3 },
  { lag: 9, scale: 0.52, width: 2, opacity: 0.22 },
  { lag: 12, scale: 0.36, width: 2, opacity: 0.15 },
] as const;

export interface WaveLine {
  lag: number;
  scale: number;
  width: number;
  opacity: number;
}

/** How the wave is drawn at a presence: the band it is clipped to, the line's travel in it, the lines. */
export interface WaveLook {
  bandHeight: number;
  span: number;
  lines: readonly WaveLine[];
}

export function waveLook(presence: VisualizerPresence = 'standard', bold: boolean = false): WaveLook {
  const bandHeight = footBandHeight(presence);
  const lines = presence === 'plate' ? WAVE_PLATE_LINES : WAVE_LINES;
  const boldLines = presence === 'plate' ? WAVE_BOLD_PLATE_LINES : WAVE_BOLD_LINES;
  return {
    bandHeight,
    span: bandHeight - WAVE_BASE - WAVE_TOP_PAD,
    lines: bold ? boldLines : lines,
  };
}

/** An empty history: every sample at the base. */
export function waveEmptyHistory(): number[] {
  'worklet';
  const history: number[] = [];
  for (let i = 0; i <= WAVE_SAMPLES; i += 1) history.push(0);
  return history;
}

/** What the line's level heads for: the low-leaning mix of the bands' readings, 0 in silence. */
export function waveLevelTarget(low: number, mid: number, high: number, silence: number, gain: number): number {
  'worklet';
  if (silence >= 0.5) return 0;
  return clamp01(
    WAVE_MIX.low * bandTarget(low, 0, gain) +
      WAVE_MIX.mid * bandTarget(mid, 0, gain) +
      WAVE_MIX.high * bandTarget(high, 0, gain),
  );
}

/** One frame of the level (or the presence): the meter's follower. */
export function waveFollow(current: number, target: number, dtMs: number): number {
  'worklet';
  return follow(current, target, dtMs, WAVE_TAU_MS);
}

/**
 * The history with one more sample: the oldest drops off the left, `level`
 * joins at the right, moved at most WAVE_SLOPE_MAX from the newest so the line
 * never jumps more than 12 px between two samples. A new array (written once
 * per push, not per frame).
 */
export function wavePush(history: readonly number[], level: number): number[] {
  'worklet';
  const next: number[] = [];
  for (let i = 1; i < history.length; i += 1) next.push(clamp01(history[i] ?? 0));
  const last = next.length > 0 ? next[next.length - 1]! : 0;
  const v = clamp01(level);
  const lo = last - WAVE_SLOPE_MAX;
  const hi = last + WAVE_SLOPE_MAX;
  next.push(v < lo ? lo : v > hi ? hi : v);
  while (next.length < WAVE_SAMPLES + 1) next.unshift(0);
  return next;
}

/** Whether every sample lies on the base. */
export function waveFlat(history: readonly number[]): boolean {
  'worklet';
  for (let i = 0; i < history.length; i += 1) if ((history[i] ?? 0) !== 0) return false;
  return true;
}

/** The px between two samples in a row `width` wide (the row spans WAVE_SAMPLES − 1 steps). */
export function waveStepPx(width: number): number {
  'worklet';
  return Math.max(0, width) / (WAVE_SAMPLES - 1);
}

/** Where the line's base lies: its presence scales it about this y. */
export function waveBaseY(baseline: number): number {
  'worklet';
  return baseline - WAVE_BASE;
}

/**
 * One of the lines as points, before the slide and the presence: sample i at
 * x = right + step × (i − WAVE_SAMPLES + 1) (the newest one step off the right
 * edge, sliding in as the head goes 0 → 1), y over the base by the sample ×
 * `span` (WAVE_SPAN; the nameplate's is longer) × the line's scale. An
 * after-line reads `lag` samples back.
 *
 * `span` falls back to WAVE_SPAN in the body, not in a parameter default (a
 * worklet's parameter defaults cannot see its constants on the UI runtime;
 * bandMeter.ts explains).
 */
export function wavePoints(
  history: readonly number[],
  row: { x: number; width: number; baseline: number },
  lag: number,
  scale: number,
  span?: number,
): { x: number; y: number }[] {
  'worklet';
  const reach = span ?? WAVE_SPAN;
  const step = waveStepPx(row.width);
  const right = row.x + Math.max(0, row.width);
  const base = waveBaseY(row.baseline);
  const points: { x: number; y: number }[] = [];
  for (let i = 0; i < history.length; i += 1) {
    const from = i - lag;
    const v = from >= 0 ? clamp01(history[from] ?? 0) : 0;
    points.push({ x: right + step * (i - WAVE_SAMPLES + 1), y: base - v * reach * clamp01(scale) });
  }
  return points;
}

/** The slide between pushes, px: the head 0..1 of one step to the left. */
export function waveSlideX(head: number, width: number): number {
  'worklet';
  // `+ 0` turns -0 (head 0) into +0 without changing any other value.
  return -clamp01(head) * waveStepPx(width) + 0;
}

export interface WaveFrame {
  level: number;
  presence: number;
  /** 0..1 of the way to the next push. */
  head: number;
  /** Samples to push this frame (0 most frames; never more than the history holds). */
  pushes: number;
  /** The line has laid down in silence over a history not yet flat: clear it (one write). */
  clear: boolean;
  /** Nothing moves any more: silent, laid on the base, the level at 0. */
  settled: boolean;
}

/**
 * One frame of the line: the level and the presence follow, the head moves
 * by the frame's time over WAVE_STEP_MS and wraps into pushes. In silence the
 * head stops once the presence has gone (the line lies on its base), its
 * history is cleared once, and the frame is settled. The frame's time is
 * capped (frameDt), so a late frame pushes at most one or two samples.
 */
export function waveFrame(
  level: number,
  presence: number,
  head: number,
  flat: boolean,
  input: { low: number; mid: number; high: number; silence: number; gain: number },
  dtMs: number,
): WaveFrame {
  'worklet';
  const silent = input.silence >= 0.5;
  const levelNext = waveFollow(level, waveLevelTarget(input.low, input.mid, input.high, input.silence, input.gain), dtMs);
  const presenceNext = waveFollow(presence, silent ? 0 : 1, dtMs);
  const dt = frameDt(dtMs);
  // In silence the line stops flowing once it has laid down (presence 0).
  const flowing = !(silent && presenceNext === 0);
  let h = clamp01(head) + (flowing ? dt / WAVE_STEP_MS : 0);
  let pushes = 0;
  while (h >= 1 && pushes < WAVE_SAMPLES + 1) {
    h -= 1;
    pushes += 1;
  }
  if (h >= 1) h = 0;
  return {
    level: levelNext,
    presence: presenceNext,
    head: h,
    pushes,
    clear: !flowing && !flat,
    settled: !flowing && levelNext === 0,
  };
}

/**
 * The worst case (discipline.ts) on a row up to `rowWidth` wide: each line's
 * length is at most the row's width plus one rise per step (the slope cap:
 * 12 px, about 17 px on the nameplate), its ink length × width × opacity. No
 * flash.
 */
export function waveBudget(
  rowWidth: number = 430,
  presence: VisualizerPresence = 'standard',
  bold: boolean = false,
): VisualizerBudget {
  const look = waveLook(presence, bold);
  const step = waveStepPx(rowWidth);
  const rise = WAVE_SLOPE_MAX * look.span;
  const length = (WAVE_SAMPLES - 1) * Math.hypot(step, rise);
  let steadyInk = 0;
  for (const line of look.lines) steadyInk += length * line.width * line.opacity;
  return { steadyInk, flashArea: 0, flashInk: 0 };
}
