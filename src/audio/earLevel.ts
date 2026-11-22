// The ear's level scale (EarAnalyzer.swift `energy(fromRms:)`, and the
// meter fallback's dbToEnergy): an RMS in dBFS, floor EAR_FLOOR_DB and
// ceiling EAR_CEILING_DB linearised to 0..1, then the square root. Every
// level the ear sends (`rms`, `low`, `mid`, `high`) and the beat engine's
// `energy` follower are on this scale. The square root crowds the musical
// range together (−60 … −36 dBFS is 0.45 … 0.77), so anything that needs to
// tell levels apart (the visualizer's reach, the pattern rules) turns the
// value back into dBFS first.
//
// The capture runs in AVAudioSession's `.measurement` mode (no automatic
// gain), so dBFS here tracks the room's sound level. Expected levels on the
// built-in mic (an estimate, not measured on this project's device; to be
// read off the settings sheet's observation on the device): a quiet room
// below EAR_FLOOR_DB (the value is 0, and the beat calls it silent below
// SILENCE_RMS ≈ −72 dBFS), music at a living-room level around −60 … −44
// dBFS overall, the low and mid bands a few dB under that, the high band
// (above 2 kHz) usually 8–15 dB under the mid band.

/** The dBFS the ear maps to 0. */
export const EAR_FLOOR_DB = -72;
/** The dBFS the ear maps to 1. */
export const EAR_CEILING_DB = -12;

/**
 * An ear level (0..1) back in dBFS. 0, a negative or broken value is
 * −Infinity (at or under the floor); a value over 1 extrapolates.
 */
export function earLevelDb(level: number): number {
  'worklet';
  if (!(level > 0)) return -Infinity;
  if (level === Infinity) return Infinity;
  return EAR_FLOOR_DB + (EAR_CEILING_DB - EAR_FLOOR_DB) * level * level;
}

/** A dBFS value as the ear would send it (0..1); the inverse of earLevelDb. */
export function earLevelFromDb(db: number): number {
  'worklet';
  if (Number.isNaN(db) || db <= EAR_FLOOR_DB) return 0;
  if (db >= EAR_CEILING_DB) return 1;
  return Math.sqrt((db - EAR_FLOOR_DB) / (EAR_CEILING_DB - EAR_FLOOR_DB));
}
