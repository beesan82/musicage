// The band meter: the stage's answer to the music when it has no lyrics to
// follow (a recognised song without synced lyrics). A row of thin printed
// rules at the foot of the print area, each standing a little taller as the
// band it listens to rises: bass at the left edge, mids in the middle, treble
// at the right, blended across the row so it reads as one spectrum, not three
// blocks. It is a mark on the print, not a flashing light: the rules are a few
// pixels wide, the row a few dozen high, and the reading follows the already
// smoothed band envelopes through a first-order follower with the beat
// pulse's own time constant, so nothing jumps. The brightness never moves at
// all (one ink, one opacity); the height is capped, and so is how far a rule
// can travel in one frame (METER_FRAME_STEP_PX). In silence the row lies at
// its base.
//
// Build 15 (design spec §9.1): the row is the `bars` pattern, and the band
// readings go through the visualizer's reach mapping (vizReading at VIZ_GAIN:
// the ear's level back in dBFS, VIZ_FLOOR_DB … +VIZ_SPAN_DB stretched over the
// whole travel; revised 2026-11-23) before the follower. `bars-bold`, the
// lyric sheet's pattern, is the
// same row with METER_BOLD_RULE_COUNT rules, a peak tick over each rule that
// falls back over METER_PEAK_FALL_MS, and on a kick the low third's ticks lit
// in the accent for the beat pulse's decay: the only flash, local to a few
// two-pixel ticks.
//
// Build 15b step 2 (design spec §9.1 "罫バー強化版の仕上げ"): what tells
// `bars-bold` from `bars` on the device is the tick, so the tick is made to
// leave its rule. As first built it fell at once, at the full reach per
// METER_PEAK_FALL_MS: slower than the rule only when the band dropped by more
// than METER_TAU_MS / METER_PEAK_FALL_MS = a fifth of the travel (6 dB) at a
// stroke, so over ordinary music it rode on the rule and the row read as a
// denser `bars`. Now a tick holds where it was pushed for METER_PEAK_HOLD_MS
// before it falls, and it is a cap wider than its rule (METER_PEAK_OVERHANG
// each side). meterPeakClearance puts the difference in numbers.
//
// The nameplate (design spec §9.6, 2026-12-05) draws the same rows at the
// `plate` presence (meterLook): a taller band, thicker rules, a darker ink.
// What moves is still the height alone, by the same follower.
//
// A worklet's optional arguments fall back to their constants in its body
// (`holdMs ?? METER_PEAK_HOLD_MS`), never in a parameter default. On the UI
// runtime the worklets plugin unpacks the constants a worklet uses at the top
// of its body, and a parameter default is evaluated before the body, where
// none of them is defined: `holdMs = METER_PEAK_HOLD_MS` threw a
// ReferenceError on the first `bars-bold` frame (BandMeter calls
// meterPeaksFrame without holdMs) and aborted the app (build 21, 2026-12-06).
// Jest runs worklets as plain functions, so only
// src/__tests__/workletSafety.test.ts sees this.

import { FOOT_OPACITY_MAX, PLATE_FOOT_OPACITY_MAX, vizReading, VIZ_GAIN } from '../visualizer/discipline';
import type { VisualizerBudget, VisualizerPresence } from '../visualizer/discipline';

