import { kimeLines } from '../kime';
import { lineTraitsOf } from '../lineTraits';
import { PALETTE_FAMILIES, paletteFamilyFor } from '../palettes';
import {
  COLOPHON_PER_SECTION,
  directSongByRules,
  FURIN_MAX_GLYPHS,
  isStrongEntrance,
  repeatModeFor,
  SECTION_PALETTE,
  SONG_ENTRANCES_MAX,
  TRACK_MAX_GLYPHS,
} from '../ruleBasedDirector';
import { validateSongDirection } from '../validateDirection';
import { DEFAULT_IDLE_GLYPHS, DEFAULT_PALETTE } from '../types';

const LINES = [
  '夜の底で灯りを数える',
  '走れ！',
  '',
  'tokyo midnight line',
  'ああ',
  '窓辺に残る淡い光',
  '君の名前を呼んだ',
  'もう少しだけ歩こう',
  '風が街を通り過ぎる',
  '駆けろ！',
  '静かな朝を待っている',
  'ララ',
  '遠い海の向こうまで',
  'ララ',
  '雨上がりの空に虹が架かる日まで私は歌い続けていたいと願いながら今日も街の灯りの下を歩いていく',
  '光',
  'ララ',
  '眠れぬ夜の終わりに',
  'さよなら',
  'また会う日まで',
];

