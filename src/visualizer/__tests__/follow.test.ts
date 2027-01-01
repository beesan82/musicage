import { earLevelFromDb } from '../../audio/earLevel';
import { METER_TAU_MS, meterFollow } from '../../typesetting/bandMeter';
import { vizReading } from '../discipline';
import {
  bandTarget,
  clamp01,
  flashAt,
  follow,
  followTo,
  frameDt,
  KICK_LOW_MIN,
  KICK_REFRACTORY_MS,
  kickAt,
  louderBand,
  VIZ_MAX_DT_MS,
} from '../follow';

describe('the shared steps of the 15b patterns (follow.ts)', () => {
  test('clamp01: 0..1, NaN and −∞ as 0, +∞ as 1', () => {
    expect(clamp01(0.4)).toBe(0.4);
    expect(clamp01(-2)).toBe(0);
    expect(clamp01(3)).toBe(1);
    expect(clamp01(Number.NaN)).toBe(0);
    expect(clamp01(-Infinity)).toBe(0);
    expect(clamp01(Infinity)).toBe(1);
  });

  test('frameDt caps a late frame at 50 ms; a broken or negative one is no time', () => {
    expect(VIZ_MAX_DT_MS).toBe(50);
    expect(frameDt(16)).toBe(16);
    expect(frameDt(5000)).toBe(50);
    expect(frameDt(0)).toBe(0);
    expect(frameDt(-8)).toBe(0);
    expect(frameDt(Number.NaN)).toBe(0);
  });

  test('follow is the band meter’s follower (same τ, same cap)', () => {
    for (const [from, to, dt] of [
      [0, 1, 16],
      [0.7, 0.2, 33],
      [0.3, 0.9, 5000],
    ] as const) {
      expect(follow(from, to, dt, METER_TAU_MS)).toBeCloseTo(meterFollow(from, to, dt), 9);
    }
  });

  test('a follower lands on its target once within reach, and a late frame never jumps', () => {
    let v = 0;
    for (let i = 0; i < 200; i += 1) v = follow(v, 1, 16, 120);
    expect(v).toBe(1);
    expect(follow(0, 1, 5000, 120)).toBe(follow(0, 1, 50, 120));
    expect(follow(0.4, 1, 0, 120)).toBe(0.4);
  });

  test('followTo keeps its range; broken inputs stay inside it', () => {
    expect(followTo(Number.NaN, 2, 16, 300, 0.5, 1.5)).toBeGreaterThanOrEqual(0.5);
    expect(followTo(0.6, Infinity, 50, 300, 0.5, 1.5)).toBeLessThanOrEqual(1.5);
    expect(followTo(0.6, Number.NaN, 50, 300, 0.5, 1.5)).toBeGreaterThanOrEqual(0.5);
    expect(followTo(0.8, 1, 16, 0, 0, 1)).toBe(0.8);
  });

  test('louderBand: whichever of the energy and the low band is louder; broken readings are nothing', () => {
    expect(louderBand(0.3, 0.6)).toBe(0.6);
    expect(louderBand(0.6, 0.3)).toBe(0.6);
    expect(louderBand(Number.NaN, 0.3)).toBe(0.3);
    expect(louderBand(0.3, Number.NaN)).toBe(0.3);
    expect(louderBand(-1, Number.NaN)).toBe(0);
  });

  test('bandTarget: nothing in silence, the visualizer reading otherwise', () => {
    const band = earLevelFromDb(-50);
    expect(bandTarget(band, 1, 1.15)).toBe(0);
    expect(bandTarget(band, 0, 1.15)).toBe(vizReading(band, 1.15));
  });

  describe('kickAt', () => {
    test('a new onset, with sound, the low band up, the previous kick far enough back', () => {
      expect(kickAt(1000, 1500, 0.5, 0, 1000)).toBe(true);
      expect(kickAt(0, 1500, 0.5, 0, 0)).toBe(true);
    });

    test('no new onset, silence, a low band under the gate, or within the refractory time: no kick', () => {
      expect(kickAt(1500, 1500, 0.9, 0, 0)).toBe(false);
      expect(kickAt(1500, 1400, 0.9, 0, 0)).toBe(false);
      expect(kickAt(0, 0, 0.9, 0, 0)).toBe(false);
      expect(kickAt(1000, 1500, 0.9, 1, 0)).toBe(false);
      expect(kickAt(1000, 1500, KICK_LOW_MIN - 0.01, 0, 0)).toBe(false);
      expect(kickAt(1000, 1500, Number.NaN, 0, 0)).toBe(false);
      expect(kickAt(1400, 1500, 0.9, 0, 1500 - KICK_REFRACTORY_MS + 1)).toBe(false);
      expect(kickAt(1400, 1500, 0.9, 0, 1500 - KICK_REFRACTORY_MS)).toBe(true);
    });

    test('however fast the onsets come, kicks are at least 180 ms apart (333 BPM)', () => {
      let seen = 0;
      let last = 0;
      const kicks: number[] = [];
      for (let t = 20; t <= 3000; t += 20) {
        if (kickAt(seen, t, 1, 0, last)) {
          kicks.push(t);
          last = t;
        }
        seen = t;
      }
      for (let i = 1; i < kicks.length; i += 1) expect(kicks[i]! - kicks[i - 1]!).toBeGreaterThanOrEqual(KICK_REFRACTORY_MS);
    });
  });

  test('flashAt decays like the beat pulse: 1 at once, about an eighth at 250 ms', () => {
    expect(flashAt(0)).toBe(1);
    expect(flashAt(250)).toBeLessThan(0.13);
    expect(flashAt(-1)).toBe(0);
    expect(flashAt(Number.NaN)).toBe(0);
  });
});
