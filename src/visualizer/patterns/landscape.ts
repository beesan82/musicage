// `landscape` 音の景色 (design spec §9.1, back pattern; build 15b). The
// skeleton of §9.5 step 4: speed only. The ridges and the rocks come in a
// later step; this draws the ground (the horizon, the static rays from the
// vanishing point, and the contours that are born at the horizon and rush
// toward the viewer, spreading by perspective), so the device can show how
// fast and which way the land runs, and at what frame rate.
//
// The whole scene is a function of one number, `travel` (passes run so far;
// one pass = a contour going from the horizon to the foot), and `travel` is
// the integral of the speed. So as long as there is speed, everything moves:
// a still painting is not possible by construction (the approved version's
// point: "前へ進む速度感が主役").
//
// Speed (§9.1 "速度"): its base follows the energy (τ LANDSCAPE_SPEED_TAU_MS)
// between one pass in 3 s (the quietest song) and one in 0.7 s (a loud one);
// a kick adds a push (+60 %, gone in 400 ms); with sound it never drops under
// the slowest; in silence it slows to a stop over about 1.5 s and the land
// stays where it is.
//
// Pure worklets; LandscapePattern.tsx moves primitive shared values only.

import { BACK_OPACITY_MAX, PLATE_BACK_OPACITY_MAX } from '../discipline';
import type { VisualizerBudget, VisualizerPresence } from '../discipline';
import { bandTarget, clamp01, followTo, frameDt, kickAt } from '../follow';

/** Passes per second with sound at the least energy: a contour reaches the foot in 3 s. */
export const LANDSCAPE_SPEED_MIN = 1 / 3;
/** Passes per second at full energy: about 0.7 s. */
export const LANDSCAPE_SPEED_MAX = 1 / 0.7;
/** The speed follows its base with this time constant, ms. */
export const LANDSCAPE_SPEED_TAU_MS = 300;
/** In silence it slows with this one (2 % left after 1.5 s), ms. */
export const LANDSCAPE_STOP_TAU_MS = 375;
/**
 * Under this a slowing land has stopped (one pass in 33 s: no visible
 * motion). From the top speed the land falls under it in about 1.45 s, so it
 * stands still within the spec's 1.5 s.
 */
export const LANDSCAPE_STOP_SPEED = 0.03;
/** A kick's push on top of the speed (+60 %). */
export const LANDSCAPE_KICK_BOOST = 0.6;
/** The push decays with this time constant, ms (5 % left after 400 ms). */
export const LANDSCAPE_BOOST_TAU_MS = 133;
/** The horizon's height over the foot of the print area, as a share of its height. */
export const LANDSCAPE_HORIZON = 1 / 3;
/** Contours on the ground at once (evenly spaced in depth). */
export const LANDSCAPE_CONTOURS = 7;
/** Perspective: depth p (0 horizon … 1 foot) lies at p^this between them. */
export const LANDSCAPE_PERSPECTIVE = 2.2;
/** Rays from the vanishing point to the foot. */
export const LANDSCAPE_RAYS = 9;
/** The rays' spread at the foot, in print-area widths (the outer ones leave by the sides). */
export const LANDSCAPE_FAN = 1.6;
/** Opacities: a contour is born faint at the horizon and reaches the cap at the foot. */
export const LANDSCAPE_CONTOUR_OPACITY_MIN = 0.1;
export const LANDSCAPE_CONTOUR_OPACITY_MAX = BACK_OPACITY_MAX;
export const LANDSCAPE_RAY_OPACITY = 0.12;
export const LANDSCAPE_HORIZON_OPACITY = 0.15;
export const LANDSCAPE_STROKE = 1;

/** How the land is drawn at a presence: the lines' width and their opacities. */
export interface LandscapeLook {
  stroke: number;
  contourOpacityMin: number;
  contourOpacityMax: number;
  rayOpacity: number;
  horizonOpacity: number;
}

/**
 * `standard` is the land as on the synced stage. On the nameplate (`plate`,
 * design spec §9.6) every line is twice as thick, the contours reach the
 * nameplate's cap, and the rays and the horizon are darker in proportion.
 */
