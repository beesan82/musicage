import { act, render } from '@testing-library/react-native';
import type { ReactElement } from 'react';
import { isSharedValue, makeMutable } from 'react-native-reanimated';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import type { BeatState } from '../../beat/types';
import { DEFAULT_PALETTE } from '../../direction/types';
import type { LineDirection, SongDirection } from '../../direction/types';
import type { LyricLine } from '../../recognition/types';
import { VISUALIZER_KEYS } from '../../visualizer/patterns';
import type { VisualizerKey } from '../../visualizer/patterns';
import { FOG_DENSITY_MIN } from '../../visualizer/patterns/fog';
import { LANTERN_REST_LIGHT, lanternLook } from '../../visualizer/patterns/lantern';
import { LyricStage } from '../LyricStage';
import type { LyricStageProps } from '../LyricStage';
import type { BeatSharedValues } from '../useBeatSharedValues';

// Build 21 crash (2026-12-06): an exception inside a worklet on the UI
// runtime aborted the app 16 minutes into a listening session. This file
// plays whole songs through the stage with every build 15c line part, every
// pattern and the plates, over awkward lines (empty, spaces only, one glyph,
// very long, emphasis indices past the end, fewer directions than lines), and
// after every step checks what Skia's native side would do with each value
// the worklets hand it.
//
// Under Jest the worklets run as plain functions on the test thread, so this
// catches a worklet that throws in JS (a property of undefined, an index out
// of range) and a value Skia's converter rejects on the device (it throws on
// undefined, a non-object point, a transform key it does not know; NaN it
// takes). It cannot see what only the UI runtime does to a worklet (a
// parameter default naming a captured constant, a call to a non-worklet):
// src/__tests__/workletSafety.test.ts looks at those. The crash itself was
// one of them (bandMeter.ts meterPeaksFrame).

const METRICS = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 47, left: 0, right: 0, bottom: 34 },
};

const inProvider = (element: ReactElement) => (
  <SafeAreaProvider initialMetrics={METRICS}>{element}</SafeAreaProvider>
);

const beat: BeatState = {
  bpm: 120,
  confidence: 0.9,
  phase: 0,
  pulse: 0,
  bar: 2,
  barConfidence: 0,
  nextBeatAtMs: null,
  energy: 0.5,
  silence: false,
};

// ---------------------------------------------------------------------------
// The lines and their directions (fictional text only)
// ---------------------------------------------------------------------------

const LONG = '遠くの坂道で揺れていた小さな灯りを数えながら夜明けの色を待ち続けた頃の歌を思う';

const base: LineDirection = {
  font: 'mincho',
  weight: 'regular',
  size: 'm',
  orientation: 'vertical',
  entrance: 'fade',
  hold: 'still',
  emphasis: [],
  accent: false,
  ornament: 'none',
};

/** Every build 15c part at least once, on the lines most likely to break it. */
const LINES: { text: string; direction: LineDirection }[] = [
  // An empty line first: the intro, an interlude on the synced stage.
  { text: '', direction: base },
  // One glyph: the scroll, the wind chime, the colophon, the camera, an emphasis past the end.
  {
    text: '灯',
    direction: {
      ...base,
      entrance: 'kakejiku',
      hold: 'furin',
      ornament: 'colophon',
      camera: 'beat-breath',
      accent: true,
      emphasis: [0, 3],
      exit: 'proof-delete',
    },
  },
  // Very long, horizontal: the tracking entrance past its fit gate, the breath, the seigaiha, the fold.
  {
    text: LONG,
    direction: {
      ...base,
      orientation: 'horizontal',
      size: 's',
      entrance: 'track-in',
      hold: 'breathe',
      ornament: 'seigaiha',
      camera: 'beat-breath',
      exit: 'condense',
    },
  },
  // Spaces only: an empty line too.
  { text: '   ', direction: { ...base, entrance: 'kakejiku', exit: 'condense' } },
  // xl in a corner: no context lines, a corner ornament with little room.
  {
    text: '風よ',
    direction: {
      ...base,
      size: 'xl',
      placement: 'top-left',
      entrance: 'track-out',
      hold: 'furin',
      ornament: 'seigaiha',
      accent: true,
      emphasis: [1],
      exit: 'condense',
    },
  },
  // Punctuation and a bold face; the colophon in the other corner.
  {
    text: 'あいうえお、かきくけこ！',
    direction: {
      ...base,
      weight: 'bold',
      font: 'gothic-heavy',
      placement: 'bottom-right',
      entrance: 'kakejiku',
      hold: 'breathe',
      ornament: 'colophon',
      camera: 'beat-breath',
      accent: true,
      emphasis: [0, 1, 2, 3, 40],
      exit: 'proof-delete',
    },
  },
  // One glyph horizontal, folded; then a line with no direction at all (below).
  { text: 'ラ', direction: { ...base, orientation: 'horizontal', entrance: 'track-in', exit: 'condense' } },
  { text: 'また明日', direction: base },
  // A last empty line.
  { text: '', direction: base },
];

