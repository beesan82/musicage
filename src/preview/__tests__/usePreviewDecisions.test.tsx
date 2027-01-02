import { act, renderHook } from '@testing-library/react-native';

import { createEarEmitter } from '../../audio/earStream';
import type { BeatState } from '../../beat/types';
import { FIXTURE_DIRECTION } from '../../dev/fixture/fixtureSong';
import type { StageSource } from '../../typesetting/LyricStage';
import type { PatternReading } from '../../visualizer/patternReading';
import {
  ASK_MAX_GAP_MS,
  ASKS_PER_SONG_MAX,
  BACKOFF_BASE_MS,
  CALLS_PER_SONG_MAX,
  MOMENT_BLIND_GAP_MS,
  MOMENT_HOLD_MS,
} from '../decisionSchedule';
import { DECISION_TIMEOUT_MS } from '../decisionsClient';
import { usePreviewDecisions } from '../usePreviewDecisions';
import type { PreviewDecisionsInput } from '../usePreviewDecisions';

const beat: BeatState = {
  bpm: 124,
  confidence: 0.7,
  phase: 0,
  pulse: 0,
  bar: 0,
  barConfidence: 0,
  nextBeatAtMs: null,
  energy: 0.6,
  silence: false,
};

const reading: PatternReading = {
  key: 'fog',
  from: 'row',
  fallback: false,
  summary: {
    bpm: 124,
    bpmSpread: 0.01,
    tempoCoverage: 0.9,
    confidence: 0.7,
    energy: 0.6,
    low: 0.55,
    mid: 0.55,
    high: 0.3,
  },
};

const source: StageSource = {
  kind: 'unsynced',
  track: { title: '架空の歌', artist: '架空の人' },
  direction: FIXTURE_DIRECTION,
  reason: 'lyrics_unavailable',
};

const LINES = ['架空の夜の底で', '架空の灯を数える', '架空の朝へ走れ'].map((text, i) => ({ text, startMs: i * 80_000 }));
const synced: StageSource = {
  kind: 'synced',
  lines: LINES,
  direction: FIXTURE_DIRECTION,
  scheduled: { index: 0, isEmpty: false, startedAtMs: 0 },
  track: { title: '架空の歌', artist: '架空の人' },
};

const AI = { pattern: 'rain', themed: true } as const;

interface Body {
  input: string;
  questions: Record<string, { criteria: Record<string, string> }>;
}

