import type { LineDirection } from '../../direction/types';
import { layoutLine, printArea } from '../layout';
import type { GlyphMeasure, LineLayout, PlacedGlyph } from '../layout';
import {
  BREATHE_TRACKING_EM,
  CONDENSE_FOLD_SHARE,
  CONDENSE_RULE_OPACITY,
  CONDENSE_RULE_WIDTH,
  condenseFold,
  condenseGlyphOpacity,
  condenseRule,
  condenseScaleX,
  glyphCell,
  KAKEJIKU_FAR,
  KAKEJIKU_ROD_FADE_MS,
  kakejikuProgress,
  kakejikuRevealY,
  kakejikuRodOpacity,
  kakejikuRodY,
  PROOF_DRAW_MS,
  PROOF_MARKS_FADE_MS,
  PROOF_STEP_MS,
  proofGlyphOpacity,
  proofGroupSize,
  proofMarksOpacity,
  proofSlashes,
  proofStartMs,
  proofStrikeEndMs,
  proofStrokeProgress,
  TRACK_IN_START_EM,
  TRACK_MAX_GLYPHS,
  TRACK_OUT_START_EM,
  withLineParts,
} from '../lineParts';

const vp = { width: 390, height: 844, insetTop: 59, insetBottom: 34 };
const measure: GlyphMeasure = (_ch, size) => ({ advance: size, ascent: -size * 0.88, descent: size * 0.12 });
const AREA = printArea(vp, measure('字', vp.width * 0.045).ascent);
/** Size m on this viewport: one em of the lines below. */
const M = vp.width * 0.08;

const base: LineDirection = {
  font: 'mincho',
  weight: 'regular',
  size: 'm',
  orientation: 'horizontal',
  entrance: 'fade',
  hold: 'still',
  emphasis: [],
  accent: false,
  ornament: 'none',
};
const lay = (text: string, over: Partial<LineDirection> = {}) => {
  const direction = { ...base, ...over };
  const layout = layoutLine(text, direction, vp, measure, AREA);
  return { direction, layout, parts: withLineParts(layout, direction, AREA) };
};
const partOf = (glyph: PlacedGlyph) => glyph.part!;

