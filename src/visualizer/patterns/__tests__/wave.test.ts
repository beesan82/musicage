import { earLevelFromDb } from '../../../audio/earLevel';
import { METER_MAX_HEIGHT } from '../../../typesetting/bandMeter';
import { FOOT_OPACITY_MAX, lightBudgetOf, VIZ_GAIN } from '../../discipline';
import {
  WAVE_LINES,
  WAVE_SAMPLES,
  WAVE_SLOPE_MAX,
  WAVE_SPAN,
  WAVE_STEP_MS,
  waveBaseY,
  waveBudget,
  waveEmptyHistory,
  waveFlat,
  waveFrame,
  waveLevelTarget,
  wavePoints,
  wavePush,
  waveSlideX,
  waveStepPx,
} from '../wave';

const ROW = { x: 24, width: 342, baseline: 700 };
const LOUD = earLevelFromDb(-38);
const input = (band: number, silence = 0) => ({ low: band, mid: band, high: band, silence, gain: VIZ_GAIN });

/** Runs frames of `dtMs` and returns the state and the history, as the renderer would. */
function run(
  frames: number,
  dtMs: number,
  feed: (i: number) => ReturnType<typeof input>,
  start = { level: 0, presence: 0, head: 0, history: waveEmptyHistory() },
) {
  let { level, presence, head, history } = start;
  let settled = false;
  for (let i = 0; i < frames; i += 1) {
    const f = waveFrame(level, presence, head, waveFlat(history), feed(i), dtMs);
    level = f.level;
    presence = f.presence;
    head = f.head;
    if (f.clear) history = waveEmptyHistory();
    else for (let k = 0; k < f.pushes; k += 1) history = wavePush(history, f.level);
    settled = f.settled;
  }
  return { level, presence, head, history, settled };
}

