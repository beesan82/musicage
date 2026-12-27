import { fireEvent, render } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { PALETTE_FAMILIES } from '../../direction/palettes';
import { DEFAULT_CHROME_THEME, chromeTheme } from '../../theme/chrome';
import type { ChromeTheme } from '../../theme/chrome';
import { MIN_TOUCH, TYPE } from '../../theme/tokens';
import { earLevelFromDb } from '../../audio/earLevel';
import { INTENSITY_OPTIONS } from '../../settings/intensity';
import type { Intensity } from '../../settings/intensity';
import { PATTERN_OPTIONS } from '../../visualizer/patternChoice';
import type { PatternChoice } from '../../visualizer/patternChoice';
import { patternReadingLines } from '../../visualizer/patternReading';
import type { PatternReading } from '../../visualizer/patternReading';
import { SettingsSheet } from '../SettingsSheet';

test('shows the auto-recognize switch with its value and calls onToggleAutoRecognize', async () => {
  const onToggle = jest.fn();
  const onClose = jest.fn();
  const screen = await render(
    <SettingsSheet
      onClose={onClose}
      onSelectIntensity={jest.fn()} onSelectPattern={jest.fn()}
      onToggleAutoRecognize={onToggle}
      settings={{ autoRecognize: true, pattern: 'auto', intensity: 'normal' }}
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
      onClose={jest.fn()}
      onSelectIntensity={jest.fn()} onSelectPattern={jest.fn()} onToggleAutoRecognize={jest.fn()}
      settings={{ autoRecognize: true, pattern: 'auto', intensity: 'normal' }}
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
  for (const title of ['曲の自動読み取り', '演出の強さ', '背景パターン']) {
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
  const sheetWith = (patternReading?: PatternReading | null) =>
    render(
      <SettingsSheet
        onClose={jest.fn()}
        onSelectIntensity={jest.fn()} onSelectPattern={jest.fn()} onToggleAutoRecognize={jest.fn()}
        patternReading={patternReading}
        settings={{ autoRecognize: true, pattern: 'auto', intensity: 'normal' }}
        visible
      />,
    );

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
      wildcard: false,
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
    // A wildcard says so: the classes below it did not decide the key.
    expect(patternReadingLines({ ...reading, wildcard: true })[0]).toBe('ripple · 観測 · 全パターンから抽選');
  });

  test('a song not heard enough (rules v4): the fallback key, said to be unobserved', () => {
    const reading: PatternReading = {
      key: 'wave',
      wildcard: false,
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

describe('the back pattern choice (design spec §9.1)', () => {
  const sheet = (pattern: PatternChoice, onSelectPattern = jest.fn()) => (
    <SettingsSheet
      onClose={jest.fn()}
      onSelectIntensity={jest.fn()}
      onSelectPattern={onSelectPattern}
      onToggleAutoRecognize={() => undefined}
      patternReading={null}
      settings={{ autoRecognize: true, pattern, intensity: 'normal' }}
      visible
    />
  );

  test('offers every option by name, with the current one checked', async () => {
    const screen = await render(sheet('snow'));
    for (const { value, label } of PATTERN_OPTIONS) {
      const option = screen.getByTestId(`pattern-option-${value}`);
      expect(option.props.accessibilityLabel).toBe(label);
      expect(option.props.accessibilityState).toEqual(expect.objectContaining({ checked: value === 'snow' }));
    }
  });

  test('a press picks a pattern, and the draw again', async () => {
    const onSelect = jest.fn();
    const screen = await render(sheet('auto', onSelect));
    await fireEvent.press(screen.getByTestId('pattern-option-moonpath'));
    expect(onSelect).toHaveBeenLastCalledWith('moonpath');

    await screen.rerender(sheet('moonpath', onSelect));
    await fireEvent.press(screen.getByTestId('pattern-option-auto'));
    expect(onSelect).toHaveBeenLastCalledWith('auto');
  });

  test('the development readout says when a fixed pattern stands in for the draw', async () => {
    const screen = await render(sheet('auto'));
    expect(screen.getByText('開発用：音の見え方の選択')).toBeTruthy();
    await screen.rerender(sheet('fog'));
    expect(screen.getByText('開発用：音の見え方の選択（固定中は使いません）')).toBeTruthy();
  });
});

describe('the intensity choice (design spec §7)', () => {
  const theme = chromeTheme(PALETTE_FAMILIES.find((f) => f.key === 'ai')!.palette, {
    regular: 'Gothic-R',
    bold: 'Gothic-B',
  });
  const sheet = (intensity: Intensity, onSelectIntensity = jest.fn()) => (
    <SettingsSheet
      onClose={jest.fn()}
      onSelectIntensity={onSelectIntensity}
      onSelectPattern={() => undefined}
      onToggleAutoRecognize={() => undefined}
      settings={{ autoRecognize: true, pattern: 'auto', intensity }}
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

describe('the operating layer rules (docs/design-tokens.md)', () => {
  const theme = chromeTheme(PALETTE_FAMILIES.find((f) => f.key === 'ai')!.palette, {
    regular: 'Gothic-R',
    bold: 'Gothic-B',
  });
  const sheet = (autoRecognize: boolean, pattern: PatternChoice, onToggle = jest.fn()) => (
    <SettingsSheet
      onClose={jest.fn()}
      onSelectIntensity={jest.fn()} onSelectPattern={jest.fn()}
      onToggleAutoRecognize={onToggle}
      settings={{ autoRecognize, pattern, intensity: 'normal' }}
      theme={theme}
      visible
    />
  );

  test('everything that takes a tap is at least 44pt high', async () => {
    const screen = await render(sheet(true, 'auto'));
    const ids = [
      'auto-recognize-row',
      'settings-close',
      ...PATTERN_OPTIONS.map(({ value }) => `pattern-option-${value}`),
    ];
    for (const id of ids) {
      expect(styleOf(screen.getByTestId(id)).minHeight).toBeGreaterThanOrEqual(MIN_TOUCH);
    }
  });

  test('only the current option has the tick, the bold name and the accent rule', async () => {
    const screen = await render(sheet(true, 'snow'));
    for (const { value, label } of PATTERN_OPTIONS) {
      const current = value === 'snow';
      expect(screen.queryByTestId(`pattern-check-${value}`) !== null).toBe(current);
      expect(styleOf(screen.getByText(label)).fontFamily).toBe(current ? 'Gothic-B' : 'Gothic-R');
      expect(styleOf(screen.getByTestId(`pattern-option-${value}`)).borderColor).toBe(
        current ? theme.accent : theme.border,
      );
    }
  });

  test('a tap anywhere on the auto-recognize row flips the switch', async () => {
    const onToggle = jest.fn();
    const screen = await render(sheet(true, 'auto', onToggle));
    await fireEvent.press(screen.getByTestId('auto-recognize-row'));
    expect(onToggle).toHaveBeenLastCalledWith(false);

    await screen.rerender(sheet(false, 'auto', onToggle));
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
