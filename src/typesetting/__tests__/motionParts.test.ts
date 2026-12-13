import {
  ENTRANCE_DURATION_MS,
  entranceDone,
  entranceDurationMs,
  exitDurationMs,
  exitForEntrance,
  glyphTransform,
  PART_EXIT_MS,
  type MotionInput,
} from '../motion';

// The build 15c line parts in the glyph motion (design spec §9.2): the
// tracking entrances, kakejiku, and the proof-delete and condense exits. The
// extended breathe hold is tested with the other holds in motion.test.ts.

const base: MotionInput = {
  entrance: 'cut',
  hold: 'still',
  elapsedMs: 0,
  glyphIndex: 0,
  glyphCount: 5,
  emphasized: false,
  timeMs: 0,
  lastOnsetAtMs: 0,
  nextBeatAtMs: 0,
  periodMs: 0,
  low: 0,
  feel: 1,
  bar: 0,
  confidence: 1,
  reducedMotion: false,
  seed: 1,
  phaseOffset: 0,
  anticipationMs: 0,
  exiting: false,
};
const identity = { dx: 0, dy: 0, scale: 1, opacity: 1, rotateDeg: 0 };
const at = (o: Partial<MotionInput>) => glyphTransform({ ...base, ...o });

describe('track-in', () => {
  const t = (elapsedMs: number, o: Partial<MotionInput> = {}) =>
    at({ entrance: 'track-in', elapsedMs, trackX: 0, trackY: 40, ...o });

  test('closes from its open letter-spacing to home in 600 ms while it inks in', () => {
    expect(ENTRANCE_DURATION_MS['track-in']).toBe(600);
    expect(t(0)).toEqual({ ...identity, dy: 40, opacity: 0 });
    const mid = t(300);
    expect(mid.dy).toBeCloseTo(40 * 0.125, 10);
    expect(mid.opacity).toBeCloseTo(0.875, 10);
    expect(t(600)).toEqual(identity);
    expect(t(5000)).toEqual(identity);
    // Decelerating, never past home.
    let previous = 40;
    for (let ms = 50; ms <= 600; ms += 50) {
      const dy = t(ms).dy;
      expect(dy).toBeLessThan(previous);
      expect(dy).toBeGreaterThanOrEqual(0);
      previous = dy;
    }
  });

  test('every glyph moves at once: there is no stagger', () => {
    expect(entranceDurationMs('track-in', 14)).toBe(600);
    expect(entranceDurationMs('track-in', 14, 500)).toBe(600);
    const opacities = [0, 5, 13].map((glyphIndex) => t(200, { glyphIndex, glyphCount: 14 }).opacity);
    expect(new Set(opacities).size).toBe(1);
    // The share of the way home is the same for every glyph, whatever its own distance.
    expect(t(200, { trackY: -80 }).dy / -80).toBeCloseTo(t(200).dy / 40, 10);
  });

  test('the glyph never changes size, and nothing in the room moves it', () => {
    for (let ms = 0; ms <= 700; ms += 50) {
      expect(t(ms).scale).toBe(1);
      expect(t(ms).rotateDeg).toBe(0);
      expect(t(ms, { low: 1, lastOnsetAtMs: 5, timeMs: 10, periodMs: 500, nextBeatAtMs: 300 })).toEqual(t(ms));
    }
  });

  test('a horizontal line closes along x', () => {
    expect(at({ entrance: 'track-in', elapsedMs: 0, trackX: -30, trackY: 0 })).toEqual({
      ...identity,
      dx: -30,
      opacity: 0,
    });
  });

  test('without the part geometry it is a plain ink-in', () => {
    expect(at({ entrance: 'track-in', elapsedMs: 300 })).toEqual({ ...identity, opacity: expect.closeTo(0.875, 10) });
  });
});

describe('track-out', () => {
  const t = (elapsedMs: number, o: Partial<MotionInput> = {}) =>
    at({ entrance: 'track-out', elapsedMs, trackX: 6, trackY: 0, ...o });

  test('opens from its closed letter-spacing to home in 500 ms', () => {
    expect(ENTRANCE_DURATION_MS['track-out']).toBe(500);
    expect(entranceDurationMs('track-out', 14)).toBe(500);
    expect(t(0)).toEqual({ ...identity, dx: 6, opacity: 0 });
    expect(t(250).dx).toBeCloseTo(6 * 0.125, 10);
    expect(t(500)).toEqual(identity);
  });

  test('the closed-up line inks in quickly and the glyphs never change size', () => {
    expect(t(100).opacity).toBeCloseTo(0.5, 10);
    expect(t(200).opacity).toBe(1);
    for (let ms = 0; ms <= 500; ms += 50) expect(t(ms).scale).toBe(1);
  });
});

