import { Circle, Group } from '@shopify/react-native-skia';
import { useDerivedValue } from 'react-native-reanimated';

import type { PatternRendererProps } from '../registry';
import { moireGeometry, moireLook, moireOffset, moireRings } from './moire';

export function MoirePattern(props: PatternRendererProps) {
  const { area } = props;
  if (!area || area.right <= area.left || area.bottom <= area.top) return null;
  return <MoireField {...props} area={area} />;
}

function MoireField({
  area, songSeed, link, beat, ink, reducedMotion, presence, bold, testIDPrefix,
}: PatternRendererProps & { area: NonNullable<PatternRendererProps['area']> }) {
  const [first, second] = moireGeometry(songSeed, area);
  const clock = reducedMotion ? undefined : link?.time;
  const nextBeatAtMs = clock ? beat.nextBeatAtMs : undefined;
  const periodMs = clock ? beat.periodMs : undefined;
  const silence = clock ? beat.silence : undefined;
  const secondX = second.x;
  const movingX = useDerivedValue(() => {
    const time = clock && !silence?.value ? clock.value : undefined;
    return secondX + (time === undefined ? 0 : moireOffset(time, nextBeatAtMs?.value, periodMs?.value, bold));
  });
  const look = moireLook(presence, bold);

  return (
    <Group
      clip={{ x: area.left, y: area.top, width: area.right - area.left, height: area.bottom - area.top }}
      {...({ testID: `viz-${testIDPrefix}-moire` } as object)}
    >
      {[first, second].map(({ x, y, gap }, field) =>
        Array.from({ length: moireRings(bold) }, (_, index) => (
          <Circle
            key={`${field}-${index}`}
            cx={field === 0 ? x : movingX}
            cy={y}
            r={(index + 1) * gap}
            style="stroke"
            color={ink}
            {...look}
            {...({ testID: `viz-${testIDPrefix}-moire-ring-${field}-${index}` } as object)}
          />
        )),
      )}
    </Group>
  );
}
