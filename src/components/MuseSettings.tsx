import { useState } from 'react';
import { Pressable, StyleSheet, Switch, Text, TextInput, View } from 'react-native';

import { PAIRING_GUIDE, SDK_TOKEN_GUIDE } from '../preview/guideCopy';
import { pairingText } from '../preview/museCopy';
import type { MuseLink } from '../preview/useMuseLink';
import { cleanToken } from '../settings/bridgeToken';
import { chromeFont } from '../theme/chrome';
import type { ChromeTheme } from '../theme/chrome';
import { MIN_TOUCH, RADIUS, SPACE, TYPE } from '../theme/tokens';
import { ChromeButton } from './ChromeButton';
import { SetupGuide } from './SetupGuide';

export interface MuseSettingsProps {
  enabled: boolean;
  onToggle(next: boolean): void;
  link: MuseLink;
  theme: ChromeTheme;
}

const TITLE = 'Muse接続（演出案）';

/**
 * The Muse staging (design spec §12), shown while the preview mode is on, and on
 * or off apart from Decisions: the switch, and while it is on the SDK token and the pairing. The
 * token typed goes to the native side and nowhere else; it cannot be read back.
 */
export function MuseSettings({ enabled, onToggle, link, theme }: MuseSettingsProps) {
  const [draft, setDraft] = useState('');
  const token = cleanToken(draft);
  const hasToken = link.status?.hasToken === true;
  const waiting = link.status?.pairing === 'waiting';
  const save = () => {
    if (token === '') return;
    link.saveToken(token);
    setDraft('');
  };
  const noteStyle = [styles.note, chromeFont(theme, 'regular'), { color: theme.inkMuted }];

  return (
    <View style={styles.section}>
      <Pressable accessible={false} onPress={() => onToggle(!enabled)} style={styles.row} testID="muse-row">
        <Text style={[styles.title, chromeFont(theme, 'bold'), { color: theme.ink }]}>{TITLE}</Text>
        <Switch
          accessibilityLabel={TITLE}
          onValueChange={onToggle}
          thumbColor={theme.ink}
          trackColor={{ true: theme.accent, false: theme.border }}
          value={enabled}
        />
      </Pressable>
      <Text style={noteStyle}>
        曲ごとの演出案をMuseが作ります。送るのは曲名、アーティスト名、アルバム名、曲の長さと構成の数値で、歌詞は送りません。
      </Text>
      <Text style={noteStyle} testID="muse-guess-note">
        曲が見つからないときは、Museが曲名を推測して候補を1つ出します。そのためにiPhoneの中で歌声を文字にし、聞き取った言葉の一部と音の特徴を送ります。音声は送りません。
      </Text>
      {!enabled ? null : !link.available ? (
        <Text style={noteStyle} testID="muse-unavailable">
          このビルドではMuseに接続できません。演出は既定のままです。
        </Text>
      ) : (
        <>
          <View style={styles.row}>
            <TextInput
              accessibilityLabel="Muse SDKトークン"
              autoCapitalize="none"
              autoComplete="off"
              autoCorrect={false}
              onChangeText={setDraft}
              onSubmitEditing={save}
              placeholder={hasToken ? '新しいトークンに替える' : 'SDKトークン'}
              placeholderTextColor={theme.inkMuted}
              returnKeyType="done"
              secureTextEntry
              spellCheck={false}
              style={[
                styles.field,
                chromeFont(theme, 'regular'),
                { backgroundColor: theme.scrim, borderColor: theme.border, color: theme.ink },
              ]}
              testID="muse-token-input"
              value={draft}
            />
            <ChromeButton
              accessibilityLabel="SDKトークンを保存"
              disabled={token === ''}
              label="保存"
              onPress={save}
              testID="muse-token-save"
              theme={theme}
            />
            {hasToken ? (
              <ChromeButton
                accessibilityLabel="保存したSDKトークンを消去"
                label="消去"
                onPress={() => link.saveToken('')}
                testID="muse-token-clear"
                theme={theme}
              />
            ) : null}
          </View>
          <Text style={noteStyle} testID="muse-token-status">
            {hasToken ? 'SDKトークンは保存済みです。' : 'SDKトークンは未入力です。'}
          </Text>
          {/* One under the other, so both can be open and read through. */}
          <View>
            <SetupGuide guide={SDK_TOKEN_GUIDE} testID="muse-token-guide" theme={theme} />
            <SetupGuide guide={PAIRING_GUIDE} testID="muse-pairing-guide" theme={theme} />
          </View>
          <View style={styles.start}>
            <ChromeButton
              label={
                waiting
                  ? 'ペアリングをやめる'
                  : link.status?.pairing === 'paired'
                    ? 'ペアリングをやり直す'
                    : 'ペアリングを始める'
              }
              onPress={waiting ? link.stopPairing : link.startPairing}
              testID="muse-pairing"
              theme={theme}
            />
          </View>
          <Text style={noteStyle} testID="muse-pairing-status">
            {pairingText(link.status, link.actionFailed)}
          </Text>
        </>
      )}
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
  start: {
    alignItems: 'flex-start',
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
