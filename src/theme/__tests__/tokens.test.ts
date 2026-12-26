import { MIN_TOUCH, RADIUS, SPACE, TYPE } from '../tokens';

describe('design tokens (docs/design-tokens.md)', () => {
  test('spacing and corners sit on the 4pt grid', () => {
    for (const value of [...Object.values(SPACE), ...Object.values(RADIUS)]) {
      expect(value % 4).toBe(0);
    }
  });

  test('type steps down from the heading, with room between the lines', () => {
    const sizes = [TYPE.heading, TYPE.body, TYPE.note, TYPE.dev].map((t) => t.fontSize);
    expect(sizes).toEqual([...sizes].sort((a, b) => b - a));
    expect(new Set(sizes).size).toBe(sizes.length);
    for (const { fontSize, lineHeight } of Object.values(TYPE)) {
      expect(lineHeight).toBeGreaterThan(fontSize);
    }
  });

  test('a touch target is at least 44pt', () => {
    expect(MIN_TOUCH).toBeGreaterThanOrEqual(44);
  });
});
