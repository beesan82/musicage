import { levelDb } from './songShift';

// Something starting to play over the noise of the room (design spec §10.1,
// 2027-01-02). The beat engine's silence sits near −72 dBFS, so a room with a
// fan or traffic in it is never "silent", and the needle coming down there
// gives no silence-to-sound edge. This looks for the level itself stepping up
// and staying up. It is only ever a reason to ask ShazamKit sooner, and the
// follower bounds how often (songFollow.ts). All numbers are first values, to
// be tuned on the device.

/** How far over the level of the last seconds counts as a rise, dB. */
export const RISE_DB = 9;
/** How long it has to stay there. */
export const RISE_HOLD_MS = 1_000;
/**
 * The level it is compared with follows a louder sound slowly (a fade-in still
 * stands out) and a quieter one sooner (the room after a track has ended).
 */
export const RISE_UP_TAU_MS = 8_000;
export const RISE_DOWN_TAU_MS = 3_000;
/** A reading never counts for more than this (a stalled or resumed app). */
const MAX_STEP_MS = 250;

export interface SoundRiseInput {
  nowMs: number;
  /** The beat engine's slow level follower, on the ear's 0..1 scale. */
  energy: number;
  silence: boolean;
}

export interface SoundRiseWatch {
  /** True once per rise, when it has held for RISE_HOLD_MS. */
  push(input: SoundRiseInput): boolean;
  reset(): void;
}

export function createSoundRiseWatch(): SoundRiseWatch {
  let lastAtMs: number | null = null;
  let baseDb: number | null = null;
  let heldMs = 0;

  const reset = () => {
    lastAtMs = null;
    baseDb = null;
    heldMs = 0;
  };

  return {
    push({ nowMs, energy, silence }) {
      // Sound after silence is the follower's own edge, not a rise.
      if (silence) {
        reset();
        return false;
      }
      const level = levelDb(energy);
      const dtMs = lastAtMs === null ? 0 : Math.min(Math.max(0, nowMs - lastAtMs), MAX_STEP_MS);
      lastAtMs = nowMs;
      if (baseDb === null) {
        baseDb = level;
        return false;
      }
      if (level - baseDb >= RISE_DB) {
        heldMs += dtMs;
        if (heldMs < RISE_HOLD_MS) return false;
        // Reported: this is what the room sounds like now.
        baseDb = level;
        heldMs = 0;
        return true;
      }
      heldMs = 0;
      const tauMs = level > baseDb ? RISE_UP_TAU_MS : RISE_DOWN_TAU_MS;
      baseDb += (1 - Math.exp(-dtMs / tauMs)) * (level - baseDb);
      return false;
    },
    reset,
  };
}
