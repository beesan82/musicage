import { Group, Points, Rect } from '@shopify/react-native-skia';
import { useCallback, useEffect, useMemo } from 'react';
import { useDerivedValue, useFrameCallback } from 'react-native-reanimated';
import type { FrameInfo, SharedValue } from 'react-native-reanimated';

import type { PatternRendererProps } from '../registry';
import {
  LANDSCAPE_CONTOURS,
  landscapeContour,
  landscapeContourDepth,
  landscapeFrame,
  landscapeHorizonY,
  landscapeLook,
  landscapeRays,
} from './landscape';
import type { Area, LandscapeLook } from './landscape';

/**
 * `landscape`, the skeleton (landscape.ts): the horizon and the rays, still,
 * and LANDSCAPE_CONTOURS contours that run from the horizon to the foot as
 * `travel` grows. One frame callback integrates the speed into `travel`
 * (numbers only); each contour is a 1 px Rect whose y, x, width and opacity
 * are numbers derived from `travel`. Stopped in silence (nothing written once
 * it has stopped), still under reduced motion. The ridges and the rocks are a
 * later step. On the nameplate (`plate`) the lines are thicker and darker
 * (landscapeLook); the speed and the travel are the same.
 */
export function LandscapePattern({
  area,
  beat,
  ink,
  reducedMotion,
  gain,
  testIDPrefix,
  state,
  presence = 'standard',
}: PatternRendererProps) {
  const look = useMemo(() => landscapeLook(presence), [presence]);
  const { speed, boost, travel, onsetSeenAtMs, lastKickAtMs, started } = state.landscape;
  const { energy, low, silence, lastOnsetAtMs } = beat;

  const onFrame = useCallback(
    (info: FrameInfo) => {
      'worklet';
      const f = landscapeFrame(
        {
          speed: speed.value,
          boost: boost.value,
          travel: travel.value,
          onsetSeenAtMs: onsetSeenAtMs.value,
          lastKickAtMs: lastKickAtMs.value,
          started: started.value,
        },
        { energy: energy.value, low: low.value, onsetAtMs: lastOnsetAtMs.value, silence: silence.value, gain },
        info.timeSincePreviousFrame ?? 0,
      );
      onsetSeenAtMs.value = f.onsetSeenAtMs;
      if (f.settled) return;
      speed.value = f.speed;
      boost.value = f.boost;
      travel.value = f.travel;
      lastKickAtMs.value = f.lastKickAtMs;
      started.value = f.started;
    },
    [boost, energy, gain, lastKickAtMs, lastOnsetAtMs, low, onsetSeenAtMs, silence, speed, started, travel],
  );
  const frame = useFrameCallback(onFrame, !reducedMotion);
  useEffect(() => {
    frame.setActive(!reducedMotion);
    if (reducedMotion) {
      speed.value = 0;
      boost.value = 0;
    }
  }, [boost, frame, reducedMotion, speed]);

  const box = useMemo<Area | null>(
    () => (area === null ? null : { left: area.left, right: area.right, top: area.top, bottom: area.bottom }),
    [area],
  );
  const rays = useMemo(() => (box === null ? [] : landscapeRays(box)), [box]);
  if (box === null) return null;
  const horizonY = landscapeHorizonY(box);
  return (
    <Group {...({ testID: `viz-${testIDPrefix}-landscape` } as object)}>
      <Rect
        x={box.left}
        y={horizonY}
        width={box.right - box.left}
        height={look.stroke}
        color={ink}
        opacity={look.horizonOpacity}
        {...({ testID: `viz-${testIDPrefix}-landscape-horizon` } as object)}
      />
      <Points
        points={rays}
        mode="lines"
        style="stroke"
        strokeWidth={look.stroke}
        color={ink}
        opacity={look.rayOpacity}
        {...({ testID: `viz-${testIDPrefix}-landscape-rays` } as object)}
      />
      {Array.from({ length: LANDSCAPE_CONTOURS }, (_, n) => (
        <Contour
          key={n}
          n={n}
          travel={travel}
          area={box}
          look={look}
          ink={ink}
          testID={`viz-${testIDPrefix}-landscape-contour-${n}`}
        />
      ))}
    </Group>
  );
}

interface ContourProps {
  n: number;
  travel: SharedValue<number>;
  area: Area;
  look: LandscapeLook;
  ink: SharedValue<string>;
  testID: string;
}

function Contour({ n, travel, area, look, ink, testID }: ContourProps) {
  const { left, right, top, bottom } = area;
  const { stroke, contourOpacityMin: lo, contourOpacityMax: hi } = look;
  const x = useDerivedValue(
    () => landscapeContour(landscapeContourDepth(travel.value, n), { left, right, top, bottom }, stroke, lo, hi).x,
    [n, left, right, top, bottom, stroke, lo, hi],
  );
  const y = useDerivedValue(
    () => landscapeContour(landscapeContourDepth(travel.value, n), { left, right, top, bottom }, stroke, lo, hi).y,
    [n, left, right, top, bottom, stroke, lo, hi],
  );
  const width = useDerivedValue(
    () => landscapeContour(landscapeContourDepth(travel.value, n), { left, right, top, bottom }, stroke, lo, hi).width,
    [n, left, right, top, bottom, stroke, lo, hi],
  );
  const opacity = useDerivedValue(
    () => landscapeContour(landscapeContourDepth(travel.value, n), { left, right, top, bottom }, stroke, lo, hi).opacity,
    [n, left, right, top, bottom, stroke, lo, hi],
  );
  return <Rect x={x} y={y} width={width} height={stroke} color={ink} opacity={opacity} {...({ testID } as object)} />;
}
