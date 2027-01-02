const mockFiles = new Map<string, string>();
let mockBroken = false;

jest.mock('expo-file-system', () => ({
  Paths: { document: 'doc' },
  File: class {
    private readonly path: string;
    constructor(...parts: string[]) {
      this.path = parts.join('/');
    }
    get exists() {
      return mockFiles.has(this.path);
    }
    async text() {
      return mockFiles.get(this.path)!;
    }
    create() {
      if (mockBroken) throw new Error('io');
      mockFiles.set(this.path, '');
    }
    write(value: string) {
      mockFiles.set(this.path, value);
    }
    delete() {
      if (mockBroken) throw new Error('io');
      mockFiles.delete(this.path);
    }
  },
}));

import { deleteMuseScore, loadMuseScore, saveMuseScore, songKeyOf } from '../museScoreStore';
import { EARLY_READ, EARLY_SCORE, LINES, SCORE, SONG } from './museFixture';

const KEY = songKeyOf(SONG.track);

beforeEach(() => {
  mockFiles.clear();
  mockBroken = false;
});

test('the key is a hash of the normalized names', () => {
  expect(KEY).toMatch(/^[0-9a-f]{16}$/);
  expect(songKeyOf({ title: 'Ｆａｋｅ  Song ', artist: 'NOBODY' })).toBe(songKeyOf({ title: 'fake song', artist: 'nobody' }));
  expect(songKeyOf({ title: 'a', artist: 'b' })).not.toBe(songKeyOf({ title: 'b', artist: 'a' }));
});

test('a score is kept, read back and deleted; its file names neither the song nor its lyrics', async () => {
  expect(await loadMuseScore(KEY)).toEqual({ kind: 'none' });
  expect(await saveMuseScore(KEY, SCORE)).toBe(true);
  expect(await loadMuseScore(KEY)).toEqual({ kind: 'ok', score: SCORE });

  const [[path, content]] = [...mockFiles] as [[string, string]];
  for (const secret of [SONG.track.title, SONG.track.artist, ...LINES.map(({ text }) => text).filter((t) => t !== '')]) {
    expect(path + content).not.toContain(secret);
  }

  expect(await deleteMuseScore(KEY)).toBe(true);
  expect(mockFiles.size).toBe(0);
  expect(await deleteMuseScore(KEY)).toBe(true);
});

test('a file that cannot be used says why', async () => {
  await saveMuseScore(KEY, SCORE);
  const [path] = [...mockFiles.keys()] as [string];
  for (const [content, reason] of [
    ['{not json', 'stored_unreadable'],
    ['{}', 'stored_invalid'],
    [JSON.stringify({ ...SCORE, extra: 1 }), 'stored_invalid'],
  ] as const) {
    mockFiles.set(path, content);
    expect(await loadMuseScore(KEY)).toEqual({ kind: 'refused', reason });
  }
});

test('a score kept before build 42 is still read, and read again once it is kept anew', async () => {
  await saveMuseScore(KEY, SCORE);
  const [path] = [...mockFiles.keys()] as [string];
  mockFiles.set(path, JSON.stringify(EARLY_SCORE));
  expect(await loadMuseScore(KEY)).toEqual({ kind: 'ok', score: EARLY_READ });
  await saveMuseScore(KEY, EARLY_READ);
  expect(await loadMuseScore(KEY)).toEqual({ kind: 'ok', score: EARLY_READ });
});

test('a device that will not write says so', async () => {
  mockBroken = true;
  expect(await saveMuseScore(KEY, SCORE)).toBe(false);
  mockBroken = false;
  await saveMuseScore(KEY, SCORE);
  mockBroken = true;
  expect(await deleteMuseScore(KEY)).toBe(false);
});
