// The underlay (design spec §9.1, 2027-01-02): a back pattern under the foot
// pattern on the stages that had nothing behind the type. Before it, the clock
// and the lyric sheet drew only a row at the foot whatever was playing, and
// the nameplate and the synced stage did the same until the song's pattern was
// chosen (8 to 20 s into it).
//
// It answers the music like any pattern and goes with the sound: in a silent
// room it fades out (StageVisualizer's Underlay), so a quiet clock stays quiet.
//
// Two patterns are then on one stage, and the light caps (discipline.ts) hold
// for both together: underlayOpacityShare gives the underlay only what the
// foot pattern leaves.

import { INTENSITY_OPACITY } from '../settings/intensity';
import type { Intensity } from '../settings/intensity';
import { FLASH_AREA_MAX_FRACTION, FLASH_LIGHT_MAX_255, lightBudgetOf, steadyLightMax } from './discipline';
import type { LightBudget, VisualizerBudget, VisualizerPresence } from './discipline';
import { VISUALIZER_PLACE } from './patterns';
import type { VisualizerKey, VisualizerStage } from './patterns';

/** The underlay while there is no back pattern of the song's (or the owner's) to draw. */
export const UNDERLAY_PATTERN: VisualizerKey = 'ripple';

/**
 * The underlay's share of its pattern's opacity. The synced stage's is the
 * back patterns' own 0.6; the sheet's is the lowest, for the lyrics stand in
 * front of it without a cut-out.
 */
export const UNDERLAY_OPACITY: Readonly<Record<VisualizerStage, number>> = {
  clock: 0.6,
  nameplate: 0.7,
  sheet: 0.35,
  synced: 0.6,
  interlude: 0.6,
};

/**
 * What the foot pattern is dimmed by while it has an underlay. The sheet's
 * dense row alone takes nine tenths of the steady cap on a small screen; at
 * 0.7 it leaves every back pattern room to be seen. The nameplate's `bars`
 * under `bold` are as heavy; at 0.8 the larger `ripple` stays brighter than
 * the one of `normal`.
 */
export const UNDERLAY_FOOT_SCALE: Readonly<Record<VisualizerStage, number>> = {
  clock: 1,
  nameplate: 0.8,
  sheet: 0.7,
  synced: 1,
  interlude: 1,
};

/** How fast the underlay comes with the sound and goes with the silence, ms. */
export const UNDERLAY_TAU_MS = 600;

export interface UnderlayPlan {
  key: VisualizerKey;
  /** The song's (or the owner's) own pattern, not the stand-in. */
  chosen: boolean;
}

/**
 * The underlay of a stage, or null for none.
 * - The clock and the sheet, whose own pattern is always a foot one: the
 *   owner's pick or the song's pattern when it is a back pattern, else
 *   UNDERLAY_PATTERN. An owner who picked a foot pattern gets no back at all.
 * - The stages that draw the song's pattern: UNDERLAY_PATTERN until it is chosen.
 * `subtle` has no back pattern on any stage (the owner's instruction of 2026-12-28).
 */
export function planUnderlay(
  stage: VisualizerStage,
  songPattern: VisualizerKey | null,
  fixedPattern: VisualizerKey | null,
  drawable: (key: VisualizerKey) => boolean,
  intensity: Intensity,
): UnderlayPlan | null {
  if (intensity === 'subtle') return null;
  if (stage === 'clock' || stage === 'sheet') {
    const own = fixedPattern ?? songPattern;
    if (own !== null && VISUALIZER_PLACE[own] === 'back' && drawable(own)) return { key: own, chosen: true };
    if (fixedPattern !== null && VISUALIZER_PLACE[fixedPattern] === 'foot') return null;
  } else if (songPattern !== null) {
    return null;
  }
  return drawable(UNDERLAY_PATTERN) ? { key: UNDERLAY_PATTERN, chosen: false } : null;
}

/** What a cap leaves for `light` after `used`, as a share of it. */
function roomFor(cap: number, used: number, light: number): number {
  return light > 0 ? Math.max(0, cap - used) / light : 1;
}

/**
 * The underlay's opacity: the stage's share under the setting, never above 1
 * and never more than the foot pattern (drawn at `footScale`) leaves of the
 * steady and the flash caps on this screen. Nothing at all if the two flashes
 * would touch more of the screen than one may.
 */
export function underlayOpacityShare(
  stage: VisualizerStage,
  foot: VisualizerBudget,
  footScale: number,
  under: VisualizerBudget,
  presence: VisualizerPresence,
  intensity: Intensity,
  width: number,
  height: number,
): number {
  const f = lightBudgetOf(foot, width, height, presence);
  const u = lightBudgetOf(under, width, height, presence);
  if (f.flashFraction + u.flashFraction > FLASH_AREA_MAX_FRACTION) return 0;
  const share = Math.min(
    1,
    UNDERLAY_OPACITY[stage] * INTENSITY_OPACITY[intensity],
    roomFor(steadyLightMax(presence), f.steady255 * footScale, u.steady255),
    roomFor(FLASH_LIGHT_MAX_255, f.flash255 * footScale, u.flash255),
  );
  return Number.isFinite(share) ? share : 0;
}

/** The foot pattern and its underlay together, against the same caps as one pattern. */
export function stackedLight(
  foot: VisualizerBudget,
  footScale: number,
  under: VisualizerBudget,
  underShare: number,
  presence: VisualizerPresence,
  width: number,
  height: number,
): LightBudget {
  return lightBudgetOf(
    {
      steadyInk: foot.steadyInk * footScale + under.steadyInk * underShare,
      flashArea: foot.flashArea + (underShare > 0 ? under.flashArea : 0),
      flashInk: foot.flashInk * footScale + under.flashInk * underShare,
    },
    width,
    height,
    presence,
  );
}
