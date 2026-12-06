import { interpolateColor } from 'react-native-reanimated';

import { INK_TINT_MAX, surgeHighHex } from '../../direction/surge';
import type { Palette } from '../../direction/types';
import {
  accentBody,
  contextInk,
  GLOW_MAX_GLYPHS,
  GLOW_RADIUS_MAX_PX,
  glowAmount,
  glowOpacity,
  glowRadiusPx,
  inkBody,
  surgeAccent,
  surgeInk,
} from '../surgeColors';

const single: Palette = { background: '#000000', ink: '#EEEEEE', accent: '#FF0000' };
const palette: Palette = { ...single, accentHigh: '#FFFF00' };

test('the high colour is the second accent, or the accent itself without one', () => {
  expect(surgeHighHex(palette)).toBe('#FFFF00');
  expect(surgeHighHex(single)).toBe('#FF0000');
});

test('outside a surge the ink and accent are the palette strings, untouched', () => {
  expect(surgeInk(palette, 0)).toBe('#EEEEEE');
  expect(surgeAccent(palette, 0)).toBe('#FF0000');
  expect(surgeInk(palette, -1)).toBe('#EEEEEE');
});

test('at full surge the accent reaches the high accent and the ink takes only a trace of it', () => {
  expect(surgeAccent(palette, 1)).toBe(interpolateColor(1, [0, 1], ['#FF0000', '#FFFF00']));
  expect(surgeAccent(palette, 0.5)).toBe(interpolateColor(0.5, [0, 1], ['#FF0000', '#FFFF00']));
  expect(surgeInk(palette, 1)).toBe(interpolateColor(INK_TINT_MAX, [0, 1], ['#EEEEEE', '#FFFF00']));
  expect(INK_TINT_MAX).toBeLessThanOrEqual(0.2);
});

test('without a second accent the accent is fixed and the ink leans towards the accent', () => {
  expect(surgeAccent(single, 1)).toBe(interpolateColor(1, [0, 1], ['#FF0000', '#FF0000']));
  expect(surgeInk(single, 1)).toBe(interpolateColor(INK_TINT_MAX, [0, 1], ['#EEEEEE', '#FF0000']));
});

test('the glow needs both a beat head and a surge, and is quartered on a doubtful beat', () => {
  expect(glowAmount(1, 0, 0.9)).toBe(0);
  expect(glowAmount(0, 1, 0.9)).toBe(0);
  expect(glowAmount(1, 1, 0.9)).toBe(1);
  expect(glowAmount(1, 0.5, 0.9)).toBe(0.5);
  expect(glowAmount(1, 1, 0.3)).toBe(0.25);
});

test('the glow radius never exceeds the spec ceiling of 10 px, and the limit is three glyphs', () => {
  expect(GLOW_RADIUS_MAX_PX).toBeLessThanOrEqual(10);
  expect(glowRadiusPx(1)).toBe(GLOW_RADIUS_MAX_PX);
  expect(glowRadiusPx(5)).toBe(GLOW_RADIUS_MAX_PX);
  expect(glowRadiusPx(0)).toBe(0);
  expect(glowOpacity(0)).toBe(0);
  expect(glowOpacity(1)).toBeLessThanOrEqual(1);
  expect(GLOW_MAX_GLYPHS).toBe(3);
});

describe('a broken surge (NaN / ±Infinity) never builds a NaN colour', () => {
  test('a NaN surge is no surge: the palette strings, untouched', () => {
    expect(surgeInk(palette, Number.NaN)).toBe('#EEEEEE');
    expect(surgeAccent(palette, Number.NaN)).toBe('#FF0000');
    expect(surgeInk(palette, -Infinity)).toBe('#EEEEEE');
    expect(surgeAccent(palette, -Infinity)).toBe('#FF0000');
  });

  test('+Infinity is a full surge', () => {
    expect(surgeInk(palette, Infinity)).toBe(surgeInk(palette, 1));
    expect(surgeAccent(palette, Infinity)).toBe(surgeAccent(palette, 1));
  });

  test('the colours made from a broken surge go on through the body and the context line', () => {
    for (const s of [Number.NaN, Infinity, -Infinity]) {
      const ink = surgeInk(palette, s);
      const accent = surgeAccent(palette, s);
      const all = [
        ...inkBody(ink, '#FFCC88', '#101010'),
        ...accentBody(accent, '#FFFF00'),
        contextInk(ink, '#FFCC88'),
      ];
      for (const c of all) expect(c).not.toMatch(/NaN/);
    }
  });

  test('the glow is dark for a NaN surge or pulse, and quartered for a NaN confidence', () => {
    expect(glowAmount(1, Number.NaN, 0.9)).toBe(0);
    expect(glowAmount(Number.NaN, 1, 0.9)).toBe(0);
    expect(glowAmount(1, 1, Number.NaN)).toBe(0.25);
    expect(glowRadiusPx(Number.NaN)).toBe(0);
    expect(glowOpacity(Number.NaN)).toBe(0);
  });
});

describe("the ink's body (visual overhaul spec §3c.1)", () => {
  test('an ink glyph is lit 12% toward the lamp on top and shaded 10% toward the ground at its foot', () => {
    expect(inkBody('#EEEEEE', '#FFCC88', '#101010')).toEqual([
      interpolateColor(0.12, [0, 1], ['#EEEEEE', '#FFCC88']),
      interpolateColor(0.1, [0, 1], ['#EEEEEE', '#101010']),
    ]);
  });

  test('an accent glyph leans 30% toward the high accent on top and is the accent at its foot', () => {
    expect(accentBody('#FF0000', '#FFFF00')).toEqual([
      interpolateColor(0.3, [0, 1], ['#FF0000', '#FFFF00']),
      '#FF0000',
    ]);
  });

  test('a context line is the ink leaned 30% toward the lamp', () => {
    expect(contextInk('#EEEEEE', '#FFCC88')).toBe(interpolateColor(0.3, [0, 1], ['#EEEEEE', '#FFCC88']));
  });
});
