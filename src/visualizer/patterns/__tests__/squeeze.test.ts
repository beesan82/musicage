import { squeezeBandAt, squeezeGaps, squeezePositions } from '../squeeze';

test('one band travels from below the print area to above it per beat', () => {
  const times = [1000, 1125, 1250, 1375, 1500];
  const band = times.map((now) => squeezeBandAt(now, 1500, 500));
  [1.2, 0.85, 0.5, 0.15, -0.2].forEach((expected, i) => {
    expect(band[i]).toBeCloseTo(expected);
  });
  expect(squeezeBandAt(1250, 1500, 500)).toBe(squeezeBandAt(1750, 2000, 500));
});

test.each([1, 640, 932])('twelve rules and both margins span a print height of %i', (height) => {
  for (let i = 0; i <= 20; i++) {
    const band = squeezeBandAt(1000 + i * 25, 1500, 500);
    const gaps = squeezeGaps(height, band);
    const rules = squeezePositions(height, band);
    expect(gaps).toHaveLength(13);
    expect(gaps.every((gap) => gap > 0)).toBe(true);
    expect(gaps.reduce((a, b) => a + b, 0)).toBeCloseTo(height);
    expect(rules).toHaveLength(12);
    expect(rules.at(-1)! + gaps[12]!).toBeCloseTo(height);
  }
});

test('the middle of the band compresses the middle gap', () => {
  const gaps = squeezeGaps(120, 0.5);
  expect(gaps[6]).toBeLessThan(10);
  expect(gaps[6]).toBeLessThan(gaps[1]!);
});

test('a missing or invalid beat grid and both ends of the sweep give evenly spaced rules', () => {
  const still = Array.from({ length: 12 }, (_, i) => 5 + 10 * i);
  expect(squeezePositions(120)).toEqual(still);
  for (const band of [
    squeezeBandAt(1000, 0, 500),
    squeezeBandAt(1000, 1500, Infinity),
    squeezeBandAt(NaN, 1500, 500),
    squeezeBandAt(1000, 1500, 500),
    squeezeBandAt(1500, 1500, 500),
  ]) {
    expect(squeezePositions(120, band)).toEqual(still);
  }
});
