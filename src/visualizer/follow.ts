// Shared steps of the build 15b patterns (design spec §9.1 "輝度の規律": every
// motion follows by a first-order lag, a frame's time is capped at 50 ms, and
// a broken band reading never passes the cap or the base). Pure worklets, so
// each pattern's frame is a plain function the tests run without a GPU.
//
// Worklets are declared before their callers: the worklets Babel plugin turns
// declarations into consts, so hoisting does not reach them (build 14).

import { vizReading } from './discipline';

/** The longest a frame counts for, ms (the band meter's METER_MAX_DT_MS). */
export const VIZ_MAX_DT_MS = 50;
/**
 * A kick (design spec §9.1 "キック（低域のオンセット）"): an onset the beat
 * engine locked onto (lastOnsetAtMs moved), with sound, while the low band's
 * reading stands at least this high: about −60.6 dBFS at VIZ_GAIN, where the
 * linear reading's 0.25 stood before the contrast of build 35.
 */
export const KICK_LOW_MIN = 0.08;
/** No two kicks closer than this, ms (333 BPM): bounds how often anything flashes. */
export const KICK_REFRACTORY_MS = 180;
/** A follower this close to its target is put on it, so a still room settles exactly. */
export const FOLLOW_SNAP = 1e-4;

/** 0..1; NaN and −∞ as 0, +∞ as 1. */
export function clamp01(v: number): number {
  'worklet';
  if (!Number.isFinite(v)) return v === Infinity ? 1 : 0;
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/** A frame's time as a pattern counts it: 0..VIZ_MAX_DT_MS; broken or negative is 0. */
export function frameDt(dtMs: number): number {
  'worklet';
  if (!(dtMs > 0)) return 0;
  return dtMs > VIZ_MAX_DT_MS ? VIZ_MAX_DT_MS : dtMs;
}

/**
 * One frame of a first-order follower from `current` toward `target` within
 * lo..hi, time constant `tauMs`, the frame capped by frameDt. A broken current
 * restarts from `lo`; one within FOLLOW_SNAP of the target lands on it.
 */
export function followTo(
  current: number,
  target: number,
  dtMs: number,
  tauMs: number,
  lo: number,
  hi: number,
): number {
  'worklet';
  const from = Number.isFinite(current) ? (current < lo ? lo : current > hi ? hi : current) : lo;
  const to = Number.isFinite(target) ? (target < lo ? lo : target > hi ? hi : target) : target === Infinity ? hi : lo;
  const dt = frameDt(dtMs);
  if (dt <= 0 || !(tauMs > 0)) return from;
  const next = from + (to - from) * (1 - Math.exp(-dt / tauMs));
  return Math.abs(to - next) < FOLLOW_SNAP ? to : next;
}

/** followTo within 0..1. */
export function follow(current: number, target: number, dtMs: number, tauMs: number): number {
  'worklet';
  return followTo(current, target, dtMs, tauMs, 0, 1);
}

/**
 * The louder of the energy and the low band (build 35), for the patterns that
 * answer with their speed. The beat engine's energy is itself a 400 ms
 * follower, so on its own a kick hardly shows in it; the low band rises with
 * the kick. Broken readings count as nothing.
 */
export function louderBand(energy: number, low: number): number {
  'worklet';
  const e = energy > 0 ? energy : 0;
  const l = low > 0 ? low : 0;
  return l > e ? l : e;
}

/** What a follower of a band heads for: nothing in silence, else the band's reading at `gain`. */
export function bandTarget(band: number, silence: number, gain: number): number {
  'worklet';
  if (silence >= 0.5) return 0;
  return vizReading(band, gain);
}

/**
 * Whether this frame brings a kick: the engine's onset moved since the last
 * frame, the room has sound, the low band reads at least KICK_LOW_MIN, and the
 * previous kick is KICK_REFRACTORY_MS behind (its onset time; 0 = none yet).
 */
export function kickAt(
  previousOnsetAtMs: number,
  onsetAtMs: number,
  lowReading: number,
  silence: number,
  lastKickAtMs: number,
): boolean {
  'worklet';
  if (!(onsetAtMs > 0) || !(onsetAtMs > previousOnsetAtMs)) return false;
  if (silence >= 0.5) return false;
  if (!(clamp01(lowReading) >= KICK_LOW_MIN)) return false;
  return lastKickAtMs <= 0 || onsetAtMs - lastKickAtMs >= KICK_REFRACTORY_MS;
}

/** The beat flash's decay (motion.ts derivePulse: the engine's 120 ms), from a flash `ageMs` old. */
export const FLASH_DECAY_MS = 120;

export function flashAt(ageMs: number): number {
  'worklet';
  if (!(ageMs >= 0) || !Number.isFinite(ageMs)) return 0;
  return Math.exp(-ageMs / FLASH_DECAY_MS);
}
