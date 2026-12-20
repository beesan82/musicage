import { EAR_FLOOR_DB, earLevelDb } from '../audio/earLevel';
import { fnv1a } from '../direction/hash';
import { DEFAULT_PATTERN } from './patterns';
import type { VisualizerKey } from './patterns';

// Choosing a song's pattern (design spec §9.1 "選択規則"). Once a song is
// confirmed, the stage watches it until it has heard OBSERVE_AUDIBLE_MS of
// sound (at most OBSERVE_LIMIT_MS from the confirmation; failing that the
// song gets the seed's pick of the last row, see fallbackPattern). What it heard is reduced to four coarse classes (tempo,
// energy, low / mid / high balance, how steady the beat is), the classes are
// looked up in PATTERN_TABLE (first matching row), and when the row has more
// than one candidate the song's seed (`artist/title`, fnv1a) picks one. The
// material is the beat engine and the ear's features only, and the choice is
// a pure function of them and the seed: the same summary and seed always give
// the same pattern. Nothing here keeps the feature values once the choice is
// made; only the chosen key is remembered (patternStore.ts), with the rules'
// version (PATTERN_RULES_VERSION).
//
// Levels are compared in dBFS (earLevel.ts), not on the ear's square-root
// scale: on that scale every audible song sits around 0.45–0.8 and the bands'
// shares crowd toward a third each (revised 2026-11-23 after the build 15a
// review). The thresholds are set from the expected levels in earLevel.ts and
// are still to be tuned on the device (the settings sheet shows the summary).
//
// `bars` is the stand-in while a song is observed and the last resort when a
// candidate cannot be drawn; it is no song's final choice (rules version 4,
// 2026-12-09: the owner saw build 23 fall to `bars` song after song). Every
// key but `bars` is a candidate of a row that some possible combination of
// classes reaches first (the tests walk every combination).

/**
 * The version of the rules below (thresholds, classes, table). A pattern
 * remembered under another version is forgotten and the song observed again
 * (design spec §9.4 decision 4, revised 2026-11-23). Raise it whenever a
 * change here could give a song another pattern.
 * 1: build 15a. 2: levels in dBFS (energy and band balance), 2026-11-23.
 * 3: `tatewaku` in place of `curtain` in the table (build 15b step 2), 2026-12-05.
 * 4: the bias fix, 2026-12-09: `landscape` on fast and steady alone (a loud
 *    song gets it outright, the rest share it with `ring`) instead of fast,
 *    loud and steady at once; the last row `ring / ripple / wave / bars-bold`
 *    without `bars`; a song not heard enough within OBSERVE_LIMIT_MS gets the
 *    seed's pick of the last row (not remembered) instead of keeping `bars`.
 *    No threshold changed.
 * 5: share the slow, quiet row with rain; other rows retain their choices.
 * 6: split the slow, quiet row by balance; lantern takes the rain slot
 *    for bass-led songs here, leaving earlier rows and the fallback alone.
 * 7: add squeeze as an equal candidate in the last row (2026-12-20).
 *    Session 2 adds moire for quiet, steady, balanced mid-tempo songs.
 *    Session 3 adds suminagashi for slow, quiet, bass-led songs with a loose beat.
 *    Session 4 adds shadow for moderately energetic, bass-led mid-tempo songs with a fair beat.
 *    Background-pattern sessions 2–4 share version 7; do not bump it again.
 */
export const PATTERN_RULES_VERSION = 7;

/** Sound the stage hears before it chooses, ms. */
export const OBSERVE_AUDIBLE_MS = 8000;
/**
 * The longest it waits from the confirmation, ms; after that the song gets
 * fallbackPattern (the seed's pick of the last row), which is not remembered.
 */
export const OBSERVE_LIMIT_MS = 20_000;
/** A gap between ear frames counts at most this long (a hitch is not sound heard). */
export const OBSERVE_FRAME_MAX_MS = 100;

/** BPM at or above which the tempo is fast. */
export const TEMPO_FAST_BPM = 130;
/** BPM below which the tempo is slow. */
export const TEMPO_SLOW_BPM = 90;
/**
 * Mean energy (the beat engine's rms follower), in dBFS, below which the song
 * is quiet: soft listening, a quiet passage, or a room only just above silence.
 */
export const ENERGY_LOW_DB = -58;
/**
 * Mean energy in dBFS at or above which the song is loud (music played up).
 * It sits near the top of the living-room range the ear expects through
 * speaker, air and microphone (about −60 … −44 dBFS, earLevel.ts), so few
 * songs read as loud. Since rules version 4 it only narrows the `landscape`
 * row and is not needed to reach it; the value itself is unchanged, since no
 * device distribution has been measured yet to move it by.
 */
export const ENERGY_HIGH_DB = -46;
/** The low band over the mid band, dB, at or above which the low end leads. */
export const LOW_LEADS_DB = 3;
/**
 * The high band over the mid band, dB, at or above which the top leads. The
 * high band (above 2 kHz) is usually 8–15 dB under the mid band; a bright
 * mix closes that gap.
 */
