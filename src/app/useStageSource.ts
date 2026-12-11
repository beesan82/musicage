import { useEffect, useMemo, useRef, useState } from 'react';

import type { EarStream } from '../audio/earStream';
import type { ListeningStatus } from '../audio/types';
import { createBeatEngine } from '../beat/beatEngine';
import { createEnergyProfile, smoothSurge } from '../beat/energyProfile';
import type { EnergyProfile } from '../beat/energyProfile';
import { SILENCE_RMS } from '../beat/types';
import type { BeatEngine, BeatState } from '../beat/types';
import { FIXTURE_LRC, FIXTURE_TRACK } from '../dev/fixture/fixtureSong';
import { fixturePositionMs } from '../dev/fixture/useFixturePlayback';
import type { FixturePlayback } from '../dev/fixture/useFixturePlayback';
import { directSongByRules } from '../direction/ruleBasedDirector';
import type { SongDirection } from '../direction/types';
import { parseLrc } from '../recognition/lrc';
import { SILENCE_REARM_MS } from '../recognition/autoRecognition';
import { createSongShiftWatch } from '../recognition/songShift';
import type { SongShiftWatch } from '../recognition/songShift';
import { isUnsyncedKind } from '../recognition/types';
import type { LyricLine, LyricResult, UnsyncedKind } from '../recognition/types';
import { isPastLastLine, isPastOutro, scheduleLine } from '../sync/lineScheduler';
import type { ScheduledLine } from '../sync/lineScheduler';
import { songPositionMs } from '../sync/lyricClock';
import type { StageSource } from '../typesetting/LyricStage';
import type { IdleTrack } from '../typesetting/idleComposition';
import { plainParagraphs } from '../typesetting/plainSheet';
import { useBeatSharedValues } from '../typesetting/useBeatSharedValues';
import type { BeatSharedValues } from '../typesetting/useBeatSharedValues';
import type { VisualizerKey } from '../visualizer/patterns';
import { createPatternBook, memoryPatternStore } from '../visualizer/patternStore';
import type { PatternBook } from '../visualizer/patternStore';
import type { PatternReading } from '../visualizer/patternReading';
import { createPatternObserver, PATTERN_RULES_VERSION } from '../visualizer/selectPattern';
import type { AcousticSummary, PatternObserver } from '../visualizer/selectPattern';

const SCHEDULER_INTERVAL_MS = 50;
/** A steady bed publishes the beat at most this often; a new pulse head at once. */
export const BEAT_PUBLISH_MS = 60;
const FIXTURE_LINES = parseLrc(FIXTURE_LRC);
/** The fixture's place among the chosen patterns: kept for the session, never in the book. */
const FIXTURE_PATTERN_ID = 'fixture';

export const QUIET_BEAT: BeatState = {
  bpm: null,
  confidence: 0,
  phase: 0,
  pulse: 0,
  bar: 0,
  barConfidence: 0,
  nextBeatAtMs: null,
  energy: 0,
  silence: true,
};

export interface StageSourceInput {
  earStream: EarStream;
  status: ListeningStatus;
  playback: FixturePlayback;
  result: LyricResult | null;
  /**
   * Where the songs' chosen visualizer patterns are remembered (the app
   * passes the device's book); without one, the hook keeps them for its own
   * lifetime only.
   */
  patternBook?: PatternBook;
}

export interface StageInputs {
  source: StageSource;
  beat: BeatState;
  /** Shared values the ear writes on every frame; the stage's worklets read these. */
  beatValues: BeatSharedValues;
  nowMonotonicMs: number;
  /** The recognized song's clock is OUTRO_MS past its last line. */
  pastOutro: boolean;
  /**
   * The recognized song's clock is LAST_LINE_TAIL_MS past its last line: the
   * lyrics are over, so a short gap now reads as the next song (design spec
   * §10.1). False for the fixture and for a song without synced lyrics.
   */
  afterLyrics: boolean;
  /**
   * How many sustained changes of the sound the shift watch has reported
   * since the recognized song was confirmed (songShift.ts); 0 without one.
   */
  shiftCount: number;
  /**
   * The current song's pattern choice for the settings sheet's development
   * readout (what it was chosen from, the key, the rules' version); null
   * while there is no song or it is still observed.
   */
  patternReading: PatternReading | null;
}

