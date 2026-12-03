import { Modal, StyleSheet, Switch, Text, View } from 'react-native';

import type { Settings } from '../settings/settingsStore';
import { DEFAULT_CHROME_THEME, chromeFont } from '../theme/chrome';
import type { ChromeTheme } from '../theme/chrome';
import { patternReadingLines } from '../visualizer/patternReading';
import type { PatternReading } from '../visualizer/patternReading';
import { ChromeButton } from './ChromeButton';

export interface SettingsSheetProps {
  visible: boolean;
  settings: Settings;
  onToggleAutoRecognize(next: boolean): void;
  onClose(): void;
  theme?: ChromeTheme;
  /**
   * The current song's pattern choice (development readout, design spec
   * §9.1). Shown at the foot of the sheet, never on the stage; omitted, the
   * section is not drawn.
   */
  patternReading?: PatternReading | null;
}

export function SettingsSheet({
  visible,
  settings,
  onToggleAutoRecognize,
  onClose,
  theme = DEFAULT_CHROME_THEME,
  patternReading,
}: SettingsSheetProps) {
  return (
    <Modal animationType="slide" onRequestClose={onClose} transparent visible={visible}>
      <View style={[styles.backdrop, { backgroundColor: theme.scrim }]} testID="settings-backdrop">
        <View
          style={[styles.sheet, { backgroundColor: theme.surface, borderTopColor: theme.border }]}
          testID="settings-sheet"
        >
          <Text style={[styles.heading, chromeFont(theme, 'bold'), { color: theme.ink }]}>設定</Text>
          <View style={styles.row}>
            <Text style={[styles.label, chromeFont(theme, 'regular'), { color: theme.ink }]}>
              曲の自動読み取り
            </Text>
            <Switch
              accessibilityLabel="曲の自動読み取り"
              onValueChange={onToggleAutoRecognize}
              thumbColor={theme.ink}
              trackColor={{ true: theme.accent, false: theme.border }}
              value={settings.autoRecognize}
            />
          </View>
          <Text style={[styles.description, chromeFont(theme, 'regular'), { color: theme.inkMuted }]}>
            曲が替わったときや、無音のあとに音が戻ったとき、自動で曲を読み取ります。
          </Text>
          {patternReading === undefined ? null : (
            <View style={[styles.devBlock, { borderTopColor: theme.border }]} testID="pattern-reading">
              <Text style={[styles.devHeading, chromeFont(theme, 'regular'), { color: theme.inkMuted }]}>
                開発用：音の見え方の選択
              </Text>
              {patternReadingLines(patternReading).map((line, i) => (
                <Text
                  key={i}
                  style={[styles.devLine, { color: theme.inkMuted }]}
                  testID={`pattern-reading-line-${i}`}
                >
                  {line}
                </Text>
              ))}
            </View>
          )}
          <ChromeButton label="閉じる" onPress={onClose} testID="settings-close" theme={theme} />
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  sheet: {
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    borderTopWidth: 1,
    gap: 14,
    padding: 24,
    paddingBottom: 40,
  },
  heading: {
    fontSize: 15,
    letterSpacing: 2,
  },
  row: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  label: {
    fontSize: 14,
  },
  description: {
    fontSize: 12,
    lineHeight: 19,
  },
  devBlock: {
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: 2,
    paddingTop: 10,
  },
  devHeading: {
    fontSize: 10,
    letterSpacing: 1,
    marginBottom: 2,
  },
  devLine: {
    fontFamily: 'Menlo',
    fontSize: 10,
    lineHeight: 15,
  },
});
