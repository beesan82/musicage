import { memo, useEffect, useRef } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { AccessibilityActionEvent, GestureResponderEvent } from 'react-native';

import {
  OFFSET_STEP_MS,
  angleDelta,
  formatOffset,
  offsetOfTurn,
  touchAngle,
  turnDial,
  turnOfOffset,
} from '../sync/offsetDial';
import { DEFAULT_CHROME_THEME, chromeFont } from '../theme/chrome';
import type { ChromeTheme } from '../theme/chrome';
import { RADIUS, SPACE, TYPE } from '../theme/tokens';

export const DIAL_SIZE = 88;
/** The marks on the dial, three notches apart; the first is the pointer. */
const MARKS = [0, 36, 72, 108, 144, 180, 216, 252, 288, 324];

export interface OffsetDialProps {
  /** The lyrics' correction, ms; positive brings them earlier. */
  value: number;
  onChange(next: number): void;
  /** A finger is on the dial, or has left it: the controls stay up meanwhile. */
  onHold(held: boolean): void;
  theme?: ChromeTheme;
}

interface Grip {
  /** The dial's centre on the page, from where the finger came down. */
  x: number;
  y: number;
  /** Where the finger was last; null while it crosses the centre. */
  angle: number | null;
}

/**
 * The timing dial (design spec §10.5): a finger goes round it, clockwise for
 * earlier lyrics. Only the turn counts, not where the dial is taken hold of.
 */
export const OffsetDial = memo(function OffsetDial({
  value,
  onChange,
  onHold,
  theme = DEFAULT_CHROME_THEME,
}: OffsetDialProps) {
  const gripRef = useRef<Grip | null>(null);
  // The turn between notches too, so that a slow turn adds up.
  const turnRef = useRef(turnOfOffset(value));
  const sentRef = useRef(value);
  useEffect(() => {
    // Set from outside (a reset): the dial goes on from there.
    if (value === sentRef.current) return;
    sentRef.current = value;
    turnRef.current = turnOfOffset(value);
  }, [value]);

  const onHoldRef = useRef(onHold);
  onHoldRef.current = onHold;
  // Taken away under the finger (the song changed), it gets no release.
  useEffect(() => () => onHoldRef.current(false), []);

  const send = (next: number) => {
    if (next === sentRef.current) return;
    sentRef.current = next;
    onChange(next);
  };

  const grant = ({ nativeEvent: touch }: GestureResponderEvent) => {
    const dx = touch.locationX - DIAL_SIZE / 2;
    const dy = touch.locationY - DIAL_SIZE / 2;
    gripRef.current = { x: touch.pageX - dx, y: touch.pageY - dy, angle: touchAngle(dx, dy) };
    onHold(true);
  };
  const move = ({ nativeEvent: touch }: GestureResponderEvent) => {
    const grip = gripRef.current;
    if (grip === null) return;
    const angle = touchAngle(touch.pageX - grip.x, touch.pageY - grip.y);
    if (angle !== null && grip.angle !== null) {
      turnRef.current = turnDial(turnRef.current, angleDelta(grip.angle, angle));
      send(offsetOfTurn(turnRef.current));
    }
    grip.angle = angle;
  };
  const release = () => {
    gripRef.current = null;
    onHold(false);
  };

  const step = ({ nativeEvent }: AccessibilityActionEvent) => {
    const by = nativeEvent.actionName === 'increment' ? OFFSET_STEP_MS : -OFFSET_STEP_MS;
    turnRef.current = turnOfOffset(sentRef.current + by);
    send(offsetOfTurn(turnRef.current));
  };

  return (
    <View
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      accessibilityLabel="歌詞のタイミング"
      accessibilityRole="adjustable"
      accessibilityValue={{ text: formatOffset(value) }}
      accessible
      onAccessibilityAction={step}
      onResponderGrant={grant}
      onResponderMove={move}
      onResponderRelease={release}
      onResponderTerminate={release}
      onResponderTerminationRequest={() => false}
      onStartShouldSetResponder={() => true}
      style={[styles.dial, { backgroundColor: theme.scrim, borderColor: theme.border }]}
      testID="offset-dial"
    >
      {/* Untouchable, so that a touch is always located on the dial itself. */}
      <View
        pointerEvents="none"
        style={[styles.face, { transform: [{ rotate: `${turnOfOffset(value)}deg` }] }]}
        testID="offset-dial-face"
      >
        {MARKS.map((angle) => (
          <View key={angle} style={[styles.spoke, { transform: [{ rotate: `${angle}deg` }] }]}>
            <View
              style={
                angle === 0
                  ? [styles.pointer, { backgroundColor: theme.accent }]
                  : [styles.mark, { backgroundColor: theme.inkMuted }]
              }
            />
          </View>
        ))}
      </View>
    </View>
  );
});

function directionOf(value: number): string {
  if (value === 0) return '歌詞のタイミング';
  return value > 0 ? '歌詞を早める' : '歌詞を遅らせる';
}

/** The correction in figures and words; it stands away from the dial, clear of the finger. */
export function OffsetReadout({
  value,
  theme = DEFAULT_CHROME_THEME,
}: {
  value: number;
  theme?: ChromeTheme;
}) {
  return (
    <View style={[styles.readout, { backgroundColor: theme.scrim }]}>
      <Text style={[styles.value, chromeFont(theme, 'bold'), { color: theme.ink }]} testID="offset-value">
        {formatOffset(value)}
      </Text>
      <Text style={[styles.direction, chromeFont(theme, 'regular'), { color: theme.inkMuted }]}>
        {directionOf(value)}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  dial: {
    borderRadius: DIAL_SIZE / 2,
    borderWidth: 1,
    height: DIAL_SIZE,
    width: DIAL_SIZE,
  },
  // Over the border's inside edge, so that its centre is the dial's.
  face: {
    height: DIAL_SIZE,
    left: -1,
    position: 'absolute',
    top: -1,
    width: DIAL_SIZE,
  },
  spoke: {
    alignItems: 'center',
    height: DIAL_SIZE,
    left: 0,
    paddingTop: SPACE.xs,
    position: 'absolute',
    top: 0,
    width: DIAL_SIZE,
  },
  mark: {
    height: 8,
    width: 1,
  },
  pointer: {
    borderRadius: 2,
    height: 16,
    width: 4,
  },
  readout: {
    alignItems: 'baseline',
    borderRadius: RADIUS.control,
    flexDirection: 'row',
    gap: SPACE.xs,
    paddingHorizontal: SPACE.xs,
  },
  value: {
    ...TYPE.heading,
    fontVariant: ['tabular-nums'],
  },
  direction: {
    ...TYPE.note,
  },
});
