import {
  METER_BASE_HEIGHT,
  METER_BOLD_RULE_COUNT,
  METER_MAX_HEIGHT,
  METER_OPACITY,
  METER_PEAK_GAP,
  METER_PEAK_HEIGHT,
  METER_RULE_COUNT,
  METER_RULE_WIDTH,
  METER_TAU_MS,
  PLATE_METER_MAX_HEIGHT,
  PLATE_METER_PEAK_HEIGHT,
  PLATE_METER_RULE_WIDTH,
  footBandHeight,
  meterBudget,
  meterFollow,
  meterLook,
  meterPeakTop,
  meterRuleHeight,
  meterRuleX,
} from '../../typesetting/bandMeter';
import {
  BACK_OPACITY_MAX,
  FLASH_AREA_MAX_FRACTION,
  FLASH_LIGHT_MAX_255,
  FOOT_OPACITY_MAX,
  lightBudgetOf,
  PLATE_BACK_OPACITY_MAX,
  PLATE_FOOT_OPACITY_MAX,
  PLATE_STEADY_LIGHT_MAX_255,
  STEADY_LIGHT_MAX_255,
  steadyLightMax,
} from '../discipline';
import {
  LANDSCAPE_CONTOUR_OPACITY_MAX,
  LANDSCAPE_STROKE,
  landscapeBudget,
  landscapeContour,
  landscapeLook,
} from '../patterns/landscape';
import {
  RIPPLE_FLASH_MS,
  RIPPLE_LIFE_MS,
  RIPPLE_OPACITY,
  RIPPLE_STILL_OPACITY,
  RIPPLE_STROKE,
  rippleBudget,
  rippleFlashOpacity,
  rippleLook,
  rippleOpacity,
} from '../patterns/ripple';
import { stippleBudget } from '../patterns/stipple';
import {
  WAVE_LINES,
  WAVE_PLATE_LINES,
  WAVE_SAMPLES,
  WAVE_SLOPE_MAX,
  WAVE_SPAN,
  waveBudget,
  waveEmptyHistory,
  waveLook,
  wavePoints,
  wavePush,
} from '../patterns/wave';
import { PATTERN_RENDERERS } from '../registry';

// The nameplate's stronger look (design spec §9.6, 2026-12-05): every drawn
// pattern has a `plate` look that is darker, thicker and (at the foot) taller
// than its standard one, and still inside the nameplate's own caps.

// The smallest and a common current iPhone screen, in points (as discipline.test).
const SCREENS = [
  { name: 'iPhone SE (375 × 667)', width: 375, height: 667 },
  { name: 'iPhone (390 × 844)', width: 390, height: 844 },
];
const FRAME_MS = 1000 / 60;

