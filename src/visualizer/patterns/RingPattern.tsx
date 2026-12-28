import { Group, Points } from '@shopify/react-native-skia';
import { useCallback, useEffect, useMemo } from 'react';
import { useDerivedValue, useFrameCallback } from 'react-native-reanimated';
import type { FrameInfo } from 'react-native-reanimated';

import { takeKime } from '../link';
import type { PatternRendererProps } from '../registry';
import { ringFrame, ringLook, ringPoints } from './ring';

/**
 * `ring` (ring.ts): RING_RULES rules on a circle about the middle of the
 * print area, one Points in `lines` mode. One frame callback moves the three
 * band followers and the beat's breath (numbers only); the points are derived
 * from those four numbers, so they are rebuilt only on a frame that moved one
 * and a silent room, once the rules are at their base, costs nothing. Under
 * reduced motion: the still dial of base-length rules. On the nameplate
 * (`plate`) the rules are thicker and darker (ringLook); the followers are
 * the same.
 */
export function RingPattern({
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
  const look = useMemo(() => ringLook(presence, bold), [bold, presence]);
  const { low, mid, high, breath, onsetSeenAtMs, kimeSeenAtMs } = state.ring;
  const { low: lowBand, mid: midBand, high: highBand, confidence, silence, lastOnsetAtMs } = beat;
  // The ties to the type (link.ts, build 15d-3): a surge's reach, the kime landing.
  const reach = link?.reach;
  const kimeAt = link?.kimeAtMs;
  const stageTime = link?.time;

  const onFrame = useCallback(
    (info: FrameInfo) => {
      'worklet';
      const kime = takeKime(kimeAt?.value, kimeSeenAtMs, stageTime?.value) > 0;
      const f = ringFrame(
        {
          low: low.value,
          mid: mid.value,
          high: high.value,
          breath: breath.value,
          onsetSeenAtMs: onsetSeenAtMs.value,
        },
        {
          low: lowBand.value,
          mid: midBand.value,
          high: highBand.value,
          onsetAtMs: lastOnsetAtMs.value,
          confidence: confidence.value,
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
      breath.value = f.breath;
    },
    [
      breath,
      confidence,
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
      reach,
      silence,
      stageTime,
    ],
  );
  const frame = useFrameCallback(onFrame, !reducedMotion);
  useEffect(() => {
    frame.setActive(!reducedMotion);
    if (reducedMotion) {
      low.value = 0;
      mid.value = 0;
      high.value = 0;
      breath.value = 0;
    }
  }, [breath, frame, high, low, mid, reducedMotion]);

  const left = area?.left ?? 0;
  const right = area?.right ?? 0;
  const top = area?.top ?? 0;
  const bottom = area?.bottom ?? 0;
  const points = useDerivedValue(
    () => ringPoints(low.value, mid.value, high.value, breath.value, { left, right, top, bottom }, bold),
    [left, right, top, bottom, bold],
  );
  if (area === null) return null;
  return (
    <Group {...({ testID: `viz-${testIDPrefix}-ring` } as object)}>
      <Points
        points={points}
        mode="lines"
        style="stroke"
        strokeWidth={look.stroke}
        color={ink}
        opacity={look.opacity}
        {...({ testID: `viz-${testIDPrefix}-ring-rules` } as object)}
      />
    </Group>
  );
}
