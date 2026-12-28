import { BlurMask, Circle, Group } from '@shopify/react-native-skia';
import { useCallback, useEffect, useMemo } from 'react';
import { useDerivedValue, useFrameCallback } from 'react-native-reanimated';
import type { FrameInfo, SharedValue } from 'react-native-reanimated';

import type { PrintArea } from '../../typesetting/layout';
import { frameDt } from '../follow';
import type { PatternRendererProps } from '../registry';
import { snowAt, snowFlakes, snowPace } from './snow';
import type { SnowFlake } from './snow';

function Flake({ flake, area, fall, bold, ink, id }: {
  flake: SnowFlake;
  bold: boolean;
  area: PrintArea;
  /** How far the snow has fallen; undefined for the still picture. */
  fall: SharedValue<number> | undefined;
  ink: SharedValue<string>;
  id: string;
}) {
  const at = useDerivedValue(() => snowAt(flake, area, fall?.value, bold));
  return (
    <Circle c={at} r={flake.radius} color={ink} opacity={flake.opacity} {...({ testID: id } as object)}>
      <BlurMask blur={flake.blur} style="normal" />
    </Circle>
  );
}

/**
 * `snow` (snow.ts): sixteen blurred circles in the ink. One frame callback
 * moves the pace and how far the snow has fallen; in a silent room, once the
 * fall has stopped, nothing is written. Under reduced motion the flakes stand
 * where the seed puts them.
 */
export function SnowPattern({
  area, songSeed, state, beat, ink, presence, bold = false, reducedMotion, gain, testIDPrefix,
}: PatternRendererProps) {
  const { pace, fall } = state.snow;
  const { energy, silence } = beat;
  const onFrame = useCallback((info: FrameInfo) => {
    'worklet';
    const dt = frameDt(info.timeSincePreviousFrame ?? 0);
    if (dt === 0) return;
    const next = snowPace(pace.value, { energy: energy.value, silence: silence.value, gain }, dt);
    if (next !== pace.value) pace.value = next;
    if (next > 0) fall.value += dt * next;
  }, [energy, fall, gain, pace, silence]);

  const drawn = area !== null && area.right > area.left && area.bottom > area.top;
  const active = drawn && !reducedMotion;
  const frame = useFrameCallback(onFrame, active);
  useEffect(() => { frame.setActive(active); }, [frame, active]);

  const flakes = useMemo(() => snowFlakes(songSeed, presence, bold), [bold, presence, songSeed]);
  if (!drawn) return null;
  const print: PrintArea = area;
  const { left, right, top, bottom } = print;
  const id = `viz-${testIDPrefix}-snow`;
  return (
    <Group clip={{ x: left, y: top, width: right - left, height: bottom - top }} {...({ testID: id } as object)}>
      {flakes.map((flake) => (
        <Flake
          key={flake.index}
          flake={flake}
          area={print}
          fall={active ? fall : undefined}
          bold={bold}
          ink={ink}
          id={`${id}-flake-${flake.index}`}
        />
      ))}
    </Group>
  );
}
