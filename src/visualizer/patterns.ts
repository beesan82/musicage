// The visualizer patterns (design spec §9.1, build 15): what answers the
// music on a stage, one pattern per stage at a time. A pattern is either a
// foot pattern, drawn in the band at the foot of the print area where the
// band meter has always stood, or a back pattern, a line drawing inside the
// print area above the texture and below the type.
//
// Which pattern a stage shows (§9.1 "舞台ごとの出し方", decided 2026-11-16):
// - the clock: always `bars`, the quiet default;
// - the nameplate: the song's pattern;
// - the lyric sheet: always `bars-bold`;
// - the synced stage: the song's pattern; a back pattern at 0.6 × its opacity
//   and never within LINE_CLEARANCE_PX of the line on stage;
// - the synced song's interlude or blank line (§9.4 decision 5, 2026-12-03):
//   the song's pattern still. A back pattern stays in the print area as on
//   the synced stage (and the clock is not shown); a foot pattern stays at
//   the foot under the clock the stage puts in the empty print area. A room
//   quiet for 4 s still gives way to the clock and its `bars`.
// Until a song's pattern is chosen (selectPattern.ts) it is `bars`. A pattern
// without a renderer yet (build 15b fills them in, see registry.tsx) is drawn
// as `bars`.
//
// Since 2027-01-02 a stage whose pattern here is a foot one because the clock
// or the sheet asks for it, or because the song's is not chosen yet, also has
// a back pattern under it (underlay.ts). What is said here is the stage's own
// pattern, which that one never replaces.
//
// The nameplate (design spec §9.6, 2026-12-05) differs in two ways: its
// pattern is drawn at the `plate` presence (discipline.ts: darker, thicker, a
// taller foot band), and a song's pattern without a renderer is drawn as its
// stand-in (NAMEPLATE_STAND_IN) rather than as `bars`. Since 2026-12-09 every
// pattern has its own renderer, which always comes first; the stand-in is
// kept as the fallback should one be missing.
//
// The setting "演出の強さ" (§9.1, 2026-12-28) gives each level a picture of its
// own: `subtle` draws no back pattern at all (the quiet `bars` at the foot
// takes its place), `normal` is the picture as it was, and `bold` draws every
// pattern larger, denser or moving wider (`bold` in the plan; each pattern's
// file has its own numbers) under the same light caps.

import { DEFAULT_INTENSITY, INTENSITY_GAIN, INTENSITY_OPACITY } from '../settings/intensity';
import type { Intensity } from '../settings/intensity';
import { VIZ_GAIN } from './discipline';
import type { VisualizerPresence } from './discipline';

/**
 * Every pattern of the first set, the default first. `tatewaku` (立涌, the
 * rising-steam stripes) took the place of `curtain` in build 15b step 2: the
 * curtain's 32 full-height rules could not be seen under the light cap (design
 * spec §9.1 "縦罫のカーテンの見送り"). `curtain` is no key any more.
 */
export const VISUALIZER_KEYS = [
  'bars',
  'bars-bold',
  'wave',
  'ripple',
  'rain',
  'lantern',
  'stipple',
  'squeeze',
  'tatewaku',
  'ring',
  'landscape',
  'moire',
  'suminagashi',
  'shadow',
  'strings',
  'snow',
  'fog',
  'moonpath',
  'meteor',
] as const;

export type VisualizerKey = (typeof VISUALIZER_KEYS)[number];

/**
 * The patterns that belong to a song's theme (design spec §9.1, build 42): only
 * a Muse score that names the theme may ask for one (preview/museScore.ts).
 * They are in no draw, no deck, not in the background strip and not among
 * Decisions' candidates, so without the Muse staging the app never shows one.
 */
export const THEME_PATTERNS: readonly VisualizerKey[] = ['meteor'];

/** Where a pattern draws: the band at the foot of the print area, or behind the type. */
export type VisualizerPlace = 'foot' | 'back';

