// `tatewaku` 立涌 (design spec §9.1, back pattern; build 15b step 2). The
// traditional pattern of rising steam: vertical lines that wave, each the
// mirror of its neighbours, so the columns between them swell and pinch in
// turn up the print area. It takes the place of `curtain`, whose 32
// full-height rules had to be drawn at 0.18 to stay under the light cap and
// could not be seen. Here the same height is spent on TATEWAKU_LINES lines, so
// each can be drawn at the back patterns' full opacity.
//
// What the music moves: the steam rises (the waves travel upward) faster with
// the energy, the swelling widens with it, and a beat swells the columns a
// little more for the beat flash's decay. Nothing flashes, and the lines'
// opacity and number never change. In silence the rising slows to a stop and
// the lines settle to the narrow printed pattern (TATEWAKU_AMP_REST), which
// is also the still picture under reduced motion.
//
// Pure worklets; TatewakuPattern.tsx moves primitive shared values with them.

import { BACK_OPACITY_MAX } from '../discipline';
import type { VisualizerBudget, VisualizerPresence } from '../discipline';
import { bandTarget, clamp01, FLASH_DECAY_MS, follow, FOLLOW_SNAP, followTo, frameDt } from '../follow';
import { REACH_MAX, reachOf } from '../link';

/** Lines across the print area, one in the middle of each of as many equal columns. */
export const TATEWAKU_LINES = 6;
/** Segments a line is drawn in, top to foot. */
export const TATEWAKU_SEGMENTS = 32;
/** One wave's height, in columns' widths: tall, slow bulges, as the pattern is drawn on cloth. */
export const TATEWAKU_WAVELENGTH = 3.6;
/** A line's swing to each side, in columns' widths: at rest (silence, reduced motion) … at the most. */
export const TATEWAKU_AMP_REST = 0.1;
export const TATEWAKU_AMP_MAX = 0.26;
/** The share of the swing a beat adds at its peak (inside TATEWAKU_AMP_MAX). */
export const TATEWAKU_AMP_BEAT = 0.05;
/** With sound the sway never heads under this (a quiet song still swells a little). */
export const TATEWAKU_SWAY_MIN = 0.25;
/** The sway and the rising speed follow the energy with this time constant, ms: cloth, not a meter. */
export const TATEWAKU_TAU_MS = 500;
/** How fast the steam rises, in waves per second, from a quiet song to a loud one. */
export const TATEWAKU_RISE_MIN = 0.06;
export const TATEWAKU_RISE_MAX = 0.3;
/**
 * In silence the rising slows with this time constant, ms, and under
 * TATEWAKU_RISE_STOP it has stopped (from the top speed in about 1.36 s, so
 * within the 1.5 s the landscape takes too).
 */
export const TATEWAKU_STOP_TAU_MS = 375;
export const TATEWAKU_RISE_STOP = 0.008;
/** The beat confidence at which a beat's swell is whole. */
export const TATEWAKU_BEAT_CONFIDENCE = 0.5;
export const TATEWAKU_STROKE = 1;
/** The lines' opacity (the back patterns' cap). It never moves. */
export const TATEWAKU_OPACITY = BACK_OPACITY_MAX;
/**
 * On the nameplate (design spec §9.6): lines twice as thick. The opacity
 * stays: six full-height lines at 2 px and the nameplate's 0.6 would pass its
 * steady cap on the smallest screen.
 */
export const TATEWAKU_PLATE_STROKE = 2;
export const TATEWAKU_PLATE_OPACITY = BACK_OPACITY_MAX;
/**
 * The setting's `bold`: the same six lines swing much wider, and a beat swells
 * them twice as far. Still under half a column, so a line never meets its
 * mirror. The longer lines are a little fainter.
 */
export const TATEWAKU_BOLD_AMP_MAX = 0.42;
export const TATEWAKU_BOLD_AMP_BEAT = 0.1;
export const TATEWAKU_BOLD_OPACITY = 0.41;

