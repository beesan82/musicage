import { earLevelFromDb } from '../../audio/earLevel';
import { fnv1a } from '../../direction/hash';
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
  PATTERN_RULES_VERSION,
  PATTERN_TABLE,
  patternCandidates,
  quantize,
} from '../selectPattern';
import type { AcousticClass, AcousticSummary, PatternSample } from '../selectPattern';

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
  const SEEDS = Array.from({ length: 24 }, (_, i) => `架空の人/架空の歌${i}`);

  test('each row of the table is the first match for some realistic summary', () => {
    const rows = new Set(grid.map((s) => PATTERN_TABLE.findIndex((row) => row.when(quantize(s)))));
    expect([...rows].sort((a, b) => a - b)).toEqual(PATTERN_TABLE.map((_, i) => i));
  });

  test('each pattern but `bars` is chosen for some realistic summary and seed; `bars` for none (rules v7)', () => {
    const chosen = new Set<string>();
    for (const s of grid) for (const seed of SEEDS) chosen.add(choosePattern(s, seed));
    expect(chosen.has('rain')).toBe(true);
    expect(chosen.has('lantern')).toBe(true);
    expect(chosen.has('squeeze')).toBe(true);
    expect(chosen.has('moire')).toBe(true);
    expect(chosen.has('suminagashi')).toBe(true);
    expect(chosen.has('shadow')).toBe(true);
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
  const SEEDS = Array.from({ length: 32 }, (_, i) => `架空の人/架空の歌${i}`);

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

  test('`bars` is never a song’s choice, observed or given up', () => {
    for (const c of POSSIBLE) for (const seed of SEEDS) expect(choosePattern(summaryFor(c), seed)).not.toBe('bars');
    for (const seed of SEEDS) expect(fallbackPattern(seed)).not.toBe('bars');
  });

  test('deterministic: the same summary and seed give the same key, one of the row’s candidates', () => {
    for (const c of POSSIBLE) {
      const s = summaryFor(c);
      for (const seed of SEEDS.slice(0, 6)) {
        const key = choosePattern(s, seed);
        expect(choosePattern({ ...s }, seed)).toBe(key);
        expect(patternCandidates(c)).toContain(key);
        expect(key).toBe(patternCandidates(c)[fnv1a(seed) % patternCandidates(c).length]);
      }
    }
  });

  test('the fallback is the last row’s candidate picked by the seed, the same every time', () => {
    const last = PATTERN_TABLE[PATTERN_TABLE.length - 1]!.candidates;
    for (const seed of SEEDS) {
      expect(fallbackPattern(seed)).toBe(last[fnv1a(seed) % last.length]);
      expect(fallbackPattern(seed)).toBe(fallbackPattern(seed));
    }
    // Different seeds reach every candidate of the last row.
    expect(new Set(SEEDS.map(fallbackPattern))).toEqual(new Set(last));
  });

  test('the rules are version 7', () => {
    expect(PATTERN_RULES_VERSION).toBe(7);
  });
});

