import type { LineDirection } from '../../direction/types';
import { layoutLine, printArea, SIZE_RATIO } from '../layout';
import type { GlyphMeasure } from '../layout';
import {
  CHOONPU_TRACK,
  HEAD_SCALE,
  KANA_TRACK,
  LATIN_BOUNDARY_EM,
  LATIN_SCALE,
  microTypeset,
  PARTICLE_SCALE,
  SMALL_KANA_TRACK,
} from '../microType';

// Fictional lyric fragments only (no real song text).
const none = () => false;
const scales = (text: string, emphasis: number[] = []) =>
  microTypeset([...text], (i) => emphasis.includes(i)).map((m) => m.scale);
const tracks = (text: string) => microTypeset([...text], none).map((m) => m.track);
const leads = (text: string) => microTypeset([...text], none).map((m) => m.leadEm);

describe('microTypeset (design spec §9.3 rule 6)', () => {
  test('kana advance tighter: small kana 0.86, ー 0.94, other kana 0.90; kanji and Latin untouched', () => {
    expect(tracks('灯っコーヒ')).toEqual([1, SMALL_KANA_TRACK, KANA_TRACK, CHOONPU_TRACK, KANA_TRACK]);
    expect(tracks('ゃュ')).toEqual([SMALL_KANA_TRACK, SMALL_KANA_TRACK]);
    expect(tracks('Ab')).toEqual([1, 1]);
  });

  test('a particle after kanji or katakana is set at 0.78', () => {
    // 灯 の 港 ／ 窓 を 拭く ／ ランプ が
    expect(scales('灯の港')[1]).toBe(PARTICLE_SCALE);
    expect(scales('窓を拭く')[1]).toBe(PARTICLE_SCALE);
    expect(scales('ランプが')[3]).toBe(PARTICLE_SCALE);
    expect(scales('「月」を')[3]).toBe(PARTICLE_SCALE);
    // At the line's end too.
    expect(scales('白い灯は')[3]).toBe(PARTICLE_SCALE);
  });

  test('the same kana inside a hiragana word is left alone', () => {
    // と in ひとつ, の in きのう, は in はるか (head), に in かにかま
    expect(scales('ひとつ')).toEqual([HEAD_SCALE, 1, 1]);
    expect(scales('きのう')[1]).toBe(1);
    expect(scales('かにかま')[1]).toBe(1);
  });

  test('で that runs on into hiragana is read as okurigana, not a particle', () => {
    expect(scales('髪を撫でる')[3]).toBe(1);
    expect(scales('港で待つ')[1]).toBe(PARTICLE_SCALE);
  });

  test('the head glyph of a line of three glyphs or more is set at 1.18, if kanji or kana', () => {
    expect(scales('灯の港')[0]).toBe(HEAD_SCALE);
    expect(scales('灯港')[0]).toBe(1);
    expect(scales('「灯の港」')[0]).toBe(1);
    // Leading spaces do not count: the first glyph is the head.
    expect(microTypeset([...'  かもめ'], none)[2]!.scale).toBe(HEAD_SCALE);
  });

  test('Latin is set at 1.08 with 0.2em where it meets Japanese, either way round', () => {
    expect(scales('夜にLumo')).toEqual([HEAD_SCALE, PARTICLE_SCALE, LATIN_SCALE, LATIN_SCALE, LATIN_SCALE, LATIN_SCALE]);
    expect(leads('夜にLumoの灯')).toEqual([0, 0, LATIN_BOUNDARY_EM, 0, 0, 0, LATIN_BOUNDARY_EM, 0]);
    // A space already parts them: no extra room.
    expect(leads('夜に Lumo')).toEqual([0, 0, 0, 0, 0, 0, 0]);
  });

  test('emphasis wins: no particle shrink, no head or Latin enlargement on an emphasized glyph', () => {
    expect(scales('灯の港', [1])[1]).toBe(1);
    expect(scales('灯の港', [0])[0]).toBe(1);
    expect(scales('灯の港', [0])[1]).toBe(PARTICLE_SCALE);
    expect(scales('夜にLumo', [2])[2]).toBe(1);
  });

  test('is deterministic from the text and emphasis alone', () => {
    const a = microTypeset([...'波の音がLumoに溶ける'], (i) => i === 5);
    const b = microTypeset([...'波の音がLumoに溶ける'], (i) => i === 5);
    expect(a).toEqual(b);
  });
});

