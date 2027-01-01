// The rules every visualizer pattern keeps (design spec §9.1 "反応の強さ" and
// "輝度の規律"): how strongly it answers the bands, and how much light it may
// put on the screen. The patterns draw thin lines and dots in the ink (the
// accent only for a beat's local flash), never a bright surface, so the light
// they add is bounded by their inked area. The lantern and shadow also budget
// their local amber gradients by opacity-weighted area, and the snow its soft
// flakes (a blur spreads light without adding any), and the fog its moon and
// bands by their gradients' mean. Each pattern states its area as a
// VisualizerBudget (its worst case: every element at full size and opacity)
// and lightBudgetOf turns it into the screen-average contribution the spec
// caps, so the caps are checked by the tests rather than by eye.

import { earLevelDb } from '../audio/earLevel';

/**
 * The reaction strength (`VIZ_GAIN`) on the scale of the approved mock's
 * "反応" slider. Every pattern reads the bands through vizReading at this
 * gain, the clock's `bars` included (decided 2026-11-16).
 */
export const VIZ_GAIN = 1.15;
/**
 * The reach mapping (revised 2026-11-23 after the build 15a review): at
 * VIZ_GAIN a band at VIZ_FLOOR_DB dBFS stands at the base and one at
 * VIZ_FLOOR_DB + VIZ_SPAN_DB at full reach, along the contrast curve below.
 * The floor is 4 dB over the beat's silence level (SILENCE_RMS ≈ −72 dBFS), so
 * the noise of a room that is only just not silent leaves the row at its base;
 * the top is where loud music's bands go, so ordinary music moves through the
 * middle of the travel instead of pinning the top.
 */
export const VIZ_FLOOR_DB = -68;
/** The dB the travel spans at VIZ_GAIN. */
export const VIZ_SPAN_DB = 30;
/**
 * The contrast (build 35, the owner's review of 2027-01-01: "the reaction is
 * far too thin"). The reading was linear in dB, so a song's 6 dB between a
 * valley and a peak moved a pattern by 0.2 of its travel. Now the share of the
 * span is bent about VIZ_PIVOT (−51.5 dBFS, the middle of music at a
 * living-room level) by the power VIZ_CONTRAST: valleys sink, peaks rise, and
 * the slope at the pivot is VIZ_CONTRAST times the linear one. The ends stay
 * where they were: nothing at the floor, full only at the top.
 */
export const VIZ_PIVOT = 0.55;
export const VIZ_CONTRAST = 2.4;

/** Opacity cap of a foot pattern's elements (the band meter's 0.7). */
export const FOOT_OPACITY_MAX = 0.7;
/** Opacity cap of a back pattern's elements. */
export const BACK_OPACITY_MAX = 0.45;
/** What a pattern may add to the screen's mean level at all times, in 1/255. */
export const STEADY_LIGHT_MAX_255 = 3;
/** What a beat's flash may add on top, in 1/255. */
export const FLASH_LIGHT_MAX_255 = 2;
/** The share of the screen one flash may touch. */
export const FLASH_AREA_MAX_FRACTION = 0.1;

/**
 * How strongly a stage shows its pattern (design spec §9.6, 2026-12-05).
 * `standard` is every stage's as before. `plate` is the nameplate's: the
 * song's title is the only type on the stage and there are no lyrics for the
 * pattern to compete with, so it is drawn darker, thicker and with a longer
 * travel, under caps of its own (below). The flash caps are the same for both.
 */
export type VisualizerPresence = 'standard' | 'plate';
/** Opacity cap of a foot pattern's elements on the nameplate. */
export const PLATE_FOOT_OPACITY_MAX = 0.85;
/** Opacity cap of a back pattern's elements on the nameplate (it passes behind the title). */
export const PLATE_BACK_OPACITY_MAX = 0.6;
/** What a pattern may add to the screen's mean level on the nameplate, in 1/255 (twice the standard). */
export const PLATE_STEADY_LIGHT_MAX_255 = 6;

