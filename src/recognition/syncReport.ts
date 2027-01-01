import { formatOffset } from '../sync/offsetDial';
import { RECOGNITION_COPY } from './recognitionCopy';

// What came of the last press of the 再同期 / 曲を読み取る button (design spec
// §10.3). Only presses are reported: a match the app asks for by itself
// (§10.1) stays as quiet as it was.

/** Why a press came to nothing; each is a key of RECOGNITION_COPY. */
export type SyncFailure =
  | 'match_timeout'
  | 'match_failed'
  | 'invalid_match'
  | 'lyrics_failed'
  /** Pressed while the ear was not listening: nothing was asked. */
  | 'mic_not_ready'
  /** The ear stopped before the answer came. */
  | 'mic_stopped';

export type SyncReport =
  | { status: 'listening' }
  | { status: 'resolving' }
  /**
   * A song with synced lyrics. `shiftMs` is how far the song's clock was
   * moved, positive when it was behind; null for a song new on stage.
   */
  | { status: 'synced'; shiftMs: number | null; atMs: number }
  /** A song without synced lyrics: there is no clock to set. */
  | { status: 'found'; atMs: number }
  | { status: 'failed'; reason: SyncFailure; atMs: number };

/** A report that has come to its end, as against one under way. */
export function isSettled(report: SyncReport): report is Extract<SyncReport, { atMs: number }> {
  return report.status !== 'listening' && report.status !== 'resolving';
}

export function syncReportText(report: SyncReport): string {
  switch (report.status) {
    case 'listening':
      return '聴き取り中…';
    case 'resolving':
      return '歌詞を探しています…';
    case 'synced':
      if (report.shiftMs === null) return '同期しました';
      // Under half a notch it would print as ±0.0.
      return Math.abs(report.shiftMs) < 50
        ? '同期しました（位置のずれなし）'
        : `同期しました（位置の補正 ${formatOffset(report.shiftMs)}）`;
    case 'found':
      return '曲は分かりましたが、時刻つきの歌詞がありません';
    case 'failed':
      return RECOGNITION_COPY[report.reason];
  }
}

const two = (n: number) => String(n).padStart(2, '0');

/** The same with the time of day it ended, for the line that stays with the controls. */
export function lastSyncText(report: SyncReport): string {
  if (!isSettled(report)) return syncReportText(report);
  const at = new Date(report.atMs);
  return `前回 ${two(at.getHours())}:${two(at.getMinutes())}　${syncReportText(report)}`;
}
