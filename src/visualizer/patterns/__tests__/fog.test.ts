import { earLevelFromDb } from '../../../audio/earLevel';
import { BACK_OPACITY_MAX, lightBudgetOf, PLATE_BACK_OPACITY_MAX, steadyLightMax, VIZ_GAIN } from '../../discipline';
import {
  FOG_BANK_GRADIENT,
  FOG_BANKS,
  FOG_DENSITY_MIN,
  FOG_LAYERS,
  FOG_MOON_GRADIENT,
  FOG_PACE_MAX,
  FOG_PACE_MIN,
  fogAt,
  fogBudget,
  fogDensity,
  fogField,
  fogLayers,
  fogLook,
  fogMoon,
  fogPace,
} from '../fog';

const AREA = { left: 24, right: 351, top: 60, bottom: 560 };
const SEED = 154;
const SEEDS = [SEED, 27, 0];
const PRESENCES = ['standard', 'plate'] as const;

describe('the bands', () => {
  test('four of two banks, fixed by the seed', () => {
    const layers = fogLayers(SEED, AREA);
    expect(layers).toHaveLength(FOG_LAYERS);
    for (const { banks } of layers) expect(banks).toHaveLength(FOG_BANKS);
    expect(fogLayers(SEED, AREA)).toEqual(layers);
    expect(fogLayers(27, AREA)).not.toEqual(layers);
  });

  test('each lower than the last, faster and fainter, all on one wind', () => {
    for (const seed of SEEDS) {
      const layers = fogLayers(seed, AREA);
      layers.forEach((layer, i) => {
        if (i === 0) return;
        const farther = layers[i - 1]!;
        expect(layer.opacity).toBeLessThan(farther.opacity);
        expect(Math.min(...layer.banks.map((b) => b.y))).toBeGreaterThan(Math.max(...farther.banks.map((b) => b.y)));
        const speed = layer.banks[0]!.speed;
        const before = farther.banks[0]!.speed;
        expect(Math.abs(speed)).toBeGreaterThan(Math.abs(before));
        expect(Math.sign(speed)).toBe(Math.sign(before));
        for (const bank of layer.banks) expect(bank.speed).toBe(speed);
      });
    }
  });

  test.each([500, 700, 200])('the lower half stays black in a print area %i px high', (height) => {
    const area = { ...AREA, bottom: AREA.top + height };
    const middle = area.top + height / 2;
    for (const seed of SEEDS) {
      for (const { banks } of fogLayers(seed, area)) {
        for (const { y, radiusY } of banks) expect(y + radiusY).toBeLessThan(middle);
      }
      const moon = fogMoon(seed, area);
      expect(moon.y + moon.radius).toBeLessThanOrEqual(middle + 1e-9);
    }
  });

  test('the moon stands inside the print area, at a place the seed gives', () => {
    for (const seed of SEEDS) {
      const { x } = fogMoon(seed, AREA);
      expect(x).toBeGreaterThan(AREA.left);
      expect(x).toBeLessThan(AREA.right);
      expect(fogMoon(seed, AREA)).toEqual(fogMoon(seed, AREA));
    }
  });
});

describe('the drift', () => {
  test('a bank moves slowly and evenly, and turns round only out of sight', () => {
    for (const { banks } of fogLayers(SEED, AREA)) {
      for (const bank of banks) {
        let before = fogAt(bank, AREA.left, 0);
        let turns = 0;
        for (let t = 50; t <= 200_000; t += 50) {
          const now = fogAt(bank, AREA.left, t);
          if (Math.abs(now - before) > bank.span / 2) {
            turns += 1;
            for (const x of [before, now]) {
              expect(x + bank.radiusX < AREA.left + 1 || x - bank.radiusX > AREA.right - 1).toBe(true);
            }
          } else {
            expect(now - before).toBeCloseTo(bank.speed * 0.05, 6);
          }
          before = now;
        }
        expect(turns).toBeGreaterThan(0);
      }
    }
  });

  test('the two banks of a band stay at least the area’s width apart', () => {
    for (const { banks } of fogLayers(SEED, AREA)) {
      for (let t = 0; t <= 200_000; t += 970) {
        const [a, b] = banks.map((bank) => fogAt(bank, AREA.left, t));
        expect(Math.abs(a! - b!)).toBeGreaterThanOrEqual(AREA.right - AREA.left);
      }
    }
  });

  test('without a time, or with a broken one, it stands where it starts', () => {
    const bank = fogLayers(SEED, AREA)[2]!.banks[1]!;
    const start = fogAt(bank, AREA.left, 0);
    expect(fogAt(bank, AREA.left)).toBe(start);
    expect(fogAt(bank, AREA.left, Number.NaN)).toBe(start);
    expect(fogAt(bank, AREA.left, -10)).toBe(start);
  });

  test('it crosses the whole screen at the print area’s heights', () => {
    expect(fogField(AREA, 375)).toEqual({ left: 0, right: 375, top: AREA.top, bottom: AREA.bottom });
  });

  test('it drifts several times faster for a loud song than for a soft one, and stops exactly in silence', () => {
    const run = (from: number, db: number, silence: number, ms: number) => {
      let pace = from;
      for (let t = 0; t < ms; t += 16) {
        pace = fogPace(pace, { energy: earLevelFromDb(db), silence, gain: VIZ_GAIN }, 16);
      }
      return pace;
    };
    expect(run(0, -70, 0, 20_000)).toBeCloseTo(FOG_PACE_MIN, 3);
    expect(run(0, -30, 0, 20_000)).toBeCloseTo(FOG_PACE_MAX, 3);
    // Build 35's least (the pace did not know the loudness before it).
    expect(FOG_PACE_MAX / FOG_PACE_MIN).toBeGreaterThanOrEqual(5);
    expect(run(FOG_PACE_MIN, -30, 0, 250) - FOG_PACE_MIN).toBeGreaterThan(1);
    expect(run(1, -30, 1, 1500)).toBeLessThan(0.05);
    expect(run(1, -30, 1, 5000)).toBe(0);
    expect(run(Number.NaN, -30, 0, 16)).toBeGreaterThanOrEqual(0);
  });
});

