// `ripple` 波紋 (design spec §9.1, back pattern; build 15b). On each kick a
// thin ring is born at the lamp's centre (on the synced stage, the centre of
// the line on stage), spreads, and fades out over RIPPLE_LIFE_MS; at most
// RIPPLE_MAX_RINGS at once. How fast it spreads follows the energy when it is
// born, and stays (a ring that changed speed mid-way would tremble). A ring
// keeps the centre it was born at: when the lamp slides to the next line, the
// rings already out finish where they began.
//
// On the synced stage the ring is born inside the line's cut-out (cutout.ts),
// so it shows first as it seeps out through the cut-out's soft edge.
//
// Pure worklets; RipplePattern.tsx only moves shared values with them. The
// ring table is a flat number[] written only when a ring is born or expires.

import { BACK_OPACITY_MAX, PLATE_BACK_OPACITY_MAX } from '../discipline';
import type { VisualizerBudget, VisualizerPresence } from '../discipline';
import { bandTarget, flashAt, frameDt, KICK_REFRACTORY_MS, kickAt } from '../follow';
import { reachOf } from '../link';

export const RIPPLE_MAX_RINGS = 4;
/** A ring's life, ms: it fades to nothing linearly over it. */
export const RIPPLE_LIFE_MS = 1600;
/** A ring's radius at birth, px. */
export const RIPPLE_R0 = 6;
/** How fast a ring spreads, px/s, from a quiet song to a loud one. */
export const RIPPLE_SPEED_MIN = 60;
export const RIPPLE_SPEED_MAX = 140;
/** A ring's opacity at birth (the back patterns' cap). */
export const RIPPLE_OPACITY = BACK_OPACITY_MAX;
export const RIPPLE_STROKE = 1;
/** The newborn ring's accent twin is drawn this long at most, ms (the beat flash's decay, 3 τ). */
export const RIPPLE_FLASH_MS = 360;
/** Under reduced motion: two still rings at the lamp, printed rather than moving. */
export const RIPPLE_STILL_RADII = [48, 96] as const;
export const RIPPLE_STILL_OPACITY = 0.2;
/** On the nameplate (design spec §9.6): a ring twice as thick, born darker; the still rings darker too. */
export const RIPPLE_PLATE_STROKE = 2;
export const RIPPLE_PLATE_OPACITY = PLATE_BACK_OPACITY_MAX;
export const RIPPLE_PLATE_STILL_OPACITY = 0.3;

/**
 * The setting's `bold`: the rings spread half as fast again (so half as far),
 * and each has a second ring inside it at this share of its radius.
 */
export const RIPPLE_BOLD_SPEED_MIN = 100;
export const RIPPLE_BOLD_SPEED_MAX = 210;
export const RIPPLE_BOLD_INNER = 0.62;
export const RIPPLE_BOLD_STILL_RADII = [48, 96, 144] as const;

/** How the rings are drawn at a presence. */
export interface RippleLook {
  stroke: number;
  /** A ring's opacity at birth. */
  opacity: number;
  stillOpacity: number;
}

export function rippleLook(presence: VisualizerPresence = 'standard'): RippleLook {
  return presence === 'plate'
    ? { stroke: RIPPLE_PLATE_STROKE, opacity: RIPPLE_PLATE_OPACITY, stillOpacity: RIPPLE_PLATE_STILL_OPACITY }
    : { stroke: RIPPLE_STROKE, opacity: RIPPLE_OPACITY, stillOpacity: RIPPLE_STILL_OPACITY };
}

/** Fields per ring in the flat table. */
export const RIPPLE_FIELDS = 4;

/**
 * How fast a ring born now spreads, px/s: the energy's reading over MIN..MAX.
 * A surge's reach (link.ts, 1 … REACH_MAX) widens the reading, never past
 * the fastest (the budget's speed).
 */
export function rippleSpeed(energy: number, silence: number, gain: number, reach?: number, bold?: boolean): number {
  'worklet';
  const slow = bold === true ? RIPPLE_BOLD_SPEED_MIN : RIPPLE_SPEED_MIN;
  const fast = bold === true ? RIPPLE_BOLD_SPEED_MAX : RIPPLE_SPEED_MAX;
  const reading = bandTarget(energy, silence, gain) * reachOf(reach);
  return slow + (fast - slow) * (reading > 1 ? 1 : reading);
}

