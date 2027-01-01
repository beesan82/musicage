import {
  METER_BASE_HEIGHT,
  METER_FRAME_STEP_PX,
  METER_MAX_DT_MS,
  METER_MAX_HEIGHT,
  METER_OPACITY,
  METER_RULE_COUNT,
  METER_RULE_WIDTH,
  METER_SHAPE_MIN,
  METER_TAU_MS,
  meterBandAt,
  meterFollow,
  meterRuleHeight,
  meterRuleX,
  meterShape,
  meterTarget,
  METER_BOLD_RULE_COUNT,
  METER_KICK_SIDE,
  METER_PEAK_FALL_MS,
  METER_PEAK_HEIGHT,
  METER_PEAK_HOLD_MS,
  METER_PEAK_OVERHANG,
  PLATE_METER_MAX_HEIGHT,
  meterBudget,
  meterKickFlash,
  meterKickSide,
  meterPeakClearance,
  meterPeakFallDt,
  meterPeakFollow,
  meterPeakHeld,
  meterPeaksFrame,
  meterPeakTop,
  meterPeakWidth,
  meterPeakX,
  meterRuleCount,
} from '../bandMeter';
import { earLevelFromDb } from '../../audio/earLevel';
import { VIZ_FLOOR_DB, VIZ_GAIN, VIZ_PIVOT, VIZ_SPAN_DB, vizReading } from '../../visualizer/discipline';

const FRAME_MS = 1000 / 60;
const TRAVEL = METER_MAX_HEIGHT - METER_BASE_HEIGHT;

/** Runs the follower over `targets`, one per frame of `dtMs`, from `start`; returns the reading after each frame. */
function run(targets: number[], dtMs = FRAME_MS, start = 0): number[] {
  const out: number[] = [];
  let value = start;
  for (const target of targets) {
    value = meterFollow(value, target, dtMs);
    out.push(value);
  }
  return out;
}

/** The largest frame-to-frame change of a full-shape rule, px. */
function largestStepPx(readings: number[], from = 0): number {
  let largest = 0;
  let previous = meterRuleHeight(from, 1);
  for (const r of readings) {
    const h = meterRuleHeight(r, 1);
    largest = Math.max(largest, Math.abs(h - previous));
    previous = h;
  }
  return largest;
}

describe('the band meter is a printed mark, not a light', () => {
  test('a few dozen thin rules, a few dozen pixels tall at most, in the rule ornament’s ink opacity', () => {
    expect(METER_RULE_COUNT).toBe(24);
    expect(METER_RULE_WIDTH).toBe(2);
    expect(METER_BASE_HEIGHT).toBe(3);
    expect(METER_MAX_HEIGHT).toBe(36);
    expect(METER_OPACITY).toBe(0.7);
  });

  test('the follower’s time constant is the beat pulse’s decay, so nothing jumps', () => {
    expect(METER_TAU_MS).toBe(120);
  });
});

describe('meterBandAt', () => {
  test('bass at the left edge, mids in the middle, treble at the right, linear between', () => {
    expect(meterBandAt(0, 0.2, 0.5, 0.9)).toBeCloseTo(0.2);
    expect(meterBandAt(0.5, 0.2, 0.5, 0.9)).toBeCloseTo(0.5);
    expect(meterBandAt(1, 0.2, 0.5, 0.9)).toBeCloseTo(0.9);
    expect(meterBandAt(0.25, 0.2, 0.5, 0.9)).toBeCloseTo(0.35);
    expect(meterBandAt(0.75, 0.2, 0.5, 0.9)).toBeCloseTo(0.7);
  });

  test('a position outside the row reads as its nearest edge', () => {
    expect(meterBandAt(-1, 0.2, 0.5, 0.9)).toBeCloseTo(0.2);
    expect(meterBandAt(2, 0.2, 0.5, 0.9)).toBeCloseTo(0.9);
  });
});

