import { Group, Line, Points, Rect, Text } from '@shopify/react-native-skia';
import type { SkFont, Transforms3d } from '@shopify/react-native-skia';
import type { ReactNode } from 'react';
import { useEffect, useReducer } from 'react';
import { useDerivedValue, useSharedValue } from 'react-native-reanimated';
import type { SharedValue } from 'react-native-reanimated';

import { derivePulse } from './motion';
import type { BeatSharedValues } from './useBeatSharedValues';
import {
  beatBreathScale,
  COLOPHON_OPACITY,
  colophonGlyphOpacity,
  colophonTypingMs,
  CONDENSE_RULE_WIDTH,
  condenseRule,
  FURIN_THREAD_FADE_MS,
  FURIN_THREAD_WIDTH,
  furinAngleDeg,
  furinThreadLeavingOpacity,
  furinThreadOpacity,
  SEIGAIHA_SPREAD_MS,
  SEIGAIHA_STROKE,
  seigaihaRankOpacity,
  seigaihaSegments,
  KAKEJIKU_FAR,
  KAKEJIKU_KNOB_HEIGHT,
  KAKEJIKU_KNOB_WIDTH,
  KAKEJIKU_ROD_FADE_MS,
  KAKEJIKU_ROD_HEIGHT,
  KAKEJIKU_ROD_OVERHANG,
  scrollRevealEdge,
  kakejikuRodOpacity,
  scrollRodPosition,
  underGrowRule,
  UNDER_GROW_MS,
  UNDER_RULE_OPACITY,
  underLiftFrame,
  underSinkFrame,
  toDotOpacity,
  UNDER_LIFT_DRAW_MS,
  UNDER_LIFT_RISE_MS,
  UNDER_LIFT_FADE_MS,
  PROOF_SLASH_WIDTH,
  proofMarksOpacity,
  proofStrokeProgress,
} from './lineParts';
import type { Box, Colophon, FurinThread, ProofSlash, RevealAxis, Seigaiha } from './lineParts';

// What the build 15c line parts draw besides the glyphs (design spec §9.2):
// the hanging scroll's reveal and rod, the proof slashes, the rule a line
// folds into. The geometry and timing are lineParts.ts; like it, these are
// reimplementations after JIZURA part designs (wzKakejiku, tzProofDelete,
// tzCondense; 852wa, MIT License), not copies.
//
// The second half of the first wave is here too: the wind chime's swing and
// thread (wzFurin, the hold), the colophon (tyColophon), the seigaiha in the
// far corner (seigaiha) and the beat-breath camera (xqBeatBreath).
//
// Everything is derived on the UI thread from the stage clock; none of it
// re-renders per frame, and none of it reads the ear. The camera alone rides
// the beat (its pulse, never the loudness).

// Skia's component types omit testID; it is only read by tests under the Skia mock.
const tid = (id: string) => ({ testID: id }) as object;

/** Slack on the timer that stops the scroll following the clock, ms. */
const SETTLE_SLACK_MS = 80;
/**
 * The reveal's clip, in a frame whose y = 0 is the reveal line: everything
 * above the line. Static; the frame moves (see KakejikuReveal).
 */
const ABOVE_THE_LINE = {
  rect: { x: -KAKEJIKU_FAR, y: -2 * KAKEJIKU_FAR, width: 2 * KAKEJIKU_FAR, height: 2 * KAKEJIKU_FAR },
  rx: 0,
  ry: 0,
};

const LEFT_OF_LINE = {
  rect: { x: -2 * KAKEJIKU_FAR, y: -KAKEJIKU_FAR, width: 2 * KAKEJIKU_FAR, height: 2 * KAKEJIKU_FAR },
  rx: 0,
  ry: 0,
};

function axisTranslation(axis: RevealAxis, distance: number): Transforms3d {
  'worklet';
  return axis === 'x' ? [{ translateX: distance }] : [{ translateY: distance }];
}

