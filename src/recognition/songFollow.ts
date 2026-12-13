import { SILENCE_REARM_MS, createAutoRecognitionTrigger } from './autoRecognition';

// Following a song change without a touch (design spec §10.1). The follower
// decides WHEN to ask ShazamKit again; it never changes what is on stage. The
// stage keeps the song it has until a new answer is confirmed (a different
// trackId with its lyrics resolved), so a wrong guess here costs one match
// request and nothing visible.
//
// Two kinds of reasons:
//  - sure ones, as before (autoRecognition.ts, unchanged): sound returning
//    after SILENCE_REARM_MS of silence, and the song's clock passing its
//    outro;
//  - guesses, new: a short gap between tracks, a sustained change of the
//    sound (songShift.ts), and sound going on after the outro. Guesses are
//    rate-limited per song: none for FOLLOW_SETTLE_MS after a confirmation,
//    then one per interval, the interval doubling from
//    FOLLOW_BASE_INTERVAL_MS to FOLLOW_MAX_INTERVAL_MS for as long as the
//    same song stays confirmed (at most 5 guesses in a song's first 10
//    minutes, then one per 8 minutes);
//  - the patrol, added after the first device report (2026-12-05): one track
//    following another with no gap, a similar sound and the old song's clock
//    still inside its lyrics gives none of the signs above, so the song on
//    stage stayed until someone pressed the button. While a song is confirmed
//    and sound goes on, the follower asks once FOLLOW_PATROL_MS has passed
//    since the last match of any kind ended. The patrol does not back off
//    while its matches are answered (that is the state in which detection
//    must not stop); it backs off, doubling up to FOLLOW_MAX_INTERVAL_MS,
//    only while matches end without an answer (ShazamKit does not know what
//    is playing, so asking often buys nothing).
// All numbers are first values, to be tuned on the device.

/**
 * Shortest silence (as the beat engine reports it, i.e. after its own 500 ms
 * hold) that counts as a gap between tracks. Longer than SILENCE_REARM_MS it
 * is the "sound returned" case instead.
 */
export const FOLLOW_GAP_MIN_MS = 500;
/** No guess this soon after a song is confirmed. */
export const FOLLOW_SETTLE_MS = 20_000;
/** The first interval between guesses for one song; doubles with each guess. */
export const FOLLOW_BASE_INTERVAL_MS = 30_000;
/** The interval between guesses never grows past this. */
export const FOLLOW_MAX_INTERVAL_MS = 480_000;
/** A gap or a shift that could not be acted on within this is forgotten. */
export const FOLLOW_PENDING_MS = 30_000;
/**
 * The patrol: with a song confirmed and sound going on, this long after the
 * last match ended the follower asks again without any sign of a change. It
 * doubles (up to FOLLOW_MAX_INTERVAL_MS) while matches end unanswered.
 */
export const FOLLOW_PATROL_MS = 45_000;

export type FollowCue =
  /** Sound after SILENCE_REARM_MS of silence, or the first sound of all. */
  | 'sound_returned'
  /** The song's clock passed its outro while sound continues. */
  | 'outro'
  /** The first short gap after the last lyric line: acted on at once. */
  | 'tail_gap'
  /** A short gap anywhere else. */
  | 'gap'
  /** The sound changed and stayed changed. */
  | 'shift'
  /** Sound still going on past the outro, the song on stage unchanged. */
  | 'outro_retry'
  /** No sign of a change, but nothing has been asked for a patrol interval. */
  | 'patrol'
  | 'resume';

export interface SongFollowInput {
  nowMs: number;
  silence: boolean;
  /** The recognized song's clock is past its outro (lineScheduler OUTRO_MS). */
  pastOutro: boolean;
  /** The recognized song's clock is past its last line's tail (LAST_LINE_TAIL_MS). */
  afterLyrics: boolean;
  /** How many sustained changes the shift watch has reported for this song. */
  shiftCount: number;
  /** The confirmed song, or null while nothing is recognized. */
  trackId: string | null;
  /**
   * How many matches have been answered so far (a song confirmed, the same
   * one or another). A match that ends without this moving ended unanswered
   * (timeout, failure, cancel).
   */
  answers: number;
  resumed?: boolean;
  recognizing: boolean;
  enabled: boolean;
}

export interface SongFollower {
  /** The reason to ask ShazamKit now, or null. */
  push(input: SongFollowInput): FollowCue | null;
  reset(): void;
}

