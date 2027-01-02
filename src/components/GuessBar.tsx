import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { SongGuess } from '../preview/songGuess';
import { chromeFont } from '../theme/chrome';
import type { ChromeTheme } from '../theme/chrome';
import { MIN_TOUCH, RADIUS, SPACE, TYPE } from '../theme/tokens';

export interface GuessBarProps {
  guess: Pick<SongGuess, 'title' | 'artist'>;
  onConfirm(): void;
  onReject(): void;
  theme: ChromeTheme;
}

/**
 * The one guess at a song ShazamKit does not find (design spec §13): a tap on
 * the name takes it, the cross turns it down. It stands still at the stage's
 * foot, on the chrome's own ground, and is there without the controls too.
 */
export function GuessBar({ guess: { title, artist }, onConfirm, onReject, theme }: GuessBarProps) {
  const ground = ({ pressed }: { pressed: boolean }) => ({
    backgroundColor: pressed ? theme.pressed : theme.scrim,
    borderColor: theme.border,
  });
  return (
    <View pointerEvents="box-none" style={styles.row} testID="guess-bar">
      <Pressable
        accessibilityHint="この曲の歌詞を探します"
        accessibilityLabel={`これ？ ${title}、${artist}`}
        accessibilityRole="button"
        onPress={onConfirm}
        style={(state) => [styles.button, styles.name, ground(state)]}
        testID="guess-confirm"
      >
        <Text
          numberOfLines={2}
          style={[styles.label, chromeFont(theme, 'bold'), { color: theme.ink }]}
          testID="guess-name"
        >
          {`これ？ ${title}／${artist}`}
        </Text>
      </Pressable>
      <Pressable
        accessibilityLabel="ちがう曲なので候補を消す"
        accessibilityRole="button"
        onPress={onReject}
        style={(state) => [styles.button, styles.cross, ground(state)]}
        testID="guess-reject"
      >
        <Text style={[styles.label, chromeFont(theme, 'bold'), { color: theme.ink }]}>×</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: SPACE.xs,
  },
  button: {
    borderRadius: RADIUS.control,
    borderWidth: 1,
    justifyContent: 'center',
    minHeight: MIN_TOUCH,
  },
  name: {
    flexShrink: 1,
    paddingHorizontal: SPACE.sm,
    paddingVertical: SPACE.xxs,
  },
  cross: {
    alignItems: 'center',
    width: MIN_TOUCH,
  },
  label: {
    ...TYPE.body,
  },
});
