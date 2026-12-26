import { glyphKind } from '../../typesetting/microType';
import { countBundle, kindsTable } from '../../dev/fixture/partCounts';
import { SONG_BUNDLE, bundleSeed } from '../../dev/fixture/songBundle';
import { kimeLines } from '../kime';
import { halfVerticalIndex, lineTraitsOf } from '../lineTraits';
import { directSongByRules, ENTRANCE_POOL, isStrongEntrance } from '../ruleBasedDirector';
import type { Camera, Entrance, Hold, LineExit, LineLayoutMode, Ornament } from '../types';
import { validateSongDirection } from '../validateDirection';

// The part counts over the song bundle (assets design §4.1 "轍を踏まない仕組み",
// §4.5, 段1): every song of the bundle through the rules, with the seed the
// app gives a recognized song, and the counts checked against three tripwires:
// a part the rules never choose, a part that fills too much of one song, and
// a strong motion off a kime line.
//
// Set PART_COUNTS=1 to print the kinds per song (the table in the progress
// report): `PART_COUNTS=1 npx jest partCounts --watchman=false`.

/** A part may wear at most this share of one song's shown lines. */
const MAX_SHARE = 0.4;

/** Every part shows on at least this many of the bundle's lines (owner, 2026-12-26; §9.3 rule 4)... */
const MIN_LINES = 4;
/** ...and in at least this many of its songs. */
const MIN_SONGS = 2;

/** Parts the rules are meant never to choose, each with its reason. */
const NEVER_CHOSEN: ReadonlyMap<string, string> = new Map([
  ['entrance:scatter', 'strong, but no kime line’s entrance (§9.3 rule 2, KIME_ENTRANCES)'],
]);

/** Parts kept under MIN_LINES on purpose, each with its reason. None today. */
const FEW_LINES_BY_DESIGN: ReadonlyMap<string, string> = new Map<string, string>([]);

/** Parts that may show in a single song of the bundle, each with its reason. */
const ONE_SONG_BY_DESIGN: ReadonlyMap<string, string> = new Map([
  [
    'ornament:bouten',
    'needs a promoted return, an emphasis and a mincho face in a mincho song, and the text alone picks the mark (§9.2)',
  ],
]);

// Records, not lists: a part added to a type and left out here fails the
// type check, so a new part cannot slip past the floor.
const ENTRANCES: Record<Entrance, true> = {
  cut: true,
  drop: true,
  rise: true,
  scatter: true,
  trace: true,
  fade: true,
  print: true,
  gather: true,
  slide: true,
  kakejiku: true,
  'track-in': true,
  'track-out': true,
  unroll: true,
  'under-lift': true,
  'kanji-first': true,
};
const HOLDS: Record<Hold, true> = {
  still: true,
  pulse: true,
  drift: true,
  shake: true,
  breathe: true,
  furin: true,
  notan: true,
  'under-grow': true,
};
const EXITS: Record<Exclude<LineExit, 'auto'>, true> = {
  'proof-delete': true,
  condense: true,
  'under-sink': true,
  'key-last': true,
  'to-dot': true,
};
const ORNAMENTS: Record<Exclude<Ornament, 'none'>, true> = {
  rule: true,
  frame: true,
  grid: true,
  circle: true,
  numeral: true,
  colophon: true,
  seigaiha: true,
  bouten: true,
};
const LAYOUTS: Record<Exclude<LineLayoutMode, 'plain'>, true> = { 'key-split': true, 'half-vertical': true };
const CAMERAS: Record<Exclude<Camera, 'none'>, true> = { 'beat-breath': true };

/** Every part of every slot, `slot:part`, the quiet defaults (`auto`, `none`, `plain`) aside. */
const ALL_PARTS = [
  ...Object.keys(ENTRANCES).map((p) => `entrance:${p}`),
  ...Object.keys(HOLDS).map((p) => `hold:${p}`),
  ...Object.keys(EXITS).map((p) => `exit:${p}`),
  ...Object.keys(ORNAMENTS).map((p) => `ornament:${p}`),
  ...Object.keys(LAYOUTS).map((p) => `layout:${p}`),
  ...Object.keys(CAMERAS).map((p) => `camera:${p}`),
];

const directed = SONG_BUNDLE.map((song) => {
  const d = directSongByRules(song.lines, bundleSeed(song));
  const mode = d.repeatMode ?? 'promote';
  const traits = lineTraitsOf(song.lines, mode);
  const kime = kimeLines(song.lines, mode);
  const shown = d.lines.flatMap((line, i) => {
    const t = traits[i];
    if (!t) return [];
    // A line coming back under `replay` is its first appearance exactly
    // (§9.3 rule 3), not a choice of the rules.
    return [{ line, i, t, kime: kime[i] === true, replay: mode === 'replay' && t.returning }];
  });
  return { song, d, mode, shown };
});

