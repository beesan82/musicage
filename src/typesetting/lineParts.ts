import type { LineDirection } from '../direction/types';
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
//
// None of them listens to the room: every speed here is fixed, so nothing can
// read as following the singing (the spec's anti-goal of fake word sync).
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
    const part: GlyphPart = {
      trackX: vertical ? 0 : track,
      trackY: vertical ? track : 0,
      emX: vertical ? 0 : perEm,
      emY: vertical ? perEm : 0,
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

/** The y of the rod's centre line. */
export function kakejikuRodY(bounds: Box, elapsedMs: number, durationMs: number): number {
  'worklet';
  return bounds.y + bounds.height * kakejikuProgress(elapsedMs, durationMs);
}

/**
 * The reveal line: the line shows above this y and is hidden below it. It
 * rides the rod, so only what the rod has passed shows; the glyphs themselves
 * do not move. Above everything before the entrance starts (nothing shows),
 * below everything once the rod is at the foot (the holds may then move the
 * glyphs freely).
 */
export function kakejikuRevealY(bounds: Box, elapsedMs: number, durationMs: number): number {
  'worklet';
  if (elapsedMs < 0) return -KAKEJIKU_FAR;
  if (kakejikuProgress(elapsedMs, durationMs) >= 1) return KAKEJIKU_FAR;
  return kakejikuRodY(bounds, elapsedMs, durationMs);
}

/** The rod is there from the start of the entrance, and fades once it has stopped. */
export function kakejikuRodOpacity(elapsedMs: number, durationMs: number): number {
  'worklet';
  if (elapsedMs < 0) return 0;
  return 1 - clamp01((elapsedMs - durationMs) / KAKEJIKU_ROD_FADE_MS);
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
  if (!vertical) return { x: glyph.x, y: glyph.y + ascent, width: advance, height: descent - ascent };
  if (glyph.rotateDeg === 90 || ROTATED_IN_VERTICAL.test(glyph.char)) {
    const centerX = glyph.x + (-ascent - descent) / 2;
    return { x: centerX - size / 2, y: glyph.y - (size - advance) / 2, width: size, height: size };
  }
  const shift = SHIFTED_IN_VERTICAL.test(glyph.char) ? size / 2 : 0;
  const centerX = glyph.x - shift + advance / 2;
  return { x: centerX - size / 2, y: glyph.y + shift + ascent, width: size, height: size };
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
