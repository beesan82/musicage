import { Circle, Group, LinearGradient, Path, RadialGradient } from '@shopify/react-native-skia';
import { useCallback, useEffect } from 'react';
import { useDerivedValue, useFrameCallback } from 'react-native-reanimated';
import type { FrameInfo } from 'react-native-reanimated';

import { frameDt } from '../follow';
import type { PatternRendererProps } from '../registry';
import { LANTERN_COLORS, LANTERN_POSITIONS, lanternEnvelope } from './lantern';
import { shadowGeometry, shadowLook, shadowOpacity } from './shadow';

export function ShadowPattern({
  area, typeBounds = null, songSeed, state, beat, reducedMotion, gain, presence, bold, testIDPrefix,
}: PatternRendererProps) {
  const envelope = state.shadowEnvelope;
  const { energy, silence } = beat;
  const onFrame = useCallback((info: FrameInfo) => {
    'worklet';
    const dt = frameDt(info.timeSincePreviousFrame ?? 0);
    if (dt === 0) return;
    const next = lanternEnvelope(envelope.value, {
      energy: energy.value,
      silence: silence.value,
      pulse: 0,
      confidence: 0,
      gain,
    }, dt);
    if (next !== envelope.value) envelope.value = next;
  }, [envelope, energy, silence, gain]);

  const active = !reducedMotion && area !== null;
  const frame = useFrameCallback(onFrame, active);
  useEffect(() => { frame.setActive(active); }, [frame, active]);

  const look = shadowLook(presence, bold);
  const { maxOpacity } = look;
  const opacity = useDerivedValue(() => shadowOpacity(reducedMotion ? 0 : envelope.value, maxOpacity));

  if (area === null || area.right <= area.left || area.bottom <= area.top) return null;
  const { left, right, top, bottom } = area;
  const { anchor, horizon, radiusX, angle, length, paths } = shadowGeometry(songSeed, area, typeBounds, bold);
  return (
    <Group clip={{ x: left, y: top, width: right - left, height: bottom - top }}>
      <Group origin={horizon} transform={[{ scaleY: look.radiusY / radiusX }]}>
        <Circle
          cx={horizon.x} cy={horizon.y} r={radiusX} opacity={opacity}
          {...({ testID: `viz-${testIDPrefix}-shadow-horizon` } as object)}
        >
          <RadialGradient c={horizon} r={radiusX} colors={LANTERN_COLORS} positions={LANTERN_POSITIONS} />
        </Circle>
      </Group>
      {anchor !== null ? (
        <Path
          path={paths.join(' ')}
          opacity={look.shadowOpacity}
          {...({ testID: `viz-${testIDPrefix}-shadow-projection` } as object)}
        >
          <LinearGradient
            start={anchor}
            end={{ x: anchor.x, y: anchor.y + Math.sin(angle) * length }}
            colors={['black', 'black', 'rgba(0, 0, 0, 0)']}
            positions={[0, 0.38, 1]}
          />
        </Path>
      ) : null}
    </Group>
  );
}
