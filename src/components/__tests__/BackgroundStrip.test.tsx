import { fireEvent, render } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { PALETTE_FAMILIES } from '../../direction/palettes';
import { chromeTheme } from '../../theme/chrome';
import { MIN_TOUCH } from '../../theme/tokens';
import { PATTERN_OPTIONS } from '../../visualizer/patternChoice';
import type { PatternChoice } from '../../visualizer/patternChoice';
import { PATTERN_PREVIEWS } from '../../visualizer/patternPreview';
import type { VisualizerKey } from '../../visualizer/patterns';
import { BackgroundStrip } from '../BackgroundStrip';

const theme = chromeTheme(PALETTE_FAMILIES.find((f) => f.key === 'ai')!.palette, {
  regular: 'Gothic-R',
  bold: 'Gothic-B',
});

const styleOf = (element: { props: { style?: unknown } }) =>
  StyleSheet.flatten(element.props.style as never) as Record<string, unknown>;

const strip = (choice: PatternChoice, shown: VisualizerKey | null = null, onSelect = jest.fn()) => (
  <BackgroundStrip choice={choice} onSelect={onSelect} shown={shown} theme={theme} />
);

test('scrolls sideways through 自動, the newest four, then the rest', async () => {
  const screen = await render(strip('auto'));
  expect(screen.getByTestId('background-strip').props.horizontal).toBe(true);
  const labels = screen.getAllByTestId(/^background-option-/).map((item) => item.props.accessibilityLabel);
  expect(labels).toHaveLength(18);
  expect(labels.slice(0, 5)).toEqual(['自動', '弦', '雪', '霧', '月の道']);
  expect(labels).toEqual(PATTERN_OPTIONS.map(({ label }) => label));
});

test('every item has its name, a picture of its own and a 44pt target', async () => {
  const screen = await render(strip('auto'));
  for (const { value, label } of PATTERN_OPTIONS) {
    expect(screen.getByText(label)).toBeTruthy();
    expect(screen.getByTestId(`background-preview-${value}`)).toBeTruthy();
    const { minHeight, minWidth } = styleOf(screen.getByTestId(`background-option-${value}`));
    expect(minHeight).toBeGreaterThanOrEqual(MIN_TOUCH);
    expect(minWidth).toBeGreaterThanOrEqual(MIN_TOUCH);
  }
  const drawings = Object.values(PATTERN_PREVIEWS);
  expect(drawings.every((shapes) => shapes.length > 0)).toBe(true);
  expect(new Set(drawings.map((shapes) => JSON.stringify(shapes))).size).toBe(PATTERN_OPTIONS.length);
});

test('only the choice has the tick and the bold name', async () => {
  const screen = await render(strip('snow', 'snow'));
  for (const { value, label } of PATTERN_OPTIONS) {
    const checked = value === 'snow';
    expect(screen.getByTestId(`background-option-${value}`).props.accessibilityState).toEqual(
      expect.objectContaining({ checked }),
    );
    expect(screen.queryByTestId(`background-check-${value}`) !== null).toBe(checked);
    expect(styleOf(screen.getByText(label)).fontFamily).toBe(checked ? 'Gothic-B' : 'Gothic-R');
  }
});

test('under 自動 the pattern on stage is marked apart from the choice, and the mark follows it', async () => {
  const screen = await render(strip('auto', 'rain'));
  expect(screen.getByTestId('background-check-auto')).toBeTruthy();
  expect(screen.getAllByTestId(/^background-shown-/)).toHaveLength(1);
  expect(screen.getByTestId('background-shown-rain')).toBeTruthy();
  expect(screen.getByTestId('background-option-rain').props.accessibilityValue).toEqual(
    expect.objectContaining({ text: '表示中' }),
  );

  await screen.rerender(strip('auto', 'moire'));
  expect(screen.queryByTestId('background-shown-rain')).toBeNull();
  expect(screen.getByTestId('background-shown-moire')).toBeTruthy();

  // `bars` (the clock, or a song still observed) is no choice, so nothing is marked.
  await screen.rerender(strip('auto', 'bars'));
  expect(screen.queryAllByTestId(/^background-shown-/)).toHaveLength(0);
});

test('a press picks at once', async () => {
  const onSelect = jest.fn();
  const screen = await render(strip('auto', null, onSelect));
  await fireEvent.press(screen.getByTestId('background-option-moonpath'));
  expect(onSelect).toHaveBeenLastCalledWith('moonpath');
  await fireEvent.press(screen.getByTestId('background-option-auto'));
  expect(onSelect).toHaveBeenLastCalledWith('auto');
});

test('starts where it was left and reports a scroll', async () => {
  const onScrolled = jest.fn();
  const screen = await render(
    <BackgroundStrip choice="auto" offsetRef={{ current: 240 }} onScrolled={onScrolled} onSelect={jest.fn()} shown={null} />,
  );
  const view = screen.getByTestId('background-strip');
  expect(view.props.contentOffset).toEqual({ x: 240, y: 0 });
  await fireEvent.scroll(view, { nativeEvent: { contentOffset: { x: 320, y: 0 } } });
  expect(onScrolled).toHaveBeenLastCalledWith(320);
});
