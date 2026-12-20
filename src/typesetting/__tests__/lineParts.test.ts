import type { LineDirection } from '../../direction/types';
import { layoutLine, printArea } from '../layout';
import type { GlyphMeasure, LineLayout, PlacedGlyph } from '../layout';
import {
  BEAT_BREATH_SCALE,
  BEAT_BREATH_SURGE_SCALE,
  beatBreathScale,
  BREATHE_TRACKING_EM,
  COLOPHON_CLEARANCE,
  COLOPHON_FACE_NAME,
  COLOPHON_OPACITY,
  COLOPHON_ROW_GAP,
  COLOPHON_STEP_MS,
  colophonGlyphOpacity,
  colophonLayout,
  colophonRows,
  colophonTypingMs,
  farCorner,
  FURIN_MAX_DEG,
  FURIN_PERIOD_MS,
  FURIN_THREAD_FADE_MS,
  FURIN_THREAD_OPACITY,
  FURIN_THREAD_ROOM,
  furinAngleDeg,
  furinArea,
  furinPivot,
  furinThread,
  furinThreadLeavingOpacity,
  furinThreadOpacity,
  SEIGAIHA_ACCENT_OPACITY,
  SEIGAIHA_CLEARANCE,
  SEIGAIHA_INK_OPACITY,
  SEIGAIHA_MAX_ROWS,
  SEIGAIHA_MIN_ROWS,
  SEIGAIHA_RADIUS_RATIO,
  SEIGAIHA_SPREAD_MS,
  SEIGAIHA_STROKE,
  seigaihaHiddenRad,
  seigaihaInkLength,
  seigaihaLayout,
  seigaihaRankOpacity,
  seigaihaSegments,
  CONDENSE_FOLD_SHARE,
  CONDENSE_RULE_OPACITY,
  CONDENSE_RULE_WIDTH,
  condenseFold,
  condenseGlyphOpacity,
  condenseRule,
  condenseScaleX,
  glyphCell,
  boutenDots,
  KAKEJIKU_FAR,
  KAKEJIKU_ROD_FADE_MS,
  kakejikuProgress,
  scrollRevealEdge,
  underGrowRule,
  underLiftFrame,
  underSinkFrame,
  toDotOpacity,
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

// The second half of the first wave (design spec §9.2 items 4, 5, 6 and 10).

/** Whether a box lies inside the print area (to a rounding error). */
const insideArea = (box: { x: number; y: number; width: number; height: number }) =>
  box.x >= AREA.left - 1e-6 &&
  box.y >= AREA.top - 1e-6 &&
  box.x + box.width <= AREA.right + 1e-6 &&
  box.y + box.height <= AREA.bottom + 1e-6;
/** A small block in each corner of the print area, and one in its middle. */
const BLOCK = {
  'top-left': { x: AREA.left, y: AREA.top, width: 120, height: 60 },
  'top-right': { x: AREA.right - 120, y: AREA.top, width: 120, height: 60 },
  'bottom-left': { x: AREA.left, y: AREA.bottom - 60, width: 120, height: 60 },
  'bottom-right': { x: AREA.right - 120, y: AREA.bottom - 60, width: 120, height: 60 },
} as const;
const WHOLE_AREA = { x: AREA.left, y: AREA.top, width: AREA.right - AREA.left, height: AREA.bottom - AREA.top };
/** The band a foot visualizer keeps, as the stage passes it. */
const FOOT_ROOM = 44;

describe('furin (the wind chime’s paper strip)', () => {
  test('the block sways within ±1.2° on a 2.4 s period, from rest', () => {
    expect(FURIN_MAX_DEG).toBe(1.2);
    expect(FURIN_PERIOD_MS).toBe(2400);
    expect(furinAngleDeg(0)).toBe(0);
    expect(furinAngleDeg(600)).toBeCloseTo(1.2, 10);
    expect(furinAngleDeg(1200)).toBeCloseTo(0, 10);
    expect(furinAngleDeg(1800)).toBeCloseTo(-1.2, 10);
    expect(furinAngleDeg(2400 * 7 + 600)).toBeCloseTo(1.2, 8);
    for (let ms = 0; ms <= 9600; ms += 16) {
      expect(Math.abs(furinAngleDeg(ms))).toBeLessThanOrEqual(FURIN_MAX_DEG + 1e-12);
    }
  });

  test('it stands upright before the hold, and on a clock that does not run', () => {
    for (const ms of [-1, -5000, Number.NEGATIVE_INFINITY, Number.POSITIVE_INFINITY, Number.NaN]) {
      expect(furinAngleDeg(ms)).toBe(0);
    }
  });

  test('it never bumps: a frame moves it by a sliver of a degree, with no jump at the start', () => {
    // The steepest a sine of this size gets in one 16 ms frame.
    const steepest = (FURIN_MAX_DEG * 2 * Math.PI * 16) / FURIN_PERIOD_MS;
    let previous = furinAngleDeg(-16);
    for (let ms = 0; ms <= 4800; ms += 16) {
      const angle = furinAngleDeg(ms);
      expect(Math.abs(angle - previous)).toBeLessThanOrEqual(steepest + 1e-9);
      previous = angle;
    }
  });

  test('the foot of the tallest furin line (ten glyphs of size l) stays inside the cut-out’s 16px margin', () => {
    const height = 10 * vp.width * 0.11;
    expect(height * Math.sin((FURIN_MAX_DEG * Math.PI) / 180)).toBeLessThan(16);
  });

  test('it hangs from the middle of its top edge by a thread up to the top of the print area', () => {
    const bounds = { x: 100, y: 200, width: 40, height: 300 };
    expect(furinPivot(bounds)).toEqual({ x: 120, y: 200 });
    expect(furinThread(bounds, AREA)).toEqual({ x: 120, top: AREA.top, bottom: 200 });
    // Set against the top there is no thread to draw.
    expect(furinThread({ ...bounds, y: AREA.top }, AREA)).toBeNull();
  });

  test('a furin line is laid out with room for its thread, even set against the top', () => {
    const area = furinArea(AREA);
    expect(area).toEqual({ ...AREA, top: AREA.top + FURIN_THREAD_ROOM });
    const direction = { ...base, orientation: 'vertical' as const, hold: 'furin' as const };
    const layout = layoutLine('夜の底の風', direction, vp, measure, area);
    const thread = furinThread(layout.bounds, AREA)!;
    expect(thread.bottom - thread.top).toBeGreaterThanOrEqual(FURIN_THREAD_ROOM - 1e-9);
    expect(thread.x).toBeCloseTo(layout.bounds.x + layout.bounds.width / 2, 8);
    // The hold needs no per-glyph geometry: the stage moves the block as one.
    expect(withLineParts(layout, direction, area)).toBe(layout);
  });

  test('the thread comes up to ink 0.4 with the line and goes with it, never brighter', () => {
    expect(FURIN_THREAD_OPACITY).toBe(0.4);
    expect(furinThreadOpacity(-50)).toBe(0);
    expect(furinThreadOpacity(0)).toBe(0);
    expect(furinThreadOpacity(FURIN_THREAD_FADE_MS / 2)).toBeCloseTo(0.2, 10);
    expect(furinThreadOpacity(FURIN_THREAD_FADE_MS)).toBeCloseTo(0.4, 10);
    expect(furinThreadOpacity(Number.POSITIVE_INFINITY)).toBeCloseTo(0.4, 10);
    expect(furinThreadLeavingOpacity(0, 480)).toBeCloseTo(0.4, 10);
    expect(furinThreadLeavingOpacity(240, 480)).toBeCloseTo(0.2, 10);
    expect(furinThreadLeavingOpacity(480, 480)).toBe(0);
    expect(furinThreadLeavingOpacity(Number.POSITIVE_INFINITY, 480)).toBe(0);
    expect(furinThreadLeavingOpacity(10, 0)).toBe(0);
  });
});

describe('farCorner', () => {
  test('a line placed in a corner takes the corner diagonally opposite', () => {
    expect(farCorner(BLOCK['top-left'], AREA, 'top-left')).toBe('bottom-right');
    expect(farCorner(BLOCK['top-right'], AREA, 'top-right')).toBe('bottom-left');
    expect(farCorner(BLOCK['bottom-left'], AREA, 'bottom-left')).toBe('top-right');
    expect(farCorner(BLOCK['bottom-right'], AREA, 'bottom-right')).toBe('top-left');
  });

  test('any other line: on each axis the side away from its block’s centre, right and bottom on a tie', () => {
    expect(farCorner(BLOCK['top-left'], AREA)).toBe('bottom-right');
    expect(farCorner(BLOCK['bottom-right'], AREA, 'center')).toBe('top-left');
    expect(farCorner(BLOCK['top-right'], AREA)).toBe('bottom-left');
    expect(farCorner(WHOLE_AREA, AREA, 'center')).toBe('bottom-right');
  });
});

describe('colophon', () => {
  const XS = vp.width * 0.045;
  const ROWS = colophonRows({ serial: 7, glyphCount: 12, orientation: 'vertical', font: 'mincho' });

  test('three rows: the line’s number, its glyph count, how it is set', () => {
    expect(ROWS).toEqual(['No. 07', '12字', '縦組・明朝']);
    expect(colophonRows({ serial: 123, glyphCount: 3, orientation: 'horizontal', font: 'brush' })).toEqual([
      'No. 123',
      '3字',
      '横組・筆',
    ]);
    // A name for every face, none of them empty.
    expect(Object.keys(COLOPHON_FACE_NAME).sort()).toEqual(
      ['brush', 'gothic', 'gothic-heavy', 'gothic-round', 'mincho', 'mincho-old'].sort(),
    );
    for (const name of Object.values(COLOPHON_FACE_NAME)) expect(name.length).toBeGreaterThan(0);
  });

  test('it says nothing about sync, time or the song', () => {
    for (const font of Object.keys(COLOPHON_FACE_NAME) as (keyof typeof COLOPHON_FACE_NAME)[]) {
      const text = colophonRows({ serial: 1, glyphCount: 1, orientation: 'horizontal', font }).join('\n');
      expect(text).not.toMatch(/同期|歌詞|再生|[0-9]:[0-9]/);
    }
  });

  test('opposite a top-left line: flush right at the foot, above the foot visualizer’s band', () => {
    const colophon = colophonLayout(ROWS, BLOCK['top-left'], AREA, 'top-left', XS, measure, FOOT_ROOM)!;
    expect(colophon.corner).toBe('bottom-right');
    expect(colophon.sizePx).toBe(XS);
    expect(insideArea(colophon.box)).toBe(true);
    expect(colophon.box.x + colophon.box.width).toBeCloseTo(AREA.right, 8);
    expect(colophon.box.y + colophon.box.height).toBeCloseTo(AREA.bottom - FOOT_ROOM, 8);
    // Thirteen printed glyphs (the space of "No. 07" is not one), typed in reading order.
    expect(colophon.glyphs.map((g) => g.char).join('')).toBe('No.0712字縦組・明朝');
    expect(colophon.glyphs.map((g) => g.order)).toEqual(Array.from({ length: 13 }, (_, i) => i));
    // Three rows 1.5 sizes apart, each ending on the right edge.
    const baselines = [...new Set(colophon.glyphs.map((g) => g.y))];
    expect(baselines).toHaveLength(3);
    expect(baselines[1]! - baselines[0]!).toBeCloseTo(XS * COLOPHON_ROW_GAP, 8);
    for (const y of baselines) {
      const row = colophon.glyphs.filter((g) => g.y === y);
      expect(row[row.length - 1]!.x + XS).toBeCloseTo(AREA.right, 8);
    }
    for (const g of colophon.glyphs) {
      expect(insideArea({ x: g.x, y: g.y - XS * 0.88, width: XS, height: XS })).toBe(true);
    }
  });

  test('opposite a bottom-right line: flush left, hanging from the top', () => {
    const colophon = colophonLayout(ROWS, BLOCK['bottom-right'], AREA, 'bottom-right', XS, measure, FOOT_ROOM)!;
    expect(colophon.corner).toBe('top-left');
    expect(colophon.box.x).toBe(AREA.left);
    expect(colophon.box.y).toBe(AREA.top);
    const baselines = [...new Set(colophon.glyphs.map((g) => g.y))];
    for (const y of baselines) expect(colophon.glyphs.find((g) => g.y === y)!.x).toBe(AREA.left);
  });

  test('it is not printed when the corner is not free, or there is nothing to print', () => {
    expect(colophonLayout(ROWS, WHOLE_AREA, AREA, 'center', XS, measure, FOOT_ROOM)).toBeNull();
    // Within the clearance of the block counts as taken.
    const free = colophonLayout(ROWS, BLOCK['top-left'], AREA, 'top-left', XS, measure, FOOT_ROOM)!;
    const near = {
      x: AREA.left,
      y: AREA.top,
      width: free.box.x - AREA.left - COLOPHON_CLEARANCE / 2,
      height: AREA.bottom - AREA.top,
    };
    expect(colophonLayout(ROWS, near, AREA, 'top-left', XS, measure, FOOT_ROOM)).toBeNull();
    expect(colophonLayout([], BLOCK['top-left'], AREA, 'top-left', XS, measure, FOOT_ROOM)).toBeNull();
  });

  test('typed on one glyph every 40 ms, each there for good from its turn', () => {
    expect(COLOPHON_STEP_MS).toBe(40);
    expect(COLOPHON_OPACITY).toBe(0.5);
    expect(colophonTypingMs(13)).toBe(520);
    expect(colophonGlyphOpacity(-1, 0)).toBe(0);
    expect(colophonGlyphOpacity(0, 0)).toBe(1);
    expect(colophonGlyphOpacity(39, 1)).toBe(0);
    expect(colophonGlyphOpacity(40, 1)).toBe(1);
    expect(colophonGlyphOpacity(479, 12)).toBe(0);
    expect(colophonGlyphOpacity(480, 12)).toBe(1);
    expect(colophonGlyphOpacity(Number.POSITIVE_INFINITY, 12)).toBe(1);
  });
});

describe('seigaiha', () => {
  const R = (AREA.right - AREA.left) * SEIGAIHA_RADIUS_RATIO;
  const pointsOf = (pattern: NonNullable<ReturnType<typeof seigaihaLayout>>) =>
    Array.from({ length: pattern.rows }, (_, rank) => seigaihaSegments(pattern.scales, rank)).flat();

  test('an arc goes under the scale in front of it: about 29° of the outer arc on that side', () => {
    expect(seigaihaHiddenRad(R, R, R / 2)).toBeCloseTo(0.514, 3);
    // The inner arcs are reached too, a little further up.
    expect(seigaihaHiddenRad((2 * R) / 3, R, R / 2)).toBeGreaterThan(seigaihaHiddenRad(R, R, R / 2));
    // An arc too small to reach the neighbour is not cut.
    expect(seigaihaHiddenRad(R / 100, R, R / 2)).toBe(0);
  });

  test('five rows against the far corner: fifteen scales of three arcs, inside the print area', () => {
    const pattern = seigaihaLayout(BLOCK['top-left'], AREA, 'top-left', FOOT_ROOM)!;
    expect(pattern.corner).toBe('bottom-right');
    expect(pattern.rows).toBe(SEIGAIHA_MAX_ROWS);
    expect(pattern.radius).toBeCloseTo(R, 10);
    expect(pattern.scales).toHaveLength(15);
    for (const scale of pattern.scales) {
      expect(scale.arcs.map((a) => a.r / R)).toEqual([1, 2 / 3, 1 / 3].map((v) => expect.closeTo(v, 10)));
      for (const arc of scale.arcs) expect(arc.to).toBeGreaterThan(arc.from);
    }
    expect(insideArea(pattern.box)).toBe(true);
    expect(pattern.box.x + pattern.box.width).toBeCloseTo(AREA.right, 8);
    expect(pattern.box.y + pattern.box.height).toBeCloseTo(AREA.bottom - FOOT_ROOM, 8);
    const points = pointsOf(pattern);
    expect(points.length).toBeGreaterThan(0);
    expect(points.length % 2).toBe(0);
    for (const p of points) {
      expect(p.x).toBeGreaterThanOrEqual(pattern.box.x - 1e-6);
      expect(p.x).toBeLessThanOrEqual(pattern.box.x + pattern.box.width + 1e-6);
      expect(p.y).toBeGreaterThanOrEqual(pattern.box.y - 1e-6);
      expect(p.y).toBeLessThanOrEqual(pattern.box.y + pattern.box.height + 1e-6);
    }
  });

  test.each(['top-left', 'top-right', 'bottom-left', 'bottom-right'] as const)(
    'opposite a %s line nothing is drawn through a scale in front (hidden by geometry, nothing filled)',
    (placement) => {
      const pattern = seigaihaLayout(BLOCK[placement], AREA, placement, FOOT_ROOM)!;
      expect(insideArea(pattern.box)).toBe(true);
      // The scales open upward, so the row in front is the one below.
      const front = pattern.corner.startsWith('top') ? 1 : -1;
      let cut = 0;
      for (const scale of pattern.scales) {
        const { cx, cy } = scale.arcs[0]!;
        const fronts = pattern.scales.filter((s) => s.row === scale.row + front).map((s) => s.arcs[0]!);
        const beside = fronts.filter((f) => Math.abs(Math.abs(f.cx - cx) - pattern.radius) < 1e-6);
        // In front means lower on the screen, half a radius down.
        for (const f of beside) expect(f.cy - cy).toBeCloseTo(pattern.radius / 2, 8);
        if (beside.length === 0) {
          for (const arc of scale.arcs) {
            expect(arc.from).toBe(0);
            expect(arc.to).toBeCloseTo(Math.PI, 12);
          }
        } else {
          cut += 1;
        }
        for (const arc of scale.arcs) {
          for (let i = 0; i <= 24; i++) {
            const a = arc.from + ((arc.to - arc.from) * i) / 24;
            const x = arc.cx + arc.r * Math.cos(a);
            const y = arc.cy - arc.r * Math.sin(a);
            // Above its own centre line (a half-circle opening upward).
            expect(y).toBeLessThanOrEqual(cy + 1e-6);
            for (const f of fronts) {
              expect(Math.hypot(x - f.cx, y - f.cy)).toBeGreaterThanOrEqual(pattern.radius - 1e-6);
            }
          }
        }
      }
      expect(cut).toBeGreaterThan(0);
    },
  );

  test('the scales come up rank by rank from the corner, and every rank has some', () => {
    const pattern = seigaihaLayout(BLOCK['top-left'], AREA, 'top-left', FOOT_ROOM)!;
    const cornerX = AREA.right;
    for (let rank = 0; rank < pattern.rows; rank++) {
      expect(seigaihaSegments(pattern.scales, rank).length).toBeGreaterThan(0);
    }
    expect(seigaihaSegments(pattern.scales, pattern.rows)).toHaveLength(0);
    expect(Math.max(...pattern.scales.map((s) => s.rank))).toBe(pattern.rows - 1);
    // The scale on the corner itself is rank 0.
    const first = pattern.scales.find((s) => s.rank === 0)!;
    expect(cornerX - first.arcs[0]!.cx).toBeCloseTo(pattern.radius, 8);
  });

  test('fewer rows (down to three) when the block is near, none when the corner is taken', () => {
    const fiveHigh = seigaihaLayout(BLOCK['top-left'], AREA, 'top-left', FOOT_ROOM)!.box;
    // A block reaching down to just above where four rows would start.
    const three = seigaihaAtRows(3);
    const near = {
      x: AREA.left,
      y: AREA.top,
      width: AREA.right - AREA.left,
      height: three.box.y - SEIGAIHA_CLEARANCE - 1 - AREA.top,
    };
    const shrunk = seigaihaLayout(near, AREA, 'top-left', FOOT_ROOM)!;
    expect(shrunk.rows).toBe(SEIGAIHA_MIN_ROWS);
    expect(shrunk.scales).toHaveLength(6);
    expect(shrunk.box.height).toBeLessThan(fiveHigh.height);
    expect(seigaihaLayout(WHOLE_AREA, AREA, 'center', FOOT_ROOM)).toBeNull();

    function seigaihaAtRows(rows: number) {
      // Rows r high: one radius and half a radius per further row.
      const height = R + ((rows - 1) * R) / 2;
      return { box: { y: AREA.bottom - FOOT_ROOM - height } };
    }
  });

  test('thin lines only: the whole pattern adds well under 1/255 to the screen average', () => {
    expect(SEIGAIHA_STROKE).toBe(1);
    expect(SEIGAIHA_INK_OPACITY).toBe(0.25);
    expect(SEIGAIHA_ACCENT_OPACITY).toBe(0.3);
    const pattern = seigaihaLayout(BLOCK['top-left'], AREA, 'top-left', FOOT_ROOM)!;
    // White ink on black, the accent's opacity: an upper bound for any palette.
    const ink = seigaihaInkLength(pattern) * SEIGAIHA_STROKE * SEIGAIHA_ACCENT_OPACITY;
    expect((255 * ink) / (vp.width * vp.height)).toBeLessThan(1);
    // The chords drawn are no longer than the arcs they stand for.
    const points = pointsOf(pattern);
    let drawn = 0;
    for (let i = 0; i < points.length; i += 2) {
      drawn += Math.hypot(points[i + 1]!.x - points[i]!.x, points[i + 1]!.y - points[i]!.y);
    }
    expect(drawn).toBeLessThanOrEqual(seigaihaInkLength(pattern) + 1e-6);
    expect(drawn).toBeGreaterThan(seigaihaInkLength(pattern) * 0.99);
  });

  test('it spreads over 600 ms and then stands still', () => {
    expect(SEIGAIHA_SPREAD_MS).toBe(600);
    const ranks = 5;
    for (let rank = 0; rank < ranks; rank++) {
      expect(seigaihaRankOpacity(-10, rank, ranks)).toBe(0);
      expect(seigaihaRankOpacity(0, rank, ranks)).toBe(0);
      expect(seigaihaRankOpacity(600, rank, ranks)).toBe(1);
      expect(seigaihaRankOpacity(60_000, rank, ranks)).toBe(1);
      expect(seigaihaRankOpacity(Number.POSITIVE_INFINITY, rank, ranks)).toBe(1);
      let previous = 0;
      for (let ms = 0; ms <= 600; ms += 20) {
        const o = seigaihaRankOpacity(ms, rank, ranks);
        expect(o).toBeGreaterThanOrEqual(previous);
        previous = o;
      }
    }
    // From the corner outward: a nearer rank is never behind a farther one.
    for (let ms = 0; ms <= 600; ms += 20) {
      for (let rank = 1; rank < ranks; rank++) {
        expect(seigaihaRankOpacity(ms, rank - 1, ranks)).toBeGreaterThanOrEqual(seigaihaRankOpacity(ms, rank, ranks));
      }
    }
    expect(seigaihaRankOpacity(60, 0, ranks)).toBeCloseTo(0.5, 10);
  });
});

describe('beat-breath (the camera)', () => {
  test('1 + 0.008 × pulse on a trusted grid, up to 0.012 in a surge', () => {
    expect(BEAT_BREATH_SCALE).toBe(0.008);
    expect(BEAT_BREATH_SURGE_SCALE).toBe(0.012);
    expect(beatBreathScale(1, 0, 0.9, false)).toBeCloseTo(1.008, 12);
    expect(beatBreathScale(0.5, 0, 0.9, false)).toBeCloseTo(1.004, 12);
    expect(beatBreathScale(0, 0, 0.9, false)).toBe(1);
    expect(beatBreathScale(1, 1, 0.9, false)).toBeCloseTo(1.012, 12);
    expect(beatBreathScale(1, 0.5, 0.9, false)).toBeCloseTo(1.01, 12);
  });

  test('it rests in silence and on a grid the engine does not trust', () => {
    expect(beatBreathScale(1, 1, 0.9, true)).toBe(1);
    expect(beatBreathScale(1, 1, 0.5, false)).toBe(1);
    expect(beatBreathScale(1, 1, 0.2, false)).toBe(1);
    expect(beatBreathScale(1, 0, 0.49, false)).toBe(1);
    // It comes in over the next 0.1 of confidence, so crossing the line does not jump.
    expect(beatBreathScale(1, 0, 0.55, false)).toBeCloseTo(1.004, 10);
    expect(beatBreathScale(1, 0, 0.6, false)).toBeCloseTo(1.008, 10);
  });

  test('whatever comes in, the scale stays between 1 and 1.012', () => {
    const odd = [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, -3, 0, 0.3, 1, 5];
    for (const pulse of odd) {
      for (const surge of odd) {
        for (const confidence of odd) {
          const scale = beatBreathScale(pulse, surge, confidence, false);
          expect(scale).toBeGreaterThanOrEqual(1);
          expect(scale).toBeLessThanOrEqual(1 + BEAT_BREATH_SURGE_SCALE);
        }
      }
    }
  });
});


describe('horizontal scroll and under-lift', () => {
  const box = { x: 15, y: 90, width: 120, height: 40 };
  test('the unroll clip tracks the eased horizontal rod then releases the hold', () => {
    expect(scrollRevealEdge(box, 'x', -1, 800)).toBe(-KAKEJIKU_FAR);
    expect(scrollRevealEdge(box, 'x', 400, 800)).toBe(15 + 120 * kakejikuProgress(400, 800));
    expect(scrollRevealEdge(box, 'x', 800, 800)).toBe(KAKEJIKU_FAR);
  });
  test.each(['x', 'y'] as const)('under-lift draws, lifts and fades on axis %s', axis => {
    const span = axis === 'x' ? box.width : box.height;
    expect(underLiftFrame(box, axis, 100)).toMatchObject({ offset: span, ruleScale: 0.5, opacity: 0.6 });
    expect(underLiftFrame(box, axis, 200).offset).toBe(span);
    expect(underLiftFrame(box, axis, 400).offset).toBeGreaterThan(0);
    expect(underLiftFrame(box, axis, 400).offset).toBeLessThan(span);
    expect(underLiftFrame(box, axis, 600)).toMatchObject({ offset: 0, ruleScale: 1, opacity: 0.6 });
    expect(underLiftFrame(box, axis, 700).opacity).toBeCloseTo(0.3);
    expect(underLiftFrame(box, axis, Infinity).opacity).toBe(0);
  });
});

test.each(['x', 'y'] as const)('under-sink draws, sinks through the clip, then closes on %s', axis => {
  const box = { x: 20, y: 10, width: 45, height: 70 };
  const span = axis === 'x' ? box.width : box.height;
  const at = (elapsed: number) => underSinkFrame(box, axis, elapsed, 400);
  expect(at(0)).toMatchObject({offset: 0, ruleScale: 0});
  expect(at(100)).toMatchObject({offset: 0, ruleScale: 1});
  expect(at(200).offset).toBeGreaterThan(0);
  expect(at(200).offset).toBeLessThan(span);
  expect(at(350)).toMatchObject({offset: span, ruleScale: 0.5});
  expect(at(400)).toMatchObject({offset: span, ruleScale: 0});
});

test('to-dot ink peaks at 0.6 and fades through the last quarter', () => {
  expect(toDotOpacity(0, 480)).toBe(0);
  expect(toDotOpacity(360, 480)).toBe(0.6);
  expect(toDotOpacity(420, 480)).toBeCloseTo(0.3);
  expect(toDotOpacity(480, 480)).toBe(0);
});


test.each(['horizontal', 'vertical'] as const)('bouten sits outside each emphasized %s cell', (orientation) => {
  const { layout } = lay('墨と白紙', { emphasis: [0, 2], orientation });
  const vertical = orientation === 'vertical';
  const dots = boutenDots(layout.glyphs, vertical, measure);
  expect(dots.map(dot => dot.index)).toEqual([0, 2]);
  for (const dot of dots) {
    const glyph = layout.glyphs[dot.index]!;
    const cell = glyphCell(glyph, vertical, measure);
    expect(dot.r * 2).toBeCloseTo(glyph.sizePx * 0.12);
    if (vertical) {
      expect(dot.cx - dot.r).toBeGreaterThanOrEqual(cell.x + cell.width);
      expect(dot.cy).toBeCloseTo(cell.y + cell.height / 2);
    } else {
      expect(dot.cy + dot.r).toBeLessThanOrEqual(cell.y);
      expect(dot.cx).toBeCloseTo(cell.x + cell.width / 2);
    }
  }
});


test('under-grow expands a centered 1px rule for exactly 1200 ms, then holds it', () => {
  const bounds = { x: 20, y: 30, width: 100, height: 40 };
  expect(underGrowRule(bounds, -100)).toEqual({ x: 40, y: 70, width: 60, height: 1 });
  for (const [ms, width] of [[0, 60], [600, 80], [1200, 100], [9000, 100]] as const) {
    const rule = underGrowRule(bounds, ms);
    expect(rule.width).toBeCloseTo(width);
    expect(rule.x + rule.width / 2).toBeCloseTo(70);
  }
});


test('the same rule goes from lift to grow to sink at a continuous width and opacity', () => {
  const bounds = { x: 20, y: 30, width: 100, height: 40 };
  const lift = (ms: number) => underLiftFrame(bounds, 'y', ms, true);
  expect(lift(200).ruleScale).toBe(0.6);
  expect(lift(600)).toMatchObject({ offset: 0, ruleScale: 0.6, opacity: 0.6 });
  expect(lift(1200)).toMatchObject({ offset: 0, ruleScale: 0.8, opacity: 0.6 });
  expect(lift(Infinity)).toMatchObject({ offset: 0, ruleScale: 1, opacity: 0.6 });
  for (const elapsed of [1200, 2000]) {
    const holding = lift(elapsed);
    expect(underSinkFrame(bounds, 'y', 0, 400, holding.ruleScale)).toEqual(holding);
    expect(underSinkFrame(bounds, 'y', 400, 400, holding.ruleScale).ruleScale).toBe(0);
  }
});
