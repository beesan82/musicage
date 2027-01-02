import { render } from '@testing-library/react-native';
import { useEffect } from 'react';
import type { ComponentType } from 'react';
import { makeMutable } from 'react-native-reanimated';

import type { Uv } from '../../../textures/surfaceModel';
import { METER_MAX_HEIGHT, PLATE_METER_MAX_HEIGHT } from '../../../typesetting/bandMeter';
import type { PrintArea } from '../../../typesetting/layout';
import type { BeatSharedValues } from '../../../typesetting/useBeatSharedValues';
import type { CutoutHole } from '../../cutout';
import {
  BACK_OPACITY_MAX,
  FOOT_OPACITY_MAX,
  PLATE_BACK_OPACITY_MAX,
  PLATE_FOOT_OPACITY_MAX,
  VIZ_GAIN,
} from '../../discipline';
import { LineCutout } from '../../LineCutout';
import { usePatternState } from '../../patternState';
import type { PatternRendererProps } from '../../registry';
import {
  LANDSCAPE_CONTOURS,
  LANDSCAPE_HORIZON_OPACITY,
  LANDSCAPE_PLATE_RIDGE_OPACITIES,
  LANDSCAPE_RIDGE_LAYERS,
  LANDSCAPE_RIDGE_OPACITIES,
  LANDSCAPE_RIDGE_SAMPLES,
  LANDSCAPE_ROCK_SLOTS,
} from '../landscape';
import { LandscapePattern } from '../LandscapePattern';
import { fogAt, fogField, fogLayers } from '../fog';
import { FogPattern } from '../FogPattern';
import { snowAt, snowFlakes } from '../snow';
import { SnowPattern } from '../SnowPattern';
import { MeteorPattern } from '../MeteorPattern';
import { MoirePattern } from '../MoirePattern';
import { MoonpathPattern } from '../MoonpathPattern';
import { SqueezePattern } from '../SqueezePattern';
import { SuminagashiPattern } from '../SuminagashiPattern';
import { RING_BASE, RING_RULES, RING_STROKE } from '../ring';
import { RingPattern } from '../RingPattern';
import { RIPPLE_MAX_RINGS, RIPPLE_STILL_OPACITY, RIPPLE_STILL_RADII } from '../ripple';
import { RainPattern } from '../RainPattern';
import { rainPoint } from '../rain';
import { RipplePattern } from '../RipplePattern';
import {
  STIPPLE_COLS,
  STIPPLE_OPACITY,
  STIPPLE_PLATE_OPACITY,
  STIPPLE_PLATE_R_MAX,
  STIPPLE_PLATE_R_MIN,
  STIPPLE_R_MAX,
  STIPPLE_R_MIN,
  STIPPLE_ROWS,
} from '../stipple';
import { StipplePattern } from '../StipplePattern';
import { TATEWAKU_AMP_REST, TATEWAKU_LINES, TATEWAKU_SEGMENTS } from '../tatewaku';
import { TatewakuPattern } from '../TatewakuPattern';
import { WAVE_SAMPLES } from '../wave';
import { WavePattern } from '../WavePattern';

type Node = { props: Record<string, any> };
const sv = (value: number) => makeMutable(value);
const beat: BeatSharedValues = {
  pulse: sv(0),
  phase: sv(0),
  bar: sv(0),
  confidence: sv(0.9),
  energy: sv(0.3),
  lastOnsetAtMs: sv(0),
  nextBeatAtMs: sv(0),
  periodMs: sv(0),
  low: sv(0),
  mid: sv(0),
  high: sv(0),
  surge: sv(0),
  silence: sv(1),
  write: () => {},
};
const AREA: PrintArea = { left: 24, right: 366, top: 75, bottom: 605, captionBaseline: 640 };
const ROW = { x: 24, width: 342, baseline: 605 };
const VIEWPORT = { width: 390, height: 844 };
/** Where the weather (snow, rain) falls since build 35: the whole viewport. */
const SCREEN = { left: 0, right: VIEWPORT.width, top: 0, bottom: VIEWPORT.height };

function WithState({
  Pattern,
  ...props
}: Omit<PatternRendererProps, 'state'> & { Pattern: ComponentType<PatternRendererProps> }) {
  const state = usePatternState();
  return <Pattern {...props} state={state} />;
}

