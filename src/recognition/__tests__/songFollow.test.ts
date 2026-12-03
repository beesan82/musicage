import { SILENCE_REARM_MS } from '../autoRecognition';
import {
  FOLLOW_BASE_INTERVAL_MS,
  FOLLOW_GAP_MIN_MS,
  FOLLOW_MAX_INTERVAL_MS,
  FOLLOW_PENDING_MS,
  FOLLOW_SETTLE_MS,
  createSongFollower,
  type FollowCue,
  type SongFollowInput,
  type SongFollower,
} from '../songFollow';

const STEP_MS = 20;

const at = (nowMs: number, over: Partial<SongFollowInput> = {}): SongFollowInput => ({
  nowMs,
  silence: false,
  pastOutro: false,
  afterLyrics: false,
  shiftCount: 0,
  trackId: 't1',
  recognizing: false,
  enabled: true,
  ...over,
});

type Fired = [number, FollowCue];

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
    // Music going on without a result is not asked about again on a timer.
    expect(run(follower, 40, 600_000, { trackId: null })).toEqual([]);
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
    expect(run(follower, 30_500, 90_000)).toEqual([]);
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
    expect(run(follower, 40_020, 200_000, { shiftCount: 1 })).toEqual([]);
  });

  test('the count starting over (the watch was reset) is not a report', () => {
    const follower = following();
    run(follower, 40, 40_000);
    follower.push(at(40_000, { shiftCount: 2 }));
    expect(run(follower, 40_020, 200_000, { shiftCount: 0 })).toEqual([]);
    expect(follower.push(at(200_000, { shiftCount: 1 }))).toBe('shift');
  });
});

describe('the limits on guesses', () => {
  test('sound going on past the outro is asked about at a doubling interval, up to the ceiling', () => {
    const follower = following();
    const over = { pastOutro: true, afterLyrics: true };
    expect(follower.push(at(40, over))).toBe('outro');

    const fired = run(follower, 60, 1_800_000, over);
    expect(fired.every(([, cue]) => cue === 'outro_retry')).toBe(true);
    const times = fired.map(([ms]) => ms);
    expect(times[0]).toBe(40 + FOLLOW_SETTLE_MS);
    const intervals = times.slice(1).map((ms, i) => ms - times[i]!);
    expect(intervals).toEqual([30_000, 60_000, 120_000, 240_000, 480_000, 480_000]);
    expect(FOLLOW_BASE_INTERVAL_MS).toBe(30_000);
    expect(FOLLOW_MAX_INTERVAL_MS).toBe(480_000);
    // The rate limit as the spec states it: at most 5 guesses in the first 10 minutes.
    expect(times.filter((ms) => ms < 600_000)).toHaveLength(5);
  });

  test('a quiet song full of rests is asked about no more often than the interval allows', () => {
    const follower = following();
    const fired: Fired[] = [];
    // A 1 s rest every 5 s for 10 minutes.
    for (let ms = 40; ms < 600_000; ms += STEP_MS) {
      const cue = follower.push(at(ms, { silence: ms % 5_000 < 1_000 }));
      if (cue !== null) fired.push([ms, cue]);
    }
    expect(fired.length).toBeLessThanOrEqual(5);
    expect(fired.every(([, cue]) => cue === 'gap')).toBe(true);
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
    expect(run(follower, 63_020, 300_000, { shiftCount: 1 })).toEqual([]);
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
