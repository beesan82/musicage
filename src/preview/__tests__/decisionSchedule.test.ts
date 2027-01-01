import {
  ASK_MAX_GAP_MS,
  ASK_MIN_GAP_MS,
  askDue,
  ASKS_PER_SONG_MAX,
  BACKOFF_BASE_MS,
  BACKOFF_MAX_MS,
  backoffAfter,
  NO_ASKS,
  NO_BACKOFF,
  RATE_LIMITED_PAUSE_MS,
} from '../decisionSchedule';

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
