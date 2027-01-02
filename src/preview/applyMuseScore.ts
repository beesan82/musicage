import { lineTraitsOf } from '../direction/lineTraits';
import { TRACK_MAX_GLYPHS } from '../direction/ruleBasedDirector';
import type { LineDirection, SongDirection } from '../direction/types';
import type { LineStaging } from '../typesetting/stageForce';
import { paletteOf, sceneAt, sceneIndexAt } from './museScore';
import type { MuseScore, ScoreScene } from './museScore';
import { linePlace } from './songMoment';

/** Whether the line may take the scene's entrance: tracking needs a short line that is not folded. */
function takesEntrance(line: LineDirection, { entrance }: ScoreScene, length: number): boolean {
  if (entrance !== 'track-in' && entrance !== 'track-out') return true;
  return length <= TRACK_MAX_GLYPHS && line.layout !== 'half-vertical';
}

/**
 * Where the score puts the strong motion and how its scenes close, for every
 * line. A scene that leaves it to the rules says null; one that names a line,
 * or none, answers for all of its lines. The close is on the scene's last sung
 * line; one that settles stays settled through the blank after it.
 */
export function lineStagings(texts: readonly string[], score: MuseScore): LineStaging[] {
  const traits = lineTraitsOf(texts);
  const sceneOf = traits.map((_, i) => sceneIndexAt(score, linePlace(traits, i)));
  // By scene, its sung lines (the intro's scene may have none).
  const sung = score.scenes.map((_, scene) =>
    traits.flatMap((trait, i) => (trait !== null && sceneOf[i] === scene ? [i] : [])),
  );
  return traits.map((trait, i): LineStaging => {
    const { strong, close } = score.scenes[sceneOf[i]!]!;
    const members = sung[sceneOf[i]!]!;
    const last = members[members.length - 1];
    if (trait === null) {
      const settled = close === 'settle' && last !== undefined && i > last;
      return { kime: null, close: settled ? 'settle' : 'keep' };
    }
    const chosen = strong === 'first' ? members[0] : strong === 'last' ? last : undefined;
    return { kime: strong === 'rule' ? null : i === chosen, close: i === last ? close : 'keep' };
  });
}

/**
 * The song's direction as the score stages it. The score sets the colours, each
 * scene's face, and how its ordinary lines come and stand. What makes a line
 * readable is left to the rules: its size, orientation, place and emphasis. So
 * are the kime lines' own entrances and holds, unless the line's scene puts the
 * strong motion elsewhere: then it comes and stands like the ordinary ones.
 */
export function applyMuseScore(
  direction: SongDirection,
  texts: readonly string[],
  score: MuseScore,
): SongDirection {
  const traits = lineTraitsOf(texts, direction.repeatMode);
  const stagings = lineStagings(texts, score);
  const { palette, texture } = paletteOf(score.palette);
  return {
    ...direction,
    palette,
    texture: texture ?? direction.texture,
    lines: direction.lines.map((line, i): LineDirection => {
      const scene = sceneAt(score, linePlace(traits, i));
      const weight = scene.font === line.font ? line.weight : scene.font === 'gothic-heavy' ? 'bold' : 'regular';
      const faced: LineDirection = { ...line, font: scene.font, weight };
      const trait = traits[i];
      if (!trait) return faced;
      // `notan` is an ink of mincho and brush: no kime line keeps it in another face.
      if (trait.kime && stagings[i]?.kime !== false) {
        return line.hold === 'notan' ? { ...faced, hold: scene.hold } : faced;
      }
      return {
        ...faced,
        hold: scene.hold,
        entrance: takesEntrance(line, scene, trait.length) ? scene.entrance : line.entrance,
      };
    }),
  };
}
