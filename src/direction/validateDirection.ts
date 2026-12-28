import { NAMED_EXITS } from './types';
import type { FontKey, FontWeight } from '../typesetting/fonts';
import type {
  Camera,
  Entrance,
  Hold,
  LineDirection,
  LineExit,
  LineLayoutMode,
  Ornament,
  Palette,
  Placement,
  RepeatMode,
  RubySpan,
  Size,
  SongDirection,
  TempoFeel,
  Texture,
} from './types';

const FONTS: readonly FontKey[] = [
  'mincho',
  'mincho-old',
  'gothic',
  'gothic-heavy',
  'gothic-round',
  'brush',
];
const WEIGHTS: readonly FontWeight[] = ['light', 'regular', 'bold'];
const SIZES: readonly Size[] = ['xs', 's', 'm', 'l', 'xl'];
const ORIENTATIONS = ['vertical', 'horizontal'] as const;
const LAYOUTS: readonly LineLayoutMode[] = ['plain', 'key-split', 'half-vertical'];
const ENTRANCES: readonly Entrance[] = [
  'cut',
  'drop',
  'rise',
  'scatter',
  'trace',
  'fade',
  'print',
  'gather',
  'slide',
  'kakejiku',
  'track-in',
  'track-out',
  'unroll',
  'under-lift',
  'kanji-first',
];
const EXITS: readonly LineExit[] = ['auto', ...NAMED_EXITS];
const PLACEMENTS: readonly Placement[] = ['center', 'top-left', 'top-right', 'bottom-left', 'bottom-right'];
const HOLDS: readonly Hold[] = ['still', 'pulse', 'drift', 'shake', 'breathe', 'furin', 'notan', 'under-grow'];
const ORNAMENTS: readonly Ornament[] = [
  'none',
  'rule',
  'frame',
  'grid',
  'circle',
  'numeral',
  'colophon',
  'seigaiha',
  'bouten',
];
const CAMERAS: readonly Camera[] = ['none', 'beat-breath'];
const REPEAT_MODES: readonly RepeatMode[] = ['promote', 'replay'];
const TEXTURES: readonly Texture[] = ['paper', 'grain', 'void', 'scan'];
const TEMPO_FEELS: readonly TempoFeel[] = ['still', 'sway', 'march', 'drive'];

const MAX_FONTS = 2;
const MAX_XL_LINES = 3;
const MAX_EMPHASIS = 3;
const HEX_COLOR = /^#[0-9A-Fa-f]{6}$/;
/** A ruby reading: hiragana, katakana and the long-vowel mark only. */
const KANA_ONLY = /^[ぁ-ゖァ-ヺー]+$/;

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function isOneOf<T extends string>(list: readonly T[], v: unknown): v is T {
  return typeof v === 'string' && (list as readonly string[]).includes(v);
}

/**
 * The rubies of a line that hold (design spec §9.2 item 8): each a range of
 * code points inside the line (`start` inclusive, `end` exclusive) with a
 * kana-only reading, none overlapping one kept before it. A ruby that fails
 * is dropped, not the direction: a wrong reading must not be printed, and a
 * line reads well without one. Anything that is not a list gives none.
 */
export function cleanRuby(raw: unknown, length: number): RubySpan[] {
  if (!Array.isArray(raw)) return [];
  const kept: RubySpan[] = [];
  for (const item of raw) {
    if (!isRecord(item)) continue;
    const { start, end, reading } = item;
    if (typeof start !== 'number' || typeof end !== 'number' || typeof reading !== 'string') continue;
    if (!Number.isInteger(start) || !Number.isInteger(end)) continue;
    if (start < 0 || end <= start || end > length) continue;
    if (!KANA_ONLY.test(reading)) continue;
    if (kept.some((k) => start < k.end && k.start < end)) continue;
    kept.push({ start, end, reading });
  }
  return kept.sort((a, b) => a.start - b.start);
}