describe('the hold starts once a tracking entrance is done', () => {
  test('breathe does not move the glyph during track-in', () => {
    const during = at({ entrance: 'track-in', hold: 'breathe', elapsedMs: 300, timeMs: 1000, emY: 40, trackY: 40 });
    expect(during.scale).toBe(1);
    expect(during.dy).toBeCloseTo(5, 10);
    const after = at({ entrance: 'track-in', hold: 'breathe', elapsedMs: 600, timeMs: 1000, emY: 40, trackY: 40 });
    expect(after.scale).toBeCloseTo(1.015, 10);
    expect(after.dy).toBeCloseTo(1.6, 10);
  });
});

describe('kakejiku', () => {
  test('the glyphs neither move nor fade: the stage reveals them under the rod', () => {
    for (const elapsedMs of [-200, 0, 1, 400, 800, 5000]) {
      for (const glyphIndex of [0, 2, 4]) {
        expect(at({ entrance: 'kakejiku', elapsedMs, glyphIndex, anticipationMs: 200 })).toEqual(identity);
      }
    }
  });

  test('the rod rolls for 800 ms, or two beats when that is shorter', () => {
    expect(ENTRANCE_DURATION_MS.kakejiku).toBe(800);
    expect(entranceDurationMs('kakejiku', 5)).toBe(800);
    expect(entranceDurationMs('kakejiku', 5, 0)).toBe(800);
    expect(entranceDurationMs('kakejiku', 5, 500)).toBe(800);
    expect(entranceDurationMs('kakejiku', 5, 400)).toBe(800);
    expect(entranceDurationMs('kakejiku', 5, 350)).toBe(700);
    expect(entranceDurationMs('kakejiku', 5, 333)).toBe(666);
  });

  test('the length never depends on how long the line is', () => {
    expect(entranceDurationMs('kakejiku', 1)).toBe(entranceDurationMs('kakejiku', 40));
    expect(entranceDurationMs('kakejiku', 1, 300)).toBe(entranceDurationMs('kakejiku', 40, 300));
  });

  test('the hold waits for the rod', () => {
    const onset = { timeMs: 10_000, lastOnsetAtMs: 10_000 };
    expect(entranceDone('kakejiku', 5, 799)).toBe(false);
    expect(at({ entrance: 'kakejiku', hold: 'pulse', elapsedMs: 799, ...onset }).scale).toBe(1);
    expect(at({ entrance: 'kakejiku', hold: 'pulse', elapsedMs: 800, ...onset }).scale).toBeCloseTo(1.06, 10);
  });
});

describe('the exits of the new entrances', () => {
  test('a line that entered by a build 15c entrance fades unless its direction names an exit', () => {
    expect(exitForEntrance('kakejiku')).toBe('fade');
    expect(exitForEntrance('track-in')).toBe('fade');
    expect(exitForEntrance('track-out')).toBe('fade');
    expect(exitDurationMs('kakejiku', 5, 0)).toBe(300);
    expect(at({ entrance: 'track-in', exiting: true, elapsedMs: 150, trackY: 40 })).toEqual({
      ...identity,
      opacity: 0.5,
    });
  });

  test('auto is the default: the exit derived from the entrance, as before', () => {
    for (const entrance of ['drop', 'scatter', 'trace', 'fade', 'cut'] as const) {
      expect(exitDurationMs(entrance, 7, 400, 'auto')).toBe(exitDurationMs(entrance, 7, 400));
      expect(at({ entrance, exiting: true, elapsedMs: 100, exit: 'auto', glyphIndex: 2 })).toEqual(
        at({ entrance, exiting: true, elapsedMs: 100, glyphIndex: 2 }),
      );
    }
  });
});

