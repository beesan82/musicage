const mockFile = { exists: true, text: jest.fn(), write: jest.fn(), create: jest.fn() };

jest.mock('expo-file-system', () => ({
  File: jest.fn(() => mockFile),
  Paths: { document: 'doc' },
}));

import { File } from 'expo-file-system';

import { FRESH_DECK } from '../../visualizer/patternDeck';
import type { DeckState } from '../../visualizer/patternDeck';
import { loadPatternDeck, savePatternDeck } from '../patternDeckStore';

const FileMock = File as unknown as jest.Mock;
const DECK: DeckState = { opening: false, drawn: ['rain', 'fog'] };

beforeEach(() => {
  mockFile.exists = true;
  mockFile.text.mockReset();
  mockFile.write.mockReset();
  mockFile.create.mockReset();
  FileMock.mockClear();
});

test('round-trips the deck in a file of its own, not the settings’', async () => {
  expect(await savePatternDeck(DECK)).toBe(true);
  mockFile.text.mockResolvedValue(mockFile.write.mock.calls[0][0] as string);
  expect(await loadPatternDeck()).toEqual(DECK);
  expect(FileMock.mock.calls).toEqual([
    ['doc', 'musicage-pattern-deck.json'],
    ['doc', 'musicage-pattern-deck.json'],
  ]);
});

test('the fresh deck when the file is missing, unreadable or not a deck', async () => {
  mockFile.exists = false;
  expect(await loadPatternDeck()).toEqual(FRESH_DECK);

  mockFile.exists = true;
  for (const stored of ['{not json', 'null', '{"opening":false,"drawn":["curtain"]}']) {
    mockFile.text.mockResolvedValue(stored);
    expect(await loadPatternDeck()).toEqual(FRESH_DECK);
  }
  mockFile.text.mockRejectedValue(new Error('io'));
  expect(await loadPatternDeck()).toEqual(FRESH_DECK);
});

test('creates a missing file only, and resolves false when writing fails', async () => {
  await savePatternDeck(DECK);
  expect(mockFile.create).not.toHaveBeenCalled();
  mockFile.exists = false;
  await savePatternDeck(DECK);
  expect(mockFile.create).toHaveBeenCalledTimes(1);

  mockFile.write.mockImplementation(() => {
    throw new Error('disk');
  });
  expect(await savePatternDeck(DECK)).toBe(false);
});
