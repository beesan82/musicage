import type { LineDirection, Placement } from '../direction/types';
import type { FontKey } from './fonts';
import { ROTATED_IN_VERTICAL, SHIFTED_IN_VERTICAL } from './layout';
import type { GlyphMeasure, GlyphPart, LineLayout, PlacedGlyph, PrintArea } from './layout';

// The build 15c line parts (design spec §9.2): the geometry and the timing,
// as pure functions. motion.ts moves the glyphs with them, LineParts.tsx draws
// the marks they add (the scroll's rod, the proof slashes, the rule).
//
// Each part is a reimplementation after the design of a JIZURA part (852wa,
// MIT License; surveyed at v0.13.0, docs/jizura-parts-survey.md). No code is
// copied.
//   track-in / track-out  <- trackIn / trackOut
//   breathe (the letter-spacing breath) <- breathe
//   condense              <- tzCondense
//   kakejiku              <- wzKakejiku
//   proof-delete          <- tzProofDelete
//   furin                 <- wzFurin (the hold)
//   colophon              <- tyColophon
//   seigaiha              <- seigaiha
//   beat-breath           <- xqBeatBreath
// (ruby <- tyRuby is a type and its validation only so far: direction/types.ts,
// validateDirection.ts. Nothing here lays it out or draws it.)
//
// beat-breath is the one part that rides the beat (never the loudness); the
// others listen to nothing.
//
// Every speed here is fixed, so nothing can read as following the singing
// (the spec's anti-goal of fake word sync).
//
// The functions the UI thread calls are worklets. A worklet must be declared
// after every worklet it calls (see motion.ts `cappedStagger`).

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

