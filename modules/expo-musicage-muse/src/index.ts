import { requireOptionalNativeModule } from 'expo-modules-core';

import {
  MUSE_ERROR_CODES,
  MUSE_MAX_INPUT_BYTES,
  MUSE_PAIRINGS,
  NATIVE_MODULE_NAME,
} from './types';
import type {
  MuseErrorCode,
  MuseSendOutcome,
  MuseStatus,
  NativeMuseModule,
  Subscription,
} from './types';
import { utf8Length } from './utf8';

export * from './types';
export { utf8Length } from './utf8';

/** How much later than the native timeout JS gives up by itself, ms. */
export const MUSE_TIMEOUT_GRACE_MS = 2_000;

export interface MuseSendOptions {
  timeoutMs: number;
  /** Told the answer so far, as it comes in. */
  onPartial?: (text: string) => void;
}

export interface MuseModule {
  getStatus(): Promise<MuseStatus>;
  addStatusListener(l: (status: MuseStatus) => void): Subscription;
  saveToken(token: string): Promise<void>;
  clearToken(): Promise<void>;
  startPairing(): Promise<void>;
  stopPairing(): Promise<void>;
  /** Never rejects, and always settles shortly after `timeoutMs` at the latest. */
  send(text: string, options: MuseSendOptions): Promise<MuseSendOutcome>;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const textOrNull = (value: unknown): string | null =>
  typeof value === 'string' && value !== '' ? value : null;

export function readErrorCode(value: unknown): MuseErrorCode {
  return MUSE_ERROR_CODES.find((code) => code === value) ?? 'unknown';
}

/** The known fields only: anything else the native side might send is dropped here. */
export function readStatus(value: unknown): MuseStatus {
  const raw = isRecord(value) ? value : {};
  return {
    pairing: MUSE_PAIRINGS.find((pairing) => pairing === raw.pairing) ?? 'unpaired',
    advertisedName: textOrNull(raw.advertisedName),
    nodeId: textOrNull(raw.nodeId),
    hasToken: raw.hasToken === true,
    error: raw.error === null || raw.error === undefined ? null : readErrorCode(raw.error),
  };
}

function readOutcome(value: unknown): MuseSendOutcome {
  if (isRecord(value)) {
    if (value.ok === true && typeof value.text === 'string') return { ok: true, text: value.text };
    if (value.ok === false) return { ok: false, code: readErrorCode(value.code) };
  }
  return { ok: false, code: 'unknown' };
}

export function createMuseModule(native: NativeMuseModule): MuseModule {
  let requests = 0;

  return {
    getStatus: async () => readStatus(await native.getStatus()),
    addStatusListener: (l) => native.addListener('onMuseStatus', (e) => l(readStatus(e))),
    saveToken: (token) => native.saveToken(token),
    clearToken: () => native.clearToken(),
    startPairing: () => native.startPairing(),
    stopPairing: () => native.stopPairing(),
    send: async (text, { timeoutMs, onPartial }) => {
      if (utf8Length(text) > MUSE_MAX_INPUT_BYTES) return { ok: false, code: 'too_long' };
      requests += 1;
      const requestId = `musicage-${requests}`;
      let partials: Subscription | null = null;
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        if (onPartial !== undefined) {
          partials = native.addListener('onMusePartial', (e) => {
            if (e.requestId === requestId) onPartial(e.text);
          });
        }
        const late = new Promise<MuseSendOutcome>((resolve) => {
          timer = setTimeout(() => resolve({ ok: false, code: 'timeout' }), timeoutMs + MUSE_TIMEOUT_GRACE_MS);
        });
        return await Promise.race([native.sendText(requestId, text, timeoutMs).then(readOutcome), late]);
      } catch (error) {
        return { ok: false, code: readErrorCode(isRecord(error) ? error.code : null) };
      } finally {
        clearTimeout(timer);
        partials?.remove();
      }
    },
  };
}

function loadNativeMuseModule(): NativeMuseModule | null {
  try {
    return requireOptionalNativeModule<NativeMuseModule>(NATIVE_MODULE_NAME) ?? null;
  } catch {
    return null;
  }
}

const native = loadNativeMuseModule();

/** Null in a build without the native side (Expo Go, and builds older than the Swift port). */
export const ExpoMusicageMuse: MuseModule | null = native === null ? null : createMuseModule(native);
