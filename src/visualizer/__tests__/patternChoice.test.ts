import { fixedPatternOf, isPatternChoice, PATTERN_NAMES, PATTERN_OPTIONS } from '../patternChoice';
import { THEME_PATTERNS, VISUALIZER_KEYS } from '../patterns';

test('the options are the draw, the newest four, then the other 13 (every pattern but `bars` and the theme patterns)', () => {
  const values = PATTERN_OPTIONS.map((option) => option.value);
  const newest = ['strings', 'snow', 'fog', 'moonpath'];
  expect(values.slice(0, 5)).toEqual(['auto', ...newest]);
  expect(values.slice(5)).toEqual(
    VISUALIZER_KEYS.filter((key) => key !== 'bars' && !newest.includes(key) && !THEME_PATTERNS.includes(key)),
  );
  expect(values.slice(5)).toHaveLength(13);
  expect(PATTERN_OPTIONS[0]!.label).toBe('自動');
});

test('every option has a name of its own', () => {
  const labels = PATTERN_OPTIONS.map((option) => option.label);
  expect(labels.every((label) => label.trim() !== '')).toBe(true);
  expect(new Set(labels).size).toBe(labels.length);
  expect(PATTERN_NAMES).toMatchObject({ strings: '弦', snow: '雪', fog: '霧', moonpath: '月の道' });
});

test('only an option is a choice', () => {
  for (const { value } of PATTERN_OPTIONS) expect(isPatternChoice(value)).toBe(true);
  for (const value of ['bars', 'meteor', 'curtain', '', null, undefined, 3, {}]) expect(isPatternChoice(value)).toBe(false);
});

test('`auto` fixes nothing, a key fixes itself', () => {
  expect(fixedPatternOf('auto')).toBeNull();
  expect(fixedPatternOf('rain')).toBe('rain');
});
