// The type and the back, tied together (build 15d-3; design spec §9.1
// "字と背面の関係づけ"). Four ties, all from the song's own structure and the
// existing surge, never from a new reading of the volume:
//
// 1. The song's pattern arrives on a line change: when it is chosen while a
//    line is on the synced stage, the hand-over waits for the next line (at
//    most HANDOVER_WAIT_MAX_MS), so the back changes where the type changes.
//    The rule "the pattern never changes in the middle of a song" stands: the
//    one hand-over (`bars` → the song's pattern) only moves to a boundary.
// 2. A surge widens the back's beat-driven swing, up to 1 + SURGE_REACH_MAX
//    times, inside each pattern's own caps (so no light budget moves).
// 3. A kime line's landing (the end of its entrance) is answered by the back
//    once, as one beat at full strength.
// 4. At the end of the song (the last line has gone) the ties let go over
//    LINK_RETURN_MS: the back is the bare pattern again.
//
// And the flash of the three patterns that flash (`bars-bold`, `ripple`,
// `stipple`) is drawn in a colour between the ink and the accent: at
// FLASH_ACCENT_SHARE_BASE of the way outside a surge, the accent itself at a
// full one. Only the colour moves; the flash's opacity, area and decay are as
// before, so the flash caps (10 % of the screen, +2/255) are checked as
// before.
//
// Pure worklets and functions; StageVisualizer derives the shared values, the
// patterns read them in their frames.

/** At full surge the back's beat-driven swing is this much wider (×1.35). */
export const SURGE_REACH_MAX = 0.35;
/** The widest reach: what a beat-driven swing may be multiplied by. */
export const REACH_MAX = 1 + SURGE_REACH_MAX;
/** Outside a surge a flash is drawn this far from the ink toward the accent. */
export const FLASH_ACCENT_SHARE_BASE = 0.5;
/** How long the ties take to let go at the end of the song, ms. */
export const LINK_RETURN_MS = 2000;
/** The last line, with no line timed after it, is taken to have gone this long after it began, ms. */
export const LAST_LINE_HOLD_MS = 8000;
/** The longest the song's pattern waits for a line change, ms. */
export const HANDOVER_WAIT_MAX_MS = 10_000;
/** A kime landing a pattern first sees later than this (it was not drawn then) is not answered, ms. */
export const KIME_STALE_MS = 300;