describe('meterShape', () => {
  test('is deterministic, within METER_SHAPE_MIN..1, and uneven across the row', () => {
    const shapes = Array.from({ length: METER_RULE_COUNT }, (_, i) => meterShape(i, METER_RULE_COUNT));
    for (const shape of shapes) {
      expect(shape).toBeGreaterThanOrEqual(METER_SHAPE_MIN);
      expect(shape).toBeLessThanOrEqual(1);
      expect(Number.isFinite(shape)).toBe(true);
    }
    expect(new Set(shapes.map((s) => s.toFixed(6))).size).toBeGreaterThan(METER_RULE_COUNT / 2);
    expect(meterShape(3, METER_RULE_COUNT)).toBe(meterShape(3, METER_RULE_COUNT));
  });
});

describe('meterRuleHeight', () => {
  test('silence is the printed base scale; full energy and full shape reach the maximum', () => {
    expect(meterRuleHeight(0, 1)).toBe(METER_BASE_HEIGHT);
    expect(meterRuleHeight(0, METER_SHAPE_MIN)).toBe(METER_BASE_HEIGHT);
    expect(meterRuleHeight(1, 1)).toBe(METER_MAX_HEIGHT);
  });

  test('the shape scales the band reading, and the reading is clamped to 0..1', () => {
    const half = meterRuleHeight(1, 0.5);
    expect(half).toBeCloseTo(METER_BASE_HEIGHT + (METER_MAX_HEIGHT - METER_BASE_HEIGHT) * 0.5);
    expect(meterRuleHeight(2, 1)).toBe(METER_MAX_HEIGHT);
    expect(meterRuleHeight(-1, 1)).toBe(METER_BASE_HEIGHT);
  });

  test('an extreme or broken reading never takes a rule past its cap or below its base', () => {
    for (const value of [1e9, Infinity, -Infinity, Number.NaN, -1e9]) {
      const h = meterRuleHeight(value, 1);
      expect(Number.isFinite(h)).toBe(true);
      expect(h).toBeGreaterThanOrEqual(METER_BASE_HEIGHT);
      expect(h).toBeLessThanOrEqual(METER_MAX_HEIGHT);
    }
  });
});

describe('meterTarget: what the follower heads for', () => {
  test('the band through the reach mapping (build 15: VIZ_GAIN by default; dBFS window since 2026-11-23), saturating at 1', () => {
    // The band in dBFS: VIZ_FLOOR_DB at the base, VIZ_FLOOR_DB + VIZ_SPAN_DB at full reach.
    expect(meterTarget(earLevelFromDb(VIZ_FLOOR_DB + VIZ_SPAN_DB * VIZ_PIVOT), 0)).toBeCloseTo(VIZ_PIVOT, 9);
    expect(meterTarget(earLevelFromDb(-50), 0)).toBeCloseTo(vizReading(earLevelFromDb(-50)), 9);
    expect(meterTarget(0.6, 0, VIZ_GAIN)).toBe(meterTarget(0.6, 0));
    expect(meterTarget(earLevelFromDb(VIZ_FLOOR_DB + VIZ_SPAN_DB + 1), 0)).toBe(1);
  });

  test('the band clamped to 0..1, a broken reading as 0', () => {
    expect(meterTarget(7, 0)).toBe(1);
    expect(meterTarget(-3, 0)).toBe(0);
    expect(meterTarget(Number.NaN, 0)).toBe(0);
    expect(meterTarget(Infinity, 0)).toBe(1);
  });

  test('0 while the room is silent, whatever the bands read (a noise floor never holds the rules up)', () => {
    expect(meterTarget(0.6, 1)).toBe(0);
    expect(meterTarget(1, 1)).toBe(0);
  });
});

