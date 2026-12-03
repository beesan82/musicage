import { earLevelFromDb } from '../../audio/earLevel';
import {
  SHIFT_HOLD_MS,
  SHIFT_REFERENCE_MS,
  createSongShiftWatch,
  type SongShiftFrame,
  type SongShiftWatch,
} from '../songShift';

interface Sound {
  lowDb: number;
  midDb: number;
  highDb: number;
  levelDb: number;
}

// Two made-up sounds: B's low band sits 12 dB further over its mid band.
const A: Sound = { lowDb: -50, midDb: -55, highDb: -65, levelDb: -50 };
const B: Sound = { lowDb: -40, midDb: -57, highDb: -67, levelDb: -50 };
const LOUD: Sound = { lowDb: -34, midDb: -39, highDb: -49, levelDb: -34 };

const frameOf = (timestampMs: number, sound: Sound | null): SongShiftFrame =>
  sound === null
    ? { timestampMs, energy: 0, low: 0, mid: 0, high: 0, silence: true }
    : {
        timestampMs,
        energy: earLevelFromDb(sound.levelDb),
        low: earLevelFromDb(sound.lowDb),
        mid: earLevelFromDb(sound.midDb),
        high: earLevelFromDb(sound.highDb),
        silence: false,
      };

/** Plays `sound` (null = silence) from `fromMs` for `forMs`; the times it fired at. */
const play = (watch: SongShiftWatch, sound: Sound | null, fromMs: number, forMs: number): number[] => {
  const fired: number[] = [];
  for (let t = fromMs; t < fromMs + forMs; t += 20) {
    if (watch.push(frameOf(t, sound))) fired.push(t);
  }
  return fired;
};

test('a steady sound never reports a change', () => {
  const watch = createSongShiftWatch();
  expect(play(watch, A, 0, 180_000)).toEqual([]);
});

test('a sustained change of the band balance is reported once, after the hold', () => {
  const watch = createSongShiftWatch();
  expect(play(watch, A, 0, 30_000)).toEqual([]);

  const fired = play(watch, B, 30_000, 60_000);
  expect(fired).toHaveLength(1);
  const afterMs = fired[0]! - 30_000;
  expect(afterMs).toBeGreaterThanOrEqual(SHIFT_HOLD_MS);
  expect(afterMs).toBeLessThan(16_000);
});

test('a sustained change of the level alone is reported too', () => {
  const watch = createSongShiftWatch();
  play(watch, A, 0, 30_000);
  expect(play(watch, LOUD, 30_000, 30_000)).toHaveLength(1);
});

test('a change that does not last is not reported', () => {
  const watch = createSongShiftWatch();
  play(watch, A, 0, 30_000);
  expect(play(watch, B, 30_000, 3_000)).toEqual([]);
  expect(play(watch, A, 33_000, 60_000)).toEqual([]);
});

test('nothing is reported before the reference has heard enough', () => {
  const watch = createSongShiftWatch();
  play(watch, A, 0, 5_000);
  // B from 5 s on: by the time the reference is trusted it is mostly B.
  const fired = play(watch, B, 5_000, SHIFT_REFERENCE_MS - 5_000);
  expect(fired).toEqual([]);
});

test('silence is neither heard nor counted: the hold is in audible time', () => {
  const watch = createSongShiftWatch();
  // Silence does not build the reference.
  play(watch, null, 0, 60_000);
  play(watch, A, 60_000, 10_000);
  expect(play(watch, B, 70_000, 9_000)).toEqual([]);

  // A long silence in the middle of the song is not a change of sound.
  const other = createSongShiftWatch();
  play(other, A, 0, 30_000);
  expect(play(other, null, 30_000, 30_000)).toEqual([]);
  expect(play(other, A, 60_000, 30_000)).toEqual([]);
});

test('after a report the watch learns the new sound before it can report again', () => {
  const watch = createSongShiftWatch();
  play(watch, A, 0, 30_000);
  const first = play(watch, B, 30_000, 20_000);
  expect(first).toHaveLength(1);
  // The same sound going on is not a second change...
  expect(play(watch, B, 50_000, 120_000)).toEqual([]);
  // ...and a change back is reported against the new reference.
  expect(play(watch, A, 170_000, 30_000)).toHaveLength(1);
});

test('reset forgets the reference', () => {
  const watch = createSongShiftWatch();
  play(watch, A, 0, 30_000);
  watch.reset();
  expect(play(watch, B, 30_000, 15_000)).toEqual([]);
});

test('broken values and timestamps neither throw nor report', () => {
  const watch = createSongShiftWatch();
  play(watch, A, 0, 30_000);
  for (let i = 0; i < 2_000; i += 1) {
    const broken: SongShiftFrame = {
      timestampMs: Number.NaN,
      energy: Number.NaN,
      low: Number.POSITIVE_INFINITY,
      mid: -1,
      high: Number.NaN,
      silence: false,
    };
    expect(watch.push(broken)).toBe(false);
  }
  // A frame after a long stall counts for one capped step, not for the stall.
  expect(watch.push(frameOf(900_000, B))).toBe(false);
});
