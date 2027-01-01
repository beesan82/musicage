import { Group, Path } from '@shopify/react-native-skia';
import { useCallback, useEffect } from 'react';
import { useDerivedValue, useFrameCallback } from 'react-native-reanimated';
import type { FrameInfo, SharedValue } from 'react-native-reanimated';

import { bandTarget, frameDt, louderBand } from '../follow';
import type { PatternRendererProps } from '../registry';
import { suminagashiDrift, suminagashiGeometry, suminagashiLook, suminagashiPace } from './suminagashi';

type Field = ReturnType<typeof suminagashiGeometry>[number];

function InkField({ field, clock, ink, look, bold, id }: {
  field: Field;
  bold: boolean;
  clock: SharedValue<number> | undefined;
  ink: SharedValue<string>;
  look: ReturnType<typeof suminagashiLook>;
  id: string;
}) {
  const { x, y, phase, strands } = field;
  const transform = useDerivedValue(() => {
    const [translateX, translateY, rotate] = suminagashiDrift(phase, clock?.value, bold);
    return [{ translateX }, { translateY }, { rotate }];
  });
  return (
    <Group origin={{ x, y }} transform={transform} {...({ testID: id } as object)}>
      {strands.map((path, index) => (
        <Path
          key={index}
          path={path}
          color={ink}
          style="stroke"
          strokeCap="round"
          strokeJoin="round"
          {...look}
          {...({ testID: `${id}-strand-${index}` } as object)}
        />
      ))}
    </Group>
  );
}

export function SuminagashiPattern({
  area, songSeed, state, beat, ink, presence, bold = false, reducedMotion, gain, testIDPrefix,
}: PatternRendererProps) {
  const clock = state.suminagashiClock;
  const { energy, low, silence } = beat;
  const onFrame = useCallback((info: FrameInfo) => {
    'worklet';
    if (!silence.value) {
      const dt = frameDt(info.timeSincePreviousFrame ?? 0);
      const reading = bandTarget(louderBand(energy.value, low.value), silence.value, gain);
      if (dt > 0) clock.value += dt * suminagashiPace(reading);
    }
  }, [clock, energy, gain, low, silence]);

  const hasArea = area !== null && area.right > area.left && area.bottom > area.top;
  const active = hasArea && !reducedMotion;
  const frame = useFrameCallback(onFrame, active);
  useEffect(() => { frame.setActive(active); }, [frame, active]);

  if (!hasArea) return null;
  const { left, right, top, bottom } = area;
  const id = `viz-${testIDPrefix}-suminagashi`;
  const look = suminagashiLook(presence, bold);
  return (
    <Group clip={{ x: left, y: top, width: right - left, height: bottom - top }} {...({ testID: id } as object)}>
      {suminagashiGeometry(songSeed, area, bold).map((field, index) => (
        <InkField
          key={index} field={field} bold={bold} clock={active ? clock : undefined} ink={ink} look={look}
          id={`${id}-field-${index}`}
        />
      ))}
    </Group>
  );
}