/** A ring's radius `ageMs` after its birth at `speed` px/s. */
export function rippleRadius(ageMs: number, speed: number, bold?: boolean): number {
  'worklet';
  const fast = bold === true ? RIPPLE_BOLD_SPEED_MAX : RIPPLE_SPEED_MAX;
  const a = ageMs > 0 ? (ageMs > RIPPLE_LIFE_MS ? RIPPLE_LIFE_MS : ageMs) : 0;
  const s = Number.isFinite(speed) ? (speed < 0 ? 0 : speed > fast ? fast : speed) : 0;
  return RIPPLE_R0 + (s * a) / 1000;
}

/**
 * A ring's opacity `ageMs` after its birth: `max` (RIPPLE_OPACITY) fading
 * linearly to 0 over its life. (`max` falls back in the body: a worklet's
 * parameter defaults cannot see its constants on the UI runtime; bandMeter.ts
 * explains.)
 */
export function rippleOpacity(ageMs: number, max?: number): number {
  'worklet';
  if (!(ageMs >= 0) || ageMs >= RIPPLE_LIFE_MS) return 0;
  return (max ?? RIPPLE_OPACITY) * (1 - ageMs / RIPPLE_LIFE_MS);
}

/** The newborn ring's accent flash `ageMs` after its birth, from `max` (RIPPLE_OPACITY; 0 after RIPPLE_FLASH_MS). */
export function rippleFlashOpacity(ageMs: number, max?: number): number {
  'worklet';
  if (!(ageMs >= 0) || ageMs >= RIPPLE_FLASH_MS) return 0;
  return (max ?? RIPPLE_OPACITY) * flashAt(ageMs);
}

/** Whether slot `i` holds a ring alive at `now`. */
export function rippleAlive(rings: readonly number[], i: number, now: number): boolean {
  'worklet';
  const born = rings[i * RIPPLE_FIELDS] ?? -1;
  return born >= 0 && now - born < RIPPLE_LIFE_MS;
}

/** The slots to look through: RIPPLE_MAX_RINGS, or as many as a longer table (the bold rain's) holds. */
function rippleSlots(rings: readonly number[]): number {
  'worklet';
  const held = Math.floor(rings.length / RIPPLE_FIELDS);
  return held > RIPPLE_MAX_RINGS ? held : RIPPLE_MAX_RINGS;
}

/** Whether any ring is alive at `now`. */
export function rippleAnyAlive(rings: readonly number[], now: number): boolean {
  'worklet';
  const slots = rippleSlots(rings);
  for (let i = 0; i < slots; i += 1) if (rippleAlive(rings, i, now)) return true;
  return false;
}

/**
 * The table with a ring born at `now`: in an empty (or expired) slot, or else
 * in the oldest ring's (it is near the end of its life and all but gone; a
 * dropped kick would be the more visible loss). A new array, of `slots`
 * slots (RIPPLE_MAX_RINGS when left out).
 */
export function rippleBirth(
  rings: readonly number[],
  now: number,
  cx: number,
  cy: number,
  speed: number,
  slots?: number,
): number[] {
  'worklet';
  const count = slots ?? RIPPLE_MAX_RINGS;
  let slot = -1;
  let oldest = 0;
  let oldestBorn = Infinity;
  for (let i = 0; i < count; i += 1) {
    if (!rippleAlive(rings, i, now)) {
      slot = i;
      break;
    }
    const born = rings[i * RIPPLE_FIELDS] ?? 0;
    if (born < oldestBorn) {
      oldestBorn = born;
      oldest = i;
    }
  }
  if (slot < 0) slot = oldest;
  const next = rings.slice(0, count * RIPPLE_FIELDS);
  while (next.length < count * RIPPLE_FIELDS) next.push(next.length % RIPPLE_FIELDS === 0 ? -1 : 0);
  next[slot * RIPPLE_FIELDS] = now;
  next[slot * RIPPLE_FIELDS + 1] = cx;
  next[slot * RIPPLE_FIELDS + 2] = cy;
  next[slot * RIPPLE_FIELDS + 3] = speed;
  return next;
}

/** The slot of the youngest ring alive at `now`, or −1. */
export function rippleYoungest(rings: readonly number[], now: number): number {
  'worklet';
  const slots = rippleSlots(rings);
  let best = -1;
  let bestBorn = -Infinity;
  for (let i = 0; i < slots; i += 1) {
    if (!rippleAlive(rings, i, now)) continue;
    const born = rings[i * RIPPLE_FIELDS]!;
    if (born > bestBorn) {
      bestBorn = born;
      best = i;
    }
  }
  return best;
}

