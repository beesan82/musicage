import { useCallback, useEffect, useRef, useState } from 'react';

import type { EarModule } from '../../modules/expo-musicage-ear/src';
import type { ListeningStatus } from '../audio/types';
import { anchorFromRecognition, anchorShiftMs } from '../sync/lyricClock';
import type { LyricAnchor } from '../sync/lyricClock';
import { lookupLrclib, nameKey } from './lrclibClient';
import { createLyricsCache } from './lyricsCache';
import type { LyricsCache } from './lyricsCache';
import { RECOGNITION_COPY } from './recognitionCopy';
import { resolveLyrics } from './resolveLyrics';
import type { SyncFailure, SyncReport } from './syncReport';
import { trackFromRecognition } from './types';
import type { LyricResult, RecognitionViewState, Track } from './types';

export const MATCH_TIMEOUT_MS = 20_000;
/**
 * The native side ends every match itself (a song, an error or its timeout).
 * If none of them has arrived by this time, the attempt is ended here, so that
 * it cannot block the next one.
 */
export const MATCH_WATCHDOG_MS = MATCH_TIMEOUT_MS + 5_000;

/** Who asks for a match: a press of the button, or the follower (design spec §10.1). */
export type RecognizeSource = 'manual' | 'auto';

export interface EarRecognitionController {
  state: RecognitionViewState;
  /** What came of the last press; null before the first one. */
  report: SyncReport | null;
  /** How many presses have set a song's clock so far. */
  manualSyncs: number;
  recognize(source?: RecognizeSource): void;
  /**
   * Puts a song on stage that the owner confirmed by a tap, not ShazamKit
   * (design spec §13). Its place is not known, so no line is followed. A match
   * under way ends; while a song's lyrics are on their way nothing happens.
   */
  adopt(song: Pick<Track, 'title' | 'artist'>): void;
  cancel(): void;
}

const IDLE: RecognitionViewState = { phase: 'idle', result: null, message: null, retryable: false };
const UNAVAILABLE: RecognitionViewState = {
  phase: 'unavailable',
  result: null,
  message: RECOGNITION_COPY.unavailable,
  retryable: false,
};

interface Attempt {
  controller: AbortController;
  /** Someone pressed the button for it, at the start or while it was under way. */
  manual: boolean;
  /**
   * Pressed while the follower's match was under way: what is left of its time
   * may be a second, so a timeout is followed by one more match in full.
   */
  listenAgain: boolean;
  /** The song is found, its lyrics are being looked up. */
  resolving: boolean;
  /** The song is the owner's pick of a guess: an answer of ShazamKit's goes before it. */
  adopted?: true;
  watchdog?: ReturnType<typeof setTimeout>;
}

