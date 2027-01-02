import {
  meterPeakFallDt,
  meterPeaksFrame,
  meterPeakTop,
  meterPeakWidth,
  meterPeakX,
  meterRuleHeight,
  meterRuleX,
  meterTarget,
} from '../typesetting/bandMeter';
import { emptyWaves, swayAt, swayBirth, swayFrame } from '../typesetting/glyphSway';
import { scrollRevealEdge, scrollRodPosition, toDotOpacity, underLiftFrame, underSinkFrame } from '../typesetting/lineParts';
import { vizReading } from '../visualizer/discipline';
import { louderBand } from '../visualizer/follow';
import { lanternEnvelope, lanternLight } from '../visualizer/patterns/lantern';
import { landscapeContour, landscapeRidgeY, landscapeRock, landscapeRockOpacity } from '../visualizer/patterns/landscape';
import { shadowOpacity } from '../visualizer/patterns/shadow';
import { suminagashiDrift, suminagashiPace } from '../visualizer/patterns/suminagashi';
import { moireOffset } from '../visualizer/patterns/moire';
import { squeezeBandAt, squeezeGaps, squeezePositions } from '../visualizer/patterns/squeeze';
import {
  stringsAmberOpacity,
  stringsAmplitude,
  stringsFrame,
  stringsNodeAt,
  stringsPick,
  stringsPoints,
  stringsStart,
} from '../visualizer/patterns/strings';
import { snowAt, snowFlakes, snowPace } from '../visualizer/patterns/snow';
import { fogAt, fogDensity, fogLayers, fogPace } from '../visualizer/patterns/fog';
import { moonpathFrame, moonpathPoints, moonpathRows, moonpathShimmer } from '../visualizer/patterns/moonpath';
import { heldReach } from '../visualizer/link';
import { meteorAt, meteorBirth, meteorEmpty, meteorFrame, meteorSlotAt, meteorStill } from '../visualizer/patterns/meteor';
import { rainShape, rainSlots } from '../visualizer/patterns/rain';
import { ringRadius, ringRuleLength } from '../visualizer/patterns/ring';
import { rippleFlashOpacity, rippleOpacity, rippleRadius, rippleSpeed } from '../visualizer/patterns/ripple';
import { tatewakuLinePoints } from '../visualizer/patterns/tatewaku';
import {
  stippleBandAt,
  stippleCrest,
  stippleFrame,
  stippleRadius,
  stippleRowPoints,
  stippleSwellAt,
  stippleWaveMs,
} from '../visualizer/patterns/stipple';
import { waveEmptyHistory, wavePoints } from '../visualizer/patterns/wave';

// The build 21 crash (2026-12-06): SIGABRT from a JS exception thrown inside a
// worklet on the UI runtime (AnimationFrameBatchinator::flush → runSync →
// throwPendingError). Under Jest a worklet is an ordinary function, so the
// stage's own tests could not see it. This file looks at the worklets the way
// the device runs them.
//
// The cause: `meterPeaksFrame(…, holdMs = METER_PEAK_HOLD_MS)`. The worklets
// Babel plugin keeps a worklet's source as a string (`__initData.code`) and
// the UI runtime evaluates that string at global scope, with the values the
// worklet captured handed in as `this.__closure` and unpacked at the top of
// its body. A parameter default runs before the body, so there
// METER_PEAK_HOLD_MS is not defined: BandMeter calls meterPeaksFrame without
// holdMs, so the first frame of every `bars-bold` row (the lyric sheet, a song
// whose pattern is `bars-bold`, the nameplate's stand-in for `stipple`) threw
// a ReferenceError.

/** A constant only a parameter default reads (the shape of the bug). */
const HIDDEN_STEP = 7;
function withConstantDefault(x?: number, step: number = HIDDEN_STEP): number {
  'worklet';
  return (x ?? 0) + step;
}

type InitData = { code: string };
type Workletized = { __initData?: InitData; __closure?: Record<string, unknown> };

/**
 * The worklet as the UI runtime makes it: its code string evaluated at global
 * scope (indirect eval), bound to `{ __closure }`. Only the outer worklet is
 * rebuilt; the worklets it calls are the plain functions in its closure, which
 * is enough to see what its own parameters and body can reach.
 */
