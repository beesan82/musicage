import { validateSongDirection } from '../validateDirection';
import { DEFAULT_IDLE_GLYPHS, DEFAULT_PALETTE, type LineDirection } from '../types';

const TEXTS = ['夜の底で灯りを数える', '走れ！', '朝'];

function line(over: Partial<LineDirection> = {}): LineDirection {
  return {
    font: 'mincho',
    weight: 'regular',
    size: 'm',
    orientation: 'vertical',
    entrance: 'fade',
    hold: 'still',
    emphasis: [0],
    accent: false,
    ornament: 'none',
    ...over,
  };
}

function direction(lines: LineDirection[]) {
  return {
    palette: { ...DEFAULT_PALETTE },
    texture: 'grain',
    tempoFeel: 'sway',
    idleGlyphs: DEFAULT_IDLE_GLYPHS,
    lines,
  };
}

describe('validateSongDirection', () => {
  test('accepts a well-formed direction with matching line count', () => {
    const input = direction([line(), line({ font: 'gothic' }), line()]);
    expect(validateSongDirection(input, TEXTS)).toEqual(input);
  });

  test('accepts the notan hold and bouten ornament', () => {
    const input = direction([line({ hold: 'notan' }), line({ ornament: 'bouten' }), line()]);
    expect(validateSongDirection(input, TEXTS)).toEqual(input);
  });

  test('rejects when lines.length differs from lineCount', () => {
    expect(validateSongDirection(direction([line(), line()]), TEXTS)).toBeNull();
  });

  test('rejects more than two fonts in one song', () => {
    const input = direction([line(), line({ font: 'gothic' }), line({ font: 'brush' })]);
    expect(validateSongDirection(input, TEXTS)).toBeNull();
  });

  test('rejects more than three xl lines', () => {
    const texts = ['あ', 'い', 'う', 'え'];
    const xl = line({ size: 'xl', emphasis: [] });
    expect(validateSongDirection(direction([xl, xl, xl, xl]), texts)).toBeNull();
    expect(
      validateSongDirection(direction([xl, xl, xl, line({ emphasis: [] })]), texts),
    ).not.toBeNull();
  });

  test('rejects scatter followed directly by scatter', () => {
    const s = line({ entrance: 'scatter' });
    expect(validateSongDirection(direction([s, s, line()]), TEXTS)).toBeNull();
    expect(validateSongDirection(direction([s, line(), s]), TEXTS)).not.toBeNull();
  });

  test('accepts the entrances print, gather and slide (2026-11-11 evening)', () => {
    const input = direction([line({ entrance: 'print' }), line({ entrance: 'gather' }), line({ entrance: 'slide' })]);
    expect(validateSongDirection(input, TEXTS)).toEqual(input);
    const unknown = direction([line({ entrance: 'spin' as never }), line(), line()]);
    expect(validateSongDirection(unknown, TEXTS)).toBeNull();
  });

  test('accepts the three stage 2 entrances', () => {
    const input = direction([
      line({ entrance: 'unroll', orientation: 'horizontal' }),
      line({ entrance: 'under-lift' }),
      line({ entrance: 'kanji-first' }),
    ]);
    expect(validateSongDirection(input, ['霜箱！', '雲のびん', '架空のはこ'])).toEqual(input);
  });

  test('placement is optional; when given it must be one of the five', () => {
    const placed = direction([line({ placement: 'top-right' }), line({ placement: 'center' }), line()]);
    const clean = validateSongDirection(placed, TEXTS);
    expect(clean).toEqual(placed);
    expect('placement' in clean!.lines[2]!).toBe(false);
    expect(validateSongDirection(direction([line({ placement: 'middle' as never }), line(), line()]), TEXTS)).toBeNull();
  });

  test('accepts the build 15c entrances kakejiku, track-in and track-out (design spec §9.2)', () => {
    const input = direction([
      line({ entrance: 'kakejiku' }),
      line({ entrance: 'track-in' }),
      line({ entrance: 'track-out' }),
    ]);
    expect(validateSongDirection(input, TEXTS)).toEqual(input);
  });

  test('exit is optional and accepts only the closed vocabulary', () => {
    const named = direction([line({ exit: 'proof-delete' }), line({ exit: 'condense' }), line()]);
    const clean = validateSongDirection(named, TEXTS);
    expect(clean).toEqual(named);
    expect('exit' in clean!.lines[2]!).toBe(false);
    const waveTwo = direction([line({ exit: 'under-sink' }), line({ exit: 'key-last' }), line({ exit: 'to-dot' })]);
    expect(validateSongDirection(waveTwo, TEXTS)).toEqual(waveTwo);
    const auto = direction([line({ exit: 'auto' }), line(), line()]);
    expect(validateSongDirection(auto, TEXTS)).toEqual(auto);
    expect(validateSongDirection(direction([line({ exit: 'erase' as never }), line(), line()]), TEXTS)).toBeNull();
    expect(validateSongDirection(direction([line({ exit: 3 as never }), line(), line()]), TEXTS)).toBeNull();
  });

  test('rejects shake followed directly by shake', () => {
    const s = line({ hold: 'shake' });
    expect(validateSongDirection(direction([s, s, line()]), TEXTS)).toBeNull();
  });

  test('rejects emphasis index beyond the line text length', () => {
    const input = direction([line(), line({ emphasis: [3] }), line()]);
    expect(validateSongDirection(input, TEXTS)).toBeNull();
  });

  test('rejects more than three emphasis indices', () => {
    const input = direction([line({ emphasis: [0, 1, 2, 3] }), line(), line()]);
    expect(validateSongDirection(input, TEXTS)).toBeNull();
  });

  describe('the optional second accent (palette.accentHigh)', () => {
    const base = direction([line(), line(), line()]);
    const withoutHigh = {
      background: DEFAULT_PALETTE.background,
      ink: DEFAULT_PALETTE.ink,
      accent: DEFAULT_PALETTE.accent,
    };

    test('passes and is kept when it is a well-formed colour', () => {
      const input = { ...base, palette: { ...withoutHigh, accentHigh: '#FF8800' } };
      expect(validateSongDirection(input, TEXTS)?.palette).toEqual({ ...withoutHigh, accentHigh: '#FF8800' });
    });

    test('passes when it is left out, and the result has no accentHigh', () => {
      const input = { ...base, palette: withoutHigh };
      const palette = validateSongDirection(input, TEXTS)?.palette;
      expect(palette).toEqual(withoutHigh);
      expect(palette).not.toHaveProperty('accentHigh');
    });

    test('fails when it is a broken colour or not a string', () => {
      for (const accentHigh of ['red', '#FF88', '#GGGGGG', 123, null]) {
        const input = { ...base, palette: { ...withoutHigh, accentHigh } };
        expect(validateSongDirection(input, TEXTS)).toBeNull();
      }
    });
  });

  describe('the optional lamp colour (palette.light)', () => {
    const base = direction([line(), line(), line()]);
    const withoutLight = { ...DEFAULT_PALETTE };

    test('passes and is kept when it is a well-formed colour', () => {
      const input = { ...base, palette: { ...withoutLight, light: '#F0E6D2' } };
      expect(validateSongDirection(input, TEXTS)?.palette).toEqual({ ...withoutLight, light: '#F0E6D2' });
    });

    test('passes when it is left out, and the result has no light', () => {
      const palette = validateSongDirection({ ...base, palette: withoutLight }, TEXTS)?.palette;
      expect(palette).toEqual(withoutLight);
      expect(palette).not.toHaveProperty('light');
    });

    test('is kept without accentHigh too', () => {
      const noHigh = { background: withoutLight.background, ink: withoutLight.ink, accent: withoutLight.accent };
      const input = { ...base, palette: { ...noHigh, light: '#C9D6F2' } };
      const palette = validateSongDirection(input, TEXTS)?.palette;
      expect(palette).toEqual({ ...noHigh, light: '#C9D6F2' });
      expect(palette).not.toHaveProperty('accentHigh');
    });

    test('fails when it is a broken colour or not a string', () => {
      for (const light of ['white', '#FFF', '#GGGGGG', 0, null]) {
        const input = { ...base, palette: { ...withoutLight, light } };
        expect(validateSongDirection(input, TEXTS)).toBeNull();
      }
    });
  });

  test('rejects bad colors, unknown enums and non-objects', () => {
    const base = direction([line(), line(), line()]);
    expect(
      validateSongDirection({ ...base, palette: { ...DEFAULT_PALETTE, ink: 'red' } }, TEXTS),
    ).toBeNull();
    expect(validateSongDirection({ ...base, texture: 'glitter' }, TEXTS)).toBeNull();
    expect(validateSongDirection(null, TEXTS)).toBeNull();
    expect(validateSongDirection('x', TEXTS)).toBeNull();
  });

  test('accepts the build 15c hold furin and the ornaments colophon and seigaiha (design spec §9.2)', () => {
    const input = direction([
      line({ hold: 'furin' }),
      line({ ornament: 'colophon', placement: 'top-left' }),
      line({ ornament: 'seigaiha' }),
    ]);
    expect(validateSongDirection(input, TEXTS)).toEqual(input);
  });

  test('repeatMode is optional; when given it must be promote or replay (§9.3 rule 3)', () => {
    const lines = [line(), line(), line()];
    expect('repeatMode' in validateSongDirection(direction(lines), TEXTS)!).toBe(false);
    for (const repeatMode of ['promote', 'replay'] as const) {
      expect(validateSongDirection({ ...direction(lines), repeatMode }, TEXTS)?.repeatMode).toBe(repeatMode);
    }
    expect(validateSongDirection({ ...direction(lines), repeatMode: 'again' }, TEXTS)).toBeNull();
    expect(validateSongDirection({ ...direction(lines), repeatMode: 1 }, TEXTS)).toBeNull();
  });

  test('camera is optional; when given it must be none or beat-breath', () => {
    const input = direction([line({ camera: 'beat-breath' }), line({ camera: 'none' }), line()]);
    const clean = validateSongDirection(input, TEXTS);
    expect(clean).toEqual(input);
    expect('camera' in clean!.lines[2]!).toBe(false);
    expect(validateSongDirection(direction([line({ camera: 'shake' as never }), line(), line()]), TEXTS)).toBeNull();
    expect(validateSongDirection(direction([line({ camera: 1 as never }), line(), line()]), TEXTS)).toBeNull();
  });

  describe('ruby (design spec §9.2 item 8; the type and its validation only)', () => {
    // TEXTS[0] is ten glyphs: 夜(0) の(1) 底(2) で(3) 灯(4) り(5) を(6) 数(7) え(8) る(9).
    const rubyOf = (ruby: unknown) =>
      validateSongDirection(direction([line({ ruby: ruby as never }), line(), line()]), TEXTS)!.lines[0]!;

    test('keeps a ruby whose range is inside the line and whose reading is kana', () => {
      const ruby = [
        { start: 0, end: 1, reading: 'よる' },
        { start: 2, end: 3, reading: 'ソコ' },
        { start: 4, end: 6, reading: 'あかり' },
      ];
      expect(rubyOf(ruby).ruby).toEqual(ruby);
      // The long-vowel mark is kana too; the last glyph can be covered.
      expect(rubyOf([{ start: 9, end: 10, reading: 'るー' }]).ruby).toEqual([{ start: 9, end: 10, reading: 'るー' }]);
    });

    test('drops a ruby that falls outside the line, and keeps the direction', () => {
      const good = { start: 0, end: 1, reading: 'よる' };
      for (const bad of [
        { start: -1, end: 1, reading: 'よる' },
        { start: 9, end: 11, reading: 'る' },
        { start: 3, end: 3, reading: 'で' },
        { start: 5, end: 4, reading: 'り' },
        { start: 0.5, end: 2, reading: 'よる' },
        { start: '0', end: 1, reading: 'よる' },
        { start: 2, end: 3 },
        null,
        'よる',
      ]) {
        expect(rubyOf([bad, good]).ruby).toEqual([good]);
      }
    });

    test('drops a reading that is not kana only', () => {
      for (const reading of ['夜', 'yoru', 'よ る', 'よる。', '', 'よる1', 7]) {
        expect('ruby' in rubyOf([{ start: 0, end: 1, reading }])).toBe(false);
      }
    });

    test('drops a ruby that overlaps one before it, and returns the rest in reading order', () => {
      const first = { start: 4, end: 6, reading: 'あかり' };
      const overlapping = { start: 5, end: 8, reading: 'りをかぞ' };
      const earlier = { start: 0, end: 1, reading: 'よる' };
      const touching = { start: 6, end: 7, reading: 'を' };
      expect(rubyOf([first, overlapping, earlier, touching]).ruby).toEqual([earlier, first, touching]);
    });

    test('a line left with no ruby carries no field; a ruby that is not a list is none', () => {
      expect('ruby' in rubyOf([])).toBe(false);
      expect('ruby' in rubyOf({ start: 0, end: 1, reading: 'よる' })).toBe(false);
      expect('ruby' in rubyOf('よる')).toBe(false);
      const plain = validateSongDirection(direction([line(), line(), line()]), TEXTS)!;
      expect('ruby' in plain.lines[0]!).toBe(false);
    });

    test('the range is counted on the trimmed text, like the emphasis', () => {
      const clean = validateSongDirection(
        direction([line({ emphasis: [], ruby: [{ start: 1, end: 2, reading: 'れ' }] }), line(), line()]),
        ['  走れ  ', TEXTS[1]!, TEXTS[2]!],
      )!;
      expect(clean.lines[0]!.ruby).toEqual([{ start: 1, end: 2, reading: 'れ' }]);
      const outside = validateSongDirection(
        direction([line({ emphasis: [], ruby: [{ start: 2, end: 3, reading: 'れ' }] }), line(), line()]),
        ['  走れ  ', TEXTS[1]!, TEXTS[2]!],
      )!;
      expect('ruby' in outside.lines[0]!).toBe(false);
    });
  });
});

test('preserves the three layout values and rejects unknown values', () => {
  const input = direction([line({ layout: 'plain' }), line({ layout: 'key-split' }), line({ layout: 'half-vertical' })]);
  expect(validateSongDirection(input, TEXTS)).toEqual(input);
  for (const layout of ['split', '', null, 1]) {
    const invalid = { ...input, lines: [{ ...input.lines[0], layout }, ...input.lines.slice(1)] };
    expect(validateSongDirection(invalid, TEXTS)).toBeNull();
  }
});
