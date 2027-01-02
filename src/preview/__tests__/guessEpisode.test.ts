import {
  afterAnswer,
  afterAsk,
  afterFailure,
  afterRejection,
  ASK_AFTER_FAILURES,
  ASK_GAP_MS,
  askDue,
  ASKS_MAX,
  LISTEN_AFTER_FAILURES,
  NEW_EPISODE,
  wantsTranscript,
} from '../guessEpisode';
import type { GuessEpisode } from '../guessEpisode';

const guess = (title: string, artist = '架空の楽団') => ({ title, artist, confidence: 0.8, reason: '架空の理由' });
const failed = (times: number): GuessEpisode => {
  let episode = NEW_EPISODE;
  for (let i = 0; i < times; i += 1) episode = afterFailure(episode);
  return episode;
};

test('the limits: two failed matches before the first question, 45 s between, five in all', () => {
  expect([LISTEN_AFTER_FAILURES, ASK_AFTER_FAILURES, ASK_GAP_MS, ASKS_MAX]).toEqual([1, 2, 45_000, 5]);
});

test('the sound is written down from the first failed match on, and Muse asked from the second', () => {
  expect(wantsTranscript(NEW_EPISODE)).toBe(false);
  expect(wantsTranscript(failed(1))).toBe(true);
  expect(askDue(failed(1), 0)).toBe(false);
  expect(askDue(failed(2), 0)).toBe(true);
});

test('looked at every second for an hour, an episode asks five times, never closer than the gap', () => {
  let episode = failed(2);
  const askedAt: number[] = [];
  for (let nowMs = 0; nowMs <= 3_600_000; nowMs += 1_000) {
    if (!askDue(episode, nowMs)) continue;
    askedAt.push(nowMs);
    episode = afterAsk(episode, nowMs);
    // More failed matches buy no more questions.
    episode = afterFailure(episode);
  }
  expect(askedAt).toEqual([0, 45_000, 90_000, 135_000, 180_000]);
  expect(wantsTranscript(episode)).toBe(false);
});

test('while a guess is on show nothing is written down or asked; turned down, it goes on', () => {
  const shown = afterAnswer(failed(2), guess('架空の灯台'));
  expect(shown.candidate?.title).toBe('架空の灯台');
  expect(wantsTranscript(shown)).toBe(false);
  expect(askDue(shown, 1e9)).toBe(false);
  const rejected = afterRejection(shown);
  expect(rejected.candidate).toBeNull();
  expect(askDue(rejected, 1e9)).toBe(true);
});

test('a guess turned down does not come back in the episode, however it is spelled; another song does', () => {
  const rejected = afterRejection(afterAnswer(failed(2), guess('Fake Song', 'Fake Band')));
  for (const again of [guess('Fake Song', 'Fake Band'), guess('ＦＡＫＥ　ＳＯＮＧ (Live)', 'fake-band')]) {
    expect(afterAnswer(rejected, again).candidate).toBeNull();
  }
  expect(afterAnswer(rejected, guess('Fake Song', 'Another Band')).candidate).not.toBeNull();

  const second = afterRejection(afterAnswer(rejected, guess('架空の灯台')));
  expect(afterAnswer(second, guess('Fake Song', 'Fake Band')).candidate).toBeNull();
  // Another episode starts with a clean slate.
  expect(afterAnswer(NEW_EPISODE, guess('Fake Song', 'Fake Band')).candidate).not.toBeNull();
});

test('no answer, and a rejection with nothing on show, change nothing', () => {
  const episode = failed(2);
  expect(afterAnswer(episode, null)).toBe(episode);
  expect(afterRejection(episode)).toBe(episode);
});
