import { Canvas, Group, Paint, Rect, Shadow, Text } from '@shopify/react-native-skia';
import type { SkFont } from '@shopify/react-native-skia';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import { StyleSheet, View } from 'react-native';
import type { LayoutChangeEvent } from 'react-native';
import { useDerivedValue, useFrameCallback, useSharedValue } from 'react-native-reanimated';
import { useSafeAreaFrame, useSafeAreaInsets } from 'react-native-safe-area-context';

import type { BeatState } from '../beat/types';
import { backAnswerLines } from '../direction/kime';
import { lightHexFor, rgbaOf } from '../direction/palettes';
import { surgeHighHex } from '../direction/surge';
import { DEFAULT_PALETTE } from '../direction/types';
import type { LineDirection, SongDirection } from '../direction/types';
import { RECOGNITION_COPY, unsyncedNote } from '../recognition/recognitionCopy';
import type { LyricLine, UnsyncedKind } from '../recognition/types';
import { canSway, swayLines } from '../direction/swayLines';
import type { LineSway } from '../direction/swayLines';
import { DEFAULT_INTENSITY } from '../settings/intensity';
import type { Intensity } from '../settings/intensity';
import type { ScheduledLine } from '../sync/lineScheduler';
import { IDLE_FOCUS } from '../textures/surfaceModel';
import type { Uv } from '../textures/surfaceModel';
import { TextureBackground } from '../textures/TextureBackground';
import type { CutoutHole } from '../visualizer/cutout';
import { songEndingFromMs } from '../visualizer/link';
import { interludeShowsClock, planStageVisualizer } from '../visualizer/patterns';
import type { VisualizerKey, VisualizerStage } from '../visualizer/patterns';
import { isDrawable } from '../visualizer/registry';
import { fnv1a } from '../direction/hash';
import { StageVisualizer } from '../visualizer/StageVisualizer';
import { advanceMeasure } from './fontMeasure';
import { createStageFont, FONT_SOURCES, useStageTypefaces } from './fonts';
import type { FontKey, FontWeight } from './fonts';
import { fitGuard, lineDisplayMs } from './fitGuard';
import { GlowLayer } from './GlowLayer';
import { GlyphLayer } from './GlyphLayer';
import type { GlyphBody } from './GlyphLayer';
import type { SwayKind } from './glyphSway';
import { captionText, CLOCK_TEXT_FACE, CLOCK_TIME_FACE, composeClock, idleFaces } from './idleComposition';
import type { IdleComposition, IdleTrack } from './idleComposition';
import { layoutLine, printArea, SIZE_RATIO } from './layout';
import { microTypeset } from './microType';
import type { GlyphMeasure, LineLayout, PlacedGlyph, PrintArea, Viewport } from './layout';
import { dropHeadMs, ENTRANCE_DURATION_MS, entranceDurationMs, exitDurationMs, TEMPO_FEEL_FACTOR } from './motion';
import { composeNameplate } from './nameplate';
import type { Nameplate } from './nameplate';
import { METER_MAX_HEIGHT } from './bandMeter';
import {
  BeatBreathCamera,
  ColophonMark,
  CondenseRule,
  ExitDots,
  FurinSwing,
  FurinThreadMark,
  ScrollReveal,
  UnderGrow,
  UnderLift,
  ProofDeleteMarks,
  SeigaihaMark,
} from './LineParts';
import {
  boutenDots,
  colophonLayout,
  colophonRows,
  furinAngleDeg,
  underGrowScale,
  underLiftFrame,
  glyphCell,
  furinArea,
  furinPivot,
  furinThread,
  proofSlashes,
  SEIGAIHA_ACCENT_OPACITY,
  SEIGAIHA_INK_OPACITY,
  seigaihaLayout,
  withLineParts,
} from './lineParts';
import { BoutenMark, lineArea, Ornament } from './Ornaments';
import { PlainBody } from './PlainBody';
import type { PlainBodyProps } from './PlainBody';
import {
  composePlainSheet,
  PLAIN_BODY_DELAY_MS,
  PLAIN_EXIT_MS,
  plainBodyOpacity,
} from './plainSheet';
import type { PlainRun, PlainSheet } from './plainSheet';
import { kimeSway, lineKime, stageForceOf } from './stageForce';
import type { LineStaging, StageMoment } from './stageForce';
import { accentBody, contextInk, inkBody, surgeAccent, surgeInk } from './surgeColors';
import type { BeatSharedValues } from './useBeatSharedValues';
import { useSwayField, useSwayFrames } from './useTypeSway';
import type { TypeSway } from './useTypeSway';

export type StageSource =
  | {
      kind: 'synced';
      lines: readonly LyricLine[];
      direction: SongDirection;
      scheduled: ScheduledLine;
      track: IdleTrack;
      /**
       * When the recognition drop fired (the source became synced for a new
       * song), on the `performance.now()` clock; null when it did not (a
       * re-anchor of the same trackId). The stage plays the drop once per
       * fire time: the idle glyphs scatter on the next beat head, the
       * background dips, and the first line drops in (design spec §7).
       */
      dropAtMs?: number | null;
      /**
       * The song's visualizer pattern (design spec §9.1), once chosen; null
       * or absent until then (the stage shows `bars`).
       */
      pattern?: VisualizerKey | null;
      /**
       * The scheduled line is empty but the song goes on: an interlude, a
       * blank line, the intro before the first line (design spec §9.4
       * decision 5). Not when the room has been quiet for 4 s or the song is
       * past its outro: those give the stage back to the clock. Absent counts
       * as false (an empty line then shows the clock with `bars`, as before
       * build 15b).
       */
      interlude?: boolean;
      /**
       * What a Muse score asks of each line besides its direction (design spec
       * §12, build 42): where the strong motion goes and how the scene closes.
       * Absent without a score: the rules alone.
       */
      staging?: readonly LineStaging[];
    }
  | {
      /**
       * A recognized song the stage cannot follow (no synced lyrics: plain
       * text only, an instrumental record, or none). The stage prints its
       * nameplate (nameplate.ts): the title large as the line on stage with
       * the `pulse` hold, the artist small, the band meter answering the
       * music, and a short honest note on the caption row.
       */
      kind: 'unsynced';
      track: NonNullable<IdleTrack>;
      direction: SongDirection;
      reason: UnsyncedKind;
      /** As for `synced`: the recognition drop fires for a new song with or without lyrics. */
      dropAtMs?: number | null;
      /** As for `synced`: the nameplate shows the song's pattern. */
      pattern?: VisualizerKey | null;
    }
  | {
      /**
       * A recognized song whose lyrics are plain text without times (design
       * spec §7, 2026-11-10, 2026-11-11). The stage prints them as a lyric
       * sheet (plainSheet.ts) that never follows the song: a small heading,
       * the whole body at once on one sheet, the band meter, an honest note. Only text with something printable comes as this kind.
       */
      kind: 'plain';
      track: NonNullable<IdleTrack>;
      direction: SongDirection;
      text: string;
      /** A song taken from a guess: the note says its place is not known, not that the lyrics have no times. */
      unplaced?: true;
      /** As for `synced`; on the sheet only its heading's title takes the drop. */
      dropAtMs?: number | null;
      /** As for `synced`, though the sheet keeps `bars-bold` at its foot and lays a back pattern under it (design spec §9.1). */
      pattern?: VisualizerKey | null;
    }
  | { kind: 'idle'; direction: SongDirection | null; track: IdleTrack };

export interface LyricStageProps {
  source: StageSource;
  beat: BeatState;
  /** Shared values written by the ear on every frame; worklets read these. */
  beatValues: BeatSharedValues;
  /** `performance.now()` at render; the clock `scheduled.startedAtMs` is on. */
  nowMonotonicMs: number;
  reducedMotion?: boolean;
  /** The setting "演出の強さ" for the back pattern; the lines' own is in `source.direction`. */
  intensity?: Intensity;
  /** The owner's choice of the back pattern (null: the draw); a change of it shows at once. */
  fixedPattern?: VisualizerKey | null;
  /** Told the pattern really on stage, for the mark in the background strip. */
  onPatternShown?: (key: VisualizerKey | null) => void;
  /**
   * Decisions' judgement of the moment (design spec §11, build 42); null or
   * absent leaves the stage as it is. A new object is a new judgement: its
   * `kime` counts for one line, the next to come on.
   */
  moment?: StageMoment | null;
}

type StageFonts = (key: FontKey, weight: FontWeight, sizePx: number) => SkFont;

/**
 * Stage clock on a frame: the last JS anchor plus the frame time since the first frame
 * that saw it. Never moves backwards, and never runs past the real clock however long
 * frames were paused, because it is measured from an anchor rather than summed from deltas.
 */
export function anchoredTime(
  anchorNowMs: number,
  anchorFrameMs: number,
  frameMs: number,
  previousTimeMs: number,
): number {
  'worklet';
  return Math.max(previousTimeMs, anchorNowMs + (frameMs - anchorFrameMs));
}

/** Context lines sit in the lamp's half-shadow (visual overhaul spec §3c.3). */
const CONTEXT_OPACITY = 0.5;
/** Distance between the line on stage and a context line. */
const CONTEXT_GAP = 28;
/** The context line's accent rule: 10×2px, this far from its text. */
const CONTEXT_RULE_WIDTH = 10;
const CONTEXT_RULE_HEIGHT = 2;
const CONTEXT_RULE_GAP = 6;
/**
 * Beside a vertical line, a context line wraps to the room on its side, which
 * must hold at least this many xs glyphs a row; with less (two xl columns
 * reach the margins) it goes above (prev) or below (next) the column block,
 * clamped into the print area even if that overlaps the block.
 */
const CONTEXT_MIN_GLYPHS = 2;
const CONTEXT_ROW_GAP = 1.3;
/**
 * The line on stage's grounding shadow (spec §3c.2): one blurred shadow for the
 * whole line, in the background's colour, so it shows only where the lamp has
 * lit the surface.
 */
const LINE_SHADOW_DY = 2;
const LINE_SHADOW_BLUR = 3;
const LINE_SHADOW_ALPHA = 0.6;
const CAPTION_OPACITY = 0.6;
/** The idle caption's accent rule (spec §3e): 12×2px, this far above its text. */
const CAPTION_RULE_WIDTH = 12;
const CAPTION_RULE_HEIGHT = 2;
const CAPTION_RULE_GAP = 6;
/**
 * The colophon and the seigaiha (design spec §9.2) in a bottom corner stand
 * this far above the foot of the print area: clear of the band a foot
 * visualizer plays in, whatever the song's pattern turns out to be.
 */
