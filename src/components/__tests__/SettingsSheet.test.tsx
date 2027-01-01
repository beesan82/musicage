import { fireEvent, render } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { PALETTE_FAMILIES } from '../../direction/palettes';
import { DEFAULT_CHROME_THEME, chromeTheme } from '../../theme/chrome';
import type { ChromeTheme } from '../../theme/chrome';
import { MIN_TOUCH, TYPE } from '../../theme/tokens';
import { earLevelFromDb } from '../../audio/earLevel';
import type { MuseLink } from '../../preview/useMuseLink';
import { INTENSITY_OPTIONS } from '../../settings/intensity';
import type { Intensity } from '../../settings/intensity';
import type { PatternChoice } from '../../visualizer/patternChoice';
import { patternReadingLines } from '../../visualizer/patternReading';
import type { PatternReading } from '../../visualizer/patternReading';
import { SettingsSheet } from '../SettingsSheet';

const PREVIEW_OFF = { previewMode: false, bridgeToken: '', museMode: false };
const museLink: MuseLink = {
  available: true,
  status: null,
  actionFailed: false,
  send: null,
  saveToken: () => undefined,
  startPairing: () => undefined,
  stopPairing: () => undefined,
};
const museHandlers = { museLink, onToggleMuse: () => undefined };
const previewHandlers = { ...museHandlers, onTogglePreview: () => undefined, onSaveToken: () => undefined };

test('shows the auto-recognize switch with its value and calls onToggleAutoRecognize', async () => {
  const onToggle = jest.fn();
  const onClose = jest.fn();
  const screen = await render(
    <SettingsSheet
      {...previewHandlers}
      onClose={onClose}
      onSelectIntensity={jest.fn()}
      onToggleAutoRecognize={onToggle}
      settings={{ autoRecognize: true, pattern: 'auto', intensity: 'normal', ...PREVIEW_OFF }}
      visible
    />,
  );

  expect(screen.getByText('設定')).toBeTruthy();
  expect(
    screen.getByText('曲が替わったときや、無音のあとに音が戻ったとき、自動で曲を読み取ります。'),
  ).toBeTruthy();
  const toggle = screen.getByLabelText('曲の自動読み取り');
  expect(toggle.props.value).toBe(true);

  await fireEvent(toggle, 'valueChange', false);
  expect(onToggle).toHaveBeenCalledWith(false);

  await fireEvent.press(screen.getByRole('button', { name: '閉じる' }));
  expect(onClose).toHaveBeenCalledTimes(1);
});

const styleOf = (element: { props: { style?: unknown } }) =>
  StyleSheet.flatten(element.props.style as never) as Record<string, unknown>;

const renderSheet = (theme?: ChromeTheme) =>
  render(
    <SettingsSheet
      {...previewHandlers}
      onClose={jest.fn()}
      onSelectIntensity={jest.fn()} onToggleAutoRecognize={jest.fn()}
      settings={{ autoRecognize: true, pattern: 'auto', intensity: 'normal', ...PREVIEW_OFF }}
      theme={theme}
      visible
    />,
  );

