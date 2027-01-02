import {
  ASK_MAX_GAP_MS,
  ASK_MIN_GAP_MS,
  askDue,
  ASKS_PER_SONG_MAX,
  BACKOFF_BASE_MS,
  BACKOFF_MAX_MS,
  backoffAfter,
  callDue,
  CALLS_PER_SONG_MAX,
  logCall,
  MOMENT_BLIND_GAP_MS,
  MOMENT_GAP_MS,
  MOMENT_SECTION_GAP_MS,
  NO_ASKS,
  NO_BACKOFF,
  NO_CALLS,
  RATE_LIMITED_PAUSE_MS,
} from '../decisionSchedule';
import type { CallLog, CallNeeds } from '../decisionSchedule';

describe('when a question is due', () => {
  const log = { asks: 1, lastAskMs: 100_000, section: 0 };

  test('the first at once', () => {
    expect(askDue(NO_ASKS, NO_BACKOFF, null, 5)).toBe(true);
  });

  test('then at a section change, but not too soon after the last', () => {
    expect(askDue(log, NO_BACKOFF, 1, 100_000 + ASK_MIN_GAP_MS - 1)).toBe(false);
    expect(askDue(log, NO_BACKOFF, 1, 100_000 + ASK_MIN_GAP_MS)).toBe(true);
    expect(askDue(log, NO_BACKOFF, 0, 100_000 + ASK_MIN_GAP_MS)).toBe(false);
  });

  test('without a section change, after the long gap', () => {
    expect(askDue(log, NO_BACKOFF, 0, 100_000 + ASK_MAX_GAP_MS - 1)).toBe(false);
    expect(askDue(log, NO_BACKOFF, 0, 100_000 + ASK_MAX_GAP_MS)).toBe(true);
  });

  test('never past the song’s limit, nor during a pause', () => {
    expect(askDue({ ...log, asks: ASKS_PER_SONG_MAX }, NO_BACKOFF, 9, 1e9)).toBe(false);
    expect(askDue(NO_ASKS, { failures: 1, notBeforeMs: 10 }, null, 9)).toBe(false);
    expect(askDue(NO_ASKS, { failures: 1, notBeforeMs: 10 }, null, 10)).toBe(true);
  });
});

