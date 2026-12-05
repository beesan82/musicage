import { Group } from '@shopify/react-native-skia';
import { useEffect, useReducer, useRef } from 'react';
import { useDerivedValue, useSharedValue } from 'react-native-reanimated';
import type { SharedValue } from 'react-native-reanimated';

import type { Uv } from '../textures/surfaceModel';
import type { PrintArea } from '../typesetting/layout';
import type { BeatSharedValues } from '../typesetting/useBeatSharedValues';
import { LINE_CUTOUT_EDGE } from './cutout';
import type { CutoutEdge, CutoutHole } from './cutout';
import { VIZ_GAIN } from './discipline';
import { LineCutout } from './LineCutout';
import { usePatternState } from './patternState';
import { crossfadeIn, lineClearance, PATTERN_CROSSFADE_MS, planStageVisualizer } from './patterns';
import type { Box, VisualizerKey, VisualizerStage } from './patterns';
import { isDrawable, rendererFor } from './registry';
import type { PatternRendererProps } from './registry';

/** Slack on the timer that drops the outgoing pattern after its crossfade, ms. */
const CROSSFADE_SLACK_MS = 80;
const NO_HOLES: readonly CutoutHole[] = [];

export interface StageVisualizerProps {
  stage: VisualizerStage;
  /** The song's chosen pattern; null until it is chosen (and on the clock). */
  songPattern: VisualizerKey | null;
  row: { x: number; width: number; baseline: number };
  area: PrintArea | null;
  /** The line on stage's bounds (the synced stage only): a back pattern keeps clear of them. */
  lineBounds: Box | null;
  /**
   * The cut-out's holes on the synced stage (cutout.ts): the arriving line's,
   * opening with its entrance, and the leaving line's, closing with its exit.
   */
  holes?: readonly CutoutHole[];
  /** The lamp's centre (uv): where a ring is born. */
  focus: SharedValue<Uv>;
  viewport: { width: number; height: number };
  beat: BeatSharedValues;
  ink: SharedValue<string>;
  accent: SharedValue<string>;
  /** The stage clock (performance.now() basis): the crossfade and the holes run on it. */
  time: SharedValue<number>;
  reducedMotion: boolean;
  /** Prefix of the pattern's testIDs; the outgoing pattern's are `leaving-${testIDPrefix}`. */
  testIDPrefix: string;
  /** The cut-out's edge (cutout.ts LINE_CUTOUT_EDGE unless a test says otherwise). */
  cutoutEdge?: CutoutEdge;
}

interface Shown {
  key: VisualizerKey;
  /** When it replaced another pattern on this stage, on the stage clock; null if it was the first. */
  sinceMs: number | null;
}

/**
 * The song's visualizer (design spec §9.1, §9.5 step 1): the pattern
 * planStageVisualizer gives the stage, drawn by its renderer (registry.tsx).
 *
 * The stage mounts one of these per song (keyed by the track), not per stage
 * kind, and it holds the patterns' running state (patternState.ts). So when
 * the synced stage rests between lines (`interlude`) the same renderer goes on
 * drawing with the same rings, the same stretch of land; when the clock comes
 * on for a quiet room the renderer gives way to `bars` and, when the song
 * comes back, a new one takes up the state where it was left.
 *
 * When the song's pattern arrives while a stage is up (it is chosen 8 s or
 * more into the song), the pattern on show hands over to it once, by a
 * PATTERN_CROSSFADE_MS crossfade on the UI thread; under reduced motion it is
 * swapped at once. A change of the stage kind swaps at once too (the stages'
 * own hand-over, as before build 15b), never by a crossfade.
 *
 * A back pattern behind the synced line is drawn inside LineCutout, which
 * keeps it clear of the line (E3 + M3, or E2 + M1, decision 6). The cut-out
 * wraps every pattern in the same tree, so it never remounts one.
 */
