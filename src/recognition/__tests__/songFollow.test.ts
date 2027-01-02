import { earLevelFromDb } from '../../audio/earLevel';
import { SILENCE_REARM_MS } from '../autoRecognition';
import {
  FOLLOW_BASE_INTERVAL_MS,
  FOLLOW_GAP_MIN_MS,
  FOLLOW_MAX_INTERVAL_MS,
  FOLLOW_PATROL_MS,
  FOLLOW_PENDING_MS,
  FOLLOW_SETTLE_MS,
  SEARCH_BASE_MS,
  SEARCH_COOLDOWN_MS,
  SEARCH_MAX_MS,
  createSongFollower,
  type FollowCue,
  type SongFollowInput,
  type SongFollower,
} from '../songFollow';

const STEP_MS = 20;

const at = (nowMs: number, over: Partial<SongFollowInput> = {}): SongFollowInput => ({
  nowMs,
  silence: false,
  energy: 0.6,
  pastOutro: false,
  afterLyrics: false,
  shiftCount: 0,
  trackId: 't1',
  answers: 0,
  recognizing: false,
  enabled: true,
  ...over,
});

type Fired = [number, FollowCue];

/**
 * The cues that came from a sign of a change. These runs never answer a cue
 * (no match is simulated), so the patrol keeps asking at its base interval
 * beside them; it has its own tests below.
 */
const signs = (fired: Fired[]): Fired[] => fired.filter(([, cue]) => cue !== 'patrol');

/** Pushes every STEP_MS in [fromMs, toMs); the cues it fired, with their times. */
const run = (
  follower: SongFollower,
  fromMs: number,
  toMs: number,
  over: Partial<SongFollowInput> = {},
): Fired[] => {
  const fired: Fired[] = [];
  for (let ms = fromMs; ms < toMs; ms += STEP_MS) {
    const cue = follower.push(at(ms, over));
    if (cue !== null) fired.push([ms, cue]);
  }
  return fired;
};

/**
 * A follower whose first sound has been answered: the launch fired, and the
 * song `t1` was confirmed at 20 ms (so guesses are allowed from
 * 20 + FOLLOW_SETTLE_MS).
 */
const following = (): SongFollower => {
  const follower = createSongFollower();
  expect(follower.push(at(0, { trackId: null }))).toBe('sound_returned');
  expect(follower.push(at(STEP_MS))).toBeNull();
  return follower;
};
const SETTLED_MS = STEP_MS + FOLLOW_SETTLE_MS;

/** A silence of `quietMs` starting at `fromMs`, then the first sound; what that sound fired. */
const gap = (
  follower: SongFollower,
  fromMs: number,
  quietMs: number,
  over: Partial<SongFollowInput> = {},
): FollowCue | null => {
  expect(run(follower, fromMs, fromMs + quietMs, { ...over, silence: true })).toEqual([]);
  return follower.push(at(fromMs + quietMs, over));
};

describe('the sure reasons (as before)', () => {
  test('the first sound fires when nothing is recognized yet', () => {
    const follower = createSongFollower();
    expect(follower.push(at(0, { silence: true, trackId: null }))).toBeNull();
    expect(follower.push(at(20, { trackId: null }))).toBe('sound_returned');
  });

  test('sound returning after 4 s of silence fires, also with a song on stage', () => {
    const follower = following();
    expect(gap(follower, 40, SILENCE_REARM_MS + 100)).toBe('sound_returned');
  });

  test('the outro edge fires once while sound continues', () => {
    const follower = following();
    expect(follower.push(at(40, { pastOutro: true, afterLyrics: true }))).toBe('outro');
    expect(follower.push(at(60, { pastOutro: true, afterLyrics: true }))).toBeNull();
  });

  test('never fires when disabled or while a match is under way', () => {
    const disabled = createSongFollower();
    expect(run(disabled, 0, 5_000, { trackId: null, enabled: false })).toEqual([]);

    const busy = following();
    expect(
      run(busy, 40, 120_000, { recognizing: true, pastOutro: true, afterLyrics: true, shiftCount: 3 }),
    ).toEqual([]);
  });
});

