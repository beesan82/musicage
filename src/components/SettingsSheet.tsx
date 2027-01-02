import { KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';

import type { MuseLink } from '../preview/useMuseLink';
import { INTENSITY_OPTIONS } from '../settings/intensity';
import type { Intensity } from '../settings/intensity';
import type { Settings } from '../settings/settingsStore';
import { DEFAULT_CHROME_THEME, chromeFont } from '../theme/chrome';
import type { ChromeTheme } from '../theme/chrome';
import { MIN_TOUCH, RADIUS, SPACE, TYPE } from '../theme/tokens';
import { AUTO_PATTERN } from '../visualizer/patternChoice';
import { patternReadingLines } from '../visualizer/patternReading';
import type { PatternReading } from '../visualizer/patternReading';
import { ChromeButton } from './ChromeButton';
import { MuseSettings } from './MuseSettings';
import { PreviewSettings } from './PreviewSettings';
import { Tick } from './Tick';

export interface SettingsSheetProps {
  visible: boolean;
  settings: Settings;
  onToggleAutoRecognize(next: boolean): void;
  onSelectIntensity(next: Intensity): void;
  /** The preview mode as a whole; Decisions and Muse have their own switches under it. */
  onTogglePreview(next: boolean): void;
  onToggleDecisions(next: boolean): void;
  /** The bridge token to store; empty to erase the stored one. */
  onSaveToken(next: string): void;
  onToggleMuse(next: boolean): void;
  museLink: MuseLink;
  onClose(): void;
  theme?: ChromeTheme;
  /**
   * The current song's pattern draw (development readout, design spec
   * §9.1). Shown at the foot of the sheet, never on the stage. The app passes
   * it in development builds only; omitted, the section is not drawn.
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
}

/** One choice of a radio group. The current one has the tick, the bold name and the accent rule. */
function SettingOption({ name, value, label, checked, onPress, theme }: SettingOptionProps) {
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
        {checked ? <Tick color={theme.ink} testID={`${name}-check-${value}`} /> : null}
      </View>
    </Pressable>
  );
}

/**
 * The settings that need no look at the stage while they are made; the
 * background is picked on the stage itself (BackgroundStrip). Sizes and spacing
 * come from theme/tokens.ts (docs/design-tokens.md), colours from the theme.
 */
export function SettingsSheet({
  visible,
  settings,
  onToggleAutoRecognize,
  onSelectIntensity,
  onTogglePreview,
  onToggleDecisions,
  onSaveToken,
  onToggleMuse,
  museLink,
  onClose,
  theme = DEFAULT_CHROME_THEME,
  patternReading,
}: SettingsSheetProps) {
  const titleStyle = [styles.title, chromeFont(theme, 'bold'), { color: theme.ink }];
  const noteStyle = [styles.note, chromeFont(theme, 'regular'), { color: theme.inkMuted }];

  return (
    <Modal animationType="slide" onRequestClose={onClose} transparent visible={visible}>
      {/* The token field is near the foot of the sheet: the keyboard lifts it. */}
      <KeyboardAvoidingView
        behavior="padding"
        style={[styles.backdrop, { backgroundColor: theme.scrim }]}
        testID="settings-backdrop"
      >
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
          <ScrollView
            alwaysBounceVertical={false}
            contentContainerStyle={styles.content}
            keyboardShouldPersistTaps="handled"
            style={styles.scroll}
          >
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
              <Pressable
                accessible={false}
                onPress={() => onTogglePreview(!settings.previewMaster)}
                style={styles.row}
                testID="preview-row"
              >
                <Text style={titleStyle}>プレビューモード</Text>
                <Switch
                  accessibilityLabel="プレビューモード"
                  onValueChange={onTogglePreview}
                  thumbColor={theme.ink}
                  trackColor={{ true: theme.accent, false: theme.border }}
                  value={settings.previewMaster}
                />
              </Pressable>
              <Text style={noteStyle}>
                {settings.previewMaster
                  ? 'オフにすると、下の2つの機能が止まります。トークンと設定は残ります。'
                  : 'AIが背景や演出を選ぶ、試作中の機能です。オンにすると、ここに設定が出ます。'}
              </Text>
            </View>
            {settings.previewMaster ? (
              <>
                <PreviewSettings
                  enabled={settings.previewMode}
                  hasToken={settings.bridgeToken !== ''}
                  onSaveToken={onSaveToken}
                  onToggle={onToggleDecisions}
                  theme={theme}
                />
                <MuseSettings
                  enabled={settings.museMode}
                  link={museLink}
                  onToggle={onToggleMuse}
                  theme={theme}
                />
              </>
            ) : null}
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
      </KeyboardAvoidingView>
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
  // With the preview mode off only its switch is added to the first two
  // settings. It scrolls, inside the sheet, where the rest does not fit: the
  // preview mode's settings and open guides, a small screen, a large system
  // text size, the keyboard, the development readout.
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
  // The three intensities share one row equally.
  optionRow: {
    flexDirection: 'row',
    gap: SPACE.xs,
  },
  option: {
    alignItems: 'center',
    borderRadius: RADIUS.control,
    borderWidth: 1,
    flexBasis: 0,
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
