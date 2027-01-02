import type { Intensity } from '../../settings/intensity';
import type { VisualizerBudget, VisualizerPresence } from '../discipline';
import { planStageVisualizer, VISUALIZER_KEYS, VISUALIZER_PLACE } from '../patterns';
import type { VisualizerKey, VisualizerStage } from '../patterns';
import { isDrawable, rendererFor } from '../registry';
import {
  planUnderlay,
  stackedLight,
  UNDERLAY_FOOT_SCALE,
  UNDERLAY_OPACITY,
  UNDERLAY_PATTERN,
  underlayOpacityShare,
} from '../underlay';

const STAGES: VisualizerStage[] = ['clock', 'nameplate', 'sheet', 'synced', 'interlude'];
const INTENSITIES: Intensity[] = ['subtle', 'normal', 'bold'];
const SONGS: (VisualizerKey | null)[] = [null, ...VISUALIZER_KEYS];
const SCREENS = [
  { width: 375, height: 667 },
  { width: 390, height: 844 },
];

const budgetAt = (key: VisualizerKey, presence: VisualizerPresence, bold: boolean): VisualizerBudget => {
  const r = rendererFor(key);
  if (presence === 'plate') return bold ? r.boldPlateBudget : r.plateBudget;
  return bold ? r.boldBudget : r.budget;
};

describe('something behind the type answers the music on every stage (2027-01-02)', () => {
  test('with nothing picked, no stage is without a back pattern until the song’s is chosen', () => {
    for (const stage of STAGES) {
      for (const intensity of ['normal', 'bold'] as const) {
        const foot = planStageVisualizer(stage, null, isDrawable, intensity);
        expect(foot.place).toBe('foot');
        expect(planUnderlay(stage, null, null, isDrawable, intensity)).toEqual({ key: UNDERLAY_PATTERN, chosen: false });
      }
    }
    expect(VISUALIZER_PLACE[UNDERLAY_PATTERN]).toBe('back');
  });

  test('the clock and the sheet lay the song’s back pattern under their row, or the stand-in for a foot one', () => {
    for (const stage of ['clock', 'sheet'] as const) {
      for (const key of VISUALIZER_KEYS) {
        expect(planUnderlay(stage, key, null, isDrawable, 'normal')).toEqual(
          VISUALIZER_PLACE[key] === 'back' ? { key, chosen: true } : { key: UNDERLAY_PATTERN, chosen: false },
        );
      }
    }
  });

  test('the owner’s pick goes first; a foot pattern picked leaves the back empty', () => {
    for (const stage of ['clock', 'sheet'] as const) {
      expect(planUnderlay(stage, 'rain', 'snow', isDrawable, 'normal')).toEqual({ key: 'snow', chosen: true });
      expect(planUnderlay(stage, null, 'snow', isDrawable, 'normal')).toEqual({ key: 'snow', chosen: true });
      expect(planUnderlay(stage, 'rain', 'wave', isDrawable, 'normal')).toBeNull();
    }
  });

  test('a stage that draws the song’s pattern has none once it is chosen', () => {
    for (const stage of ['nameplate', 'synced', 'interlude'] as const) {
      for (const key of VISUALIZER_KEYS) expect(planUnderlay(stage, key, null, isDrawable, 'normal')).toBeNull();
    }
  });

  test('subtle has no back pattern anywhere, but always its row at the foot', () => {
    for (const stage of STAGES) {
      for (const song of SONGS) {
        expect(planUnderlay(stage, song, null, isDrawable, 'subtle')).toBeNull();
        expect(planStageVisualizer(stage, song, isDrawable, 'subtle').place).toBe('foot');
      }
    }
  });

  test('a pattern without a renderer is not laid under anything', () => {
    expect(planUnderlay('clock', 'snow', null, (k) => k !== 'snow', 'normal')).toEqual({ key: UNDERLAY_PATTERN, chosen: false });
    expect(planUnderlay('clock', null, null, () => false, 'normal')).toBeNull();
  });
});

describe('the two patterns together keep the brightness discipline', () => {
  test.each(SCREENS)('every stage, song and setting, on $width × $height', ({ width, height }) => {
    for (const stage of STAGES) {
      for (const intensity of INTENSITIES) {
        for (const song of SONGS) {
          const plan = planStageVisualizer(stage, song, isDrawable, intensity);
          const under = planUnderlay(stage, song, null, isDrawable, intensity);
          if (under === null) continue;
          const foot = budgetAt(plan.key, plan.presence, plan.bold);
          const back = budgetAt(under.key, plan.presence, plan.bold);
          const footScale = plan.opacityScale * UNDERLAY_FOOT_SCALE[stage];
          const share = underlayOpacityShare(
            stage, foot, footScale, back, plan.presence, intensity, width, height,
          );
          const where = `${stage}/${intensity}/${String(song)}`;
          // It is there to be seen, and never above its pattern's own opacity cap.
          expect({ where, seen: share > 0.2, capped: share <= 1 }).toEqual({ where, seen: true, capped: true });
          const light = stackedLight(foot, footScale, back, share - 1e-9, plan.presence, width, height);
          expect({ where, ok: light.ok }).toEqual({ where, ok: true });
        }
      }
    }
  });

  test('bold’s stand-in gives no less light than normal’s on any stage', () => {
    for (const { width, height } of SCREENS) {
      for (const stage of STAGES) {
        const light = (['normal', 'bold'] as const).map((intensity) => {
          const plan = planStageVisualizer(stage, null, isDrawable, intensity);
          const back = budgetAt(UNDERLAY_PATTERN, plan.presence, plan.bold);
          const foot = budgetAt(plan.key, plan.presence, plan.bold);
          const footScale = plan.opacityScale * UNDERLAY_FOOT_SCALE[stage];
          return (
            back.steadyInk *
            underlayOpacityShare(stage, foot, footScale, back, plan.presence, intensity, width, height)
          );
        });
        expect({ stage, ok: light[1]! >= light[0]! }).toEqual({ stage, ok: true });
      }
    }
  });

  test('the sheet’s is the faintest: the lyrics stand in front of it', () => {
    for (const stage of STAGES) expect(UNDERLAY_OPACITY.sheet).toBeLessThanOrEqual(UNDERLAY_OPACITY[stage]);
    expect(UNDERLAY_OPACITY.sheet).toBe(0.35);
  });

  test('a back pattern that alone would pass a cap gets only the room the foot one leaves', () => {
    const screen = 390 * 844;
    const foot = { steadyInk: (2 * screen) / 255, flashArea: 0, flashInk: 0 };
    const heavy = { steadyInk: (10 * screen) / 255, flashArea: 0, flashInk: 0 };
    expect(underlayOpacityShare('clock', foot, 1, heavy, 'standard', 'normal', 390, 844)).toBeCloseTo(0.1, 6);
    // Two flashes over more of the screen than one may touch: none at all.
    const wide = { steadyInk: 0, flashArea: screen * 0.08, flashInk: 1 };
    expect(underlayOpacityShare('clock', wide, 1, wide, 'standard', 'normal', 390, 844)).toBe(0);
  });
});