describe('proof-delete', () => {
  const x = (elapsedMs: number, o: Partial<MotionInput> = {}) =>
    at({ entrance: 'fade', exiting: true, exit: 'proof-delete', elapsedMs, ...o });

  test('runs 480 ms without a grid and within one beat with one, whatever the entrance and the length', () => {
    expect(PART_EXIT_MS).toBe(480);
    expect(exitDurationMs('fade', 5, 0, 'proof-delete')).toBe(480);
    expect(exitDurationMs('fade', 5, 1000, 'proof-delete')).toBe(480);
    expect(exitDurationMs('fade', 5, 400, 'proof-delete')).toBe(400);
    expect(exitDurationMs('cut', 5, 0, 'proof-delete')).toBe(480);
    expect(exitDurationMs('trace', 60, 0, 'proof-delete')).toBe(480);
  });

  test('the glyphs stay where they are and fade from the head of the line', () => {
    for (let ms = 0; ms <= 480; ms += 40) {
      for (const glyphIndex of [0, 2, 4]) {
        expect(x(ms, { glyphIndex })).toMatchObject({ dx: 0, dy: 0, scale: 1, rotateDeg: 0 });
      }
    }
    expect(x(0).opacity).toBe(1);
    expect(x(120, { glyphIndex: 0 }).opacity).toBeCloseTo(0.5, 10);
    expect(x(120, { glyphIndex: 2 }).opacity).toBe(1);
    expect(x(200, { glyphIndex: 2 }).opacity).toBeCloseTo(0.5, 10);
    const at150 = [0, 1, 2, 3, 4].map((glyphIndex) => x(150, { glyphIndex }).opacity);
    for (let i = 1; i < at150.length; i += 1) expect(at150[i]!).toBeGreaterThanOrEqual(at150[i - 1]!);
  });

  test('every glyph is gone at the end of the exit', () => {
    for (const glyphCount of [1, 5, 30]) {
      for (const periodMs of [0, 400, 300]) {
        const duration = exitDurationMs('fade', glyphCount, periodMs, 'proof-delete');
        for (let glyphIndex = 0; glyphIndex < glyphCount; glyphIndex += 1) {
          expect(x(duration, { glyphIndex, glyphCount, periodMs }).opacity).toBe(0);
        }
      }
    }
  });

  test('a long line is struck a few glyphs at a time: neighbours in a group fade together', () => {
    const op = (glyphIndex: number) => x(100, { glyphIndex, glyphCount: 30 }).opacity;
    expect(op(0)).toBeCloseTo(op(3), 12);
    expect(op(4)).toBeGreaterThan(op(3));
  });

  test('it holds still until its clock starts, and is simply gone under reduced motion', () => {
    expect(x(-50)).toEqual(identity);
    expect(x(100, { reducedMotion: true }).opacity).toBe(0);
  });
});

describe('condense', () => {
  const c = (elapsedMs: number, o: Partial<MotionInput> = {}) =>
    at({ entrance: 'fade', exiting: true, exit: 'condense', elapsedMs, centerDx: 40, ...o });

  test('runs 480 ms without a grid and within one beat with one', () => {
    expect(exitDurationMs('rise', 5, 0, 'condense')).toBe(480);
    expect(exitDurationMs('rise', 5, 400, 'condense')).toBe(400);
    expect(exitDurationMs('cut', 5, 0, 'condense')).toBe(480);
  });

  test('the glyph is squeezed across toward the block centre line, thinning out', () => {
    expect(c(0)).toEqual({ ...identity, scaleX: 1 });
    // Half way through the fold (the first 60% of the exit).
    const mid = c(144);
    expect(mid.scaleX).toBeCloseTo(0.75, 10);
    expect(mid.dx).toBeCloseTo(10, 10);
    expect(mid.opacity).toBeCloseTo(0.5, 10);
    const folded = c(288);
    expect(folded.scaleX).toBe(0);
    expect(folded.dx).toBeCloseTo(40, 10);
    expect(folded.opacity).toBe(0);
    expect(c(480).opacity).toBe(0);
  });

  test('a point of the glyph ends on the centre line: origin + dx + offset·scaleX', () => {
    // The glyph's origin is 40px left of the centre line; take a point 12px into the glyph.
    for (const ms of [0, 60, 144, 220, 288]) {
      const { dx, scaleX } = c(ms);
      const k = scaleX ?? 1;
      const pointFromCentre = -40 + dx + 12 * k;
      // Every point keeps its side and closes on the line by the same factor.
      expect(pointFromCentre).toBeCloseTo((-40 + 12) * k, 8);
    }
  });

  test('only across: no vertical move, no turn, no change of the uniform scale', () => {
    for (let ms = 0; ms <= 480; ms += 48) {
      expect(c(ms, { glyphIndex: 3 })).toMatchObject({ dy: 0, scale: 1, rotateDeg: 0 });
    }
  });

  test('a glyph left of the line moves right, one right of it moves left', () => {
    expect(c(144, { centerDx: 40 }).dx).toBeGreaterThan(0);
    expect(c(144, { centerDx: -40 }).dx).toBeLessThan(0);
    expect(c(144, { centerDx: 0 }).dx).toBe(0);
  });

  test('no other exit squeezes', () => {
    expect(at({ entrance: 'fade', exiting: true, elapsedMs: 100 }).scaleX).toBeUndefined();
    expect(at({ entrance: 'fade', exiting: true, exit: 'proof-delete', elapsedMs: 100 }).scaleX).toBeUndefined();
    expect(at({ entrance: 'fade', elapsedMs: 100 }).scaleX).toBeUndefined();
  });
});

