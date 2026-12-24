import { earLevelFromDb } from '../../audio/earLevel';
import { VISUALIZER_KEYS } from '../patterns';
import {
  choosePattern,
  createPatternObserver,
  ENERGY_HIGH_DB,
  ENERGY_LOW_DB,
  fallbackPattern,
  HIGH_LEADS_DB,
  LOW_LEADS_DB,
  OBSERVE_AUDIBLE_MS,
  OBSERVE_LIMIT_MS,
  PATTERN_TABLE,
  patternCandidates,
  quantize,
  WILDCARD_CANDIDATES,
  WILDCARD_RATE,
} from '../selectPattern';
import type { AcousticClass, AcousticSummary, PatternSample, RandomSource } from '../selectPattern';

// Synthetic feature streams only: no audio, no song. Levels are written in
// dBFS and turned into the ear's 0..1 (earLevel.ts), as the device sends them.

const FRAME_MS = 20;
const ear = earLevelFromDb;

/** Levels in dBFS: music at a living-room level, an even spectrum, the top 12 dB under the mids. */
const summary = (over: Partial<AcousticSummary> = {}): AcousticSummary => ({
  bpm: 110,
  bpmSpread: 0.05,
  tempoCoverage: 1,
  confidence: 0.45,
  energy: ear(-52),
  low: ear(-55),
  mid: ear(-55),
  high: ear(-67),
  ...over,
});

const FAST_LOUD_STEADY = summary({ bpm: 140, bpmSpread: 0.01, confidence: 0.8, energy: ear(-42) });
const FAST_STEADY = summary({ bpm: 140, bpmSpread: 0.01, confidence: 0.8, energy: ear(-52) });
const LOW_STEADY = summary({ bpm: 110, bpmSpread: 0.01, confidence: 0.8, low: ear(-49), mid: ear(-55) });
const BRIGHT = summary({ mid: ear(-55), high: ear(-60) });
const LOOSE = summary({ confidence: 0.2, bpmSpread: 0.2 });
const SLOW_QUIET = summary({ bpm: 80, energy: ear(-62) });
const PLAIN = summary();

/** Gives the numbers in turn, over and over. */
const numbers = (...values: number[]): RandomSource => {
  let i = 0;
  return () => values[i++ % values.length]!;
};
/** The lowest first number that is no wildcard, and the highest Math.random can come near. */
const FROM_ROW = WILDCARD_RATE;
const NEARLY_ONE = 1 - Number.EPSILON;
/** A number that picks candidate `i` of `n`. */
const at = (i: number, n: number) => (i + 0.5) / n;
/** What each candidate's even share of the numbers draws when there is no wildcard. */
const rowDraws = (s: AcousticSummary) => {
  const n = patternCandidates(quantize(s)).length;
  return Array.from({ length: n }, (_, i) => choosePattern(s, numbers(FROM_ROW, at(i, n))).key);
};

const sample = (timestampMs: number, over: Partial<PatternSample> = {}): PatternSample => ({
  timestampMs,
  bpm: 140,
  confidence: 0.8,
  energy: ear(-42),
  low: ear(-48),
  mid: ear(-48),
  high: ear(-60),
  silence: false,
  ...over,
});

/** Feeds `count` frames FRAME_MS apart from `from`; returns the last verdict. */
function feed(observer: ReturnType<typeof createPatternObserver>, from: number, count: number, over: Partial<PatternSample> = {}) {
  let verdict = observer.push(sample(from, over));
  for (let i = 1; i < count; i += 1) verdict = observer.push(sample(from + i * FRAME_MS, over));
  return verdict;
}

