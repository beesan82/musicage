import type { PatternChoice } from './patternChoice';

// The small pictures of the background strip (design spec §9.1 "手動の固定"):
// each pattern's shape, standing still, from a few boxes and circles. They are
// signs to pick by, not renderings: no pattern code runs for them, so the
// strip costs nothing per frame while the stage behind it is playing.

/** The picture's size, in pt; every coordinate below is inside it. */
export const PREVIEW_WIDTH = 64;
export const PREVIEW_HEIGHT = 36;

/** One box, drawn in the ink. A circle is a box with half its side as the radius. */
export interface PreviewShape {
  x: number;
  y: number;
  width: number;
  height: number;
  radius?: number;
  /** Degrees, about the box's own centre. */
  rotate?: number;
  /** Only the edge, 1pt. */
  outline?: boolean;
  /** 0..1; 1 unless given. */
  opacity?: number;
}

const range = (count: number): number[] => Array.from({ length: count }, (_, i) => i);

const box = (x: number, y: number, width: number, height: number, rest: Partial<PreviewShape> = {}): PreviewShape => ({
  x,
  y,
  width,
  height,
  ...rest,
});

const circle = (cx: number, cy: number, radius: number, rest: Partial<PreviewShape> = {}): PreviewShape =>
  box(cx - radius, cy - radius, radius * 2, radius * 2, { radius, ...rest });

/** A 1pt line from `from` to `to` pt out of a centre, at `degrees`. */
const ray = (
  cx: number,
  cy: number,
  from: number,
  to: number,
  degrees: number,
  rest: Partial<PreviewShape> = {},
): PreviewShape => {
  const angle = (degrees * Math.PI) / 180;
  const middle = (from + to) / 2;
  const length = to - from;
  return box(cx + Math.cos(angle) * middle - length / 2, cy + Math.sin(angle) * middle - 0.5, length, 1, {
    rotate: degrees,
    ...rest,
  });
};

/** `meteor` is never in the strip (patterns.ts THEME_PATTERNS). */
export const PATTERN_PREVIEWS: Readonly<Record<Exclude<PatternChoice, 'bars' | 'meteor'>, readonly PreviewShape[]>> = {
  // The draw: one of several, so three different signs side by side.
  auto: [
    ...[8, 14, 10].map((height, i) => box(8 + i * 4, 25 - height, 2, height)),
    circle(32, 18, 7, { outline: true }),
    circle(32, 18, 3, { outline: true }),
    ...range(6).map((i) => circle(47 + (i % 2) * 7, 12 + Math.floor(i / 2) * 6, 1.5)),
  ],
  strings: [
    ...range(6).map((i) => box(4, 6 + i * 5, 56, 1, { opacity: i === 2 ? 1 : 0.5 })),
    circle(42, 16.5, 2),
  ],
  snow: [
    [9, 8, 1.5],
    [22, 5, 1],
    [35, 10, 2],
    [50, 6, 1.5],
    [15, 18, 1],
    [28, 21, 1.5],
    [44, 19, 1],
    [57, 16, 1.5],
    [8, 29, 2],
    [21, 31, 1],
    [38, 29, 1.5],
    [52, 28, 1],
  ].map(([x, y, radius]) => circle(x!, y!, radius!)),
  fog: [
    box(-6, 5, 46, 7, { radius: 3.5, opacity: 0.2 }),
    box(20, 11, 52, 8, { radius: 4, opacity: 0.35 }),
    box(-8, 18, 52, 7, { radius: 3.5, opacity: 0.25 }),
    box(16, 24, 44, 7, { radius: 3.5, opacity: 0.4 }),
  ],
  moonpath: [
    circle(32, 8, 4),
    box(4, 16, 56, 1, { opacity: 0.4 }),
    ...[5, 9, 7, 13, 17].map((width, i) => box(32 - width / 2, 19 + i * 3, width, 1, { opacity: 0.9 - i * 0.12 })),
  ],
  'bars-bold': range(10).map((i) => {
    const height = [9, 15, 21, 13, 24, 18, 10, 16, 12, 7][i]!;
    return box(8 + i * 5, 32 - height, 3, height);
  }),
  wave: range(28).map((i) => circle(5 + i * 2, 18 + Math.sin((i / 28) * Math.PI * 4) * 8, 1)),
  ripple: [3, 8, 14, 21].map((radius, i) => circle(32, 18, radius, { outline: true, opacity: 1 - i * 0.2 })),
  rain: [
    [8, 4],
    [18, 14],
    [26, 2],
    [34, 18],
    [42, 7],
    [50, 16],
    [57, 3],
  ].map(([x, y]) => box(x!, y!, 1, 13, { rotate: 12, opacity: 0.8 })),
  lantern: [
    [14, 21, 5],
    [33, 13, 6],
    [51, 23, 4],
  ].flatMap(([x, y, radius]) => [circle(x!, y!, radius! + 3, { opacity: 0.25 }), circle(x!, y!, radius! - 1)]),
  stipple: range(32).map((i) => {
    const column = i % 8;
    const row = Math.floor(i / 8);
    return circle(8 + column * 7, 6 + row * 8, 0.75 + (3 - Math.abs(row - 1.5) - Math.abs(column - 3.5) / 2) * 0.5);
  }),
  squeeze: [4, 9, 13, 16, 18, 20, 23, 27, 32].map((y) => box(4, y, 56, 1, { opacity: 0.8 })),
  // Rising steam: bulging cells, every other column half a cell lower.
  tatewaku: range(5).flatMap((column) =>
    range(3).map((row) =>
      box(6 + column * 11, (column % 2 === 0 ? -9 : -18) + row * 18, 9, 18, { radius: 4.5, outline: true, opacity: 0.8 }),
    ),
  ),
  ring: range(20).map((i) => ray(32, 18, 9, 13 + (i % 3), i * 18)),
  landscape: [
    box(0, 15, 64, 1),
    ...[20, 40, 65, 90, 115, 140, 160].map((degrees) => ray(32, 15, 0, 40, degrees, { opacity: 0.5 })),
    box(0, 20, 64, 1, { opacity: 0.6 }),
    box(0, 28, 64, 1, { opacity: 0.6 }),
  ],
  moire: [26, 38].flatMap((x) => [4, 8, 12, 16].map((radius) => circle(x, 18, radius, { outline: true, opacity: 0.6 }))),
  suminagashi: [
    box(6, 4, 50, 28, { radius: 14, rotate: -10, outline: true, opacity: 0.4 }),
    box(13, 8, 38, 20, { radius: 10, rotate: -4, outline: true, opacity: 0.6 }),
    box(19, 12, 25, 12, { radius: 6, rotate: 5, outline: true, opacity: 0.8 }),
    box(26, 15, 12, 5, { radius: 2.5, rotate: 12, outline: true }),
  ],
  // A lit floor, and a standing form with its shadow thrown across it.
  shadow: [
    box(8, 21, 48, 12, { radius: 6, opacity: 0.2 }),
    box(20, 6, 4, 19),
    box(20, 24, 26, 4, { rotate: 14, opacity: 0.5 }),
  ],
};
