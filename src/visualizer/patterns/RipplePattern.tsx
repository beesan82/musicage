import { Circle, Group } from '@shopify/react-native-skia';
import { useCallback, useEffect, useMemo } from 'react';
import { useDerivedValue, useFrameCallback } from 'react-native-reanimated';
import type { FrameInfo, SharedValue } from 'react-native-reanimated';

import { takeKime } from '../link';
import type { PatternRendererProps } from '../registry';
import {
  RIPPLE_BOLD_INNER,
  RIPPLE_BOLD_STILL_RADII,
  RIPPLE_FIELDS,
  RIPPLE_MAX_RINGS,
  RIPPLE_STILL_RADII,
  rippleAlive,
  rippleBirth,
  rippleCentre,
  rippleFlashOpacity,
  rippleFrame,
  rippleLook,
  rippleOpacity,
  rippleRadius,
  rippleSpeed,
  rippleYoungest,
} from './ripple';

/**
 * `ripple` (ripple.ts): up to RIPPLE_MAX_RINGS rings, each a Circle whose
 * centre, radius and opacity are numbers derived from the ring table and the
 * ripple's clock; the youngest ring's accent twin is the beat's flash. One
 * frame callback moves the clock (a number, only while a ring is alive) and
 * writes the table only when a ring is born. In a silent room, once the last
 * ring has faded, nothing is written. Under reduced motion: two still rings
 * at the lamp. On the nameplate (`plate`) the rings are thicker and born
 * darker (rippleLook); the ring table and the clock are the same. `bold`
 * draws a second ring inside each, from the same slot of the table.
 */