describe('the density', () => {
  const run = (from: number, db: number, silence: number, ms: number) => {
    let density = from;
    for (let t = 0; t < ms; t += 16) {
      density = fogDensity(density, { energy: earLevelFromDb(db), silence, gain: VIZ_GAIN }, 16);
    }
    return density;
  };

  test('clearly thicker for a loud song than for a soft one, never outside its range', () => {
    // Build 35's least (0.8 before it).
    expect(FOG_DENSITY_MIN).toBeLessThanOrEqual(0.6);
    expect(run(0, -70, 0, 30_000)).toBeCloseTo(FOG_DENSITY_MIN, 3);
    expect(run(0, -30, 0, 30_000)).toBeCloseTo(1, 3);
    expect(run(1, -30, 1, 30_000)).toBe(FOG_DENSITY_MIN);
  });

  test('a loud moment as long as a beat’s flash is no flash', () => {
    expect(run(FOG_DENSITY_MIN, -30, 0, 120) - FOG_DENSITY_MIN).toBeLessThan(0.1);
  });

  test('a broken reading keeps it in range', () => {
    const density = fogDensity(Number.NaN, { energy: Number.NaN, silence: 0, gain: VIZ_GAIN }, 16);
    expect(density).toBeGreaterThanOrEqual(FOG_DENSITY_MIN);
    expect(density).toBeLessThanOrEqual(1);
  });
});

describe('the light', () => {
  /** The alpha a gradient has at `r` (0 its centre, 1 its edge). */
  const alphaAt = ({ colors, positions }: typeof FOG_BANK_GRADIENT, r: number) => {
    const alphas = colors.map((c) => Number(/([\d.]+)\)$/.exec(c)![1]));
    const i = positions.findIndex((p) => p >= r);
    if (i < 0) return 0;
    if (i === 0) return alphas[0]!;
    const share = (r - positions[i - 1]!) / (positions[i]! - positions[i - 1]!);
    return alphas[i - 1]! + (alphas[i]! - alphas[i - 1]!) * share;
  };

  test.each(PRESENCES)('what is drawn stays under the back cap and within the budget at %s presence', (presence) => {
    // The widest screen the budget counts with, sampled every STEP px at full density.
    const area = { left: 0, right: 440, top: 60, bottom: 560 };
    const STEP = 4;
    const cap = presence === 'plate' ? PLATE_BACK_OPACITY_MAX : BACK_OPACITY_MAX;
    const budget = fogBudget(presence).steadyInk;
    const { moon: moonOpacity } = fogLook(presence);
    for (const seed of SEEDS) {
      const moon = fogMoon(seed, area);
      const layers = fogLayers(seed, area, presence);
      for (const t of [0, 20_000, 60_000]) {
        let ink = 0;
        let peak = 0;
        for (let x = area.left + STEP / 2; x < area.right; x += STEP) {
          for (let y = area.top + STEP / 2; y < area.bottom; y += STEP) {
            const light = [moonOpacity * alphaAt(FOG_MOON_GRADIENT, Math.hypot(x - moon.x, y - moon.y) / moon.radius)];
            for (const { banks, opacity } of layers) {
              for (const bank of banks) {
                const dx = (x - fogAt(bank, area.left, t)) / bank.radiusX;
                light.push(opacity * alphaAt(FOG_BANK_GRADIENT, Math.hypot(dx, (y - bank.y) / bank.radiusY)));
              }
            }
            ink += light.reduce((sum, a) => sum + a, 0) * STEP ** 2;
            peak = Math.max(peak, 1 - light.reduce((dark, a) => dark * (1 - a), 1));
          }
        }
        expect(peak).toBeLessThanOrEqual(cap);
        expect(ink).toBeLessThanOrEqual(budget);
        // The bound is no idle one: most of it is really drawn.
        expect(ink).toBeGreaterThan(budget * 0.5);
      }
    }
  });

  test.each(PRESENCES)('the budget has no flash and keeps to the steady cap at %s presence', (presence) => {
    const light = lightBudgetOf(fogBudget(presence), 375, 667, presence);
    expect(light).toMatchObject({ ok: true, flash255: 0, flashFraction: 0 });
    expect(light.steady255).toBeGreaterThan(0);
    expect(light.steady255).toBeLessThanOrEqual(steadyLightMax(presence));
  });
});
