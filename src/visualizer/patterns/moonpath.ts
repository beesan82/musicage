// `moonpath` 月の道 (design spec §9.1, back pattern; 2026-12-24). Moonlight on
// dark water: a column of short horizontal glints, narrow and whole at the
// head of the print area, wide and broken at its foot. A slow swell runs down
// the column and every glint lengthens and shortens on its own.
//
// The light: a row of glints keeps its one opacity. The shimmer is in the
// glints' lengths only, over seconds, each out of step with the others, so
// nothing blinks. A beat lets a few more glints grow at the column's edges and
// shrink again, through two slow followers: no flash.
//
// Pure functions; MoonpathPattern.tsx moves the numbers with moonpathFrame and
// draws each row from moonpathPoints. A glint's place and length are a
// function of the seed, of how long the water has moved and of the beat's swell.

import type { VisualizerBudget, VisualizerPresence } from '../discipline';
import { bandTarget, clamp01, follow, followTo, frameDt } from '../follow';
import { scatter } from './rain';

export const MOONPATH_ROWS = 24;
/** The glints of a row: one at the head, this many at the foot. */
export const MOONPATH_GLINTS_MAX = 5;
/** The column's half width at the head, px, and at the foot, in widths of the print area. */
export const MOONPATH_HALF_HEAD = 5;
export const MOONPATH_HALF_FOOT = 0.34;
/** Rows from this far down (0 head .. 1 foot) have one more glint for the beat. */
const EXTRA_FROM = 0.35;
/** The longest a glint gets, in shares of its slot: the column's own and the beat's. */
const GLINT_LENGTH = 0.8;
const EXTRA_LENGTH = 0.5;
/** How far a glint stands from its slot's middle, in slots, at most. */
const GLINT_JITTER = 0.1;
/** How far a row stands from even spacing, in rows, at most. */
const ROW_JITTER = 0.25;

/** One slow shimmer of a glint, ms: the quickest and the slowest. */
export const MOONPATH_SHIMMER_MIN_MS = 2800;
export const MOONPATH_SHIMMER_MAX_MS = 5600;
/** A glint's shortest, against its longest. */
export const MOONPATH_GLINT_MIN = 0.2;
/** The swell that carries the rows sideways: its period, ms, and its reach at the head and the foot, px. */
const SWAY_MS = 6500;
const SWAY_HEAD = 1.5;
const SWAY_FOOT = 6;
/** The setting's `bold`: more rows, a wider column broken into more glints, a wider swell. */
export const MOONPATH_BOLD_ROWS = 34;
export const MOONPATH_BOLD_GLINTS_MAX = 7;
export const MOONPATH_BOLD_HALF_FOOT = 0.4;
const BOLD_SWAY_HEAD = 4;
const BOLD_SWAY_FOOT = 16;
/** How far the swell lags from one row to the next, radians: it runs down the column. */
const SWAY_LAG = 0.55;

/** The water's pace while there is sound (build 35; 1 however loud before): at no reading and at full. */
export const MOONPATH_PACE_MIN = 0.5;
export const MOONPATH_PACE_MAX = 2.5;
/** How soon the water follows the sound, and how soon it stops in silence, ms. */
export const MOONPATH_PACE_TAU_MS = 250;
const STOP_TAU_MS = 400;
/** The beat's lift dies away over this, and the extra glints follow it over that, ms. */
const LIFT_TAU_MS = 450;
export const MOONPATH_SWELL_TAU_MS = 250;

/** The widest print area the budget counts with, px. */
const WIDTH_MAX = 392;

type Area = { left: number; right: number; top: number; bottom: number };

/**
 * Stroke (px) and opacity at the column's head and foot. The nameplate's is
 * just under +2/255 and the 2 px line cap; the standard one leaves it room to
 * be 1.5 × as strong on every row (1.25 × the stroke, 1.22 × the opacity).
 */
export function moonpathLook(presence?: VisualizerPresence, bold?: boolean) {
  if (bold === true) {
    return presence === 'plate'
      ? { strokeHead: 1, strokeFoot: 2, head: 0.3, foot: 0.21 }
      : { strokeHead: 0.8, strokeFoot: 1.6, head: 0.34, foot: 0.24 };
  }
  return presence === 'plate'
    ? { strokeHead: 1, strokeFoot: 2, head: 0.5, foot: 0.36 }
    : { strokeHead: 0.8, strokeFoot: 1.6, head: 0.41, foot: 0.295 };
}

