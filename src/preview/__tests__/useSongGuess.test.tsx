import { act, renderHook } from '@testing-library/react-native';

import type { EarModule, EarTranscript } from '../../../modules/expo-musicage-ear/src';
import type { MuseSendOutcome, MuseStatus } from '../../../modules/expo-musicage-muse/src';
import { createEarEmitter } from '../../audio/earStream';
import type { BeatState } from '../../beat/types';
import { SILENCE_REARM_MS } from '../../recognition/autoRecognition';
import { ASK_GAP_MS, ASKS_MAX } from '../guessEpisode';
import type { MuseLink } from '../useMuseLink';
import { GUESS_TICK_MS, GUESS_TIMEOUT_MS, useSongGuess } from '../useSongGuess';
import type { SongGuessInput } from '../useSongGuess';

const PAIRED: MuseStatus = { pairing: 'paired', advertisedName: null, nodeId: 'fake-node', hasToken: true, error: null };
const SOUNDING: BeatState = {
  bpm: null,
  confidence: 0,
  phase: 0,
  pulse: 0,
  bar: 0,
  barConfidence: 0,
  nextBeatAtMs: null,
  energy: 0.3,
  silence: false,
};
const FRAGMENT ='架空の港に灯がともる';
const answerOf = (title: string): MuseSendOutcome => ({
  ok: true,
  text: JSON.stringify({
    candidate: {
      title,
      artist: '架空の楽団',
      confidence: 0.8,
      reason: '聞き取れた「灯台」と「錨」の語から、港の歌と判断した。',
    },
  }),
});

