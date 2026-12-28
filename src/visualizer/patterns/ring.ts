// `ring` 円環スペクトラム (design spec §9.1, back pattern; build 15b step 2).
// RING_RULES short rules stand on a circle about the middle of the print
// area, pointing outward (the inside is left to the line on stage). The foot
// of the circle listens to the low band and its top to the high band, the two
// sides alike: the left half is the right half mirrored. A rule's length
// follows its band (the band meter's blend and its uneven printed profile),
// and on a beat the circle breathes out by at most RING_BREATH of its radius.
// Nothing flashes: the beat is in the radius only.
//
// Pure worklets; RingPattern.tsx moves primitive shared values with them and
// rebuilds the points only on a frame that moved one.

import { meterBandAt, meterShape } from '../../typesetting/bandMeter';
import { BACK_OPACITY_MAX, PLATE_BACK_OPACITY_MAX } from '../discipline';
import type { VisualizerBudget, VisualizerPresence } from '../discipline';
import { bandTarget, clamp01, FLASH_DECAY_MS, follow, FOLLOW_SNAP, frameDt } from '../follow';
import { REACH_MAX, reachOf } from '../link';

/** Rules on the circle: half on each side. */
export const RING_RULES = 64;
/** The circle's radius, as a share of the print area's shorter side. */
export const RING_RADIUS = 0.34;
/** A rule's length at full band and full shape, as a share of the same side. */
export const RING_REACH = 0.13;
/** A rule's length with no sound, px: the ring stays a printed dial in silence. */
export const RING_BASE = 3;
/** The most a beat widens the radius (§9.1: within 2 %). */
export const RING_BREATH = 0.02;
/** The beat confidence at which the breath is whole; under it the breath is weaker in proportion. */
export const RING_BREATH_CONFIDENCE = 0.5;
/** The rules follow their bands with this time constant, ms (the meter's). */
export const RING_TAU_MS = 120;
export const RING_STROKE = 1.5;
/** The rules' opacity (the back patterns' cap). It never moves. */
export const RING_OPACITY = BACK_OPACITY_MAX;
/** On the nameplate (design spec §9.6): thicker rules at the nameplate's back cap. */
export const RING_PLATE_STROKE = 2;
export const RING_PLATE_OPACITY = PLATE_BACK_OPACITY_MAX;
/**
 * The setting's `bold`: more rules, longer ones on a smaller circle (so they
 * still end inside the area), and a wider breath. The rules are thinner.
 */
export const RING_BOLD_RULES = 80;
export const RING_BOLD_RADIUS = 0.29;
export const RING_BOLD_REACH = 0.18;
export const RING_BOLD_BREATH = 0.05;

/** The rules on the circle. */
export function ringRules(bold?: boolean): number {
  'worklet';
  return bold === true ? RING_BOLD_RULES : RING_RULES;
}

