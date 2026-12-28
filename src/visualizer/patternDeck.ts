import type { VisualizerKey } from './patterns';
import { NEWEST_PATTERNS, WILDCARD_CANDIDATES } from './selectPattern';

// The deck the songs' patterns are drawn from (design spec §9.1 "山札"). It
// holds every pattern but `bars` once; a drawn card stays out until all of
// them have been drawn, and then a new round starts. The song's row
// (selectPattern.ts) and the wildcard only decide which of the cards left are
// drawn from, so no pattern comes up twice in a round, nor twice in a row
// across two rounds.
//
// Drawing and taking are two steps: a song heard under a pattern fixed in the
// settings has its draw ready, but the card leaves the deck only when the
// draw is really used.

/**
 * The share of draws that ignore the song's row and take any card left, so a
 * song can meet a pattern unlike its character. Owner's instruction of
 * 2026-12-23: more randomness, two draws in ten a wildcard.
 */
export const WILDCARD_RATE = 0.2;

/**
 * In the opening round, while one of the newest patterns is left, this share
 * of draws takes one of them, in the wildcard's place. An ordinary song has
 * none of them in its row and met one in about 1 draw of 20. The other half
 * still follows the row.
 */
export const OPENING_NEWEST_RATE = 0.5;

/** Numbers in [0, 1), as Math.random gives them; the tests pass their own. */
export type RandomSource = () => number;

/**
 * Which cards a draw was made from: the song's row, every card left by a
 * wildcard, the newest patterns (opening round), or every card left because
 * the row's were all drawn already.
 */
export type DrawSource = 'row' | 'wildcard' | 'newest' | 'rest';

export interface PatternDraw {
  key: VisualizerKey;
  from: DrawSource;
}

export interface DeckState {
  /** The first round of all, which brings the newest patterns early. */
  opening: boolean;
  /**
   * This round's cards in the order they were drawn. A full round stays until
   * the next card is taken, so the last one drawn is always at the end.
   */
  drawn: readonly VisualizerKey[];
}

export const FRESH_DECK: DeckState = { opening: true, drawn: [] };

const roundOver = (deck: DeckState) => deck.drawn.length >= WILDCARD_CANDIDATES.length;

/** The cards the next draw can give: never the pattern drawn last. */
export function cardsLeft(deck: DeckState): readonly VisualizerKey[] {
  const out = roundOver(deck) ? deck.drawn.slice(-1) : deck.drawn;
  return WILDCARD_CANDIDATES.filter((key) => !out.includes(key));
}

/** One draw: the first number decides what is drawn from, the second the card. The deck is unchanged. */
export function drawCard(deck: DeckState, row: readonly VisualizerKey[], random: RandomSource): PatternDraw {
  const left = cardsLeft(deck);
  const first = random();
  const second = random();
  const pick = (cards: readonly VisualizerKey[], from: DrawSource): PatternDraw => ({
    key: cards[Math.floor(second * cards.length)] ?? cards[0]!,
    from,
  });

  const newest = deck.opening && !roundOver(deck) ? left.filter((key) => NEWEST_PATTERNS.includes(key)) : [];
  if (newest.length > 0) {
    if (first < OPENING_NEWEST_RATE) return pick(newest, 'newest');
  } else if (first < WILDCARD_RATE) {
    return pick(left, 'wildcard');
  }
  const matching = row.filter((key) => left.includes(key));
  return matching.length > 0 ? pick(matching, 'row') : pick(left, 'rest');
}

/** The deck without this card; after a full round, a new round without it. */
export function takeCard(deck: DeckState, key: VisualizerKey): DeckState {
  if (roundOver(deck)) return { opening: false, drawn: [key] };
  return { opening: deck.opening, drawn: [...deck.drawn.filter((other) => other !== key), key] };
}

/** A stored deck as it was, or the fresh one if anything in it is not a deck of this build. */
export function parseDeck(value: unknown): DeckState {
  if (value === null || typeof value !== 'object') return FRESH_DECK;
  const { opening, drawn } = value as Partial<Record<keyof DeckState, unknown>>;
  if (typeof opening !== 'boolean' || !Array.isArray(drawn)) return FRESH_DECK;
  const cards: readonly unknown[] = drawn;
  const known = cards.filter((card): card is VisualizerKey => WILDCARD_CANDIDATES.some((key) => key === card));
  if (known.length !== cards.length || new Set(known).size !== known.length) return FRESH_DECK;
  return { opening, drawn: known };
}

export interface PatternDeck {
  /** A song's draw. The card stays in the deck until `take`. */
  draw(row: readonly VisualizerKey[]): PatternDraw;
  take(key: VisualizerKey): void;
  /** The stored deck, once it has loaded; ignored if a card has been taken since. */
  restore(state: DeckState): void;
}

export interface PatternDeckOptions {
  random?: RandomSource;
  /** Told the new state after each card taken. */
  onTake?: (state: DeckState) => void;
}

/** The deck the app holds: the state above, with its source of numbers. */
export function createPatternDeck({ random = Math.random, onTake }: PatternDeckOptions = {}): PatternDeck {
  let state = FRESH_DECK;
  let taken = false;
  return {
    draw: (row) => drawCard(state, row, random),
    take(key) {
      state = takeCard(state, key);
      taken = true;
      onTake?.(state);
    },
    restore(stored) {
      if (!taken) state = stored;
    },
  };
}
