import { useEffect, useState } from 'react';

import { isSettled } from '../recognition/syncReport';
import type { SyncReport } from '../recognition/syncReport';

/** How long the outcome of a press stays readable, with the controls up or gone. */
export const SYNC_NOTICE_MS = 6_000;

/** Whether the report is news: under way, or settled less than `holdMs` ago. */
export function useSyncNotice(report: SyncReport | null, holdMs: number = SYNC_NOTICE_MS): boolean {
  const [read, setRead] = useState<SyncReport | null>(null);
  useEffect(() => {
    if (report === null || !isSettled(report)) return undefined;
    const id = setTimeout(() => setRead(report), holdMs);
    return () => clearTimeout(id);
  }, [holdMs, report]);
  return report !== null && read !== report;
}
