import type { LrclibLyricsRecord } from './lrclibClient';
import { parseLrc } from './lrc';
import type { LyricAnchor } from '../sync/lyricClock';
import type { LyricResult, Track } from './types';

/**
 * What the stage gets for a track and its record. Without an anchor (a song
 * taken from a guess: nobody has said where it is now) synced lyrics are
 * handed on as plain text, so that no line is followed without a sync.
 */
export function resolveLyrics(
  track: Track,
  record: LrclibLyricsRecord | null,
  anchor: LyricAnchor | null,
): LyricResult {
  if (!record) {
    return { kind: 'lyrics_unavailable', track };
  }

  if (record.instrumental) {
    return { kind: 'instrumental', track };
  }

  const lines = parseLrc(record.syncedLyrics ?? '');

  if (lines.length > 0 && anchor !== null) {
    return {
      kind: 'timestamped',
      track,
      lines,
      anchor,
    };
  }

  const text = (record.plainLyrics ?? '').trim() || lines.map((line) => line.text).join('\n').trim();
  if (!text) return { kind: 'lyrics_unavailable', track };

  return lines.length > 0 ? { kind: 'plain', track, text, unplaced: true } : { kind: 'plain', track, text };
}
