import { BlendColor, Circle, Group, RadialGradient } from '@shopify/react-native-skia';
import { useCallback, useEffect, useMemo } from 'react';
import { useDerivedValue, useFrameCallback } from 'react-native-reanimated';
import type { FrameInfo, SharedValue } from 'react-native-reanimated';

import { frameDt, louderBand } from '../follow';
import type { PatternRendererProps } from '../registry';
import {
  FOG_BANK_GRADIENT,
  FOG_DENSITY_STILL,
  FOG_MOON_GRADIENT,
  fogAt,
  fogDensity,
  fogField,
  fogLayers,
  fogLook,
  fogMoon,
  fogPace,
} from './fog';
import type { FogBank, FogLayer } from './fog';

const ORIGIN = { x: 0, y: 0 };

/** A bank: a circle of soft light flattened into an ellipse, in the ink. */
function Bank({ bank, left, drift, ink, id }: {
  bank: FogBank;
  left: number;
  /** How long the fog has drifted; undefined for the still picture. */
  drift: SharedValue<number> | undefined;
  ink: SharedValue<string>;
  id: string;
}) {
  const transform = useDerivedValue(() => [
    { translateX: fogAt(bank, left, drift?.value) },
    { translateY: bank.y },
    { scaleY: bank.radiusY / bank.radiusX },
  ]);
  return (
    <Group transform={transform} {...({ testID: id } as object)}>
      <Circle cx={0} cy={0} r={bank.radiusX}>
        <RadialGradient c={ORIGIN} r={bank.radiusX} {...FOG_BANK_GRADIENT} />
        <BlendColor color={ink} mode="srcIn" />
      </Circle>
    </Group>
  );
}

function Band({ layer, left, drift, density, ink, id }: {
  layer: FogLayer;
  left: number;
  drift: SharedValue<number> | undefined;
  /** The bands' density; undefined for the still picture. */
  density: SharedValue<number> | undefined;
  ink: SharedValue<string>;
  id: string;
}) {
  const full = layer.opacity;
  const opacity = useDerivedValue(() => full * (density?.value ?? FOG_DENSITY_STILL));
  return (
    <Group opacity={opacity} {...({ testID: id } as object)}>
      {layer.banks.map((bank, i) => (
        <Bank key={i} bank={bank} left={left} drift={drift} ink={ink} id={`${id}-bank-${i}`} />
      ))}
    </Group>
  );
}

/**
 * `fog` (fog.ts): the moon, then four bands of two banks each. One frame
 * callback moves the pace, the drift and the density; in a silent room, once
 * they have settled, nothing is written. Under reduced motion the bands stand
 * where the seed puts them, at a fixed density.
 *
 * The bands cross the whole screen and nothing clips them but the canvas's own
 * edge (build 35); every other edge of theirs fades out by itself.
 */
export function FogPattern({
  area, songSeed, viewport, state, beat, ink, presence, bold, reducedMotion, gain, testIDPrefix,
}: PatternRendererProps) {
  const { pace, drift, density } = state.fog;
  const { energy, low, silence } = beat;
  const onFrame = useCallback((info: FrameInfo) => {
    'worklet';
    const dt = frameDt(info.timeSincePreviousFrame ?? 0);
    if (dt === 0) return;
    const nextPace = fogPace(
      pace.value, { energy: louderBand(energy.value, low.value), silence: silence.value, gain }, dt,
    );
    if (nextPace !== pace.value) pace.value = nextPace;
    if (nextPace > 0) drift.value += dt * nextPace;
    // The density is light: it follows the energy alone, never a kick.
    const nextDensity = fogDensity(density.value, { energy: energy.value, silence: silence.value, gain }, dt);
    if (nextDensity !== density.value) density.value = nextDensity;
  }, [density, drift, energy, gain, low, pace, silence]);

  const drawn = area !== null && area.right > area.left && area.bottom > area.top;
  const active = drawn && !reducedMotion;
  const frame = useFrameCallback(onFrame, active);
  useEffect(() => { frame.setActive(active); }, [frame, active]);

  const { width } = viewport;
  const scene = useMemo(() => {
    if (area === null) return null;
    const field = fogField(area, width);
    return {
      left: field.left,
      layers: fogLayers(songSeed, field, presence, bold),
      moon: fogMoon(songSeed, field, bold),
    };
  }, [area, bold, presence, songSeed, width]);
  if (!drawn || scene === null) return null;
  const { left, layers, moon } = scene;
  const centre = { x: moon.x, y: moon.y };
  const id = `viz-${testIDPrefix}-fog`;
  return (
    <Group {...({ testID: id } as object)}>
      <Circle
        cx={moon.x} cy={moon.y} r={moon.radius} opacity={fogLook(presence, bold).moon}
        {...({ testID: `${id}-moon` } as object)}
      >
        <RadialGradient c={centre} r={moon.radius} {...FOG_MOON_GRADIENT} />
        <BlendColor color={ink} mode="srcIn" />
      </Circle>
      {layers.map((layer) => (
        <Band
          key={layer.index}
          layer={layer}
          left={left}
          drift={active ? drift : undefined}
          density={active ? density : undefined}
          ink={ink}
          id={`${id}-band-${layer.index}`}
        />
      ))}
    </Group>
  );
}
