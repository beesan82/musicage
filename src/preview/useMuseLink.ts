import { useCallback, useEffect, useMemo, useState } from 'react';

import { ExpoMusicageMuse } from '../../modules/expo-musicage-muse/src';
import type { MuseModule, MuseStatus } from '../../modules/expo-musicage-muse/src';

export interface MuseLink {
  /** False in a build without the native side. */
  available: boolean;
  /** Null until the native side has answered (and while the mode is off). */
  status: MuseStatus | null;
  /** The last press here (a token, the pairing) could not be carried out. */
  actionFailed: boolean;
  send: MuseModule['send'] | null;
  /** The SDK token to store; empty to erase the stored one. It is kept nowhere in JS. */
  saveToken(next: string): void;
  startPairing(): void;
  stopPairing(): void;
}

/** The Muse connection as the app sees it. Off, the native side is not touched. */
export function useMuseLink(enabled: boolean, muse: MuseModule | null = ExpoMusicageMuse): MuseLink {
  const [status, setStatus] = useState<MuseStatus | null>(null);
  const [actionFailed, setActionFailed] = useState(false);

  useEffect(() => {
    if (!enabled || muse === null) return undefined;
    let wanted = true;
    const subscription = muse.addStatusListener(setStatus);
    muse.getStatus().then(
      (next) => {
        if (wanted) setStatus(next);
      },
      () => {
        if (wanted) setActionFailed(true);
      },
    );
    return () => {
      wanted = false;
      subscription.remove();
      // Nobody is left to see the other phone answer.
      void muse.stopPairing().catch(() => undefined);
      setStatus(null);
      setActionFailed(false);
    };
  }, [enabled, muse]);

  const run = useCallback(
    (action: (module: MuseModule) => Promise<void>) => {
      if (muse === null) return;
      setActionFailed(false);
      action(muse)
        .then(() => muse.getStatus())
        .then(setStatus, () => setActionFailed(true));
    },
    [muse],
  );
  const saveToken = useCallback(
    (next: string) => run((module) => (next === '' ? module.clearToken() : module.saveToken(next))),
    [run],
  );
  const startPairing = useCallback(() => run((module) => module.startPairing()), [run]);
  const stopPairing = useCallback(() => run((module) => module.stopPairing()), [run]);

  return useMemo(
    () => ({
      available: muse !== null,
      status,
      actionFailed,
      send: muse?.send ?? null,
      saveToken,
      startPairing,
      stopPairing,
    }),
    [actionFailed, muse, saveToken, startPairing, status, stopPairing],
  );
}
