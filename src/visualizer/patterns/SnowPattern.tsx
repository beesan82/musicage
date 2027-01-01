import { BlurMask, Circle, Group } from '@shopify/react-native-skia';
import { useCallback, useEffect, useMemo } from 'react';
import { useDerivedValue, useFrameCallback } from 'react-native-reanimated';
import type { FrameInfo, SharedValue } from 'react-native-reanimated';

import { frameDt, louderBand } from '../follow';
import type { PatternRendererProps } from '../registry';
import { snowAt, snowFlakes, snowPace } from './snow';
import type { SnowFlake } from './snow';

function Flake({ flake, area, fall, bold, ink, id }: {
  flake: SnowFlake;
  bold: boolean;
  area: Parameters<typeof snowAt>[1];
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
 *
 * The snow falls through the whole viewport and nothing clips it but the
 * canvas's own edge (build 35): a flake comes in and leaves out of sight, and
 * is never cut off inside the screen.
 */
export function SnowPattern({
  area, songSeed, viewport, state, beat, ink, presence, bold = false, reducedMotion, gain, testIDPrefix,
}: PatternRendererProps) {
  const { pace, fall } = state.snow;
  const { energy, low, silence } = beat;
  const onFrame = useCallback((info: FrameInfo) => {
    'worklet';
    const dt = frameDt(info.timeSincePreviousFrame ?? 0);
    if (dt === 0) return;
    const next = snowPace(
      pace.value, { energy: louderBand(energy.value, low.value), silence: silence.value, gain }, dt,
    );
    if (next !== pace.value) pace.value = next;
    if (next > 0) fall.value += dt * next;
  }, [energy, fall, gain, low, pace, silence]);

  const drawn = area !== null && area.right > area.left && area.bottom > area.top;
  const active = drawn && !reducedMotion;
  const frame = useFrameCallback(onFrame, active);
  useEffect(() => { frame.setActive(active); }, [frame, active]);

  const flakes = useMemo(() => snowFlakes(songSeed, presence, bold), [bold, presence, songSeed]);
  const { width, height } = viewport;
  const screen = useMemo(() => ({ left: 0, right: width, top: 0, bottom: height }), [width, height]);
  if (!drawn) return null;
  const id = `viz-${testIDPrefix}-snow`;
  return (
    <Group {...({ testID: id } as object)}>
      {flakes.map((flake) => (
        <Flake
          key={flake.index}
          flake={flake}
          area={screen}
          fall={active ? fall : undefined}
          bold={bold}
          ink={ink}
          id={`${id}-flake-${flake.index}`}
        />
      ))}
    </Group>
  );
}
