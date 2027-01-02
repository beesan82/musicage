import { earLevelFromDb } from '../../audio/earLevel';
import { FLASH_AREA_MAX_FRACTION, FLASH_LIGHT_MAX_255, lightBudgetOf, VIZ_GAIN } from '../discipline';
import {
  FLASH_ACCENT_SHARE_BASE,
  flashAccentShare,
  HANDOVER_WAIT_MAX_MS,
  handoverDue,
  heldReach,
  KIME_STALE_MS,
  kimeSeen,
  LAST_LINE_HOLD_MS,
  LINK_RETURN_MS,
  linkStrength,
  REACH_MAX,
  reachOf,
  songEndingFromMs,
  SURGE_REACH_MAX,
  surgeReach,
  takeKime,
} from '../link';
import { LANDSCAPE_KICK_BOOST, landscapeFrame } from '../patterns/landscape';
import { RING_RULES, ringPoints } from '../patterns/ring';
import {
  RIPPLE_SPEED_MAX,
  rippleBudget,
  rippleFlashOpacity,
  rippleFrame,
  rippleSpeed,
} from '../patterns/ripple';
import { TATEWAKU_AMP_MAX, tatewakuAmplitude } from '../patterns/tatewaku';
import { PATTERN_RENDERERS } from '../registry';

// Build 15d-3: the type and the back, tied (design spec §9.1 "字と背面の関係づけ").

const LOUD = earLevelFromDb(-38);
const SCREENS = [
  [375, 667],
  [390, 844],
  [430, 932],
] as const;

describe('the ties’ strength: whole through the song, let go at its end', () => {
  test('1 until the end, then down to 0 over LINK_RETURN_MS', () => {
    expect(linkStrength(5000, Number.NaN)).toBe(1);
    expect(linkStrength(5000, Infinity)).toBe(1);
    expect(linkStrength(5000, 6000)).toBe(1);
    expect(linkStrength(6000 + LINK_RETURN_MS / 2, 6000)).toBeCloseTo(0.5, 12);
    expect(linkStrength(6000 + LINK_RETURN_MS, 6000)).toBe(0);
    expect(linkStrength(60_000, 6000)).toBe(0);
    expect(linkStrength(Number.NaN, 6000)).toBe(1);
  });

  test('a surge widens the reach up to REACH_MAX; at the end it is 1 again', () => {
    expect(REACH_MAX).toBeCloseTo(1 + SURGE_REACH_MAX, 12);
    expect(surgeReach(0, 1)).toBe(1);
    expect(surgeReach(1, 1)).toBeCloseTo(REACH_MAX, 12);
    expect(surgeReach(0.5, 1)).toBeCloseTo(1 + SURGE_REACH_MAX / 2, 12);
    expect(surgeReach(1, 0)).toBe(1);
    for (const broken of [Number.NaN, -1, 9, Infinity, -Infinity]) {
      const r = surgeReach(broken, broken);
      expect(r).toBeGreaterThanOrEqual(1);
      expect(r).toBeLessThanOrEqual(REACH_MAX);
    }
    expect(reachOf(undefined)).toBe(1);
    expect(reachOf(Number.NaN)).toBe(1);
    expect(reachOf(0.2)).toBe(1);
    expect(reachOf(9)).toBe(REACH_MAX);
  });

  test('the moment holds the reach between its two bounds, never past REACH_MAX; its least lets go at the end', () => {
    // No moment (NO_FORCE): as it was.
    for (const r of [1, 1.2, REACH_MAX]) expect(heldReach(r, 1, REACH_MAX, 1)).toBe(r);
    expect(heldReach(1, 1.2, REACH_MAX, 1)).toBeCloseTo(1.2, 12);
    expect(heldReach(1, 1.2, REACH_MAX, 0)).toBe(1);
    expect(heldReach(REACH_MAX, 1, 1, 1)).toBe(1);
    expect(heldReach(9, 9, 9, 1)).toBe(REACH_MAX);
  });

  test('the flash’s colour: half way to the accent outside a surge, the accent at a full one, back at the end', () => {
    expect(flashAccentShare(0, 1)).toBe(FLASH_ACCENT_SHARE_BASE);
    expect(flashAccentShare(1, 1)).toBe(1);
    expect(flashAccentShare(1, 0)).toBe(FLASH_ACCENT_SHARE_BASE);
    for (const broken of [Number.NaN, -1, 9]) {
      const s = flashAccentShare(broken, 1);
      expect(s).toBeGreaterThanOrEqual(FLASH_ACCENT_SHARE_BASE);
      expect(s).toBeLessThanOrEqual(1);
    }
  });
});

