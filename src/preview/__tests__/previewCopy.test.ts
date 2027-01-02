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

  test('under a Muse staging the background is the score’s, and the line says who judges the rest', () => {
    expect(previewLines({ kind: 'paused' }, 'fog', 'fog')).toEqual(['Decisions: 停止中（トークン未入力・背景はAI案）']);
    expect(previewLines({ kind: 'moment_only' }, 'fog', 'rain')).toEqual([
      '強弱: 端末内（Decisionsの判断待ち・背景はAI案）',
    ]);
    expect(
      previewLines({ kind: 'moment_only' }, 'fog', 'rain', {
        kind: 'decided',
        moment: { strong: 'less', sway: 'keep', kime: false, theme: 'more' },
      }),
    ).toEqual(['強弱: 動き弱め・テーマ強め（Decisions・背景はAI案）']);
    expect(previewLines({ kind: 'moment_only' }, 'fog', 'rain', { kind: 'failed', reason: 'timeout' })).toEqual([
      '強弱: 端末内（時間切れ・背景はAI案）',
    ]);
  });

  test('the strength of the moment shares the second line: never a third', () => {
    const moment = { strong: 'more', sway: 'less', kime: true, theme: 'keep' } as const;
    expect(previewLines(decided, 'fog', 'snow', { kind: 'decided', moment })).toEqual([
      'Decisions: 雪（確信度0.82・応答0.4秒）',
      '端末内なら: 霧／強弱: 動き強め・揺れ弱め・次は決め行（Decisions）',
    ]);
    const still = { strong: 'keep', sway: 'keep', kime: false, theme: 'keep' } as const;
    expect(previewLines(decided, 'fog', 'snow', { kind: 'decided', moment: still })[1]).toBe(
      '端末内なら: 霧／強弱: 今のまま（Decisions）',
    );
    expect(previewLines(decided, 'fog', 'snow', { kind: 'failed', reason: 'timeout' })[1]).toBe(
      '端末内なら: 霧／強弱: 端末内（時間切れ）',
    );
  });

  test('a call that failed for both is said once', () => {
    const reason = 'upstream';
    expect(previewLines({ kind: 'failed', reason }, 'fog', 'fog', { kind: 'failed', reason })).toEqual([
      '端末内: 霧（Decisions失敗のため・サーバーのエラー）',
    ]);
  });

  test('nothing while the mode is off', () => {
    expect(previewLines({ kind: 'off' }, 'fog', 'fog')).toEqual([]);
  });
});
