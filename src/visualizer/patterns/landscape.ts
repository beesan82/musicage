// `landscape` 音の景色 (design spec §9.1, back pattern; build 15b). The
// skeleton of §9.5 step 4 was speed only: the ground (the horizon, the static
// rays from the vanishing point, and the contours that are born at the
// horizon and rush toward the viewer, spreading by perspective). Step 6 adds
// what stands on it: three layers of ridges over the horizon, drifting
// sideways by parallax (far 1 : mid 2.5 : near 6), and rocks that are born
// small near the middle of the horizon, grow as they come and leave by the
// sides. Nothing is filled: a ridge behind a nearer one is hidden by
// geometry (its segments are left out), so the texture and the lamp stay
// visible through the land.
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
import { bandTarget, clamp01, followTo, frameDt, KICK_REFRACTORY_MS, kickAt } from '../follow';
import { REACH_MAX, reachOf } from '../link';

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
/** Ridge layers over the horizon: 0 far, 1 mid, 2 near. */
export const LANDSCAPE_RIDGE_LAYERS = 3;
/** Segments a ridge is drawn in across the print area. */
export const LANDSCAPE_RIDGE_SAMPLES = 40;
/** A layer's greatest height over the horizon, as a share of the print area's height (far mountains, near hills). */
export const LANDSCAPE_RIDGE_HEIGHTS = [0.11, 0.08, 0.05] as const;
/** A layer's wavelength (one cell of its profile), in print-area widths. */
export const LANDSCAPE_RIDGE_WAVELENGTHS = [0.9, 0.6, 0.4] as const;
/** A ridge never sinks under this share of its layer's height, so the layers overlap rather than vanish. */
export const LANDSCAPE_RIDGE_FLOOR = 0.25;
/** Opacities far → near (§9.1 "奥ほど薄く": 0.15 … 0.45). */
export const LANDSCAPE_RIDGE_OPACITIES = [0.15, 0.3, BACK_OPACITY_MAX] as const;
/** The nameplate's (§9.6): darker in proportion, the near one at its back cap. */
export const LANDSCAPE_PLATE_RIDGE_OPACITIES = [0.2, 0.4, PLATE_BACK_OPACITY_MAX] as const;
/** Rocks on the ground at once at most (one slot each, evenly spaced in depth). */
export const LANDSCAPE_ROCK_SLOTS = 3;
/** The share of a slot's passes that bear a rock (the rest are empty ground, so the rocks do not come in step). */
export const LANDSCAPE_ROCK_SHARE = 0.65;
/** A rock's size at the horizon and at the foot, px. */
export const LANDSCAPE_ROCK_SIZE_MIN = 4;
export const LANDSCAPE_ROCK_SIZE_MAX = 40;
/**
 * Where a rock runs, in print-area widths from the centre: it is born within
 * NEAR (+ SPREAD × its own lateral share) and heads for FAR (+ FAR_SPREAD ×
 * the same share) at the foot. FAR is past the side of the area by more than
 * half the largest rock, so every rock has left by the side before it would
 * reach the foot: none vanishes in view.
 */
export const LANDSCAPE_ROCK_NEAR = 0.03;
export const LANDSCAPE_ROCK_NEAR_SPREAD = 0.05;
export const LANDSCAPE_ROCK_FAR = 0.58;
export const LANDSCAPE_ROCK_FAR_SPREAD = 0.3;
/** A rock's height over its width (the outlines are drawn in a unit box). */
export const LANDSCAPE_ROCK_ASPECT = 0.75;
/**
 * The rocks' outlines: open, angular, never filled. Each is x, y pairs in a
 * unit box (x −0.5 … 0.5, y 0 at the ground … 1 at the top): it starts and
 * ends on the ground at the box's two corners and touches the top once.
 */
export const LANDSCAPE_ROCK_SHAPES: readonly (readonly number[])[] = [
  [-0.5, 0, -0.32, 0.55, -0.05, 1, 0.28, 0.7, 0.5, 0],
  [-0.5, 0, -0.38, 0.4, -0.1, 0.62, 0.12, 1, 0.4, 0.5, 0.5, 0],
  [-0.5, 0, -0.2, 0.8, 0.1, 0.66, 0.3, 1, 0.5, 0],
];

