// Micro typesetting (design spec §9.3 rule 6, build 15d-2; JIZURA's typesetLine,
// re-implemented, not copied). A static rule of the typesetting engine, not a
// line part: what it does to a glyph follows from the line's text and the
// director's emphasis alone, never from volume, beat or time (so it is not
// the anti-goal "size follows volume").
//
// - Kana are set tighter: their advance (the vertical pitch in a column) is
//   cut to 0.86 (small kana), 0.94 (chōonpu ー) or 0.90 (other kana).
// - A one-glyph particle (は が を に で と の へ も), told from the kinds of
//   glyph around it, is set at 0.78 of its size.
// - The head glyph of a line of three glyphs or more, if kanji or kana, is
//   set at 1.18.
// - Latin letters are set at 1.08, with 0.2em of space where they meet
//   Japanese.
// - An emphasized glyph keeps the size its emphasis gives it (one step up):
//   no particle shrink, no head or Latin enlargement. Tightening and the
//   Latin/Japanese space still apply to it.
//
// The particle test errs towards leaving a glyph alone: a glyph that reads
// wrongly small stands out more than a particle left at full size (§9.3
// "誤判定で小さくなった字が目立たない").

export const SMALL_KANA_TRACK = 0.86;
export const CHOONPU_TRACK = 0.94;
export const KANA_TRACK = 0.9;
export const PARTICLE_SCALE = 0.78;
export const HEAD_SCALE = 1.18;
export const HEAD_MIN_GLYPHS = 3;
export const LATIN_SCALE = 1.08;
/** Space where Latin meets Japanese, in em of the line's size. */
export const LATIN_BOUNDARY_EM = 0.2;

/** What micro typesetting does to one glyph of a line. */
export interface MicroGlyph {
  /** Size multiplier (1 = unchanged). */
  scale: number;
  /** Advance multiplier, along the way the line runs (1 = unchanged). */
  track: number;
  /** Extra space before the glyph, em of the line's size (0 = none). */
  leadEm: number;
}

export const PLAIN_GLYPH: MicroGlyph = { scale: 1, track: 1, leadEm: 0 };

const PARTICLES = new Set(['は', 'が', 'を', 'に', 'で', 'と', 'の', 'へ', 'も']);
const SMALL_KANA = new Set([...'ぁぃぅぇぉっゃゅょゎゕゖァィゥェォッャュョヮヵㇰㇱㇲㇳㇴㇵㇶㇷㇸㇹㇺㇻㇼㇽㇾㇿ']);
const CLOSING_BRACKETS = new Set([...'」』）)】〉》']);

export type Kind ='kanji' | 'hiragana' | 'katakana' | 'choonpu' | 'latin' | 'space' | 'other';

export function glyphKind(char: string): Kind {
  if (/^\s$/.test(char)) return 'space';
  if (char === 'ー') return 'choonpu';
  if (/^[A-Za-zÀ-ÖØ-öø-ɏ]$/.test(char)) return 'latin';
  const cp = char.codePointAt(0) ?? 0;
  if (cp >= 0x3041 && cp <= 0x309f) return 'hiragana';
  if ((cp >= 0x30a1 && cp <= 0x30ff) || (cp >= 0x31f0 && cp <= 0x31ff)) {
    // ヶ is read as a counter (三ヶ月), not as kana.
    return char === 'ヶ' ? 'kanji' : 'katakana';
  }
  if (
    (cp >= 0x4e00 && cp <= 0x9fff) ||
    (cp >= 0x3400 && cp <= 0x4dbf) ||
    (cp >= 0xf900 && cp <= 0xfaff) ||
    (cp >= 0x20000 && cp <= 0x3134f) ||
    char === '々' ||
    char === '〆'
  ) {
    return 'kanji';
  }
  return 'other';
}

const isKana = (kind: Kind) => kind === 'hiragana' || kind === 'katakana';
const isJapanese = (kind: Kind) => kind === 'kanji' || isKana(kind) || kind === 'choonpu';

/**
 * Whether the glyph at `i` reads as a one-glyph particle: one of the nine,
 * right after a kanji, katakana word (ー included) or closing bracket, so it
 * cannot be the middle of a hiragana word. で must also not run on into
 * hiragana, where it is more often a verb's okurigana (撫でる).
 */
export function isParticle(chars: readonly string[], i: number): boolean {
  const char = chars[i]!;
  if (!PARTICLES.has(char) || i === 0) return false;
  const prev = chars[i - 1]!;
  const prevKind = glyphKind(prev);
  if (!(prevKind === 'kanji' || prevKind === 'katakana' || prevKind === 'choonpu' || CLOSING_BRACKETS.has(prev))) {
    return false;
  }
  const next = chars[i + 1];
  if (char === 'で' && next !== undefined && glyphKind(next) === 'hiragana') return false;
  return true;
}

function trackOf(char: string, kind: Kind): number {
  if (kind === 'choonpu') return CHOONPU_TRACK;
  if (!isKana(kind)) return 1;
  return SMALL_KANA.has(char) ? SMALL_KANA_TRACK : KANA_TRACK;
}

/**
 * Micro typesetting for every glyph of `chars` (a line split by code point,
 * as layoutLine splits it). `emphasized(i)` is the director's emphasis.
 */
export function microTypeset(chars: string[], emphasized: (index: number) => boolean): MicroGlyph[] {
  const kinds = chars.map(glyphKind);
  const head = kinds.findIndex((k) => k !== 'space');
  const glyphCount = kinds.filter((k) => k !== 'space').length;
  return chars.map((char, i): MicroGlyph => {
    const kind = kinds[i]!;
    if (kind === 'space') return PLAIN_GLYPH;
    const emphatic = emphasized(i);
    let scale = 1;
    if (!emphatic) {
      if (kind === 'latin') scale = LATIN_SCALE;
      else if (i === head && glyphCount >= HEAD_MIN_GLYPHS && (kind === 'kanji' || isKana(kind))) scale = HEAD_SCALE;
      else if (isParticle(chars, i)) scale = PARTICLE_SCALE;
    }
    const prevKind = i > 0 ? kinds[i - 1]! : 'space';
    const boundary =
      (kind === 'latin' && isJapanese(prevKind)) || (isJapanese(kind) && prevKind === 'latin');
    return { scale, track: trackOf(char, kind), leadEm: boundary ? LATIN_BOUNDARY_EM : 0 };
  });
}
