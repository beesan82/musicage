import { StyleSheet, Text, View } from 'react-native';

import { RECOGNITION_COPY } from '../recognition/recognitionCopy';
import type { RecognitionViewState } from '../recognition/types';
import { DEFAULT_CHROME_THEME, chromeFont } from '../theme/chrome';
import type { ChromeTheme } from '../theme/chrome';
import { SPACE, TYPE } from '../theme/tokens';
import { ChromeButton } from './ChromeButton';

export interface RecognitionControlsProps {
  state: RecognitionViewState;
  /**
   * The match under way answers a press. While the app listens by itself this
   * is false: the button stays ready, and a press takes that match over.
   */
  pressed?: boolean;
  /** The message is already printed elsewhere on the controls. */
  messageShown?: boolean;
  /** No song yet, and the app will listen again by itself: said in one line. */
  retrying?: boolean;
  onRecognize(): void;
  onOpenSettings(): void;
  theme?: ChromeTheme;
}

export function RecognitionControls({
  state,
  pressed = false,
  messageShown = false,
  retrying = false,
  onRecognize,
  onOpenSettings,
  theme = DEFAULT_CHROME_THEME,
}: RecognitionControlsProps) {
  // Pressing again must not stop the match: a match takes seconds, and a press
  // that cancelled it could be repeated for ever without one coming through.
  const listening = pressed && state.phase === 'listening';
  const resolving = state.phase === 'resolving_lyrics';
  const unavailable = state.phase === 'unavailable';
  const retries =
    !unavailable &&
    (state.phase === 'error' || state.result?.kind === 'not_recognized' || Boolean(state.message));
  // With a synced song on stage, reading the song again is a re-sync: the same
  // match request, whose answer re-anchors the lyric clock on the place the
  // song is at now (or brings in another song, if that is what is playing).
  const synced = state.result?.kind === 'timestamped';
  const label = listening
    ? '聴き取り中…'
    : resolving
      ? '歌詞を探しています…'
      : retries
        ? 'もう一度読み取る'
        : synced
          ? '再同期'
          : '曲を読み取る';
  const disabled = listening || resolving || unavailable;

  return (
    <View style={styles.root} testID="recognition-controls">
      {state.message && !messageShown ? (
        <Text style={[styles.message, chromeFont(theme, 'regular'), { color: theme.inkMuted }]}>
          {state.message}
        </Text>
      ) : null}
      {retrying ? (
        <Text style={[styles.message, chromeFont(theme, 'regular'), { color: theme.inkMuted }]}>
          {RECOGNITION_COPY.retrying}
        </Text>
      ) : null}
      <View style={styles.row}>
        <ChromeButton
          disabled={disabled}
          label={label}
          onPress={onRecognize}
          primary
          testID="recognize-button"
          theme={theme}
        />
        <ChromeButton label="設定" onPress={onOpenSettings} testID="settings-button" theme={theme} />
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
  message: {
    ...TYPE.note,
    maxWidth: 300,
  },
});
