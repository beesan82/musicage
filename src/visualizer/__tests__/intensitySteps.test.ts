import { meterLook, meterRuleCount } from '../../typesetting/bandMeter';
import {
  BACK_OPACITY_MAX,
  FOOT_OPACITY_MAX,
  PLATE_BACK_OPACITY_MAX,
  PLATE_FOOT_OPACITY_MAX,
} from '../discipline';
import type { VisualizerPresence } from '../discipline';
import { VISUALIZER_KEYS, VISUALIZER_PLACE } from '../patterns';
import type { VisualizerKey } from '../patterns';
import { fogLayers, fogLook } from '../patterns/fog';
import { landscapeContours, landscapeLook, landscapeRockSlots } from '../patterns/landscape';
import { lanternLook } from '../patterns/lantern';
import { meteorLength, meteorLook, meteorSlots } from '../patterns/meteor';
import { moireLook, moireOffset, moireRings } from '../patterns/moire';
import { moonpathCount, moonpathLook, moonpathRowCount } from '../patterns/moonpath';
import { rainLook, rainShape, rainSlots } from '../patterns/rain';
import { ringLook, ringRuleLength, ringRules } from '../patterns/ring';
import { RIPPLE_LIFE_MS, rippleLook, rippleRadius } from '../patterns/ripple';
import { shadowGeometry, shadowLook } from '../patterns/shadow';
import { snowCount, snowLook, snowRadius } from '../patterns/snow';
import { squeezeGaps, squeezeLines, squeezeLook } from '../patterns/squeeze';
import { stippleLook } from '../patterns/stipple';
import { stringsCount, stringsLook } from '../patterns/strings';
import { suminagashiDrift, suminagashiGeometry, suminagashiLook } from '../patterns/suminagashi';
import { tatewakuAmplitude, tatewakuLook } from '../patterns/tatewaku';
import { waveLook } from '../patterns/wave';

// The setting's `normal` and `bold` are two pictures, not one at two strengths
// (design spec §9.1, owner's instruction of 2026-12-28). Every number here is
// read from the function the pattern's renderer draws with.
// `PATTERN_STEPS=1 npx jest visualizer/__tests__/intensitySteps --watchman=false`
// prints the table.

const AREA = { left: 24, right: 366, top: 75, bottom: 605 };
const TITLE = { x: 100, y: 250, width: 180, height: 60 };
const SEED = 17;
const PRESENCES: readonly VisualizerPresence[] = ['standard', 'plate'];

type Read = (presence: VisualizerPresence, bold: boolean) => number;
/** What is counted or measured, how it is read, and `normal → bold` at each presence. */
type Step = [what: string, read: Read, standard: [number, number], plate: [number, number]];

/** The widest gap between two rules while the band stands in the middle, against the narrowest. */
const squeezeContrast: Read = (_presence, bold) => {
  const gaps = squeezeGaps(500, 0.5, bold).slice(1, -1);
  return Math.max(...gaps) / Math.min(...gaps);
};