describe('withLineParts', () => {
  test('layoutLine numbers the rows (columns) its glyphs are in', () => {
    expect(lay('夜の底').layout.glyphs.map((g) => g.line)).toEqual([0, 0, 0]);
    // 14 glyphs of size m do not fit one row of the print area: they wrap.
    const wrapped = lay('あいうえおかきくけこさしすせ').layout;
    expect(wrapped.columns).toBe(2);
    expect(new Set(wrapped.glyphs.map((g) => g.line))).toEqual(new Set([0, 1]));
    expect(wrapped.glyphs.map((g) => g.line)).toEqual([...wrapped.glyphs.map((g) => g.line)].sort());
  });

  test('a direction that uses none of the parts gets its layout back untouched', () => {
    const { layout, parts } = lay('夜の底', { entrance: 'fade', hold: 'pulse' });
    expect(parts).toBe(layout);
    expect(layout.glyphs.every((g) => g.part === undefined)).toBe(true);
  });

  test('an empty line is returned as it is', () => {
    const { layout, parts } = lay('', { entrance: 'track-in' });
    expect(parts).toBe(layout);
  });

  test('the glyphs, the bounds and the size are not moved', () => {
    const { layout, parts } = lay('夜の底', { entrance: 'track-in' });
    expect(parts.bounds).toEqual(layout.bounds);
    expect(parts.sizePx).toBe(layout.sizePx);
    expect(parts.glyphs.map(({ part: _part, ...glyph }) => glyph)).toEqual(layout.glyphs);
  });

  describe('track-in', () => {
    test('starts 0.6em of letter-spacing open along a horizontal row, every gap the same', () => {
      const { parts } = lay('夜の底', { entrance: 'track-in', placement: 'center' });
      const open = parts.glyphs.map((g) => g.x + partOf(g).trackX);
      expect(open[1]! - open[0]!).toBeCloseTo(M * (1 + TRACK_IN_START_EM), 8);
      expect(open[2]! - open[1]!).toBeCloseTo(M * (1 + TRACK_IN_START_EM), 8);
      // A centred line opens about its centre.
      expect(partOf(parts.glyphs[1]!).trackX).toBeCloseTo(0, 8);
      expect(partOf(parts.glyphs[0]!).trackX).toBeCloseTo(-partOf(parts.glyphs[2]!).trackX, 8);
      expect(parts.glyphs.every((g) => partOf(g).trackY === 0)).toBe(true);
    });

    test('a vertical column opens along y', () => {
      const { parts } = lay('夜の底', { entrance: 'track-in', orientation: 'vertical', placement: 'center' });
      const open = parts.glyphs.map((g) => g.y + partOf(g).trackY);
      expect(open[1]! - open[0]!).toBeCloseTo(M * (1 + TRACK_IN_START_EM), 8);
      expect(parts.glyphs.every((g) => partOf(g).trackX === 0)).toBe(true);
    });

    test('a line at the edge of the area opens inward: the open block stays inside the print area', () => {
      for (const placement of [undefined, 'top-left', 'bottom-right', 'top-right', 'bottom-left'] as const) {
        for (const orientation of ['horizontal', 'vertical'] as const) {
          const { parts } = lay('夜の底で灯を', { entrance: 'track-in', orientation, placement });
          const vertical = orientation === 'vertical';
          const open = parts.glyphs.map((g) => (vertical ? g.y + partOf(g).trackY : g.x + partOf(g).trackX));
          // Still 0.6em open: there is room, only not on both sides.
          expect(open[1]! - open[0]!).toBeCloseTo(M * (1 + TRACK_IN_START_EM), 8);
          const home = parts.glyphs.map((g) => (vertical ? g.y : g.x));
          const b = parts.bounds;
          const [start, end] = vertical ? [b.y, b.y + b.height] : [b.x, b.x + b.width];
          const [areaStart, areaEnd] = vertical ? [AREA.top, AREA.bottom] : [AREA.left, AREA.right];
          // The first glyph moves by (open − home); the block's ends move with its end glyphs.
          const openStart = start + (open[0]! - home[0]!);
          const openEnd = end + (open[open.length - 1]! - home[home.length - 1]!);
          expect(openStart).toBeGreaterThanOrEqual(areaStart - 1e-6);
          expect(openEnd).toBeLessThanOrEqual(areaEnd + 1e-6);
        }
      }
    });

    test('the starting spacing is cut down when the open block would not fit', () => {
      // Ten glyphs of size m fill 312 of the row's 342px: only 30px to open into.
      const { parts } = lay('あいうえおかきくけこ', { entrance: 'track-in' });
      expect(parts.columns).toBe(1);
      const open = parts.glyphs.map((g) => g.x + partOf(g).trackX);
      const gap = open[1]! - open[0]! - M;
      expect(gap).toBeGreaterThan(0);
      expect(gap).toBeLessThan(M * TRACK_IN_START_EM);
      expect(open[0]!).toBeGreaterThanOrEqual(AREA.left - 1e-6);
      expect(open[9]! + M).toBeLessThanOrEqual(AREA.right + 1e-6);
    });

    test('a one-glyph line has nothing to close: it only inks in', () => {
      const { parts } = lay('朝', { entrance: 'track-in' });
      expect(partOf(parts.glyphs[0]!)).toMatchObject({ trackX: 0, trackY: 0 });
    });

    test('the fit gate of the director is 14 glyphs', () => expect(TRACK_MAX_GLYPHS).toBe(14));
  });

  describe('track-out', () => {
    test('starts 0.15em closed about the row centre, short of the glyphs touching', () => {
      const { parts } = lay('夜の底', { entrance: 'track-out' });
      const closed = parts.glyphs.map((g) => g.x + partOf(g).trackX);
      expect(closed[1]! - closed[0]!).toBeCloseTo(M * (1 + TRACK_OUT_START_EM), 8);
      expect(closed[1]! - closed[0]!).toBeGreaterThan(0);
      expect(partOf(parts.glyphs[1]!).trackX).toBeCloseTo(0, 8);
      expect(partOf(parts.glyphs[0]!).trackX).toBeGreaterThan(0);
      expect(partOf(parts.glyphs[2]!).trackX).toBeLessThan(0);
    });
  });

  describe('the letter-spacing breath', () => {
    test('each glyph knows its distance from its row centre per 1em of spacing', () => {
      const horizontal = lay('夜の底', { hold: 'breathe' }).parts;
      expect(horizontal.glyphs.map((g) => partOf(g).emX)).toEqual([-M, 0, M].map((v) => expect.closeTo(v, 8)));
      expect(horizontal.glyphs.every((g) => partOf(g).emY === 0)).toBe(true);
      const vertical = lay('夜の底', { hold: 'breathe', orientation: 'vertical' }).parts;
      expect(vertical.glyphs.map((g) => partOf(g).emY)).toEqual([-M, 0, M].map((v) => expect.closeTo(v, 8)));
      // breathe alone starts no tracking entrance.
      expect(horizontal.glyphs.every((g) => partOf(g).trackX === 0 && partOf(g).trackY === 0)).toBe(true);
    });

    test('each row breathes about its own centre', () => {
      const glyph = (index: number, line: number): PlacedGlyph => ({
        char: '字',
        index,
        x: 0,
        y: 0,
        rotateDeg: 0,
        sizePx: 20,
        emphasized: false,
        line,
      });
      const layout: LineLayout = {
        glyphs: [glyph(0, 0), glyph(1, 0), glyph(2, 0), glyph(3, 1), glyph(4, 1)],
        sizePx: 20,
        bounds: { x: 0, y: 0, width: 60, height: 46 },
        columns: 2,
      };
      const parts = withLineParts(layout, { ...base, hold: 'breathe' }, AREA);
      expect(parts.glyphs.map((g) => partOf(g).emX)).toEqual([-20, 0, 20, -10, 10]);
    });

    test('the breath is at most 4% of the advance', () => expect(BREATHE_TRACKING_EM).toBe(0.04));
  });

  test('condense: each glyph knows how far its origin is from the block centre line', () => {
    const { parts } = lay('夜の底', { exit: 'condense', orientation: 'vertical' });
    const centerX = parts.bounds.x + parts.bounds.width / 2;
    for (const glyph of parts.glyphs) expect(glyph.x + partOf(glyph).centerDx).toBeCloseTo(centerX, 8);
  });
});

