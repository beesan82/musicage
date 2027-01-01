import { earLevelFromDb } from '../../../audio/earLevel';
import { BACK_OPACITY_MAX, lightBudgetOf, PLATE_BACK_OPACITY_MAX, VIZ_GAIN } from '../../discipline';
import {
  MOONPATH_GLINT_MIN,
  MOONPATH_GLINTS_MAX,
  MOONPATH_PACE_MAX,
  MOONPATH_PACE_MIN,
  MOONPATH_ROWS,
  moonpathBudget,
  moonpathFrame,
  moonpathPoints,
  moonpathRows,
  moonpathShimmer,
} from '../moonpath';
import type { MoonpathInput, MoonpathRow, MoonpathValues } from '../moonpath';

const AREA = { left: 24, right: 351, top: 60, bottom: 560 };
const SEED = 154;
const SEEDS = [SEED, 27, 0];
const PRESENCES = ['standard', 'plate'] as const;
const FRAME_MS = 16;

const START: MoonpathValues = { pace: 0, flow: 0, lift: 0, swell: 0, onsetSeenAtMs: 0 };
const SOUND: MoonpathInput = { energy: 0, onsetAtMs: 0, confidence: 1, silence: 0, gain: VIZ_GAIN };
const LOUD: MoonpathInput = { ...SOUND, energy: earLevelFromDb(-30) };

/** The length of light a row shows, px. */
const lengthOf = (row: MoonpathRow, flow?: number, swell?: number) => {
  const points = moonpathPoints(row, flow, swell);
  let sum = 0;
  for (let i = 0; i < points.length; i += 2) sum += points[i + 1]!.x - points[i]!.x;
  return sum;
};
/** The ink × opacity of every row, px². */
const inkOf = (rows: MoonpathRow[], flow?: number, swell?: number) =>
  rows.reduce((sum, row) => sum + lengthOf(row, flow, swell) * row.stroke * row.opacity, 0);
const own = (row: MoonpathRow) => row.glints.filter((g) => !g.extra);

describe('the column', () => {
  test('its rows are fixed by the seed', () => {
    const rows = moonpathRows(SEED, AREA);
    expect(rows).toHaveLength(MOONPATH_ROWS);
    expect(moonpathRows(SEED, AREA)).toEqual(rows);
    expect(moonpathRows(27, AREA)).not.toEqual(rows);
  });

  test('from the head to the foot: lower, wider, thicker, fainter and more broken', () => {
    for (const seed of SEEDS) {
      const rows = moonpathRows(seed, AREA);
      rows.forEach((row, i) => {
        expect(row.y).toBeGreaterThan(AREA.top);
        expect(row.y).toBeLessThan(AREA.bottom);
        if (i === 0) return;
        const above = rows[i - 1]!;
        expect(row.y).toBeGreaterThan(above.y);
        expect(row.stroke).toBeGreaterThan(above.stroke);
        expect(row.opacity).toBeLessThan(above.opacity);
        expect(own(row).length).toBeGreaterThanOrEqual(own(above).length);
      });
      expect(own(rows[0]!)).toHaveLength(1);
      expect(own(rows[MOONPATH_ROWS - 1]!)).toHaveLength(MOONPATH_GLINTS_MAX);
      const spread = (row: MoonpathRow) => {
        const xs = own(row).flatMap((g) => [g.at - g.length / 2, g.at + g.length / 2]);
        return Math.max(...xs) - Math.min(...xs);
      };
      expect(spread(rows[MOONPATH_ROWS - 1]!)).toBeGreaterThan(10 * spread(rows[0]!));
    }
  });

  test('the glints of a row never overlap, the beat’s included', () => {
    for (let seed = 0; seed < 50; seed += 1) {
      for (const row of moonpathRows(seed, AREA)) {
        const sorted = [...row.glints].sort((a, b) => a.at - b.at);
        for (let i = 1; i < sorted.length; i += 1) {
          const a = sorted[i - 1]!;
          const b = sorted[i]!;
          expect(b.at - b.length / 2).toBeGreaterThanOrEqual(a.at + a.length / 2 - 1e-9);
        }
      }
    }
  });
});