function onUiRuntime<F extends (...args: never[]) => unknown>(worklet: F): F {
  const w = worklet as unknown as Workletized;
  if (w.__initData === undefined) {
    throw new Error(`${worklet.name} carries no __initData: the worklets Babel plugin did not process it under Jest`);
  }
  // eslint-disable-next-line no-eval
  const made = (0, eval)(`(${w.__initData.code}\n)`) as F;
  return made.bind({ __closure: w.__closure ?? {} }) as F;
}

describe('the emulated UI runtime', () => {
  test('reproduces the build 21 failure: a parameter default naming a module constant throws there, not under plain Jest', () => {
    // What every other test sees: a plain function.
    expect(withConstantDefault()).toBe(7);
    // The plugin kept the default in the parameter list, as it does on the device.
    expect((withConstantDefault as unknown as Workletized).__initData?.code).toMatch(/=\s*HIDDEN_STEP/);
    // As the UI runtime evaluates it: the default cannot see the captured constant.
    const ui = onUiRuntime(withConstantDefault);
    expect(() => ui()).toThrow(ReferenceError);
    // Passing the argument skips the default, which is why only some callers broke.
    expect(ui(1, 2)).toBe(3);
  });
});

const STIPPLE_STATE = {
  low: 0,
  mid: 0,
  high: 0,
  progress: 1,
  waveMs: 400,
  strength: 0,
  flash: 0,
  onsetSeenAtMs: 0,
};
const STIPPLE_RUNNING = { ...STIPPLE_STATE, progress: 0.3, strength: 1, flash: 0.6, onsetSeenAtMs: 900 };
const STIPPLE_INPUT = {
  low: 0.6,
  mid: 0.4,
  high: 0.3,
  onsetAtMs: 1000,
  confidence: 0.9,
  periodMs: 500,
  silence: 0,
  gain: 1.15,
};
const SWAY_TABLE = swayBirth(emptyWaves(), 1000, 0.8);
const SWAY_FROM = { clock: 1300, level: 0.4, waves: SWAY_TABLE, onsetSeenAtMs: 900, lastWaveAtMs: 400 };
const SWAY_INPUT = { energy: 0.6, low: 0.5, silence: 0, confidence: 0.9, onsetAtMs: 1000, gain: 1.15 };
const SCREEN = { width: 390, height: 844 };
const METEORS = meteorBirth(meteorEmpty(), 2, 1000, 4);
const METEOR_INPUT = { energy: 0.6, silence: 0, gain: 1.15, kime: true };
const STRINGS_INPUT = { onsetAtMs: 1000, low: 0.6, mid: 0.4, confidence: 0.9, silence: 0, gain: 1.15 };