export function createSongFollower(): SongFollower {
  const sure = createAutoRecognitionTrigger();
  let trackId: string | null = null;
  let previousPastOutro = false;
  let previousAfterLyrics = false;
  let quietSinceMs: number | null = null;
  let seenShiftCount = 0;
  let pending: { cue: 'gap' | 'shift'; atMs: number } | null = null;
  let tailGapUsed = false;
  let intervalMs = FOLLOW_BASE_INTERVAL_MS;
  let nextGuessAtMs = 0;
  // The patrol: when a match was last asked for or ended, how long to wait
  // after it, and what the previous push saw of the matching.
  let lastMatchAtMs = 0;
  let patrolMs = FOLLOW_PATROL_MS;
  let wasRecognizing = false;
  let resumeMatch = false;
  let seenAnswers = 0;

  const startOver = (nowMs: number) => {
    pending = null;
    tailGapUsed = false;
    intervalMs = FOLLOW_BASE_INTERVAL_MS;
    nextGuessAtMs = nowMs + FOLLOW_SETTLE_MS;
    lastMatchAtMs = nowMs;
    patrolMs = FOLLOW_PATROL_MS;
  };

  const guess = (cue: FollowCue, nowMs: number): FollowCue => {
    pending = null;
    lastMatchAtMs = nowMs;
    nextGuessAtMs = nowMs + intervalMs;
    intervalMs = Math.min(intervalMs * 2, FOLLOW_MAX_INTERVAL_MS);
    return cue;
  };

  return {
    push(input) {
      const { nowMs, silence, pastOutro, afterLyrics, shiftCount, recognizing, enabled } = input;

      // A new confirmation: another song, or the same one found again at an
      // earlier place (its clock came back from past the last line).
      if (input.trackId !== trackId || (previousAfterLyrics && !afterLyrics)) {
        trackId = input.trackId;
        startOver(nowMs);
      }
      previousAfterLyrics = afterLyrics;
      const hasResult = trackId !== null;

      const outroEdge = pastOutro && !previousPastOutro;
      previousPastOutro = pastOutro;
      const sureFire = sure.push({ nowMs, silence, pastOutro, hasResult, recognizing, enabled });

      let gapEnded = false;
      if (silence) {
        quietSinceMs ??= nowMs;
      } else if (quietSinceMs !== null) {
        const quietMs = nowMs - quietSinceMs;
        gapEnded = quietMs >= FOLLOW_GAP_MIN_MS && quietMs < SILENCE_REARM_MS;
        quietSinceMs = null;
      }
      const shifted = shiftCount > seenShiftCount;
      seenShiftCount = shiftCount;

      // The patrol counts from the end of the last match, whoever asked for
      // it (a cue, the button). Answered, the next patrol comes at the base
      // interval; unanswered, the interval doubles.
      const matchEnded = wasRecognizing && !recognizing;
      if (recognizing || matchEnded) lastMatchAtMs = nowMs;
      if (matchEnded && resumeMatch) {
        nextGuessAtMs = Math.max(nextGuessAtMs, nowMs + FOLLOW_SETTLE_MS);
        resumeMatch = false;
      }
      if (matchEnded && enabled && hasResult) {
        patrolMs =
          input.answers !== seenAnswers
            ? FOLLOW_PATROL_MS
            : Math.min(patrolMs * 2, FOLLOW_MAX_INTERVAL_MS);
      }
      wasRecognizing = recognizing;
      seenAnswers = input.answers;

      if (input.resumed && enabled && !recognizing) {
        pending = null;
        lastMatchAtMs = nowMs;
        resumeMatch = true;
        return 'resume';
      }
      if (sureFire) {
        pending = null;
        lastMatchAtMs = nowMs;
        nextGuessAtMs = Math.max(nextGuessAtMs, nowMs + FOLLOW_SETTLE_MS);
        return outroEdge ? 'outro' : 'sound_returned';
      }
      // Guesses are about the song on stage; a match under way answers them.
      if (!enabled || !hasResult || recognizing) {
        pending = null;
        return null;
      }

      if (gapEnded) {
        if (afterLyrics && !tailGapUsed) {
          tailGapUsed = true;
          return guess('tail_gap', nowMs);
        }
        pending = { cue: 'gap', atMs: nowMs };
      } else if (shifted) {
        pending = { cue: 'shift', atMs: nowMs };
      }
      if (pending !== null && nowMs - pending.atMs > FOLLOW_PENDING_MS) pending = null;

      if (silence) return null;
      if (nowMs >= nextGuessAtMs) {
        if (pending !== null) return guess(pending.cue, nowMs);
        if (pastOutro) return guess('outro_retry', nowMs);
      }
      // Nothing points at a change, which is also what a change with no gap
      // and a similar sound looks like: ask anyway, at the patrol's pace.
      if (nowMs - lastMatchAtMs >= patrolMs) {
        pending = null;
        lastMatchAtMs = nowMs;
        return 'patrol';
      }
      return null;
    },
    reset() {
      sure.reset();
      trackId = null;
      previousPastOutro = false;
      previousAfterLyrics = false;
      quietSinceMs = null;
      seenShiftCount = 0;
      pending = null;
      tailGapUsed = false;
      intervalMs = FOLLOW_BASE_INTERVAL_MS;
      nextGuessAtMs = 0;
      lastMatchAtMs = 0;
      patrolMs = FOLLOW_PATROL_MS;
      wasRecognizing = false;
      seenAnswers = 0;
      resumeMatch = false;
    },
  };
}
