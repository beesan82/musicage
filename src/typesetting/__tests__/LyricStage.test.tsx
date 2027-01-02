import { act, render } from '@testing-library/react-native';
import { useEffect } from 'react';
import type { ReactElement } from 'react';
import { interpolateColor, makeMutable } from 'react-native-reanimated';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import type { BeatState } from '../../beat/types';
import { lightHexFor, rgbaOf } from '../../direction/palettes';
import { directSongByRules } from '../../direction/ruleBasedDirector';
import { INK_TINT_MAX } from '../../direction/surge';
import { DEFAULT_PALETTE } from '../../direction/types';
import type { SongDirection } from '../../direction/types';
import { RECOGNITION_COPY, unsyncedNote } from '../../recognition/recognitionCopy';
import type { LyricLine, UnsyncedKind } from '../../recognition/types';
import { IDLE_FOCUS } from '../../textures/surfaceModel';
import * as textureBackground from '../../textures/TextureBackground';
import { dropDip, hexToRgb01 } from '../../textures/textureShader';
import { VIZ_GAIN } from '../../visualizer/discipline';
import { HANDOVER_WAIT_MAX_MS, REACH_MAX } from '../../visualizer/link';
import { PATTERN_RENDERERS } from '../../visualizer/registry';
import type { PatternRendererProps } from '../../visualizer/registry';
import {
  METER_BASE_HEIGHT,
  METER_BOLD_RULE_COUNT,
  METER_MAX_HEIGHT,
  METER_RULE_COUNT,
  METER_RULE_WIDTH,
  PLATE_METER_RULE_WIDTH,
} from '../bandMeter';
import * as fonts from '../fonts';
import * as glyphSway from '../glyphSway';
import * as idleComposition from '../idleComposition';
import { composeClock, UNRECOGNIZED_IDLE_FACES } from '../idleComposition';
import { layoutLine, printArea, SIZE_RATIO } from '../layout';
import { HEAD_SCALE, PARTICLE_SCALE } from '../microType';
import { anchoredTime, LyricStage } from '../LyricStage';
import type { LyricStageProps } from '../LyricStage';
import { furinAngleDeg, furinArea, FURIN_THREAD_ROOM } from '../lineParts';
import * as motion from '../motion';
import { lineArea } from '../Ornaments';
import {
  composePlainSheet,
  PLAIN_BODY_DELAY_MS,
  PLAIN_BODY_FADE_MS,
  PLAIN_EXIT_MS,
} from '../plainSheet';
import type { LineStaging, StageMoment } from '../stageForce';
import { surgeAccent } from '../surgeColors';
import type { BeatSharedValues } from '../useBeatSharedValues';

const METRICS = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 47, left: 0, right: 0, bottom: 34 },
};

function inProvider(element: ReactElement) {
  return <SafeAreaProvider initialMetrics={METRICS}>{element}</SafeAreaProvider>;
}

const sv = (value: number) => makeMutable(value);
const beatValues: BeatSharedValues = {
  pulse: sv(0),
  phase: sv(0),
  bar: sv(2),
  confidence: sv(0.9),
  energy: sv(0.3),
  lastOnsetAtMs: sv(0),
  nextBeatAtMs: sv(0),
  periodMs: sv(0),
  low: sv(0),
  mid: sv(0),
  high: sv(0),
  surge: sv(0),
  silence: sv(0),
  write: () => {},
};

function renderStage(props: Omit<LyricStageProps, 'beatValues'>) {
  return render(inProvider(<LyricStage beatValues={beatValues} {...props} />));
}

function toLines(texts: string[]): LyricLine[] {
  return texts.map((text, i) => ({ startMs: i * 4000, text }));
}

function synced(texts: string[], index: number, songDirection?: SongDirection): LyricStageProps['source'] {
  return {
    kind: 'synced',
    lines: toLines(texts),
    direction: songDirection ?? directSongByRules(texts, 's'),
    scheduled: { index, startedAtMs: 0, isEmpty: (texts[index] ?? '').trim() === '' },
    track: null,
  };
}

const TEXTS = ['夜の底で', '走れ！'];
const direction = directSongByRules(TEXTS, 's');
const beat: BeatState = {
  bpm: 120,
  confidence: 0.9,
  phase: 0,
  pulse: 0,
  bar: 2,
  barConfidence: 0,
  nextBeatAtMs: null,
  energy: 0.3,
  silence: false,
};

type Node = { type: unknown; props: Record<string, any>; queryAll: (p: (n: Node) => boolean) => Node[] };
const textsIn = (node: Node) => node.queryAll((n) => n.type === 'skText');

// The stage's own layout of a line: in the print area less the room of the
// line's ornament (visual overhaul spec §3d). The jest Font makes every glyph
// sizePx wide, ascent −0.88, descent 0.12; the caption row is gothic xs and the
// numeral gothic s.
const STAGE_VIEWPORT = { width: 390, height: 844, insetTop: 47, insetBottom: 34 };
const jestMeasure = (_char: string, sizePx: number) => ({ advance: sizePx, ascent: -sizePx * 0.88, descent: sizePx * 0.12 });
const STAGE_AREA = printArea(STAGE_VIEWPORT, -390 * 0.045 * 0.88);
const NUMERAL_METRICS = { ascent: -390 * 0.06 * 0.88, descent: 390 * 0.06 * 0.12 };
// The synced line is set with micro typesetting (design spec §9.3 rule 6).
const stageLayout = (text: string, line: SongDirection['lines'][number]) =>
  layoutLine(text, line, STAGE_VIEWPORT, jestMeasure, lineArea(STAGE_AREA, line, NUMERAL_METRICS, STAGE_VIEWPORT.width * SIZE_RATIO.xl), { micro: true });
// The idle clock's wall time in the tests that read it: a Sunday, half a
// second into 09:05:07 (local time), so the next tick is 500 ms (+ slack) away.
const CLOCK_NOW = new Date(2026, 10, 8, 9, 5, 7, 500);
/** The character drawn by the glyph with this testID. */
const charOf = (view: { getByTestId: (id: string) => unknown }, testID: string) =>
  textsIn(view.getByTestId(testID) as Node)[0]?.props.text as string;
/** A row of the clock read from its glyph testIDs (date 0+, time 100+, seconds 200+). */
const clockRow = (view: { getAllByTestId: (id: RegExp) => unknown[] }, from: number) =>
  (view.getAllByTestId(/^glyph-/) as Node[])
    .map((g) => ({ index: Number(String(g.props.testID).replace('glyph-', '')), text: textsIn(g)[0]?.props.text }))
    .filter(({ index }) => index >= from && index < from + 100)
    .sort((a, b) => a.index - b.index)
    .map(({ text }) => text)
    .join('');

