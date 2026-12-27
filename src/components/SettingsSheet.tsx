import { Modal, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';

import { INTENSITY_OPTIONS } from '../settings/intensity';
import type { Intensity } from '../settings/intensity';
import type { Settings } from '../settings/settingsStore';
import { DEFAULT_CHROME_THEME, chromeFont } from '../theme/chrome';
import type { ChromeTheme } from '../theme/chrome';
import { MIN_TOUCH, RADIUS, SPACE, TYPE } from '../theme/tokens';
import { AUTO_PATTERN, PATTERN_OPTIONS } from '../visualizer/patternChoice';
import type { PatternChoice } from '../visualizer/patternChoice';
import { patternReadingLines } from '../visualizer/patternReading';
import type { PatternReading } from '../visualizer/patternReading';
import { ChromeButton } from './ChromeButton';

export interface SettingsSheetProps {
  visible: boolean;
  settings: Settings;
  onToggleAutoRecognize(next: boolean): void;
  onSelectIntensity(next: Intensity): void;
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

interface SettingOptionProps {
  /** The setting it belongs to: the testIDs are `${name}-option-${value}` and `${name}-check-${value}`. */
  name: string;
  value: string;
  label: string;
  checked: boolean;
  onPress(): void;
  theme: ChromeTheme;
  style?: StyleProp<ViewStyle>;
}

/** One choice of a radio group. The current one has the tick, the bold name and the accent rule. */
function SettingOption({ name, value, label, checked, onPress, theme, style }: SettingOptionProps) {
  return (
    <Pressable
      accessibilityLabel={label}
      accessibilityRole="radio"
      accessibilityState={{ checked }}
      hitSlop={SPACE.xxs}
      onPress={onPress}
      style={({ pressed }) => [
        styles.option,
        {
          backgroundColor: checked || pressed ? theme.pressed : theme.scrim,
          borderColor: checked ? theme.accent : theme.border,
        },
        style,
      ]}
      testID={`${name}-option-${value}`}
    >
      <Text
        style={[styles.optionLabel, chromeFont(theme, checked ? 'bold' : 'regular'), { color: theme.ink }]}
      >
        {label}
      </Text>
      {/* The slot is always there, so a name does not move when it is picked. */}
      <View style={styles.checkSlot}>
        {checked ? (
          <View style={[styles.check, { borderColor: theme.ink }]} testID={`${name}-check-${value}`} />
        ) : null}
      </View>
    </Pressable>
  );
}

/** Sizes and spacing come from theme/tokens.ts (docs/design-tokens.md), colours from the theme. */
export function SettingsSheet({
  visible,
  settings,
  onToggleAutoRecognize,
  onSelectIntensity,
  onSelectPattern,
  onClose,
  theme = DEFAULT_CHROME_THEME,
  patternReading,
}: SettingsSheetProps) {
  const titleStyle = [styles.title, chromeFont(theme, 'bold'), { color: theme.ink }];
  const noteStyle = [styles.note, chromeFont(theme, 'regular'), { color: theme.inkMuted }];

  return (
    <Modal animationType="slide" onRequestClose={onClose} transparent visible={visible}>
      <View style={[styles.backdrop, { backgroundColor: theme.scrim }]} testID="settings-backdrop">
        <View
          style={[styles.sheet, { backgroundColor: theme.surface, borderTopColor: theme.border }]}
          testID="settings-sheet"
        >
          <Text
            accessibilityRole="header"
            style={[styles.heading, chromeFont(theme, 'bold'), { color: theme.ink }]}
          >
            設定
          </Text>
          <ScrollView contentContainerStyle={styles.content} style={styles.scroll}>
            <View style={styles.section}>
              {/* The switch alone is under 44pt, so its whole row takes the tap. The
                  switch claims its own touches, and stays the one spoken element. */}
              <Pressable
                accessible={false}
                onPress={() => onToggleAutoRecognize(!settings.autoRecognize)}
                style={styles.row}
                testID="auto-recognize-row"
              >
                <Text style={titleStyle}>曲の自動読み取り</Text>
                <Switch
                  accessibilityLabel="曲の自動読み取り"
                  onValueChange={onToggleAutoRecognize}
                  thumbColor={theme.ink}
                  trackColor={{ true: theme.accent, false: theme.border }}
                  value={settings.autoRecognize}
                />
              </Pressable>
              <Text style={noteStyle}>
                曲が替わったときや、無音のあとに音が戻ったとき、自動で曲を読み取ります。
              </Text>
            </View>
            <View style={styles.section}>
              <Text accessibilityRole="header" style={titleStyle}>
                演出の強さ
              </Text>
              <View accessibilityLabel="演出の強さ" accessibilityRole="radiogroup" style={styles.optionRow}>
                {INTENSITY_OPTIONS.map(({ value, label }) => (
                  <SettingOption
                    checked={settings.intensity === value}
                    key={value}
                    label={label}
                    name="intensity"
                    onPress={() => onSelectIntensity(value)}
                    style={styles.optionInRow}
                    theme={theme}
                    value={value}
                  />
                ))}
              </View>
              <Text style={noteStyle}>
                「控えめ」は歌詞の読みやすさを優先し、「派手」は背景と文字の動きが強くなります。
              </Text>
            </View>
            <View style={styles.section}>
              <Text accessibilityRole="header" style={titleStyle}>
                背景パターン
              </Text>
              <View accessibilityLabel="背景パターン" accessibilityRole="radiogroup" style={styles.options}>
                {PATTERN_OPTIONS.map(({ value, label }) => (
                  <SettingOption
                    checked={settings.pattern === value}
                    key={value}
                    label={label}
                    name="pattern"
                    onPress={() => onSelectPattern(value)}
                    theme={theme}
                    value={value}
                  />
                ))}
              </View>
              <Text style={noteStyle}>
                「自動」では曲ごとに選びます。ほかを選ぶと、どの曲でもその背景になります。時計と歌詞カードの画面は変わりません。
              </Text>
            </View>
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
    borderTopLeftRadius: RADIUS.sheet,
    borderTopRightRadius: RADIUS.sheet,
    borderTopWidth: 1,
    gap: SPACE.md,
    maxHeight: '85%',
    paddingBottom: SPACE.foot,
    paddingHorizontal: SPACE.md,
    paddingTop: SPACE.lg,
  },
  heading: {
    ...TYPE.heading,
    letterSpacing: 2,
  },
  // On a short screen the settings scroll; the heading and the close button stay.
  scroll: {
    flexGrow: 0,
    flexShrink: 1,
  },
  content: {
    gap: SPACE.lg,
  },
  section: {
    gap: SPACE.xs,
  },
  row: {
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
  options: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACE.xs,
  },
  // The three intensities share one row equally.
  optionRow: {
    flexDirection: 'row',
    gap: SPACE.xs,
  },
  optionInRow: {
    flexBasis: 0,
  },
  // Two to a row: a third would not fit beside them, and they grow to fill it.
  option: {
    alignItems: 'center',
    borderRadius: RADIUS.control,
    borderWidth: 1,
    flexBasis: '45%',
    flexDirection: 'row',
    flexGrow: 1,
    gap: SPACE.xxs,
    justifyContent: 'space-between',
    minHeight: MIN_TOUCH,
    paddingHorizontal: SPACE.sm,
    paddingVertical: SPACE.xs,
  },
  optionLabel: {
    ...TYPE.body,
    flexShrink: 1,
  },
  checkSlot: {
    alignItems: 'center',
    height: 12,
    justifyContent: 'center',
    width: 12,
  },
  // A tick drawn from two sides of a box: it needs no glyph from the font.
  check: {
    borderBottomWidth: 2,
    borderRightWidth: 2,
    height: 11,
    marginBottom: 3,
    transform: [{ rotate: '45deg' }],
    width: 6,
  },
  devBlock: {
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: SPACE.xxs,
    paddingTop: SPACE.sm,
  },
  devHeading: {
    ...TYPE.dev,
    letterSpacing: 1,
  },
  devLine: {
    ...TYPE.dev,
    fontFamily: 'Menlo',
  },
});