describe('hold furin (design spec §9.2 item 4)', () => {
  // The stage sways the whole block (LineParts.tsx `FurinSwing`); the glyphs
  // themselves rest, whatever the beat, the bands or the room do.
  test('the glyphs rest at identity once the entrance is over', () => {
    for (const timeMs of [300, 1000, 2500, 60_000]) {
      for (const glyphIndex of [0, 2, 4]) {
        expect(
          at({
            entrance: 'fade',
            hold: 'furin',
            elapsedMs: timeMs,
            timeMs,
            glyphIndex,
            lastOnsetAtMs: timeMs - 10,
            nextBeatAtMs: timeMs + 490,
            periodMs: 500,
            low: 1,
            bar: 3,
          }),
        ).toEqual(identity);
      }
    }
  });

  test('silence and a low confidence change nothing', () => {
    const o = { entrance: 'cut', hold: 'furin', elapsedMs: 5000, timeMs: 5000 } as const;
    expect(at({ ...o, silent: true })).toEqual(identity);
    expect(at({ ...o, confidence: 0.1 })).toEqual(identity);
  });

  test('the entrance plays as usual, and a furin line leaves by its entrance’s exit', () => {
    expect(at({ entrance: 'fade', hold: 'furin', elapsedMs: 150 }).opacity).toBeCloseTo(0.5, 10);
    expect(at({ entrance: 'fade', hold: 'furin', exiting: true, elapsedMs: 150 }).opacity).toBeCloseTo(0.5, 10);
  });
});


test('notan carries a fixed six-second trough from the middle without moving the glyphs', () => {
  const sample = (elapsedMs: number, glyphIndex: number, over: Partial<MotionInput> = {}) =>
    at({ hold: 'notan', elapsedMs, glyphIndex, glyphCount: 5, ...over });
  expect(sample(0, 2).opacity).toBeCloseTo(0.82);
  expect(sample(0, 0).opacity).toBeCloseTo(1);
  expect(sample(1500, 3).opacity).toBeCloseTo(0.82);
  for (let ms = 0; ms < 6000; ms += 173) {
    const t = sample(ms, 1);
    expect(t.opacity).toBeGreaterThanOrEqual(0.82);
    expect(t.opacity).toBeLessThanOrEqual(1);
    expect(t).toEqual({ ...identity, opacity: t.opacity });
    expect(sample(ms + 6000, 1).opacity).toBeCloseTo(t.opacity, 10);
    expect(sample(ms, 1, { low: 1, periodMs: 410, nextBeatAtMs: 1200, silent: true })).toEqual(t);
  }
  expect(sample(0, 2, { reducedMotion: true })).toEqual(identity);
});

test('a named exit starts from the notan ink at handover and fades from there', () => {
  const ink = at({ hold: 'notan', glyphIndex: 3, elapsedMs: 1500 }).opacity;
  expect(ink).toBeCloseTo(0.82);
  for (const elapsedMs of [0, 120, 360]) {
    const leave = { exiting: true, exit: 'to-dot' as const, glyphIndex: 3, leavingMs: 480, elapsedMs, dotDx: 15 };
    const plain = at(leave);
    const dim = at({ ...leave, hold: 'notan', notanAtExitMs: 1500 });
    expect(dim.opacity).toBeCloseTo(ink * plain.opacity, 10);
    expect(dim.dx).toEqual(plain.dx);
    expect(dim.scale).toEqual(plain.scale);
  }
});
