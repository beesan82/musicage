import { halfVerticalBreak, halfVerticalIndex } from '../lineTraits';

const chars = (text: string) => [...text];
const base = { orientation: 'vertical', entrance: 'fade', exit: 'auto', hold: 'breathe' } as const;

test.each([
  ['雲の橋を、青い舟で渡る', 5],
  ['雲の橋 青い舟、影が落ちる', 8],
  ['あいう、えおか、きくさし', 4],
  ['青い雲の底を渡る舟', 4],
  ['青い雲の底を、渡る舟', 7],
  ['窓辺を撫でる風音', 3],
  ['青い霧渡り、', -1],
  ['灰色キャンバスにひらく', -1],
  ['灰色窓辺撫でる風', -1],
  ['あいうえおかきく', -1],
])('finds the deterministic fold in %s', (text, split) => {
  expect(halfVerticalBreak(chars(text))).toBe(split);
});

test('checks length, orientation, motion and the section hold', () => {
  const fitting = chars('青い雲、ひかる舟');
  expect(halfVerticalIndex(fitting, base)).toBe(4);
  expect(halfVerticalIndex(chars('あいう、えおかきくけこさしす'), base)).toBe(4);
  for (const text of ['青い雲、ひかる', 'あいう、えおかきくけこさしすせ', 'あいうえおかきく']) {
    expect(halfVerticalIndex(chars(text), base)).toBe(-1);
  }
  for (const patch of [
    { orientation: 'horizontal' }, { entrance: 'track-in' }, { entrance: 'track-out' },
    { exit: 'condense' }, { hold: 'furin' }, { hold: 'under-grow' },
  ] as const) {
    expect(halfVerticalIndex(fitting, { ...base, ...patch })).toBe(-1);
  }
});