describe('quantize: the coarse classes', () => {
  test('tempo: fast at 130 BPM and above, slow below 90, unknown without one', () => {
    expect(quantize(summary({ bpm: 130 })).tempo).toBe('fast');
    expect(quantize(summary({ bpm: 129.9 })).tempo).toBe('mid');
    expect(quantize(summary({ bpm: 89.9 })).tempo).toBe('slow');
    expect(quantize(summary({ bpm: null, bpmSpread: null })).tempo).toBe('unknown');
  });

  test('a broken summary still quantizes (never throws, never NaN classes)', () => {
    const c = quantize(summary({ energy: Number.NaN, low: Infinity, mid: -1, high: Number.NaN, confidence: Number.NaN }));
    expect(['low', 'mid', 'high']).toContain(c.energy);
    expect(['low', 'even', 'high']).toContain(c.balance);
    expect(['steady', 'fair', 'loose']).toContain(c.stability);
  });

  test('without a tempo over most of the heard time the beat is loose', () => {
    expect(quantize(summary({ bpmSpread: 0.01, confidence: 0.9, tempoCoverage: 0.2 })).stability).toBe('loose');
  });

  test('energy in dBFS: quiet below −58, loud from −46', () => {
    expect(ENERGY_LOW_DB).toBe(-58);
    expect(ENERGY_HIGH_DB).toBe(-46);
    expect(quantize(summary({ energy: ear(-58.5) })).energy).toBe('low');
    expect(quantize(summary({ energy: ear(-57.5) })).energy).toBe('mid');
    expect(quantize(summary({ energy: ear(-46.5) })).energy).toBe('mid');
    expect(quantize(summary({ energy: ear(-45.5) })).energy).toBe('high');
  });

  test('having sound is not being loud (the 15a review: 0.12 was about −71 dBFS)', () => {
    // A room just above the beat's silence level, and soft music, are quiet.
    expect(quantize(summary({ energy: ear(-70) })).energy).toBe('low');
    expect(quantize(summary({ energy: 0.12 })).energy).toBe('low');
    expect(quantize(summary({ energy: ear(-62) })).energy).toBe('low');
    // Living-room music is in the middle.
    expect(quantize(summary({ energy: ear(-52) })).energy).toBe('mid');
  });

  test('balance in dB against the mid band: the low end leads from +3 dB, the top from −7 dB', () => {
    expect(LOW_LEADS_DB).toBe(3);
    expect(HIGH_LEADS_DB).toBe(-7);
    expect(quantize(summary({ low: ear(-52.5), mid: ear(-55) })).balance).toBe('even');
    expect(quantize(summary({ low: ear(-51.5), mid: ear(-55) })).balance).toBe('low');
    expect(quantize(summary({ high: ear(-62.5), mid: ear(-55) })).balance).toBe('even');
    expect(quantize(summary({ high: ear(-61.5), mid: ear(-55) })).balance).toBe('high');
    // The low end is looked at first.
    expect(quantize(summary({ low: ear(-50), mid: ear(-55), high: ear(-58) })).balance).toBe('low');
    // Nothing above the floor is even.
    expect(quantize(summary({ low: 0, mid: 0, high: 0 })).balance).toBe('even');
  });

  test('a bass-led mix the ear’s square root crowds toward a third each still reads as low (the 15a review)', () => {
    const s = summary({ low: ear(-46), mid: ear(-51), high: ear(-63) });
    // On the ear's own scale the low share is about 0.40, under 15a's 0.45: it read as even.
    expect(s.low / (s.low + s.mid + s.high)).toBeLessThan(0.45);
    expect(quantize(s).balance).toBe('low');
  });
});

describe('every row and every pattern is reachable from realistic summaries (design spec §9.1)', () => {
  // Realistic ranges only: energy from soft to loud listening, bands within
  // the levels music takes in a room, tempos the beat engine reports.
  const TEMPOS = [80, 110, 140];
  const ENERGIES = [-62, -52, -42];
  const BALANCES = [
    { low: -55, mid: -55, high: -67 }, // even, the top well under the mids
    { low: -49, mid: -55, high: -66 }, // bass-led
    { low: -57, mid: -55, high: -59 }, // bright
  ];
  const STABILITIES = [
    { confidence: 0.8, bpmSpread: 0.01 }, // steady
    { confidence: 0.45, bpmSpread: 0.05 }, // fair
    { confidence: 0.2, bpmSpread: 0.15 }, // loose
  ];
  const grid: AcousticSummary[] = [];
  for (const bpm of TEMPOS)
    for (const energy of ENERGIES)
      for (const b of BALANCES)
        for (const st of STABILITIES)
          grid.push(
            summary({ bpm, energy: ear(energy), low: ear(b.low), mid: ear(b.mid), high: ear(b.high), ...st }),
          );

  test('each row of the table is the first match for some realistic summary', () => {
    const rows = new Set(grid.map((s) => PATTERN_TABLE.findIndex((row) => row.when(quantize(s)))));
    expect([...rows].sort((a, b) => a - b)).toEqual(PATTERN_TABLE.map((_, i) => i));
  });

  test('each pattern but `bars` is drawn from the row of some realistic summary; `bars` from none (rules v8)', () => {
    const chosen = new Set<string>();
    for (const s of grid) for (const key of rowDraws(s)) chosen.add(key);
    expect(chosen.has('rain')).toBe(true);
    expect(chosen.has('lantern')).toBe(true);
    expect(chosen.has('squeeze')).toBe(true);
    expect(chosen.has('moire')).toBe(true);
    expect(chosen.has('suminagashi')).toBe(true);
    expect(chosen.has('shadow')).toBe(true);
    expect(chosen.has('strings')).toBe(true);
    expect(chosen.has('snow')).toBe(true);
    expect(chosen.has('fog')).toBe(true);
    expect(chosen.has('moonpath')).toBe(true);
    expect([...chosen].sort()).toEqual(VISUALIZER_KEYS.filter((k) => k !== 'bars').sort());
  });

  test('the classes do not all fall one way: each class value is reached', () => {
    const classes = grid.map(quantize);
    expect(new Set(classes.map((c) => c.energy))).toEqual(new Set(['low', 'mid', 'high']));
    expect(new Set(classes.map((c) => c.balance))).toEqual(new Set(['low', 'even', 'high']));
    expect(new Set(classes.map((c) => c.stability))).toEqual(new Set(['steady', 'fair', 'loose']));
    expect(new Set(classes.map((c) => c.tempo))).toEqual(new Set(['slow', 'mid', 'fast']));
  });
});

