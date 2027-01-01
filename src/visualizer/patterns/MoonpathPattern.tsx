import { Group, Points } from '@shopify/react-native-skia';
import { useCallback, useEffect, useMemo } from 'react';
import { useDerivedValue, useFrameCallback } from 'react-native-reanimated';
import type { FrameInfo, SharedValue } from 'react-native-reanimated';

import type { PrintArea } from '../../typesetting/layout';
import { louderBand } from '../follow';
import type { PatternRendererProps } from '../registry';
import { moonpathFrame, moonpathPoints, moonpathRows } from './moonpath';
import type { MoonpathRow } from './moonpath';

/** A row of glints: one Points, every pair of points a short line. */
function Row({ row, flow, swell, ink, id }: {
  row: MoonpathRow;
  /** How long the water has moved; undefined for the still picture. */
  flow: SharedValue<number> | undefined;
  swell: SharedValue<number> | undefined;
  ink: SharedValue<string>;
  id: string;
}) {
  const points = useDerivedValue(() => moonpathPoints(row, flow?.value, swell?.value));
  return (
    <Points
      points={points}
      mode="lines"
      style="stroke"
      strokeWidth={row.stroke}
      color={ink}
      opacity={row.opacity}
      {...({ testID: id } as object)}
    />
  );
}

/**
 * `moonpath` (moonpath.ts): twenty-four rows of glints in the ink. One frame
 * callback moves the numbers; in a silent room, once the water has stopped and
 * the beat's glints are gone, nothing is written. Under reduced motion the
 * glints stand where the seed puts them, without the beat's.
 */
export function MoonpathPattern({
  area, songSeed, state, beat, ink, presence, bold, reducedMotion, gain, testIDPrefix,
}: PatternRendererProps) {
  const { pace, flow, lift, swell, onsetSeenAtMs } = state.moonpath;
  const { energy, low, confidence, silence, lastOnsetAtMs } = beat;
  const onFrame = useCallback((info: FrameInfo) => {
    'worklet';
    const next = moonpathFrame(
      {
        pace: pace.value,
        flow: flow.value,
        lift: lift.value,
        swell: swell.value,
        onsetSeenAtMs: onsetSeenAtMs.value,
      },
      {
        energy: louderBand(energy.value, low.value),
        onsetAtMs: lastOnsetAtMs.value,
        confidence: confidence.value,
        silence: silence.value,
        gain,
      },
      info.timeSincePreviousFrame ?? 0,
    );
    if (next.pace !== pace.value) pace.value = next.pace;
    if (next.flow !== flow.value) flow.value = next.flow;
    if (next.lift !== lift.value) lift.value = next.lift;
    if (next.swell !== swell.value) swell.value = next.swell;
    if (next.onsetSeenAtMs !== onsetSeenAtMs.value) onsetSeenAtMs.value = next.onsetSeenAtMs;
  }, [confidence, energy, flow, gain, lastOnsetAtMs, lift, low, onsetSeenAtMs, pace, silence, swell]);

  const drawn = area !== null && area.right > area.left && area.bottom > area.top;
  const active = drawn && !reducedMotion;
  const frame = useFrameCallback(onFrame, active);
  useEffect(() => { frame.setActive(active); }, [frame, active]);

  const rows = useMemo(
    () => (area === null ? [] : moonpathRows(songSeed, area, presence, bold)),
    [area, bold, presence, songSeed],
  );
  if (!drawn) return null;
  const print: PrintArea = area;
  const { left, right, top, bottom } = print;
  const id = `viz-${testIDPrefix}-moonpath`;
  return (
    <Group clip={{ x: left, y: top, width: right - left, height: bottom - top }} {...({ testID: id } as object)}>
      {rows.map((row) => (
        <Row
          key={row.index}
          row={row}
          flow={active ? flow : undefined}
          swell={active ? swell : undefined}
          ink={ink}
          id={`${id}-row-${row.index}`}
        />
      ))}
    </Group>
  );
}