export interface Area {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** How the lines are drawn at a presence. */
export interface TatewakuLook {
  stroke: number;
  opacity: number;
}

export function tatewakuLook(presence: VisualizerPresence = 'standard', bold: boolean = false): TatewakuLook {
  if (bold) {
    return { stroke: presence === 'plate' ? TATEWAKU_PLATE_STROKE : TATEWAKU_STROKE, opacity: TATEWAKU_BOLD_OPACITY };
  }
  return presence === 'plate'
    ? { stroke: TATEWAKU_PLATE_STROKE, opacity: TATEWAKU_PLATE_OPACITY }
    : { stroke: TATEWAKU_STROKE, opacity: TATEWAKU_OPACITY };
}

/** What the sway heads for: nothing in silence, else TATEWAKU_SWAY_MIN … 1 by the energy's reading. */
export function tatewakuSwayTarget(energy: number, silence: number, gain: number): number {
  'worklet';
  if (silence >= 0.5) return 0;
  return clamp01(TATEWAKU_SWAY_MIN + (1 - TATEWAKU_SWAY_MIN) * bandTarget(energy, silence, gain));
}

/** How fast the steam rises for an energy reading, waves per second. */
export function tatewakuRise(energyReading: number): number {
  'worklet';
  return TATEWAKU_RISE_MIN + (TATEWAKU_RISE_MAX - TATEWAKU_RISE_MIN) * clamp01(energyReading);
}

/**
 * A line's swing to each side, px, in columns `pitch` wide: the rest swing,
 * widened by the sway, and by a beat's swell; never over TATEWAKU_AMP_MAX
 * (`bold`: TATEWAKU_BOLD_AMP_MAX) of the column, so a line stays in its own
 * column and never meets its mirror.
 */
export function tatewakuAmplitude(sway: number, swell: number, pitch: number, bold?: boolean): number {
  'worklet';
  const most = bold === true ? TATEWAKU_BOLD_AMP_MAX : TATEWAKU_AMP_MAX;
  const beat = bold === true ? TATEWAKU_BOLD_AMP_BEAT : TATEWAKU_AMP_BEAT;
  const p = pitch > 0 ? pitch : 0;
  // A surge's swell may reach REACH_MAX (build 15d-3, link.ts); the whole
  // swing is still capped at `most` below, so the budget holds.
  const s = Number.isFinite(swell) ? (swell < 0 ? 0 : swell > REACH_MAX ? REACH_MAX : swell) : 0;
  const share =
    TATEWAKU_AMP_REST +
    (most - beat - TATEWAKU_AMP_REST) * clamp01(sway) +
    beat * s;
  return p * (share > most ? most : share);
}

export interface TatewakuFrame {
  /** How wide the columns swell, 0..1 (the energy, slowly). */
  sway: number;
  /** The beat's swell, 0..1, decaying like the beat flash. */
  swell: number;
  /** Waves per second the steam rises at. */
  speed: number;
  /** How far the waves have risen, in waves, kept in 0..1 (the pattern repeats every wave). */
  phase: number;
  onsetSeenAtMs: number;
  /** Nothing moved: the frame changed none of the values the points are made from. */
  settled: boolean;
}

/**
 * One frame of the pattern. With sound the sway and the rising speed follow
 * the energy; a new onset from the beat engine sets the swell to the beat's
 * confidence over TATEWAKU_BEAT_CONFIDENCE (a guessed beat barely shows), and
 * the swell decays. In silence the sway and the swell fall to nothing and the
 * rising slows to a stop: the lines stand as the narrow printed pattern, where
 * they were. The frame's time is capped, so a late frame never jumps the
 * waves.
 *
 * Build 15d-3 (link.ts): a surge's `reach` (1 … REACH_MAX) widens a beat's
 * swell, and a kime landing due this frame (`kime`) is one swell at full
 * strength whatever the confidence (with sound only).
 */
export function tatewakuFrame(
  state: { sway: number; swell: number; speed: number; phase: number; onsetSeenAtMs: number },
  input: {
    energy: number;
    onsetAtMs: number;
    confidence: number;
    silence: number;
    gain: number;
    reach?: number;
    kime?: boolean;
  },
  dtMs: number,
): TatewakuFrame {
  'worklet';
  const dt = frameDt(dtMs);
  const silent = input.silence >= 0.5;
  const sway = follow(state.sway, tatewakuSwayTarget(input.energy, input.silence, input.gain), dt, TATEWAKU_TAU_MS);
  let speed = Number.isFinite(state.speed) && state.speed > 0 ? state.speed : 0;
  if (silent) {
    speed = followTo(speed, 0, dt, TATEWAKU_STOP_TAU_MS, 0, TATEWAKU_RISE_MAX);
    if (speed < TATEWAKU_RISE_STOP) speed = 0;
  } else {
    const rise = tatewakuRise(bandTarget(input.energy, input.silence, input.gain));
    speed = followTo(speed, rise, dt, TATEWAKU_TAU_MS, 0, TATEWAKU_RISE_MAX);
  }
  const onset = Number.isFinite(input.onsetAtMs) && input.onsetAtMs > 0 && input.onsetAtMs > state.onsetSeenAtMs;
  const beat = onset && !silent;
  const reach = reachOf(input.reach);
  let swell = Number.isFinite(state.swell) ? (state.swell < 0 ? 0 : state.swell > REACH_MAX ? REACH_MAX : state.swell) : 0;
  if (input.kime === true && !silent) {
    swell = reach;
  } else if (beat) {
    swell = clamp01(input.confidence / TATEWAKU_BEAT_CONFIDENCE) * reach;
  } else if (dt > 0) {
    swell *= Math.exp(-dt / FLASH_DECAY_MS);
    if (swell < FOLLOW_SNAP) swell = 0;
  }
  const phase0 = Number.isFinite(state.phase) ? state.phase - Math.floor(state.phase) : 0;
  const risen = phase0 + (speed * dt) / 1000;
  const phase = risen - Math.floor(risen);
  return {
    sway,
    swell,
    speed,
    phase,
    onsetSeenAtMs: onset ? input.onsetAtMs : state.onsetSeenAtMs,
    settled: sway === state.sway && swell === state.swell && speed === state.speed && phase === state.phase,
  };
}

/**
 * Line `line` (0 at the left) as `polygon` points, top to foot. It stands in
 * the middle of its column and swings to each side by the amplitude, the odd
 * lines the mirror of the even ones; a growing phase carries the waves
 * upward. Every point is kept inside the area.
 */
export function tatewakuLinePoints(
  line: number,
  sway: number,
  swell: number,
  phase: number,
  area: Area,
  bold?: boolean,
): { x: number; y: number }[] {
  'worklet';
  const points: { x: number; y: number }[] = [];
  const width = area.right - area.left;
  const height = area.bottom - area.top;
  const pitch = width > 0 ? width / TATEWAKU_LINES : 0;
  const x0 = area.left + pitch * (line + 0.5);
  const side = line % 2 === 0 ? 1 : -1;
  const amplitude = tatewakuAmplitude(sway, swell, pitch, bold);
  const wave = TATEWAKU_WAVELENGTH * pitch;
  const turn = Number.isFinite(phase) ? phase : 0;
  for (let s = 0; s <= TATEWAKU_SEGMENTS; s += 1) {
    const down = (height * s) / TATEWAKU_SEGMENTS;
    const along = wave > 0 ? down / wave : 0;
    const x = x0 + side * amplitude * Math.sin(2 * Math.PI * (along + turn));
    points.push({
      x: x < area.left ? area.left : x > area.right ? area.right : x,
      y: area.top + down,
    });
  }
  return points;
}

/**
 * The worst case (discipline.ts) on a print area up to `width` × `height`:
 * every line at the widest swing. A line's slope is never over
 * 2π × TATEWAKU_AMP_MAX / TATEWAKU_WAVELENGTH (the steepest a sine of that
 * swing and wavelength gets), which bounds its length whatever the phase. No
 * flash (a beat swells the columns, it lights nothing).
 */
export function tatewakuBudget(
  width: number = 430,
  height: number = 932,
  presence: VisualizerPresence = 'standard',
  bold: boolean = false,
): VisualizerBudget {
  const look = tatewakuLook(presence, bold);
  const steepest = (2 * Math.PI * (bold ? TATEWAKU_BOLD_AMP_MAX : TATEWAKU_AMP_MAX)) / TATEWAKU_WAVELENGTH;
  const line = (width > 0 && height > 0 ? height : 0) * Math.hypot(1, steepest);
  return { steadyInk: TATEWAKU_LINES * line * look.stroke * look.opacity, flashArea: 0, flashInk: 0 };
}
