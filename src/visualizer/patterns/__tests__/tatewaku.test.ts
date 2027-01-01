import { earLevelFromDb } from '../../../audio/earLevel';
import {
  BACK_OPACITY_MAX,
  lightBudgetOf,
  PLATE_BACK_OPACITY_MAX,
  STEADY_LIGHT_MAX_255,
  VIZ_GAIN,
} from '../../discipline';
import { REACH_MAX } from '../../link';
import {
  TATEWAKU_AMP_BEAT,
  TATEWAKU_AMP_MAX,
  TATEWAKU_AMP_REST,
  TATEWAKU_LINES,
  TATEWAKU_OPACITY,
  TATEWAKU_RISE_MAX,
  TATEWAKU_RISE_MIN,
  TATEWAKU_SEGMENTS,
  TATEWAKU_STROKE,
  TATEWAKU_SWAY_MIN,
  TATEWAKU_WAVELENGTH,
  tatewakuAmplitude,
  tatewakuBudget,
  tatewakuFrame,
  tatewakuLinePoints,
  tatewakuLook,
  tatewakuRise,
  tatewakuSwayTarget,
} from '../tatewaku';

const LOUD = earLevelFromDb(-38);
const AREAS = [
  { left: 24, right: 351, top: 75, bottom: 510 },
  { left: 24, right: 366, top: 75, bottom: 605 },
  { left: 24, right: 406, top: 80, bottom: 690 },
];
const AREA = AREAS[1]!;
const PITCH = (AREA.right - AREA.left) / TATEWAKU_LINES;

type State = Parameters<typeof tatewakuFrame>[0];
type Input = Parameters<typeof tatewakuFrame>[1];
const START: State = { sway: 0, swell: 0, speed: 0, phase: 0, onsetSeenAtMs: 0 };
const input = (over: Partial<Input> = {}): Input => ({
  energy: 0,
  onsetAtMs: 0,
  confidence: 0.9,
  silence: 0,
  gain: VIZ_GAIN,
  ...over,
});

/** Runs `ms` of frames of `dtMs` with one input; `risen` is the whole distance the waves rose, in waves. */
function run(ms: number, over: Partial<Input>, from: State = START, dtMs = 16) {
  let s = from;
  let settled = false;
  let risen = 0;
  for (let t = dtMs; t <= ms; t += dtMs) {
    const f = tatewakuFrame(s, input(over), dtMs);
    risen += (f.speed * dtMs) / 1000;
    settled = f.settled;
    s = f;
  }
  return { ...s, settled, risen };
}

const length = (points: { x: number; y: number }[]) =>
  points.slice(1).reduce((sum, p, i) => sum + Math.hypot(p.x - points[i]!.x, p.y - points[i]!.y), 0);