export const HIGH_LEADS_DB = -7;
/** Mean beat confidence at or above which (with a tight tempo) the beat is steady. */
export const STEADY_CONFIDENCE = 0.55;
/** Mean beat confidence below which the beat is loose. */
export const LOOSE_CONFIDENCE = 0.3;
/** Tempo spread (median absolute deviation / median) at or below which the beat is steady. */
export const STEADY_SPREAD = 0.03;
/** Tempo spread above which the beat is loose. */
export const LOOSE_SPREAD = 0.08;
/** The share of the heard time with a tempo below which the beat counts as loose. */
export const TEMPO_COVERAGE_MIN = 0.5;

/** One ear frame and the beat it produced, as the observer reads it. */
export interface PatternSample {
  timestampMs: number;
  bpm: number | null;
  confidence: number;
  energy: number;
  low: number;
  mid: number;
  high: number;
  silence: boolean;
}

/** What was heard, as time-weighted means over the audible frames. */
export interface AcousticSummary {
  /** Median tempo over the frames that had one; null if none did. */
  bpm: number | null;
  /** Median absolute deviation of the tempo over its median; null without a tempo. */
  bpmSpread: number | null;
  /** Share of the heard time that had a tempo. */
  tempoCoverage: number;
  confidence: number;
  energy: number;
  low: number;
  mid: number;
  high: number;
}

export interface AcousticClass {
  tempo: 'slow' | 'mid' | 'fast' | 'unknown';
  energy: 'low' | 'mid' | 'high';
  balance: 'low' | 'even' | 'high';
  stability: 'steady' | 'fair' | 'loose';
}

const finite = (v: number) => (Number.isFinite(v) ? v : 0);

