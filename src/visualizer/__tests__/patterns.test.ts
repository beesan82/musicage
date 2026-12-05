import {
  clearOfLine,
  crossfadeIn,
  DEFAULT_PATTERN,
  interludeShowsClock,
  isVisualizerKey,
  lineClearance,
  NAMEPLATE_STAND_IN,
  PATTERN_CROSSFADE_MS,
  planStageVisualizer,
  stagePatternKey,
  VISUALIZER_KEYS,
  VISUALIZER_PLACE,
} from '../patterns';
import type { VisualizerKey, VisualizerStage } from '../patterns';
import { isDrawable, PATTERN_RENDERERS, rendererFor } from '../registry';

const STAGES: VisualizerStage[] = ['clock', 'nameplate', 'sheet', 'synced', 'interlude'];
const all = () => true;

describe('the patterns of the first set (design spec §9.1)', () => {
  test('eight keys, `bars` first; foot and back as the spec’s table', () => {
    // Rewritten for build 15b step 2: `tatewaku` stands where `curtain` stood (design spec §9.1).
    expect(VISUALIZER_KEYS).toEqual(['bars', 'bars-bold', 'wave', 'ripple', 'stipple', 'tatewaku', 'ring', 'landscape']);
    expect(DEFAULT_PATTERN).toBe('bars');
    const foot = VISUALIZER_KEYS.filter((k) => VISUALIZER_PLACE[k] === 'foot');
    expect(foot).toEqual(['bars', 'bars-bold', 'wave']);
    expect(VISUALIZER_PLACE.tatewaku).toBe('back');
  });

  test('isVisualizerKey accepts the keys only', () => {
    for (const key of VISUALIZER_KEYS) expect(isVisualizerKey(key)).toBe(true);
    for (const value of ['', 'mandala', 'BARS', null, undefined, 3, {}]) expect(isVisualizerKey(value)).toBe(false);
    // `curtain` was shelved (build 15b step 2): no key any more, so a stored one is dropped.
    expect(isVisualizerKey('curtain')).toBe(false);
  });
});

describe('which pattern each stage shows (decided 2026-11-16)', () => {
  test('the clock: always `bars`', () => {
    for (const song of [null, ...VISUALIZER_KEYS]) expect(stagePatternKey('clock', song)).toBe('bars');
  });

  test('the nameplate and the synced stage: the song’s pattern, `bars` until it is chosen', () => {
    for (const stage of ['nameplate', 'synced'] as const) {
      expect(stagePatternKey(stage, null)).toBe('bars');
      for (const key of VISUALIZER_KEYS) expect(stagePatternKey(stage, key)).toBe(key);
    }
  });

  test('the lyric sheet: always `bars-bold`, never a back pattern', () => {
    for (const song of [null, ...VISUALIZER_KEYS]) {
      expect(stagePatternKey('sheet', song)).toBe('bars-bold');
      expect(planStageVisualizer('sheet', song, all).place).toBe('foot');
    }
  });

  test('on the synced stage a back pattern is at 0.6 × its opacity and keeps clear of the line', () => {
    for (const key of VISUALIZER_KEYS) {
      const plan = planStageVisualizer('synced', key, all);
      if (VISUALIZER_PLACE[key] === 'back') {
        expect(plan).toMatchObject({ key, place: 'back', opacityScale: 0.6, clearsLine: true });
      } else {
        // A foot pattern stays where it is, at its own opacity.
        expect(plan).toMatchObject({ key, place: 'foot', opacityScale: 1, clearsLine: false });
      }
    }
  });

  test('elsewhere every pattern keeps its own opacity and draws everywhere it may', () => {
    for (const stage of ['clock', 'nameplate', 'sheet'] as const) {
      for (const key of VISUALIZER_KEYS) {
        const plan = planStageVisualizer(stage, key, all);
        expect(plan.opacityScale).toBe(1);
        expect(plan.clearsLine).toBe(false);
      }
    }
  });

  test('a pattern without a renderer is drawn as `bars` (the request is kept)', () => {
    const only = (keys: VisualizerKey[]) => (k: VisualizerKey) => keys.includes(k);
    const plan = planStageVisualizer('nameplate', 'landscape', only(['bars']));
    expect(plan).toMatchObject({ requested: 'landscape', key: 'bars', place: 'foot', opacityScale: 1, clearsLine: false });
    for (const stage of STAGES) {
      for (const key of VISUALIZER_KEYS) {
        expect(planStageVisualizer(stage, key, only(['bars'])).key).toBe('bars');
      }
    }
  });
});

