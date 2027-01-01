import { createMuseModule, MUSE_MAX_INPUT_BYTES, MUSE_TIMEOUT_GRACE_MS, readStatus, utf8Length } from '../index';
import type { MusePartialEvent, NativeMuseModule } from '../index';

const createNative = () => {
  const partials = new Set<(e: MusePartialEvent) => void>();
  const sendText = jest.fn<Promise<unknown>, [string, string, number]>();
  const native: NativeMuseModule = {
    getStatus: jest.fn().mockResolvedValue({}),
    saveToken: jest.fn().mockResolvedValue(undefined),
    clearToken: jest.fn().mockResolvedValue(undefined),
    startPairing: jest.fn().mockResolvedValue(undefined),
    stopPairing: jest.fn().mockResolvedValue(undefined),
    sendText,
    addListener: (name: string, l: (e: never) => void) => {
      const listener = l as unknown as (e: MusePartialEvent) => void;
      if (name === 'onMusePartial') partials.add(listener);
      return { remove: () => void partials.delete(listener) };
    },
  };
  return { native, sendText, partials };
};

test('utf8Length counts bytes, not characters', () => {
  expect(utf8Length('abc')).toBe(3);
  expect(utf8Length('é')).toBe(2);
  expect(utf8Length('灯')).toBe(3);
  expect(utf8Length('🎵')).toBe(4);
});

test('a status keeps the known fields only, so no credential slips through', () => {
  const status = readStatus({
    pairing: 'paired',
    nodeId: 'node-1',
    hasToken: true,
    token: 'fake-secret',
    credentials: { key: 'fake-secret' },
  });
  expect(status).toEqual({ pairing: 'paired', advertisedName: null, nodeId: 'node-1', hasToken: true, error: null });
  expect(readStatus(null)).toEqual({
    pairing: 'unpaired',
    advertisedName: null,
    nodeId: null,
    hasToken: false,
    error: null,
  });
  expect(readStatus({ pairing: 'elsewhere', error: 'new_code' })).toMatchObject({ pairing: 'unpaired', error: 'unknown' });
});

describe('send', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  test('resolves with the answer and passes on the pieces of its own request', async () => {
    const { native, sendText, partials } = createNative();
    sendText.mockImplementation(async (requestId) => {
      partials.forEach((l) => l({ requestId, text: '{' }));
      partials.forEach((l) => l({ requestId: 'another', text: 'x' }));
      return { ok: true, text: '{}' };
    });
    const onPartial = jest.fn();
    expect(await createMuseModule(native).send('hello', { timeoutMs: 1_000, onPartial })).toEqual({ ok: true, text: '{}' });
    expect(onPartial.mock.calls).toEqual([['{']]);
    expect(partials.size).toBe(0);
  });

  test('a failure, a rejection and an unreadable answer all come back as codes', async () => {
    const { native, sendText } = createNative();
    const muse = createMuseModule(native);
    sendText.mockResolvedValueOnce({ ok: false, code: 'network' });
    expect(await muse.send('a', { timeoutMs: 1_000 })).toEqual({ ok: false, code: 'network' });
    sendText.mockRejectedValueOnce(Object.assign(new Error('x'), { code: 'unauthorized' }));
    expect(await muse.send('a', { timeoutMs: 1_000 })).toEqual({ ok: false, code: 'unauthorized' });
    sendText.mockResolvedValueOnce('what');
    expect(await muse.send('a', { timeoutMs: 1_000 })).toEqual({ ok: false, code: 'unknown' });
  });

  test('gives up by itself when the native side never answers', async () => {
    const { native, sendText } = createNative();
    sendText.mockReturnValue(new Promise(() => undefined));
    const outcome = createMuseModule(native).send('a', { timeoutMs: 1_000 });
    await jest.advanceTimersByTimeAsync(1_000 + MUSE_TIMEOUT_GRACE_MS);
    expect(await outcome).toEqual({ ok: false, code: 'timeout' });
  });

  test('a text over the limit is not sent', async () => {
    const { native, sendText } = createNative();
    const text = '灯'.repeat(Math.ceil(MUSE_MAX_INPUT_BYTES / 3) + 1);
    expect(await createMuseModule(native).send(text, { timeoutMs: 1_000 })).toEqual({ ok: false, code: 'too_long' });
    expect(sendText).not.toHaveBeenCalled();
  });
});
