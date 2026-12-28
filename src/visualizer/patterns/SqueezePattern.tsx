import { Group, Rect } from '@shopify/react-native-skia';
import { useDerivedValue } from 'react-native-reanimated';
import type { SharedValue } from 'react-native-reanimated';

import type { PatternRendererProps } from '../registry';
import { SQUEEZE_MAX_WIDTH, squeezeBandAt, squeezeLines, squeezeLook, squeezePositions } from './squeeze';

export function SqueezePattern({
  area, beat, ink, link, reducedMotion, presence, bold, testIDPrefix,
}: PatternRendererProps) {
  const height = (area?.bottom ?? 0) - (area?.top ?? 0);
  const width = Math.min(SQUEEZE_MAX_WIDTH, (area?.right ?? 0) - (area?.left ?? 0));
  const clock = reducedMotion ? undefined : link?.time;
  const { nextBeatAtMs, periodMs, silence } = beat;
  const positions = useDerivedValue(() => {
    const band = clock && !silence.value
      ? squeezeBandAt(clock.value, nextBeatAtMs.value, periodMs.value, bold)
      : null;
    return squeezePositions(height, band, bold);
  });

  if (!area || width <= 0 || height <= 0) return null;
  const x = (area.left + area.right - width) / 2;
  const look = squeezeLook(presence, bold);
  return (
    <Group clip={{ x: area.left, y: area.top, width: area.right - area.left, height }}
      {...({ testID: `viz-${testIDPrefix}-squeeze` } as object)}>
      {Array.from({ length: squeezeLines(bold) }, (_, index) => (
        <SqueezeRule key={index} index={index} positions={positions} x={x}
          top={area.top} width={width} ink={ink} testID={`viz-${testIDPrefix}-squeeze-rule-${index}`} {...look} />
      ))}
    </Group>
  );
}

type RuleProps = ReturnType<typeof squeezeLook> & Pick<PatternRendererProps, 'ink'> & {
  index: number;
  positions: SharedValue<number[]>;
  x: number;
  top: number;
  width: number;
  testID: string;
};

function SqueezeRule({ index, positions, x, top, width, ink, stroke, opacity, testID }: RuleProps) {
  // A rule just added by the setting has no place until the next frame: out of the clip.
  const y = useDerivedValue(() => top + (positions.value[index] ?? -stroke) - stroke / 2);
  return <Rect x={x} y={y} width={width} height={stroke} color={ink} opacity={opacity} {...({ testID } as object)} />;
}
