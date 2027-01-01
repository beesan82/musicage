import { RECOGNITION_COPY } from '../recognitionCopy';
import { isSettled, lastSyncText, syncReportText } from '../syncReport';
import type { SyncFailure } from '../syncReport';

const atMs = new Date(2027, 0, 1, 9, 5).getTime();

test('a success says how far the clock was moved, when that is known', () => {
  expect(syncReportText({ status: 'synced', shiftMs: 800, atMs })).toBe('同期しました（位置の補正 +0.8秒）');
  expect(syncReportText({ status: 'synced', shiftMs: -1_200, atMs })).toBe('同期しました（位置の補正 −1.2秒）');
  expect(syncReportText({ status: 'synced', shiftMs: 20, atMs })).toBe('同期しました（位置のずれなし）');
  expect(syncReportText({ status: 'synced', shiftMs: null, atMs })).toBe('同期しました');
});

test.each<SyncFailure>([
  'match_timeout',
  'match_failed',
  'invalid_match',
  'lyrics_failed',
  'mic_not_ready',
  'mic_stopped',
])('the failure %s gives its reason', (reason) => {
  expect(syncReportText({ status: 'failed', reason, atMs })).toBe(RECOGNITION_COPY[reason]);
});

test('a press under way is not settled', () => {
  expect(isSettled({ status: 'listening' })).toBe(false);
  expect(isSettled({ status: 'resolving' })).toBe(false);
  expect(isSettled({ status: 'found', atMs })).toBe(true);
});

test('the line that stays carries the time of day', () => {
  expect(lastSyncText({ status: 'synced', shiftMs: null, atMs })).toBe('前回 09:05　同期しました');
  expect(lastSyncText({ status: 'listening' })).toBe('聴き取り中…');
});
