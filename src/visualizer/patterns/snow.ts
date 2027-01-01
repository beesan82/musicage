// `snow` 雪 (design spec §9.1, back pattern; 2026-12-24). Sixteen soft flakes
// fall through the whole screen (build 35; the print area before) at sixteen
// depths: the nearer one is, the larger, softer, fainter and faster, and the
// wider the side wind carries it.
//
// The light: a flake keeps its one opacity from above the screen to below it,
// so the snow never twinkles. Loudness moves only the pace of the fall: it
// hangs in the air in a quiet passage and rushes with a loud one.
//
// Pure functions; SnowPattern.tsx moves two shared values with snowRate and
// places each flake with snowAt. A flake's place is a function of the seed and
// of how far the snow has fallen, so no flake has a state of its own.

import type { VisualizerBudget, VisualizerPresence } from '../discipline';
import { bandTarget, followTo } from '../follow';
import { scatter } from './rain';

export const SNOW_COUNT = 16;
/** A flake's radius, px, before the blur: the farthest and the nearest. */
export const SNOW_RADIUS_FAR = 3;
export const SNOW_RADIUS_NEAR = 24;
/** How fast a flake falls at a pace of 1, px/s: the farthest and the nearest. */
export const SNOW_SPEED_FAR = 9;
export const SNOW_SPEED_NEAR = 32;
/** How far the wind carries the nearest flake over one fall, px, at most. */
export const SNOW_WIND = 36;
/** The nearest flake's sway to either side, px, and the time of one sway at a pace of 1, ms. */
export const SNOW_SWAY = 10;
const SWAY_MS = 14_000;
/**
 * The setting's `bold`: more flakes, larger, falling faster and carried
 * farther. The light is the same, so each is fainter.
 */
export const SNOW_BOLD_COUNT = 24;
export const SNOW_BOLD_RADIUS_FAR = 4;
export const SNOW_BOLD_RADIUS_NEAR = 30;
export const SNOW_BOLD_SPEED_FAR = 12;
export const SNOW_BOLD_SPEED_NEAR = 48;
export const SNOW_BOLD_WIND = 64;
export const SNOW_BOLD_SWAY = 20;
/** The share of the nearest flake's wind and sway that the farthest gets. */
const FAR_SHARE = 0.35;

/** The pace of the fall while there is sound: at no energy and at full. */
export const SNOW_PACE_MIN = 0.4;
export const SNOW_PACE_MAX = 2.2;
/** How soon the pace follows the sound, and how soon it stops in silence, ms. */
export const SNOW_PACE_TAU_MS = 250;
const STOP_TAU_MS = 400;

/** The blur reaches this many sigmas past a flake's edge: beyond it there is nothing to see. */
const BLUR_REACH = 3;
/** Spreads neighbouring flakes' starts over the height (the golden ratio's fraction). */
const GOLDEN = 0.618034;

type Area = { left: number; right: number; top: number; bottom: number };

/** How many flakes fall. */
export function snowCount(bold?: boolean): number {
  'worklet';
  return bold === true ? SNOW_BOLD_COUNT : SNOW_COUNT;
}

// What the seed's numbers are for: one per flake for each, then as many
// more for every fall (where across the width each flake enters).
const START = 0;
const DEPTH = 1;
const PHASE = 2;
const WIND = 3;
const FALLS = 4;

/**
 * The farthest and the nearest flake's opacity. The snow keeps under +2/255 on
 * the nameplate too, so the nameplate's look sits just under that and the
 * standard one leaves it room to be 1.5 × as strong.
 */
export function snowLook(presence?: VisualizerPresence, bold?: boolean) {
  // Just under +2/255 already, on every stage.
  if (bold === true) return { far: 0.25, near: 0.062 };
  return presence === 'plate' ? { far: 0.52, near: 0.155 } : { far: 0.35, near: 0.1 };
}

/** A flake's radius at `depth`, 0 (far) .. 1 (near): most are small, a few are large. */
export function snowRadius(depth: number, bold?: boolean): number {
  if (bold === true) return SNOW_BOLD_RADIUS_FAR + (SNOW_BOLD_RADIUS_NEAR - SNOW_BOLD_RADIUS_FAR) * depth ** 2;
  return SNOW_RADIUS_FAR + (SNOW_RADIUS_NEAR - SNOW_RADIUS_FAR) * depth ** 2;
}

/** The blur's sigma, px: a larger share of the radius the nearer the flake. */
export function snowBlur(depth: number, bold?: boolean): number {
  return snowRadius(depth, bold) * (0.2 + 0.35 * depth);
}

