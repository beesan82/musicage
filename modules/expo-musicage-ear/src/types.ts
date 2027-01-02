export interface EarFeatures {
  timestampMs: number;
  rms: number;
  low: number;
  mid: number;
  high: number;
}

export interface EarRecognition {
  trackId: string;
  title: string;
  artist: string;
  album?: string;
  artworkUrl?: string;
  matchedAtMonotonicMs: number;
  currentOffsetMs: number;
  /**
   * The track's length in ms, when the recognizer reports one. ShazamKit's
   * SHMediaItem carries no duration, so the Swift module never sends it today;
   * the field is wired through so a recognizer that knows it can feed the
   * lyrics lookup without a JS change.
   */
  durationMs?: number;
}

export type EarErrorCode =
  | 'microphone_denied'
  | 'audio_setup_failed'
  | 'interrupted'
  | 'match_timeout'
  | 'match_failed'
  | 'invalid_match';

export interface EarError {
  code: EarErrorCode;
}

export interface Subscription {
  remove(): void;
}

/** Raw feature event; `t` is the native monotonic clock in ms. */
export interface NativeFeaturesEvent {
  t: number;
  rms: number;
  low: number;
  mid: number;
  high: number;
}

export interface NativeRecognitionEvent {
  trackId: string;
  title: string;
  artist: string;
  album?: string | null;
  artworkUrl?: string | null;
  matchedAtNativeMs: number;
  currentOffsetMs: number;
  durationMs?: number | null;
}

/**
 * What the speech recognizer on the device has made of the sound so far: the
 * end of it, in its own words, mishearings included. Text only.
 */
export interface EarTranscript {
  text: string;
}

export const NATIVE_MODULE_NAME = 'ExpoMusicageEar';
export const NATIVE_EVENTS = ['onFeatures', 'onRecognition', 'onEarError', 'onTranscript'] as const;
export const NATIVE_FUNCTIONS = [
  'now',
  'startListening',
  'stopListening',
  'listenForMatch',
  'cancelMatch',
  'startTranscript',
  'stopTranscript',
] as const;

export interface NativeEarModule {
  now(): number;
  startListening(): Promise<void>;
  stopListening(): Promise<void>;
  listenForMatch(timeoutMs: number): Promise<void>;
  cancelMatch(): Promise<void>;
  startTranscript(): Promise<void>;
  stopTranscript(): Promise<void>;
  addListener(name: 'onTranscript', l: (e: EarTranscript) => void): Subscription;
  addListener(name: 'onFeatures', l: (e: NativeFeaturesEvent) => void): Subscription;
  addListener(name: 'onRecognition', l: (e: NativeRecognitionEvent) => void): Subscription;
  addListener(name: 'onEarError', l: (e: EarError) => void): Subscription;
}
