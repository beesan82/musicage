import { keyLastFits, TO_DOT_MAX_LENGTH, underGrowFits } from '../direction/lineTraits';
import type { LineDirection } from '../direction/types';
import type { LyricLine } from '../recognition/types';
import { entranceDurationMs, exitDurationMs } from './motion';

// The stage's fit check (assets design §4.3, design spec §9.3 rule 4): what
// the director cannot know from the text alone is checked each time a line's
// direction is read for the stage, and a part that does not fit gives way to
// the quiet one in its slot (entrance `fade`, hold `still`, exit `auto`,
// ornament `none`). The director's output itself is not changed, so the same
// song still gets the same directions; only what the stage draws follows
// the beat period, the song's pattern and the line's display time.
//
// - `proof-delete` on a fast beat (period under PROOF_FAST_PERIOD_MS) and a
//   line of more than PROOF_FAST_MAX_GLYPHS glyphs: the strikes would crowd.
// - An ornament with area (`seigaiha`, `grid`) under a back pattern: two
//   drawings would fill the print area at once.
// - Rubies exclude colophon and seigaiha (§9.3 rule 5), and occupy the bouten position.
// - The 92% gate: when the entrance and the exit together run longer than
//   FIT_SHARE of the line's display time, the named exit goes first, then the
//   entrance falls to `fade`, then to `cut` (§9.3 rule 4: "short lines lean
//   to cut / fade").

export const PROOF_FAST_PERIOD_MS = 400;
export const PROOF_FAST_MAX_GLYPHS = 10;
export const FIT_SHARE = 0.92;

export interface FitContext {
  /** Code points of the trimmed line, including internal spaces. */
  chars: readonly string[];
  /** The line's glyphs (spaces not counted). */
  glyphCount: number;
  /** The beat period, ms; 0 without a beat grid. */
  periodMs: number;
  /** How long the line is on stage, ms; null when it is not known (the last line). */
  displayMs: number | null;
  /** The song's pattern on this stage draws behind the type. */
  backPattern: boolean;
}

/** How long a line is on stage: until the next timed line starts. Null for the last line. */
export function lineDisplayMs(lines: readonly LyricLine[], index: number): number | null {
  const line = lines[index];
  const next = lines[index + 1];
  if (line === undefined || next === undefined) return null;
  return Math.max(0, next.startMs - line.startMs);
}

/** The entrance and the exit together, ms, as the stage will run them. */
export function motionSpanMs(direction: Pick<LineDirection, 'entrance' | 'exit'>, glyphCount: number, periodMs: number): number {
  return (
    entranceDurationMs(direction.entrance, glyphCount, periodMs) +
    exitDurationMs(direction.entrance, glyphCount, periodMs, direction.exit ?? 'auto')
  );
}

/**
 * The direction as the stage may draw it in this context: the same object
 * when every part fits, else a copy with the parts that do not fit replaced.
 */
export function fitGuard(direction: LineDirection, ctx: FitContext): LineDirection {
  let d = direction;
  const change = (patch: Partial<LineDirection>) => {
    d = { ...d, ...patch };
  };

  if (
    d.exit === 'proof-delete' &&
    ctx.periodMs > 0 &&
    ctx.periodMs < PROOF_FAST_PERIOD_MS &&
    ctx.glyphCount > PROOF_FAST_MAX_GLYPHS
  ) {
    change({ exit: 'auto' });
  }

  if ((d.exit === 'key-last' && !keyLastFits(ctx.chars, d.emphasis)) ||
      (d.exit === 'to-dot' && ctx.chars.length > TO_DOT_MAX_LENGTH)) {
    change({ exit: 'auto' });
  }

  if (ctx.backPattern && (d.ornament === 'seigaiha' || d.ornament === 'grid')) change({ ornament: 'none' });

  if (d.ruby !== undefined && d.ruby.length > 0 && (d.ornament === 'colophon' || d.ornament === 'seigaiha' || d.ornament === 'bouten')) {
    change({ ornament: 'none' });
  }

  if (d.hold === 'under-grow' && !underGrowFits(d)) change({ hold: 'still' });
  if (d.entrance === 'under-lift' && d.ornament !== 'none') change({ entrance: 'fade' });

  if (ctx.displayMs !== null) {
    const limit = FIT_SHARE * ctx.displayMs;
    const over = () => motionSpanMs(d, ctx.glyphCount, ctx.periodMs) > limit;
    if (over() && d.exit !== undefined && d.exit !== 'auto') change({ exit: 'auto' });
    if (over() && d.entrance !== 'fade' && d.entrance !== 'cut') change({ entrance: 'fade' });
    if (over() && d.entrance !== 'cut') change({ entrance: 'cut' });
  }

  return d;
}
