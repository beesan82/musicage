import { INTENSITY_OPTIONS } from '../settings/intensity';
import type { Intensity } from '../settings/intensity';
import type { StageMoment, Step } from '../typesetting/stageForce';
import { VISUALIZER_KEYS } from '../visualizer/patterns';
import type { VisualizerKey } from '../visualizer/patterns';
import { levelDb, patternCandidates, quantize, WILDCARD_CANDIDATES } from '../visualizer/selectPattern';
import type { AcousticClass, AcousticSummary } from '../visualizer/selectPattern';

// What the preview mode sends to the Decisions bridge (design spec §11).
//
// The promise: features of the sound only. No lyrics, no title, artist or
// album, nothing about the owner or the device. It is kept here, in one pure
// function: every value of the input is written by `num` (a finite number) or
// `code` (one of a closed list), so a string from anywhere else cannot get
// through even if the types are bypassed.

/** The bridge takes 2 to 12 options for a choice. */
export const CANDIDATES_MAX = 12;
/** How many of the song's earlier patterns are left out of the next question. */
export const RECENT_MAX = 3;
export const QUESTION_KEY = 'background';

/** Where the song is, in numbers only. Null: not known (a song without synced lyrics). */
export interface SongMoment {
  /** How far the line on stage is between the first moment and the last line, 0..1. */
  position: number | null;
  /** The section of the line on stage, from 0, and how many there are. */
  section: number | null;
  sections: number | null;
  /** Glyphs in the line on stage; 0 between lines. */
  lineLength: number | null;
  lineRepeated: boolean | null;
}

export interface PreviewFeatures {
  summary: AcousticSummary;
  moment: SongMoment;
  /** Mean energy against the one at the last question, dB; null for the first. */
  energyChangeDb: number | null;
  current: VisualizerKey;
  recent: readonly VisualizerKey[];
  intensity: Intensity;
}

export interface DecisionRequest {
  input: string;
  questions: Record<
    string,
    { type: 'choice'; instructions: string; criteria: Record<string, string> }
  >;
}

/** What each pattern looks like and answers to, for the one who chooses. */
const PATTERN_TRAITS: Readonly<Record<VisualizerKey, string>> = {
  bars: '足元の細い罫の列。控えめ',
  'bars-bold': '足元の太い罫の列。拍に強く応え、力強い',
  wave: '足元を流れる一本の線。なめらかで穏やか',
  ripple: '拍ごとに広がる輪。低音と安定した拍に合う',
  rain: '画面に降る雨。静かで寂しげ',
  lantern: '揺れる暖かい灯り。遅く柔らかい曲に合う',
  stipple: '細かい点の格子。高音のきらめきに合う',
  squeeze: '縦線の間隔が波打つ。勢いのある中速以上に合う',
  tatewaku: '立ちのぼる和の曲線。ゆったりした曲に合う',
  ring: '円形のスペクトラム。明るく均整のとれた音に合う',
  landscape: '流れていく稜線。速く安定した疾走に合う',
  moire: '重なる縞の干渉。反復する安定した拍に合う',
  suminagashi: '墨が水に広がる模様。拍の不安定な漂う音に合う',
  shadow: '光と大きな影。低音が強く重い音に合う',
  strings: '弾かれて震える弦。拍のはっきりした曲に合う',
  snow: '静かに降る雪。遅い曲や静かな場面に合う',
  fog: '流れる霧と月。静かで輪郭の曖昧な音に合う',
  moonpath: '水面に伸びる月の光。低音のある中速以下に合う',
  // On no list of candidates (selectPattern.ts): only a Muse score's theme brings it.
  meteor: '斜めに流れる光の筋。盛り上がりで数が増える',
};

const INSTRUCTIONS =
  '音楽に合わせて動く背景を1つ選ぶ。入力は音の特徴だけで、tempo はテンポ、energy は音量、balance は帯域の偏り、' +
  'stability は拍の安定度、position は曲の経過割合を表す。特徴に最も合う背景を選ぶ。recent にある背景より、' +
  '場面の変化が伝わるものを優先する。';