describe('when a call is due', () => {
  const needs: CallNeeds = { background: true, moment: true, section: 0, leftMs: 60_000 };
  const log: CallLog = {
    calls: 1,
    lastCallMs: 100_000,
    section: 0,
    background: { asks: 1, lastAskMs: 100_000, section: 0 },
  };
  const after = (ms: number, over: Partial<CallNeeds> = {}, from = log) =>
    callDue(from, NO_BACKOFF, { ...needs, ...over }, 100_000 + ms);

  test('the numbers the free quota was reckoned with', () => {
    expect([CALLS_PER_SONG_MAX, ASKS_PER_SONG_MAX]).toEqual([18, 6]);
    expect([MOMENT_GAP_MS, MOMENT_SECTION_GAP_MS, MOMENT_BLIND_GAP_MS]).toEqual([12_000, 6_000, 20_000]);
    // Four-minute songs all day, against the 10,000 shared with other uses.
    expect(CALLS_PER_SONG_MAX * 15 * 24).toBeLessThan(10_000);
  });

  test('the first asks about both, and under a Muse score about the moment alone', () => {
    expect(callDue(NO_CALLS, NO_BACKOFF, needs, 5)).toEqual({ background: true });
    expect(callDue(NO_CALLS, NO_BACKOFF, { ...needs, background: false }, 5)).toEqual({ background: false });
  });

  test('the moment after its gap, sooner at a section change, later without synced lyrics', () => {
    expect(after(MOMENT_GAP_MS - 1)).toBeNull();
    expect(after(MOMENT_GAP_MS)).toEqual({ background: false });
    expect(after(MOMENT_SECTION_GAP_MS - 1, { section: 1 })).toBeNull();
    expect(after(MOMENT_SECTION_GAP_MS, { section: 1 })).toEqual({ background: false });
    expect(after(MOMENT_BLIND_GAP_MS - 1, { leftMs: null })).toBeNull();
    expect(after(MOMENT_BLIND_GAP_MS, { leftMs: null })).toEqual({ background: false });
  });

  test('the calls left are spread over a long rest', () => {
    // 18 - 1 made - 5 kept for the background = 12 for 360 s.
    expect(after(29_999, { leftMs: 360_000 })).toBeNull();
    expect(after(30_000, { leftMs: 360_000 })).toEqual({ background: false });
  });

  test('the background’s calls are kept for it', () => {
    const spent = { ...log, calls: CALLS_PER_SONG_MAX - ASKS_PER_SONG_MAX + 1 };
    expect(after(ASK_MIN_GAP_MS, {}, spent)).toBeNull();
    expect(after(ASK_MIN_GAP_MS, { section: 1 }, spent)).toEqual({ background: true });
    expect(after(ASK_MIN_GAP_MS, { background: false }, spent)).toEqual({ background: false });
  });

  test('never past the song’s limit, during a pause, or for a moment nobody asks about', () => {
    expect(after(1e9, { section: 9 }, { ...log, calls: CALLS_PER_SONG_MAX })).toBeNull();
    expect(callDue(NO_CALLS, { failures: 1, notBeforeMs: 10 }, needs, 9)).toBeNull();
    expect(after(ASK_MIN_GAP_MS, { moment: false })).toBeNull();
  });

  /** A song looked at once a second, as the hook does. */
  const play = (background: boolean, songMs: number, sectionMs: number) => {
    let played = NO_CALLS;
    const at: number[] = [];
    for (let ms = 0; ms < songMs; ms += 1_000) {
      const section = Math.floor(ms / sectionMs);
      const due = callDue(played, NO_BACKOFF, { background, moment: true, section, leftMs: songMs - ms }, ms);
      if (due === null) continue;
      played = logCall(played, due, section, ms);
      at.push(ms);
    }
    return { played, at };
  };

  test.each([true, false])('a four-minute song keeps to the limit and is judged to its end (background: %s)', (background) => {
    const { played, at } = play(background, 240_000, 30_000);
    expect(played.calls).toBe(at.length);
    expect(at.length).toBeLessThanOrEqual(CALLS_PER_SONG_MAX);
    expect(at.length).toBeGreaterThanOrEqual(12);
    expect(played.background.asks).toBe(background ? ASKS_PER_SONG_MAX : 0);
    expect(at[at.length - 1]).toBeGreaterThan(200_000);
  });

  test('sections that change all the time: still the limit, and ten a minute at most', () => {
    const { at } = play(true, 600_000, 1_000);
    expect(at).toHaveLength(CALLS_PER_SONG_MAX);
    for (const start of at) {
      expect(at.filter((ms) => ms >= start && ms < start + 60_000).length).toBeLessThanOrEqual(10);
    }
  });
});

describe('the pause after failures', () => {
  test('doubles with each in a row, up to its maximum', () => {
    let backoff = NO_BACKOFF;
    const pauses: number[] = [];
    for (let i = 0; i < 6; i += 1) {
      backoff = backoffAfter(backoff, 'timeout', 1_000);
      pauses.push(backoff.notBeforeMs - 1_000);
    }
    expect(pauses.slice(0, 3)).toEqual([BACKOFF_BASE_MS, BACKOFF_BASE_MS * 2, BACKOFF_BASE_MS * 4]);
    expect(pauses[5]).toBe(BACKOFF_MAX_MS);
  });

  test('a refused token stops, a rate limit waits its minute, a missing key the longest', () => {
    expect(backoffAfter(NO_BACKOFF, 'unauthorized', 0).notBeforeMs).toBe(Infinity);
    expect(backoffAfter(NO_BACKOFF, 'rate_limited', 0).notBeforeMs).toBe(RATE_LIMITED_PAUSE_MS);
    expect(backoffAfter(NO_BACKOFF, 'key_not_set', 0).notBeforeMs).toBe(BACKOFF_MAX_MS);
  });
});
