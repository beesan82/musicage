import { requireOptionalNativeModule } from 'expo-modules-core';

import { createClockConverter, type ClockConverter } from './clockConverter';
import { mapNativeFeatures, mapNativeRecognition } from './mapNative';
import {
  NATIVE_MODULE_NAME,
  type EarError,
  type EarFeatures,
  type EarRecognition,
  type EarTranscript,
  type NativeEarModule,
  type Subscription,
} from './types';

export * from './types';

export interface EarModule {
  now(): number;
  startListening(): Promise<void>;
  stopListening(): Promise<void>;
  listenForMatch(timeoutMs: number): Promise<void>;
  cancelMatch(): Promise<void>;
  /**
   * Writes down the words in the sound next to everything else the ear does,
   * on the device only, until stopTranscript or the end of listening. Asks for
   * the permission the first time. Where it cannot run (no permission, no
   * on-device recognition) no transcript comes, and nothing else changes.
   */
  startTranscript(): Promise<void>;
  stopTranscript(): Promise<void>;
  addTranscriptListener(l: (t: EarTranscript) => void): Subscription;
  addFeaturesListener(l: (f: EarFeatures) => void): Subscription;
  addRecognitionListener(l: (r: EarRecognition) => void): Subscription;
  addErrorListener(l: (e: EarError) => void): Subscription;
}

export function createEarModule(native: NativeEarModule, converter: ClockConverter): EarModule {
  const errorListeners = new Set<(e: EarError) => void>();
  const emitError = (e: EarError) => errorListeners.forEach((l) => l(e));

  return {
    now: () => native.now(),
    startListening: () => {
      // The app comes back from the background through here, perhaps from a sleep.
      converter.recalibrate();
      return native.startListening();
    },
    stopListening: () => native.stopListening(),
    listenForMatch: (timeoutMs) => native.listenForMatch(timeoutMs),
    cancelMatch: () => native.cancelMatch(),
    // `async`: a development build older than these functions rejects, not throws.
    startTranscript: async () => native.startTranscript(),
    stopTranscript: async () => native.stopTranscript(),
    addTranscriptListener: (l) => native.addListener('onTranscript', ({ text }) => l({ text })),
    addFeaturesListener: (l) =>
      native.addListener('onFeatures', (e) => l(mapNativeFeatures(e, converter.toJsMs))),
    addRecognitionListener: (l) =>
      native.addListener('onRecognition', (e) => {
        // The lyric clock is anchored on this time: use the offset of right now.
        converter.recalibrate();
        const r = mapNativeRecognition(e, converter.toJsMs);
        if (r) l(r);
        else emitError({ code: 'invalid_match' });
      }),
    addErrorListener: (l) => {
      errorListeners.add(l);
      const sub = native.addListener('onEarError', l);
      return {
        remove() {
          errorListeners.delete(l);
          sub.remove();
        },
      };
    },
  };
}

export function loadNativeEarModule(): NativeEarModule | null {
  try {
    return requireOptionalNativeModule<NativeEarModule>(NATIVE_MODULE_NAME) ?? null;
  } catch {
    return null;
  }
}

const native = loadNativeEarModule();

export const ExpoMusicageEar: EarModule | null = native
  ? createEarModule(native, createClockConverter(() => native.now()))
  : null;