/**
 * The setting's `bold`: ridges 1.7 × as high, more contours on the ground, and
 * more and larger rocks, which head farther out so that they still leave by
 * the side (LANDSCAPE_ROCK_FAR's rule).
 */
export const LANDSCAPE_BOLD_CONTOURS = 10;
export const LANDSCAPE_BOLD_RIDGE_HEIGHTS = [0.19, 0.14, 0.085] as const;
export const LANDSCAPE_BOLD_ROCK_SLOTS = 5;
export const LANDSCAPE_BOLD_ROCK_SIZE_MAX = 72;
export const LANDSCAPE_BOLD_ROCK_FAR = 0.63;

/** The contours on the ground at once. */
export function landscapeContours(bold?: boolean): number {
  'worklet';
  return bold === true ? LANDSCAPE_BOLD_CONTOURS : LANDSCAPE_CONTOURS;
}

/** The rocks on the ground at once at most. */
export function landscapeRockSlots(bold?: boolean): number {
  'worklet';
  return bold === true ? LANDSCAPE_BOLD_ROCK_SLOTS : LANDSCAPE_ROCK_SLOTS;
}

/** How the land is drawn at a presence: the lines' width and their opacities. */
export interface LandscapeLook {
  stroke: number;
  contourOpacityMin: number;
  contourOpacityMax: number;
  rayOpacity: number;
  horizonOpacity: number;
  /** The ridges', far → near. The rocks take the contours' (by their depth). */
  ridgeOpacities: readonly number[];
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
        ridgeOpacities: LANDSCAPE_PLATE_RIDGE_OPACITIES,
      }
    : {
        stroke: LANDSCAPE_STROKE,
        contourOpacityMin: LANDSCAPE_CONTOUR_OPACITY_MIN,
        contourOpacityMax: LANDSCAPE_CONTOUR_OPACITY_MAX,
        rayOpacity: LANDSCAPE_RAY_OPACITY,
        horizonOpacity: LANDSCAPE_HORIZON_OPACITY,
        ridgeOpacities: LANDSCAPE_RIDGE_OPACITIES,
      };
}
/**
 * The ridges' sideways drift (§9.1: far 1 : mid 2.5 : near 6), in print-area
 * widths per pass. Every layer drifts the same way (to the left).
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
  input: {
    energy: number;
    low: number;
    onsetAtMs: number;
    silence: number;
    gain: number;
    /** A surge's reach (link.ts, 1 … REACH_MAX): widens a kick's push (build 15d-3). */
    reach?: number;
    /** A kime landing due this frame, on the stage clock (0 = none): one push, as a kick (build 15d-3). */
    kimeAtMs?: number;
  },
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
  const beatKick = kickAt(state.onsetSeenAtMs, input.onsetAtMs, low, input.silence, state.lastKickAtMs);
  const kimeAt = input.kimeAtMs ?? 0;
  const kime =
    !beatKick &&
    kimeAt > 0 &&
    !silent &&
    (state.lastKickAtMs <= 0 || Math.abs(kimeAt - state.lastKickAtMs) >= KICK_REFRACTORY_MS);
  const kick = beatKick || kime;
  const push = LANDSCAPE_KICK_BOOST * reachOf(input.reach);
  let boost = Number.isFinite(state.boost) && state.boost > 0 ? state.boost : 0;
  if (boost > LANDSCAPE_KICK_BOOST * REACH_MAX) boost = LANDSCAPE_KICK_BOOST * REACH_MAX;
  if (kick) boost = push;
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
    lastKickAtMs: beatKick ? input.onsetAtMs : kime ? kimeAt : state.lastKickAtMs,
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
export function landscapeContourDepth(travel: number, n: number, bold?: boolean): number {
  'worklet';
  const t = (Number.isFinite(travel) ? travel : 0) + n / landscapeContours(bold);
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
 * horizon … opacityMax at the foot). The defaults are the standard look's,
 * filled in the body: a worklet's parameter defaults cannot see its constants
 * on the UI runtime (bandMeter.ts explains).
 */
