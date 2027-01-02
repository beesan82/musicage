import { nameKey } from '../recognition/lrclibClient';
import type { SongGuess } from './songGuess';

// One stretch without a song (design spec §13): from the sound ShazamKit does
// not know to a song found, a real pause or the mode going off. How often Muse
// is asked in it, the one guess on show and the ones turned down are all here,
// as pure steps from one state to the next.

/** Matches that must have found nothing before the sound is written down… */
export const LISTEN_AFTER_FAILURES = 1;
/** …and before Muse is asked for the first time. */
export const ASK_AFTER_FAILURES = 2;
/** From one question to the next, ms. */
export const ASK_GAP_MS = 45_000;
/** Questions in one episode, the failed ones included. */
export const ASKS_MAX = 5;

export interface GuessEpisode {
  /** Matches that found nothing. */
  failures: number;
  asks: number;
  lastAskMs: number;
  /** The guess on show. */
  candidate: SongGuess | null;
  /** nameKey of the guesses turned down. */
  rejected: readonly string[];
}

export const NEW_EPISODE: GuessEpisode = {
  failures: 0,
  asks: 0,
  lastAskMs: -Infinity,
  candidate: null,
  rejected: [],
};

/** Whether another question may still come, which is when the sound is worth writing down. */
export function wantsTranscript({ failures, asks, candidate }: GuessEpisode): boolean {
  return failures >= LISTEN_AFTER_FAILURES && asks < ASKS_MAX && candidate === null;
}

export function askDue(episode: GuessEpisode, nowMs: number): boolean {
  return (
    wantsTranscript(episode) &&
    episode.failures >= ASK_AFTER_FAILURES &&
    nowMs - episode.lastAskMs >= ASK_GAP_MS
  );
}

export const afterFailure = (episode: GuessEpisode): GuessEpisode => ({
  ...episode,
  failures: episode.failures + 1,
});

export const afterAsk = (episode: GuessEpisode, nowMs: number): GuessEpisode => ({
  ...episode,
  asks: episode.asks + 1,
  lastAskMs: nowMs,
});

/** A guess comes on show, unless the owner has turned the same song down in this episode. */
export function afterAnswer(episode: GuessEpisode, guess: SongGuess | null): GuessEpisode {
  return guess === null || episode.rejected.includes(nameKey(guess)) ? episode : { ...episode, candidate: guess };
}

export function afterRejection(episode: GuessEpisode): GuessEpisode {
  const { candidate, rejected } = episode;
  return candidate === null ? episode : { ...episode, candidate: null, rejected: [...rejected, nameKey(candidate)] };
}
