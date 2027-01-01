import { museLines } from '../museCopy';
import type { MuseBackground } from '../museCopy';
import type { MuseState } from '../useMuseScore';
import { SCORE } from './museFixture';

const ready: MuseState = { kind: 'ready', score: SCORE, saved: false, adjusted: false, storeFailed: false };
const fog: MuseBackground = { wanted: 'fog', fixed: null, leftOut: false, pending: false };

describe('which staging is on', () => {
  test('the score’s, with its background', () => {
    expect(museLines(ready, 'ai', fog)).toEqual(['AI案「錨と灯台」', '背景: 霧（AI案）']);
    expect(museLines({ ...ready, saved: true }, 'ai', { ...fog, pending: true })).toEqual([
      'AI案「錨と灯台」（保存済み）',
      '背景: 霧（AI案・切り替え待ち）',
    ]);
    expect(museLines(ready, 'ai', { ...fog, fixed: 'snow' })[1]).toBe('背景: 雪（固定中）');
    expect(museLines(ready, 'ai', { ...fog, leftOut: true })[1]).toBe('背景: 霧は「控えめ」の間出ません');
  });

  test('a switch that waits for the next line is not said to be done', () => {
    expect(museLines(ready, 'ai', null)).toEqual(['AI案「錨と灯台」に切り替え待ち']);
    expect(museLines(ready, 'default', fog)).toEqual(['既定の演出に切り替え待ち']);
    expect(museLines({ ...ready, saved: true }, 'default', null)).toEqual(['既定の演出（AI案あり・保存済み）']);
  });

  test('the default, with the reason', () => {
    expect(museLines({ kind: 'generating', receiving: false }, 'ai', null)).toEqual(['既定の演出（AI案を生成中）']);
    expect(museLines({ kind: 'failed', reason: 'timeout', retry: 'ready' }, 'ai', null)).toEqual([
      '既定の演出（AI案なし・時間切れ）',
    ]);
    expect(museLines({ kind: 'unpaired' }, 'ai', null)).toEqual(['既定の演出（Museと未ペアリング）']);
  });

  test('nothing while the mode is off', () => {
    expect(museLines({ kind: 'off' }, 'ai', null)).toEqual([]);
  });
});