function clamp01(v: number): number {
  'worklet';
  if (!Number.isFinite(v)) return v === Infinity ? 1 : 0;
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/**
 * How strongly the ties hold at `nowMs`: 1 until the song's end, then down to
 * 0 linearly over LINK_RETURN_MS. A missing (non-finite) end holds at 1.
 */
export function linkStrength(nowMs: number, endingFromMs: number): number {
  'worklet';
  if (!Number.isFinite(endingFromMs)) return 1;
  if (!Number.isFinite(nowMs)) return 1;
  return 1 - clamp01((nowMs - endingFromMs) / LINK_RETURN_MS);
}

/** The beat-driven swing's multiplier: 1 … REACH_MAX by the surge, as far as the ties hold. */
export function surgeReach(surge: number, link: number): number {
  'worklet';
  return 1 + SURGE_REACH_MAX * clamp01(surge) * clamp01(link);
}

/**
 * The reach held between `min` and `max` (typesetting/stageForce.ts), as far as
 * the ties hold: at the song's end `min` lets go with them. Never outside
 * 1 … REACH_MAX.
 */
export function heldReach(reach: number, min: number, max: number, link: number): number {
  'worklet';
  const least = 1 + (min - 1) * clamp01(link);
  const raised = reach > least ? reach : least;
  const held = raised < max ? raised : max;
  return held < 1 ? 1 : held > REACH_MAX ? REACH_MAX : held;
}

/** A reach as a pattern takes it: within 1 … REACH_MAX; anything broken is 1. */
export function reachOf(reach: number | undefined): number {
  'worklet';
  if (reach === undefined || !Number.isFinite(reach)) return 1;
  return reach < 1 ? 1 : reach > REACH_MAX ? REACH_MAX : reach;
}

/** How far a flash's colour stands from the ink toward the accent: BASE … 1 by the surge. */
export function flashAccentShare(surge: number, link: number): number {
  'worklet';
  return FLASH_ACCENT_SHARE_BASE + (1 - FLASH_ACCENT_SHARE_BASE) * clamp01(surge) * clamp01(link);
}

export interface KimeSeen {
  /** This frame answers the landing. */
  due: boolean;
  /** The landing this pattern has now dealt with (the next frame's `seenAtMs`). */
  seenAtMs: number;
}

/**
 * Whether a pattern answers a kime landing this frame. A landing (on the
 * stage clock, 0 = none) is dealt with once it is reached: answered if it is
 * at most KIME_STALE_MS behind, passed over if the pattern only sees it later
 * (it was off the stage, or the frames had stopped). Never twice.
 */
export function kimeSeen(kimeAtMs: number, seenAtMs: number, nowMs: number): KimeSeen {
  'worklet';
  if (!(kimeAtMs > 0) || !(kimeAtMs > seenAtMs) || !(nowMs >= kimeAtMs)) return { due: false, seenAtMs };
  return { due: nowMs - kimeAtMs <= KIME_STALE_MS, seenAtMs: kimeAtMs };
}

/**
 * A pattern's frame taking the kime landing: the landing's time if it is due
 * this frame, else 0. `seen` (the pattern's own kimeSeenAtMs) is written only
 * when it moves. Without a link (`kimeAtMs` or `nowMs` undefined) nothing is due.
 */
export function takeKime(
  kimeAtMs: number | undefined,
  seen: { value: number },
  nowMs: number | undefined,
): number {
  'worklet';
  if (kimeAtMs === undefined || nowMs === undefined) return 0;
  const k = kimeSeen(kimeAtMs, seen.value, nowMs);
  if (k.seenAtMs !== seen.value) seen.value = k.seenAtMs;
  return k.due ? kimeAtMs : 0;
}

/**
 * When the song's end lets the ties go, on the stage clock, from the lines
 * and the line on schedule (`index`, begun at `startedAtMs`): when the line
 * after the last sung one begins (its time is known from the lyrics), or for
 * a last line with nothing timed after it LAST_LINE_HOLD_MS after it began.
 * Null before the last sung line, and for lyrics with nothing sung.
 */
export function songEndingFromMs(
  lines: readonly { text: string; startMs: number }[],
  index: number,
  startedAtMs: number,
): number | null {
  let last = -1;
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    if (lines[i]!.text.trim() !== '') {
      last = i;
      break;
    }
  }
  if (last < 0 || index < last || !Number.isFinite(startedAtMs)) return null;
  if (index > last) return startedAtMs;
  const next = lines[last + 1];
  return next !== undefined ? startedAtMs + Math.max(0, next.startMs - lines[last]!.startMs) : startedAtMs + LAST_LINE_HOLD_MS;
}

/** The song's pattern waiting for a line change. */
export interface PendingHandover {
  /** The line on stage when the pattern arrived (null: none). */
  lineKey: string | null;
  /** When it arrived, on the stage clock. */
  sinceMs: number;
}

/**
 * Whether the song's pattern, waiting since `pending`, takes the stage now:
 * at once off the synced stage (the nameplate, an interlude, the clock have
 * no line to wait for) and while no line is on it; on the synced stage, once
 * the line has changed or HANDOVER_WAIT_MAX_MS have passed.
 */
export function handoverDue(
  stage: string,
  lineKey: string | null,
  pending: PendingHandover,
  nowMs: number,
): boolean {
  if (stage !== 'synced' || lineKey === null || pending.lineKey === null) return true;
  if (lineKey !== pending.lineKey) return true;
  return !(nowMs - pending.sinceMs < HANDOVER_WAIT_MAX_MS);
}
