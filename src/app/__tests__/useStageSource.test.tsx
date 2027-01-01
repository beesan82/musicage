import { act, renderHook, waitFor } from '@testing-library/react-native';

import { earLevelFromDb } from '../../audio/earLevel';
import { createEarEmitter } from '../../audio/earStream';
import type { EarEmitter } from '../../audio/earStream';
import type { EarFeatures, ListeningStatus } from '../../audio/types';
import { FIXTURE_DIRECTION, FIXTURE_LRC, FIXTURE_TRACK } from '../../dev/fixture/fixtureSong';
import type { FixturePlayback } from '../../dev/fixture/useFixturePlayback';
import { isStrongLine } from '../../direction/ruleBasedDirector';
import { parseLrc } from '../../recognition/lrc';
import type { LyricResult, TimestampedLyricResult, Track } from '../../recognition/types';
import type { Intensity } from '../../settings/intensity';
import type { StageSource } from '../../typesetting/LyricStage';
import { createPatternDeck } from '../../visualizer/patternDeck';
import type { DeckState, RandomSource } from '../../visualizer/patternDeck';
import { patternCandidates, PATTERN_TABLE, quantize, WILDCARD_CANDIDATES } from '../../visualizer/selectPattern';
import type { VisualizerKey } from '../../visualizer/patterns';
import { QUIET_BEAT, useStageSource } from '../useStageSource';
import type { StageInputs } from '../useStageSource';

const track: Track = {
  trackId: 'shazam-1',
  title: '架空の歌',
  artist: '架空の人',
  album: null,
  artworkUrl: null,
};

const result: TimestampedLyricResult = {
  kind: 'timestamped',
  track,
  lines: [
    { startMs: 0, text: '夜の底で' },
    { startMs: 4_000, text: '走れ！' },
  ],
  anchor: { offsetMs: 1_000, anchoredAtMonotonicMs: 10_000 },
};

const noop = () => {};

const playbackOff: FixturePlayback = {
  enabled: true,
  active: false,
  paused: false,
  anchor: null,
  direction: FIXTURE_DIRECTION,
  toggle: noop,
  playPause: noop,
  seek: noop,
  reloadDirection: noop,
  cyclePalette: noop,
  forcedPart: null,
  cycleForcedPart: noop,
};

const frame = (timestampMs: number, level: number): EarFeatures => ({
  timestampMs,
  rms: level,
  low: level,
  mid: level,
  high: level,
});

interface Props {
  status: ListeningStatus;
  playback: FixturePlayback;
  result: LyricResult | null;
}