export const VISUALIZER_PLACE: Readonly<Record<VisualizerKey, VisualizerPlace>> = {
  bars: 'foot',
  'bars-bold': 'foot',
  wave: 'foot',
  ripple: 'back',
  rain: 'back',
  lantern: 'back',
  stipple: 'back',
  squeeze: 'back',
  tatewaku: 'back',
  ring: 'back',
  landscape: 'back',
  moire: 'back',
  suminagashi: 'back',
  shadow: 'back',
  strings: 'back',
  snow: 'back',
  fog: 'back',
  moonpath: 'back',
  meteor: 'back',
};

/** The clock's pattern, and every song's until its own is chosen. */
export const DEFAULT_PATTERN: VisualizerKey = 'bars';
/** The lyric sheet's pattern, whatever the song's (decided 2026-11-16). */
export const SHEET_PATTERN: VisualizerKey = 'bars-bold';
/** A back pattern on the synced stage is drawn at this share of its opacity. */
export const SYNCED_BACK_OPACITY_SCALE = 0.6;
/** A back pattern on the synced stage keeps this far outside the line's bounds, px. */
export const LINE_CLEARANCE_PX = 16;
/**
 * On the nameplate, what is drawn for a pattern that has no renderer (design
 * spec §9.6): the drawn pattern nearest to it. Since the pattern-bias fix
 * (2026-12-09) every key has its own renderer, `stipple` included, so the
 * table is a safety net only: planStageVisualizer asks for the pattern's own
 * renderer first and turns to an entry here only while that is missing (and
 * the stand-in has one). `stipple` → `bars-bold` (the densest of the foot
 * patterns) stays as that net; the entries `ring` → `ripple` and `curtain` →
 * `wave` went in build 15b step 2.
 */
export const NAMEPLATE_STAND_IN: Readonly<Partial<Record<VisualizerKey, VisualizerKey>>> = {
  stipple: 'bars-bold',
};
/** The one crossfade from `bars` to the song's pattern, ms. */
export const PATTERN_CROSSFADE_MS = 1200;

/**
 * The stages a visualizer stands on. `interlude` is the synced song between
 * lines (an interlude or a blank line) while it goes on (decision 5).
 */
export type VisualizerStage = 'clock' | 'nameplate' | 'sheet' | 'synced' | 'interlude';

/** The pattern a stage asks for, before any fallback for a pattern not drawn yet. */
export function stagePatternKey(stage: VisualizerStage, songPattern: VisualizerKey | null): VisualizerKey {
  switch (stage) {
    case 'clock':
      return DEFAULT_PATTERN;
    case 'sheet':
      return SHEET_PATTERN;
    case 'nameplate':
    case 'synced':
    case 'interlude':
      return songPattern ?? DEFAULT_PATTERN;
  }
}

export interface StageVisualizerPlan {
  /** The pattern the stage asks for (what a song's choice says). */
  requested: VisualizerKey;
  /**
   * The pattern drawn: `requested`, or while it has no renderer `bars` (on the
   * nameplate, its stand-in). Under `subtle` a back pattern gives way to `bars`.
   */
  key: VisualizerKey;
  place: VisualizerPlace;
  /** How strongly it is drawn: `plate` on the nameplate, `standard` elsewhere. */
  presence: VisualizerPresence;
  /** Multiplies the pattern's own opacity (never above 1). */
  opacityScale: number;
  /** The gain it reads the bands at: VIZ_GAIN × the setting's factor. */
  gain: number;
  /** The pattern keeps clear of the line on stage (LINE_CLEARANCE_PX around its bounds). */
  clearsLine: boolean;
  /** The pattern is drawn as its larger picture, the one of the setting's `bold`. */
  bold: boolean;
}

/**
 * A stage's opacity share under the setting "演出の強さ", never above 1: at 1
 * a pattern stands at its own worst case, the one its light budget and the
 * opacity caps (discipline.ts) are checked for, so no setting can pass them.
 * `bold` therefore raises only what a stage dims: a back pattern on the synced
 * stage and in its interludes, 0.6 → 0.75.
 */
