import { earLevelFromDb } from '../../../audio/earLevel';
import { BACK_OPACITY_MAX, lightBudgetOf, PLATE_BACK_OPACITY_MAX, VIZ_GAIN } from '../../discipline';
import { REACH_MAX } from '../../link';
import {
  RING_BASE,
  RING_BREATH,
  RING_OPACITY,
  RING_RADIUS,
  RING_REACH,
  RING_RULES,
  RING_STROKE,
  ringBandAt,
  ringBudget,
  ringFrame,
  ringLook,
  ringPoints,
  ringRadius,
  ringRuleLength,
  ringSize,
} from '../ring';

const LOUD = earLevelFromDb(-38);
const AREAS = [
  { left: 24, right: 351, top: 75, bottom: 510 },
  { left: 24, right: 366, top: 75, bottom: 605 },
  { left: 24, right: 406, top: 80, bottom: 690 },
];
const AREA = AREAS[1]!;
const CX = (AREA.left + AREA.right) / 2;
const CY = (AREA.top + AREA.bottom) / 2;

type State = Parameters<typeof ringFrame>[0];
type Input = Parameters<typeof ringFrame>[1];
const START: State = { low: 0, mid: 0, high: 0, breath: 0, onsetSeenAtMs: 0 };
const input = (over: Partial<Input> = {}): Input => ({
  low: 0,
  mid: 0,
  high: 0,
  onsetAtMs: 0,
  confidence: 0.9,
  silence: 0,
  gain: VIZ_GAIN,
  ...over,
});

/** Runs `ms` of frames of `dtMs` with one input. */
function run(ms: number, over: Partial<Input>, from: State = START, dtMs = 16) {
  let s = from;
  let settled = false;
  for (let t = dtMs; t <= ms; t += dtMs) {
    const f = ringFrame(s, input(over), dtMs);
    settled = f.settled;
    s = f;
  }
  return { ...s, settled };
}

/** The rules of a point list: [inner, outer] for the right one and its mirror, per rule of a side. */
function rules(points: { x: number; y: number }[]) {
  const out: { right: number; left: number; rightIn: { x: number; y: number }; leftIn: { x: number; y: number } }[] = [];
  for (let i = 0; i + 3 < points.length; i += 4) {
    const [ri, ro, li, lo] = [points[i]!, points[i + 1]!, points[i + 2]!, points[i + 3]!];
    out.push({
      right: Math.hypot(ro.x - ri.x, ro.y - ri.y),
      left: Math.hypot(lo.x - li.x, lo.y - li.y),
      rightIn: ri,
      leftIn: li,
    });
  }
  return out;
}