/**
 * The judgement of the moment (build 42): questions of their own, beside the
 * background's in the same call, so the twelve options of a choice are never
 * shared out. They are the same texts for every song, and `theme` does not say
 * which theme it is: that one is known is Muse's affair (design spec §12).
 */
export const MOMENT_QUESTIONS = {
  motion: {
    instructions:
      '曲のこの瞬間に、画面の強い動きを出すか抑えるかを選ぶ。energy は音量、energy_change_db は前回からの音量の変化、' +
      'position は曲の経過割合を表す。',
    criteria: {
      push: '音量が上がった、または盛り上がっている。強い動きを出す',
      keep: '変化が小さい。今のまま',
      hold: '静か、または音量が下がった。強い動きを抑える',
    },
  },
  sway: {
    instructions:
      '音の波紋で文字が揺れる強さを選ぶ。low_dbfs は低音の音量、beat_confidence と stability は拍のはっきりさを表す。',
    criteria: {
      more: '低音と拍がはっきりしている。揺れを強める',
      keep: 'どちらとも言えない。今のまま',
      less: '静か、または拍が曖昧。揺れを弱める',
    },
  },
  kime: {
    instructions:
      '次の1行を、特に強く見せる決め行として扱うかを選ぶ。line_repeated は繰り返しの行かどうかを表す。多用しない。',
    criteria: {
      yes: '音量が上がり、曲の山に来ている。次の行を決め行にする',
      no: '曲の山ではない。普通の行のままにする',
    },
  },
  theme: {
    instructions:
      '今の背景は曲のテーマに合わせたもの。その動きの強さを選ぶ。energy は音量、energy_change_db は前回からの音量の変化を表す。',
    criteria: {
      more: '盛り上がっている。背景の動きを増やす',
      keep: '変化が小さい。今のまま',
      less: '静かな場面。背景の動きを弱める',
    },
  },
} as const satisfies Record<string, { instructions: string; criteria: Record<string, string> }>;

export type MomentQuestion = keyof typeof MOMENT_QUESTIONS;

const TEMPOS: readonly AcousticClass['tempo'][] = ['slow', 'mid', 'fast', 'unknown'];
const ENERGIES: readonly AcousticClass['energy'][] = ['low', 'mid', 'high'];
const BALANCES: readonly AcousticClass['balance'][] = ['low', 'even', 'high'];
const STABILITIES: readonly AcousticClass['stability'][] = ['steady', 'fair', 'loose'];
const INTENSITIES: readonly Intensity[] = INTENSITY_OPTIONS.map(({ value }) => value);

const UNKNOWN = 'na';

function num(value: unknown, digits = 0): string {
  return typeof value === 'number' && Number.isFinite(value) ? value.toFixed(digits) : UNKNOWN;
}

function code(value: unknown, allowed: readonly string[]): string {
  return allowed.find((item) => item === value) ?? UNKNOWN;
}

function flag(value: unknown): string {
  return value === true ? '1' : value === false ? '0' : UNKNOWN;
}

/** The input text: `name=value` pairs of numbers and codes, nothing else. */
export function featureInput({
  summary,
  moment,
  energyChangeDb,
  current,
  recent,
  intensity,
}: PreviewFeatures): string {
  const classes = quantize(summary);
  const section = typeof moment.section === 'number' ? moment.section + 1 : null;
  return [
    `tempo=${code(classes.tempo, TEMPOS)}`,
    `bpm=${num(summary.bpm)}`,
    `energy=${code(classes.energy, ENERGIES)}`,
    `energy_dbfs=${num(levelDb(summary.energy))}`,
    `energy_change_db=${num(energyChangeDb)}`,
    `balance=${code(classes.balance, BALANCES)}`,
    `low_dbfs=${num(levelDb(summary.low))}`,
    `mid_dbfs=${num(levelDb(summary.mid))}`,
    `high_dbfs=${num(levelDb(summary.high))}`,
    `stability=${code(classes.stability, STABILITIES)}`,
    `beat_confidence=${num(summary.confidence, 2)}`,
    `position=${num(moment.position, 2)}`,
    `section=${num(section)}`,
    `sections=${num(moment.sections)}`,
    `line_length=${num(moment.lineLength)}`,
    `line_repeated=${flag(moment.lineRepeated)}`,
    `current=${code(current, VISUALIZER_KEYS)}`,
    `recent=${recent.map((key) => code(key, VISUALIZER_KEYS)).join(',') || UNKNOWN}`,
    `intensity=${code(intensity, INTENSITIES)}`,
  ].join(' ');
}

