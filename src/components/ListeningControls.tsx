import { StyleSheet, Text, View } from 'react-native';

import type { ListeningStatus } from '../audio/useMicrophoneAnalysis';
import { DEFAULT_CHROME_THEME, chromeFont } from '../theme/chrome';
import type { ChromeTheme } from '../theme/chrome';
import { SPACE, TYPE } from '../theme/tokens';
import { ChromeButton } from './ChromeButton';

interface ListeningControlsProps {
  status: ListeningStatus;
  errorMessage: string | null;
  onRetry(): void;
  onStart(): void;
  theme?: ChromeTheme;
}

const DENIED_COPY = 'マイクを許可すると、音に反応する映像が動きます。';

/**
 * The way back to a listening ear (design spec §10.2). The app listens from
 * launch and there is no control to stop it, so while the ear is listening,
 * or on its way there, this draws nothing. It only appears when the ear is
 * not running (permission denied, a setup error or an interruption, or not
 * started): one line saying why, and the button that starts it again.
 */
export function ListeningControls({
  status,
  errorMessage,
  onRetry,
  onStart,
  theme = DEFAULT_CHROME_THEME,
}: ListeningControlsProps) {
  if (status === 'listening' || status === 'requesting') return null;

  const isDenied = status === 'denied';
  const messageStyle = [styles.message, chromeFont(theme, 'regular'), { color: theme.inkMuted }];

  return (
    <View style={styles.root} testID="listening-controls">
      {isDenied ? <Text style={messageStyle}>{DENIED_COPY}</Text> : null}
      {status === 'error' && errorMessage ? <Text style={messageStyle}>{errorMessage}</Text> : null}
      <ChromeButton
        label={isDenied ? 'マイクをもう一度試す' : 'マイクを開始する'}
        onPress={isDenied ? onRetry : onStart}
        testID="microphone-button"
        theme={theme}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    alignItems: 'flex-start',
    gap: SPACE.xs,
  },
  message: {
    ...TYPE.note,
    maxWidth: 280,
  },
});