describe('the brightness discipline stands (§9.1 輝度の規律: a flash ≤ 10 % of the screen, ≤ +2/255)', () => {
  test('every renderer’s budget passes on every screen, at both presences, as before 15d-3', () => {
    for (const [w, h] of SCREENS) {
      for (const [key, renderer] of Object.entries(PATTERN_RENDERERS)) {
        const standard = lightBudgetOf(renderer!.budget, w, h);
        const plate = lightBudgetOf(renderer!.plateBudget, w, h, 'plate');
        expect({ key, ok: standard.ok }).toEqual({ key, ok: true });
        expect({ key, ok: plate.ok }).toEqual({ key, ok: true });
        expect(standard.flash255).toBeLessThanOrEqual(FLASH_LIGHT_MAX_255);
        expect(standard.flashFraction).toBeLessThanOrEqual(FLASH_AREA_MAX_FRACTION);
      }
    }
  });

  test('a surge moves only the flash’s colour: its opacity and decay are the same, the ring’s speed stays in the budget', () => {
    // The flash's opacity is the budget's (the colour is mixed upstream, in StageVisualizer).
    expect(rippleFlashOpacity(0)).toBeCloseTo(rippleBudget().flashInk / rippleBudget().flashArea, 12);
    // The widened reach never passes the budget's speed, so no ring outgrows its budgeted radius.
    for (const energy of [0, earLevelFromDb(-53), LOUD, Infinity]) {
      expect(rippleSpeed(energy, 0, VIZ_GAIN, REACH_MAX)).toBeLessThanOrEqual(RIPPLE_SPEED_MAX);
      expect(rippleSpeed(energy, 0, VIZ_GAIN, REACH_MAX)).toBeGreaterThanOrEqual(rippleSpeed(energy, 0, VIZ_GAIN));
    }
    expect(rippleSpeed(earLevelFromDb(-53), 0, VIZ_GAIN, REACH_MAX)).toBeGreaterThan(
      rippleSpeed(earLevelFromDb(-53), 0, VIZ_GAIN),
    );
    expect(lightBudgetOf(rippleBudget(), 375, 667).ok).toBe(true);
  });

  test('the ring’s rules are as long at a surge’s breath as at none (the breath only moves the radius)', () => {
    const area = { left: 24, right: 366, top: 75, bottom: 605 };
    const length = (points: { x: number; y: number }[]) => {
      let sum = 0;
      for (let i = 0; i + 1 < points.length; i += 2) sum += Math.hypot(points[i + 1]!.x - points[i]!.x, points[i + 1]!.y - points[i]!.y);
      return sum;
    };
    const rest = ringPoints(1, 1, 1, 0, area);
    const surge = ringPoints(1, 1, 1, REACH_MAX, area);
    expect(surge).toHaveLength(RING_RULES * 2);
    expect(length(surge)).toBeCloseTo(length(rest), 6);
  });

  test('the tatewaku’s swing stays under its cap at a surge’s swell', () => {
    for (const sway of [0, 0.5, 1]) {
      expect(tatewakuAmplitude(sway, REACH_MAX, 60)).toBeLessThanOrEqual(TATEWAKU_AMP_MAX * 60 + 1e-9);
    }
  });
});

