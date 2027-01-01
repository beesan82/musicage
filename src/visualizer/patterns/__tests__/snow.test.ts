import { earLevelFromDb } from '../../../audio/earLevel';
import { BACK_OPACITY_MAX, lightBudgetOf, PLATE_BACK_OPACITY_MAX, VIZ_GAIN } from '../../discipline';
import {
  SNOW_COUNT,
  SNOW_PACE_MAX,
  SNOW_PACE_MIN,
  SNOW_RADIUS_FAR,
  SNOW_RADIUS_NEAR,
  SNOW_SWAY,
  SNOW_WIND,
  snowAt,
  snowBudget,
  snowFlakes,
  snowPace,
} from '../snow';

const AREA = { left: 24, right: 351, top: 60, bottom: 560 };
const SEED = 154;
const PRESENCES = ['standard', 'plate'] as const;

describe('the flakes', () => {
  test('sixteen, fixed by the seed', () => {
    const flakes = snowFlakes(SEED);
    expect(flakes).toHaveLength(SNOW_COUNT);
    expect(snowFlakes(SEED)).toEqual(flakes);
    expect(snowFlakes(27)).not.toEqual(flakes);
  });

  test('from the farthest to the nearest: larger, softer, faster, fainter, further on the wind', () => {
    for (const seed of [SEED, 27, 0]) {
      const flakes = snowFlakes(seed);
      flakes.forEach((flake, i) => {
        expect(flake.radius).toBeGreaterThanOrEqual(SNOW_RADIUS_FAR);
        expect(flake.radius).toBeLessThanOrEqual(SNOW_RADIUS_NEAR);
        expect(Math.abs(flake.wind)).toBeLessThanOrEqual(SNOW_WIND);
        expect(flake.sway).toBeLessThanOrEqual(SNOW_SWAY);
        if (i === 0) return;
        const farther = flakes[i - 1]!;
        expect(flake.radius).toBeGreaterThan(farther.radius);
        expect(flake.blur / flake.radius).toBeGreaterThan(farther.blur / farther.radius);
        expect(flake.speed).toBeGreaterThan(farther.speed);
        expect(flake.opacity).toBeLessThan(farther.opacity);
        // One wind for them all, never still.
        expect(Math.sign(flake.wind)).toBe(Math.sign(farther.wind));
        expect(Math.abs(flake.wind)).toBeGreaterThan(Math.abs(farther.wind));
      });
    }
  });
});

describe('the fall', () => {
  test('a flake sinks slowly and starts again only out of sight', () => {
    for (const flake of snowFlakes(SEED)) {
      let before = snowAt(flake, AREA, 0);
      let falls = 0;
      for (let t = 50; t <= 180_000; t += 50) {
        const now = snowAt(flake, AREA, t);
        if (now.y < before.y) {
          falls += 1;
          // Its blur's edge is past the foot, then above the head.
          expect(before.y - flake.margin).toBeGreaterThan(AREA.bottom - 2);
          expect(now.y + flake.margin).toBeLessThan(AREA.top + 2);
        } else {
          expect(now.y - before.y).toBeCloseTo(flake.speed * 0.05, 6);
          expect(Math.abs(now.x - before.x)).toBeLessThan(0.5);
        }
        before = now;
      }
      expect(falls).toBeGreaterThan(0);
    }
  });

  test('it stays by the width it falls through, and enters at another place each time', () => {
    const flake = snowFlakes(SEED)[SNOW_COUNT - 1]!;
    const fallMs = ((AREA.bottom - AREA.top + 2 * flake.margin) / flake.speed) * 1000;
    const entries = [1, 2, 3, 4].map((n) => snowAt(flake, AREA, (n - flake.start) * fallMs + 1).x);
    expect(new Set(entries.map((x) => Math.round(x))).size).toBeGreaterThanOrEqual(3);
    const beside = SNOW_WIND / 2 + SNOW_SWAY;
    for (const x of entries) {
      expect(x).toBeGreaterThanOrEqual(AREA.left - beside);
      expect(x).toBeLessThanOrEqual(AREA.right + beside);
    }
  });

  test('without a time, or with a broken one, it stands where it starts', () => {
    const flake = snowFlakes(SEED)[5]!;
    const start = snowAt(flake, AREA, 0);
    expect(snowAt(flake, AREA)).toEqual(start);
    expect(snowAt(flake, AREA, Number.NaN)).toEqual(start);
    expect(snowAt(flake, AREA, -10)).toEqual(start);
  });
});

describe('the pace', () => {
  const run = (from: number, db: number, silence: number, ms: number) => {
    let pace = from;
    for (let t = 0; t < ms; t += 16) pace = snowPace(pace, { energy: earLevelFromDb(db), silence, gain: VIZ_GAIN }, 16);
    return pace;
  };

  test('several times faster for a loud song than for a soft one, never outside its range', () => {
    expect(run(0, -70, 0, 20_000)).toBeCloseTo(SNOW_PACE_MIN, 3);
    expect(run(0, -30, 0, 20_000)).toBeCloseTo(SNOW_PACE_MAX, 3);
    // Build 35's least (1.35 × before it, which could not be seen).
    expect(SNOW_PACE_MAX / SNOW_PACE_MIN).toBeGreaterThanOrEqual(5);
  });

  test('a loud moment shows within a tenth of a second, and a 6 dB swell within a beat', () => {
    expect(run(SNOW_PACE_MIN, -30, 0, 100) - SNOW_PACE_MIN).toBeGreaterThan(0.3);
    // 500 ms of each, as a song at 60 bpm swells. Before build 35 the pace moved about 0.02.
    const soft = run(1, -54.5, 0, 4000);
    expect(run(soft, -48.5, 0, 500) - soft).toBeGreaterThan(0.5);
  });

  test('silence stops it within a few seconds, exactly', () => {
    expect(run(1, -30, 1, 1500)).toBeLessThan(0.05);
    expect(run(1, -30, 1, 5000)).toBe(0);
  });

  test('a broken reading keeps it in range', () => {
    const pace = snowPace(Number.NaN, { energy: Number.NaN, silence: 0, gain: VIZ_GAIN }, 16);
    expect(pace).toBeGreaterThanOrEqual(0);
    expect(pace).toBeLessThanOrEqual(SNOW_PACE_MAX);
  });
});

describe('the light', () => {
  test.each(PRESENCES)('every flake keeps under the back cap at %s presence', (presence) => {
    const cap = presence === 'plate' ? PLATE_BACK_OPACITY_MAX : BACK_OPACITY_MAX;
    for (const seed of [SEED, 27, 0]) {
      for (const { opacity } of snowFlakes(seed, presence)) {
        expect(opacity).toBeGreaterThan(0);
        expect(opacity).toBeLessThanOrEqual(cap);
      }
    }
  });

  test.each(PRESENCES)('the budget covers any seed’s flakes, without a flash, within +2/255 at %s presence', (presence) => {
    const budget = snowBudget(presence);
    for (let seed = 0; seed < 50; seed += 1) {
      const ink = snowFlakes(seed, presence).reduce((sum, f) => sum + Math.PI * f.radius ** 2 * f.opacity, 0);
      expect(ink).toBeLessThanOrEqual(budget.steadyInk);
    }
    const light = lightBudgetOf(budget, 375, 667, presence);
    expect(light).toMatchObject({ ok: true, flash255: 0, flashFraction: 0 });
    expect(light.steady255).toBeLessThanOrEqual(2);
  });
});
