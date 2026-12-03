import { Group, Points } from '@shopify/react-native-skia';
import { useCallback, useEffect, useMemo } from 'react';
import { useDerivedValue, useFrameCallback } from 'react-native-reanimated';
import type { FrameInfo } from 'react-native-reanimated';

import { METER_MAX_HEIGHT } from '../../typesetting/bandMeter';
import type { PatternRendererProps } from '../registry';
import {
  WAVE_LINES,
  waveBaseY,
  waveEmptyHistory,
  waveFlat,
  waveFrame,
  wavePoints,
  wavePush,
  waveSlideX,
} from './wave';

/**
 * `wave` (wave.ts): the line and its two after-lines in the band at the foot
 * of the print area. One frame callback moves the level, the presence and the
 * head (primitives) and pushes a sample every WAVE_STEP_MS (the history, the
 * only array, is written then and only then). The lines' points are derived
 * from the history; between pushes they slide by the group's transform, and
 * the presence scales them about their base. Clipped to the band. In a
 * settled silent room the callback returns before writing anything. Under
 * reduced motion: the base line alone, still.
 */
export function WavePattern({ row, beat, ink, reducedMotion, gain, testIDPrefix, state }: PatternRendererProps) {
  const { level, presence, head, history, settled } = state.wave;
  const { low, mid, high, silence } = beat;
  const width = row.width;

  const onFrame = useCallback(
    (info: FrameInfo) => {
      'worklet';
      const quiet = silence.value;
      if (settled.value && quiet >= 0.5) return;
      const dt = info.timeSincePreviousFrame ?? 0;
      const flat = quiet >= 0.5 ? waveFlat(history.value) : false;
      const f = waveFrame(
        level.value,
        presence.value,
        head.value,
        flat,
        { low: low.value, mid: mid.value, high: high.value, silence: quiet, gain },
        dt,
      );
      level.value = f.level;
      presence.value = f.presence;
      head.value = f.head;
      if (f.clear) {
        history.value = waveEmptyHistory();
      } else if (f.pushes > 0) {
        let next = history.value;
        for (let k = 0; k < f.pushes; k += 1) next = wavePush(next, f.level);
        history.value = next;
      }
      settled.value = f.settled;
    },
    [gain, head, high, history, level, low, mid, presence, settled, silence],
  );
  const frame = useFrameCallback(onFrame, !reducedMotion);
  useEffect(() => {
    frame.setActive(!reducedMotion);
    if (reducedMotion) {
      level.value = 0;
      presence.value = 0;
      head.value = 0;
      history.value = waveEmptyHistory();
      settled.value = false;
    }
  }, [frame, head, history, level, presence, reducedMotion, settled]);

  const transform = useDerivedValue(
    () => [{ translateX: waveSlideX(head.value, width) }, { scaleY: presence.value }],
    [width],
  );
  const origin = useMemo(() => ({ x: 0, y: waveBaseY(row.baseline) }), [row.baseline]);
  const band = useMemo(
    () => ({ x: row.x, y: row.baseline - METER_MAX_HEIGHT, width: Math.max(0, row.width), height: METER_MAX_HEIGHT }),
    [row.baseline, row.width, row.x],
  );
  const lines = reducedMotion ? WAVE_LINES.slice(0, 1) : WAVE_LINES;
  return (
    <Group clip={band} {...({ testID: `viz-${testIDPrefix}-wave` } as object)}>
      <Group origin={origin} transform={transform}>
        {/* The after-lines first, the line itself on top. */}
        {[...lines].reverse().map((line) => (
          <WaveLine
            key={line.lag}
            history={history}
            row={row}
            lag={line.lag}
            scale={line.scale}
            strokeWidth={line.width}
            opacity={line.opacity}
            ink={ink}
            testID={`viz-${testIDPrefix}-wave-${line.lag === 0 ? 'line' : `after-${line.lag}`}`}
          />
        ))}
      </Group>
    </Group>
  );
}

interface WaveLineProps {
  history: PatternRendererProps['state']['wave']['history'];
  row: PatternRendererProps['row'];
  lag: number;
  scale: number;
  strokeWidth: number;
  opacity: number;
  ink: PatternRendererProps['ink'];
  testID: string;
}

function WaveLine({ history, row, lag, scale, strokeWidth, opacity, ink, testID }: WaveLineProps) {
  const { x, width, baseline } = row;
  const points = useDerivedValue(
    () => wavePoints(history.value, { x, width, baseline }, lag, scale),
    [x, width, baseline, lag, scale],
  );
  return (
    <Points
      points={points}
      mode="polygon"
      style="stroke"
      strokeWidth={strokeWidth}
      strokeCap="round"
      strokeJoin="round"
      color={ink}
      opacity={opacity}
      {...({ testID } as object)}
    />
  );
}
