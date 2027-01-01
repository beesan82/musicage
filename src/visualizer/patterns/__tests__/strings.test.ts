import { earLevelFromDb } from '../../../audio/earLevel';
import { BACK_OPACITY_MAX, lightBudgetOf, PLATE_BACK_OPACITY_MAX, VIZ_GAIN } from '../../discipline';
import { REACH_MAX } from '../../link';
import {
  STRINGS_BEAT_AMP,
  STRINGS_BEAT_LIFE_MS,
  STRINGS_COUNT,
  STRINGS_MAX_WIDTH,
  STRINGS_PLUCK_AMP,
  STRINGS_PLUCK_LIFE_MS,
  stringsAmber,
  stringsAmberOpacity,
  stringsAmplitude,
  stringsBudget,
  stringsFrame,
  stringsGeometry,
  stringsLook,
  stringsNodeAt,
  stringsPick,
  stringsPoints,
  stringsStart,
} from '../strings';
import type { StringsInput, StringsValues } from '../strings';

const AREA = { left: 24, right: 351, top: 60, bottom: 560 };
const SEED = 154;
const LOUD = earLevelFromDb(-45);
const SOFT = earLevelFromDb(-56);
const input = (over: Partial<StringsInput> = {}): StringsInput => ({
  onsetAtMs: 0, low: LOUD, mid: SOFT, confidence: 0.9, silence: 0, gain: VIZ_GAIN, ...over,
});
/** Runs the frames for `ms` with nothing new in the input. */
const rest = (from: StringsValues, ms: number, over: Partial<StringsInput> = {}) => {
  let s = stringsFrame(from, SEED, input({ onsetAtMs: from.onsetSeenAtMs, ...over }), 10);
  for (let t = 10; t < ms; t += 10) s = stringsFrame(s, SEED, input({ onsetAtMs: from.onsetSeenAtMs, ...over }), 10);
  return s;
};

describe('the strings at rest', () => {
  test('thirteen over the whole print area, in order and inside it with room to swing; fixed by the seed', () => {
    const { x, width, ys } = stringsGeometry(SEED, AREA);
    expect([x, width]).toEqual([24, 327]);
    expect(ys).toHaveLength(STRINGS_COUNT);
    const swing = (STRINGS_PLUCK_AMP + STRINGS_BEAT_AMP) * REACH_MAX;
    ys.forEach((y, i) => {
      expect(y - swing).toBeGreaterThan(AREA.top);
      expect(y + swing).toBeLessThan(AREA.bottom);
      if (i > 0) expect(y - ys[i - 1]!).toBeGreaterThan(2 * swing);
    });
    expect(stringsGeometry(SEED, AREA).ys).toEqual(ys);
    expect(stringsGeometry(27, AREA).ys).not.toEqual(ys);
  });

  test('a wider area centres strings of the longest length', () => {
    const { x, width } = stringsGeometry(SEED, { ...AREA, left: 0, right: 600 });
    expect([x, width]).toEqual([104, STRINGS_MAX_WIDTH]);
  });
});

describe('which string a pluck sounds', () => {
  test('the seed’s own sequence, every string in time, never the same twice running', () => {
    const run = (seed: number) => {
      const out: number[] = [];
      for (let i = 0; i < 200; i += 1) out.push(stringsPick(seed, i, out[i - 1] ?? -1));
      return out;
    };
    const first = run(SEED);
    expect(run(SEED)).toEqual(first);
    expect(run(27)).not.toEqual(first);
    expect(new Set(first).size).toBe(STRINGS_COUNT);
    first.forEach((s, i) => {
      expect(s).toBeGreaterThanOrEqual(0);
      expect(s).toBeLessThan(STRINGS_COUNT);
      if (i > 0) expect(s).not.toBe(first[i - 1]);
    });
  });
});