export function intensityOpacityScale(base: number, intensity: Intensity): number {
  return Math.min(1, base * INTENSITY_OPACITY[intensity]);
}

/**
 * What a stage draws: the stage's pattern (stagePatternKey), `bars` in its
 * place while it has no renderer (`drawable`), and on the synced stage a back
 * pattern dimmed and cut away around the line. Foot patterns everywhere keep
 * their own opacity and their place in the band. The nameplate draws a
 * pattern without a renderer as its stand-in, and whatever it draws at the
 * `plate` presence. The setting "演出の強さ" scales the opacity and the gain by
 * the same factors on every stage; besides, `subtle` leaves the back empty and
 * `bold` asks for the pattern's larger picture.
 */
export function planStageVisualizer(
  stage: VisualizerStage,
  songPattern: VisualizerKey | null,
  drawable: (key: VisualizerKey) => boolean,
  intensity: Intensity = DEFAULT_INTENSITY,
): StageVisualizerPlan {
  const requested = stagePatternKey(stage, songPattern);
  const standIn = stage === 'nameplate' ? NAMEPLATE_STAND_IN[requested] : undefined;
  const own = drawable(requested)
    ? requested
    : standIn !== undefined && drawable(standIn)
      ? standIn
      : DEFAULT_PATTERN;
  const key = intensity === 'subtle' && VISUALIZER_PLACE[own] === 'back' ? DEFAULT_PATTERN : own;
  const place = VISUALIZER_PLACE[key];
  // Between lines the back pattern keeps the synced stage's dimming (no jump
  // in brightness at each blank line) and its cut-out, which then only closes
  // the leaving line's hole.
  const behindLine = (stage === 'synced' || stage === 'interlude') && place === 'back';
  return {
    requested,
    key,
    place,
    presence: stage === 'nameplate' ? 'plate' : 'standard',
    opacityScale: intensityOpacityScale(behindLine ? SYNCED_BACK_OPACITY_SCALE : 1, intensity),
    gain: VIZ_GAIN * INTENSITY_GAIN[intensity],
    clearsLine: behindLine,
    bold: intensity === 'bold',
  };
}

/**
 * Whether the synced song's interlude puts the clock in the empty print area
 * (decision 5): yes under a foot pattern (and `bars` before the song's is
 * chosen), no under a back pattern, which keeps the print area. Under `subtle`
 * there is never a back pattern, so the clock always comes.
 */
export function interludeShowsClock(
  songPattern: VisualizerKey | null,
  drawable: (key: VisualizerKey) => boolean,
  intensity: Intensity = DEFAULT_INTENSITY,
): boolean {
  return planStageVisualizer('interlude', songPattern, drawable, intensity).place === 'foot';
}

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The line's bounds grown by LINE_CLEARANCE_PX on every side: a back pattern draws nothing inside. */
export function lineClearance(bounds: Box, margin: number = LINE_CLEARANCE_PX): Box {
  return {
    x: bounds.x - margin,
    y: bounds.y - margin,
    width: bounds.width + margin * 2,
    height: bounds.height + margin * 2,
  };
}

/** Whether a point of a back pattern may be drawn: outside the clearance (always, without one). */
export function clearOfLine(clearance: Box | null, x: number, y: number): boolean {
  'worklet';
  if (clearance === null) return true;
  return (
    x < clearance.x ||
    x > clearance.x + clearance.width ||
    y < clearance.y ||
    y > clearance.y + clearance.height
  );
}

/** The incoming pattern's opacity share `elapsedMs` into the crossfade (0..1, linear). */
export function crossfadeIn(elapsedMs: number): number {
  'worklet';
  if (!(elapsedMs > 0)) return 0;
  return elapsedMs >= PATTERN_CROSSFADE_MS ? 1 : elapsedMs / PATTERN_CROSSFADE_MS;
}
