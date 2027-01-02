import type { ComponentType } from 'react';
import type { SharedValue } from 'react-native-reanimated';

import type { Uv } from '../textures/surfaceModel';
import { BandMeter } from '../typesetting/BandMeter';
import { meterBudget } from '../typesetting/bandMeter';
import type { PrintArea } from '../typesetting/layout';
import type { BeatSharedValues } from '../typesetting/useBeatSharedValues';
import type { VisualizerBudget, VisualizerPresence } from './discipline';
import type { PatternState } from './patternState';
import { DEFAULT_PATTERN } from './patterns';
import type { Box, VisualizerKey } from './patterns';
import { fogBudget } from './patterns/fog';
import { FogPattern } from './patterns/FogPattern';
import { lanternBudget } from './patterns/lantern';
import { LanternPattern } from './patterns/LanternPattern';
import { landscapeBudget } from './patterns/landscape';
import { LandscapePattern } from './patterns/LandscapePattern';
import { meteorBudget } from './patterns/meteor';
import { MeteorPattern } from './patterns/MeteorPattern';
import { moireBudget } from './patterns/moire';
import { MoirePattern } from './patterns/MoirePattern';
import { moonpathBudget } from './patterns/moonpath';
import { MoonpathPattern } from './patterns/MoonpathPattern';
import { ringBudget } from './patterns/ring';
import { RingPattern } from './patterns/RingPattern';
import { rainBudget } from './patterns/rain';
import { RainPattern } from './patterns/RainPattern';
import { rippleBudget } from './patterns/ripple';
import { RipplePattern } from './patterns/RipplePattern';
import { shadowBudget } from './patterns/shadow';
import { ShadowPattern } from './patterns/ShadowPattern';
import { snowBudget } from './patterns/snow';
import { SnowPattern } from './patterns/SnowPattern';
import { squeezeBudget } from './patterns/squeeze';
import { SqueezePattern } from './patterns/SqueezePattern';
import { stringsBudget } from './patterns/strings';
import { StringsPattern } from './patterns/StringsPattern';
import { suminagashiBudget } from './patterns/suminagashi';
import { SuminagashiPattern } from './patterns/SuminagashiPattern';
import { stippleBudget } from './patterns/stipple';
import { StipplePattern } from './patterns/StipplePattern';
import { tatewakuBudget } from './patterns/tatewaku';
import { TatewakuPattern } from './patterns/TatewakuPattern';
import { waveBudget } from './patterns/wave';
import { WavePattern } from './patterns/WavePattern';

// The renderers of the visualizer patterns (design spec §9.1). Build 15a
// drew `bars` (the band meter as it was) and `bars-bold`; build 15b adds the
// rest here, one entry per pattern, each with its worst-case light budget so
// the brightness caps stay checked (see the registry tests). The first step
// of 15b (§9.5) added `wave`, `ripple` and the skeleton of `landscape`; the
// second adds `ring` and `tatewaku` (in `curtain`'s place) and finishes
// `landscape` and `bars-bold`. `stipple` followed with the pattern-bias fix
// (2026-12-09), so every key has an entry. A pattern without one would still
// be drawn as `bars` (planStageVisualizer; on the nameplate as its stand-in).

export interface PatternRendererProps {
  songSeed: number;
  /** The band at the foot of the print area, where a foot pattern draws. */
  row: { x: number; width: number; baseline: number };
  /** The print area, where a back pattern draws. */
  area: PrintArea | null;
  /** Where a back pattern on the synced stage must not draw (the line and its clearance). */
  clearance: Box | null;
  /** The type block casting the shadow, including the nameplate title. */
  typeBounds?: Box | null;
  /**
   * The opacity StageVisualizer already puts on the pattern's group (0.6 for
   * a back pattern on the synced stage). Told, not to be applied again: a
   * renderer draws its elements at their own opacity.
   */
  opacityScale: number;
  /** The lamp's centre (uv over the viewport): where a ring is born. */
  focus: SharedValue<Uv>;
  /** The stage's size, to turn `focus` into px. */
  viewport: { width: number; height: number };
  /** The patterns' running state, kept for the song across the stage kinds (patternState.ts). */
  state: PatternState;
  beat: BeatSharedValues;
  ink: SharedValue<string>;
  /**
   * The colour a beat's flash is drawn in. StageVisualizer passes the flash's
   * colour of build 15d-3 (link.ts flashAccentShare: between the ink and the
   * accent outside a surge, the accent at a full one), not the bare accent.
   */
  accent: SharedValue<string>;
  /** The ties to the type (link.ts, build 15d-3); without them a pattern answers the music only. */
  link?: PatternLink;
  reducedMotion: boolean;
  gain: number;
  /**
   * How strongly the stage shows the pattern (design spec §9.6): `plate` on
   * the nameplate (thicker, darker, a taller foot band), `standard` (the
   * default) everywhere else. It changes the look only, never the state.
   */
  presence?: VisualizerPresence;
  /**
   * The larger picture of the setting's `bold`: more elements, larger ones or
   * a wider travel, under the same caps. Like `presence`, the look only.
   */
  bold?: boolean;
  testIDPrefix: string;
}

