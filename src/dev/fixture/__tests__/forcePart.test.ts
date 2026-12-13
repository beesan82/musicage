import { directSongByRules } from '../../../direction/ruleBasedDirector';
import { validateSongDirection } from '../../../direction/validateDirection';
import { parseLrc } from '../../../recognition/lrc';
import { FIXTURE_DIRECTION, FIXTURE_LRC } from '../fixtureSong';
import { FORCEABLE_PARTS, forcedPartLabel, forcePart, nextForcedPart } from '../forcePart';
import type { ForcedPart } from '../forcePart';
import { SONG_BUNDLE, bundleSeed } from '../songBundle';

const TEXTS = parseLrc(FIXTURE_LRC).map((l) => l.text);
const SHOWN = TEXTS.flatMap((t, i) => (t.trim() === '' ? [] : [i]));
const BLANK = TEXTS.flatMap((t, i) => (t.trim() === '' ? [i] : []));

const slotOf = (line: (typeof FIXTURE_DIRECTION.lines)[number], forced: ForcedPart): string | undefined => {
  switch (forced.slot) {
    case 'entrance':
      return line.entrance;
    case 'hold':
      return line.hold;
    case 'exit':
      return line.exit;
    case 'ornament':
      return line.ornament;
    case 'camera':
      return line.camera;
  }
};

describe('forcing a line part onto the fixture (development only)', () => {
  test('lists every part of every slot once, quiet defaults (`auto`, `none`) aside', () => {
    const keys = FORCEABLE_PARTS.map((p) => `${p.slot}:${p.part}`);
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys.filter((k) => k.startsWith('entrance:'))).toHaveLength(15);
    expect(keys).toEqual(expect.arrayContaining(['entrance:unroll', 'entrance:under-lift', 'entrance:kanji-first']));
    expect(keys.filter((k) => k.startsWith('hold:'))).toHaveLength(7);
    expect(keys.filter((k) => k.startsWith('exit:'))).toEqual(['exit:proof-delete', 'exit:condense', 'exit:under-sink', 'exit:key-last', 'exit:to-dot']);
    expect(keys.filter((k) => k.startsWith('ornament:'))).toHaveLength(8);
    expect(keys).toEqual(expect.arrayContaining(['hold:notan', 'ornament:bouten']));
    expect(keys.filter((k) => k.startsWith('camera:'))).toEqual(['camera:beat-breath']);
    expect(keys).not.toContain('exit:auto');
    expect(keys).not.toContain('ornament:none');
  });

  test('null gives the direction back as it is', () => {
    expect(forcePart(FIXTURE_DIRECTION, TEXTS, null)).toBe(FIXTURE_DIRECTION);
  });

  test('every part lands on the shown lines, blank lines untouched, and the result passes the validator', () => {
    for (const forced of FORCEABLE_PARTS) {
      const d = forcePart(FIXTURE_DIRECTION, TEXTS, forced);
      expect(validateSongDirection(d, TEXTS)).not.toBeNull();
      for (const i of BLANK) expect(d.lines[i]).toBe(FIXTURE_DIRECTION.lines[i]);
      const landed = SHOWN.filter((i) => slotOf(d.lines[i]!, forced) === forced.part);
      const strong = (forced.slot === 'entrance' && forced.part === 'scatter') || (forced.slot === 'hold' && forced.part === 'shake');
      if (strong) {
        // Every other shown line, never two in a row.
        expect(landed.length).toBe(Math.ceil(SHOWN.length / 2));
      } else {
        expect(landed).toEqual(SHOWN);
      }
      // Palette, texture and the other slots of the song stay.
      expect(d.palette).toBe(FIXTURE_DIRECTION.palette);
      expect(d.texture).toBe(FIXTURE_DIRECTION.texture);
      // The fixture itself is not changed.
      expect(FIXTURE_DIRECTION.lines[0]!.entrance).toBe('kakejiku');
    }
  });

  test('a forced colophon sits its line in a corner', () => {
    const d = forcePart(FIXTURE_DIRECTION, TEXTS, { slot: 'ornament', part: 'colophon' });
    for (const i of SHOWN) {
      expect(['top-left', 'top-right', 'bottom-left', 'bottom-right']).toContain(d.lines[i]!.placement);
    }
  });

  test('the pill steps none → each part → none, and names the part', () => {
    let forced: ForcedPart | null = null;
    const seen: string[] = [];
    for (let step = 0; step <= FORCEABLE_PARTS.length; step++) {
      seen.push(forcedPartLabel(forced));
      forced = nextForcedPart(forced);
    }
    expect(forced).toBeNull();
    expect(seen[0]).toBe('PART —');
    expect(seen[1]).toBe('PART E cut');
    expect(seen).toContain('PART H furin');
    expect(seen).toContain('PART X condense');
    expect(seen).toContain('PART O seigaiha');
    expect(seen[seen.length - 1]).toBe('PART C beat-breath');
  });

  test('the rules never go through it: the bundle songs get the same directions whatever is forced', () => {
    const song = SONG_BUNDLE[0]!;
    const before = directSongByRules(song.lines, bundleSeed(song));
    for (const forced of FORCEABLE_PARTS) forcePart(FIXTURE_DIRECTION, TEXTS, forced);
    expect(directSongByRules(song.lines, bundleSeed(song))).toEqual(before);
  });
});
