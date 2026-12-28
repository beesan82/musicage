import { memo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { NativeScrollEvent, NativeSyntheticEvent } from 'react-native';

import { DEFAULT_CHROME_THEME, chromeFont } from '../theme/chrome';
import type { ChromeTheme } from '../theme/chrome';
import { MIN_TOUCH, RADIUS, SPACE, TYPE } from '../theme/tokens';
import { PATTERN_OPTIONS } from '../visualizer/patternChoice';
import type { PatternChoice } from '../visualizer/patternChoice';
import { PATTERN_PREVIEWS, PREVIEW_HEIGHT, PREVIEW_WIDTH } from '../visualizer/patternPreview';
import type { PreviewShape } from '../visualizer/patternPreview';
import type { VisualizerKey } from '../visualizer/patterns';
import { Tick } from './Tick';

export interface BackgroundStripProps {
  /** The owner's choice: the draw, or one pattern for every song. */
  choice: PatternChoice;
  /** The pattern on stage now, however it got there; null when there is none. */
  shown: VisualizerKey | null;
  onSelect(next: PatternChoice): void;
  /**
   * Where the strip was left, pt: it is unmounted while the controls are
   * hidden. A ref, read at mount only, so a scroll does not render the strip.
   */
  offsetRef?: { readonly current: number };
  /** The strip is being scrolled: its place, pt. */
  onScrolled?(offset: number): void;
  theme?: ChromeTheme;
}

/** How often a scroll reports its place, ms: it only has to keep the controls from leaving. */
const SCROLL_REPORT_MS = 200;

function shapeStyle({ x, y, width, height, radius = 0, rotate = 0, outline = false, opacity = 1 }: PreviewShape, ink: string) {
  return {
    left: x,
    top: y,
    width,
    height,
    borderRadius: radius,
    opacity,
    transform: [{ rotate: `${rotate}deg` }],
    ...(outline ? { borderColor: ink, borderWidth: 1 } : { backgroundColor: ink }),
  };
}

/**
 * The background picker (design spec §9.1 "手動の固定"): one low band at the
 * foot of the stage, up and gone with the controls, so the stage stays in
 * view while a background is tried. The choice has the tick, the bold name
 * and the accent edge; the pattern on stage has the dot (under 自動 the two are
 * on different items). Memoised: the app renders with the beat.
 */
export const BackgroundStrip = memo(function BackgroundStrip({
  choice,
  shown,
  onSelect,
  offsetRef,
  onScrolled,
  theme = DEFAULT_CHROME_THEME,
}: BackgroundStripProps) {
  // Fixed at mount: a changing contentOffset would pull at a scroll under way.
  const [startAt] = useState(() => ({ x: offsetRef?.current ?? 0, y: 0 }));

  return (
    <ScrollView
      accessibilityLabel="背景"
      accessibilityRole="radiogroup"
      contentContainerStyle={styles.content}
      contentOffset={startAt}
      horizontal
      onScroll={(event: NativeSyntheticEvent<NativeScrollEvent>) => onScrolled?.(event.nativeEvent.contentOffset.x)}
      scrollEventThrottle={SCROLL_REPORT_MS}
      showsHorizontalScrollIndicator={false}
      style={[styles.strip, { backgroundColor: theme.scrim }]}
      testID="background-strip"
    >
      {PATTERN_OPTIONS.map(({ value, label }) => {
        const checked = value === choice;
        const onStage = value === shown;
        return (
          <Pressable
            accessibilityLabel={label}
            accessibilityRole="radio"
            accessibilityState={{ checked }}
            accessibilityValue={onStage ? { text: '表示中' } : undefined}
            key={value}
            onPress={() => onSelect(value)}
            style={styles.item}
            testID={`background-option-${value}`}
          >
            {({ pressed }) => (
              <>
                <View
                  style={[
                    styles.picture,
                    { backgroundColor: theme.surface, borderColor: checked ? theme.accent : theme.border },
                  ]}
                >
                  <View style={styles.drawing} testID={`background-preview-${value}`}>
                    {PATTERN_PREVIEWS[value as Exclude<PatternChoice, 'bars'>].map((shape, i) => (
                      <View key={i} style={[styles.shape, shapeStyle(shape, theme.ink)]} />
                    ))}
                  </View>
                  {checked || pressed ? <View style={[styles.drawing, { backgroundColor: theme.pressed }]} /> : null}
                  {onStage ? (
                    <View
                      style={[styles.mark, styles.shownMark, { backgroundColor: theme.surface }]}
                      testID={`background-shown-${value}`}
                    >
                      <View style={[styles.dot, { backgroundColor: theme.ink }]} />
                    </View>
                  ) : null}
                  {checked ? (
                    <View style={[styles.mark, styles.checkedMark, { backgroundColor: theme.surface }]}>
                      <Tick color={theme.ink} testID={`background-check-${value}`} />
                    </View>
                  ) : null}
                </View>
                <Text
                  numberOfLines={1}
                  style={[styles.name, chromeFont(theme, checked ? 'bold' : 'regular'), { color: theme.ink }]}
                >
                  {label}
                </Text>
              </>
            )}
          </Pressable>
        );
      })}
    </ScrollView>
  );
});

const MARK_SIZE = 16;

const styles = StyleSheet.create({
  // As high as its items: 4 + 36 + 4 + 20 + 4 = 68pt.
  strip: {
    alignSelf: 'stretch',
    flexGrow: 0,
  },
  content: {
    gap: SPACE.xs,
    paddingHorizontal: SPACE.lg,
    paddingVertical: SPACE.xxs,
  },
  item: {
    alignItems: 'center',
    gap: SPACE.xxs,
    minHeight: MIN_TOUCH,
    minWidth: PREVIEW_WIDTH,
  },
  picture: {
    borderRadius: RADIUS.control,
    borderWidth: 1,
    height: PREVIEW_HEIGHT,
    overflow: 'hidden',
    width: PREVIEW_WIDTH,
  },
  // Over the border's inside edge, so the coordinates are the picture's own.
  drawing: {
    height: PREVIEW_HEIGHT,
    left: -1,
    position: 'absolute',
    top: -1,
    width: PREVIEW_WIDTH,
  },
  shape: {
    position: 'absolute',
  },
  mark: {
    alignItems: 'center',
    borderRadius: MARK_SIZE / 2,
    height: MARK_SIZE,
    justifyContent: 'center',
    position: 'absolute',
    top: 1,
    width: MARK_SIZE,
  },
  shownMark: {
    left: 1,
  },
  checkedMark: {
    right: 1,
  },
  dot: {
    borderRadius: 3,
    height: 6,
    width: 6,
  },
  name: {
    ...TYPE.note,
  },
});