describe('the song bundle (assets design §4.5)', () => {
  test('holds twelve fictional songs of different shapes, each passing the validator', () => {
    expect(SONG_BUNDLE.length).toBeGreaterThanOrEqual(12);
    expect(new Set(SONG_BUNDLE.map((s) => s.key)).size).toBe(SONG_BUNDLE.length);
    expect(new Set(SONG_BUNDLE.map(bundleSeed)).size).toBe(SONG_BUNDLE.length);
    for (const { song, d } of directed) {
      expect(validateSongDirection(d, song.lines)).not.toBeNull();
    }
  });

  test('covers the shapes it stands for', () => {
    const blank = (lines: readonly string[]) => lines.some((l) => l.trim() === '');
    const repeats = (lines: readonly string[]) => {
      const sung = lines.map((l) => l.trim()).filter((l) => l !== '');
      return new Set(sung).size < sung.length;
    };
    const share = (lines: readonly string[], test: (l: string) => boolean) => {
      const sung = lines.map((l) => l.trim()).filter((l) => l !== '');
      return sung.filter(test).length / sung.length;
    };
    const by = (key: string) => SONG_BUNDLE.find((s) => s.key === key)!.lines;

    // Blank lines into four sections or more, and a run of repeated lines that comes back twice.
    const sections = by('sections-chorus').join('\n').split(/\n\s*\n/).length;
    expect(sections).toBeGreaterThanOrEqual(4);
    expect(by('sections-chorus').filter((l) => l === '光を灯せ').length).toBeGreaterThanOrEqual(6);
    // No blank line and nothing repeated.
    expect(blank(by('run-on'))).toBe(false);
    expect(repeats(by('run-on'))).toBe(false);
    // Mostly Latin.
    expect(share(by('latin'), (l) => /[A-Za-z]/.test(l))).toBeGreaterThanOrEqual(0.6);
    // Short kanji lines.
    expect(share(by('kanji-short'), (l) => [...l].length <= 5)).toBe(1);
    // Many cries.
    expect(share(by('exclaims'), (l) => /[！!]$/.test(l))).toBeGreaterThanOrEqual(0.5);
    // Many lines over twenty glyphs.
    expect(share(by('long-lines'), (l) => [...l].length > 20)).toBeGreaterThanOrEqual(0.5);
    // Both repeat modes occur in the bundle.
    expect(new Set(directed.map((s) => s.mode))).toEqual(new Set(['promote', 'replay']));
  });
});

