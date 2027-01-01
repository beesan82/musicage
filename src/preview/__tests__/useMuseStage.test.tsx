import { renderHook } from '@testing-library/react-native';

import { directSongByRules } from '../../direction/ruleBasedDirector';
import type { StageSource } from '../../typesetting/LyricStage';
import { useMuseStage } from '../useMuseStage';
import type { MuseStageInput } from '../useMuseStage';
import { LINES, SCORE } from './museFixture';

type Synced = Extract<StageSource, { kind: 'synced' }>;

const direction = directSongByRules(LINES.map(({ text }) => text), '架空/港');
const at = (index: number): Synced => ({
  kind: 'synced',
  lines: LINES,
  direction,
  scheduled: { index, isEmpty: LINES[index]!.text === '', startedAtMs: LINES[index]!.startMs },
  track: { title: '架空の港', artist: '架空の楽団' },
  pattern: 'snow',
});
const setup = (over: Partial<MuseStageInput> = {}) =>
  renderHook((props: MuseStageInput) => useMuseStage(props), {
    initialProps: { source: at(0), score: SCORE, lines: LINES, fixedPattern: null, ...over },
  });
const input = (over: Partial<MuseStageInput>): MuseStageInput => ({
  source: at(0),
  score: SCORE,
  lines: LINES,
  fixedPattern: null,
  ...over,
});
const patternOf = (source: StageSource) => (source.kind === 'synced' ? source.pattern : undefined);

test('each section has its scene’s background, and a blank line the one before it', async () => {
  const { result, rerender } = await setup();
  const seen = [];
  for (let index = 0; index < LINES.length; index += 1) {
    await rerender(input({ source: at(index) }));
    seen.push(patternOf(result.current.source));
  }
  expect(seen).toEqual(['fog', 'fog', 'fog', 'rain', 'rain', 'rain', 'rain', 'rain']);
});

test('a score that arrives mid-line takes the next line; so does the switch back', async () => {
  const { result, rerender } = await setup({ score: null });
  expect(result.current).toEqual({ source: expect.objectContaining({ pattern: 'snow', direction }), applied: null, pattern: null });
  await rerender(input({}));
  expect(result.current.applied).toBeNull();
  await rerender(input({ source: at(1) }));
  expect(result.current.applied).toBe(SCORE);
  expect(patternOf(result.current.source)).toBe('fog');

  await rerender(input({ source: at(1), score: null }));
  expect(result.current.applied).toBe(SCORE);
  // A blank line: at once.
  await rerender(input({ source: at(2), score: null }));
  expect(result.current.applied).toBeNull();
  expect(patternOf(result.current.source)).toBe('snow');
});

test('the owner’s fixed background stays; the score’s type and colours come', async () => {
  const { result } = await setup({ fixedPattern: 'snow' });
  expect(patternOf(result.current.source)).toBe('snow');
  expect(result.current.pattern).toBe('fog');
  expect(result.current.source.direction).not.toBe(direction);
});

test('other lines on stage (the fixture), or no synced line: the source passes as it is', async () => {
  const idle: StageSource = { kind: 'idle', direction: null, track: null };
  const { result, rerender } = await setup({ source: idle });
  expect(result.current).toEqual({ source: idle, applied: null, pattern: null });
  const source = at(0);
  await rerender(input({ source, lines: [...LINES] }));
  expect(result.current.source).toBe(source);
});
