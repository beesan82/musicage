import { earLevelFromDb } from '../../../audio/earLevel';
import { BACK_OPACITY_MAX, lightBudgetOf, VIZ_GAIN } from '../../discipline';
import { KICK_REFRACTORY_MS } from '../../follow';
import { emptyRings } from '../../patternState';
import {
  RIPPLE_FIELDS,
  RIPPLE_FLASH_MS,
  RIPPLE_LIFE_MS,
  RIPPLE_MAX_RINGS,
  RIPPLE_OPACITY,
  RIPPLE_R0,
  RIPPLE_SPEED_MAX,
  RIPPLE_SPEED_MIN,
  rippleAlive,
  rippleAnyAlive,
  rippleBirth,
  rippleBudget,
  rippleCentre,
  rippleFlashOpacity,
  rippleFrame,
  rippleOpacity,
  rippleRadius,
  rippleSpeed,
  rippleYoungest,
} from '../ripple';

const LOUD = earLevelFromDb(-38);
const QUIET_BAND = earLevelFromDb(-66);
const AREA = { left: 24, right: 366, top: 75, bottom: 640 };
const VIEWPORT = { width: 390, height: 844 };

/** A ripple driven frame by frame, the way RipplePattern does, with onsets at the given times. */
function drive(onsets: number[], untilMs: number, opts: { low?: number; silence?: number; energy?: number } = {}) {
  let clock = 0;
  let rings = emptyRings();
  let seen = 0;
  let lastKick = 0;
  let onset = 0;
  const born: number[] = [];
  for (let t = 16; t <= untilMs; t += 16) {
    for (const o of onsets) if (o <= t && o > onset) onset = o;
    const f = rippleFrame(clock, rings, seen, lastKick, { onsetAtMs: onset, low: opts.low ?? LOUD, silence: opts.silence ?? 0, gain: VIZ_GAIN }, 16);
    seen = f.onsetSeenAtMs;
    lastKick = f.lastKickAtMs;
    if (f.settled) continue;
    clock = f.clock;
    if (f.kick) {
      rings = rippleBirth(rings, f.clock, 195, 400, rippleSpeed(opts.energy ?? LOUD, opts.silence ?? 0, VIZ_GAIN));
      born.push(t);
    }
  }
  return { clock, rings, born };
}

const aliveCount = (rings: number[], now: number) =>
  Array.from({ length: RIPPLE_MAX_RINGS }, (_, i) => rippleAlive(rings, i, now)).filter(Boolean).length;