describe('the nameplate’s caps', () => {
  test('the spec’s numbers: foot 0.85, back 0.6, steady +6/255; the standard caps are untouched', () => {
    expect(PLATE_FOOT_OPACITY_MAX).toBe(0.85);
    expect(PLATE_BACK_OPACITY_MAX).toBe(0.6);
    expect(PLATE_STEADY_LIGHT_MAX_255).toBe(6);
    expect(FOOT_OPACITY_MAX).toBe(0.7);
    expect(BACK_OPACITY_MAX).toBe(0.45);
    expect(STEADY_LIGHT_MAX_255).toBe(3);
    expect(steadyLightMax()).toBe(3);
    expect(steadyLightMax('standard')).toBe(3);
    expect(steadyLightMax('plate')).toBe(6);
  });

  test('stronger than the standard caps, and still not a solid ink (the title stays the darkest thing)', () => {
    expect(PLATE_FOOT_OPACITY_MAX).toBeGreaterThan(FOOT_OPACITY_MAX);
    expect(PLATE_BACK_OPACITY_MAX).toBeGreaterThan(BACK_OPACITY_MAX);
    expect(PLATE_FOOT_OPACITY_MAX).toBeLessThan(1);
    // A back pattern passes behind the title: it keeps well under the title's ink.
    expect(PLATE_BACK_OPACITY_MAX).toBeLessThanOrEqual(0.6);
  });

  test('lightBudgetOf judges the steady light by the presence; the flash caps are the same for both', () => {
    const screen = 390 * 844;
    const steady = (per255: number) => ({ steadyInk: (screen * per255) / 255, flashArea: 0, flashInk: 0 });
    expect(lightBudgetOf(steady(5), 390, 844).ok).toBe(false);
    expect(lightBudgetOf(steady(5), 390, 844, 'standard').ok).toBe(false);
    expect(lightBudgetOf(steady(5), 390, 844, 'plate').ok).toBe(true);
    expect(lightBudgetOf(steady(6.5), 390, 844, 'plate').ok).toBe(false);
    // A flash over the caps fails on the nameplate too.
    const flash = { steadyInk: 0, flashArea: screen * 0.01, flashInk: (screen * 2.5) / 255 };
    expect(lightBudgetOf(flash, 390, 844, 'plate').ok).toBe(false);
    expect(lightBudgetOf({ steadyInk: 0, flashArea: screen * 0.11, flashInk: 1 }, 390, 844, 'plate').ok).toBe(false);
  });

  test.each(SCREENS)('every registered pattern’s nameplate look keeps within the nameplate’s caps on $name', ({ width, height }) => {
    const entries = Object.entries(PATTERN_RENDERERS);
    expect(entries.length).toBeGreaterThanOrEqual(5);
    for (const [key, renderer] of entries) {
      // The picture as it is, and the larger one of the setting's `bold`.
      for (const budget of [renderer!.plateBudget, renderer!.boldPlateBudget]) {
        const light = lightBudgetOf(budget, width, height, 'plate');
        expect(light.steady255).toBeLessThanOrEqual(PLATE_STEADY_LIGHT_MAX_255);
        expect(light.flash255).toBeLessThanOrEqual(FLASH_LIGHT_MAX_255);
        expect(light.flashFraction).toBeLessThanOrEqual(FLASH_AREA_MAX_FRACTION);
        expect({ key, ok: light.ok }).toEqual({ key, ok: true });
      }
    }
  });

  test('every registered pattern is really stronger on the nameplate: more ink than its standard look', () => {
    for (const [key, renderer] of Object.entries(PATTERN_RENDERERS)) {
      expect({ key, more: renderer!.plateBudget.steadyInk > renderer!.budget.steadyInk * 1.5 }).toEqual({ key, more: true });
      // A pattern that does not flash on other stages does not start to on the nameplate.
      if (renderer!.budget.flashArea === 0) expect(renderer!.plateBudget.flashArea).toBe(0);
    }
  });

  test('the registry’s nameplate budgets are the patterns’ own', () => {
    expect(PATTERN_RENDERERS.bars!.plateBudget).toEqual(meterBudget('bars', 'plate'));
    expect(PATTERN_RENDERERS['bars-bold']!.plateBudget).toEqual(meterBudget('bars-bold', 'plate'));
    expect(PATTERN_RENDERERS.wave!.plateBudget).toEqual(waveBudget(undefined, 'plate'));
    expect(PATTERN_RENDERERS.ripple!.plateBudget).toEqual(rippleBudget('plate'));
    expect(PATTERN_RENDERERS.stipple!.plateBudget).toEqual(stippleBudget('plate'));
    expect(PATTERN_RENDERERS.stipple!.budget).toEqual(stippleBudget());
    expect(PATTERN_RENDERERS.landscape!.plateBudget).toEqual(landscapeBudget(undefined, undefined, 'plate'));
  });
});

