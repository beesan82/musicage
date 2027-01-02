// `meteor` 流星群 (design spec §9.1, back pattern; build 42, 2027-01-02). Thin
// streaks cross the whole screen on one slant, from out of sight to out of
// sight. A theme pattern (patterns.ts THEME_PATTERNS): only a Muse score may
// ask for it.
//
// The light: fireflies and twinkling stars were left out because they blink
// (§9.1, the definition of 点滅). A streak here keeps its one opacity and its
// one length for its whole flight, and it begins and ends off the screen, so
// nothing ever lights up or goes out in view. The sound moves only how many
// set out: a few in a quiet passage, a shower in a loud one. A flight under
// way is never changed.
//
// Pure functions; MeteorPattern.tsx runs meteorFrame once a frame. The table
// of flights is written once per streak that sets out, like the ripple's rings.

import type { VisualizerBudget, VisualizerPresence } from '../discipline';
import { bandTarget } from '../follow';
import { scatter } from './rain';

/** The most streaks out at once. */
export const METEOR_SLOTS = 8;
/** The setting's `bold`: more of them, longer and thicker. */
export const METEOR_BOLD_SLOTS = 12;
export const METEOR_LENGTH = 96;
export const METEOR_BOLD_LENGTH = 140;
/** The share of a streak that is its bright head. */
const HEAD_SHARE = 0.3;
/** The one slant of the shower, down to the left (118° from the x axis). */
const DX = Math.cos((118 * Math.PI) / 180);
const DY = Math.sin((118 * Math.PI) / 180);
/** A streak's speed, px/s: the slowest and the fastest. */
export const METEOR_SPEED_MIN = 320;
export const METEOR_SPEED_MAX = 560;
/** Streaks a second: with hardly a sound, and at full. */
export const METEOR_RATE_MIN = 0.35;
export const METEOR_RATE_MAX = 3.2;
/** `bold` sends out this many times more. */
const BOLD_RATE = 1.5;
/** The streaks a kime line's landing sends out besides. */
export const METEOR_KIME = 3;
/** No more than this many wait for their turn. */
const DUE_MAX = 4;
/** How far past the screen's corner a flight begins and ends, px. */
const MARGIN = 4;
/** The share of the screen's breadth the flights are spread over. */
const SPREAD = 0.85;

/** Fields per slot in the flat table: when it set out (the shower's clock; < 0 is empty), its number. */
const FIELDS = 2;

type Screen = { width: number; height: number };

export function meteorSlots(bold?: boolean): number {
  'worklet';
  return bold === true ? METEOR_BOLD_SLOTS : METEOR_SLOTS;
}

export function meteorLength(bold?: boolean): number {
  'worklet';
  return bold === true ? METEOR_BOLD_LENGTH : METEOR_LENGTH;
}

/** An empty table, with room for the `bold` shower too. */
export function meteorEmpty(): number[] {
  return Array.from({ length: METEOR_BOLD_SLOTS * FIELDS }, (_, i) => (i % FIELDS === 0 ? -1 : 0));
}

/** The stroke, and the opacities of the head and of the tail behind it (they do not overlap). */
export function meteorLook(presence?: VisualizerPresence, bold?: boolean) {
  if (presence === 'plate') {
    return bold === true ? { stroke: 2.6, head: 0.5, tail: 0.28 } : { stroke: 2, head: 0.55, tail: 0.28 };
  }
  return { stroke: bold === true ? 2.2 : 1.5, head: 0.42, tail: 0.2 };
}

/** The streak's three points from its head at the origin: the head, where the tail begins, the end. */
export function meteorShape(bold?: boolean) {
  const length = meteorLength(bold);
  const at = (share: number) => ({ x: -DX * length * share, y: -DY * length * share });
  return { head: at(0), neck: at(HEAD_SHARE), end: at(1) };
}

/** Half the screen along the slant: at ±this (and beyond) from the middle there is no screen left. */
export function meteorHalf(screen: Screen): number {
  'worklet';
  return (Math.abs(DX) * screen.width + DY * screen.height) / 2;
}

/** How long flight `index` takes, ms. */
export function meteorLife(seed: number, index: number, screen: Screen, bold?: boolean): number {
  'worklet';
  const speed = METEOR_SPEED_MIN + (METEOR_SPEED_MAX - METEOR_SPEED_MIN) * scatter(seed, index * 2 + 1);
  return ((2 * (meteorHalf(screen) + MARGIN) + meteorLength(bold)) / speed) * 1000;
}

