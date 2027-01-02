// The patterns' running state, held above the stage kinds (design spec §9.5
// step 1, §9.4 decision 5). StageVisualizer is mounted once per song, not
// once per stage kind, and owns this state: the clock coming on for a quiet
// spell or the synced stage resting through an interlude swaps the renderer
// at most, and a renderer that comes back takes up the same rings, the same
// stretch of landscape, the same line. A new song mounts a new visualizer and
// starts from nothing.
//
// Every value a frame writes is a primitive (the ring's, the tatewaku's and
// the stipple's state is nothing else). The only arrays are the wave's
// history (written once per pushed sample) and the ripple's ring table
// (written once per ring born; a ring expires by its age, without a write):
// never once per frame.

import { useMemo } from 'react';
import { useSharedValue } from 'react-native-reanimated';
import type { SharedValue } from 'react-native-reanimated';

import { FOG_DENSITY_MIN } from './patterns/fog';
import { meteorEmpty } from './patterns/meteor';
import type { MoonpathValues } from './patterns/moonpath';
import { waveEmptyHistory } from './patterns/wave';
import { RIPPLE_MAX_RINGS } from './patterns/ripple';
import { STIPPLE_WAVE_MS } from './patterns/stipple';
import { stringsStart } from './patterns/strings';
import type { StringsValues } from './patterns/strings';

export interface WaveState {
  level: SharedValue<number>;
  presence: SharedValue<number>;
  head: SharedValue<number>;
  history: SharedValue<number[]>;
  settled: SharedValue<boolean>;
}

export interface RippleState {
  /** The ripple's own clock, ms: moves only while a ring is alive. */
  clock: SharedValue<number>;
  /** RIPPLE_MAX_RINGS slots of [bornAtMs, cx, cy, speed], flat; bornAtMs < 0 is an empty slot. */
  rings: SharedValue<number[]>;
  /** The engine's onset seen by the last frame (a kick is a new one). */
  onsetSeenAtMs: SharedValue<number>;
  lastKickAtMs: SharedValue<number>;
  /** The kime landing this pattern has dealt with (link.ts kimeSeen), stage clock. */
  kimeSeenAtMs: SharedValue<number>;
}

export interface LandscapeState {
  /** Passes per second (a contour from the horizon to the foot). */
  speed: SharedValue<number>;
  /** The kick's push, 0..LANDSCAPE_KICK_BOOST. */
  boost: SharedValue<number>;
  /** How far the land has run, in passes (the integral of the speed). */
  travel: SharedValue<number>;
  onsetSeenAtMs: SharedValue<number>;
  lastKickAtMs: SharedValue<number>;
  /** Whether the first frame with sound has set the speed (it starts at its base, not from 0). */
  started: SharedValue<boolean>;
  kimeSeenAtMs: SharedValue<number>;
}

export interface RingState {
  /** The followers of the three bands, 0..1. */
  low: SharedValue<number>;
  mid: SharedValue<number>;
  high: SharedValue<number>;
  /** The beat's breath, 0..1. */
  breath: SharedValue<number>;
  onsetSeenAtMs: SharedValue<number>;
  kimeSeenAtMs: SharedValue<number>;
}

export interface TatewakuState {
  /** How wide the columns swell, 0..1. */
  sway: SharedValue<number>;
  /** The beat's swell, 0..1. */
  swell: SharedValue<number>;
  /** Waves per second the steam rises at. */
  speed: SharedValue<number>;
  /** How far the waves have risen, in waves, 0..1. */
  phase: SharedValue<number>;
  onsetSeenAtMs: SharedValue<number>;
  kimeSeenAtMs: SharedValue<number>;
}

export interface StippleState {
  /** The followers of the three bands, 0..1. */
  low: SharedValue<number>;
  mid: SharedValue<number>;
  high: SharedValue<number>;
  /** How far the swell has run, 0..1; 1 = none under way. */
  progress: SharedValue<number>;
  /** How long the swell under way takes, ms. */
  waveMs: SharedValue<number>;
  /** The swell's strength, 0..REACH_MAX. */
  strength: SharedValue<number>;
  /** The swell's light, 0..1. */
  flash: SharedValue<number>;
  onsetSeenAtMs: SharedValue<number>;
  kimeSeenAtMs: SharedValue<number>;
}

/** One shared value for each number of the strings (strings.ts StringsValues). */
export type StringsState = { [K in keyof StringsValues]: SharedValue<number> } & {
  kimeSeenAtMs: SharedValue<number>;
};

/** Where the strings start: at rest, none plucked. */
const STRINGS_START = stringsStart();