describe('kakejiku', () => {
  const bounds = { x: 100, y: 200, width: 40, height: 300 };

  test('the rod rolls from the top of the block to its foot, decelerating', () => {
    expect(kakejikuProgress(0, 800)).toBe(0);
    expect(kakejikuProgress(800, 800)).toBe(1);
    expect(kakejikuProgress(5000, 800)).toBe(1);
    expect(kakejikuRodY(bounds, 0, 800)).toBe(200);
    expect(kakejikuRodY(bounds, 800, 800)).toBe(500);
    // Decelerating: more than half way down at half time, each step shorter than the last.
    expect(kakejikuProgress(400, 800)).toBeGreaterThan(0.5);
    let previous = 0;
    let previousStep = Number.POSITIVE_INFINITY;
    for (let ms = 100; ms <= 800; ms += 100) {
      const p = kakejikuProgress(ms, 800);
      expect(p).toBeGreaterThan(previous);
      expect(p - previous).toBeLessThan(previousStep);
      previousStep = p - previous;
      previous = p;
    }
  });

  test('the roll has a fixed speed: it reads nothing but its own clock', () => {
    // The same elapsed time gives the same place whatever the line (the bounds only scale it).
    expect(kakejikuProgress(300, 800)).toBe(kakejikuProgress(300, 800));
    expect(kakejikuRodY({ ...bounds, height: 600 }, 300, 800) - 200).toBeCloseTo(
      2 * (kakejikuRodY(bounds, 300, 800) - 200),
      8,
    );
  });

  test('the line shows only above the rod; nothing before the start, everything once it is down', () => {
    expect(kakejikuRevealY(bounds, -1, 800)).toBe(-KAKEJIKU_FAR);
    expect(kakejikuRevealY(bounds, 0, 800)).toBe(200);
    expect(kakejikuRevealY(bounds, 400, 800)).toBe(kakejikuRodY(bounds, 400, 800));
    expect(kakejikuRevealY(bounds, 800, 800)).toBe(KAKEJIKU_FAR);
    expect(kakejikuRevealY(bounds, Number.POSITIVE_INFINITY, 800)).toBe(KAKEJIKU_FAR);
    // No length at all (never the case on stage): revealed at once.
    expect(kakejikuRevealY(bounds, 0, 0)).toBe(KAKEJIKU_FAR);
  });

  test('the rod is there from the start and fades over 200 ms once it has stopped', () => {
    expect(KAKEJIKU_ROD_FADE_MS).toBe(200);
    expect(kakejikuRodOpacity(-1, 800)).toBe(0);
    expect(kakejikuRodOpacity(0, 800)).toBe(1);
    expect(kakejikuRodOpacity(800, 800)).toBe(1);
    expect(kakejikuRodOpacity(900, 800)).toBeCloseTo(0.5, 10);
    expect(kakejikuRodOpacity(1000, 800)).toBe(0);
    expect(kakejikuRodOpacity(Number.POSITIVE_INFINITY, 800)).toBe(0);
  });
});

