import { Group, Line } from '@shopify/react-native-skia';
import { useCallback, useEffect, useMemo } from 'react';
import { useDerivedValue, useFrameCallback } from 'react-native-reanimated';
import type { FrameInfo, SharedValue } from 'react-native-reanimated';

import { frameDt, louderBand } from '../follow';
import { takeKime } from '../link';
import type { PatternState } from '../patternState';
import type { PatternRendererProps } from '../registry';
import {
  meteorBirth, meteorFrame, meteorLook, meteorShape, meteorSlotAt, meteorSlots, meteorStill,
} from './meteor';

function Streak({ slot, seed, screen, shower, bold, look, shape, ink, id }: {
  slot: number;
  seed: number;
  screen: { width: number; height: number };
  /** The running shower; null for the still picture. */
  shower: PatternState['meteor'] | null;
  bold: boolean;
  look: ReturnType<typeof meteorLook>;
  shape: ReturnType<typeof meteorShape>;
  ink: SharedValue<string>;
  id: string;
}) {
  const clock = shower?.clock;
  const flights = shower?.flights;
  const transform = useDerivedValue(() => {
    const at =
      clock === undefined || flights === undefined
        ? meteorStill(seed, slot, screen, bold)
        : meteorSlotAt(flights.value, slot, clock.value, seed, screen, bold);
    return [{ translateX: at.x }, { translateY: at.y }];
  });
  return (
    <Group transform={transform} {...({ testID: id } as object)}>
      <Line p1={shape.neck} p2={shape.end} color={ink} opacity={look.tail} strokeWidth={look.stroke} />
      <Line p1={shape.head} p2={shape.neck} color={ink} opacity={look.head} strokeWidth={look.stroke} />
    </Group>
  );
}

/**
 * `meteor` (meteor.ts): up to eight streaks in the ink, each a bright head and
 * a fainter tail of fixed opacities. One frame callback runs the shower; in a
 * silent room, once the last streak has left, nothing is written. Under
 * reduced motion the streaks stand still. Like the snow it crosses the whole
 * viewport and nothing but the screen's own edge clips it.
 */
export function MeteorPattern({
  area, songSeed, viewport, state, beat, ink, link, presence, bold = false, reducedMotion, gain, testIDPrefix,
}: PatternRendererProps) {
  const { clock, due, count, flights, kimeSeenAtMs } = state.meteor;
  const { energy, low, silence } = beat;
  const kimeAt = link?.kimeAtMs;
  const time = link?.time;
  const { width, height } = viewport;
  const screen = useMemo(() => ({ width, height }), [width, height]);
  const onFrame = useCallback((info: FrameInfo) => {
    'worklet';
    const dt = frameDt(info.timeSincePreviousFrame ?? 0);
    if (dt === 0) return;
    const kime = takeKime(kimeAt?.value, kimeSeenAtMs, time?.value) > 0;
    const f = meteorFrame(
      { clock: clock.value, due: due.value, flights: flights.value },
      songSeed,
      { energy: louderBand(energy.value, low.value), silence: silence.value, gain, kime },
      dt,
      screen,
      bold,
    );
    if (f.settled) return;
    clock.value = f.clock;
    due.value = f.due;
    if (f.slot < 0) return;
    flights.value = meteorBirth(flights.value, f.slot, f.clock, count.value);
    count.value += 1;
  }, [bold, clock, count, due, energy, flights, gain, kimeAt, kimeSeenAtMs, low, screen, silence, songSeed, time]);

  const drawn = area !== null && area.right > area.left && area.bottom > area.top;
  const active = drawn && !reducedMotion;
  const frame = useFrameCallback(onFrame, active);
  useEffect(() => { frame.setActive(active); }, [frame, active]);

  const look = useMemo(() => meteorLook(presence, bold), [bold, presence]);
  const shape = useMemo(() => meteorShape(bold), [bold]);
  if (!drawn) return null;
  const id = `viz-${testIDPrefix}-meteor`;
  return (
    <Group {...({ testID: id } as object)}>
      {Array.from({ length: meteorSlots(bold) }, (_, slot) => (
        <Streak
          key={slot}
          slot={slot}
          seed={songSeed}
          screen={screen}
          shower={active ? state.meteor : null}
          bold={bold}
          look={look}
          shape={shape}
          ink={ink}
          id={`${id}-streak-${slot}`}
        />
      ))}
    </Group>
  );
}