function useEntranceClock(time: SharedValue<number>, settleAtMs: number, reducedMotion: boolean) {
  const [, bump] = useReducer((n: number) => n + 1, 0);
  const moving = !reducedMotion && settleAtMs > performance.now();
  useEffect(() => {
    if (!moving) return undefined;
    const id = setTimeout(bump, Math.max(0, settleAtMs - performance.now()) + SETTLE_SLACK_MS);
    return () => clearTimeout(id);
  }, [moving, settleAtMs]);
  // A clock past the whole entrance: the line stands revealed, the rod gone.
  const still = useSharedValue(Number.POSITIVE_INFINITY);
  return { moving, clock: moving ? time : still };

}

export interface ScrollRevealProps {
  axis: RevealAxis;
  /** The line's block. */
  bounds: Box;
  /** The stage clock (performance.now() basis). */
  time: SharedValue<number>;
  /** When the entrance starts (its landing when it is anchored to a beat head), on the stage clock. */
  startMs: number;
  /** How long the rod rolls (motion.ts `entranceDurationMs('kakejiku', …)`). */
  durationMs: number;
  accent: SharedValue<string>;
  /** The line stands revealed from the start, with no rod. */
  reducedMotion: boolean;
  /** The line's layers: they show only where the rod has passed. */
  children: ReactNode;
}

/**
 * kakejiku (design spec §9.2 item 1): the line is let down like a hanging
 * scroll. An accent rod with a small knob on each end appears at the top of
 * the block and rolls down, decelerating; the line shows only above it (a
 * clip: the glyphs do not move). At the foot the rod stops and fades.
 *
 * The clip is a static rect in a frame that rides the reveal line, with the
 * children moved back by the same amount, so only two transforms change per
 * frame. Once the rod has faded they read a clock that never moves (the
 * line then costs nothing per frame), and the tree is the same throughout,
 * so the line's layers are never remounted.
 */
export function ScrollReveal({
  axis,
  bounds,
  time,
  startMs,
  durationMs,
  accent,
  reducedMotion,
  children,
}: ScrollRevealProps) {
  const settleAtMs = startMs + durationMs + KAKEJIKU_ROD_FADE_MS;
  const { moving, clock } = useEntranceClock(time, settleAtMs, reducedMotion);
  const { x: bx, y: by, width: bw, height: bh } = bounds;
  const edge = useDerivedValue(
    () => scrollRevealEdge(bounds, axis, clock.value - startMs, durationMs),
    [bounds, axis, clock, startMs, durationMs],
  );
  const frame = useDerivedValue(() => axisTranslation(axis, edge.value), [axis, edge]);
  const back = useDerivedValue(() => axisTranslation(axis, -edge.value), [axis, edge]);
  const rod = useDerivedValue(
    () => axisTranslation(axis, scrollRodPosition(bounds, axis, clock.value - startMs, durationMs)),
    [bounds, axis, clock, startMs, durationMs],
  );
  const rodOpacity = useDerivedValue<number>(
    () => kakejikuRodOpacity(clock.value - startMs, durationMs),
    [clock, startMs, durationMs],
  );

  const horizontalRoll = axis === 'x';
  const name = horizontalRoll ? 'unroll' : 'kakejiku';
  const rodLeft = horizontalRoll ? by : bx - KAKEJIKU_ROD_OVERHANG;
  const rodRight = horizontalRoll ? by + bh : bx + bw + KAKEJIKU_ROD_OVERHANG;
  return (
    <>
      <Group transform={frame} {...tid(`${name}-frame`)}>
        <Group clip={horizontalRoll ? LEFT_OF_LINE : ABOVE_THE_LINE} {...tid(`${name}-clip`)}>
          <Group transform={back}>{children}</Group>
        </Group>
      </Group>
      {moving ? (
        // The rod, in a frame whose y = 0 is its centre line.
        <Group transform={rod} opacity={rodOpacity} {...tid(`${name}-rod`)}>
          <Rect
            x={horizontalRoll ? -KAKEJIKU_ROD_HEIGHT / 2 : rodLeft}
            y={horizontalRoll ? rodLeft : -KAKEJIKU_ROD_HEIGHT / 2}
            width={horizontalRoll ? KAKEJIKU_ROD_HEIGHT : rodRight - rodLeft}
            height={horizontalRoll ? rodRight - rodLeft : KAKEJIKU_ROD_HEIGHT}
            color={accent}
            {...tid(`${name}-rod-bar`)}
          />
          {!horizontalRoll && [rodLeft - KAKEJIKU_KNOB_WIDTH, rodRight].map((x, i) => (
            <Rect
              key={i}
              x={x}
              y={-KAKEJIKU_KNOB_HEIGHT / 2}
              width={KAKEJIKU_KNOB_WIDTH}
              height={KAKEJIKU_KNOB_HEIGHT}
              color={accent}
              {...tid(`kakejiku-rod-knob-${i}`)}
            />
          ))}
        </Group>
      ) : null}
    </>
  );
}