function clamp01(v: number): number {
  'worklet';
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/** Ease-out cubic on 0..1: fast away, settling without overshoot. */
function easeOut(t: number): number {
  'worklet';
  const r = 1 - t;
  return 1 - r * r * r;
}

// ---------------------------------------------------------------------------
// track-in / track-out and the letter-spacing breath
// ---------------------------------------------------------------------------

/** track-in starts this much extra letter-spacing open, em (less when the open block would not fit). */
export const TRACK_IN_START_EM = 0.6;
/** track-out starts this much letter-spacing closed, em: just short of the glyphs touching. */
export const TRACK_OUT_START_EM = -0.15;
/** The fit gate of design spec §9.3: the tracking entrances suit lines up to this many glyphs. */
export const TRACK_MAX_GLYPHS = 14;
/** The letter-spacing breath of `breathe`: at most this share of the advance, either way. */
export const BREATHE_TRACKING_EM = 0.04;

/** Whether a direction uses a part that needs per-glyph geometry. */
function needsParts(direction: Pick<LineDirection, 'entrance' | 'hold' | 'exit'>): boolean {
  return (
    direction.entrance === 'track-in' ||
    direction.entrance === 'track-out' ||
    direction.hold === 'breathe' ||
    direction.exit === 'condense'
  );
}

/**
 * The line's layout with each glyph's `part` filled in, for a direction that
 * uses a tracking entrance, the breathe hold or the condense exit; any other
 * direction gets the layout back as it is.
 *
 * Letter-spacing is spread about each row's (column's) own centre, along the
 * way the line runs: glyph k of n sits (k − (n−1)/2) em from the centre per
 * 1em of spacing. For track-in the starting spacing is cut down until the
 * open block fits the area along that axis, and the open block is shifted
 * into the area when the line sits near an edge (a line in a corner still
 * closes in, from the inside).
 */
export function withLineParts(
  layout: LineLayout,
  direction: Pick<LineDirection, 'entrance' | 'hold' | 'exit' | 'orientation'>,
  area: PrintArea,
): LineLayout {
  if (!needsParts(direction) || layout.glyphs.length === 0) return layout;
  const vertical = direction.orientation === 'vertical';
  const em = layout.sizePx;
  const b = layout.bounds;

  // Position of each glyph in its row, and each row's glyph count.
  const counts = new Map<number, number>();
  const positions = layout.glyphs.map((glyph) => {
    const row = glyph.line ?? 0;
    const k = counts.get(row) ?? 0;
    counts.set(row, k + 1);
    return { row, k };
  });
  const longest = Math.max(...counts.values());

  // The spacing the entrance starts from, and the shift that keeps the open
  // block inside the area.
  let startEm = 0;
  let shift = 0;
  if (direction.entrance === 'track-out') {
    startEm = TRACK_OUT_START_EM;
  } else if (direction.entrance === 'track-in' && longest > 1) {
    const start = vertical ? b.y : b.x;
    const length = vertical ? b.height : b.width;
    const areaStart = vertical ? area.top : area.left;
    const areaEnd = vertical ? area.bottom : area.right;
    const room = areaEnd - areaStart - length;
    startEm = Math.max(0, Math.min(TRACK_IN_START_EM, room / ((longest - 1) * em)));
    if (startEm > 0) {
      const half = ((longest - 1) / 2) * startEm * em;
      if (start - half < areaStart) shift = areaStart - (start - half);
      else if (start + length + half > areaEnd) shift = areaEnd - (start + length + half);
    }
  }

  const centerX = b.x + b.width / 2;
  const glyphs = layout.glyphs.map((glyph, i): PlacedGlyph => {
    const { row, k } = positions[i]!;
    const n = counts.get(row) ?? 1;
    const perEm = (k - (n - 1) / 2) * em;
    const track = startEm === 0 ? 0 : perEm * startEm + shift;
    const glyphVertical = glyph.orientation === undefined ? vertical : glyph.orientation === 'vertical';
    const part: GlyphPart = {
      trackX: glyphVertical ? 0 : track,
      trackY: glyphVertical ? track : 0,
      emX: glyphVertical ? 0 : perEm,
      emY: glyphVertical ? perEm : 0,
      centerDx: centerX - glyph.x,
    };
    return { ...glyph, part };
  });
  return { ...layout, glyphs };
}

// ---------------------------------------------------------------------------
// kakejiku (the hanging scroll)
// ---------------------------------------------------------------------------

/** The rod: a 2px accent bar reaching this far past each side of the block, a small knob on each end. */
export const KAKEJIKU_ROD_HEIGHT = 2;
export const KAKEJIKU_ROD_OVERHANG = 6;
export const KAKEJIKU_KNOB_WIDTH = 3;
export const KAKEJIKU_KNOB_HEIGHT = 6;
/** Once the rod has stopped at the foot it fades over this long. */
export const KAKEJIKU_ROD_FADE_MS = 200;
/** Further than any screen, px: the reveal line before the scroll starts (above) and once it is down (below). */
export const KAKEJIKU_FAR = 100000;

/**
 * How far down the rod has rolled, 0 at the block's top and 1 at its foot:
 * decelerating, at a fixed speed that never follows the singing. 0 before the
 * entrance starts.
 */
export function kakejikuProgress(elapsedMs: number, durationMs: number): number {
  'worklet';
  if (elapsedMs < 0) return 0;
  if (durationMs <= 0) return 1;
  return easeOut(clamp01(elapsedMs / durationMs));
}

export type RevealAxis = 'x' | 'y';

export function scrollRodPosition(bounds: Box, axis: RevealAxis, elapsedMs: number, durationMs: number): number {
  'worklet';
  const span = axis === 'x' ? bounds.width : bounds.height;
  return bounds[axis] + span * kakejikuProgress(elapsedMs, durationMs);
}

/** The y of the rod's centre line. */
export function kakejikuRodY(bounds: Box, elapsedMs: number, durationMs: number): number {
  'worklet';
  return scrollRodPosition(bounds, 'y', elapsedMs, durationMs);
}

/**
 * The reveal line: the line shows above this y and is hidden below it. It
 * rides the rod, so only what the rod has passed shows; the glyphs themselves
 * do not move. Above everything before the entrance starts (nothing shows),
 * below everything once the rod is at the foot (the holds may then move the
 * glyphs freely).
 */
export function scrollRevealEdge(bounds: Box, axis: RevealAxis, elapsedMs: number, durationMs: number): number {
  'worklet';
  if (elapsedMs < 0) return -KAKEJIKU_FAR;
  if (kakejikuProgress(elapsedMs, durationMs) >= 1) return KAKEJIKU_FAR;
  return scrollRodPosition(bounds, axis, elapsedMs, durationMs);
}

export function kakejikuRevealY(bounds: Box, elapsedMs: number, durationMs: number): number {
  'worklet';
  return scrollRevealEdge(bounds, 'y', elapsedMs, durationMs);
}

/** The rod is there from the start of the entrance, and fades once it has stopped. */
export function kakejikuRodOpacity(elapsedMs: number, durationMs: number): number {
  'worklet';
  if (elapsedMs < 0) return 0;
  return 1 - clamp01((elapsedMs - durationMs) / KAKEJIKU_ROD_FADE_MS);
}

export const UNDER_LIFT_DRAW_MS = 200;
export const UNDER_LIFT_RISE_MS = 400;
export const UNDER_LIFT_FADE_MS = 200;

export const UNDER_GROW_MS = 1200;
const UNDER_GROW_START = 0.6;
export const UNDER_RULE_OPACITY = 0.6;

export function underGrowScale(elapsedMs: number): number {
  'worklet';
  return UNDER_GROW_START + (1 - UNDER_GROW_START) * clamp01(elapsedMs / UNDER_GROW_MS);
}

/** The 1px underline's width depends only on elapsed hold time and the block width. */
export function underGrowRule(bounds: Box, elapsedMs: number): Box {
  'worklet';
  const width = bounds.width * underGrowScale(elapsedMs);
  return { x: bounds.x + (bounds.width - width) / 2, y: bounds.y + bounds.height, width, height: 1 };
}

/** The line rises after the rule is drawn. A growing rule stays at 60% until landing. */
export function underLiftFrame(bounds: Box, axis: RevealAxis, elapsedMs: number, grows?: boolean) {
  'worklet';
  const span = axis === 'x' ? bounds.width : bounds.height;
  const doneAt = UNDER_LIFT_DRAW_MS + UNDER_LIFT_RISE_MS;
  const draw = clamp01(elapsedMs / UNDER_LIFT_DRAW_MS);
  const growth = grows ? underGrowScale(elapsedMs - doneAt) : 1;
  return {
    offset: span * (1 - easeOut(clamp01((elapsedMs - UNDER_LIFT_DRAW_MS) / UNDER_LIFT_RISE_MS))),
    ruleScale: draw * growth,
    opacity: UNDER_RULE_OPACITY * (grows ? 1 : 1 - clamp01((elapsedMs - doneAt) / UNDER_LIFT_FADE_MS)),
  };
}

/** Reverse the lift's travel in the middle half; draw and close the rule in the outer quarters. */
export function underSinkFrame(bounds: Box, axis: RevealAxis, elapsedMs: number, durationMs: number, ruleAtExit?: number) {
  'worklet';
  const p = durationMs > 0 ? clamp01(elapsedMs / durationMs) : 1;
  const reversed = underLiftFrame(bounds, axis, (1 - p) * (UNDER_LIFT_DRAW_MS + UNDER_LIFT_RISE_MS + UNDER_LIFT_FADE_MS));
  return {
    offset: reversed.offset,
    ruleScale: ruleAtExit === undefined
      ? Math.min(4 * p, reversed.ruleScale)
      : ruleAtExit * reversed.ruleScale,
    opacity: UNDER_RULE_OPACITY,
  };
}

/** Ink takes over as the shrinking letter reaches its dot, then fades away. */
export function toDotOpacity(elapsedMs: number, durationMs: number): number {
  'worklet';
  if (durationMs <= 0) return 0;
  const p = elapsedMs / durationMs;
  return 0.6 * (p < 0.75 ? clamp01((p - 0.65) / 0.1) : clamp01((1 - p) * 4));
}

// ---------------------------------------------------------------------------
// proof-delete (struck out like a proof correction)
// ---------------------------------------------------------------------------

/** Each group of glyphs is struck this long after the one before: fixed and short. */
export const PROOF_STEP_MS = 40;
/** One slash takes this long to draw. */
export const PROOF_DRAW_MS = 80;
/** A struck glyph fades over this long, from the middle of its slash's draw. */
export const PROOF_GLYPH_FADE_MS = 160;
/** At the end the slashes fade together over this long (a quarter of the exit when that is shorter). */
export const PROOF_MARKS_FADE_MS = 120;
/** The slash is a 1px accent line, inset this share of the cell from its corners. */
export const PROOF_SLASH_WIDTH = 1;
const PROOF_SLASH_INSET = 0.12;

/** When the slashes start fading together: the end of the striking, ms into the exit. */
export function proofStrikeEndMs(durationMs: number): number {
  'worklet';
  return durationMs - Math.min(PROOF_MARKS_FADE_MS, durationMs / 4);
}

/**
 * How many glyphs are struck at once. The step between strikes is fixed, so a
 * line with more glyphs than the exit has steps for is struck a few glyphs at
 * a time (the spec's 数文字ずつまとめて引く).
 */
export function proofGroupSize(glyphCount: number, durationMs: number): number {
  'worklet';
  const steps = Math.floor((proofStrikeEndMs(durationMs) - PROOF_DRAW_MS) / PROOF_STEP_MS) + 1;
  const groups = steps > 1 ? steps : 1;
  const size = Math.ceil(glyphCount / groups);
  return size > 1 ? size : 1;
}

/** When glyph `order` (among the placed glyphs, from the head of the line) is struck. */
export function proofStartMs(order: number, glyphCount: number, durationMs: number): number {
  'worklet';
  return Math.floor(order / proofGroupSize(glyphCount, durationMs)) * PROOF_STEP_MS;
}

/** How much of glyph `order`'s slash is drawn, 0..1. */
export function proofStrokeProgress(
  elapsedMs: number,
  order: number,
  glyphCount: number,
  durationMs: number,
): number {
  'worklet';
  return clamp01((elapsedMs - proofStartMs(order, glyphCount, durationMs)) / PROOF_DRAW_MS);
}

/** A struck glyph fades under its slash; every glyph is gone by the end of the exit. */
export function proofGlyphOpacity(
  elapsedMs: number,
  order: number,
  glyphCount: number,
  durationMs: number,
): number {
  'worklet';
  if (durationMs <= 0 || elapsedMs >= durationMs) return 0;
  const from = proofStartMs(order, glyphCount, durationMs) + PROOF_DRAW_MS / 2;
  const own = 1 - clamp01((elapsedMs - from) / PROOF_GLYPH_FADE_MS);
  // Whatever is left when the slashes start to fade leaves with them.
  const end = proofStrikeEndMs(durationMs);
  const together = 1 - clamp01((elapsedMs - end) / (durationMs - end));
  return own < together ? own : together;
}

/** The slashes stay as they are drawn, then fade together at the end. */
export function proofMarksOpacity(elapsedMs: number, durationMs: number): number {
  'worklet';
  if (durationMs <= 0 || elapsedMs >= durationMs) return 0;
  const end = proofStrikeEndMs(durationMs);
  return 1 - clamp01((elapsedMs - end) / (durationMs - end));
}

/**
 * The box a placed glyph sits in: its square cell in a vertical line (the
 * inverse of layout.ts `verticalOrigin`), its advance box in a horizontal one.
 */
export function glyphCell(glyph: PlacedGlyph, vertical: boolean, measure: GlyphMeasure): Box {
  const { advance, ascent, descent } = measure(glyph.char, glyph.sizePx);
  const size = glyph.sizePx;
  const glyphVertical = glyph.orientation === undefined ? vertical : glyph.orientation === 'vertical';
  if (!glyphVertical) return { x: glyph.x, y: glyph.y + ascent, width: advance, height: descent - ascent };
  if (glyph.rotateDeg === 90 || ROTATED_IN_VERTICAL.test(glyph.char)) {
    const centerX = glyph.x + (-ascent - descent) / 2;
    return { x: centerX - size / 2, y: glyph.y - (size - advance) / 2, width: size, height: size };
  }
  const shift = SHIFTED_IN_VERTICAL.test(glyph.char) ? size / 2 : 0;
  const centerX = glyph.x - shift + advance / 2;
  return { x: centerX - size / 2, y: glyph.y + shift + ascent, width: size, height: size };
}

/** The dot is one diameter wide, with half a diameter of air to the cell. */
export const BOUTEN_DIAMETER_EM = 0.12;
export const BOUTEN_REACH_EM = 1.5 * BOUTEN_DIAMETER_EM;

export interface BoutenDot {
  index: number;
  cx: number;
  cy: number;
  r: number;
}

export function boutenDots(glyphs: readonly PlacedGlyph[], vertical: boolean, measure: GlyphMeasure): BoutenDot[] {
  return glyphs.filter(glyph => glyph.emphasized).map(glyph => {
    const cell = glyphCell(glyph, vertical, measure);
    const glyphVertical = glyph.orientation === undefined ? vertical : glyph.orientation === 'vertical';
    const diameter = glyph.sizePx * BOUTEN_DIAMETER_EM;
    return {
      index: glyph.index,
      cx: glyphVertical ? cell.x + cell.width + diameter : cell.x + cell.width / 2,
      cy: glyphVertical ? cell.y + cell.height / 2 : cell.y - diameter,
      r: diameter / 2,
    };
  });
}

export interface ProofSlash {
  /** The glyph's code-point index (keys and testIDs). */
  index: number;
  /** Position among the placed glyphs: the order they are struck in. */
  order: number;
  /** The slash runs from the cell's upper right to its lower left. */
  from: { x: number; y: number };
  to: { x: number; y: number };
}

/** One slash per glyph of the leaving line, upper right to lower left across its cell. */
export function proofSlashes(
  glyphs: readonly PlacedGlyph[],
  vertical: boolean,
  measure: GlyphMeasure,
): ProofSlash[] {
  return glyphs.map((glyph, order) => {
    const cell = glyphCell(glyph, vertical, measure);
    const ix = cell.width * PROOF_SLASH_INSET;
    const iy = cell.height * PROOF_SLASH_INSET;
    return {
      index: glyph.index,
      order,
      from: { x: cell.x + cell.width - ix, y: cell.y + iy },
      to: { x: cell.x + ix, y: cell.y + cell.height - iy },
    };
  });
}

// ---------------------------------------------------------------------------
// condense (folded into one vertical rule)
// ---------------------------------------------------------------------------

/** The block folds to its centre line over this share of the exit; the rule then shrinks away. */
export const CONDENSE_FOLD_SHARE = 0.6;
/** The rule the block becomes: 2px of ink at this opacity (the ornament rule's; it does not glow). */
export const CONDENSE_RULE_WIDTH = 2;
export const CONDENSE_RULE_OPACITY = 0.7;

/** How far the fold has gone, 0..1 over the first CONDENSE_FOLD_SHARE of the exit. */
export function condenseFold(elapsedMs: number, durationMs: number): number {
  'worklet';
  if (durationMs <= 0) return 1;
  return clamp01(elapsedMs / (durationMs * CONDENSE_FOLD_SHARE));
}

/** The glyphs' horizontal scale about the block's centre line: 1 down to 0, gathering speed. */
export function condenseScaleX(elapsedMs: number, durationMs: number): number {
  'worklet';
  const p = condenseFold(elapsedMs, durationMs);
  return 1 - p * p;
}

/** The glyphs thin out as they are squeezed. */
export function condenseGlyphOpacity(elapsedMs: number, durationMs: number): number {
  'worklet';
  return 1 - condenseFold(elapsedMs, durationMs);
}

export interface CondenseRule extends Box {
  opacity: number;
}

/**
 * The rule the block folds into: on the block's centre line, the block's
 * height, coming up as the glyphs thin out; then it shrinks from its top and
 * its foot to nothing by the end of the exit.
 */
export function condenseRule(bounds: Box, elapsedMs: number, durationMs: number): CondenseRule {
  'worklet';
  const x = bounds.x + bounds.width / 2 - CONDENSE_RULE_WIDTH / 2;
  const centerY = bounds.y + bounds.height / 2;
  if (elapsedMs < 0 || durationMs <= 0 || elapsedMs >= durationMs) {
    return { x, y: centerY, width: CONDENSE_RULE_WIDTH, height: 0, opacity: 0 };
  }
  const fold = condenseFold(elapsedMs, durationMs);
  const foldMs = durationMs * CONDENSE_FOLD_SHARE;
  const shrink = clamp01((elapsedMs - foldMs) / (durationMs - foldMs));
  const height = bounds.height * (1 - shrink * shrink);
  return {
    x,
    y: centerY - height / 2,
    width: CONDENSE_RULE_WIDTH,
    height,
    opacity: CONDENSE_RULE_OPACITY * fold,
  };
}

// ---------------------------------------------------------------------------
// furin (the paper strip of a wind chime)
// ---------------------------------------------------------------------------

/** The block swings this far either way about the middle of its top edge, degrees. */
export const FURIN_MAX_DEG = 1.2;
/** One swing there and back: a wind's sway, tied to no beat. */
export const FURIN_PERIOD_MS = 2400;
/** The thread the block hangs by: 1px of ink at this opacity, up to the top of the print area. */
export const FURIN_THREAD_WIDTH = 1;
export const FURIN_THREAD_OPACITY = 0.4;
/** Room kept above the block so there is a thread to see when the line is set against the top. */
export const FURIN_THREAD_ROOM = 28;
/** The thread comes up over this long from the line's start. */
export const FURIN_THREAD_FADE_MS = 300;

/**
 * The block's angle, degrees, `elapsedMs` after the hold began (the end of
 * the entrance): a sine from 0, so the swing starts from rest with no jump.
 * 0 before the hold, and for a clock that does not run (reduced motion).
 */
export function furinAngleDeg(elapsedMs: number): number {
  'worklet';
  if (!(elapsedMs > 0) || !Number.isFinite(elapsedMs)) return 0;
  return FURIN_MAX_DEG * Math.sin((2 * Math.PI * elapsedMs) / FURIN_PERIOD_MS) + 0;
}

/** Where the block hangs from: the middle of its top edge. */
export function furinPivot(bounds: Box): { x: number; y: number } {
  return { x: bounds.x + bounds.width / 2, y: bounds.y };
}

/** The area a furin line is laid out in: the line's area less the thread's room at the top. */
export function furinArea(area: PrintArea): PrintArea {
  return { ...area, top: area.top + FURIN_THREAD_ROOM };
}

export interface FurinThread {
  x: number;
  top: number;
  bottom: number;
}

/** The thread: straight up from the pivot to the top of the print area. Null when there is no room for one. */
export function furinThread(bounds: Box, area: PrintArea): FurinThread | null {
  const pivot = furinPivot(bounds);
  if (!(pivot.y > area.top)) return null;
  return { x: pivot.x, top: area.top, bottom: pivot.y };
}

/** The thread's opacity `elapsedMs` after the line's start. */
export function furinThreadOpacity(elapsedMs: number): number {
  'worklet';
  return FURIN_THREAD_OPACITY * clamp01(elapsedMs / FURIN_THREAD_FADE_MS);
}

/** The thread of a leaving line goes with it, over the length of its exit. */
export function furinThreadLeavingOpacity(elapsedMs: number, durationMs: number): number {
  'worklet';
  if (durationMs <= 0) return 0;
  return FURIN_THREAD_OPACITY * (1 - clamp01(elapsedMs / durationMs));
}

// ---------------------------------------------------------------------------
// The corner an ornament takes (colophon, seigaiha)
// ---------------------------------------------------------------------------

export type Corner = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';

/**
 * The corner of the print area farthest from the line's block: the one
 * diagonally opposite a line placed in a corner; for any other line, on each
 * axis the side away from the block's centre (right and bottom on a tie).
 */
export function farCorner(bounds: Box, area: PrintArea, placement?: Placement): Corner {
  if (placement !== undefined && placement !== 'center') {
    const vertical = placement.startsWith('top') ? 'bottom' : 'top';
    const horizontal = placement.endsWith('left') ? 'right' : 'left';
    return `${vertical}-${horizontal}` as Corner;
  }
  const blockX = bounds.x + bounds.width / 2;
  const blockY = bounds.y + bounds.height / 2;
  const vertical = blockY > (area.top + area.bottom) / 2 ? 'top' : 'bottom';
  const horizontal = blockX > (area.left + area.right) / 2 ? 'left' : 'right';
  return `${vertical}-${horizontal}` as Corner;
}

function overlaps(a: Box, b: Box, gap: number): boolean {
  return (
    a.x - gap < b.x + b.width &&
    b.x < a.x + a.width + gap &&
    a.y - gap < b.y + b.height &&
    b.y < a.y + a.height + gap
  );
}

// ---------------------------------------------------------------------------
// colophon (the imprint in the opposite corner)
// ---------------------------------------------------------------------------

/** The colophon is typed on one glyph every this long, from the line's start: fixed. */
export const COLOPHON_STEP_MS = 40;
/** Gothic xs in the ink at this opacity. */
export const COLOPHON_OPACITY = 0.5;
/** Its rows are this far apart, in its own size. */
export const COLOPHON_ROW_GAP = 1.5;
/** It keeps this clear of the line's block, px; with less room it is not printed. */
export const COLOPHON_CLEARANCE = 8;

/** What the colophon calls each face. */
export const COLOPHON_FACE_NAME: Record<FontKey, string> = {
  mincho: '明朝',
  'mincho-old': 'オールド明朝',
  gothic: 'ゴシック',
  'gothic-heavy': '太ゴシック',
  'gothic-round': '丸ゴシック',
  brush: '筆',
};

export interface ColophonFacts {
  /** The line's number among the song's displayed (non-empty) lines, from 1. */
  serial: number;
  /** How many glyphs the line sets (spaces not counted). */
  glyphCount: number;
  orientation: LineDirection['orientation'];
  font: FontKey;
}

/**
 * The colophon's three rows: the line's number, its glyph count, how it is
 * set. Facts of the typesetting only: no state label, no time, no position in
 * the song, and neither the title nor the artist (the caption has those).
 */
export function colophonRows({ serial, glyphCount, orientation, font }: ColophonFacts): string[] {
  return [
    `No. ${String(serial).padStart(2, '0')}`,
    `${glyphCount}字`,
    `${orientation === 'vertical' ? '縦組' : '横組'}・${COLOPHON_FACE_NAME[font]}`,
  ];
}

export interface ColophonGlyph {
  char: string;
  /** Baseline origin. */
  x: number;
  y: number;
  /** Position among the colophon's printed glyphs: the order they are typed in. */
  order: number;
}

export interface Colophon {
  corner: Corner;
  box: Box;
  sizePx: number;
  glyphs: ColophonGlyph[];
}

/**
 * The colophon set in the corner of the print area opposite the line's block:
 * its rows flush with the corner's side (right-aligned in a right corner),
 * hanging from the top or standing `footRoom` above the foot (the band the
 * foot visualizer keeps). Null when it would come within COLOPHON_CLEARANCE
 * of the block: the corner is not free, so nothing is printed.
 */
export function colophonLayout(
  rows: readonly string[],
  bounds: Box,
  area: PrintArea,
  placement: Placement | undefined,
  sizePx: number,
  measure: GlyphMeasure,
  footRoom = 0,
): Colophon | null {
  if (rows.length === 0) return null;
  const corner = farCorner(bounds, area, placement);
  const { ascent, descent } = measure('字', sizePx);
  const pitch = sizePx * COLOPHON_ROW_GAP;
  const set = rows.map((row) => {
    let cursor = 0;
    const cells = [...row].map((char) => {
      const offset = cursor;
      cursor += measure(char, sizePx).advance;
      return { char, offset };
    });
    return { cells, width: cursor };
  });
  const width = Math.max(...set.map((row) => row.width));
  const height = -ascent + descent + (rows.length - 1) * pitch;
  const right = corner.endsWith('right');
  const box: Box = {
    x: right ? area.right - width : area.left,
    y: corner.startsWith('top') ? area.top : area.bottom - footRoom - height,
    width,
    height,
  };
  // No room for it at all (a very small area), or the corner is not free.
  if (width > area.right - area.left || height > area.bottom - footRoom - area.top) return null;
  if (overlaps(box, bounds, COLOPHON_CLEARANCE)) return null;
  const glyphs: ColophonGlyph[] = [];
  set.forEach((row, line) => {
    const rowLeft = right ? box.x + width - row.width : box.x;
    for (const { char, offset } of row.cells) {
      if (char.trim() === '') continue;
      glyphs.push({ char, x: rowLeft + offset, y: box.y - ascent + line * pitch, order: glyphs.length });
    }
  });
  return { corner, box, sizePx, glyphs };
}

/** How long the typing takes for `glyphCount` glyphs. */
export function colophonTypingMs(glyphCount: number): number {
  return glyphCount * COLOPHON_STEP_MS;
}

/** A glyph is not there, then it is (type, not a fade): 1 from its turn on, and for good. */
export function colophonGlyphOpacity(elapsedMs: number, order: number): number {
  'worklet';
  return elapsedMs >= order * COLOPHON_STEP_MS ? 1 : 0;
}

// ---------------------------------------------------------------------------
// seigaiha (the wave pattern in the far corner)
// ---------------------------------------------------------------------------

/** The scales spread from the corner over this long, then stand still. */
export const SEIGAIHA_SPREAD_MS = 600;
/** 1px lines, in the ink at 0.25 (an accent line's in the accent at 0.3). Nothing is filled. */
export const SEIGAIHA_STROKE = 1;
export const SEIGAIHA_INK_OPACITY = 0.25;
export const SEIGAIHA_ACCENT_OPACITY = 0.3;
/** Three to five rows of scales: as many as keep clear of the line's block. */
export const SEIGAIHA_MIN_ROWS = 3;
export const SEIGAIHA_MAX_ROWS = 5;
/** A scale's radius, as a share of the print area's width. */
export const SEIGAIHA_RADIUS_RATIO = 0.055;
/** Concentric arcs per scale. */
export const SEIGAIHA_ARCS = 3;
/** It keeps this clear of the line's block, px. */
export const SEIGAIHA_CLEARANCE = 8;
/** An arc is drawn as chords of at most this angle. */
const SEIGAIHA_CHORD_RAD = Math.PI / 24;

export interface SeigaihaArc {
  cx: number;
  cy: number;
  r: number;
  /** The arc's ends, radians: 0 points right, π/2 up, π left. `from` < `to`. */
  from: number;
  to: number;
}

export interface SeigaihaScale {
  /** Rows counted from the print area's edge, columns from the corner's side. */
  row: number;
  col: number;
  /** How far from the corner, in steps: the order the scales come up in. */
  rank: number;
  arcs: SeigaihaArc[];
}

export interface Seigaiha {
  corner: Corner;
  rows: number;
  radius: number;
  box: Box;
  scales: SeigaihaScale[];
}

/**
 * Where a scale's arc of radius `r` goes under the scale in front of it and
 * one radius to the side (centre `radius` across, `step` below): the angle
 * from the horizontal up to which it is hidden. 0 when it is not reached.
 */
export function seigaihaHiddenRad(r: number, radius: number, step: number): number {
  const reach = Math.sqrt(radius * radius + step * step);
  const v = (r * r + step * step) / (2 * r * reach);
  if (!(v < 1)) return 0;
  return Math.max(0, Math.acos(v) - Math.atan2(step, radius));
}

function seigaihaAt(corner: Corner, rows: number, radius: number, area: PrintArea, footRoom: number): Seigaiha {
  const step = radius / 2;
  const top = corner.startsWith('top');
  const right = corner.endsWith('right');
  const width = 2 * rows * radius;
  const height = radius + (rows - 1) * step;
  const box: Box = {
    x: right ? area.right - width : area.left,
    y: top ? area.top : area.bottom - footRoom - height,
    width,
    height,
  };
  // The lattice, in radii from the corner's side: row d holds rows − d scales,
  // every other row half a scale along.
  const unitOf = (row: number, col: number) => 1 + (row % 2) + 2 * col;
  const present = new Set<string>();
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < rows - row; col++) present.add(`${row}:${unitOf(row, col)}`);
  }
  // The scales always open upward, so the row in front is the one below: the
  // next row from a top edge, the one before from the foot.
  const front = top ? 1 : -1;
  const scales: SeigaihaScale[] = [];
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < rows - row; col++) {
      const unit = unitOf(row, col);
      const cx = right ? area.right - unit * radius : area.left + unit * radius;
      const cy = top ? box.y + radius + row * step : box.y + height - row * step;
      // Screen sides: a neighbour toward the corner's side is at unit − 1.
      const inner = present.has(`${row + front}:${unit - 1}`);
      const outer = present.has(`${row + front}:${unit + 1}`);
      const onRight = right ? inner : outer;
      const onLeft = right ? outer : inner;
      const arcs: SeigaihaArc[] = [];
      for (let k = 0; k < SEIGAIHA_ARCS; k++) {
        const r = (radius * (SEIGAIHA_ARCS - k)) / SEIGAIHA_ARCS;
        const hidden = seigaihaHiddenRad(r, radius, step);
        arcs.push({ cx, cy, r, from: onRight ? hidden : 0, to: Math.PI - (onLeft ? hidden : 0) });
      }
      scales.push({ row, col, rank: row + col, arcs });
    }
  }
  return { corner, rows, radius, box, scales };
}

