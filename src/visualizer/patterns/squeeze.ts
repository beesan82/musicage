import { BACK_OPACITY_MAX } from '../discipline';
import type { VisualizerBudget, VisualizerPresence } from '../discipline';

export const SQUEEZE_LINES = 12;
export const SQUEEZE_MAX_WIDTH = 430;
const BAND_RADIUS = 0.2;
const MAX_COMPRESSION = 0.6;
// The setting's `bold`: more rules, and a wider band that presses them closer.
export const SQUEEZE_BOLD_LINES = 20;
const BOLD_BAND_RADIUS = 0.3;
const BOLD_MAX_COMPRESSION = 0.85;

/** The rules across the print area. */
export function squeezeLines(bold?: boolean): number {
  'worklet';
  return bold === true ? SQUEEZE_BOLD_LINES : SQUEEZE_LINES;
}

/** The band's centre in print-area coordinates; null when there is no beat to follow. */
export function squeezeBandAt(nowMs: number, nextBeatAtMs: number, periodMs: number, bold?: boolean): number | null {
  'worklet';
  const radius = bold === true ? BOLD_BAND_RADIUS : BAND_RADIUS;
  if (!Number.isFinite(nowMs) || !Number.isFinite(nextBeatAtMs) || nextBeatAtMs <= 0 ||
      !Number.isFinite(periodMs) || periodMs <= 0) return null;
  const phase = 1 - (nextBeatAtMs - nowMs) / periodMs;
  if (!(phase >= 0 && phase <= 1)) return null;
  // Start and finish outside the print area so successive sweeps meet at rest.
  return 1 + radius - phase * (1 + 2 * radius);
}

/** The two half-gaps at the edges and the full gaps between rules. */
export function squeezeGaps(height: number, band?: number | null, bold?: boolean): number[] {
  'worklet';
  const lines = squeezeLines(bold);
  const radius = bold === true ? BOLD_BAND_RADIUS : BAND_RADIUS;
  const most = bold === true ? BOLD_MAX_COMPRESSION : MAX_COMPRESSION;
  const weights: number[] = [];
  let total = 0;
  for (let i = 0; i <= lines; i++) {
    const margin = i === 0 || i === lines;
    const distance = band == null ? 1 : Math.abs(i / lines - band);
    const compression = distance < radius
      ? most * (1 + Math.cos(Math.PI * distance / radius)) / 2
      : 0;
    const weight = (margin ? 0.5 : 1) * (1 - compression);
    weights.push(weight);
    total += weight;
  }
  const scale = height / total;
  return weights.map((weight) => weight * scale);
}

export function squeezePositions(height: number, band?: number | null, bold?: boolean): number[] {
  'worklet';
  const lines = squeezeLines(bold);
  const gaps = squeezeGaps(height, band, bold);
  const positions: number[] = [];
  let y = 0;
  for (let i = 0; i < lines; i++) {
    y += gaps[i]!;
    positions.push(y);
  }
  return positions;
}

export function squeezeLook(presence?: VisualizerPresence, bold?: boolean) {
  // Twenty rules share the light twelve had: each is thinner and fainter.
  if (bold === true) return presence === 'plate' ? { stroke: 1.5, opacity: 0.44 } : { stroke: 1, opacity: 0.33 };
  return presence === 'plate'
    ? { stroke: 2, opacity: 0.55 }
    : { stroke: 1, opacity: BACK_OPACITY_MAX };
}

export function squeezeBudget(presence?: VisualizerPresence, bold?: boolean): VisualizerBudget {
  const { stroke, opacity } = squeezeLook(presence, bold);
  return {
    steadyInk: SQUEEZE_MAX_WIDTH * squeezeLines(bold) * stroke * opacity,
    flashArea: 0,
    flashInk: 0,
  };
}
