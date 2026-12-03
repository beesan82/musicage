import { useCallback, useEffect, useState } from 'react';

/** How long the controls stay after the last touch (design spec §10.2). */
export const CONTROLS_HOLD_MS = 5_000;
/** The fade the controls leave with (none under reduced motion). */
export const CONTROLS_LEAVE_MS = 320;

/**
 * `hidden`: nothing is drawn, the stage is alone. `shown`: the controls are
 * up and take touches. `leaving`: still drawn while they fade, no longer
 * touchable.
 */
export type ControlsPhase = 'hidden' | 'shown' | 'leaving';

export interface TransientControlsOptions {
  holdMs?: number;
  /** 0 skips the `leaving` phase. */
  leaveMs?: number;
  /** While true the controls do not time out (the settings sheet is open). */
  pinned?: boolean;
}

export interface TransientControls {
  phase: ControlsPhase;
  /** A tap on the stage: brings the controls up, or sends them away. */
  toggle(): void;
  /** A touch on a control: the hold time starts over. */
  keep(): void;
}

/** The phase a tap on the stage, or the end of the hold time, leads to. */
export function nextControlsPhase(
  phase: ControlsPhase,
  event: 'tap' | 'timeout',
  leaveMs: number,
): ControlsPhase {
  const away: ControlsPhase = leaveMs > 0 ? 'leaving' : 'hidden';
  if (event === 'tap') return phase === 'shown' ? away : 'shown';
  return phase === 'shown' ? away : phase;
}

/**
 * The controls are not part of the object at rest: they start hidden, a tap
 * on the stage brings them up, and they go away by themselves `holdMs` after
 * the last touch (design spec §10.2).
 */
export function useTransientControls({
  holdMs = CONTROLS_HOLD_MS,
  leaveMs = CONTROLS_LEAVE_MS,
  pinned = false,
}: TransientControlsOptions = {}): TransientControls {
  const [phase, setPhase] = useState<ControlsPhase>('hidden');
  // Bumped by a touch on a control, to restart the hold timer.
  const [touches, setTouches] = useState(0);

  useEffect(() => {
    if (phase === 'hidden') return undefined;
    if (phase === 'leaving') {
      const id = setTimeout(() => setPhase('hidden'), leaveMs);
      return () => clearTimeout(id);
    }
    if (pinned) return undefined;
    const id = setTimeout(
      () => setPhase((current) => nextControlsPhase(current, 'timeout', leaveMs)),
      holdMs,
    );
    return () => clearTimeout(id);
  }, [phase, touches, pinned, holdMs, leaveMs]);

  const toggle = useCallback(
    () => setPhase((current) => nextControlsPhase(current, 'tap', leaveMs)),
    [leaveMs],
  );
  const keep = useCallback(() => setTouches((count) => count + 1), []);

  return { phase, toggle, keep };
}
