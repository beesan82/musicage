import { previewLines } from '../previewCopy';
import type { PreviewStatus } from '../previewCopy';

const decided: PreviewStatus = { kind: 'decided', key: 'snow', confidence: 0.82, elapsedMs: 412 };

describe('who chose the background', () => {
  test('Decisions, with its ground and what the device would have shown', () => {
    expect(previewLines(decided, 'fog', 'snow')).toEqual([
      'Decisions: 雪（確信度0.82・応答0.4秒）',
      '端末内なら: 霧',
    ]);
  });

  test('a choice still waiting for the next line says so', () => {
    expect(previewLines(decided, 'fog', 'fog')[0]).toBe('Decisions: 雪（確信度0.82・応答0.4秒・切り替え待ち）');
  });

  test('the device, with the reason', () => {
    expect(previewLines({ kind: 'failed', reason: 'timeout' }, 'fog', 'fog')).toEqual([
      '端末内: 霧（Decisions失敗のため・時間切れ）',
    ]);
    expect(previewLines({ kind: 'no_token' }, 'fog', 'fog')).toEqual(['端末内: 霧（トークン未入力のため）']);
    expect(previewLines({ kind: 'no_token' }, null, null)).toEqual(['端末内: 選択前（トークン未入力のため）']);
  });

  test('stopped under a Muse staging', () => {
    expect(previewLines({ kind: 'paused' }, 'fog', 'fog')).toEqual(['Decisions: 停止中（AI案が背景を決めています）']);
  });

  test('nothing while the mode is off', () => {
    expect(previewLines({ kind: 'off' }, 'fog', 'fog')).toEqual([]);
  });
});