test('the sheet is printed from the theme (stage F)', async () => {
  const theme = chromeTheme(PALETTE_FAMILIES.find((f) => f.key === 'midori')!.palette, {
    regular: 'Gothic-R',
    bold: 'Gothic-B',
  });
  const screen = await renderSheet(theme);

  expect(styleOf(screen.getByTestId('settings-backdrop')).backgroundColor).toBe(theme.scrim);
  expect(styleOf(screen.getByTestId('settings-sheet'))).toMatchObject({
    backgroundColor: theme.surface,
    borderTopColor: theme.border,
    borderTopWidth: 1,
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
  });
  expect(styleOf(screen.getByText('設定'))).toMatchObject({
    color: theme.ink,
    fontFamily: 'Gothic-B',
    fontSize: TYPE.heading.fontSize,
    letterSpacing: 2,
  });
  for (const title of ['曲の自動読み取り', '演出の強さ']) {
    expect(styleOf(screen.getByText(title))).toMatchObject({
      color: theme.ink,
      fontFamily: 'Gothic-B',
      fontSize: TYPE.body.fontSize,
    });
  }
  expect(
    styleOf(screen.getByText('曲が替わったときや、無音のあとに音が戻ったとき、自動で曲を読み取ります。')),
  ).toMatchObject({ color: theme.inkMuted, fontSize: TYPE.note.fontSize });
  // iOS host props of Switch: trackColor.true → onTintColor, .false → tintColor.
  const toggle = screen.getByLabelText('曲の自動読み取り');
  expect(toggle.props.onTintColor).toBe(theme.accent);
  expect(toggle.props.tintColor).toBe(theme.border);
  expect(toggle.props.thumbTintColor).toBe(theme.ink);
  expect(styleOf(screen.getByTestId('settings-close')).borderColor).toBe(theme.border);
});

describe('the development readout of the pattern choice (design spec §9.1)', () => {
  const sheet = (patternReading?: PatternReading | null, pattern: PatternChoice = 'auto') => (
    <SettingsSheet
      {...previewHandlers}
      onClose={jest.fn()}
      onSelectIntensity={jest.fn()}
      onToggleAutoRecognize={jest.fn()}
      patternReading={patternReading}
      settings={{ autoRecognize: true, pattern, intensity: 'normal', ...PREVIEW_OFF }}
      visible
    />
  );
  const sheetWith = (patternReading?: PatternReading | null) => render(sheet(patternReading));

  test('says when a fixed pattern stands in for the draw', async () => {
    const screen = await render(sheet(null));
    expect(screen.getByText('開発用：音の見え方の選択')).toBeTruthy();
    await screen.rerender(sheet(null, 'fog'));
    expect(screen.getByText('開発用：音の見え方の選択（固定中は使いません）')).toBeTruthy();
  });

  test('not drawn when the app passes nothing', async () => {
    const screen = await sheetWith(undefined);
    expect(screen.queryByTestId('pattern-reading')).toBeNull();
  });

  test('before a choice: one waiting line', async () => {
    const screen = await sheetWith(null);
    expect(screen.getByTestId('pattern-reading')).toBeTruthy();
    expect(screen.getByTestId('pattern-reading-line-0').props.children).toBe(patternReadingLines(null)[0]);
    expect(screen.queryByTestId('pattern-reading-line-1')).toBeNull();
  });

  test('after a draw: the key, where it was drawn from and the summary, as patternReadingLines gives them', async () => {
    const reading: PatternReading = {
      key: 'ripple',
      from: 'row',
      fallback: false,
      summary: {
        bpm: 124,
        bpmSpread: 0.01,
        tempoCoverage: 0.9,
        confidence: 0.7,
        energy: earLevelFromDb(-50),
        low: earLevelFromDb(-49),
        mid: earLevelFromDb(-54),
        high: earLevelFromDb(-66),
      },
    };
    const screen = await sheetWith(reading);
    const lines = patternReadingLines(reading);
    expect(lines).toHaveLength(5);
    expect(lines[0]).toBe('ripple · 観測 · 候補から抽選');
    lines.forEach((line, i) => expect(screen.getByTestId(`pattern-reading-line-${i}`).props.children).toBe(line));
    // Any other draw says so: the classes below it did not decide the key.
    expect(patternReadingLines({ ...reading, from: 'wildcard' })[0]).toBe('ripple · 観測 · 残りの札すべてから抽選');
    expect(patternReadingLines({ ...reading, from: 'newest' })[0]).toBe('ripple · 観測 · 新しい4種から抽選');
    expect(patternReadingLines({ ...reading, from: 'rest' })[0]).toBe('ripple · 観測 · 候補は使用済み、残りの札から抽選');
  });

  test('a song not heard enough (rules v4): the fallback key, said to be unobserved', () => {
    const reading: PatternReading = {
      key: 'wave',
      from: 'row',
      summary: { bpm: null, bpmSpread: null, tempoCoverage: 0, confidence: 0, energy: 0, low: 0, mid: 0, high: 0 },
      fallback: true,
    };
    const lines = patternReadingLines(reading);
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain('wave');
    expect(lines[0]).toContain('観測できず');
    expect(lines[1]).toContain('音が足りず');
  });
});

