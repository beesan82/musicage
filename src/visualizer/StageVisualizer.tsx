import { Group } from '@shopify/react-native-skia';
import { useCallback, useEffect, useMemo, useReducer, useRef } from 'react';
import type { ReactNode } from 'react';
import { interpolateColor, useDerivedValue, useFrameCallback, useSharedValue } from 'react-native-reanimated';
import type { FrameInfo, SharedValue } from 'react-native-reanimated';

import { DEFAULT_INTENSITY } from '../settings/intensity';
import type { Intensity } from '../settings/intensity';
import type { Uv } from '../textures/surfaceModel';
import type { PrintArea } from '../typesetting/layout';
import { NO_FORCE } from '../typesetting/stageForce';
import type { StageForce } from '../typesetting/stageForce';
import type { BeatSharedValues } from '../typesetting/useBeatSharedValues';
import { LINE_CUTOUT_EDGE } from './cutout';
import type { CutoutEdge, CutoutHole } from './cutout';
import type { VisualizerBudget, VisualizerPresence } from './discipline';
import { follow } from './follow';
import { LineCutout } from './LineCutout';
import { flashAccentShare, HANDOVER_WAIT_MAX_MS, handoverDue, heldReach, linkStrength, surgeReach } from './link';
import type { PendingHandover } from './link';
import { usePatternState } from './patternState';
import {
  crossfadeIn,
  intensityOpacityScale,
  lineClearance,
  PATTERN_CROSSFADE_MS,
  planStageVisualizer,
  VISUALIZER_PLACE,
} from './patterns';
import type { Box, VisualizerKey, VisualizerStage } from './patterns';
import { isDrawable, rendererFor } from './registry';
import type { PatternLink, PatternRenderer, PatternRendererProps } from './registry';
import { planUnderlay, UNDERLAY_FOOT_SCALE, UNDERLAY_TAU_MS, underlayOpacityShare } from './underlay';
import type { UnderlayPlan } from './underlay';

/** Slack on the timer that drops the outgoing pattern after its crossfade, ms. */
const CROSSFADE_SLACK_MS = 80;
/** How slowly the moment's dimming comes and goes, ms: never a flicker. */
const DIM_TAU_MS = 900;
const NO_HOLES: readonly CutoutHole[] = [];

export interface StageVisualizerProps {
  songSeed: number;
  stage: VisualizerStage;
  /** The song's chosen pattern; null until it is chosen (and on the clock of a song not recognised yet). */
  songPattern: VisualizerKey | null;
  /**
   * The owner's choice (null: the draw). When it changes, the back is swapped
   * in that render: no wait for the next line, no crossfade.
   */
  fixedPattern?: VisualizerKey | null;
  /** Told the pattern on stage, each time it changes; null when the visualizer goes. */
  onPatternShown?: (key: VisualizerKey | null) => void;
  row: { x: number; width: number; baseline: number };
  area: PrintArea | null;
  /** The line on stage's bounds (the synced stage only): a back pattern keeps clear of them. */
  lineBounds: Box | null;
  /** The nameplate title's bounds, used for projection on the floor. */
  titleBounds?: Box | null;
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
  /**
   * The line on the synced stage (its scene key); null elsewhere and between
   * lines. The song's pattern arriving mid-line waits for it to change
   * (link.ts handoverDue, build 15d-3).
   */
  lineKey?: string | null;
  /** When the kime line on stage lands (the end of its entrance), stage clock; null for none. */
  kimeAtMs?: number | null;
  /** When the song's end lets the ties go (link.ts songEndingFromMs), stage clock; null before it. */
  endingFromMs?: number | null;
  /**
   * The setting "演出の強さ", followed at once: the pattern's opacity and gain,
   * its larger picture (`bold`), and no back pattern at all (`subtle`).
   */
  intensity?: Intensity;
  /**
   * How hard the song's pattern answers at this moment (stageForce.ts, the
   * preview mode): factors inside the pattern's own caps. The underlay, which
   * no preview voice speaks for, keeps its own.
   */
  force?: StageForce;
}

/** A pattern's worst case as the stage draws it. */
function budgetAt(renderer: PatternRenderer, presence: VisualizerPresence, bold: boolean): VisualizerBudget {
  if (presence === 'plate') return bold ? renderer.boldPlateBudget : renderer.plateBudget;
  return bold ? renderer.boldBudget : renderer.budget;
}

