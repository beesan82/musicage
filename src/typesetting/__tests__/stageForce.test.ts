import { REACH_MAX } from '../../visualizer/link';
import { DIM_MIN, FORCE_MAX, FORCE_MIN, kimeSway, lineKime, NO_FORCE, stageForceOf } from '../stageForce';
import type { SceneClose, StageMoment, Step } from '../stageForce';

const KEEP: StageMoment = { strong: 'keep', sway: 'keep', kime: false, theme: 'keep' };
const STEPS: readonly Step[] = ['more', 'keep', 'less'];
const CLOSES: readonly SceneClose[] = ['keep', 'settle', 'swell'];

test('nothing said, or only `keep`, is the stage as it was', () => {
  expect(stageForceOf(null, 'keep')).toBe(NO_FORCE);
  expect(stageForceOf(KEEP, 'keep')).toEqual(NO_FORCE);
});

test('every combination stays inside the caps; the back is never made brighter', () => {
  for (const strong of STEPS) {
    for (const sway of STEPS) {
      for (const theme of STEPS) {
        for (const close of CLOSES) {
          const force = stageForceOf({ strong, sway, theme, kime: true }, close);
          for (const gain of [force.sway, force.back]) {
            expect(gain).toBeGreaterThanOrEqual(FORCE_MIN);
            expect(gain).toBeLessThanOrEqual(FORCE_MAX);
          }
          expect(force.dim).toBeGreaterThanOrEqual(DIM_MIN);
          expect(force.dim).toBeLessThanOrEqual(1);
          expect(force.reachMin).toBeGreaterThanOrEqual(1);
          expect(force.reachMin).toBeLessThanOrEqual(force.reachMax);
          expect(force.reachMax).toBeLessThanOrEqual(REACH_MAX);
        }
      }
    }
  }
});

test('each answer moves its own part, the way it says', () => {
  expect(stageForceOf({ ...KEEP, sway: 'more' }, 'keep').sway).toBeGreaterThan(1);
  expect(stageForceOf({ ...KEEP, sway: 'less' }, 'keep').sway).toBeLessThan(1);
  expect(stageForceOf({ ...KEEP, theme: 'more' }, 'keep').back).toBeGreaterThan(1);
  expect(stageForceOf({ ...KEEP, theme: 'less' }, 'keep')).toMatchObject({ sway: 1, reachMin: 1 });
  expect(stageForceOf({ ...KEEP, theme: 'less' }, 'keep').dim).toBeLessThan(1);
  expect(stageForceOf({ ...KEEP, strong: 'more' }, 'keep').reachMin).toBeGreaterThan(1);
  expect(stageForceOf({ ...KEEP, strong: 'less' }, 'swell')).toMatchObject({ reachMin: 1, reachMax: 1 });
  expect(stageForceOf(null, 'settle').back).toBeLessThan(1);
  expect(stageForceOf(null, 'swell').back).toBeGreaterThan(1);
});

test('who says whether a line has the strong motion: held back, then promoted, then the score, then the rules', () => {
  const scored = { kime: false, close: 'keep' } as const;
  expect(lineKime({ ...KEEP, strong: 'less' }, true, { ...scored, kime: true })).toBe(false);
  expect(lineKime(KEEP, true, scored)).toBe(true);
  expect(lineKime(KEEP, false, scored)).toBe(false);
  expect(lineKime(null, false, null)).toBeNull();
});

test('the sway follows it, and `subtle` never gets the strong one', () => {
  expect(kimeSway('soft', true, true)).toBe('strong');
  expect(kimeSway('soft', true, false)).toBe('soft');
  expect(kimeSway('strong', false, true)).toBe('soft');
  expect(kimeSway('strong', null, true)).toBe('strong');
  expect(kimeSway('none', false, true)).toBe('none');
});
