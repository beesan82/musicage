import { Group, Text } from '@shopify/react-native-skia';
import type { SkFont, Transforms3d } from '@shopify/react-native-skia';
import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { makeMutable, useDerivedValue, useFrameCallback, useSharedValue } from 'react-native-reanimated';
import type { SharedValue } from 'react-native-reanimated';

import { swayAt, swayGlyph, swayPieces } from './glyphSway';
import type { SwayPiece } from './glyphSway';
import type { PlainRun } from './plainSheet';
import { PLAIN_BODY_FADE_MS, PLAIN_EXIT_MS, plainBodyOpacity } from './plainSheet';
import type { TypeSway } from './useTypeSway';

/** Slack on the timer that stops the opacity following the clock after the fade in, ms. */
const REST_SLACK_MS = 50;

export interface PlainBodyProps {
  /** Every run of the text: the whole sheet's body, drawn at once. */
  runs: readonly PlainRun[];
  /** Set in columns: one run per glyph. Otherwise one run per row. */
  vertical: boolean;
  /** How the body sways with the music; null: it stands still. */
  sway: TypeSway | null;
  font: SkFont;
  /** The palette's ink as it is: never the surge-driven ink. */
  color: string;
  /** The stage clock. */
  time: SharedValue<number>;
  timing:
    /** On stage: fades in once from `startMs` (plainBodyOpacity), then stays. */
    | { kind: 'shown'; startMs: number }
    /** Leaving: fades from `fromOpacity` to 0 over PLAIN_EXIT_MS from `startMs`. */
    | { kind: 'leaving'; startMs: number; fromOpacity: number };
  reducedMotion: boolean;
  testID: string;
}

/**
 * The lyric sheet's body (plainSheet.ts), the whole text at once: plain Skia
 * text in the flat ink, one Text per run. Its opacity is derived on the UI
 * thread from the stage clock alone: one fade in, and one fade out when the
 * sheet leaves. The music reaches it in one way only (2027-01-02): its pieces
 * shift a pixel or two with the sway (glyphSway.ts `sheet`). What is printed,
 * its size, its colour and its place on the sheet never change, and no song
 * position reaches it. Under reduced motion it is simply shown.
 */
export const PlainBody = memo(function PlainBody({
  runs,
  vertical,
  font,
  color,
  time,
  timing,
  sway,
  reducedMotion,
  testID,
}: PlainBodyProps) {
  // Once the shown body has faded in it stays at 1 for good (plainBodyOpacity),
  // so the opacity stops following the clock: a derived value re-runs whenever
  // a shared value its worklet captures changes, so after the fade it captures
  // none. One timer, re-armed if the clock has not got there yet. The leaving
  // body is removed after its fade (LyricStage), so it follows the clock to the end.
  const shownStartMs = timing.kind === 'shown' && !reducedMotion ? timing.startMs : null;
  const [restingFromMs, setRestingFromMs] = useState<number | null>(null);
  const rests = shownStartMs !== null && restingFromMs === shownStartMs;
  useEffect(() => {
    if (shownStartMs === null || rests) return undefined;
    let id: ReturnType<typeof setTimeout> | undefined;
    const check = () => {
      const remaining = shownStartMs + PLAIN_BODY_FADE_MS - time.value;
      if (remaining <= 0) {
        setRestingFromMs(shownStartMs);
        return;
      }
      id = setTimeout(check, (Number.isFinite(remaining) ? remaining : 0) + REST_SLACK_MS);
    };
    check();
    return () => {
      if (id !== undefined) clearTimeout(id);
    };
  }, [shownStartMs, rests, time]);
  const clock = rests ? null : time;
  const opacity = useDerivedValue(() => {
    if (clock === null) return 1;
    if (timing.kind === 'leaving') {
      if (reducedMotion) return 0;
      const p = (clock.value - timing.startMs) / PLAIN_EXIT_MS;
      return timing.fromOpacity * (p <= 0 ? 1 : p >= 1 ? 0 : 1 - p);
    }
    if (reducedMotion) return 1;
    return plainBodyOpacity(clock.value - timing.startMs);
  }, [timing, reducedMotion, rests]);
  const sizePx = font.getSize();
  const pieces = useMemo(() => swayPieces(runs, sizePx, vertical), [runs, sizePx, vertical]);
  // Kept across renders: when the opacity comes to rest React does not go
  // through every run and piece again.
  const drawRuns = useCallback(
    (from: number, to: number) =>
      runs.slice(from, to).map((run, k) => (
        <Text
          key={from + k}
          x={run.x}
          y={run.y}
          text={run.text}
          font={font}
          color={color}
          {...(run.rotateDeg === 90 ? { transform: [{ rotate: Math.PI / 2 }], origin: { x: run.x, y: run.y } } : {})}
          {...({ testID: `${testID}-run-${from + k}` } as object)}
        />
      )),
    [color, font, runs, testID],
  );
  const drawn = useMemo(
    () =>
      sway === null ? (
        drawRuns(0, runs.length)
      ) : (
        <SwayingRuns pieces={pieces} sway={sway} sizePx={sizePx} drawRuns={drawRuns} testID={testID} />
      ),
    [drawRuns, pieces, runs, sizePx, sway, testID],
  );
  return (
    <Group opacity={opacity} {...({ testID } as object)}>
      {drawn}
    </Group>
  );
});

interface SwayingRunsProps {
  pieces: readonly SwayPiece[];
  sway: TypeSway;
  sizePx: number;
  drawRuns: (from: number, to: number) => ReactNode;
  testID: string;
}

/**
 * The body in its pieces, each in a Group shifted by the sway. One frame
 * callback moves them all: a derived value per piece would be a mapper per
 * piece, each woken and run on its own on every frame with sound. While the
 * field stands still (silence, the last wave run out) nothing is written, so
 * nothing is drawn again for the sway either.
 */
function SwayingRuns({ pieces, sway, sizePx, drawRuns, testID }: SwayingRunsProps) {
  const { clock, level, waves } = sway.field;
  const moved = useMemo(
    () =>
      pieces.map((piece) => {
        const { distance, dx, dy } = swayGlyph(sway.kind, sway.intensity, sizePx, piece.x, piece.y, sway.centre);
        // From where the field is now: a leaving body goes on from its place.
        const v = swayAt(distance, clock.value, level.value, waves.value);
        return {
          distance,
          dx,
          dy,
          transform: makeMutable<Transforms3d>([{ translateX: dx * v }, { translateY: dy * v }]),
        };
      }),
    [clock, level, pieces, sizePx, sway, waves],
  );
  const seenClock = useSharedValue(Number.NaN);
  const seenLevel = useSharedValue(Number.NaN);
  const onFrame = useCallback(() => {
    'worklet';
    const now = clock.value;
    const loud = level.value;
    // The waves need no check of their own: one is only born on a frame that moves the clock.
    if (now === seenClock.value && loud === seenLevel.value) return;
    seenClock.value = now;
    seenLevel.value = loud;
    const table = waves.value;
    for (let i = 0; i < moved.length; i += 1) {
      const { distance, dx, dy, transform } = moved[i]!;
      const v = swayAt(distance, now, loud, table);
      transform.value = [{ translateX: dx * v }, { translateY: dy * v }];
    }
  }, [clock, level, moved, seenClock, seenLevel, waves]);
  useFrameCallback(onFrame);
  return (
    <>
      {pieces.map((piece, i) => (
        <Group key={i} transform={moved[i]!.transform} {...({ testID: `${testID}-sway-${i}` } as object)}>
          {drawRuns(piece.from, piece.to)}
        </Group>
      ))}
    </>
  );
}
