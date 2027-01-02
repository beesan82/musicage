jest.mock('../museScoreStore', () => ({
  loadMuseScore: jest.fn(),
  saveMuseScore: jest.fn(),
  deleteMuseScore: jest.fn(),
}));

import { act, renderHook } from '@testing-library/react-native';

import type { MuseSendOutcome, MuseStatus } from '../../../modules/expo-musicage-muse/src';
import { deleteMuseScore, loadMuseScore, saveMuseScore } from '../museScoreStore';
import type { MuseLink } from '../useMuseLink';
import { ATTEMPTS_PER_SONG_MAX, GENERATE_TIMEOUT_MS, RETRY_GAP_MS, useMuseScore } from '../useMuseScore';
import type { MuseScoreInput } from '../useMuseScore';
import { SCORE, SONG } from './museFixture';

const load = loadMuseScore as jest.Mock;
const save = saveMuseScore as jest.Mock;
const remove = deleteMuseScore as jest.Mock;

const PAIRED: MuseStatus = { pairing: 'paired', advertisedName: null, nodeId: 'fake-node', hasToken: true, error: null };
const GOOD: MuseSendOutcome = { ok: true, text: JSON.stringify(SCORE) };

describe('useMuseScore', () => {
  /** The questions out, oldest first. */
  let asked: { answer(outcome: MuseSendOutcome): void; partial(): void; timeoutMs: number }[] = [];
  const send: NonNullable<MuseLink['send']> = (_text, { timeoutMs, onPartial }) =>
    new Promise((resolve) => {
      asked.push({ answer: resolve, partial: () => onPartial?.('{'), timeoutMs });
    });
  const link: MuseLink = {
    available: true,
    status: PAIRED,
    actionFailed: false,
    send,
    saveToken: () => undefined,
    startPairing: () => undefined,
    stopPairing: () => undefined,
  };
  const base: MuseScoreInput = { enabled: true, song: SONG, untimed: false, link };
  const pass = (ms: number) => act(async () => void (await jest.advanceTimersByTimeAsync(ms)));
  const setup = async (over: Partial<MuseScoreInput> = {}) => {
    const hook = await renderHook((props: MuseScoreInput) => useMuseScore(props), { initialProps: { ...base, ...over } });
    await pass(0);
    return hook;
  };
  const answer = (index: number, outcome: MuseSendOutcome) =>
    act(async () => {
      asked[index]!.answer(outcome);
      await jest.advanceTimersByTimeAsync(0);
    });

  beforeEach(() => {
    jest.useFakeTimers();
    asked = [];
    load.mockReset().mockResolvedValue({ kind: 'none' });
    save.mockReset().mockResolvedValue(true);
    remove.mockReset().mockResolvedValue(true);
  });
  afterEach(() => jest.useRealTimers());

  test('a song is asked about once: generating, receiving, ready', async () => {
    const { result, rerender } = await setup();
    expect(result.current.state).toEqual({ kind: 'generating', receiving: false });
    expect(asked[0]!.timeoutMs).toBe(GENERATE_TIMEOUT_MS);
    await act(async () => asked[0]!.partial());
    expect(result.current.state).toEqual({ kind: 'generating', receiving: true });
    await answer(0, GOOD);
    expect(result.current.state).toMatchObject({ kind: 'ready', score: SCORE, saved: false });
    expect(result.current.view).toBe('ai');

    // A re-anchor, another song without a request of its own, and back.
    await rerender({ ...base, song: { ...SONG } });
    await rerender({ ...base, song: null });
    await rerender(base);
    await pass(600_000);
    expect(asked).toHaveLength(1);
    expect(result.current.state.kind).toBe('ready');
  });

  test.each([
    ['the mode off', { enabled: false }, 'off'],
    ['no native side', { link: { ...link, available: false, status: null, send: null } }, 'unavailable'],
    ['unpaired', { link: { ...link, status: { ...PAIRED, pairing: 'unpaired' as const } } }, 'unpaired'],
    ['no token', { link: { ...link, status: { ...PAIRED, hasToken: false } } }, 'no_token'],
    ['no song', { song: null }, 'no_song'],
    ['a song without synced lyrics', { song: null, untimed: true }, 'no_lines'],
  ])('%s: nothing is asked', async (_name, over, kind) => {
    const { result } = await setup(over);
    await pass(60_000);
    expect(result.current.state).toEqual({ kind });
    expect(asked).toHaveLength(0);
  });

  test('while Muse answers a song guess the question waits, and goes out after it', async () => {
    const { result, rerender } = await setup({ held: true });
    await pass(60_000);
    expect(asked).toHaveLength(0);
    expect(result.current).toMatchObject({ state: { kind: 'loading' }, asking: false });
    await rerender({ ...base, held: false });
    expect(asked).toHaveLength(1);
    expect(result.current.asking).toBe(true);
    await answer(0, GOOD);
    expect(result.current.asking).toBe(false);
  });

  test('a failure waits for a press, rests in between, and ends at the song’s limit', async () => {
    const { result } = await setup();
    await answer(0, { ok: false, code: 'timeout' });
    expect(result.current.state).toEqual({ kind: 'failed', reason: 'timeout', retry: 'resting' });
    await act(async () => result.current.retry());
    await pass(RETRY_GAP_MS - 1);
    expect(asked).toHaveLength(1);
    await pass(1);
    expect(result.current.state).toMatchObject({ retry: 'ready' });
    await pass(600_000);
    expect(asked).toHaveLength(1);

    for (let attempt = 2; attempt <= ATTEMPTS_PER_SONG_MAX; attempt += 1) {
      // Pressed twice: asked once.
      await act(async () => {
        result.current.retry();
        result.current.retry();
      });
      expect(asked).toHaveLength(attempt);
      await answer(attempt - 1, { ok: true, text: '読めない返事' });
      expect(result.current.state).toMatchObject({ kind: 'failed', reason: 'not_json' });
      await pass(RETRY_GAP_MS);
    }
    expect(result.current.state).toMatchObject({ retry: 'spent' });
    await act(async () => result.current.retry());
    expect(asked).toHaveLength(ATTEMPTS_PER_SONG_MAX);
  });

  test('kept on the device: the song’s next time it is there at once, without a question', async () => {
    const first = await setup();
    await answer(0, GOOD);
    await act(async () => first.result.current.toggleSaved());
    expect(save).toHaveBeenCalledWith(SONG.key, SCORE);
    expect(first.result.current.state).toMatchObject({ saved: true, storeFailed: false });
    await first.unmount();

    load.mockResolvedValue({ kind: 'ok', score: SCORE });
    const { result } = await setup();
    expect(result.current.state).toMatchObject({ kind: 'ready', score: SCORE, saved: true });
    expect(asked).toHaveLength(1);

    await act(async () => result.current.toggleSaved());
    expect(remove).toHaveBeenCalledWith(SONG.key);
    expect(result.current.state).toMatchObject({ kind: 'ready', saved: false });

    save.mockResolvedValue(false);
    await act(async () => result.current.toggleSaved());
    expect(result.current.state).toMatchObject({ saved: false, storeFailed: true });
  });

  test('a kept score that cannot be used says why, and a new one is asked for only on a press', async () => {
    load.mockResolvedValue({ kind: 'refused', reason: 'stored_invalid' });
    const { result } = await setup();
    await pass(60_000);
    expect(result.current.state).toEqual({ kind: 'failed', reason: 'stored_invalid', retry: 'ready' });
    expect(asked).toHaveLength(0);
    await act(async () => result.current.retry());
    await answer(0, GOOD);
    expect(result.current.state).toMatchObject({ kind: 'ready', score: SCORE, saved: false });
  });

  test('the switch goes between the two, and another song starts on its own score', async () => {
    const { result, rerender } = await setup();
    await answer(0, GOOD);
    await act(async () => result.current.toggleView());
    expect(result.current.view).toBe('default');
    await act(async () => result.current.toggleView());
    expect(result.current.view).toBe('ai');
    await act(async () => result.current.toggleView());
    await rerender({ ...base, song: { ...SONG, key: 'other' } });
    expect(result.current.view).toBe('ai');
  });

  test('one question at a time: the next song waits, and a late answer is kept for its own', async () => {
    const other = { ...SONG, key: 'other' };
    const { result, rerender } = await setup();
    await rerender({ ...base, song: other });
    await pass(0);
    expect(result.current.state).toEqual({ kind: 'queued' });
    expect(asked).toHaveLength(1);

    await answer(0, GOOD);
    expect(asked).toHaveLength(2);
    expect(result.current.state).toMatchObject({ kind: 'generating' });
    await rerender(base);
    expect(result.current.state).toMatchObject({ kind: 'ready', score: SCORE });
  });
});
