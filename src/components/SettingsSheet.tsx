import { Modal, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';

import type { Settings } from '../settings/settingsStore';
import { DEFAULT_CHROME_THEME, chromeFont } from '../theme/chrome';
import type { ChromeTheme } from '../theme/chrome';
import { AUTO_PATTERN, PATTERN_OPTIONS } from '../visualizer/patternChoice';
import type { PatternChoice } from '../visualizer/patternChoice';
import { patternReadingLines } from '../visualizer/patternReading';
import type { PatternReading } from '../visualizer/patternReading';
import { ChromeButton } from './ChromeButton';

export interface SettingsSheetProps {
  visible: boolean;
  settings: Settings;
  onToggleAutoRecognize(next: boolean): void;
  onSelectPattern(next: PatternChoice): void;
  onClose(): void;
  theme?: ChromeTheme;
  /**
   * The current song's pattern draw (development readout, design spec
   * §9.1). Shown at the foot of the sheet, never on the stage; omitted, the
   * section is not drawn.
   */
  patternReading?: PatternReading | null;
}

export function SettingsSheet({
  visible,
  settings,
  onToggleAutoRecognize,
  onSelectPattern,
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
          <ScrollView contentContainerStyle={styles.content} style={styles.scroll}>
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
            <Text style={[styles.label, chromeFont(theme, 'regular'), { color: theme.ink }]}>
              背景パターン
            </Text>
            <View accessibilityLabel="背景パターン" accessibilityRole="radiogroup" style={styles.options}>
              {PATTERN_OPTIONS.map(({ value, label }) => {
                const checked = settings.pattern === value;
                return (
                  <Pressable
                    accessibilityLabel={label}
                    accessibilityRole="radio"
                    accessibilityState={{ checked }}
                    hitSlop={4}
                    key={value}
                    onPress={() => onSelectPattern(value)}
                    style={({ pressed }) => [
                      styles.option,
                      {
                        backgroundColor: checked || pressed ? theme.pressed : theme.scrim,
                        borderColor: checked ? theme.accent : theme.border,
                      },
                    ]}
                    testID={`pattern-option-${value}`}
                  >
                    <Text style={[styles.optionLabel, chromeFont(theme, 'regular'), { color: theme.ink }]}>
                      {label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            <Text style={[styles.description, chromeFont(theme, 'regular'), { color: theme.inkMuted }]}>
              「自動」では曲ごとに選びます。ほかを選ぶと、どの曲でもその背景になります。時計と歌詞カードの画面は変わりません。
            </Text>
            {patternReading === undefined ? null : (
              <View style={[styles.devBlock, { borderTopColor: theme.border }]} testID="pattern-reading">
                <Text style={[styles.devHeading, chromeFont(theme, 'regular'), { color: theme.inkMuted }]}>
                  {settings.pattern === AUTO_PATTERN
                    ? '開発用：音の見え方の選択'
                    : '開発用：音の見え方の選択（固定中は使いません）'}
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
          </ScrollView>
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
    maxHeight: '85%',
    padding: 24,
    paddingBottom: 40,
  },
  heading: {
    fontSize: 15,
    letterSpacing: 2,
  },
  // On a short screen the settings scroll; the heading and the close button stay.
  scroll: {
    flexGrow: 0,
    flexShrink: 1,
  },
  content: {
    gap: 14,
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
  options: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  option: {
    borderRadius: 10,
    borderWidth: 1,
    justifyContent: 'center',
    minHeight: 36,
    paddingHorizontal: 12,
  },
  optionLabel: {
    fontSize: 12,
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