export interface PatternState {
  wave: WaveState;
  ripple: RippleState;
  rain: RippleState & { nextIndex: SharedValue<number> };
  lantern: { clock: SharedValue<number>; envelope: SharedValue<number> };
  suminagashiClock: SharedValue<number>;
  shadowEnvelope: SharedValue<number>;
  landscape: LandscapeState;
  ring: RingState;
  tatewaku: TatewakuState;
  stipple: StippleState;
  strings: StringsState;
  /** The snow's pace, and how far it has fallen, ms at a pace of 1. */
  snow: { pace: SharedValue<number>; fall: SharedValue<number> };
  /** The fog's pace, how long it has drifted (ms at a pace of 1) and its bands' density. */
  fog: { pace: SharedValue<number>; drift: SharedValue<number>; density: SharedValue<number> };
  /** One shared value for each number of the moon path (moonpath.ts MoonpathValues). */
  moonpath: { [K in keyof MoonpathValues]: SharedValue<number> };
  /** The shower's clock, the streaks owed, the number of the next and the table of flights (meteor.ts). */
  meteor: {
    clock: SharedValue<number>;
    due: SharedValue<number>;
    count: SharedValue<number>;
    /** Written once per streak that sets out. */
    flights: SharedValue<number[]>;
    kimeSeenAtMs: SharedValue<number>;
  };
}

/** An empty ring table. */
export function emptyRings(): number[] {
  return Array.from({ length: RIPPLE_MAX_RINGS * 4 }, (_, i) => (i % 4 === 0 ? -1 : 0));
}