describe('directSongByRules', () => {
  test('is deterministic for the same seed', () => {
    expect(directSongByRules(LINES, 'a')).toEqual(directSongByRules(LINES, 'a'));
  });

  test('uses at most two fonts and at most three xl lines', () => {
    const d = directSongByRules(LINES, 'a');
    expect(d.lines).toHaveLength(LINES.length);
    expect(new Set(d.lines.map((l) => l.font)).size).toBeLessThanOrEqual(2);
    // Five short lines compete for xl; only the first three get it.
    expect(d.lines.filter((l) => l.size === 'xl')).toHaveLength(3);
  });

  test('kanji-heavy line gets mincho and short exclamation gets gothic-heavy xl', () => {
    const d = directSongByRules(LINES, 'a');
    expect(d.lines[0]?.font).toBe('mincho');
    expect(d.lines[1]?.font).toBe('gothic-heavy');
    // In LINES the xl budget may go to the chorus instead (under `replay`,
    // §9.3 rule 3); in a song with nothing repeated the short cry takes it.
    const plain = directSongByRules(['夜の底で灯りを数える', '走れ！'], 'a');
    expect(plain.lines[1]?.size).toBe('xl');
  });

  test('empty line gets size xs, entrance fade, hold still', () => {
    const l = directSongByRules(LINES, 'a').lines[2];
    expect(l?.size).toBe('xs');
    expect(l?.entrance).toBe('fade');
    expect(l?.hold).toBe('still');
    expect(l?.emphasis).toEqual([]);
  });

  test('latin lines are horizontal, kanji lines vertical, long lines horizontal', () => {
    const d = directSongByRules(LINES, 'a');
    expect(d.lines[3]?.orientation).toBe('horizontal');
    expect(d.lines[0]?.orientation).toBe('vertical');
    expect(d.lines[14]?.orientation).toBe('horizontal');
    expect(d.lines[14]?.size).toBe('xs');
  });

  test('repeated lines are accented; emphasis is the first kanji', () => {
    const d = directSongByRules(LINES, 'a');
    expect(d.lines[11]?.accent).toBe(true);
    expect(d.lines[0]?.accent).toBe(false);
    expect(d.lines[0]?.emphasis).toEqual([0]);
    expect(d.lines[5]?.emphasis).toEqual([0]);
    expect(d.lines[7]?.emphasis).toEqual([2]);
    expect(d.lines[4]?.emphasis).toEqual([]);
  });

  test('a line sung twice is chorus-like: accented and set heavy; a line sung once is not', () => {
    const texts = ['夜の底で灯りを数える', '帰ろう', '風が街を通り過ぎる', '帰ろう'];
    const d = directSongByRules(texts, 'a');
    expect(d.lines[1]?.accent).toBe(true);
    expect(d.lines[3]?.accent).toBe(true);
    expect(d.lines[1]?.font).toBe('gothic-heavy');
    expect(d.lines[0]?.accent).toBe(false);
    expect(d.lines[2]?.accent).toBe(false);
    expect(validateSongDirection(d, texts)).not.toBeNull();
  });

  test('never repeats scatter entrance or shake hold back to back', () => {
    for (const seed of ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']) {
      const { lines } = directSongByRules(LINES, seed);
      for (let i = 1; i < lines.length; i++) {
        expect(lines[i]?.entrance === 'scatter' && lines[i - 1]?.entrance === 'scatter').toBe(false);
        expect(lines[i]?.hold === 'shake' && lines[i - 1]?.hold === 'shake').toBe(false);
      }
    }
  });

  test('varies with the seed', () => {
    expect(directSongByRules(LINES, 'a')).not.toEqual(directSongByRules(LINES, 'zzz'));
  });

  test('fills song-level defaults', () => {
    const d = directSongByRules(LINES, 'a');
    expect(d.tempoFeel).toBe('sway');
    expect(d.idleGlyphs).toBe(DEFAULT_IDLE_GLYPHS);
  });

  test('takes palette and texture from the colour family the lyrics point to', () => {
    // LINES has 夜 (twice), 窓, 静, 眠 for ai against 光 (twice), 朝 for kohaku.
    const d = directSongByRules(LINES, 'a');
    const ai = PALETTE_FAMILIES.find((f) => f.key === 'ai')!;
    expect(d.palette).toEqual(ai.palette);
    expect(d.texture).toBe('void');
    expect(d.palette).not.toBe(ai.palette);
  });

  test('sea lyrics get umi; the palette follows paletteFamilyFor for any lines', () => {
    const sea = ['遠い海の向こう', '波を数えて', 'さよなら'];
    const d = directSongByRules(sea, 'x');
    const umi = PALETTE_FAMILIES.find((f) => f.key === 'umi')!;
    expect(d.palette).toEqual(umi.palette);
    expect(d.texture).toBe(umi.texture);

    const plain = ['ラララ', 'さよなら'];
    for (const seed of ['a', 'b', 'c', 'd']) {
      const family = paletteFamilyFor(plain, seed);
      const rules = directSongByRules(plain, seed);
      expect(rules.palette).toEqual(family.palette);
      expect(rules.texture).toBe(family.texture);
    }
  });

  test('the palette is no longer fixed to DEFAULT_PALETTE', () => {
    expect(directSongByRules(LINES, 'a').palette).not.toEqual(DEFAULT_PALETTE);
  });

  test('palette choice leaves the line directions untouched', () => {
    // Same lines, same seed: only song-level colour comes from the family.
    const sea = ['遠い海の向こう', '波を数えて'];
    const night = ['遠い夜の向こう', '月を数えて'];
    const a = directSongByRules(sea, 's').lines.map(({ font, size, orientation, entrance, hold }) => ({
      font,
      size,
      orientation,
      entrance,
      hold,
    }));
    const b = directSongByRules(night, 's').lines.map(({ font, size, orientation, entrance, hold }) => ({
      font,
      size,
      orientation,
      entrance,
      hold,
    }));
    expect(a).toEqual(b);
  });

  test('passes its own validator', () => {
    for (const seed of ['a', 'b', 'c']) {
      expect(validateSongDirection(directSongByRules(LINES, seed), LINES)).not.toBeNull();
    }
  });
});