describe('every possible combination of classes (rules v4, the bias fix of 2026-12-09)', () => {
  // A summary for each class value, inside the realistic ranges above.
  const TEMPO_OF: Record<AcousticClass['tempo'], number | null> = { slow: 80, mid: 110, fast: 140, unknown: null };
  const ENERGY_OF: Record<AcousticClass['energy'], number> = { low: -62, mid: -52, high: -42 };
  const BALANCE_OF: Record<AcousticClass['balance'], { low: number; mid: number; high: number }> = {
    low: { low: -49, mid: -55, high: -66 },
    even: { low: -55, mid: -55, high: -67 },
    high: { low: -57, mid: -55, high: -59 },
  };
  const STABILITY_OF: Record<AcousticClass['stability'], { confidence: number; bpmSpread: number }> = {
    steady: { confidence: 0.8, bpmSpread: 0.01 },
    fair: { confidence: 0.45, bpmSpread: 0.05 },
    loose: { confidence: 0.2, bpmSpread: 0.15 },
  };
  const summaryFor = (c: AcousticClass): AcousticSummary => {
    const b = BALANCE_OF[c.balance];
    const bpm = TEMPO_OF[c.tempo];
    return summary({
      bpm,
      ...STABILITY_OF[c.stability],
      bpmSpread: bpm === null ? null : STABILITY_OF[c.stability].bpmSpread,
      energy: ear(ENERGY_OF[c.energy]),
      low: ear(b.low),
      mid: ear(b.mid),
      high: ear(b.high),
    });
  };
  // Without a tempo the beat is always loose (quantize), so those are the only impossible ones.
  const POSSIBLE: AcousticClass[] = [];
  for (const tempo of ['slow', 'mid', 'fast', 'unknown'] as const)
    for (const energy of ['low', 'mid', 'high'] as const)
      for (const balance of ['low', 'even', 'high'] as const)
        for (const stability of ['steady', 'fair', 'loose'] as const)
          if (tempo !== 'unknown' || stability === 'loose') POSSIBLE.push({ tempo, energy, balance, stability });

  test('each combination counted as possible is one quantize really gives', () => {
    // 3 tempos × 3 × 3 × 3, and 9 without a tempo (loose only).
    expect(POSSIBLE).toHaveLength(90);
    for (const c of POSSIBLE) expect(quantize(summaryFor(c))).toEqual(c);
    expect(quantize(summaryFor({ tempo: 'unknown', energy: 'mid', balance: 'even', stability: 'loose' })).stability).toBe('loose');
  });

  test('every key but `bars` is a candidate of the first row of some possible combination', () => {
    const reachedBy = new Map<string, AcousticClass[]>();
    for (const c of POSSIBLE) {
      for (const key of patternCandidates(c)) reachedBy.set(key, [...(reachedBy.get(key) ?? []), c]);
    }
    for (const key of VISUALIZER_KEYS.filter((k) => k !== 'bars')) {
      expect([key, (reachedBy.get(key) ?? []).length > 0]).toEqual([key, true]);
    }
    expect(reachedBy.has('bars')).toBe(false);
  });

  test('every row is the first match of some possible combination', () => {
    const rows = new Set(POSSIBLE.map((c) => PATTERN_TABLE.findIndex((row) => row.when(c))));
    expect([...rows].sort((a, b) => a - b)).toEqual(PATTERN_TABLE.map((_, i) => i));
  });

  test('`bars` is never drawn: from a row, by a wildcard, or given up', () => {
    const steps = [0, 0.1, FROM_ROW - 0.001, FROM_ROW, 0.5, 0.9, NEARLY_ONE];
    for (const first of steps) {
      // 1 and NaN are outside Math.random's range: even a broken source gives no `bars`.
      for (const second of [...steps, 1, Number.NaN]) {
        for (const c of POSSIBLE) expect(choosePattern(summaryFor(c), numbers(first, second)).key).not.toBe('bars');
        expect(fallbackPattern(numbers(first, second)).key).not.toBe('bars');
      }
    }
  });

  test('without a wildcard the draw is one of the row’s candidates, each with an even share', () => {
    for (const c of POSSIBLE) expect(rowDraws(summaryFor(c))).toEqual([...patternCandidates(c)]);
  });
});

