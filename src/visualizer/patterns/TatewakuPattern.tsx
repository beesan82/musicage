import { Group, Points } from '@shopify/react-native-skia';
import { useCallback, useEffect, useMemo } from 'react';
import { useDerivedValue, useFrameCallback } from 'react-native-reanimated';
import type { FrameInfo, SharedValue } from 'react-native-reanimated';

import { louderBand } from '../follow';
import { takeKime } from '../link';
import type { PatternRendererProps } from '../registry';
import { TATEWAKU_LINES, tatewakuFrame, tatewakuLinePoints, tatewakuLook } from './tatewaku';
import type { Area } from './tatewaku';

/**
 * `tatewaku` (tatewaku.ts): TATEWAKU_LINES waving lines down the print area,
 * each a Points. One frame callback moves the sway, the beat's swell, the
 * rising speed and the phase (numbers only); each line's points are derived
 * from the sway, the swell and the phase, so in a silent room, once the
 * rising has stopped, nothing is rebuilt. Under reduced motion: the narrow
 * printed pattern, still. On the nameplate (`plate`) the lines are thicker
 * (tatewakuLook); the motion is the same.
 */
export function TatewakuPattern({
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
  const look = useMemo(() => tatewakuLook(presence, bold), [bold, presence]);
  const { sway, swell, speed, phase, onsetSeenAtMs, kimeSeenAtMs } = state.tatewaku;
  const { energy, low, confidence, silence, lastOnsetAtMs } = beat;
  // The ties to the type (link.ts, build 15d-3): a surge's reach, the kime landing.
  const reach = link?.reach;
  const kimeAt = link?.kimeAtMs;
  const stageTime = link?.time;

  const onFrame = useCallback(
    (info: FrameInfo) => {
      'worklet';
      const kime = takeKime(kimeAt?.value, kimeSeenAtMs, stageTime?.value) > 0;
      const f = tatewakuFrame(
        {
          sway: sway.value,
          swell: swell.value,
          speed: speed.value,
          phase: phase.value,
          onsetSeenAtMs: onsetSeenAtMs.value,
        },
        {
          energy: louderBand(energy.value, low.value),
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
      sway.value = f.sway;
      swell.value = f.swell;
      speed.value = f.speed;
      phase.value = f.phase;
    },
    [
      confidence,
      energy,
      gain,
      kimeAt,
      kimeSeenAtMs,
      lastOnsetAtMs,
      low,
      onsetSeenAtMs,
      phase,
      reach,
      silence,
      speed,
      stageTime,
      sway,
      swell,
    ],
  );
  const frame = useFrameCallback(onFrame, !reducedMotion);
  useEffect(() => {
    frame.setActive(!reducedMotion);
    if (reducedMotion) {
      sway.value = 0;
      swell.value = 0;
      speed.value = 0;
    }
  }, [frame, reducedMotion, speed, sway, swell]);

  const box = useMemo<Area | null>(
    () => (area === null ? null : { left: area.left, right: area.right, top: area.top, bottom: area.bottom }),
    [area],
  );
  if (box === null) return null;
  return (
    <Group {...({ testID: `viz-${testIDPrefix}-tatewaku` } as object)}>
      {Array.from({ length: TATEWAKU_LINES }, (_, line) => (
        <Line
          key={line}
          line={line}
          sway={sway}
          swell={swell}
          phase={phase}
          area={box}
          stroke={look.stroke}
          opacity={look.opacity}
          bold={bold}
          ink={ink}
          testID={`viz-${testIDPrefix}-tatewaku-line-${line}`}
        />
      ))}
    </Group>
  );
}

interface LineProps {
  line: number;
  sway: SharedValue<number>;
  swell: SharedValue<number>;
  phase: SharedValue<number>;
  area: Area;
  stroke: number;
  opacity: number;
  bold: boolean;
  ink: SharedValue<string>;
  testID: string;
}

function Line({ line, sway, swell, phase, area, stroke, opacity, bold, ink, testID }: LineProps) {
  const { left, right, top, bottom } = area;
  const points = useDerivedValue(
    () => tatewakuLinePoints(line, sway.value, swell.value, phase.value, { left, right, top, bottom }, bold),
    [line, left, right, top, bottom, bold],
  );
  // Butt ends (the default): the segments are drawn one by one, and round
  // ends would overlap at every joint and bead the translucent line.
  return (
    <Points
      points={points}
      mode="polygon"
      style="stroke"
      strokeWidth={stroke}
      color={ink}
      opacity={opacity}
      {...({ testID } as object)}
    />
  );
}
