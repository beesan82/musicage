import { fnv1a } from '../../direction/hash';
import type { PrintArea } from '../../typesetting/layout';
import type { VisualizerBudget, VisualizerPresence } from '../discipline';

export const MOIRE_RINGS = 10;
const MAX_GAP = 13;
// The setting's `bold`: more rings (so the fringes spread wider) and a drift
// that makes them travel instead of only breathing.
export const MOIRE_BOLD_RINGS = 13;
const DRIFT = 0.8;
// What a beat adds (0.2 and 1.5 before build 35). The fringes magnify it several times.
const NUDGE = 1.2;
const BOLD_DRIFT = 5;
const BOLD_NUDGE = 3;

/** The rings of each of the two fields. */
export function moireRings(bold: boolean = false): number {
  return bold ? MOIRE_BOLD_RINGS : MOIRE_RINGS;
}

type MoireBounds = Pick<PrintArea, 'left' | 'right' | 'top' | 'bottom'>;

export function moireGeometry(seed: number, area: MoireBounds) {
  const width = area.right - area.left;
  const height = area.bottom - area.top;
  const unit = (salt: string) => fnv1a(`${seed}/moire/${salt}`) / 0x100000000;
  return [
    {
      x: area.left + width * (0.26 + 0.08 * unit('first-x')),
      y: area.top + height * (0.36 + 0.08 * unit('first-y')),
      gap: 10 + unit('first-gap'),
    },
    {
      x: area.left + width * (0.59 + 0.08 * unit('second-x')),
      y: area.top + height * (0.52 + 0.08 * unit('second-y')),
      gap: MAX_GAP - unit('second-gap'),
    },
  ] as const;
}

/** Slow horizontal drift, with a much smaller, zero-ended nudge on the beat grid. */
export function moireOffset(timeMs?: number, nextBeatAtMs?: number, periodMs?: number, bold?: boolean): number {
  'worklet';
  const time = timeMs ?? 0;
  if (!Number.isFinite(time)) return 0;
  const drift = (bold === true ? BOLD_DRIFT : DRIFT) * Math.sin(2 * Math.PI * (time % 12000) / 12000);
  const next = nextBeatAtMs ?? 0;
  const period = periodMs ?? 0;
  if (!Number.isFinite(next) || next <= 0 || !Number.isFinite(period) || period <= 0) return drift;
  const remaining = (next - time) / period;
  if (!(remaining > 0 && remaining < 1)) return drift;
  const nudge = Math.sin(Math.PI * remaining);
  return drift + (bold === true ? BOLD_NUDGE : NUDGE) * nudge * nudge;
}

export function moireLook(presence?: VisualizerPresence, bold?: boolean) {
  if (bold === true) return { strokeWidth: 1, opacity: presence === 'plate' ? 0.128 : 0.12 };
  return presence === 'plate' ? { strokeWidth: 1.25, opacity: 0.17 } : { strokeWidth: 1, opacity: 0.14 };
}

export function moireBudget(presence?: VisualizerPresence, bold?: boolean): VisualizerBudget {
  const { strokeWidth, opacity } = moireLook(presence, bold);
  const rings = moireRings(bold);
  // Count all complete annuli at the larger gap, including overlaps and parts outside the print area.
  const radiusSum = MAX_GAP * rings * (rings + 1) / 2;
  return { steadyInk: 2 * 2 * Math.PI * radiusSum * strokeWidth * opacity, flashArea: 0, flashInk: 0 };
}
