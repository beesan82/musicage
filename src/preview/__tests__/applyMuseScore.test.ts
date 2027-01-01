import { lineTraitsOf } from '../../direction/lineTraits';
import { PALETTE_FAMILIES } from '../../direction/palettes';
import { BOLD_XL_LINES_MAX, directSongByRules } from '../../direction/ruleBasedDirector';
import { validateSongDirection } from '../../direction/validateDirection';
import { INTENSITY_OPTIONS } from '../../settings/intensity';
import { applyMuseScore } from '../applyMuseScore';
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
});
