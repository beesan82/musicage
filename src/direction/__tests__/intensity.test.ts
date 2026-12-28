import { SONG_BUNDLE, bundleSeed } from '../../dev/fixture/songBundle';
import { INTENSITY_OPTIONS } from '../../settings/intensity';
import type { Intensity } from '../../settings/intensity';
import { lineTraitsOf } from '../lineTraits';
import {
  BOLD_SONG_ENTRANCES_MAX,
  BOLD_XL_LINES_MAX,
  directSongByRules,
  ENTRANCE_MEMORY,
  isStrongEntrance,
  isStrongLine,
} from '../ruleBasedDirector';
import type { LineDirection } from '../types';
import { validateSongDirection } from '../validateDirection';

// The setting "演出の強さ" in the rules (design spec §9.3 rule 2, owner's
// instructions of 2026-12-27 and 2026-12-28), over the song bundle of
// partCounts.test.ts.
// `PART_COUNTS=1 npx jest direction/__tests__/intensity --watchman=false`
// prints the counts per song.

const INTENSITIES = INTENSITY_OPTIONS.map(({ value }) => value);

const directed = SONG_BUNDLE.map((song) => {
  const by = Object.fromEntries(
    INTENSITIES.map((intensity) => [intensity, directSongByRules(song.lines, bundleSeed(song), intensity)]),
  ) as Record<Intensity, ReturnType<typeof directSongByRules>>;
  const mode = by.normal.repeatMode ?? 'promote';
  const traits = lineTraitsOf(song.lines, mode).flatMap((t) => (t === null ? [] : [t]));
  const shown = (intensity: Intensity) => traits.map((t) => by[intensity].lines[t.index]!);
  const strong = (intensity: Intensity) => shown(intensity).filter(isStrongLine).length;
  const xl = (intensity: Intensity) => shown(intensity).filter((line) => line.size === 'xl').length;
  return { song, by, mode, traits, shown, strong, xl };
});

const total = (intensity: Intensity) => directed.reduce((sum, { strong }) => sum + strong(intensity), 0);
const totalXl = (intensity: Intensity) => directed.reduce((sum, { xl }) => sum + xl(intensity), 0);

/** The strong lines the owner's instruction of 2026-12-28 asks to pass clearly (51 of the bundle's 156). */
const STRONG_BEFORE = 51;

/** What each intensity must leave alone. */
const still: Record<'subtle' | 'bold', (line: LineDirection) => Partial<LineDirection>> = {
  subtle: ({ entrance: _entrance, hold: _hold, ...rest }: LineDirection) => rest,
  bold: ({ entrance: _entrance, size: _size, ...rest }: LineDirection) => rest,
};

test('without an intensity the rules give `normal`', () => {
  for (const { song, by } of directed) {
    expect(directSongByRules(song.lines, bundleSeed(song))).toEqual(by.normal);
  }
});

test('strong lines over the bundle: subtle at most 0.6 × normal, bold at least 1.5 × and well past the 51 before', () => {
  const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env;
  if (env?.PART_COUNTS === '1') {
    const row = (name: string, count: (intensity: Intensity) => number) =>
      `${name}: ${INTENSITIES.map((intensity) => `${intensity} ${count(intensity)}`).join(', ')}`;
    console.log(
      [
        ...directed.flatMap(({ song, strong, xl }) => [row(`${song.key} strong`, strong), row(`${song.key} xl`, xl)]),
        row('total strong', total),
        row('total xl', totalXl),
      ].join('\n'),
    );
  }
  expect(total('subtle')).toBeGreaterThan(0);
  expect(total('subtle')).toBeLessThanOrEqual(total('normal') * 0.6);
  expect(total('bold')).toBeGreaterThanOrEqual(total('normal') * 1.5);
  expect(total('bold')).toBeGreaterThanOrEqual(STRONG_BEFORE * 1.1);
});

test('xl lines over the bundle: as many in subtle as in normal, at least 1.2 × in bold', () => {
  expect(totalXl('subtle')).toBe(totalXl('normal'));
  expect(totalXl('bold')).toBeGreaterThanOrEqual(totalXl('normal') * 1.2);
});

