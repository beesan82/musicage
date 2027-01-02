import type { LineSway } from '../direction/swayLines';
import { REACH_MAX } from '../visualizer/link';

// How hard the stage answers at this moment (design spec §11, §12; build 42).
// Two voices of the preview mode speak here, both as closed codes: Decisions'
// judgement of the moment, and the Muse score's closing of a scene. What comes
// out are factors on answers the stage already has: how far the type sways,
// how strongly the back reads the sound, how wide it swings on a beat. They
// are on top of the setting "演出の強さ" and never replace it, and they stay
// inside the caps the patterns are checked for: a pattern's opacity only goes
// down, its reach never passes REACH_MAX, and the sway is held inside ±1 of
// its own share (glyphSway.ts). Nothing here touches the type's size, place,
// face or colour. Without the preview mode everything is NO_FORCE.

export type Step = 'more' | 'keep' | 'less';

/** Decisions' judgement of the moment. */
export interface StageMoment {
  /** The strong motions: brought out, left to the rules, or held back. */
  strong: Step;
  /** The sway of the type. */
  sway: Step;
  /** The next line to come on is treated as a kime line. */
  kime: boolean;
  /** The theme's own staging (snow, shooting stars); `keep` without a theme. */
  theme: Step;
}

/** How a scene ends on its last line: as it is, letting go, or rising. */
export type SceneClose = 'keep' | 'settle' | 'swell';

/** What a Muse score asks of one line besides its type. */
export interface LineStaging {
  /** The line has the strong motion, or must not have it; null leaves it to the rules (kime.ts). */
  kime: boolean | null;
  close: SceneClose;
}

export interface StageForce {
  /** Multiplies the gain the sway reads the sound at. */
  sway: number;
  /** Multiplies the gain the back reads the sound at. */
  back: number;
  /** Multiplies the back's opacity: never above 1. */
  dim: number;
  /** The back's beat-driven swing is held between these, 1 … REACH_MAX. */
  reachMin: number;
  reachMax: number;
}

export const NO_FORCE: StageForce = { sway: 1, back: 1, dim: 1, reachMin: 1, reachMax: REACH_MAX };

const SWAY: Readonly<Record<Step, number>> = { more: 1.35, keep: 1, less: 0.5 };
const THEME_BACK: Readonly<Record<Step, number>> = { more: 1.3, keep: 1, less: 0.6 };
const THEME_DIM: Readonly<Record<Step, number>> = { more: 1, keep: 1, less: 0.7 };
const CLOSE: Readonly<Record<SceneClose, { gain: number; dim: number }>> = {
  keep: { gain: 1, dim: 1 },
  settle: { gain: 0.6, dim: 0.7 },
  swell: { gain: 1.3, dim: 1 },
};
/** Both voices together never go past these. */
export const FORCE_MIN = 0.4;
export const FORCE_MAX = 1.5;
/** The back is never dimmed below this share. */
export const DIM_MIN = 0.55;
/** The swing of a moment brought out: most of what a surge gives. */
const REACH_PUSHED = 1 + (REACH_MAX - 1) * 0.7;

const held = (value: number) => Math.min(FORCE_MAX, Math.max(FORCE_MIN, value));

export function stageForceOf(moment: StageMoment | null, close: SceneClose): StageForce {
  if (moment === null && close === 'keep') return NO_FORCE;
  const { strong, sway, theme } = moment ?? { strong: 'keep', sway: 'keep', theme: 'keep' };
  const closing = CLOSE[close];
  // Held back wins over a rising close: the sound says it is not the moment.
  const pushed = strong === 'more' || (close === 'swell' && strong !== 'less');
  return {
    sway: held(SWAY[sway] * closing.gain),
    back: held(THEME_BACK[theme] * closing.gain),
    dim: Math.max(DIM_MIN, THEME_DIM[theme] * closing.dim),
    reachMin: pushed ? REACH_PUSHED : 1,
    reachMax: strong === 'less' ? 1 : REACH_MAX,
  };
}

/**
 * Whether a line has the strong motion (the back's answer to its landing and
 * the strong sway): null leaves it to the rules. Decisions holding back goes
 * first, then its "treat as kime", then the score.
 */
export function lineKime(moment: StageMoment | null, promoted: boolean, staging: LineStaging | null): boolean | null {
  if (moment?.strong === 'less') return false;
  if (promoted) return true;
  return staging?.kime ?? null;
}

/** The line's sway once its strong motion is settled. `canStrong`: the setting has a strong sway at all. */
export function kimeSway(sway: LineSway, kime: boolean | null, canStrong: boolean): LineSway {
  if (kime === true && canStrong) return 'strong';
  return kime === false && sway === 'strong' ? 'soft' : sway;
}
