import { BACK_OPACITY_MAX } from '../discipline';
import type { VisualizerBudget, VisualizerPresence } from '../discipline';

export const SQUEEZE_LINES = 12;
export const SQUEEZE_MAX_WIDTH = 430;
const BAND_RADIUS = 0.2;
const MAX_COMPRESSION = 0.6;

/** The band's centre in print-area coordinates; null when there is no beat to follow. */
export function squeezeBandAt(nowMs: number, nextBeatAtMs: number, periodMs: number): number | null {
  'worklet';
  if (!Number.isFinite(nowMs) || !Number.isFinite(nextBeatAtMs) || nextBeatAtMs <= 0 ||
      !Number.isFinite(periodMs) || periodMs <= 0) return null;
  const phase = 1 - (nextBeatAtMs - nowMs) / periodMs;
  if (!(phase >= 0 && phase <= 1)) return null;
  // Start and finish outside the print area so successive sweeps meet at rest.
  return 1 + BAND_RADIUS - phase * (1 + 2 * BAND_RADIUS);
}

/** The two half-gaps at the edges and the full gaps between rules. */
export function squeezeGaps(height: number, band?: number | null): number[] {
  'worklet';
  const weights: number[] = [];
  let total = 0;
  for (let i = 0; i <= SQUEEZE_LINES; i++) {
    const margin = i === 0 || i === SQUEEZE_LINES;
    const distance = band == null ? 1 : Math.abs(i / SQUEEZE_LINES - band);
    const compression = distance < BAND_RADIUS
      ? MAX_COMPRESSION * (1 + Math.cos(Math.PI * distance / BAND_RADIUS)) / 2
      : 0;
    const weight = (margin ? 0.5 : 1) * (1 - compression);
    weights.push(weight);
    total += weight;
  }
  const scale = height / total;
  return weights.map((weight) => weight * scale);
}

export function squeezePositions(height: number, band?: number | null): number[] {
  'worklet';
  const gaps = squeezeGaps(height, band);
  const positions: number[] = [];
  let y = 0;
  for (let i = 0; i < SQUEEZE_LINES; i++) {
    y += gaps[i]!;
    positions.push(y);
  }
  return positions;
}

export function squeezeLook(presence?: VisualizerPresence) {
  return presence === 'plate'
    ? { stroke: 2, opacity: 0.55 }
    : { stroke: 1, opacity: BACK_OPACITY_MAX };
}

export function squeezeBudget(presence?: VisualizerPresence): VisualizerBudget {
  const { stroke, opacity } = squeezeLook(presence);
  return {
    steadyInk: SQUEEZE_MAX_WIDTH * SQUEEZE_LINES * stroke * opacity,
    flashArea: 0,
    flashInk: 0,
  };
}
