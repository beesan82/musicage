import type { ComponentType } from 'react';
import type { SharedValue } from 'react-native-reanimated';

import type { Uv } from '../textures/surfaceModel';
import { BandMeter } from '../typesetting/BandMeter';
import { meterBudget } from '../typesetting/bandMeter';
import type { PrintArea } from '../typesetting/layout';
import type { BeatSharedValues } from '../typesetting/useBeatSharedValues';
import type { VisualizerBudget } from './discipline';
import type { PatternState } from './patternState';
import { DEFAULT_PATTERN } from './patterns';
import type { Box, VisualizerKey } from './patterns';
import { landscapeBudget } from './patterns/landscape';
import { LandscapePattern } from './patterns/LandscapePattern';
import { rippleBudget } from './patterns/ripple';
import { RipplePattern } from './patterns/RipplePattern';
import { waveBudget } from './patterns/wave';
import { WavePattern } from './patterns/WavePattern';

// The renderers of the visualizer patterns (design spec §9.1). Build 15a
// drew `bars` (the band meter as it was) and `bars-bold`; build 15b adds the
// rest here, one entry per pattern, each with its worst-case light budget so
// the brightness caps stay checked (see the registry tests). The first step
// of 15b (§9.5) adds `wave`, `ripple` and the skeleton of `landscape`. A
// pattern without an entry is drawn as `bars` (planStageVisualizer).

export interface PatternRendererProps {
  /** The band at the foot of the print area, where a foot pattern draws. */
  row: { x: number; width: number; baseline: number };
  /** The print area, where a back pattern draws. */
  area: PrintArea | null;
  /** Where a back pattern on the synced stage must not draw (the line and its clearance). */
  clearance: Box | null;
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
  accent: SharedValue<string>;
  reducedMotion: boolean;
  gain: number;
  testIDPrefix: string;
}

export interface PatternRenderer {
  Component: ComponentType<PatternRendererProps>;
  /** Its worst case on any stage (discipline.ts lightBudgetOf checks it against the caps). */
  budget: VisualizerBudget;
}

function Bars({ row, beat, ink, reducedMotion, gain, testIDPrefix }: PatternRendererProps) {
  return (
    <BandMeter
      x={row.x}
      width={row.width}
      baseline={row.baseline}
      beat={beat}
      ink={ink}
      reducedMotion={reducedMotion}
      gain={gain}
      testIDPrefix={testIDPrefix}
    />
  );
}

function BarsBold({ row, beat, ink, accent, reducedMotion, gain, testIDPrefix }: PatternRendererProps) {
  return (
    <BandMeter
      x={row.x}
      width={row.width}
      baseline={row.baseline}
      beat={beat}
      ink={ink}
      accent={accent}
      reducedMotion={reducedMotion}
      variant="bars-bold"
      gain={gain}
      testIDPrefix={testIDPrefix}
    />
  );
}

export const PATTERN_RENDERERS: Readonly<Partial<Record<VisualizerKey, PatternRenderer>>> = {
  bars: { Component: Bars, budget: meterBudget('bars') },
  'bars-bold': { Component: BarsBold, budget: meterBudget('bars-bold') },
  wave: { Component: WavePattern, budget: waveBudget() },
  ripple: { Component: RipplePattern, budget: rippleBudget() },
  landscape: { Component: LandscapePattern, budget: landscapeBudget() },
};

/** Whether the pattern has a renderer yet. */
export function isDrawable(key: VisualizerKey): boolean {
  return PATTERN_RENDERERS[key] !== undefined;
}

/** The pattern's renderer, or `bars`'s while it has none. */
export function rendererFor(key: VisualizerKey): PatternRenderer {
  return PATTERN_RENDERERS[key] ?? PATTERN_RENDERERS[DEFAULT_PATTERN]!;
}
