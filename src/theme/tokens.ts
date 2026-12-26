// The numbers of the operating layer (docs/design-tokens.md): spacing, type,
// corners and touch targets, on Apple's HIG. Colours are not here: they come
// from the song's palette (chrome.ts). The stage does not read this file; its
// sizes are shares of the viewport width (typesetting/layout.ts).

/** Spacing, in pt. Every margin, padding and gap is one of these. */
export const SPACE = {
  /** Inside one item: a name and its mark, lines of a readout. */
  xxs: 4,
  /** Between things of one group: a title and its body, neighbouring buttons. Above the wordmark. */
  xs: 8,
  /** Inside a button's sides. */
  sm: 12,
  /** The sheet's side margins; its heading, body and close button. Between and below the stage's controls. */
  md: 16,
  /** Between sections; the sheet's head; the sides of the wordmark row and the controls. */
  lg: 24,
  /** Between screen-sized blocks. */
  xl: 32,
  /** The sheet's foot only: clear of the home indicator. */
  foot: 40,
} as const;

/** Type of the operating layer, in pt (the bundled gothic). */
export const TYPE = {
  /** The sheet's heading. */
  heading: { fontSize: 17, lineHeight: 24 },
  /** A setting's title, the names of its options, button labels. */
  body: { fontSize: 15, lineHeight: 20 },
  /** Descriptions and messages; the wordmark and the status word. */
  note: { fontSize: 13, lineHeight: 20 },
  /** The development readout only. */
  dev: { fontSize: 11, lineHeight: 16 },
} as const;

/** Corner radii, in pt. */
export const RADIUS = {
  control: 12,
  sheet: 16,
} as const;

/** The least height of anything that takes a tap, in pt (HIG). */
export const MIN_TOUCH = 44;
