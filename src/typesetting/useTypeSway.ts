import { useCallback, useEffect, useMemo } from 'react';
import { useFrameCallback, useSharedValue } from 'react-native-reanimated';
import type { FrameInfo, SharedValue } from 'react-native-reanimated';

import { INTENSITY_GAIN } from '../settings/intensity';
import type { Intensity } from '../settings/intensity';
import { VIZ_GAIN } from '../visualizer/discipline';
import { emptyWaves, swayBirth, swayFrame } from './glyphSway';
import type { SwayKind } from './glyphSway';
import type { BeatSharedValues } from './useBeatSharedValues';

/** The field every swaying block on the stage reads (glyphSway.ts). */
export interface SwayField {
  /** The field's own clock, ms: runs only while something moves. */
  clock: SharedValue<number>;
  /** The sound the swell rides on, 0..1. */
  level: SharedValue<number>;
  /** The waves, flat; written only when one is born. */
  waves: SharedValue<number[]>;
}

/** How one block sways: the field, and what its glyphs do with it. */
export interface TypeSway {
  field: SwayField;
  kind: SwayKind;
  intensity: Intensity;
  /** The block's centre, px: where its waves start. */
  centre: { x: number; y: number };
}

/** The stage's sway field, at rest until useSwayFrames moves it. */
export function useSwayField(): SwayField {
  const clock = useSharedValue(0);
  const level = useSharedValue(0);
  const waves = useSharedValue<number[]>(emptyWaves());
  return useMemo(() => ({ clock, level, waves }), [clock, level, waves]);
}

/**
 * Moves the field, by one frame callback on the UI thread. React never renders
 * for it. At rest (no sound, the last wave run out) the field is not written,
 * and the callback runs only while `active`: while some block on stage sways
 * (none does on the clock, nor under reduced motion). `force` is the moment's
 * own factor (stageForce.ts), on top of the setting's; the level follows it
 * smoothly like any change of the sound.
 */
export function useSwayFrames(
  field: SwayField,
  beat: BeatSharedValues,
  intensity: Intensity,
  active: boolean,
  force: number = 1,
): void {
  const { clock, level, waves } = field;
  const onsetSeenAtMs = useSharedValue(0);
  const lastWaveAtMs = useSharedValue(0);
  const { energy, low, silence, confidence, lastOnsetAtMs } = beat;
  const gain = VIZ_GAIN * INTENSITY_GAIN[intensity] * force;
  const onFrame = useCallback(
    (info: FrameInfo) => {
      'worklet';
      const f = swayFrame(
        {
          clock: clock.value,
          level: level.value,
          waves: waves.value,
          onsetSeenAtMs: onsetSeenAtMs.value,
          lastWaveAtMs: lastWaveAtMs.value,
        },
        {
          energy: energy.value,
          low: low.value,
          silence: silence.value,
          confidence: confidence.value,
          onsetAtMs: lastOnsetAtMs.value,
          gain,
        },
        info.timeSincePreviousFrame ?? 0,
      );
      onsetSeenAtMs.value = f.onsetSeenAtMs;
      lastWaveAtMs.value = f.lastWaveAtMs;
      if (f.settled) return;
      clock.value = f.clock;
      level.value = f.level;
      if (f.birth > 0) waves.value = swayBirth(waves.value, f.clock, f.birth);
    },
    [clock, confidence, energy, gain, lastOnsetAtMs, lastWaveAtMs, level, low, onsetSeenAtMs, silence, waves],
  );
  const frame = useFrameCallback(onFrame, active);
  useEffect(() => {
    frame.setActive(active);
  }, [active, frame]);
}
