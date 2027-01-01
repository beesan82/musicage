import { renderHook, waitFor } from '@testing-library/react-native';

import type { SyncReport } from '../../recognition/syncReport';
import { SYNC_NOTICE_MS, useSyncNotice } from '../useSyncNotice';

const setup = (report: SyncReport | null, holdMs: number) =>
  renderHook(({ r }: { r: SyncReport | null }) => useSyncNotice(r, holdMs), { initialProps: { r: report } });

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

test('the outcome stays longer than the controls do', () => {
  expect(SYNC_NOTICE_MS).toBeGreaterThan(5_000);
});

test('nothing to tell before the first press', async () => {
  expect((await setup(null, 50)).result.current).toBe(false);
});

test('a press under way is news for as long as it takes, its outcome for the hold time', async () => {
  const { result, rerender } = await setup({ status: 'listening' }, 50);
  await wait(150);
  expect(result.current).toBe(true);
  await rerender({ r: { status: 'failed', reason: 'match_timeout', atMs: 0 } });
  expect(result.current).toBe(true);
  await waitFor(() => expect(result.current).toBe(false));
  // The next press is news again.
  await rerender({ r: { status: 'listening' } });
  expect(result.current).toBe(true);
});