type UnderGrowProps = Pick<ScrollRevealProps, 'bounds' | 'time' | 'startMs' | 'reducedMotion'> & {
  ink: string;
};

export function UnderGrow({ bounds, time, startMs, ink, reducedMotion }: UnderGrowProps) {
  const { clock } = useEntranceClock(time, startMs + UNDER_GROW_MS, reducedMotion);
  const rect = useDerivedValue(() => underGrowRule(bounds, clock.value - startMs), [bounds, clock, startMs]);
  const opacity = useDerivedValue(
    () => clock.value >= startMs ? UNDER_RULE_OPACITY : 0,
    [clock, startMs],
  );
  return <Rect rect={rect} color={ink} opacity={opacity} {...tid('under-grow-rule')} />;
}

type UnderLiftProps = Omit<ScrollRevealProps, 'durationMs' | 'accent'> & {
  ink: SharedValue<string> | string;
  grows?: boolean;
  leavingMs?: number;
  ruleAtExit?: number;
};

export function UnderLift({
  bounds, axis, time, startMs, ink, reducedMotion, grows, leavingMs, ruleAtExit, children,
}: UnderLiftProps) {
  const landMs = UNDER_LIFT_DRAW_MS + UNDER_LIFT_RISE_MS;
  const settleAt = startMs + (leavingMs ?? (landMs + (grows ? UNDER_GROW_MS : UNDER_LIFT_FADE_MS)));
  const { moving, clock } = useEntranceClock(time, settleAt, reducedMotion);
  const fromRight = axis === 'x';
  const edge = bounds[axis] + (fromRight ? bounds.width : bounds.height);
  const state = useDerivedValue(() => leavingMs === undefined
    ? underLiftFrame(bounds, axis, clock.value - startMs, grows)
    : underSinkFrame(bounds, axis, clock.value - startMs, leavingMs, ruleAtExit),
  [bounds, axis, clock, startMs, grows, leavingMs, ruleAtExit]);
  // Release the clip at landing so later holds and shadows are free to cross the rule.
  const mask = useDerivedValue(() => {
    const limit = leavingMs === undefined && clock.value - startMs >= landMs ? KAKEJIKU_FAR : edge;
    return {
      x: -KAKEJIKU_FAR,
      y: -KAKEJIKU_FAR,
      width: fromRight ? KAKEJIKU_FAR + limit : 2 * KAKEJIKU_FAR,
      height: fromRight ? 2 * KAKEJIKU_FAR : KAKEJIKU_FAR + limit,
    };
  }, [clock, startMs, landMs, edge, fromRight, leavingMs]);
  const visible = useDerivedValue(() => {
    const elapsed = clock.value - startMs;
    return leavingMs === undefined ? Number(elapsed > UNDER_LIFT_DRAW_MS) : Number(elapsed < 0.75 * leavingMs);
  }, [clock, startMs, leavingMs]);
  const lift = useDerivedValue(() => axisTranslation(axis, state.value.offset), [axis, state]);
  const ruleScale = useDerivedValue<Transforms3d>(
    () => fromRight ? [{ scaleY: state.value.ruleScale }] : [{ scaleX: state.value.ruleScale }],
    [fromRight, state],
  );
  const ruleOpacity = useDerivedValue(() => state.value.opacity, [state]);
  return (
    <>
      <Group clip={mask} opacity={visible} {...tid(leavingMs === undefined ? 'under-lift-clip' : 'under-sink-clip')}>
        <Group transform={lift}>{children}</Group>
      </Group>
      {(moving || grows) && (
        <Group origin={{ x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 }} transform={ruleScale}>
          <Rect
            x={fromRight ? edge : bounds.x}
            y={fromRight ? bounds.y : edge}
            width={fromRight ? 1 : bounds.width}
            height={fromRight ? bounds.height : 1}
            color={ink}
            opacity={ruleOpacity}
            {...tid(leavingMs === undefined ? 'under-lift-rule' : 'under-sink-rule')}
          />
        </Group>
      )}
    </>
  );
}

