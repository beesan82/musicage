import { lineTraitsOf } from '../../direction/lineTraits';
import { PALETTE_FAMILIES } from '../../direction/palettes';
import { BOLD_XL_LINES_MAX, directSongByRules } from '../../direction/ruleBasedDirector';
import { validateSongDirection } from '../../direction/validateDirection';
import { INTENSITY_OPTIONS } from '../../settings/intensity';
import type { LineStaging } from '../../typesetting/stageForce';
import { applyMuseScore, lineStagings } from '../applyMuseScore';
import type { ScoreScene } from '../museScore';
import { LINES, SCORE } from './museFixture';

const TEXTS = LINES.map(({ text }) => text);

describe.each(INTENSITY_OPTIONS.map(({ value }) => value))('a score over the rules’ direction (%s)', (intensity) => {
  const seeds = ['架空/一', '架空/二', '架空/三', '架空/四'];

  test('the result is a valid direction, in the score’s colours', () => {
    for (const seed of seeds) {
      const staged = applyMuseScore(directSongByRules(TEXTS, seed, intensity), TEXTS, SCORE);
      expect(validateSongDirection(staged, TEXTS, BOLD_XL_LINES_MAX)).not.toBeNull();
      expect(staged.palette).toEqual(PALETTE_FAMILIES.find(({ key }) => key === 'ai')!.palette);
    }
  });

  test('what makes a line readable, and the kime lines’ motion, stay the rules’ own', () => {
    for (const seed of seeds) {
      const direction = directSongByRules(TEXTS, seed, intensity);
      const staged = applyMuseScore(direction, TEXTS, SCORE);
      const traits = lineTraitsOf(TEXTS, direction.repeatMode);
      staged.lines.forEach((line, i) => {
        const before = direction.lines[i]!;
        for (const key of ['size', 'orientation', 'placement', 'layout', 'emphasis', 'accent', 'ornament', 'exit'] as const) {
          expect(line[key]).toEqual(before[key]);
        }
        const trait = traits[i];
        if (!trait) return;
        const scene = SCORE.scenes[trait.section === 0 ? 0 : 1]!;
        expect(line.font).toBe(scene.font);
        if (trait.kime) expect(line.entrance).toBe(before.entrance);
        else expect([line.entrance, line.hold]).toEqual([scene.entrance, scene.hold]);
      });
    }
  });

  test('a scene that puts the strong motion elsewhere: its kime lines come like the others, still readable', () => {
    const score = { ...SCORE, scenes: SCORE.scenes.map((scene) => ({ ...scene, strong: 'none' as const })) };
    for (const seed of seeds) {
      const direction = directSongByRules(TEXTS, seed, intensity);
      const staged = applyMuseScore(direction, TEXTS, score);
      expect(validateSongDirection(staged, TEXTS, BOLD_XL_LINES_MAX)).not.toBeNull();
      staged.lines.forEach((line, i) => {
        if (TEXTS[i] === '') return;
        const scene = score.scenes[i < 3 ? 0 : 1]!;
        expect([line.entrance, line.hold]).toEqual([scene.entrance, scene.hold]);
        for (const key of ['size', 'orientation', 'placement', 'layout', 'emphasis'] as const) {
          expect(line[key]).toEqual(direction.lines[i]![key]);
        }
      });
    }
  });
});

describe('where the strong motion goes, and how a scene closes', () => {
  const [first, second] = SCORE.scenes as [ScoreScene, ScoreScene];
  const stagings = (one: Partial<ScoreScene>, two: Partial<ScoreScene>) =>
    lineStagings(TEXTS, { ...SCORE, scenes: [{ ...first, ...one }, { ...second, ...two }] });
  const kimes = (list: LineStaging[]) => list.map(({ kime }) => kime);
  const closes = (list: LineStaging[]) => list.map(({ close }) => close);

  test('left to the rules, nothing is said', () => {
    expect(stagings({}, {})).toEqual(TEXTS.map(() => ({ kime: null, close: 'keep' })));
  });

  // The song: lines 0 and 1, a blank, 3 and 4, a blank, 6 and 7; the second scene runs from 3 on.
  test('on the scene’s first or last line alone, or on none', () => {
    expect(kimes(stagings({ strong: 'first' }, { strong: 'last' }))).toEqual([true, false, null, false, false, null, false, true]);
    expect(kimes(stagings({ strong: 'none' }, {}))).toEqual([false, false, null, null, null, null, null, null]);
  });

  test('the close is on the last line; one that settles lasts through the blank after it', () => {
    expect(closes(stagings({ close: 'settle' }, { close: 'swell' }))).toEqual([
      'keep', 'settle', 'settle', 'keep', 'keep', 'keep', 'keep', 'swell',
    ]);
  });
});
