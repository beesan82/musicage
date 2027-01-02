import { Modal, ScrollView, StyleSheet, Text, View } from 'react-native';

import { sceneMotion, sceneTitle, themeTitle } from '../preview/museCopy';
import type { MuseScore } from '../preview/museScore';
import { chromeFont } from '../theme/chrome';
import type { ChromeTheme } from '../theme/chrome';
import { RADIUS, SPACE, TYPE } from '../theme/tokens';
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
 * The staging log (design spec §12): what Muse invented and from what, the
 * theme it read and which facts it read it from, and every scene with its own
 * reason. At most SCENES_MAX short scenes; the rest scrolls.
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
            {score.theme === null ? null : (
              <View style={styles.section} testID="muse-log-theme">
                <Text style={title}>{themeTitle(score.theme)}</Text>
                <Text style={note}>{score.theme.reason}</Text>
              </View>
            )}
            {score.scenes.map((scene) => {
              const place = scene.at === 0 ? `${scene.section}` : `${scene.section}-${scene.at}`;
              const motion = sceneMotion(scene);
              return (
                <View key={place} style={styles.section} testID={`muse-log-scene-${place}`}>
                  <Text style={title}>{sceneTitle(scene)}</Text>
                  {motion === null ? null : <Text style={note}>{motion}</Text>}
                  <Text style={note}>{scene.reason}</Text>
                </View>
              );
            })}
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