const between = (head: number, foot: number, down: number) => head + (foot - head) * down;

/** The rows of the column. */
export function moonpathRowCount(bold: boolean = false): number {
  return bold ? MOONPATH_BOLD_ROWS : MOONPATH_ROWS;
}

/** The column's half width `down` its length (0 head .. 1 foot) in a print area `width` wide. */
export function moonpathHalf(down: number, width: number, bold: boolean = false): number {
  const foot = (bold ? MOONPATH_BOLD_HALF_FOOT : MOONPATH_HALF_FOOT) * width;
  return between(Math.min(MOONPATH_HALF_HEAD, foot), foot, down ** 1.3);
}

/** How many glints the column is broken into `down` its length. */
export function moonpathCount(down: number, bold: boolean = false): number {
  const most = bold ? MOONPATH_BOLD_GLINTS_MAX : MOONPATH_GLINTS_MAX;
  return Math.min(most, 1 + Math.floor(most * down));
}

export interface MoonpathGlint {
  /** Its middle, from the row's, px. */
  at: number;
  /** Its longest, px. */
  length: number;
  shimmerMs: number;
  phase: number;
  /** Grown by the beat only. */
  extra: boolean;
}

export interface MoonpathRow {
  index: number;
  x: number;
  y: number;
  stroke: number;
  opacity: number;
  sway: number;
  swayPhase: number;
  glints: MoonpathGlint[];
}

/** The song's rows, from the head to the foot. */
export function moonpathRows(
  seed: number,
  area: Area,
  presence?: VisualizerPresence,
  bold: boolean = false,
): MoonpathRow[] {
  const { strokeHead, strokeFoot, head, foot } = moonpathLook(presence, bold);
  const rowCount = moonpathRowCount(bold);
  const width = area.right - area.left;
  const height = area.bottom - area.top;
  // Off the middle by the seed, with room for the column's foot on both sides.
  const x = area.left + (0.42 + 0.16 * scatter(seed, 0)) * width;
  const swell = 2 * Math.PI * scatter(seed, 1);
  // Numbers of its own for every row: its height, then four per glint.
  const numbers = 1 + 4 * ((bold ? MOONPATH_BOLD_GLINTS_MAX : MOONPATH_GLINTS_MAX) + 1);
  return Array.from({ length: rowCount }, (_, index) => {
    const own = 2 + index * numbers;
    const down = (index + 0.5 + ROW_JITTER * (2 * scatter(seed, own) - 1)) / rowCount;
    const half = moonpathHalf(down, width, bold);
    const count = moonpathCount(down, bold);
    const slot = (2 * half) / count;
    const glint = (i: number, extra: boolean): MoonpathGlint => {
      const from = own + 1 + 4 * i;
      const place = scatter(seed, from);
      return {
        at: extra
          ? (place < 0.5 ? -1 : 1) * (half + 0.35 * slot)
          : -half + slot * (i + 0.5 + GLINT_JITTER * (2 * place - 1)),
        length: (extra ? EXTRA_LENGTH : GLINT_LENGTH) * slot * (0.75 + 0.25 * scatter(seed, from + 1)),
        shimmerMs: between(MOONPATH_SHIMMER_MIN_MS, MOONPATH_SHIMMER_MAX_MS, scatter(seed, from + 2)),
        phase: 2 * Math.PI * scatter(seed, from + 3),
        extra,
      };
    };
    const glints = Array.from({ length: count }, (_glint, i) => glint(i, false));
    if (down >= EXTRA_FROM) glints.push(glint(count, true));
    return {
      index,
      x,
      // The rows stand a little closer toward the head, as far water does.
      y: area.top + (0.08 + 0.88 * down ** 1.2) * height,
      stroke: between(strokeHead, strokeFoot, down),
      opacity: between(head, foot, down),
      sway: bold ? between(BOLD_SWAY_HEAD, BOLD_SWAY_FOOT, down) : between(SWAY_HEAD, SWAY_FOOT, down),
      swayPhase: swell - SWAY_LAG * index,
      glints,
    };
  });
}

/** How long a glint is at `flowMs`, MOONPATH_GLINT_MIN..1 of its longest. */
export function moonpathShimmer(shimmerMs: number, phase: number, flowMs: number): number {
  'worklet';
  const turn = (2 * Math.PI * flowMs) / shimmerMs;
  return 0.6 + 0.28 * Math.sin(turn + phase) + 0.12 * Math.sin(turn / 0.37 + 2.4 * phase);
}

