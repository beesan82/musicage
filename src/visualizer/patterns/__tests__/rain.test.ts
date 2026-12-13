import { rainBirth, rainPoint, rainShape } from '../rain';
import { rippleAlive, RIPPLE_LIFE_MS } from '../ripple';

const box = { left: 10, right: 210, top: 20, bottom: 620 };
test('曲と雫番号で版面内の着水点が決まる', () => {
  const p = rainPoint(42, 3, box);
  expect(rainPoint(42, 3, box)).toEqual(p);
  expect(rainPoint(43, 3, box)).not.toEqual(p);
  expect(rainPoint(42, 4, box)).not.toEqual(p);
  expect(p.x).toBeGreaterThanOrEqual(box.left);
  expect(p.x).toBeLessThanOrEqual(box.right);
  expect(p.y).toBeGreaterThanOrEqual(box.top);
  expect(p.y).toBeLessThanOrEqual(box.bottom);
});
test('拍で1〜3個落ち、連打でも同時に4個まで', () => {
  const quiet = rainBirth([], 0, 42, 0, 0, box);
  expect(quiet.nextIndex).toBe(1);
  const loud = rainBirth(quiet.rings, 200, 42, 1, 1, box);
  expect(loud.nextIndex).toBe(4);
  const full = rainBirth(loud.rings, 400, 42, 4, 1, box);
  expect(full.rings).toHaveLength(16);
  for (let i = 0; i < 4; i++) expect(rippleAlive(full.rings, i, 400)).toBe(true);
});
test('落下してから輪が広がり、寿命で消える', () => {
  expect(rainShape(0).lift).toBeGreaterThan(rainShape(60).lift);
  expect(rainShape(0).ring).toBe(0);
  expect(rainShape(120).drop).toBe(0);
  expect(rainShape(500).radius).toBeGreaterThan(rainShape(120).radius);
  expect(rainShape(500).ring).toBeLessThan(rainShape(120).ring);
  expect(rainShape(RIPPLE_LIFE_MS).ring).toBe(0);
});