describe('the kime landing: answered once', () => {
  test('due when reached, never twice, passed over when seen late', () => {
    expect(kimeSeen(0, 0, 5000)).toEqual({ due: false, seenAtMs: 0 });
    expect(kimeSeen(6000, 0, 5000)).toEqual({ due: false, seenAtMs: 0 });
    expect(kimeSeen(6000, 0, 6010)).toEqual({ due: true, seenAtMs: 6000 });
    expect(kimeSeen(6000, 6000, 6020)).toEqual({ due: false, seenAtMs: 6000 });
    expect(kimeSeen(6000, 0, 6000 + KIME_STALE_MS + 1)).toEqual({ due: false, seenAtMs: 6000 });
    expect(kimeSeen(Number.NaN, 0, 6000).due).toBe(false);
  });

  test('takeKime writes the pattern’s mark only when it moves, and gives the landing’s time when due', () => {
    const seen = { value: 0 };
    expect(takeKime(6000, seen, 5000)).toBe(0);
    expect(seen.value).toBe(0);
    expect(takeKime(6000, seen, 6016)).toBe(6000);
    expect(seen.value).toBe(6000);
    expect(takeKime(6000, seen, 6032)).toBe(0);
    // Without a link nothing is due.
    expect(takeKime(undefined, seen, 7000)).toBe(0);
    expect(takeKime(8000, seen, undefined)).toBe(0);
  });

  test('ripple: a kime landing bears one ring as a kick would; not in silence, not on top of a kick', () => {
    const empty = Array.from({ length: 16 }, (_, i) => (i % 4 === 0 ? -1 : 0));
    const base = { onsetAtMs: 0, low: 0, silence: 0, gain: VIZ_GAIN };
    const kime = rippleFrame(0, empty, 0, 0, { ...base, kimeAtMs: 6000 }, 16);
    expect(kime.kick).toBe(true);
    expect(kime.lastKickAtMs).toBe(6000);
    expect(rippleFrame(0, empty, 0, 0, { ...base, kimeAtMs: 6000, silence: 1 }, 16).kick).toBe(false);
    // A kick 100 ms before has answered already.
    expect(rippleFrame(0, empty, 5900, 5900, { ...base, kimeAtMs: 6000 }, 16).kick).toBe(false);
    // And a kick just after the kime ring waits for the refractory time.
    const after = rippleFrame(kime.clock, empty, 0, kime.lastKickAtMs, { ...base, onsetAtMs: 6050, low: LOUD }, 16);
    expect(after.kick).toBe(false);
    // No landing: as before.
    expect(rippleFrame(0, empty, 0, 0, base, 16).kick).toBe(false);
  });

  test('landscape: a kime landing is one push; a surge widens a kick’s push', () => {
    const s = { speed: 1, boost: 0, travel: 0, onsetSeenAtMs: 0, lastKickAtMs: 0, started: true };
    const input = { energy: LOUD, low: 0, onsetAtMs: 0, silence: 0, gain: VIZ_GAIN };
    const kime = landscapeFrame(s, { ...input, kimeAtMs: 6000 }, 16);
    expect(kime.boost).toBe(LANDSCAPE_KICK_BOOST);
    expect(kime.lastKickAtMs).toBe(6000);
    const surging = landscapeFrame(s, { ...input, low: LOUD, onsetAtMs: 6000, reach: REACH_MAX }, 16);
    expect(surging.boost).toBeCloseTo(LANDSCAPE_KICK_BOOST * REACH_MAX, 12);
    expect(landscapeFrame(s, { ...input, kimeAtMs: 6000, silence: 1 }, 16).boost).toBe(0);
    // A pushed state over the widest push is clamped to it.
    expect(landscapeFrame({ ...s, boost: 9 }, input, 0).boost).toBeLessThanOrEqual(LANDSCAPE_KICK_BOOST * REACH_MAX);
  });
});

describe('the song’s end and the hand-over', () => {
  const lines = (texts: string[]) => texts.map((text, i) => ({ text, startMs: i * 4000 }));

  test('the end: when the line after the last sung one begins, or 8 s into a last line with nothing after it', () => {
    const withTail = lines(['夜の底で', '走れ！', '']);
    expect(songEndingFromMs(withTail, 0, 1000)).toBeNull();
    // The last sung line: the end is when the blank line after it begins (4 s later).
    expect(songEndingFromMs(withTail, 1, 1000)).toBe(5000);
    expect(songEndingFromMs(withTail, 2, 5000)).toBe(5000);
    const bare = lines(['夜の底で', '走れ！']);
    expect(songEndingFromMs(bare, 1, 1000)).toBe(1000 + LAST_LINE_HOLD_MS);
    expect(songEndingFromMs(lines(['', ' ']), 1, 1000)).toBeNull();
    expect(songEndingFromMs(withTail, 1, Number.NaN)).toBeNull();
  });

  test('the song’s pattern waits on the synced stage for the line to change, at most HANDOVER_WAIT_MAX_MS', () => {
    const pending = { lineKey: 'line:3', sinceMs: 1000 };
    expect(handoverDue('synced', 'line:3', pending, 1500)).toBe(false);
    expect(handoverDue('synced', 'line:4', pending, 1500)).toBe(true);
    expect(handoverDue('synced', 'line:3', pending, 1000 + HANDOVER_WAIT_MAX_MS)).toBe(true);
    expect(handoverDue('synced', null, pending, 1500)).toBe(true);
    expect(handoverDue('synced', 'line:3', { lineKey: null, sinceMs: 1000 }, 1500)).toBe(true);
    for (const stage of ['nameplate', 'interlude', 'clock', 'sheet']) {
      expect(handoverDue(stage, 'line:3', pending, 1500)).toBe(true);
    }
  });
});