describe('the part counts over the bundle (assets design §4.1, §4.5)', () => {
  test('every part is chosen somewhere in the bundle (scatter aside, by design)', () => {
    const chosen = new Set<string>();
    for (const { shown } of directed) {
      for (const { line } of shown) {
        chosen.add(`entrance:${line.entrance}`);
        if (line.layout !== undefined) chosen.add(`layout:${line.layout}`);
        chosen.add(`hold:${line.hold}`);
        if (line.exit !== undefined) chosen.add(`exit:${line.exit}`);
        chosen.add(`ornament:${line.ornament}`);
        if (line.camera !== undefined) chosen.add(`camera:${line.camera}`);
      }
    }
    const missing = ALL_PARTS.filter((p) => !chosen.has(p) && !NEVER_CHOSEN.has(p));
    expect(missing).toEqual([]);
    for (const p of NEVER_CHOSEN.keys()) expect(chosen.has(p)).toBe(false);
  });

  // The floor (owner, 2026-12-26). When a new part fails here, widen its
  // conditions; only a part meant to be rare goes into the lists above.
  test('every part shows on at least 4 lines of the bundle, in at least 2 songs', () => {
    const lineCount = new Map<string, number>();
    const songCount = new Map<string, number>();
    for (const { shown } of directed) {
      const inSong = new Set<string>();
      for (const { line } of shown) {
        const parts = [
          `entrance:${line.entrance}`,
          `hold:${line.hold}`,
          `exit:${line.exit ?? 'auto'}`,
          `ornament:${line.ornament}`,
          `layout:${line.layout ?? 'plain'}`,
          `camera:${line.camera ?? 'none'}`,
        ];
        for (const p of parts) {
          lineCount.set(p, (lineCount.get(p) ?? 0) + 1);
          inSong.add(p);
        }
      }
      for (const p of inSong) songCount.set(p, (songCount.get(p) ?? 0) + 1);
    }
    const describePart = (p: string) => `${p}: ${lineCount.get(p) ?? 0} lines, ${songCount.get(p) ?? 0} songs`;
    const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env;
    if (env?.PART_COUNTS === '1') console.log(ALL_PARTS.map(describePart).join('\n'));

    const checked = ALL_PARTS.filter((p) => !NEVER_CHOSEN.has(p));
    const fewLines = checked.filter((p) => !FEW_LINES_BY_DESIGN.has(p) && (lineCount.get(p) ?? 0) < MIN_LINES);
    expect(fewLines.map(describePart)).toEqual([]);
    const fewSongs = checked.filter(
      (p) => !FEW_LINES_BY_DESIGN.has(p) && !ONE_SONG_BY_DESIGN.has(p) && (songCount.get(p) ?? 0) < MIN_SONGS,
    );
    expect(fewSongs.map(describePart)).toEqual([]);
  });

  test('the exception lists name known parts, and the director’s pool holds every entrance', () => {
    for (const p of [...NEVER_CHOSEN.keys(), ...FEW_LINES_BY_DESIGN.keys(), ...ONE_SONG_BY_DESIGN.keys()]) {
      expect(ALL_PARTS).toContain(p);
    }
    expect([...ENTRANCE_POOL].sort()).toEqual(Object.keys(ENTRANCES).sort());
  });

  test('key-split appears in every eligible song, stays on kime lines, and covers at most 40%', () => {
    for (const { mode, shown } of directed) {
      const eligible = shown.filter(({ line, t, kime }) =>
        kime && !t.kimeFollows && !(mode === 'replay' && t.repeated) &&
        t.length >= 3 && t.length <= 9 && line.size !== 'xl' &&
        line.emphasis.some(i => /\p{Script=Han}/u.test(t.chars[i] ?? '')),
      );
      const selected = shown.filter(({ line }) => line.layout === 'key-split');
      expect(selected.every(entry => eligible.includes(entry))).toBe(true);
      expect(selected.length / shown.length).toBeLessThanOrEqual(MAX_SHARE);
      if (eligible.length > 0) expect(selected.length).toBeGreaterThan(0);
    }
  });

  test('half-vertical is chosen once per eligible section, on an ordinary line', () => {
    for (const { mode, shown } of directed) {
      const growing = new Set(shown.filter(({ line }) => line.hold === 'under-grow').map(({ t }) => t.section));
      const eligible = new Set(shown
        .filter(({ line, t, kime }) => !growing.has(t.section) &&
          !kime && !(mode === 'replay' && t.repeated) && halfVerticalIndex(t.chars, line) > 0)
        .map(({ t }) => t.section));
      const sections = new Set<number>();
      for (const { line, t, kime } of shown) {
        if (line.layout !== 'half-vertical') continue;
        expect(kime).toBe(false);
        expect(mode === 'replay' && t.repeated).toBe(false);
        expect(halfVerticalIndex(t.chars, line)).toBeGreaterThan(0);
        expect(sections.has(t.section)).toBe(false);
        sections.add(t.section);
      }
      expect(sections).toEqual(eligible);
    }
  });

  test('under-grow fits only bare horizontal lines and excludes half-vertical from its section', () => {
    for (const { shown } of directed) {
      const sections = new Set(shown.filter(({ line }) => line.hold === 'under-grow').map(({ t }) => t.section));
      for (const { line, t } of shown) {
        if (line.hold === 'under-grow') {
          expect(line.orientation).toBe('horizontal');
          expect(line.ornament).toBe('none');
        }
        if (sections.has(t.section)) expect(line.layout).not.toBe('half-vertical');
      }
    }
  });

  // The owner's targets of 2026-12-25 (§9.3 rule 4). Two lines in every song
  // (one in the five-line song) already make 23 of the bundle's 156 lines,
  // 14.7%, so the 5-12% target cannot hold over songs this short: here the
  // bundle is held to 16%, and the test below holds full-length songs to 12%.
  test('under-grow shows in every song, on at most a quarter of its lines', () => {
    const off: string[] = [];
    let grown = 0;
    let total = 0;
    for (const { song, shown } of directed) {
      const n = shown.filter(({ line }) => line.hold === 'under-grow').length;
      grown += n;
      total += shown.length;
      if (n < (shown.length <= 5 ? 1 : 2) || n / shown.length > 0.25) off.push(`${song.key}: ${n}/${shown.length}`);
    }
    expect(off).toEqual([]);
    expect(grown / total).toBeGreaterThanOrEqual(0.05);
    expect(grown / total).toBeLessThanOrEqual(0.16);
  });

  test('under-grow takes 5-12% of the lines of a full-length song', () => {
    const by = (key: string) => SONG_BUNDLE.find((s) => s.key === key)!.lines;
    const lines = [...by('run-on'), '', ...by('mincho-ballad'), '', ...by('two-hooks')];
    const shownCount = lines.filter((l) => l.trim() !== '').length;
    for (const seed of ['架空/一', '架空/二', '架空/三', '架空/四']) {
      const n = directSongByRules(lines, seed).lines.filter((l) => l.hold === 'under-grow').length;
      expect(n / shownCount).toBeGreaterThanOrEqual(0.05);
      expect(n / shownCount).toBeLessThanOrEqual(0.12);
    }
  });

  test('a fitting fold is suppressed when another line in its section takes under-grow', () => {
    const texts = [
      '紙の月を置く',
      '',
      'blue moth', 'soft lamp', 'ink jar', 'dry paint', '白砂の庭、霧の門', 'white tile', 'small bell',
    ];
    const direction = directSongByRules(texts, 'mixed-section-1');
    const fold = direction.lines[6]!;
    expect(direction.lines.slice(2).some(line => line.hold === 'under-grow')).toBe(true);
    expect(halfVerticalIndex([...texts[6]!], fold)).toBeGreaterThan(0);
    expect(fold.hold).not.toBe('under-grow');
    expect(fold.layout).not.toBe('half-vertical');
  });

  test('the three stage-two entrances appear on fitting lines', () => {
    const counts = { unroll: 0, 'under-lift': 0, 'kanji-first': 0 };
    for (const { shown } of directed) {
      for (const { line, t, kime } of shown) {
        switch (line.entrance) {
          case 'unroll':
            expect(kime).toBe(true);
            expect(line.orientation).toBe('horizontal');
            expect(t.length).toBeLessThanOrEqual(20);
            counts.unroll++;
            break;
          case 'under-lift':
            expect(kime).toBe(false);
            expect(line.ornament).toBe('none');
            counts['under-lift']++;
            break;
          case 'kanji-first': {
            expect(kime).toBe(false);
            const kinds = t.chars.map(glyphKind);
            expect(kinds.filter(k => k === 'kanji').length).toBeGreaterThanOrEqual(2);
            expect(kinds.filter(k => k === 'hiragana' || k === 'katakana').length).toBeGreaterThanOrEqual(2);
            counts['kanji-first']++;
            break;
          }
        }
      }
    }
    const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env;
    if (env?.PART_COUNTS === '1') console.log(counts);
    for (const count of Object.values(counts)) expect(count).toBeGreaterThan(0);
  });

  test('notan and bouten occur on eligible lines', () => {
    const counts = { notan: 0, bouten: 0 };
    for (const { mode, shown } of directed) {
      for (const { line, t } of shown) {
        if (line.hold === 'notan' || line.ornament === 'bouten') {
          expect(['mincho', 'mincho-old', 'brush']).toContain(line.font);
        }
        if (line.hold === 'notan') counts.notan++;
        if (line.ornament === 'bouten') {
          expect(mode).toBe('promote');
          expect(t.returning).toBe(true);
          expect(line.emphasis.length).toBeGreaterThan(0);
          counts.bouten++;
        }
      }
    }
    expect(counts.notan).toBeGreaterThan(0);
    expect(counts.bouten).toBeGreaterThan(0);
  });

  test('the stage-two exits fit the text and keep the two rule exits apart', () => {
    const counts = { 'under-sink': 0, 'key-last': 0, 'to-dot': 0 };
    for (const { shown } of directed) {
      const ruleExits = new Map<number, Set<string>>();
      for (const { line, t, kime, replay } of shown) {
        const exit = line.exit;
        if (exit === 'key-last') {
          expect(t.length).toBeGreaterThanOrEqual(4);
          expect(line.emphasis.some(i => glyphKind(t.chars[i]!) === 'kanji')).toBe(true);
        }
        if (exit === 'to-dot') {
          expect(t.length).toBeLessThanOrEqual(6);
          if (!replay) expect(kime).toBe(false);
        }
        if (exit === 'under-sink' || exit === 'key-last' || exit === 'to-dot') counts[exit]++;
        if (!replay && !kime && (exit === 'under-sink' || exit === 'condense')) {
          const used = ruleExits.get(t.section) ?? new Set<string>();
          used.add(exit);
          ruleExits.set(t.section, used);
          expect(used.size).toBe(1);
        }
      }
    }
    const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env;
    if (env?.PART_COUNTS === '1') console.log(counts);
    for (const count of Object.values(counts)) expect(count).toBeGreaterThan(0);
  });

  // The share is taken of the parts the rules choose line by line. The hold
  // is left out: §9.3 rule 1 settles one hold on a whole section, so a song
  // of two or three sections wears one hold on half its lines by design (its
  // change from section to section is checked in ruleBasedDirector.test.ts).
  // The camera is left out for the same reason. A replay is left out of the
  // count (it is its first appearance, not a choice), not of the song's lines.
  test('no entrance, named exit or ornament fills more than 40% of one song’s shown lines', () => {
    const over: string[] = [];
    for (const { song, shown } of directed) {
      const tally = new Map<string, number>();
      for (const { line, replay } of shown) {
        if (replay) continue;
        const parts = [`entrance:${line.entrance}`];
        if (line.exit !== undefined && line.exit !== 'auto') parts.push(`exit:${line.exit}`);
        if (line.ornament !== 'none') parts.push(`ornament:${line.ornament}`);
        for (const p of parts) tally.set(p, (tally.get(p) ?? 0) + 1);
      }
      for (const [part, n] of tally) {
        if (n / shown.length > MAX_SHARE) over.push(`${song.key}: ${part} ${n}/${shown.length}`);
      }
    }
    expect(over).toEqual([]);
  });

  test('the strong motions stay on kime lines, and off the second of kime lines in a row', () => {
    const off: string[] = [];
    for (const { song, shown } of directed) {
      for (const { line, i, t, kime, replay } of shown) {
        if (replay) continue;
        const strong = isStrongEntrance(line.entrance) || line.hold === 'shake';
        if (strong && (!kime || t.kimeFollows)) off.push(`${song.key}#${i}: ${line.entrance}/${line.hold}`);
      }
    }
    expect(off).toEqual([]);
  });

  test('prints the kinds per song when PART_COUNTS=1 (for the progress report)', () => {
    const table = kindsTable(countBundle(directSongByRules));
    expect(table.split('\n')).toHaveLength(SONG_BUNDLE.length + 3);
    // Read through globalThis: the project's types are jest's only, not node's.
    const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env;
    if (env?.PART_COUNTS === '1') {
      console.log(table);
      console.log(directed.map(({ song, shown }) =>
        `${song.key}: ${shown.filter(({ line }) => line.hold === 'under-grow').length}/${shown.length}`,
      ).join(', '));
      console.log(directed.map(({ song, shown }) =>
        `${song.key}: ${shown.filter(({ line }) => line.layout === 'key-split').length}/${shown.length}`,
      ).join(', '));
      console.log(directed.map(({ song, shown }) =>
        `${song.key}: ${shown.filter(({ line }) => line.layout === 'half-vertical').length}/${shown.length}`,
      ).join(', '));
    }
  });
});