/** The state of every pattern for one visualizer's life (one song). */
export function usePatternState(): PatternState {
  const waveLevel = useSharedValue(0);
  const wavePresence = useSharedValue(0);
  const waveHead = useSharedValue(0);
  const waveHistory = useSharedValue<number[]>(waveEmptyHistory());
  const waveSettled = useSharedValue(false);
  const rainClock = useSharedValue(0);
  const rainRings = useSharedValue<number[]>(emptyRings());
  const rainOnset = useSharedValue(0);
  const rainKick = useSharedValue(0);
  const rainKime = useSharedValue(0);
  const rainIndex = useSharedValue(0);
  const lanternClock = useSharedValue(0);
  const lanternEnvelope = useSharedValue(0);
  const suminagashiClock = useSharedValue(0);
  const shadowEnvelope = useSharedValue(0);
  const rippleClock = useSharedValue(0);
  const rippleRings = useSharedValue<number[]>(emptyRings());
  const rippleOnset = useSharedValue(0);
  const rippleKick = useSharedValue(0);
  const landSpeed = useSharedValue(0);
  const landBoost = useSharedValue(0);
  const landTravel = useSharedValue(0);
  const landOnset = useSharedValue(0);
  const landKick = useSharedValue(0);
  const landStarted = useSharedValue(false);
  const ringLow = useSharedValue(0);
  const ringMid = useSharedValue(0);
  const ringHigh = useSharedValue(0);
  const ringBreath = useSharedValue(0);
  const ringOnset = useSharedValue(0);
  const tateSway = useSharedValue(0);
  const tateSwell = useSharedValue(0);
  const tateSpeed = useSharedValue(0);
  const tatePhase = useSharedValue(0);
  const tateOnset = useSharedValue(0);
  const rippleKime = useSharedValue(0);
  const landKime = useSharedValue(0);
  const ringKime = useSharedValue(0);
  const tateKime = useSharedValue(0);
  const dotLow = useSharedValue(0);
  const dotMid = useSharedValue(0);
  const dotHigh = useSharedValue(0);
  const dotProgress = useSharedValue(1);
  const dotWaveMs = useSharedValue(STIPPLE_WAVE_MS);
  const dotStrength = useSharedValue(0);
  const dotFlash = useSharedValue(0);
  const dotOnset = useSharedValue(0);
  const dotKime = useSharedValue(0);
  const strClock = useSharedValue(STRINGS_START.clock);
  const strBeat = useSharedValue(STRINGS_START.beatAtMs);
  const strStrength = useSharedValue(STRINGS_START.strength);
  const strPluck = useSharedValue(STRINGS_START.pluckAtMs);
  const strString = useSharedValue(STRINGS_START.pluckString);
  const strCount = useSharedValue(STRINGS_START.pluckCount);
  const strReach = useSharedValue(STRINGS_START.pluckReach);
  const strMean = useSharedValue(STRINGS_START.mean);
  const strOnset = useSharedValue(STRINGS_START.onsetSeenAtMs);
  const strPluckOnset = useSharedValue(STRINGS_START.pluckOnsetAtMs);
  const strKime = useSharedValue(0);
  const snowPace = useSharedValue(0);
  const snowFall = useSharedValue(0);
  const fogPace = useSharedValue(0);
  const fogDrift = useSharedValue(0);
  const fogDensity = useSharedValue(FOG_DENSITY_MIN);
  const moonPace = useSharedValue(0);
  const moonFlow = useSharedValue(0);
  const moonLift = useSharedValue(0);
  const moonSwell = useSharedValue(0);
  const moonOnset = useSharedValue(0);
  const meteorClock = useSharedValue(0);
  const meteorDue = useSharedValue(0);
  const meteorCount = useSharedValue(0);
  const meteorFlights = useSharedValue<number[]>(meteorEmpty());
  const meteorKime = useSharedValue(0);
  return useMemo(
    () => ({
      wave: {
        level: waveLevel,
        presence: wavePresence,
        head: waveHead,
        history: waveHistory,
        settled: waveSettled,
      },
      rain: {
        clock: rainClock,
        rings: rainRings,
        onsetSeenAtMs: rainOnset,
        lastKickAtMs: rainKick,
        kimeSeenAtMs: rainKime,
        nextIndex: rainIndex,
      },
      lantern: { clock: lanternClock, envelope: lanternEnvelope },
      suminagashiClock,
      shadowEnvelope,
      ripple: {
        clock: rippleClock,
        rings: rippleRings,
        onsetSeenAtMs: rippleOnset,
        lastKickAtMs: rippleKick,
        kimeSeenAtMs: rippleKime,
      },
      landscape: {
        speed: landSpeed,
        boost: landBoost,
        travel: landTravel,
        onsetSeenAtMs: landOnset,
        lastKickAtMs: landKick,
        started: landStarted,
        kimeSeenAtMs: landKime,
      },
      ring: {
        low: ringLow,
        mid: ringMid,
        high: ringHigh,
        breath: ringBreath,
        onsetSeenAtMs: ringOnset,
        kimeSeenAtMs: ringKime,
      },
      tatewaku: {
        sway: tateSway,
        swell: tateSwell,
        speed: tateSpeed,
        phase: tatePhase,
        onsetSeenAtMs: tateOnset,
        kimeSeenAtMs: tateKime,
      },
      stipple: {
        low: dotLow,
        mid: dotMid,
        high: dotHigh,
        progress: dotProgress,
        waveMs: dotWaveMs,
        strength: dotStrength,
        flash: dotFlash,
        onsetSeenAtMs: dotOnset,
        kimeSeenAtMs: dotKime,
      },
      strings: {
        clock: strClock,
        beatAtMs: strBeat,
        strength: strStrength,
        pluckAtMs: strPluck,
        pluckString: strString,
        pluckCount: strCount,
        pluckReach: strReach,
        mean: strMean,
        onsetSeenAtMs: strOnset,
        pluckOnsetAtMs: strPluckOnset,
        kimeSeenAtMs: strKime,
      },
      snow: { pace: snowPace, fall: snowFall },
      fog: { pace: fogPace, drift: fogDrift, density: fogDensity },
      moonpath: { pace: moonPace, flow: moonFlow, lift: moonLift, swell: moonSwell, onsetSeenAtMs: moonOnset },
      meteor: {
        clock: meteorClock,
        due: meteorDue,
        count: meteorCount,
        flights: meteorFlights,
        kimeSeenAtMs: meteorKime,
      },
    }),
    [
      dotFlash,
      dotHigh,
      dotKime,
      dotLow,
      dotMid,
      dotOnset,
      dotProgress,
      dotStrength,
      dotWaveMs,
      strClock, strBeat, strStrength, strPluck, strString, strCount, strReach, strMean, strOnset, strPluckOnset,
      strKime,
      snowPace,
      snowFall,
      fogPace,
      fogDrift,
      fogDensity,
      moonPace, moonFlow, moonLift, moonSwell, moonOnset,
      meteorClock, meteorDue, meteorCount, meteorFlights, meteorKime,
      landKime,
      lanternClock,
      lanternEnvelope,
      suminagashiClock,
      shadowEnvelope,
      rainClock, rainRings, rainOnset, rainKick, rainKime, rainIndex,
      rippleKime,
      ringKime,
      tateKime,
      ringBreath,
      ringHigh,
      ringLow,
      ringMid,
      ringOnset,
      tateOnset,
      tatePhase,
      tateSpeed,
      tateSway,
      tateSwell,
      landBoost,
      landKick,
      landOnset,
      landSpeed,
      landStarted,
      landTravel,
      rippleClock,
      rippleKick,
      rippleOnset,
      rippleRings,
      waveHead,
      waveHistory,
      waveLevel,
      wavePresence,
      waveSettled,
    ],
  );
}