/** A flake's opacity: the nearer (and larger), the fainter. */
export function snowOpacity(depth: number, presence?: VisualizerPresence, bold?: boolean): number {
  const { far, near } = snowLook(presence, bold);
  return far + (near - far) * depth;
}

export interface SnowFlake {
  index: number;
  seed: number;
  radius: number;
  blur: number;
  opacity: number;
  /** px/s at a pace of 1. */
  speed: number;
  /** How far above and below the screen it is out of sight, px. */
  margin: number;
  /** Where in its fall it starts, 0..1. */
  start: number;
  /** What the wind carries it over one fall, px, signed. */
  wind: number;
  sway: number;
  phase: number;
}

/** The song's flakes, the farthest first (the order they are drawn in). */
export function snowFlakes(seed: number, presence?: VisualizerPresence, bold: boolean = false): SnowFlake[] {
  const count = snowCount(bold);
  const slow = bold ? SNOW_BOLD_SPEED_FAR : SNOW_SPEED_FAR;
  const fast = bold ? SNOW_BOLD_SPEED_NEAR : SNOW_SPEED_NEAR;
  const of = (use: number, index: number) => scatter(seed, use * count + index);
  // One wind for the song, never still: half of the most at least, either way.
  const gust = 2 * of(WIND, 0) - 1;
  const wind = (bold ? SNOW_BOLD_WIND : SNOW_WIND) * (gust < 0 ? gust - 1 : gust + 1) / 2;
  return Array.from({ length: count }, (_, index) => {
    const depth = (index + of(DEPTH, index)) / count;
    const share = FAR_SHARE + (1 - FAR_SHARE) * depth;
    const radius = snowRadius(depth, bold);
    const blur = snowBlur(depth, bold);
    return {
      index,
      seed,
      radius,
      blur,
      opacity: snowOpacity(depth, presence, bold),
      speed: slow + (fast - slow) * depth,
      margin: radius + BLUR_REACH * blur,
      start: (index * GOLDEN + 0.3 * of(START, index)) % 1,
      wind: wind * share,
      sway: (bold ? SNOW_BOLD_SWAY : SNOW_SWAY) * share,
      phase: 2 * Math.PI * of(PHASE, index),
    };
  });
}

/**
 * Where a flake is once the snow has fallen for `fallMs` (left out: the still
 * picture of reduced motion). Past the foot it starts again from above, both
 * out of sight, at another place across the width.
 */
export function snowAt(flake: SnowFlake, area: Area, fallMs?: number, bold?: boolean): { x: number; y: number } {
  'worklet';
  const given = fallMs ?? 0;
  const t = Number.isFinite(given) && given > 0 ? given : 0;
  const span = area.bottom - area.top + 2 * flake.margin;
  const fallen = flake.start + (flake.speed * t) / 1000 / span;
  const falls = Math.floor(fallen);
  const along = fallen - falls;
  const across = scatter(flake.seed, (FALLS + falls) * snowCount(bold) + flake.index);
  return {
    x:
      area.left + across * (area.right - area.left) +
      flake.wind * (along - 0.5) +
      flake.sway * Math.sin((2 * Math.PI * t) / SWAY_MS + flake.phase),
    y: area.top - flake.margin + span * along,
  };
}

interface SnowInput {
  energy: number;
  silence: number;
  gain: number;
}

/** One frame of the fall's pace: after the energy, to a stop in silence. */
export function snowPace(current: number, input: SnowInput, dtMs: number): number {
  'worklet';
  const sound = input.silence < 0.5;
  const target = sound
    ? SNOW_PACE_MIN + (SNOW_PACE_MAX - SNOW_PACE_MIN) * bandTarget(input.energy, input.silence, input.gain)
    : 0;
  return followTo(current, target, dtMs, sound ? SNOW_PACE_TAU_MS : STOP_TAU_MS, 0, SNOW_PACE_MAX);
}

/**
 * The worst case: every flake whole inside the screen, each at the largest
 * radius and the highest opacity its share of the depths allows. The blur
 * spreads a flake's light without adding to it.
 */
export function snowBudget(presence?: VisualizerPresence, bold?: boolean): VisualizerBudget {
  const count = snowCount(bold);
  let steadyInk = 0;
  for (let i = 0; i < count; i += 1) {
    steadyInk += Math.PI * snowRadius((i + 1) / count, bold) ** 2 * snowOpacity(i / count, presence, bold);
  }
  return { steadyInk, flashArea: 0, flashInk: 0 };
}