describe('how often each pattern comes up (rules v8: the owner saw none of the four new ones on build 26)', () => {
  const NEW_KEYS = ['squeeze', 'moire', 'suminagashi', 'shadow', 'strings', 'snow', 'fog', 'moonpath'] as const;
  const ALL: AcousticClass[] = [];
  for (const tempo of ['slow', 'mid', 'fast', 'unknown'] as const)
    for (const energy of ['low', 'mid', 'high'] as const)
      for (const balance of ['low', 'even', 'high'] as const)
        for (const stability of ['steady', 'fair', 'loose'] as const) ALL.push({ tempo, energy, balance, stability });
  // Without a tempo the beat is always loose (quantize): the combinations a summary can really give.
  const POSSIBLE = ALL.filter((c) => c.tempo !== 'unknown' || c.stability === 'loose');

  /** Each combination counts once and its row's candidates share it evenly; the shares sum to 1. */
  const shares = (classes: readonly AcousticClass[]): Map<string, number> => {
    const share = new Map<string, number>();
    for (const c of classes) {
      const candidates = patternCandidates(c);
      for (const key of candidates) share.set(key, (share.get(key) ?? 0) + 1 / candidates.length / classes.length);
    }
    return share;
  };

  test.each([
    ['all 108 combinations of classes', ALL, 108],
    ['the 90 combinations quantize can give', POSSIBLE, 90],
  ] as const)('over %s, each new pattern has 5%% or more and no pattern more than 25%%', (_name, classes, count) => {
    expect(classes).toHaveLength(count);
    const share = shares(classes);
    expect([...share.values()].reduce((a, b) => a + b, 0)).toBeCloseTo(1, 9);
    for (const key of NEW_KEYS) expect([key, (share.get(key) ?? 0) >= 0.05]).toEqual([key, true]);
    for (const [key, value] of share) expect([key, value <= 0.25]).toEqual([key, true]);
    expect(share.has('bars')).toBe(false);
  });

  test('over all 108 combinations every pattern has 5% or more, the older ones too (2026-12-24)', () => {
    // Before, `rain` had 0.6% and `lantern` 0.3%: one narrow row each.
    const share = shares(ALL);
    for (const key of VISUALIZER_KEYS.filter((k) => k !== 'bars')) {
      expect([key, (share.get(key) ?? 0) >= 0.05]).toEqual([key, true]);
    }
    expect(share.get('snow')).toBeCloseTo((16 / 3 + 2 / 4) / 108, 9);
    expect(share.get('rain')).toBeCloseTo((8 / 3 + 2 / 4 + 7 / 3) / 108, 9);
    expect(share.get('fog')).toBeCloseTo((8 / 3 + 12 / 4 + 2 / 4) / 108, 9);
    expect(share.get('lantern')).toBeCloseTo((12 / 4 + 1 / 3 + 3 / 4 + 8 / 6) / 108, 9);
    expect(share.get('moonpath')).toBeCloseTo((3 / 5 + 3 / 3 + 6 / 5 + 3 / 4 + 3 / 4 + 8 / 6) / 108, 9);
  });

  test('no new pattern waits on more than two classes at once', () => {
    // Each of them is a candidate for at least 8 of the 108 combinations
    // (version 7: 1 each for moire, suminagashi and shadow).
    for (const key of NEW_KEYS) {
      const combinations = ALL.filter((c) => patternCandidates(c).includes(key)).length;
      expect([key, combinations >= 8]).toEqual([key, true]);
    }
  });

  test('each new pattern keeps to its side of the songs', () => {
    const where = (key: string) => ALL.filter((c) => patternCandidates(c).includes(key as never));
    // moire: a steady beat only. suminagashi: a loose beat only.
    expect(where('moire').every((c) => c.stability === 'steady')).toBe(true);
    expect(where('suminagashi').every((c) => c.stability === 'loose')).toBe(true);
    // strings: a steady beat at a mid or fast tempo only.
    expect(where('strings').every((c) => c.stability === 'steady' && (c.tempo === 'mid' || c.tempo === 'fast'))).toBe(true);
    // snow: never bass-led, never lively (without a tempo counts as calm); most of its songs are slow or quiet.
    const snowy = where('snow');
    expect(snowy.every((c) => c.balance !== 'low')).toBe(true);
    expect(snowy.some((c) => c.energy !== 'low' && (c.tempo === 'mid' || c.tempo === 'fast'))).toBe(false);
    expect(snowy.filter((c) => c.energy === 'low' || c.tempo === 'slow').length / snowy.length).toBeGreaterThan(0.75);
    // fog: never bass-led; a loose beat, or a slow and quiet song.
    const foggy = where('fog');
    expect(foggy.every((c) => c.balance !== 'low')).toBe(true);
    expect(foggy.every((c) => c.stability === 'loose' || (c.tempo === 'slow' && c.energy === 'low'))).toBe(true);
    // moonpath: bass-led or at a mid tempo, never bright, and in every bass-led song of a mid tempo.
    const moonlit = where('moonpath');
    expect(moonlit.every((c) => c.balance === 'low' || (c.balance === 'even' && c.tempo === 'mid'))).toBe(true);
    expect(moonlit.filter((c) => c.balance === 'low' && c.tempo === 'mid')).toHaveLength(9);
    // shadow: bass-led only.
    expect(where('shadow').every((c) => c.balance === 'low')).toBe(true);
    // squeeze: never for a slow and quiet song, and not for a loose beat.
    expect(where('squeeze').some((c) => c.tempo === 'slow' && c.energy === 'low')).toBe(false);
    expect(where('squeeze').some((c) => c.stability === 'loose' && c.balance !== 'high')).toBe(false);
  });
});

