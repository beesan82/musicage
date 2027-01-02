import type { Intensity } from '../../settings/intensity';
import { INTENSITY_GAIN } from '../../settings/intensity';
import { VIZ_GAIN } from '../../visualizer/discipline';
import {
  emptyWaves,
  SWAY_INTENSITY,
  SWAY_PIECES,
  SWAY_ROCK_MS,
  SWAY_SHAPE,
  SWAY_TRAVEL_MAX_MS,
  SWAY_WAVE_GAP_MS,
  SWAY_WAVES,
  swayAt,
  swayBirth,
  swayFrame,
  swayGlyph,
  swayPieces,
} from '../glyphSway';
import type { SwayKind } from '../glyphSway';
import { MARGIN, SIZE_RATIO } from '../layout';

const INTENSITIES: Intensity[] = ['subtle', 'normal', 'bold'];
const KINDS = Object.keys(SWAY_SHAPE) as SwayKind[];
const FRAME = 1000 / 60;
const LOUD = { energy: 0.6, low: 0.7, silence: 0, confidence: 0.9, gain: VIZ_GAIN };

type Field = { clock: number; level: number; waves: number[]; onsetSeenAtMs: number; lastWaveAtMs: number };
const rest = (): Field => ({ clock: 0, level: 0, waves: emptyWaves(), onsetSeenAtMs: 0, lastWaveAtMs: 0 });

/** Plays `ms` of frames with a beat every `beatMs` (0: none), as useTypeSway does. */
function play(field: Field, ms: number, input: Partial<typeof LOUD>, beatMs = 500, from = 1000, each?: (f: Field) => void): Field {
  let now = { ...field };
  let onset = field.onsetSeenAtMs;
  for (let t = 0; t < ms; t += FRAME) {
    if (beatMs > 0) onset = Math.max(onset, from + Math.floor(t / beatMs) * beatMs);
    const f = swayFrame(now, { ...LOUD, ...input, onsetAtMs: onset }, FRAME);
    now = {
      clock: f.clock,
      level: f.level,
      waves: f.birth > 0 ? swayBirth(now.waves, f.clock, f.birth) : now.waves,
      onsetSeenAtMs: f.onsetSeenAtMs,
      lastWaveAtMs: f.lastWaveAtMs,
    };
    each?.(now);
  }
  return now;
}

describe('the sway spreads like a ring on water', () => {
  test('glyphs at different distances are never all in the same place of it', () => {
    const distances = [0, 60, 120, 180];
    let apart = 0;
    let frames = 0;
    play(rest(), 4000, {}, 500, 1000, (f) => {
      const v = distances.map((d) => swayAt(d, f.clock, f.level, f.waves));
      frames += 1;
      if (Math.max(...v) - Math.min(...v) > 0.1) apart += 1;
    });
    expect(apart / frames).toBeGreaterThan(0.8);
  });

  test('a wave reaches a far glyph later than a near one', () => {
    const waves = swayBirth(emptyWaves(), 1000, 1);
    // 300 px at 600 px/s: 500 ms.
    expect(Math.abs(swayAt(0, 1100, 0, waves))).toBeGreaterThan(0.3);
    expect(swayAt(300, 1100, 0, waves)).toBe(0);
    expect(swayAt(300, 1600, 0, waves)).toBeCloseTo(swayAt(0, 1100, 0, waves), 9);
  });

  test('neighbours in a row and in a column are shifted in directions of their own', () => {
    const centre = { x: 200, y: 400 };
    const left = swayGlyph('soft', 'normal', 40, 100, 400, centre);
    const right = swayGlyph('soft', 'normal', 40, 300, 400, centre);
    expect(left.dx).toBeCloseTo(-right.dx, 9);
    expect(left.dy).toBeCloseTo(right.dy, 9);
    expect(left.tiltDeg).toBe(-right.tiltDeg);
  });
});

