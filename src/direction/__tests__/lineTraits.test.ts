import { LONG_LINE_GLYPHS, lineTraitsOf, SECTION_MAX_LINES } from '../lineTraits';

// Sections and line traits (design spec §9.3, assets design §4.2 and §4.7), on made-up lyrics.

describe('lineTraitsOf', () => {
  test('blank lines cut sections; a run of repeated lines is a section of its own', () => {
    const lyrics = [
      '灯のない部屋', // 0 section 0
      '針を下ろす', // 1 section 0
      '', // 2
      '紙の舟', // 3 section 1
      '回れ 回れ', // 4 section 2 (a run of repeated lines)
      '夜をほどいて', // 5 section 2
      '砂の時計', // 6 section 3
      '', // 7
      '回れ 回れ', // 8 section 4
      '夜をほどいて', // 9 section 4
    ];
    const traits = lineTraitsOf(lyrics);
    expect(traits.map((t) => t?.section ?? null)).toEqual([0, 0, null, 1, 2, 2, 3, null, 4, 4]);
    expect(traits.map((t) => t?.sectionHead ?? null)).toEqual([true, false, null, true, true, false, true, null, true, false]);
    expect(traits.map((t) => t?.sectionTail ?? null)).toEqual([false, true, null, true, false, true, true, null, false, true]);
    expect(traits.map((t) => t?.repeatSection ?? null)).toEqual([false, false, null, false, true, true, false, null, true, true]);
  });

  test('lyrics without a blank line are cut every eight shown lines', () => {
    const lyrics = Array.from({ length: 19 }, (_, i) => `架空の行${i}`);
    const sections = lineTraitsOf(lyrics).map((t) => t!.section);
    expect(SECTION_MAX_LINES).toBe(8);
    expect(sections).toEqual([...Array(8).fill(0), ...Array(8).fill(1), ...Array(3).fill(2)]);
    // A blank line only at the very start or end does not count as a break.
    expect(lineTraitsOf(['', ...lyrics, '']).map((t) => t?.section ?? null)).toEqual([null, ...sections, null]);
  });

  test('kime lines and their runs follow kime.ts under the song’s repeat mode', () => {
    const lyrics = ['紙の舟', '走れ！', '跳べ！', '', '回れ', '影', '', '回れ', '影'];
    const promote = lineTraitsOf(lyrics, 'promote');
    expect(promote.map((t) => t?.kime ?? null)).toEqual([false, true, true, null, true, false, null, true, true]);
    expect(promote.map((t) => t?.kimeFollows ?? null)).toEqual([false, false, true, null, false, false, null, false, true]);
    const replay = lineTraitsOf(lyrics, 'replay');
    expect(replay.map((t) => t?.kime ?? null)).toEqual([false, true, true, null, true, false, null, false, false]);
  });

  test('a long line is one of twelve glyphs or more (the stand-in for its display time)', () => {
    expect(LONG_LINE_GLYPHS).toBe(12);
    const [short, long] = lineTraitsOf(['一二三四五六七八九十一', '一二三四五六七八九十十一']);
    expect(short!.length).toBe(11);
    expect(short!.long).toBe(false);
    expect(long!.length).toBe(12);
    expect(long!.long).toBe(true);
  });
});