describe('the table (design spec §9.1), first matching row', () => {
  test.each([
    ['fast, loud and steady', FAST_LOUD_STEADY, ['landscape']],
    // Rules version 4: fast and steady is enough for `landscape`; loudness only narrows the row.
    ['fast and steady, not loud', FAST_STEADY, ['landscape', 'strings']],
    // Rules version 8: `shadow` and `moire` join the bass-led, steady row; the mid tempo has its own with `strings`.
    ['the low end leads, steady, slow', { ...LOW_STEADY, bpm: 80 }, ['ripple', 'bars-bold', 'shadow', 'moire', 'moonpath']],
    ['the low end leads, steady, mid tempo', LOW_STEADY, ['ripple', 'shadow', 'moire', 'strings', 'moonpath']],
    // Rules version 8: a bright song that is lively shares its row with `squeeze`.
    ['the top leads, lively', BRIGHT, ['stipple', 'ring', 'squeeze']],
    ['the top leads, quiet', { ...BRIGHT, energy: ear(-62) }, ['stipple', 'ring', 'snow']],
    ['the top leads, a loose beat, quiet', { ...BRIGHT, energy: ear(-62), confidence: 0.2, bpmSpread: 0.2 }, ['rain', 'snow', 'fog']],
    ['the top leads, steady, slow', { ...BRIGHT, bpm: 80, confidence: 0.8, bpmSpread: 0.01 }, ['stipple', 'ring', 'moire']],
    ['the top leads, steady, mid tempo', { ...BRIGHT, confidence: 0.8, bpmSpread: 0.01 }, ['stipple', 'moire', 'strings']],
    ['steady, slow, not quiet', { ...PLAIN, bpm: 80, confidence: 0.8, bpmSpread: 0.01 }, ['moire', 'ring', 'ripple']],
    // Rewritten for build 15b step 2: `tatewaku` in `curtain`'s place (rules version 3).
    // Rules version 8: every loose beat shares its row with `suminagashi`.
    ['a loose beat', LOOSE, ['wave', 'tatewaku', 'suminagashi', 'fog']],
    ['an even balance, a fair beat, quiet', { ...PLAIN, energy: ear(-62) }, ['wave', 'bars-bold', 'rain']],
    ['an even balance, a fair beat, slow', { ...PLAIN, bpm: 80 }, ['wave', 'bars-bold', 'rain']],
    // Rules version 4: no `bars` in the last row.
    ['everything else', PLAIN, ['ring', 'ripple', 'wave', 'bars-bold', 'squeeze']],
  ] as const)('%s', (_name, s, candidates) => {
    expect(patternCandidates(quantize(s))).toEqual(candidates);
  });

  test('`landscape` no longer needs a loud song, but still needs a fast, steady one (rules v4)', () => {
    for (const energy of [-62, -52, -42]) {
      expect(patternCandidates(quantize({ ...FAST_STEADY, energy: ear(energy) }))).toContain('landscape');
    }
    // Fast and loud with a fair beat, or steady but not fast: not the landscape row.
    expect(patternCandidates(quantize({ ...FAST_LOUD_STEADY, confidence: 0.45, bpmSpread: 0.05 }))).not.toContain('landscape');
    expect(patternCandidates(quantize({ ...FAST_LOUD_STEADY, bpm: 120 }))).not.toContain('landscape');
  });

  test('moire goes with a steady beat that is not fast, whatever the energy (rules v8)', () => {
    const calm = { ...SLOW_QUIET, bpm: 110, bpmSpread: 0.01, confidence: 0.8 };
    expect(patternCandidates(quantize(calm))).toEqual(['moire', 'strings', 'moonpath']);
    for (const energy of [-62, -52, -42]) {
      expect(patternCandidates(quantize({ ...calm, energy: ear(energy) }))).toContain('moire');
      expect(patternCandidates(quantize({ ...calm, bpm: 80, energy: ear(energy), low: ear(-49) }))).toContain('moire');
    }
    // A fair beat, or a fast and steady one (the landscape rows): no moire.
    expect(patternCandidates(quantize({ ...calm, confidence: 0.45 }))).toEqual(['wave', 'bars-bold', 'rain']);
    expect(patternCandidates(quantize({ ...calm, bpm: 140 }))).toEqual(['landscape', 'strings']);
  });

  test('slow and quiet: a slow, quiet song with a steady beat gets the tatewaku row', () => {
    const steadySlow = { ...SLOW_QUIET, bpmSpread: 0.01, confidence: 0.8 };
    expect(patternCandidates(quantize(steadySlow))).toEqual(['tatewaku', 'rain', 'snow', 'fog']);
  });

  test('a loose beat shares its row with suminagashi at any tempo and energy; bass-led ones with shadow too (rules v8)', () => {
    const heavy = { ...SLOW_QUIET, low: ear(-49), mid: ear(-55), high: ear(-66), confidence: 0.2 };
    expect(patternCandidates(quantize(heavy))).toEqual(['tatewaku', 'suminagashi', 'shadow', 'lantern']);
    expect(patternCandidates(quantize({ ...heavy, bpm: 140, energy: ear(-42) }))).toEqual(
      ['tatewaku', 'suminagashi', 'shadow', 'lantern'],
    );
    expect(patternCandidates(quantize({ ...heavy, low: heavy.mid }))).toEqual(['wave', 'tatewaku', 'suminagashi', 'fog']);
    // No tempo at all is a loose beat.
    expect(patternCandidates(quantize({ ...heavy, low: heavy.mid, bpm: null, bpmSpread: null }))).toEqual(
      ['wave', 'tatewaku', 'suminagashi', 'fog'],
    );
    // A bright song is looked at first, a fair beat is not loose.
    expect(patternCandidates(quantize({ ...heavy, low: ear(-57), high: ear(-59) }))).not.toContain('suminagashi');
    expect(patternCandidates(quantize({ ...heavy, confidence: 0.45 }))).not.toContain('suminagashi');
    expect(rowDraws(heavy)).toEqual(['tatewaku', 'suminagashi', 'shadow', 'lantern']);
  });

  test('a slow, quiet and bass-led song with a fair beat shares the quiet row with lantern', () => {
    const warm = { ...SLOW_QUIET, low: ear(-49), mid: ear(-55), high: ear(-66), confidence: 0.45, bpmSpread: 0.05 };
    expect(patternCandidates(quantize(warm))).toEqual(['tatewaku', 'wave', 'lantern']);
    expect(patternCandidates(quantize({ ...warm, confidence: 0.8, bpmSpread: 0.01 }))).toEqual(
      ['ripple', 'bars-bold', 'shadow', 'moire', 'moonpath'],
    );
  });

  test('shadow goes with a bass-led song at any tempo, energy and beat, but for the landscape and lantern rows (rules v8)', () => {
    const open = {
      ...SLOW_QUIET, bpm: 110, energy: ear(-52), low: ear(-49), mid: ear(-55), high: ear(-66),
      confidence: 0.45, bpmSpread: 0.05,
    };
    expect(patternCandidates(quantize(open))).toEqual(['shadow', 'squeeze', 'lantern', 'moonpath']);
    // Off the mid tempo the row is the wider one; a loose beat at a mid tempo has its own.
    expect(patternCandidates(quantize({ ...open, bpm: 140 }))).toEqual(
      ['shadow', 'ripple', 'bars-bold', 'squeeze', 'lantern', 'moonpath'],
    );
    expect(patternCandidates(quantize({ ...open, confidence: 0.2 }))).toEqual(['suminagashi', 'shadow', 'lantern', 'moonpath']);
    for (const other of [
      { ...open, bpm: 140 }, { ...open, bpm: 80 }, { ...open, energy: ear(-62) }, { ...open, energy: ear(-44) },
      { ...open, confidence: 0.2 }, { ...open, confidence: 0.8, bpmSpread: 0.01 },
    ]) {
      expect(patternCandidates(quantize(other))).toContain('shadow');
    }
    expect(patternCandidates(quantize({ ...open, bpm: 80, energy: ear(-62) }))).toEqual(['tatewaku', 'wave', 'lantern']);
    expect(patternCandidates(quantize({ ...open, bpm: 140, confidence: 0.8, bpmSpread: 0.01 }))).toEqual(['landscape', 'strings']);
    // Not bass-led: no shadow.
    expect(patternCandidates(quantize({ ...open, low: open.mid }))).not.toContain('shadow');
  });

  test('`curtain` and `bars` are in no row; `tatewaku` is in four and `ring` in five (rules v8)', () => {
    const rowsWith = (key: string) => PATTERN_TABLE.filter((row) => (row.candidates as readonly string[]).includes(key)).length;
    expect(rowsWith('curtain')).toBe(0);
    expect(rowsWith('bars')).toBe(0);
    expect(rowsWith('tatewaku')).toBe(4);
    expect(rowsWith('ring')).toBe(5);
  });

  test('every candidate is a known pattern', () => {
    for (const s of [FAST_LOUD_STEADY, FAST_STEADY, LOW_STEADY, BRIGHT, LOOSE, SLOW_QUIET, PLAIN]) {
      for (const key of patternCandidates(quantize(s))) expect(VISUALIZER_KEYS).toContain(key);
    }
  });
});

