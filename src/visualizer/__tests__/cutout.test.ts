import {
  CUTOUT_FEATHER_PX,
  cutoutBlurSigma,
  hardClip,
  holeOpenness,
  holesFor,
  holeShape,
  holesSettleAtMs,
  LINE_CUTOUT_EDGE,
} from '../cutout';
import type { CutoutHole } from '../cutout';
import { LINE_CLEARANCE_PX, lineClearance } from '../patterns';

const LINE = { x: 100, y: 200, width: 120, height: 60 };
const hole = (motion: 'open' | 'close', startMs: number, durationMs: number, key = 'line:0'): CutoutHole => ({
  key,
  bounds: LINE,
  motion,
  startMs,
  durationMs,
});

describe('the line’s cut-out (design spec §9.4 decision 6)', () => {
  test('the soft edge (E3) with close-and-open (M3) is the default; the hard cut is the fallback switch', () => {
    expect(LINE_CUTOUT_EDGE).toBe('soft');
  });

  test('an opening hole goes 0 → 1 over its line’s entrance, a closing one 1 → 0 over its exit, eased', () => {
    expect(holeOpenness('open', 1000, 400, 900)).toBe(0);
    expect(holeOpenness('open', 1000, 400, 1000)).toBe(0);
    expect(holeOpenness('open', 1000, 400, 1200)).toBeCloseTo(0.5, 9);
    expect(holeOpenness('open', 1000, 400, 1400)).toBe(1);
    expect(holeOpenness('close', 1000, 300, 1000)).toBe(1);
    expect(holeOpenness('close', 1000, 300, 1300)).toBe(0);
    // Eased: slow at both ends.
    expect(holeOpenness('open', 0, 400, 40)).toBeLessThan(0.1);
    // Monotonic.
    let last = -1;
    for (let t = 0; t <= 400; t += 10) {
      const o = holeOpenness('open', 0, 400, t);
      expect(o).toBeGreaterThanOrEqual(last);
      last = o;
    }
  });

  test('a zero-length motion (a `cut` entrance) is a step; a clock past every motion (+∞) stands at the end', () => {
    expect(holeOpenness('open', 1000, 0, 999)).toBe(0);
    expect(holeOpenness('open', 1000, 0, 1000)).toBe(1);
    expect(holeOpenness('open', 1000, 400, Number.POSITIVE_INFINITY)).toBe(1);
    expect(holeOpenness('close', 1000, 400, Number.POSITIVE_INFINITY)).toBe(0);
    expect(holeOpenness('open', Number.NEGATIVE_INFINITY, 0, 5)).toBe(1);
  });

  test('fully open, the soft hole’s erased core is the clearance (bounds + 16 px), feathered beyond it', () => {
    const s = holeShape(LINE, 1, 'soft');
    const c = lineClearance(LINE);
    const half = CUTOUT_FEATHER_PX / 2;
    expect(s.x).toBeCloseTo(c.x - half, 9);
    expect(s.y).toBeCloseTo(c.y - half, 9);
    expect(s.width).toBeCloseTo(c.width + CUTOUT_FEATHER_PX, 9);
    expect(s.height).toBeCloseTo(c.height + CUTOUT_FEATHER_PX, 9);
    // The blur (2σ each side of the edge) spans the feather: ≥ 98 % erased from the clearance in.
    expect(2 * cutoutBlurSigma()).toBeCloseTo(half, 9);
    expect(LINE_CLEARANCE_PX).toBe(16);
  });

  test('the hard hole is the clearance exactly', () => {
    const s = holeShape(LINE, 1, 'hard');
    expect({ x: s.x, y: s.y, width: s.width, height: s.height }).toEqual(lineClearance(LINE));
    expect(hardClip(LINE).rect).toEqual(lineClearance(LINE));
  });

  test('a hole opens and closes about its own centre, never sliding to another line', () => {
    const cx = LINE.x + LINE.width / 2;
    const cy = LINE.y + LINE.height / 2;
    for (const o of [0, 0.25, 0.5, 1]) {
      const s = holeShape(LINE, o, 'soft');
      expect(s.x + s.width / 2).toBeCloseTo(cx, 9);
      expect(s.y + s.height / 2).toBeCloseTo(cy, 9);
      expect(s.r).toBeLessThanOrEqual(Math.min(s.width, s.height) / 2 + 1e-9);
    }
    const shut = holeShape(LINE, 0, 'soft');
    expect(shut.width).toBe(0);
    expect(shut.height).toBe(0);
    expect(holeShape(LINE, Number.NaN, 'soft').width).toBe(0);
    expect(holeShape(LINE, 7, 'soft').width).toBe(holeShape(LINE, 1, 'soft').width);
  });

  test('soft keeps both holes (closing and opening); hard keeps the line on stage’s only, open at once (M1)', () => {
    const both = [hole('close', 1000, 300, 'line:0'), hole('open', 1000, 600, 'line:1')];
    expect(holesFor('soft', both)).toHaveLength(2);
    const hard = holesFor('hard', both);
    expect(hard).toHaveLength(1);
    expect(hard[0]!.key).toBe('line:1');
    expect(holeOpenness(hard[0]!.motion, hard[0]!.startMs, hard[0]!.durationMs, 1000)).toBe(1);
    expect(holesFor('hard', [hole('close', 1000, 300)])).toHaveLength(0);
  });

  test('the holes stop following the clock once the last one has finished', () => {
    expect(holesSettleAtMs([])).toBe(Number.NEGATIVE_INFINITY);
    expect(holesSettleAtMs([hole('close', 1000, 300), hole('open', 1000, 600)])).toBe(1600);
  });
});
