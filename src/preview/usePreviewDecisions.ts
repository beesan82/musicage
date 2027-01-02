import { useEffect, useMemo, useRef, useState } from 'react';

import type { EarStream } from '../audio/earStream';
import type { BeatState } from '../beat/types';
import { lineTraitsOf } from '../direction/lineTraits';
import type { Intensity } from '../settings/intensity';
import type { StageSource } from '../typesetting/LyricStage';
import type { StageMoment } from '../typesetting/stageForce';
import type { PatternReading } from '../visualizer/patternReading';
import type { VisualizerKey } from '../visualizer/patterns';
import { createPatternObserver, levelDb } from '../visualizer/selectPattern';
import type { AcousticSummary } from '../visualizer/selectPattern';
import { buildDecisionRequest, momentOf, pickCandidates, QUESTION_KEY, RECENT_MAX } from './decisionRequest';
import type { MomentQuestion } from './decisionRequest';
import { decide } from './decisionsClient';
import type { DecisionFailure } from './decisionsClient';
import { backoffAfter, callDue, logCall, MOMENT_HOLD_MS, NO_BACKOFF, NO_CALLS } from './decisionSchedule';
import type { Backoff, CallLog } from './decisionSchedule';
import type { MomentStatus, PreviewStatus } from './previewCopy';
import { NO_MOMENT, songMoment } from './songMoment';

/** How often the hook looks whether a question is due, ms. */
export const PREVIEW_TICK_MS = 1_000;

export interface PreviewDecisionsInput {
  /** The setting; off, the hook does nothing. */
  enabled: boolean;
  token: string;
  /** The song on stage (its id stays on the device); null without one. */
  songKey: string | null;
  fixedPattern: VisualizerKey | null;
  intensity: Intensity;
  earStream: EarStream;
  beat: BeatState;
  source: StageSource;
  /** Whether the stage draws the song's pattern now. */
  onSongStage: boolean;
  /** The device's own draw for the song: the fallback, and what Decisions is compared with. */
  reading: PatternReading | null;
  /**
   * The Muse staging on stage (design spec §12), which has the background: it is
   * not asked about, and the last answer waits. The moment still is, with the
   * theme's own question when the score has one. Null without such a staging.
   */
  muse?: { pattern: VisualizerKey; themed: boolean } | null;
}

export interface PreviewDecisions {
  /** The pattern to show in place of the device's draw; null leaves the draw. */
  pattern: VisualizerKey | null;
  /** The judgement of the moment for the stage; null leaves the device's own strength. */
  moment: StageMoment | null;
  status: PreviewStatus;
  momentStatus: MomentStatus;
}

type Answer = { songKey: string } & (
  | { ok: true; key: VisualizerKey; confidence: number; elapsedMs: number }
  | { ok: false; reason: DecisionFailure }
);

type Judgement = { songKey: string } & (
  | { ok: true; moment: StageMoment; atMs: number }
  | { ok: false; reason: DecisionFailure }
);

/** How long the synced lyrics go on from now, ms; null without them. */
function lyricsLeftMs(source: StageSource, nowMs: number): number | null {
  if (source.kind !== 'synced') return null;
  const { lines, scheduled } = source;
  const line = lines[scheduled.index];
  const atMs = line === undefined ? 0 : line.startMs + Math.max(0, nowMs - scheduled.startedAtMs);
  return Math.max(0, (lines[lines.length - 1]?.startMs ?? 0) - atMs);
}

/**
 * The preview mode's Decisions (design spec §11): from features of the sound it
 * picks the song's pattern, and every few seconds judges the moment (build 42:
 * strong motions, sway, a kime line, the theme's strength). The device's draw
 * and its own strength stand in until it has answered and whenever it fails.
 * The draw and its deck are not touched, so turning the mode off gives the app
 * back as it was. The song's last background is kept while the mode is off or
 * a pattern is fixed, so turning it on again shows it without another question;
 * a judgement of the moment is not.
 */