describe('the draw (owner’s instruction of 2026-12-23: more randomness)', () => {
  const LAST = PATTERN_TABLE[PATTERN_TABLE.length - 1]!.candidates;

  test('two draws in ten are wildcards: below WILDCARD_RATE, not at it', () => {
    expect(WILDCARD_RATE).toBe(0.2);
    for (const drawWith of [(r: RandomSource) => choosePattern(FAST_LOUD_STEADY, r), fallbackPattern]) {
      expect(drawWith(numbers(0, 0)).wildcard).toBe(true);
      expect(drawWith(numbers(0.1999, 0)).wildcard).toBe(true);
      expect(drawWith(numbers(0.2, 0)).wildcard).toBe(false);
      expect(drawWith(numbers(NEARLY_ONE, 0)).wildcard).toBe(false);
    }
  });

  test('a wildcard ignores the row and draws evenly from every pattern but `bars`', () => {
    const everything = VISUALIZER_KEYS.filter((k) => k !== 'bars');
    expect(WILDCARD_CANDIDATES).toEqual(everything);
    const n = everything.length;
    // The row of this summary is `landscape` alone.
    expect(patternCandidates(quantize(FAST_LOUD_STEADY))).toEqual(['landscape']);
    expect(everything.map((_, i) => choosePattern(FAST_LOUD_STEADY, numbers(0, at(i, n))).key)).toEqual(everything);
    expect(everything.map((_, i) => fallbackPattern(numbers(0, at(i, n))).key)).toEqual(everything);
  });

  test('without a wildcard the fallback draws from the last row', () => {
    const n = LAST.length;
    expect(LAST.map((_, i) => fallbackPattern(numbers(FROM_ROW, at(i, n))))).toEqual(
      LAST.map((key) => ({ key, wildcard: false })),
    );
  });

  test('summaries in the same classes have the same candidates (quantized, not raw values)', () => {
    const near = { ...BRIGHT, high: ear(-59.5), mid: ear(-55.5), energy: ear(-51) };
    expect(rowDraws(near)).toEqual(rowDraws(BRIGHT));
  });

  test('Math.random is the default source', () => {
    const spy = jest.spyOn(Math, 'random').mockImplementation(numbers(0.5, NEARLY_ONE));
    try {
      const expected = { key: LAST[LAST.length - 1], wildcard: false };
      expect(choosePattern(PLAIN)).toEqual(expected);
      expect(fallbackPattern()).toEqual(expected);
      expect(spy).toHaveBeenCalledTimes(4);
    } finally {
      spy.mockRestore();
    }
  });
});

