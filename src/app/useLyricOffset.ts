import { useCallback, useState } from 'react';

/**
 * The owner's correction of the lyric timing (design spec §10.5), ms. It
 * belongs to one song and one sync: another song, or a pressed re-sync that
 * succeeded, starts again from 0. The reset happens in the very render that
 * brings the new song or anchor, so no frame has the new clock with the old
 * correction. A re-anchor the app made by itself (the patrol, every 45 s)
 * keeps it: it would otherwise be gone within a minute.
 */
export function useLyricOffset(
  trackId: string | null,
  manualSyncs: number,
): [offsetMs: number, setOffsetMs: (next: number) => void] {
  const key = `${manualSyncs}/${trackId ?? ''}`;
  const [held, setHeld] = useState({ key, offsetMs: 0 });
  if (held.key !== key) setHeld({ key, offsetMs: 0 });
  const setOffsetMs = useCallback((offsetMs: number) => setHeld({ key, offsetMs }), [key]);
  return [held.key === key ? held.offsetMs : 0, setOffsetMs];
}
