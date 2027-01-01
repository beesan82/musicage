import { contrastRatio, mixHex, PALETTE_FAMILIES } from '../direction/palettes';
import type { PaletteFamilyKey } from '../direction/palettes';
import type { Entrance, Hold, Palette, Texture } from '../direction/types';
import type { FontKey } from '../typesetting/fonts';
import type { VisualizerKey } from '../visualizer/patterns';
import { WILDCARD_CANDIDATES } from '../visualizer/selectPattern';

// The staging score Muse writes for one song (design spec §12): the closed
// form, and the one gate everything from outside passes. What is not in the
// form is refused, whole: an unknown key, pattern or number never reaches the
// stage. Only the colours are corrected rather than refused, toward the dark.

/** The patterns a scene may name: all of them but the stand-in `bars`. */
export const SCORE_PATTERNS: readonly VisualizerKey[] = WILDCARD_CANDIDATES;
export const SCORE_FONTS: readonly FontKey[] = ['mincho', 'mincho-old', 'gothic', 'gothic-heavy', 'gothic-round', 'brush'];
/** The quiet entrances that need nothing of a line but its length (§9.3 keeps the strong ones for kime lines). */
export const SCORE_ENTRANCES = ['cut', 'fade', 'rise', 'print', 'trace', 'slide', 'track-in', 'track-out'] as const satisfies readonly Entrance[];
/** The holds that fit a line of any shape. */
export const SCORE_HOLDS = ['still', 'pulse', 'drift', 'breathe'] as const satisfies readonly Hold[];

export const SCENES_MAX = 8;
/** Sections a song may be told to have; a longer one plays on in its last scene. */
export const SECTIONS_MAX = 24;
/** The product rule: two faces a song (AGENTS.md). */
export const SCORE_FONTS_MAX = 2;
/** An answer longer than this is not read. */
export const REPLY_MAX_CHARS = 20_000;

/** Lengths in characters, [least, most]. */
export const TEXT_LIMITS = {
  system: [2, 24],
  concept: [12, 120],
  invention: [20, 200],
  reason: [10, 80],
} as const satisfies Record<string, readonly [number, number]>;

export interface ScoreScene {
  /** From this section on (from 1, as it is told to Muse) until the next scene's. */
  section: number;
  pattern: VisualizerKey;
  font: FontKey;
  entrance: (typeof SCORE_ENTRANCES)[number];
  hold: (typeof SCORE_HOLDS)[number];
  reason: string;
}

export type ScorePalette = { family: PaletteFamilyKey } | { background: string; ink: string; accent: string };

export interface MuseScore {
  system: string;
  concept: string;
  invention: string;
  /** As it is drawn: colours already within the limits. */
  palette: ScorePalette;
  scenes: ScoreScene[];
}

export type ScoreFailure =
  /** No JSON object in the answer. */
  | 'not_json'
  /** JSON, but not the form. */
  | 'invalid'
  /** The form, but its words would do for any song. */
  | 'generic';

export type ScoreOutcome =
  /** `adjusted`: a colour was moved to keep within the limits. */
  | { ok: true; score: MuseScore; adjusted: boolean }
  | { ok: false; reason: ScoreFailure };

const INVALID: ScoreOutcome = { ok: false, reason: 'invalid' };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Exactly these keys, no more and no fewer. */
function hasKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  return Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));
}

const oneOf = <T extends string>(list: readonly T[], value: unknown): T | undefined =>
  list.find((item) => item === value);

// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;

/** The text on one line; undefined when it is no text, too long, or holds control characters. */
function readText(value: unknown, most: number): string | undefined {
  if (typeof value !== 'string') return undefined;
  const text = value.replace(/\s+/g, ' ').trim();
  return [...text].length <= most && !CONTROL.test(text) ? text : undefined;
}

// --- Words that would do for any song -------------------------------------

