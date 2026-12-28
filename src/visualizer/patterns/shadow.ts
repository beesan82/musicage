import type { PrintArea } from '../../typesetting/layout';
import type { VisualizerBudget, VisualizerPresence } from '../discipline';
import { clamp01 } from '../follow';
import type { Box } from '../patterns';
import { LANTERN_REST_LIGHT, lanternWeightedArea } from './lantern';

const MAX_RADIUS_X = 190;
const SHADOW_COUNT = 5;
// The setting's `bold`: more shadows, longer, fanning out wider, over a deeper glow.
const BOLD_SHADOW_COUNT = 8;
const BOLD_LENGTH = 1.5;
const FAN = 0.25;
const BOLD_FAN = 0.5;

type ShadowArea = Pick<PrintArea, 'left' | 'right' | 'top' | 'bottom'>;

export function shadowLook(presence: VisualizerPresence = 'standard', bold: boolean = false) {
  if (bold) {
    return presence === 'plate'
      ? { radiusY: 56, maxOpacity: 0.36, shadowOpacity: 0.55 }
      : { radiusY: 46, maxOpacity: 0.38, shadowOpacity: 0.45 };
  }
  return presence === 'plate'
    ? { radiusY: 42, maxOpacity: 0.46, shadowOpacity: 0.55 }
    : { radiusY: 33, maxOpacity: 0.38, shadowOpacity: 0.45 };
}

/** The projection is fixed for a seed and translated with the type block. */
export function shadowGeometry(seed: number, area: ShadowArea, bounds: Box | null, bold: boolean = false) {
  const count = bold ? BOLD_SHADOW_COUNT : SHADOW_COUNT;
  const fan = bold ? BOLD_FAN : FAN;
  const mixed = Math.imul(seed ^ (seed >>> 16), 0x45d9f3b) >>> 0;
  const angle = 0.72 + 0.26 * (mixed & 0xffff) / 0xffff;
  const length = (150 + 60 * (mixed >>> 16) / 0xffff) * (bold ? BOLD_LENGTH : 1);
  const radiusX = Math.min(MAX_RADIUS_X, (area.right - area.left) / 2);
  const anchor = bounds === null ? null : { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height };
  const horizon = {
    x: anchor?.x ?? (area.left + area.right) / 2,
    y: Math.min(area.bottom, anchor === null ? area.top + (area.bottom - area.top) * 0.64 : anchor.y + 24),
  };
  const paths: string[] = [];
  if (bounds !== null && anchor !== null) {
    const step = bounds.width / count;
    const halfWidth = step * 0.23;
    const dx = Math.cos(angle) * length;
    const dy = Math.sin(angle) * length;
    for (let i = 0; i < count; i += 1) {
      const x = bounds.x + (i + 0.5) * step;
      const tipX = x + dx + (i - (count - 1) / 2) * step * fan;
      paths.push(
        `M ${x - halfWidth} ${anchor.y} L ${x + halfWidth} ${anchor.y} ` +
        `L ${tipX + halfWidth * 0.65} ${anchor.y + dy} L ${tipX - halfWidth * 0.65} ${anchor.y + dy} Z`,
      );
    }
  }
  return { angle, length, anchor, horizon, radiusX, paths };
}

export function shadowOpacity(envelope: number, maxOpacity: number): number {
  'worklet';
  return maxOpacity * (LANTERN_REST_LIGHT + (1 - LANTERN_REST_LIGHT) * clamp01(envelope));
}

export function shadowBudget(presence: VisualizerPresence = 'standard', bold: boolean = false): VisualizerBudget {
  const { radiusY, maxOpacity } = shadowLook(presence, bold);
  // Scaling the lantern's circles into ellipses scales the annuli by ry/rx.
  // The black projection only attenuates the light under source-over blending.
  return {
    steadyInk: lanternWeightedArea(MAX_RADIUS_X) * (radiusY / MAX_RADIUS_X) * maxOpacity,
    flashArea: 0,
    flashInk: 0,
  };
}