interface ExitDotsProps {
  centers: { x: number; y: number }[];
  time: SharedValue<number>;
  startMs: number;
  durationMs: number;
  ink: SharedValue<string>;
}

export function ExitDots({ centers, time, startMs, durationMs, ink }: ExitDotsProps) {
  const opacity = useDerivedValue(() => toDotOpacity(time.value - startMs, durationMs), [time, startMs, durationMs]);
  return <Points points={centers} mode="points" strokeCap="round" strokeWidth={2} color={ink} opacity={opacity} {...tid('exit-dots')} />;
}

export interface ProofDeleteMarksProps {
  /** One slash per glyph of the leaving line (lineParts.ts `proofSlashes`). */
  slashes: readonly ProofSlash[];
  /** The stage clock. */
  time: SharedValue<number>;
  /** When the exit began, on the stage clock. */
  startMs: number;
  /** The exit's length (motion.ts `exitDurationMs(…, 'proof-delete')`). */
  durationMs: number;
  accent: SharedValue<string>;
}

/**
 * proof-delete (design spec §9.2 item 2): the proof-reader's slashes over a
 * leaving line. From the head of the line a thin accent slash is drawn across
 * each glyph, upper right to lower left, at a fixed short step (a few glyphs
 * at a time on a long line); the glyph fades under it (motion.ts). The slashes
 * stay, then fade together at the end. Thin, never flashing.
 *
 * Mounted only for the length of the exit, so it follows the clock throughout.
 */
export function ProofDeleteMarks({ slashes, time, startMs, durationMs, accent }: ProofDeleteMarksProps) {
  const opacity = useDerivedValue<number>(
    () => proofMarksOpacity(time.value - startMs, durationMs),
    [time, startMs, durationMs],
  );
  return (
    <Group opacity={opacity} {...tid('proof-marks')}>
      {slashes.map((slash) => (
        <ProofSlashMark
          key={slash.index}
          slash={slash}
          glyphCount={slashes.length}
          time={time}
          startMs={startMs}
          durationMs={durationMs}
          accent={accent}
        />
      ))}
    </Group>
  );
}

interface ProofSlashMarkProps extends Omit<ProofDeleteMarksProps, 'slashes'> {
  slash: ProofSlash;
  glyphCount: number;
}

function ProofSlashMark({ slash, glyphCount, time, startMs, durationMs, accent }: ProofSlashMarkProps) {
  const { order } = slash;
  const { x: fromX, y: fromY } = slash.from;
  const { x: toX, y: toY } = slash.to;
  // The slash grows from its upper right end; before its turn it has no length.
  const p2 = useDerivedValue<{ x: number; y: number }>(() => {
    const p = proofStrokeProgress(time.value - startMs, order, glyphCount, durationMs);
    return { x: fromX + (toX - fromX) * p, y: fromY + (toY - fromY) * p };
  }, [time, startMs, durationMs, order, glyphCount, fromX, fromY, toX, toY]);
  return (
    <Line
      p1={slash.from}
      p2={p2}
      color={accent}
      style="stroke"
      strokeWidth={PROOF_SLASH_WIDTH}
      {...tid(`proof-slash-${slash.index}`)}
    />
  );
}

