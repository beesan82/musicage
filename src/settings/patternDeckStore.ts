import { File, Paths } from 'expo-file-system';

import { FRESH_DECK, parseDeck } from '../visualizer/patternDeck';
import type { DeckState } from '../visualizer/patternDeck';

// The background deck on the device, so a round goes on over restarts. It has
// a file of its own: it changes with the songs, not with the owner's settings.
// It holds pattern keys only, never a song.

function deckFile(): File {
  return new File(Paths.document, 'musicage-pattern-deck.json');
}

export async function loadPatternDeck(): Promise<DeckState> {
  try {
    const file = deckFile();
    if (!file.exists) return FRESH_DECK;
    return parseDeck(JSON.parse(await file.text()));
  } catch {
    return FRESH_DECK;
  }
}

export async function savePatternDeck(deck: DeckState): Promise<boolean> {
  try {
    const file = deckFile();
    if (!file.exists) file.create();
    file.write(JSON.stringify(deck));
    return true;
  } catch {
    return false;
  }
}