export function StageVisualizer({
  stage,
  songPattern,
  row,
  area,
  lineBounds,
  holes = NO_HOLES,
  focus,
  viewport,
  beat,
  ink,
  accent,
  time,
  reducedMotion,
  testIDPrefix,
  cutoutEdge = LINE_CUTOUT_EDGE,
}: StageVisualizerProps) {
  const plan = planStageVisualizer(stage, songPattern, isDrawable);
  const state = usePatternState();
  const shownRef = useRef<Shown>({ key: plan.key, sinceMs: null });
  const stageRef = useRef<VisualizerStage>(stage);
  const leavingRef = useRef<{ key: VisualizerKey; atMs: number } | null>(null);
  if (shownRef.current.key !== plan.key) {
    // Only the song's pattern arriving on the same stage is a crossfade.
    const fade = !reducedMotion && stageRef.current === stage;
    const now = performance.now();
    leavingRef.current = fade ? { key: shownRef.current.key, atMs: now } : null;
    shownRef.current = { key: plan.key, sinceMs: fade ? now : null };
  }
  stageRef.current = stage;
  const leaving = leavingRef.current;
  const [, bump] = useReducer((n: number) => n + 1, 0);
  const leavingAtMs = leaving?.atMs ?? null;
  useEffect(() => {
    if (leavingAtMs === null) return undefined;
    const id = setTimeout(
      () => {
        // The crossfade is over: the outgoing pattern goes, and the incoming
        // one stands at its full opacity without following the clock.
        leavingRef.current = null;
        shownRef.current = { key: shownRef.current.key, sinceMs: null };
        bump();
      },
      Math.max(0, leavingAtMs + PATTERN_CROSSFADE_MS - performance.now()) + CROSSFADE_SLACK_MS,
    );
    return () => clearTimeout(id);
  }, [leavingAtMs]);

  const sinceMs = shownRef.current.sinceMs;
  const scale = plan.opacityScale;
  // The two opacities follow the stage clock only during a crossfade. A
  // derived value re-runs whenever a shared value its worklet captures
  // changes, whether or not the branch taken reads it, so outside a crossfade
  // (most of the stage's life, and always under reduced motion) they capture
  // a clock that never moves instead of `time`, which moves every frame.
  const still = useSharedValue(0);
  const fadeClock = sinceMs === null ? still : time;
  const incoming = useDerivedValue(
    () => (sinceMs === null ? 1 : crossfadeIn(fadeClock.value - sinceMs)) * scale,
    [sinceMs, scale],
  );
  const outgoing = useDerivedValue(
    () => (sinceMs === null ? 0 : 1 - crossfadeIn(fadeClock.value - sinceMs)),
    [sinceMs],
  );

  const clearance = plan.clearsLine && lineBounds !== null ? lineClearance(lineBounds) : null;
  const common: Omit<PatternRendererProps, 'testIDPrefix' | 'opacityScale'> = {
    row,
    area,
    clearance,
    focus,
    viewport,
    state,
    beat,
    ink,
    accent,
    reducedMotion,
    gain: VIZ_GAIN,
    // The nameplate's stronger look (§9.6). The outgoing pattern of a
    // crossfade is on the same stage, so it has the same presence.
    presence: plan.presence,
  };
  const Shown = rendererFor(plan.key).Component;
  const Leaving = leaving !== null ? rendererFor(leaving.key).Component : null;
  return (
    <>
      {Leaving !== null ? (
        <Group opacity={outgoing}>
          <Leaving {...common} clearance={null} opacityScale={1} testIDPrefix={`leaving-${testIDPrefix}`} />
        </Group>
      ) : null}
      <Group opacity={incoming} {...({ testID: `pattern-${testIDPrefix}-${plan.key}` } as object)}>
        <LineCutout
          active={plan.clearsLine}
          edge={cutoutEdge}
          holes={holes}
          time={time}
          testID={`cutout-${testIDPrefix}`}
        >
          <Shown {...common} opacityScale={scale} testIDPrefix={testIDPrefix} />
        </LineCutout>
      </Group>
    </>
  );
}