describe('the beat', () => {
  test('a strong beat trembles every string and plucks one', () => {
    const s = stringsFrame(stringsStart(), SEED, input({ onsetAtMs: 1000 }), 16);
    expect(s).toMatchObject({ settled: false, beatAtMs: 0, pluckAtMs: 0, pluckCount: 1, onsetSeenAtMs: 1000 });
    expect(s.pluckString).toBe(stringsPick(SEED, 0, -1));
    // The same onset is not a second beat.
    expect(stringsFrame(s, SEED, input({ onsetAtMs: 1000 }), 16)).toMatchObject({ beatAtMs: 0, pluckCount: 1 });
  });

  test('a beat weaker than the ones before it only trembles', () => {
    let s = stringsFrame(stringsStart(), SEED, input({ onsetAtMs: 1000 }), 16);
    s = rest(s, 1000);
    s = stringsFrame(s, SEED, input({ onsetAtMs: 2000, low: SOFT }), 16);
    expect(s.pluckCount).toBe(1);
    expect(s.beatAtMs).toBe(s.clock);
    s = rest(s, 1000);
    expect(stringsFrame(s, SEED, input({ onsetAtMs: 3000 }), 16).pluckCount).toBe(2);
  });

  test('equal beats at 120 BPM pluck every other one: a pluck runs out before the next', () => {
    let s: StringsValues = stringsStart();
    const plucked: number[] = [];
    for (let beat = 1; beat <= 8; beat += 1) {
      const before = s.pluckCount;
      s = stringsFrame(s, SEED, input({ onsetAtMs: beat * 500 }), 10);
      if (s.pluckCount > before) plucked.push(beat);
      s = rest(s, 490);
    }
    expect(plucked).toEqual([1, 3, 5, 7]);
  });

  test('silence and a beat with no confidence start nothing', () => {
    expect(stringsFrame(stringsStart(), SEED, input({ onsetAtMs: 1000, silence: 1 }), 16)).toMatchObject({
      settled: true, pluckCount: 0, beatAtMs: -1, onsetSeenAtMs: 1000,
    });
    expect(stringsFrame(stringsStart(), SEED, input({ onsetAtMs: 1000, confidence: 0 }), 16).settled).toBe(true);
  });

  test('in silence what moves runs out and the clock stops', () => {
    const s = rest(stringsFrame(stringsStart(), SEED, input({ onsetAtMs: 1000 }), 10), 1000, { silence: 1 });
    expect(s.settled).toBe(true);
    expect(s.clock).toBeGreaterThanOrEqual(STRINGS_PLUCK_LIFE_MS);
    expect(rest(s, 100, { silence: 1 }).clock).toBe(s.clock);
  });

  test('a kime landing plucks once without a beat, but not on top of a pluck just made nor in silence', () => {
    expect(stringsFrame(stringsStart(), SEED, input({ kimeAtMs: 1000 }), 16).pluckCount).toBe(1);
    expect(stringsFrame(stringsStart(), SEED, input({ kimeAtMs: 1000, silence: 1 }), 16).pluckCount).toBe(0);
    const s = stringsFrame(stringsStart(), SEED, input({ onsetAtMs: 1000 }), 16);
    expect(stringsFrame(s, SEED, input({ onsetAtMs: 1000, kimeAtMs: 1100 }), 16).pluckCount).toBe(1);
    expect(stringsFrame(s, SEED, input({ onsetAtMs: 1000, kimeAtMs: 1300 }), 16).pluckCount).toBe(2);
  });

  test('broken readings never break the numbers', () => {
    const s = stringsFrame(
      stringsStart(), SEED,
      input({ onsetAtMs: 1000, low: Number.NaN, mid: Number.NaN, confidence: Number.NaN, reach: Number.NaN }), Number.NaN,
    );
    for (const v of Object.values(s)) if (typeof v === 'number') expect(Number.isFinite(v)).toBe(true);
  });
});

describe('the swing', () => {
  test('about two pixels for the beat, a few more for the pluck, within both at the widest reach; gone at the end', () => {
    for (let t = 0; t <= 1000; t += 5) {
      expect(Math.abs(stringsAmplitude(2, t, 0, REACH_MAX, 0, 5, REACH_MAX))).toBeLessThanOrEqual(STRINGS_BEAT_AMP * REACH_MAX);
      expect(Math.abs(stringsAmplitude(5, t, 0, REACH_MAX, 0, 5, REACH_MAX)))
        .toBeLessThanOrEqual((STRINGS_BEAT_AMP + STRINGS_PLUCK_AMP) * REACH_MAX);
    }
    expect(stringsAmplitude(2, 35, 0, 1, -1, -1, 1)).toBeGreaterThan(0.5);
    expect(stringsAmplitude(3, 35, 0, 1, -1, -1, 1)).toBeLessThan(-0.5);
    expect(Math.abs(stringsAmplitude(2, STRINGS_BEAT_LIFE_MS, 0, 1, -1, -1, 1))).toBe(0);
  });

  test('the ends stay put, the middle swings', () => {
    const points = stringsPoints(24, 300, 100, 4);
    expect(points[0]).toEqual({ x: 24, y: 100 });
    expect(points.at(-1)!.x).toBe(324);
    expect(points.at(-1)!.y).toBeCloseTo(100, 9);
    expect(points[(points.length - 1) / 2]!.y).toBeCloseTo(104, 9);
  });
});

describe('the light', () => {
  test('the node runs from end to end and back on the next pluck', () => {
    expect([stringsNodeAt(0, 1), stringsNodeAt(STRINGS_PLUCK_LIFE_MS, 1)]).toEqual([0, 1]);
    expect([stringsNodeAt(0, 2), stringsNodeAt(STRINGS_PLUCK_LIFE_MS, 2)]).toEqual([1, 0]);
    expect(stringsNodeAt(STRINGS_PLUCK_LIFE_MS / 2, 1)).toBeCloseTo(0.5, 9);
  });

  test.each([['standard', BACK_OPACITY_MAX], ['plate', PLATE_BACK_OPACITY_MAX]] as const)(
    'the plucked string, ink and amber together, keeps under the back cap at %s presence',
    (presence, cap) => {
      const { opacity, peak, nodeOpacity } = stringsLook(presence);
      expect(nodeOpacity).toBeLessThanOrEqual(cap);
      expect(stringsAmberOpacity(0, opacity, peak)).toBeCloseTo(peak, 9);
      for (let t = 0; t <= STRINGS_PLUCK_LIFE_MS; t += 10) {
        const ink = opacity * (1 - stringsAmber(t));
        const amber = stringsAmberOpacity(t, opacity, peak);
        expect(1 - (1 - ink) * (1 - amber)).toBeLessThanOrEqual(cap + 1e-9);
      }
      expect(stringsAmberOpacity(STRINGS_PLUCK_LIFE_MS, opacity, peak)).toBe(0);
      expect(stringsAmberOpacity(-1, opacity, peak)).toBe(0);
    },
  );

  test.each(['standard', 'plate'] as const)('strings, node and flash together add at most +2/255 at %s presence', (presence) => {
    const light = lightBudgetOf(stringsBudget(presence), 375, 667, presence);
    expect(light.ok).toBe(true);
    expect(light.steady255 + light.flash255).toBeLessThanOrEqual(2);
    // One string, a sliver of the screen.
    expect(light.flashFraction).toBeLessThan(0.003);
  });
});
