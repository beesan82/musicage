import type { EarRecognition } from '../../modules/expo-musicage-ear/src/types';

export interface LyricAnchor {
  offsetMs: number;
  anchoredAtMonotonicMs: number;
}

export function songPositionMs(anchor: LyricAnchor, nowMonotonicMs: number): number {
  return anchor.offsetMs + (nowMonotonicMs - anchor.anchoredAtMonotonicMs);
}

/** The same clock running `deltaMs` ahead (negative: behind). Zero keeps the object. */
export function shiftAnchor(anchor: LyricAnchor, deltaMs: number): LyricAnchor {
  return deltaMs === 0 ? anchor : { ...anchor, offsetMs: anchor.offsetMs + deltaMs };
}

/** How far a re-anchor moves the song position, in ms; positive when the old clock was behind. */
export function anchorShiftMs(from: LyricAnchor, to: LyricAnchor): number {
  return to.offsetMs - songPositionMs(from, to.anchoredAtMonotonicMs);
}

export function anchorFromRecognition(
  r: Pick<EarRecognition, 'currentOffsetMs' | 'matchedAtMonotonicMs'>,
): LyricAnchor {
  return { offsetMs: r.currentOffsetMs, anchoredAtMonotonicMs: r.matchedAtMonotonicMs };
}