/** Rules across the row. */
export const METER_RULE_COUNT = 24;
/** Width of one rule, px. */
export const METER_RULE_WIDTH = 2;
/** A rule's height with no sound: the row stays a printed scale in silence. */
export const METER_BASE_HEIGHT = 3;
/** A rule's height at full band energy and full shape. */
export const METER_MAX_HEIGHT = 36;
/** Ink opacity of the rules (the `rule` ornament's 0.7, the foot patterns' cap). */
export const METER_OPACITY = FOOT_OPACITY_MAX;
/** Rules across the `bars-bold` row. */
export const METER_BOLD_RULE_COUNT = 48;
/** Height of a `bars-bold` peak tick, px. */
export const METER_PEAK_HEIGHT = 2;
/** Gap between a rule's top and its peak tick, px. */
export const METER_PEAK_GAP = 1;
/** A peak tick falls the rule's full reach in this long, ms. */
export const METER_PEAK_FALL_MS = 600;
/** A peak tick stays where its rule pushed it this long before it starts to fall, ms. */
export const METER_PEAK_HOLD_MS = 300;
/** A peak tick reaches this far past its rule on each side, px: a cap, not the rule's own tip. */
export const METER_PEAK_OVERHANG = 1;
/** The share of the row from the left (the low end) whose ticks a kick lights. */
export const METER_KICK_SIDE = 1 / 3;
/** The low reading (after the reach mapping: half the travel) at which a kick lights the ticks fully. */
export const METER_KICK_LOW_FULL = 0.5;
/**
 * Time constant of the UI-thread follower from the band envelope to the
 * drawn height: the beat engine's pulse decay (motion.ts PULSE_DECAY_MS).
 */
export const METER_TAU_MS = 120;
/** The least a rule's shape scales its band reading, so the row is not a flat block. */
export const METER_SHAPE_MIN = 0.72;
/**
 * The longest step the follower takes in one frame, ms. A frame that comes
 * late (a hitch, the app returning from the background) counts as this long,
 * so the rules never jump to a new height in one frame.
 */
export const METER_MAX_DT_MS = 50;
/**
 * The most a rule can move in one frame at 60 fps, px: the follower's step
 * over a full-travel change. A strobing band reading (full, nothing, full …
 * every frame) moves a rule far less, about a fifth of this (see the tests).
 */
export const METER_FRAME_STEP_PX =
  (METER_MAX_HEIGHT - METER_BASE_HEIGHT) * (1 - Math.exp(-(1000 / 60) / METER_TAU_MS));