describe('`ring` 円環スペクトラム (design spec §9.1; build 15b step 2)', () => {
  test('64 rules on a circle about the middle of the area, the left half the right half mirrored', () => {
    expect(RING_RULES).toBe(64);
    const points = ringPoints(0.7, 0.4, 0.2, 0, AREA);
    expect(points).toHaveLength(RING_RULES * 2);
    const size = ringSize(AREA);
    expect(size).toBe(AREA.right - AREA.left);
    for (let i = 0; i < points.length; i += 4) {
      const [ri, ro, li, lo] = [points[i]!, points[i + 1]!, points[i + 2]!, points[i + 3]!];
      // Mirrored about the vertical through the centre.
      expect(li.x).toBeCloseTo(2 * CX - ri.x, 9);
      expect(lo.x).toBeCloseTo(2 * CX - ro.x, 9);
      expect(li.y).toBe(ri.y);
      expect(lo.y).toBe(ro.y);
      // The inner end is on the circle, the rule points outward, and no rule lies on the axis.
      expect(Math.hypot(ri.x - CX, ri.y - CY)).toBeCloseTo(RING_RADIUS * size, 6);
      expect(Math.hypot(ro.x - CX, ro.y - CY)).toBeGreaterThan(Math.hypot(ri.x - CX, ri.y - CY));
      expect(ri.x).toBeGreaterThan(CX);
    }
  });

  test('the foot of the circle is the low band, the top the high band, the sides the mid band', () => {
    const half = RING_RULES / 2;
    expect(ringBandAt(0, 0.9, 0.5, 0.1)).toBeCloseTo(0.9, 9);
    expect(ringBandAt(half - 1, 0.9, 0.5, 0.1)).toBeCloseTo(0.1, 9);
    expect(ringBandAt((half - 1) / 2, 0.9, 0.5, 0.1)).toBeCloseTo(0.5, 9);
    // Only the low band sounds: the rules at the foot are long, those at the top stay at the base.
    const low = rules(ringPoints(1, 0, 0, 0, AREA));
    expect(low[0]!.rightIn.y).toBeGreaterThan(CY);
    expect(low.at(-1)!.rightIn.y).toBeLessThan(CY);
    expect(low[0]!.right).toBeGreaterThan(20);
    expect(low.at(-1)!.right).toBeCloseTo(RING_BASE, 6);
    // Only the high band: the other way round.
    const high = rules(ringPoints(0, 0, 1, 0, AREA));
    expect(high[0]!.right).toBeCloseTo(RING_BASE, 6);
    expect(high.at(-1)!.right).toBeGreaterThan(20);
    for (const r of [...low, ...high]) expect(r.left).toBeCloseTo(r.right, 9);
  });

  test('a rule’s length follows its band from the 3 px base to the reach, by its shape, clamped', () => {
    const size = 342;
    expect(ringRuleLength(0, 1, size)).toBe(RING_BASE);
    expect(ringRuleLength(1, 1, size)).toBeCloseTo(RING_REACH * size, 9);
    expect(ringRuleLength(0.5, 1, size)).toBeCloseTo(RING_BASE + (RING_REACH * size - RING_BASE) / 2, 9);
    expect(ringRuleLength(1, 0.8, size)).toBeLessThan(ringRuleLength(1, 1, size));
    for (const broken of [Number.NaN, Infinity, -Infinity, 7, -3]) {
      for (const length of [ringRuleLength(broken, 1, size), ringRuleLength(1, broken, size), ringRuleLength(broken, broken, size)]) {
        expect(length).toBeGreaterThanOrEqual(RING_BASE);
        expect(length).toBeLessThanOrEqual(RING_REACH * size + 1e-9);
      }
    }
    // An area too small for a reach keeps the base.
    expect(ringRuleLength(1, 1, 10)).toBe(RING_BASE);
  });

  test('the radius breathes by 2 % on a beat, by 2 % × REACH_MAX at most in a surge (15d-3)', () => {
    const size = 342;
    expect(RING_BREATH).toBe(0.02);
    expect(ringRadius(size, 0)).toBeCloseTo(RING_RADIUS * size, 9);
    expect(ringRadius(size, 1)).toBeCloseTo(RING_RADIUS * size * 1.02, 9);
    expect(ringRadius(size, REACH_MAX)).toBeCloseTo(RING_RADIUS * size * (1 + RING_BREATH * REACH_MAX), 9);
    for (const breath of [-1, 0, 0.3, 1, 5, Number.NaN, Infinity]) {
      const ratio = ringRadius(size, breath) / (RING_RADIUS * size);
      expect(ratio).toBeGreaterThanOrEqual(1);
      expect(ratio).toBeLessThanOrEqual(1 + RING_BREATH * REACH_MAX + 1e-12);
    }
  });

  test('the followers head for the bands’ readings in about 120 ms and lie down in silence', () => {
    const up = run(120, { low: LOUD, mid: LOUD, high: LOUD });
    // Seven 16 ms frames = 112 ms of a 120 ms follower.
    expect(up.low).toBeGreaterThan(0.55);
    expect(up.low).toBeLessThan(0.68);
    expect(up.mid).toBe(up.low);
    const full = run(2000, { low: LOUD, mid: 0, high: 0 });
    expect(full.low).toBeCloseTo(1, 6);
    expect(full.mid).toBe(0);
    const down = run(2000, { low: LOUD, silence: 1 }, full);
    expect(down.low).toBe(0);
    expect(down.settled).toBe(true);
  });

  test('a beat sets the breath by the beat’s confidence; it is gone in about 250 ms; no beat in silence', () => {
    const beat = ringFrame(START, input({ onsetAtMs: 1000, confidence: 0.9 }), 16);
    expect(beat.breath).toBe(1);
    expect(beat.onsetSeenAtMs).toBe(1000);
    // The same onset again is no new beat.
    const after = ringFrame(beat, input({ onsetAtMs: 1000 }), 16);
    expect(after.breath).toBeLessThan(1);
    const later = run(256, { onsetAtMs: 1000 }, beat);
    expect(later.breath).toBeLessThan(0.13);
    expect(run(2000, { onsetAtMs: 1000 }, beat).breath).toBe(0);
    // A guessed beat barely breathes; none at no confidence.
    expect(ringFrame(START, input({ onsetAtMs: 1000, confidence: 0.25 }), 16).breath).toBeCloseTo(0.5, 9);
    expect(ringFrame(START, input({ onsetAtMs: 1000, confidence: 0 }), 16).breath).toBe(0);
    // Silence: the onset is seen, nothing breathes.
    const silent = ringFrame(START, input({ onsetAtMs: 1000, silence: 1 }), 16);
    expect(silent.breath).toBe(0);
    expect(silent.onsetSeenAtMs).toBe(1000);
  });

  test('15d-3: a surge widens a beat’s breath; a kime landing is one full breath, with sound only', () => {
    const plain = ringFrame(START, input({ onsetAtMs: 1000, confidence: 0.9 }), 16);
    const surging = ringFrame(START, input({ onsetAtMs: 1000, confidence: 0.9, reach: REACH_MAX }), 16);
    expect(plain.breath).toBe(1);
    expect(surging.breath).toBeCloseTo(REACH_MAX, 12);
    // A broken or out-of-range reach is no reach.
    expect(ringFrame(START, input({ onsetAtMs: 1000, reach: Number.NaN }), 16).breath).toBe(1);
    expect(ringFrame(START, input({ onsetAtMs: 1000, reach: 9 }), 16).breath).toBeCloseTo(REACH_MAX, 12);
    // The kime breath ignores the beat's confidence; it decays like a beat's.
    const kime = ringFrame(START, input({ confidence: 0, kime: true }), 16);
    expect(kime.breath).toBe(1);
    expect(run(2000, {}, kime).breath).toBe(0);
    expect(ringFrame(START, input({ confidence: 0, kime: true, silence: 1 }), 16).breath).toBe(0);
  });

  test('a still room settles: the frame changes nothing, so nothing is written', () => {
    const still = ringFrame(START, input({ silence: 1 }), 16);
    expect(still.settled).toBe(true);
    const sounding = ringFrame(START, input({ low: LOUD }), 16);
    expect(sounding.settled).toBe(false);
    // A steady tone settles too, once the followers are on it.
    const steady = run(3000, { low: LOUD, mid: LOUD, high: LOUD });
    expect(steady.settled).toBe(true);
  });

  test('a late frame counts as 50 ms; no time changes nothing; broken state and input come out clean', () => {
    const s = run(200, { low: LOUD });
    expect(ringFrame(s, input({ low: LOUD }), 5000).low).toBeCloseTo(ringFrame(s, input({ low: LOUD }), 50).low, 12);
    for (const dt of [0, -5, Number.NaN]) {
      const f = ringFrame(s, input({ low: LOUD }), dt);
      expect(f.low).toBe(s.low);
      expect(f.breath).toBe(s.breath);
    }
    const broken = ringFrame(
      { low: Number.NaN, mid: Infinity, high: -Infinity, breath: Number.NaN, onsetSeenAtMs: 0 },
      input({ low: Number.NaN, mid: Infinity, high: -3, onsetAtMs: Number.NaN, confidence: Number.NaN }),
      16,
    );
    for (const v of [broken.low, broken.mid, broken.high, broken.breath]) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
    }
    expect(broken.onsetSeenAtMs).toBe(0);
  });

  test('every point stays in the print area on every screen, whatever the readings', () => {
    const values = [0, 0.5, 1, Number.NaN, Infinity, -2, 9];
    for (const area of AREAS) {
      for (const low of values) {
        for (const high of values) {
          const points = ringPoints(low, 1, high, 1, area);
          expect(points).toHaveLength(RING_RULES * 2);
          for (const p of points) {
            expect(p.x).toBeGreaterThanOrEqual(area.left - 1e-9);
            expect(p.x).toBeLessThanOrEqual(area.right + 1e-9);
            expect(p.y).toBeGreaterThanOrEqual(area.top - 1e-9);
            expect(p.y).toBeLessThanOrEqual(area.bottom + 1e-9);
          }
        }
      }
      // At full reach and a surge's full breath the ring is inside without the clamp: its outer end is under half the side.
      expect(ringRadius(ringSize(area), REACH_MAX) + RING_REACH * ringSize(area)).toBeLessThan(ringSize(area) / 2);
    }
  });

  test('deterministic: the same readings, the same ring', () => {
    expect(ringPoints(0.3, 0.6, 0.2, 0.4, AREA)).toEqual(ringPoints(0.3, 0.6, 0.2, 0.4, AREA));
  });

  test('the look: 1.5 px at the back cap; on the nameplate 2 px at the nameplate’s back cap', () => {
    expect(ringLook()).toEqual({ stroke: RING_STROKE, opacity: RING_OPACITY });
    expect(RING_OPACITY).toBeLessThanOrEqual(BACK_OPACITY_MAX);
    expect(ringLook('standard')).toEqual(ringLook());
    expect(ringLook('plate')).toEqual({ stroke: 2, opacity: PLATE_BACK_OPACITY_MAX });
  });

  test('the budget is no less than the ink of the fullest ring, keeps within the caps, and never flashes', () => {
    for (const presence of ['standard', 'plate'] as const) {
      const look = ringLook(presence);
      for (const area of AREAS) {
        const drawn = rules(ringPoints(1, 1, 1, 1, area)).reduce((sum, r) => sum + r.right + r.left, 0);
        const budget = ringBudget(area.right - area.left, area.bottom - area.top, presence);
        expect(budget.steadyInk).toBeGreaterThanOrEqual(drawn * look.stroke * look.opacity);
        expect(budget.flashArea).toBe(0);
        expect(budget.flashInk).toBe(0);
      }
      const worst = ringBudget(undefined, undefined, presence);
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