describe('the ways lines come on (design spec §4, 2026-11-11 evening)', () => {
  // A fictional song: two verses and a chorus that comes back.
  const SONG = [
    '古い駅の時計が止まる',
    'ほどけた靴ひもを結ぶ',
    '夜明け前の青い窓',
    'まだ誰も知らない',
    '',
    '灯をともせ',
    'ふたりの影が揺れる',
    '灯をともせ',
    '',
    '線路沿いに咲く花の名を',
    '数えきれずに笑った',
    '風だけが追いかける',
    'ポケットの中の切符',
    '',
    '灯をともせ',
    'ふたりの影が揺れる',
    '灯をともせ',
    'さあ！',
    '灯をともせ',
  ];
  const SEEDS = ['架空の人/架空の歌', 'a', 'b', 'c', 'd', 'e', 'f', 'g'];
  const SIZES = ['xs', 's', 'm', 'l', 'xl'];
  const rank = (size: string) => SIZES.indexOf(size);
  /**
   * The shown (non-empty) lines with their texts and indices; `replay`: a
   * line coming back under the song's `replay` mode; `kime`: a kime line
   * under the song's mode; `traits`: what the rules read off it.
   */
  const shownOf = (texts: string[], seed: string) => {
    const { lines, repeatMode } = directSongByRules(texts, seed);
    const traits = lineTraitsOf(texts, repeatMode);
    return lines.flatMap((line, i) => {
      const t = traits[i];
      if (!t) return [];
      return [{ ...line, i, text: t.text, traits: t, kime: t.kime, replay: repeatMode === 'replay' && t.returning }];
    });
  };
  const counts = (texts: string[]) => {
    const map = new Map<string, number>();
    for (const t of texts) if (t.trim()) map.set(t.trim(), (map.get(t.trim()) ?? 0) + 1);
    return map;
  };

  test('is deterministic: the same song and lyrics always get the same directions', () => {
    for (const seed of SEEDS) {
      expect(directSongByRules([...SONG], seed)).toEqual(directSongByRules(SONG, seed));
    }
    // Only the lines and the seed go in: nothing from the room (no volume, no beat).
    expect(directSongByRules.length).toBe(2);
  });

  test('no entrance comes three lines running, nor twice within any three shown lines (a replay aside)', () => {
    for (const seed of SEEDS) {
      const shown = shownOf(SONG, seed);
      // Under `replay` a line coming back is its first appearance exactly,
      // outside the no-repeat rules (§9.3 rule 3); every other line keeps them.
      for (let k = 1; k < shown.length; k++) {
        if (shown[k]!.replay) continue;
        const before = shown.slice(Math.max(0, k - 2), k).map((l) => l.entrance);
        expect(before).not.toContain(shown[k]!.entrance);
      }
      if (directSongByRules(SONG, seed).repeatMode === 'promote') {
        // So no entrance takes more than a third of the song (rounded up).
        const tally = new Map<string, number>();
        for (const line of shown) tally.set(line.entrance, (tally.get(line.entrance) ?? 0) + 1);
        for (const n of tally.values()) expect(n).toBeLessThanOrEqual(Math.ceil(shown.length / 3));
      }
    }
  });

  test('the new entrances come from the lines themselves: kanji print, trace or fade; cries drop, cut or slide; Latin slides, cuts or rises', () => {
    const cases: [string[], string[]][] = [
      [['夜明けの駅舎', '古時計の針', '雪解けの川面'], ['print', 'trace', 'fade']],
      [['走れ！', '跳べ！', '叫べ！'], ['drop', 'cut', 'slide']],
      [['neon rain', 'paper moon', 'city lights'], ['slide', 'cut', 'rise']],
    ];
    for (const [texts, expected] of cases) {
      for (const seed of SEEDS) {
        const entrances = directSongByRules(texts, seed).lines.map((l) => l.entrance);
        expect([...entrances].sort()).toEqual([...expected].sort());
      }
    }
  });

  test('a long line never scatters or gathers', () => {
    // Lines 0 and 3 are longer than 20 characters.
    const long = [
      '雨上がりの空に虹が架かる日までずっと歌い続けたいと願う',
      'ほどけた靴ひも',
      'まだ誰も知らない',
      '帰り道の向こうに続く長い長い坂道をのぼっていく',
    ];
    for (const seed of SEEDS) {
      const lines = directSongByRules(long, seed).lines;
      for (const i of [0, 3]) expect(['scatter', 'gather']).not.toContain(lines[i]!.entrance);
    }
  });

  // Rewritten for 15d-1 (§9.3 rule 1): the hold no longer changes from line
  // to line; a section settles on one, and it changes where the section does.
  test('an ordinary line takes its section’s one hold, changed from the section before; placements still change line to line', () => {
    for (const seed of SEEDS) {
      const shown = shownOf(SONG, seed);
      const holds = new Map<number, Set<string>>();
      for (const line of shown) {
        // `under-grow` replaces the section's hold on single lines (rule 4).
        if (line.kime || line.replay || line.hold === 'under-grow') continue;
        const s = line.traits.section;
        holds.set(s, (holds.get(s) ?? new Set()).add(line.hold));
      }
      for (const [s, set] of holds) {
        expect(set.size).toBe(1);
        const next = holds.get(s + 1);
        if (next) expect([...next][0]).not.toBe([...set][0]);
      }
      for (let k = 1; k < shown.length; k++) {
        if (shown[k]!.kime || shown[k]!.replay) continue;
        expect(shown[k]!.placement).not.toBe(shown[k - 1]!.placement);
      }
      for (const line of shown) expect(line.placement).toBeDefined();
    }
  });

  test('neighbouring ordinary lines contrast in size, and a third standing line lies down', () => {
    const repeated = counts(SONG);
    for (const seed of SEEDS) {
      const shown = shownOf(SONG, seed);
      for (let k = 1; k < shown.length; k++) {
        const line = shown[k]!;
        const ordinary = (repeated.get(line.text) ?? 0) < 2 && line.size !== 'xl' && [...line.text].length <= 20;
        if (ordinary) expect(line.size).not.toBe(shown[k - 1]!.size);
      }
      for (let k = 2; k < shown.length; k++) {
        // A replay keeps its first appearance's orientation.
        if (shown[k]!.replay) continue;
        const three = [shown[k - 2]!, shown[k - 1]!, shown[k]!];
        const flippable = [...shown[k]!.text].length <= 14;
        if (flippable) expect(three.every((l) => l.orientation === 'vertical')).toBe(false);
      }
      // The song is not all one way round.
      expect(new Set(shown.map((l) => l.orientation)).size).toBe(2);
    }
  });

  // Rewritten for 15d-1: promotion is one of the two repeat modes (§9.3 rule
  // 3); a kime line's first appearance may wear a seigaiha, and the kime
  // entrances include kakejiku; the second of kime lines in a row moves
  // quietly (rule 2).
  test('under `promote` a repeated line is promoted when it comes back: larger or as large, its own mark, pulse, the centre, wider emphasis', () => {
    const promoting = [...SEEDS, 'h', 'i', 'j', 'k', 'l', 'm', 'n', 'o'].filter((s) => repeatModeFor(s) === 'promote');
    expect(promoting.length).toBeGreaterThan(0);
    for (const seed of promoting) {
      const { lines } = directSongByRules(SONG, seed);
      const kimeFollows = lineTraitsOf(SONG, 'promote').map((t) => t?.kimeFollows ?? false);
      const firstAt = new Map<string, number>();
      const marks = new Map<string, string>();
      SONG.forEach((text, i) => {
        const t = text.trim();
        if (!t) return;
        const first = firstAt.get(t);
        if (first === undefined) {
          firstAt.set(t, i);
          return;
        }
        const before = lines[first]!;
        const now = lines[i]!;
        expect(before.accent).toBe(true);
        expect(now.accent).toBe(true);
        expect(rank(now.size)).toBeGreaterThanOrEqual(rank(before.size));
        expect(['none', 'rule', 'grid', 'numeral', 'colophon', 'seigaiha']).toContain(before.ornament);
        expect(['frame', 'circle']).toContain(now.ornament);
        // The same text always comes back with the same mark.
        expect(now.ornament).toBe(marks.get(t) ?? now.ornament);
        marks.set(t, now.ornament);
        expect(now.hold).toBe('pulse');
        expect(now.placement).toBe('center');
        expect(now.emphasis.length).toBeGreaterThanOrEqual(before.emphasis.length);
        if (kimeFollows[i]) expect(isStrongEntrance(now.entrance)).toBe(false);
        else expect(['drop', 'gather', 'kakejiku', 'print']).toContain(now.entrance);
      });
      // The chorus opening its second section (line 14) is set larger than
      // its first appearance (line 5): the structural peak takes the xl budget.
      expect(lines[14]!.size).toBe('xl');
      expect(rank(lines[14]!.size)).toBeGreaterThan(rank(lines[5]!.size));
      expect(lines.filter((l) => l.size === 'xl').length).toBeLessThanOrEqual(3);
      expect(validateSongDirection(directSongByRules(SONG, seed), SONG)).not.toBeNull();
    }
  });

  test('under `replay` a line coming back is its first appearance exactly, accent and all', () => {
    const replaying = [...SEEDS, 'h', 'i', 'j', 'k', 'l', 'm', 'n', 'o'].filter((s) => repeatModeFor(s) === 'replay');
    expect(replaying.length).toBeGreaterThan(0);
    for (const seed of replaying) {
      const d = directSongByRules(SONG, seed);
      expect(d.repeatMode).toBe('replay');
      const firstAt = new Map<string, number>();
      SONG.forEach((text, i) => {
        const t = text.trim();
        if (!t) return;
        const first = firstAt.get(t);
        if (first === undefined) {
          firstAt.set(t, i);
          return;
        }
        expect(d.lines[i]).toEqual(d.lines[first]);
        expect(d.lines[i]!.accent).toBe(true);
        // A copy, not the same object.
        expect(d.lines[i]).not.toBe(d.lines[first]);
      });
      // Every appearance of an xl line is xl, and the budget still holds.
      expect(d.lines.filter((l) => l.size === 'xl').length).toBeLessThanOrEqual(3);
      expect(validateSongDirection(d, SONG)).not.toBeNull();
    }
  });
});