function parseLine(raw: unknown, text: string): LineDirection | null {
  if (!isRecord(raw)) return null;
  const { font, weight, size, orientation, entrance, hold, emphasis, accent, ornament, placement, exit, ruby, camera, layout } =
    raw;
  // The placement is optional; when given it must be one of the closed set.
  if (placement !== undefined && !isOneOf(PLACEMENTS, placement)) return null;
  // So is the exit (design spec §9.2, build 15c).
  if (exit !== undefined && !isOneOf(EXITS, exit)) return null;
  if (layout !== undefined && !isOneOf(LAYOUTS, layout)) return null;
  // And the camera.
  if (camera !== undefined && !isOneOf(CAMERAS, camera)) return null;
  if (
    !isOneOf(FONTS, font) ||
    !isOneOf(WEIGHTS, weight) ||
    !isOneOf(SIZES, size) ||
    !isOneOf(ORIENTATIONS, orientation) ||
    !isOneOf(ENTRANCES, entrance) ||
    !isOneOf(HOLDS, hold) ||
    !isOneOf(ORNAMENTS, ornament) ||
    typeof accent !== 'boolean' ||
    !Array.isArray(emphasis)
  ) {
    return null;
  }
  const length = [...text].length;
  if (emphasis.length > MAX_EMPHASIS) return null;
  for (const i of emphasis) {
    if (!Number.isInteger(i) || i < 0 || i >= length) return null;
  }
  const line: LineDirection = {
    font,
    weight,
    size,
    orientation,
    entrance,
    hold,
    emphasis: emphasis as number[],
    accent,
    ornament,
  };
  if (layout !== undefined) line.layout = layout;
  if (placement !== undefined) line.placement = placement;
  if (exit !== undefined) line.exit = exit;
  if (camera !== undefined) line.camera = camera;
  // Rubies are cleaned one by one (the indices are into the trimmed text, as
  // the stage lays it out); a line left with none carries no field.
  if (ruby !== undefined) {
    const rubies = cleanRuby(ruby, [...text.trim()].length);
    if (rubies.length > 0) line.ruby = rubies;
  }
  return line;
}

/**
 * Validates an untrusted direction (fixture or model response) against the song's line texts.
 * Returns a clean SongDirection, or null if any type, enum, count or stage constraint is broken.
 * `maxXlLines` is the song's xl budget: larger only for the rules' own `bold` direction.
 */
export function validateSongDirection(
  input: unknown,
  lineTexts: readonly string[],
  maxXlLines: number = MAX_XL_LINES,
): SongDirection | null {
  if (!isRecord(input)) return null;
  const { palette, texture, tempoFeel, idleGlyphs, lines, repeatMode } = input;
  if (!isRecord(palette)) return null;
  // Optional (design spec §9.3 rule 3); when given, one of the two.
  if (repeatMode !== undefined && !isOneOf(REPEAT_MODES, repeatMode)) return null;
  const { background, ink, accent, accentHigh, light } = palette;
  if (
    typeof background !== 'string' ||
    typeof ink !== 'string' ||
    typeof accent !== 'string' ||
    !HEX_COLOR.test(background) ||
    !HEX_COLOR.test(ink) ||
    !HEX_COLOR.test(accent)
  ) {
    return null;
  }
  // The second accent is optional; when given it must be a colour like the others.
  if (accentHigh !== undefined && (typeof accentHigh !== 'string' || !HEX_COLOR.test(accentHigh))) {
    return null;
  }
  // The lamp colour is optional in the same way.
  if (light !== undefined && (typeof light !== 'string' || !HEX_COLOR.test(light))) {
    return null;
  }
  const cleanPalette: Palette = { background, ink, accent };
  if (accentHigh !== undefined) cleanPalette.accentHigh = accentHigh;
  if (light !== undefined) cleanPalette.light = light;
  if (!isOneOf(TEXTURES, texture) || !isOneOf(TEMPO_FEELS, tempoFeel)) return null;
  if (typeof idleGlyphs !== 'string') return null;
  if (!Array.isArray(lines) || lines.length !== lineTexts.length) return null;

  const parsed: LineDirection[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = parseLine(lines[i], lineTexts[i] ?? '');
    if (!line) return null;
    parsed.push(line);
  }

  if (new Set(parsed.map((l) => l.font)).size > MAX_FONTS) return null;
  if (parsed.filter((l) => l.size === 'xl').length > maxXlLines) return null;
  for (let i = 1; i < parsed.length; i++) {
    const prev = parsed[i - 1];
    const cur = parsed[i];
    if (!prev || !cur) return null;
    if (cur.entrance === 'scatter' && prev.entrance === 'scatter') return null;
    if (cur.hold === 'shake' && prev.hold === 'shake') return null;
  }

  const clean: SongDirection = {
    palette: cleanPalette,
    texture,
    tempoFeel,
    idleGlyphs,
    lines: parsed,
  };
  if (repeatMode !== undefined) clean.repeatMode = repeatMode;
  return clean;
}