function renderPattern(Pattern: ComponentType<PatternRendererProps>, extra: Partial<PatternRendererProps> = {}) {
  return render(
    <WithState
      Pattern={Pattern}
      songSeed={17}
      row={ROW}
      area={AREA}
      clearance={null}
      opacityScale={1}
      focus={makeMutable<Uv>({ x: 0.5, y: 0.4 })}
      viewport={VIEWPORT}
      beat={beat}
      ink={makeMutable('#ddccbb')}
      accent={makeMutable('#ff5500')}
      reducedMotion={false}
      gain={VIZ_GAIN}
      testIDPrefix="line-band-rule"
      {...extra}
    />,
  );
}

// As in LyricStage.test: Reanimated's jest runtime runs the frame loops on
// timers; fake ones keep them from running past a test. The stage clock is
// pinned at 10 000.
beforeEach(() => {
  jest.useFakeTimers();
  jest.spyOn(performance, 'now').mockReturnValue(10_000);
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

const value = (node: Node, prop: string) => {
  const v = node.props[prop];
  return v !== null && typeof v === 'object' && 'value' in v ? v.value : v;
};

describe('the 15b renderers under the Skia mock', () => {
  test('`wave`: the line and two after-lines in the band, clipped to it, under the foot cap', async () => {
    const view = await renderPattern(WavePattern);
    const group = view.getByTestId('viz-line-band-rule-wave') as unknown as Node;
    expect(group.props.clip).toEqual({ x: ROW.x, y: ROW.baseline - METER_MAX_HEIGHT, width: ROW.width, height: METER_MAX_HEIGHT });
    const lines = view.getAllByTestId(/^viz-line-band-rule-wave-/) as unknown as Node[];
    expect(lines).toHaveLength(3);
    for (const line of lines) {
      expect(value(line, 'opacity')).toBeLessThanOrEqual(FOOT_OPACITY_MAX);
      expect(value(line, 'points')).toHaveLength(WAVE_SAMPLES + 1);
    }
    // Its elements never match the foot rules' testIDs (`line-band-rule-<n>`).
    expect(view.queryAllByTestId(/^line-band-rule-\d+$/)).toHaveLength(0);
  });

  test('`wave` under reduced motion: the base line alone', async () => {
    const view = await renderPattern(WavePattern, { reducedMotion: true });
    expect(view.getAllByTestId(/^viz-line-band-rule-wave-/)).toHaveLength(1);
    expect(view.getByTestId('viz-line-band-rule-wave-line')).toBeTruthy();
  });

  test('`ripple`: four rings and the flash twin, nothing visible before a kick', async () => {
    const view = await renderPattern(RipplePattern);
    const rings = view.getAllByTestId(/^viz-line-band-rule-ripple-\d$/) as unknown as Node[];
    expect(rings).toHaveLength(RIPPLE_MAX_RINGS);
    for (const ring of rings) {
      expect(value(ring, 'opacity')).toBe(0);
      expect(value(ring, 'style')).toBe('stroke');
    }
    const flash = view.getByTestId('viz-line-band-rule-ripple-flash') as unknown as Node;
    expect(value(flash, 'opacity')).toBe(0);
  });

  test.each([
    ['snow', SnowPattern],
    ['rain', RainPattern],
    ['fog', FogPattern],
    ['meteor', MeteorPattern],
  ] as const)('`%s` is not cut off at the print area: nothing clips it inside the screen', async (name, Pattern) => {
    for (const reducedMotion of [false, true]) {
      const view = await renderPattern(Pattern, { reducedMotion });
      const group = view.getByTestId(`viz-line-band-rule-${name}`) as unknown as Node;
      expect(group.props.clip).toBeUndefined();
      await view.unmount();
    }
  });

  test('`snow` falls through the whole viewport, and `fog` crosses its whole width', async () => {
    const snow = await renderPattern(SnowPattern, { reducedMotion: true });
    snowFlakes(17).forEach((flake) => {
      const node = snow.getByTestId(`viz-line-band-rule-snow-flake-${flake.index}`) as unknown as Node;
      expect(value(node, 'c')).toEqual(snowAt(flake, SCREEN));
    });
    await snow.unmount();

    const fog = await renderPattern(FogPattern, { reducedMotion: true });
    const field = fogField(AREA, VIEWPORT.width);
    for (const { index, banks } of fogLayers(17, field)) {
      banks.forEach((bank, i) => {
        const node = fog.getByTestId(`viz-line-band-rule-fog-band-${index}-bank-${i}`) as unknown as Node;
        expect(value(node, 'transform')[0]).toEqual({ translateX: fogAt(bank, 0) });
      });
    }
  });

  test.each(['standard', 'plate'] as const)('rain keeps two still landing sites at %s presence', async (presence) => {
    const view = await renderPattern(RainPattern, { reducedMotion: true, presence });
    const still = view.getAllByTestId(/^viz-line-band-rule-rain-still-/) as unknown as Node[];
    expect(still).toHaveLength(2);
    still.forEach((ring, i) => {
      const point = rainPoint(17, i, SCREEN);
      expect(value(ring, 'cx')).toBe(point.x);
      expect(value(ring, 'cy')).toBe(point.y);
      expect(value(ring, 'strokeWidth')).toBe(presence === 'plate' ? 2 : 1);
      expect(value(ring, 'opacity')).toBe((presence === 'plate' ? PLATE_BACK_OPACITY_MAX : BACK_OPACITY_MAX) / 4);
    });
  });

  test('`ripple` under reduced motion: two still rings at the lamp, faint', async () => {
    const view = await renderPattern(RipplePattern, { reducedMotion: true });
    const still = view.getAllByTestId(/^viz-line-band-rule-ripple-still-/) as unknown as Node[];
    expect(still).toHaveLength(2);
    still.forEach((ring, i) => {
      expect(value(ring, 'r')).toBe(RIPPLE_STILL_RADII[i]);
      expect(value(ring, 'opacity')).toBe(RIPPLE_STILL_OPACITY);
      expect(value(ring, 'cx')).toBeCloseTo(0.5 * VIEWPORT.width, 9);
      expect(value(ring, 'cy')).toBeCloseTo(0.4 * VIEWPORT.height, 9);
    });
    expect(view.queryAllByTestId(/^viz-line-band-rule-ripple-\d$/)).toHaveLength(0);
  });

  test('`landscape`: the horizon, the rays and the contours, in the print area, under the back cap', async () => {
    const view = await renderPattern(LandscapePattern);
    expect(view.getByTestId('viz-line-band-rule-landscape-horizon')).toBeTruthy();
    const rays = view.getByTestId('viz-line-band-rule-landscape-rays') as unknown as Node;
    expect(value(rays, 'mode')).toBe('lines');
    const contours = view.getAllByTestId(/^viz-line-band-rule-landscape-contour-/) as unknown as Node[];
    expect(contours).toHaveLength(LANDSCAPE_CONTOURS);
    for (const c of contours) {
      expect(value(c, 'opacity')).toBeLessThanOrEqual(BACK_OPACITY_MAX);
      expect(value(c, 'x')).toBeGreaterThanOrEqual(AREA.left);
      expect(value(c, 'x') + value(c, 'width')).toBeLessThanOrEqual(AREA.right + 1e-9);
      expect(value(c, 'y') + value(c, 'height')).toBeLessThanOrEqual(AREA.bottom + 1e-9);
    }
  });

  test('`landscape` without a print area draws nothing', async () => {
    const view = await renderPattern(LandscapePattern, { area: null });
    expect(view.queryAllByTestId(/^viz-/)).toHaveLength(0);
  });

  // Build 15b step 2: the ridges and the rocks, `ring`, `tatewaku`.
  type Point = { x: number; y: number };
  const inArea = (points: Point[]) => {
    for (const p of points) {
      expect(p.x).toBeGreaterThanOrEqual(AREA.left - 1e-9);
      expect(p.x).toBeLessThanOrEqual(AREA.right + 1e-9);
      expect(p.y).toBeGreaterThanOrEqual(AREA.top - 1e-9);
      expect(p.y).toBeLessThanOrEqual(AREA.bottom + 1e-9);
    }
  };

  test('`landscape`: three ridges far to near and the rocks’ slots, the whole land clipped to the print area', async () => {
    const view = await renderPattern(LandscapePattern);
    const group = view.getByTestId('viz-line-band-rule-landscape') as unknown as Node;
    expect(group.props.clip).toEqual({
      x: AREA.left,
      y: AREA.top,
      width: AREA.right - AREA.left,
      height: AREA.bottom - AREA.top,
    });
    const ridges = view.getAllByTestId(/^viz-line-band-rule-landscape-ridge-\d$/) as unknown as Node[];
    expect(ridges).toHaveLength(LANDSCAPE_RIDGE_LAYERS);
    ridges.forEach((ridge, layer) => {
      expect(value(ridge, 'mode')).toBe('lines');
      expect(value(ridge, 'strokeWidth')).toBe(1);
      expect(value(ridge, 'opacity')).toBe(LANDSCAPE_RIDGE_OPACITIES[layer]);
      expect(value(ridge, 'opacity')).toBeLessThanOrEqual(BACK_OPACITY_MAX);
      const points = value(ridge, 'points') as Point[];
      expect(points.length % 2).toBe(0);
      inArea(points);
    });
    // The near ridge is whole.
    expect(value(ridges.at(-1)!, 'points')).toHaveLength(LANDSCAPE_RIDGE_SAMPLES * 2);
    const rocks = view.getAllByTestId(/^viz-line-band-rule-landscape-rock-\d$/) as unknown as Node[];
    expect(rocks).toHaveLength(LANDSCAPE_ROCK_SLOTS);
    for (const rock of rocks) {
      expect(value(rock, 'mode')).toBe('polygon');
      expect(value(rock, 'style')).toBe('stroke');
      expect(value(rock, 'opacity')).toBeLessThanOrEqual(BACK_OPACITY_MAX);
      // A slot without a rock draws nothing; one with a rock, its open outline.
      const points = value(rock, 'points') as Point[];
      if (points.length === 0) expect(value(rock, 'opacity')).toBe(0);
      else expect(value(rock, 'opacity')).toBeGreaterThan(0);
    }
  });

  test('`ring`: one line set of 64 rules about the middle of the print area, at its printed base in a silent room', async () => {
    const view = await renderPattern(RingPattern);
    expect(view.getByTestId('viz-line-band-rule-ring')).toBeTruthy();
    const rules = view.getByTestId('viz-line-band-rule-ring-rules') as unknown as Node;
    expect(value(rules, 'mode')).toBe('lines');
    expect(value(rules, 'strokeWidth')).toBe(RING_STROKE);
    expect(value(rules, 'opacity')).toBe(BACK_OPACITY_MAX);
    const points = value(rules, 'points') as Point[];
    expect(points).toHaveLength(RING_RULES * 2);
    inArea(points);
    for (let i = 0; i < points.length; i += 2) {
      expect(Math.hypot(points[i + 1]!.x - points[i]!.x, points[i + 1]!.y - points[i]!.y)).toBeCloseTo(RING_BASE, 6);
    }
    // Its elements never match the foot rules' testIDs.
    expect(view.queryAllByTestId(/^line-band-rule-\d+$/)).toHaveLength(0);
  });

  test('`ring` under reduced motion is the same still dial', async () => {
    const view = await renderPattern(RingPattern, { reducedMotion: true });
    const points = value(view.getByTestId('viz-line-band-rule-ring-rules') as unknown as Node, 'points') as Point[];
    expect(points).toHaveLength(RING_RULES * 2);
    for (let i = 0; i < points.length; i += 2) {
      expect(Math.hypot(points[i + 1]!.x - points[i]!.x, points[i + 1]!.y - points[i]!.y)).toBeCloseTo(RING_BASE, 6);
    }
  });

  test('`ring` without a print area draws nothing', async () => {
    const view = await renderPattern(RingPattern, { area: null });
    expect(view.queryAllByTestId(/^viz-/)).toHaveLength(0);
  });

  test('`tatewaku`: six waving lines down the print area, at the back cap; the narrow printed pattern in a silent room', async () => {
    const view = await renderPattern(TatewakuPattern);
    expect(view.getByTestId('viz-line-band-rule-tatewaku')).toBeTruthy();
    const lines = view.getAllByTestId(/^viz-line-band-rule-tatewaku-line-\d$/) as unknown as Node[];
    expect(lines).toHaveLength(TATEWAKU_LINES);
    const pitch = (AREA.right - AREA.left) / TATEWAKU_LINES;
    lines.forEach((line, i) => {
      expect(value(line, 'mode')).toBe('polygon');
      expect(value(line, 'strokeWidth')).toBe(1);
      expect(value(line, 'opacity')).toBe(BACK_OPACITY_MAX);
      const points = value(line, 'points') as Point[];
      expect(points).toHaveLength(TATEWAKU_SEGMENTS + 1);
      inArea(points);
      expect(points[0]!.y).toBe(AREA.top);
      expect(points.at(-1)!.y).toBeCloseTo(AREA.bottom, 9);
      // At rest: within the rest swing of its column's middle, and not a straight rule.
      const middle = AREA.left + pitch * (i + 0.5);
      const off = points.map((p) => Math.abs(p.x - middle));
      expect(Math.max(...off)).toBeLessThanOrEqual(TATEWAKU_AMP_REST * pitch + 1e-9);
      expect(Math.max(...off)).toBeGreaterThan(0.5 * TATEWAKU_AMP_REST * pitch);
    });
    expect(view.queryAllByTestId(/^line-band-rule-\d+$/)).toHaveLength(0);
  });

  test('`tatewaku` under reduced motion is the same still pattern', async () => {
    const view = await renderPattern(TatewakuPattern, { reducedMotion: true });
    const lines = view.getAllByTestId(/^viz-line-band-rule-tatewaku-line-\d$/) as unknown as Node[];
    expect(lines).toHaveLength(TATEWAKU_LINES);
    for (const line of lines) expect(value(line, 'points')).toHaveLength(TATEWAKU_SEGMENTS + 1);
  });

  test('`tatewaku` without a print area draws nothing', async () => {
    const view = await renderPattern(TatewakuPattern, { area: null });
    expect(view.queryAllByTestId(/^viz-/)).toHaveLength(0);
  });

  // 2026-12-09 (pattern-bias fix): `stipple` has its own renderer.
  test('`stipple`: 24 rows of 12 dots in the print area, the smallest dots in a silent room, the flash twins dark', async () => {
    const view = await renderPattern(StipplePattern);
    expect(view.getByTestId('viz-line-band-rule-stipple')).toBeTruthy();
    const rows = view.getAllByTestId(/^viz-line-band-rule-stipple-row-\d+$/) as unknown as Node[];
    expect(rows).toHaveLength(STIPPLE_ROWS);
    let lastY = Infinity;
    for (const row of rows) {
      expect(value(row, 'mode')).toBe('points');
      expect(value(row, 'strokeCap')).toBe('round');
      expect(value(row, 'strokeWidth')).toBe(2 * STIPPLE_R_MIN);
      expect(value(row, 'opacity')).toBe(STIPPLE_OPACITY);
      expect(value(row, 'opacity')).toBeLessThanOrEqual(BACK_OPACITY_MAX);
      const points = value(row, 'points') as Point[];
      expect(points).toHaveLength(STIPPLE_COLS);
      inArea(points);
      // Row 0 is the foot row; each next row stands higher.
      expect(points[0]!.y).toBeLessThan(lastY);
      lastY = points[0]!.y;
    }
    const twins = view.getAllByTestId(/^viz-line-band-rule-stipple-flash-\d+$/) as unknown as Node[];
    expect(twins).toHaveLength(STIPPLE_ROWS);
    for (const twin of twins) {
      expect(value(twin, 'opacity')).toBe(0);
      expect(value(twin, 'color')).toBe('#ff5500');
    }
    // Its elements never match the foot rules' testIDs.
    expect(view.queryAllByTestId(/^line-band-rule-\d+$/)).toHaveLength(0);
  });

  test('`stipple` under reduced motion: the still print of the smallest dots, no flash twins', async () => {
    const view = await renderPattern(StipplePattern, { reducedMotion: true });
    const rows = view.getAllByTestId(/^viz-line-band-rule-stipple-row-\d+$/) as unknown as Node[];
    expect(rows).toHaveLength(STIPPLE_ROWS);
    for (const row of rows) {
      expect(value(row, 'strokeWidth')).toBe(2 * STIPPLE_R_MIN);
      expect(value(row, 'points')).toHaveLength(STIPPLE_COLS);
    }
    expect(view.queryAllByTestId(/^viz-line-band-rule-stipple-flash-/)).toHaveLength(0);
  });

  test('`stipple` without a print area draws nothing', async () => {
    const view = await renderPattern(StipplePattern, { area: null });
    expect(view.queryAllByTestId(/^viz-/)).toHaveLength(0);
  });

  test('`stipple` draws the whole grid under a clearance: the shared cut-out erases around the line (as for `ripple`)', async () => {
    const clearance = { x: 100, y: 200, width: 150, height: 60 };
    const view = await renderPattern(StipplePattern, { clearance, opacityScale: 0.6 });
    const rows = view.getAllByTestId(/^viz-line-band-rule-stipple-row-\d+$/) as unknown as Node[];
    for (const row of rows) {
      expect(value(row, 'points')).toHaveLength(STIPPLE_COLS);
      // opacityScale is told, never applied again.
      expect(value(row, 'opacity')).toBe(STIPPLE_OPACITY);
    }
  });

  describe('on the nameplate (`plate`, design spec §9.6)', () => {
    test('`wave`: clipped to the nameplate’s taller band, the lines thicker and darker, under the nameplate’s foot cap', async () => {
      const view = await renderPattern(WavePattern, { presence: 'plate' });
      const group = view.getByTestId('viz-line-band-rule-wave') as unknown as Node;
      expect(group.props.clip).toEqual({
        x: ROW.x,
        y: ROW.baseline - PLATE_METER_MAX_HEIGHT,
        width: ROW.width,
        height: PLATE_METER_MAX_HEIGHT,
      });
      const line = view.getByTestId('viz-line-band-rule-wave-line') as unknown as Node;
      expect(value(line, 'strokeWidth')).toBe(3);
      expect(value(line, 'opacity')).toBe(PLATE_FOOT_OPACITY_MAX);
      const lines = view.getAllByTestId(/^viz-line-band-rule-wave-/) as unknown as Node[];
      expect(lines).toHaveLength(3);
      for (const l of lines) {
        expect(value(l, 'opacity')).toBeLessThanOrEqual(PLATE_FOOT_OPACITY_MAX);
        expect(value(l, 'strokeWidth')).toBeGreaterThanOrEqual(2);
        expect(value(l, 'points')).toHaveLength(WAVE_SAMPLES + 1);
      }
    });

    test('`ripple`: the rings and the flash twin are 2 px, still nothing visible before a kick', async () => {
      const view = await renderPattern(RipplePattern, { presence: 'plate' });
      const rings = view.getAllByTestId(/^viz-line-band-rule-ripple-\d$/) as unknown as Node[];
      expect(rings).toHaveLength(RIPPLE_MAX_RINGS);
      for (const ring of rings) {
        expect(value(ring, 'strokeWidth')).toBe(2);
        expect(value(ring, 'opacity')).toBe(0);
      }
      const flash = view.getByTestId('viz-line-band-rule-ripple-flash') as unknown as Node;
      expect(value(flash, 'strokeWidth')).toBe(2);
      expect(value(flash, 'opacity')).toBe(0);
    });

    test('`ripple` under reduced motion: the two still rings, thicker and darker, under the nameplate’s back cap', async () => {
      const view = await renderPattern(RipplePattern, { presence: 'plate', reducedMotion: true });
      const still = view.getAllByTestId(/^viz-line-band-rule-ripple-still-/) as unknown as Node[];
      expect(still).toHaveLength(2);
      still.forEach((ring, i) => {
        expect(value(ring, 'r')).toBe(RIPPLE_STILL_RADII[i]);
        expect(value(ring, 'strokeWidth')).toBe(2);
        expect(value(ring, 'opacity')).toBe(0.3);
        expect(value(ring, 'opacity')).toBeGreaterThan(RIPPLE_STILL_OPACITY);
        expect(value(ring, 'opacity')).toBeLessThanOrEqual(PLATE_BACK_OPACITY_MAX);
      });
    });

    test('`landscape`: every line 2 px and darker, the contours under the nameplate’s back cap, still in the print area', async () => {
      const view = await renderPattern(LandscapePattern, { presence: 'plate' });
      const horizon = view.getByTestId('viz-line-band-rule-landscape-horizon') as unknown as Node;
      expect(value(horizon, 'height')).toBe(2);
      expect(value(horizon, 'opacity')).toBe(0.25);
      expect(value(horizon, 'opacity')).toBeGreaterThan(LANDSCAPE_HORIZON_OPACITY);
      const rays = view.getByTestId('viz-line-band-rule-landscape-rays') as unknown as Node;
      expect(value(rays, 'strokeWidth')).toBe(2);
      expect(value(rays, 'opacity')).toBeLessThanOrEqual(PLATE_BACK_OPACITY_MAX);
      const contours = view.getAllByTestId(/^viz-line-band-rule-landscape-contour-/) as unknown as Node[];
      expect(contours).toHaveLength(LANDSCAPE_CONTOURS);
      for (const c of contours) {
        expect(value(c, 'height')).toBe(2);
        expect(value(c, 'opacity')).toBeLessThanOrEqual(PLATE_BACK_OPACITY_MAX);
        expect(value(c, 'x')).toBeGreaterThanOrEqual(AREA.left);
        expect(value(c, 'x') + value(c, 'width')).toBeLessThanOrEqual(AREA.right + 1e-9);
        expect(value(c, 'y') + value(c, 'height')).toBeLessThanOrEqual(AREA.bottom + 1e-9);
      }
      const ridges = view.getAllByTestId(/^viz-line-band-rule-landscape-ridge-\d$/) as unknown as Node[];
      expect(ridges).toHaveLength(LANDSCAPE_RIDGE_LAYERS);
      ridges.forEach((ridge, layer) => {
        expect(value(ridge, 'strokeWidth')).toBe(2);
        expect(value(ridge, 'opacity')).toBe(LANDSCAPE_PLATE_RIDGE_OPACITIES[layer]);
        expect(value(ridge, 'opacity')).toBeLessThanOrEqual(PLATE_BACK_OPACITY_MAX);
      });
      for (const rock of view.getAllByTestId(/^viz-line-band-rule-landscape-rock-\d$/) as unknown as Node[]) {
        expect(value(rock, 'strokeWidth')).toBe(2);
        expect(value(rock, 'opacity')).toBeLessThanOrEqual(PLATE_BACK_OPACITY_MAX);
      }
    });

    test('`ring`: the rules 2 px at the nameplate’s back cap, the same dial', async () => {
      const view = await renderPattern(RingPattern, { presence: 'plate' });
      const rules = view.getByTestId('viz-line-band-rule-ring-rules') as unknown as Node;
      expect(value(rules, 'strokeWidth')).toBe(2);
      expect(value(rules, 'opacity')).toBe(PLATE_BACK_OPACITY_MAX);
      expect(value(rules, 'points')).toHaveLength(RING_RULES * 2);
    });

    test('`tatewaku`: the lines 2 px, under the nameplate’s back cap, the same six', async () => {
      const view = await renderPattern(TatewakuPattern, { presence: 'plate' });
      const lines = view.getAllByTestId(/^viz-line-band-rule-tatewaku-line-\d$/) as unknown as Node[];
      expect(lines).toHaveLength(TATEWAKU_LINES);
      for (const line of lines) {
        expect(value(line, 'strokeWidth')).toBe(2);
        expect(value(line, 'opacity')).toBeLessThanOrEqual(PLATE_BACK_OPACITY_MAX);
        expect(value(line, 'points')).toHaveLength(TATEWAKU_SEGMENTS + 1);
      }
    });

    test('`stipple`: larger, darker dots under the nameplate’s back cap, still inside the print area', async () => {
      const view = await renderPattern(StipplePattern, { presence: 'plate' });
      const rows = view.getAllByTestId(/^viz-line-band-rule-stipple-row-\d+$/) as unknown as Node[];
      expect(rows).toHaveLength(STIPPLE_ROWS);
      for (const row of rows) {
        expect(value(row, 'strokeWidth')).toBe(2 * STIPPLE_PLATE_R_MIN);
        expect(value(row, 'opacity')).toBe(STIPPLE_PLATE_OPACITY);
        expect(value(row, 'opacity')).toBeLessThanOrEqual(PLATE_BACK_OPACITY_MAX);
        const points = value(row, 'points') as Point[];
        for (const p of points) {
          expect(p.x - STIPPLE_PLATE_R_MAX).toBeGreaterThanOrEqual(AREA.left - 1e-9);
          expect(p.x + STIPPLE_PLATE_R_MAX).toBeLessThanOrEqual(AREA.right + 1e-9);
          expect(p.y - STIPPLE_PLATE_R_MAX).toBeGreaterThanOrEqual(AREA.top - 1e-9);
          expect(p.y + STIPPLE_PLATE_R_MAX).toBeLessThanOrEqual(AREA.bottom + 1e-9);
        }
      }
      expect(STIPPLE_PLATE_R_MAX).toBeGreaterThan(STIPPLE_R_MAX);
    });
  });

  test.each([
    ['moire', MoirePattern, /-moire-ring-\d+-\d+$/, 20, 26],
    ['moonpath', MoonpathPattern, /-moonpath-row-\d+$/, 24, 34],
    ['squeeze', SqueezePattern, /-squeeze-rule-\d+$/, 12, 20],
    ['suminagashi', SuminagashiPattern, /-suminagashi-field-\d+-strand-\d+$/, 12, 16],
  ] as const)('`%s` on the nameplate draws more under `bold` than without it', async (_key, Pattern, id, normal, bold) => {
    const view = await renderPattern(Pattern, { presence: 'plate' });
    expect(view.getAllByTestId(id)).toHaveLength(normal);
    await view.unmount();
    const larger = await renderPattern(Pattern, { presence: 'plate', bold: true });
    expect(larger.getAllByTestId(id)).toHaveLength(bold);
  });

  test('`opacityScale` is told, never applied again by a renderer (no 0.6 × 0.6)', async () => {
    const view = await renderPattern(LandscapePattern, { opacityScale: 0.6 });
    const horizon = view.getByTestId('viz-line-band-rule-landscape-horizon') as unknown as Node;
    const full = await renderPattern(LandscapePattern, { opacityScale: 1 });
    const horizonFull = full.getAllByTestId('viz-line-band-rule-landscape-horizon').at(-1) as unknown as Node;
    expect(value(horizon, 'opacity')).toBe(value(horizonFull, 'opacity'));
  });
});

describe('LineCutout (decision 6)', () => {
  const time = makeMutable(10_000);
  const LINE = { x: 100, y: 200, width: 120, height: 60 };
  const open: CutoutHole = { key: 'line:1', bounds: LINE, motion: 'open', startMs: 9_000, durationMs: 400 };
  const close: CutoutHole = { key: 'line:0', bounds: { ...LINE, y: 300 }, motion: 'close', startMs: 9_000, durationMs: 300 };
  const life = { mounts: 0, unmounts: 0 };
  function Child() {
    useEffect(() => {
      life.mounts += 1;
      return () => {
        life.unmounts += 1;
      };
    }, []);
    return null;
  }
  const cut = (props: { active: boolean; edge: 'soft' | 'hard'; holes: CutoutHole[] }) => (
    <LineCutout {...props} time={time} testID="cut">
      <Child />
    </LineCutout>
  );

  beforeEach(() => {
    life.mounts = 0;
    life.unmounts = 0;
  });

  test('soft: one offscreen layer, each hole a blurred rounded rect erasing the pattern (dstOut)', async () => {
    const view = await render(cut({ active: true, edge: 'soft', holes: [close, open] }));
    const group = view.getByTestId('cut') as unknown as Node;
    expect(group.props.layer).toBe(true);
    expect(group.props.clip).toBeUndefined();
    const holes = view.getAllByTestId(/^cut-hole-/) as unknown as Node[];
    expect(holes).toHaveLength(2);
    for (const h of holes) expect(value(h, 'blendMode')).toBe('dstOut');
    // Both motions are over at 10 000: the arriving hole is open, the leaving one shut.
    const opened = view.getByTestId('cut-hole-open') as unknown as Node;
    const closed = view.getByTestId('cut-hole-close') as unknown as Node;
    expect(value(opened, 'width')).toBeGreaterThan(LINE.width + 32);
    expect(value(closed, 'width')).toBe(0);
  });

  test('hard: an inverted rounded clip around the line on stage, no layer, no drawn holes', async () => {
    const view = await render(cut({ active: true, edge: 'hard', holes: [close, open] }));
    const group = view.getByTestId('cut') as unknown as Node;
    expect(group.props.layer).toBe(false);
    expect(group.props.invertClip).toBe(true);
    expect(group.props.clip.rect).toEqual({ x: 84, y: 184, width: 152, height: 92 });
    expect(view.queryAllByTestId(/^cut-hole-/)).toHaveLength(0);
  });

  test('inactive: nothing cut; switching it on and off never remounts the pattern inside', async () => {
    const view = await render(cut({ active: false, edge: 'soft', holes: [open] }));
    expect((view.getByTestId('cut') as unknown as Node).props.layer).toBe(false);
    expect(view.queryAllByTestId(/^cut-hole-/)).toHaveLength(0);
    await view.rerender(cut({ active: true, edge: 'soft', holes: [open] }));
    await view.rerender(cut({ active: true, edge: 'hard', holes: [open] }));
    await view.rerender(cut({ active: false, edge: 'soft', holes: [] }));
    expect(life).toEqual({ mounts: 1, unmounts: 0 });
  });
});