interface Schedule {
  /** The lines the scheduler ran against; a schedule for other lines is stale. */
  lines: readonly LyricLine[];
  line: ScheduledLine;
  pastOutro: boolean;
  /**
   * The song goes on (design spec §9.4 decision 5): neither past its outro
   * nor in a room quiet for SILENCE_REARM_MS. An empty line then is an
   * interlude, which keeps the song's pattern on stage.
   */
  goesOn: boolean;
}

const sameLine = (a: ScheduledLine | null, b: ScheduledLine) =>
  a !== null && a.index === b.index && a.startedAtMs === b.startedAtMs;

/**
 * Everything the lyric stage needs from the app: the beat (one engine fed by
 * the ear stream), the source (the fixture song while it plays, else the
 * recognized song synced to its ShazamKit anchor, else a recognized song
 * with plain lyrics only as a `plain` lyric sheet, else a recognized song
 * without synced lyrics as an `unsynced` nameplate, else idle), and the
 * `performance.now()` clock the scheduled line is on. Ear frames never
 * re-render on their own: the beat is published at once on a new pulse head
 * and otherwise at most every BEAT_PUBLISH_MS; per-frame motion stays in
 * shared values.
 */
export function useStageSource({
  earStream,
  status,
  playback,
  result,
  patternBook,
}: StageSourceInput): StageInputs {
  const engineRef = useRef<BeatEngine | null>(null);
  engineRef.current ??= createBeatEngine();
  const sessionBookRef = useRef<PatternBook | null>(null);
  const book = patternBook ?? (sessionBookRef.current ??= createPatternBook(memoryPatternStore()));
  // The song's visualizer pattern (design spec §9.1): while a confirmed song
  // has none yet, the ear subscription feeds its observer; the verdict goes
  // to `choose` (set below, read by the subscription without resubscribing).
  const watchRef = useRef<{ id: string; observer: PatternObserver } | null>(null);
  // `fallback`: the observer gave up (selectPattern.ts); the key is shown but not remembered.
  const chooseRef = useRef<(id: string, key: VisualizerKey, summary: AcousticSummary, fallback: boolean) => void>(
    () => {},
  );
  // The surge (design spec §4): the acoustic profile of the song so far, OR'd
  // with the accent line on stage, smoothed, written to `beatValues.surge`
  // on every ear frame. The accent flag is set in render and read by the ear
  // subscription; the smoother's state lives with the subscription.
  const profileRef = useRef<EnergyProfile | null>(null);
  profileRef.current ??= createEnergyProfile();
  const accentLineRef = useRef(false);
  const surgeRef = useRef({ value: 0, atMs: Number.NaN });
  const beatValues = useBeatSharedValues();
  const [beat, setBeat] = useState<BeatState>(QUIET_BEAT);
  const beatRef = useRef(beat);
  beatRef.current = beat;
  // The bar the stage last saw while there was sound. The engine's grid keeps
  // counting bars through silence, but the stage's bar freezes so the idle
  // composition holds still in a quiet room.
  const frozenBarRef = useRef(0);
  // The stage clock's anchor. Set only at mount and when the scheduled line
  // changes: every re-anchor is pinned at a later UI frame by a varying lag, so
  // re-anchoring on each ear frame would make entrances stall or skip.
  const [nowMonotonicMs, setNowMonotonicMs] = useState(() => performance.now());
  // performance.now() when the computed beat last turned silent; null while
  // there is sound (or the ear is not listening).
  const silentSinceRef = useRef<number | null>(null);
  // The room has been silent for SILENCE_REARM_MS (the needle was lifted).
  // State, flipped only on its edges by the ear subscription: the nameplate
  // gives way to idle while it holds (a synced line does the same through the
  // scheduler's own tick).
  const [roomQuiet, setRoomQuiet] = useState(false);
  const roomQuietRef = useRef(false);
  // Following a song change (design spec §10.1): while a recognized song is
  // on stage the ear subscription feeds the shift watch, and each sustained
  // change of the sound it establishes bumps the count the app's follower
  // reads. `shiftTrackRef` is set in render (the recognized trackId, null
  // under the fixture) and read by the subscription.
  const shiftWatchRef = useRef<SongShiftWatch | null>(null);
  shiftWatchRef.current ??= createSongShiftWatch();
  const shiftTrackRef = useRef<string | null>(null);
  const [shiftCount, setShiftCount] = useState(0);

  useEffect(() => {
    const engine = engineRef.current!;
    const profile = profileRef.current!;
    if (status !== 'listening') {
      engine.reset();
      profile.reset();
      shiftWatchRef.current!.reset();
      surgeRef.current = { value: 0, atMs: Number.NaN };
      silentSinceRef.current = null;
      frozenBarRef.current = 0;
      roomQuietRef.current = false;
      setRoomQuiet(false);
      beatValues.write(
        { timestampMs: performance.now(), rms: 0, low: 0, mid: 0, high: 0 },
        QUIET_BEAT,
      );
      beatValues.surge.value = 0;
      beatValues.silence.value = 1;
      setBeat(QUIET_BEAT);
      return undefined;
    }
    let previous: BeatState = QUIET_BEAT;
    let publishedAtMs: number | null = null;
    // The engine only calls a quiet room silent after its hold time, so until
    // the first audible frame the beat stays silent: starting to listen in a
    // quiet room is not "sound returned" to the auto-recognition trigger.
    let heardSound = false;
    return earStream.subscribe((frame) => {
      const pushed = engine.push(frame);
      heardSound ||= frame.rms >= SILENCE_RMS;
      const raw = heardSound ? pushed : { ...pushed, silence: true };
      if (!raw.silence) {
        silentSinceRef.current = null;
        frozenBarRef.current = raw.bar;
      } else {
        silentSinceRef.current ??= performance.now();
      }
      const silentSince = silentSinceRef.current;
      const quiet = silentSince !== null && performance.now() - silentSince >= SILENCE_REARM_MS;
      if (quiet !== roomQuietRef.current) {
        roomQuietRef.current = quiet;
        setRoomQuiet(quiet);
      }
      const next = raw.silence ? { ...raw, bar: frozenBarRef.current } : raw;
      // Every frame reaches the shared values before the throttled publish:
      // worklets derive the continuous beat from them without re-rendering.
      beatValues.write(frame, next);
      beatValues.silence.value = next.silence ? 1 : 0;
      const watch = watchRef.current;
      if (watch !== null) {
        const verdict = watch.observer.push({
          timestampMs: frame.timestampMs,
          bpm: next.bpm,
          confidence: next.confidence,
          energy: next.energy,
          low: frame.low,
          mid: frame.mid,
          high: frame.high,
          silence: next.silence,
        });
        if (verdict.status !== 'observing') {
          watchRef.current = null;
          chooseRef.current(watch.id, verdict.key, watch.observer.summary(), verdict.status === 'gave-up');
        }
      }
      if (
        shiftTrackRef.current !== null &&
        shiftWatchRef.current!.push({
          timestampMs: frame.timestampMs,
          energy: next.energy,
          low: frame.low,
          mid: frame.mid,
          high: frame.high,
          silence: next.silence,
        })
      ) {
        setShiftCount((count) => count + 1);
      }
      // The surge: the acoustic detection (guarded inside the profile by the
      // beat confidence, the silence hold-off and the song's history) OR the
      // accent line, on a fast-in / slow-out follower.
      const acoustic = profile.push({
        timestampMs: frame.timestampMs,
        energy: next.energy,
        low: frame.low,
        confidence: next.confidence,
        silence: next.silence,
        periodMs: next.bpm === null ? null : 60_000 / next.bpm,
      });
      const target = Math.max(acoustic.strength, accentLineRef.current ? 1 : 0);
      const surge = surgeRef.current;
      const dtMs = Number.isNaN(surge.atMs) ? 0 : frame.timestampMs - surge.atMs;
      surge.value = smoothSurge(surge.value, target, dtMs);
      surge.atMs = frame.timestampMs;
      beatValues.surge.value = surge.value;
      const newPulseHead = next.pulse > previous.pulse;
      previous = next;
      if (
        newPulseHead ||
        publishedAtMs === null ||
        frame.timestampMs - publishedAtMs >= BEAT_PUBLISH_MS
      ) {
        publishedAtMs = frame.timestampMs;
        setBeat(next);
      }
    });
  }, [beatValues, earStream, status]);

  const timed = result?.kind === 'timestamped' ? result : null;
  const timedLines = timed?.lines ?? null;
  const timedAnchor = timed?.anchor ?? null;
  const named = result !== null && result.kind !== 'not_recognized' ? result.track : null;
  const namedTrackId = named?.trackId ?? null;
  const title = named?.title ?? null;
  const artist = named?.artist ?? null;
  // A confirmed track the stage cannot follow: plain text only, an
  // instrumental record, or no record. It gets the nameplate, not idle.
  const unsyncedKind: UnsyncedKind | null =
    result !== null && isUnsyncedKind(result.kind) ? result.kind : null;
  // Plain lyrics with something printable get the lyric sheet instead (design
  // spec §7, 2026-11-10); blank text stays the nameplate.
  const plainText = result?.kind === 'plain' ? result.text : null;
  const printablePlain = useMemo(
    () => (plainText !== null && plainParagraphs(plainText).length > 0 ? plainText : null),
    [plainText],
  );

  const [schedule, setSchedule] = useState<Schedule | null>(null);
  const previousRef = useRef<ScheduledLine | null>(null);
  const linesRef = useRef<readonly LyricLine[] | null>(null);
  const pastOutroRef = useRef(false);
  const goesOnRef = useRef(true);
  const afterLyricsRef = useRef(false);
  const [afterLyrics, setAfterLyrics] = useState(false);
  const { active, anchor: fixtureAnchor, paused } = playback;
  // The shift watch listens to the recognized song only, and starts over with
  // each new one (a re-anchor of the same song keeps what it has learned).
  const shiftTrackId = active ? null : namedTrackId;
  shiftTrackRef.current = shiftTrackId;
  useEffect(() => {
    shiftWatchRef.current!.reset();
    setShiftCount(0);
  }, [shiftTrackId]);
  // The lines on stage: the fixture's while it plays, else the recognized song's.
  const lines: readonly LyricLine[] | null = active ? FIXTURE_LINES : timedLines;

  useEffect(() => {
    // A different song starts over; a new anchor for the same lines keeps the
    // previous line so the scheduler rewinds or advances from it at once.
    if (linesRef.current !== lines) {
      linesRef.current = lines;
      previousRef.current = null;
    }
    if (lines === null || (!active && timedAnchor === null)) {
      pastOutroRef.current = false;
      afterLyricsRef.current = false;
      setAfterLyrics(false);
      setSchedule(null);
      return undefined;
    }
    const positionAt = (now: number) =>
      active || timedAnchor === null
        ? fixturePositionMs({ anchor: fixtureAnchor, paused }, now)
        : songPositionMs(timedAnchor, now);
    // Only the recognized song's end asks for a re-recognition.
    const reportsOutro = !active;

    const tick = () => {
      const now = performance.now();
      const positionMs = positionAt(now);
      const previous = previousRef.current;
      // OUTRO_MS after the last line the stage returns to idle (index −1).
      const outro = isPastOutro(lines, positionMs);
      // A recognized song in a room silent for SILENCE_REARM_MS (the needle
      // was lifted) is no longer in sync: show the idle line until sound
      // returns, then resume from the song clock.
      const silentSince = silentSinceRef.current;
      const quiet =
        !active && silentSince !== null && now - silentSince >= SILENCE_REARM_MS;
      const next = outro || quiet
        ? previous?.index === -1 && previous.isEmpty
          ? previous
          : { index: -1, startedAtMs: now, isEmpty: true }
        : scheduleLine(lines, positionMs, beatRef.current, now, previous);
      const pastOutro = outro && reportsOutro;
      // The lyrics are over (the last line has had its tail): told to the
      // follower, never shown. Like the outro, only for the recognized song.
      const lyricsOver = reportsOutro && isPastLastLine(lines, positionMs);
      // Its own state, so its edge does not rebuild the schedule (and with it
      // the stage's source) while the line on stage stays the same.
      if (afterLyricsRef.current !== lyricsOver) {
        afterLyricsRef.current = lyricsOver;
        setAfterLyrics(lyricsOver);
      }
      // The intro before the first line is index −1 too, but the song goes
      // on there: only the outro and a quiet room end it.
      const goesOn = !(outro || quiet);
      const lineChanged = !sameLine(previous, next);
      if (!lineChanged && pastOutroRef.current === pastOutro && goesOnRef.current === goesOn) return;
      previousRef.current = next;
      pastOutroRef.current = pastOutro;
      goesOnRef.current = goesOn;
      setSchedule({ lines, line: next, pastOutro, goesOn });
      if (lineChanged) setNowMonotonicMs(now);
    };
    // Tick at once so a start, a seek or a re-recognition lands without
    // waiting for the interval.
    tick();
    const id = setInterval(tick, SCHEDULER_INTERVAL_MS);
    return () => clearInterval(id);
  }, [active, fixtureAnchor, paused, lines, timedAnchor]);

  // The schedule is state the effect above sets after the render, so for the
  // one render in which the lines change it still belongs to the previous
  // song. A stale schedule counts as none (the stage is idle until the
  // scheduler's first tick, as it is for a first recognition), never as the
  // previous song's line index applied to the new lines.
  const current = schedule !== null && schedule.lines === lines ? schedule : null;

  // The recognition drop (design spec §7): fires once when a song is confirmed,
  // i.e. when the recognized track (synced or not: a song without lyrics is
  // still a new song on stage) is a new trackId. A re-anchor of the same
  // trackId (re-recognition of the same song, or the same song coming back
  // after a miss) does not fire; neither does a result → idle. The fixture
  // starting counts as a confirmation so the drop can be seen in Expo Go;
  // the fixture stopping does not.
  const [dropAtMs, setDropAtMs] = useState<number | null>(null);
  // The recognized trackId this effect has seen. A song without synced lyrics
  // takes the stage only from the render after the drop fires for it, so the
  // render in which its result arrives is still idle: that is the render the
  // stage takes its scattering idle glyphs from (a synced song gets the same
  // idle render for free, because its first scheduled line also lands a
  // render later).
  const [confirmedTrackId, setConfirmedTrackId] = useState<string | null>(null);
  const lastRecognizedRef = useRef<string | null>(null);
  const fixtureWasActiveRef = useRef(false);
  useEffect(() => {
    const fixtureStarted = active && !fixtureWasActiveRef.current;
    fixtureWasActiveRef.current = active;
    const newSong = namedTrackId !== null && namedTrackId !== lastRecognizedRef.current;
    if (namedTrackId !== null) lastRecognizedRef.current = namedTrackId;
    setConfirmedTrackId(namedTrackId);
    if (fixtureStarted || (newSong && !active)) {
      setDropAtMs(performance.now());
      // A new song starts its energy distribution from nothing (a re-anchor
      // of the same song keeps it).
      profileRef.current?.reset();
    }
  }, [active, namedTrackId]);

  // A re-anchored result keeps its lines and track, so neither is rebuilt.
  const recognizedTrack = useMemo<IdleTrack>(
    () => (title === null || artist === null ? null : { title, artist }),
    [title, artist],
  );
  // The direction of the recognized song. Without lines (no synced lyrics)
  // the rules still give it a palette and texture, drawn from the seed, so a
  // song the stage cannot follow still changes the room's colour.
  const recognizedDirection = useMemo<SongDirection | null>(
    () =>
      title === null || artist === null
        ? null
        : directSongByRules(
            timedLines?.map((l) => l.text) ?? [],
            `${artist}/${title}`,
          ),
    [timedLines, artist, title],
  );
  const fixtureDirection = playback.direction;

  // The song's visualizer pattern (design spec §9.1, §9.4 decided 2026-11-16).
  // A confirmed song (a new trackId, or the fixture starting) is watched until
  // its observer has heard enough (selectPattern.ts), unless the book already
  // has its key: then that key, at once, so recognizing the same song again,
  // in this session or after a restart, gives the same pattern. Only the key
  // goes into the book. The fixture's choice lasts the session only. A song
  // the observer gave up on (rules version 4) shows the seed's fallback key
  // but neither the book nor the fixture keeps it: it is observed again the
  // next time it is confirmed.
  const patternId = active ? FIXTURE_PATTERN_ID : namedTrackId;
  const patternSeed = active
    ? `${FIXTURE_TRACK!.artist}/${FIXTURE_TRACK!.title}`
    : artist !== null && title !== null
      ? `${artist}/${title}`
      : null;
  // `summary` is what an observed key was chosen from (for the development
  // readout only, never stored); null for a key recalled from memory.
  const [chosen, setChosen] = useState<{
    id: string;
    key: VisualizerKey;
    summary: AcousticSummary | null;
    fallback?: true;
  } | null>(null);
  const fixturePatternRef = useRef<{ key: VisualizerKey; summary: AcousticSummary } | null>(null);
  chooseRef.current = (id, key, summary, fallback) => {
    if (fallback) {
      setChosen({ id, key, summary, fallback: true });
      return;
    }
    if (id === FIXTURE_PATTERN_ID) fixturePatternRef.current = { key, summary };
    else book.remember(id, key);
    setChosen({ id, key, summary });
  };
  useEffect(() => {
    watchRef.current = null;
    if (patternId === null || patternSeed === null) return undefined;
    const fixture = patternId === FIXTURE_PATTERN_ID;
    const fixtureChoice = fixture ? fixturePatternRef.current : null;
    if (fixtureChoice !== null) {
      setChosen({ id: patternId, ...fixtureChoice });
      return undefined;
    }
    const known = fixture ? undefined : book.recall(patternId);
    if (known !== undefined) {
      setChosen({ id: patternId, key: known, summary: null });
      return undefined;
    }
    const watch = { id: patternId, observer: createPatternObserver(patternSeed) };
    watchRef.current = watch;
    if (fixture) return undefined;
    // The stored keys may still be on their way: a song found there stops watching.
    let live = true;
    void book.ready.then(() => {
      if (!live || watchRef.current !== watch) return;
      const stored = book.recall(patternId);
      if (stored === undefined) return;
      watchRef.current = null;
      setChosen({ id: patternId, key: stored, summary: null });
    });
    return () => {
      live = false;
    };
  }, [book, patternId, patternSeed]);
  const songChoice = chosen !== null && chosen.id === patternId ? chosen : null;
  const songPattern = songChoice?.key ?? null;
  const patternReading = useMemo<PatternReading | null>(
    () =>
      songChoice === null
        ? null
        : songChoice.fallback
          ? { key: songChoice.key, version: PATTERN_RULES_VERSION, summary: songChoice.summary, fallback: true }
          : { key: songChoice.key, version: PATTERN_RULES_VERSION, summary: songChoice.summary },
    [songChoice],
  );

  const source = useMemo<StageSource>(() => {
    if (current !== null && active) {
      return {
        kind: 'synced',
        lines: FIXTURE_LINES,
        direction: fixtureDirection,
        scheduled: current.line,
        track: FIXTURE_TRACK,
        dropAtMs,
        pattern: songPattern,
        interlude: current.line.isEmpty && current.goesOn,
      };
    }
    if (current !== null && timedLines !== null && recognizedDirection !== null) {
      return {
        kind: 'synced',
        lines: timedLines,
        direction: recognizedDirection,
        scheduled: current.line,
        track: recognizedTrack,
        dropAtMs,
        pattern: songPattern,
        interlude: current.line.isEmpty && current.goesOn,
      };
    }
    // The nameplate (and the lyric sheet) waits for the drop effect to have
    // seen the track (see confirmedTrackId), and never shows under the
    // fixture: while the fixture is active but its first tick is pending the
    // stage stays idle, as it does before a recognized song's first line. In
    // a room quiet for SILENCE_REARM_MS it gives way to idle (with the
    // track's caption), as a synced line does, and comes back when sound
    // does: the song is still the one recognized, so there is no new drop.
    if (
      !active &&
      !roomQuiet &&
      confirmedTrackId === namedTrackId &&
      recognizedTrack !== null &&
      recognizedDirection !== null
    ) {
      if (printablePlain !== null) {
        return {
          kind: 'plain',
          track: recognizedTrack,
          direction: recognizedDirection,
          text: printablePlain,
          dropAtMs,
          pattern: songPattern,
        };
      }
      if (unsyncedKind !== null) {
        return {
          kind: 'unsynced',
          track: recognizedTrack,
          direction: recognizedDirection,
          reason: unsyncedKind,
          dropAtMs,
          pattern: songPattern,
        };
      }
    }
    return { kind: 'idle', direction: recognizedDirection, track: recognizedTrack };
  }, [
    active,
    confirmedTrackId,
    current,
    dropAtMs,
    fixtureDirection,
    namedTrackId,
    printablePlain,
    recognizedDirection,
    recognizedTrack,
    roomQuiet,
    songPattern,
    timedLines,
    unsyncedKind,
  ]);

  // The line on stage is chorus-like (`accent`, spec §4): the surge's lyric side.
  accentLineRef.current =
    source.kind === 'synced' &&
    !source.scheduled.isEmpty &&
    (source.direction.lines[source.scheduled.index]?.accent ?? false);

  return {
    source,
    beat,
    beatValues,
    nowMonotonicMs,
    pastOutro: current?.pastOutro ?? false,
    afterLyrics: current !== null && afterLyrics,
    shiftCount,
    patternReading,
  };
}