describe('`wave` (design spec §9.1, foot pattern)', () => {
  test('about 3 s of history across the row', () => {
    expect(WAVE_SAMPLES * WAVE_STEP_MS).toBeGreaterThanOrEqual(2800);
    expect(WAVE_SAMPLES * WAVE_STEP_MS).toBeLessThanOrEqual(3300);
    expect(waveEmptyHistory()).toHaveLength(WAVE_SAMPLES + 1);
  });

  test('the line and two fainter, lower after-lines; within the foot cap', () => {
    expect(WAVE_LINES).toHaveLength(3);
    for (const line of WAVE_LINES) expect(line.opacity).toBeLessThanOrEqual(FOOT_OPACITY_MAX);
    expect(WAVE_LINES[1].opacity).toBeLessThan(WAVE_LINES[0].opacity);
    expect(WAVE_LINES[2].opacity).toBeLessThan(WAVE_LINES[1].opacity);
    expect(WAVE_LINES[1].lag).toBeGreaterThan(0);
    expect(WAVE_LINES[2].lag).toBeGreaterThan(WAVE_LINES[1].lag);
  });

  test('louder bands lift the level; silence and broken readings give nothing', () => {
    const soft = waveLevelTarget(earLevelFromDb(-60), earLevelFromDb(-60), earLevelFromDb(-60), 0, VIZ_GAIN);
    const loud = waveLevelTarget(LOUD, LOUD, LOUD, 0, VIZ_GAIN);
    expect(loud).toBeGreaterThan(soft);
    expect(loud).toBeLessThanOrEqual(1);
    expect(waveLevelTarget(LOUD, LOUD, LOUD, 1, VIZ_GAIN)).toBe(0);
    expect(waveLevelTarget(Number.NaN, -1, Infinity, 0, VIZ_GAIN)).toBeLessThanOrEqual(1);
    // Low-leaning: the low band alone lifts it more than the high band alone.
    expect(waveLevelTarget(LOUD, 0, 0, 0, VIZ_GAIN)).toBeGreaterThan(waveLevelTarget(0, 0, LOUD, 0, VIZ_GAIN));
  });

  test('the newest sample joins at the right; one sample moves at most a third of the travel (12 px)', () => {
    let h = waveEmptyHistory();
    h = wavePush(h, 1);
    expect(h[h.length - 1]).toBeCloseTo(WAVE_SLOPE_MAX, 9);
    expect(h).toHaveLength(WAVE_SAMPLES + 1);
    // Full, nothing, full … every sample: the steps never exceed the cap.
    for (let i = 0; i < 200; i += 1) h = wavePush(h, i % 2 === 0 ? 1 : 0);
    for (let i = 1; i < h.length; i += 1) {
      expect(Math.abs(h[i]! - h[i - 1]!) * WAVE_SPAN).toBeLessThanOrEqual(12 + 1e-9);
    }
    for (const v of wavePush(h, Number.NaN)) expect(v).toBeGreaterThanOrEqual(0);
  });

  test('right is now: a sample moves left one step per push, and the slide between pushes is continuous', () => {
    let h = waveEmptyHistory();
    h = wavePush(h, 1);
    const before = wavePoints(h, ROW, 0, 1);
    const after = wavePoints(wavePush(h, 0.3), ROW, 0, 1);
    const step = waveStepPx(ROW.width);
    // The raised sample was the last point; after a push it is the one before.
    expect(after[after.length - 2]!.y).toBeCloseTo(before[before.length - 1]!.y, 9);
    expect(after[after.length - 2]!.x).toBeCloseTo(before[before.length - 1]!.x - step, 9);
    // Sliding the head to 1 moves every point a step left: the same place the next push puts it.
    expect(waveSlideX(1, ROW.width)).toBeCloseTo(-step, 9);
    expect(waveSlideX(0, ROW.width)).toBe(0);
  });

  test('every point stays in the band, at its base or above, at any history', () => {
    let h = waveEmptyHistory();
    for (let i = 0; i < 80; i += 1) h = wavePush(h, 1);
    for (const line of WAVE_LINES) {
      for (const p of wavePoints(h, ROW, line.lag, line.scale)) {
        expect(p.y).toBeLessThanOrEqual(waveBaseY(ROW.baseline));
        expect(p.y).toBeGreaterThanOrEqual(ROW.baseline - METER_MAX_HEIGHT);
      }
    }
  });

  test('an after-line is lower and later than the line', () => {
    let h = waveEmptyHistory();
    for (let i = 0; i < 10; i += 1) h = wavePush(h, 1);
    const main = wavePoints(h, ROW, 0, 1);
    const after = wavePoints(h, ROW, 2, WAVE_LINES[1].scale);
    const top = (pts: { y: number }[]) => Math.min(...pts.map((p) => p.y));
    expect(top(after)).toBeGreaterThan(top(main));
    // Later: where the line first rises, the after-line is still on its base.
    const firstRise = main.findIndex((p) => p.y < waveBaseY(ROW.baseline));
    expect(after[firstRise]!.y).toBe(waveBaseY(ROW.baseline));
  });

  test('with sound it pushes one sample every 48 ms and comes up to full presence', () => {
    const r = run(60, 16, () => input(LOUD));
    expect(r.presence).toBeGreaterThan(0.99);
    expect(r.level).toBeGreaterThan(0.5);
    expect(r.history.some((v) => v > 0)).toBe(true);
    // 60 frames × 16 ms = 960 ms = 20 pushes: the 20 newest samples are up.
    expect(r.history.filter((v) => v > 0).length).toBeGreaterThanOrEqual(19);
    expect(r.history.filter((v) => v > 0).length).toBeLessThanOrEqual(21);
  });

  test('a late frame counts as 50 ms (one push), and no time changes nothing', () => {
    const start = { level: 0.4, presence: 1, head: 0.5, history: waveEmptyHistory() };
    const late = waveFrame(start.level, start.presence, start.head, true, input(LOUD), 5000);
    const capped = waveFrame(start.level, start.presence, start.head, true, input(LOUD), 50);
    expect(late).toEqual(capped);
    expect(late.pushes).toBe(1);
    for (const dt of [0, -16, Number.NaN]) {
      const f = waveFrame(start.level, start.presence, start.head, true, input(LOUD), dt);
      expect(f.head).toBe(0.5);
      expect(f.pushes).toBe(0);
      expect(f.presence).toBe(1);
    }
  });

  test('in silence the line lays down on its base, its history is cleared once, then nothing moves', () => {
    const playing = run(120, 16, () => input(LOUD));
    const quiet = run(120, 16, () => input(LOUD, 1), playing);
    expect(quiet.presence).toBe(0);
    expect(quiet.level).toBe(0);
    expect(waveFlat(quiet.history)).toBe(true);
    expect(quiet.settled).toBe(true);
    const again = waveFrame(quiet.level, quiet.presence, quiet.head, true, input(LOUD, 1), 16);
    expect(again).toMatchObject({ level: 0, presence: 0, head: quiet.head, pushes: 0, clear: false, settled: true });
  });

  test('its worst case keeps within the caps on every screen, and no flash', () => {
    const budget = waveBudget();
    expect(budget.flashArea).toBe(0);
    expect(budget.flashInk).toBe(0);
    for (const [w, h] of [
      [375, 667],
      [390, 844],
      [430, 932],
    ]) {
      expect(lightBudgetOf(budget, w!, h!).ok).toBe(true);
    }
    // The budget is not below what a full, jagged line actually inks.
    let hist = waveEmptyHistory();
    for (let i = 0; i < 200; i += 1) hist = wavePush(hist, i % 2 === 0 ? 1 : 0);
    let inked = 0;
    for (const line of WAVE_LINES) {
      const pts = wavePoints(hist, { x: 0, width: 430, baseline: 700 }, line.lag, line.scale);
      for (let i = 1; i < pts.length; i += 1) {
        inked += Math.hypot(pts[i]!.x - pts[i - 1]!.x, pts[i]!.y - pts[i - 1]!.y) * line.width * line.opacity;
      }
    }
    // The drawn polyline has one step more than the row (one off each edge, clipped): compare per step.
    expect(budget.steadyInk * (WAVE_SAMPLES / (WAVE_SAMPLES - 1))).toBeGreaterThanOrEqual(inked);
  });
});
