import { Pressable, StyleSheet, Text } from 'react-native';

import { DEFAULT_CHROME_THEME, chromeFont } from '../theme/chrome';
import type { ChromeTheme } from '../theme/chrome';
import { MIN_TOUCH, RADIUS, SPACE, TYPE } from '../theme/tokens';

export interface ChromeButtonProps {
  label: string;
  onPress(): void;
  /** Spoken name when it differs from the printed label. */
  accessibilityLabel?: string;
  disabled?: boolean;
  /** The one main action: its rule is printed in the spot colour. */
  primary?: boolean;
  theme?: ChromeTheme;
  testID?: string;
}

/**
 * The chrome's single button: a ruled field on the stage, not a pill. Sizes come
 * from theme/tokens.ts. The label is in full ink, so that it keeps 10:1 on the
 * pressed ground too.
 */
export function ChromeButton({
  label,
  onPress,
  accessibilityLabel = label,
  disabled = false,
  primary = false,
  theme = DEFAULT_CHROME_THEME,
  testID,
}: ChromeButtonProps) {
  return (
    <Pressable
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        {
          backgroundColor: pressed && !disabled ? theme.pressed : theme.scrim,
          borderColor: primary ? theme.accent : theme.border,
        },
        disabled ? styles.disabled : null,
      ]}
      testID={testID}
    >
      <Text style={[styles.label, chromeFont(theme, 'bold'), { color: theme.ink }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    alignItems: 'center',
    borderRadius: RADIUS.control,
    borderWidth: 1,
    justifyContent: 'center',
    minHeight: MIN_TOUCH,
    paddingHorizontal: SPACE.sm,
  },
  disabled: {
    opacity: 0.4,
  },
  label: {
    ...TYPE.body,
    letterSpacing: 1.5,
  },
});