/** The sound alone, in the same pairs of numbers and codes, for the song guess (design spec §13). */
export function soundInput(summary: AcousticSummary): string {
  const classes = quantize(summary);
  return [
    `tempo=${code(classes.tempo, TEMPOS)}`,
    `bpm=${num(summary.bpm)}`,
    `energy=${code(classes.energy, ENERGIES)}`,
    `energy_dbfs=${num(levelDb(summary.energy))}`,
    `balance=${code(classes.balance, BALANCES)}`,
    `low_dbfs=${num(levelDb(summary.low))}`,
    `mid_dbfs=${num(levelDb(summary.mid))}`,
    `high_dbfs=${num(levelDb(summary.high))}`,
    `stability=${code(classes.stability, STABILITIES)}`,
  ].join(' ');
}

function shuffled<T>(items: readonly T[], random: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.min(i, Math.floor(random() * (i + 1)));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/**
 * The options of one question, at most CANDIDATES_MAX of the 17 patterns
 * (`bars` is no song's choice). `excluded` goes out first. The song's row of
 * the on-device table always has a seat, then `always` (the device's own draw,
 * so that the two can agree), and the other seats are filled by chance, so
 * every pattern can come up. The order is shuffled: the first option has no
 * advantage.
 */
export function pickCandidates(
  summary: AcousticSummary,
  excluded: readonly VisualizerKey[],
  always: VisualizerKey | null,
  random: () => number = Math.random,
): VisualizerKey[] {
  const open = WILDCARD_CANDIDATES.filter((key) => !excluded.includes(key));
  const row = patternCandidates(quantize(summary));
  const isSeated = (key: VisualizerKey) => row.includes(key) || key === always;
  const seated = open.filter(isSeated);
  const others = shuffled(open.filter((key) => !isSeated(key)), random);
  return shuffled([...seated, ...others].slice(0, CANDIDATES_MAX), random);
}

/** The request body: the background's question (null leaves it out) and those of the moment, in one call. */
export function buildDecisionRequest(
  features: PreviewFeatures,
  candidates: readonly VisualizerKey[] | null,
  moments: readonly MomentQuestion[] = [],
): DecisionRequest {
  const questions: DecisionRequest['questions'] = {};
  if (candidates !== null) {
    const criteria: Record<string, string> = {};
    for (const key of candidates) {
      const text = PATTERN_TRAITS[key];
      if (text !== undefined) criteria[key] = text;
    }
    questions[QUESTION_KEY] = { type: 'choice', instructions: INSTRUCTIONS, criteria };
  }
  for (const key of moments) {
    const { instructions, criteria } = MOMENT_QUESTIONS[key];
    questions[key] = { type: 'choice', instructions, criteria: { ...criteria } };
  }
  return { input: featureInput(features), questions };
}

const MOTION_STEP: Readonly<Record<string, Step>> = { push: 'more', hold: 'less' };
const stepOf = (choice: string | undefined): Step => (choice === 'more' || choice === 'less' ? choice : 'keep');

/** The stage's moment from the answers; a question that got none changes nothing. */
export function momentOf(answers: Readonly<Record<string, { choice: string } | undefined>>): StageMoment {
  return {
    strong: MOTION_STEP[answers.motion?.choice ?? ''] ?? 'keep',
    sway: stepOf(answers.sway?.choice),
    kime: answers.kime?.choice === 'yes',
    theme: stepOf(answers.theme?.choice),
  };
}