describe('a short gap between tracks', () => {
  test('a gap in the middle of a song is a guess: it fires when sound returns', () => {
    const follower = following();
    expect(run(follower, 40, 30_000)).toEqual([]);
    expect(gap(follower, 30_000, 1_000)).toBe('gap');
  });

  test('a rest shorter than the minimum is not a gap', () => {
    const follower = following();
    run(follower, 40, 30_000);
    expect(gap(follower, 30_000, FOLLOW_GAP_MIN_MS - STEP_MS)).toBeNull();
    expect(signs(run(follower, 30_500, 90_000))).toEqual([]);
  });

  test('without a song on stage, sound after any silence is the sure case, as before', () => {
    const follower = createSongFollower();
    follower.push(at(0, { trackId: null }));
    run(follower, 20, 30_000, { trackId: null });
    expect(gap(follower, 30_000, 1_000, { trackId: null })).toBe('sound_returned');
  });

  test('a gap just after a confirmation waits for the settle time', () => {
    const follower = following();
    run(follower, 40, 5_000);
    expect(gap(follower, 5_000, 1_000)).toBeNull();
    expect(run(follower, 6_020, 40_000)).toEqual([[SETTLED_MS, 'gap']]);
  });

  test('the first gap after the last lyric line fires at once, even inside the interval', () => {
    const follower = following();
    run(follower, 40, 25_000);
    expect(gap(follower, 25_000, 1_000)).toBe('gap');
    // 2 s later the lyrics are over and there is another gap: no waiting.
    run(follower, 26_020, 27_000, { afterLyrics: true });
    expect(gap(follower, 27_000, 800, { afterLyrics: true })).toBe('tail_gap');
    // Only the first one is privileged: the next waits like any guess.
    run(follower, 27_820, 29_000, { afterLyrics: true });
    expect(gap(follower, 29_000, 800, { afterLyrics: true })).toBeNull();
  });
});

describe('a sustained change of the sound', () => {
  test('a new report from the shift watch is a guess', () => {
    const follower = following();
    expect(run(follower, 40, 40_000)).toEqual([]);
    expect(follower.push(at(40_000, { shiftCount: 1 }))).toBe('shift');
    // The same count again is not a new report.
    expect(signs(run(follower, 40_020, 200_000, { shiftCount: 1 }))).toEqual([]);
  });

  test('the count starting over (the watch was reset) is not a report', () => {
    const follower = following();
    run(follower, 40, 40_000);
    follower.push(at(40_000, { shiftCount: 2 }));
    expect(signs(run(follower, 40_020, 200_000, { shiftCount: 0 }))).toEqual([]);
    expect(follower.push(at(200_000, { shiftCount: 1 }))).toBe('shift');
  });
});

