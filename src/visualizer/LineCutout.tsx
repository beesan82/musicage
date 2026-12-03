import { BlurMask, Group, RoundedRect } from '@shopify/react-native-skia';
import type { ReactNode } from 'react';
import { useEffect, useMemo, useReducer } from 'react';
import { useDerivedValue, useSharedValue } from 'react-native-reanimated';
import type { SharedValue } from 'react-native-reanimated';

import { cutoutBlurSigma, hardClip, holeOpenness, holesFor, holeShape, holesSettleAtMs } from './cutout';
import type { CutoutEdge, CutoutHole } from './cutout';

/** Slack on the timer that stops the holes following the clock, ms. */
const SETTLE_SLACK_MS = 80;

export interface LineCutoutProps {
  /** Whether the pattern inside keeps clear of the line (a back pattern on the synced stage). */
  active: boolean;
  edge: CutoutEdge;
  /** The leaving line's hole (closing) and the arriving line's (opening). */
  holes: readonly CutoutHole[];
  /** The stage clock (performance.now() basis). */
  time: SharedValue<number>;
  children: ReactNode;
  testID: string;
}

/**
 * The line's cut-out (cutout.ts) around a back pattern. The tree is the same
 * whatever the edge and whether it is active (one Group, the pattern its
 * first child), so switching never remounts the pattern and its state.
 *
 * - `soft` (E3 + M3): the group is one offscreen layer, and each hole is a
 *   rounded rect with a blur mask drawn over the pattern with `dstOut`, which
 *   erases it there with a soft edge. Each hole opens or closes about its
 *   centre along its line's entrance or exit. The holes follow the stage clock
 *   only while one of them is moving; otherwise they read a clock that never
 *   moves, so a held line costs nothing per frame.
 * - `hard` (E2 + M1): an inverted rounded clip around the line on stage, no
 *   layer; it jumps with the line.
 */
export function LineCutout({ active, edge, holes, time, children, testID }: LineCutoutProps) {
  const shown = useMemo(() => (active ? holesFor(edge, holes) : []), [active, edge, holes]);
  const soft = edge === 'soft';
  const settleAtMs = soft ? holesSettleAtMs(shown) : Number.NEGATIVE_INFINITY;
  const [, bump] = useReducer((n: number) => n + 1, 0);
  const moving = Number.isFinite(settleAtMs) && settleAtMs > performance.now();
  useEffect(() => {
    if (!moving) return undefined;
    const id = setTimeout(bump, Math.max(0, settleAtMs - performance.now()) + SETTLE_SLACK_MS);
    return () => clearTimeout(id);
  }, [moving, settleAtMs]);
  // A clock past every hole's motion: the holes stand at their end.
  const still = useSharedValue(Number.POSITIVE_INFINITY);
  const clock = moving ? time : still;

  const open = !soft ? (shown.find((h) => h.motion === 'open') ?? null) : null;
  const clip = useMemo(() => {
    if (open === null) return undefined;
    const { rect, r } = hardClip(open.bounds);
    return { rect, rx: r, ry: r };
  }, [open]);
  const layered = soft && shown.length > 0;
  return (
    <Group
      // A boolean layer: an element would make Skia wrap the group in another
      // node, and turning the layer on would remount the pattern.
      layer={layered}
      clip={clip}
      invertClip={clip !== undefined}
      {...({ testID } as object)}
    >
      {children}
      {layered
        ? shown.map((hole) => <SoftHole key={`${hole.key}:${hole.motion}`} hole={hole} clock={clock} testID={`${testID}-hole-${hole.motion}`} />)
        : null}
    </Group>
  );
}

interface SoftHoleProps {
  hole: CutoutHole;
  clock: SharedValue<number>;
  testID: string;
}

function SoftHole({ hole, clock, testID }: SoftHoleProps) {
  const { motion, startMs, durationMs } = hole;
  const { x: bx, y: by, width: bw, height: bh } = hole.bounds;
  const openness = useDerivedValue(
    () => holeOpenness(motion, startMs, durationMs, clock.value),
    [motion, startMs, durationMs],
  );
  const x = useDerivedValue(() => holeShape({ x: bx, y: by, width: bw, height: bh }, openness.value, 'soft').x, [bx, by, bw, bh]);
  const y = useDerivedValue(() => holeShape({ x: bx, y: by, width: bw, height: bh }, openness.value, 'soft').y, [bx, by, bw, bh]);
  const width = useDerivedValue(
    () => holeShape({ x: bx, y: by, width: bw, height: bh }, openness.value, 'soft').width,
    [bx, by, bw, bh],
  );
  const height = useDerivedValue(
    () => holeShape({ x: bx, y: by, width: bw, height: bh }, openness.value, 'soft').height,
    [bx, by, bw, bh],
  );
  const r = useDerivedValue(() => holeShape({ x: bx, y: by, width: bw, height: bh }, openness.value, 'soft').r, [bx, by, bw, bh]);
  return (
    <RoundedRect x={x} y={y} width={width} height={height} r={r} color="black" blendMode="dstOut" {...({ testID } as object)}>
      <BlurMask blur={cutoutBlurSigma()} style="normal" />
    </RoundedRect>
  );
}
