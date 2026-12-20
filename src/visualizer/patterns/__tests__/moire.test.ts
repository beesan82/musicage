import { BACK_OPACITY_MAX, PLATE_BACK_OPACITY_MAX } from '../../discipline';
import { moireGeometry, moireLook, moireOffset } from '../moire';

test('the seed fixes two separated centres and two distinct ring spacings', () => {
  const bounds = { left: 24, top: 40, right: 351, bottom: 600 };
  const first = moireGeometry(154, bounds);
  expect(moireGeometry(154, bounds)).toEqual(first);
  const other = moireGeometry(27, bounds);
  expect(other[0].x).not.toBe(first[0].x);
  expect(other[0].gap).not.toBe(first[0].gap);
  expect(first[1].x - first[0].x).toBeGreaterThan(30);
  expect(first[1].gap).not.toBe(first[0].gap);
});

test('the second centre breathes slowly with at most a quarter point of beat response', () => {
  expect(moireOffset()).toBe(0);
  expect(moireOffset(3000)).toBeCloseTo(0.8);
  expect(moireOffset(3000, 3250, 500)).toBeCloseTo(1);
  expect(moireOffset(3000, 3000, 500)).toBeCloseTo(0.8);
  expect(moireOffset(3000, 3500, 500)).toBeCloseTo(0.8);
  expect(moireOffset(3000, 3250, 0)).toBeCloseTo(0.8);
});

test.each([
  ['standard', BACK_OPACITY_MAX],
  ['plate', PLATE_BACK_OPACITY_MAX],
] as const)('even two overlapping rings respect the back opacity cap at %s presence', (presence, cap) => {
  const { opacity } = moireLook(presence);
  expect(opacity).toBeGreaterThan(0);
  expect(1 - (1 - opacity) ** 2).toBeLessThanOrEqual(cap);
});