describe('the sway follows the sound', () => {
  const peak = (input: Partial<typeof LOUD>) => {
    let most = 0;
    play(rest(), 4000, input, 500, 1000, (f) => {
      most = Math.max(most, Math.abs(swayAt(80, f.clock, f.level, f.waves)));
    });
    return most;
  };

  test('a loud song sways the type more than a soft one', () => {
    const soft = peak({ energy: 0.45, low: 0.45 });
    expect(soft).toBeGreaterThan(0);
    const loud = peak({ energy: 0.7, low: 0.8 });
    expect(loud).toBeGreaterThan(soft * 1.5);
    expect(loud).toBeGreaterThan(0.4);
  });

  test('in a silent room nothing ever starts', () => {
    const f = play(rest(), 3000, { silence: 1 });
    expect(f).toMatchObject({ clock: 0, level: 0, waves: emptyWaves() });
    expect(swayAt(80, f.clock, f.level, f.waves)).toBe(0);
  });

  test('when the sound stops the last waves run out, then the field stands still at 0', () => {
    const sounding = play(rest(), 3000, {});
    const after = play(sounding, SWAY_TRAVEL_MAX_MS + SWAY_ROCK_MS + 2500, { silence: 1 }, 0);
    expect(after.level).toBe(0);
    for (const d of [0, 80, 400]) expect(swayAt(d, after.clock, after.level, after.waves)).toBe(0);
    const later = swayFrame(after, { ...LOUD, silence: 1, onsetAtMs: after.onsetSeenAtMs }, FRAME);
    expect(later.settled).toBe(true);
    expect(later.clock).toBe(after.clock);
  });

  test('waves keep their distance, and an untrusted beat sends weaker ones', () => {
    const first = swayFrame(rest(), { ...LOUD, onsetAtMs: 1000 }, FRAME);
    expect(first.birth).toBeGreaterThan(0);
    const from = { ...rest(), onsetSeenAtMs: 1000, lastWaveAtMs: 1000 };
    expect(swayFrame(from, { ...LOUD, onsetAtMs: 1000 + SWAY_WAVE_GAP_MS - 1 }, FRAME).birth).toBe(0);
    expect(swayFrame(from, { ...LOUD, onsetAtMs: 1000 + SWAY_WAVE_GAP_MS }, FRAME).birth).toBeGreaterThan(0);
    const unsure = swayFrame(rest(), { ...LOUD, confidence: 0.2, onsetAtMs: 1000 }, FRAME);
    expect(unsure.birth).toBeLessThan(first.birth);
    // The table never grows.
    expect(play(rest(), 20_000, {}, SWAY_WAVE_GAP_MS).waves).toHaveLength(SWAY_WAVES * 2);
  });
});