const TEXTS = LINES.map((l) => l.text);
const toLines = (texts: string[]): LyricLine[] => texts.map((text, i) => ({ startMs: i * 1500, text }));

/** The song's direction, one entry short: the stage falls back for the last lines. */
const songDirection = (palette = DEFAULT_PALETTE): SongDirection => ({
  palette,
  texture: 'grain',
  tempoFeel: 'drive',
  idleGlyphs: '0123456789',
  lines: LINES.slice(0, LINES.length - 2).map((l) => l.direction),
});

// ---------------------------------------------------------------------------
// What Skia's native converter accepts (cpp/api/recorder/Convertor.h)
// ---------------------------------------------------------------------------

const TRANSFORM_KEYS = new Set([
  'translateX',
  'translateY',
  'translateZ',
  'scale',
  'scaleX',
  'scaleY',
  'skewX',
  'skewY',
  'rotate',
  'rotateZ',
  'rotateX',
  'rotateY',
  'perspective',
]);
const isNum = (v: unknown) => typeof v === 'number';
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
const isPoint = (v: unknown) => isObj(v) && isNum(v.x) && isNum(v.y);
const isColor = (v: unknown) => typeof v === 'string' || isNum(v);

/** Why Skia's native side would throw on this animated value, or null. */
function rejected(prop: string, value: unknown): string | null {
  switch (prop) {
    case 'transform': {
      if (!Array.isArray(value)) return 'not an array';
      for (const step of value) {
        if (!isObj(step)) return 'a step that is not an object';
        const keys = Object.keys(step);
        if (keys.length === 0) return 'an empty step';
        const key = keys[0]!;
        if (!TRANSFORM_KEYS.has(key)) return `unknown key ${key}`;
        if (!isNum(step[key])) return `${key} is ${String(step[key])}`;
      }
      return null;
    }
    case 'color':
      return isColor(value) ? null : `colour ${String(value)}`;
    case 'colors':
      return Array.isArray(value) && value.every(isColor) ? null : 'colours not all colours';
    case 'p1':
    case 'p2':
    case 'c':
    case 'origin':
    case 'start':
    case 'end':
      return isPoint(value) ? null : 'not a point';
    case 'points':
      return Array.isArray(value) && value.every(isPoint) ? null : 'a point that is not a point';
    case 'rect':
      return isObj(value) && isNum(value.x) && isNum(value.y) && isNum(value.width) && isNum(value.height)
        ? null
        : 'not a rect';
    case 'uniforms': {
      if (!isObj(value)) return 'not an object';
      for (const [k, v] of Object.entries(value)) {
        if (!(isNum(v) || (Array.isArray(v) && v.every(isNum)))) return `uniform ${k} is ${String(v)}`;
      }
      return null;
    }
    case 'text':
      return typeof value === 'string' ? null : 'not a string';
    default:
      return isNum(value) ? null : `${String(value)} where a number goes`;
  }
}

type HostNode = { type: unknown; props: Record<string, unknown> };
type View = Awaited<ReturnType<typeof render>>;

