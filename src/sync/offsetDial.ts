// The arithmetic of the timing dial (design spec §10.5): from a finger going
// round the dial to how far the lyrics are moved. Clockwise is positive, and a
// positive offset brings the lyrics earlier.

/** The dial stops here on both sides, ms: further off is another version's lyrics. */
export const OFFSET_LIMIT_MS = 10_000;
/** One notch, ms. */
export const OFFSET_STEP_MS = 100;
/** The turn of one notch: a full turn is 3 s. */
export const DEGREES_PER_STEP = 12;
/** This close to the centre the angle of a touch means nothing, pt. */
export const DIAL_DEAD_RADIUS = 10;

const TURN_LIMIT = (OFFSET_LIMIT_MS / OFFSET_STEP_MS) * DEGREES_PER_STEP;

const clamp = (value: number, limit: number) => Math.min(limit, Math.max(-limit, value));

/** A touch's angle from the dial's centre, degrees clockwise from the top; null at the centre. */
export function touchAngle(dx: number, dy: number): number | null {
  if (Math.hypot(dx, dy) < DIAL_DEAD_RADIUS) return null;
  return (Math.atan2(dx, -dy) * 180) / Math.PI;
}

/** The turn from one angle to the next the short way round, in [-180, 180). */
export function angleDelta(from: number, to: number): number {
  return ((((to - from + 180) % 360) + 360) % 360) - 180;
}

/** The dial's turn after another `delta` degrees. It stops at the ends, so turning back acts at once. */
export function turnDial(turn: number, delta: number): number {
  return clamp(turn + delta, TURN_LIMIT);
}

/** The offset a turn stands for, on the nearest notch. */
export function offsetOfTurn(turn: number): number {
  // `+ 0` turns a -0 into 0.
  return clamp(Math.round(turn / DEGREES_PER_STEP) * OFFSET_STEP_MS, OFFSET_LIMIT_MS) + 0;
}

export function turnOfOffset(offsetMs: number): number {
  return turnDial(0, (offsetMs / OFFSET_STEP_MS) * DEGREES_PER_STEP);
}

/** `+1.2秒`, `−0.8秒`, `±0.0秒`. */
export function formatOffset(ms: number): string {
  const tenths = Math.round(Math.abs(ms) / 100);
  const sign = tenths === 0 ? '±' : ms > 0 ? '+' : '−';
  return `${sign}${(tenths / 10).toFixed(1)}秒`;
}