/**
 * The seigaiha in the corner of the print area farthest from the line's
 * block: a stair of scales against the corner, each three concentric
 * half-circles opening upward, a scale going under the ones in front of it
 * (hidden by geometry: nothing is filled). Five rows, or as few as three when
 * more would come within SEIGAIHA_CLEARANCE of the block; null when even
 * three would. At the foot it stands `footRoom` above the area's bottom.
 */
export function seigaihaLayout(
  bounds: Box,
  area: PrintArea,
  placement: Placement | undefined,
  footRoom = 0,
): Seigaiha | null {
  const corner = farCorner(bounds, area, placement);
  const radius = (area.right - area.left) * SEIGAIHA_RADIUS_RATIO;
  if (!(radius > 0)) return null;
  for (let rows = SEIGAIHA_MAX_ROWS; rows >= SEIGAIHA_MIN_ROWS; rows--) {
    const pattern = seigaihaAt(corner, rows, radius, area, footRoom);
    const { box } = pattern;
    // Too large for the area (a very small one): try fewer rows.
    if (box.width > area.right - area.left || box.height > area.bottom - footRoom - area.top) continue;
    if (!overlaps(box, bounds, SEIGAIHA_CLEARANCE)) return pattern;
  }
  return null;
}

/**
 * The scales of one rank as line segments, two points each (Skia `Points`
 * in `lines` mode): every arc as short chords.
 */