export function useEarRecognition(
  recognizer: EarModule | null,
  earStatus: ListeningStatus,
): EarRecognitionController {
  const [state, setState] = useState<RecognitionViewState>(IDLE);
  const stateRef = useRef(state);
  stateRef.current = state;
  const [report, setReport] = useState<SyncReport | null>(null);
  const [manualSyncs, setManualSyncs] = useState(0);
  const activeRef = useRef<Attempt | null>(null);
  const earStatusRef = useRef(earStatus);
  earStatusRef.current = earStatus;
  const previousStatusRef = useRef(earStatus);
  // LRCLIB's answers this session, by trackId (lyricsCache.ts). One per hook,
  // i.e. per app run: memory only.
  const cacheRef = useRef<LyricsCache | null>(null);
  cacheRef.current ??= createLyricsCache();
  const cache = cacheRef.current;

  /** Every attempt ends here, whatever came of it: nothing stays active, and a press gets its report. */
  const settle = useCallback((attempt: Attempt, outcome: SyncReport | null) => {
    if (activeRef.current === attempt) activeRef.current = null;
    clearTimeout(attempt.watchdog);
    if (!attempt.manual) return;
    setReport(outcome);
    if (outcome?.status === 'synced') setManualSyncs((count) => count + 1);
  }, []);

  const succeed = useCallback(
    (attempt: Attempt, result: LyricResult, shiftMs: number | null) => {
      const atMs = Date.now();
      settle(
        attempt,
        result.kind === 'timestamped' ? { status: 'synced', shiftMs, atMs } : { status: 'found', atMs },
      );
      setState({ phase: 'idle', result, message: null, retryable: false });
    },
    [settle],
  );

  const fail = useCallback(
    (attempt: Attempt, reason: SyncFailure, result?: LyricResult) => {
      // A LRCLIB lookup still running for it is aborted too, so its result
      // cannot land on top of the error copy.
      attempt.controller.abort();
      settle(attempt, { status: 'failed', reason, atMs: Date.now() });
      setState((s) => ({
        phase: 'idle',
        result: result ?? s.result,
        message: RECOGNITION_COPY[reason],
        retryable: true,
      }));
    },
    [settle],
  );

  /** Ends the attempt without an answer; `outcome` is what its press is told. */
  const stop = useCallback(
    (outcome: SyncReport | null) => {
      if (!recognizer) return;
      const active = activeRef.current;
      if (active) {
        active.controller.abort();
        settle(active, outcome);
        setState((s) =>
          s.phase === 'listening' || s.phase === 'resolving_lyrics' ? { ...s, phase: 'idle' } : s,
        );
      }
      recognizer.cancelMatch().catch(() => undefined);
    },
    [recognizer, settle],
  );
  const cancel = useCallback(() => stop(null), [stop]);

  const listen = useCallback(
    (attempt: Attempt) => {
      if (!recognizer) return;
      clearTimeout(attempt.watchdog);
      attempt.watchdog = setTimeout(() => {
        if (activeRef.current !== attempt) return;
        recognizer.cancelMatch().catch(() => undefined);
        fail(attempt, 'match_timeout');
      }, MATCH_WATCHDOG_MS);
      recognizer.listenForMatch(MATCH_TIMEOUT_MS).catch(() => {
        if (activeRef.current === attempt) fail(attempt, 'match_failed');
      });
    },
    [fail, recognizer],
  );

  const recognize = useCallback(
    (source: RecognizeSource = 'manual') => {
      if (!recognizer) return;
      const manual = source === 'manual';
      const active = activeRef.current;
      if (active) {
        // A press takes over the follower's match instead of being dropped:
        // the sound it has heard so far counts.
        if (manual && !active.manual) {
          active.manual = true;
          active.listenAgain = !active.resolving;
          setReport({ status: active.resolving ? 'resolving' : 'listening' });
        }
        return;
      }
      // The native side answers this with an error that is not about a match,
      // so the attempt would wait for an answer that never comes.
      if (earStatusRef.current !== 'listening') {
        if (manual) setReport({ status: 'failed', reason: 'mic_not_ready', atMs: Date.now() });
        return;
      }
      const attempt: Attempt = {
        controller: new AbortController(),
        manual,
        listenAgain: false,
        resolving: false,
      };
      activeRef.current = attempt;
      if (manual) setReport({ status: 'listening' });
      setState((s) => ({ ...s, phase: 'listening', message: null, retryable: false }));
      listen(attempt);
    },
    [listen, recognizer],
  );

  /** Asks LRCLIB for the song of an attempt and ends the attempt with what it says. */
  const resolve = useCallback(
    (attempt: Attempt, track: Track, anchor: LyricAnchor | null) => {
      // Asked before this session (with or without lyrics): answer from
      // memory, re-anchored on this match, without another LRCLIB request.
      const known = cache.get(track.trackId);
      if (known !== undefined) {
        succeed(attempt, resolveLyrics(track, known, anchor), null);
        return;
      }

      attempt.resolving = true;
      if (attempt.manual) setReport({ status: 'resolving' });
      setState((s) => ({ ...s, phase: 'resolving_lyrics', message: null, retryable: false }));
      lookupLrclib(track, undefined, attempt.controller.signal).then(
        (record) => {
          if (activeRef.current !== attempt) return;
          cache.set(track.trackId, record);
          succeed(attempt, resolveLyrics(track, record, anchor), null);
        },
        () => {
          // Whoever aborts the lookup has ended the attempt first.
          if (activeRef.current !== attempt) return;
          fail(attempt, 'lyrics_failed', { kind: 'lyrics_unavailable', track });
        },
      );
    },
    [cache, fail, succeed],
  );

  const adopt = useCallback(
    (song: Pick<Track, 'title' | 'artist'>) => {
      if (!recognizer || earStatusRef.current !== 'listening' || activeRef.current?.resolving) return;
      stop(null);
      const attempt: Attempt = {
        controller: new AbortController(),
        manual: false,
        listenAgain: false,
        resolving: true,
        adopted: true,
      };
      activeRef.current = attempt;
      // An id of its own, so that the same song found by ShazamKit later is a
      // confirmation like any other: looked up under its names, and anchored.
      const track: Track = {
        trackId: `guess:${nameKey(song)}`,
        title: song.title,
        artist: song.artist,
        album: null,
        artworkUrl: null,
      };
      resolve(attempt, track, null);
    },
    [recognizer, resolve, stop],
  );

  useEffect(() => {
    if (!recognizer) return undefined;

    // An attempt lives only while the ear listens (the effect below ends it
    // otherwise), so an event that finds one is always answered, never dropped.
    const recognitionSub = recognizer.addRecognitionListener((r) => {
      let attempt = activeRef.current;
      if (attempt === null) return;
      if (attempt.adopted) {
        // The match the tap ended had its answer on the way already. It knows
        // the song's place too, so it goes before the guess.
        attempt.controller.abort();
        attempt = { ...attempt, controller: new AbortController(), resolving: false, adopted: undefined };
        activeRef.current = attempt;
      }
      clearTimeout(attempt.watchdog);

      const anchor = anchorFromRecognition(r);
      const current = stateRef.current.result;
      if (current?.kind === 'timestamped' && current.track.trackId === r.trackId) {
        succeed(attempt, { ...current, anchor }, anchorShiftMs(current.anchor, anchor));
        return;
      }

      resolve(attempt, trackFromRecognition(r), anchor);
    });

    const errorSub = recognizer.addErrorListener(({ code }) => {
      if (code !== 'match_timeout' && code !== 'match_failed' && code !== 'invalid_match') return;
      const attempt = activeRef.current;
      // A guess is not being matched: a late error is the ended match's.
      if (attempt === null || attempt.adopted) return;
      if (code === 'match_timeout' && attempt.listenAgain && !attempt.resolving) {
        attempt.listenAgain = false;
        listen(attempt);
        return;
      }
      fail(attempt, code);
    });

    return () => {
      recognitionSub.remove();
      errorSub.remove();
    };
  }, [fail, listen, recognizer, resolve, succeed]);

  useEffect(() => {
    if (previousStatusRef.current === 'listening' && earStatus !== 'listening') {
      stop({ status: 'failed', reason: 'mic_stopped', atMs: Date.now() });
    }
    previousStatusRef.current = earStatus;
  }, [earStatus, stop]);

  const cancelRef = useRef(cancel);
  cancelRef.current = cancel;
  useEffect(() => () => cancelRef.current(), []);

  return {
    state: recognizer ? state : UNAVAILABLE,
    report,
    manualSyncs,
    recognize,
    adopt,
    cancel,
  };
}
