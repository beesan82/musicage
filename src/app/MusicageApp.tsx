import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { SafeAreaView } from 'react-native-safe-area-context';

import type { ListeningStatus } from '../audio/types';
import { useEar } from '../audio/useEar';
import { BackgroundStrip } from '../components/BackgroundStrip';
import { GuessBar } from '../components/GuessBar';
import { ListeningControls } from '../components/ListeningControls';
import { MuseScoreSheet } from '../components/MuseScoreSheet';
import { MuseStageBar } from '../components/MuseStageBar';
import { OffsetDial, OffsetReadout } from '../components/OffsetDial';
import { RecognitionControls } from '../components/RecognitionControls';
import { SettingsSheet } from '../components/SettingsSheet';
import { FixtureControl } from '../dev/fixture/FixtureControl';
import { useFixturePlayback } from '../dev/fixture/useFixturePlayback';
import { DEFAULT_PALETTE } from '../direction/types';
import { useBurnInDrift } from '../display/useBurnInDrift';
import { useKeepScreenOn } from '../display/useKeepScreenOn';
import { RECOGNITION_COPY } from '../recognition/recognitionCopy';
import { museLines } from '../preview/museCopy';
import type { MuseSong } from '../preview/musePrompt';
import type { MuseScore } from '../preview/museScore';
import { songKeyOf } from '../preview/museScoreStore';
import { previewLines } from '../preview/previewCopy';
import { useMuseLink } from '../preview/useMuseLink';
import { useMuseScore } from '../preview/useMuseScore';
import { useMuseStage } from '../preview/useMuseStage';
import { usePreviewDecisions } from '../preview/usePreviewDecisions';
import { useSongGuess } from '../preview/useSongGuess';
import { createSongFollower } from '../recognition/songFollow';
import { lastSyncText, syncReportText } from '../recognition/syncReport';
import type { RecognitionPhase } from '../recognition/types';
import { useEarRecognition } from '../recognition/useEarRecognition';
import type { Intensity } from '../settings/intensity';
import { usePatternDeck } from '../settings/usePatternDeck';
import { useSettings } from '../settings/useSettings';
import { chromeFont, chromeTheme, withAlpha } from '../theme/chrome';
import type { ChromeFonts, ChromeTheme } from '../theme/chrome';
import { RADIUS, SPACE, TYPE } from '../theme/tokens';
import { LyricStage } from '../typesetting/LyricStage';
import type { StageSource } from '../typesetting/LyricStage';
import { fixedPatternOf } from '../visualizer/patternChoice';
import type { PatternChoice } from '../visualizer/patternChoice';
import { DEFAULT_PATTERN, SHEET_PATTERN, VISUALIZER_PLACE } from '../visualizer/patterns';
import type { VisualizerKey } from '../visualizer/patterns';
import { useLyricOffset } from './useLyricOffset';
import { useStageSource } from './useStageSource';
import { useSyncNotice } from './useSyncNotice';
import { CONTROLS_HOLD_MS, CONTROLS_LEAVE_MS, useTransientControls } from './useTransientControls';

interface MusicageAppProps {
  reducedMotion?: boolean;
  /** The bundled gothic once `App` has loaded it; the system font until then. */
  chromeFonts?: ChromeFonts;
  /** How long the controls stay after the last touch (tests shorten it). */
  controlsHoldMs?: number;
}

/** The controls' fade-in, in ms (none under reduced motion). */
const CONTROLS_ENTER_MS = 180;

const NO_FONTS: ChromeFonts = {};

/** The fixture among the songs the preview mode chooses for. */
const FIXTURE_SONG_KEY = 'fixture';

const OWN_FOOT_COPY = '時計と歌詞カードの画面では、この背景は出ません。';
/** `subtle` draws no back pattern (design spec §9.1). */
const SUBTLE_BACKGROUND_COPY = '演出の強さが「控えめ」の間、この背景は出ません。';