const CORNER_FOOT_ROOM = METER_MAX_HEIGHT + 8;
const FONT_KEYS = Object.keys(FONT_SOURCES) as FontKey[];
/** testID prefix of each stage's visualizer elements (the clock's and the plates' as before build 15). */
const VIZ_TEST_ID_PREFIX: Readonly<Record<VisualizerStage, string>> = {
  clock: 'idle-band-rule',
  nameplate: 'band-rule',
  sheet: 'band-rule',
  synced: 'line-band-rule',
  interlude: 'line-band-rule',
};
const CONTEXT_DIRECTION: LineDirection = {
  font: 'gothic',
  weight: 'regular',
  size: 'xs',
  orientation: 'horizontal',
  entrance: 'fade',
  hold: 'still',
  emphasis: [],
  accent: false,
  ornament: 'none',
};
// Used only if a direction has fewer entries than the song has lines.
const FALLBACK_DIRECTION: LineDirection = { ...CONTEXT_DIRECTION, size: 'm', orientation: 'vertical' };

/** Fonts per (face, weight, size), rebuilt only when a typeface itself changes. */
function useStageFonts(): StageFonts | null {
  const typefaces = useStageTypefaces();
  const faces = FONT_KEYS.flatMap((key) => [typefaces?.[key]?.regular, typefaces?.[key]?.bold]);
  // Keyed on the typefaces themselves: useStageTypefaces returns a fresh wrapper every render.
  return useMemo(() => {
    if (typefaces === null) return null;
    const cache = new Map<string, SkFont>();
    return (key, weight, sizePx) => {
      const variant = weight === 'bold' ? 'bold' : 'regular';
      const id = `${key}:${variant}:${sizePx}`;
      let font = cache.get(id);
      if (font === undefined) {
        const face = (typefaces[key] ?? typefaces.gothic)?.[variant];
        if (face === undefined) throw new Error(`Typeface ${key} is not loaded`);
        font = createStageFont(face, sizePx);
        cache.set(id, font);
      }
      return font;
    };
  }, faces);
}

/** Measures by advance width (fontMeasure.ts), never by the ink's bounding box. */
function measureWith(fonts: StageFonts, key: FontKey, weight: FontWeight): GlyphMeasure {
  return advanceMeasure((sizePx) => fonts(key, weight, sizePx));
}

interface ContextRow {
  glyphs: { char: string; index: number; offset: number; sizePx: number }[];
  /** Advance so far, spaces included. */
  cursor: number;
  /** Up to the end of the row's last glyph. */
  width: number;
}

interface ContextLine {
  glyphs: PlacedGlyph[];
  /** The accent rule: after the last glyph (prev) or before the first (next). */
  rule: { x: number; y: number; width: number; height: number };
}

/**
 * Lays a neighbour line out in gothic xs, horizontal, next to the line on
 * stage (visual overhaul spec §3c.3), as a block of its text plus its rule:
 * - Horizontal line: prev ends at the line's right edge, CONTEXT_GAP above
 *   it (right-aligned); next starts at the line's left edge, CONTEXT_GAP
 *   below it (left-aligned).
 * - Vertical line: prev to the right of the column block, level with its top;
 *   next to the left of it, level with its foot. Each wraps to the room on its
 *   side; with room for fewer than CONTEXT_MIN_GLYPHS it is placed as for a
 *   horizontal line instead.
 * The block is then clamped into `area` (the line's area: the print area,
 * never under the wordmark, the controls or the caption row, nor in the side
 * margins, less the room of the line's ornament); at the bottom the clamp
 * wins over the top, so the block never slides under the controls.
 */
function contextLine(
  line: LyricLine | undefined,
  side: 'prev' | 'next',
  main: LineLayout,
  vertical: boolean,
  viewport: Viewport,
  area: PrintArea,
  fonts: StageFonts,
): ContextLine | null {
  const text = line?.text.trim() ?? '';
  if (text === '') return null;
  const chars = [...text];
  const sizePx = viewport.width * SIZE_RATIO.xs;
  const measure = measureWith(fonts, 'gothic', 'regular');
  // Micro typesetting (design spec §9.3 rule 6) as on the line itself; a
  // context line has no emphasis. The row's height is taken at the largest
  // size it sets a glyph at, so an enlarged glyph stays inside the block.
  const micro = microTypeset(chars, () => false);
  const largest = Math.max(...micro.map((m) => m.scale));
  const { ascent, descent } = measure(chars[0]!, sizePx * largest);
  const b = main.bounds;
  const ruleSpan = CONTEXT_RULE_WIDTH + CONTEXT_RULE_GAP;

  // Where the block goes: one horizontal edge and one vertical edge it hangs from.
  const besideRoom = side === 'prev' ? area.right - (b.x + b.width + CONTEXT_GAP) : b.x - CONTEXT_GAP - area.left;
  const beside = vertical && besideRoom >= CONTEXT_MIN_GLYPHS * sizePx + ruleSpan;
  const maxWidth = (beside ? besideRoom : area.right - area.left) - ruleSpan;

  // Greedy rows within maxWidth; spaces keep their advance but never start a row.
  // A row's cursor runs over its spaces; its width ends at its last glyph, so
  // a space before a wrap does not push a right-aligned row off its edge.
  const rows: ContextRow[] = [{ glyphs: [], cursor: 0, width: 0 }];
  chars.forEach((char, index) => {
    const { scale, track, leadEm } = micro[index]!;
    const glyphPx = sizePx * scale;
    const { advance } = measure(char, glyphPx);
    const lead = leadEm * sizePx;
    let row = rows[rows.length - 1]!;
    if (row.cursor > 0 && row.cursor + lead + advance > maxWidth) {
      row = { glyphs: [], cursor: 0, width: 0 };
      rows.push(row);
    }
    if (char.trim() === '') {
      if (row.cursor > 0) row.cursor += advance;
      return;
    }
    const offset = row.cursor > 0 ? row.cursor + lead : 0;
    row.glyphs.push({ char, index, offset, sizePx: glyphPx });
    row.cursor = offset + advance * track;
    // The row ends at its last glyph's full advance, not its tightened one.
    row.width = offset + advance;
  });
  const pitch = sizePx * CONTEXT_ROW_GAP;
  const blockWidth = Math.max(...rows.map((row) => row.width)) + ruleSpan;
  const blockHeight = -ascent + descent + (rows.length - 1) * pitch;

  let left: number;
  let top: number;
  if (beside) {
    left = side === 'prev' ? b.x + b.width + CONTEXT_GAP : b.x - CONTEXT_GAP - blockWidth;
    top = side === 'prev' ? b.y : b.y + b.height - blockHeight;
  } else {
    left = side === 'prev' ? b.x + b.width - blockWidth : b.x;
    top = side === 'prev' ? b.y - CONTEXT_GAP - blockHeight : b.y + b.height + CONTEXT_GAP;
  }
  left = Math.max(area.left, Math.min(left, area.right - blockWidth));
  top = Math.min(Math.max(top, area.top), area.bottom - blockHeight);

  // prev: rows right-aligned, the rule after the last row's end. next: rows
  // left-aligned after the rule's room, the rule before the first row.
  const glyphs: PlacedGlyph[] = [];
  rows.forEach((row, line) => {
    const rowLeft = side === 'prev' ? left + blockWidth - ruleSpan - row.width : left + ruleSpan;
    const baseline = top - ascent + line * pitch;
    for (const { char, index, offset, sizePx: glyphPx } of row.glyphs) {
      glyphs.push({ char, index, x: rowLeft + offset, y: baseline, rotateDeg: 0, sizePx: glyphPx, emphasized: false });
    }
  });
  const ruleLine = side === 'prev' ? rows.length - 1 : 0;
  const ruleBaseline = top - ascent + ruleLine * pitch;
  return {
    glyphs,
    rule: {
      x: side === 'prev' ? left + blockWidth - CONTEXT_RULE_WIDTH : left,
      y: ruleBaseline + (ascent + descent) / 2 - CONTEXT_RULE_HEIGHT / 2,
      width: CONTEXT_RULE_WIDTH,
      height: CONTEXT_RULE_HEIGHT,
    },
  };
}

/** The idle clock's glyphs split by face role, one GlyphLayer each: the time, then the seconds and the date. */
function splitByFace(glyphs: readonly PlacedGlyph[]): { primary: PlacedGlyph[]; secondary: PlacedGlyph[] } {
  return {
    primary: glyphs.filter((g) => g.face === 'primary'),
    secondary: glyphs.filter((g) => g.face !== 'primary'),
  };
}

/** The idle caption laid out glyph by glyph, so it can trace in after the drop. */
function captionGlyphs(caption: NonNullable<IdleComposition['caption']>, measure: GlyphMeasure): PlacedGlyph[] {
  const glyphs: PlacedGlyph[] = [];
  let x = caption.x;
  [...caption.text].forEach((char, index) => {
    const { advance } = measure(char, caption.sizePx);
    if (char.trim() !== '') {
      glyphs.push({ char, index, x, y: caption.y, rotateDeg: 0, sizePx: caption.sizePx, emphasized: false });
    }
    x += advance;
  });
  return glyphs;
}

function centreOf(b: { x: number; y: number; width: number; height: number }): { x: number; y: number } {
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}

interface LineScene {
  /** Identifies the line on stage across renders: `line:<index>` for a lyric line, `title:<song>` for a nameplate. */
  key: string;
  /** The lyric line's index, or TITLE_INDEX for a nameplate's title (seeds and keys only). */
  index: number;
  direction: LineDirection;
  layout: LineLayout;
  prev: ContextLine | null;
  next: ContextLine | null;
}

/** The scene index of a nameplate's title (never a lyric line's index). */
const TITLE_INDEX = -3;
/** Marks a drop whose line has been and gone: no later line takes the drop entrance. */
const DROP_LINE_DONE = 'drop:done';
/** Slack after an exit's computed end before its layer is removed. */
const EXIT_SLACK_MS = 80;
/** The idle clock ticks this long after each second boundary, so a timer firing early still lands in the new second. */
const CLOCK_TICK_SLACK_MS = 15;

/** The lyric sheet's body on stage, as it was last drawn (what a leaving body fades from). */
interface ShownBody {
  key: string;
  runs: readonly PlainRun[];
  startMs: number;
  font: FontKey;
  sizePx: number;
  vertical: boolean;
  /** The block's centre, where its sway starts. */
  centre: { x: number; y: number };
}

/**
 * One recognition drop (design spec §7), keyed by its fire time. The stage
 * computes it once per fire: the beat head it lands on, the idle glyphs on
 * stage at the fire (they scatter on the head), when a fresh idle may rise
 * after that scatter, and which line (the first one shown after the fire)
 * drops in.
 */
interface Drop {
  fireAtMs: number;
  headMs: number;
  idleRiseAtMs: number;
  idleGlyphs: PlacedGlyph[] | null;
  /** The scene key of the line that drops in; null until one is shown, DROP_LINE_DONE after it. */
  lineKey: string | null;
}