describe('useStageSource', () => {
  // Jest's fake timers break Reanimated's mocked frame-callback registry, so
  // the scheduler interval runs on real timers and only performance.now() moves.
  let clockMs = 10_000;
  let emitter: EarEmitter;
  let renders = 0;
  /** The source of every render, in order (what the stage would have drawn). */
  let sources: StageSource[] = [];

  beforeEach(() => {
    clockMs = 10_000;
    renders = 0;
    sources = [];
    emitter = createEarEmitter();
    jest.spyOn(performance, 'now').mockImplementation(() => clockMs);
  });
  afterEach(() => jest.restoreAllMocks());

  const setup = (initial: Partial<Props> = {}) =>
    renderHook(
      (props: Props): StageInputs => {
        renders += 1;
        const inputs = useStageSource({ earStream: emitter, ...props });
        sources.push(inputs.source);
        return inputs;
      },
      {
        initialProps: { status: 'listening', playback: playbackOff, result, ...initial } as Props,
      },
    );

  const syncedOf = (inputs: StageInputs) => {
    const { source } = inputs;
    if (source.kind !== 'synced') throw new Error(`expected a synced source, got ${source.kind}`);
    return source;
  };

  test('a timestamped result becomes a synced source positioned on the anchor', async () => {
    clockMs = 10_500; // position 1_500 ms → line 0
    const hook = await setup();
    const source = syncedOf(hook.result.current);

    expect(source.kind).toBe('synced');
    expect(source.scheduled.index).toBe(0);
    expect(source.lines).toBe(result.lines);
    expect(source.direction.lines).toHaveLength(2);
    expect(source.track).toEqual({ title: track.title, artist: track.artist });
    expect(hook.result.current.pastOutro).toBe(false);

    clockMs = 13_100; // position 4_100 ms → line 1
    await waitFor(() => expect(syncedOf(hook.result.current).scheduled.index).toBe(1));
    expect(syncedOf(hook.result.current).scheduled.startedAtMs).toBe(13_100);
    expect(hook.result.current.nowMonotonicMs).toBe(13_100);
  });

  test('a new anchor for the same lines rewinds the scheduled line at once', async () => {
    clockMs = 14_000; // position 5_000 ms → line 1
    const hook = await setup();
    expect(syncedOf(hook.result.current).scheduled.index).toBe(1);

    clockMs = 14_020;
    const rewound: LyricResult = {
      ...result,
      anchor: { offsetMs: 0, anchoredAtMonotonicMs: clockMs },
    };
    await hook.rerender({ status: 'listening', playback: playbackOff, result: rewound });

    const scheduled = syncedOf(hook.result.current).scheduled;
    expect(scheduled.index).toBe(0);
    expect(scheduled.startedAtMs).toBe(clockMs);
    expect(hook.result.current.nowMonotonicMs).toBe(clockMs);
  });

  test('the timing dial moves the recognized song at once, both ways, and keeps its lines and drop', async () => {
    clockMs = 11_000; // position 2_000 ms → line 0
    const propsAt = (lyricOffsetMs: number) => ({
      status: 'listening' as const,
      playback: playbackOff,
      result,
      lyricOffsetMs,
    });
    const hook = await renderHook(
      (props: Props & { lyricOffsetMs: number }) => useStageSource({ earStream: emitter, ...props }),
      { initialProps: propsAt(0) },
    );
    const before = syncedOf(hook.result.current);
    expect(before.scheduled.index).toBe(0);

    await hook.rerender(propsAt(2_500)); // position 4_500 ms → line 1
    const early = syncedOf(hook.result.current);
    expect(early.scheduled.index).toBe(1);
    expect(early.lines).toBe(before.lines);
    expect(early.direction).toBe(before.direction);
    expect(early.dropAtMs).toBe(before.dropAtMs);

    await hook.rerender(propsAt(-500)); // position 1_500 ms → line 0
    expect(syncedOf(hook.result.current).scheduled.index).toBe(0);
    await hook.rerender(propsAt(-2_500)); // before the first line
    expect(syncedOf(hook.result.current).scheduled.index).toBe(-1);
  });

  test('the timing dial leaves the fixture where it is', async () => {
    const hook = await renderHook(
      (props: Props & { lyricOffsetMs: number }) => useStageSource({ earStream: emitter, ...props }),
      {
        initialProps: {
          status: 'listening' as const,
          // The fixture's first line starts at 0:02.
          playback: { ...playbackOff, active: true, anchor: { offsetMs: 1_000, anchoredAtMonotonicMs: clockMs } },
          result,
          lyricOffsetMs: 3_000,
        } as Props & { lyricOffsetMs: number },
      },
    );
    expect(syncedOf(hook.result.current).scheduled.index).toBe(-1);
  });

  test('a new intensity waits for the next line: the line on stage and the drop are left alone', async () => {
    clockMs = 14_000; // position 5_000 ms → line 1, 「走れ！」, a kime line
    const propsAt = (intensity: Intensity, offsetMs: number, at: number) => ({
      status: 'listening' as const,
      playback: playbackOff,
      result: { ...result, anchor: { offsetMs, anchoredAtMonotonicMs: at } },
      intensity,
    });
    const hook = await renderHook(
      (props: Props & { intensity: Intensity }) => useStageSource({ earStream: emitter, ...props }),
      { initialProps: propsAt('normal', 5_000, 14_000) },
    );
    const before = syncedOf(hook.result.current);
    expect(before.scheduled.index).toBe(1);
    expect(isStrongLine(before.direction.lines[1]!)).toBe(true);

    await hook.rerender(propsAt('subtle', 5_000, 14_000));
    const during = syncedOf(hook.result.current);
    expect(during.direction).toBe(before.direction);
    expect(during.scheduled).toBe(before.scheduled);
    expect(during.dropAtMs).toBe(before.dropAtMs);

    // Back to line 0: the line has changed, so the new intensity is on.
    clockMs = 14_020;
    await hook.rerender(propsAt('subtle', 0, 14_020));
    const after = syncedOf(hook.result.current);
    expect(after.scheduled.index).toBe(0);
    expect(isStrongLine(after.direction.lines[1]!)).toBe(false);
    expect(after.dropAtMs).toBe(before.dropAtMs);
  });

  describe('a different song replacing a synced one', () => {
    // The new song's clock sits on its first line while the old one was on
    // its second: the two indices differ, so a render that pairs the new
    // lines with the old index is visible as index 1 on the new lines.
    const other: TimestampedLyricResult = {
      kind: 'timestamped',
      track: { ...track, trackId: 'shazam-2', title: '別の歌' },
      lines: [
        { startMs: 0, text: '別の夜' },
        { startMs: 8_000, text: '別の朝' },
      ],
      anchor: { offsetMs: 0, anchoredAtMonotonicMs: 14_000 },
    };

    test('never shows the previous song’s line index on the new lines, not even for one render', async () => {
      clockMs = 14_000; // position 5_000 ms → line 1 of the first song
      const hook = await setup();
      expect(syncedOf(hook.result.current).scheduled.index).toBe(1);

      await hook.rerender({ status: 'listening', playback: playbackOff, result: other });

      const onNewLines = sources.filter((s) => s.kind === 'synced' && s.lines === other.lines);
      expect(onNewLines.length).toBeGreaterThan(0);
      for (const s of onNewLines) {
        if (s.kind !== 'synced') throw new Error('unreachable');
        expect(s.scheduled.index).toBe(0);
      }
      const final = syncedOf(hook.result.current);
      expect(final.lines).toBe(other.lines);
      expect(final.scheduled.index).toBe(0);
      expect(final.scheduled.startedAtMs).toBe(14_000);
      expect(final.track).toEqual({ title: '別の歌', artist: track.artist });
    });

    test('the fixture starting over a synced song never pairs the fixture lines with the song’s index', async () => {
      clockMs = 14_000; // line 1 of the recognized song
      const hook = await setup();
      expect(syncedOf(hook.result.current).scheduled.index).toBe(1);

      const playing: FixturePlayback = {
        ...playbackOff,
        active: true,
        anchor: { offsetMs: 2_500, anchoredAtMonotonicMs: clockMs }, // fixture line 0
      };
      await hook.rerender({ status: 'listening', playback: playing, result });

      const fixtureLines = parseLrc(FIXTURE_LRC);
      const onFixture = sources.filter((s) => s.kind === 'synced' && s.track === FIXTURE_TRACK);
      expect(onFixture.length).toBeGreaterThan(0);
      for (const s of onFixture) {
        if (s.kind !== 'synced') throw new Error('unreachable');
        expect(s.lines).toEqual(fixtureLines);
        expect(s.scheduled.index).toBe(0);
      }
    });
  });

  test('past the outro the source is an idle line and pastOutro is true', async () => {
    clockMs = 10_000 + 4_000 + 15_000 + 100; // position past the last line + OUTRO_MS
    const hook = await setup();

    const scheduled = syncedOf(hook.result.current).scheduled;
    expect(scheduled.index).toBe(-1);
    expect(scheduled.isEmpty).toBe(true);
    expect(hook.result.current.pastOutro).toBe(true);

    // A re-recognition that lands back inside the song clears it.
    await hook.rerender({
      status: 'listening',
      playback: playbackOff,
      result: { ...result, anchor: { offsetMs: 500, anchoredAtMonotonicMs: clockMs } },
    });
    expect(syncedOf(hook.result.current).scheduled.index).toBe(0);
    expect(hook.result.current.pastOutro).toBe(false);
  });

  describe('what the song follower is told (design spec §10.1)', () => {
    test('afterLyrics turns true 8 s after the last line starts, before the outro, without touching the line on stage', async () => {
      clockMs = 20_000; // position 11_000 ms: on the last line (4_000), inside its tail
      const hook = await setup();
      const line = syncedOf(hook.result.current).scheduled;
      expect(line.index).toBe(1);
      expect(hook.result.current.afterLyrics).toBe(false);

      clockMs = 21_100; // position 12_100 ms: past the last line + LAST_LINE_TAIL_MS
      await waitFor(() => expect(hook.result.current.afterLyrics).toBe(true));
      expect(hook.result.current.pastOutro).toBe(false);
      // The stage is not told: same line, same schedule.
      expect(syncedOf(hook.result.current).scheduled).toBe(line);

      // A re-recognition that lands back inside the song clears it.
      await hook.rerender({
        status: 'listening',
        playback: playbackOff,
        result: { ...result, anchor: { offsetMs: 500, anchoredAtMonotonicMs: clockMs } },
      });
      expect(hook.result.current.afterLyrics).toBe(false);
    });

    test('afterLyrics stays false without a synced song', async () => {
      const hook = await setup({ result: { kind: 'instrumental', track } });
      clockMs = 400_000;
      await act(async () => new Promise((resolve) => setTimeout(resolve, 120)));
      expect(hook.result.current.afterLyrics).toBe(false);
      expect(hook.result.current.shiftCount).toBe(0);
    });

    test('shiftCount counts the sustained changes of the sound for the recognized song, and starts over with a new one', async () => {
      const sound = (lowDb: number, midDb: number, highDb: number) => (timestampMs: number): EarFeatures => ({
        timestampMs,
        rms: earLevelFromDb(-50),
        low: earLevelFromDb(lowDb),
        mid: earLevelFromDb(midDb),
        high: earLevelFromDb(highDb),
      });
      const emitFor = async (make: (t: number) => EarFeatures, fromMs: number, toMs: number) => {
        for (let t = fromMs; t < toMs; t += 1_000) {
          await act(async () => {
            for (let s = t; s < t + 1_000; s += 20) emitter.emit(make(s));
          });
        }
      };
      clockMs = 10_500;
      const hook = await setup();

      // 30 s of one sound: nothing to report.
      await emitFor(sound(-50, -55, -65), 0, 30_000);
      expect(hook.result.current.shiftCount).toBe(0);

      // The low band moves 12 dB against the mid band, and stays there.
      await emitFor(sound(-40, -57, -67), 30_000, 50_000);
      expect(hook.result.current.shiftCount).toBe(1);

      const other: LyricResult = { kind: 'instrumental', track: { ...track, trackId: 'shazam-2' } };
      await hook.rerender({ status: 'listening', playback: playbackOff, result: other });
      expect(hook.result.current.shiftCount).toBe(0);
    });
  });

  describe('when the room goes quiet (the needle is lifted)', () => {
    // One long line so the song clock alone never changes the scheduled line.
    const longSong: TimestampedLyricResult = {
      ...result,
      lines: [
        { startMs: 0, text: '夜の底で' },
        { startMs: 600_000, text: '走れ！' },
      ],
      anchor: { offsetMs: 1_000, anchoredAtMonotonicMs: 10_000 },
    };

    /** Frames every 50 ms on the mocked clock, from `fromMs` for `forMs`. */
    const emitFor = async (fromMs: number, forMs: number, level: number) => {
      for (let t = fromMs; t <= fromMs + forMs; t += 50) {
        clockMs = 10_000 + t;
        await act(async () => emitter.emit(frame(clockMs, level)));
      }
    };
    const pause = () => act(async () => new Promise((resolve) => setTimeout(resolve, 120)));

    test('4.1 s of silence turns the synced line into the idle line', async () => {
      const hook = await setup({ result: longSong });
      expect(syncedOf(hook.result.current).scheduled.index).toBe(0);

      await emitFor(0, 4_100, 0);
      await waitFor(() => expect(syncedOf(hook.result.current).scheduled.index).toBe(-1));
      expect(syncedOf(hook.result.current).scheduled.isEmpty).toBe(true);
      expect(hook.result.current.pastOutro).toBe(false);
    });

    test('3.5 s of silence keeps the line', async () => {
      const hook = await setup({ result: longSong });

      await emitFor(0, 3_500, 0);
      await pause();
      expect(syncedOf(hook.result.current).scheduled.index).toBe(0);
    });

    test('a noise in the middle restarts the silence timer', async () => {
      const hook = await setup({ result: longSong });

      // 3 s of silence, 200 ms of sound, then 3.5 s of silence: 6.5 s of
      // near-silence in total, but never SILENCE_REARM_MS of it in a row.
      await emitFor(0, 3_000, 0);
      await emitFor(3_050, 200, 0.3);
      await emitFor(3_300, 3_500, 0);
      await pause();
      expect(syncedOf(hook.result.current).scheduled.index).toBe(0);

      // Only once the silence after the noise has lasted that long does the
      // line go (the engine's own 500 ms silence hold adds to the wait).
      await emitFor(6_850, 1_500, 0);
      await waitFor(() => expect(syncedOf(hook.result.current).scheduled.index).toBe(-1));
    });

    test('when sound returns the line comes back from the song clock', async () => {
      const hook = await setup({ result: longSong });
      await emitFor(0, 4_100, 0);
      await waitFor(() => expect(syncedOf(hook.result.current).scheduled.index).toBe(-1));

      await emitFor(4_150, 200, 0.3);
      await waitFor(() => expect(syncedOf(hook.result.current).scheduled.index).toBe(0));
      expect(hook.result.current.pastOutro).toBe(false);
    });
  });

  test('the fixture wins over a recognized song while it is active', async () => {
    clockMs = 10_500;
    const playing: FixturePlayback = {
      ...playbackOff,
      active: true,
      anchor: { offsetMs: 2_500, anchoredAtMonotonicMs: clockMs },
    };
    const hook = await setup({ playback: playing });
    const source = syncedOf(hook.result.current);

    expect(source.track).toEqual(FIXTURE_TRACK);
    expect(source.lines).toEqual(parseLrc(FIXTURE_LRC));
    expect(source.direction).toBe(FIXTURE_DIRECTION);
    expect(source.scheduled.index).toBe(0);

    // When the fixture stops the recognized song takes the stage again.
    await hook.rerender({ status: 'listening', playback: playbackOff, result });
    expect(syncedOf(hook.result.current).track).toEqual({ title: track.title, artist: track.artist });
  });

  test('no result is an idle source without a track', async () => {
    const hook = await setup({ result: null });
    expect(hook.result.current.source).toEqual({ kind: 'idle', direction: null, track: null });
    expect(hook.result.current.pastOutro).toBe(false);
  });

  describe('a recognized song the stage cannot follow (no synced lyrics)', () => {
    // Plain text with nothing printable stays the nameplate (printable plain
    // text gets the lyric sheet: see the describe below).
    const plain: LyricResult = { kind: 'plain', track, text: ' \n\n　\n' };
    const unavailable: LyricResult = { kind: 'lyrics_unavailable', track };
    const instrumental: LyricResult = { kind: 'instrumental', track };
    const unsyncedOf = (inputs: StageInputs) => {
      const { source } = inputs;
      if (source.kind !== 'unsynced') throw new Error(`expected an unsynced source, got ${source.kind}`);
      return source;
    };

    test.each([
      ['plain', plain],
      ['lyrics_unavailable', unavailable],
      ['instrumental', instrumental],
    ] as const)('a %s result is an unsynced source: the nameplate with its reason', async (reason, result) => {
      clockMs = 10_500;
      const hook = await setup({ result });
      const source = unsyncedOf(hook.result.current);
      expect(source.reason).toBe(reason);
      expect(source.track).toEqual({ title: track.title, artist: track.artist });
      // A song without lines still gets a direction (palette, texture) from its seed.
      expect(source.direction.lines).toHaveLength(0);
      expect(source.direction.palette.background).toMatch(/^#/);
      expect(source.dropAtMs).toBe(10_500);
      expect(hook.result.current.pastOutro).toBe(false);
    });

    test('the render in which the result arrives is idle with the track; the nameplate follows with the drop', async () => {
      const hook = await setup({ result: null });
      expect(hook.result.current.source.kind).toBe('idle');

      clockMs = 10_500;
      await hook.rerender({ status: 'listening', playback: playbackOff, result: plain });
      expect(unsyncedOf(hook.result.current).dropAtMs).toBe(10_500);

      // The first source for the song is idle (the stage takes the idle glyphs
      // a drop scatters from that render); no unsynced source ever lacks the drop.
      const first = sources.find((s) => s.kind !== 'idle' || s.track !== null);
      expect(first).toEqual({
        kind: 'idle',
        direction: expect.objectContaining({ lines: [] }),
        track: { title: track.title, artist: track.artist },
      });
      for (const s of sources) {
        if (s.kind === 'unsynced') expect(s.dropAtMs).toBe(10_500);
      }
    });

    test('the same trackId recognized again (or re-resolved) does not fire the drop again', async () => {
      clockMs = 10_500;
      const hook = await setup({ result: plain });
      expect(unsyncedOf(hook.result.current).dropAtMs).toBe(10_500);

      clockMs = 20_000;
      await hook.rerender({ status: 'listening', playback: playbackOff, result: unavailable });
      expect(unsyncedOf(hook.result.current).dropAtMs).toBe(10_500);
      expect(unsyncedOf(hook.result.current).reason).toBe('lyrics_unavailable');

      // Losing the song and finding the same one again: still no new drop.
      clockMs = 30_000;
      await hook.rerender({ status: 'listening', playback: playbackOff, result: { kind: 'not_recognized' } });
      expect(hook.result.current.source).toEqual({ kind: 'idle', direction: null, track: null });
      clockMs = 40_000;
      await hook.rerender({ status: 'listening', playback: playbackOff, result: plain });
      expect(unsyncedOf(hook.result.current).dropAtMs).toBe(10_500);
    });

    test('a different song without lyrics fires its own drop', async () => {
      clockMs = 10_500;
      const hook = await setup({ result: plain });

      clockMs = 20_000;
      const other: LyricResult = { kind: 'lyrics_unavailable', track: { ...track, trackId: 'shazam-2', title: '別の歌' } };
      await hook.rerender({ status: 'listening', playback: playbackOff, result: other });
      const source = unsyncedOf(hook.result.current);
      expect(source.dropAtMs).toBe(20_000);
      expect(source.track).toEqual({ title: '別の歌', artist: track.artist });
    });

    test('the fixture wins over the nameplate while it is active, and the nameplate returns when it stops', async () => {
      clockMs = 10_500;
      const hook = await setup({ result: plain });
      expect(hook.result.current.source.kind).toBe('unsynced');

      const playing: FixturePlayback = {
        ...playbackOff,
        active: true,
        anchor: { offsetMs: 2_500, anchoredAtMonotonicMs: clockMs },
      };
      await hook.rerender({ status: 'listening', playback: playing, result: plain });
      expect(syncedOf(hook.result.current).track).toEqual(FIXTURE_TRACK);
      // Never the nameplate under the fixture, not even before its first tick:
      // from the fixture's start on, every source is the fixture's or idle.
      const fixtureFrom = sources.findIndex((s) => s.kind === 'synced');
      expect(fixtureFrom).toBeGreaterThan(0);
      for (const s of sources.slice(fixtureFrom)) expect(s.kind).not.toBe('unsynced');
      // Between the nameplate and the fixture's first line there is at most an idle render.
      expect(sources[fixtureFrom - 1]!.kind === 'unsynced' || sources[fixtureFrom - 1]!.kind === 'idle').toBe(true);

      await hook.rerender({ status: 'listening', playback: playbackOff, result: plain });
      expect(unsyncedOf(hook.result.current).reason).toBe('plain');
    });

    test('a room quiet for SILENCE_REARM_MS hands the nameplate to idle with the track; sound brings it back without a new drop', async () => {
      clockMs = 10_500;
      const hook = await setup({ result: plain });
      expect(unsyncedOf(hook.result.current).dropAtMs).toBe(10_500);
      /** Frames every 50 ms on the mocked clock (10_000 + t), from `fromMs` for `forMs`. */
      const emitFor = async (fromMs: number, forMs: number, level: number) => {
        for (let t = fromMs; t <= fromMs + forMs; t += 50) {
          clockMs = 10_000 + t;
          await act(async () => emitter.emit(frame(clockMs, level)));
        }
      };

      // 3.5 s of silence: the nameplate stays (its meter lies at the base and
      // its title stands still on the stage side).
      await emitFor(1_000, 3_500, 0);
      expect(unsyncedOf(hook.result.current).reason).toBe('plain');

      // Past SILENCE_REARM_MS: idle, still captioned with the song.
      await emitFor(4_550, 600, 0);
      expect(hook.result.current.source).toEqual({
        kind: 'idle',
        direction: expect.objectContaining({ lines: [] }),
        track: { title: track.title, artist: track.artist },
      });

      // Sound returns: the same song's nameplate, with the drop it already had.
      await emitFor(5_200, 200, 0.3);
      const back = unsyncedOf(hook.result.current);
      expect(back.reason).toBe('plain');
      expect(back.dropAtMs).toBe(10_500);
    });

    test('leaving listening never hides the nameplate (the quiet rule needs the ear)', async () => {
      clockMs = 10_500;
      const hook = await setup({ result: plain });
      await hook.rerender({ status: 'idle', playback: playbackOff, result: plain });
      expect(unsyncedOf(hook.result.current).reason).toBe('plain');
    });

    test('the band values keep flowing to the shared values while the nameplate is on stage', async () => {
      const hook = await setup({ result: plain });
      expect(hook.result.current.source.kind).toBe('unsynced');
      const values = hook.result.current.beatValues;
      for (let i = 0; i < 45; i += 1) {
        await act(async () => emitter.emit(frame(i * 20, 0.1)));
      }
      expect(values.low.value).toBeCloseTo(0.1, 5);
      await act(async () => emitter.emit({ timestampMs: 890, rms: 0.1, low: 0.1, mid: 0.9, high: 0.8 }));
      expect(values.mid.value).toBeGreaterThan(0.35);
      expect(values.high.value).toBeGreaterThan(0.3);
    });
  });

  describe('a recognized song with plain lyrics only: the lyric sheet (design spec §7, 2026-11-10)', () => {
    // Fictional text, written for these tests.
    const SHEET_TEXT = '灯のない部屋\n針を下ろす\n\n\n回る黒い円';
    const plainSheet: LyricResult = { kind: 'plain', track, text: SHEET_TEXT };
    const unavailable: LyricResult = { kind: 'lyrics_unavailable', track };
    const plainOf = (inputs: StageInputs) => {
      const { source } = inputs;
      if (source.kind !== 'plain') throw new Error(`expected a plain source, got ${source.kind}`);
      return source;
    };

    test('printable plain text is a plain source carrying the text, the track, a direction and the drop', async () => {
      clockMs = 10_500;
      const hook = await setup({ result: plainSheet });
      const source = plainOf(hook.result.current);
      expect(source.text).toBe(SHEET_TEXT);
      expect(source.track).toEqual({ title: track.title, artist: track.artist });
      // The text is not material for the direction: no line directions, the
      // palette from the song's seed as for any song without synced lines.
      expect(source.direction.lines).toHaveLength(0);
      expect(source.direction.palette.background).toMatch(/^#/);
      expect(source.dropAtMs).toBe(10_500);
      expect(hook.result.current.pastOutro).toBe(false);
    });

    test('the render in which the result arrives is idle with the track; the sheet follows with the drop', async () => {
      const hook = await setup({ result: null });
      clockMs = 10_500;
      await hook.rerender({ status: 'listening', playback: playbackOff, result: plainSheet });
      expect(plainOf(hook.result.current).dropAtMs).toBe(10_500);
      const first = sources.find((s) => s.kind !== 'idle' || s.track !== null);
      expect(first).toEqual({
        kind: 'idle',
        direction: expect.objectContaining({ lines: [] }),
        track: { title: track.title, artist: track.artist },
      });
      for (const s of sources) if (s.kind === 'plain') expect(s.dropAtMs).toBe(10_500);
    });

    test('plain ⇄ no lyrics for the same trackId swaps sheet and nameplate without a new drop', async () => {
      clockMs = 10_500;
      const hook = await setup({ result: plainSheet });
      clockMs = 20_000;
      await hook.rerender({ status: 'listening', playback: playbackOff, result: unavailable });
      expect(hook.result.current.source).toMatchObject({ kind: 'unsynced', reason: 'lyrics_unavailable', dropAtMs: 10_500 });
      clockMs = 30_000;
      await hook.rerender({ status: 'listening', playback: playbackOff, result: plainSheet });
      expect(plainOf(hook.result.current).dropAtMs).toBe(10_500);
    });

    test('a synced song replaced by another song with plain lyrics fires that song’s drop', async () => {
      clockMs = 10_500;
      const hook = await setup();
      expect(syncedOf(hook.result.current).scheduled.index).toBe(0);
      clockMs = 20_000;
      const other: LyricResult = { kind: 'plain', track: { ...track, trackId: 'shazam-2', title: '別の歌' }, text: '別の部屋' };
      await hook.rerender({ status: 'listening', playback: playbackOff, result: other });
      const source = plainOf(hook.result.current);
      expect(source.dropAtMs).toBe(20_000);
      expect(source.track.title).toBe('別の歌');
    });

    test('a quiet room hands the sheet to idle with the track; sound brings it back without a new drop', async () => {
      clockMs = 10_500;
      const hook = await setup({ result: plainSheet });
      const emitFor = async (fromMs: number, forMs: number, level: number) => {
        for (let t = fromMs; t <= fromMs + forMs; t += 50) {
          clockMs = 10_000 + t;
          await act(async () => emitter.emit(frame(clockMs, level)));
        }
      };
      await emitFor(1_000, 4_150, 0);
      expect(hook.result.current.source).toEqual({
        kind: 'idle',
        direction: expect.objectContaining({ lines: [] }),
        track: { title: track.title, artist: track.artist },
      });
      await emitFor(5_200, 200, 0.3);
      expect(plainOf(hook.result.current).dropAtMs).toBe(10_500);
    });

    test('the fixture wins over the sheet while it is active', async () => {
      clockMs = 10_500;
      const hook = await setup({ result: plainSheet });
      const playing: FixturePlayback = {
        ...playbackOff,
        active: true,
        anchor: { offsetMs: 2_500, anchoredAtMonotonicMs: clockMs },
      };
      await hook.rerender({ status: 'listening', playback: playing, result: plainSheet });
      expect(syncedOf(hook.result.current).track).toEqual(FIXTURE_TRACK);
      const fixtureFrom = sources.findIndex((s) => s.kind === 'synced');
      for (const s of sources.slice(fixtureFrom)) expect(s.kind).not.toBe('plain');
      await hook.rerender({ status: 'listening', playback: playbackOff, result: plainSheet });
      expect(plainOf(hook.result.current).text).toBe(SHEET_TEXT);
    });

    test('the sheet never feeds the accent line of the surge', async () => {
      const hook = await setup({ result: plainSheet });
      expect(hook.result.current.source.kind).toBe('plain');
      for (let i = 0; i < 30; i += 1) {
        await act(async () => emitter.emit(frame(i * 20, 0)));
      }
      expect(hook.result.current.beatValues.surge.value).toBe(0);
    });
  });

  test('ear frames drive the beat without re-rendering per frame: a hit publishes at once, a steady bed at most every 60 ms', async () => {
    const hook = await setup({ result: null });
    expect(hook.result.current.beat).toBe(QUIET_BEAT);
    const before = renders;

    for (let i = 0; i < 45; i += 1) {
      await act(async () => emitter.emit(frame(i * 20, 0.1)));
    }
    expect(renders - before).toBeLessThanOrEqual(16);
    expect(renders - before).toBeGreaterThan(0);
    expect(hook.result.current.beat.pulse).toBe(0);
    expect(hook.result.current.beat.silence).toBe(false);

    // One more bed frame publishes on the 60 ms rule (900 − 840)...
    await act(async () => emitter.emit(frame(900, 0.1)));
    const published = hook.result.current.beat;
    // ...so the hit 20 ms later is published only because it is a new pulse head.
    await act(async () => emitter.emit(frame(920, 0.9)));
    expect(hook.result.current.beat).not.toBe(published);
    expect(hook.result.current.beat.pulse).toBeGreaterThan(0.5);
  });

  test('ear frames write the shared beat values every frame, independent of the 60 ms publish', async () => {
    const hook = await setup({ result: null });
    for (let i = 0; i < 45; i += 1) {
      await act(async () => emitter.emit(frame(i * 20, 0.1)));
    }
    const published = hook.result.current.beat;
    const values = hook.result.current.beatValues;
    // The band envelopes have settled on the bed level.
    expect(values.low.value).toBeCloseTo(0.1, 5);
    expect(values.mid.value).toBeCloseTo(0.1, 5);
    expect(values.confidence.value).toBe(published.confidence);
    // The room is audible, so the lamp's silence flag is down.
    expect(published.silence).toBe(false);
    expect(values.silence.value).toBe(0);

    // 10 ms after the last frame (50 ms after the last publish): no new pulse
    // head (rms and low are flat, and mid/high never drive onsets), so the
    // React beat is not republished — but the shared values still move.
    const bandFrame: EarFeatures = { timestampMs: 890, rms: 0.1, low: 0.1, mid: 0.9, high: 0.8 };
    await act(async () => emitter.emit(bandFrame));
    expect(hook.result.current.beat).toBe(published);
    expect(values.mid.value).toBeGreaterThan(0.35);
    expect(values.high.value).toBeGreaterThan(0.3);
    expect(values.low.value).toBeCloseTo(0.1, 5);
  });

  test('the published bar freezes while the room is silent', async () => {
    const hook = await setup({ result: null });
    // A 120 BPM click train (a hit every 500 ms over a faint bed) long enough
    // for the engine to find the tempo and advance the bar.
    const run = async (fromMs: number, toMs: number, bed: number, hit: number | null) => {
      await act(async () => {
        for (let t = fromMs; t <= toMs; t += 20) {
          emitter.emit(frame(t, hit !== null && t % 500 === 0 ? hit : bed));
        }
      });
    };
    await run(0, 11_500, 0.02, 0.9);
    const barWithSound = hook.result.current.beat.bar;
    expect(barWithSound).toBeGreaterThan(0);
    expect(hook.result.current.beat.silence).toBe(false);

    // Three seconds of silence: the engine's grid keeps counting bars, but
    // the bar the stage sees must not move.
    await run(11_520, 14_500, 0, null);
    expect(hook.result.current.beat.silence).toBe(true);
    expect(hook.result.current.beat.bar).toBe(barWithSound);
  });

  test('the beat stays silent from the start of listening until the first audible frame', async () => {
    const hook = await setup({ result: null });

    for (let i = 0; i < 10; i += 1) {
      await act(async () => emitter.emit(frame(i * 20, 0)));
    }
    expect(hook.result.current.beat.silence).toBe(true);

    await act(async () => emitter.emit(frame(200, 0.3)));
    await act(async () => emitter.emit(frame(260, 0.3)));
    expect(hook.result.current.beat.silence).toBe(false);
  });

  test('a line confirmed ahead of a beat head carries landsAtMs through to the stage', async () => {
    clockMs = 10_000;
    const hook = await setup({ result: null });

    // A 120 BPM click train (a hit every 500 ms over a faint bed) on the same
    // clock as performance.now(), long enough for the engine to hold a grid.
    await act(async () => {
      for (let t = 10_000; t <= 21_500; t += 20) {
        emitter.emit(frame(t, t % 500 === 0 ? 0.9 : 0.02));
      }
    });
    const beat = hook.result.current.beat;
    expect(beat.confidence).toBeGreaterThanOrEqual(0.5);
    expect(beat.nextBeatAtMs).not.toBeNull();
    const head = beat.nextBeatAtMs!;

    // Hand over a song whose second line (position 4000) begins exactly
    // 150 ms before that predicted head: the switch moment T and the anchor
    // offset are both derived from the measured head.
    const T = head - 150;
    const landingResult: TimestampedLyricResult = {
      ...result,
      anchor: { offsetMs: 4_000 - (T - 10_000), anchoredAtMonotonicMs: 10_000 },
    };
    clockMs = 10_500; // position still before the first line
    await hook.rerender({ status: 'listening', playback: playbackOff, result: landingResult });
    expect(syncedOf(hook.result.current).scheduled.index).toBe(-1);

    clockMs = T;
    await waitFor(() => expect(syncedOf(hook.result.current).scheduled.index).toBe(1));
    const scheduled = syncedOf(hook.result.current).scheduled;
    expect(scheduled.startedAtMs).toBe(T);
    expect(scheduled.landsAtMs).toBe(head);
  });

  describe('the recognition drop (idle → synced, once per song)', () => {
    const other: TimestampedLyricResult = {
      ...result,
      track: { ...track, trackId: 'shazam-2', title: '別の歌' },
    };
    const rerenderWith = (
      hook: Awaited<ReturnType<typeof setup>>,
      next: LyricResult | null,
      playback = playbackOff,
    ) => hook.rerender({ status: 'listening', playback, result: next });

    test('fires when an idle source becomes synced: dropAtMs is the fire time', async () => {
      const hook = await setup({ result: null });
      expect(hook.result.current.source.kind).toBe('idle');

      clockMs = 10_500;
      await rerenderWith(hook, result);
      expect(syncedOf(hook.result.current).dropAtMs).toBe(10_500);
    });

    test('does not fire again on a re-anchor of the same trackId', async () => {
      const hook = await setup({ result: null });
      clockMs = 10_500;
      await rerenderWith(hook, result);

      clockMs = 20_000;
      await rerenderWith(hook, { ...result, anchor: { offsetMs: 0, anchoredAtMonotonicMs: clockMs } });
      expect(syncedOf(hook.result.current).dropAtMs).toBe(10_500);
    });

    test('fires again for a different trackId', async () => {
      const hook = await setup({ result: null });
      clockMs = 10_500;
      await rerenderWith(hook, result);

      clockMs = 20_000;
      await rerenderWith(hook, other);
      expect(syncedOf(hook.result.current).dropAtMs).toBe(20_000);
    });

    test('does not fire on synced → idle, nor when the same song is recognized again after it', async () => {
      const hook = await setup({ result: null });
      clockMs = 10_500;
      await rerenderWith(hook, result);

      clockMs = 20_000;
      await rerenderWith(hook, { kind: 'not_recognized' });
      expect(hook.result.current.source.kind).toBe('idle');

      clockMs = 30_000;
      await rerenderWith(hook, { ...result, anchor: { offsetMs: 0, anchoredAtMonotonicMs: clockMs } });
      expect(syncedOf(hook.result.current).dropAtMs).toBe(10_500);
    });

    test('the fixture starting fires a drop; stopping it does not', async () => {
      const hook = await setup({ result: null });
      clockMs = 10_500;
      const playing: FixturePlayback = {
        ...playbackOff,
        active: true,
        anchor: { offsetMs: 0, anchoredAtMonotonicMs: clockMs },
      };
      await rerenderWith(hook, null, playing);
      expect(syncedOf(hook.result.current).dropAtMs).toBe(10_500);

      clockMs = 20_000;
      await rerenderWith(hook, null, playbackOff);
      expect(hook.result.current.source.kind).toBe('idle');
    });
  });

  describe('the surge written to beatValues.surge', () => {
    // A song whose second and fourth lines recur: the rule-based director
    // marks them accent (chorus-like). The acoustic side stays at 0 here (the
    // song is far too short for its distribution to count), so the surge is
    // the accent line alone, smoothed.
    const chorusSong: TimestampedLyricResult = {
      ...result,
      lines: [
        { startMs: 0, text: '夜の底で' },
        { startMs: 4_000, text: 'ララ' },
        { startMs: 8_000, text: '走れ！' },
        { startMs: 16_000, text: 'ララ' },
      ],
      anchor: { offsetMs: 1_000, anchoredAtMonotonicMs: 10_000 },
    };
    /** Audible frames every 20 ms on the mocked clock over [fromMs, toMs]. */
    const hear = (fromMs: number, toMs: number) =>
      act(async () => {
        for (let t = fromMs; t <= toMs; t += 20) {
          clockMs = t;
          emitter.emit(frame(t, 0.1));
        }
      });

    test('rises towards 1 while an accent line is on stage and eases back after it', async () => {
      clockMs = 10_500; // position 1_500 → line 0 (not accent)
      const hook = await setup({ result: chorusSong });
      expect(syncedOf(hook.result.current).scheduled.index).toBe(0);
      expect(syncedOf(hook.result.current).direction.lines[1]?.accent).toBe(true);
      expect(syncedOf(hook.result.current).direction.lines[2]?.accent).toBe(false);
      const values = hook.result.current.beatValues;

      await hear(10_500, 12_500);
      expect(values.surge.value).toBe(0);

      clockMs = 13_100; // position 4_100 → line 1 (accent)
      await waitFor(() => expect(syncedOf(hook.result.current).scheduled.index).toBe(1));
      await hear(13_100, 16_100);
      expect(values.surge.value).toBeGreaterThan(0.9);

      clockMs = 17_100; // position 8_100 → line 2 (not accent)
      await waitFor(() => expect(syncedOf(hook.result.current).scheduled.index).toBe(2));
      await hear(17_100, 22_100);
      expect(values.surge.value).toBeLessThan(0.1);
    });

    test('leaving listening clears the surge', async () => {
      clockMs = 13_100; // line 1 (accent) from the start
      const hook = await setup({ result: chorusSong });
      await waitFor(() => expect(syncedOf(hook.result.current).scheduled.index).toBe(1));
      await hear(13_100, 16_100);
      const values = hook.result.current.beatValues;
      expect(values.surge.value).toBeGreaterThan(0.9);

      await hook.rerender({ status: 'idle', playback: playbackOff, result: chorusSong });
      expect(values.surge.value).toBe(0);
    });
  });

  test('leaving listening resets to the quiet beat', async () => {
    const hook = await setup({ result: null });
    for (let i = 0; i < 45; i += 1) {
      await act(async () => emitter.emit(frame(i * 20, 0.1)));
    }
    await act(async () => emitter.emit(frame(900, 0.9)));
    expect(hook.result.current.beat.pulse).toBeGreaterThan(0.5);

    expect(hook.result.current.beatValues.silence.value).toBe(0);

    await hook.rerender({ status: 'idle', playback: playbackOff, result: null });
    expect(hook.result.current.beat).toBe(QUIET_BEAT);
    expect(hook.result.current.beatValues.silence.value).toBe(1);

    // Frames that still arrive while not listening are ignored.
    await act(async () => emitter.emit(frame(920, 0.9)));
    expect(hook.result.current.beat).toBe(QUIET_BEAT);
  });

  describe('the song’s visualizer pattern (design spec §9.1, §9.4 decision 4)', () => {
    // A song without synced lyrics: its nameplate stays on while time passes.
    const unavailable: LyricResult = { kind: 'lyrics_unavailable', track };
    const other: LyricResult = { kind: 'lyrics_unavailable', track: { ...track, trackId: 'shazam-2', title: '別の歌' } };
    const setupWith = (random: RandomSource) => {
      const patternDeck = createPatternDeck({ random });
      return renderHook(
        (props: Props): StageInputs => useStageSource({ earStream: emitter, ...props, patternDeck }),
        { initialProps: { status: 'listening', playback: playbackOff, result: unavailable } as Props },
      );
    };
    /**
     * Gives the numbers in turn, over and over: from a fresh deck one of the
     * newest patterns below 0.5, else the row, then the card.
     */
    const numbers = (...values: number[]): RandomSource => {
      let i = 0;
      return () => values[i++ % values.length]!;
    };
    const FIRST_THEN_LAST = [0.5, 0, 0.5, 0.999];
    /** The pattern the source carries; undefined for idle (the clock is always `bars`). */
    const patternOf = (inputs: StageInputs) =>
      inputs.source.kind === 'idle' ? undefined : (inputs.source.pattern ?? null);
    /** Sound for `forMs` from `fromMs` (song time from 10 s), 50 ms frames, a second per act. */
    const emitSound = async (fromMs: number, forMs: number) => {
      for (let t = fromMs; t < fromMs + forMs; t += 1000) {
        await act(async () => {
          for (let s = t; s < t + 1000 && s < fromMs + forMs; s += 50) {
            clockMs = 10_000 + s;
            emitter.emit(frame(clockMs, 0.3));
          }
        });
      }
    };

    test('`bars` (no pattern) until the song has been heard for 8 s, then one pattern, drawn once', async () => {
      const random = jest.fn(numbers(...FIRST_THEN_LAST));
      const hook = await setupWith(random);
      expect(patternOf(hook.result.current)).toBeNull();

      await emitSound(0, 5_000);
      expect(patternOf(hook.result.current)).toBeNull();
      expect(random).not.toHaveBeenCalled();

      await emitSound(5_000, 7_000);
      const key = patternOf(hook.result.current);
      expect(WILDCARD_CANDIDATES).toContain(key);

      // More sound of the same song never changes it, nor does a new answer for it.
      await hook.rerender({ status: 'listening', playback: playbackOff, result: { ...unavailable } });
      await emitSound(12_000, 12_000);
      expect(patternOf(hook.result.current)).toBe(key);
      expect(random).toHaveBeenCalledTimes(2);
    });

    test('the same song confirmed again starts from `bars` and is drawn again', async () => {
      const hook = await setupWith(numbers(...FIRST_THEN_LAST));
      await emitSound(0, 12_000);
      const first = hook.result.current.patternReading!;
      const candidates = patternCandidates(quantize(first.summary));
      expect(candidates.length).toBeGreaterThan(1);
      expect(patternOf(hook.result.current)).toBe(candidates[0]);

      // Another song in between, then the first again: not its old pattern while it is observed.
      await hook.rerender({ status: 'listening', playback: playbackOff, result: other });
      expect(patternOf(hook.result.current)).toBeNull();
      await hook.rerender({ status: 'listening', playback: playbackOff, result: unavailable });
      expect(patternOf(hook.result.current)).toBeNull();
      expect(hook.result.current.patternReading).toBeNull();

      await emitSound(12_000, 12_000);
      const again = hook.result.current.patternReading!;
      const candidatesAgain = patternCandidates(quantize(again.summary));
      expect(patternOf(hook.result.current)).toBe(candidatesAgain[candidatesAgain.length - 1]);
      expect(again.key).not.toBe(first.key);
    });

    test('the fixture is drawn again each time it starts', async () => {
      const random = jest.fn(numbers(...FIRST_THEN_LAST));
      const hook = await setupWith(random);
      for (const fromMs of [0, 12_000]) {
        const playbackOn: FixturePlayback = {
          ...playbackOff,
          active: true,
          anchor: { offsetMs: 0, anchoredAtMonotonicMs: 10_000 + fromMs },
        };
        await hook.rerender({ status: 'listening', playback: playbackOn, result: null });
        expect(hook.result.current.patternReading).toBeNull();
        await emitSound(fromMs, 12_000);
        expect(hook.result.current.patternReading).not.toBeNull();
        await hook.rerender({ status: 'listening', playback: playbackOff, result: null });
      }
      expect(random).toHaveBeenCalledTimes(4);
    });

    test('the development readout: nothing while observing, then the key, how it was drawn and the summary', async () => {
      const hook = await setupWith(numbers(0, 0.999));
      expect(hook.result.current.patternReading).toBeNull();
      await emitSound(0, 12_000);
      const reading = hook.result.current.patternReading!;
      expect(reading.key).toBe(patternOf(hook.result.current));
      // The opening deck's newest patterns: the last of them.
      expect(reading.key).toBe('moonpath');
      expect(reading.from).toBe('newest');
      expect(reading.fallback).toBe(false);
      // What the frames carried (every level 0.3), as the rules saw it.
      expect(reading.summary.energy).toBeGreaterThan(0);
      expect(reading.summary.low).toBeCloseTo(0.3, 6);
    });

    describe('a pattern fixed in the settings', () => {
      type FixedProps = Props & { fixedPattern: VisualizerKey | null };
      const propsOf = (song: LyricResult, fixedPattern: VisualizerKey | null): FixedProps => ({
        status: 'listening',
        playback: playbackOff,
        result: song,
        fixedPattern,
      });
      const setupFixed = (
        random: RandomSource,
        fixedPattern: VisualizerKey | null,
        onTake?: (state: DeckState) => void,
      ) => {
        const patternDeck = createPatternDeck({ random, onTake });
        return renderHook(
          (props: FixedProps): StageInputs => useStageSource({ earStream: emitter, ...props, patternDeck }),
          { initialProps: propsOf(unavailable, fixedPattern) },
        );
      };

      test('takes no card from the deck; back to auto, the deck goes on where it was', async () => {
        const onTake = jest.fn();
        // Always the first card the row has left.
        const hook = await setupFixed(numbers(0.9, 0), null, onTake);
        await emitSound(0, 12_000);
        const first = hook.result.current.patternReading!.key;
        expect(onTake.mock.calls).toEqual([[{ opening: true, drawn: [first] }]]);

        // Two songs heard to their draw under a fixed pattern: the deck stays.
        await hook.rerender(propsOf(other, 'snow'));
        await emitSound(12_000, 12_000);
        const second = hook.result.current.patternReading!.key;
        expect(second).not.toBe(first);
        await hook.rerender(propsOf(unavailable, 'snow'));
        await emitSound(24_000, 12_000);
        expect(hook.result.current.patternReading).not.toBeNull();
        expect(onTake).toHaveBeenCalledTimes(1);

        // Back to auto mid-song: this song's draw is shown at once and takes its card.
        await hook.rerender(propsOf(unavailable, null));
        const shown = patternOf(hook.result.current);
        expect(shown).toBe(hook.result.current.patternReading!.key);
        expect(onTake).toHaveBeenCalledTimes(2);
        expect(onTake).toHaveBeenLastCalledWith({ opening: true, drawn: [first, shown] });

        // Fixing and freeing the same song again takes nothing more.
        await hook.rerender(propsOf(unavailable, 'rain'));
        await hook.rerender(propsOf(unavailable, null));
        expect(patternOf(hook.result.current)).toBe(shown);
        expect(onTake).toHaveBeenCalledTimes(2);
      });

      test('is on stage from the confirmation, before and after the draw, for every song', async () => {
        // The draw itself is the last of the newest patterns, never `snow`.
        const hook = await setupFixed(numbers(0, 0.999), 'snow');
        expect(patternOf(hook.result.current)).toBe('snow');
        await emitSound(0, 12_000);
        expect(hook.result.current.patternReading!.key).not.toBe('snow');
        expect(patternOf(hook.result.current)).toBe('snow');

        await hook.rerender(propsOf(other, 'snow'));
        expect(patternOf(hook.result.current)).toBe('snow');
      });

      test('back to auto: nothing while the song is observed, then its one draw', async () => {
        const random = jest.fn(numbers(0, 0.999));
        const hook = await setupFixed(random, 'snow');
        await hook.rerender(propsOf(unavailable, null));
        expect(patternOf(hook.result.current)).toBeNull();

        await hook.rerender(propsOf(unavailable, 'rain'));
        expect(patternOf(hook.result.current)).toBe('rain');
        await emitSound(0, 12_000);
        await hook.rerender(propsOf(unavailable, null));
        expect(patternOf(hook.result.current)).toBe('moonpath');
        expect(random).toHaveBeenCalledTimes(2);
      });
    });

    test('a room without sound never chooses (silent frames do not count)', async () => {
      const random = jest.fn(numbers(0.5));
      const hook = await setupWith(random);
      for (let t = 0; t < 12_000; t += 1000) {
        await act(async () => {
          for (let s = t; s < t + 1000; s += 50) {
            clockMs = 10_000 + s;
            emitter.emit(frame(clockMs, 0));
          }
        });
      }
      expect(hook.result.current.source.kind === 'idle' || patternOf(hook.result.current) === null).toBe(true);
      expect(random).not.toHaveBeenCalled();
    });

    test('a song not heard enough in 20 s gets a draw from the last row (not `bars`)', async () => {
      const hook = await setupWith(numbers(0.5, 0.999));
      // 4 s of sound, then a quiet room until past the 20 s limit.
      await emitSound(0, 4_000);
      for (let t = 4_000; t < 21_000; t += 1000) {
        await act(async () => {
          for (let s = t; s < t + 1000; s += 50) {
            clockMs = 10_000 + s;
            emitter.emit(frame(clockMs, 0));
          }
        });
      }
      const last = PATTERN_TABLE[PATTERN_TABLE.length - 1]!.candidates;
      expect(hook.result.current.patternReading).toMatchObject({
        key: last[last.length - 1],
        from: 'row',
        fallback: true,
      });
    });
  });
});
