import type { StageMoment } from '../typesetting/stageForce';
import { PATTERN_NAMES } from '../visualizer/patternChoice';
import type { VisualizerKey } from '../visualizer/patterns';
import type { DecisionFailure } from './decisionsClient';

/** Who chose the background on stage in the preview mode, and why. */
export type PreviewStatus =
  /** The mode is off: nothing is printed. */
  | { kind: 'off' }
  | { kind: 'no_token' }
  | { kind: 'fixed'; key: VisualizerKey }
  /** The Muse staging on stage has the background (design spec §12), and there is no token for the rest. */
  | { kind: 'paused' }
  /** The same with a token: only the moment is judged. */
  | { kind: 'moment_only' }
  /** `subtle` has no back pattern to choose. */
  | { kind: 'subtle' }
  | { kind: 'no_song' }
  /** The clock and the lyric sheet have backgrounds of their own. */
  | { kind: 'own_background' }
  /** The song's first seconds: neither side has chosen yet. */
  | { kind: 'hearing' }
  | { kind: 'asking' }
  | { kind: 'waiting' }
  | { kind: 'decided'; key: VisualizerKey; confidence: number; elapsedMs: number }
  | { kind: 'failed'; reason: DecisionFailure };

/** Who judges the moment: how strong the motions are now (build 42). */
export type MomentStatus =
  /** Nothing judged yet, or the last judgement has run out: the device's own strength. */
  | { kind: 'none' }
  | { kind: 'decided'; moment: StageMoment }
  | { kind: 'failed'; reason: DecisionFailure };

const FAILURE_COPY: Readonly<Record<DecisionFailure, string>> = {
  unauthorized: 'トークンが違います',
  rate_limited: '回数の上限',
  key_not_set: 'サーバーのキー未設定',
  upstream: 'サーバーのエラー',
  timeout: '時間切れ',
  network: '通信エラー',
  malformed: '応答が読めません',
};

const STEP_WORDS = { more: '強め', less: '弱め' } as const;

function momentWords({ strong, sway, theme, kime }: StageMoment): string {
  const words = [
    ...(strong === 'keep' ? [] : [`動き${STEP_WORDS[strong]}`]),
    ...(sway === 'keep' ? [] : [`揺れ${STEP_WORDS[sway]}`]),
    ...(theme === 'keep' ? [] : [`テーマ${STEP_WORDS[theme]}`]),
    ...(kime ? ['次は決め行'] : []),
  ];
  return words.length === 0 ? '今のまま' : words.join('・');
}

/** Who judges the strength now; null while nobody has. `also`: said in the same brackets. */
function momentText(status: MomentStatus, also = ''): string | null {
  switch (status.kind) {
    case 'none':
      return null;
    case 'decided':
      return `強弱: ${momentWords(status.moment)}（Decisions${also}）`;
    case 'failed':
      return `強弱: 端末内（${FAILURE_COPY[status.reason]}${also}）`;
  }
}

/**
 * The lines on the stage's foot, two at most: who chose the background, on what
 * ground, and who judges the strength now. `device` is the song's own draw on
 * the device, `shown` the pattern really on stage (a new choice waits for the
 * next line). The device's draw, for comparing, is there only when Decisions
 * has chosen.
 */
export function previewLines(
  status: PreviewStatus,
  device: VisualizerKey | null,
  shown: VisualizerKey | null,
  judged: MomentStatus = { kind: 'none' },
): string[] {
  const strength = momentText(judged);
  const own = (why: string) => [
    `端末内: ${device === null ? '選択前' : PATTERN_NAMES[device]}（${why}）`,
    // Where the background failed the strength did too, for the same reason.
    ...(strength === null || judged.kind === 'failed' ? [] : [strength]),
  ];
  switch (status.kind) {
    case 'off':
      return [];
    case 'no_token':
      return own('トークン未入力のため');
    case 'fixed':
      return [`固定中: ${PATTERN_NAMES[status.key]}（Decisionsは選びません）`];
    case 'paused':
      return ['Decisions: 停止中（トークン未入力・背景はAI案）'];
    case 'moment_only':
      return [momentText(judged, '・背景はAI案') ?? '強弱: 端末内（Decisionsの判断待ち・背景はAI案）'];
    case 'subtle':
      return ['「控えめ」の間、Decisionsは判断しません'];
    case 'no_song':
      return ['Decisions: 曲が決まると選びます'];
    case 'own_background':
      return ['Decisions: この画面の背景は選びません'];
    case 'hearing':
      return ['Decisions: 音を聴いています'];
    case 'asking':
      return own('Decisionsの応答待ち');
    case 'waiting':
      return own('Decisionsの選択待ち');
    case 'failed':
      return own(`Decisions失敗のため・${FAILURE_COPY[status.reason]}`);
    case 'decided': {
      const seconds = (status.elapsedMs / 1000).toFixed(1);
      const pending = shown === status.key ? '' : '・切り替え待ち';
      const second = [...(device === null ? [] : [`端末内なら: ${PATTERN_NAMES[device]}`]), ...(strength === null ? [] : [strength])];
      return [
        `Decisions: ${PATTERN_NAMES[status.key]}（確信度${status.confidence.toFixed(2)}・応答${seconds}秒${pending}）`,
        ...(second.length === 0 ? [] : [second.join('／')]),
      ];
    }
  }
}
