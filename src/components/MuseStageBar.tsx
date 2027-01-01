import { StyleSheet, Text, View } from 'react-native';

import type { MuseScoreControl } from '../preview/useMuseScore';
import { chromeFont } from '../theme/chrome';
import type { ChromeTheme } from '../theme/chrome';
import { RADIUS, SPACE, TYPE } from '../theme/tokens';
import { ChromeButton } from './ChromeButton';

export interface MuseStageBarProps {
  control: MuseScoreControl;
  /** museLines: which staging is on, and why. */
  lines: readonly string[];
  /** The stage's controls are up: the less urgent buttons come with them. */
  controlsShown: boolean;
  onOpenLog(): void;
  /** Any press here, so that the controls stay. */
  onTouch(): void;
  theme: ChromeTheme;
}

/**
 * The Muse staging on the stage's foot (design spec §12): what is on, and the
 * one-tap switch between it and the default, also with the controls gone.
 * Keeping it, its log and another try come with the controls.
 */
export function MuseStageBar({ control, lines, controlsShown, onOpenLog, onTouch, theme }: MuseStageBarProps) {
  const { state, view } = control;
  if (lines.length === 0) return null;
  const ready = state.kind === 'ready' ? state : null;
  const press = (action: () => void) => () => {
    onTouch();
    action();
  };

  return (
    <View pointerEvents="box-none" style={styles.root} testID="muse-bar">
      {controlsShown && ready !== null ? (
        <View pointerEvents="box-none" style={styles.row}>
          <ChromeButton label="演出ログ" onPress={press(onOpenLog)} testID="muse-log-open" theme={theme} />
          <ChromeButton
            accessibilityLabel={ready.saved ? '保存したAI案を削除' : 'AI案を保存'}
            label={ready.saved ? '保存を削除' : '保存'}
            onPress={press(control.toggleSaved)}
            testID="muse-save"
            theme={theme}
          />
        </View>
      ) : null}
      {controlsShown && state.kind === 'failed' && state.retry !== 'spent' ? (
        <ChromeButton
          disabled={state.retry === 'resting'}
          label="AI案をもう一度作る"
          onPress={press(control.retry)}
          testID="muse-retry"
          theme={theme}
        />
      ) : null}
      <View pointerEvents="box-none" style={styles.row}>
        <View pointerEvents="none" style={[styles.status, { backgroundColor: theme.scrim }]}>
          {[...lines, ...(ready?.storeFailed ? ['端末の保存を変更できませんでした'] : [])].map((line, i) => (
            <Text
              key={i}
              numberOfLines={2}
              style={[styles.text, chromeFont(theme, 'regular'), { color: theme.inkMuted }]}
              testID={`muse-line-${i}`}
            >
              {line}
            </Text>
          ))}
        </View>
        {ready !== null ? (
          <ChromeButton
            accessibilityLabel={view === 'ai' ? '既定の演出に切り替える' : 'AI案に切り替える'}
            label={view === 'ai' ? '既定にする' : 'AI案にする'}
            onPress={press(control.toggleView)}
            testID="muse-toggle"
            theme={theme}
          />
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    alignItems: 'flex-start',
    gap: SPACE.xs,
  },
  row: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: SPACE.xs,
  },
  status: {
    borderRadius: RADIUS.control,
    flexShrink: 1,
    paddingHorizontal: SPACE.xs,
  },
  text: {
    ...TYPE.note,
  },
});