describe('worklets whose optional arguments have constant fallbacks run on the UI runtime with them left out', () => {
  const area = { left: 24, right: 366, top: 120, bottom: 760 };
  const row = { x: 24, width: 342, baseline: 760 };
  // Each case calls the worklet as a caller may: the optional arguments left
  // out. The UI-runtime build must not throw and must agree with Jest's.
  const block = { x: 8, y: 16, width: 120, height: 36 };
  const lanternInput = { energy: 0.6, pulse: 1, confidence: 0.8, silence: 0, gain: 1.15 };
  const fogBank = fogLayers(17, area)[2]!.banks[1]!;
  const moonRow = moonpathRows(17, area)[20]!;
  const moonFrom = { pace: 0.4, flow: 900, lift: 0.2, swell: 0.1, onsetSeenAtMs: 0 };
  const moonInput = { energy: 0.6, onsetAtMs: 1000, confidence: 0.8, silence: 0, gain: 1.15 };
  const cases: [string, () => unknown, () => unknown][] = [
    ['scrollRodPosition', () => onUiRuntime(scrollRodPosition)(block, 'x', 350, 700), () => scrollRodPosition(block, 'x', 350, 700)],
    ['scrollRevealEdge', () => onUiRuntime(scrollRevealEdge)(block, 'x', 350, 700), () => scrollRevealEdge(block, 'x', 350, 700)],
    ['underSinkFrame', () => onUiRuntime(underSinkFrame)(block, 'y', 200, 400), () => underSinkFrame(block, 'y', 200, 400)],
    ['toDotOpacity', () => onUiRuntime(toDotOpacity)(350, 400), () => toDotOpacity(350, 400)],
    ['underLiftFrame', () => onUiRuntime(underLiftFrame)(block, 'y', 400), () => underLiftFrame(block, 'y', 400)],
    [
      // The exact call that aborted build 21 (BandMeter.tsx, every `bars-bold` frame).
      'meterPeaksFrame (BandMeter’s call, no holdMs)',
      () => onUiRuntime(meterPeaksFrame)([0, 0, 0, 0], 2, 0.6, 0.4, 0.2, [1, 0.8], 16),
      () => meterPeaksFrame([0, 0, 0, 0], 2, 0.6, 0.4, 0.2, [1, 0.8], 16),
    ],
    [
      'meterPeaksFrame with a peak held past its hold',
      () => onUiRuntime(meterPeaksFrame)([0.9, 0.9, 400, 400], 2, 0.1, 0.1, 0.1, [1, 1], 16),
      () => meterPeaksFrame([0.9, 0.9, 400, 400], 2, 0.1, 0.1, 0.1, [1, 1], 16),
    ],
    ['meterPeakFallDt', () => onUiRuntime(meterPeakFallDt)(400, 16), () => meterPeakFallDt(400, 16)],
    ['meterTarget', () => onUiRuntime(meterTarget)(0.3, 0), () => meterTarget(0.3, 0)],
    ['meterRuleHeight', () => onUiRuntime(meterRuleHeight)(0.5, 0.9), () => meterRuleHeight(0.5, 0.9)],
    ['meterRuleX', () => onUiRuntime(meterRuleX)(3, 24, 10, 300), () => meterRuleX(3, 24, 10, 300)],
    ['meterPeakWidth', () => onUiRuntime(meterPeakWidth)(), () => meterPeakWidth()],
    ['meterPeakX', () => onUiRuntime(meterPeakX)(50, 10, 300), () => meterPeakX(50, 10, 300)],
    ['meterPeakTop', () => onUiRuntime(meterPeakTop)(0.5, 800), () => meterPeakTop(0.5, 800)],
    ['vizReading', () => onUiRuntime(vizReading)(0.3), () => vizReading(0.3)],
    ['vizReading above the pivot', () => onUiRuntime(vizReading)(0.7), () => vizReading(0.7)],
    ['vizReading at a stronger gain', () => onUiRuntime(vizReading)(0.5, 1.6), () => vizReading(0.5, 1.6)],
    ['louderBand', () => onUiRuntime(louderBand)(0.3, 0.6), () => louderBand(0.3, 0.6)],
    ['suminagashiPace', () => onUiRuntime(suminagashiPace)(0.6), () => suminagashiPace(0.6)],
    [
      'wavePoints',
      () => onUiRuntime(wavePoints)(waveEmptyHistory(), row, 0, 1),
      () => wavePoints(waveEmptyHistory(), row, 0, 1),
    ],
    ['landscapeContour', () => onUiRuntime(landscapeContour)(0.5, area), () => landscapeContour(0.5, area)],
    [
      'landscapeRockOpacity',
      () => onUiRuntime(landscapeRockOpacity)(0, 100, area),
      () => landscapeRockOpacity(0, 100, area),
    ],
    ['rippleOpacity', () => onUiRuntime(rippleOpacity)(100), () => rippleOpacity(100)],
    ['rippleFlashOpacity', () => onUiRuntime(rippleFlashOpacity)(100), () => rippleFlashOpacity(100)],
    ['lanternLight', () => onUiRuntime(lanternLight)(17, 2500, 0.6), () => lanternLight(17, 2500, 0.6)],
    ['lanternEnvelope', () => onUiRuntime(lanternEnvelope)(0.2, lanternInput, 16),
      () => lanternEnvelope(0.2, lanternInput, 16)],
    ['rainShape', () => onUiRuntime(rainShape)(250), () => rainShape(250)],
    ['moireOffset', () => onUiRuntime(moireOffset)(3000, 3250, 500), () => moireOffset(3000, 3250, 500)],
    ['shadowOpacity', () => onUiRuntime(shadowOpacity)(0.7, 0.46), () => shadowOpacity(0.7, 0.46)],
    ['suminagashiDrift', () => onUiRuntime(suminagashiDrift)(0.7, 5000), () => suminagashiDrift(0.7, 5000)],
    ['suminagashiDrift (still)', () => onUiRuntime(suminagashiDrift)(0.7), () => suminagashiDrift(0.7)],
    ['moireOffset (still)', () => onUiRuntime(moireOffset)(), () => moireOffset()],
    ['squeezeBandAt', () => onUiRuntime(squeezeBandAt)(1200, 1500, 500), () => squeezeBandAt(1200, 1500, 500)],
    ['squeezeGaps', () => onUiRuntime(squeezeGaps)(640), () => squeezeGaps(640)],
    ['squeezePositions', () => onUiRuntime(squeezePositions)(640, 0.5), () => squeezePositions(640, 0.5)],
    ['squeezePositions (still)', () => onUiRuntime(squeezePositions)(640), () => squeezePositions(640)],
    [
      'stringsFrame (a strong beat, no link)',
      () => onUiRuntime(stringsFrame)(stringsStart(), 17, STRINGS_INPUT, 16),
      () => stringsFrame(stringsStart(), 17, STRINGS_INPUT, 16),
    ],
    ['stringsPick', () => onUiRuntime(stringsPick)(17, 3, 5), () => stringsPick(17, 3, 5)],
    ['stringsAmplitude', () => onUiRuntime(stringsAmplitude)(5, 40, 0, 1, 0, 5, 1), () => stringsAmplitude(5, 40, 0, 1, 0, 5, 1)],
    ['stringsPoints', () => onUiRuntime(stringsPoints)(24, 342, 200, 3), () => stringsPoints(24, 342, 200, 3)],
    ['stringsAmberOpacity', () => onUiRuntime(stringsAmberOpacity)(60, 0.22, 0.45), () => stringsAmberOpacity(60, 0.22, 0.45)],
    ['stringsNodeAt', () => onUiRuntime(stringsNodeAt)(300, 2), () => stringsNodeAt(300, 2)],
    ['snowAt', () => onUiRuntime(snowAt)(snowFlakes(17)[9]!, area, 95_000), () => snowAt(snowFlakes(17)[9]!, area, 95_000)],
    ['snowAt (still)', () => onUiRuntime(snowAt)(snowFlakes(17)[9]!, area), () => snowAt(snowFlakes(17)[9]!, area)],
    ['snowPace', () => onUiRuntime(snowPace)(0.4, lanternInput, 16), () => snowPace(0.4, lanternInput, 16)],
    ['fogAt', () => onUiRuntime(fogAt)(fogBank, 24, 95_000), () => fogAt(fogBank, 24, 95_000)],
    ['fogAt (still)', () => onUiRuntime(fogAt)(fogBank, 24), () => fogAt(fogBank, 24)],
    ['fogPace', () => onUiRuntime(fogPace)(0.4, lanternInput, 16), () => fogPace(0.4, lanternInput, 16)],
    ['fogDensity', () => onUiRuntime(fogDensity)(0.9, lanternInput, 16), () => fogDensity(0.9, lanternInput, 16)],
    ['moonpathShimmer', () => onUiRuntime(moonpathShimmer)(4000, 1.2, 9500), () => moonpathShimmer(4000, 1.2, 9500)],
    ['moonpathPoints', () => onUiRuntime(moonpathPoints)(moonRow, 9500, 0.5), () => moonpathPoints(moonRow, 9500, 0.5)],
    ['moonpathPoints (still)', () => onUiRuntime(moonpathPoints)(moonRow), () => moonpathPoints(moonRow)],
    ['moonpathFrame', () => onUiRuntime(moonpathFrame)(moonFrom, moonInput, 16), () => moonpathFrame(moonFrom, moonInput, 16)],
    // `stipple` (2026-12-09): StipplePattern's frame (no reach, no kime, as without a link) and its rows' mappers.
    [
      'stippleFrame (a beat, no link)',
      () => onUiRuntime(stippleFrame)(STIPPLE_STATE, STIPPLE_INPUT, 16),
      () => stippleFrame(STIPPLE_STATE, STIPPLE_INPUT, 16),
    ],
    [
      'stippleFrame (a swell under way, silence)',
      () => onUiRuntime(stippleFrame)(STIPPLE_RUNNING, { ...STIPPLE_INPUT, silence: 1 }, 16),
      () => stippleFrame(STIPPLE_RUNNING, { ...STIPPLE_INPUT, silence: 1 }, 16),
    ],
    ['stippleBandAt', () => onUiRuntime(stippleBandAt)(5, 0.6, 0.4, 0.2), () => stippleBandAt(5, 0.6, 0.4, 0.2)],
    ['stippleCrest', () => onUiRuntime(stippleCrest)(0.4), () => stippleCrest(0.4)],
    ['stippleSwellAt', () => onUiRuntime(stippleSwellAt)(10, 0.4), () => stippleSwellAt(10, 0.4)],
    [
      'stippleRadius',
      () => onUiRuntime(stippleRadius)(0.5, 0.8, 1.2, 1, 2.5),
      () => stippleRadius(0.5, 0.8, 1.2, 1, 2.5),
    ],
    ['stippleWaveMs', () => onUiRuntime(stippleWaveMs)(500), () => stippleWaveMs(500)],
    ['stippleRowPoints', () => onUiRuntime(stippleRowPoints)(3, area, 2.5), () => stippleRowPoints(3, area, 2.5)],
    // The setting's `bold` (2026-12-28): the same worklets with their last argument on.
    ['rainSlots (bold)', () => onUiRuntime(rainSlots)(true), () => rainSlots(true)],
    ['rainShape (bold)', () => onUiRuntime(rainShape)(50, true), () => rainShape(50, true)],
    ['rippleSpeed (bold)', () => onUiRuntime(rippleSpeed)(0.6, 0, 1.15, 1, true), () => rippleSpeed(0.6, 0, 1.15, 1, true)],
    ['rippleRadius (bold)', () => onUiRuntime(rippleRadius)(900, 200, true), () => rippleRadius(900, 200, true)],
    ['moireOffset (bold)', () => onUiRuntime(moireOffset)(3000, 3250, 500, true), () => moireOffset(3000, 3250, 500, true)],
    ['suminagashiDrift (bold)', () => onUiRuntime(suminagashiDrift)(0.7, 5000, true), () => suminagashiDrift(0.7, 5000, true)],
    ['squeezeBandAt (bold)', () => onUiRuntime(squeezeBandAt)(1200, 1500, 500, true), () => squeezeBandAt(1200, 1500, 500, true)],
    ['squeezePositions (bold)', () => onUiRuntime(squeezePositions)(640, 0.5, true), () => squeezePositions(640, 0.5, true)],
    [
      'stringsFrame (bold)',
      () => onUiRuntime(stringsFrame)(stringsStart(), 17, STRINGS_INPUT, 16, true),
      () => stringsFrame(stringsStart(), 17, STRINGS_INPUT, 16, true),
    ],
    [
      'stringsAmplitude (bold)',
      () => onUiRuntime(stringsAmplitude)(5, 40, 0, 1, 0, 5, 1, true),
      () => stringsAmplitude(5, 40, 0, 1, 0, 5, 1, true),
    ],
    [
      'snowAt (bold)',
      () => onUiRuntime(snowAt)(snowFlakes(17, 'plate', true)[9]!, area, 95_000, true),
      () => snowAt(snowFlakes(17, 'plate', true)[9]!, area, 95_000, true),
    ],
    ['ringRadius (bold)', () => onUiRuntime(ringRadius)(300, 0.8, true), () => ringRadius(300, 0.8, true)],
    ['ringRuleLength (bold)', () => onUiRuntime(ringRuleLength)(0.6, 0.9, 300, true), () => ringRuleLength(0.6, 0.9, 300, true)],
    [
      'tatewakuLinePoints (bold)',
      () => onUiRuntime(tatewakuLinePoints)(2, 0.6, 0.4, 1, area, true),
      () => tatewakuLinePoints(2, 0.6, 0.4, 1, area, true),
    ],
    ['landscapeRidgeY (bold)', () => onUiRuntime(landscapeRidgeY)(1, 120, 0.3, area, true), () => landscapeRidgeY(1, 120, 0.3, area, true)],
    // `meteor` and the moment's reach (build 42).
    ['heldReach', () => onUiRuntime(heldReach)(1, 1.2, 1.35, 0.5), () => heldReach(1, 1.2, 1.35, 0.5)],
    ['meteorAt', () => onUiRuntime(meteorAt)(17, 3, 900, SCREEN), () => meteorAt(17, 3, 900, SCREEN)],
    ['meteorStill', () => onUiRuntime(meteorStill)(17, 3, SCREEN), () => meteorStill(17, 3, SCREEN)],
    ['meteorSlotAt', () => onUiRuntime(meteorSlotAt)(METEORS, 2, 1900, 17, SCREEN), () => meteorSlotAt(METEORS, 2, 1900, 17, SCREEN)],
    ['meteorSlotAt (bold)', () => onUiRuntime(meteorSlotAt)(METEORS, 2, 1900, 17, SCREEN, true), () => meteorSlotAt(METEORS, 2, 1900, 17, SCREEN, true)],
    ['meteorBirth', () => onUiRuntime(meteorBirth)(METEORS, 1, 1200, 5), () => meteorBirth(METEORS, 1, 1200, 5)],
    [
      'meteorFrame (a kime line lands)',
      () => onUiRuntime(meteorFrame)({ clock: 1900, due: 0.2, flights: METEORS }, 17, METEOR_INPUT, 16, SCREEN),
      () => meteorFrame({ clock: 1900, due: 0.2, flights: METEORS }, 17, METEOR_INPUT, 16, SCREEN),
    ],
    // The sway (2027-01-02): a wave under way, the field's frame, a wave born.
    ['swayAt', () => onUiRuntime(swayAt)(80, 1300, 0.6, SWAY_TABLE), () => swayAt(80, 1300, 0.6, SWAY_TABLE)],
    [
      'swayFrame (a beat)',
      () => onUiRuntime(swayFrame)(SWAY_FROM, SWAY_INPUT, 16),
      () => swayFrame(SWAY_FROM, SWAY_INPUT, 16),
    ],
    ['swayBirth', () => onUiRuntime(swayBirth)(SWAY_TABLE, 1300, 0.7), () => swayBirth(SWAY_TABLE, 1300, 0.7)],
    ['landscapeRock (bold)', () => onUiRuntime(landscapeRock)(4, 0.3, area, true), () => landscapeRock(4, 0.3, area, true)],
  ];
  test.each(cases)('%s', (_name, onUi, inJest) => {
    expect(onUi).not.toThrow();
    expect(onUi()).toEqual(inJest());
  });
});

describe('static scan of every worklet under src/ (scripts/scanWorklets.js)', () => {
  // Typed require: tsconfig has no Node types (as in fonts.test.ts).
  const { scan } = require('../../scripts/scanWorklets') as { scan: (root?: string) => string[] };
  const findings = scan();
  const of = (kind: string) => findings.filter((f) => f.startsWith(kind));

  test('finds the worklets at all (the scan is not silently empty)', () => {
    // The stage's frame callbacks and mappers call into these modules; a scan
    // that resolved nothing would report nothing.
    expect(findings.some((f) => f.startsWith('EXTERNAL'))).toBe(true);
  });

  test('no worklet has a parameter default that names a captured value (the build 21 crash)', () => {
    expect(of('DEFAULT-CAPTURE')).toEqual([]);
  });

  test('no worklet calls a function of this repo that is not a worklet (throws on the UI runtime)', () => {
    expect(of('NON-WORKLET')).toEqual([]);
  });

  test('no module-level worklet calls a same-module worklet declared after it (captured as undefined)', () => {
    expect(of('ORDER')).toEqual([]);
  });

  test('no worklet calls through a module-level value that is not a function declaration', () => {
    expect(of('VALUE-CALL')).toEqual([]);
  });
});
