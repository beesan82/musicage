import { earLevelFromDb } from '../../../audio/earLevel';
import { BACK_OPACITY_MAX, lightBudgetOf, VIZ_GAIN } from '../../discipline';
import {
  LANDSCAPE_CONTOURS,
  LANDSCAPE_KICK_BOOST,
  LANDSCAPE_RIDGE_RATIOS,
  LANDSCAPE_SPEED_MAX,
  LANDSCAPE_SPEED_MIN,
  landscapeBaseSpeed,
  landscapeBudget,
  landscapeContour,
  landscapeContourDepth,
  landscapeFrame,
  landscapeHorizonY,
  landscapeRays,
  landscapeRidgeOffset,
} from '../landscape';

const LOUD = earLevelFromDb(-38);
const AREAS = [
  { left: 24, right: 351, top: 75, bottom: 510 },
  { left: 24, right: 366, top: 75, bottom: 605 },
  { left: 24, right: 406, top: 80, bottom: 690 },
];
const AREA = AREAS[1]!;

type State = Parameters<typeof landscapeFrame>[0];
const START: State = { speed: 0, boost: 0, travel: 0, onsetSeenAtMs: 0, lastKickAtMs: 0, started: false };

/** Runs `ms` of frames of `dtMs`, with onsets at the given times. */
function run(
  ms: number,
  opts: { energy?: number; silence?: number; onsets?: number[]; low?: number; dtMs?: number; from?: State; t0?: number } = {},
) {
  const dt = opts.dtMs ?? 16;
  let s = opts.from ?? START;
  let onset = s.onsetSeenAtMs;
  const t0 = opts.t0 ?? 0;
  let settled = false;
  for (let t = t0 + dt; t <= t0 + ms; t += dt) {
    for (const o of opts.onsets ?? []) if (o <= t && o > onset) onset = o;
    const f = landscapeFrame(
      s,
      { energy: opts.energy ?? 0, low: opts.low ?? LOUD, onsetAtMs: onset, silence: opts.silence ?? 0, gain: VIZ_GAIN },
      dt,
    );
    settled = f.settled;
    s = f;
  }
  return { ...s, settled };
}

