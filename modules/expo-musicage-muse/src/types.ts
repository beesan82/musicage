// The JS side of the Muse connection: what the native module has to offer.
//
// The Swift side in `ios/` is ported from the gaze robot's Muse Gadget SDK code;
// src/__tests__/nativeContract.test.ts holds the two against each other, as text
// only. In a build without it (Expo Go) `ExpoMusicageMuse` is null and the app
// says so.
//
// No credential crosses this line towards JS: the SDK token goes in and only
// "is one stored" comes back, and what pairing yields stays in the Keychain.

/** What one message may hold, UTF-8 bytes (the SDK's MuseChat.maxInputBytes). */
export const MUSE_MAX_INPUT_BYTES = 4096;

export const MUSE_ERROR_CODES = [
  'no_token',
  'not_paired',
  /** The token or the pairing was refused. */
  'unauthorized',
  'bluetooth_denied',
  'bluetooth_off',
  /** Pairing began and did not finish. */
  'pairing_failed',
  'network',
  'timeout',
  /** Another message is still being answered. */
  'busy',
  /** Over MUSE_MAX_INPUT_BYTES. */
  'too_long',
  'server',
  'unknown',
] as const;

export type MuseErrorCode = (typeof MUSE_ERROR_CODES)[number];

export const MUSE_PAIRINGS = ['unpaired', 'waiting', 'paired'] as const;
export type MusePairing = (typeof MUSE_PAIRINGS)[number];

export interface MuseStatus {
  pairing: MusePairing;
  /** The name the other phone sees while this one waits; null otherwise. */
  advertisedName: string | null;
  /** For display only; null until paired. */
  nodeId: string | null;
  hasToken: boolean;
  /** Why the last pairing ended without one; null when it did not fail. */
  error: MuseErrorCode | null;
}

/** A piece of the answer under way: everything received so far. */
export interface MusePartialEvent {
  requestId: string;
  text: string;
}

export type MuseSendOutcome = { ok: true; text: string } | { ok: false; code: MuseErrorCode };

export interface Subscription {
  remove(): void;
}

export const NATIVE_MODULE_NAME = 'ExpoMusicageMuse';
export const NATIVE_MODULE_CLASS = 'ExpoMusicageMuseModule';
export const NATIVE_EVENTS = ['onMuseStatus', 'onMusePartial'] as const;
export const NATIVE_FUNCTIONS = [
  'getStatus',
  'saveToken',
  'clearToken',
  'startPairing',
  'stopPairing',
  'sendText',
] as const;

/** Values from the native side are `unknown`: index.ts reads them field by field. */
export interface NativeMuseModule {
  getStatus(): Promise<unknown>;
  saveToken(token: string): Promise<void>;
  clearToken(): Promise<void>;
  /** Starts advertising; the name comes with the next onMuseStatus. */
  startPairing(): Promise<void>;
  stopPairing(): Promise<void>;
  /** Resolves with a MuseSendOutcome, also for a failure. */
  sendText(requestId: string, text: string, timeoutMs: number): Promise<unknown>;
  addListener(name: 'onMuseStatus', l: (e: unknown) => void): Subscription;
  addListener(name: 'onMusePartial', l: (e: MusePartialEvent) => void): Subscription;
}