/** The parts of a drop that are on stage for a bounded time (state, so they are removed by timers). */
interface DropPlay {
  fireAtMs: number;
  /** The idle glyphs scattering on the head; null once they are gone. */
  idleExit: PlacedGlyph[] | null;
  /** The caption traces in from the head while this is true, then stands still as plain text. */
  captionTracing: boolean;
}

/**
 * Full-screen lyric stage: the texture background, then the line's ornament and
 * glyphs (or the idle composition) on a second Canvas stacked above it.
 *
 * Layout runs on the JS thread only when the source, viewport or typefaces
 * change (the idle clock also once a second); all motion is derived on the UI
 * thread from the `time` shared value and the beat shared values.
 */
export function LyricStage({
  source,
  beat,
  beatValues,
  nowMonotonicMs,
  reducedMotion = false,
  intensity,
  fixedPattern,
  onPatternShown,
  moment = null,
}: LyricStageProps) {
  const fonts = useStageFonts();
  const insets = useSafeAreaInsets();
  const frame = useSafeAreaFrame();
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const width = size?.width ?? frame.width;
  const height = size?.height ?? frame.height;
  const viewport = useMemo<Viewport>(
    () => ({ width, height, insetTop: insets.top, insetBottom: insets.bottom }),
    [height, insets.bottom, insets.top, width],
  );

  const onLayout = useCallback((event: LayoutChangeEvent) => {
    const { width: w, height: h } = event.nativeEvent.layout;
    setSize((previous) =>
      previous?.width === w && previous.height === h ? previous : { width: w, height: h },
    );
  }, []);

  // One clock for every glyph, on the same clock as `scheduled.startedAtMs`, so
  // `time - scheduled.startedAtMs` is the line's elapsed time. JS anchors it to
  // `nowMonotonicMs`; the UI thread pins the anchor to the first frame after it and
  // advances from there (see anchoredTime). A negative anchor frame means "not yet pinned".
  const time = useSharedValue(nowMonotonicMs);
  const anchorNow = useSharedValue(nowMonotonicMs);
  const anchorFrame = useSharedValue(-1);
  const frameCallback = useFrameCallback((info) => {
    'worklet';
    if (anchorFrame.value < 0) anchorFrame.value = info.timestamp;
    time.value = anchoredTime(anchorNow.value, anchorFrame.value, info.timestamp, time.value);
  }, !reducedMotion);
  useEffect(() => frameCallback.setActive(!reducedMotion), [frameCallback, reducedMotion]);
  useEffect(() => {
    // Unpin before moving the anchor: a frame in between then pins to the old anchor
    // (off by at most a frame) instead of pairing the new anchor with an old pin.
    anchorFrame.value = -1;
    anchorNow.value = nowMonotonicMs;
    // Without frames nothing advances the clock; motion is static then anyway.
    if (reducedMotion) time.value = Math.max(time.value, nowMonotonicMs);
  }, [anchorFrame, anchorNow, nowMonotonicMs, reducedMotion, time]);

  const lines = source.kind === 'synced' ? source.lines : null;
  const scheduled = source.kind === 'synced' ? source.scheduled : null;
  const unsynced = source.kind === 'unsynced' ? source : null;
  const plain = source.kind === 'plain' ? source : null;
  const songDirection = source.direction;
  const lineIndex = scheduled?.index ?? -1;
  const lineIsEmpty = scheduled?.isEmpty ?? true;
  // The faces the nameplate is set in (spec §3e): from the song's line
  // directions, or mincho-old over gothic before a song is recognised (and for
  // a song without lines, which has no directions). The idle clock does not
  // use them; it is always CLOCK_TIME_FACE over CLOCK_TEXT_FACE.
  const faces = useMemo(() => idleFaces(songDirection), [songDirection]);

  // The print area (visual overhaul spec §3d), shared with the idle
  // composition: the caption row in its bottom band is gothic xs.
  const area = useMemo<PrintArea | null>(
    () =>
      fonts === null
        ? null
        : printArea(viewport, fonts('gothic', 'regular', viewport.width * SIZE_RATIO.xs).getMetrics().ascent),
    [fonts, viewport],
  );
  const numeralFont = fonts === null ? null : fonts('gothic', 'regular', viewport.width * SIZE_RATIO.s);

  // The nameplate of a recognized song without synced lyrics (nameplate.ts):
  // its title is the line on stage below, the rest is drawn beside it.
  const unsyncedTitle = unsynced?.track.title ?? null;
  const unsyncedArtist = unsynced?.track.artist ?? null;
  const nameplate = useMemo<Nameplate | null>(() => {
    if (fonts === null || area === null || unsyncedTitle === null || unsyncedArtist === null) return null;
    return composeNameplate(
      { title: unsyncedTitle, artist: unsyncedArtist },
      faces,
      viewport,
      area,
      (font, weight) => measureWith(fonts, font, weight),
    );
  }, [area, faces, fonts, unsyncedArtist, unsyncedTitle, viewport]);

  // The lyric sheet of a recognized song with plain lyrics only (plainSheet.ts):
  // its heading's title is the line on stage below; the body, the rest of the
  // heading, the meter and the note are drawn beside it.
  const plainTitle = plain?.track.title ?? null;
  const plainArtist = plain?.track.artist ?? null;
  const plainText = plain?.text ?? null;
  const sheet = useMemo<PlainSheet | null>(() => {
    if (fonts === null || area === null || plainTitle === null || plainArtist === null || plainText === null) {
      return null;
    }
    return composePlainSheet(
      { title: plainTitle, artist: plainArtist },
      plainText,
      faces,
      viewport,
      area,
      (font, weight) => measureWith(fonts, font, weight),
    );
  }, [area, faces, fonts, plainArtist, plainText, plainTitle, viewport]);

  // Whether the synced song's pattern draws behind the type, latched for each
  // line: a pattern chosen while a line is on stage reaches the stage at the
  // next line (visualizer link.ts), so the line on stage keeps the fit it
  // was read with instead of losing an ornament halfway.
  const syncedPattern = source.kind === 'synced' ? (source.pattern ?? null) : null;
  const songUnderBack =
    syncedPattern !== null && planStageVisualizer('synced', syncedPattern, isDrawable, intensity).place === 'back';
  const underBackRef = useRef<{ lines: readonly LyricLine[] | null; index: number; back: boolean }>({
    lines: null,
    index: Number.NaN,
    back: songUnderBack,
  });
  if (underBackRef.current.index !== lineIndex || underBackRef.current.lines !== lines) {
    underBackRef.current = { lines, index: lineIndex, back: songUnderBack };
  }
  const lineUnderBack = underBackRef.current.back;

  const lineScene = useMemo<LineScene | null>(() => {
    if (fonts === null || area === null || numeralFont === null) return null;
    if (nameplate !== null) {
      return {
        key: `title:${unsyncedArtist}/${unsyncedTitle}`,
        index: TITLE_INDEX,
        direction: nameplate.title.direction,
        layout: nameplate.title.layout,
        prev: null,
        next: null,
      };
    }
    if (sheet !== null) {
      // A key of its own: the sheet and the nameplate of the same song are
      // different stages (a re-resolution between them hands over by exit
      // and rise).
      return {
        key: `plain:${plainArtist}/${plainTitle}`,
        index: TITLE_INDEX,
        direction: sheet.title.direction,
        layout: sheet.title.layout,
        prev: null,
        next: null,
      };
    }
    if (lines === null || songDirection === null || lineIsEmpty) return null;
    const text = lines[lineIndex]?.text.trim() ?? '';
    if (text === '') return null;
    // The stage's fit check (fitGuard.ts, assets design §4.3) on every read of
    // the line's direction: the beat period, the song's pattern and the
    // line's display time decide which of its parts may run here.
    const chars = [...text];
    const direction = fitGuard(songDirection.lines[lineIndex] ?? FALLBACK_DIRECTION, {
      chars,
      glyphCount: chars.filter((c) => c.trim() !== '').length,
      periodMs: beatValues.periodMs.value,
      displayMs: lineDisplayMs(lines, lineIndex),
      backPattern: lineUnderBack,
    });
    // The line and its context lines keep clear of the room its ornament takes.
    // A furin line also leaves room above it for the thread it hangs by.
    const ornamentArea = lineArea(area, direction, numeralFont.getMetrics(), viewport.width * SIZE_RATIO.xl);
    const inner = direction.hold === 'furin' ? furinArea(ornamentArea) : ornamentArea;
    // With the per-glyph geometry of the build 15c line parts, when the
    // direction uses one (lineParts.ts; otherwise the layout as it is).
    const layout = withLineParts(
      // Micro typesetting (design spec §9.3 rule 6) on the synced line only.
      layoutLine(text, direction, viewport, measureWith(fonts, direction.font, direction.weight), inner, {
        micro: true,
      }),
      direction,
      inner,
    );
    const showContext = direction.size !== 'xl';
    const vertical = direction.orientation === 'vertical';
    const context = (side: 'prev' | 'next', line: LyricLine | undefined) =>
      showContext ? contextLine(line, side, layout, vertical, viewport, inner, fonts) : null;
    return {
      key: `line:${lineIndex}`,
      index: lineIndex,
      // The director estimates wrapping from text. Here the font and actual print area are known.
      direction: direction.entrance === 'unroll' && (vertical || layout.columns !== 1)
        ? { ...direction, entrance: 'fade' }
        : direction,
      layout,
      prev: context('prev', lines[lineIndex - 1]),
      next: context('next', lines[lineIndex + 1]),
    };
  }, [
    area,
    beatValues,
    fonts,
    lineIndex,
    lineIsEmpty,
    lineUnderBack,
    lines,
    nameplate,
    numeralFont,
    plainArtist,
    plainTitle,
    sheet,
    songDirection,
    unsyncedArtist,
    unsyncedTitle,
    viewport,
  ]);

  // When the nameplate or lyric sheet on stage appeared, on the stage clock
  // (performance.now() is the clock the anchor below tracks): its title's
  // rise, or the drop that lands it, is timed from here, and so is the
  // sheet's body. A lyric line is timed by its schedule.
  const plateKey = (nameplate !== null || sheet !== null) && lineScene !== null ? lineScene.key : null;
  const plateKeyRef = useRef<string | null>(null);
  const plateStartedAtRef = useRef(nowMonotonicMs);
  if (plateKeyRef.current !== plateKey) {
    plateKeyRef.current = plateKey;
    plateStartedAtRef.current = performance.now();
  }
  const lineStartedAtMs = scheduled?.startedAtMs ?? (plateKey !== null ? plateStartedAtRef.current : 0);

  // The recognition drop (design spec §7), once per fire time. Computed in
  // render so the line shown in the very same render can take it: the head
  // it lands on (the next beat head, if the grid is trusted), the idle glyphs
  // on stage at the fire, and when a fresh idle may rise after their scatter.
  // Skipped under reduced motion, where the stage clock does not advance.
  const dropAtMs = source.kind === 'idle' ? null : (source.dropAtMs ?? null);
  const dropRef = useRef<Drop | null>(null);
  // The idle composition shown in the previous render (null while a line is on
  // stage): the glyphs a drop firing now sends scattering. With it, when idle
  // last came on after something else was on stage (−∞ for the idle the stage
  // mounted with, which counts as long risen).
  const idleShownRef = useRef<IdleComposition | null>(null);
  const idleCameOnAtRef = useRef(Number.NEGATIVE_INFINITY);
  if (dropAtMs !== null && !reducedMotion && dropRef.current?.fireAtMs !== dropAtMs) {
    const periodMs = beatValues.periodMs.value;
    const headMs = dropHeadMs(
      dropAtMs,
      beatValues.nextBeatAtMs.value,
      periodMs,
      beatValues.confidence.value,
    );
    // Only an idle that had finished rising scatters. One that came on a
    // moment ago (the render between the previous song's line or nameplate
    // and the new song's, while the new result is confirmed) has hardly been
    // seen: scattering it would hold it at full opacity until the head, a
    // clock flashing up between two songs. It is simply replaced. (An idle
    // that rose after a previous drop rose from that drop's idleRiseAtMs.)
    const idleShown = idleShownRef.current;
    const idleRiseFromMs = Math.max(idleCameOnAtRef.current, dropRef.current?.idleRiseAtMs ?? 0);
    const idleSettled = idleShown !== null && dropAtMs - idleRiseFromMs >= ENTRANCE_DURATION_MS.rise;
    const idleGlyphs = idleSettled ? idleShown.glyphs : null;
    dropRef.current = {
      fireAtMs: dropAtMs,
      headMs,
      idleRiseAtMs: headMs + exitDurationMs('scatter', idleGlyphs?.length ?? 0, periodMs),
      idleGlyphs,
      lineKey: null,
    };
  }
  const drop = dropRef.current;
  // The first line shown after the fire (a lyric line, or a nameplate's title)
  // is the one that drops in; once the stage has moved past it (to another
  // line, or to idle), no later line takes the drop, not even the same line
  // coming back (a nameplate returning after a quiet spell rises as usual).
  if (drop !== null) {
    if (lineScene !== null) {
      if (drop.lineKey === null) drop.lineKey = lineScene.key;
      else if (drop.lineKey !== lineScene.key) drop.lineKey = DROP_LINE_DONE;
    } else if (drop.lineKey !== null) {
      drop.lineKey = DROP_LINE_DONE;
    }
  }
  const isDropLine = drop !== null && lineScene !== null && drop.lineKey === lineScene.key;
  const scene = useMemo<LineScene | null>(
    () =>
      lineScene !== null && isDropLine
        ? { ...lineScene, direction: { ...lineScene.direction, entrance: 'drop' } }
        : lineScene,
    [lineScene, isDropLine],
  );

  // The sway (glyphSway.ts, 2027-01-02): one field for the whole stage, and
  // how the block on stage answers it. The nameplate's title always sways a
  // little; a synced line does when it is one of the chosen ones
  // (direction/swayLines.ts) and the parts it really wears here (after the fit
  // check) leave its glyphs free. A lyric line's choice and strength are
  // latched with the line, so the setting changed halfway waits for the next
  // one instead of making this one jump. Nothing sways under reduced motion.
  const strength = intensity ?? DEFAULT_INTENSITY;
  const swayField = useSwayField();
  const lineSways = useMemo(
    () =>
      lines === null || songDirection === null
        ? null
        : swayLines(lines.map((l) => l.text), songDirection.lines, strength, songDirection.repeatMode),
    [lines, songDirection, strength],
  );
  // Whether it has the strong motion is latched with it too (stageForce.ts):
  // the moment's "treat as kime" is spent on the first line to come on after
  // it, so the line on stage is never promoted halfway.
  const staging = source.kind === 'synced' ? (source.staging?.[lineIndex] ?? null) : null;
  const lineSwayRef = useRef<{
    lines: readonly LyricLine[] | null;
    index: number;
    sway: LineSway;
    strength: Intensity;
    kime: boolean | null;
  }>({
    lines: null,
    index: Number.NaN,
    sway: 'none',
    strength,
    kime: null,
  });
  const spentMomentRef = useRef<StageMoment | null>(null);
  if (lineSwayRef.current.index !== lineIndex || lineSwayRef.current.lines !== lines) {
    const promoted = moment !== null && moment.kime && spentMomentRef.current !== moment && !lineIsEmpty;
    if (promoted) spentMomentRef.current = moment;
    const kime = lineKime(moment, promoted, staging);
    lineSwayRef.current = {
      lines,
      index: lineIndex,
      sway: kimeSway(lineSways?.[lineIndex] ?? 'none', kime, strength !== 'subtle'),
      strength,
      kime,
    };
  }
  const chosenSway = lineSwayRef.current.sway;
  const chosenKime = lineSwayRef.current.kime;
  // How hard the stage answers now: followed at once, its parts smooth themselves.
  const sceneClose = staging?.close ?? 'keep';
  const force = useMemo(() => stageForceOf(moment, sceneClose), [moment, sceneClose]);
  const isPlate = nameplate !== null;
  const swayStrength = isPlate || sheet !== null ? strength : lineSwayRef.current.strength;
  const swayKind: SwayKind | null =
    scene === null || reducedMotion || sheet !== null
      ? null
      : isPlate
        ? 'plate'
        : chosenSway !== 'none' && canSway(scene.direction)
          ? chosenSway
          : null;
  const sceneSway = useMemo<TypeSway | null>(
    () =>
      scene === null || swayKind === null
        ? null
        : { field: swayField, kind: swayKind, intensity: swayStrength, centre: centreOf(scene.layout.bounds) },
    [scene, swayField, swayKind, swayStrength],
  );

  // The drop's bounded stage presence: the scattering idle glyphs and the
  // caption's trace are removed by timers once they have run.
  const [dropPlay, setDropPlay] = useState<DropPlay | null>(null);
  const captionCountRef = useRef(0);
  useEffect(() => {
    const current = dropRef.current;
    if (current === null || current.fireAtMs !== dropAtMs) return undefined;
    const { fireAtMs, headMs, idleGlyphs } = current;
    // The same fire coming back after the stage moved past its line (a
    // nameplate returning from a quiet spell): the drop has played. Its idle
    // glyphs are the ones on stage at the fire, long scattered; whatever of
    // its play the timers did not get to remove (they were cleared when the
    // fire went away) is removed now, not replayed.
    if (current.lineKey === DROP_LINE_DONE) {
      setDropPlay((play) => (play !== null && play.fireAtMs === fireAtMs ? null : play));
      return undefined;
    }
    setDropPlay({ fireAtMs, idleExit: idleGlyphs, captionTracing: true });
    const wait = headMs - fireAtMs;
    const periodMs = beatValues.periodMs.value;
    const exitEnd = wait + exitDurationMs('scatter', idleGlyphs?.length ?? 0, periodMs) + EXIT_SLACK_MS;
    const captionEnd = wait + entranceDurationMs('trace', captionCountRef.current, periodMs) + EXIT_SLACK_MS;
    const update = (patch: Partial<DropPlay>) =>
      setDropPlay((play) => {
        if (play === null || play.fireAtMs !== fireAtMs) return play;
        const next = { ...play, ...patch };
        return next.idleExit === null && !next.captionTracing ? null : next;
      });
    const ids = [
      setTimeout(() => update({ idleExit: null }), exitEnd),
      setTimeout(() => update({ captionTracing: false }), captionEnd),
    ];
    return () => ids.forEach((id) => clearTimeout(id));
  }, [dropAtMs, beatValues]);

  // The drop line lands on the drop's head when that is still ahead of the
  // line's start; otherwise (and for every other line) the scheduler's landing.
  const lineLandsAtMs =
    drop !== null && isDropLine && drop.headMs > lineStartedAtMs
      ? drop.headMs
      : (scheduled?.landsAtMs ?? null);
  const lineAnchorMs = lineLandsAtMs ?? lineStartedAtMs;

  const underGrow = scene !== null && scene.direction.hold === 'under-grow';
  const underGrowStartMs = useMemo(
    () => scene === null || !underGrow ? null : lineAnchorMs +
      entranceDurationMs(scene.direction.entrance, scene.layout.glyphs.length, beatValues.periodMs.value),
    [beatValues, lineAnchorMs, scene, underGrow],
  );

  // The leaving line: when the displayed scene changes, the previous scene is
  // kept for the length of its exit (derived from its entrance, capped at one
  // beat) so a line change is a handover in one tempo, not an instant swap.
  // `durationMs` is the exit's length as it was when the exit began: what the
  // marks of a named exit (the proof slashes, the rule) are timed by.
  // `furinDeg` is the angle a furin line hung at when its exit began: it
  // leaves at that angle instead of snapping upright.
  const [exiting, setExiting] = useState<{
    scene: LineScene;
    startedAtMs: number;
    durationMs: number;
    furinDeg: number;
    notanAtExitMs: number;
    ruleAtExit?: number;
    /** It goes on swaying as it leaves, instead of snapping to its place. */
    sway: TypeSway | null;
  } | null>(null);
  const lastSceneRef = useRef<{
    scene: LineScene;
    anchorMs: number;
    underGrowStartMs: number | null;
    sway: TypeSway | null;
  } | null>(null);
  // When the furin hold of the scene in `lastSceneRef` began (written by an
  // effect further down, after this one has read it for the leaving line).
  const lastFurinRef = useRef<{ key: string; startMs: number } | null>(null);
  useEffect(() => {
    const last = lastSceneRef.current;
    lastSceneRef.current = scene === null ? null : { scene, anchorMs: lineAnchorMs, underGrowStartMs, sway: sceneSway };
    if (last === null) return;
    const prev = last.scene;
    if (scene?.key === prev.key) return;
    const duration = exitDurationMs(
      prev.direction.entrance,
      prev.layout.glyphs.length,
      beatValues.periodMs.value,
      prev.direction.exit,
    );
    if (duration <= 0 || reducedMotion) {
      setExiting(null);
      return;
    }
    // The exit starts when the next line did. Without a schedule (a nameplate
    // or a line leaving because its song was lost, replaced by another song,
    // or quiet) there is no next line, so it starts now: the stage clock's
    // anchor (nowMonotonicMs) is the last line change, possibly long ago, and
    // an exit timed from it would be over before it was drawn.
    const startedAtMs = scheduled?.startedAtMs ?? performance.now();
    const furin = lastFurinRef.current;
    const furinDeg = furin !== null && furin.key === prev.key ? furinAngleDeg(startedAtMs - furin.startMs) : 0;
    const elapsed = startedAtMs - last.anchorMs;
    const ruleAtExit = last.underGrowStartMs === null || prev.direction.exit !== 'under-sink' ? undefined
      : prev.direction.entrance === 'under-lift'
        ? underLiftFrame(prev.layout.bounds, 'y', elapsed, true).ruleScale
        : startedAtMs >= last.underGrowStartMs
          ? underGrowScale(startedAtMs - last.underGrowStartMs)
          : undefined;
    setExiting({
      scene: prev,
      startedAtMs,
      durationMs: duration,
      furinDeg,
      notanAtExitMs: elapsed,
      ruleAtExit,
      sway: last.sway,
    });
  }, [scene, sceneSway, lineAnchorMs, underGrowStartMs, beatValues, scheduled, reducedMotion]);
  useEffect(() => {
    if (exiting === null) return undefined;
    const id = setTimeout(
      () => setExiting((current) => (current === exiting ? null : current)),
      exiting.durationMs + EXIT_SLACK_MS,
    );
    return () => clearTimeout(id);
  }, [exiting]);

  // The lyric sheet's body (design spec §7, 2026-11-11): the whole text at
  // once, fading in from PLAIN_BODY_DELAY_MS after the sheet came on (wall
  // clock) and then staying as it is. Nothing switches it on a timer. The
  // music only sways it a pixel or two (2027-01-02); the surge, the song's
  // position and the drop's head do not reach it. Both are derived on the UI
  // thread; React does not re-render for the body after it is laid out.
  const bodyStartMs = sheet !== null && plateKey !== null ? plateStartedAtRef.current + PLAIN_BODY_DELAY_MS : null;
  const shownBody = useMemo<ShownBody | null>(
    () =>
      sheet === null || plateKey === null || bodyStartMs === null
        ? null
        : {
            key: plateKey,
            runs: sheet.body.runs,
            startMs: bodyStartMs,
            font: sheet.body.font,
            sizePx: sheet.body.sizePx,
            vertical: sheet.body.orientation === 'vertical',
            centre: centreOf(sheet.body.bounds),
          },
    [bodyStartMs, plateKey, sheet],
  );
  const bodySwayOf = (shown: ShownBody | null): TypeSway | null =>
    shown === null || reducedMotion
      ? null
      : { field: swayField, kind: 'sheet', intensity: strength, centre: shown.centre };
  const bodySway = useMemo(() => bodySwayOf(shownBody), [reducedMotion, shownBody, strength, swayField]);
  const bodyTiming = useMemo<PlainBodyProps['timing'] | null>(
    () => (shownBody === null ? null : { kind: 'shown', startMs: shownBody.startMs }),
    [shownBody],
  );
  // The leaving body: when the sheet leaves the stage (or gives way to
  // another song's sheet), its body fades out over the fixed PLAIN_EXIT_MS
  // from the opacity it had, then is removed. Not under reduced motion.
  const [leavingBody, setLeavingBody] = useState<{
    body: ShownBody;
    timing: Extract<PlainBodyProps['timing'], { kind: 'leaving' }>;
  } | null>(null);
  const leavingSway = useMemo(
    () => bodySwayOf(leavingBody?.body ?? null),
    [leavingBody, reducedMotion, strength, swayField],
  );
  // The field moves only while something on stage, or leaving it, sways.
  const anySways =
    !reducedMotion &&
    (sceneSway !== null || bodySway !== null || leavingSway !== null || (exiting !== null && exiting.sway !== null));
  useSwayFrames(swayField, beatValues, strength, anySways, force.sway);
  const lastBodyRef = useRef<ShownBody | null>(null);
  useEffect(() => {
    const prev = lastBodyRef.current;
    lastBodyRef.current = shownBody;
    if (prev === null || (shownBody !== null && shownBody.key === prev.key)) return;
    const now = performance.now();
    const fromOpacity = plainBodyOpacity(now - prev.startMs);
    if (reducedMotion || fromOpacity <= 0) {
      setLeavingBody(null);
      return;
    }
    setLeavingBody({ body: prev, timing: { kind: 'leaving', startMs: now, fromOpacity } });
  }, [shownBody, reducedMotion]);
  useEffect(() => {
    if (leavingBody === null) return undefined;
    const id = setTimeout(
      () => setLeavingBody((current) => (current === leavingBody ? null : current)),
      PLAIN_EXIT_MS + EXIT_SLACK_MS,
    );
    return () => clearTimeout(id);
  }, [leavingBody]);

  // Between the synced song's lines while it goes on (design spec §9.4
  // decision 5): under a back pattern the print area stays the pattern's and
  // the clock is not shown; under a foot pattern the clock fills the empty
  // print area over the song's pattern at the foot.
  const songPattern = source.kind === 'idle' ? null : (source.pattern ?? null);
  const interlude = source.kind === 'synced' && source.interlude === true && scene === null;
  const interludeKeepsArea = interlude && !interludeShowsClock(songPattern, isDrawable, intensity);
  const showIdle = fonts !== null && scene === null && !interludeKeepsArea;
  const trackTitle = source.track?.title ?? null;
  const trackArtist = source.track?.artist ?? null;
  captionCountRef.current =
    trackTitle !== null && trackArtist !== null
      ? [...captionText({ title: trackTitle, artist: trackArtist })].filter((c) => c.trim() !== '').length
      : 0;
  // The idle clock's time: a wall clock, so it keeps going through silence.
  // Ticks only while idle is shown, on each second boundary, and re-renders
  // only when the second has actually changed (an early timer is a no-op), so
  // the stage re-renders at most once a second for it. A layout effect, so
  // the time is current before the first idle frame is painted.
  const [clockNow, setClockNow] = useState(() => new Date());
  useLayoutEffect(() => {
    if (!showIdle) return undefined;
    let id: ReturnType<typeof setTimeout> | undefined;
    const tick = () => {
      const now = new Date();
      setClockNow((previous) =>
        Math.floor(previous.getTime() / 1000) === Math.floor(now.getTime() / 1000) ? previous : now,
      );
      id = setTimeout(tick, 1000 - now.getMilliseconds() + CLOCK_TICK_SLACK_MS);
    };
    tick();
    return () => clearTimeout(id);
  }, [showIdle]);
  const idle = useMemo(() => {
    if (!showIdle || fonts === null) return null;
    const track =
      trackTitle !== null && trackArtist !== null ? { title: trackTitle, artist: trackArtist } : null;
    return composeClock(
      clockNow,
      viewport,
      track,
      measureWith(fonts, CLOCK_TEXT_FACE, 'regular'),
      measureWith(fonts, CLOCK_TIME_FACE, 'regular'),
    );
  }, [clockNow, fonts, showIdle, trackArtist, trackTitle, viewport]);
  // When idle last came on, on the stage clock (which tracks performance.now();
  // see the anchor logic above): the clock rises in from here. The seconds
  // ticking never move it, so the entrance plays once per appearance.
  const idleOnRef = useRef(showIdle);
  const idleStartedAtRef = useRef(nowMonotonicMs);
  if (idleOnRef.current !== showIdle) {
    idleOnRef.current = showIdle;
    if (showIdle) {
      idleStartedAtRef.current = performance.now();
      idleCameOnAtRef.current = idleStartedAtRef.current;
    }
  }
  const idleBase = useMemo(() => (idle === null ? null : splitByFace(idle.glyphs)), [idle]);
  idleShownRef.current = idle;
  // After a drop the idle layers are remounted (key) so their rise replays,
  // timed to begin once the previous idle glyphs have scattered.
  const idleKey = drop?.fireAtMs ?? 0;
  const idleRiseAtMs = drop?.idleRiseAtMs ?? 0;
  const idleRiseFromMs = Math.max(idleStartedAtRef.current, idleRiseAtMs);
  const idleExit = dropPlay?.idleExit ?? null;
  const idleExitByFace = useMemo(() => (idleExit === null ? null : splitByFace(idleExit)), [idleExit]);
  // While the caption traces in it is drawn glyph by glyph from the head.
  const captionTraceFromMs = dropPlay?.captionTracing === true && drop !== null ? drop.headMs : null;
  const caption = idle?.caption ?? (
    interludeKeepsArea && area !== null && trackTitle !== null && trackArtist !== null
      ? {
          text: captionText({ title: trackTitle, artist: trackArtist }),
          x: area.left,
          y: area.captionBaseline,
          sizePx: viewport.width * SIZE_RATIO.xs,
        }
      : null
  );
  const captionTrace = useMemo(
    () =>
      caption !== null && captionTraceFromMs !== null && fonts !== null
        ? captionGlyphs(caption, measureWith(fonts, CLOCK_TEXT_FACE, 'regular'))
        : null,
    [caption, captionTraceFromMs, fonts],
  );

  // The lamp's centre (visual overhaul spec §3c.3): the line on stage's
  // bounds, in uv; in idle the clock's own focus (the centre of its HH:MM), or
  // failing that a primary accent glyph's centre; failing all, a little above
  // the centre. Written only when it moves (a new line, idle coming on, a new
  // viewport; the clock's focus does not move with the seconds); the
  // background slides the lamp there on the UI thread.
  const focusTarget = useSharedValue<Uv>(IDLE_FOCUS);
  // On the lyric sheet the lamp lies on the body (the whole text), not on the
  // small heading.
  const sheetBounds = sheet !== null && scene !== null ? sheet.body.bounds : null;
  const sceneBounds = scene?.layout.bounds ?? null;
  const idleFocus = idle?.focus ?? null;
  const idleAnchor = idle?.glyphs.find((g) => g.face === 'primary' && g.accent === true) ?? null;
  let focusX = IDLE_FOCUS.x;
  let focusY = IDLE_FOCUS.y;
  if (sheetBounds !== null) {
    focusX = (sheetBounds.x + sheetBounds.width / 2) / width;
    focusY = (sheetBounds.y + sheetBounds.height / 2) / height;
  } else if (sceneBounds !== null) {
    focusX = (sceneBounds.x + sceneBounds.width / 2) / width;
    focusY = (sceneBounds.y + sceneBounds.height / 2) / height;
  } else if (idleFocus !== null) {
    focusX = idleFocus.x / width;
    focusY = idleFocus.y / height;
  } else if (idleAnchor !== null && fonts !== null) {
    const { advance, ascent, descent } = measureWith(fonts, CLOCK_TIME_FACE, 'regular')(
      idleAnchor.char,
      idleAnchor.sizePx,
    );
    focusX = (idleAnchor.x + advance / 2) / width;
    focusY = (idleAnchor.y + (ascent + descent) / 2) / height;
  }
  useEffect(() => {
    focusTarget.value = { x: focusX, y: focusY };
  }, [focusTarget, focusX, focusY]);

  const palette = songDirection?.palette ?? DEFAULT_PALETTE;
  const texture = songDirection?.texture ?? 'grain';
  const feel = TEMPO_FEEL_FACTOR[songDirection?.tempoFeel ?? 'sway'];
  // The palette's continuous change (design spec §4, §6): the ink and accent
  // as they stand at the current surge strength, derived once per frame on
  // the UI thread and shared by every glyph layer and the glow.
  const inkNow = useDerivedValue(() => surgeInk(palette, beatValues.surge.value), [palette, beatValues]);
  const accentNow = useDerivedValue(
    () => surgeAccent(palette, beatValues.surge.value),
    [palette, beatValues],
  );
  // The ink's body (visual overhaul spec §3c.1): the gradient colours of ink
  // and accent glyphs, derived here once per frame and shared by every glyph.
  // A context line is flat, in the ink leaned toward the lamp (§3c.3).
  const light = lightHexFor(palette);
  const inkBodyNow = useDerivedValue(
    () => inkBody(inkNow.value, light, palette.background),
    [palette, light],
  );
  const accentBodyNow = useDerivedValue(
    () => accentBody(accentNow.value, surgeHighHex(palette)),
    [palette],
  );
  const body = useMemo<GlyphBody>(
    () => ({ ink: inkBodyNow, accent: accentBodyNow }),
    [inkBodyNow, accentBodyNow],
  );
  const contextInkNow = useDerivedValue(() => contextInk(inkNow.value, light), [light]);
  const lineShadowColor = rgbaOf(palette.background, LINE_SHADOW_ALPHA);
  const shared = {
    time,
    beat: beatValues,
    reducedMotion,
    palette,
    feel,
    inkValue: inkNow,
    accentValue: accentNow,
    body,
  } as const;
  // Stable font getters keep the memoised GlyphLayers from re-rendering on every beat update.
  const gothic = useCallback((sizePx: number) => fonts!('gothic', 'regular', sizePx), [fonts]);
  // The idle clock's faces: the time in CLOCK_TIME_FACE, the seconds, the
  // date and the caption in CLOCK_TEXT_FACE, whatever the song (so a clock
  // scattering at a drop is in the faces it was set in, too).
  const idlePrimary = useCallback((sizePx: number) => fonts!(CLOCK_TIME_FACE, 'regular', sizePx), [fonts]);
  const idleSecondary = useCallback((sizePx: number) => fonts!(CLOCK_TEXT_FACE, 'regular', sizePx), [fonts]);
  // The nameplate's artist is in the song's secondary face.
  const plateSecondary = useCallback(
    (sizePx: number) => fonts!(faces.secondary, 'regular', sizePx),
    [fonts, faces.secondary],
  );
  const lineFace = scene?.direction.font ?? 'gothic';
  const lineWeight = scene?.direction.weight ?? 'regular';
  const lineFont = useCallback(
    (sizePx: number) => fonts!(lineFace, lineWeight, sizePx),
    [fonts, lineFace, lineWeight],
  );
  const lineHeavy = lineWeight === 'bold' || lineFace === 'gothic-heavy';
  // The line's end on the stage clock: lines play in real time, so the next
  // line's song-time distance from this one is also its stage-time distance.
  const currentLine = lines !== null && lineIndex >= 0 ? lines[lineIndex] : undefined;
  const nextLine = lines !== null && lineIndex >= 0 ? lines[lineIndex + 1] : undefined;
  const lineEndsAtMs =
    currentLine !== undefined && nextLine !== undefined
      ? lineStartedAtMs + (nextLine.startMs - currentLine.startMs)
      : null;
  const exitFace = exiting?.scene.direction.font ?? 'gothic';
  const exitWeight = exiting?.scene.direction.weight ?? 'regular';
  const exitFont = useCallback(
    (sizePx: number) => fonts!(exitFace, exitWeight, sizePx),
    [fonts, exitFace, exitWeight],
  );
  const exitHeavy = exitWeight === 'bold' || exitFace === 'gothic-heavy';

  // The stage's one visualizer (design spec §9.1, build 15): the clock's
  // `bars`, the nameplate's and the synced line's song pattern, the sheet's
  // `bars-bold`; a foot pattern in the band at the foot of the print area, a
  // back pattern behind the type (on every stage while there is sound, as the
  // pattern itself or as its underlay: visualizer/underlay.ts). It is drawn first in the type canvas (above
  // the texture, below every glyph). It belongs to the song, not to the stage
  // kind (§9.5 step 1): keyed by the track, so the clock of an interlude or a
  // quiet spell swaps its pattern at most, and its state goes on.
  const vizStage: VisualizerStage | null =
    interlude && area !== null
      ? 'interlude'
      : idle !== null && idleBase !== null
        ? 'clock'
        : unsynced !== null && nameplate !== null && scene !== null
          ? 'nameplate'
          : plain !== null && sheet !== null && scene !== null
            ? 'sheet'
            : lines !== null && scene !== null && area !== null
              ? 'synced'
              : null;
  const vizRow =
    vizStage === 'clock'
      ? idle!.meter
      : vizStage === 'nameplate'
        ? nameplate!.meter
        : vizStage === 'sheet'
          ? sheet!.meter
          : vizStage === 'synced' || vizStage === 'interlude'
            ? { x: area!.left, width: area!.right - area!.left, baseline: area!.bottom }
            : null;
  const vizKey = source.track != null ? `viz-song:${source.track.artist}/${source.track.title}` : 'viz-none';
  // The line's cut-out in a back pattern (cutout.ts, decision 6): the line on
  // stage's hole opens with its entrance, the leaving line's closes with its
  // exit. Each is made once per line (the beat period is read then).
  const arrivingKey = vizStage === 'synced' && scene !== null ? scene.key : null;
  const arrivingHole = useMemo<CutoutHole | null>(() => {
    if (arrivingKey === null || scene === null) return null;
    return {
      key: scene.key,
      bounds: scene.layout.bounds,
      motion: 'open',
      startMs: reducedMotion ? Number.NEGATIVE_INFINITY : lineStartedAtMs,
      durationMs: reducedMotion
        ? 0
        : entranceDurationMs(scene.direction.entrance, scene.layout.glyphs.length, beatValues.periodMs.value),
    };
  }, [arrivingKey, beatValues, lineStartedAtMs, reducedMotion, scene]);
  const leavingHole = useMemo<CutoutHole | null>(() => {
    if (exiting === null || !exiting.scene.key.startsWith('line:')) return null;
    return {
      key: exiting.scene.key,
      bounds: exiting.scene.layout.bounds,
      motion: 'close',
      startMs: exiting.startedAtMs,
      durationMs: exiting.durationMs,
    };
  }, [exiting]);
  // The marks of the build 15c line parts (LineParts.tsx). The leaving line's
  // named exit: a slash over each glyph (proof-delete). The line on stage's
  // kakejiku entrance: how long its rod rolls, read once per line like the
  // cut-out's hole.
  const exitKind = exiting?.scene.direction.exit ?? 'auto';
  const exitSlashes = useMemo(() => {
    if (exiting === null || fonts === null || exiting.scene.direction.exit !== 'proof-delete') return null;
    const { direction, layout } = exiting.scene;
    return proofSlashes(
      layout.glyphs,
      direction.orientation === 'vertical',
      measureWith(fonts, direction.font, direction.weight),
    );
  }, [exiting, fonts]);
  const dots = useMemo(() => {
    if (scene === null || fonts === null || scene.direction.ornament !== 'bouten') return [];
    const { direction, layout } = scene;
    return boutenDots(layout.glyphs, direction.orientation === 'vertical', measureWith(fonts, direction.font, direction.weight));
  }, [scene, fonts]);
  const dotCenters = useMemo(() => {
    if (exiting === null || fonts === null || exitKind !== 'to-dot') return undefined;
    const { layout, direction } = exiting.scene;
    const measure = measureWith(fonts, direction.font, direction.weight);
    return layout.glyphs.map(glyph => {
      const cell = glyphCell(glyph, direction.orientation === 'vertical', measure);
      return { x: cell.x + cell.width / 2, y: cell.y + cell.height / 2 };
    });
  }, [exiting, exitKind, fonts]);
  const entrance = scene?.direction.entrance;
  const scrollKey = entrance === 'kakejiku' || entrance === 'unroll' ? scene?.key : undefined;
  const scrollMs = useMemo(
    () => entrance === 'kakejiku' || entrance === 'unroll'
      ? entranceDurationMs(entrance, 0, beatValues.periodMs.value)
      : 0,
    [beatValues, scrollKey, entrance],
  );
  const holes = useMemo<CutoutHole[]>(() => {
    const list: CutoutHole[] = [];
    if (vizStage !== 'synced' && vizStage !== 'interlude') return list;
    if (leavingHole !== null) list.push(leavingHole);
    if (arrivingHole !== null) list.push(arrivingHole);
    return list;
  }, [arrivingHole, leavingHole, vizStage]);
  // The type and the back, tied (build 15d-3, visualizer link.ts). The kime
  // lines the back answers come from the lyrics' text and order only
  // (direction kime.ts); the answer is due when the line lands (its entrance
  // is over), read once per line like the cut-out's hole. In the preview mode
  // the score or the moment may say otherwise for a line (`chosenKime`). The
  // song's end is when the line after the last sung one begins.
  const repeatMode = songDirection?.repeatMode;
  const backAnswers = useMemo(
    () => (lines === null ? null : backAnswerLines(lines.map((l) => l.text), repeatMode)),
    [lines, repeatMode],
  );
  const kimeKey =
    vizStage === 'synced' &&
    scene !== null &&
    scene.key.startsWith('line:') &&
    (chosenKime ?? backAnswers?.[lineIndex] === true)
      ? scene.key
      : null;
  const vizKimeAtMs = useMemo(
    () =>
      kimeKey === null || scene === null || reducedMotion
        ? null
        : (lineLandsAtMs ?? lineStartedAtMs) +
          entranceDurationMs(scene.direction.entrance, scene.layout.glyphs.length, beatValues.periodMs.value),
    [beatValues, kimeKey, lineLandsAtMs, lineStartedAtMs, reducedMotion, scene],
  );
  const scheduledStartMs = scheduled?.startedAtMs ?? null;
  const vizEndingFromMs = useMemo(
    () =>
      (vizStage === 'synced' || vizStage === 'interlude') && lines !== null && scheduledStartMs !== null
        ? songEndingFromMs(lines, lineIndex, scheduledStartMs)
        : null,
    [lineIndex, lines, scheduledStartMs, vizStage],
  );
  const vizLineKey = vizStage === 'synced' && scene !== null ? scene.key : null;

  // The second half of the build 15c parts. Each is laid out once per line.
  const isLyricLine = scene !== null && scene.key.startsWith('line:');
  // furin: the hold begins when the entrance is over (its length read once
  // per line, like the scroll's); the thread runs from the pivot to the top
  // of the print area.
  const furinKey = isLyricLine && scene.direction.hold === 'furin' ? scene.key : null;
  const furinStartMs = useMemo(
    () =>
      furinKey === null || scene === null
        ? 0
        : lineAnchorMs +
          entranceDurationMs(scene.direction.entrance, scene.layout.glyphs.length, beatValues.periodMs.value),
    [beatValues, furinKey, lineAnchorMs, scene],
  );
  useEffect(() => {
    lastFurinRef.current = furinKey === null ? null : { key: furinKey, startMs: furinStartMs };
  }, [furinKey, furinStartMs]);
  const furinLine = useMemo(
    () =>
      furinKey === null || scene === null || area === null
        ? null
        : { pivot: furinPivot(scene.layout.bounds), thread: furinThread(scene.layout.bounds, area) },
    [area, furinKey, scene],
  );
  const exitFurin = useMemo(
    () =>
      exiting === null || area === null || exiting.scene.direction.hold !== 'furin'
        ? null
        : {
            pivot: furinPivot(exiting.scene.layout.bounds),
            thread: furinThread(exiting.scene.layout.bounds, area),
            transform: [{ rotate: (exiting.furinDeg * Math.PI) / 180 }],
          },
    [area, exiting],
  );
  // colophon and seigaiha: in the corner of the print area away from the
  // line; null (nothing drawn) when that corner is not free.
  const lineSerial = useMemo(
    () => (lines === null ? 0 : lines.slice(0, lineIndex + 1).filter((l) => l.text.trim() !== '').length),
    [lineIndex, lines],
  );
  const cornerOrnament = isLyricLine ? scene.direction.ornament : 'none';
  const colophon = useMemo(() => {
    if (cornerOrnament !== 'colophon' || scene === null || area === null || fonts === null) return null;
    const { direction, layout } = scene;
    return colophonLayout(
      colophonRows({
        serial: lineSerial,
        glyphCount: layout.glyphs.length,
        orientation: direction.orientation,
        font: direction.font,
      }),
      layout.bounds,
      area,
      direction.placement,
      viewport.width * SIZE_RATIO.xs,
      measureWith(fonts, 'gothic', 'regular'),
      CORNER_FOOT_ROOM,
    );
  }, [area, cornerOrnament, fonts, lineSerial, scene, viewport]);
  const seigaiha = useMemo(
    () =>
      cornerOrnament !== 'seigaiha' || scene === null || area === null
        ? null
        : seigaihaLayout(scene.layout.bounds, area, scene.direction.placement, CORNER_FOOT_ROOM),
    [area, cornerOrnament, scene],
  );
  // beat-breath: the camera over the type and its marks, about the lamp's
  // centre (where the lamp is headed: the line's own centre).
  // The camera would scale the growing rule even after it reached full width.
  const cameraActive = isLyricLine && scene.direction.camera === 'beat-breath' &&
    !underGrow && exiting?.ruleAtExit === undefined;
  const cameraOrigin = useMemo(() => ({ x: focusX * width, y: focusY * height }), [focusX, focusY, height, width]);

  // kakejiku: the line on stage's own layers (its glow and its glyphs under
  // their shadow) show only where the scroll's rod has passed. Every other
  // line's layers are drawn as they are. A furin line's layers swing as one
  // block, inside the scroll's clip when it has both.

  const lineSwing = (layers: ReactElement): ReactElement =>
    furinKey !== null && furinLine !== null ? (
      <FurinSwing
        key={furinKey}
        pivot={furinLine.pivot}
        time={time}
        startMs={furinStartMs}
        reducedMotion={reducedMotion}
      >
        {layers}
      </FurinSwing>
    ) : (
      layers
    );
  const lineReveal = (layers: ReactElement): ReactElement =>
    scene !== null && scrollKey !== undefined ? (
      <ScrollReveal
        axis={entrance === 'unroll' ? 'x' : 'y'}
        key={scrollKey}
        bounds={scene.layout.bounds}
        time={time}
        startMs={lineAnchorMs}
        durationMs={scrollMs}
        accent={accentNow}
        reducedMotion={reducedMotion}
      >
        {layers}
      </ScrollReveal>
    ) : scene !== null && entrance === 'under-lift' ? (
      <UnderLift
        key={scene.key}
        grows={underGrow}
        axis={scene.direction.orientation === 'vertical' ? 'x' : 'y'}
        bounds={scene.layout.bounds}
        time={time}
        startMs={lineAnchorMs}
        ink={underGrow ? palette.ink : inkNow}
        reducedMotion={reducedMotion}
      >
        {layers}
      </UnderLift>
    ) : (
      layers
    );

  const leavingGlyphs = exiting !== null ? (
    <GlyphLayer
      {...shared}
      glyphs={exiting.scene.layout.glyphs}
      fontFor={exitFont}
      lineStartedAtMs={exiting.startedAtMs}
      entrance={exiting.scene.direction.entrance}
      hold={exiting.scene.direction.hold}
      accent={exiting.scene.direction.accent}
      heavy={exitHeavy}
      exiting
      exit={exitKind}
      leavingMs={exiting.durationMs}
      notanAtExitMs={exiting.notanAtExitMs}
      dotCenters={dotCenters}
      seed={exiting.scene.index + 1}
      sway={exiting.sway}
      testIDPrefix="exit-glyph"
    />
  ) : null;

  return (
    <View
      onLayout={onLayout}
      style={[styles.root, { backgroundColor: palette.background }]}
      testID="lyric-stage"
    >
      <View style={styles.layer}>
        <TextureBackground
          texture={texture}
          palette={palette}
          pulse={beatValues.pulse}
          energy={beatValues.energy}
          low={beatValues.low}
          mid={beatValues.mid}
          high={beatValues.high}
          confidence={beatValues.confidence}
          surge={beatValues.surge}
          silence={beatValues.silence}
          focus={focusTarget}
          time={time}
          dropAtMs={drop?.fireAtMs ?? null}
          width={width}
          height={height}
          reducedMotion={reducedMotion}
        />
      </View>
      {fonts !== null ? (
        <Canvas style={styles.layer}>
          {vizStage !== null && vizRow !== null ? (
            <StageVisualizer
              key={vizKey}
              songSeed={fnv1a(vizKey)}
              stage={vizStage}
              songPattern={songPattern}
              fixedPattern={fixedPattern}
              onPatternShown={onPatternShown}
              row={vizRow}
              area={area}
              lineBounds={vizStage === 'synced' ? (scene?.layout.bounds ?? null) : null}
              titleBounds={vizStage === 'nameplate' ? (scene?.layout.bounds ?? null) : null}
              holes={holes}
              lineKey={vizLineKey}
              kimeAtMs={vizKimeAtMs}
              endingFromMs={vizEndingFromMs}
              focus={focusTarget}
              viewport={viewport}
              beat={beatValues}
              ink={inkNow}
              accent={accentNow}
              time={time}
              reducedMotion={reducedMotion}
              intensity={intensity}
              force={force}
              testIDPrefix={VIZ_TEST_ID_PREFIX[vizStage]}
            />
          ) : null}
          {idleExitByFace !== null && drop !== null
            ? // The idle glyphs at the fire, in the faces they were set in:
              // held in place until the head, then scattered (the exit derived
              // from `scatter`). No shadow, like any leaving line.
              (['primary', 'secondary'] as const).map((role) => (
                <GlyphLayer
                  key={`exit-idle-${role}`}
                  {...shared}
                  glyphs={idleExitByFace[role]}
                  fontFor={role === 'primary' ? idlePrimary : idleSecondary}
                  lineStartedAtMs={drop.headMs}
                  entrance="scatter"
                  hold="still"
                  accent={false}
                  exiting
                  seed={1}
                  testIDPrefix="exit-idle-glyph"
                />
              ))
            : null}
          {/* beat-breath (design spec §9.2 item 10): the lines and their marks
              are under the camera; the visualizer above and the plates and
              the clock below are not. */}
          <BeatBreathCamera
            active={cameraActive}
            origin={cameraOrigin}
            time={time}
            beat={beatValues}
            reducedMotion={reducedMotion}
          >
          {exiting !== null && exitFurin !== null && exitFurin.thread !== null ? (
            <FurinThreadMark
              thread={exitFurin.thread}
              time={time}
              startMs={exiting.startedAtMs}
              leavingMs={exiting.durationMs}
              ink={inkNow}
              reducedMotion={reducedMotion}
            />
          ) : null}
          {exiting !== null ? (
            // A furin line leaves at the angle it hung at (a static turn about
            // its pivot); any other line's Group does nothing.
            <Group
              transform={exitFurin?.transform}
              origin={exitFurin?.pivot}
              {...({ testID: 'exit-line' } as object)}
            >
              {exitKind === 'under-sink' ? (
                <UnderLift
                  bounds={exiting.scene.layout.bounds}
                  axis="y"
                  time={time}
                  startMs={exiting.startedAtMs}
                  leavingMs={exiting.durationMs}
                  ruleAtExit={exiting.ruleAtExit}
                  ink={exiting.ruleAtExit === undefined ? inkNow : palette.ink}
                  reducedMotion={reducedMotion}
                >
                  {leavingGlyphs}
                </UnderLift>
              ) : leavingGlyphs}
              {dotCenters !== undefined && (
                <ExitDots centers={dotCenters} time={time} startMs={exiting.startedAtMs} durationMs={exiting.durationMs} ink={inkNow} />
              )}
            </Group>
          ) : null}
          {exiting !== null && exitSlashes !== null ? (
            // proof-delete: the slashes over the leaving line, above its glyphs.
            <ProofDeleteMarks
              slashes={exitSlashes}
              time={time}
              startMs={exiting.startedAtMs}
              durationMs={exiting.durationMs}
              accent={accentNow}
            />
          ) : null}
          {exiting !== null && exitKind === 'condense' ? (
            // condense: the rule the leaving line folds into.
            <CondenseRule
              bounds={exiting.scene.layout.bounds}
              time={time}
              startMs={exiting.startedAtMs}
              durationMs={exiting.durationMs}
              ink={inkNow}
            />
          ) : null}
          {scene !== null && area !== null && numeralFont !== null ? (
            <>
              <Ornament
                ornament={scene.direction.ornament}
                orientation={scene.direction.orientation}
                bounds={scene.layout.bounds}
                area={area}
                ink={inkNow}
                accent={accentNow}
                accentLine={scene.direction.accent}
                bar={beat.bar}
                numeralFont={numeralFont}
              />
              {colophon !== null ? (
                <ColophonMark
                  key={`colophon-${scene.key}`}
                  colophon={colophon}
                  font={gothic(colophon.sizePx)}
                  time={time}
                  startMs={lineAnchorMs}
                  ink={inkNow}
                  reducedMotion={reducedMotion}
                />
              ) : null}
              {seigaiha !== null ? (
                <SeigaihaMark
                  key={`seigaiha-${scene.key}`}
                  pattern={seigaiha}
                  time={time}
                  startMs={lineAnchorMs}
                  color={scene.direction.accent ? accentNow : inkNow}
                  opacity={scene.direction.accent ? SEIGAIHA_ACCENT_OPACITY : SEIGAIHA_INK_OPACITY}
                  reducedMotion={reducedMotion}
                />
              ) : null}
              {furinKey !== null && furinLine !== null && furinLine.thread !== null ? (
                <FurinThreadMark
                  key={`thread-${furinKey}`}
                  thread={furinLine.thread}
                  time={time}
                  startMs={lineAnchorMs}
                  ink={inkNow}
                  reducedMotion={reducedMotion}
                />
              ) : null}
              {underGrowStartMs !== null && entrance !== 'under-lift' ? (
                <UnderGrow
                  bounds={scene.layout.bounds}
                  time={time}
                  startMs={underGrowStartMs}
                  ink={palette.ink}
                  reducedMotion={reducedMotion}
                />
              ) : null}
              {lineReveal(lineSwing(
                <>
              {dots.length > 0 ? <BoutenMark dots={dots} ink={inkNow} /> : null}
              {!reducedMotion ? (
                // The beat-head glow of the surge (spec §5): blurred twins of
                // the emphasized glyphs only, under the line, dark outside a
                // surge. Never under reduced motion (the clock stands still).
                <GlowLayer
                  glyphs={scene.layout.glyphs}
                  fontFor={lineFont}
                  time={time}
                  lineStartedAtMs={lineStartedAtMs}
                  lineLandsAtMs={lineLandsAtMs}
                  entrance={scene.direction.entrance}
                  hold={scene.direction.hold}
                  color={accentNow}
                  beat={beatValues}
                  seed={scene.index + 1}
                  feel={feel}
                  sway={sceneSway}
                />
              ) : null}
              {/* The grounding shadow (spec §3c.2): one offscreen layer for the
                  whole line on stage. Not on the leaving line, the context
                  lines, the caption or the glow. */}
              <Group
                layer={
                  <Paint>
                    <Shadow dx={0} dy={LINE_SHADOW_DY} blur={LINE_SHADOW_BLUR} color={lineShadowColor} />
                  </Paint>
                }
                {...({ testID: 'line-shadow' } as object)}
              >
                <GlyphLayer
                  {...shared}
                  glyphs={scene.layout.glyphs}
                  fontFor={lineFont}
                  lineStartedAtMs={lineStartedAtMs}
                  lineLandsAtMs={lineLandsAtMs}
                  lineEndsAtMs={lineEndsAtMs}
                  entrance={scene.direction.entrance}
                  hold={scene.direction.hold}
                  accent={scene.direction.accent}
                  heavy={lineHeavy}
                  seed={scene.index + 1}
                  sway={sceneSway}
                />
              </Group>
                </>,
              ))}
              {(['prev', 'next'] as const).map((side) => {
                const context = scene[side];
                if (context === null) return null;
                const testProps = { testID: `context-${side}` } as object;
                return (
                  <Group key={side} opacity={CONTEXT_OPACITY} {...testProps}>
                    <Rect {...context.rule} color={accentNow} {...({ testID: `context-${side}-rule` } as object)} />
                    <GlyphLayer
                      {...shared}
                      inkValue={contextInkNow}
                      body={null}
                      glyphs={context.glyphs}
                      fontFor={gothic}
                      lineStartedAtMs={lineStartedAtMs}
                      entrance={CONTEXT_DIRECTION.entrance}
                      hold={CONTEXT_DIRECTION.hold}
                      accent={false}
                      seed={scene.index + 1}
                      testIDPrefix={`context-${side}-glyph`}
                    />
                  </Group>
                );
              })}
            </>
          ) : null}
          </BeatBreathCamera>
          {unsynced !== null && nameplate !== null && scene !== null ? (
            <>
              {/* The rest of the nameplate (nameplate.ts), beside the title the
                  block above draws as the line on stage: the artist small and
                  flat under its accent rule (no shadow, like the caption), the
                  note on the caption row (the song's visualizer on the foot of
                  the print area is drawn first, above). The artist arrives with the title (fades in at
                  the same landing) and otherwise stands still. */}
              {nameplate.artist.glyphs.length > 0 ? (
                <Group opacity={CAPTION_OPACITY} {...({ testID: 'nameplate-artist' } as object)}>
                  <Rect
                    {...nameplate.artist.rule}
                    color={accentNow}
                    {...({ testID: 'nameplate-artist-rule' } as object)}
                  />
                  <GlyphLayer
                    {...shared}
                    body={null}
                    glyphs={nameplate.artist.glyphs}
                    fontFor={plateSecondary}
                    lineStartedAtMs={lineStartedAtMs}
                    lineLandsAtMs={lineLandsAtMs}
                    entrance="fade"
                    hold="still"
                    accent={false}
                    seed={scene.index + 1}
                    testIDPrefix="nameplate-artist-glyph"
                  />
                </Group>
              ) : null}
              <Text
                x={nameplate.note.x}
                y={nameplate.note.y}
                text={unsyncedNote(unsynced.reason)}
                font={gothic(nameplate.note.sizePx)}
                color={inkNow}
                opacity={CAPTION_OPACITY}
                {...({ testID: 'unsynced-note' } as object)}
              />
            </>
          ) : null}
          {leavingBody !== null ? (
            <PlainBody
              runs={leavingBody.body.runs}
              vertical={leavingBody.body.vertical}
              sway={leavingSway}
              font={fonts(leavingBody.body.font, 'regular', leavingBody.body.sizePx)}
              color={palette.ink}
              time={time}
              timing={leavingBody.timing}
              reducedMotion={reducedMotion}
              testID="plain-body-leaving"
            />
          ) : null}
          {plain !== null && sheet !== null && scene !== null ? (
            <>
              {/* The lyric sheet (plainSheet.ts), beside its heading's title
                  that the block above draws as the line on stage: the whole
                  body at once in the palette's own ink (flat, no shadow, a
                  faint sway, never highlighted, never turned), the artist small
                  and flat, the accent rule under the heading, the note on the
                  caption row (its `bars-bold` is drawn first, above). */}
              {shownBody !== null && bodyTiming !== null ? (
                <PlainBody
                  runs={shownBody.runs}
                  vertical={shownBody.vertical}
                  sway={bodySway}
                  font={fonts(shownBody.font, 'regular', shownBody.sizePx)}
                  color={palette.ink}
                  time={time}
                  timing={bodyTiming}
                  reducedMotion={reducedMotion}
                  testID="plain-body"
                />
              ) : null}
              {sheet.artist.glyphs.length > 0 ? (
                <Group opacity={CAPTION_OPACITY} {...({ testID: 'plain-artist' } as object)}>
                  <GlyphLayer
                    {...shared}
                    body={null}
                    glyphs={sheet.artist.glyphs}
                    fontFor={plateSecondary}
                    lineStartedAtMs={lineStartedAtMs}
                    lineLandsAtMs={lineLandsAtMs}
                    entrance="fade"
                    hold="still"
                    accent={false}
                    seed={scene.index + 1}
                    testIDPrefix="plain-artist-glyph"
                  />
                </Group>
              ) : null}
              <Rect {...sheet.rule} color={accentNow} {...({ testID: 'plain-rule' } as object)} />
              <Text
                x={sheet.note.x}
                y={sheet.note.y}
                text={plain?.unplaced ? RECOGNITION_COPY.lyrics_unplaced : RECOGNITION_COPY.lyrics_plain_sheet}
                font={gothic(sheet.note.sizePx)}
                color={inkNow}
                opacity={CAPTION_OPACITY}
                {...({ testID: 'plain-note' } as object)}
              />
            </>
          ) : null}
          {idle !== null && idleBase !== null ? (
            <>
              {/* The idle clock: one layer per face, under the same grounding
                  shadow as the line on stage (§3c.2), one offscreen layer for
                  the whole clock. Not on the caption. It rises in once each
                  time idle comes on (or after a drop's scatter) and then holds
                  still: a wall clock does not wobble. The glyph keys are
                  stable, so the ticking seconds swap characters in place. */}
              <Group
                layer={
                  <Paint>
                    <Shadow dx={0} dy={LINE_SHADOW_DY} blur={LINE_SHADOW_BLUR} color={lineShadowColor} />
                  </Paint>
                }
                {...({ testID: 'idle-shadow' } as object)}
              >
                {(['primary', 'secondary'] as const).map((role) => (
                  <GlyphLayer
                    key={`idle-base-${role}-${idleKey}`}
                    {...shared}
                    glyphs={idleBase[role]}
                    fontFor={role === 'primary' ? idlePrimary : idleSecondary}
                    lineStartedAtMs={idleRiseFromMs}
                    entrance="rise"
                    hold="still"
                    accent={false}
                    seed={0}
                  />
                ))}
              </Group>
            </>
          ) : null}
          {caption !== null ? (
            <>
              <Rect
                x={caption.x}
                y={
                  caption.y +
                  idleSecondary(caption.sizePx).getMetrics().ascent -
                  CAPTION_RULE_GAP -
                  CAPTION_RULE_HEIGHT
                }
                width={CAPTION_RULE_WIDTH}
                height={CAPTION_RULE_HEIGHT}
                color={accentNow}
                {...({ testID: 'idle-caption-rule' } as object)}
              />
              {captionTrace !== null && captionTraceFromMs !== null ? (
                // The caption leads the first line after a drop: traced in
                // from the head, glyph by glyph, then it stands as plain text.
                <Group opacity={CAPTION_OPACITY}>
                  <GlyphLayer
                    {...shared}
                    body={null}
                    glyphs={captionTrace}
                    fontFor={idleSecondary}
                    lineStartedAtMs={captionTraceFromMs}
                    entrance="trace"
                    hold="still"
                    accent={false}
                    seed={0}
                    testIDPrefix="idle-caption-glyph"
                  />
                </Group>
              ) : (
                <Text
                  x={caption.x}
                  y={caption.y}
                  text={caption.text}
                  font={idleSecondary(caption.sizePx)}
                  color={inkNow}
                  opacity={CAPTION_OPACITY}
                  {...({ testID: 'idle-caption' } as object)}
                />
              )}
            </>
          ) : null}
        </Canvas>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    overflow: 'hidden',
  },
  layer: {
    ...StyleSheet.absoluteFill,
  },
});