// Reanimated's jest runtime hands its UI-thread work (starting and stopping
// the mappers behind useDerivedValue, the useFrameCallback loop that advances
// the stage clock) to `setTimeout(…, 0)`. On real timers that work lands
// whenever the event loop reaches it: sometimes inside the next render,
// sometimes after the assertions, so a spy on the motion could see a layer
// that had already left the stage, or a clock that had drifted by a frame.
// Fake timers keep it pending until a test flushes it on purpose.
beforeEach(() => {
  jest.useFakeTimers();
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

test('renders the stage and the texture background in idle', async () => {
  const { getByTestId, getAllByTestId } = await renderStage({
    source: { kind: 'idle', direction: null, track: null },
    beat,
    nowMonotonicMs: 0,
  });
  expect(getByTestId('lyric-stage')).toBeTruthy();
  expect(getByTestId('texture-background')).toBeTruthy();
  expect(getAllByTestId(/^glyph-/).length).toBeGreaterThanOrEqual(5);
});

test('renders one glyph per non-space character of the active synced line', async () => {
  const { getAllByTestId } = await renderStage({
    source: {
      kind: 'synced',
      lines: toLines(TEXTS),
      direction,
      scheduled: { index: 0, startedAtMs: 0, isEmpty: false },
      track: null,
    },
    beat,
    nowMonotonicMs: 100,
  });
  expect(getAllByTestId(/^glyph-/)).toHaveLength(4);
});

test('lays out the trimmed line text so emphasis indices line up, skipping spaces', async () => {
  const { getAllByTestId } = await renderStage({
    source: synced(['  夜の 底で  '], 0),
    beat,
    nowMonotonicMs: 100,
  });
  expect(getAllByTestId(/^glyph-/).map((g) => g.props.testID)).toEqual([
    'glyph-0',
    'glyph-1',
    'glyph-3',
    'glyph-4',
  ]);
});

test('renders the idle clock when the scheduled line is empty', async () => {
  jest.setSystemTime(CLOCK_NOW);
  const source = synced(['夜の底で', ''], 1);
  const view = await renderStage({
    source: { ...source, track: { title: 'Song', artist: 'Band' } },
    beat,
    nowMonotonicMs: 100,
  });
  expect(clockRow(view, 100)).toBe('09:05');
  expect(clockRow(view, 200)).toBe(':07');
  expect(clockRow(view, 0)).toBe('11月8日（日）');
  expect(view.getByTestId('idle-caption').props.text).toBe('Band — Song');
});

test('renders the idle clock before any line is scheduled', async () => {
  jest.setSystemTime(CLOCK_NOW);
  const view = await renderStage({ source: synced(TEXTS, -1), beat, nowMonotonicMs: 100 });
  expect(clockRow(view, 100)).toBe('09:05');
});

describe('the idle clock keeps wall time', () => {
  const idle = { kind: 'idle', direction: null, track: null } as const;
  const at = (extra: Partial<LyricStageProps> = {}) => (
    <LyricStage beatValues={beatValues} source={idle} beat={beat} nowMonotonicMs={0} {...extra} />
  );
  // Advances in steps of at most a second, one act each. Inside a single act
  // every tick's setClockNow is batched into one render, so a long synchronous
  // advance would show only the last second and compose the clock once.
  const advance = async (ms: number) => {
    let left = ms;
    do {
      const step = Math.min(left, 1000);
      await act(async () => {
        jest.advanceTimersByTime(step);
      });
      left -= step;
    } while (left > 0);
  };

  // 52 one-second acts, each running a second of the stage's frame loop and a
  // re-render: more than the default 5 s of real time.
  test('ticks on each second boundary, in place: the same glyph keys, only the digits change', async () => {
    jest.setSystemTime(CLOCK_NOW);
    const view = await render(inProvider(at()));
    const keys = (view.getAllByTestId(/^glyph-/) as unknown as Node[]).map((g) => g.props.testID);
    expect(charOf(view, 'glyph-202')).toBe('7');
    // 09:05:07.500: the next tick is 500 ms (plus slack) away.
    await advance(400);
    expect(charOf(view, 'glyph-202')).toBe('7');
    await advance(200);
    expect(charOf(view, 'glyph-202')).toBe('8');
    // The colons never blink.
    expect(charOf(view, 'glyph-102')).toBe(':');
    expect(charOf(view, 'glyph-200')).toBe(':');
    // Into the next minute.
    await advance(52_000);
    expect(clockRow(view, 100)).toBe('09:06');
    expect(clockRow(view, 200)).toBe(':00');
    expect((view.getAllByTestId(/^glyph-/) as unknown as Node[]).map((g) => g.props.testID)).toEqual(keys);
  }, 30_000);

  test('does not follow the bar, and keeps going through silence', async () => {
    jest.setSystemTime(CLOCK_NOW);
    const view = await render(inProvider(at()));
    await view.rerender(inProvider(at({ beat: { ...beat, bar: 9, silence: true } })));
    expect(clockRow(view, 200)).toBe(':07');
    await advance(2_000);
    expect(clockRow(view, 200)).toBe(':09');
  });

  test('recomposes at most once a second, and not at all while a line is on stage', async () => {
    jest.setSystemTime(CLOCK_NOW);
    const spy = jest.spyOn(idleComposition, 'composeClock');
    const view = await render(inProvider(at()));
    // Settle one step first: the mount's own flush can recompose once more
    // after the clear, which is not a tick and must not count as one.
    await advance(1_000);
    spy.mockClear();
    await advance(5_000);
    expect(spy.mock.calls.length).toBeGreaterThanOrEqual(4);
    expect(spy.mock.calls.length).toBeLessThanOrEqual(5);

    await view.rerender(
      inProvider(<LyricStage beatValues={beatValues} source={synced(TEXTS, 0)} beat={beat} nowMonotonicMs={0} />),
    );
    spy.mockClear();
    await advance(5_000);
    expect(spy).not.toHaveBeenCalled();
  });

  test('the seconds ticking does not replay the entrance', async () => {
    jest.setSystemTime(CLOCK_NOW);
    const spy = jest.spyOn(motion, 'glyphTransform');
    const view = await render(inProvider(at()));
    await advance(0);
    const entrance = new Set(
      spy.mock.calls.map(([input]) => (input as motion.MotionInput).timeMs - (input as motion.MotionInput).elapsedMs),
    );
    spy.mockClear();
    await advance(3_000);
    // Whatever the frames evaluated, every glyph is still timed from the same start.
    for (const [input] of spy.mock.calls) {
      const { timeMs, elapsedMs } = input as motion.MotionInput;
      expect(entrance).toContain(timeMs - elapsedMs);
    }
    expect(view.getAllByTestId(/^glyph-/).length).toBeGreaterThan(8);
  });
});

describe("the lamp's focus (focusTarget)", () => {
  const VIEWPORT = STAGE_VIEWPORT;
  const centreOf = (index: number) => {
    const { bounds } = stageLayout(TEXTS[index]!, direction.lines[index]!);
    return { x: (bounds.x + bounds.width / 2) / VIEWPORT.width, y: (bounds.y + bounds.height / 2) / VIEWPORT.height };
  };
  const focusOf = (spy: jest.SpyInstance) => {
    const props = spy.mock.calls.at(-1)![0] as { focus?: { value: { x: number; y: number } } };
    return props.focus!.value;
  };
  const at = (index: number) => (
    <LyricStage beatValues={beatValues} source={synced(TEXTS, index)} beat={beat} nowMonotonicMs={100} />
  );

  test('the background gets the line on stage’s bounds centre, in uv, and follows a line change', async () => {
    const spy = jest.spyOn(textureBackground, 'TextureBackground');
    const view = await render(inProvider(at(0)));
    const first = focusOf(spy);
    expect(first.x).toBeCloseTo(centreOf(0).x, 5);
    expect(first.y).toBeCloseTo(centreOf(0).y, 5);

    await view.rerender(inProvider(at(1)));
    const second = focusOf(spy);
    expect(second.x).toBeCloseTo(centreOf(1).x, 5);
    expect(second.y).toBeCloseTo(centreOf(1).y, 5);
  });

  test("in idle the focus is the centre of the clock's HH:MM", async () => {
    jest.setSystemTime(CLOCK_NOW);
    const spy = jest.spyOn(textureBackground, 'TextureBackground');
    await renderStage({ source: { kind: 'idle', direction: null, track: null }, beat, nowMonotonicMs: 0 });
    // The jest font (every face): advance sizePx, ascent −0.88, descent 0.12.
    const { focus: expected } = composeClock(CLOCK_NOW, VIEWPORT, null, jestMeasure, jestMeasure);
    const focus = focusOf(spy);
    expect(focus.x).toBeCloseTo(expected!.x / VIEWPORT.width, 5);
    expect(focus.y).toBeCloseTo(expected!.y / VIEWPORT.height, 5);
    expect(focus).not.toEqual(IDLE_FOCUS);
  });

  test('the lamp holds still while the clock ticks', async () => {
    jest.setSystemTime(CLOCK_NOW);
    const spy = jest.spyOn(textureBackground, 'TextureBackground');
    await renderStage({ source: { kind: 'idle', direction: null, track: null }, beat, nowMonotonicMs: 0 });
    const first = { ...focusOf(spy) };
    await act(async () => {
      jest.advanceTimersByTime(61_000);
    });
    expect(focusOf(spy)).toEqual(first);
  });

  test('without typefaces (no anchor yet) the focus rests a little above the centre', async () => {
    jest.spyOn(fonts, 'useStageTypefaces').mockReturnValue(null);
    const spy = jest.spyOn(textureBackground, 'TextureBackground');
    await renderStage({ source: { kind: 'idle', direction: null, track: null }, beat, nowMonotonicMs: 0 });
    expect(focusOf(spy)).toEqual(IDLE_FOCUS);
  });

  test('the focus is written only when it moves, not on every render', async () => {
    const spy = jest.spyOn(textureBackground, 'TextureBackground');
    const view = await render(inProvider(at(0)));
    const written = focusOf(spy);
    // A new beat re-renders the stage; the line, and so the focus, stay.
    await view.rerender(
      inProvider(
        <LyricStage
          beatValues={beatValues}
          source={synced(TEXTS, 0)}
          beat={{ ...beat, pulse: 0.8 }}
          nowMonotonicMs={100}
        />,
      ),
    );
    expect(focusOf(spy)).toBe(written);
  });

  test('the stage hands the silence flag to the background', async () => {
    const spy = jest.spyOn(textureBackground, 'TextureBackground');
    await renderStage({ source: synced(TEXTS, 0), beat, nowMonotonicMs: 100 });
    expect((spy.mock.calls.at(-1)![0] as { silence?: unknown }).silence).toBe(beatValues.silence);
  });
});

test('renders no glyphs but still the background while typefaces are loading', async () => {
  jest.spyOn(fonts, 'useStageTypefaces').mockReturnValue(null);
  const { getByTestId, queryAllByTestId } = await renderStage({
    source: synced(TEXTS, 0),
    beat,
    nowMonotonicMs: 100,
  });
  expect(getByTestId('lyric-stage')).toBeTruthy();
  expect(getByTestId('texture-background')).toBeTruthy();
  expect(queryAllByTestId(/^glyph-/)).toHaveLength(0);
});

test('emphasized glyphs of an accent line migrate to the accent colour across the line', async () => {
  const accented: SongDirection = {
    ...direction,
    palette: { background: '#000000', ink: '#EEEEEE', accent: '#FF0000' },
    lines: direction.lines.map((line) => ({ ...line, accent: true, emphasis: [0] })),
  };
  const colorAt = async (nowMonotonicMs: number) => {
    const { getAllByTestId, unmount } = await renderStage({
      source: synced(TEXTS, 0, accented),
      beat,
      nowMonotonicMs,
    });
    const colors = getAllByTestId(/^glyph-/).map(
      (g) => textsIn(g as unknown as Node)[0]?.props.color.value as string,
    );
    await unmount();
    return colors;
  };
  // 100ms into a 4000ms line the migration has barely started: not accent yet.
  const early = await colorAt(100);
  expect(early[0]).not.toBe('#FF0000');
  expect(early[0]).not.toBe('#EEEEEE');
  expect(early.slice(1)).toEqual(['#EEEEEE', '#EEEEEE', '#EEEEEE']);
  // At the line's end the emphasized glyph is fully accent.
  const late = await colorAt(4000);
  expect(late[0]).toBe(interpolateColor(1, [0, 1], ['#EEEEEE', '#FF0000']));
  expect(late.slice(1)).toEqual(['#EEEEEE', '#EEEEEE', '#EEEEEE']);
});

test('uses the ink colour for emphasized glyphs of a line without accent', async () => {
  const plain: SongDirection = {
    ...direction,
    lines: direction.lines.map((line) => ({ ...line, accent: false, emphasis: [0] })),
  };
  const { getAllByTestId } = await renderStage({
    source: synced(TEXTS, 0, plain),
    beat,
    nowMonotonicMs: 100,
  });
  const colors = getAllByTestId(/^glyph-/).map(
    (g) => textsIn(g as unknown as Node)[0]?.props.color.value,
  );
  expect(new Set(colors)).toEqual(new Set([direction.palette.ink]));
});

test('renders the previous and next lines small and faint, and hides them for an xl line', async () => {
  const texts = ['夜の底で', 'もう一度だけ走ってみる', '走れ！'];
  const threeDirection = directSongByRules(texts, 's');
  expect(threeDirection.lines[0]?.size).toBe('xl');
  expect(threeDirection.lines[1]?.size).not.toBe('xl');

  const middle = await renderStage({ source: synced(texts, 1, threeDirection), beat, nowMonotonicMs: 100 });
  const prev = middle.getByTestId('context-prev') as unknown as Node;
  const next = middle.getByTestId('context-next') as unknown as Node;
  expect(prev.props.opacity).toBe(0.5);
  expect(next.props.opacity).toBe(0.5);
  expect(textsIn(prev).map((n) => n.props.text)).toEqual([...'夜の底で']);
  expect(textsIn(next).map((n) => n.props.text)).toEqual([...'走れ！']);
  // Context lines are gothic xs: 0.045 of the 390px-wide viewport, never enlarged for emphasis,
  // with micro typesetting (design spec §9.3 rule 6): head glyph 1.18, particles 0.78.
  const sizeOf = (n: Node) => n.props.font.getSize() as number;
  const XS = 390 * 0.045;
  expect(textsIn(prev).map(sizeOf)).toEqual([XS * HEAD_SCALE, XS * PARTICLE_SCALE, XS, XS * PARTICLE_SCALE]);
  expect(textsIn(next).map(sizeOf)).toEqual([XS * HEAD_SCALE, XS, XS]);
  await middle.unmount();

  const first = await renderStage({ source: synced(texts, 0, threeDirection), beat, nowMonotonicMs: 100 });
  expect(first.queryByTestId('context-prev')).toBeNull();
  expect(first.queryByTestId('context-next')).toBeNull();
});

test('hides a context line whose neighbour text is empty', async () => {
  const { queryByTestId } = await renderStage({
    source: synced(['', 'もう一度だけ走ってみる', '走れ！'], 1),
    beat,
    nowMonotonicMs: 100,
  });
  expect(queryByTestId('context-prev')).toBeNull();
  expect(queryByTestId('context-next')).not.toBeNull();
});

describe('context lines beside the line on stage (visual overhaul spec §3c.3)', () => {
  const AREA = STAGE_AREA;
  // Fictional lines; the middle one is on stage.
  const texts = ['遠い灯の下で', '窓のむこうに朝を数えている', '名前のない歌'];
  // The classic placement (no `placement`): these tests measure the context
  // lines against the line where the classic layout puts it.
  const withLines = (overrides: Partial<SongDirection['lines'][number]>): SongDirection => {
    const base = directSongByRules(texts, 's');
    return {
      ...base,
      lines: base.lines.map((line) => ({ ...line, size: 'm' as const, emphasis: [], placement: undefined, ...overrides })),
    };
  };
  // Each glyph at its own size (micro typesetting sets some above or below xs).
  const boxOf = (node: Node) => {
    const glyphs = textsIn(node).map((n) => ({
      x: n.props.x as number,
      y: n.props.y as number,
      size: n.props.font.getSize() as number,
    }));
    return {
      left: Math.min(...glyphs.map((g) => g.x)),
      right: Math.max(...glyphs.map((g) => g.x + g.size)),
      top: Math.min(...glyphs.map((g) => g.y - g.size * 0.88)),
      bottom: Math.max(...glyphs.map((g) => g.y + g.size * 0.12)),
    };
  };
  const ruleOf = (view: Awaited<ReturnType<typeof renderStage>>, side: 'prev' | 'next') =>
    view.getByTestId(`context-${side}-rule`).props as { x: number; y: number; width: number; height: number };

  test('beside a horizontal line: prev right-aligned 28px above it, next left-aligned 28px below it', async () => {
    const songDirection = withLines({ orientation: 'horizontal' });
    const { bounds } = stageLayout(texts[1]!, songDirection.lines[1]!);
    const view = await renderStage({ source: synced(texts, 1, songDirection), beat, nowMonotonicMs: 100 });
    const prev = boxOf(view.getByTestId('context-prev') as unknown as Node);
    const next = boxOf(view.getByTestId('context-next') as unknown as Node);
    expect(prev.bottom).toBeCloseTo(bounds.y - 28, 5);
    expect(next.top).toBeCloseTo(bounds.y + bounds.height + 28, 5);
    // prev ends, rule included, at the line's right edge; next starts, rule included, at its left edge.
    const prevRule = ruleOf(view, 'prev');
    expect(prevRule.x + prevRule.width).toBeCloseTo(bounds.x + bounds.width, 5);
    expect(prevRule.x).toBeGreaterThan(prev.right);
    const nextRule = ruleOf(view, 'next');
    expect(nextRule.x).toBeCloseTo(bounds.x, 5);
    expect(nextRule.x + nextRule.width).toBeLessThan(next.left);
  });

  test('beside a vertical column block: prev to its upper right, next to its lower left', async () => {
    const songDirection = withLines({ orientation: 'vertical', layout: 'plain' });
    const { bounds } = stageLayout(texts[1]!, songDirection.lines[1]!);
    const view = await renderStage({ source: synced(texts, 1, songDirection), beat, nowMonotonicMs: 100 });
    const prev = boxOf(view.getByTestId('context-prev') as unknown as Node);
    const next = boxOf(view.getByTestId('context-next') as unknown as Node);
    expect(prev.left).toBeGreaterThanOrEqual(bounds.x + bounds.width + 28 - 1e-6);
    expect(prev.top).toBeLessThan(bounds.y + bounds.height / 2);
    expect(next.right).toBeLessThanOrEqual(bounds.x - 28 + 1e-6);
    expect(next.bottom).toBeGreaterThan(bounds.y + bounds.height / 2);
  });

  test('context lines stay inside the print area, never behind the controls (the old bottom-right defect)', async () => {
    // A long vertical line reaches the foot of the stage; its next line is
    // pulled up above the caption row and the controls.
    const long = ['遠い灯の下で', '窓のむこうに朝を数えているまだ名前のない歌をひとつ', '名前のない歌'];
    const base = directSongByRules(long, 's');
    const songDirection: SongDirection = {
      ...base,
      lines: base.lines.map((line) => ({
        ...line,
        size: 'm' as const,
        emphasis: [],
        orientation: 'vertical' as const,
      })),
    };
    const view = await renderStage({ source: synced(long, 1, songDirection), beat, nowMonotonicMs: 100 });
    for (const side of ['prev', 'next'] as const) {
      const box = boxOf(view.getByTestId(`context-${side}`) as unknown as Node);
      expect(box.top).toBeGreaterThanOrEqual(AREA.top - 1e-6);
      expect(box.bottom).toBeLessThanOrEqual(AREA.bottom + 1e-6);
      expect(box.left).toBeGreaterThanOrEqual(AREA.left - 1e-6);
      expect(box.right).toBeLessThanOrEqual(AREA.right + 1e-6);
    }
  });

  test('a next line of many rows under a horizontal line is pulled up off the reserved band (the same bottom as idle and the nameplate)', async () => {
    // Fictional: a next line long enough to wrap into several xs rows.
    const longNext = '朝を数えて'.repeat(24);
    const lines = ['遠い灯の下で', '窓のむこうに朝を数えている', longNext];
    const songDirection = withLines({ orientation: 'horizontal' });
    const view = await renderStage({ source: synced(lines, 1, songDirection), beat, nowMonotonicMs: 100 });
    const next = boxOf(view.getByTestId('context-next') as unknown as Node);
    const rule = ruleOf(view, 'next');
    // The print area's foot: the caption row's top less the margin, above the
    // controls (BOTTOM_RESERVED over the bottom inset). The idle clock and the
    // nameplate keep to this same bottom.
    const controlsTop = STAGE_VIEWPORT.height - STAGE_VIEWPORT.insetBottom - (18 + 48 + 16 + 48);
    expect(AREA.bottom).toBeLessThan(controlsTop);
    expect(next.bottom).toBeLessThanOrEqual(AREA.bottom + 1e-6);
    expect(rule.y + rule.height).toBeLessThanOrEqual(AREA.bottom + 1e-6);
    expect(next.top).toBeGreaterThanOrEqual(AREA.top - 1e-6);
  });

  test('a context line is the ink leaned toward the lamp, flat, with a 10×2 accent rule', async () => {
    const songDirection = withLines({ orientation: 'horizontal' });
    const view = await renderStage({ source: synced(texts, 1, songDirection), beat, nowMonotonicMs: 100 });
    const prev = view.getByTestId('context-prev') as unknown as Node;
    const light = lightHexFor(songDirection.palette);
    for (const text of textsIn(prev)) {
      expect(text.props.color.value).toBe(interpolateColor(0.3, [0, 1], [songDirection.palette.ink, light]));
      expect(text.queryAll((n) => n.type === 'skLinearGradient')).toHaveLength(0);
    }
    const rule = view.getByTestId('context-prev-rule').props;
    expect(rule.width).toBe(10);
    expect(rule.height).toBe(2);
    expect(rule.color.value).toBe(songDirection.palette.accent);
  });
});

describe('the grounding shadow and the ink body (visual overhaul spec §3c.1, §3c.2)', () => {
  const texts = ['遠い灯の下で', '窓のむこうに朝を数えている', '名前のない歌'];
  const shadowsIn = (node: Node) => node.queryAll((n) => n.type === 'skDropShadowImageFilter');

  test('one shadow for the whole line on stage, in the background at 0.6, and none on context lines', async () => {
    const base = directSongByRules(texts, 's');
    const songDirection: SongDirection = {
      ...base,
      lines: base.lines.map((line) => ({ ...line, size: 'm' as const })),
    };
    const view = await renderStage({ source: synced(texts, 1, songDirection), beat, nowMonotonicMs: 100 });
    const shadows = shadowsIn(view.container as unknown as Node);
    expect(shadows).toHaveLength(1);
    expect(shadows[0]!.props).toMatchObject({ dx: 0, dy: 2, blur: 3 });
    expect(shadows[0]!.props.color).toBe(rgbaOf(songDirection.palette.background, 0.6));
    const shadowed = view.getByTestId('line-shadow') as unknown as Node;
    const lineGlyphs = view.getAllByTestId(/^glyph-/) as unknown as Node[];
    expect(shadowed.queryAll((n) => /^glyph-/.test(n.props.testID ?? ''))).toHaveLength(lineGlyphs.length);
    expect(shadowed.queryAll((n) => /^context-/.test(n.props.testID ?? ''))).toHaveLength(0);
    expect(view.getByTestId('context-prev')).toBeTruthy();
  });

  test('idle: one shadow over all the idle glyphs, not over the caption or its rule (spec §3e)', async () => {
    const view = await renderStage({
      source: { kind: 'idle', direction: null, track: { title: '架空の歌', artist: '架空の人' } },
      beat,
      nowMonotonicMs: 0,
    });
    const shadows = shadowsIn(view.container as unknown as Node);
    expect(shadows).toHaveLength(1);
    expect(shadows[0]!.props).toMatchObject({ dx: 0, dy: 2, blur: 3 });
    const shadowed = view.getByTestId('idle-shadow') as unknown as Node;
    const idleGlyphs = view.getAllByTestId(/^glyph-/) as unknown as Node[];
    expect(idleGlyphs.length).toBeGreaterThanOrEqual(5);
    expect(shadowed.queryAll((n) => /^glyph-/.test(n.props.testID ?? ''))).toHaveLength(idleGlyphs.length);
    expect(shadowed.queryAll((n) => /^idle-caption/.test(n.props.testID ?? ''))).toHaveLength(0);
    expect(view.getByTestId('idle-caption')).toBeTruthy();
  });

  test('the line on stage is filled with the shared ink body, one draw per glyph', async () => {
    const songDirection = directSongByRules(texts, 's');
    const plain: SongDirection = {
      ...songDirection,
      lines: songDirection.lines.map((line) => ({ ...line, emphasis: [], accent: false })),
    };
    const view = await renderStage({ source: synced(texts, 1, plain), beat, nowMonotonicMs: 100 });
    const { palette } = plain;
    const expected = [
      interpolateColor(0.12, [0, 1], [palette.ink, lightHexFor(palette)]),
      interpolateColor(0.1, [0, 1], [palette.ink, palette.background]),
    ];
    for (const group of view.getAllByTestId(/^glyph-/) as unknown as Node[]) {
      const draws = textsIn(group);
      expect(draws.filter((t) => t.props.style !== 'stroke')).toHaveLength(1);
      for (const text of draws) {
        const gradients = text.queryAll((n) => n.type === 'skLinearGradient');
        expect(gradients).toHaveLength(1);
        expect(gradients[0]!.props.colors.value).toEqual(expected);
      }
    }
  });
});

describe('ornaments are printed marks, and everything keeps to the print area (visual overhaul spec §3d)', () => {
  // Fictional lines; the middle one is on stage.
  const texts = ['遠い灯の下で', '窓のむこうに朝を数えている', '名前のない歌'];
  type LineDirection = SongDirection['lines'][number];
  const withLines = (overrides: Partial<LineDirection>, lineTexts: string[] = texts): SongDirection => {
    const base = directSongByRules(lineTexts, 's');
    return {
      ...base,
      // The classic placement: the circle's radius cap and the "everything
      // inside" sweep below are about the ornaments, not about placement.
      lines: base.lines.map((line) => ({
        ...line,
        size: 'm' as const,
        emphasis: [],
        accent: false,
        placement: undefined,
        ...overrides,
      })),
    };
  };
  const stageWith = (songDirection: SongDirection, lineTexts: string[] = texts, bar = beat.bar) =>
    renderStage({ source: synced(lineTexts, 1, songDirection), beat: { ...beat, bar }, nowMonotonicMs: 100 });
  const props = (view: Awaited<ReturnType<typeof renderStage>>, id: string) =>
    view.getByTestId(id).props as Record<string, any>;

  test('rule: 3px, 12px past each end, ink at 0.7 or the accent on an accent line', async () => {
    const songDirection = withLines({ orientation: 'horizontal', ornament: 'rule' });
    const { palette } = songDirection;
    const { bounds } = stageLayout(texts[1]!, songDirection.lines[1]!);
    const view = await stageWith(songDirection);
    const rule = props(view, 'ornament-rule');
    expect(rule.strokeWidth).toBe(3);
    expect(rule.p1).toEqual({ x: bounds.x - 12, y: bounds.y + bounds.height + 8 });
    expect(rule.p2).toEqual({ x: bounds.x + bounds.width + 12, y: bounds.y + bounds.height + 8 });
    expect(rule.color.value).toBe(palette.ink);
    expect(rule.opacity).toBe(0.7);
    await view.unmount();

    const accented = await stageWith(withLines({ orientation: 'horizontal', ornament: 'rule', accent: true }));
    const accentRule = props(accented, 'ornament-rule');
    expect(accentRule.color.value).toBe(palette.accent);
    expect(accentRule.opacity).toBe(1);
  });

  test('frame: ink at 0.6, 1.5px 8px outside the line, and a 0.5px hairline 4px further out', async () => {
    const songDirection = withLines({ orientation: 'horizontal', ornament: 'frame' });
    const { bounds } = stageLayout(texts[1]!, songDirection.lines[1]!);
    const view = await stageWith(songDirection);
    expect(props(view, 'ornament-frame').opacity).toBe(0.6);
    const around = (gap: number) => ({
      x: bounds.x - gap,
      y: bounds.y - gap,
      width: bounds.width + 2 * gap,
      height: bounds.height + 2 * gap,
    });
    const inner = props(view, 'ornament-frame-inner');
    const outer = props(view, 'ornament-frame-outer');
    expect(inner).toMatchObject({ ...around(8), strokeWidth: 1.5, style: 'stroke' });
    expect(outer).toMatchObject({ ...around(12), strokeWidth: 0.5, style: 'stroke' });
    expect(inner.color.value).toBe(songDirection.palette.ink);
    expect(outer.color.value).toBe(songDirection.palette.ink);
  });

  test.each([
    ['horizontal', 'plain', [0, 2]],
    ['vertical', 'plain', [0, 2]],
    ['vertical', 'half-vertical', [0, 11]],
  ] as const)('bouten prints ink dots inside the %s print area (%s)', async (orientation, layout, emphasis) => {
    const song = withLines({
      font: 'mincho', orientation, layout, ornament: 'bouten', emphasis: [...emphasis], placement: 'top-right',
    });
    if (layout === 'half-vertical') {
      const glyphs = stageLayout(texts[1]!, song.lines[1]!).glyphs;
      expect(glyphs.find(glyph => glyph.index === emphasis[0])?.orientation).toBe('horizontal');
      expect(glyphs.find(glyph => glyph.index === emphasis[1])?.orientation).toBe('vertical');
    }
    const view = await stageWith(song);
    const group = props(view, 'ornament-bouten');
    expect(group.color.value).toBe(song.palette.ink);
    expect(group.opacity).toBe(0.8);
    expect(view.queryByTestId('bouten-1')).toBeNull();
    for (const index of emphasis) {
      const { cx, cy, r } = props(view, `bouten-${index}`);
      expect(cy - r).toBeGreaterThanOrEqual(STAGE_AREA.top);
      expect(cx - r).toBeGreaterThanOrEqual(STAGE_AREA.left);
      expect(cx + r).toBeLessThanOrEqual(STAGE_AREA.right);
      expect(cy + r).toBeLessThanOrEqual(STAGE_AREA.bottom);
    }
  });

  test('circle: the accent at 0.7, 1.5px, radius 0.6 of the line height', async () => {
    const songDirection = withLines({ orientation: 'horizontal', ornament: 'circle' });
    const { bounds } = stageLayout(texts[1]!, songDirection.lines[1]!);
    const view = await stageWith(songDirection);
    const circle = props(view, 'ornament-circle');
    expect(circle.r).toBeCloseTo(bounds.height * 0.6, 5);
    expect(circle.strokeWidth).toBe(1.5);
    expect(circle.opacity).toBe(0.7);
    expect(circle.color.value).toBe(songDirection.palette.accent);
  });

  test('grid: 1px ink lines at 0.10 over the print area', async () => {
    const view = await stageWith(withLines({ orientation: 'horizontal', ornament: 'grid' }));
    const grid = view.getByTestId('ornament-grid') as unknown as Node;
    expect(grid.props.opacity).toBe(0.1);
    const lines = grid.queryAll((n) => n.props.p1 !== undefined);
    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) expect(line.props.strokeWidth).toBe(1);
  });

  test('numeral: gothic s in the accent at the top right of the print area, a 24×2 ink rule under it', async () => {
    const songDirection = withLines({ orientation: 'horizontal', ornament: 'numeral' });
    const view = await stageWith(songDirection, texts, 123);
    const numeral = props(view, 'ornament-numeral');
    const S = 390 * 0.06;
    expect(numeral.text).toBe('23');
    expect(numeral.font.getSize()).toBeCloseTo(S);
    expect(numeral.color.value).toBe(songDirection.palette.accent);
    expect(numeral.x + 2 * S).toBeCloseTo(STAGE_AREA.right, 5);
    expect(numeral.y - S * 0.88).toBeCloseTo(STAGE_AREA.top, 5);
    const rule = props(view, 'ornament-numeral-rule');
    expect(rule).toMatchObject({ width: 24, height: 2 });
    expect(rule.x + rule.width).toBeCloseTo(STAGE_AREA.right, 5);
    expect(rule.y).toBeGreaterThan(numeral.y);
    expect(rule.color.value).toBe(songDirection.palette.ink);
  });

  test('none draws nothing', async () => {
    const view = await stageWith(withLines({ ornament: 'none' }));
    expect(view.queryAllByTestId(/^ornament-/)).toHaveLength(0);
  });

  test('the line, its context lines and its ornament stay inside the print area, for every ornament', async () => {
    // A long middle line fills the area (two columns, or two rows a size down).
    const long = ['遠い灯の下で', '窓のむこうに朝を数えているまだ名前のない歌をひとつ', '名前のない歌'];
    type Box = { left: number; top: number; right: number; bottom: number };
    // The jest Font: each character sizePx wide, ascent −0.88, descent 0.12.
    const textBox = (p: Record<string, any>): Box => {
      const size = p.font.getSize() as number;
      const width = size * [...(p.text as string)].length;
      return { left: p.x, top: p.y - size * 0.88, right: p.x + width, bottom: p.y + size * 0.12 };
    };
    const glyphBoxes = (node: Node): Box[] => textsIn(node).map((n) => textBox(n.props));
    const strokeBox = (p: Record<string, any>): Box => {
      const half = (p.strokeWidth ?? 0) / 2;
      if (p.p1 !== undefined) {
        // A line's butt ends stop at its points; its width runs across it.
        const flat = p.p1.y === p.p2.y;
        return {
          left: Math.min(p.p1.x, p.p2.x) - (flat ? 0 : half),
          right: Math.max(p.p1.x, p.p2.x) + (flat ? 0 : half),
          top: Math.min(p.p1.y, p.p2.y) - (flat ? half : 0),
          bottom: Math.max(p.p1.y, p.p2.y) + (flat ? half : 0),
        };
      }
      if (p.r !== undefined) {
        return { left: p.cx - p.r - half, right: p.cx + p.r + half, top: p.cy - p.r - half, bottom: p.cy + p.r + half };
      }
      if (p.text !== undefined) return textBox(p);
      const pad = p.style === 'stroke' ? half : 0;
      return { left: p.x - pad, top: p.y - pad, right: p.x + p.width + pad, bottom: p.y + p.height + pad };
    };
    const expectInside = (box: Box, label: string) => {
      const inside =
        box.left >= STAGE_AREA.left - 1e-6 &&
        box.right <= STAGE_AREA.right + 1e-6 &&
        box.top >= STAGE_AREA.top - 1e-6 &&
        box.bottom <= STAGE_AREA.bottom + 1e-6;
      expect({ label, box, inside }).toEqual({ label, box, inside: true });
    };

    for (const orientation of ['horizontal', 'vertical'] as const) {
      for (const ornament of ['rule', 'frame', 'circle', 'grid', 'numeral', 'none'] as const) {
        const label = `${orientation} ${ornament}`;
        const view = await stageWith(withLines({ orientation, ornament }, long), long, 99);
        const lineGlyphs = (view.getAllByTestId(/^glyph-/) as unknown as Node[]).flatMap(glyphBoxes);
        expect(lineGlyphs.length).toBeGreaterThan(0);
        for (const box of lineGlyphs) expectInside(box, `${label}: line`);
        for (const side of ['prev', 'next'] as const) {
          for (const box of glyphBoxes(view.getByTestId(`context-${side}`) as unknown as Node)) {
            expectInside(box, `${label}: context-${side}`);
          }
          expectInside(strokeBox(props(view, `context-${side}-rule`)), `${label}: context-${side}-rule`);
        }
        const marks = (view.queryAllByTestId(/^ornament-/) as unknown as Node[]).flatMap((node) =>
          node.props.testID === 'ornament-frame' || node.props.testID === 'ornament-grid'
            ? node.queryAll((n) => n !== node && (n.props.p1 !== undefined || n.props.width !== undefined))
            : [node],
        );
        if (ornament !== 'none') expect(marks.length).toBeGreaterThan(0);
        for (const mark of marks) expectInside(strokeBox(mark.props), `${label}: ${mark.props.testID ?? 'grid line'}`);
        await view.unmount();
      }
    }
  });

  test('idle glyphs share the same print area', async () => {
    const view = await renderStage({ source: { kind: 'idle', direction: null, track: null }, beat, nowMonotonicMs: 0 });
    const glyphs = view.getAllByTestId(/^glyph-/) as unknown as Node[];
    expect(glyphs.length).toBeGreaterThan(0);
    for (const node of glyphs) {
      for (const text of textsIn(node)) {
        const size = text.props.font.getSize() as number;
        expect(text.props.y - size * 0.88).toBeGreaterThanOrEqual(STAGE_AREA.top - 1e-6);
        expect(text.props.y + size * 0.12).toBeLessThanOrEqual(STAGE_AREA.bottom + 1e-6);
        expect(text.props.x).toBeGreaterThanOrEqual(STAGE_AREA.left - 1e-6);
        expect(text.props.x + size).toBeLessThanOrEqual(STAGE_AREA.right + 1e-6);
      }
    }
  });
});

test('renders a still stage with reducedMotion', async () => {
  const { getAllByTestId } = await renderStage({
    source: synced(TEXTS, 0),
    beat,
    nowMonotonicMs: 100,
    reducedMotion: true,
  });
  expect(getAllByTestId(/^glyph-/)).toHaveLength(4);
});

test.each([1280, 4000])('keeps the exiting line briefly after a %i ms line, then drops it', async (interval) => {
  const texts = ['Haze', '霧の窓'];
  const lines = [{ startMs: 0, text: texts[0]! }, { startMs: interval, text: texts[1]! }];
  const dropDirection: SongDirection = {
    ...direction,
    lines: direction.lines.map((line) => ({
      ...line,
      orientation: 'horizontal' as const,
      placement: 'center' as const,
      entrance: 'drop' as const,
      hold: 'still' as const,
    })),
  };
  const stageAt = (index: number, startedAtMs: number) => (
    <LyricStage
      beatValues={beatValues}
      source={{
        kind: 'synced',
        lines,
        direction: dropDirection,
        scheduled: { index, startedAtMs, isEmpty: false },
        track: null,
      }}
      beat={beat}
      nowMonotonicMs={startedAtMs}
    />
  );
  const view = await render(inProvider(stageAt(0, 0)));
  expect(view.getAllByTestId(/^glyph-/)).toHaveLength(4);
  expect(view.queryAllByTestId(/^exit-glyph-/)).toHaveLength(0);

  await view.rerender(inProvider(stageAt(1, interval)));
  // Both lines share a placement. The outgoing English line is drawn under the incoming Japanese line.
  expect(view.getAllByTestId(/^glyph-/)).toHaveLength(3);
  expect(view.getAllByTestId(/^exit-glyph-/)).toHaveLength(4);

  // The exit of a drop line runs 320ms (+80ms of slack in the stage's timer).
  await act(async () => {
    jest.advanceTimersByTime(600);
  });
  expect(view.queryAllByTestId(/^exit-glyph-/)).toHaveLength(0);
  expect(view.getAllByTestId(/^glyph-/)).toHaveLength(3);
});

test('draws stroke twins only for heavy lines (gothic-heavy face or bold weight)', async () => {
  const heavyDirection: SongDirection = {
    ...direction,
    lines: direction.lines.map((line) => ({
      ...line,
      font: 'gothic-heavy' as const,
      weight: 'regular' as const,
    })),
  };
  const heavy = await renderStage({
    source: synced(TEXTS, 0, heavyDirection),
    beat,
    nowMonotonicMs: 100,
  });
  expect(heavy.getAllByTestId(/^glyph-/)).toHaveLength(4);
  for (const group of heavy.getAllByTestId(/^glyph-/)) {
    expect(textsIn(group as unknown as Node)).toHaveLength(2);
  }
  await heavy.unmount();

  const plain = await renderStage({ source: synced(TEXTS, 0), beat, nowMonotonicMs: 100 });
  for (const group of plain.getAllByTestId(/^glyph-/)) {
    expect(textsIn(group as unknown as Node)).toHaveLength(1);
  }
});

test('passes the scheduler landing through to the line motion', async () => {
  const spy = jest.spyOn(motion, 'glyphTransform');
  const source: LyricStageProps['source'] = {
    kind: 'synced',
    lines: toLines(TEXTS),
    direction,
    scheduled: { index: 0, startedAtMs: 1000, isEmpty: false, landsAtMs: 1200 },
    track: null,
  };
  await renderStage({ source, beat, nowMonotonicMs: 1100 });
  const inputs = spy.mock.calls.map(([input]) => input as motion.MotionInput);
  expect(inputs.length).toBeGreaterThan(0);
  expect(inputs.some((i) => i.anticipationMs === 200 && i.elapsedMs === -100)).toBe(true);
});

describe('the recognition drop', () => {
  // Every line xl so no context lines join the glyph inputs; rise so the
  // drop override on the first line is visible.
  const dropDirection: SongDirection = {
    ...direction,
    lines: direction.lines.map((line) => ({
      ...line,
      size: 'xl' as const,
      entrance: 'rise' as const,
      hold: 'still' as const,
    })),
  };
  // A 120 BPM grid whose next head is 300 ms after the fire at 10_000.
  const gridValues: BeatSharedValues = {
    ...beatValues,
    nextBeatAtMs: sv(10_300),
    periodMs: sv(500),
    confidence: sv(0.9),
  };
  const idleSource = { kind: 'idle', direction: null, track: null } as const;
  const track = { title: '架空の歌', artist: '架空の人' };
  const syncedAt = (index: number, startedAtMs: number, dropAtMs: number | null): LyricStageProps['source'] => ({
    kind: 'synced',
    lines: toLines(TEXTS),
    direction: dropDirection,
    scheduled: { index, startedAtMs, isEmpty: index < 0 },
    track,
    dropAtMs,
  });
  const stage = (
    source: LyricStageProps['source'],
    nowMonotonicMs: number,
    extra: Partial<LyricStageProps> = {},
  ) => inProvider(<LyricStage beatValues={gridValues} source={source} beat={beat} nowMonotonicMs={nowMonotonicMs} {...extra} />);
  const inputsOf = (spy: jest.SpyInstance) =>
    spy.mock.calls.map(([input]) => input as motion.MotionInput);
  // Runs the UI-thread work queued by the renders so far, without moving the
  // stage clock: every glyph layer mounted, re-keyed or re-parameterised since
  // the last flush starts its mapper and evaluates `glyphTransform` once with
  // the clock still at the render's `nowMonotonicMs`. (The frame loop this
  // also starts only ticks on a later advance.) Flushing after each render
  // keeps a layer's evaluation out of the next render's spy.
  const flushUI = () =>
    act(async () => {
      jest.advanceTimersByTime(0);
    });
  const settle = () =>
    act(async () => {
      jest.advanceTimersByTime(1000);
    });
  const uniformsOf = (container: Node) => {
    const [shader] = container.queryAll(
      (node) => (node.props as { uniforms?: { value?: unknown } })?.uniforms?.value !== undefined,
    );
    return (shader!.props as { uniforms: { value: Record<string, number> } }).uniforms.value;
  };

  test('scatters the idle glyphs on the next beat head while the first line drops onto it', async () => {
    const spy = jest.spyOn(motion, 'glyphTransform');
    const view = await render(stage(idleSource, 10_000));
    await flushUI();
    const idleCount = view.getAllByTestId(/^glyph-/).length;
    spy.mockClear();

    await view.rerender(stage(syncedAt(0, 10_000, 10_000), 10_000));
    await flushUI();
    expect(view.getAllByTestId(/^exit-idle-glyph-/)).toHaveLength(idleCount);
    expect(view.getAllByTestId(/^glyph-/)).toHaveLength(4);
    const inputs = inputsOf(spy);
    const exits = inputs.filter((i) => i.exiting);
    const line = inputs.filter((i) => !i.exiting);
    expect(exits.length).toBeGreaterThan(0);
    expect(line.length).toBeGreaterThan(0);
    for (const i of exits) {
      expect(i.entrance).toBe('scatter');
      expect(i.elapsedMs).toBe(-300);
    }
    for (const i of line) {
      expect(i.entrance).toBe('drop');
      expect(i.anticipationMs).toBe(300);
      expect(i.elapsedMs).toBe(-300);
    }

    // 300 ms to the head, a 420 ms scatter and 80 ms of slack: then the idle exit is gone.
    await settle();
    expect(view.queryAllByTestId(/^exit-idle-glyph-/)).toHaveLength(0);
    expect(view.getAllByTestId(/^glyph-/)).toHaveLength(4);
  });

  test('fires once: a later line keeps its own entrance and no idle exit reappears', async () => {
    const spy = jest.spyOn(motion, 'glyphTransform');
    const view = await render(stage(idleSource, 10_000));
    await view.rerender(stage(syncedAt(0, 10_000, 10_000), 10_000));
    await settle();
    spy.mockClear();

    // The line layer keeps its glyph components (keyed by glyph index) across
    // the line change, so their motion is re-parameterised, not remounted:
    // the flush is what evaluates it for the new line.
    await view.rerender(stage(syncedAt(1, 14_000, 10_000), 14_000));
    await flushUI();
    expect(view.queryAllByTestId(/^exit-idle-glyph-/)).toHaveLength(0);
    const line = inputsOf(spy).filter((i) => !i.exiting);
    expect(line.length).toBeGreaterThan(0);
    for (const i of line) {
      expect(i.entrance).toBe('rise');
      expect(i.anticipationMs).toBe(0);
    }
  });

  test('when the first line is still ahead, the caption traces in and a fresh idle rises after the scatter', async () => {
    const spy = jest.spyOn(motion, 'glyphTransform');
    const view = await render(stage(idleSource, 10_000));
    await flushUI();
    const idleCount = view.getAllByTestId(/^glyph-/).length;
    spy.mockClear();

    await view.rerender(stage(syncedAt(-1, 10_000, 10_000), 10_000));
    await flushUI();
    expect(view.getAllByTestId(/^exit-idle-glyph-/)).toHaveLength(idleCount);
    expect(view.queryByTestId('idle-caption')).toBeNull();
    const captionText = view
      .getAllByTestId(/^idle-caption-glyph-/)
      .map((g) => textsIn(g as unknown as Node)[0]?.props.text)
      .join('');
    expect(captionText).toBe('架空の人—架空の歌');
    const inputs = inputsOf(spy);
    const caption = inputs.filter((i) => i.entrance === 'trace');
    expect(caption.length).toBeGreaterThan(0);
    for (const i of caption) expect(i.elapsedMs).toBe(-300);
    const rising = inputs.filter((i) => !i.exiting && i.entrance === 'rise');
    expect(rising.length).toBeGreaterThan(0);
    for (const i of rising) expect(i.elapsedMs).toBe(-(300 + 420));
  });

  test('dips the background from the fire time', async () => {
    // 100 ms after the fire (the stage clock starts at nowMonotonicMs).
    const view = await render(stage(syncedAt(0, 10_000, 10_000), 10_100));
    expect(uniformsOf(view.container as unknown as Node).iDrop).toBeCloseTo(dropDip(100), 5);
    await view.unmount();

    const none = await render(stage(syncedAt(0, 10_000, null), 10_100));
    expect(uniformsOf(none.container as unknown as Node).iDrop).toBe(0);
  });

  test('under reduced motion the drop is skipped entirely', async () => {
    const view = await render(stage(idleSource, 10_100, { reducedMotion: true }));
    await view.rerender(stage(syncedAt(-1, 10_000, 10_000), 10_100, { reducedMotion: true }));
    expect(view.queryAllByTestId(/^exit-idle-glyph-/)).toHaveLength(0);
    expect(view.queryAllByTestId(/^idle-caption-glyph-/)).toHaveLength(0);
    expect(view.getByTestId('idle-caption').props.text).toBe('架空の人 — 架空の歌');
    expect(uniformsOf(view.container as unknown as Node).iDrop).toBe(0);
  });
});

describe('the surge: beat-head glow and the palette change', () => {
  const palette = { background: '#000000', ink: '#EEEEEE', accent: '#FF0000', accentHigh: '#FFFF00' };
  // Every line accent with its first glyph emphasized, entered with cut and
  // held still so the glow's motion is identity.
  const accented: SongDirection = {
    ...direction,
    palette,
    lines: direction.lines.map((line) => ({
      ...line,
      accent: true,
      emphasis: [0],
      entrance: 'cut' as const,
      hold: 'still' as const,
    })),
  };
  const withSurge = (surge: number, lastOnsetAtMs: number, confidence = 0.9): BeatSharedValues => ({
    ...beatValues,
    surge: sv(surge),
    lastOnsetAtMs: sv(lastOnsetAtMs),
    confidence: sv(confidence),
  });
  const blurOf = (glow: Node) => glow.queryAll((n) => n.type === 'skBlurImageFilter')[0]!;
  const renderWith = (values: BeatSharedValues, nowMonotonicMs: number, extra: Partial<LyricStageProps> = {}) =>
    render(
      inProvider(
        <LyricStage
          beatValues={values}
          source={synced(TEXTS, 0, accented)}
          beat={beat}
          nowMonotonicMs={nowMonotonicMs}
          {...extra}
        />,
      ),
    );

  test('in a surge, on a beat head, only the emphasized glyph gets a blurred twin within the 10 px limit', async () => {
    // The stage clock starts at 100; the onset was at 100, so the pulse is fresh.
    const view = await renderWith(withSurge(1, 100), 100);
    expect(view.getAllByTestId(/^glyph-/)).toHaveLength(4);
    const glows = view.getAllByTestId(/^glow-/) as unknown as Node[];
    expect(glows).toHaveLength(1);
    expect(glows[0]!.props.testID).toBe('glow-0');
    expect(glows[0]!.props.opacity.value).toBeGreaterThan(0.5);
    const blur = blurOf(glows[0]!);
    expect(blur.props.blur.value).toBeGreaterThan(0);
    expect(blur.props.blur.value).toBeLessThanOrEqual(10);
    // The twin is painted in the surge accent, which at full surge is the high accent.
    const text = textsIn(glows[0]!)[0]!;
    expect(text.props.color.value).toBe(interpolateColor(1, [0, 1], ['#FF0000', '#FFFF00']));
    await view.unmount();
  });

  test('outside a surge the glow is dark even on a beat head', async () => {
    const view = await renderWith(withSurge(0, 100), 100);
    const glow = view.getAllByTestId(/^glow-/)[0] as unknown as Node;
    expect(glow.props.opacity.value).toBe(0);
    expect(blurOf(glow).props.blur.value).toBe(0);
  });

  test('the glow is a one-off decay from the beat head: a second later it is out', async () => {
    const view = await renderWith(withSurge(1, 100), 1100);
    const glow = view.getAllByTestId(/^glow-/)[0] as unknown as Node;
    expect(glow.props.opacity.value).toBeLessThan(0.01);
  });

  test('the glow is quartered while the beat is not trusted', async () => {
    const trusted = await renderWith(withSurge(1, 100, 0.9), 100);
    const full = (trusted.getAllByTestId(/^glow-/)[0] as unknown as Node).props.opacity.value as number;
    await trusted.unmount();
    const doubtful = await renderWith(withSurge(1, 100, 0.3), 100);
    const damped = (doubtful.getAllByTestId(/^glow-/)[0] as unknown as Node).props.opacity.value as number;
    expect(damped).toBeCloseTo(full / 4, 5);
  });

  test('no glow under reduced motion, and none for a line without emphasis', async () => {
    const still = await renderWith(withSurge(1, 100), 100, { reducedMotion: true });
    expect(still.queryAllByTestId(/^glow-/)).toHaveLength(0);
    await still.unmount();

    const plain: SongDirection = {
      ...accented,
      lines: accented.lines.map((line) => ({ ...line, emphasis: [] })),
    };
    const none = await render(
      inProvider(
        <LyricStage
          beatValues={withSurge(1, 100)}
          source={synced(TEXTS, 0, plain)}
          beat={beat}
          nowMonotonicMs={100}
        />,
      ),
    );
    expect(none.queryAllByTestId(/^glow-/)).toHaveLength(0);
    expect(none.getAllByTestId(/^glyph-/)).toHaveLength(4);
  });

  test('the ink and accent of the glyphs move with the surge; the background uniform does not', async () => {
    const view = await renderWith(withSurge(1, 0), 100);
    const colors = view
      .getAllByTestId(/^glyph-/)
      .map((g) => textsIn(g as unknown as Node)[0]!.props.color.value as string);
    // The line ends at 4000 ms, so the emphasized glyph is mid-migration
    // (neither colour exactly); the plain glyphs show the surge ink.
    const inkHigh = interpolateColor(INK_TINT_MAX, [0, 1], ['#EEEEEE', '#FFFF00']);
    expect(colors.slice(1)).toEqual([inkHigh, inkHigh, inkHigh]);
    expect(colors[0]).not.toBe('#EEEEEE');
    const [shader] = (view.container as unknown as Node).queryAll(
      (node) => (node.props as { uniforms?: { value?: unknown } })?.uniforms?.value !== undefined,
    );
    const uniforms = (shader!.props as { uniforms: { value: Record<string, number[]> } }).uniforms.value;
    expect(uniforms.iBackground).toEqual(hexToRgb01('#000000'));
    expect(uniforms.iAccent!.map((v) => +v.toFixed(3))).toEqual([1, 1, 0]);
  });
});

describe('the idle clock: faces, accent and the caption rule', () => {
  const XS = 390 * SIZE_RATIO.xs;
  const track = { title: '架空の歌', artist: '架空の人' };

  // Typefaces tagged by face and file, and fonts that carry the tag, so a
  // drawn Text tells which face and weight set it.
  function tagFonts() {
    const keys = Object.keys(fonts.FONT_SOURCES) as fonts.FontKey[];
    jest.spyOn(fonts, 'useStageTypefaces').mockReturnValue(
      Object.fromEntries(
        keys.map((key) => [
          key,
          { regular: { key, file: 'regular' }, bold: { key, file: key === 'gothic' ? 'bold' : 'regular' } },
        ]),
      ) as never,
    );
    jest.spyOn(fonts, 'createStageFont').mockImplementation(((typeface: { key: string; file: string }, size: number) => ({
      measureText: (t: string) => ({ width: size * [...t].length, height: size }),
      getGlyphIDs: (t: string) => [...t].map((c) => c.codePointAt(0)!),
      getGlyphWidths: (ids: number[]) => ids.map(() => size),
      getMetrics: () => ({ ascent: -size * 0.88, descent: size * 0.12 }),
      getSize: () => size,
      face: `${typeface.key}:${typeface.file}`,
    })) as never);
  }
  const songWith = (faces: fonts.FontKey[]): SongDirection => ({
    ...direction,
    lines: faces.map((font) => ({ ...direction.lines[0]!, font })),
  });
  async function facesOnStage(songDirection: SongDirection | null) {
    tagFonts();
    const view = await renderStage({ source: { kind: 'idle', direction: songDirection, track }, beat, nowMonotonicMs: 0 });
    const faceOf = (g: Node) => textsIn(g).map((t) => t.props.font.face as string);
    const glyphs = view.getAllByTestId(/^glyph-/) as unknown as Node[];
    const isTime = (g: Node) => /^glyph-1\d\d$/.test(g.props.testID);
    const time = glyphs.filter(isTime).flatMap(faceOf);
    const rest = glyphs.filter((g) => !isTime(g)).flatMap(faceOf);
    const caption = view.getByTestId('idle-caption').props.font.face as string;
    const all = textsIn(view.container as unknown as Node).map((t) => t.props.font.face as string);
    return { time: new Set(time), rest: new Set([...rest, caption]), all: new Set(all), view };
  }

  test('the time in mincho-old; the seconds, the date and the caption in gothic', async () => {
    const { time, rest, all } = await facesOnStage(null);
    expect(time).toEqual(new Set(['mincho-old:regular']));
    expect(rest).toEqual(new Set(['gothic:regular']));
    expect(all.size).toBe(2);
  });

  test("a recognised song does not change the clock's faces (the song's faces are the nameplate's)", async () => {
    for (const faces of [
      ['brush', 'gothic-round', 'brush'],
      ['gothic', 'mincho', 'gothic'],
    ] as fonts.FontKey[][]) {
      const { time, rest, all, view } = await facesOnStage(songWith(faces));
      expect(time).toEqual(new Set(['mincho-old:regular']));
      expect(rest).toEqual(new Set(['gothic:regular']));
      expect(all.size).toBe(2);
      await view.unmount();
      jest.restoreAllMocks();
    }
  });

  test('only the weekday kanji is in the accent; the rest in the ink', async () => {
    jest.setSystemTime(CLOCK_NOW);
    const view = await renderStage({ source: { kind: 'idle', direction: null, track }, beat, nowMonotonicMs: 0 });
    const accentNow = view.getByTestId('idle-caption-rule').props.color.value as string;
    const fills = (view.getAllByTestId(/^glyph-/) as unknown as Node[]).map((g) => ({
      testID: g.props.testID as string,
      fill: textsIn(g).find((t) => t.props.style !== 'stroke')!,
    }));
    const accents = fills.filter(({ fill }) => fill.props.color.value === accentNow);
    // 11月8日（日）: the weekday is the date row's glyph 6.
    expect(accents.map(({ testID }) => testID)).toEqual(['glyph-6']);
    expect(accents[0]!.fill.props.text).toBe('日');
    expect(fills.length).toBe(8 + 8);
  });

  test('the caption: gothic xs at 0.6, under a 12×2 accent rule, where it was', async () => {
    const view = await renderStage({ source: { kind: 'idle', direction: null, track }, beat, nowMonotonicMs: 0 });
    const caption = view.getByTestId('idle-caption');
    expect(caption.props).toMatchObject({ x: 24, y: STAGE_AREA.captionBaseline, opacity: 0.6 });
    expect(caption.props.font.getSize()).toBe(XS);
    const rule = view.getByTestId('idle-caption-rule');
    expect(rule.props).toMatchObject({ x: 24, width: 12, height: 2 });
    // The rule's foot sits 6px above the caption's top (its ascent above the baseline).
    expect(rule.props.y + 2).toBeCloseTo(STAGE_AREA.captionBaseline - XS * 0.88 - 6, 6);
    // Inside the margin between the glyph rows and the caption.
    expect(rule.props.y).toBeGreaterThanOrEqual(STAGE_AREA.bottom);
  });

  test('no caption rule without a track', async () => {
    const view = await renderStage({ source: { kind: 'idle', direction: null, track: null }, beat, nowMonotonicMs: 0 });
    expect(view.queryByTestId('idle-caption-rule')).toBeNull();
  });
});

describe('the idle clock listens: its band meter (design spec §5, 2026-11-11 evening)', () => {
  type Box = { x: number; y: number; width: number; height: number };
  const rectOf = (node: { props: Record<string, any> }) => node.props.rect.value as Box;
  const idle = { kind: 'idle', direction: null, track: null } as const;
  const track = { title: '架空の歌', artist: '架空の人' };
  const at = (source: LyricStageProps['source'], nowMonotonicMs: number, extra: Partial<LyricStageProps> = {}) =>
    inProvider(<LyricStage beatValues={beatValues} source={source} beat={beat} nowMonotonicMs={nowMonotonicMs} {...extra} />);

  test('24 two-pixel rules on the foot of the print area, in the ink at 0.7, at the printed base before any sound', async () => {
    const view = await renderStage({ source: idle, beat, nowMonotonicMs: 0 });
    const rules = view.getAllByTestId(/^idle-band-rule-/);
    expect(rules).toHaveLength(METER_RULE_COUNT);
    const xs = rules.map((rule) => rectOf(rule).x);
    for (const rule of rules) {
      const rect = rectOf(rule);
      expect(rect.width).toBe(METER_RULE_WIDTH);
      expect(rect.height).toBe(METER_BASE_HEIGHT);
      expect(rect.y + rect.height).toBeCloseTo(STAGE_AREA.bottom, 6);
      expect(rule.props.color.value).toBe(DEFAULT_PALETTE.ink);
      expect(rule.props.opacity).toBe(0.7);
    }
    expect(Math.min(...xs)).toBe(STAGE_AREA.left);
    expect(Math.max(...xs)).toBeCloseTo(STAGE_AREA.right - METER_RULE_WIDTH, 6);
    // The clock's own meter only: no second row from another stage.
    expect(view.queryAllByTestId(/^band-rule-/)).toHaveLength(0);
  });

  test('the date row stands clear above the meter at its full height', async () => {
    jest.setSystemTime(CLOCK_NOW);
    const view = await renderStage({ source: idle, beat, nowMonotonicMs: 0 });
    const date = (view.getAllByTestId(/^glyph-/) as unknown as Node[]).filter(
      (g) => Number(String(g.props.testID).replace('glyph-', '')) < 100,
    );
    expect(date.length).toBeGreaterThan(0);
    const meterTop = STAGE_AREA.bottom - METER_MAX_HEIGHT;
    for (const glyph of date) {
      for (const text of textsIn(glyph)) {
        const size = text.props.font.getSize() as number;
        expect(text.props.y + size * 0.12).toBeLessThanOrEqual(meterTop - idleComposition.CLOCK_METER_GAP + 1e-6);
      }
    }
  });

  test('under reduced motion the meter is the still base scale', async () => {
    const view = await renderStage({ source: idle, beat, nowMonotonicMs: 0, reducedMotion: true });
    const rules = view.getAllByTestId(/^idle-band-rule-/);
    expect(rules).toHaveLength(METER_RULE_COUNT);
    for (const rule of rules) expect(rectOf(rule).height).toBe(METER_BASE_HEIGHT);
  });

  test('a drop onto a synced line takes the meter away with the clock, and it does not come back while the line is on', async () => {
    const nowSpy = jest.spyOn(performance, 'now').mockReturnValue(10_000);
    const view = await render(at(idle, 10_000));
    expect(view.getAllByTestId(/^idle-band-rule-/)).toHaveLength(METER_RULE_COUNT);

    const line: LyricStageProps['source'] = {
      kind: 'synced',
      lines: toLines(TEXTS),
      direction,
      scheduled: { index: 0, startedAtMs: 10_000, isEmpty: false },
      track,
      dropAtMs: 10_000,
    };
    await view.rerender(at(line, 10_000));
    expect(view.queryAllByTestId(/^idle-band-rule-/)).toHaveLength(0);
    expect(view.queryAllByTestId(/^band-rule-/)).toHaveLength(0);
    await act(async () => {
      jest.advanceTimersByTime(1000);
    });
    expect(view.queryAllByTestId(/^idle-band-rule-/)).toHaveLength(0);
    expect(view.getAllByTestId(/^glyph-/)).toHaveLength(4);
    nowSpy.mockRestore();
  });

  test('a drop onto a nameplate leaves one meter only: the nameplate’s', async () => {
    const nowSpy = jest.spyOn(performance, 'now').mockReturnValue(10_000);
    const view = await render(at(idle, 10_000));
    const plate: LyricStageProps['source'] = {
      kind: 'unsynced',
      track,
      direction: directSongByRules([], 'u'),
      reason: 'lyrics_unavailable',
      dropAtMs: 10_000,
    };
    await view.rerender(at(plate, 10_000));
    expect(view.queryAllByTestId(/^idle-band-rule-/)).toHaveLength(0);
    expect(view.getAllByTestId(/^band-rule-/)).toHaveLength(METER_RULE_COUNT);
    nowSpy.mockRestore();
  });
});

describe('a recognised song without synced lyrics: the nameplate', () => {
  const track = { title: '架空の歌', artist: '架空の人' };
  // A song without lines: the rules still give it a palette from the seed.
  const songDirection = directSongByRules([], 'u');
  const { palette } = songDirection;
  const XL = 390 * SIZE_RATIO.xl;
  const XS = 390 * SIZE_RATIO.xs;
  const unsynced = (
    reason: UnsyncedKind = 'lyrics_unavailable',
    dropAtMs: number | null = null,
  ): LyricStageProps['source'] => ({ kind: 'unsynced', track, direction: songDirection, reason, dropAtMs });
  type Box = { x: number; y: number; width: number; height: number };
  const rectOf = (node: { props: Record<string, any> }) => node.props.rect.value as Box;
  const textBox = (p: Record<string, any>) => {
    const size = p.font.getSize() as number;
    return { left: p.x as number, top: p.y - size * 0.88, right: p.x + size, bottom: p.y + size * 0.12 };
  };
  const expectInside = (box: { left: number; top: number; right: number; bottom: number }) => {
    expect(box.left).toBeGreaterThanOrEqual(STAGE_AREA.left - 1e-6);
    expect(box.right).toBeLessThanOrEqual(STAGE_AREA.right + 1e-6);
    expect(box.top).toBeGreaterThanOrEqual(STAGE_AREA.top - 1e-6);
    expect(box.bottom).toBeLessThanOrEqual(STAGE_AREA.bottom + 1e-6);
  };

  test('prints the title as the line on stage under the grounding shadow, the artist small beside it, and no idle print', async () => {
    const view = await renderStage({ source: unsynced(), beat, nowMonotonicMs: 100 });
    const title = view.getAllByTestId(/^glyph-/) as unknown as Node[];
    expect(title).toHaveLength(4);
    for (const glyph of title) expect(textsIn(glyph)[0]!.props.font.getSize()).toBe(XL);
    const shadowed = view.getByTestId('line-shadow') as unknown as Node;
    expect(shadowed.queryAll((n) => /^glyph-/.test(n.props.testID ?? ''))).toHaveLength(4);

    const artist = view.getAllByTestId(/^nameplate-artist-glyph-/) as unknown as Node[];
    expect(artist).toHaveLength(4);
    expect(view.getByTestId('nameplate-artist').props.opacity).toBe(0.6);
    const rule = view.getByTestId('nameplate-artist-rule').props;
    expect(rule).toMatchObject({ x: 24, width: 12, height: 2 });
    expect(rule.color.value).toBe(palette.accent);
    for (const glyph of artist) {
      expect(textsIn(glyph)[0]!.props.font.getSize()).toBe(390 * SIZE_RATIO.s);
      // Flat, like the caption: no body gradient.
      expect(glyph.queryAll((n) => n.type === 'skLinearGradient')).toHaveLength(0);
    }

    expect(view.queryByTestId('idle-caption')).toBeNull();
    expect(view.queryByTestId('idle-caption-rule')).toBeNull();
    expect(view.queryByTestId('idle-shadow')).toBeNull();
    expect(view.queryAllByTestId(/^exit-/)).toHaveLength(0);
    expect(view.queryAllByTestId(/^ornament-/)).toHaveLength(0);
  });

  test('the title rises and holds pulse (it breathes on the beat heads); the artist fades in and stands still', async () => {
    const spy = jest.spyOn(motion, 'glyphTransform');
    await renderStage({ source: unsynced(), beat, nowMonotonicMs: 100 });
    const inputs = spy.mock.calls.map(([input]) => input as motion.MotionInput).filter((i) => !i.exiting);
    const title = inputs.filter((i) => i.hold === 'pulse');
    const artist = inputs.filter((i) => i.hold === 'still');
    expect(title.length).toBeGreaterThan(0);
    expect(artist.length).toBeGreaterThan(0);
    for (const i of title) expect(i.entrance).toBe('rise');
    for (const i of artist) expect(i.entrance).toBe('fade');
    expect(inputs.filter((i) => i.hold !== 'pulse' && i.hold !== 'still')).toHaveLength(0);
  });

  test.each(['lyrics_unavailable', 'plain', 'instrumental'] as const)(
    'the note on the caption row for %s says what was not found, gothic xs in the ink at 0.6',
    async (reason) => {
      const view = await renderStage({ source: unsynced(reason), beat, nowMonotonicMs: 100 });
      const note = view.getByTestId('unsynced-note').props;
      expect(note.text).toBe(unsyncedNote(reason));
      expect(note).toMatchObject({ x: 24, y: STAGE_AREA.captionBaseline, opacity: 0.6 });
      expect(note.font.getSize()).toBe(XS);
      expect(note.color.value).toBe(palette.ink);
      expect(note.text).not.toContain('同期歌詞');
    },
  );

  // Rewritten 2026-12-05 (design spec §9.6): the nameplate's meter is drawn at
  // the `plate` presence. It was "24 two-pixel rules … in the ink at 0.7".
  test('the band meter: 24 four-pixel rules on the foot of the print area, in the ink at 0.85, at the printed base before any sound', async () => {
    const view = await renderStage({ source: unsynced(), beat, nowMonotonicMs: 100 });
    const rules = view.getAllByTestId(/^band-rule-/);
    expect(rules).toHaveLength(METER_RULE_COUNT);
    const xs = rules.map((rule) => rectOf(rule).x);
    for (const rule of rules) {
      const rect = rectOf(rule);
      expect(rect.width).toBe(PLATE_METER_RULE_WIDTH);
      expect(rect.width).toBeGreaterThan(METER_RULE_WIDTH);
      expect(rect.height).toBe(METER_BASE_HEIGHT);
      expect(rect.y + rect.height).toBeCloseTo(STAGE_AREA.bottom, 6);
      expect(rule.props.color.value).toBe(palette.ink);
      expect(rule.props.opacity).toBe(0.85);
    }
    expect(Math.min(...xs)).toBe(STAGE_AREA.left);
    expect(Math.max(...xs)).toBeCloseTo(STAGE_AREA.right - PLATE_METER_RULE_WIDTH, 6);
    expect(new Set(xs).size).toBe(METER_RULE_COUNT);
  });

  test('under reduced motion the meter is a still base scale and the stage still prints the nameplate', async () => {
    const view = await renderStage({ source: unsynced(), beat, nowMonotonicMs: 100, reducedMotion: true });
    for (const rule of view.getAllByTestId(/^band-rule-/)) expect(rectOf(rule).height).toBe(METER_BASE_HEIGHT);
    expect(view.getAllByTestId(/^glyph-/)).toHaveLength(4);
    expect(view.getByTestId('unsynced-note').props.text).toBe(unsyncedNote('lyrics_unavailable'));
  });

  test('the title, the artist with its rule and the meter all keep to the print area', async () => {
    const view = await renderStage({ source: unsynced(), beat, nowMonotonicMs: 100 });
    const glyphs = [
      ...(view.getAllByTestId(/^glyph-/) as unknown as Node[]),
      ...(view.getAllByTestId(/^nameplate-artist-glyph-/) as unknown as Node[]),
    ];
    for (const glyph of glyphs) for (const text of textsIn(glyph)) expectInside(textBox(text.props));
    const rule = view.getByTestId('nameplate-artist-rule').props;
    expectInside({ left: rule.x, top: rule.y, right: rule.x + rule.width, bottom: rule.y + rule.height });
    for (const node of view.getAllByTestId(/^band-rule-/)) {
      const rect = rectOf(node);
      expectInside({ left: rect.x, top: rect.y, right: rect.x + rect.width, bottom: rect.y + rect.height });
    }
  });

  test('the lamp settles on the title', async () => {
    const spy = jest.spyOn(textureBackground, 'TextureBackground');
    await renderStage({ source: unsynced(), beat, nowMonotonicMs: 100 });
    const props = spy.mock.calls.at(-1)![0] as { focus?: { value: { x: number; y: number } } };
    const focus = props.focus!.value;
    expect(focus).not.toEqual(IDLE_FOCUS);
    expect(focus.x).toBeGreaterThan(0.3);
    expect(focus.x).toBeLessThan(0.7);
  });

  test('the recognition drop fires for a song without lyrics: the idle glyphs scatter on the head and the title drops onto it', async () => {
    // The nameplate's own start is read from performance.now(); pin it to the
    // fire time (and hand the clock back before the fake timers are removed).
    const nowSpy = jest.spyOn(performance, 'now').mockReturnValue(10_000);
    const gridValues: BeatSharedValues = { ...beatValues, nextBeatAtMs: sv(10_300), periodMs: sv(500), confidence: sv(0.9) };
    const stage = (source: LyricStageProps['source'], nowMonotonicMs: number) =>
      inProvider(<LyricStage beatValues={gridValues} source={source} beat={beat} nowMonotonicMs={nowMonotonicMs} />);
    const flushUI = () =>
      act(async () => {
        jest.advanceTimersByTime(0);
      });
    const spy = jest.spyOn(motion, 'glyphTransform');
    const view = await render(stage({ kind: 'idle', direction: null, track: null }, 10_000));
    await flushUI();
    const idleCount = view.getAllByTestId(/^glyph-/).length;
    spy.mockClear();

    await view.rerender(stage(unsynced('plain', 10_000), 10_000));
    await flushUI();
    expect(view.getAllByTestId(/^exit-idle-glyph-/)).toHaveLength(idleCount);
    expect(view.getAllByTestId(/^glyph-/)).toHaveLength(4);
    const inputs = spy.mock.calls.map(([input]) => input as motion.MotionInput);
    const exits = inputs.filter((i) => i.exiting);
    const title = inputs.filter((i) => !i.exiting && i.hold === 'pulse');
    const artist = inputs.filter((i) => !i.exiting && i.hold === 'still');
    expect(exits.length).toBeGreaterThan(0);
    expect(title.length).toBeGreaterThan(0);
    expect(artist.length).toBeGreaterThan(0);
    for (const i of exits) {
      expect(i.entrance).toBe('scatter');
      expect(i.elapsedMs).toBe(-300);
    }
    for (const i of title) {
      expect(i.entrance).toBe('drop');
      expect(i.anticipationMs).toBe(300);
      expect(i.elapsedMs).toBe(-300);
    }
    // The artist lands with the title: hidden until the head, then it fades in.
    for (const i of artist) expect(i.elapsedMs).toBe(-300);

    await act(async () => {
      jest.advanceTimersByTime(1000);
    });
    expect(view.queryAllByTestId(/^exit-idle-glyph-/)).toHaveLength(0);
    expect(view.getAllByTestId(/^glyph-/)).toHaveLength(4);
    nowSpy.mockRestore();
  });

  test('a nameplate leaving for idle (its song was lost) keeps its title as an exiting layer, then drops it', async () => {
    const nowSpy = jest.spyOn(performance, 'now').mockReturnValue(100);
    const at = (source: LyricStageProps['source']) => (
      <LyricStage beatValues={beatValues} source={source} beat={beat} nowMonotonicMs={100} />
    );
    const view = await render(inProvider(at(unsynced())));
    expect(view.getAllByTestId(/^glyph-/)).toHaveLength(4);

    await view.rerender(inProvider(at({ kind: 'idle', direction: null, track: null })));
    expect(view.getAllByTestId(/^exit-glyph-/)).toHaveLength(4);
    expect(view.getAllByTestId(/^glyph-/).length).toBeGreaterThanOrEqual(5);
    expect(view.queryAllByTestId(/^band-rule-/)).toHaveLength(0);
    expect(view.queryByTestId('unsynced-note')).toBeNull();

    // A rise exit runs 320 ms (+80 ms of slack in the stage's timer).
    await act(async () => {
      jest.advanceTimersByTime(600);
    });
    expect(view.queryAllByTestId(/^exit-glyph-/)).toHaveLength(0);
    nowSpy.mockRestore();
  });
});

describe('transitions: synced ⇄ nameplate ⇄ idle clock ⇄ lost', () => {
  // Fictional songs. A has synced lines (xl, rise, still, so no context
  // lines join the glyph inputs); B has none (the nameplate).
  const songA = { title: '架空の歌', artist: '架空の人' };
  const songB = { title: '夜の別歌', artist: '架空の組' };
  const aDirection: SongDirection = {
    ...direction,
    lines: direction.lines.map((line) => ({ ...line, size: 'xl' as const, entrance: 'rise' as const, hold: 'still' as const })),
  };
  const bDirection = directSongByRules([], 'b');
  const gridValues: BeatSharedValues = { ...beatValues, nextBeatAtMs: sv(10_300), periodMs: sv(500), confidence: sv(0.9) };
  const syncedA = (dropAtMs: number | null): LyricStageProps['source'] => ({
    kind: 'synced',
    lines: toLines(TEXTS),
    direction: aDirection,
    scheduled: { index: 0, startedAtMs: 10_000, isEmpty: false },
    track: songA,
    dropAtMs,
  });
  const nameplateB = (dropAtMs: number | null): LyricStageProps['source'] => ({
    kind: 'unsynced',
    track: songB,
    direction: bDirection,
    reason: 'lyrics_unavailable',
    dropAtMs,
  });
  const idleWith = (track: { title: string; artist: string } | null, dir: SongDirection | null = null): LyricStageProps['source'] => ({
    kind: 'idle',
    direction: dir,
    track,
  });
  const stage = (source: LyricStageProps['source'], nowMonotonicMs = 10_000) =>
    inProvider(<LyricStage beatValues={gridValues} source={source} beat={beat} nowMonotonicMs={nowMonotonicMs} />);
  const flushUI = () =>
    act(async () => {
      jest.advanceTimersByTime(0);
    });
  const inputsOf = (spy: jest.SpyInstance) => spy.mock.calls.map(([input]) => input as motion.MotionInput);

  test('a line leaving without a schedule (its song replaced) exits from now, not from the stale stage-clock anchor', async () => {
    const nowSpy = jest.spyOn(performance, 'now').mockReturnValue(10_000);
    const view = await render(stage(syncedA(null), 10_000));
    await flushUI();
    // Five seconds on, song B's result arrives: the stage is idle for a
    // render, while nowMonotonicMs still marks A's last line change.
    nowSpy.mockReturnValue(15_000);
    const spy = jest.spyOn(motion, 'glyphTransform');
    await view.rerender(stage(idleWith(songB, bDirection), 10_000));
    await flushUI();
    expect(view.getAllByTestId(/^exit-glyph-/)).toHaveLength(4);
    const exits = inputsOf(spy).filter((i) => i.exiting && i.entrance === 'rise');
    expect(exits.length).toBeGreaterThan(0);
    // The exit's start is timeMs − elapsedMs.
    for (const i of exits) expect(i.timeMs - i.elapsedMs).toBe(15_000);
    nowSpy.mockRestore();
  });

  test('synced line → (one idle render) → another song’s nameplate: the line exits, the title drops, and no half-risen clock scatters', async () => {
    const nowSpy = jest.spyOn(performance, 'now').mockReturnValue(10_000);
    const view = await render(stage(syncedA(null)));
    await flushUI();
    await view.rerender(stage(idleWith(songB, bDirection)));
    await flushUI();
    const spy = jest.spyOn(motion, 'glyphTransform');
    await view.rerender(stage(nameplateB(10_000)));
    await flushUI();

    // The clock that came on for one render is replaced, not held up and scattered.
    expect(view.queryAllByTestId(/^exit-idle-glyph-/)).toHaveLength(0);
    expect(view.getAllByTestId(/^exit-glyph-/)).toHaveLength(4);
    const title = inputsOf(spy).filter((i) => !i.exiting && i.hold === 'pulse');
    expect(title.length).toBeGreaterThan(0);
    for (const i of title) {
      expect(i.entrance).toBe('drop');
      expect(i.anticipationMs).toBe(300);
    }
    // No clock left on stage under the nameplate.
    expect(view.getAllByTestId(/^glyph-/)).toHaveLength(4);
    nowSpy.mockRestore();
  });

  test('nameplate → (one idle render) → another song’s synced line: the title exits and the line drops', async () => {
    const nowSpy = jest.spyOn(performance, 'now').mockReturnValue(10_000);
    const view = await render(stage(nameplateB(null)));
    await flushUI();
    await view.rerender(stage(idleWith(songA)));
    await flushUI();
    const spy = jest.spyOn(motion, 'glyphTransform');
    await view.rerender(stage(syncedA(10_000)));
    await flushUI();

    expect(view.queryAllByTestId(/^exit-idle-glyph-/)).toHaveLength(0);
    // The title (4 glyphs) leaves; the band meter and the note are gone at once.
    expect(view.getAllByTestId(/^exit-glyph-/)).toHaveLength(4);
    expect(view.queryAllByTestId(/^band-rule-/)).toHaveLength(0);
    expect(view.queryByTestId('unsynced-note')).toBeNull();
    const line = inputsOf(spy).filter((i) => !i.exiting);
    expect(line.length).toBeGreaterThan(0);
    for (const i of line) expect(i.entrance).toBe('drop');
    nowSpy.mockRestore();
  });

  test('nameplate (dropped) → idle in a quiet room → the same nameplate again: it rises, the drop is not replayed', async () => {
    const nowSpy = jest.spyOn(performance, 'now').mockReturnValue(10_000);
    const view = await render(stage(idleWith(null)));
    await flushUI();
    await view.rerender(stage(nameplateB(10_000)));
    await flushUI();
    await act(async () => {
      jest.advanceTimersByTime(2_000);
    });

    // The quiet spell: idle with the song's caption; the title leaves as an exiting layer.
    nowSpy.mockReturnValue(20_000);
    await view.rerender(stage(idleWith(songB, bDirection)));
    expect(view.getAllByTestId(/^exit-glyph-/)).toHaveLength(4);
    expect(view.getByTestId('idle-caption').props.text).toBe('架空の組 — 夜の別歌');
    await act(async () => {
      jest.advanceTimersByTime(2_000);
    });
    expect(view.queryAllByTestId(/^exit-glyph-/)).toHaveLength(0);

    // Sound returns: the same song, the same dropAtMs.
    nowSpy.mockReturnValue(30_000);
    const spy = jest.spyOn(motion, 'glyphTransform');
    await view.rerender(stage(nameplateB(10_000)));
    await flushUI();
    expect(view.queryAllByTestId(/^exit-idle-glyph-/)).toHaveLength(0);
    const title = inputsOf(spy).filter((i) => !i.exiting && i.hold === 'pulse');
    expect(title.length).toBeGreaterThan(0);
    for (const i of title) {
      expect(i.entrance).toBe('rise');
      expect(i.anticipationMs).toBe(0);
    }
    nowSpy.mockRestore();
  });

  test('a settled clock still scatters when a song is recognized (idle → nameplate)', async () => {
    const nowSpy = jest.spyOn(performance, 'now').mockReturnValue(10_000);
    // The stage has been idle since it mounted: that clock counts as risen.
    const view = await render(stage(idleWith(null)));
    await flushUI();
    const idleCount = view.getAllByTestId(/^glyph-/).length;
    await view.rerender(stage(nameplateB(10_000)));
    await flushUI();
    expect(view.getAllByTestId(/^exit-idle-glyph-/)).toHaveLength(idleCount);
    nowSpy.mockRestore();
  });

  test('a clock that came on after a line, and has risen, scatters at the next drop', async () => {
    const nowSpy = jest.spyOn(performance, 'now').mockReturnValue(10_000);
    const view = await render(stage(syncedA(null)));
    // The song is lost: the clock comes on at 10_000…
    await view.rerender(stage(idleWith(null)));
    await flushUI();
    const idleCount = view.getAllByTestId(/^glyph-/).length;
    // …and a new song is recognized a second later.
    nowSpy.mockReturnValue(11_000);
    await view.rerender(stage(nameplateB(11_000)));
    await flushUI();
    expect(view.getAllByTestId(/^exit-idle-glyph-/)).toHaveLength(idleCount);
    nowSpy.mockRestore();
  });

  test('nameplate → lost (no track): the title exits and the clock has no caption', async () => {
    const nowSpy = jest.spyOn(performance, 'now').mockReturnValue(10_000);
    const view = await render(stage(nameplateB(null)));
    await view.rerender(stage(idleWith(null)));
    expect(view.getAllByTestId(/^exit-glyph-/)).toHaveLength(4);
    expect(view.queryByTestId('idle-caption')).toBeNull();
    expect(view.queryByTestId('idle-caption-rule')).toBeNull();
    expect(view.queryAllByTestId(/^nameplate-artist-glyph-/)).toHaveLength(0);
    nowSpy.mockRestore();
  });
});

describe('a recognised song with plain lyrics only: the lyric sheet, the whole text on one sheet (design spec §7, 2026-11-11)', () => {
  const track = { title: '架空の歌', artist: '架空の人' };
  const songDirection = directSongByRules([], 'p');
  const { palette } = songDirection;
  const S = 390 * SIZE_RATIO.s;
  // Fictional texts, written (or generated) here: never a real song's words.
  const SHORT = '灯のない部屋\n針を下ろす';
  const LONG = Array.from({ length: 6 }, (_, p) =>
    Array.from({ length: 4 }, (_, l) => `第${p}連の${l}行目です`).join('\n'),
  ).join('\n\n');
  const sheetOf = (text: string) =>
    composePlainSheet(track, text, UNRECOGNIZED_IDLE_FACES, STAGE_VIEWPORT, STAGE_AREA, () => jestMeasure)!;
  const plainSource = (text = SHORT, dropAtMs: number | null = null): LyricStageProps['source'] => ({
    kind: 'plain',
    track,
    direction: songDirection,
    text,
    dropAtMs,
  });
  /** The same song's nameplate (a re-resolution without the text). */
  const nameplateSource: LyricStageProps['source'] = {
    kind: 'unsynced',
    track,
    direction: songDirection,
    reason: 'lyrics_unavailable',
    dropAtMs: null,
  };
  const idleWith = (t: { title: string; artist: string } | null): LyricStageProps['source'] => ({
    kind: 'idle',
    direction: t === null ? null : songDirection,
    track: t,
  });
  // Another fictional song with synced lines (xl, rise, still: no context lines).
  const songA = { title: '夜の別歌', artist: '架空の組' };
  const aDirection: SongDirection = {
    ...direction,
    lines: direction.lines.map((line) => ({ ...line, size: 'xl' as const, entrance: 'rise' as const, hold: 'still' as const })),
  };
  const syncedA = (dropAtMs: number | null, startedAtMs: number): LyricStageProps['source'] => ({
    kind: 'synced',
    lines: toLines(TEXTS),
    direction: aDirection,
    scheduled: { index: 0, startedAtMs, isEmpty: false },
    track: songA,
    dropAtMs,
  });
  const gridValues: BeatSharedValues = { ...beatValues, nextBeatAtMs: sv(10_300), periodMs: sv(500), confidence: sv(0.9) };

  // For the heavy tests of this block only: seconds of frames over a whole
  // sheet. Before its body swayed (build 39) three of them, measured alone on
  // the build VM, already took 4.6, 4.8 and 10.9 s against Jest's default of
  // 5 s, and under load they take longer.
  const SHEET_TIMEOUT_MS = 60_000;

  // Every test here mounts the stage once and lets time pass by re-rendering
  // it (as MusicageApp does): the fake clock advances, performance.now()
  // follows it from START, and nowMonotonicMs is performance.now() at render.
  //
  // The body's fades are derived from the stage clock, which only the stage's
  // frame callback advances, so these tests need Reanimated's jest frame loop
  // to run. Two things in its jest runtime get in the way:
  // - The registry (global._frameCallbackRegistry) is prepared on a real
  //   setTimeout(0) queued when the module loads. A run that never yields a
  //   macrotask before advancing the fake timers would register a callback
  //   into nothing ("Cannot read properties of undefined (reading
  //   'registerFrameCallback')"): beforeAll yields one.
  // - The registry outlives each test's stage. Unregistering a stage unmounted
  //   at cleanup is queued on the fake timers and dropped with them, so earlier
  //   tests' callbacks stay "active", and the registry only starts its loop
  //   when the first callback becomes active: a later stage's clock would never
  //   advance (the visual overhaul's stage B note). beforeEach empties the
  //   active set so this test's stage starts the loop.
  // performance.now() is spied for each test and always handed back in
  // afterEach (before the fake timers are removed), even when a test throws.
  const START = 10_000;
  type FrameRegistry = { activeFrameCallbacks: Set<number>; nextCallId: number; previousFrameTimestamp: number | null };
  let nowSpy: jest.SpyInstance;
  let jumpedMs = 0;
  /** Which test is running (see `pass`). */
  let testRun = 0;
  beforeAll(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  beforeEach(() => {
    const registry = (globalThis as unknown as { _frameCallbackRegistry?: FrameRegistry })._frameCallbackRegistry;
    if (registry === undefined) throw new Error("Reanimated's jest frame registry was not prepared");
    registry.activeFrameCallbacks.clear();
    registry.nextCallId += 1;
    registry.previousFrameTimestamp = null;
    jumpedMs = 0;
    testRun += 1;
    const t0 = Date.now();
    nowSpy = jest.spyOn(performance, 'now').mockImplementation(() => START + jumpedMs + (Date.now() - t0));
  });
  afterEach(() => {
    nowSpy.mockRestore();
  });

  const stage = (source: LyricStageProps['source'], extra: Partial<LyricStageProps> = {}) =>
    inProvider(
      <LyricStage beatValues={gridValues} source={source} beat={beat} nowMonotonicMs={performance.now()} {...extra} />,
    );
  const flushUI = () =>
    act(async () => {
      jest.advanceTimersByTime(0);
    });
  /**
   * Lets `ms` pass on the fake clock, a second per act so each timer's
   * re-render (the idle clock, an exit's removal) lands. A re-render that
   * changes a derived value's dependencies restarts its mapper on a
   * setTimeout(0): the closing flush runs it, so what the test reads next is
   * derived from the new props.
   *
   * Jest does not stop a test that has timed out: its loop here would go on
   * advancing the next test's clock (a scatter there is over before it is
   * looked at). So the loop ends with the test that called it.
   */
  const pass = async (ms: number) => {
    if (!(ms > 0)) throw new Error(`pass(${ms}): the clock only moves forward`);
    const mine = testRun;
    let left = ms;
    while (left > 0) {
      if (testRun !== mine) throw new Error('pass: the test that called it is over');
      const step = Math.min(left, 1000);
      await act(async () => {
        jest.advanceTimersByTime(step);
      });
      left -= step;
    }
    await flushUI();
  };
  /** Lets the clock pass until performance.now() reads `at`. */
  const passTo = (at: number) => pass(at - performance.now());
  /**
   * `ms` later in one step, without the frames between (the app re-renders with
   * the clock that much on, and the stage clock lands on the new anchor): for a
   * test about what comes after a long while, not about the while itself.
   */
  const jump = async (
    view: { rerender: (element: ReactElement) => Promise<unknown> },
    source: LyricStageProps['source'],
    ms: number,
  ) => {
    jumpedMs += ms;
    await view.rerender(stage(source));
    await pass(100);
  };
  const inputsOf = (spy: jest.SpyInstance) => spy.mock.calls.map(([input]) => input as motion.MotionInput);
  const runTexts = (view: { getAllByTestId: (id: RegExp) => unknown[] }) =>
    (view.getAllByTestId(/^plain-body-run-/) as Node[]).map((n) => n.props.text as string);
  const bodyOpacity = (view: { getByTestId: (id: string) => unknown }, id = 'plain-body') =>
    (view.getByTestId(id) as Node).props.opacity.value as number;
  /** Every run of the whole text, as the sheet sets it. */
  const allRuns = (text: string) => sheetOf(text).body.runs.map((r) => r.text);
  // The body's own start: the sheet comes on at START in every test that does not say otherwise.
  const BODY_START = START + PLAIN_BODY_DELAY_MS;

  test('prints the small heading as the line on stage, the artist, the rule, the whole body, the meter and the honest note', async () => {
    const view = await render(stage(plainSource()));
    const title = view.getAllByTestId(/^glyph-/) as unknown as Node[];
    expect(title).toHaveLength(4);
    for (const glyph of title) expect(textsIn(glyph)[0]!.props.font.getSize()).toBe(S);
    expect(view.getAllByTestId(/^plain-artist-glyph-/)).toHaveLength(4);
    expect(view.getByTestId('plain-artist').props.opacity).toBe(0.6);
    expect(view.getByTestId('plain-rule').props).toMatchObject({ x: 24, width: 12, height: 2 });
    // The sheet's meter is `bars-bold` whatever the song's pattern (design spec §9.1, decided 2026-11-16).
    expect(view.getAllByTestId(/^band-rule-/)).toHaveLength(METER_BOLD_RULE_COUNT);
    const note = view.getByTestId('plain-note').props;
    expect(note.text).toBe(RECOGNITION_COPY.lyrics_plain_sheet);
    expect(note).toMatchObject({ x: 24, y: STAGE_AREA.captionBaseline, opacity: 0.6 });
    expect(runTexts(view)).toEqual(allRuns(SHORT));
    // No folio (there are no pages). Nothing of the nameplate or the idle clock.
    expect(view.queryByTestId('plain-folio')).toBeNull();
    expect(view.queryByTestId('unsynced-note')).toBeNull();
    expect(view.queryByTestId('idle-caption')).toBeNull();
    expect(view.queryByTestId('idle-shadow')).toBeNull();
    expect(view.queryAllByTestId(/^exit-/)).toHaveLength(0);
  });

  test('the body is flat in the palette’s own ink (not the surge’s), unshadowed, and has no glyph motion of its own', async () => {
    const spy = jest.spyOn(motion, 'glyphTransform');
    const surging: BeatSharedValues = { ...gridValues, surge: sv(1), pulse: sv(1), energy: sv(1) };
    const view = await render(stage(plainSource(), { beatValues: surging }));
    await flushUI();
    const expectFlat = () => {
      const runs = view.getAllByTestId(/^plain-body-run-/) as unknown as Node[];
      expect(runs.length).toBeGreaterThan(0);
      for (const run of runs) {
        expect(run.props.color).toBe(palette.ink);
        expect(run.props.font.getSize()).toBe(S);
      }
      const body = view.getByTestId('plain-body') as unknown as Node;
      expect(body.queryAll((n) => n.type === 'skLinearGradient')).toHaveLength(0);
      const shadowed = view.getByTestId('line-shadow') as unknown as Node;
      expect(shadowed.queryAll((n) => n.props.testID === 'plain-body')).toHaveLength(0);
    };
    expectFlat();
    // Through the body's fade-in and well after, frame by frame in a surge on
    // every beat: the body is still the same flat ink, and fully up.
    await pass(PLAIN_BODY_DELAY_MS + PLAIN_BODY_FADE_MS + 2_000);
    expectFlat();
    expect(bodyOpacity(view)).toBe(1);
    // Only the heading's title and the artist (four glyphs each) have motion,
    // and both stand still once in: the body has no glyph motion at all.
    const inputs = inputsOf(spy);
    expect(inputs.length).toBeGreaterThan(0);
    for (const i of inputs) {
      expect(i.glyphCount).toBe(4);
      expect(i.hold).toBe('still');
    }
  });

  test('the body comes in PLAIN_BODY_DELAY_MS after the sheet came on, on the stage clock, and then stays as it is', async () => {
    const view = await render(stage(plainSource()));
    await flushUI();
    // The sheet's start: the body is not up yet…
    expect(bodyOpacity(view)).toBe(0);
    // …nor just before the delay is over.
    await passTo(BODY_START - 100);
    expect(bodyOpacity(view)).toBe(0);
    // Halfway through its fade.
    await passTo(BODY_START + PLAIN_BODY_FADE_MS / 2);
    expect(bodyOpacity(view)).toBeGreaterThan(0);
    expect(bodyOpacity(view)).toBeLessThan(1);
    // Past the fade: up.
    await passTo(BODY_START + PLAIN_BODY_FADE_MS + 500);
    expect(bodyOpacity(view)).toBe(1);

    // An hour on (the app re-renders with the clock an hour later; the stage
    // clock lands on the new anchor): the same whole body, still up, no folio.
    jumpedMs += 3_600_000;
    await view.rerender(stage(plainSource()));
    await pass(100);
    expect(bodyOpacity(view)).toBe(1);
    expect(runTexts(view)).toEqual(allRuns(SHORT));
    expect(view.queryByTestId('plain-folio')).toBeNull();
  });

  test('a long text is drawn whole at once, set a step smaller, and in a silent room nothing in it changes or moves as time passes (the beat grid notwithstanding)', async () => {
    const sheet = sheetOf(LONG);
    // Six paragraphs of four lines do not fit at s: the sheet steps the size down.
    expect(sheet.body.step).toBeGreaterThan(0);
    expect(sheet.body.sizePx).toBeLessThan(S);
    // Silent since 2027-01-02, the grid still trusted: with sound the body
    // sways (the next test), and the grid alone must not move it.
    const quiet: BeatSharedValues = { ...gridValues, silence: sv(1) };
    const view = await render(stage(plainSource(LONG), { beatValues: quiet }));
    await flushUI();
    // Every run of the text is on stage together, in the body's own size,
    // and every character of the text is among them.
    const expectWhole = () => {
      expect(runTexts(view)).toEqual(allRuns(LONG));
      expect(runTexts(view).join('')).toBe(LONG.replace(/\s/g, ''));
      for (const run of view.getAllByTestId(/^plain-body-run-/) as unknown as Node[]) {
        expect(run.props.font.getSize()).toBeCloseTo(sheet.body.sizePx, 9);
      }
    };
    expectWhole();
    expect(view.queryByTestId('plain-folio')).toBeNull();

    // Past the fade, then past where the retired page turn used to fall
    // (16 s) and well beyond, dozens of beats (500 ms each) on the trusted
    // grid later: the same whole body, fully up, nothing turned.
    await passTo(BODY_START + PLAIN_BODY_FADE_MS + 500);
    expect(bodyOpacity(view)).toBe(1);
    for (const at of [BODY_START + 16_200, BODY_START + 33_000]) {
      await passTo(at);
      expectWhole();
      expect(shifts(view).every((v) => v === 0)).toBe(true);
      expect(bodyOpacity(view)).toBe(1);
      expect(view.queryByTestId('plain-folio')).toBeNull();
    }
  }, SHEET_TIMEOUT_MS);

  // 2027-01-02: the music reaches the body in one way, a shift of its pieces.
  const shifts = (view: { getAllByTestId: (id: RegExp) => unknown[] }, id: RegExp = /^plain-body-sway-/) =>
    (view.getAllByTestId(id) as Node[]).map((n) => {
      const t = n.props.transform.value as Record<string, number>[];
      // Only ever moved: not turned, and never scaled by the sound.
      expect(t.map((step) => Object.keys(step)[0])).toEqual(['translateX', 'translateY']);
      return Math.hypot(t[0]!.translateX!, t[1]!.translateY!);
    });

  test('with sound the body sways by a pixel or two, its pieces not together; in silence it stands still', async () => {
    const loud: BeatSharedValues = { ...gridValues, energy: sv(0.7), low: sv(0.7), silence: sv(0), lastOnsetAtMs: sv(0) };
    const view = await render(stage(plainSource(LONG), { beatValues: loud }));
    await flushUI();
    expect(shifts(view).every((v) => v === 0)).toBe(true);
    let most = 0;
    let apart = 0;
    for (let i = 0; i < 12; i += 1) {
      loud.lastOnsetAtMs.value = performance.now();
      await pass(500);
      const now = shifts(view);
      most = Math.max(most, ...now);
      apart = Math.max(apart, Math.max(...now) - Math.min(...now));
      expect(runTexts(view)).toEqual(allRuns(LONG));
    }
    expect(most).toBeGreaterThan(0.1);
    expect(most).toBeLessThanOrEqual(1.6);
    expect(apart).toBeGreaterThan(0.1);

    loud.silence.value = 1;
    await pass(6_000);
    expect(shifts(view).every((v) => v === 0)).toBe(true);
    // At rest nothing is written: a while later they are the very same values.
    const placed = () =>
      (view.getAllByTestId(/^plain-body-sway-/) as unknown as Node[]).map((n) => n.props.transform.value as unknown);
    const resting = placed();
    await pass(100);
    placed().forEach((transform, i) => expect(transform).toBe(resting[i]));
  }, SHEET_TIMEOUT_MS);

  test('the lamp lies on the whole body, not on the heading, and does not move with the sway or as time passes', async () => {
    const spy = jest.spyOn(textureBackground, 'TextureBackground');
    const focusNow = () =>
      (spy.mock.calls.at(-1)![0] as { focus?: { value: { x: number; y: number } } }).focus!.value;
    const room: BeatSharedValues = { ...gridValues, energy: sv(0.7), low: sv(0.7), silence: sv(0) };
    const view = await render(stage(plainSource(LONG), { beatValues: room }));
    await flushUI();
    const b = sheetOf(LONG).body.bounds;
    const expected = { x: (b.x + b.width / 2) / 390, y: (b.y + b.height / 2) / 844 };
    const expectOnBody = () => {
      expect(focusNow().x).toBeCloseTo(expected.x, 6);
      expect(focusNow().y).toBeCloseTo(expected.y, 6);
    };
    expectOnBody();

    // The body sways with the sound; the lamp does not follow it.
    await pass(1_000);
    expect(Math.max(...shifts(view))).toBeGreaterThan(0);
    expectOnBody();

    // Then a long while in a silent room.
    room.silence.value = 1;
    await passTo(BODY_START + 16_200);
    expect(view.getByTestId('plain-body')).toBeTruthy();
    expectOnBody();
  }, SHEET_TIMEOUT_MS);

  test('the recognition drop: the clock scatters on the head and only the heading’s title drops; the body stays out of it', async () => {
    const spy = jest.spyOn(motion, 'glyphTransform');
    const view = await render(stage(idleWith(null)));
    await flushUI();
    const idleCount = view.getAllByTestId(/^glyph-/).length;
    spy.mockClear();

    await view.rerender(stage(plainSource(SHORT, START)));
    await flushUI();
    expect(view.getAllByTestId(/^exit-idle-glyph-/)).toHaveLength(idleCount);
    const inputs = inputsOf(spy).filter((i) => !i.exiting);
    const title = inputs.filter((i) => i.entrance === 'drop');
    expect(title.length).toBeGreaterThan(0);
    for (const i of title) {
      expect(i.anticipationMs).toBe(300);
      expect(i.hold).toBe('still');
    }
    // Everything else with motion is the artist, fading in with the title.
    for (const i of inputs.filter((i) => i.entrance !== 'drop')) expect(i.entrance).toBe('fade');
    // At the fire the body is out, and still out past the head (START + 300)
    // and the scatter: it does not land with the title. It comes on the wall
    // clock, PLAIN_BODY_DELAY_MS after the sheet came on.
    expect(bodyOpacity(view)).toBe(0);
    await passTo(START + 1_000);
    expect(bodyOpacity(view)).toBe(0);
    await passTo(BODY_START + PLAIN_BODY_FADE_MS + 500);
    expect(bodyOpacity(view)).toBe(1);
  }, SHEET_TIMEOUT_MS);

  test('sheet → nameplate (the same song re-resolved): the title exits, the nameplate title rises, the body fades out, no drop', async () => {
    const view = await render(stage(plainSource(SHORT, null)));
    await flushUI();
    // Well into the sheet: its body is fully up.
    await jump(view, plainSource(SHORT, null), 10_000);
    expect(bodyOpacity(view)).toBe(1);
    const spy = jest.spyOn(motion, 'glyphTransform');
    await view.rerender(stage(nameplateSource));
    await flushUI();
    expect(view.getAllByTestId(/^exit-glyph-/)).toHaveLength(4);
    const nameplateTitle = inputsOf(spy).filter((i) => !i.exiting && i.hold === 'pulse');
    expect(nameplateTitle.length).toBeGreaterThan(0);
    for (const i of nameplateTitle) expect(i.entrance).toBe('rise');
    expect(view.getByTestId('unsynced-note')).toBeTruthy();
    expect(view.queryByTestId('plain-note')).toBeNull();
    expect(view.queryByTestId('plain-rule')).toBeNull();
    expect(view.queryByTestId('plain-body')).toBeNull();
    // The leaving body holds the whole text that was up and fades from its opacity.
    expect(view.getAllByTestId(/^plain-body-leaving-run-/)).toHaveLength(sheetOf(SHORT).body.runs.length);
    expect(bodyOpacity(view, 'plain-body-leaving')).toBe(1);
    // Halfway through PLAIN_EXIT_MS it is on its way out…
    await pass(PLAIN_EXIT_MS / 2);
    expect(bodyOpacity(view, 'plain-body-leaving')).toBeGreaterThan(0);
    expect(bodyOpacity(view, 'plain-body-leaving')).toBeLessThan(1);
    // …and soon gone, with the heading's title.
    await pass(600 - PLAIN_EXIT_MS / 2);
    expect(view.queryByTestId('plain-body-leaving')).toBeNull();
    expect(view.queryAllByTestId(/^exit-glyph-/)).toHaveLength(0);
  });

  test('nameplate → sheet (the same song re-resolved): the nameplate title exits, the sheet title rises, no drop, and the whole body comes in after the delay', async () => {
    const view = await render(stage(nameplateSource));
    await flushUI();
    await passTo(START + 5_000);
    expect(view.getByTestId('unsynced-note')).toBeTruthy();
    const sheetAt = performance.now();
    const spy = jest.spyOn(motion, 'glyphTransform');
    await view.rerender(stage(plainSource(SHORT, null)));
    await flushUI();
    expect(view.getAllByTestId(/^exit-glyph-/)).toHaveLength(4);
    expect(view.queryByTestId('unsynced-note')).toBeNull();
    expect(view.getByTestId('plain-note')).toBeTruthy();
    const title = inputsOf(spy).filter((i) => !i.exiting && i.glyphCount === 4 && i.entrance !== 'fade');
    expect(title.length).toBeGreaterThan(0);
    for (const i of title) {
      expect(i.entrance).toBe('rise');
      expect(i.hold).toBe('still');
    }
    // Every run of the body at once, out until the delay is over, then up for good.
    expect(runTexts(view)).toEqual(allRuns(SHORT));
    expect(bodyOpacity(view)).toBe(0);
    await passTo(sheetAt + PLAIN_BODY_DELAY_MS + PLAIN_BODY_FADE_MS + 500);
    expect(bodyOpacity(view)).toBe(1);
    expect(view.queryAllByTestId(/^exit-glyph-/)).toHaveLength(0);
  }, SHEET_TIMEOUT_MS);

  test('sheet (dropped) → idle in a quiet room → the same sheet: the clock comes and goes, the title rises, the drop is not replayed', async () => {
    const view = await render(stage(idleWith(null)));
    await flushUI();
    await view.rerender(stage(plainSource(SHORT, START)));
    await flushUI();
    await passTo(START + 10_000);
    expect(bodyOpacity(view)).toBe(1);

    // The quiet spell: idle with the song's caption; the title and the body leave.
    await view.rerender(stage(idleWith(track)));
    expect(view.getAllByTestId(/^exit-glyph-/)).toHaveLength(4);
    expect(view.getByTestId('idle-caption').props.text).toBe('架空の人 — 架空の歌');
    expect(view.getByTestId('plain-body-leaving')).toBeTruthy();
    await pass(2_000);
    expect(view.queryAllByTestId(/^exit-glyph-/)).toHaveLength(0);
    expect(view.queryByTestId('plain-body-leaving')).toBeNull();

    // Sound returns: the same song, the same dropAtMs.
    await passTo(START + 20_000);
    const sheetBackAt = performance.now();
    const spy = jest.spyOn(motion, 'glyphTransform');
    await view.rerender(stage(plainSource(SHORT, START)));
    await flushUI();
    expect(view.queryAllByTestId(/^exit-idle-glyph-/)).toHaveLength(0);
    const title = inputsOf(spy).filter((i) => !i.exiting && i.glyphCount === 4 && i.entrance !== 'fade');
    expect(title.length).toBeGreaterThan(0);
    for (const i of title) {
      expect(i.entrance).toBe('rise');
      expect(i.anticipationMs).toBe(0);
    }
    // The whole body comes in again, after the same delay.
    expect(runTexts(view)).toEqual(allRuns(SHORT));
    expect(bodyOpacity(view)).toBe(0);
    await passTo(sheetBackAt + PLAIN_BODY_DELAY_MS - 100);
    expect(bodyOpacity(view)).toBe(0);
    await passTo(sheetBackAt + PLAIN_BODY_DELAY_MS + PLAIN_BODY_FADE_MS + 500);
    expect(bodyOpacity(view)).toBe(1);
  }, SHEET_TIMEOUT_MS);

  test('synced line → (one idle render) → another song’s sheet: the line exits, the title drops, no half-risen clock scatters', async () => {
    const view = await render(stage(syncedA(null, START)));
    await flushUI();
    await view.rerender(stage(idleWith(track)));
    await flushUI();
    const spy = jest.spyOn(motion, 'glyphTransform');
    await view.rerender(stage(plainSource(SHORT, START)));
    await flushUI();
    expect(view.queryAllByTestId(/^exit-idle-glyph-/)).toHaveLength(0);
    expect(view.getAllByTestId(/^exit-glyph-/)).toHaveLength(4);
    const title = inputsOf(spy).filter((i) => !i.exiting && i.entrance === 'drop');
    expect(title.length).toBeGreaterThan(0);
    // No clock left on stage under the sheet: only the heading's title.
    expect(view.getAllByTestId(/^glyph-/)).toHaveLength(4);
  });

  test('sheet (a long text) → (one idle render) → another song’s synced line: the title exits, the whole body fades out, the line drops', async () => {
    const view = await render(stage(plainSource(LONG, null)));
    await flushUI();
    await jump(view, plainSource(LONG, null), 10_000);
    expect(bodyOpacity(view)).toBe(1);
    await view.rerender(stage(idleWith(songA)));
    await flushUI();
    const spy = jest.spyOn(motion, 'glyphTransform');
    const lineAt = performance.now();
    await view.rerender(stage(syncedA(lineAt, lineAt)));
    await flushUI();
    expect(view.getAllByTestId(/^exit-glyph-/)).toHaveLength(4);
    expect(view.getAllByTestId(/^plain-body-leaving-run-/)).toHaveLength(sheetOf(LONG).body.runs.length);
    expect(bodyOpacity(view, 'plain-body-leaving')).toBe(1);
    expect(view.queryByTestId('plain-body')).toBeNull();
    expect(view.queryByTestId('plain-note')).toBeNull();
    expect(view.queryAllByTestId(/^band-rule-/)).toHaveLength(0);
    const line = inputsOf(spy).filter((i) => !i.exiting);
    expect(line.length).toBeGreaterThan(0);
    for (const i of line) expect(i.entrance).toBe('drop');
  }, SHEET_TIMEOUT_MS);

  test('under reduced motion the body is simply shown, and simply gone when the sheet leaves', async () => {
    const view = await render(stage(plainSource(), { reducedMotion: true }));
    expect(bodyOpacity(view)).toBe(1);
    await pass(10_000);
    await view.rerender(stage(idleWith(null), { reducedMotion: true }));
    expect(view.queryByTestId('plain-body')).toBeNull();
    expect(view.queryByTestId('plain-body-leaving')).toBeNull();
  });
});

describe('silence on stage: the title stands still and the meter lies at its base', () => {
  test('every glyph motion on stage is told the room is silent while beat.silence is up', async () => {
    const quietValues: BeatSharedValues = { ...beatValues, silence: sv(1), nextBeatAtMs: sv(10_300), periodMs: sv(500) };
    const spy = jest.spyOn(motion, 'glyphTransform');
    await render(
      inProvider(
        <LyricStage
          beatValues={quietValues}
          source={{ kind: 'unsynced', track: { title: '架空の歌', artist: '架空の人' }, direction: directSongByRules([], 'u'), reason: 'instrumental', dropAtMs: null }}
          beat={beat}
          nowMonotonicMs={100}
        />,
      ),
    );
    const title = spy.mock.calls.map(([i]) => i as motion.MotionInput).filter((i) => i.hold === 'pulse');
    expect(title.length).toBeGreaterThan(0);
    for (const i of title) expect(i.silent).toBe(true);
  });

  test('with sound the flag is down', async () => {
    const spy = jest.spyOn(motion, 'glyphTransform');
    await renderStage({ source: synced(TEXTS, 0), beat, nowMonotonicMs: 100 });
    const inputs = spy.mock.calls.map(([i]) => i as motion.MotionInput);
    expect(inputs.length).toBeGreaterThan(0);
    for (const i of inputs) expect(i.silent).toBe(false);
  });
});

describe('anchoredTime', () => {
  test('starts at the anchor on the frame that pins it and advances with frame time', () => {
    expect(anchoredTime(5000, 900, 900, 0)).toBe(5000);
    expect(anchoredTime(5000, 900, 916, 5000)).toBe(5016);
  });

  test('does not add a paused gap on top of a fresh anchor', () => {
    // Frames paused for 60 s; JS re-anchors to the real clock and the first frame after
    // the pause pins it, so time lands on the real clock instead of now + gap.
    const beforePause = anchoredTime(1000, 0, 100, 1000);
    expect(beforePause).toBe(1100);
    expect(anchoredTime(61_100, 60_100, 60_100, beforePause)).toBe(61_100);
    expect(anchoredTime(61_100, 60_100, 60_116, 61_100)).toBe(61_116);
  });

  test('never moves backwards when a later anchor lags the clock', () => {
    expect(anchoredTime(2000, 500, 500, 2010)).toBe(2010);
    expect(anchoredTime(2000, 500, 530, 2010)).toBe(2030);
  });
});

describe('the stage’s visualizer (design spec §9.1, build 15a)', () => {
  type Box = { x: number; y: number; width: number; height: number };
  const track = { title: '架空の歌', artist: '架空の人' };
  const songDirection = directSongByRules([], 'v');
  const withPattern = (source: LyricStageProps['source'], pattern: string | null) =>
    ({ ...source, pattern }) as LyricStageProps['source'];
  const nameplate = (pattern: string | null) =>
    withPattern(
      { kind: 'unsynced', track, direction: songDirection, reason: 'lyrics_unavailable', dropAtMs: null },
      pattern,
    );
  const sheet = (pattern: string | null) =>
    withPattern({ kind: 'plain', track, direction: songDirection, text: '灯のない部屋\n針を下ろす', dropAtMs: null }, pattern);
  const at = (source: LyricStageProps['source']) =>
    inProvider(<LyricStage beatValues={beatValues} source={source} beat={beat} nowMonotonicMs={10_000} />);
  // The registry's entries, writable here: a test registers a back pattern the way build 15b will.
  type Renderers = Record<string, { Component: (props: PatternRendererProps) => unknown; budget: unknown } | undefined>;
  const renderers = PATTERN_RENDERERS as unknown as Renderers;
  // Build 15b registers the real `ripple`: a test that puts a stand-in in its
  // place puts the real one back afterwards (15a deleted the entry).
  const realRipple = renderers.ripple;
  // Since 2026-12-09 `stipple` has its renderer too; a test that takes it out puts it back.
  const realStipple = renderers.stipple;
  let nowSpy: jest.SpyInstance;
  beforeEach(() => {
    nowSpy = jest.spyOn(performance, 'now').mockReturnValue(10_000);
  });
  afterEach(() => {
    nowSpy.mockRestore();
    renderers.ripple = realRipple;
    renderers.stipple = realStipple;
  });

  test('the clock shows `bars` at the visualizer gain', async () => {
    const spy = jest.spyOn(renderers.bars!, 'Component');
    const view = await render(at({ kind: 'idle', direction: null, track: null }));
    expect(view.getByTestId('pattern-idle-band-rule-bars')).toBeTruthy();
    expect(view.getAllByTestId(/^idle-band-rule-/)).toHaveLength(METER_RULE_COUNT);
    expect(spy).toHaveBeenCalled();
    for (const [props] of spy.mock.calls) expect((props as PatternRendererProps).gain).toBe(VIZ_GAIN);
  });

  // Rewritten 2026-12-05 (design spec §9.6): on the nameplate a pattern without
  // a renderer is drawn as its stand-in. It was "… falls back to `bars`".
  // Rewritten again for build 15b step 2: `curtain` is no pattern any more and
  // `tatewaku`, in its place, has a renderer; the one pattern left without one
  // is `stipple` (stand-in `bars-bold`).
  // Rewritten 2026-12-09: `stipple` has its renderer too, so the stand-in is
  // checked with its entry taken out (the safety net that remains).
  test('the nameplate shows the song’s pattern; one without a renderer is drawn as its stand-in, not as `bars`', async () => {
    const view = await render(at(nameplate('wave')));
    expect(view.getByTestId('pattern-band-rule-wave')).toBeTruthy();
    expect(view.getByTestId('viz-band-rule-wave-line')).toBeTruthy();
    expect(view.queryAllByTestId(/^band-rule-\d+$/)).toHaveLength(0);

    // Without its renderer, `stipple`'s stand-in `bars-bold` takes the foot band, not `bars`.
    delete renderers.stipple;
    await view.rerender(at(nameplate('stipple')));
    expect(view.getByTestId('pattern-band-rule-bars-bold')).toBeTruthy();
    expect(view.getAllByTestId(/^band-rule-\d+$/)).toHaveLength(METER_BOLD_RULE_COUNT);
    expect(view.getAllByTestId(/^peak-band-rule-/)).toHaveLength(METER_BOLD_RULE_COUNT);
    expect(view.queryByTestId('pattern-band-rule-bars')).toBeNull();
  });

  test('the nameplate and the synced stage draw `stipple` with its own renderer (2026-12-09), the foot band empty', async () => {
    const view = await render(at(nameplate('stipple')));
    expect(view.getByTestId('pattern-band-rule-stipple')).toBeTruthy();
    expect(view.getAllByTestId(/^viz-band-rule-stipple-row-\d+$/).length).toBeGreaterThan(0);
    expect(view.queryByTestId('pattern-band-rule-bars-bold')).toBeNull();
    expect(view.queryAllByTestId(/^band-rule-\d+$/)).toHaveLength(0);
    await view.unmount();

    const onStage = await render(at(withPattern(synced(TEXTS, 0), 'stipple')));
    expect(onStage.getByTestId('pattern-line-band-rule-stipple')).toBeTruthy();
    expect(onStage.getAllByTestId(/^viz-line-band-rule-stipple-row-\d+$/).length).toBeGreaterThan(0);
    expect(onStage.queryByTestId('pattern-line-band-rule-bars')).toBeNull();
  });

  test('the nameplate draws `tatewaku` and `ring` with their own renderers (build 15b step 2), the foot band empty', async () => {
    const view = await render(at(nameplate('tatewaku')));
    expect(view.getByTestId('pattern-band-rule-tatewaku')).toBeTruthy();
    expect(view.getAllByTestId(/^viz-band-rule-tatewaku-line-\d$/).length).toBeGreaterThan(0);
    expect(view.queryAllByTestId(/^band-rule-\d+$/)).toHaveLength(0);
    await view.unmount();

    const ring = await render(at(nameplate('ring')));
    expect(ring.getByTestId('pattern-band-rule-ring')).toBeTruthy();
    expect(ring.getByTestId('viz-band-rule-ring-rules')).toBeTruthy();
    expect(ring.queryAllByTestId(/^band-rule-\d+$/)).toHaveLength(0);
  });

  test('the nameplate draws its pattern at the `plate` presence; the clock, the sheet and the synced stage at `standard` (§9.6)', async () => {
    const bars = jest.spyOn(renderers.bars!, 'Component');
    const bold = jest.spyOn(renderers['bars-bold']!, 'Component');
    const presenceOf = (spy: jest.SpyInstance) => (spy.mock.calls.at(-1)![0] as PatternRendererProps).presence;

    // Each stage on a fresh mount, so no hand-over between stages is in play.
    let view = await render(at(nameplate(null)));
    expect(presenceOf(bars)).toBe('plate');
    await view.unmount();

    view = await render(at(nameplate('bars-bold')));
    expect(presenceOf(bold)).toBe('plate');
    // A taller tick and a darker ink than the sheet's `bars-bold` below.
    const plateTick = view.getByTestId('peak-band-rule-0').props;
    expect(plateTick.opacity).toBe(0.85);
    expect(plateTick.rect.value.height).toBe(3);
    await view.unmount();

    view = await render(at(sheet('bars-bold')));
    expect(presenceOf(bold)).toBe('standard');
    const sheetTick = view.getByTestId('peak-band-rule-0').props;
    expect(sheetTick.opacity).toBe(0.7);
    expect(sheetTick.rect.value.height).toBe(2);
    await view.unmount();

    view = await render(at(withPattern(synced(TEXTS, 0), 'bars-bold')));
    expect(presenceOf(bold)).toBe('standard');
    await view.unmount();

    bars.mockClear();
    view = await render(at({ kind: 'idle', direction: null, track: null }));
    expect(presenceOf(bars)).toBe('standard');
  });

  test('a back pattern on the nameplate is told the `plate` presence too, and its foot band stays empty', async () => {
    const Back = jest.fn((_props: PatternRendererProps) => null);
    renderers.ripple = { Component: Back, budget: renderers.bars!.budget };
    const view = await render(at(nameplate('ripple')));
    expect(Back.mock.calls.at(-1)![0].presence).toBe('plate');
    expect(view.queryAllByTestId(/^band-rule-\d+$/)).toHaveLength(0);
    // Rewritten for build 15b step 2: `ring` has its own renderer now, so the
    // nameplate no longer draws it by the stand-in `ripple` (the stand-in is
    // covered by `stipple` above, its renderer taken out).
    expect(view.getByTestId('pattern-band-rule-ripple')).toBeTruthy();
  });

  test('the nameplate hands `bars` over to the song’s pattern once it is chosen, by a crossfade that then lets go', async () => {
    const view = await render(at(nameplate(null)));
    expect(view.getByTestId('pattern-band-rule-bars')).toBeTruthy();
    expect(view.queryAllByTestId(/^leaving-band-rule-/)).toHaveLength(0);

    await view.rerender(at(nameplate('bars-bold')));
    expect(view.getByTestId('pattern-band-rule-bars-bold')).toBeTruthy();
    expect(view.getAllByTestId(/^band-rule-/)).toHaveLength(METER_BOLD_RULE_COUNT);
    expect(view.getAllByTestId(/^leaving-band-rule-/)).toHaveLength(METER_RULE_COUNT);

    // PATTERN_CROSSFADE_MS (1200) and the timer's slack (80).
    await act(async () => {
      jest.advanceTimersByTime(1300);
    });
    expect(view.queryAllByTestId(/^leaving-band-rule-/)).toHaveLength(0);
    expect(view.getAllByTestId(/^band-rule-/)).toHaveLength(METER_BOLD_RULE_COUNT);
  });

  test('a back pattern replaced mid-song (another choice in the settings) goes at once, not over the type', async () => {
    const Back = jest.fn((_props: PatternRendererProps) => null);
    renderers.ripple = { Component: Back, budget: renderers.bars!.budget };
    const view = await render(at(nameplate('ripple')));
    Back.mockClear();
    await view.rerender(at(nameplate('bars-bold')));
    expect(view.getByTestId('pattern-band-rule-bars-bold')).toBeTruthy();
    expect(Back).not.toHaveBeenCalled();
  });

  test('the lyric sheet always shows `bars-bold`, whatever the song’s pattern', async () => {
    const view = await render(at(sheet(null)));
    expect(view.getByTestId('pattern-band-rule-bars-bold')).toBeTruthy();
    for (const pattern of ['bars', 'ripple', 'landscape', 'wave']) {
      await view.rerender(at(sheet(pattern)));
      expect(view.getByTestId('pattern-band-rule-bars-bold')).toBeTruthy();
      expect(view.getAllByTestId(/^band-rule-/)).toHaveLength(METER_BOLD_RULE_COUNT);
    }
  });

  test('the synced stage shows the song’s pattern; a foot pattern stands in the band at the foot of the print area', async () => {
    const view = await render(at(withPattern(synced(TEXTS, 0), null)));
    expect(view.getByTestId('pattern-line-band-rule-bars')).toBeTruthy();
    const rules = view.getAllByTestId(/^line-band-rule-/);
    expect(rules).toHaveLength(METER_RULE_COUNT);
    for (const rule of rules) {
      const rect = (rule.props.rect as { value: Box }).value;
      expect(rect.y + rect.height).toBeCloseTo(STAGE_AREA.bottom, 6);
    }

    // Build 15d-3: chosen mid-line, the song's pattern waits for the next line.
    await view.rerender(at(withPattern(synced(TEXTS, 0), 'bars-bold')));
    expect(view.getByTestId('pattern-line-band-rule-bars')).toBeTruthy();
    await view.rerender(at(withPattern(synced(TEXTS, 1), 'bars-bold')));
    expect(view.getByTestId('pattern-line-band-rule-bars-bold')).toBeTruthy();
    expect(view.getAllByTestId(/^line-band-rule-/)).toHaveLength(METER_BOLD_RULE_COUNT);
  });

  // Build 15d-3 (visualizer link.ts): the type and the back, tied.
  test('15d-3: chosen mid-line, the song’s pattern hands over on the next line, or when the wait is over', async () => {
    const texts = ['夜の底で', '灯をさがす', '窓をあける'];
    const view = await render(at(withPattern(synced(texts, 0), null)));
    await view.rerender(at(withPattern(synced(texts, 0), 'bars-bold')));
    expect(view.getByTestId('pattern-line-band-rule-bars')).toBeTruthy();
    expect(view.queryAllByTestId(/^leaving-/)).toHaveLength(0);
    // The next line: the crossfade starts there.
    await view.rerender(at(withPattern(synced(texts, 1), 'bars-bold')));
    expect(view.getByTestId('pattern-line-band-rule-bars-bold')).toBeTruthy();
    expect(view.getAllByTestId(/^leaving-line-band-rule-/)).toHaveLength(METER_RULE_COUNT);

    // A line that does not change: the pattern takes the stage after HANDOVER_WAIT_MAX_MS.
    const long = await render(at(withPattern(synced(texts, 0), null)));
    await long.rerender(at(withPattern(synced(texts, 0), 'bars-bold')));
    expect(long.getByTestId('pattern-line-band-rule-bars')).toBeTruthy();
    nowSpy.mockReturnValue(10_000 + HANDOVER_WAIT_MAX_MS);
    await act(async () => {
      jest.advanceTimersByTime(HANDOVER_WAIT_MAX_MS + 100);
    });
    expect(long.getByTestId('pattern-line-band-rule-bars-bold')).toBeTruthy();
  });

  test('a pattern that comes together with a new line does not wait for another (design spec §12)', async () => {
    const texts = ['夜の底で', '灯をさがす', '窓をあける'];
    const view = await render(at(withPattern(synced(texts, 0), 'bars')));
    await view.rerender(at(withPattern(synced(texts, 1), 'bars-bold')));
    expect(view.getByTestId('pattern-line-band-rule-bars-bold')).toBeTruthy();
    // Mid-line it waits as before.
    await view.rerender(at(withPattern(synced(texts, 1), 'bars')));
    expect(view.getByTestId('pattern-line-band-rule-bars-bold')).toBeTruthy();
    await view.rerender(at(withPattern(synced(texts, 2), 'bars')));
    expect(view.getByTestId('pattern-line-band-rule-bars')).toBeTruthy();
  });

  test('the owner’s pick takes the stage at once, mid-line and with no crossfade; the draw still waits, and the stage tells which is on', async () => {
    const onPatternShown = jest.fn();
    const texts = ['夜の底で', '灯をさがす'];
    const stage = (index: number, pattern: string | null, fixedPattern: LyricStageProps['fixedPattern']) =>
      inProvider(
        <LyricStage
          beatValues={beatValues}
          source={withPattern(synced(texts, index), pattern)}
          beat={beat}
          fixedPattern={fixedPattern}
          nowMonotonicMs={10_000}
          onPatternShown={onPatternShown}
        />,
      );
    const view = await render(stage(0, null, null));
    expect(onPatternShown).toHaveBeenLastCalledWith('bars');

    // The song's draw arrives mid-line: held back, and not reported as shown.
    await view.rerender(stage(0, 'wave', null));
    expect(view.getByTestId('pattern-line-band-rule-bars')).toBeTruthy();
    expect(onPatternShown).toHaveBeenLastCalledWith('bars');

    // The owner picks: on the same line, and nothing is left fading out.
    await view.rerender(stage(0, 'snow', 'snow'));
    expect(view.getByTestId('pattern-line-band-rule-snow')).toBeTruthy();
    expect(view.queryAllByTestId(/^leaving-/)).toHaveLength(0);
    expect(onPatternShown).toHaveBeenLastCalledWith('snow');

    // Back to 自動: the song's draw, at once too.
    await view.rerender(stage(0, 'wave', null));
    expect(view.getByTestId('pattern-line-band-rule-wave')).toBeTruthy();
    expect(onPatternShown).toHaveBeenLastCalledWith('wave');

    // Picking what the draw already shows changes nothing on stage.
    await view.rerender(stage(0, 'wave', 'wave'));
    expect(view.getByTestId('pattern-line-band-rule-wave')).toBeTruthy();
    expect(view.queryAllByTestId(/^leaving-/)).toHaveLength(0);
  });

  test('15d-3: off the synced stage the song’s pattern does not wait (the nameplate has no line)', async () => {
    const view = await render(at(nameplate(null)));
    await view.rerender(at(nameplate('bars-bold')));
    expect(view.getByTestId('pattern-band-rule-bars-bold')).toBeTruthy();
  });

  test('15d-3: a back pattern is tied to the type; the kime line that opens a run is answered, the next is not', async () => {
    const Back = jest.fn((_props: PatternRendererProps) => null);
    renderers.ripple = { Component: Back, budget: renderers.bars!.budget };
    // 「走れ！」 is a kime line (it ends in an exclamation mark); so is 「もう一度！」 after it, which keeps still.
    const texts = ['夜の底で', '走れ！', 'もう一度！', '窓をあける'];
    // Each line begins at 5 s on the stage clock, so a landing is never 0 (0 means none).
    const from = (index: number) => {
      const source = synced(texts, index) as Extract<LyricStageProps['source'], { kind: 'synced' }>;
      return withPattern({ ...source, scheduled: { ...source.scheduled, startedAtMs: 5000 } }, 'ripple');
    };
    const view = await render(at(from(0)));
    const first = Back.mock.calls.at(-1)![0];
    expect(first.link).toBeDefined();
    expect(first.link!.kimeAtMs.value).toBe(0);
    expect(first.link!.reach.value).toBe(1);
    // Outside a surge the flash is between the ink and the accent: neither of them.
    const palette = directSongByRules(texts, 's').palette;
    expect(first.accent.value).not.toBe(palette.accent);
    expect(first.accent.value).not.toBe(first.ink.value);
    await view.rerender(at(from(1)));
    // The landing: the line's start plus its entrance.
    expect(Back.mock.calls.at(-1)![0].link!.kimeAtMs.value).toBeGreaterThanOrEqual(5000);
    await view.rerender(at(from(2)));
    expect(Back.mock.calls.at(-1)![0].link!.kimeAtMs.value).toBe(0);
    await view.rerender(at(from(3)));
    expect(Back.mock.calls.at(-1)![0].link!.kimeAtMs.value).toBe(0);
  });

  describe('build 42: the preview mode’s own strength (stageForce.ts)', () => {
    const texts = ['夜の底で', '窓をあける', '走れ！', '灯をさがす'];
    const moment = (over: Partial<StageMoment> = {}): StageMoment => ({
      strong: 'keep',
      sway: 'keep',
      kime: false,
      theme: 'keep',
      ...over,
    });
    const stage = (index: number, extra: { moment?: StageMoment | null; staging?: LineStaging[] } = {}) => {
      const source = synced(texts, index) as Extract<LyricStageProps['source'], { kind: 'synced' }>;
      return inProvider(
        <LyricStage
          beat={beat}
          beatValues={beatValues}
          moment={extra.moment}
          nowMonotonicMs={10_000}
          source={withPattern(
            { ...source, staging: extra.staging, scheduled: { ...source.scheduled, startedAtMs: 5000 } },
            'ripple',
          )}
        />,
      );
    };
    const back = () => {
      const Back = jest.fn((_props: PatternRendererProps) => null);
      renderers.ripple = { Component: Back, budget: renderers.bars!.budget };
      return () => Back.mock.calls.at(-1)![0];
    };

    test('without a judgement or a score nothing differs', async () => {
      const last = back();
      await render(stage(0));
      expect(last().gain).toBe(VIZ_GAIN);
      expect(last().link!.reach.value).toBe(1);
      expect(last().link!.kimeAtMs.value).toBe(0);
    });

    test('a moment brought out widens the reach inside its cap; one held back keeps it at 1', async () => {
      const last = back();
      const view = await render(stage(0, { moment: moment({ strong: 'more', theme: 'more' }) }));
      expect(last().link!.reach.value).toBeGreaterThan(1);
      expect(last().link!.reach.value).toBeLessThanOrEqual(REACH_MAX);
      expect(last().gain).toBeGreaterThan(VIZ_GAIN);
      await view.unmount();

      beatValues.surge.value = 1;
      try {
        await render(stage(0, { moment: moment({ strong: 'less' }) }));
        expect(last().link!.reach.value).toBe(1);
      } finally {
        beatValues.surge.value = 0;
      }
    });

    test('“treat as kime” is for the next line alone, never for the one on stage', async () => {
      const last = back();
      const view = await render(stage(0));
      const judged = moment({ kime: true });
      await view.rerender(stage(0, { moment: judged }));
      expect(last().link!.kimeAtMs.value).toBe(0);
      await view.rerender(stage(1, { moment: judged }));
      expect(last().link!.kimeAtMs.value).toBeGreaterThanOrEqual(5000);
      await view.rerender(stage(3, { moment: judged }));
      expect(last().link!.kimeAtMs.value).toBe(0);
    });

    test('held back, or put elsewhere by the score, the kime line goes unanswered', async () => {
      const last = back();
      const plain: LineStaging = { kime: null, close: 'keep' };
      const view = await render(stage(0));
      await view.rerender(stage(2));
      expect(last().link!.kimeAtMs.value).toBeGreaterThanOrEqual(5000);
      await view.unmount();

      const held = await render(stage(0, { moment: moment({ strong: 'less' }) }));
      await held.rerender(stage(2, { moment: moment({ strong: 'less' }) }));
      expect(last().link!.kimeAtMs.value).toBe(0);
      await held.unmount();

      const staging: LineStaging[] = [plain, { ...plain, kime: true }, { ...plain, kime: false }, plain];
      const scored = await render(stage(0, { staging }));
      await scored.rerender(stage(1, { staging }));
      expect(last().link!.kimeAtMs.value).toBeGreaterThanOrEqual(5000);
      await scored.rerender(stage(2, { staging }));
      expect(last().link!.kimeAtMs.value).toBe(0);
    });
  });

  test('15d-3: a surge widens the back’s reach and turns the flash to the accent; at the song’s end both let go', async () => {
    const Back = jest.fn((_props: PatternRendererProps) => null);
    renderers.ripple = { Component: Back, budget: renderers.bars!.budget };
    const texts = ['夜の底で', '走れ！', ''];
    beatValues.surge.value = 1;
    try {
      await render(at(withPattern(synced(texts, 0), 'ripple')));
      const props = Back.mock.calls.at(-1)![0];
      expect(props.link!.reach.value).toBeCloseTo(REACH_MAX, 9);
      // At a full surge the flash is the stage's accent itself.
      expect(props.accent.value).toBe(surgeAccent(directSongByRules(texts, 's').palette, 1));
      // The trailing blank line began at 0 and the stage clock is at 10 s, past LINK_RETURN_MS.
      await render(at({ ...withPattern(synced(texts, 2), 'ripple'), interlude: true } as LyricStageProps['source']));
      expect(Back.mock.calls.at(-1)![0].link!.reach.value).toBeCloseTo(1, 9);
    } finally {
      beatValues.surge.value = 0;
    }
  });

  test('a back pattern on the synced stage (registered as build 15b will) is dimmed to 0.6 and kept 16 px clear of the line', async () => {
    const Back = jest.fn((_props: PatternRendererProps) => null);
    renderers.ripple = { Component: Back, budget: renderers.bars!.budget };
    const view = await render(at(withPattern(synced(TEXTS, 0), 'ripple')));
    expect(view.getByTestId('pattern-line-band-rule-ripple').props.opacity.value).toBeCloseTo(0.6, 9);
    // No foot row under a back pattern.
    expect(view.queryAllByTestId(/^line-band-rule-/)).toHaveLength(0);
    const props = Back.mock.calls.at(-1)![0];
    expect(props.opacityScale).toBeCloseTo(0.6, 9);
    expect(props.gain).toBe(VIZ_GAIN);
    const bounds = stageLayout(TEXTS[0]!, direction.lines[0]!).bounds;
    expect(props.clearance).toEqual({
      x: bounds.x - 16,
      y: bounds.y - 16,
      width: bounds.width + 32,
      height: bounds.height + 32,
    });

    // The same pattern on the nameplate: its own opacity, nothing cut away.
    await view.rerender(at(nameplate('ripple')));
    const plate = Back.mock.calls.at(-1)![0];
    expect(plate.opacityScale).toBe(1);
    expect(plate.clearance).toBeNull();
    expect(view.getByTestId('pattern-band-rule-ripple').props.opacity.value).toBe(1);
  });

  const atIntensity = (source: LyricStageProps['source'], intensity: 'subtle' | 'normal' | 'bold') =>
    inProvider(
      <LyricStage beatValues={beatValues} source={source} beat={beat} intensity={intensity} nowMonotonicMs={10_000} />,
    );

  test('「演出の強さ」: 派手 asks the same back for its larger picture at once, without remounting it', async () => {
    const { Back, life } = counted();
    renderers.ripple = { Component: Back, budget: renderers.bars!.budget };
    const source = withPattern(synced(TEXTS, 0), 'ripple');
    const view = await render(atIntensity(source, 'normal'));
    expect(Back.mock.calls.at(-1)![0].bold).toBe(false);
    for (const [intensity, opacity, gain] of [
      ['bold', 0.75, 1.5525],
      ['normal', 0.6, VIZ_GAIN],
    ] as const) {
      await view.rerender(atIntensity(source, intensity));
      const props = Back.mock.calls.at(-1)![0];
      expect(props.bold).toBe(intensity === 'bold');
      expect(props.opacityScale).toBeCloseTo(opacity, 9);
      expect(props.gain).toBeCloseTo(gain, 9);
    }
    expect(life).toEqual({ mounts: 1, unmounts: 0 });
  });

  test('「演出の強さ」: 控えめ takes the back away at once and leaves a faint `bars` at the foot', async () => {
    const { Back, life } = counted();
    renderers.ripple = { Component: Back, budget: renderers.bars!.budget };
    const source = withPattern(synced(TEXTS, 0), 'ripple');
    const view = await render(atIntensity(source, 'normal'));
    await view.rerender(atIntensity(source, 'subtle'));
    expect(life).toEqual({ mounts: 1, unmounts: 1 });
    expect(view.queryByTestId('pattern-line-band-rule-ripple')).toBeNull();
    // The visualizer stays mounted, so its opacity is re-derived (0.6 → 0.55)
    // by the UI-thread work the fake timers hold back: run it before reading.
    await act(async () => {
      jest.advanceTimersByTime(0);
    });
    expect(view.getByTestId('pattern-line-band-rule-bars').props.opacity.value).toBeCloseTo(0.55, 9);
    expect(view.queryAllByTestId(/^leaving-/)).toHaveLength(0);
  });

  test('「演出の強さ」: under 控えめ the clock comes between the lines, whatever the song’s pattern', async () => {
    jest.setSystemTime(CLOCK_NOW);
    const view = await render(atIntensity(interludeOf(['夜の底で', ''], 1, 'ripple', true), 'subtle'));
    expect(view.getByTestId('idle-shadow')).toBeTruthy();
    expect(view.getByTestId('pattern-line-band-rule-bars')).toBeTruthy();
  });

  // Build 15b, step 1 (design spec §9.4 decision 5, §9.5): the visualizer
  // belongs to the song, not to the stage kind.
  const interludeOf = (texts: string[], index: number, pattern: string, interlude: boolean) =>
    ({ ...withPattern(synced(texts, index), pattern), interlude }) as LyricStageProps['source'];
  const counted = () => {
    const life = { mounts: 0, unmounts: 0 };
    const Back = jest.fn((_props: PatternRendererProps) => {
      useEffect(() => {
        life.mounts += 1;
        return () => {
          life.unmounts += 1;
        };
      }, []);
      return null;
    });
    return { Back, life };
  };

  test.each([-1, 1])('shows track information under a back pattern with no active line (index %i)', async (index) => {
    const texts = ['霧がほどける', '', '青い窓を開ける'];
    const source = { ...interludeOf(texts, index, 'ripple', true), track };
    const view = await render(at(source));

    expect(view.queryByTestId('idle-shadow')).toBeNull();
    expect(view.getByTestId('pattern-line-band-rule-ripple')).toBeTruthy();
    expect(view.getByTestId('idle-caption').props.text).toBe('架空の人 — 架空の歌');
    expect(view.getByTestId('idle-caption-rule')).toBeTruthy();

    await view.rerender(at({ ...withPattern(synced(texts, 2), 'ripple'), track }));
    expect(view.queryByTestId('idle-caption')).toBeNull();
  });

  test('between the synced song’s lines a back pattern stays, the same renderer, and the clock is not shown', async () => {
    const { Back, life } = counted();
    renderers.ripple = { Component: Back, budget: renderers.bars!.budget };
    const texts = ['夜の底で', '', '走れ！'];
    const view = await render(at(withPattern(synced(texts, 0), 'ripple')));
    expect(life.mounts).toBe(1);

    await view.rerender(at(interludeOf(texts, 1, 'ripple', true)));
    expect(view.queryByTestId('idle-shadow')).toBeNull();
    expect(view.getByTestId('pattern-line-band-rule-ripple')).toBeTruthy();
    // Still dimmed as on the synced stage (no jump at a blank line), nothing to keep clear of.
    expect(view.getByTestId('pattern-line-band-rule-ripple').props.opacity.value).toBeCloseTo(0.6, 9);
    expect(Back.mock.calls.at(-1)![0].clearance).toBeNull();

    await view.rerender(at(withPattern(synced(texts, 2), 'ripple')));
    expect(life).toEqual({ mounts: 1, unmounts: 0 });
  });

  test('between the lines under a foot pattern the clock fills the print area over the song’s pattern', async () => {
    jest.setSystemTime(CLOCK_NOW);
    const texts = ['夜の底で', ''];
    const view = await render(at(interludeOf(texts, 1, 'wave', true)));
    expect(view.getByTestId('idle-shadow')).toBeTruthy();
    expect(view.getByTestId('pattern-line-band-rule-wave')).toBeTruthy();
    expect(view.getByTestId('viz-line-band-rule-wave-line')).toBeTruthy();
    expect(view.queryAllByTestId(/^idle-band-rule-/)).toHaveLength(0);
  });

  test('a quiet room or the outro (not an interlude) gives the stage back to the clock and its `bars`', async () => {
    jest.setSystemTime(CLOCK_NOW);
    const { Back, life } = counted();
    renderers.ripple = { Component: Back, budget: renderers.bars!.budget };
    const texts = ['夜の底で', ''];
    const view = await render(at(withPattern(synced(texts, 0), 'ripple')));
    await view.rerender(at(interludeOf(texts, 1, 'ripple', false)));
    expect(view.getByTestId('idle-shadow')).toBeTruthy();
    expect(view.getByTestId('pattern-idle-band-rule-bars')).toBeTruthy();
    expect(view.getAllByTestId(/^idle-band-rule-/)).toHaveLength(METER_RULE_COUNT);
    // The clock swaps the pattern at once (no crossfade) …
    expect(view.queryAllByTestId(/^leaving-/)).toHaveLength(0);
    // … and lays the song's own under its row (2027-01-02), the second mount.
    expect(view.getByTestId('under-pattern-idle-band-rule-ripple')).toBeTruthy();
    expect(life).toEqual({ mounts: 2, unmounts: 1 });
    // The song's comes straight back with the next line.
    await view.rerender(at(withPattern(synced(texts, 0), 'ripple')));
    expect(view.getByTestId('pattern-line-band-rule-ripple')).toBeTruthy();
    expect(view.queryAllByTestId(/^under-/)).toHaveLength(0);
    expect(view.queryAllByTestId(/^leaving-/)).toHaveLength(0);
    expect(life).toEqual({ mounts: 3, unmounts: 2 });
  });

  describe('a back pattern under the row, on the stages that had none (2027-01-02)', () => {
    const under = (view: { queryAllByTestId: (id: RegExp) => unknown[] }) =>
      (view.queryAllByTestId(/^under-pattern-/) as Node[]).map((n) => n.props.testID as string);
    const opacityOf = (view: { getByTestId: (id: string) => unknown }, id: string) =>
      (view.getByTestId(id) as Node).props.opacity.value as number;

    test('with sound, every stage has something behind the type before the song’s pattern is chosen', async () => {
      const stages: [LyricStageProps['source'], string][] = [
        [{ kind: 'idle', direction: null, track: null }, 'under-pattern-idle-band-rule-ripple'],
        [nameplate(null), 'under-pattern-band-rule-ripple'],
        [sheet(null), 'under-pattern-band-rule-ripple'],
        [withPattern(synced(TEXTS, 0), null), 'under-pattern-line-band-rule-ripple'],
      ];
      for (const [source, id] of stages) {
        const view = await render(at(source));
        expect(under(view)).toEqual([id]);
        expect(opacityOf(view, id)).toBeGreaterThan(0.2);
        await view.unmount();
      }
    });

    test('the sheet lays the song’s back pattern under its row, fainter than any other stage', async () => {
      const view = await render(at(sheet('snow')));
      expect(under(view)).toEqual(['under-pattern-band-rule-snow']);
      expect(opacityOf(view, 'under-pattern-band-rule-snow')).toBeCloseTo(0.35, 9);
      expect(view.getByTestId('pattern-band-rule-bars-bold').props.opacity.value).toBeCloseTo(0.7, 9);
    });

    test('in a silent room it is not seen, and under reduced motion or 控えめ it is not drawn', async () => {
      const idle: LyricStageProps['source'] = { kind: 'idle', direction: null, track: null };
      beatValues.silence.value = 1;
      try {
        const quiet = await render(at(idle));
        expect(opacityOf(quiet, 'under-pattern-idle-band-rule-ripple')).toBe(0);
        await quiet.unmount();
      } finally {
        beatValues.silence.value = 0;
      }
      const still = await render(
        inProvider(<LyricStage beatValues={beatValues} source={idle} beat={beat} nowMonotonicMs={10_000} reducedMotion />),
      );
      expect(under(still)).toEqual([]);
      await still.unmount();
      const subtle = await render(atIntensity(idle, 'subtle'));
      expect(under(subtle)).toEqual([]);
    });

    test('it goes out with `bars` when the song’s pattern comes, unless that is the same one', async () => {
      const view = await render(at(nameplate(null)));
      await view.rerender(at(nameplate('wave')));
      expect(under(view)).toEqual(['under-pattern-band-rule-ripple']);
      await act(async () => {
        jest.advanceTimersByTime(1300);
      });
      expect(under(view)).toEqual([]);
      await view.unmount();

      const same = await render(at(nameplate(null)));
      await same.rerender(at(nameplate('ripple')));
      expect(under(same)).toEqual([]);
      expect(same.getByTestId('pattern-band-rule-ripple')).toBeTruthy();
    });

    test('the stage reports the chosen background it lays there, not the stand-in', async () => {
      const onPatternShown = jest.fn();
      const shown = (source: LyricStageProps['source'], fixedPattern: LyricStageProps['fixedPattern']) =>
        inProvider(
          <LyricStage
            beatValues={beatValues}
            source={source}
            beat={beat}
            fixedPattern={fixedPattern}
            nowMonotonicMs={10_000}
            onPatternShown={onPatternShown}
          />,
        );
      const idle: LyricStageProps['source'] = { kind: 'idle', direction: null, track: null };
      const view = await render(shown(idle, null));
      expect(onPatternShown).toHaveBeenLastCalledWith('bars');
      await view.rerender(shown(idle, 'snow'));
      expect(onPatternShown).toHaveBeenLastCalledWith('snow');
      await view.rerender(shown(idle, 'wave'));
      expect(onPatternShown).toHaveBeenLastCalledWith('bars');
      expect(under(view)).toEqual([]);
    });
  });

  test('the title, the sheet’s body and a chosen line sway, each in its own kind; nothing does under reduced motion (2027-01-02)', async () => {
    const spy = jest.spyOn(glyphSway, 'swayGlyph');
    const kinds = () => [...new Set(spy.mock.calls.map(([kind]) => kind))];
    const plain: SongDirection = {
      ...direction,
      lines: direction.lines.map((line) => ({
        ...line,
        entrance: 'rise' as const,
        hold: 'still' as const,
        exit: 'auto' as const,
        ornament: 'none' as const,
      })),
    };
    const stages: [LyricStageProps['source'], string[]][] = [
      [nameplate('ripple'), ['plate']],
      // The sheet's heading stands still; only the body sways.
      [sheet('ripple'), ['sheet']],
      // The first line that can sway does; 「夜の底で」 is no kime line.
      [withPattern(synced(TEXTS, 0, plain), 'ripple'), ['soft']],
      [{ kind: 'idle', direction: null, track: null }, []],
    ];
    for (const [source, expected] of stages) {
      spy.mockClear();
      const view = await render(at(source));
      expect(kinds()).toEqual(expected);
      await view.unmount();

      spy.mockClear();
      const still = await render(
        inProvider(<LyricStage beatValues={beatValues} source={source} beat={beat} nowMonotonicMs={10_000} reducedMotion />),
      );
      expect(kinds()).toEqual([]);
      await still.unmount();
    }
  });

  test('a new song mounts a new visualizer (its state starts over)', async () => {
    const { Back, life } = counted();
    renderers.ripple = { Component: Back, budget: renderers.bars!.budget };
    const song = (title: string) =>
      ({ ...withPattern(synced(TEXTS, 0), 'ripple'), track: { title, artist: '架空の人' } }) as LyricStageProps['source'];
    const view = await render(at(song('架空の歌')));
    await view.rerender(at(song('架空の歌')));
    expect(life).toEqual({ mounts: 1, unmounts: 0 });
    await view.rerender(at(song('別の架空の歌')));
    expect(life).toEqual({ mounts: 2, unmounts: 1 });
  });

  test('the line’s cut-out (decision 6): a soft-edged hole in one layer, the leaving line’s closing with its exit', async () => {
    const { Back } = counted();
    renderers.ripple = { Component: Back, budget: renderers.bars!.budget };
    const fading: SongDirection = {
      ...direction,
      lines: direction.lines.map((line) => ({ ...line, entrance: 'fade' as const })),
    };
    const view = await render(at(withPattern(synced(TEXTS, 0, fading), 'ripple')));
    expect(view.getByTestId('cutout-line-band-rule').props.layer).toBe(true);
    expect(view.getAllByTestId('cutout-line-band-rule-hole-open')).toHaveLength(1);
    expect(view.queryAllByTestId('cutout-line-band-rule-hole-close')).toHaveLength(0);

    await view.rerender(at(withPattern(synced(TEXTS, 1, fading), 'ripple')));
    expect(view.getAllByTestId('cutout-line-band-rule-hole-open')).toHaveLength(1);
    expect(view.getAllByTestId('cutout-line-band-rule-hole-close')).toHaveLength(1);

    // The nameplate keeps nothing clear: no layer, no hole.
    await view.rerender(at(nameplate('ripple')));
    expect(view.getByTestId('cutout-band-rule').props.layer).toBe(false);
    expect(view.queryAllByTestId(/^cutout-band-rule-hole-/)).toHaveLength(0);
  });

  test('a back pattern is handed the lamp’s centre and the stage’s size (a ring is born there)', async () => {
    const { Back } = counted();
    renderers.ripple = { Component: Back, budget: renderers.bars!.budget };
    await render(at(withPattern(synced(TEXTS, 0), 'ripple')));
    const props = Back.mock.calls.at(-1)![0];
    expect(props.viewport).toMatchObject({ width: 390, height: 844 });
    expect(props.focus.value).toEqual(expect.objectContaining({ x: expect.any(Number), y: expect.any(Number) }));
    expect(props.state.ripple.rings.value).toHaveLength(16);
  });
});

describe('the build 15c line parts on stage (design spec §9.2)', () => {
  // The two lines of TEXTS in a plain setting (mincho regular, no emphasis, no
  // ornament, fade in, still), so only the part under test moves anything.
  const withLine = (over: Partial<SongDirection['lines'][number]>): SongDirection => ({
    ...direction,
    lines: direction.lines.map((line) => ({
      ...line,
      font: 'mincho' as const,
      weight: 'regular' as const,
      emphasis: [],
      ornament: 'none' as const,
      entrance: 'fade' as const,
      hold: 'still' as const,
      ...over,
    })),
  });
  const stageAt = (songDirection: SongDirection, index: number, startedAtMs: number, reducedMotion = false) =>
    inProvider(
      <LyricStage
        beatValues={beatValues}
        source={{
          kind: 'synced',
          lines: toLines(TEXTS),
          direction: songDirection,
          scheduled: { index, startedAtMs, isEmpty: false },
          track: null,
        }}
        beat={beat}
        nowMonotonicMs={startedAtMs}
        reducedMotion={reducedMotion}
      />,
    );
  const flushUI = () =>
    act(async () => {
      jest.advanceTimersByTime(0);
    });
  const inputsOf = (spy: jest.SpyInstance) => spy.mock.calls.map(([input]) => input as motion.MotionInput);

  test('kakejiku: the line is drawn inside the scroll’s clip under an accent rod with two knobs; the rod goes once it is down', async () => {
    const nowSpy = jest.spyOn(performance, 'now').mockReturnValue(10_000);
    const song = withLine({ entrance: 'kakejiku' });
    const view = await render(stageAt(song, 0, 10_000));
    expect(view.getAllByTestId('kakejiku-frame')).toHaveLength(1);
    // The line's glyphs (and nothing else) are inside the clip.
    expect(textsIn(view.getByTestId('kakejiku-clip') as unknown as Node)).toHaveLength(4);
    expect(view.getAllByTestId('kakejiku-rod')).toHaveLength(1);
    expect(view.getAllByTestId(/^kakejiku-rod-knob-/)).toHaveLength(2);
    // The rod: 2px, 6px past each side of the line's block.
    const bounds = stageLayout(TEXTS[0]!, song.lines[0]!).bounds;
    const bar = view.getByTestId('kakejiku-rod-bar') as unknown as Node;
    expect(bar.props.height).toBe(2);
    expect(bar.props.x).toBeCloseTo(bounds.x - 6, 6);
    expect(bar.props.width).toBeCloseTo(bounds.width + 12, 6);

    // 800 ms of roll and 200 ms of fade later (and the timer's slack) the rod
    // is removed; the line stays where it was, in the same tree.
    nowSpy.mockReturnValue(11_200);
    await act(async () => {
      jest.advanceTimersByTime(1200);
    });
    expect(view.queryAllByTestId('kakejiku-rod')).toHaveLength(0);
    expect(view.getAllByTestId('kakejiku-frame')).toHaveLength(1);
    expect(textsIn(view.getByTestId('kakejiku-clip') as unknown as Node)).toHaveLength(4);
  });

  test('bouten appears through the same scroll clip as its marked glyphs', async () => {
    const song = withLine({ entrance: 'kakejiku', orientation: 'vertical', ornament: 'bouten', emphasis: [1] });
    const view = await render(stageAt(song, 0, 100));
    const clip = view.getByTestId('kakejiku-clip') as unknown as Node;
    expect(clip.queryAll(node => node.props.testID === 'bouten-1')).toHaveLength(1);
  });

  test('unroll reveals the horizontal line under a 2px vertical accent rod', async () => {
    jest.spyOn(performance, 'now').mockReturnValue(100);
    const song = withLine({ entrance: 'unroll', orientation: 'horizontal' });
    const view = await render(stageAt(song, 0, 100));
    expect(textsIn(view.getByTestId('unroll-clip') as unknown as Node)).toHaveLength(4);
    const bar = view.getByTestId('unroll-rod-bar');
    expect(bar.props.width).toBe(2);
    expect(bar.props.height).toBeCloseTo(stageLayout(TEXTS[0]!, song.lines[0]!).bounds.height);
  });

  test.each(['horizontal', 'vertical'] as const)('under-lift clips the %s block at its 1px rule', async orientation => {
    jest.spyOn(performance, 'now').mockReturnValue(100);
    const song = withLine({ entrance: 'under-lift', orientation });
    const view = await render(stageAt(song, 0, 100));
    expect(textsIn(view.getByTestId('under-lift-clip') as unknown as Node)).toHaveLength(4);
    const rule = view.getByTestId('under-lift-rule');
    const bounds = stageLayout(TEXTS[0]!, song.lines[0]!).bounds;
    if (orientation === 'horizontal') {
      expect(rule.props.height).toBe(1);
      expect(rule.props.y).toBeCloseTo(bounds.y + bounds.height);
    } else {
      expect(rule.props.width).toBe(1);
      expect(rule.props.x).toBeCloseTo(bounds.x + bounds.width);
    }
  });

  test.each(['vertical', 'horizontal'] as const)('under-grow only draws on fitting lines (%s)', async orientation => {
    const song = withLine({ entrance: 'cut', orientation, hold: 'under-grow' });
    const view = await render(stageAt(song, 0, 100));
    expect(view.queryAllByTestId('under-grow-rule')).toHaveLength(orientation === 'horizontal' ? 1 : 0);
    await view.rerender(stageAt(withLine({ ...song.lines[0], ornament: 'rule' }), 0, 100));
    expect(view.queryByTestId('under-grow-rule')).toBeNull();
  });

  test('under-lift keeps one rule through growth and hands it to under-sink', async () => {
    const now = jest.spyOn(performance, 'now').mockReturnValue(100);
    const song = withLine({ orientation: 'horizontal', entrance: 'under-lift', hold: 'under-grow', exit: 'under-sink' });
    const view = await render(stageAt(song, 0, 100));
    expect(view.getAllByTestId('under-lift-rule')).toHaveLength(1);
    expect(view.queryByTestId('under-grow-rule')).toBeNull();
    now.mockReturnValue(2000);
    await act(async () => { jest.advanceTimersByTime(1900); });
    expect(view.getAllByTestId('under-lift-rule')).toHaveLength(1);
    now.mockReturnValue(4100);
    await view.rerender(stageAt(song, 1, 4100));
    expect(view.getAllByTestId('under-sink-rule')).toHaveLength(1);
    now.mockRestore();
  });

  test('kakejiku under reduced motion: the line stands revealed, with no rod', async () => {
    const view = await render(stageAt(withLine({ entrance: 'kakejiku' }), 0, 100, true));
    expect(view.queryAllByTestId('kakejiku-rod')).toHaveLength(0);
    expect(view.getAllByTestId(/^glyph-/)).toHaveLength(4);
  });

  test('a line with another entrance has no scroll', async () => {
    const view = await render(stageAt(withLine({}), 0, 0));
    expect(view.queryAllByTestId('kakejiku-frame')).toHaveLength(0);
    expect(view.queryAllByTestId('kakejiku-rod')).toHaveLength(0);
    expect(view.getAllByTestId(/^glyph-/)).toHaveLength(4);
  });

  test('track-in and the breathe hold: the glyphs are handed their letter-spacing geometry', async () => {
    const spy = jest.spyOn(motion, 'glyphTransform');
    const view = await render(stageAt(withLine({ entrance: 'track-in', hold: 'breathe' }), 0, 0));
    await flushUI();
    expect(view.getAllByTestId(/^glyph-/)).toHaveLength(4);
    const line = inputsOf(spy).filter((i) => i.entrance === 'track-in' && !i.exiting);
    expect(line.length).toBeGreaterThan(0);
    // Four glyphs about their row's centre: none sits on it, so every one
    // moves with the letter-spacing breath, and some start off home (all of
    // them when the open block needs no shift to stay in the print area).
    expect(line.every((i) => (i.emX ?? 0) !== 0 || (i.emY ?? 0) !== 0)).toBe(true);
    expect(line.some((i) => (i.trackX ?? 0) !== 0 || (i.trackY ?? 0) !== 0)).toBe(true);
  });

  test('a line that uses none of the parts is handed no part geometry', async () => {
    const spy = jest.spyOn(motion, 'glyphTransform');
    await render(stageAt(withLine({}), 0, 0));
    await flushUI();
    const inputs = inputsOf(spy);
    expect(inputs.length).toBeGreaterThan(0);
    for (const i of inputs) {
      expect(i.trackX ?? 0).toBe(0);
      expect(i.trackY ?? 0).toBe(0);
      expect(i.emX ?? 0).toBe(0);
      expect(i.emY ?? 0).toBe(0);
      expect(i.centerDx ?? 0).toBe(0);
    }
  });

  test('proof-delete: a slash over each glyph of the leaving line, gone with it at the end of the exit', async () => {
    const song = withLine({ exit: 'proof-delete' });
    const view = await render(stageAt(song, 0, 0));
    expect(view.queryAllByTestId('proof-marks')).toHaveLength(0);

    const spy = jest.spyOn(motion, 'glyphTransform');
    await view.rerender(stageAt(song, 1, 4000));
    await flushUI();
    expect(view.getAllByTestId(/^exit-glyph-/)).toHaveLength(4);
    expect(view.getAllByTestId('proof-marks')).toHaveLength(1);
    expect(view.getAllByTestId(/^proof-slash-/)).toHaveLength(4);
    expect(view.queryAllByTestId('condense-rule')).toHaveLength(0);
    const exits = inputsOf(spy).filter((i) => i.exiting);
    expect(exits.length).toBeGreaterThan(0);
    for (const i of exits) expect(i.exit).toBe('proof-delete');

    // 480 ms without a beat grid (+80 ms of slack in the stage's timer).
    await act(async () => {
      jest.advanceTimersByTime(600);
    });
    expect(view.queryAllByTestId(/^exit-glyph-/)).toHaveLength(0);
    expect(view.queryAllByTestId('proof-marks')).toHaveLength(0);
    expect(view.queryAllByTestId(/^proof-slash-/)).toHaveLength(0);
  });

  test.each(['horizontal', 'vertical'] as const)('under-sink masks the leaving %s line at its bottom rule', async orientation => {
    const song = withLine({ orientation, exit: 'under-sink' });
    const view = await render(stageAt(song, 0, 0));
    expect(view.queryByTestId('under-sink-rule')).toBeNull();
    await view.rerender(stageAt(song, 1, 4000));
    expect(textsIn(view.getByTestId('under-sink-clip') as unknown as Node)).toHaveLength(4);
    const rule = view.getByTestId('under-sink-rule');
    expect(rule.props.height).toBe(1);
    const bounds = stageLayout(TEXTS[0]!, song.lines[0]!).bounds;
    expect(rule.props.y).toBeCloseTo(bounds.y + bounds.height);
    await act(async () => { jest.advanceTimersByTime(600); });
    expect(view.queryByTestId('under-sink-rule')).toBeNull();
  });

  test('notan freezes its previous line phase at the handover into the exit', async () => {
    const song = withLine({ hold: 'notan', exit: 'under-sink' });
    const view = await render(stageAt(song, 0, 400));
    const spy = jest.spyOn(motion, 'glyphTransform');
    await view.rerender(stageAt(song, 1, 4100));
    await flushUI();
    const exits = inputsOf(spy).filter(input => input.exiting);
    expect(exits.length).toBeGreaterThan(0);
    for (const input of exits) expect(input.notanAtExitMs).toBe(3700);
  });

  test('to-dot draws one set of four ink points only during the exit', async () => {
    const song = withLine({ exit: 'to-dot' });
    const view = await render(stageAt(song, 0, 0));
    expect(view.queryByTestId('exit-dots')).toBeNull();
    await view.rerender(stageAt(song, 1, 4000));
    const points = view.getByTestId('exit-dots').props;
    expect(points.points).toHaveLength(4);
    expect(points.strokeWidth).toBe(2);
    await act(async () => { jest.advanceTimersByTime(600); });
    expect(view.queryByTestId('exit-dots')).toBeNull();
  });

  test('key-last hands the outgoing glyphs their own emphasis', async () => {
    const song = withLine({ exit: 'key-last', emphasis: [0, 2] });
    const view = await render(stageAt(song, 0, 0));
    const spy = jest.spyOn(motion, 'glyphTransform');
    await view.rerender(stageAt(song, 1, 4000));
    await flushUI();
    const exits = inputsOf(spy).filter(i => i.exiting && i.exit === 'key-last');
    expect(new Set(exits.filter(i => i.emphasized).map(i => i.glyphIndex))).toEqual(new Set([0, 2]));
    expect(new Set(exits.filter(i => !i.emphasized).map(i => i.glyphIndex))).toEqual(new Set([1, 3]));
  });

  test('condense: the leaving line is squeezed across onto a 2px rule on its block’s centre line', async () => {
    const song = withLine({ exit: 'condense' });
    const view = await render(stageAt(song, 0, 0));
    expect(view.queryAllByTestId('condense-rule')).toHaveLength(0);

    const spy = jest.spyOn(motion, 'glyphTransform');
    await view.rerender(stageAt(song, 1, 4000));
    await flushUI();
    expect(view.getAllByTestId(/^exit-glyph-/)).toHaveLength(4);
    expect(view.queryAllByTestId('proof-marks')).toHaveLength(0);
    const bounds = stageLayout(TEXTS[0]!, song.lines[0]!).bounds;
    const rule = view.getByTestId('condense-rule') as unknown as Node;
    expect(rule.props.width).toBe(2);
    expect(rule.props.x).toBeCloseTo(bounds.x + bounds.width / 2 - 1, 6);
    const exits = inputsOf(spy).filter((i) => i.exiting);
    expect(exits.length).toBeGreaterThan(0);
    for (const i of exits) expect(i.exit).toBe('condense');
    // A glyph's origin is its left edge, never on the centre line itself.
    expect(exits.some((i) => (i.centerDx ?? 0) !== 0)).toBe(true);

    await act(async () => {
      jest.advanceTimersByTime(600);
    });
    expect(view.queryAllByTestId(/^exit-glyph-/)).toHaveLength(0);
    expect(view.queryAllByTestId('condense-rule')).toHaveLength(0);
  });

  test('a named exit runs for a `cut` line too, and an `auto` exit draws no marks', async () => {
    const cut = withLine({ entrance: 'cut', exit: 'proof-delete' });
    const named = await render(stageAt(cut, 0, 0));
    await named.rerender(stageAt(cut, 1, 4000));
    expect(named.getAllByTestId(/^exit-glyph-/)).toHaveLength(4);
    expect(named.getAllByTestId(/^proof-slash-/)).toHaveLength(4);
    await named.unmount();

    const auto = withLine({ exit: 'auto' });
    const plain = await render(stageAt(auto, 0, 0));
    await plain.rerender(stageAt(auto, 1, 4000));
    expect(plain.getAllByTestId(/^exit-glyph-/)).toHaveLength(4);
    expect(plain.queryAllByTestId('proof-marks')).toHaveLength(0);
    expect(plain.queryAllByTestId('condense-rule')).toHaveLength(0);
  });

  // The second half of the first wave: furin, colophon, seigaiha, beat-breath.
  const textOf = (node: Node) =>
    textsIn(node)
      .map((t) => t.props.text as string)
      .join('');
  const inPrintArea = (x: number, y: number) =>
    x >= STAGE_AREA.left - 1e-6 &&
    x <= STAGE_AREA.right + 1e-6 &&
    y >= STAGE_AREA.top - 1e-6 &&
    y <= STAGE_AREA.bottom + 1e-6;

  test('furin: the line’s layers hang in one swinging block, by a thread from the top of the print area', async () => {
    const song = withLine({ hold: 'furin', orientation: 'vertical' });
    const view = await render(stageAt(song, 0, 0));
    // The stage lays a furin line out with room for its thread.
    const line = song.lines[0]!;
    const bounds = layoutLine(
      TEXTS[0]!,
      line,
      STAGE_VIEWPORT,
      jestMeasure,
      furinArea(lineArea(STAGE_AREA, line, NUMERAL_METRICS, STAGE_VIEWPORT.width * SIZE_RATIO.xl)),
      { micro: true },
    ).bounds;
    const swing = view.getByTestId('furin-swing') as unknown as Node;
    expect(textsIn(swing)).toHaveLength(4);
    expect(swing.props.origin.x).toBeCloseTo(bounds.x + bounds.width / 2, 6);
    expect(swing.props.origin.y).toBeCloseTo(bounds.y, 6);
    const thread = view.getByTestId('furin-thread') as unknown as Node;
    expect(thread.props.strokeWidth).toBe(1);
    expect(thread.props.p1.x).toBeCloseTo(bounds.x + bounds.width / 2, 6);
    expect(thread.props.p1.y).toBeCloseTo(STAGE_AREA.top, 6);
    expect(thread.props.p2.y).toBeCloseTo(bounds.y, 6);
    expect(thread.props.p2.y - thread.props.p1.y).toBeGreaterThanOrEqual(FURIN_THREAD_ROOM - 1e-6);
    // The thread is outside the swinging block: it does not move.
    expect(swing.queryAll((n) => n.props.testID === 'furin-thread')).toHaveLength(0);
  });

  test('furin under reduced motion: the block hangs upright, the thread at ink 0.4', async () => {
    const view = await render(stageAt(withLine({ hold: 'furin', orientation: 'vertical' }), 0, 100, true));
    const swing = view.getByTestId('furin-swing') as unknown as Node;
    expect(swing.props.transform.value).toEqual([{ rotate: 0 }]);
    expect((view.getByTestId('furin-thread') as unknown as Node).props.opacity.value).toBeCloseTo(0.4, 10);
    expect(view.getAllByTestId(/^glyph-/)).toHaveLength(4);
  });

  test('furin: the glyphs are handed no motion of their own, and the leaving line keeps the angle it hung at', async () => {
    const song = withLine({ hold: 'furin', orientation: 'vertical' });
    const view = await render(stageAt(song, 0, 0));
    await flushUI();
    expect(view.queryAllByTestId('furin-thread-leaving')).toHaveLength(0);

    await view.rerender(stageAt(song, 1, 4000));
    await flushUI();
    expect(view.getAllByTestId(/^exit-glyph-/)).toHaveLength(4);
    // The hold began when the 300 ms fade was over; the exit begins at 4000.
    const exitLine = view.getByTestId('exit-line') as unknown as Node;
    const expected = (furinAngleDeg(4000 - 300) * Math.PI) / 180;
    expect(expected).not.toBe(0);
    expect(exitLine.props.transform[0].rotate).toBeCloseTo(expected, 10);
    expect(view.getAllByTestId('furin-thread-leaving')).toHaveLength(1);
    // The next line hangs by a thread of its own.
    expect(view.getAllByTestId('furin-thread')).toHaveLength(1);

    await act(async () => {
      jest.advanceTimersByTime(600);
    });
    expect(view.queryAllByTestId(/^exit-glyph-/)).toHaveLength(0);
    expect(view.queryAllByTestId('furin-thread-leaving')).toHaveLength(0);
  });

  test('a line on another hold neither swings nor hangs, and leaves upright', async () => {
    const song = withLine({});
    const view = await render(stageAt(song, 0, 0));
    expect(view.queryAllByTestId('furin-swing')).toHaveLength(0);
    expect(view.queryAllByTestId('furin-thread')).toHaveLength(0);
    await view.rerender(stageAt(song, 1, 4000));
    expect((view.getByTestId('exit-line') as unknown as Node).props.transform).toBeUndefined();
    expect(view.queryAllByTestId('furin-thread-leaving')).toHaveLength(0);
  });

  test('colophon: the line’s number, glyph count and setting, in the corner opposite the line', async () => {
    const song = withLine({ ornament: 'colophon', placement: 'top-left', orientation: 'horizontal' });
    const view = await render(stageAt(song, 0, 100, true));
    const mark = view.getByTestId('ornament-colophon') as unknown as Node;
    expect(mark.props.opacity).toBe(0.5);
    expect(textOf(mark)).toBe('No.014字横組・明朝');
    const xs = 390 * SIZE_RATIO.xs;
    const texts = textsIn(mark);
    for (const t of texts) {
      expect(inPrintArea(t.props.x, t.props.y - xs * 0.88)).toBe(true);
      expect(inPrintArea(t.props.x + xs, t.props.y + xs * 0.12)).toBe(true);
      // Printed: every glyph stands (reduced motion types nothing on).
      expect(t.props.opacity.value).toBe(1);
      expect(t.props.color.value).toBe(song.palette.ink);
    }
    // Bottom right: flush with the right edge, clear of the foot visualizer's band.
    expect(Math.max(...texts.map((t) => t.props.x + xs))).toBeCloseTo(STAGE_AREA.right, 6);
    expect(Math.max(...texts.map((t) => t.props.y + xs * 0.12))).toBeCloseTo(
      STAGE_AREA.bottom - METER_MAX_HEIGHT - 8,
      6,
    );
    await view.unmount();

    // The second displayed line is No. 02, three glyphs.
    const second = await render(stageAt(song, 1, 100, true));
    expect(textOf(second.getByTestId('ornament-colophon') as unknown as Node)).toBe('No.023字横組・明朝');
  });

  test('colophon: typed on from the line’s start, one glyph every 40 ms', async () => {
    jest.spyOn(performance, 'now').mockReturnValue(10_000);
    const song = withLine({ ornament: 'colophon', placement: 'top-left', orientation: 'horizontal' });
    const view = await render(stageAt(song, 0, 10_000));
    const opacities = textsIn(view.getByTestId('ornament-colophon') as unknown as Node).map(
      (t) => t.props.opacity.value as number,
    );
    expect(opacities).toHaveLength(12);
    // At the start only the first glyph is there.
    expect(opacities[0]).toBe(1);
    expect(opacities.slice(1).every((o) => o === 0)).toBe(true);
  });

  test('seigaiha: thin scales in the far corner, in the ink (the accent on an accent line)', async () => {
    const song = withLine({ ornament: 'seigaiha', placement: 'top-left', accent: false });
    const view = await render(stageAt(song, 0, 100, true));
    const mark = view.getByTestId('ornament-seigaiha') as unknown as Node;
    expect(mark.props.opacity).toBe(0.25);
    const ranks = view.getAllByTestId(/^ornament-seigaiha-rank-/) as unknown as Node[];
    expect(ranks).toHaveLength(5);
    for (const rank of ranks) {
      expect(rank.props.mode).toBe('lines');
      expect(rank.props.style).toBe('stroke');
      expect(rank.props.strokeWidth).toBe(1);
      expect(rank.props.color.value).toBe(song.palette.ink);
      expect(rank.props.opacity.value).toBe(1);
      const points = rank.props.points as { x: number; y: number }[];
      expect(points.length).toBeGreaterThan(0);
      for (const p of points) expect(inPrintArea(p.x, p.y)).toBe(true);
      // Bottom right, above the foot visualizer's band.
      for (const p of points) expect(p.y).toBeLessThanOrEqual(STAGE_AREA.bottom - METER_MAX_HEIGHT - 8 + 1e-6);
    }
    await view.unmount();

    const accented = await render(
      stageAt(withLine({ ornament: 'seigaiha', placement: 'top-left', accent: true }), 0, 100, true),
    );
    expect((accented.getByTestId('ornament-seigaiha') as unknown as Node).props.opacity).toBe(0.3);
    const rank = accented.getByTestId('ornament-seigaiha-rank-0') as unknown as Node;
    expect(rank.props.color.value).toBe(song.palette.accent);
  });

  test('a line with another ornament has neither a colophon nor a seigaiha', async () => {
    const view = await render(stageAt(withLine({ ornament: 'rule' }), 0, 0));
    expect(view.queryAllByTestId('ornament-colophon')).toHaveLength(0);
    expect(view.queryAllByTestId('ornament-seigaiha')).toHaveLength(0);
  });

  test('beat-breath: the lines and their marks are under the camera, about the line’s centre; the visualizer is not', async () => {
    const song = withLine({ camera: 'beat-breath' });
    const view = await render(stageAt(song, 0, 0));
    await flushUI();
    const camera = view.getByTestId('beat-breath-camera') as unknown as Node;
    // Host groups only (a glyph's component carries the same testID as its Group).
    const groupsIn = (node: Node, pattern: RegExp) =>
      node.queryAll((n) => n.type === 'skGroup' && pattern.test(String(n.props.testID ?? '')));
    expect(groupsIn(camera, /^glyph-\d/)).toHaveLength(4);
    const bounds = stageLayout(TEXTS[0]!, song.lines[0]!).bounds;
    expect(camera.props.origin.x).toBeCloseTo(bounds.x + bounds.width / 2, 6);
    expect(camera.props.origin.y).toBeCloseTo(bounds.y + bounds.height / 2, 6);
    expect(camera.queryAll((n) => /^line-band-rule/.test(String(n.props.testID ?? '')))).toHaveLength(0);
    // No onset yet: there is no pulse to ride, so the layer is at its own size.
    expect(camera.props.transform.value).toEqual([{ scale: 1 }]);

    // The leaving line stays under the same camera.
    await view.rerender(stageAt(song, 1, 4000));
    const after = view.getByTestId('beat-breath-camera') as unknown as Node;
    expect(groupsIn(after, /^exit-glyph-/)).toHaveLength(4);
  });

  test('beat-breath: at rest for a line without the camera and under reduced motion', async () => {
    const plain = await render(stageAt(withLine({}), 0, 0));
    await flushUI();
    expect((plain.getByTestId('beat-breath-camera') as unknown as Node).props.transform.value).toEqual([
      { scale: 1 },
    ]);
    await plain.unmount();
    const reduced = await render(stageAt(withLine({ camera: 'beat-breath' }), 0, 100, true));
    expect((reduced.getByTestId('beat-breath-camera') as unknown as Node).props.transform.value).toEqual([
      { scale: 1 },
    ]);
  });
});