describe('meterFollow: the meter does not flash (brightness and rate of change)', () => {
  test('the brightness is fixed: one ink at a fixed opacity no brighter than the rule ornament', () => {
    // BandMeter passes METER_OPACITY as a plain number (not a shared value),
    // so nothing the music does can change a rule's opacity.
    expect(METER_OPACITY).toBeLessThanOrEqual(0.7);
  });

  test('one 60 fps frame moves a rule at most METER_FRAME_STEP_PX, about an eighth of its travel', () => {
    expect(METER_FRAME_STEP_PX).toBeCloseTo(TRAVEL * (1 - Math.exp(-FRAME_MS / METER_TAU_MS)), 9);
    expect(METER_FRAME_STEP_PX).toBeLessThan(TRAVEL * 0.15);
    // A step from nothing to full: the largest frame is the first one.
    const rise = run(Array(60).fill(1));
    expect(largestStepPx(rise)).toBeCloseTo(METER_FRAME_STEP_PX, 6);
    // And back down from full.
    const fall = run(Array(60).fill(0), FRAME_MS, 1);
    expect(largestStepPx(fall, 1)).toBeCloseTo(METER_FRAME_STEP_PX, 6);
  });

  test('a strobing reading (full, nothing, full … each frame) only shimmers a rule by about 2 px', () => {
    const strobe = run(Array.from({ length: 240 }, (_, i) => (i % 2 === 0 ? 1 : 0)));
    const settled = strobe.slice(120);
    expect(largestStepPx(settled.slice(1), settled[0])).toBeLessThan(3);
    // It hovers around the middle instead of flashing between the ends.
    for (const r of settled) {
      expect(r).toBeGreaterThan(0.4);
      expect(r).toBeLessThan(0.6);
    }
  });

  test('a late frame counts as METER_MAX_DT_MS: a one-second hitch is not a jump to the target', () => {
    const late = meterFollow(0, 1, 1000);
    expect(late).toBeCloseTo(1 - Math.exp(-METER_MAX_DT_MS / METER_TAU_MS), 9);
    expect(meterRuleHeight(late, 1) - METER_BASE_HEIGHT).toBeLessThan(TRAVEL * 0.35);
  });

  test('a broken current or target value restarts from a finite reading instead of sticking', () => {
    expect(meterFollow(Number.NaN, 0.5, FRAME_MS)).toBeGreaterThan(0);
    expect(Number.isFinite(meterFollow(Infinity, 0, FRAME_MS))).toBe(true);
    expect(Number.isFinite(meterFollow(0.2, Number.NaN, FRAME_MS))).toBe(true);
    expect(meterFollow(0.3, 1, 0)).toBe(0.3);
    expect(meterFollow(0.3, 1, -5)).toBe(0.3);
  });

  test('in silence a full row falls to its base: within half a pixel in about half a second', () => {
    const quiet = Array(36).fill(meterTarget(1, 1)); // 36 frames = 600 ms
    const fall = run(quiet, FRAME_MS, 1);
    expect(meterRuleHeight(fall.at(-1)!, 1) - METER_BASE_HEIGHT).toBeLessThan(0.5);
    // …and stays there, still.
    const after = run(Array(60).fill(meterTarget(0.8, 1)), FRAME_MS, fall.at(-1)!);
    expect(largestStepPx(after, fall.at(-1)!)).toBeLessThan(0.5);
  });
});

describe('meterRuleX', () => {
  test('spreads the rules evenly from the row’s left edge to its right edge, rule width included', () => {
    expect(meterRuleX(0, 24, 24, 342)).toBe(24);
    expect(meterRuleX(23, 24, 24, 342)).toBeCloseTo(24 + 342 - METER_RULE_WIDTH);
    const pitch = meterRuleX(1, 24, 24, 342) - meterRuleX(0, 24, 24, 342);
    expect(meterRuleX(2, 24, 24, 342) - meterRuleX(1, 24, 24, 342)).toBeCloseTo(pitch);
  });

  test('a single rule stands at the left edge', () => {
    expect(meterRuleX(0, 1, 24, 342)).toBe(24);
  });
});

