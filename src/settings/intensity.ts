// The setting "演出の強さ" (design spec §7, owner's instruction of
// 2026-12-27 and 2026-12-28): three pictures, not one at three strengths.
// `normal` is the app as it was before the setting. `subtle` has no back
// pattern, only the row at the foot; `bold` draws every pattern larger, denser
// or moving wider (`bold` in visualizer/patterns.ts planStageVisualizer, the
// numbers in each pattern's file), sets more lines in xl and moves more of
// them strongly (direction/ruleBasedDirector.ts). The two factors below come
// on top.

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
