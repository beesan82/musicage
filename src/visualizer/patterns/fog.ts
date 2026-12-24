// `fog` 霧 (design spec §9.1, back pattern; 2026-12-24). Four bands of fog
// drift sideways through the upper half of the print area, each at its own
// height and speed, in front of a moon's blurred light. The lower half stays
// all but black.
//
// The light: the moon has one place and one opacity, and nothing here answers
// a beat. Loudness only thickens the bands a little, over seconds.
//
// Pure functions; FogPattern.tsx moves three shared values with fogPace and
// fogDensity and places each bank with fogAt. A bank's place is a function of
// the seed and of how long the fog has drifted.

import type { VisualizerBudget, VisualizerPresence } from '../discipline';
import { bandTarget, followTo } from '../follow';
import { scatter } from './rain';

export const FOG_LAYERS = 4;
/** Banks in a band, evenly spaced along its way. */
export const FOG_BANKS = 2;
/**
 * A bank's half width, in widths of the print area. A band's way is the area
 * and one half width on either side, so a bank turns round out of sight; its
 * two banks are then 1.2 widths apart, and the area never shows more than one
 * bank's worth of a band (fogBudget counts on it).
 */
export const FOG_REACH = 0.7;
/** A band's half height, px: the farthest (highest) and the nearest (lowest). */
export const FOG_HEIGHT_FAR = 12;
export const FOG_HEIGHT_NEAR = 22;
/** How fast a band drifts, px/s: the farthest and the nearest. */
export const FOG_SPEED_FAR = 5;
export const FOG_SPEED_NEAR = 14;

// Shares of the print area's height. Whatever its height, the lowest band ends
// above the middle: TOP + 3 × STEP + JITTER + HEIGHT_MAX < 0.5, and so does the moon.
const LAYER_TOP = 0.12;
const LAYER_STEP = 0.1;
const LAYER_JITTER = 0.015;
const LAYER_HEIGHT_MAX = 0.06;
const MOON_Y = 0.24;
const MOON_RADIUS_MAX = 0.26;
export const FOG_MOON_RADIUS = 72;

/** The bands' density while the song is quiet, against 1 at its loudest. */
export const FOG_DENSITY_MIN = 0.8;
/** How slowly the density follows the energy, ms: seconds, not beats. */
const DENSITY_TAU_MS = 2000;
/** How soon the drift sets in with sound, and how soon it stops in silence, ms. */
const START_TAU_MS = 1500;
const STOP_TAU_MS = 400;

/** The widest print area the budget counts with, px. */
const WIDTH_MAX = 392;

// Each soft edge as the alpha of white from the centre out; the renderer tints
// it with the ink. The budget reads the same stops.
interface Stop { position: number; alpha: number }
const BANK_STOPS: readonly Stop[] = [
  { position: 0, alpha: 1 },
  { position: 0.35, alpha: 0.62 },
  { position: 0.7, alpha: 0.2 },
  { position: 1, alpha: 0 },
];
const MOON_STOPS: readonly Stop[] = [
  { position: 0, alpha: 1 },
  { position: 0.16, alpha: 0.55 },
  { position: 0.45, alpha: 0.14 },
  { position: 1, alpha: 0 },
];
const gradientOf = (stops: readonly Stop[]) => ({
  colors: stops.map(({ alpha }) => `rgba(255, 255, 255, ${alpha})`),
  positions: stops.map(({ position }) => position),
});
export const FOG_BANK_GRADIENT = gradientOf(BANK_STOPS);
export const FOG_MOON_GRADIENT = gradientOf(MOON_STOPS);

type Area = { left: number; right: number; top: number; bottom: number };

export function fogLook(presence?: VisualizerPresence) {
  return presence === 'plate' ? { far: 0.2, near: 0.17, moon: 0.48 } : { far: 0.12, near: 0.1, moon: 0.34 };
}

/** A value `index` bands down, from the farthest's to the nearest's. */
const across = (far: number, near: number, index: number) => far + ((near - far) * index) / (FOG_LAYERS - 1);

export interface FogBank {
  /** Its centre's height, px. */
  y: number;
  radiusX: number;
  radiusY: number;
  /** Where on its way it starts, 0..1. */
  start: number;
  /** The length of its way, px. */
  span: number;
  /** px/s, signed. */
  speed: number;
}

export interface FogLayer {
  index: number;
  /** At a density of 1. */
  opacity: number;
  banks: FogBank[];
}