describe('bars-bold: the lyric sheet’s row (design spec §9.1)', () => {
  test('48 rules (bars keeps 24), the same width, height and opacity', () => {
    expect(meterRuleCount('bars')).toBe(METER_RULE_COUNT);
    expect(meterRuleCount('bars-bold')).toBe(METER_BOLD_RULE_COUNT);
    expect(METER_BOLD_RULE_COUNT).toBe(48);
    expect(METER_PEAK_HEIGHT).toBe(2);
  });

  test('a peak jumps up to its rule and falls the full reach over 600 ms, never below the rule', () => {
    expect(meterPeakFollow(0.2, 0.8, FRAME_MS)).toBe(0.8);
    let peak = 1;
    let elapsed = 0;
    while (peak > 0 && elapsed < 2000) {
      peak = meterPeakFollow(peak, 0, FRAME_MS);
      elapsed += FRAME_MS;
    }
    expect(elapsed).toBeCloseTo(METER_PEAK_FALL_MS, -2);
    // Never below the rule it marks.
    expect(meterPeakFollow(0.9, 0.85, 500)).toBe(0.85);
  });

  test('a late frame counts as METER_MAX_DT_MS for the peak too; broken values stay within 0..1', () => {
    expect(meterPeakFollow(1, 0, 1000)).toBeCloseTo(1 - METER_MAX_DT_MS / METER_PEAK_FALL_MS, 9);
    for (const v of [Number.NaN, Infinity, -Infinity, 7, -3]) {
      const p = meterPeakFollow(v, v, FRAME_MS);
      expect(p).toBeGreaterThanOrEqual(0 - 1 / 30);
      expect(p).toBeLessThanOrEqual(1);
    }
  });

  test('a tick sits just over its reach and never above the band', () => {
    const baseline = 700;
    expect(meterPeakTop(0, baseline)).toBe(baseline - METER_BASE_HEIGHT - 1 - METER_PEAK_HEIGHT);
    for (const peak of [0.9, 1, 5, Infinity]) {
      expect(meterPeakTop(peak, baseline)).toBeGreaterThanOrEqual(baseline - METER_MAX_HEIGHT);
    }
  });

  test('a kick lights the low third only, with the beat pulse weighted by the low reading, never in silence', () => {
    const lit = Array.from({ length: METER_BOLD_RULE_COUNT }, (_, i) => meterKickSide(i, METER_BOLD_RULE_COUNT));
    expect(lit[0]).toBe(true);
    expect(lit.at(-1)).toBe(false);
    expect(lit.filter(Boolean).length / METER_BOLD_RULE_COUNT).toBeLessThanOrEqual(METER_KICK_SIDE + 0.02);
    expect(meterKickFlash(1, 1, 0)).toBe(1);
    expect(meterKickFlash(1, 0.25, 0)).toBeCloseTo(0.5);
    expect(meterKickFlash(0, 1, 0)).toBe(0);
    expect(meterKickFlash(1, 1, 1)).toBe(0);
    expect(meterKickFlash(Number.NaN, Number.NaN, 0)).toBe(0);
  });
});

