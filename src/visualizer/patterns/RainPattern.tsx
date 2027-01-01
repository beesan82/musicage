import { Circle, Group } from '@shopify/react-native-skia';
import { useCallback, useEffect } from 'react';
import { useFrameCallback, useDerivedValue } from 'react-native-reanimated';
import type { FrameInfo, SharedValue } from 'react-native-reanimated';

import { bandTarget, louderBand } from '../follow';
import { takeKime } from '../link';
import type { PatternRendererProps } from '../registry';
import { rainBirth, rainLook, rainPoint, rainShape, rainSlots } from './rain';
import { RIPPLE_FIELDS, rippleFrame } from './ripple';

/**
 * `rain` (rain.ts): it falls on the whole viewport and nothing clips it but
 * the canvas's own edge (build 35), so a ring is never cut off inside the screen.
 */
export function RainPattern({
  area, songSeed, viewport, state, ink, accent, link, reducedMotion, beat, gain, presence, bold = false, testIDPrefix,
}: PatternRendererProps) {
  const look = rainLook(presence, bold);
  const { clock, rings, onsetSeenAtMs, lastKickAtMs, kimeSeenAtMs, nextIndex } = state.rain;
  const { silence, energy, low, lastOnsetAtMs } = beat;
  const reach = link?.reach;
  const kime = link?.kimeAtMs;
  const time = link?.time;
  const { width, height } = viewport;
  const onFrame = useCallback((info: FrameInfo) => {
    'worklet';
    const quiet = silence.value;
    const frame = rippleFrame(clock.value, rings.value, onsetSeenAtMs.value, lastKickAtMs.value, {
      onsetAtMs: lastOnsetAtMs.value, low: low.value, silence: quiet, gain,
      kimeAtMs: takeKime(kime?.value, kimeSeenAtMs, time?.value),
    }, info.timeSincePreviousFrame ?? 0);
    if (onsetSeenAtMs.value !== frame.onsetSeenAtMs) onsetSeenAtMs.value = frame.onsetSeenAtMs;
    if (frame.settled) return;
    clock.value = frame.clock;
    if (frame.kick) {
      lastKickAtMs.value = frame.lastKickAtMs;
      const reading = bandTarget(louderBand(energy.value, low.value), quiet, gain) * (reach?.value ?? 1);
      const birth = rainBirth(
        rings.value, frame.clock, songSeed, nextIndex.value, reading,
        { left: 0, right: width, top: 0, bottom: height }, bold,
      );
      rings.value = birth.rings;
      nextIndex.value = birth.nextIndex;
    }
  }, [clock, rings, onsetSeenAtMs, lastKickAtMs, lastOnsetAtMs, low, silence, gain, kime,
    kimeSeenAtMs, time, energy, reach, songSeed, nextIndex, width, height, bold]);
  const active = !reducedMotion && area !== null;
  const frame = useFrameCallback(onFrame, active);
  useEffect(() => { frame.setActive(active); }, [frame, active]);
  if (!area) return null;
  return (
    <Group {...({ testID: `viz-${testIDPrefix}-rain` } as object)}>
      {reducedMotion ? [18, 36].map((r, i) => {
        const point = rainPoint(songSeed, i, { left: 0, right: width, top: 0, bottom: height });
        return <Circle key={i} cx={point.x} cy={point.y} r={r} style="stroke"
          strokeWidth={look.stroke} color={ink} opacity={look.opacity} {...({ testID: `viz-${testIDPrefix}-rain-still-${i}` } as object)} />;
      }) : Array.from({ length: rainSlots(bold) }, (_, slot) => (
        <RainSlot key={slot} slot={slot} rings={rings} clock={clock} ink={ink} accent={accent} bold={bold} {...look} />
      ))}
    </Group>
  );
}

type SlotProps = ReturnType<typeof rainLook> & Pick<PatternRendererProps, 'ink' | 'accent'> & {
  slot: number;
  rings: SharedValue<number[]>;
  clock: SharedValue<number>;
  bold: boolean;
};

function RainSlot({ slot, rings, clock, ink, accent, bold, opacity, stroke, dropRadius }: SlotProps) {
  const at = slot * RIPPLE_FIELDS;
  const x = useDerivedValue(() => rings.value[at + 1] ?? 0);
  const y = useDerivedValue(() => rings.value[at + 2] ?? 0);
  const shape = useDerivedValue(() => {
    const born = rings.value[at] ?? -1;
    return rainShape(born < 0 ? -1 : clock.value - born, bold);
  });
  const dropY = useDerivedValue(() => y.value - shape.value.lift);
  const dropInk = useDerivedValue(() => opacity * shape.value.drop);
  const ringInk = useDerivedValue(() => opacity * shape.value.ring);
  const radius = useDerivedValue(() => shape.value.radius);
  return (
    <>
      <Circle cx={x} cy={dropY} r={dropRadius} color={accent} opacity={dropInk} />
      <Circle cx={x} cy={y} r={radius} style="stroke" strokeWidth={stroke} color={ink} opacity={ringInk} />
    </>
  );
}