describe('useSongGuess', () => {
  let asked: { text: string; timeoutMs: number; atMs: number; answer(outcome: MuseSendOutcome): void }[] = [];
  let transcriptListeners: Set<(t: EarTranscript) => void>;
  let startTranscript: jest.Mock;
  let stopTranscript: jest.Mock;
  let base: SongGuessInput;

  const pass = (ms: number) => act(async () => void (await jest.advanceTimersByTimeAsync(ms)));
  const hear = (text = FRAGMENT) => act(async () => transcriptListeners.forEach((l) => l({ text })));
  const answer = (index: number, outcome: MuseSendOutcome) =>
    act(async () => {
      asked[index]!.answer(outcome);
      await jest.advanceTimersByTimeAsync(0);
    });
  const setup = async (over: Partial<SongGuessInput> = {}) => {
    let props = { ...base, ...over };
    const hook = await renderHook((input: SongGuessInput) => useSongGuess(input), { initialProps: props });
    const set = async (next: Partial<SongGuessInput>) => {
      props = { ...props, ...next };
      await hook.rerender(props);
    };
    /** A match that ends with nothing found. */
    const miss = async () => {
      await set({ phase: 'listening', message: null });
      await set({ phase: 'idle', message: '架空の失敗' });
    };
    return { result: hook.result, unmount: hook.unmount, set, miss };
  };
  /** Two failed matches and some words: the first question is out. */
  const setupAsked = async () => {
    const hook = await setup();
    await hook.miss();
    await hook.miss();
    await hear();
    await pass(GUESS_TICK_MS);
    expect(asked).toHaveLength(1);
    return hook;
  };

  beforeEach(() => {
    jest.useFakeTimers();
    asked = [];
    transcriptListeners = new Set();
    startTranscript = jest.fn().mockResolvedValue(undefined);
    stopTranscript = jest.fn().mockResolvedValue(undefined);
    const recognizer = {
      startTranscript,
      stopTranscript,
      addTranscriptListener: (l: (t: EarTranscript) => void) => {
        transcriptListeners.add(l);
        return { remove: () => transcriptListeners.delete(l) };
      },
    } as unknown as EarModule;
    const link: MuseLink = {
      available: true,
      status: PAIRED,
      actionFailed: false,
      send: (text, { timeoutMs }) =>
        new Promise((resolve) => asked.push({ text, timeoutMs, atMs: performance.now(), answer: resolve })),
      saveToken: () => undefined,
      startPairing: () => undefined,
      stopPairing: () => undefined,
    };
    base = {
      enabled: true,
      phase: 'idle',
      message: null,
      link,
      scoreAskingRef: { current: false },
      recognizer,
      earStream: createEarEmitter(),
      beat: SOUNDING,
    };
  });
  afterEach(() => jest.useRealTimers());

  test('writes the sound down after the first failed match, asks after the second, and shows the guess', async () => {
    const { result, miss } = await setup();
    await pass(60_000);
    expect(startTranscript).not.toHaveBeenCalled();

    await miss();
    expect(startTranscript).toHaveBeenCalledTimes(1);
    await hear();
    await pass(60_000);
    expect(asked).toHaveLength(0);

    await miss();
    await pass(GUESS_TICK_MS);
    expect(asked).toHaveLength(1);
    expect(asked[0]!.text).toContain(FRAGMENT);
    expect(asked[0]!.timeoutMs).toBe(GUESS_TIMEOUT_MS);
    expect(result.current.asking).toBe(true);

    await answer(0, answerOf('架空の灯台'));
    expect(result.current.candidate).toMatchObject({ title: '架空の灯台', artist: '架空の楽団' });
    expect(result.current.asking).toBe(false);
    // On show, it is neither listened past nor asked past.
    expect(stopTranscript).toHaveBeenCalledTimes(1);
    await miss();
    await pass(600_000);
    expect(asked).toHaveLength(1);
    expect(result.current.candidate).not.toBeNull();
  });

  test.each<[string, (input: SongGuessInput) => Partial<SongGuessInput>]>([
    ['the mode off, or a song on stage', () => ({ enabled: false })],
    ['unpaired', ({ link }) => ({ link: { ...link, status: { ...PAIRED, pairing: 'unpaired' } } })],
    ['no token', ({ link }) => ({ link: { ...link, status: { ...PAIRED, hasToken: false } } })],
    ['no native Muse', ({ link }) => ({ link: { ...link, available: false, status: null, send: null } })],
  ])('%s: nothing is written down or asked', async (_name, over) => {
    const { result, miss } = await setup(over(base));
    for (let i = 0; i < 4; i += 1) await miss();
    await pass(300_000);
    expect(startTranscript).not.toHaveBeenCalled();
    expect(asked).toHaveLength(0);
    expect(result.current.candidate).toBeNull();
  });

  test('without a transcript (no permission, no on-device recognition) nothing is asked', async () => {
    startTranscript.mockRejectedValue(new Error('fake'));
    const { result, miss } = await setup();
    for (let i = 0; i < 4; i += 1) await miss();
    await pass(300_000);
    expect(asked).toHaveLength(0);
    expect(result.current.candidate).toBeNull();
  });

  test('asks at most five times in an episode, 45 s apart, then stops writing down', async () => {
    await setupAsked();
    // Each round starts one tick after a question and takes exactly one gap, so
    // the rounds do not drift: it looks one tick before the next is due and one after.
    await pass(GUESS_TICK_MS);
    for (let i = 1; i < ASKS_MAX; i += 1) {
      await answer(i - 1, { ok: false, code: 'network' });
      await pass(ASK_GAP_MS - 2 * GUESS_TICK_MS);
      expect(asked).toHaveLength(i);
      await pass(2 * GUESS_TICK_MS);
      expect(asked).toHaveLength(i + 1);
      expect(asked[i]!.atMs - asked[i - 1]!.atMs).toBeGreaterThanOrEqual(ASK_GAP_MS);
    }
    await answer(ASKS_MAX - 1, { ok: true, text: '{"candidate":null}' });
    await pass(3_600_000);
    expect(asked).toHaveLength(ASKS_MAX);
    expect(stopTranscript).toHaveBeenCalledTimes(1);
  });

  test('turned down, the guess goes, the listening goes on, and the same song does not come back', async () => {
    const { result } = await setupAsked();
    await answer(0, answerOf('架空の灯台'));
    await act(async () => result.current.reject());
    expect(result.current.candidate).toBeNull();
    expect(startTranscript).toHaveBeenCalledTimes(2);

    await hear();
    await pass(ASK_GAP_MS + GUESS_TICK_MS);
    expect(asked).toHaveLength(2);
    await answer(1, answerOf('架空の灯台'));
    expect(result.current.candidate).toBeNull();
    await pass(ASK_GAP_MS + GUESS_TICK_MS);
    await answer(2, answerOf('架空の桟橋'));
    expect(result.current.candidate).toMatchObject({ title: '架空の桟橋' });
  });

  test('a song found ends it: the guess goes, and an answer still on its way is not shown', async () => {
    const { result, set } = await setupAsked();
    await set({ enabled: false });
    expect(stopTranscript).toHaveBeenCalledTimes(1);
    // Muse is still busy, and the staging score has to wait for it.
    expect(result.current.asking).toBe(true);
    await set({ enabled: true });
    await answer(0, answerOf('架空の灯台'));
    expect(result.current).toMatchObject({ candidate: null, asking: false });
  });

  test('a real pause in the sound ends the episode; a short one does not', async () => {
    const { result, set } = await setupAsked();
    await answer(0, answerOf('架空の灯台'));
    const { beat } = base;
    await set({ beat: { ...beat, silence: true } });
    await pass(SILENCE_REARM_MS - 1);
    await set({ beat });
    await pass(SILENCE_REARM_MS);
    expect(result.current.candidate).not.toBeNull();
    await set({ beat: { ...beat, silence: true } });
    await pass(SILENCE_REARM_MS);
    expect(result.current.candidate).toBeNull();
    await set({ beat });
    await pass(60_000);
    expect(result.current.candidate).toBeNull();
    expect(asked).toHaveLength(1);
  });

  test('waits while a staging score is being written', async () => {
    const scoreAskingRef = { current: true };
    const { miss } = await setup({ scoreAskingRef });
    await miss();
    await miss();
    await hear();
    await pass(60_000);
    expect(asked).toHaveLength(0);
    scoreAskingRef.current = false;
    await pass(GUESS_TICK_MS);
    expect(asked).toHaveLength(1);
  });

  test('leaving stops the writing down', async () => {
    const { unmount } = await setupAsked();
    await unmount();
    expect(stopTranscript).toHaveBeenCalledTimes(1);
    expect(transcriptListeners.size).toBe(0);
  });
});
