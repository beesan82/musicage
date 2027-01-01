import type { DecisionFailure } from './decisionsClient';

// When the preview mode asks (design spec §11): once the song has been heard,
// then at section changes, or after ASK_MAX_GAP_MS without one. Never on a
// beat or a frame. The bridge's free quota (10,000 a day, 60 a minute) is
// shared with other uses: six questions a song is about 90 an hour for
// four-minute songs, some 2,200 if music plays all day.

/** Questions per song, the failed ones included. */
export const ASKS_PER_SONG_MAX = 6;
/** The least time between two questions of one song, ms. */
export const ASK_MIN_GAP_MS = 30_000;
/** Without a section change (or without sections), the next question comes after this, ms. */
export const ASK_MAX_GAP_MS = 60_000;
/** The pause after a first failure, ms; it doubles with each one in a row. */
export const BACKOFF_BASE_MS = 30_000;
export const BACKOFF_MAX_MS = 300_000;
/** The bridge counts its limit by the minute. */
export const RATE_LIMITED_PAUSE_MS = 60_000;

export interface AskLog {
  asks: number;
  lastAskMs: number;
  /** The section at the last question; null when the song has none. */
  section: number | null;
}

export const NO_ASKS: AskLog = { asks: 0, lastAskMs: 0, section: null };

/** Carried over from song to song: a bridge that is down is down for the next one too. */
export interface Backoff {
  failures: number;
  notBeforeMs: number;
}

export const NO_BACKOFF: Backoff = { failures: 0, notBeforeMs: 0 };

export function askDue(log: AskLog, backoff: Backoff, section: number | null, nowMs: number): boolean {
  if (log.asks >= ASKS_PER_SONG_MAX || nowMs < backoff.notBeforeMs) return false;
  if (log.asks === 0) return true;
  const since = nowMs - log.lastAskMs;
  return since >= ASK_MAX_GAP_MS || (since >= ASK_MIN_GAP_MS && section !== log.section);
}

/**
 * The pause after a failure. A refused token is not tried again until the
 * owner changes it or turns the mode off and on; a bridge without its key gets
 * the longest pause at once.
 */
export function backoffAfter(previous: Backoff, reason: DecisionFailure, nowMs: number): Backoff {
  const failures = previous.failures + 1;
  const doubled = Math.min(BACKOFF_MAX_MS, BACKOFF_BASE_MS * 2 ** (failures - 1));
  switch (reason) {
    case 'unauthorized':
      return { failures, notBeforeMs: Infinity };
    case 'key_not_set':
      return { failures, notBeforeMs: nowMs + BACKOFF_MAX_MS };
    case 'rate_limited':
      return { failures, notBeforeMs: nowMs + Math.max(doubled, RATE_LIMITED_PAUSE_MS) };
    default:
      return { failures, notBeforeMs: nowMs + doubled };
  }
}