describe('the band meter on the nameplate (`bars`, `bars-bold`)', () => {
  test('the standard look is the row as it always was', () => {
    for (const variant of ['bars', 'bars-bold'] as const) {
      expect(meterLook(variant)).toEqual({
        maxHeight: METER_MAX_HEIGHT,
        ruleWidth: METER_RULE_WIDTH,
        peakHeight: METER_PEAK_HEIGHT,
        opacity: METER_OPACITY,
      });
      expect(meterLook(variant, 'standard')).toEqual(meterLook(variant));
    }
    expect(footBandHeight()).toBe(METER_MAX_HEIGHT);
    expect(footBandHeight('standard')).toBe(36);
  });

  test('`bars` on the nameplate: darker (0.85), thicker (4 px), taller (56 px)', () => {
    expect(meterLook('bars', 'plate')).toEqual({ maxHeight: 56, ruleWidth: 4, peakHeight: 3, opacity: 0.85 });
    expect(PLATE_METER_MAX_HEIGHT).toBe(56);
    expect(PLATE_METER_RULE_WIDTH).toBe(4);
    expect(PLATE_METER_PEAK_HEIGHT).toBe(3);
    expect(footBandHeight('plate')).toBe(56);
  });

  test('`bars-bold` on the nameplate: the same band and ink, its 48 rules still 2 px, a taller tick', () => {
    expect(meterLook('bars-bold', 'plate')).toEqual({ maxHeight: 56, ruleWidth: 2, peakHeight: 3, opacity: 0.85 });
    // 48 rules of 4 px would pass the nameplate's steady cap on the smallest screen.
    const wide = METER_BOLD_RULE_COUNT * PLATE_METER_RULE_WIDTH * PLATE_METER_MAX_HEIGHT * PLATE_FOOT_OPACITY_MAX;
    expect((255 * wide) / (375 * 667)).toBeGreaterThan(PLATE_STEADY_LIGHT_MAX_255);
  });

  test('the travel is 1.6 × the standard row’s: 53 px against 33', () => {
    const standard = METER_MAX_HEIGHT - METER_BASE_HEIGHT;
    const plate = PLATE_METER_MAX_HEIGHT - METER_BASE_HEIGHT;
    expect(standard).toBe(33);
    expect(plate).toBe(53);
    expect(plate / standard).toBeGreaterThan(1.5);
  });

  test('a rule in the taller band: the same printed base in silence, the band’s height at full reach, clamped', () => {
    expect(meterRuleHeight(0, 1, PLATE_METER_MAX_HEIGHT)).toBe(METER_BASE_HEIGHT);
    expect(meterRuleHeight(1, 1, PLATE_METER_MAX_HEIGHT)).toBe(PLATE_METER_MAX_HEIGHT);
    expect(meterRuleHeight(0.5, 1, PLATE_METER_MAX_HEIGHT)).toBeCloseTo(METER_BASE_HEIGHT + 53 / 2, 9);
    for (const broken of [Number.NaN, Infinity, -Infinity, 7, -3]) {
      const h = meterRuleHeight(broken, 1, PLATE_METER_MAX_HEIGHT);
      expect(h).toBeGreaterThanOrEqual(METER_BASE_HEIGHT);
      expect(h).toBeLessThanOrEqual(PLATE_METER_MAX_HEIGHT);
    }
    // Without a height it is the standard row's, as before.
    expect(meterRuleHeight(1, 1)).toBe(METER_MAX_HEIGHT);
  });

  test('the wider rules still span the row edge to edge, none past its right edge', () => {
    const x = 24;
    const width = 342;
    expect(meterRuleX(0, METER_RULE_COUNT, x, width, PLATE_METER_RULE_WIDTH)).toBe(x);
    expect(meterRuleX(METER_RULE_COUNT - 1, METER_RULE_COUNT, x, width, PLATE_METER_RULE_WIDTH) + PLATE_METER_RULE_WIDTH).toBeCloseTo(
      x + width,
      9,
    );
    // The gap between two 4 px rules stays wider than a rule: a row of rules, not a block.
    const pitch = meterRuleX(1, METER_RULE_COUNT, x, width, PLATE_METER_RULE_WIDTH) - x;
    expect(pitch - PLATE_METER_RULE_WIDTH).toBeGreaterThan(PLATE_METER_RULE_WIDTH);
    // Without a width it is the standard rule's, as before.
    expect(meterRuleX(METER_RULE_COUNT - 1, METER_RULE_COUNT, x, width)).toBeCloseTo(x + width - METER_RULE_WIDTH, 9);
  });

  test('a peak tick in the taller band sits just over its reach and never above the band', () => {
    const baseline = 600;
    const top = (peak: number) => meterPeakTop(peak, baseline, PLATE_METER_MAX_HEIGHT, PLATE_METER_PEAK_HEIGHT);
    expect(top(0)).toBe(baseline - METER_BASE_HEIGHT - METER_PEAK_GAP - PLATE_METER_PEAK_HEIGHT);
    expect(top(0.5)).toBeCloseTo(baseline - (METER_BASE_HEIGHT + 53 / 2) - METER_PEAK_GAP - PLATE_METER_PEAK_HEIGHT, 9);
    expect(top(1)).toBe(baseline - PLATE_METER_MAX_HEIGHT);
    for (const broken of [Number.NaN, Infinity, 9]) expect(top(broken)).toBeGreaterThanOrEqual(baseline - PLATE_METER_MAX_HEIGHT);
  });

  test('the motion discipline holds in the taller band: the same follower, under 7 px a frame, a strobe under 4 px', () => {
    // One 60 fps frame of a full-travel change.
    const step = (PLATE_METER_MAX_HEIGHT - METER_BASE_HEIGHT) * meterFollow(0, 1, FRAME_MS);
    expect(step).toBeCloseTo(53 * (1 - Math.exp(-FRAME_MS / METER_TAU_MS)), 9);
    expect(step).toBeLessThan(7);
    // A strobing reading (full, nothing, full … each frame), once it has settled.
    let value = 0;
    const seen: number[] = [];
    for (let i = 0; i < 600; i += 1) {
      value = meterFollow(value, i % 2 === 0 ? 1 : 0, FRAME_MS);
      if (i >= 500) seen.push(value);
    }
    const shimmer = (Math.max(...seen) - Math.min(...seen)) * (PLATE_METER_MAX_HEIGHT - METER_BASE_HEIGHT);
    expect(shimmer).toBeLessThan(4);
  });

  test('the budgets: `bars` never flashes; `bars-bold` flashes only its low-side ticks, a sliver of the screen', () => {
    const bars = meterBudget('bars', 'plate');
    expect(bars).toEqual({ steadyInk: METER_RULE_COUNT * 4 * 56 * 0.85, flashArea: 0, flashInk: 0 });
    const bold = meterBudget('bars-bold', 'plate');
    expect(bold.flashArea).toBeGreaterThan(0);
    expect(bold.flashArea / (375 * 667)).toBeLessThan(0.001);
    // The standard budgets are what they were.
    expect(meterBudget('bars').steadyInk).toBeCloseTo(METER_RULE_COUNT * 2 * 36 * 0.7, 6);
    expect(meterBudget('bars', 'standard')).toEqual(meterBudget('bars'));
  });
});

