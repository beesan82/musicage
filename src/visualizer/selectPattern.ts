import { EAR_FLOOR_DB, earLevelDb } from '../audio/earLevel';
import { VISUALIZER_KEYS } from './patterns';
import type { VisualizerKey } from './patterns';

// Choosing a song's pattern (design spec §9.1 "選択規則"). Once a song is
// confirmed, the stage watches it until it has heard OBSERVE_AUDIBLE_MS of
// sound (at most OBSERVE_LIMIT_MS from the confirmation; failing that the
// draw is made from the last row, see fallbackPattern). What it heard is
// reduced to four coarse classes (tempo, energy, low / mid / high balance,
// how steady the beat is) and the classes are looked up in PATTERN_TABLE
// (first matching row). The pattern is then drawn at random: from the row's
// candidates, or, WILDCARD_RATE of the time, from every pattern but `bars`.
// Nothing is remembered, so the same song may get another pattern the next
// time it is confirmed (owner's instruction of 2026-12-23). "Rules version N"
// in the comments below refers to the table's history in the design spec.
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
 * The share of draws that ignore the song's row and take any pattern but
 * `bars`, evenly, so a song can meet a pattern unlike its character. Owner's
 * instruction of 2026-12-23: more randomness, two draws in ten a wildcard.
 */
export const WILDCARD_RATE = 0.2;

/** Sound the stage hears before it chooses, ms. */
export const OBSERVE_AUDIBLE_MS = 8000;
/**
 * The longest it waits from the confirmation, ms; after that the song gets
 * fallbackPattern (a draw from the last row).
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

/** Not quiet, at a mid or fast tempo: the side `squeeze` goes with (rules version 8). */
const lively = (c: AcousticClass) => c.energy !== 'low' && (c.tempo === 'mid' || c.tempo === 'fast');

/** A steady beat at a mid tempo: with the fast one, the side `strings` goes with (2026-12-23). */
const midSteady = (c: AcousticClass) => c.tempo === 'mid' && c.stability === 'steady';

/** Bass-led at a mid tempo: the middle of the side `moonpath` goes with (2026-12-24). */
const bassMid = (c: AcousticClass) => c.balance === 'low' && c.tempo === 'mid';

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
  { when: (c) => c.tempo === 'fast' && c.stability === 'steady', candidates: ['landscape', 'strings'] },
  // 2026-12-23: a steady beat at a fast (above) or mid tempo also brings
  // `strings`, which answers each beat; the mid tempo has steady rows of its own.
  // `moonpath` (2026-12-24) goes with bass-led songs, at a mid tempo above all:
  // it is in every row a bass-led song of a mid tempo can fall into, in the
  // other bass-led rows but the fast and steady, the loose and the slow and
  // quiet ones, and in the evenly balanced row of a steady mid tempo.
  {
    when: (c) => midSteady(c) && c.balance === 'low',
    candidates: ['ripple', 'shadow', 'moire', 'strings', 'moonpath'],
  },
  { when: (c) => midSteady(c) && c.balance === 'high', candidates: ['stipple', 'moire', 'strings'] },
  { when: midSteady, candidates: ['moire', 'strings', 'moonpath'] },
  // Rules version 8: below here a steady beat brings `moire`, a bass-led song
  // `shadow`, a loose beat `suminagashi` and a lively song `squeeze`, each on
  // its one trait (no row asks for four conditions at once any more).
  {
    when: (c) => c.balance === 'low' && c.stability === 'steady',
    candidates: ['ripple', 'bars-bold', 'shadow', 'moire', 'moonpath'],
  },
  { when: (c) => c.balance === 'high' && c.stability === 'steady', candidates: ['stipple', 'ring', 'moire'] },
  { when: (c) => c.balance === 'high' && lively(c), candidates: ['stipple', 'ring', 'squeeze'] },
  // 2026-12-24, here and below: `snow` goes with slow or quiet songs (bright
  // ones here, evenly balanced ones further down), and `rain` and `lantern`,
  // until then in one narrow row each, get enough rows that every pattern has
  // at least 5% of the 108 combinations of classes.
  // `fog` (2026-12-24) goes with a loose beat, unless the low end leads, and
  // with slow, quiet songs further down.
  { when: (c) => c.balance === 'high' && c.stability === 'loose', candidates: ['rain', 'snow', 'fog'] },
  { when: (c) => c.balance === 'high', candidates: ['stipple', 'ring', 'snow'] },
  {
    when: (c) => c.stability === 'loose' && bassMid(c),
    candidates: ['suminagashi', 'shadow', 'lantern', 'moonpath'],
  },
  {
    when: (c) => c.stability === 'loose' && c.balance === 'low',
    candidates: ['tatewaku', 'suminagashi', 'shadow', 'lantern'],
  },
  { when: (c) => c.stability === 'loose', candidates: ['wave', 'tatewaku', 'suminagashi', 'fog'] },
  {
    when: (c) => c.tempo === 'slow' && c.energy === 'low' && c.balance === 'low',
    candidates: ['tatewaku', 'wave', 'lantern'],
  },
  { when: (c) => c.tempo === 'slow' && c.energy === 'low', candidates: ['tatewaku', 'rain', 'snow', 'fog'] },
  // From here the balance is low or even and the beat steady or fair.
  { when: (c) => c.stability === 'steady', candidates: ['moire', 'ring', 'ripple'] },
  { when: bassMid, candidates: ['shadow', 'squeeze', 'lantern', 'moonpath'] },
  {
    when: (c) => c.balance === 'low',
    candidates: ['shadow', 'ripple', 'bars-bold', 'squeeze', 'lantern', 'moonpath'],
  },
  // An even balance and a fair beat from here: first the slow, the quiet and those without a tempo.
  { when: (c) => !lively(c), candidates: ['wave', 'bars-bold', 'rain'] },
  // No `bars` (rules version 4): it is the stand-in before the choice, not a choice.
  { when: () => true, candidates: FALLBACK_CANDIDATES },
];