describe('the intensity choice (design spec §7)', () => {
  const theme = chromeTheme(PALETTE_FAMILIES.find((f) => f.key === 'ai')!.palette, {
    regular: 'Gothic-R',
    bold: 'Gothic-B',
  });
  const sheet = (intensity: Intensity, onSelectIntensity = jest.fn()) => (
    <SettingsSheet
      {...previewHandlers}
      onClose={jest.fn()}
      onSelectIntensity={onSelectIntensity}
      onToggleAutoRecognize={() => undefined}
      settings={{ autoRecognize: true, pattern: 'auto', intensity, ...PREVIEW_OFF }}
      theme={theme}
      visible
    />
  );

  test.each(['subtle', 'normal', 'bold'] as const)('offers the three in one row, with %s marked by more than colour', async (current) => {
    const screen = await render(sheet(current));
    expect(INTENSITY_OPTIONS.map(({ label }) => label)).toEqual(['控えめ', '通常', '派手']);
    for (const { value, label } of INTENSITY_OPTIONS) {
      const checked = value === current;
      const option = screen.getByTestId(`intensity-option-${value}`);
      expect(option.props.accessibilityLabel).toBe(label);
      expect(option.props.accessibilityState).toEqual(expect.objectContaining({ checked }));
      expect(styleOf(option)).toMatchObject({
        borderColor: checked ? theme.accent : theme.border,
        flexBasis: 0,
        flexGrow: 1,
      });
      expect(styleOf(option).minHeight).toBeGreaterThanOrEqual(MIN_TOUCH);
      expect(screen.queryByTestId(`intensity-check-${value}`) !== null).toBe(checked);
      expect(styleOf(screen.getByText(label)).fontFamily).toBe(checked ? 'Gothic-B' : 'Gothic-R');
    }
  });

  test('a press picks an intensity', async () => {
    const onSelect = jest.fn();
    const screen = await render(sheet('normal', onSelect));
    for (const { value } of INTENSITY_OPTIONS) {
      await fireEvent.press(screen.getByTestId(`intensity-option-${value}`));
      expect(onSelect).toHaveBeenLastCalledWith(value);
    }
  });
});

