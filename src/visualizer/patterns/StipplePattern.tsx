import { Group, Points } from '@shopify/react-native-skia';
import { useCallback, useEffect, useMemo } from 'react';
import { useDerivedValue, useFrameCallback } from 'react-native-reanimated';
import type { FrameInfo, SharedValue } from 'react-native-reanimated';

import { takeKime } from '../link';
import type { PatternRendererProps } from '../registry';
import {
  STIPPLE_ROWS,
  stippleBandAt,
  stippleFrame,
  stippleLook,
  stippleRadius,
  stippleRowPoints,
  stippleSwellAt,
} from './stipple';
import type { Area } from './stipple';

/**
 * `stipple` (stipple.ts): STIPPLE_ROWS rows of dots, each row one Points in
 * `points` mode whose dots' places are fixed for the print area; only each
 * row's dot size moves (a number derived from the band followers and the
 * swell). Over each row lies its twin in the flash's colour, lit only while
 * the beat's swell passes it. One frame callback moves the followers, the
 * swell and its light (numbers only); in a silent room, once the dots are at
 * their smallest and no swell is under way, nothing is written. Under
 * reduced motion: the still print of the smallest dots, no twins. On the
 * nameplate (`plate`) the dots are larger and darker (stippleLook).
 */
export function StipplePattern({
  area,
  beat,
  ink,
  accent,
  reducedMotion,
  gain,
  testIDPrefix,
  state,
  link,
  presence = 'standard',
  bold = false,
}: PatternRendererProps) {
  const look = useMemo(() => stippleLook(presence, bold), [bold, presence]);
  const { low, mid, high, progress, waveMs, strength, flash, onsetSeenAtMs, kimeSeenAtMs } = state.stipple;
  const {
    low: lowBand,
    mid: midBand,
    high: highBand,
    confidence,
    periodMs,
    silence,
    lastOnsetAtMs,
  } = beat;
  // The ties to the type (link.ts, build 15d-3): a surge's reach, the kime landing.
  const reach = link?.reach;
  const kimeAt = link?.kimeAtMs;
  const stageTime = link?.time;

  const onFrame = useCallback(
    (info: FrameInfo) => {
      'worklet';
      const kime = takeKime(kimeAt?.value, kimeSeenAtMs, stageTime?.value) > 0;
      const f = stippleFrame(
        {
          low: low.value,
          mid: mid.value,
          high: high.value,
          progress: progress.value,
          waveMs: waveMs.value,
          strength: strength.value,
          flash: flash.value,
          onsetSeenAtMs: onsetSeenAtMs.value,
        },
        {
          low: lowBand.value,
          mid: midBand.value,
          high: highBand.value,
          onsetAtMs: lastOnsetAtMs.value,
          confidence: confidence.value,
          periodMs: periodMs.value,
          silence: silence.value,
          gain,
          reach: reach !== undefined ? reach.value : 1,
          kime,
        },
        info.timeSincePreviousFrame ?? 0,
      );
      onsetSeenAtMs.value = f.onsetSeenAtMs;
      if (f.settled) return;
      low.value = f.low;
      mid.value = f.mid;
      high.value = f.high;
      progress.value = f.progress;
      waveMs.value = f.waveMs;
      strength.value = f.strength;
      flash.value = f.flash;
    },
    [
      confidence,
      flash,
      gain,
      high,
      highBand,
      kimeAt,
      kimeSeenAtMs,
      lastOnsetAtMs,
      low,
      lowBand,
      mid,
      midBand,
      onsetSeenAtMs,
      periodMs,
      progress,
      reach,
      silence,
      stageTime,
      strength,
      waveMs,
    ],
  );
  const frame = useFrameCallback(onFrame, !reducedMotion);
  useEffect(() => {
    frame.setActive(!reducedMotion);
    if (reducedMotion) {
      low.value = 0;
      mid.value = 0;
      high.value = 0;
      progress.value = 1;
      strength.value = 0;
      flash.value = 0;
    }
  }, [flash, frame, high, low, mid, progress, reducedMotion, strength]);

  const box = useMemo<Area | null>(
    () => (area === null ? null : { left: area.left, right: area.right, top: area.top, bottom: area.bottom }),
    [area],
  );
  // The dots' places: fixed for the print area, inset by the largest radius.
  const rows = useMemo(
    () => (box === null ? [] : Array.from({ length: STIPPLE_ROWS }, (_, row) => stippleRowPoints(row, box, look.rMax))),
    [box, look.rMax],
  );
  if (box === null) return null;
  if (reducedMotion) {
    return (
      <Group {...({ testID: `viz-${testIDPrefix}-stipple` } as object)}>
        {rows.map((points, row) => (
          <Points
            key={row}
            points={points}
            mode="points"
            style="stroke"
            strokeCap="round"
            strokeWidth={2 * look.rMin}
            color={ink}
            opacity={look.opacity}
            {...({ testID: `viz-${testIDPrefix}-stipple-row-${row}` } as object)}
          />
        ))}
      </Group>
    );
  }
  return (
    <Group {...({ testID: `viz-${testIDPrefix}-stipple` } as object)}>
      {rows.map((points, row) => (
        <Row
          key={row}
          row={row}
          points={points}
          low={low}
          mid={mid}
          high={high}
          progress={progress}
          strength={strength}
          flash={flash}
          rMin={look.rMin}
          rMax={look.rMax}
          opacity={look.opacity}
          ink={ink}
          accent={accent}
          testID={`viz-${testIDPrefix}-stipple-row-${row}`}
          flashTestID={`viz-${testIDPrefix}-stipple-flash-${row}`}
        />
      ))}
    </Group>
  );
}

interface RowProps {
  row: number;
  points: { x: number; y: number }[];
  low: SharedValue<number>;
  mid: SharedValue<number>;
  high: SharedValue<number>;
  progress: SharedValue<number>;
  strength: SharedValue<number>;
  flash: SharedValue<number>;
  rMin: number;
  rMax: number;
  opacity: number;
  ink: SharedValue<string>;
  accent: SharedValue<string>;
  testID: string;
  flashTestID: string;
}

function Row({
  row,
  points,
  low,
  mid,
  high,
  progress,
  strength,
  flash,
  rMin,
  rMax,
  opacity,
  ink,
  accent,
  testID,
  flashTestID,
}: RowProps) {
  const width = useDerivedValue(
    () =>
      2 *
      stippleRadius(
        stippleBandAt(row, low.value, mid.value, high.value),
        stippleSwellAt(row, progress.value),
        strength.value,
        rMin,
        rMax,
      ),
    [row, rMin, rMax],
  );
  // The swell's light on this row: the look's opacity × the light left × how
  // much of the swell is on the row. Never above the look's opacity.
  const lit = useDerivedValue(() => {
    const f = flash.value;
    if (!(f > 0)) return 0;
    const share = stippleSwellAt(row, progress.value);
    return share > 0 ? opacity * (f > 1 ? 1 : f) * share : 0;
  }, [row, opacity]);
  return (
    <>
      <Points
        points={points}
        mode="points"
        style="stroke"
        strokeCap="round"
        strokeWidth={width}
        color={ink}
        opacity={opacity}
        {...({ testID } as object)}
      />
      <Points
        points={points}
        mode="points"
        style="stroke"
        strokeCap="round"
        strokeWidth={width}
        color={accent}
        opacity={lit}
        {...({ testID: flashTestID } as object)}
      />
    </>
  );
}
