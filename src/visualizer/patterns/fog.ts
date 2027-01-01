// `fog` 霧 (design spec §9.1, back pattern; 2026-12-24). Four bands of fog
// drift sideways through the upper half of the print area and from one side of
// the screen to the other (build 35; the print area's width before), each at
// its own height and speed, in front of a moon's blurred light. The lower half
// stays all but black.
//
// The light: the moon has one place and one opacity. Loudness drives the
// drift, and thins the bands in a quiet passage: they are never denser than
// their full opacity, and the density follows slower than a beat.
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
 * A bank's half width, in widths of the field (fogField). A band's way is the
 * field and one half width on either side, so a bank turns round out of sight;
 * its two banks are then 1.2 widths apart, and the field never shows more than
 * one bank's worth of a band (fogBudget counts on it).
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

/**
 * How many bands, how thick, how fast and from where: the picture as it is,
 * and the setting's `bold`, whose thicker bands overlap and reach down to
 * about seven tenths of the area (TOP + 5 × STEP + JITTER + HEIGHT_MAX = 0.7).
 */
export interface FogShape {
  layers: number;
  heightFar: number;
  heightNear: number;
  heightMax: number;
  speedFar: number;
  speedNear: number;
  layerTop: number;
  moonRadius: number;
}
const SHAPE: FogShape = {
  layers: FOG_LAYERS,
  heightFar: FOG_HEIGHT_FAR,
  heightNear: FOG_HEIGHT_NEAR,
  heightMax: LAYER_HEIGHT_MAX,
  speedFar: FOG_SPEED_FAR,
  speedNear: FOG_SPEED_NEAR,
  layerTop: LAYER_TOP,
  moonRadius: FOG_MOON_RADIUS,
};
const BOLD_SHAPE: FogShape = {
  layers: 6,
  heightFar: 18,
  heightNear: 40,
  heightMax: 0.085,
  speedFar: 9,
  speedNear: 24,
  layerTop: 0.1,
  moonRadius: 88,
};

export function fogShape(bold: boolean = false): FogShape {
  return bold ? BOLD_SHAPE : SHAPE;
}

/** The bands' density while the song is quiet, against 1 at its loudest. */
export const FOG_DENSITY_MIN = 0.6;
/** The density of the still picture of reduced motion. */
export const FOG_DENSITY_STILL = 0.8;
/** How slowly the density follows the energy, ms: a phrase, not a beat. */
export const FOG_DENSITY_TAU_MS = 600;
/** The drift's pace while there is sound (build 35; 1 however loud before): at no reading and at full. */
export const FOG_PACE_MIN = 0.5;
export const FOG_PACE_MAX = 3;
/** How soon the drift follows the sound, and how soon it stops in silence, ms. */
export const FOG_PACE_TAU_MS = 250;
const STOP_TAU_MS = 400;

/** The widest field the budget counts with, px: the widest iPhone's screen. */
const WIDTH_MAX = 440;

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

/** Where the fog drifts: the whole width of the screen, at the print area's heights. */
export function fogField(area: Area, screenWidth: number): Area {
  return { left: 0, right: screenWidth, top: area.top, bottom: area.bottom };
}

export function fogLook(presence?: VisualizerPresence, bold?: boolean) {
  // Six thick bands share the light four thin ones had: each is thinner air,
  // and a little thinner again since they cross the whole screen (build 35).
  if (bold === true) {
    return presence === 'plate' ? { far: 0.111, near: 0.088, moon: 0.4 } : { far: 0.0515, near: 0.0425, moon: 0.24 };
  }
  return presence === 'plate' ? { far: 0.2, near: 0.17, moon: 0.48 } : { far: 0.12, near: 0.1, moon: 0.34 };
}

/** A value `index` bands down of `layers`, from the farthest's to the nearest's. */
const across = (far: number, near: number, index: number, layers: number) =>
  far + ((near - far) * index) / (layers - 1);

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
export function fogLayers(seed: number, area: Area, presence?: VisualizerPresence, bold?: boolean): FogLayer[] {
  const { far, near } = fogLook(presence, bold);
  const { layers, heightFar, heightNear, heightMax, speedFar, speedNear, layerTop } = fogShape(bold);
  const width = area.right - area.left;
  const height = area.bottom - area.top;
  const radiusX = FOG_REACH * width;
  // One wind for the song.
  const wind = scatter(seed, 0) < 0.5 ? -1 : 1;
  return Array.from({ length: layers }, (_, index) => {
    const start = scatter(seed, 2 + index);
    const radiusY = Math.min(across(heightFar, heightNear, index, layers), heightMax * height);
    return {
      index,
      opacity: across(far, near, index, layers),
      banks: Array.from({ length: FOG_BANKS }, (_bank, i) => {
        const own = 2 + layers + 2 * (index * FOG_BANKS + i);
        const jitter = LAYER_JITTER * (2 * scatter(seed, own) - 1);
        return {
          y: area.top + (layerTop + LAYER_STEP * index + jitter) * height,
          radiusX,
          radiusY: radiusY * (0.75 + 0.25 * scatter(seed, own + 1)),
          start: (start + i / FOG_BANKS) % 1,
          span: width + 2 * radiusX,
          speed: wind * across(speedFar, speedNear, index, layers),
        };
      }),
    };
  });
}

/** The moon: behind the bands, at one place for the song. */
export function fogMoon(seed: number, area: Area, bold?: boolean): { x: number; y: number; radius: number } {
  const height = area.bottom - area.top;
  return {
    x: area.left + (0.3 + 0.4 * scatter(seed, 1)) * (area.right - area.left),
    y: area.top + MOON_Y * height,
    radius: Math.min(fogShape(bold).moonRadius, MOON_RADIUS_MAX * height),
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

interface FogInput {
  energy: number;
  silence: number;
  gain: number;
}

/** One frame of the drift's pace: faster the louder the sound, to a stop in silence. */
export function fogPace(current: number, input: FogInput, dtMs: number): number {
  'worklet';
  const sound = input.silence < 0.5;
  const target = sound
    ? FOG_PACE_MIN + (FOG_PACE_MAX - FOG_PACE_MIN) * bandTarget(input.energy, input.silence, input.gain)
    : 0;
  return followTo(current, target, dtMs, sound ? FOG_PACE_TAU_MS : STOP_TAU_MS, 0, FOG_PACE_MAX);
}

/** One frame of the bands' density, FOG_DENSITY_MIN..1: slowly after the energy. */
export function fogDensity(current: number, input: FogInput, dtMs: number): number {
  'worklet';
  const target = FOG_DENSITY_MIN + (1 - FOG_DENSITY_MIN) * bandTarget(input.energy, input.silence, input.gain);
  return followTo(current, target, dtMs, FOG_DENSITY_TAU_MS, FOG_DENSITY_MIN, 1);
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
 * height and density (FOG_REACH: the field never shows more).
 */
export function fogBudget(presence?: VisualizerPresence, bold?: boolean): VisualizerBudget {
  const { far, near, moon } = fogLook(presence, bold);
  const { layers, heightFar, heightNear, moonRadius } = fogShape(bold);
  let steadyInk = Math.PI * moonRadius ** 2 * meanAlpha(MOON_STOPS) * moon;
  for (let i = 0; i < layers; i += 1) {
    const area = Math.PI * FOG_REACH * WIDTH_MAX * across(heightFar, heightNear, i, layers);
    steadyInk += area * meanAlpha(BANK_STOPS) * across(far, near, i, layers);
  }
  return { steadyInk, flashArea: 0, flashInk: 0 };
}