describe('the water', () => {
  test('a glint lengthens and shortens slowly, and is never gone', () => {
    for (const row of moonpathRows(SEED, AREA)) {
      for (const { shimmerMs, phase } of row.glints) {
        let before = moonpathShimmer(shimmerMs, phase, 0);
        for (let t = FRAME_MS; t <= 20_000; t += FRAME_MS) {
          const now = moonpathShimmer(shimmerMs, phase, t);
          expect(now).toBeGreaterThanOrEqual(MOONPATH_GLINT_MIN - 1e-9);
          expect(now).toBeLessThanOrEqual(1 + 1e-9);
          expect(Math.abs(now - before)).toBeLessThan(0.03);
          before = now;
        }
      }
    }
  });

  test('without a time, or with a broken one, it stands as the seed has it, without the beat’s glints', () => {
    const row = moonpathRows(SEED, AREA)[20]!;
    const still = moonpathPoints(row, 0, 0);
    expect(still).toHaveLength(2 * own(row).length);
    expect(moonpathPoints(row)).toEqual(still);
    expect(moonpathPoints(row, Number.NaN, Number.NaN)).toEqual(still);
    expect(moonpathPoints(row, -10, -1)).toEqual(still);
  });

  test('it moves several times faster for a loud song than for a soft one, and stops exactly in silence', () => {
    let v = START;
    for (let t = 0; t < 20_000; t += FRAME_MS) v = moonpathFrame(v, SOUND, FRAME_MS);
    expect(v.pace).toBe(MOONPATH_PACE_MIN);
    for (let t = 0; t < 20_000; t += FRAME_MS) v = moonpathFrame(v, LOUD, FRAME_MS);
    expect(v.pace).toBe(MOONPATH_PACE_MAX);
    // Build 35's least (the pace did not know the loudness before it).
    expect(MOONPATH_PACE_MAX / MOONPATH_PACE_MIN).toBeGreaterThanOrEqual(5);
    for (let t = 0; t < 10_000; t += FRAME_MS) v = moonpathFrame(v, { ...SOUND, silence: 1 }, FRAME_MS);
    expect(v).toMatchObject({ pace: 0, lift: 0, swell: 0 });
    expect(moonpathFrame(v, { ...SOUND, silence: 1 }, FRAME_MS)).toEqual(v);
  });

  test('a long frame counts for 50 ms at most, a broken one for nothing', () => {
    const moving = { ...START, pace: MOONPATH_PACE_MIN };
    expect(moonpathFrame(moving, SOUND, 5000).flow).toBeCloseTo(50 * MOONPATH_PACE_MIN, 9);
    expect(moonpathFrame(moving, SOUND, Number.NaN).flow).toBe(0);
    expect(moonpathFrame(moving, SOUND, -16).flow).toBe(0);
  });
});

describe('the beat', () => {
  test('lets a few glints grow at the column’s edges, slowly, and shrink again', () => {
    let v = moonpathFrame(START, { ...SOUND, onsetAtMs: 1000 }, FRAME_MS);
    expect(v.swell).toBeLessThan(0.07);
    let peak = 0;
    for (let t = 0; t < 1000; t += FRAME_MS) {
      v = moonpathFrame(v, { ...SOUND, onsetAtMs: 1000 }, FRAME_MS);
      peak = Math.max(peak, v.swell);
    }
    expect(peak).toBeGreaterThan(0.4);
    for (let t = 0; t < 8000; t += FRAME_MS) v = moonpathFrame(v, { ...SOUND, onsetAtMs: 1000 }, FRAME_MS);
    expect(v.swell).toBe(0);

    const rows = moonpathRows(SEED, AREA);
    const more = inkOf(rows, 0, 1) / inkOf(rows, 0, 0);
    expect(more).toBeGreaterThan(1.03);
    expect(more).toBeLessThan(1.3);
  });

  test('an unsure beat lifts less; one in silence, not at all, and it is not made up for later', () => {
    expect(moonpathFrame(START, { ...SOUND, onsetAtMs: 1000, confidence: 0.3 }, FRAME_MS).lift).toBeCloseTo(0.3, 9);
    expect(moonpathFrame(START, { ...SOUND, onsetAtMs: 1000, confidence: Number.NaN }, FRAME_MS).lift).toBe(0);
    const quiet = moonpathFrame(START, { ...SOUND, onsetAtMs: 1000, silence: 1 }, FRAME_MS);
    expect(quiet).toMatchObject({ lift: 0, onsetSeenAtMs: 1000 });
    expect(moonpathFrame(quiet, { ...SOUND, onsetAtMs: 1000 }, FRAME_MS).lift).toBe(0);
  });

  test('the whole column never blinks, whatever the tempo, at its fastest', () => {
    const rows = moonpathRows(SEED, AREA, 'plate');
    for (const bpm of [70, 110, 180]) {
      const period = 60_000 / bpm;
      let v = START;
      let before = inkOf(rows, 0, 0);
      for (let t = FRAME_MS; t < 20_000; t += FRAME_MS) {
        v = moonpathFrame(v, { ...LOUD, onsetAtMs: 1 + Math.floor(t / period) * period }, FRAME_MS);
        const now = inkOf(rows, v.flow, v.swell);
        // Under 3% a frame, up or down.
        expect(Math.abs(now - before) / before).toBeLessThan(0.03);
        before = now;
      }
    }
  });
});

describe('the light', () => {
  test.each(PRESENCES)('every row keeps under the back cap, no line over 2 px, at %s presence', (presence) => {
    const cap = presence === 'plate' ? PLATE_BACK_OPACITY_MAX : BACK_OPACITY_MAX;
    for (const seed of SEEDS) {
      for (const { opacity, stroke } of moonpathRows(seed, AREA, presence)) {
        expect(opacity).toBeGreaterThan(0);
        expect(opacity).toBeLessThanOrEqual(cap);
        expect(stroke).toBeLessThanOrEqual(2);
      }
    }
  });

  test.each(PRESENCES)('the budget covers any seed’s glints, without a flash, within +2/255 at %s presence', (presence) => {
    const budget = moonpathBudget(presence);
    const widest = { left: 24, right: 416, top: 60, bottom: 860 };
    for (let seed = 0; seed < 50; seed += 1) {
      const ink = moonpathRows(seed, widest, presence).reduce(
        (sum, row) => sum + row.glints.reduce((length, g) => length + g.length, 0) * row.stroke * row.opacity,
        0,
      );
      expect(ink).toBeLessThanOrEqual(budget.steadyInk);
    }
    const light = lightBudgetOf(budget, 375, 667, presence);
    expect(light).toMatchObject({ ok: true, flash255: 0, flashFraction: 0 });
    expect(light.steady255).toBeLessThanOrEqual(2);
  });
});
