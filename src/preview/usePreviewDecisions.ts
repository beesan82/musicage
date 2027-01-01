import { useEffect, useMemo, useRef, useState } from 'react';

import type { EarStream } from '../audio/earStream';
import type { BeatState } from '../beat/types';
import { lineTraitsOf } from '../direction/lineTraits';
import type { Intensity } from '../settings/intensity';
import type { StageSource } from '../typesetting/LyricStage';
import type { PatternReading } from '../visualizer/patternReading';
import type { VisualizerKey } from '../visualizer/patterns';
import { createPatternObserver, levelDb } from '../visualizer/selectPattern';
import type { AcousticSummary } from '../visualizer/selectPattern';
import { buildDecisionRequest, pickCandidates, RECENT_MAX } from './decisionRequest';
import { decide } from './decisionsClient';
import type { DecisionFailure } from './decisionsClient';
import { askDue, backoffAfter, NO_ASKS, NO_BACKOFF } from './decisionSchedule';
import type { AskLog, Backoff } from './decisionSchedule';
import type { PreviewStatus } from './previewCopy';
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
  /** The Muse staging has the background: nothing is asked, and the last answer waits. */
  paused?: boolean;
}

export interface PreviewDecisions {
  /** The pattern to show in place of the device's draw; null leaves the draw. */
  pattern: VisualizerKey | null;
  status: PreviewStatus;
}

type Answer = { songKey: string } & (
  | { ok: true; key: VisualizerKey; confidence: number; elapsedMs: number }
  | { ok: false; reason: DecisionFailure }
);

/**
 * The preview mode's background choice (design spec §11): Decisions picks the
 * song's pattern from features of the sound, the device's draw stands in until
 * it has answered and whenever it fails. The draw and its deck are not
 * touched, so turning the mode off gives the app back as it was. The song's
 * last answer is kept while the mode is off or a pattern is fixed, so turning
 * it on again shows it without another question.
 */
export function usePreviewDecisions(input: PreviewDecisionsInput): PreviewDecisions {
  const { enabled, token, songKey, fixedPattern, intensity, earStream, source, onSongStage, reading, paused = false } =
    input;
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [asking, setAsking] = useState(false);
  const logRef = useRef<AskLog>(NO_ASKS);
  const backoffRef = useRef<Backoff>(NO_BACKOFF);
  /** The patterns Decisions has chosen for this song, oldest first. */
  const historyRef = useRef<VisualizerKey[]>([]);
  const lastEnergyRef = useRef<number | null>(null);
  /** The last full window of sound heard (the observer's 8 s). */
  const heardRef = useRef<AcousticSummary | null>(null);

  const running =
    enabled && !paused && token !== '' && songKey !== null && fixedPattern === null && intensity !== 'subtle';

  const lines = source.kind === 'synced' ? source.lines : null;
  // Only while it runs: the mode off costs nothing.
  const traits = useMemo(
    () => (running && lines !== null ? lineTraitsOf(lines.map((line) => line.text)) : null),
    [running, lines],
  );
  const current = answer !== null && answer.songKey === songKey ? answer : null;
  const inputRef = useRef({ ...input, traits, current });
  inputRef.current = { ...input, traits, current };

  // A new song starts over. These effects stand before the one that asks.
  useEffect(() => {
    logRef.current = NO_ASKS;
    historyRef.current = [];
    lastEnergyRef.current = null;
    setAnswer(null);
  }, [songKey]);
  // Another token, or the mode turned off and on, is a fresh try: after a
  // failure the next question is due at once (still within the song's limit).
  useEffect(() => {
    backoffRef.current = NO_BACKOFF;
    if (inputRef.current.current?.ok === false) {
      logRef.current = { ...logRef.current, lastAskMs: -Infinity };
      setAnswer(null);
    }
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
      if (request !== null || now.reading === null || !now.onSongStage || now.beat.silence) return;
      const summary = heardRef.current ?? (now.reading.fallback ? null : now.reading.summary);
      if (summary === null) return;
      const moment =
        now.source.kind === 'synced' && now.traits !== null
          ? songMoment(now.source.lines, now.traits, now.source.scheduled.index)
          : NO_MOMENT;
      const nowMs = performance.now();
      if (!askDue(logRef.current, backoffRef.current, moment.section, nowMs)) return;

      const shown = now.current?.ok ? now.current.key : now.reading.key;
      const recent = historyRef.current.filter((key) => key !== shown).slice(-RECENT_MAX);
      // Until Decisions has chosen once, nothing is left out: it may well agree
      // with the device. After that a question is about what comes next.
      const excluded = historyRef.current.length === 0 ? [] : [shown, ...recent];
      const candidates = pickCandidates(
        summary,
        excluded,
        historyRef.current.length === 0 ? now.reading.key : null,
      );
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
      );
      logRef.current = { asks: logRef.current.asks + 1, lastAskMs: nowMs, section: moment.section };
      lastEnergyRef.current = energyDb;

      request = new AbortController();
      setAsking(true);
      void decide(body, candidates, token, { signal: request.signal }).then((outcome) => {
        // Another song, a fixed pattern or the mode off: nobody waits for it any more.
        if (!wanted) return;
        request = null;
        setAsking(false);
        if (outcome.ok) {
          backoffRef.current = NO_BACKOFF;
          historyRef.current = [...historyRef.current, outcome.key];
        } else {
          backoffRef.current = backoffAfter(backoffRef.current, outcome.reason, performance.now());
        }
        setAnswer({ songKey, ...outcome });
      });
    };

    tick();
    const id = setInterval(tick, PREVIEW_TICK_MS);
    return () => {
      wanted = false;
      request?.abort();
      clearInterval(id);
      setAsking(false);
    };
  }, [running, songKey, token]);

  const status = ((): PreviewStatus => {
    if (!enabled) return { kind: 'off' };
    if (fixedPattern !== null) return { kind: 'fixed', key: fixedPattern };
    if (paused) return { kind: 'paused' };
    if (token === '') return { kind: 'no_token' };
    if (intensity === 'subtle') return { kind: 'subtle' };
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

  return { pattern: running && current?.ok ? current.key : null, status };
}