describe('the registry (15a: `bars`, `bars-bold`; 15b: `wave`, `ripple`, `landscape`, then `ring`, `tatewaku`)', () => {
  // Rewritten for build 15b step 2: `ring` and `tatewaku` have renderers now,
  // so only `stipple` is left to fall back. (The first step's test listed
  // `stipple`, `curtain` and `ring` as not drawn.)
  test('every pattern but `stipple` has a renderer; `stipple` falls back to bars’s', () => {
    for (const key of ['bars', 'bars-bold', 'wave', 'ripple', 'tatewaku', 'ring', 'landscape'] as const) {
      expect(isDrawable(key)).toBe(true);
      expect(rendererFor(key)).toBe(PATTERN_RENDERERS[key]);
    }
    expect(isDrawable('stipple')).toBe(false);
    expect(rendererFor('stipple')).toBe(PATTERN_RENDERERS.bars);
    expect(Object.keys(PATTERN_RENDERERS).sort()).toEqual(VISUALIZER_KEYS.filter((k) => k !== 'stipple').sort());
  });

  test('with the real registry, what each stage draws today', () => {
    const drawn = (stage: VisualizerStage, song: VisualizerKey | null) => planStageVisualizer(stage, song, isDrawable).key;
    expect(drawn('clock', 'bars-bold')).toBe('bars');
    expect(drawn('clock', 'landscape')).toBe('bars');
    expect(drawn('nameplate', 'bars-bold')).toBe('bars-bold');
    expect(drawn('nameplate', 'ripple')).toBe('ripple');
    // Rewritten for build 15b step 2: `tatewaku` and `ring` are drawn as themselves on every stage that shows the song's pattern.
    expect(drawn('nameplate', 'tatewaku')).toBe('tatewaku');
    expect(drawn('nameplate', 'ring')).toBe('ring');
    expect(drawn('sheet', 'ripple')).toBe('bars-bold');
    expect(drawn('sheet', 'ring')).toBe('bars-bold');
    expect(drawn('synced', 'landscape')).toBe('landscape');
    expect(drawn('synced', 'wave')).toBe('wave');
    expect(drawn('synced', 'ring')).toBe('ring');
    expect(drawn('synced', 'tatewaku')).toBe('tatewaku');
    expect(drawn('synced', 'stipple')).toBe('bars');
    expect(drawn('synced', null)).toBe('bars');
    expect(drawn('interlude', 'ripple')).toBe('ripple');
    expect(drawn('interlude', 'tatewaku')).toBe('tatewaku');
  });
});

describe('the nameplate’s stronger stage (design spec §9.6, 2026-12-05)', () => {
  const only = (keys: VisualizerKey[]) => (k: VisualizerKey) => keys.includes(k);

  test('the nameplate draws at the `plate` presence, every other stage at `standard`', () => {
    for (const stage of STAGES) {
      for (const song of [null, ...VISUALIZER_KEYS]) {
        expect(planStageVisualizer(stage, song, all).presence).toBe(stage === 'nameplate' ? 'plate' : 'standard');
        expect(planStageVisualizer(stage, song, isDrawable).presence).toBe(stage === 'nameplate' ? 'plate' : 'standard');
      }
    }
  });

  // Rewritten for build 15b step 2: `ring` and `tatewaku` (in `curtain`'s
  // place) are drawn themselves, so their stand-ins went; `stipple`'s stays.
  test('the stand-in left: stipple → bars-bold; never for a key itself, never `bars`', () => {
    expect(NAMEPLATE_STAND_IN).toEqual({ stipple: 'bars-bold' });
    for (const [key, standIn] of Object.entries(NAMEPLATE_STAND_IN)) {
      expect(isVisualizerKey(key)).toBe(true);
      expect(isVisualizerKey(standIn)).toBe(true);
      expect(standIn).not.toBe(key);
      expect(standIn).not.toBe(DEFAULT_PATTERN);
      // A stand-in is not itself stood in for (no chains).
      expect(NAMEPLATE_STAND_IN[standIn as VisualizerKey]).toBeUndefined();
    }
  });

  test('on the nameplate a pattern without a renderer is drawn as its stand-in; the request is kept', () => {
    const today = only(['bars', 'bars-bold', 'wave', 'ripple', 'tatewaku', 'ring', 'landscape']);
    expect(planStageVisualizer('nameplate', 'stipple', today)).toMatchObject({
      requested: 'stipple',
      key: 'bars-bold',
      place: 'foot',
    });
    // A stand-in on the nameplate is not dimmed and nothing is cut away, like any pattern there.
    expect(planStageVisualizer('nameplate', 'stipple', today)).toMatchObject({ opacityScale: 1, clearsLine: false });
  });

  test('a pattern with its own renderer is drawn as itself (the stand-in steps aside when the renderer arrives)', () => {
    for (const key of VISUALIZER_KEYS) expect(planStageVisualizer('nameplate', key, all).key).toBe(key);
    expect(planStageVisualizer('nameplate', 'stipple', only(['bars', 'bars-bold', 'stipple'])).key).toBe('stipple');
    // `ring` and `tatewaku` have no stand-in any more: without a renderer they would be `bars`.
    expect(planStageVisualizer('nameplate', 'ring', only(['bars', 'ripple'])).key).toBe('bars');
    expect(planStageVisualizer('nameplate', 'tatewaku', only(['bars', 'wave'])).key).toBe('bars');
  });

  test('a stand-in that has no renderer either falls back to `bars`', () => {
    expect(planStageVisualizer('nameplate', 'stipple', only(['bars'])).key).toBe('bars');
    expect(planStageVisualizer('nameplate', 'stipple', only(['bars', 'ripple'])).key).toBe('bars');
  });

  test('the other stages keep the plain fallback: no stand-in off the nameplate', () => {
    const today = only(['bars', 'bars-bold', 'wave', 'ripple', 'tatewaku', 'ring', 'landscape']);
    for (const stage of ['synced', 'interlude'] as const) {
      expect(planStageVisualizer(stage, 'stipple', today).key).toBe('bars');
    }
    expect(interludeShowsClock('stipple', today)).toBe(true);
  });

  // Rewritten for build 15b step 2: seven are drawn now (it was five).
  test('with today’s registry, every pattern the selection table can give shows on the nameplate as one of the seven drawn; only `bars` itself as `bars`', () => {
    const drawn = VISUALIZER_KEYS.map((key) => planStageVisualizer('nameplate', key, isDrawable).key);
    for (const key of drawn) expect(isDrawable(key)).toBe(true);
    // Only a song whose own pattern is `bars` shows `bars`.
    expect(drawn.filter((key) => key === 'bars')).toHaveLength(1);
    expect(new Set(drawn)).toEqual(new Set(['bars', 'bars-bold', 'wave', 'ripple', 'tatewaku', 'ring', 'landscape']));
  });
});

