import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { Guide } from '../preview/guideCopy';
import { chromeFont } from '../theme/chrome';
import type { ChromeTheme } from '../theme/chrome';
import { MIN_TOUCH, SPACE, TYPE } from '../theme/tokens';

export interface SetupGuideProps {
  guide: Guide;
  theme: ChromeTheme;
  /** The row that opens it; the steps are `${testID}-steps`. */
  testID: string;
}

/** Numbered steps under the field they are about, folded until asked for. */
export function SetupGuide({ guide, theme, testID }: SetupGuideProps) {
  const [open, setOpen] = useState(false);
  const noteStyle = [styles.note, chromeFont(theme, 'regular'), { color: theme.inkMuted }];

  return (
    <View>
      <Pressable
        accessibilityLabel={guide.title}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen((was) => !was)}
        style={({ pressed }) => [styles.head, pressed ? { backgroundColor: theme.pressed } : null]}
        testID={testID}
      >
        <Text style={[styles.title, chromeFont(theme, 'regular'), { color: theme.ink }]}>{guide.title}</Text>
        <Text style={noteStyle}>{open ? '閉じる' : '開く'}</Text>
      </Pressable>
      {open ? (
        <View style={[styles.steps, { borderLeftColor: theme.border }]} testID={`${testID}-steps`}>
          {guide.steps.map((step, i) => (
            <View key={step} style={styles.step}>
              <Text style={noteStyle}>{`${i + 1}.`}</Text>
              <Text style={[noteStyle, styles.stepText]}>{step}</Text>
            </View>
          ))}
          {guide.note === undefined ? null : <Text style={noteStyle}>{guide.note}</Text>}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  head: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: SPACE.xs,
    justifyContent: 'space-between',
    minHeight: MIN_TOUCH,
  },
  title: {
    ...TYPE.body,
    flexShrink: 1,
  },
  note: {
    ...TYPE.note,
  },
  steps: {
    borderLeftWidth: 1,
    gap: SPACE.xs,
    paddingLeft: SPACE.sm,
  },
  step: {
    flexDirection: 'row',
    gap: SPACE.xxs,
  },
  stepText: {
    flex: 1,
  },
});