describe('createPatternObserver: the observation window', () => {
  const frames = (ms: number) => Math.round(ms / FRAME_MS);

  test('decides once OBSERVE_AUDIBLE_MS of sound is heard, then keeps that verdict', () => {
    const random = jest.fn(numbers(FROM_ROW, 0));
    const observer = createPatternObserver(random);
    expect(feed(observer, 0, frames(OBSERVE_AUDIBLE_MS - 200)).status).toBe('observing');
    const verdict = feed(observer, OBSERVE_AUDIBLE_MS - 200, frames(400));
    expect(verdict).toEqual({ status: 'chosen', key: 'landscape', wildcard: false });
    // Later frames of another character do not change it, nor draw again.
    expect(feed(observer, OBSERVE_AUDIBLE_MS + 400, frames(9000), { bpm: 80, energy: 0.01, confidence: 0.1 })).toEqual(verdict);
    expect(random).toHaveBeenCalledTimes(2);
  });

  test('silent frames do not count toward the window, nor into the summary', () => {
    const observer = createPatternObserver(numbers(FROM_ROW, 0));
    // 5 s of silence (with values that would read as another class), then sound.
    expect(feed(observer, 0, frames(5000), { silence: true, bpm: 80, energy: 0.01 }).status).toBe('observing');
    expect(feed(observer, 5000, frames(OBSERVE_AUDIBLE_MS - 100)).status).toBe('observing');
    expect(feed(observer, 5000 + OBSERVE_AUDIBLE_MS - 100, frames(200))).toEqual({
      status: 'chosen', key: 'landscape', wildcard: false,
    });
  });

  test('gives up when OBSERVE_LIMIT_MS passes without enough sound, with the fallback’s draw, wildcards included', () => {
    for (const [first, second] of [[FROM_ROW, 0], [0.9, NEARLY_ONE], [0, NEARLY_ONE]] as const) {
      const observer = createPatternObserver(numbers(first, second));
      // Sound one frame in three: about a third of the time is heard.
      let verdict = observer.push(sample(0));
      for (let i = 1; i <= frames(OBSERVE_LIMIT_MS) + 5; i += 1) {
        verdict = observer.push(sample(i * FRAME_MS, { silence: i % 3 !== 0 }));
      }
      expect(verdict).toEqual({ status: 'gave-up', ...fallbackPattern(numbers(first, second)) });
    }
  });

  test('a hitch between frames counts at most 100 ms (a stall is not sound heard)', () => {
    const observer = createPatternObserver();
    observer.push(sample(0));
    // One frame 9 s later: without the cap this alone would fill the window.
    expect(observer.push(sample(9000)).status).toBe('observing');
  });

  test('the same feature stream observed again is drawn again: other numbers, another pattern', () => {
    const random = numbers(0.5, 0, 0.5, NEARLY_ONE);
    const run = () => {
      const observer = createPatternObserver(random);
      let verdict = observer.push(sample(0, { low: 0.15, high: 0.45, bpm: 110, confidence: 0.4 }));
      for (let i = 1; i < frames(OBSERVE_AUDIBLE_MS) + 10; i += 1) {
        verdict = observer.push(
          sample(i * FRAME_MS, { low: 0.15, high: 0.45, bpm: 110 + (i % 3), confidence: 0.4, energy: 0.05 + (i % 7) / 100 }),
        );
      }
      return verdict;
    };
    // Quiet, an even balance, a fair beat: the row's first candidate, then its last.
    expect(run()).toEqual({ status: 'chosen', key: 'wave', wildcard: false });
    expect(run()).toEqual({ status: 'chosen', key: 'rain', wildcard: false });
  });
});
