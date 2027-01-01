import type { VisualizerBudget, VisualizerPresence } from '../discipline';
import { bandTarget, clamp01, follow } from '../follow';

/** How soon the light follows the sound, ms (850 before build 35). The shadow's lamp shares it. */
export const LANTERN_TAU_MS = 300;
export const LANTERN_REST_LIGHT = 0.26;

// The narrow cream core falls off into an amber halo. Keep the alpha stops
// here so the budget uses the same profile as the renderer.
const STOPS = [
  { position: 0, rgb: '255, 224, 166', alpha: 1 },
  { position: 0.12, rgb: '255, 181, 81', alpha: 0.42 },
  { position: 0.4, rgb: '241, 130, 40', alpha: 0.1 },
  { position: 1, rgb: '218, 93, 25', alpha: 0 },
];
export const LANTERN_COLORS = STOPS.map(({ rgb, alpha }) => `rgba(${rgb}, ${alpha})`);
export const LANTERN_POSITIONS = STOPS.map(({ position }) => position);

export function lanternLook(presence: VisualizerPresence = 'standard', bold: boolean = false) {
  // The halo draws in far when the song is quiet (build 35); its widest, and so
  // the light budget, is as before.
  // The setting's `bold`: a wider halo, still within a tenth of the smallest screen.
  if (bold) {
    return presence === 'plate'
      ? { minRadius: 34, maxRadius: 88, maxOpacity: 0.48 }
      : { minRadius: 30, maxRadius: 84, maxOpacity: 0.4 };
  }
  return presence === 'plate'
    ? { minRadius: 26, maxRadius: 65, maxOpacity: 0.52 }
    : { minRadius: 22, maxRadius: 60, maxOpacity: 0.4 };
}

/** Mix close seeds before converting them to a phase. */
function lanternPhase(seed: number): number {
  'worklet';
  const mixed = Math.imul(seed ^ (seed >>> 16), 0x45d9f3b) >>> 0;
  return (mixed / 0x1_0000_0000) * 2 * Math.PI;
}

/** The light's normalized strength, also shared by the halo's radius. */
export function lanternLight(seed: number, timeMs: number, envelope: number): number {
  'worklet';
  const t = Number.isFinite(timeMs) ? timeMs : 0;
  const phase = lanternPhase(seed);
  const breath = 0.08 * Math.sin(t / 960 + phase) + 0.04 * Math.sin(t / 1710 - phase * 2);
  return LANTERN_REST_LIGHT + clamp01(envelope) * (0.62 + breath);
}

interface LanternInput {
  energy: number;
  pulse: number;
  confidence: number;
  silence: number;
  gain: number;
}

/** Even a full beat enters through the slow follower, with no flash layer. */
export function lanternEnvelope(current: number, input: LanternInput, dtMs: number): number {
  'worklet';
  const energy = bandTarget(input.energy, input.silence, input.gain);
  const beat = input.silence >= 0.5 ? 0 : clamp01(input.pulse) * clamp01(input.confidence);
  return follow(current, energy + (1 - energy) * 0.14 * beat, dtMs, LANTERN_TAU_MS);
}

/** Upper bound each annulus by its inner alpha, assuming white on black. */
export function lanternWeightedArea(radius: number): number {
  let weightedArea = 0;
  for (let i = 1; i < STOPS.length; i += 1) {
    const inner = STOPS[i - 1]!;
    const outer = STOPS[i]!;
    weightedArea += (outer.position ** 2 - inner.position ** 2) * inner.alpha;
  }
  return Math.PI * radius ** 2 * weightedArea;
}

export function lanternBudget(presence: VisualizerPresence = 'standard', bold: boolean = false): VisualizerBudget {
  const { maxRadius, maxOpacity } = lanternLook(presence, bold);
  return {
    steadyInk: lanternWeightedArea(maxRadius) * maxOpacity,
    flashArea: 0,
    flashInk: 0,
  };
}