describe('the limits on guesses', () => {
  test('sound going on past the outro is asked about at a doubling interval, up to the ceiling', () => {
    const follower = following();
    const over = { pastOutro: true, afterLyrics: true };
    expect(follower.push(at(40, over))).toBe('outro');

    const fired = signs(run(follower, 60, 1_800_000, over));
    expect(fired.every(([, cue]) => cue === 'outro_retry')).toBe(true);
    const times = fired.map(([ms]) => ms);
    expect(times[0]).toBe(40 + FOLLOW_SETTLE_MS);
    const intervals = times.slice(1).map((ms, i) => ms - times[i]!);
    expect(intervals.slice(0, 3)).toEqual([30_000, 60_000, 120_000]);
    expect(intervals.length).toBeGreaterThan(5);
    expect(new Set(intervals.slice(3))).toEqual(new Set([180_000]));
    expect(FOLLOW_BASE_INTERVAL_MS).toBe(30_000);
    expect(FOLLOW_MAX_INTERVAL_MS).toBe(180_000);
    // The rate limit as the spec states it: at most 6 guesses in the first 10 minutes.
    expect(times.filter((ms) => ms < 600_000)).toHaveLength(6);
  });

  test('a quiet song full of rests is asked about no more often than the interval allows', () => {
    const follower = following();
    const fired: Fired[] = [];
    // A 1 s rest every 5 s for 10 minutes.
    for (let ms = 40; ms < 600_000; ms += STEP_MS) {
      const cue = follower.push(at(ms, { silence: ms % 5_000 < 1_000 }));
      if (cue !== null) fired.push([ms, cue]);
    }
    const gaps = signs(fired);
    expect(gaps.length).toBeLessThanOrEqual(6);
    expect(gaps.every(([, cue]) => cue === 'gap')).toBe(true);
    // With the patrol beside them, still never more than one cue per patrol
    // interval plus those 6.
    expect(fired.length).toBeLessThanOrEqual(6 +Math.ceil(600_000 / FOLLOW_PATROL_MS));
  });

  test('a guess that has to wait is acted on when the interval opens', () => {
    const follower = following();
    run(follower, 40, 30_000);
    expect(gap(follower, 30_000, 1_000)).toBe('gap'); // at 31_000; next guess from 61_000
    run(follower, 31_020, 40_000);
    expect(gap(follower, 40_000, 1_000)).toBeNull();
    expect(run(follower, 41_020, 70_000)).toEqual([[61_000, 'gap']]);
  });

  test('a guess that waited longer than the pending time is forgotten', () => {
    const follower = following();
    run(follower, 40, 30_000);
    gap(follower, 30_000, 1_000); // fired at 31_000
    run(follower, 31_020, 61_000);
    follower.push(at(61_000, { shiftCount: 1 })); // fired: next guess from 121_000
    run(follower, 61_020, 62_000, { shiftCount: 1 });
    expect(gap(follower, 62_000, 1_000, { shiftCount: 1 })).toBeNull();
    expect(63_000 + FOLLOW_PENDING_MS).toBeLessThan(121_000);
    expect(signs(run(follower, 63_020, 300_000, { shiftCount: 1 }))).toEqual([]);
  });

  test('no guess is made during silence', () => {
    const follower = following();
    run(follower, 40, 30_000);
    gap(follower, 30_000, 1_000); // fired at 31_000; next guess from 61_000
    run(follower, 31_020, 50_000);
    // A shift is reported while the interval is closed, and the room is
    // silent when it opens: the guess waits for sound.
    expect(follower.push(at(50_000, { shiftCount: 1 }))).toBeNull();
    run(follower, 50_020, 60_000, { shiftCount: 1 });
    expect(run(follower, 60_000, 63_000, { shiftCount: 1, silence: true })).toEqual([]);
    expect(follower.push(at(63_000, { shiftCount: 1 }))).toBe('gap');
  });

  test('a new song starts the limits over', () => {
    const follower = following();
    const over = { pastOutro: true, afterLyrics: true };
    follower.push(at(40, over));
    run(follower, 60, 300_000, over); // several retries: the interval has grown

    // t2 is confirmed at 300_000.
    expect(run(follower, 300_000, 300_000 + FOLLOW_SETTLE_MS, { trackId: 't2' })).toEqual([]);
    const from = 300_000 + FOLLOW_SETTLE_MS;
    expect(follower.push(at(from, { trackId: 't2', shiftCount: 1 }))).toBe('shift');
    run(follower, from + STEP_MS, from + 10_000, { trackId: 't2', shiftCount: 1 });
    expect(gap(follower, from + 10_000, 1_000, { trackId: 't2', shiftCount: 1 })).toBeNull();
    expect(
      run(follower, from + 11_020, from + 60_000, { trackId: 't2', shiftCount: 1 }),
    ).toEqual([[from + FOLLOW_BASE_INTERVAL_MS, 'gap']]);
  });

  test('the same song found again at an earlier place starts the limits over too', () => {
    const follower = following();
    const over = { pastOutro: true, afterLyrics: true };
    follower.push(at(40, over));
    run(follower, 60, 300_000, over);

    // Re-anchored at its beginning: the clock is no longer past the lyrics.
    expect(run(follower, 300_000, 300_000 + FOLLOW_SETTLE_MS)).toEqual([]);
    expect(follower.push(at(300_000 + FOLLOW_SETTLE_MS, { shiftCount: 1 }))).toBe('shift');
  });

  test('reset forgets everything', () => {
    const follower = following();
    run(follower, 40, 30_000);
    follower.reset();
    expect(follower.push(at(30_000, { silence: true, trackId: null }))).toBeNull();
    expect(follower.push(at(30_020, { trackId: null }))).toBe('sound_returned');
  });
});