interface UnderlayProps {
  /** The underlay's opacity while the room has sound (underlay.ts underlayOpacityShare). */
  share: number;
  silence: SharedValue<number>;
  /** When it began to go out with its foot pattern, on `clock`; null while it stays. */
  leavingFromMs: number | null;
  clock: SharedValue<number>;
  testID: string;
  children: ReactNode;
}

/** The underlay's group: there with the sound, gone in silence, by one follower on the UI thread. */
function Underlay({ share, silence, leavingFromMs, clock, testID, children }: UnderlayProps) {
  const heard = useSharedValue(silence.value >= 0.5 ? 0 : 1);
  const onFrame = useCallback(
    (info: FrameInfo) => {
      'worklet';
      const target = silence.value >= 0.5 ? 0 : 1;
      // Settled: nothing is written, so nothing below is derived again.
      if (heard.value === target) return;
      heard.value = follow(heard.value, target, info.timeSincePreviousFrame ?? 0, UNDERLAY_TAU_MS);
    },
    [heard, silence],
  );
  useFrameCallback(onFrame);
  const opacity = useDerivedValue(
    () => share * heard.value * (leavingFromMs === null ? 1 : 1 - crossfadeIn(clock.value - leavingFromMs)),
    [share, leavingFromMs],
  );
  return (
    <Group opacity={opacity} {...({ testID } as object)}>
      {children}
    </Group>
  );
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
 * swapped at once. So is any pattern when the owner makes another choice in
 * the background strip (`fixedPattern`), also in the middle of a line. A
 * change of the stage kind swaps at once too (the stages' own hand-over, as
 * before build 15b), never by a crossfade.
 *
 * A back pattern behind the synced line is drawn inside LineCutout, which
 * keeps it clear of the line (E3 + M3, or E2 + M1, decision 6). The cut-out
 * wraps every pattern in the same tree, so it never remounts one.
 *
 * Build 15d-3 ties the back to the type (link.ts): the song's pattern that
 * arrives mid-line on the synced stage waits for the next line; a surge
 * widens the back's beat-driven swing (`link.reach`); the kime line's landing
 * is answered once (`link.kimeAtMs`); the flash is drawn between the ink and
 * the accent by the surge; at the song's end the ties let go.
 *
 * Under a foot pattern that has nothing behind the type (the clock, the lyric
 * sheet, any stage until the song's pattern is chosen) a back pattern is drawn
 * as the underlay (underlay.ts, 2027-01-02), so there is always something in
 * the print area that answers the music. It goes when the room is silent, and
 * it runs on the same state, so a song that turns out to be `ripple` keeps the
 * rings already out. Under reduced motion there is none.
 */
export function StageVisualizer({
  songSeed,
  stage,
  songPattern,
  fixedPattern = null,
  onPatternShown,
  row,
  area,
  lineBounds,
  titleBounds = null,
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
  lineKey = null,
  kimeAtMs = null,
  endingFromMs = null,
  intensity = DEFAULT_INTENSITY,
  force = NO_FORCE,
}: StageVisualizerProps) {
  // The song's pattern takes the stage on a line change (link.ts, 15d-3): one
  // that arrives while a line is on the synced stage is held back until the
  // next line (or HANDOVER_WAIT_MAX_MS), then hands over as before. The
  // owner's own pick is not held back: they are watching the stage for it.
  const choiceRef = useRef<VisualizerKey | null>(fixedPattern);
  const picked = choiceRef.current !== fixedPattern;
  choiceRef.current = fixedPattern;
  const appliedRef = useRef<VisualizerKey | null>(songPattern);
  const pendingRef = useRef<(PendingHandover & { key: VisualizerKey | null }) | null>(null);
  // A pattern that arrives together with a new line (a Muse scene at its
  // section's head, design spec §12) is already on a line change.
  const lineRef = useRef(lineKey);
  const withLine = lineRef.current !== lineKey;
  lineRef.current = lineKey;
  if (songPattern !== appliedRef.current) {
    const now = performance.now();
    let pending = pendingRef.current;
    if (pending === null || pending.key !== songPattern) {
      pending = { key: songPattern, lineKey: withLine ? null : lineKey, sinceMs: now };
      pendingRef.current = pending;
    }
    if (picked || songPattern === null || handoverDue(stage, lineKey, pending, now)) {
      appliedRef.current = songPattern;
      pendingRef.current = null;
    }
  } else {
    pendingRef.current = null;
  }
  const pendingSinceMs = pendingRef.current?.sinceMs ?? null;
  const plan = planStageVisualizer(stage, appliedRef.current, isDrawable, intensity);
  const underlay = reducedMotion
    ? null
    : planUnderlay(stage, appliedRef.current, fixedPattern, isDrawable, intensity);
  const state = usePatternState();
  const shownRef = useRef<Shown>({ key: plan.key, sinceMs: null });
  const stageRef = useRef<VisualizerStage>(stage);
  const leavingRef = useRef<{
    key: VisualizerKey;
    atMs: number;
    under: UnderlayPlan | null;
    /** What it was dimmed by over its underlay: it fades out from there. */
    footScale: number;
  } | null>(null);
  const underRef = useRef<UnderlayPlan | null>(underlay);
  const underBefore = underRef.current;
  underRef.current = underlay;
  if (shownRef.current.key !== plan.key) {
    const previous = shownRef.current.key;
    // A pick is answered at once. Otherwise only a foot pattern fades out: the
    // outgoing pattern is drawn without the cut-out and the synced stage's
    // dimming, so a back pattern replaced mid-song would run over the line.
    const fade =
      !picked && !reducedMotion && stageRef.current === stage && VISUALIZER_PLACE[previous] === 'foot';
    const now = performance.now();
    // The underlay goes with the foot pattern it lay under, unless the
    // incoming pattern is the same one: two of it would run one state twice.
    const under = underlay === null && underBefore?.key !== plan.key ? underBefore : null;
    const footScale = underBefore !== null ? UNDERLAY_FOOT_SCALE[stage] : 1;
    leavingRef.current = fade ? { key: previous, atMs: now, under, footScale } : null;
    shownRef.current = { key: plan.key, sinceMs: fade ? now : null };
  }
  stageRef.current = stage;
  // What the strip marks as on stage: the chosen background, even where it
  // lies under the stage's own foot pattern. The stand-in underlay is nobody's choice.
  const shownKey = underlay?.chosen === true ? underlay.key : plan.key;
  useEffect(() => {
    onPatternShown?.(shownKey);
  }, [onPatternShown, shownKey]);
  useEffect(
    () => () => {
      onPatternShown?.(null);
    },
    [onPatternShown],
  );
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
  useEffect(() => {
    // A song's pattern held back for a line change that does not come (a
    // long line) takes the stage when the wait is over.
    if (pendingSinceMs === null) return undefined;
    const id = setTimeout(
      bump,
      Math.max(0, pendingSinceMs + HANDOVER_WAIT_MAX_MS - performance.now()) + CROSSFADE_SLACK_MS,
    );
    return () => clearTimeout(id);
  }, [pendingSinceMs]);

  // The ties to the type (link.ts, 15d-3). How strongly they hold follows the
  // stage clock only once the song's end is known (as the crossfade does,
  // so the rest of the song costs no per-frame derivation for it).
  const still = useSharedValue(0);
  const linkClock = endingFromMs === null ? still : time;
  const linkHold = useDerivedValue(
    () => (endingFromMs === null ? 1 : linkStrength(linkClock.value, endingFromMs)),
    [endingFromMs],
  );
  const { reachMin, reachMax, dim: dimTo } = force;
  const reach = useDerivedValue(
    () => heldReach(surgeReach(beat.surge.value, linkHold.value), reachMin, reachMax, linkHold.value),
    [beat, reachMin, reachMax],
  );
  // The moment's dimming. The follower runs from the first time it is asked
  // for; until then (and always without the preview mode) it is off.
  const dim = useSharedValue(1);
  const dimmedRef = useRef(false);
  if (dimTo !== 1) dimmedRef.current = true;
  const dims = dimmedRef.current;
  const onDimFrame = useCallback(
    (info: FrameInfo) => {
      'worklet';
      if (dim.value === dimTo) return;
      dim.value = follow(dim.value, dimTo, info.timeSincePreviousFrame ?? 0, DIM_TAU_MS);
    },
    [dim, dimTo],
  );
  const dimFrame = useFrameCallback(onDimFrame, dims);
  useEffect(() => {
    dimFrame.setActive(dims);
  }, [dimFrame, dims]);
  // The flash's colour: between the ink and the accent by the surge (the
  // accent itself at a full one); only the colour, never the opacity.
  const flashColor = useDerivedValue(() => {
    const share = flashAccentShare(beat.surge.value, linkHold.value);
    return share >= 1 ? accent.value : interpolateColor(share, [0, 1], [ink.value, accent.value]);
  }, [beat]);
  const kimeAt = useSharedValue(0);
  useEffect(() => {
    // Written once per kime line; 0 clears it (the next line is not one).
    kimeAt.value = kimeAtMs !== null && Number.isFinite(kimeAtMs) && !reducedMotion ? kimeAtMs : 0;
  }, [kimeAt, kimeAtMs, reducedMotion]);
  const link = useMemo<PatternLink>(() => ({ reach, kimeAtMs: kimeAt, time }), [kimeAt, reach, time]);

  const sinceMs = shownRef.current.sinceMs;
  const scale = plan.opacityScale * (underlay !== null ? UNDERLAY_FOOT_SCALE[stage] : 1);
  // The outgoing pattern is always a foot pattern, which no stage dims but for its underlay.
  const leavingScale = intensityOpacityScale(1, intensity) * (leaving?.footScale ?? 1);
  // The two opacities follow the stage clock only during a crossfade. A
  // derived value re-runs whenever a shared value its worklet captures
  // changes, whether or not the branch taken reads it, so outside a crossfade
  // (most of the stage's life, and always under reduced motion) they capture
  // a clock that never moves instead of `time`, which moves every frame
  // (`still`, above).
  const fadeClock = sinceMs === null ? still : time;
  const incoming = useDerivedValue(
    () => (sinceMs === null ? 1 : crossfadeIn(fadeClock.value - sinceMs)) * scale * dim.value,
    [sinceMs, scale],
  );
  const outgoing = useDerivedValue(
    () => (sinceMs === null ? 0 : 1 - crossfadeIn(fadeClock.value - sinceMs)) * leavingScale,
    [sinceMs, leavingScale],
  );

  const clearance = plan.clearsLine && lineBounds !== null ? lineClearance(lineBounds) : null;
  const common: Omit<PatternRendererProps, 'testIDPrefix' | 'opacityScale'> = {
    songSeed,
    row,
    area,
    clearance,
    typeBounds: stage === 'nameplate' ? titleBounds : lineBounds,
    focus,
    viewport,
    state,
    beat,
    ink,
    // The flash is drawn in the flash's colour (15d-3), not the bare accent.
    accent: flashColor,
    link,
    reducedMotion,
    gain: plan.gain,
    // The nameplate's stronger look (§9.6). The outgoing pattern of a
    // crossfade is on the same stage, so it has the same presence.
    presence: plan.presence,
    bold: plan.bold,
  };
  const Shown = rendererFor(plan.key).Component;
  const Leaving = leaving !== null ? rendererFor(leaving.key).Component : null;
  // The underlay on stage, or the one going out with its foot pattern.
  const under = underlay ?? leaving?.under ?? null;
  const Under = under !== null ? rendererFor(under.key).Component : null;
  const underBehindLine = stage === 'synced' || stage === 'interlude';
  const underShare =
    under === null
      ? 0
      : underlayOpacityShare(
          stage,
          budgetAt(rendererFor(underlay !== null ? plan.key : leaving!.key), plan.presence, plan.bold),
          underlay !== null ? scale : leavingScale,
          budgetAt(rendererFor(under.key), plan.presence, plan.bold),
          plan.presence,
          intensity,
          viewport.width,
          viewport.height,
        );
  return (
    <>
      {under !== null && Under !== null ? (
        <Underlay
          key={under.key}
          share={underShare}
          silence={beat.silence}
          leavingFromMs={underlay === null ? leavingAtMs : null}
          clock={underlay === null ? fadeClock : still}
          testID={`under-pattern-${testIDPrefix}-${under.key}`}
        >
          <LineCutout
            active={underBehindLine}
            edge={cutoutEdge}
            holes={holes}
            time={time}
            testID={`under-cutout-${testIDPrefix}`}
          >
            <Under
              {...common}
              clearance={underBehindLine && lineBounds !== null ? lineClearance(lineBounds) : null}
              opacityScale={underShare}
              testIDPrefix={`under-${testIDPrefix}`}
            />
          </LineCutout>
        </Underlay>
      ) : null}
      {Leaving !== null ? (
        <Group opacity={outgoing}>
          <Leaving {...common} clearance={null} opacityScale={leavingScale} testIDPrefix={`leaving-${testIDPrefix}`} />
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
          <Shown {...common} gain={plan.gain * force.back} opacityScale={scale} testIDPrefix={testIDPrefix} />
        </LineCutout>
      </Group>
    </>
  );
}