describe('usePreviewDecisions', () => {
  const realFetch = globalThis.fetch;
  const fetchMock = jest.fn();
  const earStream = createEarEmitter();
  const base: PreviewDecisionsInput = {
    enabled: true,
    token: 'fake-token',
    songKey: 'song-1',
    fixedPattern: null,
    intensity: 'normal',
    earStream,
    beat,
    source,
    onSongStage: true,
    reading,
  };

  const bodyOf = (call: number) => JSON.parse((fetchMock.mock.calls[call]![1] as { body: string }).body) as Body;
  const questionsOf = (call: number) => Object.keys(bodyOf(call).questions);
  const calls = () => fetchMock.mock.calls.map((_, call) => call);
  /** The calls that asked about the background, in order. */
  const backgrounds = () => calls().filter((call) => questionsOf(call).includes('background'));
  const optionsOf = (call: number) => Object.keys(bodyOf(call).questions.background!.criteria);
  const firstOptions = (init: { body: string }) => ({
    ok: true,
    status: 200,
    json: async () => ({
      answers: Object.fromEntries(
        Object.entries((JSON.parse(init.body) as Body).questions).map(([question, { criteria }]) => [
          question,
          { choice: Object.keys(criteria)[0], confidence: 0.8 },
        ]),
      ),
    }),
  });
  /** Answers every question with its first option. */
  const answerFirst = () =>
    fetchMock.mockImplementation(async (_url: string, init: { body: string }) => firstOptions(init));
  /** The same, but a call for the background beside other questions is an error. */
  const refuseTogether = () =>
    fetchMock.mockImplementation(async (_url: string, init: { body: string }) => {
      const asked = Object.keys((JSON.parse(init.body) as Body).questions);
      return asked.length > 1 && asked.includes('background')
        ? { ok: false, status: 502, json: async () => ({}) }
        : firstOptions(init);
    });
  const failWith = (status: number) =>
    fetchMock.mockResolvedValue({ ok: false, status, json: async () => ({}) });
  const pass = (ms: number) => act(async () => void (await jest.advanceTimersByTimeAsync(ms)));
  const setup = async (over: Partial<PreviewDecisionsInput> = {}) => {
    const hook = await renderHook((props: PreviewDecisionsInput) => usePreviewDecisions(props), {
      initialProps: { ...base, ...over },
    });
    await pass(0);
    return hook;
  };

  beforeEach(() => {
    jest.useFakeTimers();
    fetchMock.mockReset();
    globalThis.fetch = fetchMock as unknown as typeof fetch;
  });
  afterEach(() => {
    jest.useRealTimers();
    globalThis.fetch = realFetch;
  });

  test('asks once the device has its draw, and its answer takes the stage', async () => {
    answerFirst();
    const { result, rerender } = await setup({ reading: null });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(result.current).toEqual({
      pattern: null,
      moment: null,
      status: { kind: 'hearing' },
      momentStatus: { kind: 'none' },
    });

    await rerender(base);
    await pass(1_000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(optionsOf(0)).toContain('fog');
    expect(result.current.pattern).toBe(optionsOf(0)[0]);
    expect(result.current.status).toMatchObject({ kind: 'decided', confidence: 0.8 });
  });

  test('asks again only after the gap, without what has just been shown, and stops at the song’s limit', async () => {
    answerFirst();
    const { result, rerender } = await setup();
    const first = result.current.pattern;
    await pass(ASK_MAX_GAP_MS - 2_000);
    expect(backgrounds()).toHaveLength(1);
    await pass(4_000);
    expect(backgrounds()).toHaveLength(2);
    expect(optionsOf(backgrounds()[1]!)).not.toContain(first);

    await pass(ASK_MAX_GAP_MS * 10);
    expect(backgrounds()).toHaveLength(ASKS_PER_SONG_MAX);
    expect(fetchMock).toHaveBeenCalledTimes(CALLS_PER_SONG_MAX);

    await rerender({ ...base, songKey: 'song-2' });
    await pass(1_000);
    expect(fetchMock).toHaveBeenCalledTimes(CALLS_PER_SONG_MAX + 1);
  });

  test('a bridge that fails at the first question leaves the stage to the device, and is left alone a while', async () => {
    failWith(502);
    const { result } = await setup();
    const failed = { kind: 'failed', reason: 'upstream' };
    expect(result.current).toEqual({ pattern: null, moment: null, status: failed, momentStatus: failed });
    await pass(BACKOFF_BASE_MS - 2_000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  test('where several questions in one call are refused, the background is asked about alone', async () => {
    refuseTogether();
    const { result, rerender } = await setup();
    expect(result.current.pattern).toBeNull();
    await pass(ASK_MAX_GAP_MS + 1_000);
    expect(calls().map(questionsOf)).toEqual([['background', 'motion', 'sway'], ['background']]);
    expect(result.current.pattern).toBe(optionsOf(1)[0]);
    expect(result.current.moment).toBeNull();

    // Each song tries once more.
    await rerender({ ...base, songKey: 'song-2' });
    await pass(1_000);
    expect(questionsOf(2)).toEqual(['background', 'motion', 'sway']);
  });

  test('a silent bridge is given up on', async () => {
    fetchMock.mockImplementation(() => new Promise(() => undefined));
    const { result } = await setup();
    expect(result.current).toMatchObject({ pattern: null, moment: null, status: { kind: 'asking' } });
    await pass(DECISION_TIMEOUT_MS);
    const failed = { kind: 'failed', reason: 'timeout' };
    expect(result.current).toEqual({ pattern: null, moment: null, status: failed, momentStatus: failed });
  });

  test('a refused token is not tried again, a new one at once', async () => {
    failWith(401);
    const { result, rerender } = await setup();
    await pass(ASK_MAX_GAP_MS * 10);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result.current.status).toEqual({ kind: 'failed', reason: 'unauthorized' });

    answerFirst();
    await rerender({ ...base, token: 'fake-token-2' });
    await pass(1_000);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(result.current.pattern).not.toBeNull();
  });

  test.each<[string, Partial<PreviewDecisionsInput>, string]>([
    ['the mode off', { enabled: false }, 'off'],
    ['no token', { token: '' }, 'no_token'],
    ['a fixed pattern', { fixedPattern: 'snow' }, 'fixed'],
    ['`subtle`', { intensity: 'subtle' }, 'subtle'],
    ['no song', { songKey: null }, 'no_song'],
    ['a stage with its own background', { onSongStage: false }, 'own_background'],
  ])('asks nothing with %s', async (_name, over, kind) => {
    answerFirst();
    const { result } = await setup(over);
    await pass(ASK_MAX_GAP_MS);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(result.current).toMatchObject({ pattern: null, moment: null, momentStatus: { kind: 'none' } });
    expect(result.current.status.kind).toBe(kind);
  });

  test('a pattern fixed while the question is out: the answer is dropped', async () => {
    let respond: (value: unknown) => void = () => undefined;
    fetchMock.mockImplementation(() => new Promise((resolve) => (respond = resolve)));
    const { result, rerender } = await setup();
    const choice = optionsOf(0)[0];
    await rerender({ ...base, fixedPattern: 'snow' });
    respond({ ok: true, status: 200, json: async () => ({ answers: { background: { choice, confidence: 1 } } }) });
    await pass(1_000);
    expect(result.current).toMatchObject({ pattern: null, moment: null, status: { kind: 'fixed', key: 'snow' } });
  });

  test('under a Muse staging the moment alone is judged, and the last background comes back after it', async () => {
    answerFirst();
    const { result, rerender } = await setup({ muse: AI });
    expect(questionsOf(0)).toEqual(['motion', 'sway', 'theme']);
    expect(bodyOf(0).input).toContain('current=rain');
    expect(result.current).toMatchObject({
      pattern: null,
      moment: { strong: 'more', sway: 'more', kime: false, theme: 'more' },
      status: { kind: 'moment_only' },
      momentStatus: { kind: 'decided' },
    });

    await rerender(base);
    await pass(1_000);
    expect(backgrounds()).toEqual([1]);
    const chosen = result.current.pattern;
    expect(chosen).toBe(optionsOf(1)[0]);
    await rerender({ ...base, muse: AI });
    expect(result.current.pattern).toBeNull();
    await rerender(base);
    expect(result.current.pattern).toBe(chosen);
    expect(backgrounds()).toHaveLength(1);

    await rerender({ ...base, muse: AI, fixedPattern: 'snow' });
    expect(result.current.status).toEqual({ kind: 'fixed', key: 'snow' });
  });

  test('under a Muse staging: the same limit for the song, no theme question without a theme, nothing without a token', async () => {
    answerFirst();
    await setup({ muse: { ...AI, themed: false } });
    await pass(ASK_MAX_GAP_MS * 10);
    expect(fetchMock).toHaveBeenCalledTimes(CALLS_PER_SONG_MAX);
    for (const call of calls()) expect(questionsOf(call)).toEqual(['motion', 'sway']);

    fetchMock.mockClear();
    const { result } = await setup({ muse: AI, token: '' });
    await pass(ASK_MAX_GAP_MS);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(result.current.status).toEqual({ kind: 'paused' });
  });

  test('a song with synced lyrics is asked about its next line, in numbers only', async () => {
    answerFirst();
    const { result } = await setup({ source: synced });
    expect(questionsOf(0)).toEqual(['background', 'motion', 'sway', 'kime']);
    expect(result.current.moment).toMatchObject({ kime: true, theme: 'keep' });
    await pass(ASK_MAX_GAP_MS);
    expect(fetchMock.mock.calls.length).toBeGreaterThan(1);
    for (const call of calls()) expect(JSON.stringify(bodyOf(call))).not.toContain('架空');
  });

  test('a judgement of the moment that fails leaves the background, and the strength to the device', async () => {
    answerFirst();
    const { result } = await setup();
    const { pattern } = result.current;
    expect(result.current.moment).not.toBeNull();

    failWith(502);
    await pass(MOMENT_BLIND_GAP_MS + 1_000);
    expect(questionsOf(1)).toEqual(['motion', 'sway']);
    expect(result.current).toMatchObject({
      pattern,
      moment: null,
      status: { kind: 'decided' },
      momentStatus: { kind: 'failed', reason: 'upstream' },
    });

    answerFirst();
    await pass(BACKOFF_BASE_MS + 1_000);
    expect(result.current.moment).not.toBeNull();
    expect(result.current.pattern).toBe(pattern);
  });

  test('a judgement runs out when no new one comes; the background stays', async () => {
    answerFirst();
    const { result, rerender } = await setup();
    const { pattern } = result.current;
    await rerender({ ...base, beat: { ...beat, silence: true } });
    await pass(MOMENT_HOLD_MS - 2_000);
    expect(result.current.moment).not.toBeNull();
    await pass(4_000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result.current).toMatchObject({ pattern, moment: null, momentStatus: { kind: 'none' } });
  });

  test('the mode off and on again shows the song’s choice without another question', async () => {
    answerFirst();
    const { result, rerender } = await setup();
    const { pattern } = result.current;
    await rerender({ ...base, enabled: false });
    expect(result.current).toEqual({
      pattern: null,
      moment: null,
      status: { kind: 'off' },
      momentStatus: { kind: 'none' },
    });
    await rerender(base);
    await pass(1_000);
    expect(result.current.pattern).toBe(pattern);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