describe('the section rules of build 15d-1 (design spec §9.3 rules 1–5)', () => {
  // Fictional songs only.
  const SONG = [
    '古い駅の時計が止まる',
    'ほどけた靴ひもを結ぶ',
    '夜明け前の青い窓',
    'まだ誰も知らない',
    '',
    '灯をともせ',
    'ふたりの影が揺れる',
    '灯をともせ',
    '',
    '線路沿いに咲く花の名を',
    '数えきれずに笑った',
    '風だけが追いかける',
    'ポケットの中の切符',
    '静かな雪の降る町で',
    '遠くの汽笛を聞いた',
    '',
    '灯をともせ',
    'ふたりの影が揺れる',
    '灯をともせ',
    '跳べ！',
    '走れ！',
    '',
    '紙の月が沈む',
    '銀の河を渡る舟',
  ];
  /** No blank line anywhere: the rules cut it every eight shown lines. */
  const RUN_ON = [
    '白い壁に影を描く',
    '窓の外は雨',
    '時計の針が回る',
    'まだ眠れない夜',
    '遠い国の歌',
    '古い手紙を開く',
    'インクが滲む',
    '灯りを消して',
    '星の地図を広げる',
    '北の空へ',
    '小さな舟を出す',
    '波の音を聞く',
  ];
  const SEEDS = ['架空の人/架空の歌', 'a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k'];

  const each = (texts: string[], check: (d: ReturnType<typeof directSongByRules>, seed: string) => void) => {
    for (const seed of SEEDS) check(directSongByRules(texts, seed), seed);
  };
  /** The lines the section palette rules govern: not a kime line, not a replay. */
  const ordinaryOf = (texts: string[], d: ReturnType<typeof directSongByRules>) => {
    const traits = lineTraitsOf(texts, d.repeatMode);
    return d.lines.flatMap((line, i) => {
      const t = traits[i];
      if (!t || t.kime || (d.repeatMode === 'replay' && t.returning)) return [];
      return [{ line, t }];
    });
  };

  test('each song takes a repeat mode from its seed; both modes occur', () => {
    const modes = new Set(SEEDS.concat(['l', 'm', 'n', 'o', 'p', 'q', 'r']).map(repeatModeFor));
    expect(modes).toEqual(new Set(['promote', 'replay']));
    each(SONG, (d, seed) => expect(d.repeatMode).toBe(repeatModeFor(seed)));
  });

  test('rule 2: the strong motions belong to kime lines; nothing scatters; the second of kime lines in a row moves quietly', () => {
    for (const texts of [SONG, RUN_ON]) {
      each(texts, (d) => {
        const kime = kimeLines(texts, d.repeatMode);
        const traits = lineTraitsOf(texts, d.repeatMode);
        d.lines.forEach((line, i) => {
          const t = traits[i];
          expect(line.entrance).not.toBe('scatter');
          if (!t) return;
          const replay = d.repeatMode === 'replay' && t.returning;
          if (replay) return;
          if (!kime[i] || t.kimeFollows) {
            expect(isStrongEntrance(line.entrance)).toBe(false);
            expect(line.hold).not.toBe('shake');
          }
          if (kime[i]) expect(line.placement).toBe('center');
        });
      });
    }
  });

  test('rule 1: a section’s ordinary lines draw on at most 3 entrances, 2 exits, 1 hold, 2 ornaments, 3 placements; the song on at most 6 entrances', () => {
    for (const texts of [SONG, RUN_ON]) {
      each(texts, (d) => {
        const bySection = new Map<number, { line: (typeof d.lines)[number] }[]>();
        for (const o of ordinaryOf(texts, d)) bySection.set(o.t.section, [...(bySection.get(o.t.section) ?? []), o]);
        for (const members of bySection.values()) {
          const distinct = (pick: (l: (typeof d.lines)[number]) => string | undefined) =>
            new Set(members.map((m) => pick(m.line))).size;
          expect(distinct((l) => l.entrance)).toBeLessThanOrEqual(SECTION_PALETTE.entrance);
          expect(distinct((l) => l.exit ?? 'auto')).toBeLessThanOrEqual(SECTION_PALETTE.exit);
          // One hold a section, besides the lines given `under-grow` (rule 4).
          expect(new Set(members.map((m) => m.line.hold).filter((h) => h !== 'under-grow')).size).toBeLessThanOrEqual(1);
          expect(new Set(members.map((m) => m.line.ornament).filter((o) => o !== 'none')).size).toBeLessThanOrEqual(
            SECTION_PALETTE.ornament,
          );
          expect(distinct((l) => l.placement)).toBeLessThanOrEqual(SECTION_PALETTE.placement);
        }
        const shownEntrances = d.lines.filter((_, i) => texts[i]!.trim() !== '').map((l) => l.entrance);
        expect(new Set(shownEntrances).size).toBeLessThanOrEqual(SONG_ENTRANCES_MAX);
      });
    }
  });

  test('rule 5 and the camera: one camera a section, alike on every line of it; beat-breath only on a run of repeated lines', () => {
    each(SONG, (d) => {
      const traits = lineTraitsOf(SONG, d.repeatMode);
      const cameras = new Map<number, Set<string>>();
      d.lines.forEach((line, i) => {
        const t = traits[i];
        if (!t) {
          expect(line.camera).toBeUndefined();
          return;
        }
        cameras.set(t.section, (cameras.get(t.section) ?? new Set()).add(line.camera ?? 'none'));
        if (line.camera === 'beat-breath') expect(t.repeatSection).toBe(true);
      });
      for (const set of cameras.values()) expect(set.size).toBe(1);
    });
  });

  test('rule 4: the fit gates — furin, track-in/out, kakejiku, colophon, seigaiha', () => {
    for (const texts of [SONG, RUN_ON]) {
      each(texts, (d) => {
        const traits = lineTraitsOf(texts, d.repeatMode);
        const colophons = new Map<number, number>();
        d.lines.forEach((line, i) => {
          const t = traits[i];
          if (!t) return;
          const length = [...t.text].length;
          if (line.hold === 'furin') {
            expect(line.orientation).toBe('vertical');
            expect(length).toBeLessThanOrEqual(FURIN_MAX_GLYPHS);
            expect(t.kime).toBe(false);
          }
          if (line.entrance === 'track-in' || line.entrance === 'track-out') {
            expect(length).toBeLessThanOrEqual(TRACK_MAX_GLYPHS);
          }
          if (line.entrance === 'kakejiku') {
            expect(line.orientation === 'vertical' || length > 20).toBe(true);
          }
          if (line.ornament === 'colophon') {
            expect(['top-left', 'top-right', 'bottom-left', 'bottom-right']).toContain(line.placement);
            if (!(d.repeatMode === 'replay' && t.returning)) {
              colophons.set(t.section, (colophons.get(t.section) ?? 0) + 1);
            }
          }
          // rule 5: one ornament a line (one field), never on a line with rubies.
          expect(line.ruby).toBeUndefined();
        });
        for (const n of colophons.values()) expect(n).toBeLessThanOrEqual(COLOPHON_PER_SECTION);
      });
    }
    // A song set in gothic has no seigaiha (its main face is not mincho-like).
    const gothic = ['ねえ きいて', 'まだ ここに', 'いるよ', '', 'ねえ きいて', 'ほら みて'];
    each(gothic, (d) => {
      for (const line of d.lines) expect(line.ornament).not.toBe('seigaiha');
    });
  });

  test('rule 4, novelty: an ordinary line never wears the ornament or the named exit of the line just before it', () => {
    // × 0.2 for a part of the last two shown lines puts it below `none` and
    // `auto` whatever its own weight (at most 1.5 × 0.2 against at least 0.8 × 0.85).
    for (const texts of [SONG, RUN_ON]) {
      each(texts, (d) => {
        const ordinary = ordinaryOf(texts, d);
        for (let k = 1; k < ordinary.length; k++) {
          const a = ordinary[k - 1]!;
          const b = ordinary[k]!;
          if (b.t.index !== a.t.index + 1) continue;
          if (b.line.ornament !== 'none') expect(b.line.ornament).not.toBe(a.line.ornament);
          if (b.line.exit !== undefined) expect(b.line.exit).not.toBe(a.line.exit);
        }
      });
    }
  });

  test('passes its own validator, and is deterministic, for every seed', () => {
    for (const texts of [SONG, RUN_ON]) {
      each(texts, (d, seed) => {
        expect(validateSongDirection(d, texts)).not.toBeNull();
        expect(directSongByRules([...texts], seed)).toEqual(d);
      });
    }
  });
});

describe('stage-two holds and returning marks', () => {
  test('twelve-glyph lines increase the share of notan across eligible sections', () => {
    const notanCount = (prefix: string) =>
      Array.from({ length: 32 }, (_, i) =>
        directSongByRules(['甲', '乙', '丙', '丁'].map(c => prefix + c), 'ink-' + i),
      ).filter(song => song.lines.every(line => line.hold === 'notan')).length;
    expect(notanCount('紙'.repeat(11))).toBeGreaterThan(notanCount('紙'.repeat(10)));
    expect(notanCount('あ'.repeat(11))).toBe(0);
  });

  test('only promoted returns take the dots selected by their text', () => {
    const text = '月影の下で待つ';
    const lyrics = ['紙霧', text, '墨杭', text, text];
    for (const seed of ['a', 'b', 'c', 'd'].filter(s => repeatModeFor(s) === 'promote')) {
      const { lines } = directSongByRules(lyrics, seed);
      expect(lines[1]!.ornament).not.toBe('bouten');
      expect(lines[3]!.ornament).toBe('bouten');
      expect(lines[4]!.ornament).toBe('bouten');
    }
  });
});