/** Every animated value on a drawn element that Skia's native side would reject. */
function skiaRejections(view: View): string[] {
  const out: string[] = [];
  const container = view.container as unknown as { queryAll: (p: (n: HostNode) => boolean) => HostNode[] };
  for (const node of container.queryAll((n) => typeof n.type === 'string')) {
    for (const [prop, value] of Object.entries(node.props)) {
      if (!isSharedValue(value)) continue;
      const why = rejected(prop, (value as { value: unknown }).value);
      if (why !== null) out.push(`${String(node.type)}[${String(node.props.testID ?? '?')}].${prop}: ${why}`);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// The harness (as LyricStage.test.tsx's lyric sheet tests: Reanimated's jest
// frame loop on fake timers, performance.now() following the fake clock)
// ---------------------------------------------------------------------------

const START = 10_000;
type FrameRegistry = { activeFrameCallbacks: Set<number>; nextCallId: number; previousFrameTimestamp: number | null };
let nowSpy: jest.SpyInstance;

beforeAll(async () => {
  // Reanimated's jest frame registry is prepared on a real setTimeout(0).
  await new Promise((resolve) => setTimeout(resolve, 0));
});
beforeEach(() => {
  jest.useFakeTimers();
  const registry = (globalThis as unknown as { _frameCallbackRegistry?: FrameRegistry })._frameCallbackRegistry;
  if (registry === undefined) throw new Error("Reanimated's jest frame registry was not prepared");
  registry.activeFrameCallbacks.clear();
  registry.nextCallId += 1;
  registry.previousFrameTimestamp = null;
  const t0 = Date.now();
  nowSpy = jest.spyOn(performance, 'now').mockImplementation(() => START + (Date.now() - t0));
});
afterEach(() => {
  nowSpy.mockRestore();
  jest.useRealTimers();
  jest.restoreAllMocks();
});

const sv = (value: number) => makeMutable(value);
const gridValues = (): BeatSharedValues => ({
  pulse: sv(0),
  phase: sv(0),
  bar: sv(2),
  confidence: sv(0.9),
  energy: sv(0.6),
  lastOnsetAtMs: sv(0),
  nextBeatAtMs: sv(START + 300),
  periodMs: sv(500),
  low: sv(0.5),
  mid: sv(0.4),
  high: sv(0.3),
  surge: sv(0.8),
  silence: sv(0),
  write: () => {},
});

const flushUI = () =>
  act(async () => {
    jest.advanceTimersByTime(0);
  });

/** Lets `ms` pass, a second per act; a beat lands at the start of each act. */
async function pass(ms: number, values: BeatSharedValues) {
  let left = ms;
  while (left > 0) {
    const step = Math.min(left, 1000);
    values.lastOnsetAtMs.value = performance.now();
    values.pulse.value = values.pulse.value > 0 ? 0 : 1;
    await act(async () => {
      jest.advanceTimersByTime(step);
    });
    left -= step;
  }
  await flushUI();
}

/** The stage at `source`, re-rendered as MusicageApp does (nowMonotonicMs is now). */
const stage = (values: BeatSharedValues, source: LyricStageProps['source'], reducedMotion = false) =>
  inProvider(
    <LyricStage beatValues={values} source={source} beat={beat} nowMonotonicMs={performance.now()}
      reducedMotion={reducedMotion} />,
  );

const LINE_MS = 700;

/** The testIDs of the pattern groups StageVisualizer drew (`pattern-<prefix>-<key>`). */
function drawnPatterns(view: View, into: Set<string>) {
  const container = view.container as unknown as { queryAll: (p: (n: HostNode) => boolean) => HostNode[] };
  for (const node of container.queryAll((n) => typeof n.props.testID === 'string')) {
    const id = node.props.testID as string;
    if (id.startsWith('pattern-')) into.add(id);
  }
}

/** Whether `pattern` itself was drawn (not `bars` or a stand-in in its place). */
const drewItself = (seen: Set<string>, pattern: VisualizerKey) => [...seen].some((id) => id.endsWith(`-${pattern}`));

/**
 * Plays the song under `pattern` from its intro through every line to idle,
 * checking after each step. `seen` collects the pattern groups drawn.
 */
async function playSong(pattern: VisualizerKey, values: BeatSharedValues, seen: Set<string> = new Set()) {
  const track = { title: `架空の曲 ${pattern}`, artist: '架空の楽団' };
  const lines = toLines(TEXTS);
  const direction = songDirection();
  const problems: string[] = [];
  const check = (view: View, at: string) => {
    for (const p of skiaRejections(view)) problems.push(`${at}: ${p}`);
    drawnPatterns(view, seen);
  };

  const intro: LyricStageProps['source'] = {
    kind: 'synced',
    lines,
    direction,
    scheduled: { index: -1, startedAtMs: performance.now(), isEmpty: true },
    track,
    dropAtMs: performance.now(),
    pattern,
    interlude: true,
  };
  const view = await render(stage(values, intro));
  await flushUI();
  check(view, 'intro');
  await pass(LINE_MS, values);
  check(view, 'intro +700ms');

  for (let index = 0; index < LINES.length; index += 1) {
    const now = performance.now();
    const isEmpty = TEXTS[index]!.trim() === '';
    await view.rerender(
      stage(values, {
        kind: 'synced',
        lines,
        direction,
        // Every other line confirmed ahead of a beat head.
        scheduled: { index, startedAtMs: now, isEmpty, ...(index % 2 === 1 ? { landsAtMs: now + 120 } : {}) },
        track,
        dropAtMs: intro.dropAtMs,
        pattern,
        interlude: isEmpty,
      }),
    );
    await flushUI();
    check(view, `line ${index}`);
    // Mid-entrance, then past the exit of the line before.
    await pass(LINE_MS, values);
    check(view, `line ${index} +${LINE_MS}ms`);
  }

  // The song is lost: the last line leaves, the clock rises.
  await view.rerender(stage(values, { kind: 'idle', direction, track }));
  await flushUI();
  check(view, 'idle');
  await pass(1500, values);
  check(view, 'idle +1500ms');
  await view.unmount();
  return problems;
}

describe('a whole song through the stage, every line part, under each pattern', () => {
  test.each(VISUALIZER_KEYS.map((k) => [k]))(
    'under %s nothing throws and Skia gets only values it takes',
    async (pattern) => {
      const values = gridValues();
      const seen = new Set<string>();
      expect(await playSong(pattern, values, seen)).toEqual([]);
      // Every pattern is drawn by its own renderer on the synced stage (since
      // 2026-12-09 `stipple` too, no longer `bars` in its place).
      expect({ pattern, drewItself: drewItself(seen, pattern) }).toEqual({ pattern, drewItself: true });
    },
    120_000,
  );

  test(
    'with a beat engine that has lost its grid, a broken surge and a silent spell midway',
    async () => {
      const values = gridValues();
      values.periodMs.value = 0;
      values.nextBeatAtMs.value = 0;
      values.confidence.value = 0.2;
      values.surge.value = Number.NaN;
      const problems = await playSong('ripple', values);
      values.silence.value = 1;
      values.periodMs.value = Number.POSITIVE_INFINITY; // 60 000 / bpm with bpm 0
      expect([...problems, ...(await playSong('landscape', values))]).toEqual([]);
    },
    120_000,
  );
});

describe('the plates under every pattern', () => {
  test.each(VISUALIZER_KEYS.map((k) => [k]))(
    'the lyric sheet and the nameplate under %s',
    async (pattern) => {
      const values = gridValues();
      const direction = songDirection();
      const track = { title: `架空の題 ${pattern}`, artist: '架空の楽団' };
      const problems: string[] = [];
      // The lyric sheet: blank lines, a very long line, spaces. Its meter is
      // always `bars-bold` (the row whose peaks crashed build 21 on the device).
      const view = await render(
        stage(values, {
          kind: 'plain',
          track,
          direction,
          text: ['', LONG, '   ', '灯', '', LONG + LONG].join('\n'),
          dropAtMs: performance.now(),
          pattern,
        }),
      );
      await flushUI();
      await pass(1000, values);
      for (const p of skiaRejections(view)) problems.push(`sheet: ${p}`);
      // The nameplate of the same song (a re-resolution), then of an instrumental.
      const seen = new Set<string>();
      for (const reason of ['plain', 'instrumental', 'lyrics_unavailable'] as const) {
        await view.rerender(stage(values, { kind: 'unsynced', track, direction, reason, pattern }));
        await flushUI();
        await pass(800, values);
        for (const p of skiaRejections(view)) problems.push(`nameplate (${reason}): ${p}`);
        drawnPatterns(view, seen);
      }
      expect(problems).toEqual([]);
      // The nameplate draws the song's pattern itself, not a stand-in (`stipple` since 2026-12-09).
      expect({ pattern, drewItself: drewItself(seen, pattern) }).toEqual({ pattern, drewItself: true });
    },
    120_000,
  );
});

test('the lantern keeps a weak, steady halo on the nameplate with reduced motion', async () => {
  const values = gridValues();
  const view = await render(stage(values, {
    kind: 'unsynced',
    track: { title: '架空の灯', artist: '架空の楽団' },
    direction: songDirection(),
    reason: 'instrumental',
    pattern: 'lantern',
  }, true));
  const radius = () => {
    const container = view.container as unknown as { queryAll: (p: (n: HostNode) => boolean) => HostNode[] };
    const gradients = container.queryAll((n) => n.type === 'skRadialGradient');
    expect(gradients).toHaveLength(1);
    const r = gradients[0]!.props.r;
    return isSharedValue(r) ? r.value : r;
  };
  const { minRadius, maxRadius } = lanternLook('plate');
  const stillRadius = minRadius + (maxRadius - minRadius) * LANTERN_REST_LIGHT;

  await flushUI();
  expect(radius()).toBeCloseTo(stillRadius);
  values.energy.value = 1;
  await pass(2000, values);
  expect(radius()).toBeCloseTo(stillRadius);
  expect(skiaRejections(view)).toEqual([]);
});

test.each([false, true])('the nameplate draws twelve squeeze rules with reduced motion %s', async (reducedMotion) => {
  const values = gridValues();
  values.nextBeatAtMs.value = START + 500;
  const view = await render(stage(values, {
    kind: 'unsynced',
    track: { title: '架空の罫', artist: '架空の楽団' },
    direction: songDirection(),
    reason: 'instrumental',
    pattern: 'squeeze',
  }, reducedMotion));
  const rules = () => {
    const container = view.container as unknown as { queryAll: (p: (n: HostNode) => boolean) => HostNode[] };
    const nodes = container.queryAll((n) => n.type === 'skRect' && /-squeeze-rule-\d+$/.test(String(n.props.testID)));
    expect(nodes).toHaveLength(12);
    return nodes.map(({ props: { y, width, height, opacity } }) => ({
      y: Number(isSharedValue(y) ? y.value : y), width, height, opacity,
    }));
  };

  await flushUI();
  const first = rules();
  await pass(250, values);
  const midway = rules();
  expect(midway.map(({ width, height, opacity }) => [width, height, opacity]))
    .toEqual(first.map(({ width }) => [width, 2, 0.55]));
  if (reducedMotion) {
    expect(midway).toEqual(first);
    const gap = first[1]!.y - first[0]!.y;
    for (let i = 1; i < first.length; i++) expect(first[i]!.y - first[i - 1]!.y).toBeCloseTo(gap);
  } else {
    expect(midway.map(({ y }) => y)).not.toEqual(first.map(({ y }) => y));
  }
  await view.unmount();
});

test.each([false, true])('the nameplate draws two moire fields with reduced motion %s', async (reducedMotion) => {
  const values = gridValues();
  const view = await render(stage(values, {
    kind: 'unsynced',
    track: { title: '架空の縞', artist: '架空の楽団' },
    direction: songDirection(),
    reason: 'instrumental',
    pattern: 'moire',
  }, reducedMotion));
  const rings = () => {
    const container = view.container as unknown as { queryAll: (p: (n: HostNode) => boolean) => HostNode[] };
    const nodes = container.queryAll((n) => n.type === 'skCircle' && /-moire-ring-\d+-\d+$/.test(String(n.props.testID)));
    expect(nodes).toHaveLength(20);
    return nodes.map(({ props: { cx, cy, r, strokeWidth, opacity } }) => ({
      x: Number(isSharedValue(cx) ? cx.value : cx), cy, r, strokeWidth, opacity,
    }));
  };

  await flushUI();
  const first = rings();
  await pass(500, values);
  const later = rings();
  expect(later.map(({ cy, r, strokeWidth, opacity }) => [cy, r, strokeWidth, opacity]))
    .toEqual(first.map(({ cy, r }) => [cy, r, 1.25, 0.17]));
  expect(later.slice(0, 10)).toEqual(first.slice(0, 10));
  if (reducedMotion) {
    expect(later).toEqual(first);
  } else {
    expect(later[10]!.x).not.toBe(first[10]!.x);
    expect(Math.abs(later[10]!.x - first[10]!.x)).toBeLessThanOrEqual(1.8);
  }
  await view.unmount();
});

test.each([false, true])('the nameplate draws thirteen strings and plucks one, reduced motion %s', async (reducedMotion) => {
  const values = gridValues();
  const view = await render(stage(values, {
    kind: 'unsynced',
    track: { title: '架空の弦', artist: '架空の楽団' },
    direction: songDirection(),
    reason: 'instrumental',
    pattern: 'strings',
  }, reducedMotion));
  const read = (v: unknown) => (isSharedValue(v) ? v.value : v);
  const nodes = (pattern: RegExp) => {
    const container = view.container as unknown as { queryAll: (p: (n: HostNode) => boolean) => HostNode[] };
    return container.queryAll((n) => typeof n.type === 'string' && pattern.test(String(n.props.testID)));
  };
  const strings = () => {
    const found = nodes(/-strings-string-\d+$/);
    expect(found).toHaveLength(13);
    return found.map(({ props: { points, opacity } }) => ({ points: read(points), opacity: Number(read(opacity)) }));
  };

  await flushUI();
  const first = strings();
  // Into the pluck of the beat at the start of the act.
  await pass(150, values);
  const plucked = strings();
  if (reducedMotion) {
    expect(plucked).toEqual(first);
    expect(nodes(/-strings-(amber|node)$/)).toHaveLength(0);
  } else {
    expect(plucked).not.toEqual(first);
    // One string's ink has given way to amber, with the node on it.
    expect(plucked.filter(({ opacity }) => opacity === 0)).toHaveLength(1);
    expect(Number(read(nodes(/-strings-amber$/)[0]!.props.opacity))).toBeGreaterThan(0.2);
    expect(Number(read(nodes(/-strings-node$/)[0]!.props.opacity))).toBeCloseTo(0.6);
  }
  expect(skiaRejections(view)).toEqual([]);
  await view.unmount();
});

test.each([false, true])('the nameplate draws sixteen flakes that never twinkle, reduced motion %s', async (reducedMotion) => {
  const values = gridValues();
  const view = await render(stage(values, {
    kind: 'unsynced',
    track: { title: '架空の雪', artist: '架空の楽団' },
    direction: songDirection(),
    reason: 'instrumental',
    pattern: 'snow',
  }, reducedMotion));
  const flakes = () => {
    const container = view.container as unknown as { queryAll: (p: (n: HostNode) => boolean) => HostNode[] };
    const found = container.queryAll((n) => n.type === 'skCircle' && /-snow-flake-\d+$/.test(String(n.props.testID)));
    expect(found).toHaveLength(16);
    return found.map(({ props: { c, r, opacity } }) => {
      // Fixed numbers: neither the size nor the light follows anything.
      expect([typeof r, typeof opacity]).toEqual(['number', 'number']);
      return { at: isSharedValue(c) ? c.value : c, r, opacity };
    });
  };

  await flushUI();
  const first = flakes();
  await pass(1000, values);
  const later = flakes();
  expect(later.map(({ r, opacity }) => [r, opacity])).toEqual(first.map(({ r, opacity }) => [r, opacity]));
  if (reducedMotion) expect(later).toEqual(first);
  else later.forEach(({ at }, i) => expect(at).not.toEqual(first[i]!.at));
  expect(skiaRejections(view)).toEqual([]);
  await view.unmount();
});

test.each([false, true])('the nameplate draws a fixed moon behind four drifting bands of fog, reduced motion %s', async (reducedMotion) => {
  const values = gridValues();
  values.energy.value = 0;
  const view = await render(stage(values, {
    kind: 'unsynced',
    track: { title: '架空の夜霧', artist: '架空の楽団' },
    direction: songDirection(),
    reason: 'instrumental',
    pattern: 'fog',
  }, reducedMotion));
  const read = (v: unknown) => (isSharedValue(v) ? v.value : v);
  const nodes = (pattern: RegExp, count: number) => {
    const container = view.container as unknown as { queryAll: (p: (n: HostNode) => boolean) => HostNode[] };
    const found = container.queryAll((n) => typeof n.type === 'string' && pattern.test(String(n.props.testID)));
    expect(found).toHaveLength(count);
    return found;
  };
  const moon = () => {
    const { cx, cy, r, opacity } = nodes(/-fog-moon$/, 1)[0]!.props;
    return [cx, cy, r, opacity];
  };
  const banks = () => nodes(/-fog-band-\d-bank-\d$/, 8).map((n) => read(n.props.transform));
  const densities = () => nodes(/-fog-band-\d$/, 4).map((n) => Number(read(n.props.opacity)));

  await flushUI();
  const light = moon();
  // Fixed numbers: nothing moves the moon or its light.
  expect(light.map((v) => typeof v)).toEqual(['number', 'number', 'number', 'number']);
  const places = banks();
  const quiet = densities();
  values.energy.value = 1;
  await pass(1000, values);
  expect(moon()).toEqual(light);
  if (reducedMotion) {
    expect(banks()).toEqual(places);
    expect(densities()).toEqual(quiet);
  } else {
    banks().forEach((place, i) => expect(place).not.toEqual(places[i]));
    // Thicker for the loud song, never past the bands' full opacity.
    densities().forEach((density, i) => {
      expect(density).toBeGreaterThan(quiet[i]!);
      expect(density).toBeLessThanOrEqual(quiet[i]! / FOG_DENSITY_MIN + 1e-9);
    });
  }
  expect(skiaRejections(view)).toEqual([]);
  await view.unmount();
});

test.each([false, true])('the nameplate draws a path of glints that shimmer by their length only, reduced motion %s', async (reducedMotion) => {
  const values = gridValues();
  const view = await render(stage(values, {
    kind: 'unsynced',
    track: { title: '架空の月', artist: '架空の楽団' },
    direction: songDirection(),
    reason: 'instrumental',
    pattern: 'moonpath',
  }, reducedMotion));
  const rows = () => {
    const container = view.container as unknown as { queryAll: (p: (n: HostNode) => boolean) => HostNode[] };
    const found = container.queryAll((n) => typeof n.type === 'string' && /-moonpath-row-\d+$/.test(String(n.props.testID)));
    expect(found).toHaveLength(24);
    return found.map(({ props: { points, strokeWidth, opacity } }) => {
      // Fixed numbers: neither the thickness nor the light follows anything.
      expect([typeof strokeWidth, typeof opacity]).toEqual(['number', 'number']);
      return { points: (isSharedValue(points) ? points.value : points) as unknown[], strokeWidth, opacity };
    });
  };
  const count = (from: ReturnType<typeof rows>) => from.reduce((sum, { points }) => sum + points.length, 0);

  await flushUI();
  const first = rows();
  await pass(1000, values);
  const later = rows();
  expect(later.map(({ strokeWidth, opacity }) => [strokeWidth, opacity]))
    .toEqual(first.map(({ strokeWidth, opacity }) => [strokeWidth, opacity]));
  if (reducedMotion) {
    expect(later).toEqual(first);
  } else {
    later.forEach(({ points }, i) => expect(points).not.toEqual(first[i]!.points));
    // The beat's glints have come up at the edges.
    expect(count(later)).toBeGreaterThan(count(first));
  }
  expect(skiaRejections(view)).toEqual([]);
  await view.unmount();
});

test.each([false, true])('the nameplate draws suminagashi with reduced motion %s', async (reducedMotion) => {
  const values = gridValues();
  const view = await render(stage(values, {
    kind: 'unsynced',
    track: { title: '架空の水面', artist: '架空の楽団' },
    direction: songDirection(),
    reason: 'instrumental',
    pattern: 'suminagashi',
  }, reducedMotion));
  const nodes = (pattern: RegExp) => {
    const container = view.container as unknown as { queryAll: (p: (n: HostNode) => boolean) => HostNode[] };
    return container.queryAll((node) => pattern.test(String(node.props.testID)));
  };
  const transforms = () => {
    const fields = nodes(/-suminagashi-field-\d+$/);
    expect(fields).toHaveLength(3);
    return fields.map(({ props: { transform } }) => isSharedValue(transform) ? transform.value : transform);
  };
  const strands = () => {
    const paths = nodes(/-suminagashi-field-\d+-strand-\d+$/);
    expect(paths).toHaveLength(12);
    return paths.map(({ props: { path, strokeWidth, opacity, style } }) => {
      expect(typeof path).toBe('string');
      expect([strokeWidth, opacity, style]).toEqual([1.2, 0.27, 'stroke']);
      return path;
    });
  };

  await flushUI();
  const first = transforms();
  const paths = strands();
  await pass(500, values);
  const later = transforms();
  expect(strands()).toEqual(paths);
  if (reducedMotion) expect(later).toEqual(first);
  else expect(later).not.toEqual(first);

  values.silence.value = 1;
  await pass(500, values);
  expect(transforms()).toEqual(later);
  expect(skiaRejections(view)).toEqual([]);
  await view.unmount();
});

test.each([false, true])('the nameplate projects the title shadow with reduced motion %s', async (reducedMotion) => {
  const values = gridValues();
  values.energy.value = 0;
  const view = await render(stage(values, {
    kind: 'unsynced',
    track: { title: '架空の残照', artist: '架空の楽団' },
    direction: songDirection(),
    reason: 'instrumental',
    pattern: 'shadow',
  }, reducedMotion));
  const container = view.container as unknown as { queryAll: (p: (n: HostNode) => boolean) => HostNode[] };
  const props = (part: string) => {
    const matches = container.queryAll((n) => String(n.props.testID).endsWith(`-shadow-${part}`));
    expect(matches).toHaveLength(1);
    return matches[0]!.props;
  };
  const light = () => {
    const { opacity } = props('horizon');
    const value = isSharedValue(opacity) ? opacity.value : opacity;
    if (typeof value !== 'number') throw new TypeError('Expected a numeric horizon opacity');
    return value;
  };

  await flushUI();
  const path = props('projection').path;
  expect(path).toMatch(/^M .+ Z$/);
  expect(props('projection').opacity).toBe(0.55);
  const rest = light();
  expect(rest).toBeCloseTo(0.46 * LANTERN_REST_LIGHT);

  values.energy.value = 1;
  await pass(800, values);
  expect(props('projection').path).toBe(path);
  if (reducedMotion) expect(light()).toBe(rest);
  else {
    expect(light()).toBeGreaterThan(rest);
    expect(light()).toBeLessThan(0.46);
  }
  expect(skiaRejections(view)).toEqual([]);
});

test.each([
  ['landscape', 'shadow'],
  ['shadow', 'landscape'],
] as const)('the nameplate switches from %s to %s without overlapping horizons', async (before, after) => {
  const values = gridValues();
  const source = {
    kind: 'unsynced',
    track: { title: '架空の地平', artist: '架空の楽団' },
    direction: songDirection(),
    reason: 'instrumental',
  } as const;
  const view = await render(stage(values, { ...source, pattern: before }));
  const horizons = () => {
    const container = view.container as unknown as { queryAll: (p: (n: HostNode) => boolean) => HostNode[] };
    return container.queryAll((n) => /-(shadow|landscape)-horizon$/.test(String(n.props.testID)));
  };
  expect(horizons()).toHaveLength(1);
  await view.rerender(stage(values, { ...source, pattern: after }));
  await pass(600, values);
  expect(horizons().map((n) => n.props.testID)).toEqual([expect.stringMatching(new RegExp(`-${after}-horizon$`))]);
});