/** Numbers in [0, 1), as Math.random gives them; the tests pass their own. */
export type RandomSource = () => number;

export interface PatternDraw {
  key: VisualizerKey;
  /** Drawn from every pattern, not from the song's row (WILDCARD_RATE). */
  wildcard: boolean;
}

/** What a wildcard draws from: every pattern but the stand-in `bars`. */
export const WILDCARD_CANDIDATES: readonly VisualizerKey[] = VISUALIZER_KEYS.filter((key) => key !== 'bars');

/** One draw: the first number decides the wildcard, the second the candidate. */
function draw(row: readonly VisualizerKey[], random: RandomSource): PatternDraw {
  const wildcard = random() < WILDCARD_RATE;
  const candidates = wildcard ? WILDCARD_CANDIDATES : row;
  return { key: candidates[Math.floor(random() * candidates.length)] ?? candidates[0]!, wildcard };
}

export function patternCandidates(c: AcousticClass): readonly VisualizerKey[] {
  return PATTERN_TABLE.find((row) => row.when(c))!.candidates;
}

/** The song's pattern: a draw from its row's candidates, or a wildcard. */
export function choosePattern(summary: AcousticSummary, random: RandomSource = Math.random): PatternDraw {
  return draw(patternCandidates(quantize(summary)), random);
}

/**
 * The pattern of a song the observer could not hear enough of within
 * OBSERVE_LIMIT_MS: the same draw, with the last row as the song's row.
 */
export function fallbackPattern(random: RandomSource = Math.random): PatternDraw {
  return draw(FALLBACK_CANDIDATES, random);
}

export type PatternVerdict =
  | { status: 'observing' }
  | ({ status: 'chosen' } & PatternDraw)
  /** OBSERVE_LIMIT_MS passed without enough sound: the draw is fallbackPattern's. */
  | ({ status: 'gave-up' } & PatternDraw);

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
 * The draw is made once, at the verdict.
 */
export function createPatternObserver(random: RandomSource = Math.random): PatternObserver {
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
        verdict = { status: 'chosen', ...choosePattern(summary(), random) };
      } else if (elapsedMs >= OBSERVE_LIMIT_MS) {
        verdict = { status: 'gave-up', ...fallbackPattern(random) };
      }
      return verdict;
    },
  };
}
