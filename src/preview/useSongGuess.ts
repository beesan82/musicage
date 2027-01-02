import { useCallback, useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';

import type { EarModule } from '../../modules/expo-musicage-ear/src';
import type { EarStream } from '../audio/earStream';
import type { BeatState } from '../beat/types';
import { SILENCE_REARM_MS } from '../recognition/autoRecognition';
import type { RecognitionPhase } from '../recognition/types';
import { createPatternObserver } from '../visualizer/selectPattern';
import type { AcousticSummary } from '../visualizer/selectPattern';
import { afterAnswer, afterAsk, afterFailure, afterRejection, askDue, NEW_EPISODE, wantsTranscript } from './guessEpisode';
import type { GuessEpisode } from './guessEpisode';
import { buildGuessPrompt, heardEnough, parseGuess } from './songGuess';
import type { SongGuess } from './songGuess';
import type { MuseLink } from './useMuseLink';

/** How long an answer is waited for, ms: shorter than the gap to the next question. */
export const GUESS_TIMEOUT_MS = 30_000;
/** How often the hook looks whether a question is due, ms. */
export const GUESS_TICK_MS = 1_000;

export interface SongGuessInput {
  /** The Muse connection is on, and the app goes on listening by itself for a song it has not found. */
  enabled: boolean;
  phase: RecognitionPhase;
  /** The recognition's message: with the phase back at idle, why the last match came to nothing. */
  message: string | null;
  link: MuseLink;
  /** Whether a staging score is being written: Muse answers one question at a time. */
  scoreAskingRef: RefObject<boolean>;
  recognizer: EarModule | null;
  earStream: EarStream;
  beat: BeatState;
}

export interface SongGuessControl {
  /** The one guess on show; null without one. */
  candidate: SongGuess | null;
  /** A question is out, so no other may be sent. It stays true until the answer, also past the episode. */
  asking: boolean;
  /** Turns the guess down: it does not come back in this episode. */
  reject(): void;
}

/**
 * Guesses at a song ShazamKit does not find (design spec §13). ShazamKit names
 * no near misses, so after a few matches without an answer the words in the
 * sound are written down on the device and Muse is asked what song they may be
 * from. It never puts a song on stage: that takes the owner's tap, or
 * ShazamKit finding it, which ends the episode and the guess with it.
 */
export function useSongGuess(input: SongGuessInput): SongGuessControl {
  const { enabled, phase, message, link, scoreAskingRef, recognizer, earStream, beat } = input;
  const [episode, setEpisode] = useState<GuessEpisode>(NEW_EPISODE);
  const episodeRef = useRef(episode);
  const step = useCallback((next: GuessEpisode) => {
    episodeRef.current = next;
    setEpisode(next);
  }, []);
  const [asking, setAsking] = useState(false);
  const askingRef = useRef(false);
  const beatRef = useRef(beat);
  beatRef.current = beat;

  // A real pause in the sound: what comes after it is most likely another
  // song, as for the follower (songFollow.ts).
  const { silence } = beat;
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    if (!silence) {
      setPaused(false);
      return undefined;
    }
    const timer = setTimeout(() => setPaused(true), SILENCE_REARM_MS);
    return () => clearTimeout(timer);
  }, [silence]);

  const { send } = link;
  const canAsk = send !== null && link.status?.pairing === 'paired' && link.status.hasToken;
  const running = enabled && canAsk && !paused && recognizer !== null;
  const runRef = useRef(0);
  // Before the effects that count and ask: each run starts from nothing.
  useEffect(() => {
    runRef.current += 1;
    step(NEW_EPISODE);
  }, [running, step]);

  const phaseRef = useRef(phase);
  useEffect(() => {
    const before = phaseRef.current;
    phaseRef.current = phase;
    if (running && before === 'listening' && phase === 'idle' && message !== null) {
      step(afterFailure(episodeRef.current));
    }
  }, [message, phase, running, step]);

  const listening = running && wantsTranscript(episode);
  useEffect(() => {
    if (!listening || recognizer === null || send === null) return undefined;
    let transcript = '';
    const subscription = recognizer.addTranscriptListener(({ text }) => {
      transcript = text;
    });
    recognizer.startTranscript().catch(() => undefined);

    let sound: AcousticSummary | null = null;
    let observer = createPatternObserver();
    const unsubscribe = earStream.subscribe((frame) => {
      const { bpm, confidence, energy, silence: quiet } = beatRef.current;
      const { timestampMs, low, mid, high } = frame;
      const verdict = observer.push({ timestampMs, bpm, confidence, energy, low, mid, high, silence: quiet });
      if (verdict.status === 'observing') return;
      if (verdict.status === 'heard') sound = observer.summary();
      observer = createPatternObserver();
    });

    const timer = setInterval(() => {
      const nowMs = performance.now();
      if (askingRef.current || scoreAskingRef.current) return;
      if (!askDue(episodeRef.current, nowMs) || !heardEnough(transcript)) return;
      const run = runRef.current;
      askingRef.current = true;
      setAsking(true);
      step(afterAsk(episodeRef.current, nowMs));
      const answered = (guess: SongGuess | null) => {
        askingRef.current = false;
        setAsking(false);
        if (runRef.current === run) step(afterAnswer(episodeRef.current, guess));
      };
      void send(buildGuessPrompt(transcript, sound), { timeoutMs: GUESS_TIMEOUT_MS }).then(
        (reply) => answered(reply.ok ? parseGuess(reply.text) : null),
        () => answered(null),
      );
    }, GUESS_TICK_MS);

    return () => {
      clearInterval(timer);
      unsubscribe();
      subscription.remove();
      recognizer.stopTranscript().catch(() => undefined);
    };
  }, [earStream, listening, recognizer, scoreAskingRef, send, step]);

  const reject = useCallback(() => step(afterRejection(episodeRef.current)), [step]);

  return { candidate: running ? episode.candidate : null, asking, reject };
}
