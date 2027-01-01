import { lineTraitsOf } from '../direction/lineTraits';
import { TRACK_MAX_GLYPHS } from '../direction/ruleBasedDirector';
import type { LineDirection, SongDirection } from '../direction/types';
import { paletteOf, sceneAt } from './museScore';
import type { MuseScore, ScoreScene } from './museScore';
import { sectionAt } from './songMoment';

/** Whether the line may take the scene's entrance: tracking needs a short line that is not folded. */
function takesEntrance(line: LineDirection, { entrance }: ScoreScene, length: number): boolean {
  if (entrance !== 'track-in' && entrance !== 'track-out') return true;
  return length <= TRACK_MAX_GLYPHS && line.layout !== 'half-vertical';
}

/**
 * The song's direction as the score stages it. The score sets the colours, each
 * section's face, and how its ordinary lines come and stand. What makes a line
 * readable is left to the rules: its size, orientation, place and emphasis. So
 * are the kime lines' own entrances and holds, and the strong motions with them.
 */
export function applyMuseScore(
  direction: SongDirection,
  texts: readonly string[],
  score: MuseScore,
): SongDirection {
  const traits = lineTraitsOf(texts, direction.repeatMode);
  const { palette, texture } = paletteOf(score.palette);
  return {
    ...direction,
    palette,
    texture: texture ?? direction.texture,
    lines: direction.lines.map((line, i): LineDirection => {
      const scene = sceneAt(score, sectionAt(traits, i));
      const weight = scene.font === line.font ? line.weight : scene.font === 'gothic-heavy' ? 'bold' : 'regular';
      const faced: LineDirection = { ...line, font: scene.font, weight };
      const trait = traits[i];
      if (!trait) return faced;
      // `notan` is an ink of mincho and brush: no kime line keeps it in another face.
      if (trait.kime) return line.hold === 'notan' ? { ...faced, hold: scene.hold } : faced;
      return {
        ...faced,
        hold: scene.hold,
        entrance: takesEntrance(line, scene, trait.length) ? scene.entrance : line.entrance,
      };
    }),
  };
}