describe('`ripple` (design spec §9.1, back pattern)', () => {
  test('a ring lives 1.6 s, at most 4 at once, never above the back cap', () => {
    expect(RIPPLE_LIFE_MS).toBe(1600);
    expect(RIPPLE_MAX_RINGS).toBe(4);
    expect(RIPPLE_OPACITY).toBeLessThanOrEqual(BACK_OPACITY_MAX);
    expect(emptyRings()).toHaveLength(RIPPLE_MAX_RINGS * RIPPLE_FIELDS);
  });

  test('a ring spreads and fades linearly to nothing at the end of its life', () => {
    expect(rippleRadius(0, 100)).toBe(RIPPLE_R0);
    expect(rippleRadius(1000, 100)).toBeCloseTo(RIPPLE_R0 + 100, 9);
    expect(rippleOpacity(0)).toBe(RIPPLE_OPACITY);
    expect(rippleOpacity(800)).toBeCloseTo(RIPPLE_OPACITY / 2, 9);
    expect(rippleOpacity(RIPPLE_LIFE_MS)).toBe(0);
    expect(rippleOpacity(-5)).toBe(0);
    // It stops growing at the end of its life, and a broken speed is no speed.
    expect(rippleRadius(99_999, 100)).toBe(rippleRadius(RIPPLE_LIFE_MS, 100));
    expect(rippleRadius(500, Number.NaN)).toBe(RIPPLE_R0);
    expect(rippleRadius(500, 9999)).toBe(rippleRadius(500, RIPPLE_SPEED_MAX));
  });

  test('how fast it spreads follows the energy when it is born', () => {
    expect(rippleSpeed(0, 0, VIZ_GAIN)).toBe(RIPPLE_SPEED_MIN);
    expect(rippleSpeed(LOUD, 0, VIZ_GAIN)).toBe(RIPPLE_SPEED_MAX);
    expect(rippleSpeed(earLevelFromDb(-53), 0, VIZ_GAIN)).toBeGreaterThan(RIPPLE_SPEED_MIN);
    expect(rippleSpeed(earLevelFromDb(-53), 0, VIZ_GAIN)).toBeLessThan(RIPPLE_SPEED_MAX);
  });

  test('a kick bears one ring at the given centre with its speed fixed', () => {
    const rings = rippleBirth(emptyRings(), 100, 195, 400, 90);
    expect(rings.slice(0, 4)).toEqual([100, 195, 400, 90]);
    expect(aliveCount(rings, 100)).toBe(1);
    expect(rippleYoungest(rings, 100)).toBe(0);
  });

  test('a fifth ring takes the oldest ring’s slot; four stay', () => {
    let rings = emptyRings();
    for (const [i, t] of [0, 200, 400, 600].entries()) rings = rippleBirth(rings, t, i, i, 100);
    expect(aliveCount(rings, 700)).toBe(4);
    rings = rippleBirth(rings, 800, 9, 9, 100);
    expect(aliveCount(rings, 800)).toBe(4);
    expect(rings.slice(0, 4)).toEqual([800, 9, 9, 100]);
    expect(rippleYoungest(rings, 800)).toBe(0);
  });

  test('an expired ring frees its slot', () => {
    let rings = rippleBirth(emptyRings(), 0, 1, 1, 100);
    expect(rippleAnyAlive(rings, RIPPLE_LIFE_MS - 1)).toBe(true);
    expect(rippleAnyAlive(rings, RIPPLE_LIFE_MS)).toBe(false);
    rings = rippleBirth(rings, 2000, 2, 2, 100);
    expect(rings.slice(0, 4)).toEqual([2000, 2, 2, 100]);
  });

  test('driven by onsets: one ring per kick, none within the refractory time, none for a soft low band', () => {
    const r = drive([200, 260, 700], 900);
    expect(r.born).toHaveLength(2);
    expect(r.born[1]! - r.born[0]!).toBeGreaterThanOrEqual(KICK_REFRACTORY_MS);
    expect(drive([200, 700], 900, { low: QUIET_BAND }).born).toHaveLength(0);
  });

  test('in silence no ring is born; the ones alive spread out to the end of their life, then nothing moves', () => {
    expect(drive([200, 700], 900, { silence: 1 }).born).toHaveLength(0);
    const playing = drive([200], 400);
    expect(aliveCount(playing.rings, playing.clock)).toBe(1);
    // Silence from here on: the clock runs the ring out, then stops.
    let { clock } = playing;
    const { rings } = playing;
    let frames = 0;
    for (;;) {
      const f = rippleFrame(clock, rings, 200, 200, { onsetAtMs: 200, low: LOUD, silence: 1, gain: VIZ_GAIN }, 16);
      if (f.settled) break;
      clock = f.clock;
      frames += 1;
      expect(frames).toBeLessThan(200);
    }
    expect(aliveCount(rings, clock)).toBe(0);
    const still = rippleFrame(clock, rings, 200, 200, { onsetAtMs: 200, low: LOUD, silence: 1, gain: VIZ_GAIN }, 16);
    expect(still).toMatchObject({ clock, kick: false, settled: true });
  });

  test('a late frame never jumps a ring more than 50 ms of its life', () => {
    const rings = rippleBirth(emptyRings(), 0, 0, 0, 100);
    const late = rippleFrame(0, rings, 0, 0, { onsetAtMs: 0, low: 0, silence: 0, gain: VIZ_GAIN }, 5000);
    expect(late.clock).toBe(50);
  });

  test('the flash: the newborn ring’s accent twin, gone within RIPPLE_FLASH_MS, small', () => {
    expect(rippleFlashOpacity(0)).toBe(RIPPLE_OPACITY);
    expect(rippleFlashOpacity(250)).toBeLessThan(0.13 * RIPPLE_OPACITY);
    expect(rippleFlashOpacity(RIPPLE_FLASH_MS)).toBe(0);
    expect(rippleRadius(RIPPLE_FLASH_MS, RIPPLE_SPEED_MAX)).toBeLessThan(60);
  });

  test('the ring is born at the lamp’s centre, kept inside the print area', () => {
    expect(rippleCentre({ x: 0.5, y: 0.5 }, VIEWPORT, AREA)).toEqual({ x: 195, y: 422 });
    expect(rippleCentre({ x: -1, y: 2 }, VIEWPORT, AREA)).toEqual({ x: AREA.left, y: AREA.bottom });
    expect(rippleCentre({ x: Number.NaN, y: 0.5 }, VIEWPORT, null)).toEqual({ x: 195, y: 422 });
  });

  test('its worst case keeps within the caps, the flash far under 10 % of the screen', () => {
    const budget = rippleBudget();
    for (const [w, h] of [
      [375, 667],
      [390, 844],
      [430, 932],
    ]) {
      const light = lightBudgetOf(budget, w!, h!);
      expect(light.ok).toBe(true);
      expect(light.flashFraction).toBeLessThan(0.01);
    }
    // Not below what four rings at their brightest actually ink.
    let peak = 0;
    for (let a = 0; a < RIPPLE_LIFE_MS; a += 1) {
      peak = Math.max(peak, 2 * Math.PI * rippleRadius(a, RIPPLE_SPEED_MAX) * rippleOpacity(a));
    }
    expect(budget.steadyInk).toBeGreaterThanOrEqual(peak * RIPPLE_MAX_RINGS * 0.999);
  });
});
