import { earLevelDb, earLevelFromDb } from '../../audio/earLevel';
import { SILENCE_RMS } from '../../beat/types';
import { METER_RULE_COUNT, meterBudget, meterTarget } from '../../typesetting/bandMeter';
import {
  BACK_OPACITY_MAX,
  FLASH_AREA_MAX_FRACTION,
  FLASH_LIGHT_MAX_255,
  FOOT_OPACITY_MAX,
  lightBudgetOf,
  PLATE_BACK_OPACITY_MAX,
  STEADY_LIGHT_MAX_255,
  VIZ_FLOOR_DB,
  VIZ_GAIN,
  VIZ_PIVOT,
  VIZ_SPAN_DB,
  vizGainScale,
  vizReading,
} from '../discipline';
import { INTENSITY_GAIN } from '../../settings/intensity';
import { lanternLook } from '../patterns/lantern';
import { shadowLook } from '../patterns/shadow';
import { PATTERN_RENDERERS } from '../registry';

// The smallest and a common current iPhone screen, in points.
const SCREENS = [
  { name: 'iPhone SE (375 × 667)', width: 375, height: 667 },
  { name: 'iPhone (390 × 844)', width: 390, height: 844 },
];

describe('VIZ_GAIN: the reaction strength (design spec §9.1, decided 2026-11-16; mapping revised 2026-11-23 and 2027-01-01)', () => {
  const at = (db: number) => vizReading(earLevelFromDb(db));

  test('1.15 on the mock’s slider: the band in dBFS, VIZ_FLOOR_DB … +VIZ_SPAN_DB over the whole travel', () => {
    expect(VIZ_GAIN).toBe(1.15);
    expect(VIZ_FLOOR_DB).toBe(-68);
    expect(VIZ_SPAN_DB).toBe(30);
    expect(vizGainScale(VIZ_GAIN)).toBe(1);
    expect(at(-68)).toBeCloseTo(0, 9);
    expect(at(VIZ_FLOOR_DB + VIZ_PIVOT * VIZ_SPAN_DB)).toBeCloseTo(VIZ_PIVOT, 9);
    expect(at(-38)).toBeCloseTo(1, 9);
    // Steadily up between: no step, and no dB that answers nothing.
    for (let db = -67; db <= -39; db += 1) {
      expect(at(db + 1)).toBeGreaterThan(at(db));
      expect(at(db + 1) - at(db)).toBeLessThan(0.09);
    }
  });

  test('build 35 (2027-01-01): the least a 6 dB swell must move, twice the linear 0.20 that was “too faint”', () => {
    const swell = (from: number, gain = VIZ_GAIN) =>
      vizReading(earLevelFromDb(from + 6), gain) - vizReading(earLevelFromDb(from), gain);
    expect(swell(-54.5)).toBeGreaterThanOrEqual(0.4);
    expect(swell(-56)).toBeGreaterThanOrEqual(0.4);
    expect(swell(-52)).toBeGreaterThanOrEqual(0.35);
    // Soft, living-room, loud: 0.33, 0.60, 0.87 before.
    expect(at(-58)).toBeCloseTo(0.165, 2);
    expect(at(-50)).toBeCloseTo(0.661, 2);
    expect(at(-42)).toBeCloseTo(0.976, 2);
    // The three steps of the setting keep their order.
    const subtle = swell(-54.5, VIZ_GAIN * INTENSITY_GAIN.subtle);
    const normal = swell(-54.5);
    const bold = swell(-54.5, VIZ_GAIN * INTENSITY_GAIN.bold);
    expect(subtle).toBeGreaterThanOrEqual(0.28);
    expect(normal).toBeGreaterThan(subtle);
    expect(bold).toBeGreaterThan(normal);
  });

  test('the beat’s silence level and a room just above it stay at the base', () => {
    expect(vizReading(SILENCE_RMS)).toBe(0);
    expect(at(-70)).toBe(0);
    expect(earLevelDb(SILENCE_RMS)).toBeLessThan(VIZ_FLOOR_DB);
  });

  test('ordinary music moves through the travel instead of pinning the top (the 15a review’s finding)', () => {
    // Soft, living-room and loud band levels land low, mid and high, not all at 1.
    expect(at(-62)).toBeGreaterThan(0.03);
    expect(at(-62)).toBeLessThan(0.1);
    expect(at(-50)).toBeGreaterThan(0.5);
    expect(at(-50)).toBeLessThan(0.7);
    expect(at(-42)).toBeLessThan(1);
    // The 15a mapping (2.56 × the ear's value) was already full at −62.8 dBFS: 9 dB over silence.
    expect(earLevelFromDb(-62.8) * (1.15 / 0.45)).toBeGreaterThan(0.999);
    // A kick of +8 dB in the low band moves a rule about half the travel.
    expect(at(-46) - at(-54)).toBeGreaterThan(0.45);
  });

  test('twice what the mock asked: about 4.9 × the old meter’s slope at a −50 dBFS band', () => {
    // The old meter drew the ear's value itself: its slope per dB at −50 dBFS.
    const old = earLevelFromDb(-49.5) - earLevelFromDb(-50.5);
    const now = at(-49.5) - at(-50.5);
    expect(now / old).toBeGreaterThan(4.4);
    expect(now / old).toBeLessThan(5.5);
  });

  test('a lower gain scales the reading down; a higher one lifts it without pinning it at the top', () => {
    const v = at(-53);
    expect(vizReading(earLevelFromDb(-53), VIZ_GAIN / 2)).toBeCloseTo(v / 2, 9);
    expect(vizReading(earLevelFromDb(-53), VIZ_GAIN * 2)).toBeCloseTo(1 - (1 - v) ** 2, 9);
    expect(vizReading(earLevelFromDb(-42), VIZ_GAIN * INTENSITY_GAIN.bold)).toBeLessThan(1);
  });

  test('saturates at 1, never below 0; a broken reading or gain answers nothing (+∞ is full)', () => {
    expect(vizReading(0.9)).toBe(1);
    expect(vizReading(7)).toBe(1);
    expect(vizReading(0)).toBe(0);
    expect(vizReading(-0.2)).toBe(0);
    expect(vizReading(Number.NaN)).toBe(0);
    expect(vizReading(Infinity)).toBe(1);
    expect(vizReading(-Infinity)).toBe(0);
    expect(vizReading(0.2, Number.NaN)).toBe(0);
    expect(vizReading(0.2, 0)).toBe(0);
    expect(vizReading(0.2, -1)).toBe(0);
  });

  test('the band meter (the clock’s `bars` and `bars-bold` too) heads for the same reading at VIZ_GAIN by default', () => {
    for (const band of [0, 0.2, 0.4, 0.55, 0.7, 0.9]) {
      expect(meterTarget(band, 0)).toBeCloseTo(vizReading(band, VIZ_GAIN), 9);
    }
    // Silence still wins over any gain.
    expect(meterTarget(0.6, 1)).toBe(0);
  });
});

