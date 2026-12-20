const mockFile = { exists: true, text: jest.fn(), write: jest.fn(), create: jest.fn() };

jest.mock('expo-file-system', () => ({
  File: jest.fn(() => mockFile),
  Paths: { document: 'doc' },
}));

import { File } from 'expo-file-system';

import {
  createPatternBook,
  filePatternStore,
  memoryPatternStore,
  parsePatternEntries,
  PATTERN_FILE_NAME,
  serializePatternEntries,
} from '../patternStore';
import type { PatternEntries, PatternStore } from '../patternStore';
import { PATTERN_RULES_VERSION } from '../selectPattern';

const FileMock = File as unknown as jest.Mock;

/** Lets the book's pending load and save promises settle. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  mockFile.exists = true;
  mockFile.text.mockReset();
  mockFile.write.mockReset();
  mockFile.create.mockReset();
  FileMock.mockClear();
});

const V = PATTERN_RULES_VERSION;

describe('the stored patterns hold the keys and the rules’ version only (design spec §9.4 decision 4, revised 2026-11-23)', () => {
  test('the file is { version, patterns: { trackId: key } } and nothing else', () => {
    const text = serializePatternEntries({ 'shazam-1': 'ripple', 'shazam-2': 'bars-bold' });
    expect(JSON.parse(text)).toEqual({ version: V, patterns: { 'shazam-1': 'ripple', 'shazam-2': 'bars-bold' } });
  });

  test('the selection rules are version 7 after adding squeeze to the last row', () => {
    expect(V).toBe(7);
    expect(parsePatternEntries('{"version":4,"patterns":{"a":"wave"}}')).toEqual({});
    expect(parsePatternEntries('{"version":5,"patterns":{"a":"rain"}}')).toEqual({});
    expect(parsePatternEntries('{"version":6,"patterns":{"a":"lantern"}}')).toEqual({});
    expect(parsePatternEntries(`{"version":${V},"patterns":{"a":"squeeze"}}`)).toEqual({ a: 'squeeze' });
    expect(parsePatternEntries(`{"version":${V},"patterns":{"a":"lantern"}}`)).toEqual({ a: 'lantern' });
  });

  test('a `curtain` kept from the older rules is not a pattern any more: dropped on reading, even under the current version', () => {
    expect(parsePatternEntries('{"version":2,"patterns":{"a":"curtain","b":"wave"}}')).toEqual({});
    expect(parsePatternEntries(`{"version":${V},"patterns":{"a":"curtain","b":"wave","c":"tatewaku"}}`)).toEqual({
      b: 'wave',
      c: 'tatewaku',
    });
  });

  test('a file written under other rules, or before versions (build 15a), is no patterns', () => {
    expect(parsePatternEntries('{"patterns":{"a":"wave"}}')).toEqual({});
    expect(parsePatternEntries('{"version":1,"patterns":{"a":"wave"}}')).toEqual({});
    expect(parsePatternEntries('{"version":"2","patterns":{"a":"wave"}}')).toEqual({});
    expect(parsePatternEntries(`{"version":${V},"patterns":{"a":"wave"}}`)).toEqual({ a: 'wave' });
    // Explicit versions round-trip, and only under their own version.
    const otherVersion = V + 1;
    const otherFile = serializePatternEntries({ a: 'ring' }, otherVersion);
    expect(parsePatternEntries(otherFile, otherVersion)).toEqual({ a: 'ring' });
    expect(parsePatternEntries(otherFile)).toEqual({});
  });

  test('after the rules change, a remembered song is observed again and stored under the new version', async () => {
    // The device's file as build 15a (version 1) left it.
    mockFile.text.mockResolvedValue('{"version":1,"patterns":{"shazam-1":"ring","shazam-2":"wave"}}');
    const book = createPatternBook(filePatternStore);
    await book.ready;
    // Not remembered: the stage observes the song again.
    expect(book.recall('shazam-1')).toBeUndefined();
    book.remember('shazam-1', 'tatewaku');
    await settle();
    // The file now holds the new choice under the current version, and nothing from the old rules.
    const written = JSON.parse(mockFile.write.mock.calls.at(-1)![0] as string);
    expect(written).toEqual({ version: V, patterns: { 'shazam-1': 'tatewaku' } });
  });

  test('whatever else an entry carries is not written: no feature values, no title, no audio', () => {
    const smuggled = {
      'shazam-1': 'ring',
      'shazam-2': { key: 'ring', bpm: 128, energy: 0.2 },
      'shazam-3': 'mandala',
      '': 'bars',
    } as unknown as PatternEntries;
    const parsed = JSON.parse(serializePatternEntries(smuggled));
    expect(parsed).toEqual({ version: V, patterns: { 'shazam-1': 'ring' } });
    expect(Object.keys(parsed).sort()).toEqual(['patterns', 'version']);
  });

  test('reading drops malformed content and unknown keys', () => {
    expect(parsePatternEntries('{not json')).toEqual({});
    expect(parsePatternEntries('null')).toEqual({});
    expect(parsePatternEntries(`{"version":${V},"patterns":[]}`)).toEqual({});
    expect(
      parsePatternEntries(`{"version":${V},"patterns":{"a":"wave","b":"mandala","c":3,"":"bars"}}`),
    ).toEqual({ a: 'wave' });
  });

  test('one file, beside the settings in the document directory', async () => {
    mockFile.text.mockResolvedValue(`{"version":${V},"patterns":{"a":"wave"}}`);
    expect(await filePatternStore.load()).toEqual({ a: 'wave' });
    expect(await filePatternStore.save({ a: 'wave' })).toBe(true);
    for (const call of FileMock.mock.calls) expect(call).toEqual(['doc', PATTERN_FILE_NAME]);
    expect(mockFile.write).toHaveBeenCalledWith(`{"version":${V},"patterns":{"a":"wave"}}`);
  });

  test('a missing or unreadable file is no patterns; a failed write is false, never a throw', async () => {
    mockFile.exists = false;
    expect(await filePatternStore.load()).toEqual({});
    mockFile.exists = true;
    mockFile.text.mockRejectedValue(new Error('io'));
    expect(await filePatternStore.load()).toEqual({});
    mockFile.write.mockImplementation(() => {
      throw new Error('disk');
    });
    expect(await filePatternStore.save({ a: 'wave' })).toBe(false);
  });
});

describe('createPatternBook: the same song gets the same pattern', () => {
  test('remembers a song’s key for the session and writes the keys to the store', async () => {
    const store = memoryPatternStore();
    const book = createPatternBook(store);
    await book.ready;
    expect(book.recall('shazam-1')).toBeUndefined();
    book.remember('shazam-1', 'tatewaku');
    expect(book.recall('shazam-1')).toBe('tatewaku');
    await settle();
    expect(JSON.parse(store.saved!)).toEqual({ version: V, patterns: { 'shazam-1': 'tatewaku' } });
  });

  test('after a restart (a new book over the same store) the song is recalled', async () => {
    const store = memoryPatternStore();
    const first = createPatternBook(store);
    await first.ready;
    first.remember('shazam-1', 'ring');
    await settle();

    const second = createPatternBook(store);
    await second.ready;
    expect(second.recall('shazam-1')).toBe('ring');
  });

  test('a song chosen before the stored keys arrive keeps its choice, and the stored keys are not lost', async () => {
    let release: (entries: PatternEntries) => void = () => {};
    const saves: PatternEntries[] = [];
    const store: PatternStore = {
      load: () => new Promise((resolve) => (release = resolve)),
      save: async (entries) => {
        saves.push(entries);
        return true;
      },
    };
    const book = createPatternBook(store);
    book.remember('shazam-1', 'wave');
    await settle();
    // Nothing is written before the stored keys are in.
    expect(saves).toHaveLength(0);
    release({ 'shazam-1': 'ring', 'shazam-2': 'stipple' });
    await book.ready;
    await settle();
    expect(book.recall('shazam-1')).toBe('wave');
    expect(book.recall('shazam-2')).toBe('stipple');
    expect(saves.at(-1)).toEqual({ 'shazam-1': 'wave', 'shazam-2': 'stipple' });
  });

  test('a failing store never breaks the session’s memory', async () => {
    const store: PatternStore = {
      load: () => Promise.reject(new Error('io')),
      save: () => Promise.reject(new Error('disk')),
    };
    const book = createPatternBook(store);
    await book.ready;
    book.remember('shazam-1', 'bars-bold');
    await settle();
    expect(book.recall('shazam-1')).toBe('bars-bold');
  });

  test('keeps the most recent songs up to its limit', async () => {
    const book = createPatternBook(memoryPatternStore(), 2);
    await book.ready;
    book.remember('a', 'wave');
    book.remember('b', 'ring');
    book.recall('a');
    book.remember('c', 'tatewaku');
    expect(book.recall('b')).toBeUndefined();
    expect(book.recall('a')).toBe('wave');
    expect(book.recall('c')).toBe('tatewaku');
  });

  test('refuses an empty trackId or an unknown key', async () => {
    const book = createPatternBook(memoryPatternStore());
    await book.ready;
    book.remember('', 'wave');
    book.remember('x', 'mandala' as never);
    expect(book.recall('')).toBeUndefined();
    expect(book.recall('x')).toBeUndefined();
  });
});