/**
 * Whether the song's pattern is the stage's own (design spec §9.1). The clock
 * and the lyric sheet keep their own row at the foot: a back pattern picked
 * there lies under it (2027-01-02), a foot pattern picked there does not show.
 */
function showsSongPattern(source: StageSource): boolean {
  switch (source.kind) {
    case 'unsynced':
      return true;
    case 'synced':
      return !source.scheduled.isEmpty || source.interlude === true;
    default:
      return false;
  }
}

/** The row the clock or the lyric sheet keeps at the foot. */
function ownFoot(source: StageSource): VisualizerKey {
  return source.kind === 'plain' ? SHEET_PATTERN : DEFAULT_PATTERN;
}

/** Why the background the owner fixed is not in view, or null while it is (or none is fixed). */
function backgroundNote(source: StageSource, fixed: VisualizerKey | null, intensity: Intensity): string | null {
  if (fixed === null) return null;
  if (VISUALIZER_PLACE[fixed] === 'back') return intensity === 'subtle' ? SUBTLE_BACKGROUND_COPY : null;
  return showsSongPattern(source) || fixed === ownFoot(source) ? null : OWN_FOOT_COPY;
}

type StatusMark = 'hollow' | 'filled' | 'ringed';

/** Idle (and a stopped or failed mic) is hollow, listening is filled, a match in progress is ringed. */
function statusMark(status: ListeningStatus, phase: RecognitionPhase): StatusMark {
  if (phase === 'listening' || phase === 'resolving_lyrics') return 'ringed';
  return status === 'listening' ? 'filled' : 'hollow';
}

/** A still 6px dot in the spot colour. It never blinks. */
function StatusDot({ mark, theme }: { mark: StatusMark; theme: ChromeTheme }) {
  return (
    <View
      style={[styles.statusRing, mark === 'ringed' ? { borderColor: theme.accent } : null]}
      testID={`status-dot-${mark}`}
    >
      <View
        style={[
          styles.statusDot,
          mark === 'hollow'
            ? { borderColor: theme.accent, borderWidth: 1 }
            : { backgroundColor: theme.accent },
        ]}
      />
    </View>
  );
}

/** `retrying`: nothing found so far, and the app will listen again by itself. */
function statusLabel(status: ListeningStatus, phase: RecognitionPhase, retrying: boolean): string {
  if (phase === 'listening') return 'MATCHING';
  if (phase === 'resolving_lyrics') return 'LYRICS';
  if (retrying) return 'RETRYING';
  switch (status) {
    case 'listening':
      return 'LISTENING';
    case 'denied':
      return 'MIC OFF';
    case 'error':
      return 'MIC ERROR';
    default:
      return 'IDLE';
  }
}

