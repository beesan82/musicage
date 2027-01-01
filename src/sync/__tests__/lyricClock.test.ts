import { anchorFromRecognition, anchorShiftMs, shiftAnchor, songPositionMs } from '../lyricClock';

test('songPositionMs advances by the monotonic delta', () => {
  expect(songPositionMs({ offsetMs: 30_000, anchoredAtMonotonicMs: 1000 }, 2500)).toBe(31_500);
});

test('songPositionMs equals the offset at the anchor instant', () => {
  expect(songPositionMs({ offsetMs: 12_345, anchoredAtMonotonicMs: 777 }, 777)).toBe(12_345);
});

test('anchorFromRecognition maps offset and matched time', () => {
  expect(anchorFromRecognition({ currentOffsetMs: 30_000, matchedAtMonotonicMs: 1_000 })).toEqual({
    offsetMs: 30_000,
    anchoredAtMonotonicMs: 1_000,
  });
});

test('a match part-way through a song puts the clock at that place, plus the time since the match', () => {
  // Matched at 1:23.400 of the song at monotonic 50_000; the lyrics arrived
  // 1_800 ms later (the lookup), and the clock is read then.
  const anchor = anchorFromRecognition({ currentOffsetMs: 83_400, matchedAtMonotonicMs: 50_000 });
  expect(songPositionMs(anchor, 51_800)).toBe(85_200);
});

test('a re-sync replaces the anchor: the position follows the new match, not the old one', () => {
  const first = anchorFromRecognition({ currentOffsetMs: 10_000, matchedAtMonotonicMs: 1_000 });
  // By the re-sync the record had run 600 ms ahead of the first anchor's clock.
  const again = anchorFromRecognition({ currentOffsetMs: 70_600, matchedAtMonotonicMs: 61_000 });
  expect(songPositionMs(first, 61_000)).toBe(70_000);
  expect(songPositionMs(again, 61_000)).toBe(70_600);
  expect(songPositionMs(again, 62_000)).toBe(71_600);
});
