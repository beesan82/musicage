import { earLevelFromDb } from '../../../audio/earLevel';
import { lightBudgetOf, VIZ_GAIN } from '../../discipline';
import {
  METEOR_KIME,
  METEOR_SLOTS,
  meteorAt,
  meteorBirth,
  meteorBudget,
  meteorEmpty,
  meteorFrame,
  meteorLife,
  meteorShape,
  meteorSlotAt,
  meteorStill,
} from '../meteor';

const SEED = 17;
const SCREENS = [
  { width: 375, height: 667 },
  { width: 430, height: 932 },
];
const inside = (p: { x: number; y: number }, { width, height }: { width: number; height: number }) =>
  p.x >= 0 && p.x <= width && p.y >= 0 && p.y <= height;

/** Runs the shower; returns how many streaks set out. */
function shower(db: number, ms: number, over: { silence?: number; kimeAtMs?: number } = {}, flights = meteorEmpty()) {
  const screen = SCREENS[0]!;
  let state = { clock: 0, due: 0, flights };
  let count = 0;
  let settled = false;
  for (let t = 0; t < ms; t += 16) {
    const kime = over.kimeAtMs !== undefined && t <= over.kimeAtMs && t + 16 > over.kimeAtMs;
    const input = { energy: earLevelFromDb(db), silence: over.silence ?? 0, gain: VIZ_GAIN, kime };
    const f = meteorFrame(state, SEED, input, 16, screen);
    settled = f.settled;
    state = { clock: f.clock, due: f.due, flights: state.flights };
    if (f.slot >= 0) {
      state.flights = meteorBirth(state.flights, f.slot, f.clock, count);
      count += 1;
    }
  }
  return { count, state, settled };
}

describe('a flight never lights up or goes out in view (§9.1: no 点滅)', () => {
  test.each(SCREENS)('it begins and ends with the whole streak off a $width × $height screen', (screen) => {
    for (const bold of [false, true]) {
      const { head, neck, end } = meteorShape(bold);
      for (let index = 0; index < 60; index += 1) {
        const life = meteorLife(SEED, index, screen, bold);
        for (const age of [0, life, life - 0.001, Infinity, Number.NaN]) {
          const at = meteorAt(SEED, index, age, screen, bold);
          for (let i = 0; i <= 10; i += 1) {
            const s = i / 10;
            const point = { x: at.x + head.x + (end.x - head.x) * s, y: at.y + head.y + (end.y - head.y) * s };
            expect(inside(point, screen)).toBe(false);
          }
          expect(inside({ x: at.x + neck.x, y: at.y + neck.y }, screen)).toBe(false);
        }
      }
    }
  });

  test('between them it goes on at one speed, and most flights cross the screen', () => {
    const screen = SCREENS[0]!;
    let crossing = 0;
    for (let index = 0; index < 60; index += 1) {
      const life = meteorLife(SEED, index, screen);
      const steps = Array.from({ length: 41 }, (_, i) => meteorAt(SEED, index, (life * i) / 41, screen));
      const first = Math.hypot(steps[1]!.x - steps[0]!.x, steps[1]!.y - steps[0]!.y);
      for (let i = 1; i < steps.length; i += 1) {
        expect(Math.hypot(steps[i]!.x - steps[i - 1]!.x, steps[i]!.y - steps[i - 1]!.y)).toBeCloseTo(first, 6);
        expect(steps[i]!.y).toBeGreaterThan(steps[i - 1]!.y);
      }
      if (steps.some((p) => inside(p, screen))) crossing += 1;
    }
    expect(crossing).toBeGreaterThan(40);
  });

  test('an empty slot is out of sight', () => {
    for (const screen of SCREENS) expect(inside(meteorSlotAt(meteorEmpty(), 0, 5000, SEED, screen), screen)).toBe(false);
  });
});

describe('the sound says how many', () => {
  test('a loud passage sends out several times more than a quiet one', () => {
    const quiet = shower(-66, 20_000).count;
    const loud = shower(-38, 20_000).count;
    expect(quiet).toBeGreaterThan(3);
    expect(loud).toBeGreaterThan(quiet * 3);
  });

  test('a kime line’s landing sends out some more at once', () => {
    const with_ = shower(-66, 2_000, { kimeAtMs: 1_000 }).count;
    expect(with_ - shower(-66, 2_000).count).toBe(METEOR_KIME);
  });

  test('silence sends none; those out fly on, and then nothing changes any more', () => {
    const { state } = shower(-38, 3_000);
    const from = { clock: state.clock, due: 0, flights: state.flights };
    const input = { energy: 0, silence: 1, gain: VIZ_GAIN, kime: true };
    const first = meteorFrame(from, SEED, input, 16, SCREENS[0]!);
    expect(first).toMatchObject({ slot: -1, settled: false });
    expect(first.clock).toBe(state.clock + 16);
    expect(meteorFrame({ ...from, clock: state.clock + 60_000 }, SEED, input, 16, SCREENS[0]!).settled).toBe(true);
    expect(shower(-38, 5_000, { silence: 1 }).count).toBe(0);
  });

  test('never more at once than there are slots', () => {
    const full = Array.from({ length: METEOR_SLOTS }, (_, i) => i).reduce(
      (flights, slot) => meteorBirth(flights, slot, 1000, slot),
      meteorEmpty(),
    );
    const input = { energy: 1, silence: 0, gain: VIZ_GAIN, kime: true };
    expect(meteorFrame({ clock: 1000, due: 4, flights: full }, SEED, input, 16, SCREENS[0]!).slot).toBe(-1);
  });
});

test('the still picture has streaks on the screen', () => {
  const shown = Array.from({ length: METEOR_SLOTS }, (_, slot) => meteorStill(SEED, slot, SCREENS[0]!));
  expect(shown.filter((p) => inside(p, SCREENS[0]!)).length).toBeGreaterThanOrEqual(2);
});

test.each([
  ['standard', false],
  ['standard', true],
  ['plate', false],
  ['plate', true],
] as const)('the light at %s presence, bold %s: within +2/255, and none of it a flash', (presence, bold) => {
  const light = lightBudgetOf(meteorBudget(presence, bold), 375, 667, presence);
  expect(light).toMatchObject({ ok: true, flash255: 0, flashFraction: 0 });
  expect(light.steady255).toBeGreaterThan(0);
  expect(light.steady255).toBeLessThanOrEqual(2);
});