describe('the patrol: a song change that gives no sign (continuous playback)', () => {
  type Outcome =
    /** The same song is found again (re-anchored). */
    | 'same'
    /** The match ends without an answer (timeout, failure). */
    | 'none'
    /** Another song is confirmed: its trackId. */
    | { trackId: string };

  /**
   * Unbroken sound from `fromMs` to `toMs` after `following()`: no gap, no
   * shift, the clock inside the lyrics. Every cue starts a match that takes
   * `matchMs` and ends as `outcome` says, as the app's recognition would
   * report it (recognizing, then the answer count and the trackId).
   */
  const play = (
    follower: SongFollower,
    fromMs: number,
    toMs: number,
    matchMs: number,
    outcome: (askedAtMs: number) => Outcome,
  ): { fired: Fired[]; trackId: string } => {
    const fired: Fired[] = [];
    let trackId = 't1';
    let answers = 0;
    let match: { endsAtMs: number; outcome: Outcome } | null = null;
    for (let ms = fromMs; ms < toMs; ms += STEP_MS) {
      if (match !== null && ms >= match.endsAtMs) {
        if (match.outcome !== 'none') answers += 1;
        if (typeof match.outcome === 'object') trackId = match.outcome.trackId;
        match = null;
      }
      const cue = follower.push(at(ms, { trackId, answers, recognizing: match !== null }));
      if (cue !== null) {
        fired.push([ms, cue]);
        match = { endsAtMs: ms + matchMs, outcome: outcome(ms) };
      }
    }
    return { fired, trackId };
  };

  const MATCH_MS = 4_000;

  test('another track starting with no gap and the same sound is found within one patrol interval', () => {
    const follower = following();
    // The made-up track t2 replaces t1 at 100 s, in the middle of t1's lyrics.
    const CHANGE_MS = 100_000;
    const { fired, trackId } = play(follower, 40, 200_000, MATCH_MS, (askedAtMs) =>
      askedAtMs >= CHANGE_MS ? { trackId: 't2' } : 'same',
    );

    expect(fired.length).toBeGreaterThan(0);
    expect(fired.every(([, cue]) => cue === 'patrol')).toBe(true);
    expect(trackId).toBe('t2');
    const found = fired.find(([ms]) => ms >= CHANGE_MS)!;
    // Asked no later than one patrol interval (plus a match that was just
    // ending) after the change.
    expect(found[0] - CHANGE_MS).toBeLessThanOrEqual(FOLLOW_PATROL_MS + MATCH_MS);
  });

  test('the first patrol comes one interval after the confirmation, not before', () => {
    const follower = following();
    const { fired } = play(follower, 40, 60_000, MATCH_MS, () => 'same');
    expect(fired).toEqual([[STEP_MS + FOLLOW_PATROL_MS, 'patrol']]);
  });

  test('while the same song keeps being found, it asks once per interval, counted from the end of the last match', () => {
    const follower = following();
    const { fired, trackId } = play(follower, 40, 600_000, MATCH_MS, () => 'same');

    expect(trackId).toBe('t1');
    const times = fired.map(([ms]) => ms);
    const intervals = times.slice(1).map((ms, i) => ms - times[i]!);
    expect(intervals.length).toBeGreaterThan(0);
    // It does not back off (detection must not stop while a song plays)...
    expect(new Set(intervals)).toEqual(new Set([MATCH_MS + FOLLOW_PATROL_MS]));
    // ...and it does not ask more often than the interval.
    expect(times.length).toBeLessThanOrEqual(Math.ceil(600_000 / FOLLOW_PATROL_MS));
  });

  test('matches that end without an answer double the wait, up to the ceiling', () => {
    const follower = following();
    const TIMEOUT_MS = 20_000;
    const { fired } = play(follower, 40, 1_800_000, TIMEOUT_MS, () => 'none');

    const times = fired.map(([ms]) => ms);
    const waits = times.slice(1).map((ms, i) => ms - (times[i]! + TIMEOUT_MS));
    expect(waits[0]).toBe(FOLLOW_PATROL_MS * 2);
    expect(waits.length).toBeGreaterThan(5);
    expect(new Set(waits.slice(1))).toEqual(new Set([FOLLOW_MAX_INTERVAL_MS]));
  });

  test('an answer brings the wait back to the base interval', () => {
    const follower = following();
    const TIMEOUT_MS = 20_000;
    let asked = 0;
    const { fired } = play(follower, 40, 230_000, TIMEOUT_MS, () =>
      asked++ === 0 ? 'none' : 'same',
    );

    const times = fired.map(([ms]) => ms);
    const waits = times.slice(1).map((ms, i) => ms - (times[i]! + TIMEOUT_MS));
    expect(waits).toEqual([FOLLOW_PATROL_MS * 2, FOLLOW_PATROL_MS]);
  });

  test('a match asked for by hand pushes the patrol back', () => {
    const follower = following();
    expect(run(follower, 40, 30_000)).toEqual([]);
    // The button: 4 s of matching, the same song found again at 34 s.
    expect(run(follower, 30_000, 34_000, { recognizing: true })).toEqual([]);
    expect(run(follower, 34_000, 34_000 + FOLLOW_PATROL_MS, { answers: 1 })).toEqual([]);
    expect(follower.push(at(34_000 + FOLLOW_PATROL_MS, { answers: 1 }))).toBe('patrol');
  });

  test('it does not ask during silence or when disabled', () => {
    const quiet = following();
    expect(run(quiet, 40, 45_000)).toEqual([]);
    expect(run(quiet, 45_000, 48_000, { silence: true })).toEqual([]);

    const disabled = following();
    expect(run(disabled, 40, 300_000, { enabled: false })).toEqual([]);
  });

  test('a sign of a change is still acted on between patrols', () => {
    const follower = following();
    const { fired } = play(follower, 40, 60_000, MATCH_MS, () => 'same');
    expect(fired).toHaveLength(1); // the patrol at 45_020, answered at 49_020
    // 11 s after that answer the shift watch reports: no waiting for the patrol.
    expect(run(follower, 60_000, 60_020, { answers: 1 })).toEqual([]);
    expect(follower.push(at(60_020, { answers: 1, shiftCount: 1 }))).toBe('shift');
  });
});

