import { act, renderHook } from '@testing-library/react-native';

import type { MuseModule, MuseStatus } from '../../../modules/expo-musicage-muse/src';
import { useMuseLink } from '../useMuseLink';

const UNPAIRED: MuseStatus = { pairing: 'unpaired', advertisedName: null, nodeId: null, hasToken: false, error: null };

function createMuse() {
  const listeners = new Set<(status: MuseStatus) => void>();
  return {
    getStatus: jest.fn(async () => UNPAIRED),
    addStatusListener: jest.fn((l: (status: MuseStatus) => void) => {
      listeners.add(l);
      return { remove: () => void listeners.delete(l) };
    }),
    saveToken: jest.fn(async () => undefined),
    clearToken: jest.fn(async () => undefined),
    startPairing: jest.fn(async () => undefined),
    stopPairing: jest.fn(async () => undefined),
    send: jest.fn(),
    tell: (status: MuseStatus) => listeners.forEach((l) => l(status)),
    listeners,
  } satisfies MuseModule & { tell(status: MuseStatus): void; listeners: unknown };
}

test('off: the native side is not touched', async () => {
  const muse = createMuse();
  const { result } = await renderHook(() => useMuseLink(false, muse));
  expect(result.current).toMatchObject({ available: true, status: null });
  expect(muse.getStatus).not.toHaveBeenCalled();
  expect(muse.addStatusListener).not.toHaveBeenCalled();
});

test('no native side: unavailable, and a press does nothing', async () => {
  const { result } = await renderHook(() => useMuseLink(true, null));
  expect(result.current).toMatchObject({ available: false, status: null, send: null });
  await act(async () => result.current.startPairing());
  expect(result.current.actionFailed).toBe(false);
});

test('on: the status is read and followed; turned off, the pairing stops and nobody listens', async () => {
  const muse = createMuse();
  const { result, rerender } = await renderHook(({ on }: { on: boolean }) => useMuseLink(on, muse), {
    initialProps: { on: true },
  });
  await act(async () => undefined);
  expect(result.current.status).toEqual(UNPAIRED);
  await act(async () => muse.tell({ ...UNPAIRED, pairing: 'waiting', advertisedName: 'FAKE-01' }));
  expect(result.current.status).toMatchObject({ pairing: 'waiting', advertisedName: 'FAKE-01' });

  await rerender({ on: false });
  expect(result.current.status).toBeNull();
  expect(muse.stopPairing).toHaveBeenCalledTimes(1);
  expect(muse.listeners.size).toBe(0);
});

test('the token goes in, an empty one erases it, and a refusal is said', async () => {
  const muse = createMuse();
  const { result } = await renderHook(() => useMuseLink(true, muse));
  await act(async () => result.current.saveToken('fake-sdk-token'));
  expect(muse.saveToken).toHaveBeenCalledWith('fake-sdk-token');
  expect(JSON.stringify(result.current)).not.toContain('fake-sdk-token');
  await act(async () => result.current.saveToken(''));
  expect(muse.clearToken).toHaveBeenCalledTimes(1);

  muse.startPairing.mockRejectedValueOnce(new Error('no'));
  await act(async () => result.current.startPairing());
  expect(result.current.actionFailed).toBe(true);
});
