import { Group, Points, Rect } from '@shopify/react-native-skia';
import { useCallback, useEffect, useMemo } from 'react';
import { useDerivedValue, useFrameCallback } from 'react-native-reanimated';
import type { FrameInfo, SharedValue } from 'react-native-reanimated';

import { takeKime } from '../link';
import type { PatternRendererProps } from '../registry';
import {
  LANDSCAPE_RIDGE_LAYERS,
  landscapeContour,
  landscapeContourDepth,
  landscapeContours,
  landscapeFrame,
  landscapeHorizonY,
  landscapeLook,
  landscapeRays,
  landscapeRidgePoints,
  landscapeRockOpacity,
  landscapeRockPoints,
  landscapeRockSlots,
} from './landscape';
import type { Area, LandscapeLook } from './landscape';

/**
 * `landscape` (landscape.ts): the horizon and the rays, still;
 * the contours (landscapeContours) that run from the horizon to the foot as
 * `travel` grows; over the horizon three ridges that drift sideways with it;
 * on the ground the rocks (landscapeRockSlots) that come with it. One frame
 * callback integrates the speed into `travel` (numbers only), and everything
 * that moves is derived from `travel` alone: each contour is a Rect, each
 * ridge and each rock a Points whose array is rebuilt only on a frame that
 * moved the land. Stopped in silence (nothing written once it has stopped),
 * still under reduced motion. The land is clipped to the print area (a rock
 * leaves by its side). On the nameplate (`plate`) the lines are thicker and
 * darker (landscapeLook); the speed and the travel are the same.
 */
