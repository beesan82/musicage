import { fnv1a } from '../../direction/hash';
import type { PrintArea } from '../../typesetting/layout';
import type { VisualizerBudget, VisualizerPresence } from '../discipline';
import { clamp01 } from '../follow';

const FIELDS = [[0.7, 0.19], [0.28, 0.54], [0.66, 0.79]] as const;
const STRAND_SCALES = [0.84, 0.93, 1.02, 1.12] as const;
const MAX_SCALE = 56;
const SCALE_SHARE = 0.16;
const FLOW_MS = 48_000;
// The setting's `bold`: a fourth field in the empty corner, every field larger
// and carried farther by the drift, in finer lines.
const BOLD_FIELDS = [...FIELDS, [0.22, 0.14]] as const;
const BOLD_MAX_SCALE = 76;
const BOLD_SCALE_SHARE = 0.23;

// Three cubic segments, starting at the long tail and curling inward.
const POINTS = [
  [-1.6, -1.3],
  [-1.5, -0.45], [-0.35, -0.88], [0.37, -0.48],
  [1.12, -0.06], [0.58, 0.87], [-0.13, 0.69],
  [-0.76, 0.53], [-0.57, -0.34], [0.02, -0.16],
] as const;

type Bounds = Pick<PrintArea, 'left' | 'right' | 'top' | 'bottom'>;

export function suminagashiGeometry(seed: number, area: Bounds, bold: boolean = false) {
  const width = area.right - area.left;
  const height = area.bottom - area.top;
  const most = bold ? BOLD_MAX_SCALE : MAX_SCALE;
  const share = bold ? BOLD_SCALE_SHARE : SCALE_SHARE;
  const fields: readonly (readonly [number, number])[] = bold ? BOLD_FIELDS : FIELDS;
  return fields.map(([u, v], index) => {
    const unit = (salt: string) => fnv1a(`suminagashi/${salt}/${index}/${seed}`) / 0x100000000;
    const x = area.left + width * (u + (unit('x') - 0.5) * 0.13);
    const y = area.top + height * (v + (unit('y') - 0.5) * 0.10);
    const size = Math.min(most, width * share, height * share) * (0.72 + 0.28 * unit('size'));
    const angle = 2 * Math.PI * unit('angle');
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const strands = STRAND_SCALES.map((spread, strand) => {
      const scale = size * spread;
      return POINTS.map(([px, py], point) => {
        const localY = py * scale + (strand - 1.5) * size * 0.045;
        const mark = point === 0 ? 'M' : (point - 1) % 3 === 0 ? 'C' : '';
        return `${mark}${x + px * scale * cos - localY * sin},${y + px * scale * sin + localY * cos}`;
      }).join(' ');
    });
    return { x, y, phase: 2 * Math.PI * unit('flow'), strands };
  });
}

/** The drift's pace while there is sound (build 35; 1 whatever the loudness before): at no reading and at full. */
export const SUMINAGASHI_PACE_MIN = 0.5;
export const SUMINAGASHI_PACE_MAX = 5;

/** How fast the water carries the ink for a reading. The drift sums it up, which smooths it. */
export function suminagashiPace(reading: number): number {
  'worklet';
  return SUMINAGASHI_PACE_MIN + (SUMINAGASHI_PACE_MAX - SUMINAGASHI_PACE_MIN) * clamp01(reading);
}

/** A rigid drift keeps the inked area constant throughout the cycle. */
export function suminagashiDrift(phase: number, elapsedMs?: number, bold?: boolean) {
  'worklet';
  const time = elapsedMs ?? 0;
  const angle = phase + 2 * Math.PI * (time % FLOW_MS) / FLOW_MS;
  if (bold === true) return [20 * Math.sin(angle), 28 * Math.cos(angle), 0.3 * Math.sin(angle)] as const;
  return [9 * Math.sin(angle), 13 * Math.cos(angle), 0.16 * Math.sin(angle)] as const;
}

export function suminagashiLook(presence?: VisualizerPresence, bold?: boolean) {
  if (bold === true) {
    return presence === 'plate' ? { strokeWidth: 1, opacity: 0.205 } : { strokeWidth: 0.9, opacity: 0.23 };
  }
  return presence === 'plate' ? { strokeWidth: 1.2, opacity: 0.27 } : { strokeWidth: 0.9, opacity: 0.23 };
}

export function suminagashiBudget(presence?: VisualizerPresence, bold?: boolean): VisualizerBudget {
  const { strokeWidth, opacity } = suminagashiLook(presence, bold);
  const fields = bold === true ? BOLD_FIELDS.length : FIELDS.length;
  const most = bold === true ? BOLD_MAX_SCALE : MAX_SCALE;
  // Each cubic is shorter than its control polygon. Count all strokes at maximum size,
  // including overlaps and clipped portions, and charge one stroke-width disk per path
  // for its two round caps. Round joins are covered by the swept stroke.
  const length = POINTS.slice(1).reduce((sum, [x, y], index) => {
    const [previousX, previousY] = POINTS[index]!;
    return sum + Math.hypot(x - previousX, y - previousY);
  }, 0);
  const caps = Math.PI * (strokeWidth / 2) ** 2;
  const area = fields * STRAND_SCALES.reduce(
    (sum, spread) => sum + length * most * spread * strokeWidth + caps, 0,
  );
  return { steadyInk: area * opacity, flashArea: 0, flashInk: 0 };
}
