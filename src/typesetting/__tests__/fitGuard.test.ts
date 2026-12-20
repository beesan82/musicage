import type { LineDirection } from '../../direction/types';
import { FIT_SHARE, fitGuard, lineDisplayMs, motionSpanMs } from '../fitGuard';

// The stage's fit check (assets design §4.3, design spec §9.3 rule 4).

const BASE: LineDirection = {
  font: 'mincho',
  weight: 'regular',
  size: 'l',
  orientation: 'vertical',
  entrance: 'print',
  hold: 'still',
  emphasis: [],
  accent: false,
  ornament: 'none',
  placement: 'top-left',
};
const ROOMY = { chars: [...'架空の文字を並べる'], glyphCount: 8, periodMs: 500, displayMs: 4000, backPattern: false };

describe('fitGuard', () => {
  test('a direction that fits comes back as the same object', () => {
    const d: LineDirection = { ...BASE, exit: 'proof-delete', ornament: 'colophon' };
    expect(fitGuard(d, ROOMY)).toBe(d);
  });

  test('named exits respect the displayed text and its emphasis indices', () => {
    const key = { ...BASE, exit: 'key-last' as const, emphasis: [1] };
    expect(fitGuard(key, { ...ROOMY, chars: [...'あ岩いう'] })).toBe(key);
    for (const text of ['あ岩い', '岩あいう']) {
      expect(fitGuard(key, { ...ROOMY, chars: [...text] }).exit).toBe('auto');
    }
    const dot = { ...BASE, exit: 'to-dot' as const };
    expect(fitGuard(dot, { ...ROOMY, chars: [...'いろのかけら'] })).toBe(dot);
    expect(fitGuard(dot, { ...ROOMY, chars: [...'いろのかけらよ'] }).exit).toBe('auto');
  });

  test('under-lift only draws its rule when the displayed ornament is none', () => {
    const plain: LineDirection = { ...BASE, entrance: 'under-lift' };
    expect(fitGuard(plain, ROOMY)).toBe(plain);
    const framed: LineDirection = { ...plain, ornament: 'frame' };
    expect(fitGuard(framed, ROOMY)).toEqual({ ...framed, entrance: 'fade' });
  });

  test('under-grow holds its place across display times and beat periods if the line fits', () => {
    const line: LineDirection = { ...BASE, orientation: 'horizontal', entrance: 'cut', hold: 'under-grow' };
    for (const displayMs of [300, 1200, 5000]) {
      for (const periodMs of [0, 350, 700]) {
        expect(fitGuard(line, { ...ROOMY, displayMs, periodMs })).toBe(line);
      }
    }
    expect(fitGuard({ ...line, orientation: 'vertical' }, ROOMY).hold).toBe('still');
    expect(fitGuard({ ...line, ornament: 'rule' }, ROOMY).hold).toBe('still');
  });

  test('proof-delete gives way on a beat faster than 400 ms for a line of more than 10 glyphs', () => {
    const d: LineDirection = { ...BASE, exit: 'proof-delete' };
    expect(fitGuard(d, { ...ROOMY, periodMs: 350, glyphCount: 11 }).exit).toBe('auto');
    expect(fitGuard(d, { ...ROOMY, periodMs: 350, glyphCount: 10 }).exit).toBe('proof-delete');
    expect(fitGuard(d, { ...ROOMY, periodMs: 400, glyphCount: 11 }).exit).toBe('proof-delete');
    // Without a beat grid there is no fast beat.
    expect(fitGuard(d, { ...ROOMY, periodMs: 0, glyphCount: 11 }).exit).toBe('proof-delete');
    // The rest of the direction is untouched.
    const guarded = fitGuard(d, { ...ROOMY, periodMs: 350, glyphCount: 11 });
    expect({ ...guarded, exit: d.exit }).toEqual(d);
  });

  test('under a back pattern the ornaments with area (seigaiha, grid) give way to none; the others stay', () => {
    for (const ornament of ['seigaiha', 'grid'] as const) {
      expect(fitGuard({ ...BASE, ornament }, { ...ROOMY, backPattern: true }).ornament).toBe('none');
      expect(fitGuard({ ...BASE, ornament }, ROOMY).ornament).toBe(ornament);
    }
    for (const ornament of ['rule', 'frame', 'circle', 'numeral', 'colophon'] as const) {
      expect(fitGuard({ ...BASE, ornament }, { ...ROOMY, backPattern: true }).ornament).toBe(ornament);
    }
  });

  test('a line with rubies omits colophon, seigaiha and bouten', () => {
    const ruby = [{ start: 0, end: 1, reading: 'よる' }];
    expect(fitGuard({ ...BASE, ruby, ornament: 'colophon' }, ROOMY).ornament).toBe('none');
    expect(fitGuard({ ...BASE, ruby, ornament: 'seigaiha' }, ROOMY).ornament).toBe('none');
    expect(fitGuard({ ...BASE, ruby, ornament: 'bouten' }, ROOMY).ornament).toBe('none');
    expect(fitGuard({ ...BASE, ruby, ornament: 'frame' }, ROOMY).ornament).toBe('frame');
  });

  test('the 92% gate: the named exit goes first, then the entrance falls to fade, then to cut', () => {
    const d: LineDirection = { ...BASE, entrance: 'kakejiku', exit: 'proof-delete' };
    const ctx = { chars: [...'架空の文字を並べる'], glyphCount: 12, periodMs: 0, backPattern: false };
    // kakejiku 800 ms + proof-delete 480 ms = 1280 ms.
    expect(motionSpanMs(d, 12, 0)).toBe(1280);
    expect(fitGuard(d, { ...ctx, displayMs: 1280 / FIT_SHARE + 1 })).toBe(d);
    // kakejiku + its own fade-out (300 ms) = 1100 ms fits 92% of 1300 ms.
    const noExit = fitGuard(d, { ...ctx, displayMs: 1300 });
    expect(noExit.entrance).toBe('kakejiku');
    expect(noExit.exit).toBe('auto');
    // fade in and out (600 ms) fits 92% of 1000 ms.
    const faded = fitGuard(d, { ...ctx, displayMs: 1000 });
    expect(faded.entrance).toBe('fade');
    expect(faded.exit).toBe('auto');
    // Shorter still: cut.
    expect(fitGuard(d, { ...ctx, displayMs: 500 }).entrance).toBe('cut');
    // The last line (no display time known) is not gated.
    expect(fitGuard(d, { ...ctx, displayMs: null })).toBe(d);
  });

  test('a line’s display time runs to the next timed line; the last line has none', () => {
    const lines = [
      { startMs: 1000, text: '架空の一行' },
      { startMs: 3500, text: '' },
      { startMs: 4000, text: '架空の二行' },
    ];
    expect(lineDisplayMs(lines, 0)).toBe(2500);
    expect(lineDisplayMs(lines, 1)).toBe(500);
    expect(lineDisplayMs(lines, 2)).toBeNull();
    expect(lineDisplayMs(lines, 5)).toBeNull();
  });
});