test('no song moves against the setting', () => {
  for (const { strong, xl } of directed) {
    expect(strong('subtle')).toBeLessThanOrEqual(strong('normal'));
    expect(strong('bold')).toBeGreaterThanOrEqual(strong('normal'));
    expect(xl('bold')).toBeGreaterThanOrEqual(xl('normal'));
  }
});

test('subtle changes entrances and `shake` only, bold entrances and the size of its new xl lines; both pass the validator', () => {
  for (const { song, by } of directed) {
    for (const intensity of ['subtle', 'bold'] as const) {
      const { lines, ...rest } = by[intensity];
      const { lines: before, ...restBefore } = by.normal;
      expect(rest).toEqual(restBefore);
      expect(lines.map(still[intensity])).toEqual(before.map(still[intensity]));
      lines.forEach((line, i) => {
        if (line.hold !== before[i]!.hold) expect(before[i]!.hold).toBe('shake');
        if (line.size !== before[i]!.size) expect(line.size).toBe('xl');
      });
    }
    // Only the rules' own `bold` has the larger xl budget; anything from outside keeps three.
    expect(validateSongDirection(by.subtle, song.lines)).not.toBeNull();
    expect(validateSongDirection(by.bold, song.lines, BOLD_XL_LINES_MAX)).not.toBeNull();
  }
});

test('a line bold sets in xl moves strongly, is short and plainly laid out, and stands apart from other xl lines', () => {
  for (const { shown, traits } of directed) {
    const before = shown('normal');
    const after = shown('bold');
    after.forEach((line, k) => {
      if (line.size === before[k]!.size) return;
      expect(isStrongLine(line)).toBe(true);
      expect(traits[k]!.length).toBeLessThanOrEqual(line.entrance === 'unroll' ? 4 : 8);
      expect(line.layout ?? 'plain').toBe('plain');
      expect(['furin', 'under-grow']).not.toContain(line.hold);
      for (const next of [after[k - 1], after[k + 1]]) if (next) expect(next.size).not.toBe('xl');
    });
    expect(after.filter((line) => line.size === 'xl').length).toBeLessThanOrEqual(BOLD_XL_LINES_MAX);
  }
});

test.each(INTENSITIES)('%s is deterministic, and a replay stays its first appearance exactly', (intensity) => {
  for (const { song, by, mode, traits } of directed) {
    expect(directSongByRules([...song.lines], bundleSeed(song), intensity)).toEqual(by[intensity]);
    if (mode !== 'replay') continue;
    const first = new Map<string, LineDirection>();
    for (const t of traits) {
      const line = by[intensity].lines[t.index]!;
      const original = first.get(t.text);
      if (original === undefined) first.set(t.text, line);
      else {
        const { entrance, hold, size } = original;
        expect({ entrance: line.entrance, hold: line.hold, size: line.size }).toEqual({ entrance, hold, size });
      }
    }
  }
});

test('subtle makes no line strong that was not, and leaves the lines it keeps as they were', () => {
  for (const { shown } of directed) {
    const before = shown('normal');
    shown('subtle').forEach((line, k) => {
      if (isStrongLine(line) || !isStrongLine(before[k]!)) expect(line).toEqual(before[k]);
    });
  }
});

test('a line bold adds stands apart from other strong lines and repeats no entrance near it', () => {
  for (const { shown, traits, mode } of directed) {
    const before = shown('normal');
    const after = shown('bold');
    after.forEach((line, k) => {
      if (line.entrance === before[k]!.entrance) return;
      expect(isStrongEntrance(line.entrance)).toBe(true);
      expect(line.entrance).not.toBe('scatter');
      expect(line.layout).not.toBe('half-vertical');
      expect(mode === 'replay' && traits[k]!.repeated).toBe(false);
      for (const next of [after[k - 1], after[k + 1]]) if (next) expect(isStrongLine(next)).toBe(false);
      const near = after.filter((_, j) => j !== k && Math.abs(j - k) <= ENTRANCE_MEMORY);
      expect(near.map((l) => l.entrance)).not.toContain(line.entrance);
    });
    expect(new Set(after.map((l) => l.entrance)).size).toBeLessThanOrEqual(BOLD_SONG_ENTRANCES_MAX);
  }
});

test('a song without lines takes every intensity', () => {
  for (const intensity of INTENSITIES) expect(directSongByRules([], '架空/無', intensity).lines).toEqual([]);
});
