import { glyphKind, isParticle } from '../typesetting/microType';
import { kimeLines } from './kime';
import { shapesOf } from './shapes';
import type { LineDirection, RepeatMode } from './types';

// What the rules know about each shown line, in one type (assets design §4.7):
// the line's text and how it repeats, whether it is a kime line, the section
// it belongs to and its place in it, and the stand-in for its length in time.
//
// The line's display time is not read here (owner's decision 1 is open): a
// "long" line is one of LONG_LINE_GLYPHS glyphs or more, and the 92% gate on
// the entrance and exit lengths is the stage's fitGuard (typesetting/
// fitGuard.ts), which has the timed lines. When the times are handed to the
// rules, they go into this type and nothing else changes shape.

/** A line of this many glyphs or more counts as long (the stand-in for a long display time). */
export const LONG_LINE_GLYPHS = 12;
/** Lyrics without a blank line are cut into sections of this many shown lines. */
export const SECTION_MAX_LINES = 8;

export function underGrowFits(line: Pick<LineDirection, 'orientation' | 'ornament'>): boolean {
  return line.orientation === 'horizontal' && line.ornament === 'none';
}

const ASCII_ALNUM = /[A-Za-z0-9]/;
const EXCLAIM = /[！!]/;

export interface LineTraits {
  /** The line's index in the lyrics (blank lines count). */
  index: number;
  text: string;
  chars: string[];
  length: number;
  /** Share of kanji among the glyphs. */
  hanRatio: number;
  hanCount: number;
  kanaCount: number;
  /** Share of Latin letters and digits among the glyphs. */
  latinRatio: number;
  /** An exclamation mark anywhere in the line. */
  exclaim: boolean;
  /** LONG_LINE_GLYPHS glyphs or more (the stand-in for the display time). */
  long: boolean;
  repeated: boolean;
  returning: boolean;
  chorusHead: boolean;
  /** A kime line under the song's repeat mode (kime.ts). */
  kime: boolean;
  /** The kime line before it (no blank line between) was a kime line too. */
  kimeFollows: boolean;
  /** Which section, counted from 0. */
  section: number;
  /** The first shown line of its section. */
  sectionHead: boolean;
  /** The last shown line of its section. */
  sectionTail: boolean;
  /** Its section is a run of repeated lines (a chorus-like block). */
  repeatSection: boolean;
}

/** Indices refer to the trimmed text, as in layoutLine. */
export function keyLastFits(chars: readonly string[], emphasis: readonly number[]): boolean {
  return chars.length >= 4 && emphasis.some(index => /\p{Script=Han}/u.test(chars[index] ?? ''));
}

/** The first emphasized Han character in reading order, or -1 if the line cannot split. */
export function keySplitIndex(
  chars: readonly string[],
  { size, emphasis }: Pick<LineDirection, 'size' | 'emphasis'>,
): number {
  if (chars.length < 3 || chars.length > 9 || size === 'xl') return -1;
  return chars.findIndex((char, i) => emphasis.includes(i) && /\p{Script=Han}/u.test(char));
}

const FOLD_PUNCTUATION = /^[、。，．,.！？!?；;：:…]$/u;

/** Split after a separator or particle. Of equally central breaks, take the earlier one. */
export function halfVerticalBreak(chars: readonly string[]): number {
  const first = chars.findIndex(char => char.trim() !== '');
  let last = chars.length - 1;
  while (last > first && chars[last]?.trim() === '') last -= 1;

  let separator = -1;
  let particle = -1;
  const middle = chars.length / 2;
  const closer = (cut: number, previous: number) =>
    previous < 0 || Math.abs(cut - middle) < Math.abs(previous - middle);

  for (let i = first; i >= 0 && i < last; i++) {
    const char = chars[i]!;
    const cut = i + 1;
    if (FOLD_PUNCTUATION.test(char) || char.trim() === '') {
      if (closer(cut, separator)) separator = cut;
    } else if (i > first && glyphKind(chars[i - 1]!) === 'kanji' && isParticle(chars, i)) {
      if (closer(cut, particle)) particle = cut;
    }
  }
  return separator >= 0 ? separator : particle;
}