function clamp01(v: number): number {
  'worklet';
  // NaN and ±Infinity included: a broken reading is no reading, never a stuck rule.
  if (!Number.isFinite(v)) return v === Infinity ? 1 : 0;
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/**
 * What the follower heads for: the band envelope through the reach mapping
 * (vizReading: 0..1, saturating), and 0 while the room is silent (`silence`
 * is the stage's 0 / 1 flag), so in a quiet room the row falls back to its
 * printed base whatever noise floor the bands read.
 */
export function meterTarget(band: number, silence: number, gain?: number): number {
  'worklet';
  if (silence >= 0.5) return 0;
  return vizReading(band, gain ?? VIZ_GAIN);
}

/**
 * One frame of the follower from `current` toward `target` (both 0..1): a
 * first-order step with METER_TAU_MS, the frame's time capped at
 * METER_MAX_DT_MS. A reading that is not a number restarts from 0.
 */
export function meterFollow(current: number, target: number, dtMs: number): number {
  'worklet';
  const from = clamp01(current);
  const dt = dtMs > METER_MAX_DT_MS ? METER_MAX_DT_MS : dtMs > 0 ? dtMs : 0;
  if (dt <= 0) return from;
  return from + (clamp01(target) - from) * (1 - Math.exp(-dt / METER_TAU_MS));
}

/**
 * The band reading at position `p` across the row (0 = left, 1 = right):
 * the low band at the left edge, the mid band at the centre, the high band at
 * the right edge, linear in between.
 */
export function meterBandAt(p: number, low: number, mid: number, high: number): number {
  'worklet';
  const x = clamp01(p);
  if (x <= 0.5) {
    const t = x / 0.5;
    return low + (mid - low) * t;
  }
  const t = (x - 0.5) / 0.5;
  return mid + (high - mid) * t;
}

/**
 * A rule's fixed shape factor, METER_SHAPE_MIN..1, from its index: a
 * deterministic hash, so the row has the uneven profile of a printed scale
 * and the same rule is always the same height for the same reading.
 */
export function meterShape(index: number, count: number): number {
  'worklet';
  const x = Math.sin((index + 1) * 12.9898 + count * 78.233) * 43758.5453;
  const frac = x - Math.floor(x);
  return METER_SHAPE_MIN + (1 - METER_SHAPE_MIN) * frac;
}

/** A rule's height for a band reading 0..1 and its shape factor, in a band `maxHeight` tall. */
export function meterRuleHeight(value: number, shape: number, maxHeight?: number): number {
  'worklet';
  const most = maxHeight ?? METER_MAX_HEIGHT;
  return METER_BASE_HEIGHT + (most - METER_BASE_HEIGHT) * clamp01(value) * shape;
}

/** Left edge of rule `index` in a row starting at `x` and `width` wide, rules (`ruleWidth` wide) evenly spaced edge to edge. */
export function meterRuleX(
  index: number,
  count: number,
  x: number,
  width: number,
  ruleWidth?: number,
): number {
  'worklet';
  if (count <= 1) return x;
  return x + ((width - (ruleWidth ?? METER_RULE_WIDTH)) * index) / (count - 1);
}

/**
 * One frame of a `bars-bold` peak (in the rule's reach, value × shape, 0..1):
 * it jumps up to the rule and otherwise falls the full reach per
 * METER_PEAK_FALL_MS, never below the rule. The frame is capped like the
 * follower's.
 */
export function meterPeakFollow(peak: number, value: number, dtMs: number): number {
  'worklet';
  const v = clamp01(value);
  const p = clamp01(peak);
  const dt = dtMs > METER_MAX_DT_MS ? METER_MAX_DT_MS : dtMs > 0 ? dtMs : 0;
  const fallen = p - dt / METER_PEAK_FALL_MS;
  return v > fallen ? v : fallen;
}

/**
 * How long a peak has stood over its rule after this frame, ms: 0 while the
 * rule is at it (or pushing it up), else the time since. Kept from growing
 * past the hold by more than one capped frame, so a fallen peak's count stops
 * changing.
 */
export function meterPeakHeld(heldMs: number, peak: number, value: number, dtMs: number): number {
  'worklet';
  if (clamp01(value) >= clamp01(peak)) return 0;
  const dt = dtMs > METER_MAX_DT_MS ? METER_MAX_DT_MS : dtMs > 0 ? dtMs : 0;
  const held = (heldMs > 0 ? heldMs : 0) + dt;
  const most = METER_PEAK_HOLD_MS + METER_MAX_DT_MS;
  return held > most ? most : held;
}

/**
 * The part of this frame a peak spends falling: nothing while it is held
 * (`heldMs` after the frame, meterPeakHeld, within `holdMs`), then the time
 * past the hold, at most the frame (capped).
 */
export function meterPeakFallDt(heldMs: number, dtMs: number, holdMs?: number): number {
  'worklet';
  const hold = holdMs ?? METER_PEAK_HOLD_MS;
  const dt = dtMs > METER_MAX_DT_MS ? METER_MAX_DT_MS : dtMs > 0 ? dtMs : 0;
  const over = heldMs - (hold > 0 ? hold : 0);
  if (!(over > 0)) return 0;
  return over < dt ? over : dt;
}

/**
 * One frame of every `bars-bold` peak. `previous` is the row's table: `count`
 * peaks (each in its rule's reach, 0..1) and then `count` held times
 * (meterPeakHeld). A peak jumps up with its rule, holds METER_PEAK_HOLD_MS
 * where it was left, then falls (meterPeakFollow). Returns the new table, or
 * null when no entry changed (the caller then writes nothing).
 */
export function meterPeaksFrame(
  previous: number[],
  count: number,
  low: number,
  mid: number,
  high: number,
  shapes: number[],
  dtMs: number,
  holdMs?: number,
): number[] | null {
  'worklet';
  const hold = holdMs ?? METER_PEAK_HOLD_MS;
  const next: number[] = [];
  let changed = previous.length !== count * 2;
  for (let i = 0; i < count; i += 1) {
    const p = count <= 1 ? 0 : i / (count - 1);
    const reach = meterBandAt(p, low, mid, high) * (shapes[i] ?? 1);
    const peak0 = previous[i] ?? 0;
    const held = meterPeakHeld(previous[count + i] ?? 0, peak0, reach, dtMs);
    const peak = meterPeakFollow(peak0, reach, meterPeakFallDt(held, dtMs, hold));
    next[i] = peak;
    next[count + i] = held;
    if (peak !== previous[i] || held !== previous[count + i]) changed = true;
  }
  return changed ? next : null;
}

/** A peak tick's width over a rule `ruleWidth` wide, px. */
export function meterPeakWidth(ruleWidth?: number): number {
  'worklet';
  return (ruleWidth ?? METER_RULE_WIDTH) + METER_PEAK_OVERHANG * 2;
}

/**
 * A peak tick's left edge over the rule at `ruleX`: centred on the rule, and
 * kept inside the row (`x` … `x + width`) at its two ends.
 */
export function meterPeakX(ruleX: number, x: number, width: number, ruleWidth?: number): number {
  'worklet';
  const left = ruleX - METER_PEAK_OVERHANG;
  const most = x + width - meterPeakWidth(ruleWidth);
  if (left < x || most < x) return x;
  return left > most ? most : left;
}

/**
 * How far a tick stands clear of its rule after the band's reach steps down
 * from `from` to `to` (0..1), frame by frame at `frameMs`, in a band whose
 * travel is `travelPx`: the widest gap between the peak and the rule's top,
 * px, and for how long the gap is at least `visiblePx`, ms. This is the
 * number behind "`bars-bold` is told from `bars`": `bars` has nothing over
 * its rules, and with `holdMs` 0 (the tick as first built) a step of a fifth
 * of the travel or less gives no gap at all.
 */
export function meterPeakClearance(
  from: number,
  to: number,
  holdMs: number = METER_PEAK_HOLD_MS,
  travelPx: number = METER_MAX_HEIGHT - METER_BASE_HEIGHT,
  visiblePx: number = 3,
  frameMs: number = 1000 / 60,
): { maxGapPx: number; visibleMs: number } {
  let rule = clamp01(from);
  let table = [rule, 0];
  let maxGapPx = 0;
  let visibleMs = 0;
  for (let t = 0; t < 2000; t += frameMs) {
    rule = meterFollow(rule, to, frameMs);
    table = meterPeaksFrame(table, 1, rule, rule, rule, [1], frameMs, holdMs) ?? table;
    const gap = (table[0]! - rule) * travelPx;
    if (gap > maxGapPx) maxGapPx = gap;
    if (gap >= visiblePx) visibleMs += frameMs;
  }
  return { maxGapPx, visibleMs };
}

/**
 * The top of a peak tick for a peak 0..1: just over the reach it marks, never
 * above the band (baseline − maxHeight).
 */
export function meterPeakTop(
  peak: number,
  baseline: number,
  maxHeight?: number,
  peakHeight?: number,
): number {
  'worklet';
  const most = maxHeight ?? METER_MAX_HEIGHT;
  const reach = METER_BASE_HEIGHT + (most - METER_BASE_HEIGHT) * clamp01(peak);
  const top = baseline - reach - METER_PEAK_GAP - (peakHeight ?? METER_PEAK_HEIGHT);
  const highest = baseline - most;
  return top < highest ? highest : top;
}

/** Whether rule `index` of `count` is on the low side a kick lights. */
export function meterKickSide(index: number, count: number): boolean {
  'worklet';
  const p = count <= 1 ? 0 : index / (count - 1);
  return p <= METER_KICK_SIDE;
}

/**
 * How brightly a kick lights the low side's ticks, 0..1: the beat pulse (its
 * own ~250 ms decay) weighted by the low reading, nothing in silence.
 */
export function meterKickFlash(pulse: number, low: number, silence: number): number {
  'worklet';
  if (silence >= 0.5) return 0;
  return clamp01(pulse) * clamp01(clamp01(low) / METER_KICK_LOW_FULL);
}

export type MeterVariant = 'bars' | 'bars-bold';

/**
 * Rules in the rows under the setting "演出の強さ" at its strongest: half as
 * many again in `bars`, a third more in `bars-bold`. The band keeps its height,
 * which the stages' layouts count on.
 */
export const METER_LARGE_RULE_COUNT = 36;
export const METER_BOLD_LARGE_RULE_COUNT = 64;

/** Rules in a row of `variant` (`large`: the setting's strongest picture). */
export function meterRuleCount(variant: MeterVariant, large: boolean = false): number {
  if (large) return variant === 'bars-bold' ? METER_BOLD_LARGE_RULE_COUNT : METER_LARGE_RULE_COUNT;
  return variant === 'bars-bold' ? METER_BOLD_RULE_COUNT : METER_RULE_COUNT;
}

/**
 * The band's height on the nameplate, px (design spec §9.6): the rules travel
 * 53 px instead of 33. Not taller, so that on a 390 × 844 screen the title's
 * room still takes 17 glyphs a column at s (the long-title rule's capacity).
 */
export const PLATE_METER_MAX_HEIGHT = 56;
/** Width of one `bars` rule on the nameplate, px. */
export const PLATE_METER_RULE_WIDTH = 4;
/** Height of a `bars-bold` peak tick on the nameplate, px. */
export const PLATE_METER_PEAK_HEIGHT = 3;

/** How a row is drawn: the band's height, the rules' width, the ticks' height, the one opacity. */
export interface MeterLook {
  maxHeight: number;
  ruleWidth: number;
  peakHeight: number;
  opacity: number;
}

/**
 * The row's look at a presence. `standard` is the row as it always was. On
 * the nameplate (`plate`, design spec §9.6) the band is PLATE_METER_MAX_HEIGHT
 * tall and the ink PLATE_FOOT_OPACITY_MAX; `bars` has rules twice as wide,
 * `bars-bold` keeps its 48 rules at 2 px (48 wider ones would pass the
 * nameplate's light cap on the smallest screen) and gets a taller tick. The
 * `large` rows have more rules under the same cap, so some are thinner: 1.5 px
 * in `bars-bold`, 3 px in the nameplate's `bars`.
 */
export function meterLook(
  variant: MeterVariant,
  presence: VisualizerPresence = 'standard',
  large: boolean = false,
): MeterLook {
  if (presence !== 'plate') {
    return {
      maxHeight: METER_MAX_HEIGHT,
      ruleWidth: large && variant === 'bars-bold' ? 1.5 : METER_RULE_WIDTH,
      peakHeight: METER_PEAK_HEIGHT,
      opacity: METER_OPACITY,
    };
  }
  const barsWidth = large ? 3 : PLATE_METER_RULE_WIDTH;
  const boldWidth = large ? 1.5 : METER_RULE_WIDTH;
  return {
    maxHeight: PLATE_METER_MAX_HEIGHT,
    ruleWidth: variant === 'bars-bold' ? boldWidth : barsWidth,
    peakHeight: PLATE_METER_PEAK_HEIGHT,
    opacity: PLATE_FOOT_OPACITY_MAX,
  };
}

/** The height of the band a foot pattern draws in at a presence, px. */
export function footBandHeight(presence: VisualizerPresence = 'standard'): number {
  return presence === 'plate' ? PLATE_METER_MAX_HEIGHT : METER_MAX_HEIGHT;
}

/**
 * The row's worst case (discipline.ts): every rule at full reach, every tick
 * drawn; a kick lights the low side's ticks, accent at the rules' opacity.
 * `bars` never flashes.
 */
export function meterBudget(
  variant: MeterVariant,
  presence: VisualizerPresence = 'standard',
  large: boolean = false,
): VisualizerBudget {
  const look = meterLook(variant, presence, large);
  const count = meterRuleCount(variant, large);
  const rules = count * look.ruleWidth * look.maxHeight * look.opacity;
  if (variant === 'bars') return { steadyInk: rules, flashArea: 0, flashInk: 0 };
  const tick = meterPeakWidth(look.ruleWidth) * look.peakHeight;
  let lit = 0;
  for (let i = 0; i < count; i += 1) if (meterKickSide(i, count)) lit += 1;
  return {
    steadyInk: rules + count * tick * look.opacity,
    flashArea: lit * tick,
    flashInk: lit * tick * look.opacity,
  };
}
