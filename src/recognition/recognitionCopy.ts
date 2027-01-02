import type { UnsyncedKind } from './types';

export const RECOGNITION_COPY: Record<
  | 'unavailable'
  | 'match_timeout'
  | 'match_failed'
  | 'invalid_match'
  | 'retrying'
  | 'lyrics_failed'
  | 'mic_not_ready'
  | 'mic_stopped'
  | 'lyrics_unavailable'
  | 'lyrics_unsynced'
  | 'lyrics_plain_sheet'
  | 'lyrics_unplaced'
  | 'instrumental',
  string
> = {
  unavailable: 'Development Build でのみ曲を読み取れます。',
  match_timeout: '曲が分かりませんでした。スピーカーに近づけてもう一度。',
  match_failed: '曲の照合に失敗しました。通信を確認してもう一度。',
  invalid_match: '曲の位置を読めませんでした。もう一度。',
  // With the controls up, while the app waits to listen again by itself.
  retrying: '曲が見つかるまで、自動で聴き直します。',
  lyrics_failed: '歌詞を取得できませんでした。もう一度。',
  mic_not_ready: 'マイクが動いていないため、聴き取れませんでした。',
  mic_stopped: '途中でマイクが止まり、聴き取れませんでした。',
  // The stage's small note under a recognised song it cannot follow (no
  // label claims a sync; each says plainly what was not found).
  lyrics_unavailable: '歌詞が見つかりませんでした',
  lyrics_unsynced: '時刻つきの歌詞が見つかりませんでした',
  // Under the lyric sheet (plain text without times): the text is printed,
  // and the note says plainly that it carries no timing, so nothing on the
  // sheet reads as following the song.
  lyrics_plain_sheet: '同期情報のない歌詞です',
  // Under the same sheet for a song taken from a guess (design spec §13): its
  // lyrics have times, but where the song is now is not known. Kept as short
  // as the note above, whose place it takes.
  lyrics_unplaced: '歌詞の位置は未確認です',
  instrumental: '歌のない曲として登録されています',
};

/** The note the stage prints under a confirmed track it cannot follow. */
export function unsyncedNote(kind: UnsyncedKind): string {
  switch (kind) {
    case 'plain':
      return RECOGNITION_COPY.lyrics_unsynced;
    case 'instrumental':
      return RECOGNITION_COPY.instrumental;
    case 'lyrics_unavailable':
      return RECOGNITION_COPY.lyrics_unavailable;
  }
}
