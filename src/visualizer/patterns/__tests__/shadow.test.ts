import { lightBudgetOf } from '../../discipline';
import { shadowBudget, shadowGeometry, shadowOpacity } from '../shadow';

const area = { left: 20, right: 355, top: 60, bottom: 600 };
const bounds = { x: 80, y: 230, width: 180, height: 50 };

test('seed fixes a long diagonal projection and its paths', () => {
  const first = shadowGeometry(17, area, bounds);
  expect(shadowGeometry(17, area, { ...bounds })).toEqual(first);
  const other = shadowGeometry(42, area, bounds);
  expect(other.angle).not.toBe(first.angle);
  expect(other.length).not.toBe(first.length);
  expect(Math.abs(Math.cos(first.angle))).toBeGreaterThan(0.4);
  expect(Math.sin(first.angle)).toBeGreaterThan(0.6);
  expect(first.length).toBeGreaterThan(120);
  expect(first.paths).toHaveLength(5);
});

test('the projection follows the bottom of the type block and clears between lines', () => {
  const first = shadowGeometry(17, area, bounds);
  const next = shadowGeometry(17, area, { ...bounds, x: 110, y: 270 });
  expect(first.anchor).toEqual({ x: 170, y: 280 });
  expect(next.anchor).toEqual({ x: 200, y: 320 });
  expect(next.horizon.y - first.horizon.y).toBe(40);
  expect(next.paths).not.toEqual(first.paths);
  expect(shadowGeometry(17, area, null).paths).toEqual([]);
});

test.each(['standard', 'plate'] as const)('the glow stays within its opacity and light caps at %s presence', (presence) => {
  const max = presence === 'plate' ? 0.46 : 0.38;
  expect(shadowOpacity(0, max)).toBeGreaterThan(0);
  expect(shadowOpacity(1, max)).toBe(max);
  expect(shadowOpacity(10, max)).toBe(max);
  expect(shadowOpacity(-1, max)).toBe(shadowOpacity(0, max));
  const light = lightBudgetOf(shadowBudget(presence), 375, 667, presence);
  expect(light.steady255).toBeGreaterThan(0);
  expect(light.steady255).toBeLessThanOrEqual(2);
  expect(light.flash255).toBe(0);
});