describe('the preview mode (design spec §11)', () => {
  const STORED = 'fake-stored-token';
  const sheet = (
    preview: { previewMode: boolean; bridgeToken: string },
    handlers: { onTogglePreview?: jest.Mock; onSaveToken?: jest.Mock } = {},
  ) => (
    <SettingsSheet
      {...museHandlers}
      onClose={jest.fn()}
      onSaveToken={handlers.onSaveToken ?? jest.fn()}
      onSelectIntensity={jest.fn()}
      onToggleAutoRecognize={jest.fn()}
      onTogglePreview={handlers.onTogglePreview ?? jest.fn()}
      settings={{ autoRecognize: true, pattern: 'auto', intensity: 'normal', museMode: false, ...preview }}
      visible
    />
  );
  const statusOf = (screen: Awaited<ReturnType<typeof render>>) =>
    screen.getByTestId('bridge-token-status').props.children;

  test('the switch and its row toggle the mode', async () => {
    const onTogglePreview = jest.fn();
    const screen = await render(sheet(PREVIEW_OFF, { onTogglePreview }));
    const toggle = screen.getByLabelText('プレビューモード（Decisions）');
    expect(toggle.props.value).toBe(false);
    await fireEvent(toggle, 'valueChange', true);
    await fireEvent.press(screen.getByTestId('preview-row'));
    expect(onTogglePreview.mock.calls).toEqual([[true], [true]]);
  });

  test('says when the mode is on without a token', async () => {
    const screen = await render(sheet({ previewMode: true, bridgeToken: '' }));
    expect(statusOf(screen)).toBe('トークンが未入力のため、背景は端末内で選びます。');
    expect(screen.queryByTestId('bridge-token-clear')).toBeNull();
  });

  test('a typed token is masked, saved without spaces, and gone from the field', async () => {
    const onSaveToken = jest.fn();
    const screen = await render(sheet(PREVIEW_OFF, { onSaveToken }));
    expect(screen.getByTestId('bridge-token-input').props.secureTextEntry).toBe(true);

    await fireEvent.press(screen.getByTestId('bridge-token-save'));
    expect(onSaveToken).not.toHaveBeenCalled();

    await fireEvent.changeText(screen.getByTestId('bridge-token-input'), ' fake-new-token\n');
    await fireEvent.press(screen.getByTestId('bridge-token-save'));
    expect(onSaveToken).toHaveBeenCalledWith('fake-new-token');
    expect(screen.getByTestId('bridge-token-input').props.value).toBe('');
  });

  test('a stored token is only said to be stored, and can be erased', async () => {
    const onSaveToken = jest.fn();
    const screen = await render(sheet({ previewMode: true, bridgeToken: STORED }, { onSaveToken }));
    expect(statusOf(screen)).toBe('トークンは保存済みです。');
    expect(JSON.stringify(screen.toJSON())).not.toContain(STORED);
    await fireEvent.press(screen.getByTestId('bridge-token-clear'));
    expect(onSaveToken).toHaveBeenCalledWith('');
  });
});

describe('the Muse connection (design spec §12)', () => {
  const unpaired = { pairing: 'unpaired', advertisedName: null, nodeId: null, hasToken: false, error: null } as const;
  const sheet = (museMode: boolean, link: Partial<MuseLink> = {}, onToggleMuse = jest.fn()) => (
    <SettingsSheet
      {...previewHandlers}
      museLink={{ ...museLink, status: unpaired, ...link }}
      onClose={jest.fn()}
      onSelectIntensity={jest.fn()}
      onToggleAutoRecognize={jest.fn()}
      onToggleMuse={onToggleMuse}
      settings={{ autoRecognize: true, pattern: 'auto', intensity: 'normal', ...PREVIEW_OFF, museMode }}
      visible
    />
  );
  const textOf = (screen: Awaited<ReturnType<typeof render>>, id: string) => screen.getByTestId(id).props.children;

  test('off: only the switch, apart from the Decisions one', async () => {
    const onToggleMuse = jest.fn();
    const screen = await render(sheet(false, {}, onToggleMuse));
    expect(screen.queryByTestId('muse-token-input')).toBeNull();
    expect(screen.queryByTestId('muse-pairing')).toBeNull();
    await fireEvent(screen.getByLabelText('Muse接続（演出案）'), 'valueChange', true);
    await fireEvent.press(screen.getByTestId('muse-row'));
    expect(onToggleMuse.mock.calls).toEqual([[true], [true]]);
  });

  test('a build without the native side says so and offers nothing to press', async () => {
    const screen = await render(sheet(true, { available: false, status: null }));
    expect(textOf(screen, 'muse-unavailable')).toContain('接続できません');
    expect(screen.queryByTestId('muse-token-input')).toBeNull();
    expect(screen.queryByTestId('muse-pairing')).toBeNull();
  });

  test('the SDK token is masked, handed on without spaces and gone from the field; a stored one can be erased', async () => {
    const saveToken = jest.fn();
    const screen = await render(sheet(true, { saveToken }));
    expect(screen.getByTestId('muse-token-input').props.secureTextEntry).toBe(true);
    expect(textOf(screen, 'muse-token-status')).toBe('SDKトークンは未入力です。');
    expect(screen.queryByTestId('muse-token-clear')).toBeNull();

    await fireEvent.changeText(screen.getByTestId('muse-token-input'), ' fake-sdk-token\n');
    await fireEvent.press(screen.getByTestId('muse-token-save'));
    expect(saveToken).toHaveBeenLastCalledWith('fake-sdk-token');
    expect(JSON.stringify(screen.toJSON())).not.toContain('fake-sdk-token');

    await screen.rerender(sheet(true, { saveToken, status: { ...unpaired, hasToken: true } }));
    expect(textOf(screen, 'muse-token-status')).toBe('SDKトークンは保存済みです。');
    await fireEvent.press(screen.getByTestId('muse-token-clear'));
    expect(saveToken).toHaveBeenLastCalledWith('');
  });

  test('pairing: start, the name to look for, done, and why it failed', async () => {
    const startPairing = jest.fn();
    const stopPairing = jest.fn();
    const at = (status: MuseLink['status']) => sheet(true, { startPairing, stopPairing, status });
    const screen = await render(at(unpaired));
    await fireEvent.press(screen.getByTestId('muse-pairing'));
    expect(startPairing).toHaveBeenCalledTimes(1);

    await screen.rerender(at({ ...unpaired, pairing: 'waiting', advertisedName: 'FAKE-01' }));
    expect(textOf(screen, 'muse-pairing-status')).toContain('「FAKE-01」');
    await fireEvent.press(screen.getByTestId('muse-pairing'));
    expect(stopPairing).toHaveBeenCalledTimes(1);

    await screen.rerender(at({ ...unpaired, pairing: 'paired', nodeId: 'fake-node' }));
    expect(textOf(screen, 'muse-pairing-status')).toBe('ペアリング済みです（fake-node）。');

    await screen.rerender(at({ ...unpaired, error: 'bluetooth_denied' }));
    expect(textOf(screen, 'muse-pairing-status')).toBe('未ペアリングです（Bluetoothが許可されていません）。');
  });
});

