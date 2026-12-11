import { earLevelFromDb } from '../../../audio/earLevel';
import {
  BACK_OPACITY_MAX,
  FLASH_AREA_MAX_FRACTION,
  FLASH_LIGHT_MAX_255,
  lightBudgetOf,
  PLATE_BACK_OPACITY_MAX,
  VIZ_GAIN,
} from '../../discipline';
import { REACH_MAX } from '../../link';
import {
  STIPPLE_COLS,
  STIPPLE_OPACITY,
  STIPPLE_PLATE_OPACITY,
  STIPPLE_R_MAX,
  STIPPLE_R_MIN,
  STIPPLE_ROWS,
  STIPPLE_WAVE_GAIN,
  STIPPLE_WAVE_MAX_MS,
  STIPPLE_WAVE_MIN_MS,
  STIPPLE_WAVE_MS,
  stippleBandAt,
  stippleBudget,
  stippleCrest,
  stippleFrame,
  stippleLook,
  stippleRadius,
  stippleRowPoints,
  stippleSwellAt,
  stippleSwellRowsMax,
  stippleWaveMs,
} from '../stipple';
import type { StippleState } from '../stipple';

const LOUD = earLevelFromDb(-38);
const AREAS = [
  { left: 24, right: 351, top: 75, bottom: 510 },
  { left: 24, right: 366, top: 75, bottom: 605 },
  { left: 24, right: 406, top: 80, bottom: 690 },
];
const SCREENS = [
  [375, 667],
  [390, 844],
  [430, 932],
] as const;

type Input = Parameters<typeof stippleFrame>[1];
const START: StippleState = {
  low: 0,
  mid: 0,
  high: 0,
  progress: 1,
  waveMs: STIPPLE_WAVE_MS,
  strength: 0,
  flash: 0,
  onsetSeenAtMs: 0,
};
const input = (over: Partial<Input> = {}): Input => ({
  low: 0,
  mid: 0,
  high: 0,
  onsetAtMs: 0,
  confidence: 0.9,
  periodMs: 500,
  silence: 0,
  gain: VIZ_GAIN,
  ...over,
});

/** Runs `ms` of frames of `dtMs` with one input. */
function run(ms: number, over: Partial<Input>, from: StippleState = START, dtMs = 16) {
  let s = from;
  let settled = false;
  for (let t = dtMs; t <= ms; t += dtMs) {
    const f = stippleFrame(s, input(over), dtMs);
    settled = f.settled;
    s = f;
  }
  return { ...s, settled };
}

/** The row the swell is strongest on, or −1. */
function crestRow(progress: number): number {
  let best = -1;
  let bestShare = 0;
  for (let row = 0; row < STIPPLE_ROWS; row += 1) {
    const share = stippleSwellAt(row, progress);
    if (share > bestShare) {
      bestShare = share;
      best = row;
    }
  }
  return best;
}

