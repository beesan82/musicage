import { useState } from 'react';
import { Pressable, StyleSheet, Switch, Text, TextInput, View } from 'react-native';

import { cleanToken } from '../settings/bridgeToken';
import { chromeFont } from '../theme/chrome';
import type { ChromeTheme } from '../theme/chrome';
import { MIN_TOUCH, RADIUS, SPACE, TYPE } from '../theme/tokens';
import { ChromeButton } from './ChromeButton';

export interface PreviewSettingsProps {
  enabled: boolean;
  /** Whether a token is stored. The token itself never comes here. */
  hasToken: boolean;
  onToggle(next: boolean): void;
  /** The token typed, without spaces; empty to erase the stored one. */
  onSaveToken(next: string): void;
  theme: ChromeTheme;
}

/**
 * The entrance of the preview mode (design spec §11): the switch and the
 * bridge token. A stored token cannot be read back: the field is for typing a
 * new one, masked, and is emptied when it is saved.
 */
export function PreviewSettings({ enabled, hasToken, onToggle, onSaveToken, theme }: PreviewSettingsProps) {
  const [draft, setDraft] = useState('');
  const token = cleanToken(draft);
  const save = () => {
    if (token === '') return;
    onSaveToken(token);
    setDraft('');
  };
  const noteStyle = [styles.note, chromeFont(theme, 'regular'), { color: theme.inkMuted }];

  return (
    <View style={styles.section}>
      <Pressable accessible={false} onPress={() => onToggle(!enabled)} style={styles.row} testID="preview-row">
        <Text style={[styles.title, chromeFont(theme, 'bold'), { color: theme.ink }]}>
          プレビューモード（Decisions）
        </Text>
        <Switch
          accessibilityLabel="プレビューモード（Decisions）"
          onValueChange={onToggle}
          thumbColor={theme.ink}
          trackColor={{ true: theme.accent, false: theme.border }}
          value={enabled}
        />
      </Pressable>
      <Text style={noteStyle}>
        曲の途中の背景をAIが選びます。送るのは音の特徴だけで、曲名や歌詞は送りません。
      </Text>
      <View style={styles.row}>
        <TextInput
          accessibilityLabel="ブリッジトークン"
          autoCapitalize="none"
          autoComplete="off"
          autoCorrect={false}
          onChangeText={setDraft}
          onSubmitEditing={save}
          placeholder={hasToken ? '新しいトークンに替える' : 'ブリッジトークン'}
          placeholderTextColor={theme.inkMuted}
          returnKeyType="done"
          secureTextEntry
          spellCheck={false}
          style={[
            styles.field,
            chromeFont(theme, 'regular'),
            { backgroundColor: theme.scrim, borderColor: theme.border, color: theme.ink },
          ]}
          testID="bridge-token-input"
          value={draft}
        />
        <ChromeButton
          accessibilityLabel="トークンを保存"
          disabled={token === ''}
          label="保存"
          onPress={save}
          testID="bridge-token-save"
          theme={theme}
        />
        {hasToken ? (
          <ChromeButton
            accessibilityLabel="保存したトークンを消去"
            label="消去"
            onPress={() => onSaveToken('')}
            testID="bridge-token-clear"
            theme={theme}
          />
        ) : null}
      </View>
      <Text style={noteStyle} testID="bridge-token-status">
        {hasToken
          ? 'トークンは保存済みです。'
          : enabled
            ? 'トークンが未入力のため、背景は端末内で選びます。'
            : 'トークンは未入力です。'}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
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
  // No line height: iOS sets a single-line field's text off centre with one.
  field: {
    borderRadius: RADIUS.control,
    borderWidth: 1,
    flex: 1,
    fontSize: TYPE.body.fontSize,
    minHeight: MIN_TOUCH,
    paddingHorizontal: SPACE.sm,
  },
});