/**
 * A row's glints as pairs of points (start, end) once the water has moved for
 * `flowMs`, with the beat's `swell` (0..1). Both left out: the still picture of
 * reduced motion. The beat's glint has no points while there is no swell.
 */
export function moonpathPoints(row: MoonpathRow, flowMs?: number, swell?: number): { x: number; y: number }[] {
  'worklet';
  const given = flowMs ?? 0;
  const t = Number.isFinite(given) && given > 0 ? given : 0;
  const grown = clamp01(swell ?? 0);
  const x = row.x + row.sway * Math.sin((2 * Math.PI * t) / SWAY_MS + row.swayPhase);
  const points: { x: number; y: number }[] = [];
  for (let i = 0; i < row.glints.length; i += 1) {
    const glint = row.glints[i]!;
    const share = glint.extra ? grown : 1;
    if (share > 0) {
      const reach = (share * glint.length * moonpathShimmer(glint.shimmerMs, glint.phase, t)) / 2;
      points.push({ x: x + glint.at - reach, y: row.y }, { x: x + glint.at + reach, y: row.y });
    }
  }
  return points;
}

/** The numbers the water runs on (patternState.ts holds one shared value for each). */
export interface MoonpathValues {
  /** 0 still, MOONPATH_PACE_MIN..MOONPATH_PACE_MAX with sound. */
  pace: number;
  /** How long the water has moved, ms at a pace of 1. */
  flow: number;
  /** What the last beats gave, dying away, 0..1. */
  lift: number;
  /** How far the beat's glints are grown, 0..1: slowly after the lift. */
  swell: number;
  onsetSeenAtMs: number;
}

export interface MoonpathInput {
  energy: number;
  onsetAtMs: number;
  confidence: number;
  silence: number;
  gain: number;
}

/**
 * One frame. The water moves faster the louder the sound (build 35), so the
 * swell and the shimmer quicken with it, and comes to a stop in silence. A new
 * onset with sound lifts the beat's glints by the beat's confidence; an onset
 * seen in silence is let go.
 */
export function moonpathFrame(from: MoonpathValues, input: MoonpathInput, dtMs: number): MoonpathValues {
  'worklet';
  const sound = input.silence < 0.5;
  const fresh = Number.isFinite(input.onsetAtMs) && input.onsetAtMs > from.onsetSeenAtMs;
  const target = sound
    ? MOONPATH_PACE_MIN + (MOONPATH_PACE_MAX - MOONPATH_PACE_MIN) * bandTarget(input.energy, input.silence, input.gain)
    : 0;
  const pace = followTo(from.pace, target, dtMs, sound ? MOONPATH_PACE_TAU_MS : STOP_TAU_MS, 0, MOONPATH_PACE_MAX);
  const left = follow(from.lift, 0, dtMs, LIFT_TAU_MS);
  const beat = fresh && sound ? clamp01(input.confidence) : 0;
  const lift = beat > left ? beat : left;
  return {
    pace,
    flow: from.flow + frameDt(dtMs) * pace,
    lift,
    swell: follow(from.swell, lift, dtMs, MOONPATH_SWELL_TAU_MS),
    onsetSeenAtMs: fresh ? input.onsetAtMs : from.onsetSeenAtMs,
  };
}

/**
 * The worst case: every glint at its longest, the beat's too, each row at the
 * widest, thickest and brightest its jitter allows. The beat's glints are
 * counted here, not as a flash: they grow slowly and are no brighter.
 */
export function moonpathBudget(presence?: VisualizerPresence, bold: boolean = false): VisualizerBudget {
  const { strokeHead, strokeFoot, head, foot } = moonpathLook(presence, bold);
  const rows = moonpathRowCount(bold);
  let steadyInk = 0;
  for (let i = 0; i < rows; i += 1) {
    const highest = (i + 0.5 - ROW_JITTER) / rows;
    const lowest = (i + 0.5 + ROW_JITTER) / rows;
    const width = 2 * moonpathHalf(lowest, WIDTH_MAX, bold);
    const extra = lowest >= EXTRA_FROM ? (EXTRA_LENGTH * width) / moonpathCount(highest, bold) : 0;
    steadyInk +=
      (GLINT_LENGTH * width + extra) * between(strokeHead, strokeFoot, lowest) * between(head, foot, highest);
  }
  return { steadyInk, flashArea: 0, flashInk: 0 };
}