const STEPS: Readonly<Record<VisualizerKey, readonly Step[]>> = {
  bars: [['罫の本数', (_p, b) => meterRuleCount('bars', b), [24, 36], [24, 36]]],
  'bars-bold': [['罫の本数', (_p, b) => meterRuleCount('bars-bold', b), [48, 64], [48, 64]]],
  wave: [
    ['線の本数', (p, b) => waveLook(p, b).lines.length, [3, 5], [3, 5]],
    ['最後の線の遅れ', (p, b) => waveLook(p, b).lines.at(-1)!.lag, [4, 12], [4, 12]],
  ],
  ripple: [['最大半径 px', (_p, b) => rippleRadius(RIPPLE_LIFE_MS, 1000, b), [230, 342], [230, 342]]],
  rain: [
    ['同時の雫', (_p, b) => rainSlots(b), [4, 6], [4, 6]],
    ['雫の半径 px', (p, b) => rainLook(p, b).dropRadius, [2, 3.2], [2, 3.2]],
    ['落下 px', (_p, b) => rainShape(0, b).lift, [18, 36], [18, 36]],
  ],
  lantern: [['最大半径 px', (p, b) => lanternLook(p, b).maxRadius, [60, 84], [65, 88]]],
  stipple: [['点の最大半径 px', (p, b) => stippleLook(p, b).rMax, [2.5, 3.3], [3, 4]]],
  squeeze: [['罫の本数', (_p, b) => squeezeLines(b), [12, 20], [12, 20]]],
  tatewaku: [['最大の振れ（列幅100）', (_p, b) => tatewakuAmplitude(1, 1, 100, b), [32, 42], [32, 42]]],
  ring: [
    ['罫の本数', (_p, b) => ringRules(b), [64, 80], [64, 80]],
    ['罫の最大の長さ（径300）', (_p, b) => ringRuleLength(1, 1, 300, b), [39, 54], [39, 54]],
  ],
  landscape: [
    ['等高線', (_p, b) => landscapeContours(b), [7, 10], [7, 10]],
    ['岩', (_p, b) => landscapeRockSlots(b), [3, 5], [3, 5]],
  ],
  moire: [
    ['一組の輪', (_p, b) => moireRings(b), [10, 13], [10, 13]],
    // A quarter of the 12 s cycle, with no beat known: the drift at its widest.
    ['揺れ px', (_p, b) => moireOffset(3000, undefined, undefined, b), [0.8, 5], [0.8, 5]],
  ],
  suminagashi: [
    ['渦', (_p, b) => suminagashiGeometry(SEED, AREA, b).length, [3, 4], [3, 4]],
    ['横の流れ px', (_p, b) => suminagashiDrift(Math.PI / 2, 0, b)[0], [9, 20], [9, 20]],
  ],
  shadow: [
    ['影の本数', (_p, b) => shadowGeometry(SEED, AREA, TITLE, b).paths.length, [5, 8], [5, 8]],
    ['灯りの縦半径 px', (p, b) => shadowLook(p, b).radiusY, [33, 46], [42, 56]],
  ],
  strings: [['弦の本数', (_p, b) => stringsCount(b), [13, 19], [13, 19]]],
  snow: [
    ['雪片', (_p, b) => snowCount(b), [16, 24], [16, 24]],
    ['最大半径 px', (_p, b) => snowRadius(1, b), [24, 30], [24, 30]],
  ],
  fog: [
    ['帯', (p, b) => fogLayers(SEED, AREA, p, b).length, [4, 6], [4, 6]],
    ['最も速い帯 px/s', (p, b) => Math.abs(fogLayers(SEED, AREA, p, b).at(-1)!.banks[0]!.speed), [14, 24], [14, 24]],
  ],
  moonpath: [
    ['光の段', (_p, b) => moonpathRowCount(b), [24, 34], [24, 34]],
    ['裾の破片', (_p, b) => moonpathCount(1, b), [5, 7], [5, 7]],
  ],
  meteor: [
    ['同時の流星', (_p, b) => meteorSlots(b), [8, 12], [8, 12]],
    ['筋の長さ px', (_p, b) => meteorLength(b), [96, 140], [96, 140]],
  ],
};

const at = (presence: VisualizerPresence, step: Step) => (presence === 'plate' ? step[3] : step[2]);

test('the table, when asked for', () => {
  const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env;
  if (env?.PATTERN_STEPS === '1') {
    const rows = VISUALIZER_KEYS.flatMap((key) =>
      STEPS[key].map(
        ([what, read]) =>
          `${key} ${what}: ${PRESENCES.map((p) => `${p} ${read(p, false)} → ${read(p, true)}`).join(', ')}`,
      ),
    );
    console.log(rows.join('\n'));
  }
  expect(Object.keys(STEPS).sort()).toEqual([...VISUALIZER_KEYS].sort());
});

