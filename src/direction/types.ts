import type { FontKey, FontWeight } from '../typesetting/fonts';

export type Size = 'xs' | 's' | 'm' | 'l' | 'xl';
export type Entrance =
  | 'cut'
  | 'drop'
  | 'rise'
  | 'scatter'
  | 'trace'
  | 'fade'
  // Design spec §4, §5 (2026-11-11 evening): printed on glyph by glyph,
  // gathered in from afar, slid in from the side.
  | 'print'
  | 'gather'
  | 'slide'
  // Design spec §9.2 (build 15c): the hanging scroll let down over the line,
  // the letter-spacing closing in, the letter-spacing opening out.
  | 'kakejiku'
  | 'track-in'
  | 'track-out'
  | 'unroll'
  | 'under-lift'
  | 'kanji-first';
/**
 * How the line leaves (design spec §9.2, build 15c). Absent or `auto`: the
 * exit follows from the entrance, as before. `proof-delete`: struck out glyph
 * by glyph like a proof correction. `condense`: folded into one vertical rule.
 */
export const NAMED_EXITS = ['proof-delete', 'condense', 'under-sink', 'key-last', 'to-dot'] as const;
export type LineExit = 'auto' | (typeof NAMED_EXITS)[number];
/**
 * Where the line's block sits in its area (design spec §4, 2026-11-11
 * evening). Absent: the classic placement (vertical top-aligned in the centre
 * column, horizontal left-aligned and centred top to bottom).
 */
export type Placement = 'center' | 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';
export type Hold =
  | 'still'
  | 'pulse'
  | 'drift'
  | 'shake'
  | 'breathe'
  // Design spec §9.2 (build 15c): the block hangs from a thread and sways
  // like the paper strip of a wind chime.
  | 'furin'
  | 'notan'
  | 'under-grow';
export type Ornament =
  | 'none'
  | 'rule'
  | 'frame'
  | 'grid'
  | 'circle'
  | 'numeral'
  // Design spec §9.2 (build 15c): a colophon in the corner opposite the
  // line, the seigaiha wave pattern in the corner farthest from it.
  | 'colophon'
  | 'seigaiha'
  | 'bouten';
/**
 * A reading set beside its base glyphs (design spec §9.2 item 8). `start` and
 * `end` are code-point indices into the line's trimmed text, `start`
 * inclusive and `end` exclusive; `reading` is kana only. The data comes from
 * the phase 3 direction: the rules never guess a reading. Build 15c carries
 * the type and its validation only; nothing draws it yet.
 */
export interface RubySpan {
  start: number;
  end: number;
  reading: string;
}
/**
 * The camera over the type and its marks (design spec §9.2 item 10).
 * `beat-breath`: the whole layer breathes a little on the beat. Set alike on
 * every line of a section (§9.3), never switched line by line.
 */
export type Camera = 'none' | 'beat-breath';
export type Texture = 'paper' | 'grain' | 'void' | 'scan';
export type TempoFeel = 'still' | 'sway' | 'march' | 'drive';

export type LineLayoutMode = 'plain' | 'key-split' | 'half-vertical';

export interface LineDirection {
  font: FontKey;
  weight: FontWeight;
  size: Size;
  orientation: 'vertical' | 'horizontal';
  /** Absent reads as plain. */
  layout?: LineLayoutMode;
  entrance: Entrance;
  hold: Hold;
  emphasis: number[];
  accent: boolean;
  ornament: Ornament;
  placement?: Placement;
  exit?: LineExit;
  /** Readings for some of the line's glyphs; only on lines with real reading data. */
  ruby?: RubySpan[];
  /** Absent reads as `none`. */
  camera?: Camera;
}

export interface Palette {
  background: string;
  ink: string;
  accent: string;
  /**
   * Optional second accent for surge passages (design spec §4, 2026-11-07):
   * the accent moves towards it, and the ink takes a trace of it, as the
   * surge strength rises. Without it the accent itself is the high colour.
   */
  accentHigh?: string;
  /**
   * Optional lamp colour (visual overhaul spec §3a.1, 2026-11-09): the tint of
   * the one pool of light on the surface. Without it, `lightHexFor` derives
   * mix(ink, accent, 0.4).
   */
  light?: string;
}

/**
 * How a repeated line looks when it comes back (design spec §9.3 rule 3).
 * `promote`: one size up, its own mark, `pulse`, the centre, wider emphasis,
 * a kime entrance. `replay`: its first appearance, exactly. Absent reads as
 * `promote` (the rules before 15d-1).
 */
export type RepeatMode = 'promote' | 'replay';

export interface SongDirection {
  palette: Palette;
  texture: Texture;
  tempoFeel: TempoFeel;
  idleGlyphs: string;
  lines: LineDirection[];
  repeatMode?: RepeatMode;
}

export const DEFAULT_PALETTE: Palette = {
  background: '#0B0B0C',
  ink: '#F2EFE6',
  accent: '#D7263D',
  accentHigh: '#FF4D5E',
};

export const DEFAULT_IDLE_GLYPHS = '0123456789○△□＝ー';
