import { useMemo, useRef } from 'react';

import { lineTraitsOf } from '../direction/lineTraits';
import type { LyricLine } from '../recognition/types';
import type { StageSource } from '../typesetting/LyricStage';
import type { VisualizerKey } from '../visualizer/patterns';
import { applyMuseScore, lineStagings } from './applyMuseScore';
import { sceneAt } from './museScore';
import type { MuseScore } from './museScore';
import { linePlace } from './songMoment';

export interface MuseStageInput {
  source: StageSource;
  /** The score to show; null for the default staging. */
  score: MuseScore | null;
  /** The lines the score was written for. */
  lines: readonly LyricLine[] | null;
  /** The owner's fixed background goes before the score's. */
  fixedPattern: VisualizerKey | null;
}

export interface MuseStage {
  source: StageSource;
  /** The score on stage now; null while the default is. */
  applied: MuseScore | null;
  /** The background the score asks for at this line; null while the default is on. */
  pattern: VisualizerKey | null;
}

/**
 * The stage's source as the score stages it. Only what the source says is
 * changed, so the drawing, its light caps and the fit checks are the stage's
 * own. The line on stage keeps the staging it came on with: a score arriving,
 * or the owner switching, takes the next line, or at once between lines.
 */
export function useMuseStage({ source, score, lines, fixedPattern }: MuseStageInput): MuseStage {
  const synced = source.kind === 'synced' && source.lines === lines ? source : null;
  const line = synced !== null && !synced.scheduled.isEmpty ? synced.scheduled.index : null;
  const heldRef = useRef<{ lines: typeof lines; line: number | null; score: MuseScore | null }>({
    lines,
    line: null,
    score,
  });
  const held = heldRef.current;
  if (line === null || held.line !== line || held.lines !== lines) heldRef.current = { lines, line, score };
  const applied = synced === null ? null : heldRef.current.score;

  const direction = synced?.direction ?? null;
  const texts = useMemo(
    () => (applied === null || lines === null ? null : lines.map(({ text }) => text)),
    [applied, lines],
  );
  const traits = useMemo(() => (texts === null ? null : lineTraitsOf(texts)), [texts]);
  const staged = useMemo(
    () => (applied === null || texts === null || direction === null ? null : applyMuseScore(direction, texts, applied)),
    [applied, direction, texts],
  );
  const staging = useMemo(
    () => (applied === null || texts === null ? null : lineStagings(texts, applied)),
    [applied, texts],
  );
  // The scene follows the lines on schedule, so it changes with a line, never within one.
  const pattern =
    applied === null || traits === null || synced === null
      ? null
      : sceneAt(applied, linePlace(traits, synced.scheduled.index)).pattern;

  const stagedSource = useMemo<StageSource>(
    () =>
      synced === null || staged === null || staging === null || pattern === null
        ? source
        : { ...synced, direction: staged, pattern: fixedPattern ?? pattern, staging },
    [fixedPattern, pattern, source, staged, staging, synced],
  );
  return { source: stagedSource, applied, pattern };
}