export function RipplePattern({
  area,
  focus,
  viewport,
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
  const look = useMemo(() => rippleLook(presence), [presence]);
  const { clock, rings, onsetSeenAtMs, lastKickAtMs, kimeSeenAtMs } = state.ripple;
  const { low, energy, silence, lastOnsetAtMs } = beat;
  // The ties to the type (link.ts, build 15d-3): a surge's reach, the kime landing.
  const reach = link?.reach;
  const kimeAt = link?.kimeAtMs;
  const stageTime = link?.time;
  const vw = viewport.width;
  const vh = viewport.height;
  const left = area?.left ?? 0;
  const right = area?.right ?? vw;
  const top = area?.top ?? 0;
  const bottom = area?.bottom ?? vh;

  const onFrame = useCallback(
    (info: FrameInfo) => {
      'worklet';
      const quiet = silence.value;
      const kimeAtMs = takeKime(kimeAt?.value, kimeSeenAtMs, stageTime?.value);
      const f = rippleFrame(
        clock.value,
        rings.value,
        onsetSeenAtMs.value,
        lastKickAtMs.value,
        { onsetAtMs: lastOnsetAtMs.value, low: low.value, silence: quiet, gain, kimeAtMs },
        info.timeSincePreviousFrame ?? 0,
      );
      onsetSeenAtMs.value = f.onsetSeenAtMs;
      lastKickAtMs.value = f.lastKickAtMs;
      if (f.settled) return;
      clock.value = f.clock;
      if (f.kick) {
        const c = rippleCentre(focus.value, { width: vw, height: vh }, { left, right, top, bottom });
        rings.value = rippleBirth(
          rings.value,
          f.clock,
          c.x,
          c.y,
          rippleSpeed(energy.value, quiet, gain, reach !== undefined ? reach.value : 1, bold),
        );
      }
    },
    [
      bold,
      bottom,
      clock,
      energy,
      focus,
      gain,
      kimeAt,
      kimeSeenAtMs,
      lastKickAtMs,
      lastOnsetAtMs,
      left,
      low,
      onsetSeenAtMs,
      reach,
      right,
      rings,
      silence,
      stageTime,
      top,
      vh,
      vw,
    ],
  );
  const frame = useFrameCallback(onFrame, !reducedMotion);
  useEffect(() => {
    frame.setActive(!reducedMotion);
  }, [frame, reducedMotion]);

  if (reducedMotion) {
    return (
      <Group {...({ testID: `viz-${testIDPrefix}-ripple` } as object)}>
        {(bold ? RIPPLE_BOLD_STILL_RADII : RIPPLE_STILL_RADII).map((r, i) => (
          <StillRing
            key={r}
            r={r}
            focus={focus}
            viewport={viewport}
            area={{ left, right, top, bottom }}
            ink={ink}
            stroke={look.stroke}
            opacity={look.stillOpacity}
            testID={`viz-${testIDPrefix}-ripple-still-${i}`}
          />
        ))}
      </Group>
    );
  }
  return (
    <Group {...({ testID: `viz-${testIDPrefix}-ripple` } as object)}>
      {Array.from({ length: RIPPLE_MAX_RINGS }, (_, i) => (
        <Ring
          key={i}
          slot={i}
          clock={clock}
          rings={rings}
          ink={ink}
          stroke={look.stroke}
          max={look.opacity}
          share={1}
          bold={bold}
          testID={`viz-${testIDPrefix}-ripple-${i}`}
        />
      ))}
      {bold
        ? Array.from({ length: RIPPLE_MAX_RINGS }, (_, i) => (
            <Ring
              key={`inner-${i}`}
              slot={i}
              clock={clock}
              rings={rings}
              ink={ink}
              stroke={look.stroke}
              max={look.opacity}
              share={RIPPLE_BOLD_INNER}
              bold
              testID={`viz-${testIDPrefix}-ripple-inner-${i}`}
            />
          ))
        : null}
      <FlashRing
        clock={clock}
        rings={rings}
        accent={accent}
        stroke={look.stroke}
        max={look.opacity}
        bold={bold}
        testID={`viz-${testIDPrefix}-ripple-flash`}
      />
    </Group>
  );
}

interface RingProps {
  slot: number;
  clock: SharedValue<number>;
  rings: SharedValue<number[]>;
  ink: SharedValue<string>;
  stroke: number;
  /** The ring's opacity at birth. */
  max: number;
  /** The drawn radius, as a share of the ring's: 1, or the `bold` inner ring's. */
  share: number;
  bold: boolean;
  testID: string;
}

function Ring({ slot, clock, rings, ink, stroke, max, share, bold, testID }: RingProps) {
  const at = slot * RIPPLE_FIELDS;
  const cx = useDerivedValue(() => rings.value[at + 1] ?? 0, [at]);
  const cy = useDerivedValue(() => rings.value[at + 2] ?? 0, [at]);
  const r = useDerivedValue(
    () => share * rippleRadius(clock.value - (rings.value[at] ?? 0), rings.value[at + 3] ?? 0, bold),
    [at, bold, share],
  );
  const opacity = useDerivedValue(
    () => (rippleAlive(rings.value, slot, clock.value) ? rippleOpacity(clock.value - rings.value[at]!, max) : 0),
    [at, slot, max],
  );
  return (
    <Circle
      cx={cx}
      cy={cy}
      r={r}
      style="stroke"
      strokeWidth={stroke}
      color={ink}
      opacity={opacity}
      {...({ testID } as object)}
    />
  );
}

interface FlashRingProps {
  clock: SharedValue<number>;
  rings: SharedValue<number[]>;
  accent: SharedValue<string>;
  stroke: number;
  max: number;
  bold: boolean;
  testID: string;
}

/** The youngest ring's accent twin: the beat's local flash, gone within RIPPLE_FLASH_MS. */
function FlashRing({ clock, rings, accent, stroke, max, bold, testID }: FlashRingProps) {
  const slot = useDerivedValue(() => rippleYoungest(rings.value, clock.value));
  const cx = useDerivedValue(() => (slot.value < 0 ? 0 : (rings.value[slot.value * RIPPLE_FIELDS + 1] ?? 0)));
  const cy = useDerivedValue(() => (slot.value < 0 ? 0 : (rings.value[slot.value * RIPPLE_FIELDS + 2] ?? 0)));
  const r = useDerivedValue(() => {
    if (slot.value < 0) return 0;
    const at = slot.value * RIPPLE_FIELDS;
    return rippleRadius(clock.value - (rings.value[at] ?? 0), rings.value[at + 3] ?? 0, bold);
  }, [bold]);
  const opacity = useDerivedValue(
    () => (slot.value < 0 ? 0 : rippleFlashOpacity(clock.value - (rings.value[slot.value * RIPPLE_FIELDS] ?? 0), max)),
    [max],
  );
  return (
    <Circle
      cx={cx}
      cy={cy}
      r={r}
      style="stroke"
      strokeWidth={stroke}
      color={accent}
      opacity={opacity}
      {...({ testID } as object)}
    />
  );
}

interface StillRingProps {
  r: number;
  focus: PatternRendererProps['focus'];
  viewport: PatternRendererProps['viewport'];
  area: { left: number; right: number; top: number; bottom: number };
  ink: SharedValue<string>;
  stroke: number;
  opacity: number;
  testID: string;
}

function StillRing({ r, focus, viewport, area, ink, stroke, opacity, testID }: StillRingProps) {
  const { width, height } = viewport;
  const { left, right, top, bottom } = area;
  const cx = useDerivedValue(
    () => rippleCentre(focus.value, { width, height }, { left, right, top, bottom }).x,
    [width, height, left, right, top, bottom],
  );
  const cy = useDerivedValue(
    () => rippleCentre(focus.value, { width, height }, { left, right, top, bottom }).y,
    [width, height, left, right, top, bottom],
  );
  return (
    <Circle
      cx={cx}
      cy={cy}
      r={r}
      style="stroke"
      strokeWidth={stroke}
      color={ink}
      opacity={opacity}
      {...({ testID } as object)}
    />
  );
}
