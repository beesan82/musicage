import { act, renderHook, waitFor } from '@testing-library/react-native';

import type {
  EarError,
  EarModule,
  EarRecognition,
} from '../../../modules/expo-musicage-ear/src';
import type { ListeningStatus } from '../../audio/types';
import { LrclibRequestError, lookupLrclib } from '../lrclibClient';
import { RECOGNITION_COPY } from '../recognitionCopy';
import { MATCH_WATCHDOG_MS, useEarRecognition } from '../useEarRecognition';

jest.mock('../lrclibClient', () => {
  const actual = jest.requireActual('../lrclibClient');
  return { ...actual, lookupLrclib: jest.fn() };
});

type FakeModule = { [K in keyof EarModule]: jest.Mock };

const lookup = lookupLrclib as jest.Mock;

const rec = (over: Partial<EarRecognition> = {}): EarRecognition => ({
  trackId: 't1',
  title: 'Song',
  artist: 'Artist',
  matchedAtMonotonicMs: 10_000,
  currentOffsetMs: 12_345,
  ...over,
});

describe('useEarRecognition', () => {
  let recognitionListeners: Array<(r: EarRecognition) => void>;
  let errorListeners: Array<(e: EarError) => void>;
  let fake: FakeModule;

  const emitRecognition = (r: EarRecognition) =>
    act(async () => recognitionListeners.forEach((l) => l(r)));
  const emitError = (e: EarError) => act(async () => errorListeners.forEach((l) => l(e)));

  const setup = (status: ListeningStatus = 'listening') =>
    renderHook(
      ({ s }: { s: ListeningStatus }) => useEarRecognition(fake as unknown as EarModule, s),
      { initialProps: { s: status } },
    );

  beforeEach(() => {
    recognitionListeners = [];
    errorListeners = [];
    lookup.mockReset();
    lookup.mockResolvedValue({
      recordId: 1,
      instrumental: false,
      syncedLyrics: '[00:12.00] first line',
      plainLyrics: null,
    });
    fake = {
      now: jest.fn(() => 0),
      startListening: jest.fn().mockResolvedValue(undefined),
      stopListening: jest.fn().mockResolvedValue(undefined),
      listenForMatch: jest.fn().mockResolvedValue(undefined),
      cancelMatch: jest.fn().mockResolvedValue(undefined),
      startTranscript: jest.fn().mockResolvedValue(undefined),
      stopTranscript: jest.fn().mockResolvedValue(undefined),
      addTranscriptListener: jest.fn(() => ({ remove: jest.fn() })),
      addFeaturesListener: jest.fn(() => ({ remove: jest.fn() })),
      addRecognitionListener: jest.fn((l) => {
        recognitionListeners.push(l);
        return { remove: jest.fn() };
      }),
      addErrorListener: jest.fn((l) => {
        errorListeners.push(l);
        return { remove: jest.fn() };
      }),
    };
  });

  test('is unavailable without a recognizer', async () => {
    const { result } = await renderHook(() => useEarRecognition(null, 'listening'));
    expect(result.current.state).toEqual({
      phase: 'unavailable',
      result: null,
      message: RECOGNITION_COPY.unavailable,
      retryable: false,
    });
  });

  test('recognize starts a 20 s match and enters listening', async () => {
    const { result } = await setup();
    await act(async () => result.current.recognize());
    expect(fake.listenForMatch).toHaveBeenCalledWith(20_000);
    expect(result.current.state.phase).toBe('listening');
  });

  test('a match resolves LRCLIB lyrics into a timestamped result anchored on the match', async () => {
    const { result } = await setup();
    await act(async () => result.current.recognize());
    await emitRecognition(rec());
    await waitFor(() => expect(result.current.state.phase).toBe('idle'));
    expect(lookup).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Song', artist: 'Artist' }),
      undefined,
      expect.anything(),
    );
    expect(result.current.state.result).toEqual({
      kind: 'timestamped',
      track: { trackId: 't1', title: 'Song', artist: 'Artist', album: null, artworkUrl: null },
      lines: [{ startMs: 12_000, text: 'first line' }],
      anchor: { offsetMs: 12_345, anchoredAtMonotonicMs: 10_000 },
    });
  });

  test('the same track matched again only moves the anchor and skips LRCLIB', async () => {
    const { result } = await setup();
    await act(async () => result.current.recognize());
    await emitRecognition(rec());
    await waitFor(() => expect(result.current.state.phase).toBe('idle'));
    await act(async () => result.current.recognize());
    await emitRecognition(rec({ matchedAtMonotonicMs: 50_000, currentOffsetMs: 40_000 }));
    await waitFor(() => expect(result.current.state.phase).toBe('idle'));
    expect(lookup).toHaveBeenCalledTimes(1);
    expect(result.current.state.result).toMatchObject({
      kind: 'timestamped',
      anchor: { offsetMs: 40_000, anchoredAtMonotonicMs: 50_000 },
    });
  });

  describe('the session cache of LRCLIB answers (by trackId, memory only)', () => {
    const recognizeAs = async (result: { current: { recognize(): void; state: { phase: string } } }, r: EarRecognition) => {
      await act(async () => result.current.recognize());
      await emitRecognition(r);
      await waitFor(() => expect(result.current.state.phase).toBe('idle'));
    };

    test('a song LRCLIB has no lyrics for is not looked up again when it is recognized again', async () => {
      lookup.mockResolvedValue(null);
      const { result } = await setup();
      await recognizeAs(result, rec());
      expect(result.current.state.result).toMatchObject({ kind: 'lyrics_unavailable', track: { trackId: 't1' } });

      await recognizeAs(result, rec({ matchedAtMonotonicMs: 50_000, currentOffsetMs: 40_000 }));
      await recognizeAs(result, rec({ matchedAtMonotonicMs: 90_000, currentOffsetMs: 80_000 }));
      expect(lookup).toHaveBeenCalledTimes(1);
      expect(result.current.state).toEqual({
        phase: 'idle',
        result: { kind: 'lyrics_unavailable', track: { trackId: 't1', title: 'Song', artist: 'Artist', album: null, artworkUrl: null } },
        message: null,
        retryable: false,
      });
    });

    test('an instrumental record and a plain-text record are remembered too', async () => {
      lookup.mockResolvedValueOnce({ recordId: 2, instrumental: true, syncedLyrics: null, plainLyrics: null });
      lookup.mockResolvedValueOnce({ recordId: 3, instrumental: false, syncedLyrics: null, plainLyrics: '架空の詞' });
      const { result } = await setup();
      await recognizeAs(result, rec({ trackId: 'inst' }));
      await recognizeAs(result, rec({ trackId: 'plain' }));
      await recognizeAs(result, rec({ trackId: 'inst' }));
      expect(result.current.state.result).toMatchObject({ kind: 'instrumental' });
      await recognizeAs(result, rec({ trackId: 'plain' }));
      expect(result.current.state.result).toMatchObject({ kind: 'plain', text: '架空の詞' });
      expect(lookup).toHaveBeenCalledTimes(2);
    });

    test('a synced song coming back after another song is re-anchored from memory', async () => {
      const { result } = await setup();
      await recognizeAs(result, rec({ trackId: 'a' }));
      lookup.mockResolvedValueOnce(null);
      await recognizeAs(result, rec({ trackId: 'b', title: 'Other' }));
      await recognizeAs(result, rec({ trackId: 'a', matchedAtMonotonicMs: 70_000, currentOffsetMs: 3_000 }));
      expect(lookup).toHaveBeenCalledTimes(2);
      expect(result.current.state.result).toEqual({
        kind: 'timestamped',
        track: { trackId: 'a', title: 'Song', artist: 'Artist', album: null, artworkUrl: null },
        lines: [{ startMs: 12_000, text: 'first line' }],
        anchor: { offsetMs: 3_000, anchoredAtMonotonicMs: 70_000 },
      });
    });

    test('a failed lookup is not an answer: the next recognition asks LRCLIB again', async () => {
      lookup.mockRejectedValueOnce(new LrclibRequestError('network'));
      const { result } = await setup();
      await recognizeAs(result, rec());
      expect(result.current.state.message).toBe(RECOGNITION_COPY.lyrics_failed);
      await recognizeAs(result, rec());
      expect(lookup).toHaveBeenCalledTimes(2);
      expect(result.current.state.result).toMatchObject({ kind: 'timestamped' });
    });

    test('a lookup cancelled midway is not an answer either', async () => {
      let resolveLookup: (value: unknown) => void = () => {};
      lookup.mockImplementationOnce(() => new Promise((resolve) => (resolveLookup = resolve)));
      const { result } = await setup();
      await act(async () => result.current.recognize());
      await emitRecognition(rec());
      await act(async () => result.current.cancel());
      await act(async () => resolveLookup(null));
      await recognizeAs(result, rec());
      expect(lookup).toHaveBeenCalledTimes(2);
      expect(result.current.state.result).toMatchObject({ kind: 'timestamped' });
    });

    test('memory only: a new session (a fresh mount) asks again', async () => {
      lookup.mockResolvedValue(null);
      const first = await setup();
      await recognizeAs(first.result, rec());
      await first.unmount();
      const second = await setup();
      await recognizeAs(second.result, rec());
      expect(lookup).toHaveBeenCalledTimes(2);
    });
  });

  describe('a song taken from a guess (design spec §13)', () => {
    const song = { title: '架空の歌', artist: '架空の人' };

    test('ends the match under way and looks the lyrics up; without a place no line is followed', async () => {
      const { result } = await setup();
      await act(async () => result.current.recognize('auto'));
      await act(async () => result.current.adopt(song));
      expect(fake.cancelMatch).toHaveBeenCalledTimes(1);
      expect(lookup).toHaveBeenCalledWith(
        { trackId: expect.stringMatching(/^guess:/), ...song, album: null, artworkUrl: null },
        undefined,
        expect.anything(),
      );
      expect(result.current.state).toMatchObject({
        phase: 'idle',
        message: null,
        result: { kind: 'plain', track: song, text: 'first line', unplaced: true },
      });
      expect(result.current.report).toBeNull();
    });

    test('ShazamKit finding the song afterwards brings its place, and the synced lyrics', async () => {
      const { result } = await setup();
      await act(async () => result.current.adopt(song));
      await act(async () => result.current.recognize());
      await emitRecognition(rec(song));
      expect(result.current.state.result).toMatchObject({
        kind: 'timestamped',
        track: { trackId: 't1' },
        anchor: { offsetMs: 12_345, anchoredAtMonotonicMs: 10_000 },
      });
    });

    test('an answer of the ended match still on its way goes before the guess; its error is not the guess’s', async () => {
      let resolveGuess: (value: unknown) => void = () => undefined;
      lookup.mockImplementationOnce(() => new Promise((done) => (resolveGuess = done)));
      const { result } = await setup();
      await act(async () => result.current.recognize('auto'));
      await act(async () => result.current.adopt(song));
      await emitError({ code: 'match_timeout' });
      expect(result.current.state).toMatchObject({ phase: 'resolving_lyrics', message: null });

      await emitRecognition(rec());
      expect((lookup.mock.calls[0]![2] as AbortSignal).aborted).toBe(true);
      await act(async () => resolveGuess(null));
      expect(result.current.state.result).toMatchObject({ kind: 'timestamped', track: { trackId: 't1' } });
    });

    test('does nothing while a found song’s lyrics are on their way, or with the ear stopped', async () => {
      lookup.mockImplementationOnce(() => new Promise(() => undefined));
      const { result } = await setup();
      await act(async () => result.current.recognize());
      await emitRecognition(rec());
      await act(async () => result.current.adopt(song));
      expect(lookup).toHaveBeenCalledTimes(1);

      const stopped = await setup('idle');
      await act(async () => stopped.result.current.adopt(song));
      expect(lookup).toHaveBeenCalledTimes(1);
      expect(stopped.result.current.state.phase).toBe('idle');
    });

    test('a failed lookup leaves the name on stage and says why', async () => {
      lookup.mockRejectedValueOnce(new LrclibRequestError('network'));
      const { result } = await setup();
      await act(async () => result.current.adopt(song));
      expect(result.current.state).toMatchObject({
        phase: 'idle',
        message: RECOGNITION_COPY.lyrics_failed,
        result: { kind: 'lyrics_unavailable', track: song },
      });
    });
  });

  test('match_timeout keeps the previous result, sets the copy and makes retry possible', async () => {
    const { result } = await setup();
    await act(async () => result.current.recognize());
    await emitRecognition(rec());
    await waitFor(() => expect(result.current.state.phase).toBe('idle'));
    const previous = result.current.state.result;
    await act(async () => result.current.recognize());
    await emitError({ code: 'match_timeout' });
    expect(result.current.state).toEqual({
      phase: 'idle',
      result: previous,
      message: RECOGNITION_COPY.match_timeout,
      retryable: true,
    });
  });

  test('match_failed and invalid_match use their copy', async () => {
    const { result } = await setup();
    await act(async () => result.current.recognize());
    await emitError({ code: 'match_failed' });
    expect(result.current.state.message).toBe(RECOGNITION_COPY.match_failed);
    await act(async () => result.current.recognize());
    await emitError({ code: 'invalid_match' });
    expect(result.current.state.message).toBe(RECOGNITION_COPY.invalid_match);
  });

  test('a match after cancel is ignored', async () => {
    const { result } = await setup();
    await act(async () => result.current.recognize());
    await act(async () => result.current.cancel());
    expect(fake.cancelMatch).toHaveBeenCalled();
    await emitRecognition(rec());
    expect(lookup).not.toHaveBeenCalled();
    expect(result.current.state.phase).toBe('idle');
  });

  test('a match after the ear left listening is ignored', async () => {
    const { result, rerender } = await setup();
    await act(async () => result.current.recognize());
    await rerender({ s: 'idle' });
    expect(fake.cancelMatch).toHaveBeenCalled();
    await emitRecognition(rec());
    expect(lookup).not.toHaveBeenCalled();
    expect(result.current.state.phase).toBe('idle');
  });

  test('an LRCLIB failure keeps the track as lyrics_unavailable with the lyrics_failed copy', async () => {
    lookup.mockRejectedValue(new LrclibRequestError('network'));
    const { result } = await setup();
    await act(async () => result.current.recognize());
    await emitRecognition(rec());
    await waitFor(() => expect(result.current.state.phase).toBe('idle'));
    expect(result.current.state.result).toEqual({
      kind: 'lyrics_unavailable',
      track: { trackId: 't1', title: 'Song', artist: 'Artist', album: null, artworkUrl: null },
    });
    expect(result.current.state.message).toBe(RECOGNITION_COPY.lyrics_failed);
    expect(result.current.state.retryable).toBe(true);
  });

  test('pressing again while a press is being answered neither restarts nor cancels it', async () => {
    const { result } = await setup();
    await act(async () => result.current.recognize());
    await act(async () => result.current.recognize());
    expect(fake.listenForMatch).toHaveBeenCalledTimes(1);
    expect(fake.cancelMatch).not.toHaveBeenCalled();
    await emitRecognition(rec());
    await waitFor(() => expect(result.current.report).toMatchObject({ status: 'synced' }));
  });

  describe('the report of a press (design spec §10.3)', () => {
    const syncedOnStage = async () => {
      const hook = await setup();
      await act(async () => hook.result.current.recognize('auto'));
      await emitRecognition(rec());
      await waitFor(() => expect(hook.result.current.state.phase).toBe('idle'));
      return hook;
    };

    test('a re-sync reports how far it moved the clock', async () => {
      const { result } = await syncedOnStage();
      // Matches of the app's own are not reported.
      expect(result.current.report).toBeNull();
      expect(result.current.manualSyncs).toBe(0);

      await act(async () => result.current.recognize('manual'));
      expect(result.current.report).toEqual({ status: 'listening' });
      // The old clock says 52_345 here; the song is at 53_145.
      await emitRecognition(rec({ matchedAtMonotonicMs: 50_000, currentOffsetMs: 53_145 }));
      expect(result.current.report).toMatchObject({ status: 'synced', shiftMs: 800 });
      expect(result.current.manualSyncs).toBe(1);
    });

    test('a first recognition has no shift, and a song without synced lyrics no sync', async () => {
      const { result } = await setup();
      await act(async () => result.current.recognize());
      await emitRecognition(rec());
      await waitFor(() => expect(result.current.report).toMatchObject({ status: 'synced', shiftMs: null }));

      lookup.mockResolvedValueOnce(null);
      await act(async () => result.current.recognize());
      await emitRecognition(rec({ trackId: 't2' }));
      await waitFor(() => expect(result.current.report).toMatchObject({ status: 'found' }));
      expect(result.current.manualSyncs).toBe(1);
    });

    test.each(['match_timeout', 'match_failed', 'invalid_match'] as const)(
      '%s is reported with its reason, and the next press listens again',
      async (code) => {
        const { result } = await setup();
        await act(async () => result.current.recognize());
        await emitError({ code });
        expect(result.current.report).toMatchObject({ status: 'failed', reason: code });
        await act(async () => result.current.recognize());
        expect(fake.listenForMatch).toHaveBeenCalledTimes(2);
        expect(result.current.report).toEqual({ status: 'listening' });
      },
    );

    test('a failed lyrics lookup is reported', async () => {
      lookup.mockRejectedValueOnce(new LrclibRequestError('network'));
      const { result } = await setup();
      await act(async () => result.current.recognize());
      await emitRecognition(rec());
      await waitFor(() =>
        expect(result.current.report).toMatchObject({ status: 'failed', reason: 'lyrics_failed' }),
      );
    });

    test('a press during the patrol takes its match over, without cancelling it', async () => {
      const { result } = await syncedOnStage();
      await act(async () => result.current.recognize('auto'));
      expect(result.current.report).toBeNull();
      await act(async () => result.current.recognize('manual'));
      expect(result.current.report).toEqual({ status: 'listening' });
      expect(fake.listenForMatch).toHaveBeenCalledTimes(2);
      expect(fake.cancelMatch).not.toHaveBeenCalled();

      await emitRecognition(rec({ matchedAtMonotonicMs: 50_000, currentOffsetMs: 52_345 }));
      expect(result.current.report).toMatchObject({ status: 'synced', shiftMs: 0 });
      expect(result.current.manualSyncs).toBe(1);
    });

    test('a patrol match that times out after the press is followed by one in full, and only one', async () => {
      const { result } = await setup();
      await act(async () => result.current.recognize('auto'));
      await act(async () => result.current.recognize('manual'));
      await emitError({ code: 'match_timeout' });
      expect(fake.listenForMatch).toHaveBeenCalledTimes(2);
      expect(result.current.state.phase).toBe('listening');
      expect(result.current.report).toEqual({ status: 'listening' });
      await emitError({ code: 'match_timeout' });
      expect(fake.listenForMatch).toHaveBeenCalledTimes(2);
      expect(result.current.state.phase).toBe('idle');
      expect(result.current.report).toMatchObject({ status: 'failed', reason: 'match_timeout' });
    });

    test.each<ListeningStatus>(['idle', 'requesting', 'denied', 'error'])(
      'a press while the ear is %s asks for nothing and says why; once it listens a press works',
      async (status) => {
        const { result, rerender } = await setup(status);
        await act(async () => result.current.recognize());
        expect(fake.listenForMatch).not.toHaveBeenCalled();
        expect(result.current.state.phase).toBe('idle');
        expect(result.current.report).toMatchObject({ status: 'failed', reason: 'mic_not_ready' });

        await rerender({ s: 'listening' });
        await act(async () => result.current.recognize());
        expect(fake.listenForMatch).toHaveBeenCalledTimes(1);
      },
    );

    test('a match lost because the ear stopped leaves no attempt behind, and says why', async () => {
      const { result, rerender } = await setup();
      await act(async () => result.current.recognize());
      await rerender({ s: 'idle' });
      await emitRecognition(rec());
      expect(lookup).not.toHaveBeenCalled();
      expect(result.current.report).toMatchObject({ status: 'failed', reason: 'mic_stopped' });

      await rerender({ s: 'listening' });
      await act(async () => result.current.recognize());
      expect(fake.listenForMatch).toHaveBeenCalledTimes(2);
      expect(result.current.state.phase).toBe('listening');
    });

    test('a match the native side never ends is ended by the watchdog', async () => {
      const { result } = await setup();
      jest.useFakeTimers();
      try {
        await act(async () => result.current.recognize());
        await act(async () => {
          jest.advanceTimersByTime(MATCH_WATCHDOG_MS - 1);
        });
        expect(result.current.state.phase).toBe('listening');
        await act(async () => {
          jest.advanceTimersByTime(1);
        });
        expect(result.current.state.phase).toBe('idle');
        expect(result.current.report).toMatchObject({ status: 'failed', reason: 'match_timeout' });
        await act(async () => result.current.recognize());
        expect(fake.listenForMatch).toHaveBeenCalledTimes(2);
        await act(async () => result.current.cancel());
      } finally {
        jest.useRealTimers();
      }
    });
  });

  test('unmount cancels the native match', async () => {
    const { result, unmount } = await setup();
    await act(async () => result.current.recognize());
    await unmount();
    expect(fake.cancelMatch).toHaveBeenCalled();
  });

  test('a rejected listenForMatch returns to idle with match_failed and allows retry', async () => {
    fake.listenForMatch.mockRejectedValueOnce(new Error('native'));
    const { result } = await setup();
    await act(async () => result.current.recognize());
    expect(result.current.state).toEqual({
      phase: 'idle',
      result: null,
      message: RECOGNITION_COPY.match_failed,
      retryable: true,
    });
    await act(async () => result.current.recognize());
    expect(fake.listenForMatch).toHaveBeenCalledTimes(2);
    expect(result.current.state.phase).toBe('listening');
  });

  test('a native error during resolving_lyrics aborts the lookup and ignores its late result', async () => {
    let resolveLookup: (v: unknown) => void = () => undefined;
    lookup.mockReturnValue(new Promise((r) => (resolveLookup = r)));
    const { result } = await setup();
    await act(async () => result.current.recognize());
    await emitRecognition(rec());
    expect(result.current.state.phase).toBe('resolving_lyrics');
    const signal = lookup.mock.calls[0][2] as AbortSignal;

    await emitError({ code: 'match_timeout' });

    expect(signal.aborted).toBe(true);
    expect(result.current.state).toEqual({
      phase: 'idle',
      result: null,
      message: RECOGNITION_COPY.match_timeout,
      retryable: true,
    });
    // The lookup's late success belongs to the ended attempt and is dropped.
    await act(async () =>
      resolveLookup({ recordId: 1, instrumental: false, syncedLyrics: '[00:12.00] x', plainLyrics: null }),
    );
    expect(result.current.state.result).toBeNull();
    expect(result.current.state.message).toBe(RECOGNITION_COPY.match_timeout);
    await act(async () => result.current.recognize());
    expect(fake.listenForMatch).toHaveBeenCalledTimes(2);
    expect(result.current.state.phase).toBe('listening');
  });

  test('cancel during resolving_lyrics aborts the lookup and ignores its late result', async () => {
    let resolveLookup: (v: unknown) => void = () => undefined;
    lookup.mockReturnValue(new Promise((r) => (resolveLookup = r)));
    const { result } = await setup();
    await act(async () => result.current.recognize());
    await emitRecognition(rec());
    expect(result.current.state.phase).toBe('resolving_lyrics');
    const signal = lookup.mock.calls[0][2] as AbortSignal;
    await act(async () => result.current.cancel());
    expect(signal.aborted).toBe(true);
    expect(result.current.state.phase).toBe('idle');
    await act(async () =>
      resolveLookup({ recordId: 1, instrumental: false, syncedLyrics: '[00:12.00] x', plainLyrics: null }),
    );
    expect(result.current.state.phase).toBe('idle');
    expect(result.current.state.result).toBeNull();
    await act(async () => result.current.recognize());
    expect(fake.listenForMatch).toHaveBeenCalledTimes(2);
    expect(result.current.state.phase).toBe('listening');
  });
});
