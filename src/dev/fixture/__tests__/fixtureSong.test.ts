import { parseLrc } from '../../../recognition/lrc';
import { PALETTE_FAMILIES, paletteFamilyFor } from '../../../direction/palettes';
import { validateSongDirection } from '../../../direction/validateDirection';
import { FIXTURE_DIRECTION, FIXTURE_LRC, FIXTURE_TRACK } from '../fixtureSong';

const lines = parseLrc(FIXTURE_LRC);

test('fixture LRC parses to 20 lines spanning about 70 seconds', () => {
  expect(lines).toHaveLength(20);
  const last = lines[lines.length - 1]!;
  expect(last.startMs).toBeGreaterThanOrEqual(65_000);
  expect(last.startMs).toBeLessThanOrEqual(80_000);
});

test('fixture LRC has a shout, an English line, two empty lines and a repeated line', () => {
  const texts = lines.map((l) => l.text);
  expect(texts.filter((t) => t === '')).toHaveLength(2);
  expect(texts.some((t) => t !== '' && [...t].length <= 4)).toBe(true);
  expect(texts.some((t) => /^[A-Za-z ]+$/.test(t))).toBe(true);
  const nonEmpty = texts.filter((t) => t !== '');
  expect(new Set(nonEmpty).size).toBeLessThan(nonEmpty.length);
});

test('fixture direction validates against the fixture lines', () => {
  expect(
    validateSongDirection(
      FIXTURE_DIRECTION,
      lines.map((l) => l.text),
    ),
  ).not.toBeNull();
});

test('fixture direction uses every entrance and every hold at least once', () => {
  const dirs = FIXTURE_DIRECTION.lines;
  expect(new Set(dirs.map((d) => d.entrance))).toEqual(
    new Set(['cut', 'drop', 'rise', 'scatter', 'trace', 'fade', 'kakejiku', 'track-in', 'track-out']),
  );
  // Build 15c: the two named exits are tried too (the rest leave by their entrance).
  expect(new Set(dirs.map((d) => d.exit ?? 'auto'))).toEqual(new Set(['auto', 'proof-delete', 'condense']));
  expect(new Set(dirs.map((d) => d.hold))).toEqual(
    new Set(['still', 'pulse', 'drift', 'shake', 'breathe', 'furin']),
  );
});

test('fixture direction tries the second half of the build 15c parts, and no ruby', () => {
  const dirs = FIXTURE_DIRECTION.lines;
  const texts = lines.map((l) => l.text);
  // furin: a vertical line of ten glyphs at most.
  const furin = dirs.flatMap((d, i) => (d.hold === 'furin' ? [i] : []));
  expect(furin.length).toBeGreaterThan(0);
  for (const i of furin) {
    expect(dirs[i]!.orientation).toBe('vertical');
    expect([...texts[i]!].length).toBeLessThanOrEqual(10);
  }
  // colophon: opposite a line set in a corner.
  const colophon = dirs.filter((d) => d.ornament === 'colophon');
  expect(colophon.length).toBeGreaterThan(0);
  for (const d of colophon) expect(d.placement).toMatch(/^(top|bottom)-(left|right)$/);
  // seigaiha: with a mincho or brush line.
  const seigaiha = dirs.filter((d) => d.ornament === 'seigaiha');
  expect(seigaiha.length).toBeGreaterThan(0);
  for (const d of seigaiha) expect(['mincho', 'mincho-old', 'brush']).toContain(d.font);
  // beat-breath: worn by a whole section (the lines after the last empty one), by no other line.
  const lastEmpty = texts.lastIndexOf('');
  dirs.forEach((d, i) => {
    expect(d.camera ?? 'none').toBe(i > lastEmpty ? 'beat-breath' : 'none');
  });
  // Nothing draws a ruby until phase 3 brings real readings.
  for (const d of dirs) expect(d.ruby).toBeUndefined();
});

test('fixture direction has two fonts, three xl lines and mixed orientation', () => {
  const dirs = FIXTURE_DIRECTION.lines;
  expect(new Set(dirs.map((d) => d.font)).size).toBe(2);
  expect(dirs.filter((d) => d.size === 'xl')).toHaveLength(3);
  expect(new Set(dirs.map((d) => d.orientation)).size).toBe(2);
});

test('fixture direction wears the kohaku family, the one its own lyrics point to', () => {
  const kohaku = PALETTE_FAMILIES.find((f) => f.key === 'kohaku')!;
  expect(FIXTURE_DIRECTION.palette).toEqual(kohaku.palette);
  expect(FIXTURE_DIRECTION.texture).toBe(kohaku.texture);
  expect(paletteFamilyFor(lines.map((l) => l.text), 'fixture').key).toBe('kohaku');
});

test('fixture track is the placeholder title', () => {
  expect(FIXTURE_TRACK).toEqual({ title: '仮題', artist: 'MUSICAGE' });
});