export interface Area {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** How the ring is drawn at a presence. */
export interface RingLook {
  stroke: number;
  opacity: number;
}

export function ringLook(presence: VisualizerPresence = 'standard', bold: boolean = false): RingLook {
  if (bold) return presence === 'plate' ? { stroke: 1.5, opacity: 0.58 } : { stroke: 1, opacity: RING_OPACITY };
  return presence === 'plate'
    ? { stroke: RING_PLATE_STROKE, opacity: RING_PLATE_OPACITY }
    : { stroke: RING_STROKE, opacity: RING_OPACITY };
}

/** The side the ring is measured by: the print area's shorter one, px. */
export function ringSize(area: Area): number {
  'worklet';
  const width = area.right - area.left;
  const height = area.bottom - area.top;
  const size = width < height ? width : height;
  return size > 0 ? size : 0;
}

/**
 * The circle's radius for a breath 0..REACH_MAX: RING_RADIUS × size, at most
 * RING_BREATH wider on an ordinary beat, and up to REACH_MAX times that in a
 * surge (build 15d-3, link.ts). The rules' lengths do not depend on it, so
 * the light budget does not either.
 */
export function ringRadius(size: number, breath: number, bold?: boolean): number {
  'worklet';
  const radius = bold === true ? RING_BOLD_RADIUS : RING_RADIUS;
  const most = bold === true ? RING_BOLD_BREATH : RING_BREATH;
  const b = Number.isFinite(breath) ? (breath < 0 ? 0 : breath > REACH_MAX ? REACH_MAX : breath) : 0;
  return radius * (size > 0 ? size : 0) * (1 + most * b);
}

/** A rule's length for its band reading 0..1 and its shape factor: RING_BASE … RING_REACH × size. */
export function ringRuleLength(band: number, shape: number, size: number, bold?: boolean): number {
  'worklet';
  const reach = (bold === true ? RING_BOLD_REACH : RING_REACH) * (size > 0 ? size : 0);
  const travel = reach > RING_BASE ? reach - RING_BASE : 0;
  const s = Number.isFinite(shape) ? (shape < 0 ? 0 : shape > 1 ? 1 : shape) : 0;
  return RING_BASE + travel * clamp01(band) * s;
}

/**
 * The band reading of rule `m` of a side (0 at the foot of the circle … the
 * last at its top): low at the foot, mid at the sides, high at the top.
 */
export function ringBandAt(m: number, low: number, mid: number, high: number, bold?: boolean): number {
  'worklet';
  const half = ringRules(bold) / 2;
  const q = half <= 1 ? 0 : m / (half - 1);
  return clamp01(meterBandAt(q, clamp01(low), clamp01(mid), clamp01(high)));
}

export interface RingFrame {
  low: number;
  mid: number;
  high: number;
  /** The beat's breath, 0..1, decaying like the beat flash. */
  breath: number;
  /** The onset this frame saw (the next frame's `onsetSeenAtMs`). */
  onsetSeenAtMs: number;
  /** Nothing moved: the frame changed none of the values the points are made from. */
  settled: boolean;
}

/**
 * One frame of the ring. The three followers head for their bands' readings
 * (0 in silence). A new onset from the beat engine, with sound, sets the
 * breath to the beat's confidence over RING_BREATH_CONFIDENCE (a guessed beat
 * barely breathes); the breath then decays with the beat flash's time
 * constant. In silence everything comes to rest: the rules at their base, no
 * breath.
 *
 * Build 15d-3 (link.ts): a surge's `reach` (1 … REACH_MAX) widens a beat's
 * breath, and a kime landing due this frame (`kime`) is one breath at full
 * strength whatever the confidence (with sound only).
 */
export function ringFrame(
  state: { low: number; mid: number; high: number; breath: number; onsetSeenAtMs: number },
  input: {
    low: number;
    mid: number;
    high: number;
    onsetAtMs: number;
    confidence: number;
    silence: number;
    gain: number;
    reach?: number;
    kime?: boolean;
  },
  dtMs: number,
): RingFrame {
  'worklet';
  const dt = frameDt(dtMs);
  const low = follow(state.low, bandTarget(input.low, input.silence, input.gain), dt, RING_TAU_MS);
  const mid = follow(state.mid, bandTarget(input.mid, input.silence, input.gain), dt, RING_TAU_MS);
  const high = follow(state.high, bandTarget(input.high, input.silence, input.gain), dt, RING_TAU_MS);
  const onset = Number.isFinite(input.onsetAtMs) && input.onsetAtMs > 0 && input.onsetAtMs > state.onsetSeenAtMs;
  const sound = input.silence < 0.5;
  const beat = onset && sound;
  const reach = reachOf(input.reach);
  let breath = Number.isFinite(state.breath) ? (state.breath < 0 ? 0 : state.breath > REACH_MAX ? REACH_MAX : state.breath) : 0;
  if (input.kime === true && sound) {
    breath = reach;
  } else if (beat) {
    breath = clamp01(input.confidence / RING_BREATH_CONFIDENCE) * reach;
  } else if (dt > 0) {
    breath *= Math.exp(-dt / FLASH_DECAY_MS);
    if (breath < FOLLOW_SNAP) breath = 0;
  }
  return {
    low,
    mid,
    high,
    breath,
    onsetSeenAtMs: onset ? input.onsetAtMs : state.onsetSeenAtMs,
    settled: low === state.low && mid === state.mid && high === state.high && breath === state.breath,
  };
}

/**
 * The rules as `lines` points (pairs: the end on the circle, then the outer
 * end), for each rule of a side the right one and then its mirror on the
 * left. Rule `m` stands half a step off the vertical, so no rule lies on the
 * axis and the two sides never share one. Every point is kept inside the
 * area.
 */
export function ringPoints(
  low: number,
  mid: number,
  high: number,
  breath: number,
  area: Area,
  bold?: boolean,
): { x: number; y: number }[] {
  'worklet';
  const points: { x: number; y: number }[] = [];
  const size = ringSize(area);
  const cx = (area.left + area.right) / 2;
  const cy = (area.top + area.bottom) / 2;
  const r = ringRadius(size, breath, bold);
  const half = ringRules(bold) / 2;
  for (let m = 0; m < half; m += 1) {
    const length = ringRuleLength(ringBandAt(m, low, mid, high, bold), meterShape(m, half), size, bold);
    // 0 at the foot of the circle (y grows downward), π at its top.
    const angle = ((m + 0.5) * Math.PI) / half;
    const sx = Math.sin(angle);
    const sy = Math.cos(angle);
    const yIn = cy + sy * r;
    const yOut = cy + sy * (r + length);
    const y0 = yIn < area.top ? area.top : yIn > area.bottom ? area.bottom : yIn;
    const y1 = yOut < area.top ? area.top : yOut > area.bottom ? area.bottom : yOut;
    const dIn = sx * r;
    const dOut = sx * (r + length);
    const rightIn = cx + dIn > area.right ? area.right : cx + dIn;
    const rightOut = cx + dOut > area.right ? area.right : cx + dOut;
    const leftIn = cx - dIn < area.left ? area.left : cx - dIn;
    const leftOut = cx - dOut < area.left ? area.left : cx - dOut;
    points.push({ x: rightIn, y: y0 }, { x: rightOut, y: y1 }, { x: leftIn, y: y0 }, { x: leftOut, y: y1 });
  }
  return points;
}

/**
 * The worst case (discipline.ts) on a print area up to `width` × `height`:
 * every rule at its full reach. No flash (a beat moves the radius, it lights
 * nothing).
 */
export function ringBudget(
  width: number = 430,
  height: number = 932,
  presence: VisualizerPresence = 'standard',
  bold: boolean = false,
): VisualizerBudget {
  const look = ringLook(presence, bold);
  const size = ringSize({ left: 0, right: width, top: 0, bottom: height });
  const longest = ringRuleLength(1, 1, size, bold);
  return { steadyInk: ringRules(bold) * longest * look.stroke * look.opacity, flashArea: 0, flashInk: 0 };
}