describe.each(PRESENCES)('at %s presence', (presence) => {
  test.each(VISUALIZER_KEYS)('%s: `normal` keeps its numbers, `bold` has its own', (key) => {
    for (const step of STEPS[key]) {
      const [, read] = step;
      const [normal, bold] = at(presence, step);
      expect(read(presence, false)).toBeCloseTo(normal, 6);
      expect(read(presence, true)).toBeCloseTo(bold, 6);
    }
  });

  test.each(VISUALIZER_KEYS)('%s: no number falls under `bold`, and one grows by 3 in 10 or more', (key) => {
    const ratios = STEPS[key].map(([, read]) => read(presence, true) / read(presence, false));
    for (const ratio of ratios) expect(ratio).toBeGreaterThan(1);
    expect(Math.max(...ratios)).toBeGreaterThanOrEqual(1.3 - 1e-9);
  });
});

test('`squeeze`: the pressed band stands out more under `bold`', () => {
  expect(squeezeContrast('plate', true)).toBeGreaterThan(squeezeContrast('plate', false) * 1.5);
});

// The opacity caps (§9.1, §9.6) are kept by the elements themselves, in both pictures.
const OPACITIES: Readonly<Record<VisualizerKey, (presence: VisualizerPresence, bold: boolean) => readonly number[]>> = {
  bars: (p, b) => [meterLook('bars', p, b).opacity],
  'bars-bold': (p, b) => [meterLook('bars-bold', p, b).opacity],
  wave: (p, b) => waveLook(p, b).lines.map((line) => line.opacity),
  ripple: (p) => [rippleLook(p).opacity, rippleLook(p).stillOpacity],
  rain: (p, b) => [rainLook(p, b).opacity],
  lantern: (p, b) => [lanternLook(p, b).maxOpacity],
  stipple: (p, b) => [stippleLook(p, b).opacity],
  squeeze: (p, b) => [squeezeLook(p, b).opacity],
  tatewaku: (p, b) => [tatewakuLook(p, b).opacity],
  ring: (p, b) => [ringLook(p, b).opacity],
  // One look for both pictures.
  landscape: (p) => {
    const look = landscapeLook(p);
    return [look.contourOpacityMin, look.contourOpacityMax, look.rayOpacity, look.horizonOpacity, ...look.ridgeOpacities];
  },
  moire: (p, b) => [moireLook(p, b).opacity],
  suminagashi: (p, b) => [suminagashiLook(p, b).opacity],
  shadow: (p, b) => [shadowLook(p, b).maxOpacity, shadowLook(p, b).shadowOpacity],
  strings: (p, b) => [stringsLook(p, b).opacity, stringsLook(p, b).peak, stringsLook(p, b).nodeOpacity],
  snow: (p, b) => [snowLook(p, b).far, snowLook(p, b).near],
  fog: (p, b) => [fogLook(p, b).far, fogLook(p, b).near, fogLook(p, b).moon],
  moonpath: (p, b) => [moonpathLook(p, b).head, moonpathLook(p, b).foot],
  meteor: (p, b) => [meteorLook(p, b).head, meteorLook(p, b).tail],
};

describe.each([
  ['standard', false],
  ['standard', true],
  ['plate', false],
  ['plate', true],
] as const)('opacity caps at %s presence, bold %s', (presence, bold) => {
  test.each(VISUALIZER_KEYS)('%s', (key) => {
    const foot = presence === 'plate' ? PLATE_FOOT_OPACITY_MAX : FOOT_OPACITY_MAX;
    const back = presence === 'plate' ? PLATE_BACK_OPACITY_MAX : BACK_OPACITY_MAX;
    const opacities = OPACITIES[key](presence, bold);
    expect(opacities.length).toBeGreaterThan(0);
    for (const opacity of opacities) {
      expect(opacity).toBeGreaterThan(0);
      expect(opacity).toBeLessThanOrEqual(VISUALIZER_PLACE[key] === 'foot' ? foot : back);
    }
  });
});
