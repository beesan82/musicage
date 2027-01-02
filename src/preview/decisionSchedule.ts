import type { DecisionFailure } from './decisionsClient';

// When the preview mode asks (design spec §11). Two kinds of question share one
// call and one limit: the song's background (once the song has been heard, then
// at section changes, or after ASK_MAX_GAP_MS without one) and the judgement of
// the moment (every MOMENT_GAP_MS or more, sooner at a section change). Never on
// a beat or a frame. The bridge's free quota (10,000 a day, 60 a minute) is
// shared with other uses: 18 calls a song is 270 an hour for four-minute songs,
// 6,480 if music plays all day, and at most ten in any one minute.

/** Calls per song, whatever they ask, the failed ones included. */
export const CALLS_PER_SONG_MAX = 18;
/** Those of them that ask about the background. */
export const ASKS_PER_SONG_MAX = 6;
/** The least time between two background questions of one song, ms. */
export const ASK_MIN_GAP_MS = 30_000;
/** Without a section change (or without sections), the next one comes after this, ms. */
export const ASK_MAX_GAP_MS = 60_000;
/** The least time between two judgements of the moment, ms; the calls left are spread over the song's rest. */
export const MOMENT_GAP_MS = 12_000;
/** The same at a section change, ms. */
export const MOMENT_SECTION_GAP_MS = 6_000;
/** The same where the song's end is not known (no synced lyrics), ms. */
export const MOMENT_BLIND_GAP_MS = 20_000;
/** A judgement older than this is not of the moment any more, ms: the device's own strength is back. */
export const MOMENT_HOLD_MS = 60_000;
/** The pause after a first failure, ms; it doubles with each one in a row. */
export const BACKOFF_BASE_MS = 30_000;
export const BACKOFF_MAX_MS = 300_000;
/** The bridge counts its limit by the minute. */
export const RATE_LIMITED_PAUSE_MS = 60_000;

/** The background questions asked for a song. */
export interface AskLog {
  asks: number;
  lastAskMs: number;
  /** The section at the last question; null when the song has none. */
  section: number | null;
}

export const NO_ASKS: AskLog = { asks: 0, lastAskMs: 0, section: null };

/** All calls made for a song; `background` is the part of them that asked about it. */
export interface CallLog {
  calls: number;
  lastCallMs: number;
  section: number | null;
  background: AskLog;
}

export const NO_CALLS: CallLog = { calls: 0, lastCallMs: 0, section: null, background: NO_ASKS };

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

export interface CallNeeds {
  /** Decisions chooses the background (a Muse score does not). */
  background: boolean;
  /** The moment is asked about. */
  moment: boolean;
  section: number | null;
  /** How long the song's lyrics go on, ms; null when not known. */
  leftMs: number | null;
}

/**
 * The call due now, if any. One that asks about the background always takes the
 * moment along. A call for the moment alone never uses up what the background
 * may still need, and waits longer the fewer calls are left for the song's rest.
 */
export function callDue(
  log: CallLog,
  backoff: Backoff,
  { background, moment, section, leftMs }: CallNeeds,
  nowMs: number,
): { background: boolean } | null {
  if (log.calls >= CALLS_PER_SONG_MAX || nowMs < backoff.notBeforeMs) return null;
  if (background && askDue(log.background, backoff, section, nowMs)) return { background: true };
  const kept = background ? ASKS_PER_SONG_MAX - log.background.asks : 0;
  const spare = CALLS_PER_SONG_MAX - log.calls - kept;
  if (!moment || spare <= 0) return null;
  if (log.calls === 0) return { background: false };
  const since = nowMs - log.lastCallMs;
  const gap = leftMs === null ? MOMENT_BLIND_GAP_MS : Math.max(MOMENT_GAP_MS, leftMs / spare);
  const due = since >= gap || (since >= MOMENT_SECTION_GAP_MS && section !== log.section);
  return due ? { background: false } : null;
}

/** The log with a call at `nowMs`. */
export function logCall(log: CallLog, { background }: { background: boolean }, section: number | null, nowMs: number): CallLog {
  return {
    calls: log.calls + 1,
    lastCallMs: nowMs,
    section,
    background: background ? { asks: log.background.asks + 1, lastAskMs: nowMs, section } : log.background,
  };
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
