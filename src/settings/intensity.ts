// The setting "演出の強さ" (design spec §7, owner's instruction of
// 2026-12-27): how strongly the back shows and answers, and how often the
// type moves strongly. `normal` is the app as it was before the setting. The
// visualizer reads the two factors below (visualizer/patterns.ts
// planStageVisualizer); how often a strong motion is chosen is the
// director's (direction/ruleBasedDirector.ts).

export type Intensity = 'subtle' | 'normal' | 'bold';

export const DEFAULT_INTENSITY: Intensity = 'normal';

/** What the settings sheet offers, in the order it is laid out. */
export const INTENSITY_OPTIONS: readonly { value: Intensity; label: string }[] = [
  { value: 'subtle', label: '控えめ' },
  { value: 'normal', label: '通常' },
  { value: 'bold', label: '派手' },
];

/** Multiplies the opacity a stage gives its pattern; the result never passes 1 (see planStageVisualizer). */
export const INTENSITY_OPACITY: Readonly<Record<Intensity, number>> = { subtle: 0.55, normal: 1, bold: 1.25 };

/** Multiplies VIZ_GAIN. */
export const INTENSITY_GAIN: Readonly<Record<Intensity, number>> = { subtle: 0.7, normal: 1, bold: 1.35 };

/** Whether a stored value is one of the three. */
export function isIntensity(value: unknown): value is Intensity {
  return INTENSITY_OPTIONS.some((option) => option.value === value);
}
