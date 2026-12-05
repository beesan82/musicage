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
import { LANDSCAPE_CONTOURS, LANDSCAPE_HORIZON_OPACITY } from '../landscape';
import { LandscapePattern } from '../LandscapePattern';
import { RIPPLE_MAX_RINGS, RIPPLE_STILL_OPACITY, RIPPLE_STILL_RADII } from '../ripple';
import { RipplePattern } from '../RipplePattern';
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
    });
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
