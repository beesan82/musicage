import { Circle, Group, Points } from '@shopify/react-native-skia';
import { useCallback, useEffect, useMemo } from 'react';
import { useDerivedValue, useFrameCallback } from 'react-native-reanimated';
import type { FrameInfo, SharedValue } from 'react-native-reanimated';

import { takeKime } from '../link';
import type { StringsState } from '../patternState';
import type { PatternRendererProps } from '../registry';
import {
  STRINGS_AMBER,
  stringsAmber,
  stringsAmberOpacity,
  stringsAmplitude,
  stringsFrame,
  stringsGeometry,
  stringsLook,
  stringsNodeAt,
  stringsPoints,
} from './strings';

/**
 * `strings` (strings.ts): thirteen strings, each a Points in the ink, and
 * one amber twin with the node on it that stands wherever the last pluck was.
 * One frame callback moves the numbers; in a silent room, once the last swing
 * has run out, nothing is written and nothing rebuilt. Under reduced motion:
 * the strings at rest, no amber. On the nameplate (`plate`) they are thicker.
 */
export function StringsPattern({
  area, songSeed, state, beat, ink, link, reducedMotion, gain, presence, bold = false, testIDPrefix,
}: PatternRendererProps) {
  const s = state.strings;
  const {
    clock, beatAtMs, strength, pluckAtMs, pluckString, pluckCount, pluckReach, mean, onsetSeenAtMs, pluckOnsetAtMs,
    kimeSeenAtMs,
  } = s;
  const { low, mid, confidence, silence, lastOnsetAtMs } = beat;
  const reach = link?.reach;
  const kimeAt = link?.kimeAtMs;
  const stageTime = link?.time;

  const onFrame = useCallback((info: FrameInfo) => {
    'worklet';
    const f = stringsFrame(
      {
        clock: clock.value,
        beatAtMs: beatAtMs.value,
        strength: strength.value,
        pluckAtMs: pluckAtMs.value,
        pluckString: pluckString.value,
        pluckCount: pluckCount.value,
        pluckReach: pluckReach.value,
        mean: mean.value,
        onsetSeenAtMs: onsetSeenAtMs.value,
        pluckOnsetAtMs: pluckOnsetAtMs.value,
      },
      songSeed,
      {
        onsetAtMs: lastOnsetAtMs.value,
        low: low.value,
        mid: mid.value,
        confidence: confidence.value,
        silence: silence.value,
        gain,
        reach: reach?.value,
        kimeAtMs: takeKime(kimeAt?.value, kimeSeenAtMs, stageTime?.value),
      },
      info.timeSincePreviousFrame ?? 0,
      bold,
    );
    if (onsetSeenAtMs.value !== f.onsetSeenAtMs) onsetSeenAtMs.value = f.onsetSeenAtMs;
    if (f.settled) return;
    clock.value = f.clock;
    beatAtMs.value = f.beatAtMs;
    strength.value = f.strength;
    mean.value = f.mean;
    if (f.pluckCount !== pluckCount.value) {
      pluckAtMs.value = f.pluckAtMs;
      pluckString.value = f.pluckString;
      pluckReach.value = f.pluckReach;
      pluckOnsetAtMs.value = f.pluckOnsetAtMs;
      pluckCount.value = f.pluckCount;
    }
  }, [
    beatAtMs, bold, clock, confidence, gain, kimeAt, kimeSeenAtMs, lastOnsetAtMs, low, mean, mid, onsetSeenAtMs, pluckAtMs,
    pluckCount, pluckOnsetAtMs, pluckReach, pluckString, reach, silence, songSeed, stageTime, strength,
  ]);
  const drawn = area !== null && area.right > area.left && area.bottom > area.top;
  const active = !reducedMotion && drawn;
  const frame = useFrameCallback(onFrame, active);
  useEffect(() => { frame.setActive(active); }, [frame, active]);

  const geometry = useMemo(
    () => (drawn && area !== null ? stringsGeometry(songSeed, area, bold) : null),
    [area, bold, drawn, songSeed],
  );
  if (area === null || geometry === null) return null;
  const { stroke, opacity, peak, node, nodeOpacity } = stringsLook(presence, bold);
  const { x, width, ys } = geometry;
  const id = `viz-${testIDPrefix}-strings`;
  return (
    <Group
      clip={{ x: area.left, y: area.top, width: area.right - area.left, height: area.bottom - area.top }}
      {...({ testID: id } as object)}
    >
      {ys.map((y, index) => (
        <InkString
          key={index} index={index} state={s} still={reducedMotion} x={x} y={y} width={width}
          stroke={stroke} opacity={opacity} bold={bold} ink={ink} testID={`${id}-string-${index}`}
        />
      ))}
      {reducedMotion ? null : (
        <Pluck
          state={s} x={x} ys={ys} width={width} stroke={stroke} rest={opacity} peak={peak}
          node={node} nodeOpacity={nodeOpacity} bold={bold} testID={id}
        />
      )}
    </Group>
  );
}