export function landscapeContour(
  depth: number,
  area: Area,
  strokeArg?: number,
  opacityMinArg?: number,
  opacityMaxArg?: number,
): { x: number; y: number; width: number; opacity: number } {
  'worklet';
  const stroke = strokeArg ?? LANDSCAPE_STROKE;
  const opacityMin = opacityMinArg ?? LANDSCAPE_CONTOUR_OPACITY_MIN;
  const opacityMax = opacityMaxArg ?? LANDSCAPE_CONTOUR_OPACITY_MAX;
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

/** A deterministic 0..1 from two integers (the meter's sine hash): no randomness, no clock. */
export function landscapeHash(a: number, b: number): number {
  'worklet';
  const x = Math.sin(a * 12.9898 + b * 78.233 + 1.2345) * 43758.5453;
  return x - Math.floor(x);
}

/**
 * A ridge layer's profile at `at` (in cells of its wavelength):
 * LANDSCAPE_RIDGE_FLOOR … 1 of the layer's height, a value noise (a hash at
 * each cell's edge, eased between), so the same place is always the same hill.
 */
export function landscapeRidgeProfile(layer: number, at: number): number {
  'worklet';
  const x = Number.isFinite(at) ? at : 0;
  const cell = Math.floor(x);
  const t = x - cell;
  const eased = t * t * (3 - 2 * t);
  const a = landscapeHash(cell, layer * 7 + 3);
  const b = landscapeHash(cell + 1, layer * 7 + 3);
  return LANDSCAPE_RIDGE_FLOOR + (1 - LANDSCAPE_RIDGE_FLOOR) * (a + (b - a) * eased);
}

/** Ridge `layer`'s y at screen `x` when the land has run `travel`: over the horizon by its profile. */
export function landscapeRidgeY(layer: number, x: number, travel: number, area: Area, bold?: boolean): number {
  'worklet';
  const heights = bold === true ? LANDSCAPE_BOLD_RIDGE_HEIGHTS : LANDSCAPE_RIDGE_HEIGHTS;
  const width = area.right - area.left;
  const yH = landscapeHorizonY(area);
  const wavelength = (LANDSCAPE_RIDGE_WAVELENGTHS[layer] ?? 1) * width;
  if (!(wavelength > 0)) return yH;
  const at = (x - area.left - landscapeRidgeOffset(travel, layer, width)) / wavelength;
  const rise = (area.bottom - area.top) * (heights[layer] ?? 0) * landscapeRidgeProfile(layer, at);
  return yH - rise;
}

/**
 * Ridge `layer` as `lines` points (pairs): LANDSCAPE_RIDGE_SAMPLES segments
 * across the area, less those hidden behind a nearer ridge. A segment is
 * drawn only when both its ends stand over every nearer layer's outline, so
 * the far mountains go behind the near hills without anything being filled.
 */
export function landscapeRidgePoints(
  layer: number,
  travel: number,
  area: Area,
  bold?: boolean,
): { x: number; y: number }[] {
  'worklet';
  const points: { x: number; y: number }[] = [];
  const width = area.right - area.left;
  let px = 0;
  let py = 0;
  let pSeen = false;
  for (let s = 0; s <= LANDSCAPE_RIDGE_SAMPLES; s += 1) {
    const x = area.left + (width * s) / LANDSCAPE_RIDGE_SAMPLES;
    const y = landscapeRidgeY(layer, x, travel, area, bold);
    let seen = true;
    for (let near = layer + 1; near < LANDSCAPE_RIDGE_LAYERS; near += 1) {
      if (!(y < landscapeRidgeY(near, x, travel, area, bold))) {
        seen = false;
        break;
      }
    }
    if (s > 0 && seen && pSeen) points.push({ x: px, y: py }, { x, y });
    px = x;
    py = y;
    pSeen = seen;
  }
  return points;
}

export interface LandscapeRock {
  /** This pass of the slot bears a rock and it is (at least partly) inside the area's sides. */
  shown: boolean;
  /** 0 at the horizon … 1 at the foot. */
  depth: number;
  /** The middle of its base on the ground. */
  x: number;
  y: number;
  /** Its width, px. */
  size: number;
  /** Which outline (LANDSCAPE_ROCK_SHAPES). */
  shape: number;
}

/**
 * The rock of slot `slot` at `travel`. A slot's depth runs with the ground
 * (one pass from the horizon to the foot, the slots a third of a pass apart),
 * so the rocks come as often as the land is fast. Each pass is its own rock:
 * whether there is one at all, which side it passes, how wide and which
 * outline are hashed from the pass and the slot. It is born small near the
 * middle of the horizon, grows and moves outward by the ground's perspective,
 * and is gone once it is past the side of the area.
 */
export function landscapeRock(slot: number, travel: number, area: Area, bold?: boolean): LandscapeRock {
  'worklet';
  const slots = landscapeRockSlots(bold);
  const largest = bold === true ? LANDSCAPE_BOLD_ROCK_SIZE_MAX : LANDSCAPE_ROCK_SIZE_MAX;
  const farthest = bold === true ? LANDSCAPE_BOLD_ROCK_FAR : LANDSCAPE_ROCK_FAR;
  const run = (Number.isFinite(travel) ? travel : 0) + slot / slots;
  const pass = Math.floor(run);
  const depth = run - pass;
  const key = pass * slots + slot;
  const width = area.right - area.left;
  const cx = (area.left + area.right) / 2;
  const t = Math.pow(clamp01(depth), LANDSCAPE_PERSPECTIVE);
  const lateral = landscapeHash(key, 23);
  const side = landscapeHash(key, 31) < 0.5 ? -1 : 1;
  const near = LANDSCAPE_ROCK_NEAR + LANDSCAPE_ROCK_NEAR_SPREAD * lateral;
  const far = farthest + LANDSCAPE_ROCK_FAR_SPREAD * lateral;
  const size = LANDSCAPE_ROCK_SIZE_MIN + (largest - LANDSCAPE_ROCK_SIZE_MIN) * t;
  const x = cx + side * (near + (far - near) * t) * width;
  const y = landscapeDepthY(depth, area);
  const picked = Math.floor(landscapeHash(key, 41) * LANDSCAPE_ROCK_SHAPES.length);
  const shape = picked >= LANDSCAPE_ROCK_SHAPES.length ? LANDSCAPE_ROCK_SHAPES.length - 1 : picked;
  const inside = x + size / 2 > area.left && x - size / 2 < area.right;
  return { shown: landscapeHash(key, 11) < LANDSCAPE_ROCK_SHARE && inside, depth, x, y, size, shape };
}

/**
 * The rock's outline as `polygon` points (an open line), empty when the slot
 * shows none. A rock leaving by the side has points past the area's edge; the
 * renderer clips the land to the area.
 */
export function landscapeRockPoints(
  slot: number,
  travel: number,
  area: Area,
  bold?: boolean,
): { x: number; y: number }[] {
  'worklet';
  const points: { x: number; y: number }[] = [];
  const rock = landscapeRock(slot, travel, area, bold);
  if (!rock.shown) return points;
  const outline = LANDSCAPE_ROCK_SHAPES[rock.shape] ?? [];
  for (let i = 0; i + 1 < outline.length; i += 2) {
    points.push({
      x: rock.x + (outline[i] ?? 0) * rock.size,
      y: rock.y - (outline[i + 1] ?? 0) * rock.size * LANDSCAPE_ROCK_ASPECT,
    });
  }
  return points;
}

/** The rock's opacity: the contours' at its depth (faint at the horizon, dark near), 0 when the slot shows none. */
export function landscapeRockOpacity(
  slot: number,
  travel: number,
  area: Area,
  opacityMinArg?: number,
  opacityMaxArg?: number,
  bold?: boolean,
): number {
  'worklet';
  const opacityMin = opacityMinArg ?? LANDSCAPE_CONTOUR_OPACITY_MIN;
  const opacityMax = opacityMaxArg ?? LANDSCAPE_CONTOUR_OPACITY_MAX;
  const rock = landscapeRock(slot, travel, area, bold);
  if (!rock.shown) return 0;
  return opacityMin + (opacityMax - opacityMin) * clamp01(rock.depth);
}

/**
 * The worst case (discipline.ts) on a print area up to `width` × `height`.
 * No flash (a kick pushes the land, it lights nothing). Each part is bounded
 * by how it is built, not by "everything at the cap":
 * - the horizon, and every ray at the longest a ray can be;
 * - the contours: they are evenly spaced in depth, so the k-th from the
 *   horizon is never deeper than k / their number, and a contour's
 *   width × opacity only grows with depth;
 * - the ridges: a layer's outline cannot be steeper than its profile's
 *   steepest ease (1.5 × its swing per cell), nothing hidden;
 * - the rocks: the same spacing argument as the contours, over the slots,
 *   each with the longest outline at its size.
 */
export function landscapeBudget(
  width: number = 430,
  height: number = 932,
  presence: VisualizerPresence = 'standard',
  bold: boolean = false,
): VisualizerBudget {
  const look = landscapeLook(presence);
  const contourCount = landscapeContours(bold);
  const heights = bold ? LANDSCAPE_BOLD_RIDGE_HEIGHTS : LANDSCAPE_RIDGE_HEIGHTS;
  const slots = landscapeRockSlots(bold);
  const largest = bold ? LANDSCAPE_BOLD_ROCK_SIZE_MAX : LANDSCAPE_ROCK_SIZE_MAX;
  const area: Area = { left: 0, right: width, top: 0, bottom: height };
  const horizon = width * look.stroke * look.horizonOpacity;
  const ray = Math.hypot((LANDSCAPE_FAN * width) / 2, height * LANDSCAPE_HORIZON);
  const rays = LANDSCAPE_RAYS * ray * look.stroke * look.rayOpacity;
  let contours = 0;
  for (let k = 1; k <= contourCount; k += 1) {
    const c = landscapeContour(k / contourCount, area, look.stroke, look.contourOpacityMin, look.contourOpacityMax);
    contours += c.width * look.stroke * c.opacity;
  }
  let ridges = 0;
  for (let layer = 0; layer < LANDSCAPE_RIDGE_LAYERS; layer += 1) {
    const swing = (1 - LANDSCAPE_RIDGE_FLOOR) * (heights[layer] ?? 0) * height;
    const cell = (LANDSCAPE_RIDGE_WAVELENGTHS[layer] ?? 1) * width;
    const steepest = cell > 0 ? (1.5 * swing) / cell : 0;
    ridges += width * Math.hypot(1, steepest) * look.stroke * (look.ridgeOpacities[layer] ?? 0);
  }
  let outline = 0;
  for (const shape of LANDSCAPE_ROCK_SHAPES) {
    let length = 0;
    for (let i = 2; i + 1 < shape.length; i += 2) {
      length += Math.hypot(shape[i]! - shape[i - 2]!, (shape[i + 1]! - shape[i - 1]!) * LANDSCAPE_ROCK_ASPECT);
    }
    if (length > outline) outline = length;
  }
  let rocks = 0;
  for (let k = 1; k <= slots; k += 1) {
    const depth = k / slots;
    const size =
      LANDSCAPE_ROCK_SIZE_MIN +
      (largest - LANDSCAPE_ROCK_SIZE_MIN) * Math.pow(depth, LANDSCAPE_PERSPECTIVE);
    const opacity = look.contourOpacityMin + (look.contourOpacityMax - look.contourOpacityMin) * depth;
    rocks += outline * size * look.stroke * opacity;
  }
  return { steadyInk: horizon + rays + contours + ridges + rocks, flashArea: 0, flashInk: 0 };
}