/** The steady cap of a presence, in 1/255. */
export function steadyLightMax(presence: VisualizerPresence = 'standard'): number {
  return presence === 'plate' ? PLATE_STEADY_LIGHT_MAX_255 : STEADY_LIGHT_MAX_255;
}

/**
 * How strong a gain makes the reach against VIZ_GAIN's (1 at VIZ_GAIN). A
 * broken gain answers nothing.
 */
export function vizGainScale(gain: number): number {
  'worklet';
  if (!Number.isFinite(gain) || gain <= 0) return 0;
  return gain / VIZ_GAIN;
}

/**
 * A band reading (the ear's 0..1, earLevel.ts) as a pattern answers it at
 * `gain`: back to dBFS, its share of the span clamped to 0..1, bent by the
 * contrast (VIZ_PIVOT, VIZ_CONTRAST), then the gain. A lower gain than
 * VIZ_GAIN scales the travel down. A higher one lifts every reading toward the
 * top without reaching it early (1 − (1 − v)^scale), so `bold` answers more
 * and still does not pin at the top while ordinary music plays.
 * The same mapping for every pattern and every stage. A reading that is not
 * a number answers nothing; +∞ is full.
 *
 * The gain falls back to VIZ_GAIN in the body, not in a parameter default: on
 * the UI runtime a worklet's parameter defaults cannot see the constants it
 * uses (bandMeter.ts explains; src/__tests__/workletSafety.test.ts checks).
 */
export function vizReading(band: number, gain?: number): number {
  'worklet';
  const scale = vizGainScale(gain ?? VIZ_GAIN);
  if (scale <= 0) return 0;
  if (band === Infinity) return 1;
  if (!(band > 0)) return 0;
  const share = (earLevelDb(band) - VIZ_FLOOR_DB) / VIZ_SPAN_DB;
  if (!(share > 0)) return 0;
  if (share >= 1) return scale < 1 ? scale : 1;
  const v =
    share < VIZ_PIVOT
      ? VIZ_PIVOT * Math.pow(share / VIZ_PIVOT, VIZ_CONTRAST)
      : 1 - (1 - VIZ_PIVOT) * Math.pow((1 - share) / (1 - VIZ_PIVOT), VIZ_CONTRAST);
  return scale <= 1 ? v * scale : 1 - Math.pow(1 - v, scale);
}

/**
 * A pattern's worst case on one stage, in px² of ink × opacity: what it
 * always may show (every element at its full reach) and what one beat's flash
 * adds (with the flash's own area, for the 10% rule).
 */
export interface VisualizerBudget {
  /** Σ area × opacity of everything drawn, at full reach. */
  steadyInk: number;
  /** Area a flash lights, px². */
  flashArea: number;
  /** Σ area × opacity a flash adds, at its peak. */
  flashInk: number;
}

export interface LightBudget {
  /** Contribution to the screen's mean level, in 1/255, if the ink were white on black. */
  steady255: number;
  flash255: number;
  /** Share of the screen one flash touches. */
  flashFraction: number;
  /** Within every cap above. */
  ok: boolean;
}

/**
 * A budget against the screen: the contribution assumes white ink on a black
 * ground (an upper bound for any palette, the ink is never brighter). The
 * steady cap is the presence's (the nameplate's is higher); the flash caps
 * are the same everywhere.
 */
export function lightBudgetOf(
  budget: VisualizerBudget,
  screenWidth: number,
  screenHeight: number,
  presence: VisualizerPresence = 'standard',
): LightBudget {
  const screen = Math.max(1, screenWidth * screenHeight);
  const steady255 = (255 * budget.steadyInk) / screen;
  const flash255 = (255 * budget.flashInk) / screen;
  const flashFraction = budget.flashArea / screen;
  return {
    steady255,
    flash255,
    flashFraction,
    ok:
      steady255 <= steadyLightMax(presence) &&
      flash255 <= FLASH_LIGHT_MAX_255 &&
      flashFraction <= FLASH_AREA_MAX_FRACTION,
  };
}