describe('determinism over the bundle (§9.3: text, order and seed only)', () => {
  test('the same song gets the same directions every time, from a copy of its lines too', () => {
    for (const { song, d } of directed) {
      expect(directSongByRules(song.lines, bundleSeed(song))).toEqual(d);
      expect(directSongByRules([...song.lines], `${song.artist}/${song.title}`)).toEqual(d);
    }
  });

  test('no song’s directions depend on the songs directed before it', () => {
    const forward = SONG_BUNDLE.map((s) => directSongByRules(s.lines, bundleSeed(s)));
    const backward = [...SONG_BUNDLE].reverse().map((s) => directSongByRules(s.lines, bundleSeed(s))).reverse();
    expect(backward).toEqual(forward);
  });

  test('the lines given in are not changed, and the counts come out the same twice', () => {
    for (const song of SONG_BUNDLE) {
      const frozen = Object.freeze([...song.lines]);
      expect(() => directSongByRules(frozen, bundleSeed(song))).not.toThrow();
      expect(frozen).toEqual(song.lines);
    }
    expect(kindsTable(countBundle(directSongByRules))).toBe(kindsTable(countBundle(directSongByRules)));
  });

  test('a different seed may change the song, but the same seed never does', () => {
    const song = SONG_BUNDLE[0]!;
    const seeds = ['架空/一', '架空/二', '架空/三', '架空/四'];
    const runs = seeds.map((seed) => directSongByRules(song.lines, seed));
    expect(seeds.map((seed) => directSongByRules(song.lines, seed))).toEqual(runs);
    expect(new Set(runs.map((r) => JSON.stringify(r.lines))).size).toBeGreaterThan(1);
  });
});
