import { earLevelFromDb } from '../../../audio/earLevel';
import { BACK_OPACITY_MAX, lightBudgetOf, PLATE_BACK_OPACITY_MAX, VIZ_GAIN } from '../../discipline';
import {
  LANDSCAPE_CONTOURS,
  LANDSCAPE_KICK_BOOST,
  LANDSCAPE_RIDGE_FLOOR,
  LANDSCAPE_RIDGE_HEIGHTS,
  LANDSCAPE_RIDGE_LAYERS,
  LANDSCAPE_RIDGE_OPACITIES,
  LANDSCAPE_RIDGE_RATIOS,
  LANDSCAPE_RIDGE_SAMPLES,
  LANDSCAPE_RIDGE_WAVELENGTHS,
  LANDSCAPE_ROCK_ASPECT,
  LANDSCAPE_ROCK_SHAPES,
  LANDSCAPE_ROCK_SHARE,
  LANDSCAPE_ROCK_SIZE_MAX,
  LANDSCAPE_ROCK_SIZE_MIN,
  LANDSCAPE_ROCK_SLOTS,
  LANDSCAPE_SPEED_MAX,
  LANDSCAPE_SPEED_MIN,
  landscapeBaseSpeed,
  landscapeBudget,
  landscapeContour,
  landscapeContourDepth,
  landscapeFrame,
  landscapeHash,
  landscapeHorizonY,
  landscapeLook,
  landscapeRays,
  landscapeRidgeOffset,
  landscapeRidgePoints,
  landscapeRidgeProfile,
  landscapeRidgeY,
  landscapeRock,
  landscapeRockOpacity,
  landscapeRockPoints,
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

// Build 15b step 2 (§9.5 step 6): what stands on the ground. Everything is
// still a function of `travel` alone, so none of it can stand still while the
// land runs.
describe('`landscape`, finished: the ridges and the rocks (build 15b step 2)', () => {
  const TRAVELS = [0, 0.37, 1.9, 12.3, 57.04];
  const width = (area: typeof AREA) => area.right - area.left;
  const height = (area: typeof AREA) => area.bottom - area.top;
  const polyline = (points: { x: number; y: number }[]) =>
    points.slice(1).reduce((sum, p, i) => sum + Math.hypot(p.x - points[i]!.x, p.y - points[i]!.y), 0);
  const pairs = (points: { x: number; y: number }[]) => {
    let sum = 0;
    for (let i = 0; i + 1 < points.length; i += 2) {
      sum += Math.hypot(points[i + 1]!.x - points[i]!.x, points[i + 1]!.y - points[i]!.y);
    }
    return sum;
  };

  describe('the ridges', () => {
    test('three layers: far mountains, near hills, the far ones fainter', () => {
      expect(LANDSCAPE_RIDGE_LAYERS).toBe(3);
      expect(LANDSCAPE_RIDGE_HEIGHTS[0]).toBeGreaterThan(LANDSCAPE_RIDGE_HEIGHTS[1]);
      expect(LANDSCAPE_RIDGE_HEIGHTS[1]).toBeGreaterThan(LANDSCAPE_RIDGE_HEIGHTS[2]);
      expect(LANDSCAPE_RIDGE_OPACITIES).toEqual([0.15, 0.3, BACK_OPACITY_MAX]);
      const plate = landscapeLook('plate').ridgeOpacities;
      plate.forEach((o, layer) => {
        expect(o).toBeGreaterThan(LANDSCAPE_RIDGE_OPACITIES[layer]!);
        expect(o).toBeLessThanOrEqual(PLATE_BACK_OPACITY_MAX);
      });
      expect(landscapeLook().ridgeOpacities).toEqual(LANDSCAPE_RIDGE_OPACITIES);
    });

    test('the profile: a hill between the floor and the layer’s full height, continuous, the same every time', () => {
      for (let layer = 0; layer < LANDSCAPE_RIDGE_LAYERS; layer += 1) {
        for (let at = -6; at < 40; at += 0.173) {
          const v = landscapeRidgeProfile(layer, at);
          expect(v).toBeGreaterThanOrEqual(LANDSCAPE_RIDGE_FLOOR);
          expect(v).toBeLessThanOrEqual(1);
        }
        // At a cell's edge it is that edge's own value, from both sides.
        const edge = LANDSCAPE_RIDGE_FLOOR + (1 - LANDSCAPE_RIDGE_FLOOR) * landscapeHash(3, layer * 7 + 3);
        expect(landscapeRidgeProfile(layer, 3)).toBeCloseTo(edge, 12);
        expect(landscapeRidgeProfile(layer, 3 - 1e-7)).toBeCloseTo(edge, 5);
        expect(landscapeRidgeProfile(layer, 3 + 1e-7)).toBeCloseTo(edge, 5);
        expect(landscapeRidgeProfile(layer, 4.321)).toBe(landscapeRidgeProfile(layer, 4.321));
      }
      expect(landscapeRidgeProfile(0, Number.NaN)).toBe(landscapeRidgeProfile(0, 0));
      for (const [a, b] of [
        [0, 0],
        [17, 3],
        [-4, 10],
        [9000, 41],
      ]) {
        const h = landscapeHash(a!, b!);
        expect(h).toBeGreaterThanOrEqual(0);
        expect(h).toBeLessThan(1);
      }
    });

    test('every ridge stands over the horizon, no higher than its layer’s height, on every screen', () => {
      for (const area of AREAS) {
        const yH = landscapeHorizonY(area);
        for (const travel of TRAVELS) {
          for (let layer = 0; layer < LANDSCAPE_RIDGE_LAYERS; layer += 1) {
            const most = LANDSCAPE_RIDGE_HEIGHTS[layer]! * height(area);
            for (let s = 0; s <= LANDSCAPE_RIDGE_SAMPLES; s += 1) {
              const x = area.left + (width(area) * s) / LANDSCAPE_RIDGE_SAMPLES;
              const rise = yH - landscapeRidgeY(layer, x, travel, area);
              expect(rise).toBeGreaterThanOrEqual(LANDSCAPE_RIDGE_FLOOR * most - 1e-9);
              expect(rise).toBeLessThanOrEqual(most + 1e-9);
            }
            for (const p of landscapeRidgePoints(layer, travel, area)) {
              expect(p.x).toBeGreaterThanOrEqual(area.left - 1e-9);
              expect(p.x).toBeLessThanOrEqual(area.right + 1e-9);
              expect(p.y).toBeLessThan(yH);
              expect(p.y).toBeGreaterThanOrEqual(area.top);
            }
          }
        }
      }
    });

    test('they drift with the land, all to the left, the near one fastest (1 : 2.5 : 6): the outline is carried, not redrawn', () => {
      const travel = 3.7;
      for (let layer = 0; layer < LANDSCAPE_RIDGE_LAYERS; layer += 1) {
        const offset = landscapeRidgeOffset(travel, layer, width(AREA));
        expect(offset).toBeLessThan(0);
        for (const x of [AREA.left + 40, AREA.left + 171, AREA.right - 20]) {
          // What stood at x before the land ran stands `offset` to the left of it now.
          expect(landscapeRidgeY(layer, x + offset, travel, AREA)).toBeCloseTo(landscapeRidgeY(layer, x, 0, AREA), 6);
        }
      }
      expect(landscapeRidgeOffset(travel, 2, 342) / landscapeRidgeOffset(travel, 0, 342)).toBeCloseTo(6, 9);
      expect(landscapeRidgeOffset(travel, 1, 342) / landscapeRidgeOffset(travel, 0, 342)).toBeCloseTo(2.5, 9);
      expect(LANDSCAPE_RIDGE_WAVELENGTHS).toHaveLength(LANDSCAPE_RIDGE_LAYERS);
    });

    test('no ridge stands still while the land runs: a little travel moves every layer’s outline', () => {
      for (let layer = 0; layer < LANDSCAPE_RIDGE_LAYERS; layer += 1) {
        let moved = 0;
        for (let s = 0; s <= LANDSCAPE_RIDGE_SAMPLES; s += 1) {
          const x = AREA.left + (width(AREA) * s) / LANDSCAPE_RIDGE_SAMPLES;
          if (landscapeRidgeY(layer, x, 0.31, AREA) !== landscapeRidgeY(layer, x, 0.3, AREA)) moved += 1;
        }
        expect(moved).toBeGreaterThan(LANDSCAPE_RIDGE_SAMPLES / 2);
      }
      expect(landscapeRidgePoints(2, 0.31, AREA)).not.toEqual(landscapeRidgePoints(2, 0.3, AREA));
      // The same travel, the same ridges (a stopped land is a still picture).
      for (let layer = 0; layer < LANDSCAPE_RIDGE_LAYERS; layer += 1) {
        expect(landscapeRidgePoints(layer, 12.345, AREA)).toEqual(landscapeRidgePoints(layer, 12.345, AREA));
      }
    });

    test('the near ridge is whole; a farther one is drawn only where both ends of a segment stand over every nearer ridge', () => {
      const shown = [0, 0, 0];
      for (const travel of [...TRAVELS, 2.2, 5.5, 8.1, 20.6, 33.3]) {
        const near = landscapeRidgePoints(2, travel, AREA);
        expect(near).toHaveLength(LANDSCAPE_RIDGE_SAMPLES * 2);
        expect(near[0]!.x).toBe(AREA.left);
        expect(near.at(-1)!.x).toBeCloseTo(AREA.right, 9);
        for (let layer = 0; layer < LANDSCAPE_RIDGE_LAYERS - 1; layer += 1) {
          const seen: boolean[] = [];
          for (let s = 0; s <= LANDSCAPE_RIDGE_SAMPLES; s += 1) {
            const x = AREA.left + (width(AREA) * s) / LANDSCAPE_RIDGE_SAMPLES;
            const y = landscapeRidgeY(layer, x, travel, AREA);
            let over = true;
            for (let nearer = layer + 1; nearer < LANDSCAPE_RIDGE_LAYERS; nearer += 1) {
              if (!(y < landscapeRidgeY(nearer, x, travel, AREA))) over = false;
            }
            seen.push(over);
          }
          let segments = 0;
          for (let s = 1; s <= LANDSCAPE_RIDGE_SAMPLES; s += 1) if (seen[s] && seen[s - 1]) segments += 1;
          const points = landscapeRidgePoints(layer, travel, AREA);
          expect(points).toHaveLength(segments * 2);
          for (const p of points) {
            for (let nearer = layer + 1; nearer < LANDSCAPE_RIDGE_LAYERS; nearer += 1) {
              expect(p.y).toBeLessThan(landscapeRidgeY(nearer, p.x, travel, AREA));
            }
          }
          shown[layer] = shown[layer]! + segments;
        }
        shown[2] = shown[2]! + LANDSCAPE_RIDGE_SAMPLES;
      }
      // Over a stretch of land every layer shows somewhere (none is always behind the others).
      shown.forEach((count) => expect(count).toBeGreaterThan(0));
    });
  });

  describe('the rocks', () => {
    /** The travel at which slot 0's rock of pass `pass` is at `depth`. */
    const at = (pass: number, depth: number) => pass + depth;

    test('a rock rides the ground: slot 0 is as deep as contour 0, the slots a third of a pass apart', () => {
      for (const travel of [0.2, 3.71, 40.05]) {
        const rock = landscapeRock(0, travel, AREA);
        expect(rock.depth).toBe(landscapeContourDepth(travel, 0));
        expect(rock.y).toBeCloseTo(landscapeContour(rock.depth, AREA).y, 6);
        const next = landscapeRock(1, travel, AREA);
        const apart = (((next.depth - rock.depth) % 1) + 1) % 1;
        expect(apart).toBeCloseTo(1 / LANDSCAPE_ROCK_SLOTS, 9);
      }
    });

    test('born small near the middle of the horizon, it grows and moves out to one side as it comes', () => {
      const cx = (AREA.left + AREA.right) / 2;
      const yH = landscapeHorizonY(AREA);
      for (let pass = 0; pass < 40; pass += 1) {
        const born = landscapeRock(0, at(pass, 0.001), AREA);
        expect(Math.abs(born.x - cx)).toBeLessThanOrEqual(0.09 * width(AREA));
        expect(born.size).toBeLessThan(LANDSCAPE_ROCK_SIZE_MIN + 0.1);
        expect(born.y).toBeCloseTo(yH, 0);
        let previous = born;
        for (let tenth = 1; tenth <= 9; tenth += 1) {
          const rock = landscapeRock(0, at(pass, tenth / 10), AREA);
          expect(Math.abs(rock.x - cx)).toBeGreaterThan(Math.abs(previous.x - cx));
          expect(rock.size).toBeGreaterThan(previous.size);
          expect(rock.y).toBeGreaterThan(previous.y);
          // The same rock all the way: the same side, the same outline.
          expect(Math.sign(rock.x - cx)).toBe(Math.sign(born.x - cx));
          expect(rock.shape).toBe(born.shape);
          expect(rock.size).toBeLessThanOrEqual(LANDSCAPE_ROCK_SIZE_MAX);
          previous = rock;
        }
      }
    });

    test('every rock has left by the side before it would reach the foot, on every screen', () => {
      for (const area of AREAS) {
        for (let pass = 0; pass < 60; pass += 1) {
          for (let slot = 0; slot < LANDSCAPE_ROCK_SLOTS; slot += 1) {
            // Slot `slot` at depth 0.995 of its pass.
            const travel = pass + 0.995 - slot / LANDSCAPE_ROCK_SLOTS;
            const rock = landscapeRock(slot, travel, area);
            expect(rock.depth).toBeCloseTo(0.995, 6);
            expect(rock.shown).toBe(false);
            expect(landscapeRockPoints(slot, travel, area)).toEqual([]);
            expect(landscapeRockOpacity(slot, travel, area)).toBe(0);
          }
        }
      }
    });

    test('about two passes in three bear a rock, on either side, in each of the outlines; the same pass always the same', () => {
      let bearing = 0;
      const sides = new Set<number>();
      const shapes = new Set<number>();
      const cx = (AREA.left + AREA.right) / 2;
      const passes = 300;
      for (let pass = 0; pass < passes; pass += 1) {
        // Early in its pass a rock is well inside the area, so it is shown if the pass bears one.
        const rock = landscapeRock(0, at(pass, 0.3), AREA);
        if (!rock.shown) continue;
        bearing += 1;
        sides.add(Math.sign(rock.x - cx));
        shapes.add(rock.shape);
        expect(landscapeRock(0, at(pass, 0.3), AREA)).toEqual(rock);
      }
      expect(bearing / passes).toBeGreaterThan(LANDSCAPE_ROCK_SHARE - 0.15);
      expect(bearing / passes).toBeLessThan(LANDSCAPE_ROCK_SHARE + 0.15);
      expect(sides).toEqual(new Set([-1, 1]));
      expect(shapes).toEqual(new Set(LANDSCAPE_ROCK_SHAPES.map((_, i) => i)));
    });

    test('the outline: an open angular line standing on the ground, as wide as the rock, never filled', () => {
      let drawn = 0;
      for (let pass = 0; pass < 60 && drawn < 12; pass += 1) {
        const travel = at(pass, 0.5);
        const rock = landscapeRock(0, travel, AREA);
        const points = landscapeRockPoints(0, travel, AREA);
        if (!rock.shown) {
          expect(points).toEqual([]);
          continue;
        }
        drawn += 1;
        expect(points).toHaveLength(LANDSCAPE_ROCK_SHAPES[rock.shape]!.length / 2);
        // Both ends on the ground, the top at the rock's height, the width its size.
        expect(points[0]!.y).toBeCloseTo(rock.y, 9);
        expect(points.at(-1)!.y).toBeCloseTo(rock.y, 9);
        const xs = points.map((p) => p.x);
        const ys = points.map((p) => p.y);
        expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(rock.size, 9);
        expect(rock.y - Math.min(...ys)).toBeCloseTo(rock.size * LANDSCAPE_ROCK_ASPECT, 9);
        expect(Math.max(...ys)).toBeLessThanOrEqual(AREA.bottom);
        // Open: it does not come back to where it began.
        expect(points.at(-1)!.x).not.toBe(points[0]!.x);
      }
      expect(drawn).toBeGreaterThan(0);
      for (const shape of LANDSCAPE_ROCK_SHAPES) {
        expect(shape.length % 2).toBe(0);
        expect(shape[0]).toBe(-0.5);
        expect(shape[1]).toBe(0);
        expect(shape.at(-2)).toBe(0.5);
        expect(shape.at(-1)).toBe(0);
        expect(Math.max(...shape.filter((_, i) => i % 2 === 1))).toBe(1);
      }
    });

    test('a rock is as dark as the ground at its depth: faint at the horizon, darker near, under the cap', () => {
      const look = landscapeLook('plate');
      let seen = 0;
      for (let pass = 0; pass < 80; pass += 1) {
        const far = landscapeRockOpacity(0, at(pass, 0.1), AREA);
        const near = landscapeRockOpacity(0, at(pass, 0.6), AREA);
        if (far === 0 || near === 0) continue;
        seen += 1;
        expect(far).toBeCloseTo(landscapeContour(0.1, AREA).opacity, 6);
        expect(near).toBeGreaterThan(far);
        expect(near).toBeLessThanOrEqual(BACK_OPACITY_MAX);
        const plate = landscapeRockOpacity(0, at(pass, 0.6), AREA, look.contourOpacityMin, look.contourOpacityMax);
        expect(plate).toBeGreaterThan(near);
        expect(plate).toBeLessThanOrEqual(PLATE_BACK_OPACITY_MAX);
      }
      expect(seen).toBeGreaterThan(0);
    });

    test('the rocks come with the land: one new stretch per slot per pass of travel; a stopped land keeps its rocks where they are', () => {
      // Within a pass the slot holds the same rock; a pass of travel later it is as deep again, with the next one.
      expect(landscapeRock(0, 7.1, AREA).shape).toBe(landscapeRock(0, 7.9, AREA).shape);
      expect(landscapeRock(0, 7.5, AREA).depth).toBeCloseTo(0.5, 9);
      expect(landscapeRock(0, 8.5, AREA).depth).toBeCloseTo(0.5, 9);
      for (let slot = 0; slot < LANDSCAPE_ROCK_SLOTS; slot += 1) {
        expect(landscapeRockPoints(slot, 4.44, AREA)).toEqual(landscapeRockPoints(slot, 4.44, AREA));
        // Broken travel is the land at its start, not a crash.
        expect(landscapeRock(slot, Number.NaN, AREA)).toEqual(landscapeRock(slot, 0, AREA));
      }
    });
  });

  describe('its light', () => {
    /** Everything drawn at `travel`, as ink (length × width × opacity). */
    function ink(travel: number, area: typeof AREA, presence: 'standard' | 'plate'): number {
      const look = landscapeLook(presence);
      let sum = width(area) * look.stroke * look.horizonOpacity;
      sum += pairs(landscapeRays(area)) * look.stroke * look.rayOpacity;
      for (let n = 0; n < LANDSCAPE_CONTOURS; n += 1) {
        const c = landscapeContour(
          landscapeContourDepth(travel, n),
          area,
          look.stroke,
          look.contourOpacityMin,
          look.contourOpacityMax,
        );
        sum += c.width * look.stroke * c.opacity;
      }
      for (let layer = 0; layer < LANDSCAPE_RIDGE_LAYERS; layer += 1) {
        sum += pairs(landscapeRidgePoints(layer, travel, area)) * look.stroke * look.ridgeOpacities[layer]!;
      }
      for (let slot = 0; slot < LANDSCAPE_ROCK_SLOTS; slot += 1) {
        sum +=
          polyline(landscapeRockPoints(slot, travel, area)) *
          look.stroke *
          landscapeRockOpacity(slot, travel, area, look.contourOpacityMin, look.contourOpacityMax);
      }
      return sum;
    }

    test('the budget is no less than what is drawn, wherever the land has run to', () => {
      for (const presence of ['standard', 'plate'] as const) {
        for (const area of AREAS) {
          const budget = landscapeBudget(width(area), height(area), presence).steadyInk;
          for (let travel = 0; travel < 30; travel += 0.0431) {
            expect(ink(travel, area, presence)).toBeLessThanOrEqual(budget);
          }
        }
      }
    });

    test('with the ridges and the rocks it still keeps within the caps on every screen, at both presences, and never flashes', () => {
      for (const presence of ['standard', 'plate'] as const) {
        const budget = landscapeBudget(undefined, undefined, presence);
        expect(budget.flashArea).toBe(0);
        expect(budget.flashInk).toBe(0);
        for (const [w, h] of [
          [375, 667],
          [390, 844],
          [430, 932],
        ]) {
          expect(lightBudgetOf(budget, w!, h!, presence).ok).toBe(true);
        }
      }
      // The nameplate's land is the stronger one.
      expect(landscapeBudget(undefined, undefined, 'plate').steadyInk).toBeGreaterThan(landscapeBudget().steadyInk * 1.5);
    });
  });
});