/** A head `along` px from the screen's middle on the slant, on flight `index`'s own track. */
export function meteorPoint(seed: number, index: number, along: number, screen: Screen): { x: number; y: number } {
  'worklet';
  const breadth = (DY * screen.width + Math.abs(DX) * screen.height) / 2;
  const across = (2 * scatter(seed, index * 2) - 1) * breadth * SPREAD;
  return {
    x: screen.width / 2 + DX * along - DY * across,
    y: screen.height / 2 + DY * along + DX * across,
  };
}

/**
 * The head of flight `index`, `ageMs` after it set out. Before its start it
 * waits out of sight; once over, or with a broken age, it is out of sight past
 * the far side.
 */
export function meteorAt(
  seed: number,
  index: number,
  ageMs: number,
  screen: Screen,
  bold?: boolean,
): { x: number; y: number } {
  'worklet';
  const life = meteorLife(seed, index, screen, bold);
  const share = ageMs >= 0 && ageMs < life ? ageMs / life : ageMs < 0 ? 0 : 1;
  const reach = meteorHalf(screen) + MARGIN;
  return meteorPoint(seed, index, -reach + share * (2 * reach + meteorLength(bold)), screen);
}

/** The still picture of reduced motion: the slots strewn along the slant. */
export function meteorStill(seed: number, slot: number, screen: Screen, bold?: boolean): { x: number; y: number } {
  'worklet';
  const along = (1.4 * slot) / (meteorSlots(bold) - 1) - 0.7;
  return meteorPoint(seed, slot, along * meteorHalf(screen), screen);
}

export interface MeteorInput {
  energy: number;
  silence: number;
  gain: number;
  /** A kime line lands on this frame. */
  kime: boolean;
}

export interface MeteorFrame {
  clock: number;
  /** Streaks owed, in whole and part. */
  due: number;
  /** The slot a new streak sets out in; -1 for none. */
  slot: number;
  /** Nothing is out and nothing is due: the frame changes nothing. */
  settled: boolean;
}

/** One frame of the shower. Silence sends nothing out and lets the last flights end. */
export function meteorFrame(
  from: { clock: number; due: number; flights: readonly number[] },
  seed: number,
  input: MeteorInput,
  dtMs: number,
  screen: Screen,
  bold?: boolean,
): MeteorFrame {
  'worklet';
  const sound = input.silence < 0.5;
  const clock = from.clock + dtMs;
  let free = -1;
  let out = false;
  for (let i = 0; i < meteorSlots(bold); i += 1) {
    const born = from.flights[i * FIELDS] ?? -1;
    const flying = born >= 0 && clock - born < meteorLife(seed, from.flights[i * FIELDS + 1] ?? 0, screen, bold);
    if (flying) out = true;
    else if (free < 0) free = i;
  }
  if (!sound) return { clock: out ? clock : from.clock, due: 0, slot: -1, settled: !out && from.due === 0 };
  const reading = bandTarget(input.energy, input.silence, input.gain);
  const rate = (METEOR_RATE_MIN + (METEOR_RATE_MAX - METEOR_RATE_MIN) * reading) * (bold === true ? BOLD_RATE : 1);
  const owed = (from.due >= 0 ? from.due : 0) + (rate * dtMs) / 1000 + (input.kime ? METEOR_KIME : 0);
  const due = owed > DUE_MAX ? DUE_MAX : owed;
  const sets = due >= 1 && free >= 0;
  return { clock, due: sets ? due - 1 : due, slot: sets ? free : -1, settled: false };
}

/** The table with flight `index` setting out at `clock` in `slot`. A new array. */
export function meteorBirth(flights: readonly number[], slot: number, clock: number, index: number): number[] {
  'worklet';
  const next: number[] = [];
  for (let i = 0; i < flights.length; i += FIELDS) {
    const own = i === slot * FIELDS;
    next.push(own ? clock : flights[i]!);
    next.push(own ? index : flights[i + 1]!);
  }
  return next;
}

/** Where the streak of `slot` is: its flight's head, or out of sight while the slot is empty. */
export function meteorSlotAt(
  flights: readonly number[],
  slot: number,
  clock: number,
  seed: number,
  screen: Screen,
  bold?: boolean,
): { x: number; y: number } {
  'worklet';
  const born = flights[slot * FIELDS] ?? -1;
  return meteorAt(seed, flights[slot * FIELDS + 1] ?? 0, born >= 0 ? clock - born : Infinity, screen, bold);
}

/** The worst case: every slot's streak whole inside the screen. None of it is a flash. */
export function meteorBudget(presence?: VisualizerPresence, bold?: boolean): VisualizerBudget {
  const { stroke, head, tail } = meteorLook(presence, bold);
  const streak = meteorLength(bold) * stroke * (HEAD_SHARE * head + (1 - HEAD_SHARE) * tail);
  return { steadyInk: meteorSlots(bold) * streak, flashArea: 0, flashInk: 0 };
}