describe('proof-delete', () => {
  const D = 480;

  test('the slashes fade together over the last 120 ms (a quarter of a shorter exit)', () => {
    expect(PROOF_MARKS_FADE_MS).toBe(120);
    expect(proofStrikeEndMs(480)).toBe(360);
    expect(proofStrikeEndMs(300)).toBe(225);
    expect(proofMarksOpacity(0, D)).toBe(1);
    expect(proofMarksOpacity(360, D)).toBe(1);
    expect(proofMarksOpacity(420, D)).toBeCloseTo(0.5, 10);
    expect(proofMarksOpacity(480, D)).toBe(0);
    expect(proofMarksOpacity(10_000, D)).toBe(0);
  });

  test('glyphs are struck from the head of the line, one fixed short step apart', () => {
    expect(PROOF_STEP_MS).toBe(40);
    expect(proofGroupSize(5, D)).toBe(1);
    expect([0, 1, 2, 3, 4].map((i) => proofStartMs(i, 5, D))).toEqual([0, 40, 80, 120, 160]);
    expect(proofStrokeProgress(0, 0, 5, D)).toBe(0);
    expect(proofStrokeProgress(PROOF_DRAW_MS / 2, 0, 5, D)).toBeCloseTo(0.5, 10);
    expect(proofStrokeProgress(PROOF_DRAW_MS, 0, 5, D)).toBe(1);
    // Glyph 2 has not been reached at 79 ms.
    expect(proofStrokeProgress(79, 2, 5, D)).toBe(0);
    expect(proofStrokeProgress(120, 2, 5, D)).toBeCloseTo(0.5, 10);
  });

  test('the step does not follow the line: a long line is struck a few glyphs at a time instead', () => {
    // 480 ms holds eight strikes; thirty glyphs go four at a time.
    expect(proofGroupSize(8, D)).toBe(1);
    expect(proofGroupSize(9, D)).toBe(2);
    expect(proofGroupSize(30, D)).toBe(4);
    expect(proofStartMs(3, 30, D)).toBe(0);
    expect(proofStartMs(4, 30, D)).toBe(PROOF_STEP_MS);
    // The same step whatever the length.
    expect(proofStartMs(1, 5, D) - proofStartMs(0, 5, D)).toBe(PROOF_STEP_MS);
    expect(proofStartMs(8, 30, D) - proofStartMs(4, 30, D)).toBe(PROOF_STEP_MS);
  });

  test('every slash is drawn before the slashes start to fade, whatever the length and the beat', () => {
    for (const duration of [480, 400, 300, 250]) {
      for (const count of [1, 3, 8, 14, 30, 60]) {
        const end = proofStrikeEndMs(duration);
        for (let order = 0; order < count; order += 1) {
          expect(proofStrokeProgress(end, order, count, duration)).toBe(1);
        }
      }
    }
  });

  test('a struck glyph fades under its slash; all are gone by the end of the exit', () => {
    // Glyph 0's slash is half drawn at 40 ms: the glyph starts to fade there.
    expect(proofGlyphOpacity(0, 0, 5, D)).toBe(1);
    expect(proofGlyphOpacity(40, 0, 5, D)).toBe(1);
    expect(proofGlyphOpacity(120, 0, 5, D)).toBeCloseTo(0.5, 10);
    expect(proofGlyphOpacity(200, 0, 5, D)).toBe(0);
    // The head goes first.
    const at150 = [0, 1, 2, 3, 4].map((i) => proofGlyphOpacity(150, i, 5, D));
    for (let i = 1; i < at150.length; i += 1) expect(at150[i]!).toBeGreaterThanOrEqual(at150[i - 1]!);
    expect(at150[0]!).toBeLessThan(at150[4]!);
    for (const duration of [480, 300]) {
      for (const count of [1, 5, 30]) {
        for (let order = 0; order < count; order += 1) {
          expect(proofGlyphOpacity(duration, order, count, duration)).toBe(0);
          const op = proofGlyphOpacity(duration / 2, order, count, duration);
          expect(op).toBeGreaterThanOrEqual(0);
          expect(op).toBeLessThanOrEqual(1);
        }
      }
    }
  });

  test('the slash crosses the glyph cell from its upper right to its lower left', () => {
    const { layout } = lay('夜の底');
    const slashes = proofSlashes(layout.glyphs, false, measure);
    expect(slashes.map((s) => s.order)).toEqual([0, 1, 2]);
    expect(slashes.map((s) => s.index)).toEqual(layout.glyphs.map((g) => g.index));
    slashes.forEach((slash, i) => {
      const cell = glyphCell(layout.glyphs[i]!, false, measure);
      expect(slash.from.x).toBeGreaterThan(slash.to.x);
      expect(slash.from.y).toBeLessThan(slash.to.y);
      for (const p of [slash.from, slash.to]) {
        expect(p.x).toBeGreaterThanOrEqual(cell.x);
        expect(p.x).toBeLessThanOrEqual(cell.x + cell.width);
        expect(p.y).toBeGreaterThanOrEqual(cell.y);
        expect(p.y).toBeLessThanOrEqual(cell.y + cell.height);
      }
    });
  });

  test('glyphCell is the advance box of a horizontal glyph and the square cell of a vertical one', () => {
    const horizontal = lay('夜の底').layout;
    horizontal.glyphs.forEach((g, i) => {
      const cell = glyphCell(g, false, measure);
      expect(cell.x).toBeCloseTo(AREA.left + i * M, 8);
      expect(cell.width).toBeCloseTo(M, 8);
      expect(cell.height).toBeCloseTo(M, 8);
    });
    // An upright kanji, a turned Latin letter and a shifted comma: the cells still stack.
    const vertical = lay('夜A、底', { orientation: 'vertical' }).layout;
    expect(vertical.glyphs.map((g) => g.rotateDeg)).toEqual([0, 90, 0, 0]);
    const centerX = (AREA.left + AREA.right) / 2;
    vertical.glyphs.forEach((g, i) => {
      const cell = glyphCell(g, true, measure);
      expect(cell.x).toBeCloseTo(centerX - M / 2, 8);
      expect(cell.y).toBeCloseTo(AREA.top + i * M, 8);
      expect(cell.width).toBeCloseTo(M, 8);
      expect(cell.height).toBeCloseTo(M, 8);
    });
  });
});