describe('the limits', () => {
  test('the strengths are the spec’s numbers', () => {
    expect(SWAY_SHAPE).toEqual({
      sheet: { shiftEm: 0.07, maxPx: 1.6, tiltDeg: 0 },
      plate: { shiftEm: 0.04, maxPx: 2.4, tiltDeg: 0.8 },
      soft: { shiftEm: 0.045, maxPx: 3, tiltDeg: 1 },
      strong: { shiftEm: 0.08, maxPx: 5, tiltDeg: 1.8 },
    });
    expect(SWAY_INTENSITY).toEqual({ subtle: 0.5, normal: 1, bold: 1.6 });
  });

  test('the value stays within ±1 whatever the music does', () => {
    play(rest(), 8000, { energy: 1, low: 1, gain: VIZ_GAIN * INTENSITY_GAIN.bold }, 450, 1000, (f) => {
      for (const d of [0, 90, 250, 900]) expect(Math.abs(swayAt(d, f.clock, f.level, f.waves))).toBeLessThanOrEqual(1);
    });
  });

  test('a glyph at the edge of the print area never reaches the screen’s edge', () => {
    for (const width of [375, 390, 430]) {
      for (const ratio of Object.values(SIZE_RATIO)) {
        for (const kind of KINDS) {
          const size = width * ratio;
          const g = swayGlyph(kind, 'bold', size, width - MARGIN, 300, { x: width / 2, y: 400 });
          // The shift, and the far corner of an em turned about its origin.
          const turned = Math.SQRT2 * size * Math.sin((Math.abs(g.tiltDeg) * Math.PI) / 180);
          expect(Math.hypot(g.dx, g.dy) + turned).toBeLessThan(MARGIN / 1.5);
        }
      }
    }
  });

  test('the three settings are in order for every kind, and the kinds from sheet to strong', () => {
    const reach = (kind: SwayKind, intensity: Intensity) => {
      const g = swayGlyph(kind, intensity, 40, 300, 300, { x: 200, y: 400 });
      return Math.hypot(g.dx, g.dy);
    };
    for (const kind of KINDS) {
      const [subtle, normal, bold] = INTENSITIES.map((i) => reach(kind, i));
      expect(subtle).toBeGreaterThan(0);
      expect(normal!).toBeGreaterThan(subtle! * 1.5);
      expect(bold!).toBeGreaterThan(normal! * 1.5);
    }
    expect(reach('strong', 'normal')).toBeGreaterThan(reach('soft', 'normal'));
    for (const faint of ['sheet', 'plate'] as const) {
      expect(reach(faint, 'normal')).toBeLessThanOrEqual(reach('soft', 'normal'));
    }
  });

  test('broken numbers move nothing and never come out', () => {
    const waves = swayBirth(emptyWaves(), 100, 1);
    for (const bad of [Number.NaN, Infinity, -Infinity]) {
      expect(swayAt(bad, 200, 0.5, waves)).toBe(0);
      expect(swayAt(80, bad, 0.5, waves)).toBe(0);
      expect(Number.isFinite(swayAt(80, 200, bad, waves))).toBe(true);
      expect(Number.isFinite(swayAt(80, 200, 0.5, [bad, bad, 100, bad]))).toBe(true);
      const g = swayGlyph('strong', 'bold', bad, 100, bad, { x: 50, y: 50 });
      for (const v of [g.distance, g.dx, g.dy, g.tiltDeg]) expect(Number.isFinite(v)).toBe(true);
      const f = swayFrame(
        { ...rest(), level: bad },
        { energy: bad, low: bad, silence: 0, confidence: bad, onsetAtMs: bad, gain: VIZ_GAIN },
        bad,
      );
      for (const v of [f.clock, f.level, f.birth, f.onsetSeenAtMs, f.lastWaveAtMs]) expect(Number.isFinite(v)).toBe(true);
    }
  });
});

describe('the lyric sheet’s pieces', () => {
  const columns = (count: number, length: number) =>
    Array.from({ length: count * length }, (_, i) => ({
      text: 'あ',
      x: 340 - Math.floor(i / length) * 20,
      y: 100 + (i % length) * 12,
    }));

  test('every run is in one piece, in order, and no piece spans two columns', () => {
    for (const runs of [[], columns(1, 1), columns(4, 12), columns(18, 40)]) {
      const pieces = swayPieces(runs, 12, true);
      let next = 0;
      for (const { from, to } of pieces) {
        expect(from).toBe(next);
        expect(to).toBeGreaterThan(from);
        expect(new Set(runs.slice(from, to).map((r) => r.x)).size).toBe(1);
        next = to;
      }
      expect(next).toBe(runs.length);
    }
  });

  test('a short text moves glyph by glyph; a long one costs no more than a piece or two over SWAY_PIECES per column', () => {
    expect(swayPieces(columns(4, 12), 12, true)).toHaveLength(48);
    expect(swayPieces(columns(18, 40), 12, true).length).toBeLessThanOrEqual(SWAY_PIECES + 18);
  });

  test('a column is cut evenly, with no scrap left at its foot', () => {
    // Forty columns of 5 to 14 glyphs, 380 in all: pieces of about 8.
    const runs = Array.from({ length: 40 }, (_, c) => c).flatMap((c) =>
      Array.from({ length: 5 + (c % 10) }, (_, j) => ({ text: 'あ', x: 800 - c * 20, y: 100 + j * 12 })),
    );
    expect(runs).toHaveLength(380);
    const sizes = swayPieces(runs, 12, true).map(({ from, to }) => to - from);
    expect(sizes).toHaveLength(52);
    expect(Math.min(...sizes)).toBe(5);
    expect(Math.max(...sizes)).toBe(11);
  });

  test('a horizontal row moves whole', () => {
    const rows = Array.from({ length: 30 }, (_, i) => ({ text: 'paper moon', x: 24, y: 100 + i * 20 }));
    expect(swayPieces(rows, 12, false)).toHaveLength(30);
  });
});