describe('the synced song between its lines (§9.4 decision 5, 2026-12-03)', () => {
  test('the song’s pattern stays; `bars` until it is chosen', () => {
    expect(stagePatternKey('interlude', null)).toBe('bars');
    for (const key of VISUALIZER_KEYS) expect(stagePatternKey('interlude', key)).toBe(key);
  });

  test('a back pattern keeps the synced stage’s dimming and cut-out; a foot pattern its own', () => {
    for (const key of VISUALIZER_KEYS) {
      const plan = planStageVisualizer('interlude', key, all);
      if (VISUALIZER_PLACE[key] === 'back') {
        expect(plan).toMatchObject({ key, place: 'back', opacityScale: 0.6, clearsLine: true });
      } else {
        expect(plan).toMatchObject({ key, place: 'foot', opacityScale: 1, clearsLine: false });
      }
    }
  });

  test('the clock fills the empty print area under a foot pattern only', () => {
    expect(interludeShowsClock(null, all)).toBe(true);
    expect(interludeShowsClock('bars', all)).toBe(true);
    expect(interludeShowsClock('bars-bold', all)).toBe(true);
    expect(interludeShowsClock('wave', all)).toBe(true);
    for (const key of ['ripple', 'stipple', 'tatewaku', 'ring', 'landscape'] as const) {
      expect(interludeShowsClock(key, all)).toBe(false);
    }
    // A back pattern not drawn yet is drawn as `bars`, a foot pattern: the clock shows.
    expect(interludeShowsClock('stipple', (k) => k === 'bars')).toBe(true);
    // With the real registry `ring` and `tatewaku` keep the print area between the lines.
    expect(interludeShowsClock('ring', isDrawable)).toBe(false);
    expect(interludeShowsClock('tatewaku', isDrawable)).toBe(false);
    expect(interludeShowsClock('stipple', isDrawable)).toBe(true);
  });
});

describe('the line’s clearance', () => {
  test('the line’s bounds grown by 16 px on every side', () => {
    expect(lineClearance({ x: 100, y: 200, width: 50, height: 80 })).toEqual({ x: 84, y: 184, width: 82, height: 112 });
  });

  test('nothing is drawn inside it, everything outside', () => {
    const c = lineClearance({ x: 100, y: 200, width: 50, height: 80 });
    expect(clearOfLine(c, 120, 240)).toBe(false);
    expect(clearOfLine(c, 90, 190)).toBe(false); // within the 16 px margin
    expect(clearOfLine(c, 83, 240)).toBe(true);
    expect(clearOfLine(c, 120, 297)).toBe(true);
    expect(clearOfLine(null, 120, 240)).toBe(true);
  });
});

describe('crossfadeIn', () => {
  test('0 → 1 linearly over PATTERN_CROSSFADE_MS (1.2 s), clamped, a broken time as 0', () => {
    expect(PATTERN_CROSSFADE_MS).toBe(1200);
    expect(crossfadeIn(0)).toBe(0);
    expect(crossfadeIn(-50)).toBe(0);
    expect(crossfadeIn(600)).toBeCloseTo(0.5);
    expect(crossfadeIn(1200)).toBe(1);
    expect(crossfadeIn(5000)).toBe(1);
    expect(crossfadeIn(Number.NaN)).toBe(0);
  });
});
