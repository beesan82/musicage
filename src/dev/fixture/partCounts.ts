import type { LineDirection, SongDirection } from '../../direction/types';
import { SONG_BUNDLE, bundleSeed } from './songBundle';
import type { BundleSong } from './songBundle';

// Counting what a director chooses over the song bundle (assets design §4.5,
// 段1 の記録). Only the directions and the line texts are read, so the same
// counts can be taken of the rules before 15d-1 (the director at an older
// commit) and after.

export type CountedSlot = 'entrance' | 'exit' | 'hold' | 'ornament' | 'layout';
export const COUNTED_SLOTS: readonly CountedSlot[] = ['entrance', 'exit', 'hold', 'ornament', 'layout'];

/** The part a line wears in a slot; the quiet defaults read `auto` and `none`. */
export function partOf(line: LineDirection, slot: CountedSlot): string {
  switch (slot) {
    case 'entrance':
      return line.entrance;
    case 'exit':
      return line.exit ?? 'auto';
    case 'hold':
      return line.hold;
    case 'ornament':
      return line.ornament;
    case 'layout':
      return line.layout ?? 'plain';
  }
}

export interface SongCount {
  key: string;
  repeatMode: SongDirection['repeatMode'];
  shownLines: number;
  /** How many shown lines wear each part, slot by slot. */
  tally: Record<CountedSlot, Map<string, number>>;
  /** How many different parts the song wears, slot by slot (defaults counted). */
  kinds: Record<CountedSlot, number>;
}

export function countSong(song: BundleSong, direction: SongDirection): SongCount {
  const tally = { entrance: new Map(), exit: new Map(), hold: new Map(), ornament: new Map(), layout: new Map() } as Record<
    CountedSlot,
    Map<string, number>
  >;
  let shownLines = 0;
  direction.lines.forEach((line, i) => {
    if ((song.lines[i] ?? '').trim() === '') return;
    shownLines += 1;
    for (const slot of COUNTED_SLOTS) {
      const part = partOf(line, slot);
      tally[slot].set(part, (tally[slot].get(part) ?? 0) + 1);
    }
  });
  const kinds = Object.fromEntries(COUNTED_SLOTS.map((s) => [s, tally[s].size])) as Record<CountedSlot, number>;
  return { key: song.key, repeatMode: direction.repeatMode, shownLines, tally, kinds };
}

/** Every bundle song through `direct`, with the seed the app would give it. */
export function countBundle(
  direct: (lines: readonly string[], seed: string) => SongDirection,
  bundle: readonly BundleSong[] = SONG_BUNDLE,
): SongCount[] {
  return bundle.map((song) => countSong(song, direct(song.lines, bundleSeed(song))));
}

/** A markdown table of the kinds per song and their mean, for the progress report. */
export function kindsTable(counts: readonly SongCount[]): string {
  const rows = counts.map(
    (c) => `| ${c.key} | ${c.repeatMode ?? '—'} | ${c.shownLines} | ${COUNTED_SLOTS.map((s) => c.kinds[s]).join(' | ')} |`,
  );
  const mean = (s: CountedSlot) => (counts.reduce((a, c) => a + c.kinds[s], 0) / Math.max(1, counts.length)).toFixed(2);
  return [
    '| 曲 | repeatMode | 表示行 | 入り方 | 退場 | 保持 | 装飾 | 配置 |',
    '| --- | --- | --- | --- | --- | --- | --- | --- |',
    ...rows,
    `| 平均 | | | ${COUNTED_SLOTS.map(mean).join(' | ')} |`,
  ].join('\n');
}
