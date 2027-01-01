import { act, renderHook } from '@testing-library/react-native';

import { createEarEmitter } from '../../audio/earStream';
import type { BeatState } from '../../beat/types';
import { FIXTURE_DIRECTION } from '../../dev/fixture/fixtureSong';
import type { StageSource } from '../../typesetting/LyricStage';
import type { PatternReading } from '../../visualizer/patternReading';
import { ASK_MAX_GAP_MS, ASKS_PER_SONG_MAX, BACKOFF_BASE_MS } from '../decisionSchedule';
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

interface Body {
  input: string;
  questions: { background: { criteria: Record<string, string> } };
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
  const optionsOf = (call: number) => Object.keys(bodyOf(call).questions.background.criteria);
  /** Answers every question with its first option. */
  const answerFirst = () =>
    fetchMock.mockImplementation(async (_url: string, init: { body: string }) => ({
      ok: true,
      status: 200,
      json: async () => ({
        answers: {
          background: {
            choice: Object.keys((JSON.parse(init.body) as Body).questions.background.criteria)[0],
            confidence: 0.8,
          },
        },
      }),
    }));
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
    expect(result.current).toEqual({ pattern: null, status: { kind: 'hearing' } });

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
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await pass(4_000);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(optionsOf(1)).not.toContain(first);

    await pass(ASK_MAX_GAP_MS * 10);
    expect(fetchMock).toHaveBeenCalledTimes(ASKS_PER_SONG_MAX);

    await rerender({ ...base, songKey: 'song-2' });
    await pass(1_000);
    expect(fetchMock).toHaveBeenCalledTimes(ASKS_PER_SONG_MAX + 1);
  });

  test('a failure gives the stage back to the device’s draw and waits', async () => {
    answerFirst();
    const { result } = await setup();
    expect(result.current.pattern).not.toBeNull();

    failWith(502);
    await pass(ASK_MAX_GAP_MS + 1_000);
    expect(result.current).toEqual({ pattern: null, status: { kind: 'failed', reason: 'upstream' } });
    const calls = fetchMock.mock.calls.length;
    await pass(BACKOFF_BASE_MS - 2_000);
    expect(fetchMock).toHaveBeenCalledTimes(calls);

    answerFirst();
    await pass(ASK_MAX_GAP_MS);
    expect(result.current.pattern).not.toBeNull();
  });

  test('a silent bridge is given up on', async () => {
    fetchMock.mockImplementation(() => new Promise(() => undefined));
    const { result } = await setup();
    expect(result.current).toEqual({ pattern: null, status: { kind: 'asking' } });
    await pass(DECISION_TIMEOUT_MS);
    expect(result.current).toEqual({ pattern: null, status: { kind: 'failed', reason: 'timeout' } });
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
    expect(result.current.pattern).toBeNull();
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
    expect(result.current).toEqual({ pattern: null, status: { kind: 'fixed', key: 'snow' } });
  });

  test('paused under a Muse staging: nothing is asked, and the last choice comes back after it', async () => {
    answerFirst();
    const { result, rerender } = await setup({ paused: true });
    await pass(ASK_MAX_GAP_MS * 2);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(result.current).toEqual({ pattern: null, status: { kind: 'paused' } });

    await rerender({ ...base, paused: false });
    await pass(1_000);
    const chosen = result.current.pattern;
    expect(chosen).toBe(optionsOf(0)[0]);
    await rerender({ ...base, paused: true });
    expect(result.current.pattern).toBeNull();
    await rerender({ ...base, paused: false });
    expect(result.current.pattern).toBe(chosen);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await rerender({ ...base, paused: true, fixedPattern: 'snow' });
    expect(result.current.status).toEqual({ kind: 'fixed', key: 'snow' });
  });

  test('the mode off and on again shows the song’s choice without another question', async () => {
    answerFirst();
    const { result, rerender } = await setup();
    const { pattern } = result.current;
    await rerender({ ...base, enabled: false });
    expect(result.current).toEqual({ pattern: null, status: { kind: 'off' } });
    await rerender(base);
    await pass(1_000);
    expect(result.current.pattern).toBe(pattern);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