/** The song's bands, the farthest first (the order they are drawn in). */
export function fogLayers(seed: number, area: Area, presence?: VisualizerPresence): FogLayer[] {
  const { far, near } = fogLook(presence);
  const width = area.right - area.left;
  const height = area.bottom - area.top;
  const radiusX = FOG_REACH * width;
  // One wind for the song.
  const wind = scatter(seed, 0) < 0.5 ? -1 : 1;
  return Array.from({ length: FOG_LAYERS }, (_, index) => {
    const start = scatter(seed, 2 + index);
    const radiusY = Math.min(across(FOG_HEIGHT_FAR, FOG_HEIGHT_NEAR, index), LAYER_HEIGHT_MAX * height);
    return {
      index,
      opacity: across(far, near, index),
      banks: Array.from({ length: FOG_BANKS }, (_bank, i) => {
        const own = 2 + FOG_LAYERS + 2 * (index * FOG_BANKS + i);
        const jitter = LAYER_JITTER * (2 * scatter(seed, own) - 1);
        return {
          y: area.top + (LAYER_TOP + LAYER_STEP * index + jitter) * height,
          radiusX,
          radiusY: radiusY * (0.75 + 0.25 * scatter(seed, own + 1)),
          start: (start + i / FOG_BANKS) % 1,
          span: width + 2 * radiusX,
          speed: wind * across(FOG_SPEED_FAR, FOG_SPEED_NEAR, index),
        };
      }),
    };
  });
}

/** The moon: behind the bands, at one place for the song. */
export function fogMoon(seed: number, area: Area): { x: number; y: number; radius: number } {
  const height = area.bottom - area.top;
  return {
    x: area.left + (0.3 + 0.4 * scatter(seed, 1)) * (area.right - area.left),
    y: area.top + MOON_Y * height,
    radius: Math.min(FOG_MOON_RADIUS, MOON_RADIUS_MAX * height),
  };
}

/**
 * The x of a bank's centre once the fog has drifted for `driftMs` (left out:
 * the still picture of reduced motion).
 */
export function fogAt(bank: FogBank, left: number, driftMs?: number): number {
  'worklet';
  const given = driftMs ?? 0;
  const t = Number.isFinite(given) && given > 0 ? given : 0;
  const along = bank.start + (bank.speed * t) / 1000 / bank.span;
  return left - bank.radiusX + bank.span * (along - Math.floor(along));
}

/** One frame of the drift's pace: 1 while there is sound, however loud; to a stop in silence. */
export function fogPace(current: number, silence: number, dtMs: number): number {
  'worklet';
  const sound = silence < 0.5;
  return followTo(current, sound ? 1 : 0, dtMs, sound ? START_TAU_MS : STOP_TAU_MS, 0, 1);
}

interface FogInput {
  energy: number;
  silence: number;
  gain: number;
}

/** One frame of the bands' density, FOG_DENSITY_MIN..1: slowly after the energy. */
export function fogDensity(current: number, input: FogInput, dtMs: number): number {
  'worklet';
  const target = FOG_DENSITY_MIN + (1 - FOG_DENSITY_MIN) * bandTarget(input.energy, input.silence, input.gain);
  return followTo(current, target, dtMs, DENSITY_TAU_MS, FOG_DENSITY_MIN, 1);
}

/** The mean alpha over a disc whose alpha runs linearly from stop to stop. */
function meanAlpha(stops: readonly Stop[]): number {
  let mean = 0;
  for (let i = 1; i < stops.length; i += 1) {
    const a = stops[i - 1]!;
    const b = stops[i]!;
    mean +=
      ((b.position - a.position) / 3) *
      (a.alpha * (2 * a.position + b.position) + b.alpha * (a.position + 2 * b.position));
  }
  return mean;
}

/**
 * The worst case: the whole moon, and of every band one whole bank at full
 * height and density (FOG_REACH: the area never shows more).
 */
export function fogBudget(presence?: VisualizerPresence): VisualizerBudget {
  const { far, near, moon } = fogLook(presence);
  let steadyInk = Math.PI * FOG_MOON_RADIUS ** 2 * meanAlpha(MOON_STOPS) * moon;
  for (let i = 0; i < FOG_LAYERS; i += 1) {
    const area = Math.PI * FOG_REACH * WIDTH_MAX * across(FOG_HEIGHT_FAR, FOG_HEIGHT_NEAR, i);
    steadyInk += area * meanAlpha(BANK_STOPS) * across(far, near, i);
  }
  return { steadyInk, flashArea: 0, flashInk: 0 };
}