describe('`wave` on the nameplate', () => {
  test('the standard look is the wave as it was', () => {
    expect(waveLook()).toEqual({ bandHeight: METER_MAX_HEIGHT, span: WAVE_SPAN, lines: WAVE_LINES });
    expect(waveLook('standard')).toEqual(waveLook());
  });

  test('the nameplate’s: the taller band, a longer travel, the same three lines thicker and darker, under the foot cap', () => {
    const look = waveLook('plate');
    expect(look.bandHeight).toBe(PLATE_METER_MAX_HEIGHT);
    expect(look.span).toBe(52);
    expect(look.span).toBeGreaterThan(WAVE_SPAN);
    expect(look.lines).toBe(WAVE_PLATE_LINES);
    expect(look.lines).toHaveLength(WAVE_LINES.length);
    look.lines.forEach((line, i) => {
      const standard = WAVE_LINES[i]!;
      expect(line.lag).toBe(standard.lag);
      expect(line.scale).toBe(standard.scale);
      expect(line.width).toBeGreaterThan(standard.width);
      expect(line.opacity).toBeGreaterThan(standard.opacity);
      expect(line.opacity).toBeLessThanOrEqual(PLATE_FOOT_OPACITY_MAX);
    });
    expect(look.lines[0]!.opacity).toBe(PLATE_FOOT_OPACITY_MAX);
  });

  test('the points reach the nameplate’s travel and never leave its band; the default is the standard travel', () => {
    const row = { x: 24, width: 342, baseline: 605 };
    let history = waveEmptyHistory();
    for (let i = 0; i < WAVE_SAMPLES + 1; i += 1) history = wavePush(history, 1);
    const look = waveLook('plate');
    const plate = wavePoints(history, row, 0, 1, look.span);
    const standard = wavePoints(history, row, 0, 1);
    expect(plate).toHaveLength(standard.length);
    const top = Math.min(...plate.map((p) => p.y));
    expect(top).toBeGreaterThanOrEqual(row.baseline - look.bandHeight);
    expect(Math.max(...plate.map((p) => p.y))).toBeLessThanOrEqual(row.baseline);
    // Full level: the line stands `span` over its base.
    expect(plate.at(-1)!.y).toBeCloseTo(row.baseline - 3 - look.span, 9);
    expect(standard.at(-1)!.y).toBeCloseTo(row.baseline - 3 - WAVE_SPAN, 9);
    // The x positions do not depend on the look.
    expect(plate.map((p) => p.x)).toEqual(standard.map((p) => p.x));
  });

  test('the slope cap scales with the travel: at most a third of it between two samples', () => {
    const history = wavePush(waveEmptyHistory(), 1);
    const points = wavePoints(history, { x: 0, width: 342, baseline: 100 }, 0, 1, waveLook('plate').span);
    const rise = Math.abs(points.at(-1)!.y - points.at(-2)!.y);
    expect(rise).toBeCloseTo(WAVE_SLOPE_MAX * 52, 9);
  });
});

