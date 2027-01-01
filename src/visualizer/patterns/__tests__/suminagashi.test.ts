import { lightBudgetOf } from '../../discipline';
import {
  SUMINAGASHI_PACE_MAX,
  SUMINAGASHI_PACE_MIN,
  suminagashiBudget,
  suminagashiDrift,
  suminagashiGeometry,
  suminagashiLook,
  suminagashiPace,
} from '../suminagashi';

const area = { left: 0, right: 430, top: 0, bottom: 932 };

test('the seed fixes all twelve unfilled strands and their drift phases', () => {
  const first = suminagashiGeometry(17, area);
  expect(suminagashiGeometry(17, { ...area })).toEqual(first);
  expect(suminagashiGeometry(29, area)).not.toEqual(first);
  expect(first).toHaveLength(3);
  for (const field of first) {
    expect(field.strands).toHaveLength(4);
    expect(new Set(field.strands).size).toBe(4);
    expect(field.strands.every((path) => /^M[^Z]+C[^Z]+$/.test(path))).toBe(true);
  }
});

test('the flow is slow and periodic, with a stable resting pose', () => {
  const rest = suminagashiDrift(0.7);
  expect(suminagashiDrift(0.7, 0)).toEqual(rest);
  expect(suminagashiDrift(0.7, 10_000)).not.toEqual(rest);
  for (const [axis, value] of suminagashiDrift(0.7, 48_000).entries()) {
    expect(value).toBeCloseTo(rest[axis]!, 10);
  }
});

test('the flow is many times faster at a full reading than at none, and a broken one keeps it in range', () => {
  expect(suminagashiPace(0)).toBe(SUMINAGASHI_PACE_MIN);
  expect(suminagashiPace(1)).toBe(SUMINAGASHI_PACE_MAX);
  expect(suminagashiPace(0.6)).toBeGreaterThan(suminagashiPace(0.4));
  expect(suminagashiPace(Number.NaN)).toBe(SUMINAGASHI_PACE_MIN);
  expect(suminagashiPace(9)).toBe(SUMINAGASHI_PACE_MAX);
  expect(SUMINAGASHI_PACE_MAX / SUMINAGASHI_PACE_MIN).toBeGreaterThanOrEqual(5);
});

test.each(['standard', 'plate'] as const)('%s keeps the full stroke area and light bounded', (presence) => {
  const look = suminagashiLook(presence);
  const budget = suminagashiBudget(presence);
  expect(look.opacity).toBeGreaterThan(0);
  expect(look.opacity).toBeLessThanOrEqual(0.27);
  const areaBound = budget.steadyInk / look.opacity;
  expect(areaBound).toBeGreaterThan(0);
  expect(areaBound / (375 * 667)).toBeLessThan(0.025);
  for (const seed of [0, 17, 29, 0xffffffff]) {
    const paths = suminagashiGeometry(seed, area).flatMap((field) => field.strands);
    const drawnAreaBound = paths.reduce((sum, path) => {
      const points = path.replace(/[MC]/g, '').split(' ').map((point) => point.split(',').map(Number));
      const length = points.slice(1).reduce((total, [x, y], index) => {
        const [previousX, previousY] = points[index]!;
        return total + Math.hypot(x! - previousX!, y! - previousY!);
      }, 0);
      return sum + length * look.strokeWidth + Math.PI * (look.strokeWidth / 2) ** 2;
    }, 0);
    expect(drawnAreaBound).toBeLessThanOrEqual(areaBound);
  }
  expect(lightBudgetOf(budget, 375, 667, presence).steady255).toBeLessThanOrEqual(2);
  expect(budget.flashArea).toBe(0);
  expect(budget.flashInk).toBe(0);
});
