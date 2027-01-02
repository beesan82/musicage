import type { VisualizerKey } from './patterns';
import { NEWEST_PATTERNS, WILDCARD_CANDIDATES } from './selectPattern';

// The owner's choice of the back pattern (design spec §9.1 "手動の固定",
// 2026-12-23): `auto` leaves every song to its draw (selectPattern.ts); a key
// stands in for the song's pattern whatever the song, from its confirmation
// on, without the observation's `bars`. The stages keep their own rules
// (patterns.ts stagePatternKey): the clock and the lyric sheet do not change.

export type PatternChoice = 'auto' | VisualizerKey;

export const AUTO_PATTERN = 'auto';

/** The patterns' names as the background strip prints them (design spec §9.1's table). */
export const PATTERN_NAMES: Readonly<Record<VisualizerKey, string>> = {
  bars: '罫バー',
  'bars-bold': '罫バー強化版',
  wave: '波形の線',
  ripple: '波紋',
  rain: '雨',
  lantern: 'ランタン',
  stipple: '点描グリッド',
  squeeze: '疎密の波',
  tatewaku: '立涌',
  ring: '円環スペクトラム',
  landscape: '音の景色',
  moire: '干渉縞',
  suminagashi: '墨流し',
  shadow: '影の舞台',
  strings: '弦',
  snow: '雪',
  fog: '霧',
  moonpath: '月の道',
  // A theme pattern (patterns.ts THEME_PATTERNS): named on the stage's foot and in the log, not in the strip.
  meteor: '流星群',
};

/**
 * What the background strip offers, in its order: the draw, the newest four
 * (where they need no long scroll), then every other pattern but the stand-in
 * `bars`. The draw keeps an order of its own (WILDCARD_CANDIDATES), which this
 * one must not change.
 */
export const PATTERN_OPTIONS: readonly { value: PatternChoice; label: string }[] = [
  { value: AUTO_PATTERN, label: '自動' },
  ...[...NEWEST_PATTERNS, ...WILDCARD_CANDIDATES.filter((key) => !NEWEST_PATTERNS.includes(key))].map((key) => ({
    value: key,
    label: PATTERN_NAMES[key],
  })),
];

/** Whether a stored value is still one of the options (a later build may drop a key). */
export function isPatternChoice(value: unknown): value is PatternChoice {
  return PATTERN_OPTIONS.some((option) => option.value === value);
}

/** The pattern the choice fixes; null leaves the song to its draw. */
export function fixedPatternOf(choice: PatternChoice): VisualizerKey | null {
  return choice === 'auto' ? null : choice;
}