// Build 15b step 2 (design spec §9.1 "罫バー強化版の仕上げ"). The forecast was
// that `bars-bold` could not be told from `bars` on the device. What tells
// them apart is put in numbers here: the tick stands clear of its rule (held,
// then falling) and is a cap wider than the rule.
describe('bars-bold, finished: the tick leaves its rule (build 15b step 2)', () => {
  /** One peak's table [peak, heldMs] run over `reaches`, one per frame. */
  function runPeak(reaches: number[], start: number[] = [0, 0], dtMs = FRAME_MS): number[][] {
    const out: number[][] = [];
    let table = start;
    for (const reach of reaches) {
      table = meterPeaksFrame(table, 1, reach, reach, reach, [1], dtMs) ?? table;
      out.push(table);
    }
    return out;
  }
  const frames = (ms: number) => Math.round(ms / FRAME_MS);

  test('the numbers: a 300 ms hold, a cap 1 px past the rule on each side', () => {
    expect(METER_PEAK_HOLD_MS).toBe(300);
    expect(METER_PEAK_OVERHANG).toBe(1);
    expect(meterPeakWidth()).toBe(METER_RULE_WIDTH + 2);
    expect(meterPeakWidth(4)).toBe(6);
  });

  test('a peak pushed up stays where it was left for the hold, then falls at the old rate, never under its rule', () => {
    // The rule drops from 0.8 to 0.2 at once.
    const run = runPeak(Array.from({ length: frames(1200) }, () => 0.2), [0.8, 0]);
    // Held: still at 0.8 just before the hold is over.
    expect(run[frames(280) - 1]![0]).toBe(0.8);
    // Falling after it: the full reach per METER_PEAK_FALL_MS.
    const a = run[frames(400)]![0]!;
    const b = run[frames(500)]![0]!;
    expect(a).toBeLessThan(0.8);
    expect((a - b) / (frames(500) - frames(400))).toBeCloseTo(FRAME_MS / METER_PEAK_FALL_MS, 9);
    // It lands on the rule (0.6 of the reach falls in 360 ms after the hold) and stays.
    expect(run[frames(300 + 360 + 60)]![0]).toBe(0.2);
    expect(run.at(-1)![0]).toBe(0.2);
    for (const [peak] of run) expect(peak!).toBeGreaterThanOrEqual(0.2);
  });

  test('a rule that comes back up takes its peak with it at once, and the hold starts over', () => {
    const down = runPeak(Array.from({ length: frames(200) }, () => 0.2), [0.8, 0]).at(-1)!;
    expect(down[0]).toBe(0.8);
    expect(down[1]!).toBeGreaterThan(150);
    const up = meterPeaksFrame(down, 1, 0.9, 0.9, 0.9, [1], FRAME_MS)!;
    expect(up).toEqual([0.9, 0]);
    // Dropped again: held a full 300 ms from here.
    const again = runPeak(Array.from({ length: frames(280) }, () => 0.1), up);
    expect(again.at(-1)![0]).toBe(0.9);
  });

  test('the held time: 0 on the rule, counting while over it, capped; the fall is the time past the hold', () => {
    expect(meterPeakHeld(120, 0.5, 0.5, FRAME_MS)).toBe(0);
    expect(meterPeakHeld(120, 0.5, 0.7, FRAME_MS)).toBe(0);
    expect(meterPeakHeld(120, 0.5, 0.2, 10)).toBe(130);
    expect(meterPeakHeld(120, 0.5, 0.2, 5000)).toBe(120 + METER_MAX_DT_MS);
    expect(meterPeakHeld(10_000, 0.5, 0.2, FRAME_MS)).toBe(METER_PEAK_HOLD_MS + METER_MAX_DT_MS);
    for (const broken of [Number.NaN, -5, -Infinity]) expect(meterPeakHeld(broken, 0.5, 0.2, 10)).toBe(10);
    expect(meterPeakHeld(120, 0.5, 0.2, Number.NaN)).toBe(120);
    expect(meterPeakFallDt(200, FRAME_MS)).toBe(0);
    expect(meterPeakFallDt(300, FRAME_MS)).toBe(0);
    expect(meterPeakFallDt(310, FRAME_MS)).toBeCloseTo(10, 9);
    expect(meterPeakFallDt(340, FRAME_MS)).toBeCloseTo(FRAME_MS, 9);
    expect(meterPeakFallDt(350, 5000)).toBe(METER_MAX_DT_MS);
    expect(meterPeakFallDt(Number.NaN, FRAME_MS)).toBe(0);
  });

  test('the row’s table: `count` peaks then `count` held times; null when nothing changed (a still room writes nothing)', () => {
    const count = 4;
    const shapes = [1, 0.8, 0.9, 1];
    const zeros = Array.from({ length: count * 2 }, () => 0);
    // Nothing sounds, nothing was up: no change.
    expect(meterPeaksFrame(zeros, count, 0, 0, 0, shapes, FRAME_MS)).toBeNull();
    // A reading lifts every peak to its rule's reach (band × shape).
    const up = meterPeaksFrame(zeros, count, 0.5, 0.5, 0.5, shapes, FRAME_MS)!;
    expect(up).toHaveLength(count * 2);
    expect(up.slice(0, count)).toEqual([0.5, 0.4, 0.45, 0.5]);
    expect(up.slice(count)).toEqual([0, 0, 0, 0]);
    // The same reading again: on its rule, nothing to write.
    expect(meterPeaksFrame(up, count, 0.5, 0.5, 0.5, shapes, FRAME_MS)).toBeNull();
    // Silence: the peaks hold (the held times count: a change), fall, land, and then nothing is written.
    let table = up;
    let writes = 0;
    let lastWriteAt = -1;
    for (let i = 0; i < frames(2000); i += 1) {
      const next = meterPeaksFrame(table, count, 0, 0, 0, shapes, FRAME_MS);
      if (next !== null) {
        table = next;
        writes += 1;
        lastWriteAt = i;
      }
    }
    expect(writes).toBeGreaterThan(0);
    expect(table.slice(0, count)).toEqual([0, 0, 0, 0]);
    expect(table.slice(count)).toEqual([0, 0, 0, 0]);
    // Hold 300 + fall 0.5 × 600 = 600 ms, and a frame to clear the held time.
    expect(lastWriteAt).toBeLessThan(frames(700));
    // A table of another length (the row's count changed) is rebuilt.
    expect(meterPeaksFrame([0, 0], count, 0, 0, 0, shapes, FRAME_MS)).toHaveLength(count * 2);
  });

  test('no time, no change; a late frame is one capped frame; broken entries come out clean', () => {
    const held = [0.8, 100];
    expect(meterPeaksFrame(held, 1, 0.2, 0.2, 0.2, [1], 0)).toBeNull();
    expect(meterPeaksFrame(held, 1, 0.2, 0.2, 0.2, [1], Number.NaN)).toBeNull();
    expect(meterPeaksFrame(held, 1, 0.2, 0.2, 0.2, [1], 5000)).toEqual(
      meterPeaksFrame(held, 1, 0.2, 0.2, 0.2, [1], METER_MAX_DT_MS),
    );
    const clean = meterPeaksFrame([Number.NaN, Number.NaN], 1, 0.3, 0.3, 0.3, [1], FRAME_MS)!;
    expect(clean).toEqual([0.3, 0]);
    for (const v of [Infinity, -Infinity, 7, -3]) {
      const out = meterPeaksFrame([v, v], 1, 0.3, 0.3, 0.3, [1], FRAME_MS)!;
      expect(out[0]!).toBeGreaterThanOrEqual(0.3);
      expect(out[0]!).toBeLessThanOrEqual(1);
      expect(out[1]!).toBeGreaterThanOrEqual(0);
      expect(out[1]!).toBeLessThanOrEqual(METER_PEAK_HOLD_MS + METER_MAX_DT_MS);
    }
  });

  test('the cap is centred on its rule and stays in the row at both ends', () => {
    const x = 24;
    const width = 342;
    const count = METER_BOLD_RULE_COUNT;
    for (let i = 0; i < count; i += 1) {
      const ruleX = meterRuleX(i, count, x, width);
      const tickX = meterPeakX(ruleX, x, width);
      expect(tickX).toBeGreaterThanOrEqual(x);
      expect(tickX + meterPeakWidth()).toBeLessThanOrEqual(x + width + 1e-9);
      if (i > 0 && i < count - 1) expect(tickX).toBeCloseTo(ruleX - METER_PEAK_OVERHANG, 9);
    }
    expect(meterPeakX(meterRuleX(0, count, x, width), x, width)).toBe(x);
    expect(meterPeakX(meterRuleX(count - 1, count, x, width), x, width)).toBeCloseTo(x + width - meterPeakWidth(), 9);
    // Neighbouring caps do not touch: the pitch (about 7 px) is wider than a cap (4 px).
    const pitch = meterRuleX(1, count, x, width) - meterRuleX(0, count, x, width);
    expect(pitch).toBeGreaterThan(meterPeakWidth() + 2);
    // A row too narrow for a cap keeps it at the row's left edge.
    expect(meterPeakX(5, 5, 3)).toBe(5);
  });

  describe('told from `bars`, in numbers', () => {
    // A band falling by 9 dB (0.3 of the 30 dB travel) and by 6 dB (0.2): ordinary music between two hits.
    const NINE_DB = [0.6, 0.3] as const;
    const SIX_DB = [0.5, 0.3] as const;

    test('as first built (no hold) the tick rode on its rule: under 1 px clear after a 9 dB drop, nothing after 6 dB', () => {
      const nine = meterPeakClearance(NINE_DB[0], NINE_DB[1], 0);
      expect(nine.maxGapPx).toBeLessThan(1);
      expect(nine.visibleMs).toBe(0);
      const six = meterPeakClearance(SIX_DB[0], SIX_DB[1], 0);
      expect(six.maxGapPx).toBeLessThan(0.05);
      expect(six.visibleMs).toBe(0);
    });

    test('now: about 9 px clear for over a third of a second after a 9 dB drop; 6 px after 6 dB', () => {
      const nine = meterPeakClearance(NINE_DB[0], NINE_DB[1]);
      expect(nine.maxGapPx).toBeGreaterThan(8);
      expect(nine.maxGapPx).toBeLessThan(0.3 * TRAVEL + 1e-9);
      expect(nine.visibleMs).toBeGreaterThan(330);
      expect(nine.visibleMs).toBeLessThan(450);
      const six = meterPeakClearance(SIX_DB[0], SIX_DB[1]);
      expect(six.maxGapPx).toBeGreaterThan(5.5);
      expect(six.visibleMs).toBeGreaterThan(250);
      // At least ten times the gap the first build gave.
      expect(nine.maxGapPx).toBeGreaterThan(10 * meterPeakClearance(NINE_DB[0], NINE_DB[1], 0).maxGapPx);
    });

    test('on the nameplate’s taller band the same drop stands further clear', () => {
      const plate = meterPeakClearance(NINE_DB[0], NINE_DB[1], METER_PEAK_HOLD_MS, PLATE_METER_MAX_HEIGHT - METER_BASE_HEIGHT);
      expect(plate.maxGapPx).toBeGreaterThan(14);
      expect(plate.visibleMs).toBeGreaterThan(meterPeakClearance(NINE_DB[0], NINE_DB[1]).visibleMs);
    });

    test('the still picture differs too: twice the rules at half the pitch, each with a cap twice its width', () => {
      const x = 24;
      const width = 342;
      const barsPitch = meterRuleX(1, METER_RULE_COUNT, x, width) - x;
      const boldPitch = meterRuleX(1, METER_BOLD_RULE_COUNT, x, width) - x;
      expect(METER_BOLD_RULE_COUNT).toBe(METER_RULE_COUNT * 2);
      expect(barsPitch / boldPitch).toBeGreaterThan(2);
      expect(meterPeakWidth() / METER_RULE_WIDTH).toBe(2);
      // `bars` has nothing over its rules: the ticks are ink it does not have.
      const ticks = meterBudget('bars-bold').steadyInk - 2 * meterBudget('bars').steadyInk;
      expect(ticks).toBeCloseTo(METER_BOLD_RULE_COUNT * meterPeakWidth() * METER_PEAK_HEIGHT * METER_OPACITY, 6);
    });
  });
});
