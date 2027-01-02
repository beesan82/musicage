import { useCallback, useEffect, useReducer, useRef, useState } from 'react';

import type { MuseErrorCode } from '../../modules/expo-musicage-muse/src';
import { buildMusePrompt, toldSections } from './musePrompt';
import type { MuseSong } from './musePrompt';
import { parseReply } from './museScore';
import type { MuseScore, ScoreFailure } from './museScore';
import { deleteMuseScore, loadMuseScore, saveMuseScore } from './museScoreStore';
import type { StoreFailure } from './museScoreStore';
import type { MuseLink } from './useMuseLink';

/**
 * How long an answer is waited for, ms. A score is written in tens of seconds;
 * two minutes leaves room for a slow one and still ends within most songs, so
 * the next song does not wait behind it for long.
 */
export const GENERATE_TIMEOUT_MS = 120_000;
/** Requests for one song while the app runs, the failed ones included. */
export const ATTEMPTS_PER_SONG_MAX = 3;
/** After a failure the button rests this long, ms. */
export const RETRY_GAP_MS = 10_000;
/** How many songs are remembered while the app runs. */
const SONGS_MAX = 64;

export type MuseFailure = MuseErrorCode | ScoreFailure | StoreFailure;
/** Which staging the owner looks at. */
export type MuseView = 'ai' | 'default';

export type MuseState =
  /** The mode is off: nothing is printed. */
  | { kind: 'off' }
  /** This build has no native side. */
  | { kind: 'unavailable' }
  | { kind: 'loading' }
  | { kind: 'unpaired' }
  | { kind: 'no_song' }
  /** A song without synced lyrics has no sections to stage. */
  | { kind: 'no_lines' }
  | { kind: 'no_token' }
  /** Another song's answer is still awaited. */
  | { kind: 'queued' }
  | { kind: 'generating'; receiving: boolean }
  /** `retry`: may be asked again now, after a rest, or no more for this song. */
  | { kind: 'failed'; reason: MuseFailure; retry: 'ready' | 'resting' | 'spent' }
  | { kind: 'ready'; score: MuseScore; saved: boolean; adjusted: boolean; storeFailed: boolean };

export interface MuseScoreInput {
  /** The setting; off, the hook does nothing. */
  enabled: boolean;
  /** The song on stage with synced lyrics; null without one. */
  song: MuseSong | null;
  /** There is a song, but without synced lyrics. */
  untimed: boolean;
  link: MuseLink;
  /** Muse is answering another question of the app's (a song guess): this one waits its turn. */
  held?: boolean;
}

export interface MuseScoreControl {
  state: MuseState;
  view: MuseView;
  /** A score is being written, for this song or an earlier one. */
  asking: boolean;
  toggleView(): void;
  retry(): void;
  /** Keeps the score on the device, or deletes the kept one. */
  toggleSaved(): void;
}

interface Entry {
  attempts: number;
  phase:
    | { kind: 'loading' }
    | { kind: 'idle' }
    | { kind: 'generating'; receiving: boolean }
    | { kind: 'failed'; reason: MuseFailure; resting: boolean }
    | { kind: 'ready'; score: MuseScore; saved: boolean; adjusted: boolean; storeFailed: boolean };
}

/**
 * One staging score a song (design spec §12). A song confirmed with its lyrics
 * is looked up on the device, and if nothing is kept Muse is asked, once: what
 * comes of it is remembered by song, so a re-anchor, the patrol or the song
 * coming back asks nothing. After a failure only the owner's press asks again.
 * One request is out at a time; an answer that comes after its song has gone
 * is kept for its return.
 */