/** An ear level as dBFS for the rules: a broken value, 0 or less counts as the floor. */
export function levelDb(level: number): number {
  const v = finite(level);
  return v > 0 ? earLevelDb(v) : EAR_FLOOR_DB;
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** The coarse classes of a summary. */
export function quantize(summary: AcousticSummary): AcousticClass {
  const bpm = summary.bpm;
  const tempo: AcousticClass['tempo'] =
    bpm === null || !Number.isFinite(bpm)
      ? 'unknown'
      : bpm >= TEMPO_FAST_BPM
        ? 'fast'
        : bpm < TEMPO_SLOW_BPM
          ? 'slow'
          : 'mid';

  const e = levelDb(summary.energy);
  const energy: AcousticClass['energy'] = e < ENERGY_LOW_DB ? 'low' : e >= ENERGY_HIGH_DB ? 'high' : 'mid';

  const low = levelDb(summary.low);
  const mid = levelDb(summary.mid);
  const high = levelDb(summary.high);
  const balance: AcousticClass['balance'] =
    Math.max(low, mid, high) <= EAR_FLOOR_DB
      ? 'even'
      : low - mid >= LOW_LEADS_DB
        ? 'low'
        : high - mid >= HIGH_LEADS_DB
          ? 'high'
          : 'even';

  const confidence = finite(summary.confidence);
  const spread = summary.bpmSpread;
  const noTempo = tempo === 'unknown' || spread === null || summary.tempoCoverage < TEMPO_COVERAGE_MIN;
  const stability: AcousticClass['stability'] =
    noTempo || confidence < LOOSE_CONFIDENCE || spread > LOOSE_SPREAD
      ? 'loose'
      : confidence >= STEADY_CONFIDENCE && spread <= STEADY_SPREAD
        ? 'steady'
        : 'fair';

  return { tempo, energy, balance, stability };
}

const FALLBACK_CANDIDATES = ['ring', 'ripple', 'wave', 'bars-bold', 'squeeze'] as const;

/**
 * The first table (§9.1), top to bottom; the first row that matches gives the
 * candidates. The last row matches everything, so every summary has a row.
 */
export const PATTERN_TABLE: readonly {
  when: (c: AcousticClass) => boolean;
  candidates: readonly VisualizerKey[];
}[] = [
  // Fast and steady is the `landscape` row (rules version 4); loudness only
  // narrows it. Loud and steady at once is rare through the room, so the
  // version 3 row (fast, loud and steady) was all but never reached.
  {
    when: (c) => c.tempo === 'fast' && c.stability === 'steady' && c.energy === 'high',
    candidates: ['landscape'],
  },
  { when: (c) => c.tempo === 'fast' && c.stability === 'steady', candidates: ['landscape', 'ring'] },
  { when: (c) => c.balance === 'low' && c.stability === 'steady', candidates: ['ripple', 'bars-bold'] },
  { when: (c) => c.balance === 'high', candidates: ['stipple', 'ring'] },
  {
    when: (c) => c.tempo === 'slow' && c.energy === 'low' && c.balance === 'low' && c.stability === 'loose',
    candidates: ['wave', 'tatewaku', 'suminagashi'],
  },
  { when: (c) => c.stability === 'loose', candidates: ['wave', 'tatewaku'] },
  {
    when: (c) => c.tempo === 'slow' && c.energy === 'low' && c.balance === 'low',
    candidates: ['tatewaku', 'wave', 'lantern'],
  },
  { when: (c) => c.tempo === 'slow' && c.energy === 'low', candidates: ['tatewaku', 'wave', 'rain'] },
  {
    when: (c) => c.tempo === 'mid' && c.energy === 'low' && c.balance === 'even' && c.stability === 'steady',
    candidates: [...FALLBACK_CANDIDATES, 'moire'],
  },
  {
    when: (c) => c.tempo === 'mid' && c.energy === 'mid' && c.balance === 'low' && c.stability === 'fair',
    candidates: [...FALLBACK_CANDIDATES, 'shadow'],
  },
  // No `bars` (rules version 4): it is the stand-in before the choice, not a choice.
  { when: () => true, candidates: FALLBACK_CANDIDATES },
];

const pick = (candidates: readonly VisualizerKey[], seed: string): VisualizerKey =>
  candidates[fnv1a(seed) % candidates.length] ?? DEFAULT_PATTERN;

export function patternCandidates(c: AcousticClass): readonly VisualizerKey[] {
  return PATTERN_TABLE.find((row) => row.when(c))!.candidates;
}

/** The song's pattern: its row's candidate picked by the seed (`artist/title`). */
export function choosePattern(summary: AcousticSummary, seed: string): VisualizerKey {
  return pick(patternCandidates(quantize(summary)), seed);
}

/**
 * The pattern of a song the observer could not hear enough of within
 * OBSERVE_LIMIT_MS: the last row's candidate picked by the seed, always the
 * same for the same seed.
 */
export function fallbackPattern(seed: string): VisualizerKey {
  return pick(PATTERN_TABLE[PATTERN_TABLE.length - 1]!.candidates, seed);
}

export type PatternVerdict =
  | { status: 'observing' }
  | { status: 'chosen'; key: VisualizerKey }
  /**
   * OBSERVE_LIMIT_MS passed without enough sound: the song shows
   * fallbackPattern(seed) for now. It is not remembered (as before version 4):
   * what decided it is the room (quiet, or talk over the music), not the
   * song, and a remembered key is never observed again under the same rules
   * (§9.4 decision 4), so the song is observed the next time it is confirmed.
   */
  | { status: 'gave-up'; key: VisualizerKey };

export interface PatternObserver {
  /** One ear frame; the verdict once the window is full (or given up), and the same verdict after. */
  push(sample: PatternSample): PatternVerdict;
  /**
   * What has been heard so far (at a verdict: what it was chosen from). For
   * the settings sheet's development readout only; never stored.
   */
  summary(): AcousticSummary;
}

/**
 * The observation window of one confirmed song. Frame time is measured from
 * the timestamps (each step capped at OBSERVE_FRAME_MAX_MS); only frames the
 * beat does not call silent count as heard, and only they feed the summary.
 */
export function createPatternObserver(seed: string): PatternObserver {
  let previousMs: number | null = null;
  let elapsedMs = 0;
  let heardMs = 0;
  let tempoMs = 0;
  const sums = { confidence: 0, energy: 0, low: 0, mid: 0, high: 0 };
  const tempos: number[] = [];
  let verdict: PatternVerdict = { status: 'observing' };

  const summary = (): AcousticSummary => {
    const w = heardMs > 0 ? heardMs : 1;
    const bpm = tempos.length > 0 ? median(tempos) : null;
    const bpmSpread =
      bpm === null || bpm <= 0 ? null : median(tempos.map((t) => Math.abs(t - bpm))) / bpm;
    return {
      bpm,
      bpmSpread,
      tempoCoverage: heardMs > 0 ? tempoMs / heardMs : 0,
      confidence: sums.confidence / w,
      energy: sums.energy / w,
      low: sums.low / w,
      mid: sums.mid / w,
      high: sums.high / w,
    };
  };

  return {
    summary,
    push(sample) {
      if (verdict.status !== 'observing') return verdict;
      const t = sample.timestampMs;
      const raw = previousMs === null || !Number.isFinite(t) ? 0 : t - previousMs;
      const dt = raw > OBSERVE_FRAME_MAX_MS ? OBSERVE_FRAME_MAX_MS : raw > 0 ? raw : 0;
      if (Number.isFinite(t)) previousMs = t;
      elapsedMs += dt;
      if (!sample.silence && dt > 0) {
        heardMs += dt;
        sums.confidence += finite(sample.confidence) * dt;
        sums.energy += finite(sample.energy) * dt;
        sums.low += finite(sample.low) * dt;
        sums.mid += finite(sample.mid) * dt;
        sums.high += finite(sample.high) * dt;
        if (sample.bpm !== null && Number.isFinite(sample.bpm) && sample.bpm > 0) {
          tempoMs += dt;
          tempos.push(sample.bpm);
        }
      }
      if (heardMs >= OBSERVE_AUDIBLE_MS) {
        verdict = { status: 'chosen', key: choosePattern(summary(), seed) };
      } else if (elapsedMs >= OBSERVE_LIMIT_MS) {
        verdict = { status: 'gave-up', key: fallbackPattern(seed) };
      }
      return verdict;
    },
  };
}