describe('`stipple` 点描グリッド (design spec §9.1; drawn since the pattern-bias fix, 2026-12-09)', () => {
  test('12 × 24 dots evenly over the area, the foot row at the bottom, every dot inside the area by the largest radius', () => {
    expect(STIPPLE_COLS * STIPPLE_ROWS).toBe(288);
    for (const area of AREAS) {
      const rows = Array.from({ length: STIPPLE_ROWS }, (_, row) => stippleRowPoints(row, area, STIPPLE_R_MAX));
      for (const points of rows) {
        expect(points).toHaveLength(STIPPLE_COLS);
        for (const p of points) {
          expect(p.x - STIPPLE_R_MAX).toBeGreaterThanOrEqual(area.left - 1e-9);
          expect(p.x + STIPPLE_R_MAX).toBeLessThanOrEqual(area.right + 1e-9);
          expect(p.y - STIPPLE_R_MAX).toBeGreaterThanOrEqual(area.top - 1e-9);
          expect(p.y + STIPPLE_R_MAX).toBeLessThanOrEqual(area.bottom + 1e-9);
        }
      }
      // The foot row at the bottom edge, the top row at the top edge, evenly between.
      expect(rows[0]![0]!.y).toBeCloseTo(area.bottom - STIPPLE_R_MAX, 9);
      expect(rows.at(-1)![0]!.y).toBeCloseTo(area.top + STIPPLE_R_MAX, 9);
      const step = rows[0]![0]!.y - rows[1]![0]!.y;
      for (let row = 1; row < STIPPLE_ROWS; row += 1) {
        expect(rows[row - 1]![0]!.y - rows[row]![0]!.y).toBeCloseTo(step, 9);
        // The columns line up from row to row.
        expect(rows[row]!.map((p) => p.x)).toEqual(rows[0]!.map((p) => p.x));
      }
      // No two dots touch, even at their largest.
      expect(rows[0]![1]!.x - rows[0]![0]!.x).toBeGreaterThan(2 * STIPPLE_R_MAX);
      expect(step).toBeGreaterThan(2 * STIPPLE_R_MAX);
    }
  });

  test('an area too small for the grid gives no dots rather than dots outside it', () => {
    expect(stippleRowPoints(0, { left: 10, right: 12, top: 10, bottom: 100 }, STIPPLE_R_MAX)).toEqual([]);
    expect(stippleRowPoints(0, { left: 10, right: 100, top: 10, bottom: 11 }, STIPPLE_R_MAX)).toEqual([]);
  });

  test('the foot row follows the low band, the top row the high band, the middle the mid band', () => {
    expect(stippleBandAt(0, 0.8, 0.3, 0.1)).toBeCloseTo(0.8, 9);
    expect(stippleBandAt(STIPPLE_ROWS - 1, 0.8, 0.3, 0.1)).toBeCloseTo(0.1, 9);
    const middle = stippleBandAt((STIPPLE_ROWS - 1) / 2, 0.8, 0.3, 0.1);
    expect(middle).toBeCloseTo(0.3, 9);
    // Broken readings stay in 0..1.
    for (const v of [Number.NaN, -1, 9, Infinity]) {
      for (let row = 0; row < STIPPLE_ROWS; row += 1) {
        const b = stippleBandAt(row, v, v, v);
        expect(b).toBeGreaterThanOrEqual(0);
        expect(b).toBeLessThanOrEqual(1);
      }
    }
  });

  test('a dot’s radius is 1 … 2.5 px by its band; no swell, surge or broken value takes it past either end', () => {
    expect(stippleRadius(0, 0, 0, STIPPLE_R_MIN, STIPPLE_R_MAX)).toBe(STIPPLE_R_MIN);
    expect(stippleRadius(1, 0, 0, STIPPLE_R_MIN, STIPPLE_R_MAX)).toBe(STIPPLE_R_MAX);
    expect(stippleRadius(0.5, 0, 0, STIPPLE_R_MIN, STIPPLE_R_MAX)).toBeCloseTo(1.75, 9);
    // The swell adds STIPPLE_WAVE_GAIN of the travel at its crest.
    expect(stippleRadius(0, 1, 1, STIPPLE_R_MIN, STIPPLE_R_MAX)).toBeCloseTo(
      STIPPLE_R_MIN + (STIPPLE_R_MAX - STIPPLE_R_MIN) * STIPPLE_WAVE_GAIN,
      9,
    );
    // A surge's reach widens it, inside the cap.
    expect(stippleRadius(0.2, 1, REACH_MAX, STIPPLE_R_MIN, STIPPLE_R_MAX)).toBeGreaterThan(
      stippleRadius(0.2, 1, 1, STIPPLE_R_MIN, STIPPLE_R_MAX),
    );
    const odd = [Number.NaN, -1, 0, 0.5, 1, 9, Infinity, -Infinity];
    for (const band of odd) {
      for (const swell of odd) {
        for (const strength of odd) {
          const r = stippleRadius(band, swell, strength, STIPPLE_R_MIN, STIPPLE_R_MAX);
          expect(r).toBeGreaterThanOrEqual(STIPPLE_R_MIN);
          expect(r).toBeLessThanOrEqual(STIPPLE_R_MAX);
        }
      }
    }
  });

  test('the swell comes in under the foot row and goes out over the top row: no row jumps at either end', () => {
    expect(stippleCrest(0)).toBeLessThan(0);
    expect(stippleCrest(1)).toBeGreaterThan(1);
    for (let row = 0; row < STIPPLE_ROWS; row += 1) {
      expect(stippleSwellAt(row, 0)).toBe(0);
      expect(stippleSwellAt(row, 0.999999)).toBeLessThan(1e-4);
      expect(stippleSwellAt(row, 1)).toBe(0);
    }
    // At most stippleSwellRowsMax rows are touched at once.
    for (let p = 0; p <= 1; p += 0.001) {
      let touched = 0;
      for (let row = 0; row < STIPPLE_ROWS; row += 1) if (stippleSwellAt(row, p) > 0) touched += 1;
      expect(touched).toBeLessThanOrEqual(stippleSwellRowsMax());
    }
  });

  test('the swell runs in 0.8 of the beat’s period, 400 ms without one, within 200 … 600 ms', () => {
    expect(stippleWaveMs(500)).toBeCloseTo(400, 9);
    expect(stippleWaveMs(600)).toBeCloseTo(480, 9);
    expect(stippleWaveMs(100)).toBe(STIPPLE_WAVE_MIN_MS);
    expect(stippleWaveMs(2000)).toBe(STIPPLE_WAVE_MAX_MS);
    for (const broken of [0, -5, Number.NaN, Infinity]) expect(stippleWaveMs(broken)).toBe(STIPPLE_WAVE_MS);
  });

  test('a beat starts one swell from the foot, at the confidence’s share; a beat of no confidence starts none', () => {
    const beat = stippleFrame(START, input({ onsetAtMs: 1000 }), 16);
    expect(beat.progress).toBe(0);
    expect(beat.strength).toBe(1);
    expect(beat.flash).toBe(1);
    expect(beat.waveMs).toBeCloseTo(400, 9);
    expect(beat.onsetSeenAtMs).toBe(1000);
    expect(beat.settled).toBe(false);
    expect(stippleFrame(START, input({ onsetAtMs: 1000, confidence: 0.25 }), 16).strength).toBeCloseTo(0.5, 9);
    const none = stippleFrame(START, input({ onsetAtMs: 1000, confidence: 0 }), 16);
    expect(none.progress).toBe(1);
    expect(none.strength).toBe(0);
    // The same onset is not a new beat.
    const again = stippleFrame({ ...START, onsetSeenAtMs: 1000 }, input({ onsetAtMs: 1000 }), 16);
    expect(again.progress).toBe(1);
  });

  test('the swell runs up the grid once, foot to top, in its time; then the grid is still', () => {
    let s: StippleState = stippleFrame(START, input({ onsetAtMs: 1000 }), 16);
    let last = -1;
    let elapsed = 0;
    const rowsSeen = new Set<number>();
    while (s.progress < 1) {
      const row = crestRow(s.progress);
      if (row >= 0) {
        expect(row).toBeGreaterThanOrEqual(last);
        last = row;
        rowsSeen.add(row);
      }
      s = stippleFrame(s, input({ onsetAtMs: 1000 }), 16);
      elapsed += 16;
      expect(elapsed).toBeLessThanOrEqual(400 + 16);
    }
    expect(rowsSeen.has(0)).toBe(true);
    expect(rowsSeen.has(STIPPLE_ROWS - 1)).toBe(true);
    expect(s.strength).toBe(0);
    expect(s.flash).toBe(0);
  });

  test('a beat in the middle of a swell starts it again from the foot (one at a time)', () => {
    let s: StippleState = stippleFrame(START, input({ onsetAtMs: 1000 }), 16);
    for (let i = 0; i < 12; i += 1) s = stippleFrame(s, input({ onsetAtMs: 1000 }), 16);
    expect(s.progress).toBeGreaterThan(0.3);
    const next = stippleFrame(s, input({ onsetAtMs: 1200 }), 16);
    expect(next.progress).toBe(0);
    expect(next.flash).toBe(1);
  });

  test('the swell’s light decays like the beat flash (≈ 250 ms), and never passes 1', () => {
    let s: StippleState = stippleFrame(START, input({ onsetAtMs: 1000, periodMs: 2000 }), 16);
    for (let t = 0; t < 250; t += 10) s = stippleFrame(s, input({ onsetAtMs: 1000, periodMs: 2000 }), 10);
    expect(s.flash).toBeLessThan(0.13);
    expect(s.flash).toBeGreaterThan(0);
    const kime = stippleFrame(START, input({ kime: true, reach: REACH_MAX }), 16);
    expect(kime.flash).toBe(1);
  });

  test('a surge widens the swell (never its light); a kime landing is a full swell whatever the confidence', () => {
    const surging = stippleFrame(START, input({ onsetAtMs: 1000, reach: REACH_MAX }), 16);
    expect(surging.strength).toBeCloseTo(REACH_MAX, 9);
    expect(surging.flash).toBe(1);
    const kime = stippleFrame(START, input({ confidence: 0, kime: true }), 16);
    expect(kime.progress).toBe(0);
    expect(kime.strength).toBe(1);
    // Not in silence.
    expect(stippleFrame(START, input({ kime: true, silence: 1 }), 16).progress).toBe(1);
  });

  test('in silence no swell starts, one under way runs out, the dots fall to their smallest; then nothing moves', () => {
    expect(stippleFrame(START, input({ onsetAtMs: 1000, silence: 1 }), 16).progress).toBe(1);
    const loud = run(1000, { low: LOUD, mid: LOUD, high: LOUD });
    expect(loud.low).toBeGreaterThan(0.9);
    const running = stippleFrame(loud, input({ low: LOUD, onsetAtMs: 5000 }), 16);
    const quiet = run(2000, { silence: 1, onsetAtMs: 5000 }, running);
    expect(quiet).toMatchObject({ low: 0, mid: 0, high: 0, progress: 1, strength: 0, flash: 0, settled: true });
    const after = stippleFrame(quiet, input({ silence: 1, onsetAtMs: 5000 }), 16);
    expect(after.settled).toBe(true);
    for (let row = 0; row < STIPPLE_ROWS; row += 1) {
      expect(
        stippleRadius(
          stippleBandAt(row, after.low, after.mid, after.high),
          stippleSwellAt(row, after.progress),
          after.strength,
          STIPPLE_R_MIN,
          STIPPLE_R_MAX,
        ),
      ).toBe(STIPPLE_R_MIN);
    }
  });

  test('a late frame counts as 50 ms; a frame of no time or a broken one changes nothing', () => {
    const s = stippleFrame(START, input({ onsetAtMs: 1000, low: LOUD }), 16);
    expect(stippleFrame(s, input({ onsetAtMs: 1000, low: LOUD }), 5000)).toEqual(
      stippleFrame(s, input({ onsetAtMs: 1000, low: LOUD }), 50),
    );
    for (const dt of [0, -16, Number.NaN]) {
      const f = stippleFrame(s, input({ onsetAtMs: 1000, low: LOUD }), dt);
      expect(f).toMatchObject({ low: s.low, progress: s.progress, flash: s.flash, settled: true });
    }
  });

  test('broken state and input keep every value in range', () => {
    const broken: StippleState = {
      low: Number.NaN,
      mid: Infinity,
      high: -3,
      progress: Number.NaN,
      waveMs: -1,
      strength: 99,
      flash: Infinity,
      onsetSeenAtMs: 0,
    };
    for (const v of [Number.NaN, Infinity, -Infinity, -1, 9]) {
      const f = stippleFrame(
        broken,
        input({ low: v, mid: v, high: v, onsetAtMs: v, confidence: v, periodMs: v, gain: v, reach: v }),
        16,
      );
      for (const k of ['low', 'mid', 'high', 'progress', 'flash'] as const) {
        expect(f[k]).toBeGreaterThanOrEqual(0);
        expect(f[k]).toBeLessThanOrEqual(1);
      }
      expect(f.strength).toBeGreaterThanOrEqual(0);
      expect(f.strength).toBeLessThanOrEqual(REACH_MAX);
      expect(f.waveMs).toBeGreaterThanOrEqual(STIPPLE_WAVE_MIN_MS);
      expect(f.waveMs).toBeLessThanOrEqual(STIPPLE_WAVE_MAX_MS);
    }
  });

  test('the looks: the standard dots under the back cap; the nameplate’s larger and darker, under its own cap', () => {
    expect(stippleLook()).toEqual({ rMin: STIPPLE_R_MIN, rMax: STIPPLE_R_MAX, opacity: STIPPLE_OPACITY });
    expect(stippleLook('standard')).toEqual(stippleLook());
    expect(STIPPLE_OPACITY).toBeLessThanOrEqual(BACK_OPACITY_MAX);
    const plate = stippleLook('plate');
    expect(plate.opacity).toBe(STIPPLE_PLATE_OPACITY);
    expect(plate.opacity).toBeLessThanOrEqual(PLATE_BACK_OPACITY_MAX);
    expect(plate.opacity).toBeGreaterThan(STIPPLE_OPACITY);
    expect(plate.rMax).toBeGreaterThan(STIPPLE_R_MAX);
    expect(plate.rMin).toBeGreaterThanOrEqual(STIPPLE_R_MIN);
  });

  test('the worst case keeps within the caps on every screen, at both presences, the flash a sliver of the screen', () => {
    for (const [w, h] of SCREENS) {
      expect(lightBudgetOf(stippleBudget(), w, h).ok).toBe(true);
      expect(lightBudgetOf(stippleBudget('plate'), w, h, 'plate').ok).toBe(true);
      for (const presence of ['standard', 'plate'] as const) {
        const light = lightBudgetOf(stippleBudget(presence), w, h, presence);
        // About 1 % of the screen at most (the cap is 10 %).
        expect(light.flashFraction).toBeLessThan(FLASH_AREA_MAX_FRACTION / 5);
        expect(light.flash255).toBeLessThanOrEqual(FLASH_LIGHT_MAX_255);
      }
    }
    // The nameplate's look is really stronger (platePresence.test asks 1.5 ×).
    expect(stippleBudget('plate').steadyInk).toBeGreaterThan(1.5 * stippleBudget().steadyInk);
  });

  test('the budget is never under what the grid really draws at its fullest, swell and surge included', () => {
    for (const presence of ['standard', 'plate'] as const) {
      const look = stippleLook(presence);
      let ink = 0;
      let flashArea = 0;
      const progress = 0.5;
      for (let row = 0; row < STIPPLE_ROWS; row += 1) {
        const r = stippleRadius(1, stippleSwellAt(row, progress), REACH_MAX, look.rMin, look.rMax);
        const disc = Math.PI * r * r;
        ink += STIPPLE_COLS * disc * look.opacity;
        if (stippleSwellAt(row, progress) > 0) flashArea += STIPPLE_COLS * disc;
      }
      const budget = stippleBudget(presence);
      expect(budget.steadyInk).toBeGreaterThanOrEqual(ink - 1e-6);
      expect(budget.flashArea).toBeGreaterThanOrEqual(flashArea - 1e-6);
      expect(budget.flashInk).toBeGreaterThanOrEqual(flashArea * look.opacity - 1e-6);
    }
  });
});
