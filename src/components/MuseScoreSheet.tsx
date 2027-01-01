import { Modal, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { MuseScore } from '../preview/museScore';
import { chromeFont } from '../theme/chrome';
import type { ChromeTheme } from '../theme/chrome';
import { RADIUS, SPACE, TYPE } from '../theme/tokens';
import { PATTERN_NAMES } from '../visualizer/patternChoice';
import { ChromeButton } from './ChromeButton';

export interface MuseScoreSheetProps {
  visible: boolean;
  score: MuseScore;
  /** A colour was moved to keep within the stage's limits. */
  adjusted: boolean;
  onClose(): void;
  theme: ChromeTheme;
}

/**
 * The staging log (design spec §12): what Muse invented and from what. At most
 * SCENES_MAX short scenes, so it stays near one screen.
 */
export function MuseScoreSheet({ visible, score, adjusted, onClose, theme }: MuseScoreSheetProps) {
  const title = [styles.title, chromeFont(theme, 'bold'), { color: theme.ink }];
  const note = [styles.note, chromeFont(theme, 'regular'), { color: theme.inkMuted }];

  return (
    <Modal animationType="slide" onRequestClose={onClose} transparent visible={visible}>
      <View style={[styles.backdrop, { backgroundColor: theme.scrim }]}>
        <View
          style={[styles.sheet, { backgroundColor: theme.surface, borderTopColor: theme.border }]}
          testID="muse-log"
        >
          <Text
            accessibilityRole="header"
            style={[styles.heading, chromeFont(theme, 'bold'), { color: theme.ink }]}
          >
            {score.system}
          </Text>
          <ScrollView alwaysBounceVertical={false} contentContainerStyle={styles.content} style={styles.scroll}>
            <View style={styles.section}>
              <Text style={title}>コンセプト</Text>
              <Text style={note}>{score.concept}</Text>
            </View>
            <View style={styles.section}>
              <Text style={title}>発明の理由</Text>
              <Text style={note}>{score.invention}</Text>
            </View>
            {adjusted ? (
              <Text style={note} testID="muse-log-adjusted">
                色は、明るさと読みやすさの決まりに合わせて調整しました。
              </Text>
            ) : null}
            {score.scenes.map(({ section, pattern, reason }) => (
              <View key={section} style={styles.section} testID={`muse-log-scene-${section}`}>
                <Text style={title}>{`区間${section}から: ${PATTERN_NAMES[pattern]}`}</Text>
                <Text style={note}>{reason}</Text>
              </View>
            ))}
          </ScrollView>
          <ChromeButton label="閉じる" onPress={onClose} testID="muse-log-close" theme={theme} />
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
  scroll: {
    flexGrow: 0,
    flexShrink: 1,
  },
  content: {
    gap: SPACE.md,
  },
  section: {
    gap: SPACE.xxs,
  },
  title: {
    ...TYPE.body,
  },
  note: {
    ...TYPE.note,
  },
});
