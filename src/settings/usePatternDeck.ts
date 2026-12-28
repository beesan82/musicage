import { useEffect, useState } from 'react';

import { createPatternDeck } from '../visualizer/patternDeck';
import type { PatternDeck } from '../visualizer/patternDeck';
import { loadPatternDeck, savePatternDeck } from './patternDeckStore';

/** The app's one background deck, stored after every card taken. The same object across renders. */
export function usePatternDeck(): PatternDeck {
  // Persistence failure is non-fatal: the deck still goes on for this session.
  const [deck] = useState(() => createPatternDeck({ onTake: (state) => void savePatternDeck(state) }));

  useEffect(() => {
    let active = true;
    void loadPatternDeck().then((stored) => {
      if (active) deck.restore(stored);
    });
    return () => {
      active = false;
    };
  }, [deck]);

  return deck;
}
