import type { MuseStatus } from '../../modules/expo-musicage-muse/src';
import { PATTERN_NAMES } from '../visualizer/patternChoice';
import type { VisualizerKey } from '../visualizer/patterns';
import type { ScenePart, ScoreScene, ScoreTheme, ThemeKind, ThemeSource } from './museScore';
import type { MuseFailure, MuseState, MuseView } from './useMuseScore';

const FAILURE_COPY: Readonly<Record<MuseFailure, string>> = {
  no_token: 'SDKトークンが未入力です',
  not_paired: 'ペアリングが必要です',
  unauthorized: 'SDKトークンかペアリングが無効です',
  bluetooth_denied: 'Bluetoothが許可されていません',
  bluetooth_off: 'Bluetoothがオフです',
  pairing_failed: 'ペアリングに失敗しました',
  network: '通信エラー',
  timeout: '時間切れ',
  busy: '前の依頼が終わっていません',
  too_long: '送る内容が長すぎます',
  server: 'Museのエラー',
  unknown: '原因不明のエラー',
  not_json: '返答を読めません',
  invalid: '返答が決まった形と違います',
  generic: 'どの曲にも言える案のため不採用',
  off_theme: 'テーマに合う背景がない案のため不採用',
  stored_unreadable: '保存した案のファイルを読めません',
  stored_invalid: '保存した案が今の決まりに合いません',
};

/** What the background on stage is, under a score. */
export interface MuseBackground {
  /** What the score asks for at this line. */
  wanted: VisualizerKey;
  /** The owner's fixed background; null without one. */
  fixed: VisualizerKey | null;
  /** The setting `subtle` leaves this background out. */
  leftOut: boolean;
  /** The stage still shows another one, until the next line. */
  pending: boolean;
}

function backgroundLine({ wanted, fixed, leftOut, pending }: MuseBackground): string {
  if (fixed !== null) return `背景: ${PATTERN_NAMES[fixed]}（固定中）`;
  if (leftOut) return `背景: ${PATTERN_NAMES[wanted]}は「控えめ」の間出ません`;
  return `背景: ${PATTERN_NAMES[wanted]}（AI案${pending ? '・切り替え待ち' : ''}）`;
}

/**
 * The lines on the stage's foot: which staging is on, and why. `background` is
 * there while the score really is on stage; the owner's `view` may be ahead of
 * it by a line.
 */
export function museLines(state: MuseState, view: MuseView, background: MuseBackground | null): string[] {
  const own = (why: string) => [`既定の演出（${why}）`];
  switch (state.kind) {
    case 'off':
      return [];
    case 'unavailable':
      return own('このビルドではMuseに接続できません');
    case 'loading':
      return own('Museの準備中');
    case 'unpaired':
      return own('Museと未ペアリング');
    case 'no_song':
      return ['Muse: 曲が決まると演出案を作ります'];
    case 'no_lines':
      return own('同期歌詞がない曲では演出案を作りません');
    case 'no_token':
      return own('SDKトークン未入力');
    case 'queued':
      return own('前の曲のAI案を待っています');
    case 'generating':
      return own(state.receiving ? 'AI案を受信中' : 'AI案を生成中');
    case 'failed':
      return own(`AI案なし・${FAILURE_COPY[state.reason]}`);
    case 'ready': {
      const kept = state.saved ? '・保存済み' : '';
      if (view === 'default') {
        return [background === null ? `既定の演出（AI案あり${kept}）` : '既定の演出に切り替え待ち'];
      }
      return background === null
        ? [`AI案「${state.score.system}」に切り替え待ち`]
        : [`AI案「${state.score.system}」${state.saved ? '（保存済み）' : ''}`, backgroundLine(background)];
    }
  }
}

const THEME_NAMES: Readonly<Record<ThemeKind, string>> = {
  snow: '雪',
  star: '星',
  sea: '海',
  night: '夜',
  rain: '雨',
  flower: '花',
  none: '決めていません',
};
const SOURCE_NAMES: Readonly<Record<ThemeSource, string>> = {
  title: '曲名',
  artist: 'アーティスト名',
  album: 'アルバム名',
  structure: '曲の構成',
};
const PART_NAMES: Readonly<Record<ScenePart, string>> = {
  intro: 'イントロ',
  verse: 'Aメロ',
  chorus: 'サビ',
  quiet: '落ちサビ',
  bridge: 'つなぎ',
  last: '終わり',
};

/** The log's head for the theme: what it is, and which facts Muse read it from. */
export function themeTitle({ kind, from }: ScoreTheme): string {
  return `テーマ: ${THEME_NAMES[kind]}（${from.map((source) => SOURCE_NAMES[source]).join('・')}から判断）`;
}

/** The log's head for a scene: where it begins, what it is there, its background. */
export function sceneTitle({ section, at, part, pattern }: ScoreScene): string {
  const place =
    section === 0 ? 'イントロ' : at === 0 ? `区間${section}` : at === 1 ? `区間${section}の最後の行` : `区間${section}の${Math.round(at * 100)}%`;
  const role = part === null || (section === 0 && part === 'intro') ? '' : `（${PART_NAMES[part]}）`;
  return `${place}${role}から: ${PATTERN_NAMES[pattern]}`;
}

/** Where the scene's strong motion goes and how it closes; null when it leaves both to the rules. */
export function sceneMotion({ strong, close }: ScoreScene): string | null {
  const parts = [
    ...(strong === 'none' ? ['強い動きなし'] : []),
    ...(strong === 'first' ? ['強い動きは最初の行'] : []),
    ...(strong === 'last' ? ['強い動きは最後の行'] : []),
    ...(close === 'settle' ? ['静まって終わる'] : []),
    ...(close === 'swell' ? ['高まって終わる'] : []),
  ];
  return parts.length === 0 ? null : parts.join('・');
}

/** The pairing's state for the settings sheet. */
export function pairingText(status: MuseStatus | null, actionFailed: boolean): string {
  if (actionFailed) return '操作を完了できませんでした。もう一度試してください。';
  if (status === null) return '状態を確認しています。';
  switch (status.pairing) {
    case 'paired':
      return status.nodeId === null ? 'ペアリング済みです。' : `ペアリング済みです（${status.nodeId}）。`;
    case 'waiting':
      return status.advertisedName === null
        ? 'ペアリングの準備をしています。'
        : `もう1台のiPhoneのMuseアプリでAdd Deviceを開き、「${status.advertisedName}」を選んでください。`;
    case 'unpaired':
      return status.error === null
        ? '未ペアリングです。Museアプリの入ったiPhoneがもう1台必要です。'
        : `未ペアリングです（${FAILURE_COPY[status.error]}）。`;
  }
}