export function seigaihaSegments(scales: readonly SeigaihaScale[], rank: number): { x: number; y: number }[] {
  const points: { x: number; y: number }[] = [];
  for (const scale of scales) {
    if (scale.rank !== rank) continue;
    for (const { cx, cy, r, from, to } of scale.arcs) {
      const chords = Math.max(1, Math.ceil((to - from) / SEIGAIHA_CHORD_RAD));
      for (let i = 0; i < chords; i++) {
        const a = from + ((to - from) * i) / chords;
        const b = from + ((to - from) * (i + 1)) / chords;
        points.push({ x: cx + r * Math.cos(a), y: cy - r * Math.sin(a) });
        points.push({ x: cx + r * Math.cos(b), y: cy - r * Math.sin(b) });
      }
    }
  }
  return points;
}

/** The total length of the pattern's lines, px (what the brightness discipline counts). */
export function seigaihaInkLength(pattern: Seigaiha): number {
  let length = 0;
  for (const scale of pattern.scales) for (const arc of scale.arcs) length += arc.r * (arc.to - arc.from);
  return length;
}

/**
 * How far rank `rank` of `ranks` has come up, 0..1: the ranks come up one
 * after another from the corner, each in its own share of the spread, all of
 * them there (and still) from SEIGAIHA_SPREAD_MS on.
 */