export function usePreviewDecisions(input: PreviewDecisionsInput): PreviewDecisions {
  const { enabled, token, songKey, fixedPattern, intensity, earStream, source, onSongStage, reading, muse = null } = input;
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [judgement, setJudgement] = useState<Judgement | null>(null);
  const [asking, setAsking] = useState(false);
  const logRef = useRef<CallLog>(NO_CALLS);
  const backoffRef = useRef<Backoff>(NO_BACKOFF);
  /**
   * For this song the background is asked about alone, and the moment not at
   * all beside it: a call with several questions came back as an error, and the
   * background must not go down with the rest.
   */
  const aloneRef = useRef(false);
  /** The patterns Decisions has chosen for this song, oldest first. */
  const historyRef = useRef<VisualizerKey[]>([]);
  const lastEnergyRef = useRef<number | null>(null);
  /** The last full window of sound heard (the observer's 8 s). */
  const heardRef = useRef<AcousticSummary | null>(null);

  const running = enabled && token !== '' && songKey !== null && fixedPattern === null && intensity !== 'subtle';

  const lines = source.kind === 'synced' ? source.lines : null;
  // Only while it runs: the mode off costs nothing.
  const traits = useMemo(
    () => (running && lines !== null ? lineTraitsOf(lines.map((line) => line.text)) : null),
    [running, lines],
  );
  const current = answer !== null && answer.songKey === songKey ? answer : null;
  const judged = judgement !== null && judgement.songKey === songKey ? judgement : null;
  const inputRef = useRef({ ...input, muse, traits, current, judged });
  inputRef.current = { ...input, muse, traits, current, judged };

  // A new song starts over. These effects stand before the one that asks.
  useEffect(() => {
    logRef.current = NO_CALLS;
    aloneRef.current = false;
    historyRef.current = [];
    lastEnergyRef.current = null;
    setAnswer(null);
    setJudgement(null);
  }, [songKey]);
  // Another token, or the mode turned off and on, is a fresh try: after a
  // failure the next question is due at once (still within the song's limit).
  useEffect(() => {
    backoffRef.current = NO_BACKOFF;
    aloneRef.current = false;
    const { current: last, judged: lastJudged } = inputRef.current;
    if (last?.ok === false) {
      const { background } = logRef.current;
      logRef.current = { ...logRef.current, background: { ...background, lastAskMs: -Infinity } };
      setAnswer(null);
    }
    if (lastJudged?.ok === false) logRef.current = { ...logRef.current, lastCallMs: -Infinity };
    setJudgement(null);
  }, [enabled, token]);

  // What is heard, window after window. The observer weighs the frames as the
  // device's own choice does, so both judge by the same classes.
  useEffect(() => {
    heardRef.current = null;
    if (!running) return undefined;
    let observer = createPatternObserver();
    return earStream.subscribe((frame) => {
      const { beat } = inputRef.current;
      const verdict = observer.push({
        timestampMs: frame.timestampMs,
        bpm: beat.bpm,
        confidence: beat.confidence,
        energy: beat.energy,
        low: frame.low,
        mid: frame.mid,
        high: frame.high,
        silence: beat.silence,
      });
      if (verdict.status === 'observing') return;
      if (verdict.status === 'heard') heardRef.current = observer.summary();
      observer = createPatternObserver();
    });
  }, [earStream, running, songKey]);

  useEffect(() => {
    if (!running || songKey === null) return undefined;
    let wanted = true;
    let request: AbortController | null = null;

    const tick = () => {
      const now = inputRef.current;
      const nowMs = performance.now();
      if (now.judged?.ok && nowMs - now.judged.atMs >= MOMENT_HOLD_MS) setJudgement(null);
      if (request !== null || now.reading === null || !now.onSongStage || now.beat.silence) return;
      const summary = heardRef.current ?? (now.reading.fallback ? null : now.reading.summary);
      if (summary === null) return;
      const moment =
        now.source.kind === 'synced' && now.traits !== null
          ? songMoment(now.source.lines, now.traits, now.source.scheduled.index)
          : NO_MOMENT;
      const choosesBackground = now.muse === null;
      const alone = choosesBackground && aloneRef.current;
      const due = callDue(
        logRef.current,
        backoffRef.current,
        {
          background: choosesBackground,
          moment: !alone,
          section: moment.section,
          leftMs: lyricsLeftMs(now.source, nowMs),
        },
        nowMs,
      );
      if (due === null) return;

      const chosen = now.current?.ok ? now.current.key : now.reading.key;
      const shown = now.muse?.pattern ?? chosen;
      const recent = historyRef.current.filter((key) => key !== shown).slice(-RECENT_MAX);
      // Until Decisions has chosen once, nothing is left out: it may well agree
      // with the device. After that a question is about what comes next.
      const excluded = historyRef.current.length === 0 ? [] : [shown, ...recent];
      const candidates = due.background
        ? pickCandidates(summary, excluded, historyRef.current.length === 0 ? now.reading.key : null)
        : null;
      // No lyrics, no line to make a kime line; no themed score, no theme.
      const moments: MomentQuestion[] = alone
        ? []
        : [
            'motion',
            'sway',
            ...(now.source.kind === 'synced' ? (['kime'] as const) : []),
            ...(now.muse?.themed === true ? (['theme'] as const) : []),
          ];
      const energyDb = levelDb(summary.energy);
      const body = buildDecisionRequest(
        {
          summary,
          moment,
          energyChangeDb: lastEnergyRef.current === null ? null : energyDb - lastEnergyRef.current,
          current: shown,
          recent,
          intensity: now.intensity,
        },
        candidates,
        moments,
      );
      logRef.current = logCall(logRef.current, due, moment.section, nowMs);
      lastEnergyRef.current = energyDb;

      request = new AbortController();
      if (due.background) setAsking(true);
      void decide(body, token, { signal: request.signal }).then((outcome) => {
        // Another song, a fixed pattern or the mode off: nobody waits for it any more.
        if (!wanted) return;
        request = null;
        setAsking(false);
        const doneMs = performance.now();
        if (!outcome.ok) {
          const { reason } = outcome;
          backoffRef.current = backoffAfter(backoffRef.current, reason, doneMs);
          if (due.background) {
            if (moments.length > 0 && (reason === 'upstream' || reason === 'malformed')) aloneRef.current = true;
            setAnswer({ songKey, ok: false, reason });
          }
          // A failure of the moment alone leaves the background as it is.
          if (moments.length > 0) setJudgement({ songKey, ok: false, reason });
          return;
        }
        backoffRef.current = NO_BACKOFF;
        const { answers, elapsedMs } = outcome;
        const background = answers[QUESTION_KEY];
        const key = candidates?.find((candidate) => candidate === background?.choice);
        if (background !== undefined && key !== undefined) {
          historyRef.current = [...historyRef.current, key];
          setAnswer({ songKey, ok: true, key, confidence: background.confidence, elapsedMs });
        }
        if (moments.length === 0) return;
        setJudgement(
          moments.some((question) => answers[question] !== undefined)
            ? { songKey, ok: true, moment: momentOf(answers), atMs: doneMs }
            : { songKey, ok: false, reason: 'malformed' },
        );
      });
    };

    tick();
    const id = setInterval(tick, PREVIEW_TICK_MS);
    return () => {
      wanted = false;
      request?.abort();
      clearInterval(id);
      setAsking(false);
      // It was of that moment; the background's answer is kept.
      setJudgement(null);
    };
  }, [running, songKey, token]);

  const status = ((): PreviewStatus => {
    if (!enabled) return { kind: 'off' };
    if (fixedPattern !== null) return { kind: 'fixed', key: fixedPattern };
    if (intensity === 'subtle' && token !== '') return { kind: 'subtle' };
    if (muse !== null) return token === '' ? { kind: 'paused' } : { kind: 'moment_only' };
    if (token === '') return { kind: 'no_token' };
    if (songKey === null) return { kind: 'no_song' };
    if (!onSongStage) return { kind: 'own_background' };
    if (current?.ok) {
      const { key, confidence, elapsedMs } = current;
      return { kind: 'decided', key, confidence, elapsedMs };
    }
    if (reading === null) return { kind: 'hearing' };
    if (asking) return { kind: 'asking' };
    return current === null ? { kind: 'waiting' } : { kind: 'failed', reason: current.reason };
  })();

  const inForce = running && onSongStage;
  const moment = inForce && judged?.ok ? judged.moment : null;
  const momentStatus: MomentStatus =
    !inForce || judged === null
      ? { kind: 'none' }
      : judged.ok
        ? { kind: 'decided', moment: judged.moment }
        : { kind: 'failed', reason: judged.reason };

  return { pattern: running && muse === null && current?.ok ? current.key : null, moment, status, momentStatus };
}
