import { earLevelFromDb } from '../../audio/earLevel';
import { RISE_HOLD_MS, createSoundRiseWatch, type SoundRiseWatch } from '../soundRise';

const STEP_MS = 50;
const ROOM_DB = -66;
const MUSIC_DB = -50;

/** Holds `db` over [fromMs, toMs); when rises were reported. */
const hold = (
  watch: SoundRiseWatch,
  fromMs: number,
  toMs: number,
  db: number | ((ms: number) => number),
  silence = false,
): number[] => {
  const risen: number[] = [];
  for (let nowMs = fromMs; nowMs < toMs; nowMs += STEP_MS) {
    const energy = earLevelFromDb(typeof db === 'number' ? db : db(nowMs));
    if (watch.push({ nowMs, energy, silence })) risen.push(nowMs);
  }
  return risen;
};

test('music starting over the noise of the room is reported once, after the hold', () => {
  const watch = createSoundRiseWatch();
  expect(hold(watch, 0, 10_000, ROOM_DB)).toEqual([]);
  const risen = hold(watch, 10_000, 60_000, MUSIC_DB);
  expect(risen).toHaveLength(1);
  expect(risen[0]! - 10_000).toBeLessThanOrEqual(RISE_HOLD_MS + STEP_MS);
});

test('a knock, and the ordinary swing of a level, are not rises', () => {
  const watch = createSoundRiseWatch();
  hold(watch, 0, 10_000, ROOM_DB);
  expect(hold(watch, 10_000, 10_500, MUSIC_DB)).toEqual([]);
  expect(hold(watch, 10_500, 30_000, ROOM_DB)).toEqual([]);
  // ±3 dB every second.
  expect(hold(watch, 30_000, 90_000, (ms) => ROOM_DB + (ms % 2_000 < 1_000 ? 3 : -3))).toEqual([]);
});

test('the next track after some seconds of room noise is a rise again', () => {
  const watch = createSoundRiseWatch();
  hold(watch, 0, 10_000, ROOM_DB);
  expect(hold(watch, 10_000, 40_000, MUSIC_DB)).toHaveLength(1);
  expect(hold(watch, 40_000, 45_000, ROOM_DB)).toEqual([]);
  expect(hold(watch, 45_000, 60_000, MUSIC_DB)).toHaveLength(1);
});

test('silence starts it over: the sound after it is the edge, not a rise', () => {
  const watch = createSoundRiseWatch();
  hold(watch, 0, 10_000, ROOM_DB);
  expect(hold(watch, 10_000, 12_000, -80, true)).toEqual([]);
  expect(hold(watch, 12_000, 30_000, MUSIC_DB)).toEqual([]);
});