interface InkStringProps {
  index: number;
  state: StringsState;
  still: boolean;
  x: number;
  y: number;
  width: number;
  stroke: number;
  opacity: number;
  bold: boolean;
  ink: SharedValue<string>;
  testID: string;
}

function InkString({ index, state, still, x, y, width, stroke, opacity, bold, ink, testID }: InkStringProps) {
  const { clock, beatAtMs, strength, pluckAtMs, pluckString, pluckReach } = state;
  // The swing is a number of its own, so a string at rest rebuilds no points.
  const swing = useDerivedValue(
    () => (still
      ? 0
      : stringsAmplitude(
        index, clock.value, beatAtMs.value, strength.value, pluckAtMs.value, pluckString.value, pluckReach.value, bold,
      )),
    [bold, index, still],
  );
  const points = useDerivedValue(() => stringsPoints(x, width, y, swing.value), [x, width, y]);
  // The plucked string's ink gives way to its amber twin.
  const shown = useDerivedValue(
    () => (still || pluckString.value !== index || pluckAtMs.value < 0
      ? opacity
      : opacity * (1 - stringsAmber(clock.value - pluckAtMs.value))),
    [index, opacity, still],
  );
  return (
    <Points
      points={points}
      mode="polygon"
      style="stroke"
      strokeWidth={stroke}
      color={ink}
      opacity={shown}
      {...({ testID } as object)}
    />
  );
}

interface PluckProps {
  state: StringsState;
  x: number;
  ys: number[];
  width: number;
  stroke: number;
  /** A string's own opacity. */
  rest: number;
  /** The amber string's at the pluck. */
  peak: number;
  /** The node's radius. */
  node: number;
  nodeOpacity: number;
  bold: boolean;
  testID: string;
}

/** The plucked string's amber twin and the node running along it; dark between plucks. */
function Pluck({ state, x, ys, width, stroke, rest, peak, node, nodeOpacity, bold, testID }: PluckProps) {
  const { clock, beatAtMs, strength, pluckAtMs, pluckString, pluckCount, pluckReach } = state;
  const age = useDerivedValue(() => (pluckAtMs.value < 0 ? -1 : clock.value - pluckAtMs.value));
  const y = useDerivedValue(() => ys[pluckString.value] ?? 0, [ys]);
  const swing = useDerivedValue(() =>
    pluckString.value < 0
      ? 0
      : stringsAmplitude(
        pluckString.value, clock.value, beatAtMs.value, strength.value, pluckAtMs.value, pluckString.value,
        pluckReach.value, bold,
      ),
  );
  const points = useDerivedValue(() => stringsPoints(x, width, y.value, swing.value), [x, width]);
  const amber = useDerivedValue(() => stringsAmberOpacity(age.value, rest, peak), [rest, peak]);
  const along = useDerivedValue(() => stringsNodeAt(age.value, pluckCount.value));
  const nodeX = useDerivedValue(() => x + width * along.value, [x, width]);
  const nodeY = useDerivedValue(() => y.value + swing.value * Math.sin(Math.PI * along.value));
  const nodeLight = useDerivedValue(() => nodeOpacity * stringsAmber(age.value), [nodeOpacity]);
  return (
    <>
      <Points
        points={points}
        mode="polygon"
        style="stroke"
        strokeWidth={stroke}
        color={STRINGS_AMBER}
        opacity={amber}
        {...({ testID: `${testID}-amber` } as object)}
      />
      <Circle
        cx={nodeX}
        cy={nodeY}
        r={node}
        color={STRINGS_AMBER}
        opacity={nodeLight}
        {...({ testID: `${testID}-node` } as object)}
      />
    </>
  );
}