describe('the search: no song found yet (2027-01-02)', () => {
  const TIMEOUT_MS = 20_000;

  /**
   * Plays from `fromMs` to `toMs` with no song: every cue starts a match that
   * takes `matchMs` and finds nothing. `room` is the sound at each moment.
   */
  const listen = (
    follower: SongFollower,
    fromMs: number,
    toMs: number,
    room: (ms: number) => Partial<SongFollowInput> = () => ({}),
    matchMs = TIMEOUT_MS,
  ): Fired[] => {
    const fired: Fired[] = [];
    let endsAtMs = -Infinity;
    for (let ms = fromMs; ms < toMs; ms += STEP_MS) {
      const cue = follower.push(at(ms, { trackId: null, recognizing: ms < endsAtMs, ...room(ms) }));
      if (cue !== null) {
        fired.push([ms, cue]);
        endsAtMs = ms + matchMs;
      }
    }
    return fired;
  };
  const waitsOf = (fired: Fired[], matchMs = TIMEOUT_MS) =>
    fired.slice(1).map(([ms], i) => ms - (fired[i]![0] + matchMs));

  test('with sound going on it never stops asking: the wait after a match doubles up to the ceiling', () => {
    const HOUR_MS = 3_600_000;
    const fired = listen(createSongFollower(), 0, HOUR_MS);

    expect(fired[0]).toEqual([0, 'sound_returned']);
    expect(fired.slice(1).every(([, cue]) => cue === 'search')).toBe(true);
    const waits = waitsOf(fired);
    expect(waits.slice(0, 4)).toEqual([10_000, 20_000, 40_000, 80_000]);
    expect(new Set(waits.slice(4))).toEqual(new Set([SEARCH_MAX_MS]));
    expect(SEARCH_BASE_MS).toBe(10_000);
    expect(SEARCH_MAX_MS).toBe(120_000);
    // Still asking at the end of the hour.
    expect(HOUR_MS - fired[fired.length - 1]![0]).toBeLessThanOrEqual(SEARCH_MAX_MS + TIMEOUT_MS);
  });

  test('matches that fail at once (no network) back off the same way', () => {
    const waits = waitsOf(listen(createSongFollower(), 0, 600_000, undefined, 0), 0);
    expect(waits.slice(0, 5)).toEqual([10_000, 20_000, 40_000, 80_000, 120_000]);
  });

  // After the asks at 0, 30, 70, 130 and 230 s the match ends at 250 s and the
  // wait is at its ceiling: the next ask on the timer would be at 370 s.
  const LONG_WAIT_FROM_MS = 250_000;
  const TIMER_MS = LONG_WAIT_FROM_MS + SEARCH_MAX_MS;

  test('sound after a pause does not wait for the timer', () => {
    const fired = listen(createSongFollower(), 0, TIMER_MS, (ms) => ({
      silence: ms >= 290_000 && ms < 291_000,
    }));
    expect(fired[fired.length - 1]).toEqual([291_000, 'sound_returned']);
  });

  test('the level stepping up over the noise of the room does not wait for it either', () => {
    const fired = listen(createSongFollower(), 0, 300_000, (ms) => ({
      energy: earLevelFromDb(ms < 290_000 ? -66 : -50),
    }));
    const [ms, cue] = fired[fired.length - 1]!;
    expect(cue).toBe('sound_rose');
    // Once the rise has held for its second.
    expect(Math.abs(ms - 291_000)).toBeLessThanOrEqual(100);
  });

  test('new sound right after a match waits for the cooldown', () => {
    const fired = listen(createSongFollower(), 0, TIMER_MS, (ms) => ({
      silence: ms >= LONG_WAIT_FROM_MS + 1_000 && ms < LONG_WAIT_FROM_MS + 2_000,
    }));
    expect(fired[fired.length - 1]).toEqual([LONG_WAIT_FROM_MS + SEARCH_MAX_MS / 4, 'sound_returned']);
  });

  test('a restless room cannot keep it listening back to back', () => {
    // A 1 s pause every 5 s, for an hour.
    const fired = listen(createSongFollower(), 0, 3_600_000, (ms) => ({ silence: ms % 5_000 < 1_000 }));
    expect(Math.min(...waitsOf(fired))).toBeGreaterThanOrEqual(SEARCH_COOLDOWN_MS);
    expect(fired.length).toBeLessThanOrEqual(80);
  });

  test('sound that began late in a match is asked about again; sound that began early is not', () => {
    const lastCue = (pauseAtMs: number) => {
      // The match asked for at 230 s runs to 250 s.
      const fired = listen(createSongFollower(), 0, TIMER_MS, (ms) => ({
        silence: ms >= pauseAtMs && ms < pauseAtMs + 1_000,
      }));
      return fired[fired.length - 1]!;
    };
    expect(lastCue(245_000)).toEqual([LONG_WAIT_FROM_MS + SEARCH_MAX_MS / 4, 'sound_returned']);
    expect(lastCue(232_000)[0]).toBe(230_000);
  });

  test('a real pause starts the waits over', () => {
    const fired = listen(createSongFollower(), 0, 400_000, (ms) => ({
      silence: ms >= 290_000 && ms < 290_000 + SILENCE_REARM_MS,
    }));
    const from = fired.findIndex(([ms]) => ms >= 290_000);
    expect(fired[from]).toEqual([294_000, 'sound_returned']);
    expect(waitsOf(fired.slice(from)).slice(0, 2)).toEqual([10_000, 20_000]);
  });

  test('an answer brings the waits back to the start', () => {
    const follower = createSongFollower();
    listen(follower, 0, LONG_WAIT_FROM_MS);
    run(follower, LONG_WAIT_FROM_MS, 260_000, { answers: 1 }); // t1 is found
    const fired = listen(follower, 260_000, 400_000, () => ({ answers: 1 }));
    expect(fired[0]).toEqual([260_000 + SEARCH_BASE_MS, 'search']);
    expect(waitsOf(fired).slice(0, 2)).toEqual([10_000, 20_000]);
  });

  test('silence, a switched-off setting or a stopped mic asks nothing, and switching it on asks at once', () => {
    const quiet = createSongFollower();
    expect(run(quiet, 0, 600_000, { trackId: null, silence: true })).toEqual([]);

    const off = createSongFollower();
    expect(run(off, 0, 600_000, { trackId: null, enabled: false })).toEqual([]);
    expect(off.push(at(600_000, { trackId: null }))).toBe('search');

    const stopped = createSongFollower();
    listen(stopped, 0, LONG_WAIT_FROM_MS);
    expect(run(stopped, LONG_WAIT_FROM_MS, 900_000, { trackId: null, enabled: false })).toEqual([]);
  });

  test('a match asked for by hand pushes the next one back', () => {
    const follower = createSongFollower();
    expect(follower.push(at(0, { trackId: null }))).toBe('sound_returned');
    expect(run(follower, 20, 25_000, { trackId: null, recognizing: true })).toEqual([]);
    expect(run(follower, 25_000, 25_000 + SEARCH_BASE_MS, { trackId: null })).toEqual([]);
    expect(follower.push(at(25_000 + SEARCH_BASE_MS, { trackId: null }))).toBe('search');
  });
});

test('resume checks defer guesses and restart patrol from the end of matching', () => {
  const follower = createSongFollower();
  follower.push(at(0));
  expect(follower.push(at(60000, { resumed: true }))).toBe('resume');
  follower.push(at(60001, { recognizing: true }));
  expect(follower.push(at(70000, { answers: 1 }))).toBeNull();
  expect(follower.push(at(70001, { answers: 1, shiftCount: 1 }))).toBeNull();
  expect(follower.push(at(70000 + FOLLOW_PATROL_MS - 1, { answers: 1, shiftCount: 1 }))).toBeNull();
  expect(follower.push(at(70000 + FOLLOW_PATROL_MS, { answers: 1, shiftCount: 1 }))).toBe('patrol');
});
