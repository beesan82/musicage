import { Circle, Group, RadialGradient } from '@shopify/react-native-skia';
import { useCallback, useEffect } from 'react';
import { useDerivedValue, useFrameCallback } from 'react-native-reanimated';
import type { FrameInfo } from 'react-native-reanimated';

import { frameDt } from '../follow';
import type { PatternRendererProps } from '../registry';
import {
  LANTERN_COLORS,
  LANTERN_POSITIONS,
  LANTERN_REST_LIGHT,
  lanternEnvelope,
  lanternLight,
  lanternLook,
} from './lantern';

export function LanternPattern({
  area, songSeed, state, beat, reducedMotion, gain, presence, bold, testIDPrefix,
}: PatternRendererProps) {
  const { clock, envelope } = state.lantern;
  const { energy, pulse, confidence, silence } = beat;
  const onFrame = useCallback((info: FrameInfo) => {
    'worklet';
    const dt = frameDt(info.timeSincePreviousFrame ?? 0);
    if (dt === 0) return;
    const next = lanternEnvelope(envelope.value, {
      energy: energy.value,
      pulse: pulse.value,
      confidence: confidence.value,
      silence: silence.value,
      gain,
    }, dt);
    if (next !== envelope.value) envelope.value = next;
    if (next > 0) clock.value += dt;
  }, [clock, envelope, energy, pulse, confidence, silence, gain]);

  const active = !reducedMotion && area !== null;
  const frame = useFrameCallback(onFrame, active);
  useEffect(() => { frame.setActive(active); }, [frame, active]);

  const { minRadius, maxRadius, maxOpacity } = lanternLook(presence, bold);
  const light = useDerivedValue(() =>
    reducedMotion ? LANTERN_REST_LIGHT : lanternLight(songSeed, clock.value, envelope.value),
  );
  const radius = useDerivedValue(() => minRadius + (maxRadius - minRadius) * light.value);
  const opacity = useDerivedValue(() => maxOpacity * light.value);

  if (area === null) return null;
  const { left, right, top, bottom } = area;
  const width = right - left;
  const height = bottom - top;
  const centre = { x: left + 0.5 * width, y: top + 0.61 * height };
  return (
    <Group clip={{ x: left, y: top, width, height }} {...({ testID: `viz-${testIDPrefix}-lantern` } as object)}>
      <Circle cx={centre.x} cy={centre.y} r={radius} opacity={opacity}>
        <RadialGradient c={centre} r={radius} colors={LANTERN_COLORS} positions={LANTERN_POSITIONS} />
      </Circle>
    </Group>
  );
}