/** Praise, moods and stage talk that say nothing about one song. Longest first when used. */
const GENERIC_WORDS: readonly string[] = [
  '疾走感', '爽やか', '爽快', '躍動感', '高揚感', '臨場感', '没入感', '透明感', '浮遊感', '統一感', '開放感', '存在感',
  '感動的', '幻想的', '印象的', '魅力的', '情熱的', '感傷的', '叙情的', '個性的', '独創的', '効果的', '全体的', '視覚的',
  '美しい', '切ない', '優しい', '力強い', '心地よい', '激しい', '明るい', '静かな', '深い', '強い', '楽しい', '悲しい',
  '素敵', '素晴らしい', '最高', '特別', '豊か', '鮮やか', '華やか', '穏やか', '軽快', '洗練', '斬新',
  'エモーショナル', 'エモい', 'ダイナミック', 'スタイリッシュ', 'ドラマチック', 'ドラマティック', 'クール', 'ポップ', 'モダン',
  'リズミカル', 'メロディアス', 'オリジナル', 'ユニーク', 'インパクト', 'エネルギー', 'エネルギッシュ', 'ムード', 'テンション',
  '雰囲気', '世界観', '魅力', '感情', '気持', '心情', '情景', '余韻', '盛り上', '展開', '変化', '流れ', '動き',
  '楽曲', '音楽', '曲調', '歌詞', '言葉', '歌', '曲', '音', 'メロディー', 'メロディ', 'リズム', 'テンポ', 'ビート', 'サウンド',
  'サビ', 'イントロ', 'アウトロ', '場面', '全体', '部分', '物語', '時代背景', '響き',
  '演出', '表現', '背景', '文字', '書体', '画面', '舞台', '色彩', '色', '光', 'アニメーション', 'デザイン', 'ビジュアル', 'イメージ', 'テーマ', 'コンセプト',
  '合わせ', '合う', '引き立', '引き出', '強調', '伝え', '伝わ', '感じ', '与え', '届け', '包み込', '寄り添', '活か', '生か', '作り', '作る', '描く', '描き',
  '表す', '選ん', '選び', '使っ', '使い', '使う', '意識', '重視', '大切', '大事', '発明', '提案', '構成', '体験', '観客', '聴く人', '聴き手', '見る人', '人',
].sort((a, b) => b.length - a.length);

/** At least this many different characters must be left once the generic words are out. */
const SPECIFIC_CHARS_MIN = 4;
const JAPANESE = /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u;

/**
 * Whether a text says nothing of its own: take out the generic words, then the
 * hiragana (particles, endings) and everything that is no letter or digit, and
 * look at what is left. Crude on purpose: the same text always gets the same
 * answer. The texts are asked for in Japanese; without any, none can be judged.
 */
export function isGenericText(text: string): boolean {
  if (!JAPANESE.test(text)) return true;
  let rest = text.normalize('NFKC');
  for (const word of GENERIC_WORDS) rest = rest.split(word).join(' ');
  const left = rest.replace(/[\p{Script=Hiragana}ー]/gu, '').replace(/[^\p{L}\p{N}]/gu, '');
  return new Set(left).size < SPECIFIC_CHARS_MIN;
}

// --- Colours ---------------------------------------------------------------

const HEX = /^#[0-9A-Fa-f]{6}$/;
/** The lightest ground among the hand-tuned families, as its contrast with black. */
const GROUND_MAX = Math.max(...PALETTE_FAMILIES.map(({ palette }) => contrastRatio(palette.background, '#000000')));
/** What the families keep (palettes.test.ts), and the chrome's small print (docs/design-tokens.md). */
const INK_MIN = 10;
const ACCENT_MIN = 3.5;
const SMALL_PRINT_MIN = 4.5;
const MIX_STEPS = 20;

/** `color` moved toward `to` by the fewest steps that pass; `to` itself always does. */
function movedUntil(color: string, to: string, passes: (hex: string) => boolean): string {
  for (let step = 0; step < MIX_STEPS; step += 1) {
    const hex = mixHex(color, to, step / MIX_STEPS);
    if (passes(hex)) return hex;
  }
  return to;
}

/** The colours within the limits: a dark ground, and an ink and an accent that stand out on it. */
export function withinLimits(colors: { background: string; ink: string; accent: string }): {
  background: string;
  ink: string;
  accent: string;
} {
  const background = movedUntil(colors.background, '#000000', (hex) => contrastRatio(hex, '#000000') <= GROUND_MAX);
  const ink = movedUntil(
    colors.ink,
    '#FFFFFF',
    (hex) =>
      contrastRatio(hex, background) >= INK_MIN &&
      // The chrome's muted ink on the settings sheet (chrome.ts chromeTheme).
      contrastRatio(mixHex(hex, background, 0.45), mixHex(background, hex, 0.06)) >= SMALL_PRINT_MIN,
  );
  const accent = movedUntil(colors.accent, '#FFFFFF', (hex) => contrastRatio(hex, background) >= ACCENT_MIN);
  return { background, ink, accent };
}

function readPalette(value: unknown): { palette: ScorePalette; adjusted: boolean } | null {
  if (!isRecord(value)) return null;
  if (hasKeys(value, ['family'])) {
    const family = PALETTE_FAMILIES.find(({ key }) => key === value.family)?.key;
    return family === undefined ? null : { palette: { family }, adjusted: false };
  }
  if (!hasKeys(value, ['background', 'ink', 'accent'])) return null;
  const { background, ink, accent } = value;
  if (typeof background !== 'string' || typeof ink !== 'string' || typeof accent !== 'string') return null;
  if (![background, ink, accent].every((hex) => HEX.test(hex))) return null;
  const palette = withinLimits({ background, ink, accent });
  const adjusted =
    palette.background !== background.toUpperCase() ||
    palette.ink !== ink.toUpperCase() ||
    palette.accent !== accent.toUpperCase();
  return { palette, adjusted };
}