export function seigaihaRankOpacity(elapsedMs: number, rank: number, ranks: number): number {
  'worklet';
  if (ranks <= 0) return 1;
  return clamp01((elapsedMs / SEIGAIHA_SPREAD_MS) * ranks - rank);
}

// ---------------------------------------------------------------------------
// beat-breath (the camera)
// ---------------------------------------------------------------------------

/** The type layer grows by this share on a beat head; by BEAT_BREATH_SURGE_SCALE at a full surge. */
export const BEAT_BREATH_SCALE = 0.008;
export const BEAT_BREATH_SURGE_SCALE = 0.012;
/** It works only on a grid the engine trusts: nothing below this confidence, in full from BEAT_BREATH_FULL_CONFIDENCE. */
export const BEAT_BREATH_MIN_CONFIDENCE = 0.5;
export const BEAT_BREATH_FULL_CONFIDENCE = 0.6;

/**
 * The camera's scale about the lamp's centre: 1 + 0.008 × pulse, the share
 * rising to 0.012 with the surge. It rides the beat's pulse and never the
 * loudness. 1 in a silent room and below the trusted confidence (it comes in
 * over the next 0.1 of confidence, so crossing the line mid-pulse does not
 * jump). Out-of-range and non-finite inputs stay inside 1..1.012.
 */
export function beatBreathScale(pulse: number, surge: number, confidence: number, silent: boolean): number {
  'worklet';
  if (silent) return 1;
  const trust = clamp01(
    (confidence - BEAT_BREATH_MIN_CONFIDENCE) / (BEAT_BREATH_FULL_CONFIDENCE - BEAT_BREATH_MIN_CONFIDENCE),
  );
  const s = clamp01(surge);
  const share = BEAT_BREATH_SCALE * (1 - s) + BEAT_BREATH_SURGE_SCALE * s;
  const scale = 1 + share * clamp01(pulse) * trust;
  const max = 1 + BEAT_BREATH_SURGE_SCALE;
  // A non-finite input gives NaN, which fails the comparison.
  if (!(scale >= 1)) return 1;
  return scale > max ? max : scale;
}
