import { keySplitIndex } from '../lineTraits';
import { keySplitSizes } from '../../typesetting/layout';

test('chooses the first emphasized Han character in reading order, inside the length and size gate', () => {
  expect(keySplitIndex([...'そ𠮷の灯'], { size: 'm', emphasis: [3, 0, 1] })).toBe(1);
  for (const text of ['そ灯', 'そ灯の'.repeat(4)]) {
    expect(keySplitIndex([...text], { size: 'm', emphasis: [1] })).toBe(-1);
  }
  expect(keySplitIndex([...'そ灯の'], { size: 'm', emphasis: [0, 2] })).toBe(-1);
  expect(keySplitIndex([...'そ灯の'], { size: 'xl', emphasis: [1] })).toBe(-1);
  expect(keySplitIndex([...'そ灯のあかりのなか'], { size: 'l', emphasis: [1] })).toBe(1);
});

test('chooses two steps up and one down, clamped to the existing size range', () => {
  expect(keySplitSizes('xs')).toEqual({ key: 'm', flank: 'xs' });
  expect(keySplitSizes('s')).toEqual({ key: 'l', flank: 'xs' });
  expect(keySplitSizes('m')).toEqual({ key: 'xl', flank: 's' });
  expect(keySplitSizes('l')).toEqual({ key: 'xl', flank: 'm' });
});