/** The colours to draw with, and the family's own texture (null: the song keeps its own). */
export function paletteOf(palette: ScorePalette): { palette: Palette; texture: Texture | null } {
  if (!('family' in palette)) return { palette: { ...palette }, texture: null };
  const family = PALETTE_FAMILIES.find(({ key }) => key === palette.family)!;
  return { palette: { ...family.palette }, texture: family.texture };
}

// --- The form --------------------------------------------------------------

function readScene(value: unknown, sections: number): ScoreScene | null {
  if (!isRecord(value) || !hasKeys(value, ['section', 'pattern', 'font', 'entrance', 'hold', 'reason'])) return null;
  const { section } = value;
  if (typeof section !== 'number' || !Number.isInteger(section) || section < 1 || section > sections) return null;
  const pattern = oneOf(SCORE_PATTERNS, value.pattern);
  const font = oneOf(SCORE_FONTS, value.font);
  const entrance = oneOf(SCORE_ENTRANCES, value.entrance);
  const hold = oneOf(SCORE_HOLDS, value.hold);
  const reason = readText(value.reason, TEXT_LIMITS.reason[1]);
  if (pattern === undefined || font === undefined || entrance === undefined || hold === undefined) return null;
  return reason === undefined ? null : { section, pattern, font, entrance, hold, reason };
}

/**
 * Reads a score for a song of `sections` sections. A text that is missing,
 * very short or generic is `generic`, everything else off the form `invalid`.
 */
export function readScore(value: unknown, sections: number = SECTIONS_MAX): ScoreOutcome {
  if (!isRecord(value) || !hasKeys(value, ['system', 'concept', 'invention', 'palette', 'scenes'])) return INVALID;
  const system = readText(value.system, TEXT_LIMITS.system[1]);
  const concept = readText(value.concept, TEXT_LIMITS.concept[1]);
  const invention = readText(value.invention, TEXT_LIMITS.invention[1]);
  const colors = readPalette(value.palette);
  if (system === undefined || concept === undefined || invention === undefined || colors === null) return INVALID;
  if ([...system].length < TEXT_LIMITS.system[0]) return INVALID;

  if (!Array.isArray(value.scenes) || value.scenes.length < 1 || value.scenes.length > SCENES_MAX) return INVALID;
  const scenes: ScoreScene[] = [];
  for (const item of value.scenes as unknown[]) {
    const scene = readScene(item, Math.min(sections, SECTIONS_MAX));
    const before = scenes[scenes.length - 1];
    if (scene === null || scene.section <= (before?.section ?? 0)) return INVALID;
    scenes.push(scene);
  }
  if (scenes[0]!.section !== 1) return INVALID;
  if (new Set(scenes.map(({ font }) => font)).size > SCORE_FONTS_MAX) return INVALID;

  const weak = (text: string, least: number) => [...text].length < least || isGenericText(text);
  const reasons = scenes.map(({ reason }) => reason);
  if (
    weak(concept, TEXT_LIMITS.concept[0]) ||
    weak(invention, TEXT_LIMITS.invention[0]) ||
    reasons.some((reason) => weak(reason, TEXT_LIMITS.reason[0])) ||
    // One reason for every scene is a reason for none.
    (reasons.length > 1 && new Set(reasons).size === 1)
  ) {
    return { ok: false, reason: 'generic' };
  }
  return {
    ok: true,
    score: { system, concept, invention, palette: colors.palette, scenes },
    adjusted: colors.adjusted,
  };
}

/** Reads Muse's answer: the JSON object in it (a code fence around it is let pass), then the form. */
export function parseReply(reply: string, sections: number): ScoreOutcome {
  const from = reply.indexOf('{');
  const to = reply.lastIndexOf('}');
  if (reply.length > REPLY_MAX_CHARS || from < 0 || to < from) return { ok: false, reason: 'not_json' };
  let value: unknown;
  try {
    value = JSON.parse(reply.slice(from, to + 1));
  } catch {
    return { ok: false, reason: 'not_json' };
  }
  return readScore(value, sections);
}

/** The scene a section (from 0) plays in: the last one begun. */
export function sceneAt(score: MuseScore, section: number): ScoreScene {
  let scene = score.scenes[0]!;
  for (const next of score.scenes) if (next.section <= section + 1) scene = next;
  return scene;
}