export interface CondenseRuleProps {
  /** The leaving line's block. */
  bounds: Box;
  /** The stage clock. */
  time: SharedValue<number>;
  /** When the exit began, on the stage clock. */
  startMs: number;
  /** The exit's length (motion.ts `exitDurationMs(…, 'condense')`). */
  durationMs: number;
  ink: SharedValue<string>;
}

/**
 * condense (design spec §9.2 item 9): the rule a leaving line folds into.
 * While the glyphs are squeezed to the block's centre line (motion.ts), a 2px
 * ink rule of the block's height comes up there; it then shrinks from its top
 * and its foot and is gone by the end of the exit. Ink at a fixed opacity: it
 * does not glow.
 *
 * Mounted only for the length of the exit.
 */
export function CondenseRule({ bounds, time, startMs, durationMs, ink }: CondenseRuleProps) {
  const { x: bx, y: by, width: bw, height: bh } = bounds;
  const x = bx + bw / 2 - CONDENSE_RULE_WIDTH / 2;
  const y = useDerivedValue<number>(
    () => condenseRule({ x: bx, y: by, width: bw, height: bh }, time.value - startMs, durationMs).y,
    [bx, by, bw, bh, time, startMs, durationMs],
  );
  const height = useDerivedValue<number>(
    () => condenseRule({ x: bx, y: by, width: bw, height: bh }, time.value - startMs, durationMs).height,
    [bx, by, bw, bh, time, startMs, durationMs],
  );
  const opacity = useDerivedValue<number>(
    () => condenseRule({ x: bx, y: by, width: bw, height: bh }, time.value - startMs, durationMs).opacity,
    [bx, by, bw, bh, time, startMs, durationMs],
  );
  return (
    <Rect
      x={x}
      y={y}
      width={CONDENSE_RULE_WIDTH}
      height={height}
      color={ink}
      opacity={opacity}
      {...tid('condense-rule')}
    />
  );
}

/**
 * The stage clock until `settleAtMs`, then a clock that never moves (at +∞:
 * everything timed from a start is over). A mark that plays once and stands
 * still reads this, so it costs nothing per frame once it has played, in the
 * same tree throughout. Under reduced motion it stands from the start.
 */
function useClockUntil(time: SharedValue<number>, settleAtMs: number, reducedMotion: boolean): SharedValue<number> {
  const [, bump] = useReducer((n: number) => n + 1, 0);
  const moving = !reducedMotion && settleAtMs > performance.now();
  useEffect(() => {
    if (!moving) return undefined;
    const id = setTimeout(bump, Math.max(0, settleAtMs - performance.now()) + SETTLE_SLACK_MS);
    return () => clearTimeout(id);
  }, [moving, settleAtMs]);
  const still = useSharedValue(Number.POSITIVE_INFINITY);
  return moving ? time : still;
}

export interface FurinSwingProps {
  /** Where the block hangs from (lineParts.ts `furinPivot`). */
  pivot: { x: number; y: number };
  /** The stage clock. */
  time: SharedValue<number>;
  /** When the hold begins: the end of the line's entrance, on the stage clock. */
  startMs: number;
  /** The block hangs still. */
  reducedMotion: boolean;
  /** The line's layers: they swing as one block. */
  children: ReactNode;
}

/**
 * furin (design spec §9.2 item 4): the line's block hangs from the middle of
 * its top edge and sways within ±1.2° on a 2.4 s period, like the paper strip
 * of a wind chime. One transform for the whole block; the glyphs themselves
 * rest (motion.ts gives the hold no motion of its own). A wind's sway: it is
 * tied to no beat and goes on through silence. It never bumps or bounces.
 */
