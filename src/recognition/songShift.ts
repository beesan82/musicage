import { EAR_CEILING_DB, EAR_FLOOR_DB, earLevelDb } from '../audio/earLevel';

// The acoustic side of following a song change (design spec §10.1): has the
// sound of the room changed, and stayed changed, against the song the stage
// is showing? It only looks at the ear's features (the band balance and the
// level, in dB); what to do about a change (ask ShazamKit again, how often)
// is decided in songFollow.ts. A change inside one song (a quiet verse into a
// loud chorus) can also trip it, which is why its verdict is never more than
// a reason to ask again. All numbers are first values, to be tuned on the
// device.

/** Audible time the reference needs before a deviation counts. */
export const SHIFT_REFERENCE_MS = 20_000;
/** Time constant of the "what it sounds like now" follower. */
export const SHIFT_RECENT_TAU_MS = 4_000;
/** How long the deviation has to hold, in audible time. */
export const SHIFT_HOLD_MS = 6_000;
/** Deviation of low − mid or high − mid (dB) that counts as a change. */
export const SHIFT_BALANCE_DB = 6;
/** Deviation of the overall level (dB) that counts as a change. */
export const SHIFT_LEVEL_DB = 12;
/** A frame never counts for more than this (dropped frames, a resumed ear). */
const MAX_FRAME_MS = 100;

export interface SongShiftFrame {
  timestampMs: number;
  /** The beat engine's slow level follower, on the ear's 0..1 scale. */
  energy: number;
  low: number;
  mid: number;
  high: number;
  silence: boolean;
}

export interface SongShiftWatch {
  /** True on the frame a sustained change is established (then it starts over). */
  push(frame: SongShiftFrame): boolean;
  reset(): void;
}

type Vec = [number, number, number];

/** An ear level in dBFS, held inside the ear's range (0 and broken values sit on the floor). */
export function levelDb(level: number): number {
  const db = earLevelDb(level);
  if (Number.isNaN(db)) return EAR_FLOOR_DB;
  return Math.min(EAR_CEILING_DB, Math.max(EAR_FLOOR_DB, db));
}

export function createSongShiftWatch(): SongShiftWatch {
  let lastAtMs: number | null = null;
  // The song so far: the time-weighted mean of [low − mid, high − mid, level].
  let referenceMs = 0;
  let sum: Vec = [0, 0, 0];
  let recent: Vec | null = null;
  let heldMs = 0;

  const reset = () => {
    lastAtMs = null;
    referenceMs = 0;
    sum = [0, 0, 0];
    recent = null;
    heldMs = 0;
  };

  return {
    push(frame) {
      const elapsed = lastAtMs === null ? 0 : frame.timestampMs - lastAtMs;
      const dtMs = elapsed > 0 ? Math.min(elapsed, MAX_FRAME_MS) : 0;
      if (Number.isFinite(frame.timestampMs)) lastAtMs = frame.timestampMs;
      // Silence is neither the song nor a change of song: the watch waits.
      if (frame.silence) return false;

      const mid = levelDb(frame.mid);
      const now: Vec = [levelDb(frame.low) - mid, levelDb(frame.high) - mid, levelDb(frame.energy)];
      if (recent === null) {
        recent = now;
      } else {
        const a = 1 - Math.exp(-dtMs / SHIFT_RECENT_TAU_MS);
        recent = [
          recent[0] + a * (now[0] - recent[0]),
          recent[1] + a * (now[1] - recent[1]),
          recent[2] + a * (now[2] - recent[2]),
        ];
      }

      const trusted = referenceMs >= SHIFT_REFERENCE_MS;
      const refMs = referenceMs;
      const ref = sum;
      /** Is `v` off the trusted reference by a threshold or more? */
      const deviates = (v: Vec): boolean =>
        trusted &&
        (Math.abs(v[0] - ref[0] / refMs) >= SHIFT_BALANCE_DB ||
          Math.abs(v[1] - ref[1] / refMs) >= SHIFT_BALANCE_DB ||
          Math.abs(v[2] - ref[2] / refMs) >= SHIFT_LEVEL_DB);

      if (!deviates(recent)) {
        heldMs = 0;
        // Only what still sounds like the song goes into its reference. The
        // frame itself is judged here, not the follower: the follower lags a
        // change by seconds, and a new sound mixed in during that lag pulls
        // the reference toward itself until the deviation can no longer
        // reach the threshold (a 16 dB step of the level topped out near
        // 11 dB that way).
        if (!deviates(now)) {
          sum = [sum[0] + now[0] * dtMs, sum[1] + now[1] * dtMs, sum[2] + now[2] * dtMs];
          referenceMs += dtMs;
        }
        return false;
      }
      heldMs += dtMs;
      if (heldMs < SHIFT_HOLD_MS) return false;
      // Established. What is heard now becomes the start of a new reference,
      // so the same change is reported once: if it was a new section of the
      // same song, the watch learns it instead of reporting it again.
      referenceMs = 0;
      sum = [0, 0, 0];
      heldMs = 0;
      return true;
    },
    reset,
  };
}
