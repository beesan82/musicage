import { INTENSITY_OPTIONS } from '../../settings/intensity';
import { lightBudgetOf, VIZ_GAIN, vizReading } from '../discipline';
import {
  interludeShowsClock,
  planStageVisualizer,
  SYNCED_BACK_OPACITY_SCALE,
  VISUALIZER_KEYS,
  VISUALIZER_PLACE,
} from '../patterns';
import type { VisualizerStage } from '../patterns';
import { isDrawable, rendererFor } from '../registry';

// The setting "演出の強さ" on the back (design spec §9.1, owner's instructions
// of 2026-12-27 and 2026-12-28): `subtle` leaves the back empty, `bold` asks
// for each pattern's larger picture, and every level keeps the light caps.
// The pictures' own numbers are in intensitySteps.test.ts.

const STAGES: VisualizerStage[] = ['clock', 'nameplate', 'sheet', 'synced', 'interlude'];
const SCREENS = [
  { name: 'iPhone SE (375 × 667)', width: 375, height: 667 },
  { name: 'iPhone (390 × 844)', width: 390, height: 844 },
];
const INTENSITIES = INTENSITY_OPTIONS.map(({ value }) => value);

const dimmed = (stage: VisualizerStage, key: (typeof VISUALIZER_KEYS)[number]) =>
  (stage === 'synced' || stage === 'interlude') && VISUALIZER_PLACE[key] === 'back';

describe.each(STAGES)('on the %s stage', (stage) => {
  test('normal is the plan as it was before the setting', () => {
    for (const key of VISUALIZER_KEYS) {
      const plan = planStageVisualizer(stage, key, isDrawable, 'normal');
      expect(plan).toEqual(planStageVisualizer(stage, key, isDrawable));
      expect(plan.opacityScale).toBe(dimmed(stage, key) ? SYNCED_BACK_OPACITY_SCALE : 1);
      expect(plan.gain).toBe(VIZ_GAIN);
      expect(plan.bold).toBe(false);
    }
  });

  test('subtle: nothing at the back, `bars` at the foot in its place, 0.55 × the opacity and 0.7 × the gain', () => {
    for (const key of VISUALIZER_KEYS) {
      const normal = planStageVisualizer(stage, key, isDrawable, 'normal');
      const plan = planStageVisualizer(stage, key, isDrawable, 'subtle');
      expect(plan.key).toBe(normal.place === 'back' ? 'bars' : normal.key);
      expect(plan).toMatchObject({ place: 'foot', clearsLine: false, bold: false });
      expect(plan.opacityScale).toBeCloseTo(0.55, 9);
      expect(plan.gain).toBeCloseTo(1.15 * 0.7, 9);
    }
  });

  test('bold: the same pattern in its larger picture, 1.25 × the opacity held at 1, 1.35 × the gain', () => {
    for (const key of VISUALIZER_KEYS) {
      const normal = planStageVisualizer(stage, key, isDrawable, 'normal');
      const plan = planStageVisualizer(stage, key, isDrawable, 'bold');
      expect(plan).toMatchObject({ key: normal.key, place: normal.place, presence: normal.presence, bold: true });
      expect(plan.opacityScale).toBeCloseTo(dimmed(stage, key) ? 0.75 : 1, 9);
      expect(plan.gain).toBeCloseTo(1.15 * 1.35, 9);
    }
  });

  test.each(SCREENS)('every pattern keeps within its presence’s light caps at every intensity on $name', ({ width, height }) => {
    for (const intensity of INTENSITIES) {
      for (const song of VISUALIZER_KEYS) {
        const plan = planStageVisualizer(stage, song, isDrawable, intensity);
        const renderer = rendererFor(plan.key);
        const plate = plan.presence === 'plate';
        const worst = plan.bold
          ? plate ? renderer.boldPlateBudget : renderer.boldBudget
          : plate ? renderer.plateBudget : renderer.budget;
        const light = lightBudgetOf(
          {
            steadyInk: worst.steadyInk * plan.opacityScale,
            flashArea: worst.flashArea,
            flashInk: worst.flashInk * plan.opacityScale,
          },
          width,
          height,
          plan.presence,
        );
        expect({ intensity, song, ok: light.ok }).toEqual({ intensity, song, ok: true });
        // The opacity caps are kept for the elements at 1; no plan goes over it.
        expect(plan.opacityScale).toBeLessThanOrEqual(1);
      }
    }
  });
});

test('between the lines the clock comes under every pattern in `subtle`, and as before in the other two', () => {
  for (const key of VISUALIZER_KEYS) {
    const foot = VISUALIZER_PLACE[key] === 'foot';
    expect(interludeShowsClock(key, isDrawable, 'subtle')).toBe(true);
    expect(interludeShowsClock(key, isDrawable, 'normal')).toBe(foot);
    expect(interludeShowsClock(key, isDrawable, 'bold')).toBe(foot);
  }
});

test('bold’s gain answers more, but never past the full reach the budgets assume', () => {
  const { gain } = planStageVisualizer('synced', 'ring', isDrawable, 'bold');
  for (let i = 0; i <= 20; i += 1) {
    const band = i / 20;
    expect(vizReading(band, gain)).toBeGreaterThanOrEqual(vizReading(band));
    expect(vizReading(band, gain)).toBeLessThanOrEqual(1);
  }
});