export function LandscapePattern({
  area,
  beat,
  ink,
  reducedMotion,
  gain,
  testIDPrefix,
  state,
  link,
  presence = 'standard',
  bold = false,
}: PatternRendererProps) {
  const look = useMemo(() => landscapeLook(presence), [presence]);
  const { speed, boost, travel, onsetSeenAtMs, lastKickAtMs, started, kimeSeenAtMs } = state.landscape;
  const { energy, low, silence, lastOnsetAtMs } = beat;
  // The ties to the type (link.ts, build 15d-3): a surge's reach, the kime landing.
  const reach = link?.reach;
  const kimeAt = link?.kimeAtMs;
  const stageTime = link?.time;

  const onFrame = useCallback(
    (info: FrameInfo) => {
      'worklet';
      const kimeAtMs = takeKime(kimeAt?.value, kimeSeenAtMs, stageTime?.value);
      const f = landscapeFrame(
        {
          speed: speed.value,
          boost: boost.value,
          travel: travel.value,
          onsetSeenAtMs: onsetSeenAtMs.value,
          lastKickAtMs: lastKickAtMs.value,
          started: started.value,
        },
        {
          energy: energy.value,
          low: low.value,
          onsetAtMs: lastOnsetAtMs.value,
          silence: silence.value,
          gain,
          reach: reach !== undefined ? reach.value : 1,
          kimeAtMs,
        },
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
    [
      boost,
      energy,
      gain,
      kimeAt,
      kimeSeenAtMs,
      lastKickAtMs,
      lastOnsetAtMs,
      low,
      onsetSeenAtMs,
      reach,
      silence,
      speed,
      stageTime,
      started,
      travel,
    ],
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
  const clip = useMemo(
    () =>
      box === null
        ? null
        : { x: box.left, y: box.top, width: Math.max(0, box.right - box.left), height: Math.max(0, box.bottom - box.top) },
    [box],
  );
  if (box === null || clip === null) return null;
  const horizonY = landscapeHorizonY(box);
  return (
    <Group clip={clip} {...({ testID: `viz-${testIDPrefix}-landscape` } as object)}>
      {/* The far ridge first, the near one over it. */}
      {Array.from({ length: LANDSCAPE_RIDGE_LAYERS }, (_, layer) => (
        <Ridge
          key={`ridge-${layer}`}
          layer={layer}
          travel={travel}
          area={box}
          stroke={look.stroke}
          opacity={look.ridgeOpacities[layer] ?? 0}
          bold={bold}
          ink={ink}
          testID={`viz-${testIDPrefix}-landscape-ridge-${layer}`}
        />
      ))}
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
      {Array.from({ length: landscapeContours(bold) }, (_, n) => (
        <Contour
          key={n}
          n={n}
          travel={travel}
          area={box}
          look={look}
          bold={bold}
          ink={ink}
          testID={`viz-${testIDPrefix}-landscape-contour-${n}`}
        />
      ))}
      {Array.from({ length: landscapeRockSlots(bold) }, (_, slot) => (
        <Rock
          key={`rock-${slot}`}
          slot={slot}
          travel={travel}
          area={box}
          look={look}
          bold={bold}
          ink={ink}
          testID={`viz-${testIDPrefix}-landscape-rock-${slot}`}
        />
      ))}
    </Group>
  );
}

interface RidgeProps {
  layer: number;
  travel: SharedValue<number>;
  area: Area;
  stroke: number;
  opacity: number;
  bold: boolean;
  ink: SharedValue<string>;
  testID: string;
}

function Ridge({ layer, travel, area, stroke, opacity, bold, ink, testID }: RidgeProps) {
  const { left, right, top, bottom } = area;
  const points = useDerivedValue(
    () => landscapeRidgePoints(layer, travel.value, { left, right, top, bottom }, bold),
    [layer, left, right, top, bottom, bold],
  );
  return (
    <Points
      points={points}
      mode="lines"
      style="stroke"
      strokeWidth={stroke}
      color={ink}
      opacity={opacity}
      {...({ testID } as object)}
    />
  );
}

interface RockProps {
  slot: number;
  travel: SharedValue<number>;
  area: Area;
  look: LandscapeLook;
  bold: boolean;
  ink: SharedValue<string>;
  testID: string;
}

function Rock({ slot, travel, area, look, bold, ink, testID }: RockProps) {
  const { left, right, top, bottom } = area;
  const { stroke, contourOpacityMin: lo, contourOpacityMax: hi } = look;
  const points = useDerivedValue(
    () => landscapeRockPoints(slot, travel.value, { left, right, top, bottom }, bold),
    [slot, left, right, top, bottom, bold],
  );
  const opacity = useDerivedValue(
    () => landscapeRockOpacity(slot, travel.value, { left, right, top, bottom }, lo, hi, bold),
    [slot, left, right, top, bottom, lo, hi, bold],
  );
  return (
    <Points
      points={points}
      mode="polygon"
      style="stroke"
      strokeWidth={stroke}
      strokeCap="round"
      strokeJoin="round"
      color={ink}
      opacity={opacity}
      {...({ testID } as object)}
    />
  );
}

interface ContourProps {
  n: number;
  travel: SharedValue<number>;
  area: Area;
  look: LandscapeLook;
  bold: boolean;
  ink: SharedValue<string>;
  testID: string;
}

function Contour({ n, travel, area, look, bold, ink, testID }: ContourProps) {
  const { left, right, top, bottom } = area;
  const { stroke, contourOpacityMin: lo, contourOpacityMax: hi } = look;
  const x = useDerivedValue(
    () => landscapeContour(landscapeContourDepth(travel.value, n, bold), { left, right, top, bottom }, stroke, lo, hi).x,
    [n, left, right, top, bottom, stroke, lo, hi, bold],
  );
  const y = useDerivedValue(
    () => landscapeContour(landscapeContourDepth(travel.value, n, bold), { left, right, top, bottom }, stroke, lo, hi).y,
    [n, left, right, top, bottom, stroke, lo, hi, bold],
  );
  const width = useDerivedValue(
    () => landscapeContour(landscapeContourDepth(travel.value, n, bold), { left, right, top, bottom }, stroke, lo, hi).width,
    [n, left, right, top, bottom, stroke, lo, hi, bold],
  );
  const opacity = useDerivedValue(
    () => landscapeContour(landscapeContourDepth(travel.value, n, bold), { left, right, top, bottom }, stroke, lo, hi).opacity,
    [n, left, right, top, bottom, stroke, lo, hi, bold],
  );
  return <Rect x={x} y={y} width={width} height={stroke} color={ink} opacity={opacity} {...({ testID } as object)} />;
}