describe('the table (design spec §9.1), first matching row', () => {
  test.each([
    ['fast, loud and steady', FAST_LOUD_STEADY, ['landscape']],
    // Rules version 4: fast and steady is enough for `landscape`; loudness only narrows the row.
    ['fast and steady, not loud', FAST_STEADY, ['landscape', 'ring']],
    ['the low end leads, steady', LOW_STEADY, ['ripple', 'bars-bold']],
    ['the top leads', BRIGHT, ['stipple', 'ring']],
    // Rewritten for build 15b step 2: `tatewaku` in `curtain`'s place (rules version 3).
    ['a loose beat', LOOSE, ['wave', 'tatewaku']],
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

  test('moire shares only the quiet, balanced, steady mid-tempo row', () => {
    const calm = { ...SLOW_QUIET, bpm: 110, bpmSpread: 0.01, confidence: 0.8 };
    expect(patternCandidates(quantize(calm))).toEqual(['ring', 'ripple', 'wave', 'bars-bold', 'squeeze', 'moire']);
    for (const seed of ['架空の人/架空の歌', '架空の組/架空の小品']) {
      expect(choosePattern(calm, seed)).toBe(choosePattern({ ...calm }, seed));
    }
    expect(patternCandidates(quantize({ ...calm, confidence: 0.45 }))).toEqual(
      ['ring', 'ripple', 'wave', 'bars-bold', 'squeeze'],
    );
  });

  test('slow and quiet: a slow, quiet song with a steady beat gets the tatewaku row', () => {
    const steadySlow = { ...SLOW_QUIET, bpmSpread: 0.01, confidence: 0.8 };
    expect(patternCandidates(quantize(steadySlow))).toEqual(['tatewaku', 'wave', 'rain']);
  });

  test('a slow, quiet, bass-led song with a loose beat shares its row with suminagashi', () => {
    const heavy = { ...SLOW_QUIET, low: ear(-49), mid: ear(-55), high: ear(-66), confidence: 0.2 };
    expect(patternCandidates(quantize(heavy))).toEqual(['wave', 'tatewaku', 'suminagashi']);
    expect(patternCandidates(quantize({ ...heavy, energy: ear(-52) }))).toEqual(['wave', 'tatewaku']);
    expect(patternCandidates(quantize({ ...heavy, low: heavy.mid }))).toEqual(['wave', 'tatewaku']);
    expect(new Set(Array.from({ length: 24 }, (_, i) => choosePattern(heavy, `架空の人/架空の歌${i}`)))).toEqual(
      new Set(['wave', 'tatewaku', 'suminagashi']),
    );
  });

  test('a slow, quiet and bass-led song with a fair beat shares the quiet row with lantern', () => {
    const warm = { ...SLOW_QUIET, low: ear(-49), mid: ear(-55), high: ear(-66), confidence: 0.45, bpmSpread: 0.05 };
    expect(patternCandidates(quantize(warm))).toEqual(['tatewaku', 'wave', 'lantern']);
    expect(patternCandidates(quantize({ ...warm, confidence: 0.8, bpmSpread: 0.01 }))).toEqual(['ripple', 'bars-bold']);
  });

  test('shadow shares the fallback candidates only for bass-led, moderately energetic mid-tempo songs with a fair beat', () => {
    const open = {
      ...SLOW_QUIET, bpm: 110, energy: ear(-52), low: ear(-49), mid: ear(-55), high: ear(-66),
      confidence: 0.45, bpmSpread: 0.05,
    };
    expect(patternCandidates(quantize(open))).toEqual(['ring', 'ripple', 'wave', 'bars-bold', 'squeeze', 'shadow']);
    expect(patternCandidates(quantize({ ...open, bpm: 80, energy: ear(-62) }))).toContain('lantern');
    expect(patternCandidates(quantize({ ...open, bpm: 140, confidence: 0.8, bpmSpread: 0.01 }))).toContain('landscape');
    for (const other of [
      { ...open, bpm: 140 }, { ...open, bpm: 80 }, { ...open, energy: ear(-62) },
      { ...open, energy: ear(-44) }, { ...open, low: open.mid },
      { ...open, confidence: 0.2 }, { ...open, confidence: 0.8, bpmSpread: 0.01 },
    ]) {
      expect(patternCandidates(quantize(other))).not.toContain('shadow');
    }
    for (const seed of ['架空の人/架空の歌', '架空の組/架空の小品']) {
      expect(choosePattern(open, seed)).toBe(choosePattern({ ...open }, seed));
    }
  });

  test('`curtain` and `bars` are in no row; `tatewaku` is in four and `ring` in five (rules v7)', () => {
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

describe('choosePattern: deterministic', () => {
  test('the same summary and seed always give the same pattern', () => {
    for (const s of [FAST_LOUD_STEADY, LOW_STEADY, BRIGHT, LOOSE, PLAIN]) {
      const first = choosePattern(s, '架空の人/架空の歌');
      for (let i = 0; i < 5; i += 1) expect(choosePattern({ ...s }, '架空の人/架空の歌')).toBe(first);
    }
  });

  test('the seed (fnv1a) picks among the row’s candidates', () => {
    const candidates = patternCandidates(quantize(PLAIN));
    for (const seed of ['架空の人/架空の歌', '架空の組/夜の別歌', 'a/b', 'x/y']) {
      expect(choosePattern(PLAIN, seed)).toBe(candidates[fnv1a(seed) % candidates.length]);
    }
    // Different seeds reach more than one candidate.
    const picks = new Set(Array.from({ length: 40 }, (_, i) => choosePattern(PLAIN, `架空の人/歌${i}`)));
    expect(picks.size).toBeGreaterThan(1);
  });

  test('a single-candidate row ignores the seed', () => {
    for (const seed of ['a/b', 'c/d', '架空の人/架空の歌']) expect(choosePattern(FAST_LOUD_STEADY, seed)).toBe('landscape');
  });

  test('summaries in the same classes give the same pattern (quantized, not raw values)', () => {
    const near = { ...BRIGHT, high: ear(-59.5), mid: ear(-55.5), energy: ear(-51) };
    expect(choosePattern(near, 'a/b')).toBe(choosePattern(BRIGHT, 'a/b'));
  });
});

describe('createPatternObserver: the observation window', () => {
  const frames = (ms: number) => Math.round(ms / FRAME_MS);

  test('decides once OBSERVE_AUDIBLE_MS of sound is heard, then keeps that verdict', () => {
    const observer = createPatternObserver('架空の人/架空の歌');
    expect(feed(observer, 0, frames(OBSERVE_AUDIBLE_MS - 200)).status).toBe('observing');
    const verdict = feed(observer, OBSERVE_AUDIBLE_MS - 200, frames(400));
    expect(verdict).toEqual({ status: 'chosen', key: 'landscape' });
    // Later frames of another character do not change it.
    expect(feed(observer, OBSERVE_AUDIBLE_MS + 400, frames(9000), { bpm: 80, energy: 0.01, confidence: 0.1 })).toEqual(verdict);
  });

  test('silent frames do not count toward the window, nor into the summary', () => {
    const observer = createPatternObserver('a/b');
    // 5 s of silence (with values that would read as another class), then sound.
    expect(feed(observer, 0, frames(5000), { silence: true, bpm: 80, energy: 0.01 }).status).toBe('observing');
    expect(feed(observer, 5000, frames(OBSERVE_AUDIBLE_MS - 100)).status).toBe('observing');
    expect(feed(observer, 5000 + OBSERVE_AUDIBLE_MS - 100, frames(200))).toEqual({ status: 'chosen', key: 'landscape' });
  });

  test('gives up when OBSERVE_LIMIT_MS passes without enough sound, with the seed’s fallback, not `bars` (rules v4)', () => {
    for (const seed of ['a/b', '架空の人/架空の歌', '架空の組/夜の別歌']) {
      const observer = createPatternObserver(seed);
      // Sound one frame in three: about a third of the time is heard.
      let verdict = observer.push(sample(0));
      for (let i = 1; i <= frames(OBSERVE_LIMIT_MS) + 5; i += 1) {
        verdict = observer.push(sample(i * FRAME_MS, { silence: i % 3 !== 0 }));
      }
      expect(verdict).toEqual({ status: 'gave-up', key: fallbackPattern(seed) });
      expect(verdict.status === 'gave-up' && verdict.key).not.toBe('bars');
    }
  });

  test('a hitch between frames counts at most 100 ms (a stall is not sound heard)', () => {
    const observer = createPatternObserver('a/b');
    observer.push(sample(0));
    // One frame 9 s later: without the cap this alone would fill the window.
    expect(observer.push(sample(9000)).status).toBe('observing');
  });

  test('the same feature stream and seed give the same pattern every time (a re-recognition observes the same)', () => {
    const run = () => {
      const observer = createPatternObserver('架空の組/夜の別歌');
      let verdict = observer.push(sample(0, { low: 0.15, high: 0.45, bpm: 110, confidence: 0.4 }));
      for (let i = 1; i < frames(OBSERVE_AUDIBLE_MS) + 10; i += 1) {
        verdict = observer.push(
          sample(i * FRAME_MS, { low: 0.15, high: 0.45, bpm: 110 + (i % 3), confidence: 0.4, energy: 0.05 + (i % 7) / 100 }),
        );
      }
      return verdict;
    };
    const first = run();
    expect(first.status).toBe('chosen');
    expect(run()).toEqual(first);
  });
});