export function FurinSwing({ pivot, time, startMs, reducedMotion, children }: FurinSwingProps) {
  // A clock that never starts: the angle stays 0.
  const still = useSharedValue(Number.NEGATIVE_INFINITY);
  const clock = reducedMotion ? still : time;
  const transform = useDerivedValue<Transforms3d>(
    () => [{ rotate: (furinAngleDeg(clock.value - startMs) * Math.PI) / 180 }],
    [clock, startMs],
  );
  return (
    <Group transform={transform} origin={pivot} {...tid('furin-swing')}>
      {children}
    </Group>
  );
}

export interface FurinThreadMarkProps {
  thread: FurinThread;
  /** The stage clock. */
  time: SharedValue<number>;
  /** When the line started (its exit, for a leaving line), on the stage clock. */
  startMs: number;
  /** Set for a leaving line: the thread goes over this, the length of the exit. */
  leavingMs?: number | null;
  ink: SharedValue<string>;
  reducedMotion: boolean;
}

/**
 * The thread a furin line hangs by: 1px of ink at 0.4 from the pivot straight
 * up to the top of the print area. It does not move (the pivot is fixed); it
 * comes up with the line and goes with it.
 */
export function FurinThreadMark({ thread, time, startMs, leavingMs = null, ink, reducedMotion }: FurinThreadMarkProps) {
  const clock = useClockUntil(time, startMs + (leavingMs ?? FURIN_THREAD_FADE_MS), reducedMotion);
  const opacity = useDerivedValue<number>(
    () =>
      leavingMs === null
        ? furinThreadOpacity(clock.value - startMs)
        : furinThreadLeavingOpacity(clock.value - startMs, leavingMs),
    [clock, startMs, leavingMs],
  );
  return (
    <Line
      p1={{ x: thread.x, y: thread.top }}
      p2={{ x: thread.x, y: thread.bottom }}
      color={ink}
      opacity={opacity}
      style="stroke"
      strokeWidth={FURIN_THREAD_WIDTH}
      {...tid(leavingMs === null ? 'furin-thread' : 'furin-thread-leaving')}
    />
  );
}

export interface ColophonMarkProps {
  /** The colophon as set (lineParts.ts `colophonLayout`). */
  colophon: Colophon;
  /** Gothic at the colophon's size. */
  font: SkFont;
  /** The stage clock. */
  time: SharedValue<number>;
  /** When the line's entrance starts, on the stage clock. */
  startMs: number;
  ink: SharedValue<string>;
  /** The colophon stands printed from the start. */
  reducedMotion: boolean;
}

/**
 * colophon (design spec §9.2 item 5): three small rows in the corner opposite
 * the line (its number, its glyph count, how it is set), typed on one glyph
 * every 40 ms from the line's start, then still. Flat ink at 0.5: no shadow,
 * no glow, nothing the music moves.
 */
export function ColophonMark({ colophon, font, time, startMs, ink, reducedMotion }: ColophonMarkProps) {
  const clock = useClockUntil(time, startMs + colophonTypingMs(colophon.glyphs.length), reducedMotion);
  return (
    <Group opacity={COLOPHON_OPACITY} {...tid('ornament-colophon')}>
      {colophon.glyphs.map((glyph) => (
        <ColophonGlyphMark key={glyph.order} glyph={glyph} font={font} clock={clock} startMs={startMs} ink={ink} />
      ))}
    </Group>
  );
}

interface ColophonGlyphMarkProps {
  glyph: Colophon['glyphs'][number];
  font: SkFont;
  clock: SharedValue<number>;
  startMs: number;
  ink: SharedValue<string>;
}

function ColophonGlyphMark({ glyph, font, clock, startMs, ink }: ColophonGlyphMarkProps) {
  const { order } = glyph;
  const opacity = useDerivedValue<number>(
    () => colophonGlyphOpacity(clock.value - startMs, order),
    [clock, startMs, order],
  );
  return (
    <Text
      x={glyph.x}
      y={glyph.y}
      text={glyph.char}
      font={font}
      color={ink}
      opacity={opacity}
      {...tid(`ornament-colophon-glyph-${order}`)}
    />
  );
}

