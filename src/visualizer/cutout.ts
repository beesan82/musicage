// The line's cut-out in a back pattern on the synced stage (design spec §9.1
// "同期歌詞の舞台", §9.4 decision 6, 2026-12-03). Nothing of the pattern is
// drawn within LINE_CLEARANCE_PX of the line on stage.
//
// - Edge E3 (`soft`, the default): the pattern is drawn into one offscreen
//   layer and the hole is erased from it with a blurred rounded rectangle, so
//   the pattern fades out toward the line instead of stopping at a hard edge.
//   The blur is placed outside the clearance: inside it the pattern is gone
//   (≥ 98 %), and it fades back in over CUTOUT_FEATHER_PX beyond it.
// - Motion M3 (with `soft`): a line change does not slide the hole. The
//   leaving line's hole closes along with its exit and the arriving line's
//   opens along with its entrance, each about its own centre.
// - The fallback E2 + M1 (`hard`): a hard rounded clip, no offscreen layer,
//   and the hole jumps to the new line at once. Chosen by LINE_CUTOUT_EDGE if
//   the real device's frame rate falls under 55 fps with `soft` (§9.5 step 5).
//
// The holes are drawn with primitive shared values (x, y, width, height, r),
// so a frame writes numbers, never a new rectangle object.

import { LINE_CLEARANCE_PX, lineClearance } from './patterns';
import type { Box } from './patterns';

export type CutoutEdge = 'soft' | 'hard';

/**
 * The switch (decision 6): `soft` = E3 + M3, `hard` = E2 + M1. Set to `hard`
 * only if the device's frame rate says so.
 */
export const LINE_CUTOUT_EDGE: CutoutEdge = 'soft';
/** How far beyond the clearance the soft edge fades the pattern back in, px (undecided; initial). */
export const CUTOUT_FEATHER_PX = 12;
/** The hard cut's corner radius, px. */
export const CUTOUT_CORNER_PX = 10;
/** A hole's open / close follows its line's entrance / exit, but takes at least this long, ms (0 = may be instant). */
export const CUTOUT_MIN_MOTION_MS = 0;

/** One hole: the line's bounds, and when (on the stage clock) and how long it opens or closes. */
export interface CutoutHole {
  /** A key of the line it belongs to (a new line is a new hole). */
  key: string;
  bounds: Box;
  /** `open`: the arriving line's; `close`: the leaving line's. */
  motion: 'open' | 'close';
  startMs: number;
  durationMs: number;
}

/** Smoothstep 0..1. */
function ease(t: number): number {
  'worklet';
  const x = t < 0 ? 0 : t > 1 ? 1 : t;
  return x * x * (3 - 2 * x);
}

/**
 * How open a hole is at `nowMs`, 0..1: an opening hole goes 0 → 1 over its
 * duration from its start, a closing one 1 → 0; eased; before the start an
 * opening hole is shut and a closing one open. A zero duration is a step.
 */
export function holeOpenness(motion: 'open' | 'close', startMs: number, durationMs: number, nowMs: number): number {
  'worklet';
  const d = durationMs > CUTOUT_MIN_MOTION_MS ? durationMs : CUTOUT_MIN_MOTION_MS;
  let t: number;
  if (!Number.isFinite(nowMs) || !Number.isFinite(startMs)) t = 1;
  else if (!(d > 0)) t = nowMs >= startMs ? 1 : 0;
  else t = (nowMs - startMs) / d;
  const open = ease(t);
  return motion === 'open' ? open : 1 - open;
}

/** The rounded rectangle a hole erases, as primitives. */
export interface HoleShape {
  x: number;
  y: number;
  width: number;
  height: number;
  r: number;
}

/**
 * The shape a hole erases at `openness`: the line's clearance (bounds +
 * LINE_CLEARANCE_PX), for the soft edge grown by half the feather (the blur
 * is centred on the shape's edge, so the erased core is the clearance),
 * scaled about its centre by the openness. Shut, it is an empty rectangle at
 * the centre.
 */
export function holeShape(bounds: Box, openness: number, edge: CutoutEdge): HoleShape {
  'worklet';
  const o = !(openness > 0) ? 0 : openness > 1 ? 1 : openness;
  const grow = LINE_CLEARANCE_PX + (edge === 'soft' ? CUTOUT_FEATHER_PX / 2 : 0);
  const width = (bounds.width + grow * 2) * o;
  const height = (bounds.height + grow * 2) * o;
  const cx = bounds.x + bounds.width / 2;
  const cy = bounds.y + bounds.height / 2;
  const corner = edge === 'soft' ? CUTOUT_FEATHER_PX : CUTOUT_CORNER_PX;
  const r = Math.min(corner, width / 2, height / 2);
  return { x: cx - width / 2, y: cy - height / 2, width, height, r: r > 0 ? r : 0 };
}

/** The blur's sigma for the soft edge: the fade from ~2 % to ~98 % spans the feather. */
export function cutoutBlurSigma(): number {
  return CUTOUT_FEATHER_PX / 4;
}

/** When every hole has finished moving (on the stage clock); −∞ without holes. */
export function holesSettleAtMs(holes: readonly CutoutHole[]): number {
  let end = Number.NEGATIVE_INFINITY;
  for (const h of holes) {
    const d = Math.max(h.durationMs, CUTOUT_MIN_MOTION_MS);
    if (h.startMs + d > end) end = h.startMs + d;
  }
  return end;
}

/**
 * The holes for the edge: `soft` keeps both the leaving line's (closing) and
 * the arriving line's (opening); `hard` (M1) only the line on stage's, fully
 * open at once, and none while no line is on stage.
 */
export function holesFor(edge: CutoutEdge, holes: readonly CutoutHole[]): CutoutHole[] {
  if (edge === 'soft') return holes.filter((h) => h.bounds.width >= 0 && h.bounds.height >= 0);
  return holes
    .filter((h) => h.motion === 'open')
    .map((h) => ({ ...h, startMs: Number.NEGATIVE_INFINITY, durationMs: 0 }));
}

/** The hard cut's clip rectangle for a hole (E2): the clearance, as a rounded rect's numbers. */
export function hardClip(bounds: Box): { rect: Box; r: number } {
  return { rect: lineClearance(bounds), r: CUTOUT_CORNER_PX };
}