/** What ties a back pattern to the type (link.ts). */
export interface PatternLink {
  /** The beat-driven swing's multiplier, 1 … REACH_MAX (a surge widens it; the song's end lets it go). */
  reach: SharedValue<number>;
  /** When the kime line on stage lands, on the stage clock; 0 for none. */
  kimeAtMs: SharedValue<number>;
  /** The stage clock (performance.now() basis), to tell when the landing is reached. */
  time: SharedValue<number>;
}

export interface PatternRenderer {
  Component: ComponentType<PatternRendererProps>;
  /** Its worst case at the standard presence (discipline.ts lightBudgetOf checks it against the caps). */
  budget: VisualizerBudget;
  /** Its worst case on the nameplate (checked against the nameplate's caps). */
  plateBudget: VisualizerBudget;
  /** The two worst cases of the `bold` picture, checked against the same caps. */
  boldBudget: VisualizerBudget;
  boldPlateBudget: VisualizerBudget;
}

function Bars({ row, beat, ink, reducedMotion, gain, presence, bold, testIDPrefix }: PatternRendererProps) {
  return (
    <BandMeter
      // Another number of rules is another row: its peaks' table starts anew.
      key={bold === true ? 'large' : 'row'}
      x={row.x}
      width={row.width}
      baseline={row.baseline}
      beat={beat}
      ink={ink}
      reducedMotion={reducedMotion}
      gain={gain}
      presence={presence}
      large={bold}
      testIDPrefix={testIDPrefix}
    />
  );
}

function BarsBold({ row, beat, ink, accent, reducedMotion, gain, presence, bold, testIDPrefix }: PatternRendererProps) {
  return (
    <BandMeter
      // Another number of rules is another row: its peaks' table starts anew.
      key={bold === true ? 'large' : 'row'}
      x={row.x}
      width={row.width}
      baseline={row.baseline}
      beat={beat}
      ink={ink}
      accent={accent}
      reducedMotion={reducedMotion}
      variant="bars-bold"
      gain={gain}
      presence={presence}
      large={bold}
      testIDPrefix={testIDPrefix}
    />
  );
}

/** An entry with its four worst cases: at each presence, the picture as it is and the `bold` one. */
function renderer(
  Component: ComponentType<PatternRendererProps>,
  budgetOf: (presence: VisualizerPresence, bold: boolean) => VisualizerBudget,
): PatternRenderer {
  return {
    Component,
    budget: budgetOf('standard', false),
    plateBudget: budgetOf('plate', false),
    boldBudget: budgetOf('standard', true),
    boldPlateBudget: budgetOf('plate', true),
  };
}

export const PATTERN_RENDERERS: Readonly<Partial<Record<VisualizerKey, PatternRenderer>>> = {
  bars: renderer(Bars, (presence, bold) => meterBudget('bars', presence, bold)),
  'bars-bold': renderer(BarsBold, (presence, bold) => meterBudget('bars-bold', presence, bold)),
  wave: renderer(WavePattern, (presence, bold) => waveBudget(undefined, presence, bold)),
  rain: renderer(RainPattern, rainBudget),
  lantern: renderer(LanternPattern, lanternBudget),
  ripple: renderer(RipplePattern, rippleBudget),
  suminagashi: renderer(SuminagashiPattern, suminagashiBudget),
  moire: renderer(MoirePattern, moireBudget),
  shadow: renderer(ShadowPattern, shadowBudget),
  squeeze: renderer(SqueezePattern, squeezeBudget),
  strings: renderer(StringsPattern, stringsBudget),
  snow: renderer(SnowPattern, snowBudget),
  fog: renderer(FogPattern, fogBudget),
  moonpath: renderer(MoonpathPattern, moonpathBudget),
  meteor: renderer(MeteorPattern, meteorBudget),
  stipple: renderer(StipplePattern, stippleBudget),
  tatewaku: renderer(TatewakuPattern, (presence, bold) => tatewakuBudget(undefined, undefined, presence, bold)),
  ring: renderer(RingPattern, (presence, bold) => ringBudget(undefined, undefined, presence, bold)),
  landscape: renderer(LandscapePattern, (presence, bold) => landscapeBudget(undefined, undefined, presence, bold)),
};

/** Whether the pattern has a renderer yet. */
export function isDrawable(key: VisualizerKey): boolean {
  return PATTERN_RENDERERS[key] !== undefined;
}

/** The pattern's renderer, or `bars`'s while it has none. */
export function rendererFor(key: VisualizerKey): PatternRenderer {
  return PATTERN_RENDERERS[key] ?? PATTERN_RENDERERS[DEFAULT_PATTERN]!;
}