type HalfVerticalDirection = Pick<LineDirection, 'orientation' | 'entrance' | 'exit' | 'hold'>;

/** A fitting fold index, or -1. The director also checks the line's role and section quota. */
export function halfVerticalIndex(chars: readonly string[], direction: HalfVerticalDirection): number {
  if (chars.length < 8 || chars.length > 14 || direction.orientation !== 'vertical' ||
      direction.entrance === 'track-in' || direction.entrance === 'track-out' || direction.exit === 'condense' ||
      direction.hold === 'furin' || direction.hold === 'under-grow') return -1;
  return halfVerticalBreak(chars);
}

export const TO_DOT_MAX_LENGTH = 6;

function ratio(chars: readonly string[], test: RegExp): number {
  if (chars.length === 0) return 0;
  return chars.filter((c) => test.test(c)).length / chars.length;
}

/**
 * The traits of every line; null for blank lines.
 *
 * Sections (design spec §9.3, assets design §4.2): the blocks between blank
 * lines; a run of repeated lines is a section of its own; lyrics with no
 * blank line between two sung lines are cut every SECTION_MAX_LINES shown
 * lines (a run of repeated lines still stands apart).
 */
export function lineTraitsOf(lines: readonly string[], repeatMode: RepeatMode = 'promote'): (LineTraits | null)[] {
  const shapes = shapesOf(lines);
  const kime = kimeLines(lines, repeatMode);

  // Does a blank line stand between two sung lines anywhere?
  let sawShown = false;
  let blankSince = false;
  let hasBlank = false;
  for (const shape of shapes) {
    if (shape === null) {
      if (sawShown) blankSince = true;
    } else {
      if (blankSince) hasBlank = true;
      sawShown = true;
      blankSince = false;
    }
  }

  const sectionOf: number[] = [];
  let section = -1;
  let inSection = 0;
  let previousRepeated: boolean | null = null;
  let blankBefore = false;
  shapes.forEach((shape, i) => {
    if (shape === null) {
      blankBefore = true;
      sectionOf[i] = -1;
      return;
    }
    const opens =
      section < 0 ||
      (hasBlank && blankBefore) ||
      previousRepeated !== shape.repeated ||
      (!hasBlank && inSection >= SECTION_MAX_LINES);
    if (opens) {
      section += 1;
      inSection = 0;
    }
    inSection += 1;
    sectionOf[i] = section;
    previousRepeated = shape.repeated;
    blankBefore = false;
  });

  const shownIn = new Map<number, number[]>();
  sectionOf.forEach((s, i) => {
    if (s >= 0) shownIn.set(s, [...(shownIn.get(s) ?? []), i]);
  });

  let previousKime = false;
  return shapes.map((shape, i) => {
    if (shape === null) {
      previousKime = false;
      return null;
    }
    const s = sectionOf[i]!;
    const members = shownIn.get(s)!;
    const kinds = shape.chars.map(glyphKind);
    const hanCount = kinds.filter(k => k === 'kanji').length;
    const traits: LineTraits = {
      index: i,
      text: shape.text,
      chars: shape.chars,
      length: shape.chars.length,
      hanRatio: hanCount / shape.chars.length,
      hanCount,
      kanaCount: kinds.filter(k => k === 'hiragana' || k === 'katakana').length,
      latinRatio: ratio(shape.chars, ASCII_ALNUM),
      exclaim: EXCLAIM.test(shape.text),
      long: shape.chars.length >= LONG_LINE_GLYPHS,
      repeated: shape.repeated,
      returning: shape.returning,
      chorusHead: shape.chorusHead,
      kime: kime[i] === true,
      kimeFollows: kime[i] === true && previousKime,
      section: s,
      sectionHead: members[0] === i,
      sectionTail: members[members.length - 1] === i,
      repeatSection: shape.repeated,
    };
    previousKime = kime[i] === true;
    return traits;
  });
}
