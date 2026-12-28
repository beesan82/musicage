import {
  cardsLeft,
  createPatternDeck,
  drawCard,
  FRESH_DECK,
  OPENING_NEWEST_RATE,
  parseDeck,
  takeCard,
  WILDCARD_RATE,
} from '../patternDeck';
import type { DeckState, PatternDraw, RandomSource } from '../patternDeck';
import type { VisualizerKey } from '../patterns';
import { FALLBACK_CANDIDATES, NEWEST_PATTERNS, patternCandidates, WILDCARD_CANDIDATES } from '../selectPattern';
import type { AcousticClass } from '../selectPattern';

const CARDS = WILDCARD_CANDIDATES;
const SIZE = CARDS.length;
/** The commonest songs' row: none of the newest patterns is in it. */
const ORDINARY = FALLBACK_CANDIDATES;
const NEARLY_ONE = 1 - Number.EPSILON;

/** Gives the numbers in turn, over and over. */
const numbers = (...values: number[]): RandomSource => {
  let i = 0;
  return () => values[i++ % values.length]!;
};
/** A number that picks card `i` of `n`. */
const at = (i: number, n: number) => (i + 0.5) / n;
/** The same stream of numbers for the same seed (mulberry32). */
const seeded = (seed: number): RandomSource => {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

/** Every combination of classes, each as likely as another (the count of selectPattern.test.ts). */
const ROWS: (readonly VisualizerKey[])[] = [];
for (const tempo of ['slow', 'mid', 'fast', 'unknown'] as const)
  for (const energy of ['low', 'mid', 'high'] as const)
    for (const balance of ['low', 'even', 'high'] as const)
      for (const stability of ['steady', 'fair', 'loose'] as const) {
        const c: AcousticClass = { tempo, energy, balance, stability };
        ROWS.push(patternCandidates(c));
      }

/** Draws and takes `count` cards, a song's row each. */
function play(count: number, rowOf: (i: number) => readonly VisualizerKey[], random: RandomSource, from: DeckState = FRESH_DECK) {
  const draws: PatternDraw[] = [];
  let deck = from;
  for (let i = 0; i < count; i += 1) {
    const draw = drawCard(deck, rowOf(i), random);
    draws.push(draw);
    deck = takeCard(deck, draw.key);
  }
  return { draws, deck };
}

/** A later round's first draw: every card has been drawn, `last` most recently. */
const fullRound = (last: VisualizerKey): DeckState => ({
  opening: false,
  drawn: [...CARDS.filter((key) => key !== last), last],
});
/** A later round with only these cards left. */
const onlyLeft = (...left: VisualizerKey[]): DeckState => ({
  opening: false,
  drawn: CARDS.filter((key) => !left.includes(key)),
});

describe('a round (design spec §9.1 "山札")', () => {
  test('the deck holds 17 cards, without `bars`', () => {
    expect(SIZE).toBe(17);
    expect(CARDS).not.toContain('bars');
    expect(cardsLeft(FRESH_DECK)).toEqual(CARDS);
  });

  type Songs = (random: RandomSource) => () => readonly VisualizerKey[];
  const SONGS: [string, Songs][] = [
    ['only ordinary songs', () => () => ORDINARY],
    ['only songs of the one-card row', () => () => ['landscape']],
    ['songs of every character', (random) => () => ROWS[Math.floor(random() * ROWS.length)]!],
  ];
  test.each(SONGS)('%s: each round brings all 17 once, and no pattern comes twice running', (_name, songs) => {
    for (let seed = 1; seed <= 50; seed += 1) {
      const keys = play(SIZE * 4, songs(seeded(seed + 1000)), seeded(seed)).draws.map((draw) => draw.key);
      for (let round = 0; round < 4; round += 1) {
        expect([...keys.slice(round * SIZE, (round + 1) * SIZE)].sort()).toEqual([...CARDS].sort());
      }
      expect(keys.filter((key, i) => key === keys[i - 1])).toEqual([]);
    }
  });

  test('a new round leaves out only the pattern drawn last, for its first draw', () => {
    const deck = fullRound('rain');
    expect(cardsLeft(deck)).toEqual(CARDS.filter((key) => key !== 'rain'));
    // `rain` is the song's whole row, so the row counts as used up.
    expect(drawCard(deck, ['rain'], numbers(0.9, 0))).toEqual({ key: 'bars-bold', from: 'rest' });
    const next = takeCard(deck, 'wave');
    expect(next).toEqual({ opening: false, drawn: ['wave'] });
    expect(cardsLeft(next)).toContain('rain');
  });

  test('a broken source of numbers still gives a card that is left', () => {
    for (const second of [1, Number.NaN, NEARLY_ONE]) {
      for (const first of [0, 0.9, Number.NaN]) {
        expect(['snow', 'ring']).toContain(drawCard(onlyLeft('snow', 'ring'), ORDINARY, numbers(first, second)).key);
      }
    }
  });
});

describe('what a draw is made from', () => {
  const later: DeckState = { opening: false, drawn: ['ring', 'snow'] };

  test('the row’s cards that are left, evenly', () => {
    const left = ORDINARY.filter((key) => key !== 'ring');
    expect(left.map((_, i) => drawCard(later, ORDINARY, numbers(WILDCARD_RATE, at(i, left.length))))).toEqual(
      left.map((key) => ({ key, from: 'row' })),
    );
  });

  test('two draws in ten are wildcards: every card left, evenly', () => {
    expect(WILDCARD_RATE).toBe(0.2);
    const left = CARDS.filter((key) => key !== 'ring' && key !== 'snow');
    expect(left.map((_, i) => drawCard(later, ORDINARY, numbers(0.1999, at(i, left.length))))).toEqual(
      left.map((key) => ({ key, from: 'wildcard' })),
    );
  });

  test('every card left once the row’s are all drawn', () => {
    const deck = onlyLeft('snow', 'moire');
    expect(drawCard(deck, ORDINARY, numbers(0.9, 0))).toEqual({ key: 'moire', from: 'rest' });
    expect(drawCard(deck, ORDINARY, numbers(0.9, NEARLY_ONE))).toEqual({ key: 'snow', from: 'rest' });
  });

  test('a draw leaves the deck as it is; only taking the card changes it', () => {
    const deck: DeckState = { opening: true, drawn: ['wave'] };
    drawCard(deck, ORDINARY, numbers(0.9, 0));
    expect(deck).toEqual({ opening: true, drawn: ['wave'] });
    expect(takeCard(deck, 'fog')).toEqual({ opening: true, drawn: ['wave', 'fog'] });
  });
});

describe('the opening round brings the newest patterns early', () => {
  test('half the draws take one of them while any is left; the other half follow the row', () => {
    expect(OPENING_NEWEST_RATE).toBe(0.5);
    expect(NEWEST_PATTERNS.map((_, i) => drawCard(FRESH_DECK, ORDINARY, numbers(0.4999, at(i, 4))))).toEqual(
      ['strings', 'snow', 'fog', 'moonpath'].map((key) => ({ key, from: 'newest' })),
    );
    expect(drawCard(FRESH_DECK, ORDINARY, numbers(0.5, 0))).toEqual({ key: 'ring', from: 'row' });
  });

  test('once they are out, and in every later round, the wildcard is back', () => {
    expect(drawCard({ opening: true, drawn: NEWEST_PATTERNS }, ORDINARY, numbers(0.1999, 0)).from).toBe('wildcard');
    expect(drawCard({ opening: true, drawn: NEWEST_PATTERNS }, ORDINARY, numbers(0.2, 0)).from).toBe('row');
    expect(drawCard({ opening: false, drawn: [] }, ORDINARY, numbers(0.2, 0)).from).toBe('row');
    // The opening ends with its round, before the next card is taken.
    expect(drawCard({ ...fullRound('ring'), opening: true }, ORDINARY, numbers(0.2, 0)).from).toBe('row');
    expect(play(SIZE, () => ORDINARY, seeded(1)).deck.opening).toBe(true);
    expect(play(SIZE + 1, () => ORDINARY, seeded(1)).deck.opening).toBe(false);
  });

  test('over ordinary songs one comes within 3 in most sessions, and all four within 10', () => {
    // By count: 1 − 0.5³ = 87.5%, and at least 4 of 10 even draws = 82.8%.
    const sessions = Array.from({ length: 1000 }, (_, seed) =>
      play(10, () => ORDINARY, seeded(seed)).draws.map((draw) => NEWEST_PATTERNS.includes(draw.key)),
    );
    const share = (ok: (isNew: boolean[]) => boolean) => sessions.filter(ok).length / sessions.length;
    expect(share((isNew) => isNew.slice(0, 3).includes(true))).toBeGreaterThan(0.8);
    expect(share((isNew) => isNew.filter(Boolean).length === NEWEST_PATTERNS.length)).toBeGreaterThan(0.75);
    // The character is not dropped: about half of the first draws follow the row.
    const firstFromRow = share((isNew) => isNew[0] === false);
    expect(firstFromRow).toBeGreaterThan(0.4);
    expect(firstFromRow).toBeLessThan(0.6);
  });
});

describe('how often each pattern comes up', () => {
  test('a round’s first draw, whatever came last: every pattern 4.5% or more, none over 25%', () => {
    // Exact, not sampled: 240 even steps split 16 cards and rows of 1 to 6
    // evenly, and both lanes carry their own weight.
    const STEPS = 240;
    const byRow = new Map<string, { row: readonly VisualizerKey[]; count: number }>();
    for (const row of ROWS) {
      const known = byRow.get(row.join());
      if (known) known.count += 1;
      else byRow.set(row.join(), { row, count: 1 });
    }
    const share = new Map<VisualizerKey, number>();
    for (const last of CARDS) {
      const deck = fullRound(last);
      for (const { row, count } of byRow.values()) {
        for (const [first, rate] of [[0, WILDCARD_RATE], [WILDCARD_RATE, 1 - WILDCARD_RATE]] as const) {
          for (let i = 0; i < STEPS; i += 1) {
            const { key } = drawCard(deck, row, numbers(first, at(i, STEPS)));
            share.set(key, (share.get(key) ?? 0) + (count * rate) / (ROWS.length * SIZE * STEPS));
          }
        }
      }
    }
    expect([...share.values()].reduce((a, b) => a + b, 0)).toBeCloseTo(1, 6);
    for (const key of CARDS) {
      expect([key, (share.get(key) ?? 0) >= 0.045]).toEqual([key, true]);
      expect([key, (share.get(key) ?? 0) <= 0.25]).toEqual([key, true]);
    }
  });

  test('over many rounds the songs’ character still leads: most draws, and part of every pattern’s', () => {
    const songs = seeded(7);
    const { draws } = play(SIZE * 400, () => ROWS[Math.floor(songs() * ROWS.length)]!, seeded(11));
    const fromRow = draws.filter((draw) => draw.from === 'row');
    expect(fromRow.length / draws.length).toBeGreaterThan(0.5);
    // Every pattern comes up 400 times; it must not live on the leftovers alone.
    for (const key of CARDS) {
      expect([key, fromRow.filter((draw) => draw.key === key).length / 400 > 0.2]).toEqual([key, true]);
    }
  });
});

describe('a stored deck', () => {
  test('comes back as it was', () => {
    const { deck } = play(9, () => ORDINARY, seeded(3));
    for (const state of [FRESH_DECK, deck, fullRound('fog')]) {
      expect(parseDeck(JSON.parse(JSON.stringify(state)))).toEqual(state);
    }
  });

  test.each([
    ['nothing', null],
    ['not an object', 'rain'],
    ['no cards', { opening: false }],
    ['no round', { drawn: ['rain'] }],
    ['cards that are no list', { opening: false, drawn: 'rain' }],
    ['the stand-in', { opening: false, drawn: ['bars'] }],
    ['a pattern this build does not have', { opening: false, drawn: ['rain', 'curtain'] }],
    ['a card twice', { opening: false, drawn: ['rain', 'rain'] }],
    ['a card that is no key', { opening: false, drawn: [3] }],
  ])('%s: the fresh deck', (_name, stored) => {
    expect(parseDeck(stored)).toEqual(FRESH_DECK);
  });
});

describe('createPatternDeck: the deck the app holds', () => {
  test('goes on from the stored deck and tells each new state', () => {
    const onTake = jest.fn();
    const deck = createPatternDeck({ random: numbers(0.9, 0), onTake });
    deck.restore({ opening: false, drawn: ['ring'] });
    expect(deck.draw(ORDINARY)).toEqual({ key: 'ripple', from: 'row' });
    // Not taken: the same card is still there.
    expect(deck.draw(ORDINARY).key).toBe('ripple');
    expect(onTake).not.toHaveBeenCalled();
    deck.take('ripple');
    expect(onTake).toHaveBeenCalledWith({ opening: false, drawn: ['ring', 'ripple'] });
    expect(deck.draw(ORDINARY).key).toBe('wave');
  });

  test('a stored deck that loads after a card was taken is ignored', () => {
    const deck = createPatternDeck({ random: numbers(0.9, 0) });
    deck.take('ring');
    deck.restore({ opening: false, drawn: ['ripple'] });
    expect(deck.draw(ORDINARY).key).toBe('ripple');
  });

  test('Math.random is the default source', () => {
    const spy = jest.spyOn(Math, 'random').mockImplementation(numbers(0.5, NEARLY_ONE));
    try {
      expect(createPatternDeck().draw(ORDINARY)).toEqual({ key: ORDINARY[ORDINARY.length - 1], from: 'row' });
      expect(spy).toHaveBeenCalledTimes(2);
    } finally {
      spy.mockRestore();
    }
  });
});