describe('layoutLine with micro typesetting', () => {
  const vp = { width: 390, height: 844, insetTop: 59, insetBottom: 34 };
  const measure: GlyphMeasure = (_ch, size) => ({ advance: size, ascent: -size * 0.88, descent: size * 0.12 });
  const AREA = printArea(vp, -390 * SIZE_RATIO.xs * 0.88);
  const M = 390 * SIZE_RATIO.m;
  const base: LineDirection = {
    font: 'mincho',
    weight: 'regular',
    size: 'm',
    orientation: 'vertical',
    entrance: 'cut',
    hold: 'still',
    emphasis: [],
    accent: false,
    ornament: 'none',
  };
  const horizontal: LineDirection = { ...base, orientation: 'horizontal' };

  test('without the option nothing changes', () => {
    const plain = layoutLine('灯の港', base, vp, measure, AREA);
    expect(plain.glyphs.map((g) => g.sizePx)).toEqual([M, M, M].map((v) => expect.closeTo(v)));
    expect(layoutLine('灯の港', base, vp, measure, AREA, { micro: false })).toEqual(plain);
  });

  test('vertical: sizes per glyph, columns stay centred, kana step down by their tightened pitch', () => {
    const l = layoutLine('灯のかもめ', base, vp, measure, AREA, { micro: true });
    expect(l.sizePx).toBeCloseTo(M);
    expect(l.glyphs.map((g) => g.sizePx)).toEqual(
      [M * HEAD_SCALE, M * PARTICLE_SCALE, M, M, M].map((v) => expect.closeTo(v)),
    );
    // Every upright glyph is centred on the column.
    for (const g of l.glyphs) expect(g.x + g.sizePx / 2).toBeCloseTo((AREA.left + AREA.right) / 2);
    // Cell tops: 灯 at the top; の after 灯's full cell; then each kana by its own pitch.
    const tops = l.glyphs.map((g) => g.y - g.sizePx * 0.88);
    expect(tops[0]).toBeCloseTo(AREA.top);
    expect(tops[1]! - tops[0]!).toBeCloseTo(M * HEAD_SCALE);
    expect(tops[2]! - tops[1]!).toBeCloseTo(M * PARTICLE_SCALE * KANA_TRACK);
    expect(tops[3]! - tops[2]!).toBeCloseTo(M * KANA_TRACK);
    expect(tops[4]! - tops[3]!).toBeCloseTo(M * KANA_TRACK);
  });

  test('horizontal: kana advance tighter and Latin keeps 0.2em from Japanese', () => {
    const l = layoutLine('夜にLu', horizontal, vp, measure, AREA, { micro: true });
    const [yo, ni, L, u] = l.glyphs;
    expect(ni!.x - yo!.x).toBeCloseTo(M * HEAD_SCALE);
    expect(L!.x - ni!.x).toBeCloseTo(M * PARTICLE_SCALE * KANA_TRACK + LATIN_BOUNDARY_EM * M);
    expect(u!.x - L!.x).toBeCloseTo(M * LATIN_SCALE);
    // All on one baseline.
    expect(new Set(l.glyphs.map((g) => g.y)).size).toBe(1);
  });

  test('a tightened line fits more glyphs to a column before wrapping', () => {
    // Enough kana that the classic pitch needs a second column but the tightened one does not.
    // Classic: 10 cells of M in 9.5M. Micro: 1.18M (head) + 8 · 0.9M + M ≈ 9.26M.
    const area = { ...AREA, bottom: AREA.top + M * 9.5 };
    const text = 'あ'.repeat(10);
    expect(layoutLine(text, base, vp, measure, area).columns).toBe(2);
    expect(layoutLine(text, base, vp, measure, area, { micro: true }).columns).toBe(1);
  });

  test('the size step is judged on the micro-typeset glyphs and every glyph stays in the area', () => {
    for (const text of ['灯の港にLumoが来る夜をひとつ数えて', 'かもめ'.repeat(12), '窓をAbcで拭く'.repeat(4)]) {
      for (const direction of [base, horizontal, { ...base, size: 'xl' as const }]) {
        const l = layoutLine(text, direction, vp, measure, AREA, { micro: true });
        expect(l.columns <= 2 || l.sizePx === 390 * SIZE_RATIO.xs).toBe(true);
        if (l.sizePx > 390 * SIZE_RATIO.xs) {
          expect(l.bounds.x).toBeGreaterThanOrEqual(AREA.left - 1e-6);
          expect(l.bounds.y).toBeGreaterThanOrEqual(AREA.top - 1e-6);
          expect(l.bounds.x + l.bounds.width).toBeLessThanOrEqual(AREA.right + 1e-6);
          expect(l.bounds.y + l.bounds.height).toBeLessThanOrEqual(AREA.bottom + 1e-6);
        }
      }
    }
  });

  test('emphasis keeps its one-step-up size under micro typesetting', () => {
    const l = layoutLine('灯の港', { ...base, emphasis: [0, 1] }, vp, measure, AREA, { micro: true });
    const L = 390 * SIZE_RATIO.l;
    expect(l.glyphs[0]!.sizePx).toBeCloseTo(L);
    expect(l.glyphs[1]!.sizePx).toBeCloseTo(L);
    expect(l.glyphs[2]!.sizePx).toBeCloseTo(M);
  });
});