describe('`ripple` on the nameplate', () => {
  test('the standard look is the ripple as it was', () => {
    expect(rippleLook()).toEqual({ stroke: RIPPLE_STROKE, opacity: RIPPLE_OPACITY, stillOpacity: RIPPLE_STILL_OPACITY });
  });

  test('the nameplate’s: a 2 px ring born at the nameplate’s back cap, the still rings darker too', () => {
    const look = rippleLook('plate');
    expect(look).toEqual({ stroke: 2, opacity: PLATE_BACK_OPACITY_MAX, stillOpacity: 0.3 });
    expect(look.stroke).toBeGreaterThan(RIPPLE_STROKE);
    expect(look.stillOpacity).toBeGreaterThan(RIPPLE_STILL_OPACITY);
    expect(look.stillOpacity).toBeLessThanOrEqual(PLATE_BACK_OPACITY_MAX);
  });

  test('a ring fades from the look’s opacity to nothing over its life; the flash from the same', () => {
    const max = rippleLook('plate').opacity;
    expect(rippleOpacity(0, max)).toBe(max);
    expect(rippleOpacity(RIPPLE_LIFE_MS / 2, max)).toBeCloseTo(max / 2, 9);
    expect(rippleOpacity(RIPPLE_LIFE_MS, max)).toBe(0);
    expect(rippleOpacity(-1, max)).toBe(0);
    expect(rippleFlashOpacity(0, max)).toBe(max);
    expect(rippleFlashOpacity(RIPPLE_FLASH_MS, max)).toBe(0);
    for (let a = 0; a <= RIPPLE_LIFE_MS; a += 50) {
      expect(rippleOpacity(a, max)).toBeLessThanOrEqual(PLATE_BACK_OPACITY_MAX);
      expect(rippleFlashOpacity(a, max)).toBeLessThanOrEqual(PLATE_BACK_OPACITY_MAX);
    }
    // Without a maximum they are the standard ring's, as before.
    expect(rippleOpacity(0)).toBe(RIPPLE_OPACITY);
    expect(rippleFlashOpacity(0)).toBe(RIPPLE_OPACITY);
  });
});

describe('`landscape` on the nameplate', () => {
  const area = { left: 24, right: 366, top: 75, bottom: 605 };

  test('the standard look is the land as it was', () => {
    const look = landscapeLook();
    expect(look.stroke).toBe(LANDSCAPE_STROKE);
    expect(look.contourOpacityMax).toBe(LANDSCAPE_CONTOUR_OPACITY_MAX);
    expect(landscapeLook('standard')).toEqual(look);
  });

  test('the nameplate’s: every line twice as thick and darker, the contours up to the nameplate’s back cap', () => {
    const standard = landscapeLook();
    const plate = landscapeLook('plate');
    expect(plate.stroke).toBe(2);
    expect(plate.contourOpacityMax).toBe(PLATE_BACK_OPACITY_MAX);
    expect(plate.contourOpacityMin).toBeGreaterThan(standard.contourOpacityMin);
    expect(plate.rayOpacity).toBeGreaterThan(standard.rayOpacity);
    expect(plate.horizonOpacity).toBeGreaterThan(standard.horizonOpacity);
    for (const o of [plate.contourOpacityMin, plate.contourOpacityMax, plate.rayOpacity, plate.horizonOpacity]) {
      expect(o).toBeLessThanOrEqual(PLATE_BACK_OPACITY_MAX);
    }
    // The far lines stay fainter than the near ones (depth).
    expect(plate.contourOpacityMin).toBeLessThan(plate.contourOpacityMax);
    expect(plate.rayOpacity).toBeLessThan(plate.contourOpacityMax);
  });

  test('a contour in the nameplate’s look lies where the standard one does, darker, and its thicker rule stays in the area', () => {
    const { stroke, contourOpacityMin, contourOpacityMax } = landscapeLook('plate');
    for (const depth of [0, 0.25, 0.5, 0.9, 1]) {
      const standard = landscapeContour(depth, area);
      const plate = landscapeContour(depth, area, stroke, contourOpacityMin, contourOpacityMax);
      expect(plate.x).toBe(standard.x);
      expect(plate.width).toBe(standard.width);
      expect(plate.opacity).toBeGreaterThan(standard.opacity);
      expect(plate.opacity).toBeLessThanOrEqual(PLATE_BACK_OPACITY_MAX);
      expect(plate.y + stroke).toBeLessThanOrEqual(area.bottom + 1e-9);
    }
    expect(landscapeContour(1, area, stroke, contourOpacityMin, contourOpacityMax).opacity).toBeCloseTo(PLATE_BACK_OPACITY_MAX, 9);
  });
});
