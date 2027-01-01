import {
  DEGREES_PER_STEP,
  OFFSET_LIMIT_MS,
  OFFSET_STEP_MS,
  angleDelta,
  formatOffset,
  offsetOfTurn,
  touchAngle,
  turnDial,
  turnOfOffset,
} from '../offsetDial';

test('the range is ±10 s in steps of 0.1 s', () => {
  expect(OFFSET_LIMIT_MS).toBe(10_000);
  expect(OFFSET_STEP_MS).toBe(100);
});

test('a touch is read as degrees clockwise from the top, and not at all at the centre', () => {
  expect(touchAngle(0, -40)).toBeCloseTo(0);
  expect(touchAngle(40, 0)).toBeCloseTo(90);
  expect(Math.abs(touchAngle(0, 40)!)).toBeCloseTo(180);
  expect(touchAngle(-40, 0)).toBeCloseTo(-90);
  expect(touchAngle(3, 3)).toBeNull();
});

test('the turn between two angles goes the short way, also across the bottom', () => {
  expect(angleDelta(10, 40)).toBe(30);
  expect(angleDelta(40, 10)).toBe(-30);
  expect(angleDelta(170, -170)).toBe(20);
  expect(angleDelta(-170, 170)).toBe(-20);
});

test('one notch is one step, to either side, and less than half a notch is none', () => {
  expect(offsetOfTurn(DEGREES_PER_STEP)).toBe(100);
  expect(offsetOfTurn(-DEGREES_PER_STEP)).toBe(-100);
  expect(offsetOfTurn(DEGREES_PER_STEP * 0.4)).toBe(0);
  expect(offsetOfTurn(-DEGREES_PER_STEP * 0.4)).toBe(0);
  expect(offsetOfTurn(360)).toBe(3_000);
});

test('turning back the same way returns to the start', () => {
  let turn = 0;
  for (let i = 0; i < 20; i++) turn = turnDial(turn, 9);
  expect(offsetOfTurn(turn)).toBe(1_500);
  for (let i = 0; i < 20; i++) turn = turnDial(turn, -9);
  expect(offsetOfTurn(turn)).toBe(0);
});

test.each([1, -1])('it stops at the end (side %i), and the way back starts at once', (side) => {
  let turn = 0;
  for (let i = 0; i < 200; i++) turn = turnDial(turn, side * 30);
  expect(offsetOfTurn(turn)).toBe(side * OFFSET_LIMIT_MS);
  expect(offsetOfTurn(turnDial(turn, -side * DEGREES_PER_STEP))).toBe(
    side * (OFFSET_LIMIT_MS - OFFSET_STEP_MS),
  );
});

test('every offset survives the way to a turn and back', () => {
  for (let ms = -OFFSET_LIMIT_MS; ms <= OFFSET_LIMIT_MS; ms += OFFSET_STEP_MS) {
    expect(offsetOfTurn(turnOfOffset(ms))).toBe(ms);
  }
});

test('the offset is written in seconds with its sign', () => {
  expect(formatOffset(1_200)).toBe('+1.2秒');
  expect(formatOffset(-800)).toBe('−0.8秒');
  expect(formatOffset(0)).toBe('±0.0秒');
  expect(formatOffset(-30)).toBe('±0.0秒');
  expect(formatOffset(10_000)).toBe('+10.0秒');
});