export interface SeigaihaMarkProps {
  /** The pattern as laid out (lineParts.ts `seigaihaLayout`). */
  pattern: Seigaiha;
  /** The stage clock. */
  time: SharedValue<number>;
  /** When the line's entrance starts, on the stage clock. */
  startMs: number;
  /** The ink, or the accent on an accent line. */
  color: SharedValue<string>;
  /** SEIGAIHA_INK_OPACITY, or SEIGAIHA_ACCENT_OPACITY on an accent line. */
  opacity: number;
  /** The pattern stands from the start. */
  reducedMotion: boolean;
}

/**
 * seigaiha (design spec §9.2 item 6): the wave pattern in the corner of the
 * print area farthest from the line. Its scales come up rank by rank from
 * the corner over 600 ms and then stand still. 1px lines only, nothing
 * filled; one `Points` per rank.
 */
export function SeigaihaMark({ pattern, time, startMs, color, opacity, reducedMotion }: SeigaihaMarkProps) {
  const clock = useClockUntil(time, startMs + SEIGAIHA_SPREAD_MS, reducedMotion);
  const ranks = pattern.rows;
  return (
    <Group opacity={opacity} {...tid('ornament-seigaiha')}>
      {Array.from({ length: ranks }, (_, rank) => (
        <SeigaihaRank
          key={rank}
          points={seigaihaSegments(pattern.scales, rank)}
          rank={rank}
          ranks={ranks}
          clock={clock}
          startMs={startMs}
          color={color}
        />
      ))}
    </Group>
  );
}

interface SeigaihaRankProps {
  points: { x: number; y: number }[];
  rank: number;
  ranks: number;
  clock: SharedValue<number>;
  startMs: number;
  color: SharedValue<string>;
}

function SeigaihaRank({ points, rank, ranks, clock, startMs, color }: SeigaihaRankProps) {
  const opacity = useDerivedValue<number>(
    () => seigaihaRankOpacity(clock.value - startMs, rank, ranks),
    [clock, startMs, rank, ranks],
  );
  return (
    <Points
      points={points}
      mode="lines"
      style="stroke"
      strokeWidth={SEIGAIHA_STROKE}
      color={color}
      opacity={opacity}
      {...tid(`ornament-seigaiha-rank-${rank}`)}
    />
  );
}

export interface BeatBreathCameraProps {
  /** The line on stage asks for the camera (its section does; design spec §9.3). */
  active: boolean;
  /** The lamp's centre, px: what the layer grows about. */
  origin: { x: number; y: number };
  /** The stage clock. */
  time: SharedValue<number>;
  beat: BeatSharedValues;
  reducedMotion: boolean;
  /** The type and its marks. Not the texture, the visualizer or the chrome. */
  children: ReactNode;
}

/**
 * beat-breath (design spec §9.2 item 10): the layer of type and marks grows
 * by at most 0.8% (1.2% in a surge) on each beat head, about the lamp's
 * centre, and settles with the pulse. It rides the beat, never the loudness;
 * it rests in silence, on a grid the engine does not trust, and under reduced
 * motion. The Group is always there (the layers under it are never
 * remounted); while the camera is off it reads neither the clock nor the
 * beat.
 */
export function BeatBreathCamera({ active, origin, time, beat, reducedMotion, children }: BeatBreathCameraProps) {
  const { lastOnsetAtMs, surge, confidence, silence } = beat;
  const inputs = active && !reducedMotion ? { time, lastOnsetAtMs, surge, confidence, silence } : null;
  const transform = useDerivedValue<Transforms3d>(() => {
    if (inputs === null) return [{ scale: 1 }];
    const pulse = derivePulse(inputs.time.value, inputs.lastOnsetAtMs.value);
    return [
      {
        scale: beatBreathScale(pulse, inputs.surge.value, inputs.confidence.value, inputs.silence.value >= 0.5),
      },
    ];
  }, [active, reducedMotion, time, lastOnsetAtMs, surge, confidence, silence]);
  return (
    <Group transform={transform} origin={origin} {...tid('beat-breath-camera')}>
      {children}
    </Group>
  );
}
