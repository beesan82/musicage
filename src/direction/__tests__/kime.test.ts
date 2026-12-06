import { backAnswerLines, kimeLines } from '../kime';

// Kime lines (design spec §9.3 rule 2), on made-up lyrics.

describe('kime lines', () => {
  test('an exclamation at the end, the head of a repeated run, a repeated line coming back', () => {
    const lyrics = [
      '灯のない部屋', // 0
      '針を下ろす', // 1
      '', // 2
      '回れ 回れ', // 3 head of a run of repeated lines
      '夜をほどいて', // 4 repeated, first appearance (not a kime)
      '', // 5
      '窓をあける！', // 6 exclamation
      '', // 7
      '回れ 回れ', // 8 coming back (and the head of its run)
      '夜をほどいて', // 9 coming back
    ];
    expect(kimeLines(lyrics)).toEqual([false, false, false, true, false, false, true, false, true, true]);
  });

  test('an exclamation inside the line is not one; the full-width mark is', () => {
    expect(kimeLines(['走れ！ まだ遠い', 'まだ遠い！', 'go!'])).toEqual([false, true, true]);
  });

  test('the back answers the first of a run of kime lines; a blank line ends a run', () => {
    const lyrics = ['夜の底で', '走れ！', 'もう一度！', '窓をあける', '', '回れ！', '', '回れ！'];
    expect(kimeLines(lyrics)).toEqual([false, true, true, false, false, true, false, true]);
    expect(backAnswerLines(lyrics)).toEqual([false, true, false, false, false, true, false, true]);
  });

  test('a chorus that comes back answers once, on its first line', () => {
    const chorus = ['回れ 回れ', '夜をほどいて', '朝まで'];
    const lyrics = ['紙の舟', '影をなぞる', '', ...chorus, '', '砂の時計', '指をほどく', '', ...chorus];
    const answers = backAnswerLines(lyrics);
    // The first chorus: its head only. The second: its head only.
    expect(answers.filter(Boolean)).toHaveLength(2);
    expect(answers[3]).toBe(true);
    expect(answers[10]).toBe(true);
  });

  test('deterministic, and nothing for no lyrics', () => {
    const lyrics = ['走れ！', '走れ！'];
    expect(kimeLines(lyrics)).toEqual(kimeLines([...lyrics]));
    expect(kimeLines([])).toEqual([]);
    expect(backAnswerLines([])).toEqual([]);
  });
});
