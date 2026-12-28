import { Group, Points } from '@shopify/react-native-skia';
import { useCallback, useEffect, useMemo } from 'react';
import { useDerivedValue, useFrameCallback } from 'react-native-reanimated';
import type { FrameInfo } from 'react-native-reanimated';

import type { PatternRendererProps } from '../registry';
import {
  waveBaseY,
  waveEmptyHistory,
  waveFlat,
  waveFrame,
  waveLook,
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
 * reduced motion: the base line alone, still. On the nameplate (`plate`) the
 * band is taller and the lines thicker and darker (waveLook); the history is
 * the same 0..1 samples either way.
 */
export function WavePattern({
  row,
  beat,
  ink,
  reducedMotion,
  gain,
  testIDPrefix,
  state,
  presence: stagePresence = 'standard',
  bold = false,
}: PatternRendererProps) {
  const look = useMemo(() => waveLook(stagePresence, bold), [bold, stagePresence]);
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
    () => ({ x: row.x, y: row.baseline - look.bandHeight, width: Math.max(0, row.width), height: look.bandHeight }),
    [look.bandHeight, row.baseline, row.width, row.x],
  );
  const lines = reducedMotion ? look.lines.slice(0, 1) : look.lines;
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
            span={look.span}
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
  span: number;
  strokeWidth: number;
  opacity: number;
  ink: PatternRendererProps['ink'];
  testID: string;
}

function WaveLine({ history, row, lag, scale, span, strokeWidth, opacity, ink, testID }: WaveLineProps) {
  const { x, width, baseline } = row;
  const points = useDerivedValue(
    () => wavePoints(history.value, { x, width, baseline }, lag, scale, span),
    [x, width, baseline, lag, scale, span],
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