describe('`tatewaku` 立涌 (design spec §9.1; build 15b step 2, in `curtain`’s place)', () => {
  test('six lines, each in the middle of its column, from the top of the area to its foot', () => {
    expect(TATEWAKU_LINES).toBe(6);
    for (let line = 0; line < TATEWAKU_LINES; line += 1) {
      const points = tatewakuLinePoints(line, 0.5, 0, 0.2, AREA);
      expect(points).toHaveLength(TATEWAKU_SEGMENTS + 1);
      expect(points[0]!.y).toBe(AREA.top);
      expect(points.at(-1)!.y).toBeCloseTo(AREA.bottom, 9);
      const middle = AREA.left + PITCH * (line + 0.5);
      for (const p of points) expect(Math.abs(p.x - middle)).toBeLessThanOrEqual(TATEWAKU_AMP_MAX * PITCH + 1e-9);
      // Top to foot, evenly.
      for (let i = 1; i < points.length; i += 1) {
        expect(points[i]!.y - points[i - 1]!.y).toBeCloseTo((AREA.bottom - AREA.top) / TATEWAKU_SEGMENTS, 9);
      }
    }
  });

  test('neighbouring lines mirror each other, so the columns between them swell and pinch in turn', () => {
    const a = tatewakuLinePoints(2, 1, 0, 0.1, AREA);
    const b = tatewakuLinePoints(3, 1, 0, 0.1, AREA);
    const gaps = a.map((p, i) => b[i]!.x - p.x);
    for (let i = 0; i < a.length; i += 1) {
      // Mirrored about the edge between the two columns.
      expect(a[i]!.x - (AREA.left + PITCH * 2.5)).toBeCloseTo(AREA.left + PITCH * 3.5 - b[i]!.x, 9);
      // They never meet: the gap stays over 0.48 of a column.
      expect(gaps[i]!).toBeGreaterThanOrEqual(PITCH * (1 - 2 * TATEWAKU_AMP_MAX) - 1e-9);
    }
    // The gap both widens past a column and narrows under one down the area.
    expect(Math.max(...gaps)).toBeGreaterThan(PITCH * 1.3);
    expect(Math.min(...gaps)).toBeLessThan(PITCH * 0.7);
    // Lines two apart are the same curve, one column pair over.
    const c = tatewakuLinePoints(4, 1, 0, 0.1, AREA);
    c.forEach((p, i) => expect(p.x - a[i]!.x).toBeCloseTo(PITCH * 2, 9));
  });

  test('the swing: narrow at rest, wider with the sway, a little more on a beat, never over 0.32 of a column', () => {
    expect(tatewakuAmplitude(0, 0, PITCH)).toBeCloseTo(TATEWAKU_AMP_REST * PITCH, 9);
    expect(tatewakuAmplitude(1, 0, PITCH)).toBeCloseTo((TATEWAKU_AMP_MAX - TATEWAKU_AMP_BEAT) * PITCH, 9);
    expect(tatewakuAmplitude(1, 1, PITCH)).toBeCloseTo(TATEWAKU_AMP_MAX * PITCH, 9);
    expect(tatewakuAmplitude(0.5, 0, PITCH)).toBeGreaterThan(tatewakuAmplitude(0, 0, PITCH));
    expect(tatewakuAmplitude(0.5, 1, PITCH) - tatewakuAmplitude(0.5, 0, PITCH)).toBeCloseTo(TATEWAKU_AMP_BEAT * PITCH, 9);
    for (const sway of [Number.NaN, Infinity, -Infinity, 7, -3]) {
      for (const swell of [Number.NaN, Infinity, -2, 9]) {
        const amplitude = tatewakuAmplitude(sway, swell, PITCH);
        expect(amplitude).toBeGreaterThanOrEqual(TATEWAKU_AMP_REST * PITCH - 1e-9);
        expect(amplitude).toBeLessThanOrEqual(TATEWAKU_AMP_MAX * PITCH + 1e-9);
      }
    }
    expect(tatewakuAmplitude(1, 1, Number.NaN)).toBe(0);
    expect(tatewakuAmplitude(1, 1, -4)).toBe(0);
  });

  test('a growing phase carries the waves upward; a whole wave later the lines are the same', () => {
    const wave = TATEWAKU_WAVELENGTH * PITCH;
    const at = (phase: number, y: number) => {
      // The line's x at a height, straight from the same sine the points are made from.
      const area = { ...AREA, bottom: AREA.top + y * TATEWAKU_SEGMENTS };
      return tatewakuLinePoints(0, 1, 0, phase, area)[1]!.x;
    };
    // What is at height y at phase 0 is a tenth of a wave higher at phase 0.1.
    expect(at(0.1, 100 - wave / 10)).toBeCloseTo(at(0, 100), 6);
    const a = tatewakuLinePoints(1, 0.7, 0.2, 0.25, AREA);
    const b = tatewakuLinePoints(1, 0.7, 0.2, 1.25, AREA);
    a.forEach((p, i) => expect(b[i]!.x).toBeCloseTo(p.x, 6));
    // A broken phase is the pattern at phase 0.
    expect(tatewakuLinePoints(1, 0.7, 0.2, Number.NaN, AREA)).toEqual(tatewakuLinePoints(1, 0.7, 0.2, 0, AREA));
  });

  test('the sway follows the sound within a beat (about 200 ms), far wider for a louder song', () => {
    // Build 35: a sway from a tenth to full, and a rise up to 0.5 waves a second.
    expect(TATEWAKU_SWAY_MIN).toBeLessThanOrEqual(0.1);
    expect(TATEWAKU_RISE_MAX / TATEWAKU_RISE_MIN).toBeGreaterThanOrEqual(8);
    expect(tatewakuSwayTarget(0, 0, VIZ_GAIN)).toBeCloseTo(TATEWAKU_SWAY_MIN, 9);
    expect(tatewakuSwayTarget(LOUD, 0, VIZ_GAIN)).toBeCloseTo(1, 6);
    expect(tatewakuSwayTarget(LOUD, 1, VIZ_GAIN)).toBe(0);
    const after500 = run(496, { energy: LOUD });
    expect(after500.sway).toBeGreaterThan(0.85);
    expect(after500.sway).toBeLessThan(0.97);
    const quiet = run(4000, { energy: 0 });
    const loud = run(4000, { energy: LOUD });
    expect(quiet.sway).toBeCloseTo(TATEWAKU_SWAY_MIN, 3);
    expect(loud.sway).toBeGreaterThan(0.99);
  });

  test('the steam rises faster with the energy: 0.06 to 0.5 waves a second', () => {
    expect(tatewakuRise(0)).toBeCloseTo(TATEWAKU_RISE_MIN, 12);
    expect(tatewakuRise(1)).toBeCloseTo(TATEWAKU_RISE_MAX, 12);
    expect(tatewakuRise(Number.NaN)).toBeCloseTo(TATEWAKU_RISE_MIN, 12);
    expect(tatewakuRise(9)).toBeCloseTo(TATEWAKU_RISE_MAX, 12);
    const quiet = run(6000, { energy: 0 });
    const loud = run(6000, { energy: LOUD });
    expect(quiet.speed).toBeCloseTo(TATEWAKU_RISE_MIN, 3);
    expect(loud.speed).toBeCloseTo(TATEWAKU_RISE_MAX, 3);
    expect(loud.speed).toBeLessThanOrEqual(TATEWAKU_RISE_MAX);
    // Once it runs, a second carries the waves on by the speed.
    const second = run(1000, { energy: LOUD }, loud, 20);
    expect(second.risen).toBeCloseTo(TATEWAKU_RISE_MAX, 2);
    // The phase stays within one wave.
    expect(second.phase).toBeGreaterThanOrEqual(0);
    expect(second.phase).toBeLessThan(1);
  });

  test('a beat swells the columns by the beat’s confidence, gone in about 250 ms; none in silence', () => {
    const beat = tatewakuFrame(START, input({ onsetAtMs: 1000 }), 16);
    expect(beat.swell).toBe(1);
    expect(beat.onsetSeenAtMs).toBe(1000);
    expect(run(256, { onsetAtMs: 1000 }, beat).swell).toBeLessThan(0.13);
    expect(run(2000, { onsetAtMs: 1000 }, beat).swell).toBe(0);
    expect(tatewakuFrame(START, input({ onsetAtMs: 1000, confidence: 0.25 }), 16).swell).toBeCloseTo(0.5, 9);
    expect(tatewakuFrame(START, input({ onsetAtMs: 1000, confidence: 0 }), 16).swell).toBe(0);
    const silent = tatewakuFrame(START, input({ onsetAtMs: 1000, silence: 1 }), 16);
    expect(silent.swell).toBe(0);
    expect(silent.onsetSeenAtMs).toBe(1000);
  });

  test('15d-3: a surge widens a beat’s swell inside the 0.26 cap; a kime landing is one full swell, with sound only', () => {
    const surging = tatewakuFrame(START, input({ onsetAtMs: 1000, reach: REACH_MAX }), 16);
    expect(surging.swell).toBeCloseTo(REACH_MAX, 12);
    // The wider swell shows at a middling sway, and the whole swing never passes the cap.
    expect(tatewakuAmplitude(0.3, REACH_MAX, PITCH)).toBeGreaterThan(tatewakuAmplitude(0.3, 1, PITCH));
    expect(tatewakuAmplitude(1, REACH_MAX, PITCH)).toBeCloseTo(TATEWAKU_AMP_MAX * PITCH, 9);
    const kime = tatewakuFrame(START, input({ confidence: 0, kime: true }), 16);
    expect(kime.swell).toBe(1);
    expect(run(2000, {}, kime).swell).toBe(0);
    expect(tatewakuFrame(START, input({ kime: true, silence: 1 }), 16).swell).toBe(0);
    // The light budget is the widest swing's, which the surge does not pass.
    expect(lightBudgetOf(tatewakuBudget(375, 667), 375, 667).ok).toBe(true);
  });

  test('in silence the rising slows to a stop within 1.5 s and the lines settle to the narrow pattern, where they were', () => {
    const running = run(4000, { energy: LOUD });
    const stopped = run(1500, { energy: LOUD, silence: 1 }, running);
    expect(stopped.speed).toBe(0);
    expect(stopped.risen).toBeGreaterThan(0);
    const rest = run(4000, { energy: LOUD, silence: 1 }, stopped);
    expect(rest.sway).toBe(0);
    expect(rest.swell).toBe(0);
    expect(rest.phase).toBe(stopped.phase);
    expect(rest.settled).toBe(true);
    // The pattern is still there: the rest swing, not straight rules.
    const points = tatewakuLinePoints(0, rest.sway, rest.swell, rest.phase, AREA);
    const xs = points.map((p) => p.x);
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(TATEWAKU_AMP_REST * PITCH);
    // And when the sound comes back it rises again.
    const back = run(500, { energy: 0 }, rest);
    expect(back.speed).toBeGreaterThan(0);
    expect(back.settled).toBe(false);
  });

  test('a late frame counts as 50 ms; no time changes nothing; broken state and input come out clean', () => {
    const s = run(2000, { energy: LOUD });
    const late = tatewakuFrame(s, input({ energy: LOUD }), 5000);
    const capped = tatewakuFrame(s, input({ energy: LOUD }), 50);
    expect(late.phase).toBeCloseTo(capped.phase, 12);
    expect(late.sway).toBeCloseTo(capped.sway, 12);
    for (const dt of [0, -5, Number.NaN]) {
      const f = tatewakuFrame(s, input({ energy: LOUD }), dt);
      expect(f.phase).toBe(s.phase);
      expect(f.sway).toBe(s.sway);
      expect(f.speed).toBe(s.speed);
    }
    const broken = tatewakuFrame(
      { sway: Number.NaN, swell: Infinity, speed: Number.NaN, phase: Number.NaN, onsetSeenAtMs: 0 },
      input({ energy: Number.NaN, onsetAtMs: Number.NaN, confidence: Number.NaN }),
      16,
    );
    for (const v of [broken.sway, broken.swell, broken.phase]) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
    }
    expect(broken.speed).toBeGreaterThanOrEqual(0);
    expect(broken.speed).toBeLessThanOrEqual(TATEWAKU_RISE_MAX);
    expect(tatewakuFrame({ ...s, speed: Infinity }, input({ energy: LOUD }), 16).speed).toBeLessThanOrEqual(TATEWAKU_RISE_MAX);
  });

  test('every point stays in the print area on every screen, whatever the state', () => {
    const values = [0, 0.5, 1, Number.NaN, Infinity, -2, 9];
    for (const area of AREAS) {
      for (const sway of values) {
        for (const swell of values) {
          for (const phase of [0, 0.13, 0.5, 0.87, Number.NaN, 12.4]) {
            for (let line = 0; line < TATEWAKU_LINES; line += 1) {
              for (const p of tatewakuLinePoints(line, sway, swell, phase, area)) {
                expect(p.x).toBeGreaterThanOrEqual(area.left - 1e-9);
                expect(p.x).toBeLessThanOrEqual(area.right + 1e-9);
                expect(p.y).toBeGreaterThanOrEqual(area.top - 1e-9);
                expect(p.y).toBeLessThanOrEqual(area.bottom + 1e-9);
              }
            }
          }
        }
      }
    }
  });

  test('the look: 1 px at the back patterns’ full opacity (the curtain could only afford 0.18); on the nameplate 2 px', () => {
    expect(tatewakuLook()).toEqual({ stroke: TATEWAKU_STROKE, opacity: TATEWAKU_OPACITY });
    expect(TATEWAKU_OPACITY).toBe(BACK_OPACITY_MAX);
    expect(tatewakuLook('standard')).toEqual(tatewakuLook());
    const plate = tatewakuLook('plate');
    expect(plate.stroke).toBe(2);
    expect(plate.opacity).toBeLessThanOrEqual(PLATE_BACK_OPACITY_MAX);
    // The curtain's 32 full-height rules at the same opacity would be far over the steady cap.
    const curtain = 32 * 932 * 1 * BACK_OPACITY_MAX;
    expect(lightBudgetOf({ steadyInk: curtain, flashArea: 0, flashInk: 0 }, 375, 667).steady255).toBeGreaterThan(
      4 * STEADY_LIGHT_MAX_255,
    );
  });

  test('the budget is no less than the ink of the widest pattern at any phase, keeps within the caps, and never flashes', () => {
    for (const presence of ['standard', 'plate'] as const) {
      const look = tatewakuLook(presence);
      for (const area of AREAS) {
        const budget = tatewakuBudget(area.right - area.left, area.bottom - area.top, presence);
        for (let phase = 0; phase < 1; phase += 0.05) {
          let drawn = 0;
          for (let line = 0; line < TATEWAKU_LINES; line += 1) drawn += length(tatewakuLinePoints(line, 1, 1, phase, area));
          expect(budget.steadyInk).toBeGreaterThanOrEqual(drawn * look.stroke * look.opacity);
        }
        expect(budget.flashArea).toBe(0);
        expect(budget.flashInk).toBe(0);
      }
      const worst = tatewakuBudget(undefined, undefined, presence);
      for (const [w, h] of [
        [375, 667],
        [390, 844],
        [430, 932],
      ]) {
        expect(lightBudgetOf(worst, w!, h!, presence).ok).toBe(true);
      }
    }
  });
});
