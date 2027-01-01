import { createClockConverter } from '../clockConverter';

test('offset is the median of native minus js samples', () => {
  const native = [1000, 1001, 1500, 1002, 1003][Symbol.iterator]();
  const js = [0, 0, 0, 0, 0][Symbol.iterator]();
  const c = createClockConverter(() => native.next().value as number, () => js.next().value as number);
  expect(c.offsetMs).toBe(1002);
  expect(c.toJsMs(2002)).toBe(1000);
});
test('toJsMs never goes backwards', () => {
  const c = createClockConverter(() => 100, () => 0, 1);
  expect(c.toJsMs(500)).toBe(400);
  expect(c.toJsMs(480)).toBe(400);
  expect(c.toJsMs(520)).toBe(420);
});
test('recalibrate takes in a sleep that only the JS clock counted', () => {
  let nativeMs = 1_000;
  let jsMs = 0;
  const c = createClockConverter(() => nativeMs, () => jsMs);
  expect(c.toJsMs(1_500)).toBe(500);
  // The device slept for 60 s: the native clock stood still, the JS one did not.
  nativeMs = 2_000;
  jsMs = 61_000;
  expect(c.toJsMs(2_000)).toBe(1_000);
  c.recalibrate();
  expect(c.toJsMs(2_000)).toBe(61_000);
  expect(c.toJsMs(2_500)).toBe(61_500);
});
