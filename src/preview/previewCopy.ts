import { PATTERN_NAMES } from '../visualizer/patternChoice';
import type { VisualizerKey } from '../visualizer/patterns';
import type { DecisionFailure } from './decisionsClient';

/** Who chose the background on stage in the preview mode, and why. */
export type PreviewStatus =
  /** The mode is off: nothing is printed. */
  | { kind: 'off' }
  | { kind: 'no_token' }
  | { kind: 'fixed'; key: VisualizerKey }
  /** The Muse staging on stage has the background (design spec §12). */
  | { kind: 'paused' }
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

const FAILURE_COPY: Readonly<Record<DecisionFailure, string>> = {
  unauthorized: 'トークンが違います',
  rate_limited: '回数の上限',
  key_not_set: 'サーバーのキー未設定',
  upstream: 'サーバーのエラー',
  timeout: '時間切れ',
  network: '通信エラー',
  malformed: '応答が読めません',
};

/**
 * The lines on the stage's foot: who chose what, on what ground. `device` is
 * the song's own draw on the device, `shown` the pattern really on stage (a
 * new choice waits for the next line). The second line, for comparing, is there
 * only when Decisions has chosen.
 */
export function previewLines(
  status: PreviewStatus,
  device: VisualizerKey | null,
  shown: VisualizerKey | null,
): string[] {
  const own = (why: string) => [`端末内: ${device === null ? '選択前' : PATTERN_NAMES[device]}（${why}）`];
  switch (status.kind) {
    case 'off':
      return [];
    case 'no_token':
      return own('トークン未入力のため');
    case 'fixed':
      return [`固定中: ${PATTERN_NAMES[status.key]}（Decisionsは選びません）`];
    case 'paused':
      return ['Decisions: 停止中（AI案が背景を決めています）'];
    case 'subtle':
      return ['「控えめ」の間、Decisionsは背景を選びません'];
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
      return [
        `Decisions: ${PATTERN_NAMES[status.key]}（確信度${status.confidence.toFixed(2)}・応答${seconds}秒${pending}）`,
        ...(device === null ? [] : [`端末内なら: ${PATTERN_NAMES[device]}`]),
      ];
    }
  }
}