export function MusicageApp({
  reducedMotion = false,
  chromeFonts = NO_FONTS,
  controlsHoldMs = CONTROLS_HOLD_MS,
}: MusicageAppProps) {
  const ear = useEar();
  const recognition = useEarRecognition(ear.recognizer, ear.status);
  const { settings, ready, update } = useSettings();
  const [settingsVisible, setSettingsVisible] = useState(false);
  // The controls are not part of the object at rest (design spec §10.2): the
  // stage sits next to a record with nothing but the picture and the words.
  // A tap on the stage brings them up; they leave by themselves a few seconds
  // after the last touch (not while the settings sheet is open).
  // A finger resting on the timing dial keeps them too.
  const [dialHeld, setDialHeld] = useState(false);
  // The Muse staging log being read, as it was when it was opened.
  const [museLog, setMuseLog] = useState<{ score: MuseScore; adjusted: boolean } | null>(null);
  const controls = useTransientControls({
    holdMs: controlsHoldMs,
    leaveMs: reducedMotion ? 0 : CONTROLS_LEAVE_MS,
    pinned: settingsVisible || dialHeld || museLog !== null,
  });
  const { keep: keepControls } = controls;
  const controlsShown = controls.phase === 'shown';
  const controlsOpacity = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (controls.phase === 'hidden') {
      controlsOpacity.setValue(0);
      return undefined;
    }
    // Under reduced motion there is no fade (and no `leaving` phase).
    if (reducedMotion) return undefined;
    const toValue = controls.phase === 'shown' ? 1 : 0;
    const fade = Animated.timing(controlsOpacity, {
      toValue,
      duration: toValue === 1 ? CONTROLS_ENTER_MS : CONTROLS_LEAVE_MS,
      useNativeDriver: true,
    });
    fade.start();
    return () => fade.stop();
  }, [controls.phase, controlsOpacity, reducedMotion]);
  const playback = useFixturePlayback();
  const { phase, result } = recognition.state;
  const { report } = recognition;
  const reportIsNews = useSyncNotice(report);
  const songId = result !== null && result.kind !== 'not_recognized' ? result.track.trackId : null;
  const [lyricOffsetMs, setLyricOffsetMs] = useLyricOffset(songId, recognition.manualSyncs);
  const fixedPattern = fixedPatternOf(settings.pattern);
  // The pattern on stage as the stage reports it: a draw waits for the next
  // line, so the source alone does not tell what is in view.
  const [shownPattern, setShownPattern] = useState<VisualizerKey | null>(null);
  const patternDeck = usePatternDeck();
  const stage = useStageSource({
    earStream: ear.earStream,
    status: ear.status,
    playback,
    result,
    patternDeck,
    fixedPattern,
    intensity: settings.intensity,
    lyricOffsetMs,
  });
  // The Muse staging (design spec §12): one score a song, laid over the source.
  // Not for the fixture. A re-anchor keeps the lines, so the song stays one.
  // The preview mode's own switch is over this one and Decisions' below.
  const museOn = ready && settings.previewMaster && settings.museMode;
  const museLink = useMuseLink(museOn);
  const timed = !playback.active && result?.kind === 'timestamped' ? result : null;
  const timedTrack = timed?.track ?? null;
  const timedLines = timed?.lines ?? null;
  const museSong = useMemo<MuseSong | null>(
    () =>
      timedTrack === null || timedLines === null
        ? null
        : { key: songKeyOf(timedTrack), track: timedTrack, lines: timedLines },
    [timedLines, timedTrack],
  );
  // A song ShazamKit does not find (design spec §13): while the app goes on
  // listening for it by itself, Muse may name one guess, and a tap takes it. It
  // ends the moment ShazamKit has an answer. Muse takes one question at a time,
  // so this one and the staging score wait for each other.
  const scoreAskingRef = useRef(false);
  const songGuess = useSongGuess({
    enabled:
      museOn &&
      settings.autoRecognize &&
      ear.kind === 'native' &&
      ear.status === 'listening' &&
      songId === null &&
      phase !== 'resolving_lyrics' &&
      !playback.active,
    phase,
    message: recognition.state.message,
    link: museLink,
    scoreAskingRef,
    recognizer: ear.recognizer,
    earStream: ear.earStream,
    beat: stage.beat,
  });
  const muse = useMuseScore({
    enabled: museOn,
    song: museSong,
    untimed: !playback.active && songId !== null && timed === null,
    link: museLink,
    held: songGuess.asking,
  });
  scoreAskingRef.current = muse.asking;
  const museReady = muse.state.kind === 'ready' ? muse.state : null;
  const museStage = useMuseStage({
    source: stage.source,
    score: muse.view === 'ai' ? (museReady?.score ?? null) : null,
    lines: timedLines,
    fixedPattern,
  });
  const { applied: museApplied, pattern: musePattern } = museStage;
  const museOnStage =
    museApplied === null || musePattern === null
      ? null
      : { pattern: musePattern, themed: museApplied.theme !== null && museApplied.theme.kind !== 'none' };
  // The preview mode (design spec §11): Decisions' choice goes on stage in
  // place of the song's draw, and its judgement of the moment says how hard the
  // stage answers. Everything behind the draw stays as it is.
  const preview = usePreviewDecisions({
    // The defaults stand in until the stored settings have loaded.
    enabled: ready && settings.previewMaster && settings.previewMode,
    token: settings.bridgeToken,
    songKey: playback.active ? FIXTURE_SONG_KEY : songId,
    fixedPattern,
    intensity: settings.intensity,
    earStream: ear.earStream,
    beat: stage.beat,
    source: stage.source,
    onSongStage: showsSongPattern(stage.source),
    reading: stage.patternReading,
    // A score on stage has the background; Decisions goes on judging the moment.
    muse: museOnStage,
  });
  const previewPattern = preview.pattern;
  const source = useMemo<StageSource>(
    () =>
      previewPattern === null || museStage.source.kind === 'idle'
        ? museStage.source
        : { ...museStage.source, pattern: previewPattern },
    [museStage.source, previewPattern],
  );
  const wanted = museStage.pattern;
  const museText = museLines(
    muse.state,
    muse.view,
    wanted === null
      ? null
      : {
          wanted,
          fixed: fixedPattern,
          leftOut: settings.intensity === 'subtle' && VISUALIZER_PLACE[wanted] === 'back',
          pending: showsSongPattern(source) && shownPattern !== null && shownPattern !== wanted,
        },
  );
  const previewText = previewLines(
    preview.status,
    stage.patternReading?.key ?? null,
    shownPattern,
    preview.momentStatus,
  );
  // Always-on object manners: no sleep while listening, and a slow wander of
  // the text layer so an OLED does not burn the stage and wordmark in.
  useKeepScreenOn(ear.status === 'listening');
  const drift = useBurnInDrift(reducedMotion);
  // The chrome is printed in the stage's palette. Keyed on the colours, not
  // the palette object, so it is rebuilt only when the song's colours change.
  const palette = source.direction?.palette ?? DEFAULT_PALETTE;
  const { background, ink, accent } = palette;
  const theme = useMemo(
    () => chromeTheme({ background, ink, accent }, chromeFonts),
    [background, ink, accent, chromeFonts],
  );

  useEffect(() => {
    void ear.start();
  }, [ear.start]);

  // Following the music without a touch (design spec §10.1): sound returning
  // after silence, the song's clock running past its outro, and the signs of
  // a song change while a song is on stage (a short gap, a sustained change
  // of the sound, sound going on after the lyrics) ask ShazamKit again. The
  // follower only decides when to ask: the stage keeps the song it has until
  // a new answer is confirmed. The beat is published at most every 60 ms (and
  // on pulse heads), so this runs at that rate, not per audio frame. Only a
  // listening native ear can be matched.
  //
  // With no sign at all (one track following another with no gap and a
  // similar sound) the follower still asks on its patrol. It tells an
  // answered match from an unanswered one by this count: every answer puts a
  // new `result` object in the recognition state (also the same song,
  // re-anchored), a timeout or a failure keeps the one it had.
  //
  // With no song found yet it keeps searching for as long as there is sound.
  const followerRef = useRef(createSongFollower());
  const handledResumeRef = useRef(0);
  const answersRef = useRef({ result, count: 0 });
  if (answersRef.current.result !== result) {
    answersRef.current = { result, count: answersRef.current.count + 1 };
  }
  const autoInputRef = useRef({ recognition, settings, ready, ear, result, phase });
  autoInputRef.current = { recognition, settings, ready, ear, result, phase };
  useEffect(() => {
    const { recognition: current, settings: s, ready: loaded, ear: e, result: r, phase: p } =
      autoInputRef.current;
    const resumed = loaded && e.longResumeCount !== handledResumeRef.current && e.status === 'listening';
    if (loaded && (!s.autoRecognize || resumed)) handledResumeRef.current = e.longResumeCount;
    const cue = followerRef.current.push({
      resumed,
      nowMs: performance.now(),
      silence: stage.beat.silence,
      energy: stage.beat.energy,
      pastOutro: stage.pastOutro,
      afterLyrics: stage.afterLyrics,
      shiftCount: stage.shiftCount,
      trackId: r !== null && r.kind !== 'not_recognized' ? r.track.trackId : null,
      answers: answersRef.current.count,
      recognizing: p === 'listening' || p === 'resolving_lyrics',
      // The default (on) must not fire before a stored "off" has loaded.
      enabled: loaded && s.autoRecognize && e.kind === 'native' && e.status === 'listening',
    });
    if (cue !== null) current.recognize('auto');
  }, [stage.beat, stage.pastOutro, stage.afterLyrics, stage.shiftCount, phase, ready, settings.autoRecognize, ear.status, ear.longResumeCount]);

  // The last match found nothing and the follower will ask again: said on the
  // stage's face too. In a silent room it waits for sound, which is LISTENING.
  const retrying =
    ready &&
    settings.autoRecognize &&
    ear.kind === 'native' &&
    ear.status === 'listening' &&
    phase === 'idle' &&
    songId === null &&
    recognition.state.message !== null &&
    !stage.beat.silence;

  // An update before the stored settings load would be overwritten by them.
  const toggleAutoRecognize = useCallback(
    (next: boolean) => {
      if (!ready) return;
      void update({ autoRecognize: next });
    },
    [ready, update],
  );
  const selectPattern = useCallback(
    (next: PatternChoice) => {
      keepControls();
      if (!ready) return;
      void update({ pattern: next });
    },
    [keepControls, ready, update],
  );
  // The strip is unmounted with the controls; it comes back where it was left.
  // Scrolling it counts as a touch, so it does not leave under the finger.
  const stripOffsetRef = useRef(0);
  const stripScrolled = useCallback(
    (offset: number) => {
      stripOffsetRef.current = offset;
      keepControls();
    },
    [keepControls],
  );
  const selectIntensity = useCallback(
    (next: Intensity) => {
      if (!ready) return;
      void update({ intensity: next });
    },
    [ready, update],
  );

  // Only its own value: the two switches under it and the tokens stay as they are.
  const togglePreview = useCallback(
    (next: boolean) => {
      if (!ready) return;
      void update({ previewMaster: next });
    },
    [ready, update],
  );
  const toggleDecisions = useCallback(
    (next: boolean) => {
      if (!ready) return;
      void update({ previewMode: next });
    },
    [ready, update],
  );
  const saveToken = useCallback(
    (next: string) => {
      if (!ready) return;
      void update({ bridgeToken: next });
    },
    [ready, update],
  );

  const toggleMuse = useCallback(
    (next: boolean) => {
      if (!ready) return;
      void update({ museMode: next });
    },
    [ready, update],
  );

  const turnDial = useCallback(
    (next: number) => {
      keepControls();
      setLyricOffsetMs(next);
    },
    [keepControls, setLyricOffsetMs],
  );

  const note = backgroundNote(stage.source, fixedPattern, settings.intensity);
  // The dial moves synced lyrics only, and not the fixture's. While another
  // song's lyrics are on their way there is nothing left to adjust.
  const dialShown =
    stage.source.kind === 'synced' && !playback.active && phase !== 'resolving_lyrics';
  // What came of the last press (design spec §10.3): on its own for a few
  // seconds, also once the controls are gone; after that, with the controls.
  const syncLine =
    report === null
      ? null
      : reportIsNews
        ? syncReportText(report)
        : controlsShown
          ? lastSyncText(report)
          : null;

  return (
    <View style={styles.root} testID="musicage-root">
      <Pressable
        accessibilityLabel={controlsShown ? '操作を隠す' : '操作を表示'}
        accessibilityRole="button"
        onPress={controls.toggle}
        style={styles.fill}
        testID="immersive-toggle"
      />
      <Animated.View
        pointerEvents="box-none"
        style={[styles.fill, drift]}
        testID="text-layer"
      >
        {/* Full-screen and untouchable: taps on the empty stage reach the toggle below. */}
        <View pointerEvents="none" style={styles.fill}>
          <LyricStage
            beat={stage.beat}
            beatValues={stage.beatValues}
            fixedPattern={fixedPattern}
            intensity={settings.intensity}
            moment={preview.moment}
            nowMonotonicMs={stage.nowMonotonicMs}
            onPatternShown={setShownPattern}
            reducedMotion={reducedMotion}
            source={source}
          />
        </View>
        <SafeAreaView pointerEvents="box-none" style={styles.safeArea}>
          <View pointerEvents="none" style={styles.wordmarkRow}>
            <Text
              style={[styles.wordmark, chromeFont(theme, 'bold'), { color: withAlpha(theme.ink, 0.85) }]}
              testID="wordmark"
            >
              MUSICAGE
            </Text>
            <View style={styles.statusGroup}>
              <StatusDot mark={statusMark(ear.status, phase)} theme={theme} />
              <Text style={[styles.status, chromeFont(theme, 'regular'), { color: theme.inkMuted }]}>
                {statusLabel(ear.status, phase, retrying)}
              </Text>
            </View>
          </View>
          <View pointerEvents="box-none" style={styles.content}>
            {songGuess.candidate === null ? null : (
              <GuessBar
                guess={songGuess.candidate}
                onConfirm={() => {
                  keepControls();
                  if (songGuess.candidate !== null) recognition.adopt(songGuess.candidate);
                }}
                onReject={() => {
                  keepControls();
                  songGuess.reject();
                }}
                theme={theme}
              />
            )}
            {/* Also with the controls gone: the mode is there to see who chose what. */}
            {previewText.length === 0 ? null : (
              <View pointerEvents="none" style={[styles.syncLine, { backgroundColor: theme.scrim }]}>
                {previewText.map((line, i) => (
                  <Text
                    key={i}
                    style={[styles.syncText, chromeFont(theme, 'regular'), { color: theme.inkMuted }]}
                    testID={`preview-line-${i}`}
                  >
                    {line}
                  </Text>
                ))}
              </View>
            )}
            <MuseStageBar
              control={muse}
              controlsShown={controlsShown}
              lines={museText}
              onOpenLog={() => {
                if (museReady !== null) setMuseLog({ score: museReady.score, adjusted: museReady.adjusted });
              }}
              onTouch={keepControls}
              theme={theme}
            />
            {syncLine === null ? null : (
              <View pointerEvents="none" style={[styles.syncLine, { backgroundColor: theme.scrim }]}>
                <Text
                  style={[styles.syncText, chromeFont(theme, 'regular'), { color: theme.ink }]}
                  testID="sync-line"
                >
                  {syncLine}
                </Text>
              </View>
            )}
            {controls.phase === 'hidden' ? null : (
              <Animated.View
                pointerEvents={controlsShown ? 'auto' : 'none'}
                style={[styles.controlsStack, { opacity: reducedMotion ? 1 : controlsOpacity }]}
                testID="controls-stack"
              >
                <View pointerEvents="box-none" style={styles.controlsRow}>
                  <View pointerEvents="box-none" style={styles.controlsColumn}>
                    {dialShown ? <OffsetReadout theme={theme} value={lyricOffsetMs} /> : null}
                    <RecognitionControls
                      messageShown={
                        report?.status === 'failed' &&
                        RECOGNITION_COPY[report.reason] === recognition.state.message
                      }
                      onOpenSettings={() => {
                        controls.keep();
                        setSettingsVisible(true);
                      }}
                      onRecognize={() => {
                        controls.keep();
                        recognition.recognize('manual');
                      }}
                      pressed={report?.status === 'listening'}
                      retrying={retrying}
                      state={recognition.state}
                      theme={theme}
                    />
                    {/* Only when the ear is not running: there is no stop control. */}
                    <ListeningControls
                      errorMessage={ear.errorMessage}
                      onRetry={() => {
                        controls.keep();
                        void ear.retry();
                      }}
                      onStart={() => {
                        controls.keep();
                        void ear.start();
                      }}
                      status={ear.status}
                      theme={theme}
                    />
                  </View>
                  {dialShown ? (
                    <OffsetDial
                      onChange={turnDial}
                      onHold={setDialHeld}
                      theme={theme}
                      value={lyricOffsetMs}
                    />
                  ) : null}
                </View>
                <View style={styles.backgroundPicker}>
                  {note === null ? null : (
                    <Text
                      style={[styles.stripNote, chromeFont(theme, 'regular'), { color: theme.inkMuted }]}
                      testID="background-note"
                    >
                      {note}
                    </Text>
                  )}
                  <BackgroundStrip
                    choice={settings.pattern}
                    offsetRef={stripOffsetRef}
                    onScrolled={stripScrolled}
                    onSelect={selectPattern}
                    shown={shownPattern}
                    theme={theme}
                  />
                </View>
              </Animated.View>
            )}
          </View>
        </SafeAreaView>
      </Animated.View>
      <SafeAreaView pointerEvents="box-none" style={styles.fill}>
        <FixtureControl playback={playback} theme={theme} />
      </SafeAreaView>
      {museLog === null ? null : (
        <MuseScoreSheet
          adjusted={museLog.adjusted}
          onClose={() => setMuseLog(null)}
          score={museLog.score}
          theme={theme}
          visible
        />
      )}
      <SettingsSheet
        museLink={museLink}
        onClose={() => setSettingsVisible(false)}
        onSaveToken={saveToken}
        onSelectIntensity={selectIntensity}
        onToggleAutoRecognize={toggleAutoRecognize}
        onToggleDecisions={toggleDecisions}
        onToggleMuse={toggleMuse}
        onTogglePreview={togglePreview}
        patternReading={__DEV__ ? stage.patternReading : undefined}
        settings={settings}
        theme={theme}
        visible={settingsVisible}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: DEFAULT_PALETTE.background,
  },
  fill: {
    ...StyleSheet.absoluteFill,
  },
  safeArea: {
    flex: 1,
  },
  // The stage keeps 28pt clear for this row and 130pt for the controls
  // (typesetting/layout.ts). This row is 8 + 20 = 28; the button row, its gap,
  // the background strip and the foot are 44 + 8 + 68 + 8 = 128. The timing
  // dial and the sync line go above that, over the stage.
  wordmarkRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: SPACE.lg,
    paddingTop: SPACE.xs,
  },
  wordmark: {
    ...TYPE.note,
    letterSpacing: 5,
  },
  statusGroup: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: SPACE.xxs,
  },
  // A fixed 10px box, so the word does not shift when the ring appears.
  statusRing: {
    alignItems: 'center',
    borderColor: 'transparent',
    borderRadius: 5,
    borderWidth: 1,
    height: 10,
    justifyContent: 'center',
    width: 10,
  },
  statusDot: {
    borderRadius: 3,
    height: 6,
    width: 6,
  },
  status: {
    ...TYPE.note,
    letterSpacing: 2.5,
  },
  content: {
    flex: 1,
    gap: SPACE.xs,
    justifyContent: 'flex-end',
    paddingBottom: SPACE.xs,
    paddingHorizontal: SPACE.lg,
  },
  controlsStack: {
    alignItems: 'flex-start',
    gap: SPACE.xs,
  },
  // The dial stands 44pt higher than the buttons, over the stage's right foot.
  controlsRow: {
    alignItems: 'flex-end',
    alignSelf: 'stretch',
    flexDirection: 'row',
    gap: SPACE.xs,
  },
  controlsColumn: {
    alignItems: 'flex-start',
    flex: 1,
    gap: SPACE.xs,
  },
  syncLine: {
    alignSelf: 'flex-start',
    borderRadius: RADIUS.control,
    paddingHorizontal: SPACE.xs,
  },
  syncText: {
    ...TYPE.note,
  },
  // Out to both edges of the screen, past the controls' side margins.
  backgroundPicker: {
    alignSelf: 'stretch',
    gap: SPACE.xs,
    marginHorizontal: -SPACE.lg,
  },
  stripNote: {
    ...TYPE.note,
    paddingHorizontal: SPACE.lg,
  },
});
