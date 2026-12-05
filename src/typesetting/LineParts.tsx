import { Group, Line, Rect } from '@shopify/react-native-skia';
import type { Transforms3d } from '@shopify/react-native-skia';
import type { ReactNode } from 'react';
import { useEffect, useReducer } from 'react';
import { useDerivedValue, useSharedValue } from 'react-native-reanimated';
import type { SharedValue } from 'react-native-reanimated';

import {
  CONDENSE_RULE_WIDTH,
  condenseRule,
  KAKEJIKU_FAR,
  KAKEJIKU_KNOB_HEIGHT,
  KAKEJIKU_KNOB_WIDTH,
  KAKEJIKU_ROD_FADE_MS,
  KAKEJIKU_ROD_HEIGHT,
  KAKEJIKU_ROD_OVERHANG,
  kakejikuRevealY,
  kakejikuRodOpacity,
  kakejikuRodY,
  PROOF_SLASH_WIDTH,
  proofMarksOpacity,
  proofStrokeProgress,
} from './lineParts';
import type { Box, ProofSlash } from './lineParts';

// What the build 15c line parts draw besides the glyphs (design spec §9.2):
// the hanging scroll's reveal and rod, the proof slashes, the rule a line
// folds into. The geometry and timing are lineParts.ts; like it, these are
// reimplementations after JIZURA part designs (wzKakejiku, tzProofDelete,
// tzCondense; 852wa, MIT License), not copies.
//
// Everything is derived on the UI thread from the stage clock; none of it
// re-renders per frame, and none of it reads the ear.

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

export interface KakejikuRevealProps {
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
export function KakejikuReveal({
  bounds,
  time,
  startMs,
  durationMs,
  accent,
  reducedMotion,
  children,
}: KakejikuRevealProps) {
  const settleAtMs = startMs + durationMs + KAKEJIKU_ROD_FADE_MS;
  const [, bump] = useReducer((n: number) => n + 1, 0);
  const moving = !reducedMotion && settleAtMs > performance.now();
  useEffect(() => {
    if (!moving) return undefined;
    const id = setTimeout(bump, Math.max(0, settleAtMs - performance.now()) + SETTLE_SLACK_MS);
    return () => clearTimeout(id);
  }, [moving, settleAtMs]);
  // A clock past the whole entrance: the line stands revealed, the rod gone.
  const still = useSharedValue(Number.POSITIVE_INFINITY);
  const clock = moving ? time : still;

  const { x: bx, y: by, width: bw, height: bh } = bounds;
  const frame = useDerivedValue<Transforms3d>(
    () => [
      {
        translateY: kakejikuRevealY(
          { x: bx, y: by, width: bw, height: bh },
          clock.value - startMs,
          durationMs,
        ),
      },
    ],
    [bx, by, bw, bh, clock, startMs, durationMs],
  );
  const back = useDerivedValue<Transforms3d>(
    () => [
      {
        translateY: -kakejikuRevealY(
          { x: bx, y: by, width: bw, height: bh },
          clock.value - startMs,
          durationMs,
        ),
      },
    ],
    [bx, by, bw, bh, clock, startMs, durationMs],
  );
  const rod = useDerivedValue<Transforms3d>(
    () => [
      {
        translateY: kakejikuRodY({ x: bx, y: by, width: bw, height: bh }, clock.value - startMs, durationMs),
      },
    ],
    [bx, by, bw, bh, clock, startMs, durationMs],
  );
  const rodOpacity = useDerivedValue<number>(
    () => kakejikuRodOpacity(clock.value - startMs, durationMs),
    [clock, startMs, durationMs],
  );

  const rodLeft = bx - KAKEJIKU_ROD_OVERHANG;
  const rodRight = bx + bw + KAKEJIKU_ROD_OVERHANG;
  return (
    <>
      <Group transform={frame} {...tid('kakejiku-frame')}>
        <Group clip={ABOVE_THE_LINE} {...tid('kakejiku-clip')}>
          <Group transform={back}>{children}</Group>
        </Group>
      </Group>
      {moving ? (
        // The rod, in a frame whose y = 0 is its centre line.
        <Group transform={rod} opacity={rodOpacity} {...tid('kakejiku-rod')}>
          <Rect
            x={rodLeft}
            y={-KAKEJIKU_ROD_HEIGHT / 2}
            width={rodRight - rodLeft}
            height={KAKEJIKU_ROD_HEIGHT}
            color={accent}
            {...tid('kakejiku-rod-bar')}
          />
          {[rodLeft - KAKEJIKU_KNOB_WIDTH, rodRight].map((x, i) => (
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
