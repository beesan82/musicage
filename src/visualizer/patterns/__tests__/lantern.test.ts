import { LANTERN_TAU_MS, lanternEnvelope, lanternLight, lanternLook } from '../lantern';

test('the halo answers the sound soon, and draws in to less than half its widest (build 35’s least)', () => {
  expect(LANTERN_TAU_MS).toBeLessThanOrEqual(300);
  for (const presence of ['standard', 'plate'] as const) {
    for (const bold of [false, true]) {
      const { minRadius, maxRadius } = lanternLook(presence, bold);
      expect(minRadius / maxRadius).toBeLessThanOrEqual(0.4);
    }
  }
});

test('the song seeds a repeatable, changing breath', () => {
  const light = lanternLight(17, 2000, 0.5);
  expect(lanternLight(17, 2000, 0.5)).toEqual(light);
  expect(lanternLight(18, 2000, 0.5)).not.toEqual(light);
  expect(lanternLight(17, 3000, 0.5)).not.toEqual(light);
});

test('a stronger envelope increases the bounded light and halo', () => {
  for (const time of [0, 2500, 13000]) {
    const quiet = lanternLight(17, time, 0.1);
    const loud = lanternLight(17, time, 1);
    expect(loud).toBeGreaterThan(quiet);
    expect(loud).toBeLessThanOrEqual(1);
    expect(lanternLight(17, time, Infinity)).toBe(loud);
  }
});

test('energy and confident beats raise the envelope gradually, then silence lets it settle', () => {
  const step = (energy: number, pulse: number, silence = 0, dtMs = 16) =>
    lanternEnvelope(0, { energy, pulse, confidence: 1, silence, gain: 1.15 }, dtMs);
  const quiet = step(0.4, 0);
  const loud = step(0.6, 0);
  const beat = step(0.6, 1);
  expect(quiet).toBeGreaterThan(0);
  expect(loud).toBeGreaterThan(quiet);
  expect(beat).toBeGreaterThan(loud);
  expect(beat).toBeLessThan(0.05);
  expect(step(1, 1, 1)).toBe(0);
  expect(step(1, 1, 0, 1000)).toBe(step(1, 1, 0, 50));
  const release = lanternEnvelope(0.5, { energy: 1, pulse: 1, confidence: 1, silence: 1, gain: 1.15 }, 16);
  expect(release).toBeLessThan(0.5);
  expect(release).toBeGreaterThan(0.45);
});

test('the resting glow is weak and independent of seed and time', () => {
  const still = lanternLight(17, 0, 0);
  expect(still).toBeGreaterThan(0);
  expect(still).toBeLessThan(0.3);
  expect(lanternLight(18, 13000, 0)).toBe(still);
});
