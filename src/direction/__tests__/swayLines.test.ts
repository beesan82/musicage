import { SONG_BUNDLE, bundleSeed } from '../../dev/fixture/songBundle';
import type { Intensity } from '../../settings/intensity';
import { kimeLines } from '../kime';
import { directSongByRules } from '../ruleBasedDirector';
import { canSway, SWAY_EVERY, swayLines } from '../swayLines';
import type { LineDirection } from '../types';

// The sway's occurrence (design spec §9.2, 2027-01-02), held over the song
// bundle as the rules' other parts are (partCounts.test.ts): builds 26 and 27
// shipped parts that hardly ever came up.

const INTENSITIES: Intensity[] = ['subtle', 'normal', 'bold'];

const base: LineDirection = {
  font: 'mincho',
  weight: 'regular',
  size: 'm',
  orientation: 'vertical',
  entrance: 'fade',
  hold: 'still',
  emphasis: [],
  accent: false,
  ornament: 'none',
};

const directed = SONG_BUNDLE.map((song) => {
  const d = directSongByRules(song.lines, bundleSeed(song));
  const shown = song.lines.map((l) => l.trim() !== '');
  return {
    song,
    d,
    shown,
    free: d.lines.map((line, i) => shown[i] === true && canSway(line)),
    of: (intensity: Intensity) => swayLines(song.lines, d.lines, intensity, d.repeatMode),
  };
});

describe('which lines can sway', () => {
  test('not one that swings, shakes or is clipped, nor one with dots beside its glyphs', () => {
    expect(canSway(base)).toBe(true);
    for (const hold of ['furin', 'shake', 'under-grow'] as const) expect(canSway({ ...base, hold })).toBe(false);
    for (const entrance of ['kakejiku', 'unroll', 'under-lift'] as const) {
      expect(canSway({ ...base, entrance })).toBe(false);
    }
    expect(canSway({ ...base, exit: 'under-sink' })).toBe(false);
    expect(canSway({ ...base, ornament: 'bouten' })).toBe(false);
  });
});

describe('how often a line sways, over the song bundle', () => {
  test.each(INTENSITIES)('%s: the first free line, then one of every few; never a blank or a tied line', (intensity) => {
    const { soft } = SWAY_EVERY[intensity];
    for (const { free, of } of directed) {
      const sways = of(intensity);
      let gap = soft - 1;
      sways.forEach((sway, i) => {
        if (free[i] !== true) {
          expect(sway).toBe('none');
          return;
        }
        gap = sway === 'none' ? gap + 1 : 0;
        expect(gap).toBeLessThan(soft);
      });
    }
  });

  test('normal: every song has one, and the bundle at least 15% of its lines', () => {
    let swayed = 0;
    let total = 0;
    const without: string[] = [];
    for (const { song, shown, of } of directed) {
      const n = of('normal').filter((s) => s !== 'none').length;
      if (n === 0) without.push(song.key);
      swayed += n;
      total += shown.filter(Boolean).length;
    }
    expect(without).toEqual([]);
    expect(swayed / total).toBeGreaterThanOrEqual(0.15);
  });

  test('the strong sway stays on kime lines, spaced out, and never comes under subtle', () => {
    let strong = 0;
    for (const intensity of INTENSITIES) {
      for (const { song, d, shown, of } of directed) {
        const kime = kimeLines(song.lines, d.repeatMode);
        let since = Infinity;
        of(intensity).forEach((sway, i) => {
          if (shown[i] !== true) return;
          since += 1;
          if (sway !== 'strong') return;
          expect(intensity).not.toBe('subtle');
          expect(kime[i]).toBe(true);
          expect(since).toBeGreaterThanOrEqual(SWAY_EVERY[intensity].strong);
          since = 0;
          if (intensity === 'normal') strong += 1;
        });
      }
    }
    expect(strong).toBeGreaterThan(0);
  });

  test('a stronger setting never sways fewer lines', () => {
    for (const { of } of directed) {
      const [subtle, normal, bold] = INTENSITIES.map((i) => of(i).filter((s) => s !== 'none').length);
      expect(normal).toBeGreaterThanOrEqual(subtle!);
      expect(bold).toBeGreaterThanOrEqual(normal!);
    }
  });

  test('a line without a direction does not sway', () => {
    expect(swayLines(['夜の底で', '灯をさがす'], [base])).toEqual(['soft', 'none']);
  });
});