export function landscapeLook(presence: VisualizerPresence = 'standard'): LandscapeLook {
  return presence === 'plate'
    ? {
        stroke: 2,
        contourOpacityMin: 0.14,
        contourOpacityMax: PLATE_BACK_OPACITY_MAX,
        rayOpacity: 0.18,
        horizonOpacity: 0.25,
      }
    : {
        stroke: LANDSCAPE_STROKE,
        contourOpacityMin: LANDSCAPE_CONTOUR_OPACITY_MIN,
        contourOpacityMax: LANDSCAPE_CONTOUR_OPACITY_MAX,
        rayOpacity: LANDSCAPE_RAY_OPACITY,
        horizonOpacity: LANDSCAPE_HORIZON_OPACITY,
      };
}
/**
 * The ridges' sideways drift, for the step that draws them (§9.1: far 1 : mid
 * 2.5 : near 6), in print-area widths per pass. Every layer drifts the same
 * way (to the left).
 */
export const LANDSCAPE_RIDGE_RATIOS = [1, 2.5, 6] as const;
export const LANDSCAPE_RIDGE_SCROLL = 0.035;

export interface Area {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** The speed's base for an energy reading: LANDSCAPE_SPEED_MIN … MAX. */
export function landscapeBaseSpeed(energyReading: number): number {
  'worklet';
  return LANDSCAPE_SPEED_MIN + (LANDSCAPE_SPEED_MAX - LANDSCAPE_SPEED_MIN) * clamp01(energyReading);
}

export interface LandscapeFrame {
  speed: number;
  boost: number;
  travel: number;
  onsetSeenAtMs: number;
  lastKickAtMs: number;
  started: boolean;
  /** Silent, stopped, no push: the frame changed nothing. */
  settled: boolean;
}

/**
 * One frame of the land. With sound: the first frame (`started` false) puts
 * the speed straight on its base (the land does not start from a standstill
 * when the pattern comes on), and coming back from a stop puts it on the
 * slowest at once; then it follows its base, never under the slowest. In
 * silence it follows 0 and stops under LANDSCAPE_STOP_SPEED. A kick sets the
 * push; the push decays. `travel` grows by speed × (1 + push) × the frame's
 * time (capped, so a late frame never jumps the land).
 */
export function landscapeFrame(
  state: { speed: number; boost: number; travel: number; onsetSeenAtMs: number; lastKickAtMs: number; started: boolean },
  input: { energy: number; low: number; onsetAtMs: number; silence: number; gain: number },
  dtMs: number,
): LandscapeFrame {
  'worklet';
  const dt = frameDt(dtMs);
  const silent = input.silence >= 0.5;
  const travel0 = Number.isFinite(state.travel) ? state.travel : 0;
  let speed = Number.isFinite(state.speed) && state.speed > 0 ? state.speed : 0;
  let started = state.started;
  if (silent) {
    speed = followTo(speed, 0, dt, LANDSCAPE_STOP_TAU_MS, 0, LANDSCAPE_SPEED_MAX);
    if (speed < LANDSCAPE_STOP_SPEED) speed = 0;
  } else {
    const base = landscapeBaseSpeed(bandTarget(input.energy, input.silence, input.gain));
    if (!started) {
      speed = base;
      started = true;
    } else {
      if (speed < LANDSCAPE_SPEED_MIN) speed = LANDSCAPE_SPEED_MIN;
      speed = followTo(speed, base, dt, LANDSCAPE_SPEED_TAU_MS, LANDSCAPE_SPEED_MIN, LANDSCAPE_SPEED_MAX);
    }
  }
  const low = bandTarget(input.low, input.silence, input.gain);
  const kick = kickAt(state.onsetSeenAtMs, input.onsetAtMs, low, input.silence, state.lastKickAtMs);
  let boost = Number.isFinite(state.boost) && state.boost > 0 ? state.boost : 0;
  if (boost > LANDSCAPE_KICK_BOOST) boost = LANDSCAPE_KICK_BOOST;
  if (kick) boost = LANDSCAPE_KICK_BOOST;
  else if (dt > 0) {
    boost *= Math.exp(-dt / LANDSCAPE_BOOST_TAU_MS);
    if (boost < 1e-4) boost = 0;
  }
  const travel = travel0 + (speed * (1 + boost) * dt) / 1000;
  const onsetSeenAtMs =
    Number.isFinite(input.onsetAtMs) && input.onsetAtMs > state.onsetSeenAtMs ? input.onsetAtMs : state.onsetSeenAtMs;
  return {
    speed,
    boost,
    travel,
    onsetSeenAtMs,
    lastKickAtMs: kick ? input.onsetAtMs : state.lastKickAtMs,
    started,
    settled: silent && speed === 0 && boost === 0 && travel === travel0,
  };
}

/** The horizon's y in the print area. */
export function landscapeHorizonY(area: Area): number {
  'worklet';
  return area.bottom - (area.bottom - area.top) * LANDSCAPE_HORIZON;
}

/** Contour `n`'s depth at `travel`: 0 at the horizon … 1 at the foot (it is born again at 0). */
export function landscapeContourDepth(travel: number, n: number): number {
  'worklet';
  const t = (Number.isFinite(travel) ? travel : 0) + n / LANDSCAPE_CONTOURS;
  const f = t - Math.floor(t);
  return f < 0 ? 0 : f >= 1 ? 0 : f;
}

/** A depth's y on the ground (perspective: the spacing opens toward the viewer). */
export function landscapeDepthY(depth: number, area: Area): number {
  'worklet';
  const yH = landscapeHorizonY(area);
  return yH + (area.bottom - yH) * Math.pow(clamp01(depth), LANDSCAPE_PERSPECTIVE);
}

/**
 * A contour at `depth` as a rule `stroke` px thick: where it lies, how wide
 * (between the outer rays, kept in the area), how dark (opacityMin at the
 * horizon … opacityMax at the foot). The defaults are the standard look's.
 */
export function landscapeContour(
  depth: number,
  area: Area,
  stroke: number = LANDSCAPE_STROKE,
  opacityMin: number = LANDSCAPE_CONTOUR_OPACITY_MIN,
  opacityMax: number = LANDSCAPE_CONTOUR_OPACITY_MAX,
): { x: number; y: number; width: number; opacity: number } {
  'worklet';
  const d = clamp01(depth);
  const yH = landscapeHorizonY(area);
  const y = landscapeDepthY(d, area);
  const width = area.right - area.left;
  const t = area.bottom > yH ? (y - yH) / (area.bottom - yH) : 0;
  const half = Math.min(width / 2, ((t * LANDSCAPE_FAN) / 2) * width);
  const cx = (area.left + area.right) / 2;
  const opacity = opacityMin + (opacityMax - opacityMin) * d;
  // The rule's top stays inside the area at the foot.
  const top = y > area.bottom - stroke ? area.bottom - stroke : y;
  return { x: cx - half, y: top, width: half * 2, opacity };
}

/** The static rays, as `lines` points (pairs), cut where they leave the area by its sides. */
export function landscapeRays(area: Area): { x: number; y: number }[] {
  const yH = landscapeHorizonY(area);
  const cx = (area.left + area.right) / 2;
  const width = area.right - area.left;
  const points: { x: number; y: number }[] = [];
  for (let k = 0; k < LANDSCAPE_RAYS; k += 1) {
    const u = LANDSCAPE_RAYS <= 1 ? 0 : k / (LANDSCAPE_RAYS - 1) - 0.5;
    const bx = cx + u * LANDSCAPE_FAN * width;
    let ex = bx;
    let ey = area.bottom;
    if (bx < area.left || bx > area.right) {
      const edge = bx < area.left ? area.left : area.right;
      const s = (edge - cx) / (bx - cx);
      ex = edge;
      ey = yH + s * (area.bottom - yH);
    }
    points.push({ x: cx, y: yH }, { x: ex, y: ey });
  }
  return points;
}

/** How far ridge layer `layer` (0 far, 1 mid, 2 near) has drifted at `travel`, px (to the left: negative). */
export function landscapeRidgeOffset(travel: number, layer: number, areaWidth: number): number {
  'worklet';
  const ratio = LANDSCAPE_RIDGE_RATIOS[layer] ?? 1;
  return -(Number.isFinite(travel) ? travel : 0) * LANDSCAPE_RIDGE_SCROLL * ratio * areaWidth;
}

/**
 * The worst case (discipline.ts) on a print area up to `width` × `height`:
 * the horizon, every ray at its full length, every contour at full width
 * and the cap's opacity. No flash (a kick pushes the land, it lights nothing).
 */
export function landscapeBudget(
  width: number = 430,
  height: number = 932,
  presence: VisualizerPresence = 'standard',
): VisualizerBudget {
  const look = landscapeLook(presence);
  const horizon = width * look.stroke * look.horizonOpacity;
  const ray = Math.hypot((LANDSCAPE_FAN * width) / 2, height * LANDSCAPE_HORIZON);
  const rays = LANDSCAPE_RAYS * ray * look.stroke * look.rayOpacity;
  const contours = LANDSCAPE_CONTOURS * width * look.stroke * look.contourOpacityMax;
  return { steadyInk: horizon + rays + contours, flashArea: 0, flashInk: 0 };
}