describe('the brightness discipline, checked from each renderer’s worst case', () => {
  test('the caps are the spec’s numbers', () => {
    expect(FOOT_OPACITY_MAX).toBe(0.7);
    expect(BACK_OPACITY_MAX).toBe(0.45);
    expect(STEADY_LIGHT_MAX_255).toBe(3);
    expect(FLASH_LIGHT_MAX_255).toBe(2);
    expect(FLASH_AREA_MAX_FRACTION).toBe(0.1);
  });

  test.each(SCREENS)('every registered pattern keeps within the caps on $name', ({ width, height }) => {
    const entries = Object.entries(PATTERN_RENDERERS);
    // Keep the full registry in the brightness check.
    expect(entries.map(([key]) => key).sort()).toEqual(
      ['bars', 'bars-bold', 'fog', 'landscape', 'lantern', 'meteor', 'moire', 'moonpath', 'rain', 'ring', 'ripple', 'shadow', 'snow', 'squeeze', 'stipple', 'strings', 'suminagashi', 'tatewaku', 'wave'],
    );
    for (const [key, renderer] of entries) {
      // The picture as it is, and the larger one of the setting's `bold`.
      for (const budget of [renderer!.budget, renderer!.boldBudget]) {
        const light = lightBudgetOf(budget, width, height);
        expect(light.steady255).toBeLessThanOrEqual(STEADY_LIGHT_MAX_255);
        expect(light.flash255).toBeLessThanOrEqual(FLASH_LIGHT_MAX_255);
        expect(light.flashFraction).toBeLessThanOrEqual(FLASH_AREA_MAX_FRACTION);
        expect({ key, ok: light.ok }).toEqual({ key, ok: true });
      }
    }
  });

  test.each(SCREENS)('the patterns held to +2/255 keep it in all four pictures, flash included, on $name', ({ width, height }) => {
    for (const key of ['moire', 'suminagashi', 'snow', 'moonpath', 'shadow', 'lantern', 'strings', 'meteor'] as const) {
      const { budget, plateBudget, boldBudget, boldPlateBudget } = PATTERN_RENDERERS[key]!;
      for (const worst of [budget, plateBudget, boldBudget, boldPlateBudget]) {
        const light = lightBudgetOf(worst, width, height);
        expect(light.steady255).toBeGreaterThan(0);
        expect(light.steady255 + light.flash255).toBeLessThanOrEqual(2);
      }
    }
  });

  test('only `bars-bold`, `rain`, `ripple`, `stipple` and `strings` have a separate beat flash', () => {
    const flashing = Object.entries(PATTERN_RENDERERS)
      .filter(([, renderer]) => renderer!.budget.flashArea > 0 || renderer!.budget.flashInk > 0)
      .map(([key]) => key)
      .sort();
    expect(flashing).toEqual(['bars-bold', 'rain', 'ripple', 'stipple', 'strings']);
    for (const [, renderer] of Object.entries(PATTERN_RENDERERS)) {
      // The nameplate lights the same elements only (§9.6).
      expect(renderer!.plateBudget.flashArea > 0).toBe(renderer!.budget.flashArea > 0);
      // So does `bold`, on every stage.
      expect(renderer!.boldBudget.flashArea > 0).toBe(renderer!.budget.flashArea > 0);
      expect(renderer!.boldPlateBudget.flashArea > 0).toBe(renderer!.budget.flashArea > 0);
    }
  });

  test.each([
    ['moire', 'standard'], ['moire', 'plate'],
    ['suminagashi', 'standard'], ['suminagashi', 'plate'],
    ['snow', 'standard'], ['snow', 'plate'],
    ['moonpath', 'standard'], ['moonpath', 'plate'],
    ['meteor', 'standard'], ['meteor', 'plate'],
  ] as const)('%s keeps everything it draws below +2/255 at %s presence', (key, presence) => {
    const renderer = PATTERN_RENDERERS[key]!;
    const budget = presence === 'plate' ? renderer.plateBudget : renderer.budget;
    const light = lightBudgetOf(budget, 375, 667, presence);
    expect(light.ok).toBe(true);
    expect(light.steady255).toBeGreaterThan(0);
    expect(light.steady255).toBeLessThanOrEqual(2);
    expect(light.flashFraction).toBe(0);
    expect(light.flash255).toBe(0);
  });

  describe.each(['standard', 'plate'] as const)('shadow at %s presence', (presence) => {
    test.each(SCREENS)('keeps the entire horizon within +2/255 on $name', ({ width, height }) => {
      const renderer = PATTERN_RENDERERS.shadow!;
      const budget = presence === 'plate' ? renderer.plateBudget : renderer.budget;
      const light = lightBudgetOf(budget, width, height, presence);
      expect(light.ok).toBe(true);
      expect(light.steady255).toBeGreaterThan(0);
      expect(light.steady255).toBeLessThanOrEqual(2);
      expect(light.flashFraction).toBe(0);
      expect(light.flash255).toBe(0);
      const { maxOpacity, shadowOpacity } = shadowLook(presence);
      const cap = presence === 'plate' ? PLATE_BACK_OPACITY_MAX : BACK_OPACITY_MAX;
      expect(maxOpacity).toBeLessThanOrEqual(cap);
      expect(shadowOpacity).toBeLessThanOrEqual(cap);
    });
  });

  test('squeeze budgets twelve full-length rules without a beat flash', () => {
    const { budget, plateBudget } = PATTERN_RENDERERS.squeeze!;
    expect(budget).toEqual({ steadyInk: 430 * 12 * 1 * 0.45, flashArea: 0, flashInk: 0 });
    expect(plateBudget).toEqual({ steadyInk: 430 * 12 * 2 * 0.55, flashArea: 0, flashInk: 0 });
  });

  test.each(['standard', 'plate'] as const)('lantern keeps the entire glow within its tighter cap at %s presence', (presence) => {
    const renderer = PATTERN_RENDERERS.lantern!;
    const budget = presence === 'plate' ? renderer.plateBudget : renderer.budget;
    const light = lightBudgetOf(budget, 375, 667, presence);
    expect(light.ok).toBe(true);
    expect(light.steady255).toBeGreaterThan(0);
    expect(light.steady255).toBeLessThanOrEqual(2);
    expect(light.flashFraction).toBe(0);
    expect(light.flash255).toBe(0);
    for (const bold of [false, true]) {
      const { maxOpacity, maxRadius } = lanternLook(presence, bold);
      expect(maxOpacity).toBeLessThanOrEqual(presence === 'plate' ? PLATE_BACK_OPACITY_MAX : BACK_OPACITY_MAX);
      expect(Math.PI * maxRadius ** 2 / (375 * 667)).toBeLessThanOrEqual(FLASH_AREA_MAX_FRACTION);
    }
  });

  test('`bars` never flashes; `bars-bold` flashes only its low-side ticks, a sliver of the screen', () => {
    expect(meterBudget('bars')).toMatchObject({ flashArea: 0, flashInk: 0 });
    const bold = meterBudget('bars-bold');
    expect(bold.flashArea).toBeGreaterThan(0);
    expect(bold.flashArea / (375 * 667)).toBeLessThan(0.001);
  });

  test('the budget catches a pattern that would light the screen (a full-screen flash fails)', () => {
    const screen = 390 * 844;
    expect(lightBudgetOf({ steadyInk: 0, flashArea: screen, flashInk: screen * 0.1 }, 390, 844).ok).toBe(false);
    expect(lightBudgetOf({ steadyInk: screen * 0.05, flashArea: 0, flashInk: 0 }, 390, 844).ok).toBe(false);
    // A flash over 10% of the screen fails even when it is faint.
    expect(lightBudgetOf({ steadyInk: 0, flashArea: screen * 0.11, flashInk: 1 }, 390, 844).ok).toBe(false);
  });

  test('the `bars` budget is the old meter’s: METER_RULE_COUNT rules at full reach and 0.7', () => {
    expect(meterBudget('bars').steadyInk).toBeCloseTo(METER_RULE_COUNT * 2 * 36 * 0.7, 6);
  });
});