describe('the operating layer rules (docs/design-tokens.md)', () => {
  const theme = chromeTheme(PALETTE_FAMILIES.find((f) => f.key === 'ai')!.palette, {
    regular: 'Gothic-R',
    bold: 'Gothic-B',
  });
  const sheet = (autoRecognize: boolean, onToggle = jest.fn()) => (
    <SettingsSheet
      {...previewHandlers}
      onClose={jest.fn()}
      onSelectIntensity={jest.fn()}
      onToggleAutoRecognize={onToggle}
      settings={{ autoRecognize, pattern: 'auto', intensity: 'normal', ...PREVIEW_OFF }}
      theme={theme}
      visible
    />
  );

  test('everything that takes a tap is at least 44pt high', async () => {
    const screen = await render(sheet(true));
    for (const id of ['auto-recognize-row', 'preview-row', 'bridge-token-input', 'bridge-token-save', 'muse-row', 'settings-close']) {
      expect(styleOf(screen.getByTestId(id)).minHeight).toBeGreaterThanOrEqual(MIN_TOUCH);
    }
  });

  test('a tap anywhere on the auto-recognize row flips the switch', async () => {
    const onToggle = jest.fn();
    const screen = await render(sheet(true, onToggle));
    await fireEvent.press(screen.getByTestId('auto-recognize-row'));
    expect(onToggle).toHaveBeenLastCalledWith(false);

    await screen.rerender(sheet(false, onToggle));
    await fireEvent.press(screen.getByTestId('auto-recognize-row'));
    expect(onToggle).toHaveBeenLastCalledWith(true);
  });
});

test('without a theme the sheet uses DEFAULT_PALETTE, in the system font', async () => {
  const screen = await renderSheet();
  expect(styleOf(screen.getByTestId('settings-sheet')).backgroundColor).toBe(
    DEFAULT_CHROME_THEME.surface,
  );
  expect(styleOf(screen.getByText('設定')).fontFamily).toBeUndefined();
});