describe('condense', () => {
  const bounds = { x: 100, y: 200, width: 40, height: 300 };
  const D = 480;
  const FOLD = D * CONDENSE_FOLD_SHARE;

  test('the block folds across to its centre line, the glyphs thinning out as they are squeezed', () => {
    expect(condenseFold(0, D)).toBe(0);
    expect(condenseFold(FOLD, D)).toBe(1);
    expect(condenseScaleX(0, D)).toBe(1);
    expect(condenseScaleX(FOLD / 2, D)).toBeCloseTo(0.75, 10);
    expect(condenseScaleX(FOLD, D)).toBe(0);
    expect(condenseScaleX(D, D)).toBe(0);
    expect(condenseGlyphOpacity(0, D)).toBe(1);
    expect(condenseGlyphOpacity(FOLD / 2, D)).toBeCloseTo(0.5, 10);
    expect(condenseGlyphOpacity(FOLD, D)).toBe(0);
  });

  test('the rule is 2px of ink on the centre line, the height of the block, and it does not glow', () => {
    expect(CONDENSE_RULE_WIDTH).toBe(2);
    expect(CONDENSE_RULE_OPACITY).toBeLessThanOrEqual(0.7);
    const folded = condenseRule(bounds, FOLD, D);
    expect(folded.x).toBe(100 + 20 - 1);
    expect(folded.width).toBe(2);
    expect(folded.y).toBeCloseTo(200, 8);
    expect(folded.height).toBeCloseTo(300, 8);
    expect(folded.opacity).toBeCloseTo(CONDENSE_RULE_OPACITY, 10);
    // It comes up as the glyphs thin out, never brighter than its fixed opacity.
    expect(condenseRule(bounds, 0, D).opacity).toBe(0);
    for (let ms = 0; ms <= D; ms += 20) {
      expect(condenseRule(bounds, ms, D).opacity).toBeLessThanOrEqual(CONDENSE_RULE_OPACITY + 1e-12);
    }
  });

  test('the rule then shrinks from its top and its foot, and is gone by the end of the exit', () => {
    let previous = condenseRule(bounds, FOLD, D).height;
    for (let ms = FOLD + 24; ms < D; ms += 24) {
      const rule = condenseRule(bounds, ms, D);
      expect(rule.height).toBeLessThan(previous);
      // About its middle: the top comes down as much as the foot comes up.
      expect(rule.y + rule.height / 2).toBeCloseTo(350, 8);
      previous = rule.height;
    }
    expect(condenseRule(bounds, D, D)).toMatchObject({ height: 0, opacity: 0 });
    expect(condenseRule(bounds, D + 500, D)).toMatchObject({ height: 0, opacity: 0 });
    expect(condenseRule(bounds, -10, D)).toMatchObject({ height: 0, opacity: 0 });
  });
});