describe('`landscape`, the skeleton (design spec §9.1, §9.5 step 4: speed only)', () => {
  test('with sound, even at no energy, a contour runs from the horizon to the foot in 3 s at most', () => {
    expect(landscapeBaseSpeed(0)).toBeCloseTo(1 / 3, 9);
    const r = run(1000, { energy: 0, dtMs: 20 });
    expect(r.speed).toBeGreaterThanOrEqual(LANDSCAPE_SPEED_MIN);
    expect(r.travel).toBeGreaterThanOrEqual(1 / 3 - 1e-9);
  });

  test('at full energy one pass takes about 0.7 s', () => {
    const r = run(3000, { energy: LOUD });
    expect(1 / r.speed).toBeGreaterThan(0.6);
    expect(1 / r.speed).toBeLessThan(0.8);
    expect(r.speed).toBeLessThanOrEqual(LANDSCAPE_SPEED_MAX);
  });

  test('it starts at its base when the pattern comes on, not from a standstill', () => {
    const first = landscapeFrame(START, { energy: LOUD, low: 0, onsetAtMs: 0, silence: 0, gain: VIZ_GAIN }, 16);
    expect(first.speed).toBeCloseTo(LANDSCAPE_SPEED_MAX, 9);
    expect(first.started).toBe(true);
  });

  test('the speed follows the energy in about 300 ms', () => {
    const slow = run(3000, { energy: 0 });
    const after300 = run(300, { energy: LOUD, from: slow });
    const share = (after300.speed - slow.speed) / (LANDSCAPE_SPEED_MAX - slow.speed);
    expect(share).toBeGreaterThan(0.55);
    expect(share).toBeLessThan(0.72);
  });

  test('a kick pushes the land on by about 60 %, gone within 400 ms', () => {
    const cruising = run(3000, { energy: 0, t0: 0 });
    const step = (from: State, onsetAtMs: number) =>
      landscapeFrame(from, { energy: 0, low: LOUD, onsetAtMs, silence: 0, gain: VIZ_GAIN }, 16);
    const plain = step(cruising, 0);
    const kicked = step(cruising, 3010);
    expect(kicked.boost).toBe(LANDSCAPE_KICK_BOOST);
    const ratio = (kicked.travel - cruising.travel) / (plain.travel - cruising.travel);
    expect(ratio).toBeGreaterThan(1.5);
    expect(ratio).toBeLessThan(1.7);
    // 400 ms later the push is under 10 %.
    const later = run(400, { energy: 0, from: kicked, t0: 3016 });
    const a = landscapeFrame(later, { energy: 0, low: LOUD, onsetAtMs: 3010, silence: 0, gain: VIZ_GAIN }, 16);
    const b = landscapeFrame({ ...later, boost: 0 }, { energy: 0, low: LOUD, onsetAtMs: 3010, silence: 0, gain: VIZ_GAIN }, 16);
    expect((a.travel - later.travel) / (b.travel - later.travel)).toBeLessThan(1.1);
  });

  test('a soft low band or silence brings no push', () => {
    const cruising = run(1000, { energy: 0 });
    const soft = landscapeFrame(cruising, { energy: 0, low: earLevelFromDb(-66), onsetAtMs: 1010, silence: 0, gain: VIZ_GAIN }, 16);
    expect(soft.boost).toBeLessThan(LANDSCAPE_KICK_BOOST);
    const silent = landscapeFrame(cruising, { energy: 0, low: LOUD, onsetAtMs: 1010, silence: 1, gain: VIZ_GAIN }, 16);
    expect(silent.boost).toBe(0);
  });

  test('in silence it slows to a stop within 1.5 s and the land stays where it is', () => {
    const running = run(2000, { energy: LOUD });
    const stopped = run(1500, { energy: LOUD, silence: 1, from: running });
    expect(stopped.speed).toBe(0);
    expect(stopped.travel).toBeGreaterThan(running.travel);
    const still = landscapeFrame(stopped, { energy: LOUD, low: LOUD, onsetAtMs: 0, silence: 1, gain: VIZ_GAIN }, 16);
    expect(still.travel).toBe(stopped.travel);
    expect(still.settled).toBe(true);
    // The land is not gone: its contours are still where they stopped.
    const c = landscapeContour(landscapeContourDepth(stopped.travel, 3), AREA);
    expect(c.width).toBeGreaterThan(0);
  });

  test('when sound comes back it moves at once, at no less than the slowest', () => {
    const stopped = run(3000, { silence: 1, from: run(1000, { energy: LOUD }) });
    expect(stopped.speed).toBe(0);
    const back = landscapeFrame(stopped, { energy: 0, low: 0, onsetAtMs: 0, silence: 0, gain: VIZ_GAIN }, 16);
    expect(back.speed).toBeGreaterThanOrEqual(LANDSCAPE_SPEED_MIN);
    expect(back.travel).toBeGreaterThan(stopped.travel);
  });

  test('a late frame counts as 50 ms; no time changes nothing; broken state starts clean', () => {
    const s = run(1000, { energy: LOUD });
    const input = { energy: LOUD, low: 0, onsetAtMs: 0, silence: 0, gain: VIZ_GAIN };
    expect(landscapeFrame(s, input, 5000).travel).toBeCloseTo(landscapeFrame(s, input, 50).travel, 12);
    expect(landscapeFrame(s, input, 0).travel).toBe(s.travel);
    expect(landscapeFrame(s, input, Number.NaN).travel).toBe(s.travel);
    const broken = landscapeFrame({ ...s, travel: Number.NaN, speed: Infinity, boost: Number.NaN }, input, 16);
    expect(Number.isFinite(broken.travel)).toBe(true);
    expect(broken.speed).toBeLessThanOrEqual(LANDSCAPE_SPEED_MAX);
  });

  test('the contours: born faint at the horizon, opening out and darkening toward the foot, and moving with travel', () => {
    const yH = landscapeHorizonY(AREA);
    expect(yH).toBeCloseTo(AREA.bottom - (AREA.bottom - AREA.top) / 3, 9);
    const depths = [0, 0.2, 0.4, 0.6, 0.8, 0.99];
    const ys = depths.map((d) => landscapeContour(d, AREA).y);
    const gaps = ys.slice(1).map((y, i) => y - ys[i]!);
    for (let i = 1; i < gaps.length; i += 1) expect(gaps[i]!).toBeGreaterThan(gaps[i - 1]!);
    expect(landscapeContour(0, AREA).opacity).toBeLessThan(landscapeContour(0.9, AREA).opacity);
    expect(landscapeContour(0.999, AREA).opacity).toBeLessThanOrEqual(BACK_OPACITY_MAX);
    // Every contour moves when the land does.
    for (let n = 0; n < LANDSCAPE_CONTOURS; n += 1) {
      expect(landscapeContour(landscapeContourDepth(0.31, n), AREA).y).not.toBe(
        landscapeContour(landscapeContourDepth(0.3, n), AREA).y,
      );
    }
    // Deterministic: the same travel, the same land.
    expect(landscapeContourDepth(12.345, 2)).toBe(landscapeContourDepth(12.345, 2));
  });

  test('everything stays in the print area on every screen', () => {
    for (const area of AREAS) {
      for (let t = 0; t < 2; t += 0.013) {
        for (let n = 0; n < LANDSCAPE_CONTOURS; n += 1) {
          const c = landscapeContour(landscapeContourDepth(t, n), area);
          expect(c.x).toBeGreaterThanOrEqual(area.left - 1e-9);
          expect(c.x + c.width).toBeLessThanOrEqual(area.right + 1e-9);
          expect(c.y).toBeGreaterThanOrEqual(landscapeHorizonY(area) - 1e-9);
          expect(c.y + 1).toBeLessThanOrEqual(area.bottom + 1e-9);
        }
      }
      for (const p of landscapeRays(area)) {
        expect(p.x).toBeGreaterThanOrEqual(area.left - 1e-9);
        expect(p.x).toBeLessThanOrEqual(area.right + 1e-9);
        expect(p.y).toBeLessThanOrEqual(area.bottom + 1e-9);
        expect(p.y).toBeGreaterThanOrEqual(landscapeHorizonY(area) - 1e-9);
      }
    }
  });

  test('the ridges’ drift for the next step: all to the left, far 1 : mid 2.5 : near 6', () => {
    const w = 342;
    const far = landscapeRidgeOffset(2, 0, w);
    const mid = landscapeRidgeOffset(2, 1, w);
    const near = landscapeRidgeOffset(2, 2, w);
    expect(far).toBeLessThan(0);
    expect(mid / far).toBeCloseTo(LANDSCAPE_RIDGE_RATIOS[1] / LANDSCAPE_RIDGE_RATIOS[0], 9);
    expect(near / far).toBeCloseTo(6, 9);
    expect(Math.abs(landscapeRidgeOffset(0, 2, w))).toBe(0);
  });

  test('its worst case keeps within the caps, and it never flashes', () => {
    const budget = landscapeBudget();
    expect(budget.flashArea).toBe(0);
    for (const [w, h] of [
      [375, 667],
      [390, 844],
      [430, 932],
    ]) {
      expect(lightBudgetOf(budget, w!, h!).ok).toBe(true);
    }
  });
});