/**
 * The lamp's centre in px (focus is in uv over the viewport), kept inside the
 * print area so a ring never starts outside it.
 */
export function rippleCentre(
  focus: { x: number; y: number },
  viewport: { width: number; height: number },
  area: { left: number; right: number; top: number; bottom: number } | null,
): { x: number; y: number } {
  'worklet';
  let x = (Number.isFinite(focus.x) ? focus.x : 0.5) * viewport.width;
  let y = (Number.isFinite(focus.y) ? focus.y : 0.5) * viewport.height;
  if (area !== null) {
    x = x < area.left ? area.left : x > area.right ? area.right : x;
    y = y < area.top ? area.top : y > area.bottom ? area.bottom : y;
  }
  return { x, y };
}

export interface RippleFrame {
  /** The ripple's clock after this frame. */
  clock: number;
  /** A ring is born this frame (at `clock`). */
  kick: boolean;
  /** The onset this frame saw (the next frame's `onsetSeenAtMs`). */
  onsetSeenAtMs: number;
  /** The kick's onset time, or the previous one. */
  lastKickAtMs: number;
  /** Nothing alive and no kick: the frame changed nothing. */
  settled: boolean;
}

/**
 * One frame of the ripple: a kick (follow.ts kickAt) bears a ring; the clock
 * moves by the frame's time while a ring is alive or one is born. In silence
 * no ring is born, and those alive spread out and fade to the end of their
 * life (a ring frozen mid-way would look broken); then nothing moves.
 *
 * A kime landing due this frame (`kimeAtMs`, link.ts kimeSeen; 0 = none)
 * bears one ring too, as a kick would (build 15d-3), unless the room is
 * silent or a kick bore one less than KICK_REFRACTORY_MS before: the beat
 * already answered, and two rings at once would read as two beats.
 */
export function rippleFrame(
  clock: number,
  rings: readonly number[],
  onsetSeenAtMs: number,
  lastKickAtMs: number,
  input: { onsetAtMs: number; low: number; silence: number; gain: number; kimeAtMs?: number },
  dtMs: number,
): RippleFrame {
  'worklet';
  const low = bandTarget(input.low, input.silence, input.gain);
  const beatKick = kickAt(onsetSeenAtMs, input.onsetAtMs, low, input.silence, lastKickAtMs);
  const kimeAt = input.kimeAtMs ?? 0;
  const kime =
    !beatKick &&
    kimeAt > 0 &&
    input.silence < 0.5 &&
    (lastKickAtMs <= 0 || Math.abs(kimeAt - lastKickAtMs) >= KICK_REFRACTORY_MS);
  const kick = beatKick || kime;
  const alive = rippleAnyAlive(rings, clock);
  const dt = frameDt(dtMs);
  const next = alive ? clock + dt : clock;
  const onset = Number.isFinite(input.onsetAtMs) && input.onsetAtMs > onsetSeenAtMs ? input.onsetAtMs : onsetSeenAtMs;
  return {
    clock: next,
    kick,
    onsetSeenAtMs: onset,
    lastKickAtMs: beatKick ? input.onsetAtMs : kime ? kimeAt : lastKickAtMs,
    settled: !alive && !kick,
  };
}

/**
 * The worst case (discipline.ts): every ring at the age where its
 * circumference × opacity peaks, all RIPPLE_MAX_RINGS at once (more than the
 * refractory time allows); the flash is the newborn ring's accent twin, its
 * stroke at the largest radius it can reach while it is drawn. `bold` adds
 * each ring's inner one (which never flashes).
 */
export function rippleBudget(presence: VisualizerPresence = 'standard', bold: boolean = false): VisualizerBudget {
  const look = rippleLook(presence);
  const fast = bold ? RIPPLE_BOLD_SPEED_MAX : RIPPLE_SPEED_MAX;
  const rings = RIPPLE_MAX_RINGS * (bold ? 1 + RIPPLE_BOLD_INNER : 1);
  let peak = 0;
  for (let a = 0; a <= RIPPLE_LIFE_MS; a += 10) {
    const ink = 2 * Math.PI * rippleRadius(a, fast, bold) * look.stroke * rippleOpacity(a, look.opacity);
    if (ink > peak) peak = ink;
  }
  const flashArea = 2 * Math.PI * rippleRadius(RIPPLE_FLASH_MS, fast, bold) * look.stroke;
  return { steadyInk: peak * rings, flashArea, flashInk: flashArea * look.opacity };
}