export function useMuseScore({ enabled, song, untimed, link, held = false }: MuseScoreInput): MuseScoreControl {
  const entriesRef = useRef(new Map<string, Entry>());
  const askingRef = useRef<string | null>(null);
  const [, bump] = useReducer((n: number) => n + 1, 0);
  const songKey = song?.key ?? null;
  const [look, setLook] = useState<{ songKey: string | null; view: MuseView }>({ songKey, view: 'ai' });
  const view = look.songKey === songKey ? look.view : 'ai';

  const put = useCallback((key: string, patch: Partial<Entry>) => {
    const entries = entriesRef.current;
    const entry: Entry = { attempts: 0, phase: { kind: 'loading' }, ...entries.get(key), ...patch };
    entries.delete(key);
    entries.set(key, entry);
    while (entries.size > SONGS_MAX) entries.delete(entries.keys().next().value!);
    bump();
  }, []);

  const entry = songKey === null ? undefined : entriesRef.current.get(songKey);
  const paired = link.status?.pairing === 'paired';
  const { send } = link;
  const canAsk = enabled && paired && link.status?.hasToken === true && send !== null;
  const asking = askingRef.current;

  const restTimers = useRef(new Set<ReturnType<typeof setTimeout>>());
  useEffect(() => {
    const timers = restTimers.current;
    return () => timers.forEach((id) => clearTimeout(id));
  }, []);

  // What the device has comes first. Not while unpaired: that is the app as it was.
  useEffect(() => {
    if (!enabled || !paired || songKey === null || entriesRef.current.has(songKey)) return;
    put(songKey, { phase: { kind: 'loading' } });
    void loadMuseScore(songKey).then((stored) =>
      put(songKey, {
        phase:
          stored.kind === 'none'
            ? { kind: 'idle' }
            : stored.kind === 'refused'
              ? // Said, not passed over. Only the owner's press asks for a new one.
                { kind: 'failed', reason: stored.reason, resting: false }
              : { kind: 'ready', score: stored.score, saved: true, adjusted: false, storeFailed: false },
      }),
    );
  }, [enabled, paired, put, songKey]);

  const ask = useCallback(
    (wanted: MuseSong) => {
      const attempts = entriesRef.current.get(wanted.key)?.attempts ?? 0;
      if (send === null || askingRef.current !== null || attempts >= ATTEMPTS_PER_SONG_MAX) return;
      const { key } = wanted;
      const sections = toldSections(wanted.lines);
      askingRef.current = key;
      put(key, { attempts: attempts + 1, phase: { kind: 'generating', receiving: false } });

      const fail = (reason: MuseFailure) => {
        put(key, { phase: { kind: 'failed', reason, resting: true } });
        const timer = setTimeout(() => {
          restTimers.current.delete(timer);
          const phase = entriesRef.current.get(key)?.phase;
          if (phase?.kind === 'failed') put(key, { phase: { ...phase, resting: false } });
        }, RETRY_GAP_MS);
        restTimers.current.add(timer);
      };
      let receiving = false;
      const onPartial = () => {
        // The first piece only: the rest would re-render for nothing.
        if (receiving || askingRef.current !== key) return;
        receiving = true;
        put(key, { phase: { kind: 'generating', receiving } });
      };
      void send(buildMusePrompt(wanted), { timeoutMs: GENERATE_TIMEOUT_MS, onPartial }).then(
        (reply) => {
          askingRef.current = null;
          if (!reply.ok) return fail(reply.code);
          const outcome = parseReply(reply.text, sections);
          if (!outcome.ok) return fail(outcome.reason);
          const { score, adjusted } = outcome;
          put(key, { phase: { kind: 'ready', score, saved: false, adjusted, storeFailed: false } });
        },
        () => {
          askingRef.current = null;
          fail('unknown');
        },
      );
    },
    [put, send],
  );

  // The one question the app asks by itself. `asking` is there so that a song
  // that waited behind another's answer gets its turn.
  const singable = song !== null && toldSections(song.lines) > 0;
  const untried = entry?.phase.kind === 'idle' && entry.attempts === 0;
  const songRef = useRef(song);
  songRef.current = song;
  useEffect(() => {
    if (canAsk && !held && singable && untried && asking === null && songRef.current !== null) ask(songRef.current);
  }, [ask, asking, canAsk, held, singable, songKey, untried]);

  const retry = useCallback(() => {
    const wanted = songRef.current;
    if (!canAsk || held || wanted === null) return;
    const phase = entriesRef.current.get(wanted.key)?.phase;
    if (phase?.kind === 'failed' && !phase.resting) ask(wanted);
  }, [ask, canAsk, held]);

  const toggleView = useCallback(
    () =>
      setLook((current) => ({
        songKey,
        view: current.songKey === songKey && current.view === 'default' ? 'ai' : 'default',
      })),
    [songKey],
  );

  const toggleSaved = useCallback(() => {
    const phase = songKey === null ? undefined : entriesRef.current.get(songKey)?.phase;
    if (songKey === null || phase?.kind !== 'ready') return;
    const { score, saved } = phase;
    void (saved ? deleteMuseScore(songKey) : saveMuseScore(songKey, score)).then((done) => {
      put(songKey, { phase: { ...phase, saved: done ? !saved : saved, storeFailed: !done } });
    });
  }, [put, songKey]);

  const state = ((): MuseState => {
    if (!enabled) return { kind: 'off' };
    if (!link.available) return { kind: 'unavailable' };
    if (link.status === null) return { kind: 'loading' };
    if (!paired) return { kind: 'unpaired' };
    if (untimed) return { kind: 'no_lines' };
    if (song === null) return { kind: 'no_song' };
    if (!singable) return { kind: 'no_lines' };
    if (entry === undefined || entry.phase.kind === 'loading') return { kind: 'loading' };
    const { attempts, phase } = entry;
    switch (phase.kind) {
      case 'ready':
      case 'generating':
        return phase;
      case 'idle':
        if (!canAsk) return { kind: 'no_token' };
        return asking !== null && asking !== songKey ? { kind: 'queued' } : { kind: 'loading' };
      case 'failed':
        return {
          kind: 'failed',
          reason: phase.reason,
          retry:
            attempts >= ATTEMPTS_PER_SONG_MAX
              ? 'spent'
              : phase.resting || asking !== null || held || !canAsk
                ? 'resting'
                : 'ready',
        };
    }
  })();

  return { state, view, asking: asking !== null, toggleView, retry, toggleSaved };
}
