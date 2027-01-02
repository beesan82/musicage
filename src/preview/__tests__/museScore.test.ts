import { contrastRatio, PALETTE_FAMILIES } from '../../direction/palettes';
import { isGenericText, parseReply, readScore, REPLY_MAX_CHARS, SCENES_MAX, sceneAt, withinLimits } from '../museScore';
import type { ScoreOutcome } from '../museScore';
import { lineTraitsOf } from '../../direction/lineTraits';
import { linePlace } from '../songMoment';
import { EARLY_READ, EARLY_SCORE, LINES, SCORE } from './museFixture';

const INVALID: ScoreOutcome = { ok: false, reason: 'invalid' };
const OFF_THEME: ScoreOutcome = { ok: false, reason: 'off_theme' };
const scene = SCORE.scenes[0]!;
const theme = SCORE.theme!;
const noTheme = { ...theme, kind: 'none' };
/** One scene and no theme, so that only the scene itself is judged. */
const withScene = (patch: object) => ({ ...SCORE, theme: noTheme, scenes: [{ ...scene, ...patch }] });
const withScenes = (...patches: object[]) => ({
  ...SCORE,
  theme: noTheme,
  scenes: patches.map((patch, i) => ({ ...scene, reason: `${scene.reason}${i}`, ...patch })),
});

describe('the form of a score', () => {
  test('a good one is read as it is, also inside a code fence', () => {
    expect(readScore(SCORE, 3)).toEqual({ ok: true, score: SCORE, adjusted: false });
    expect(parseReply(`\`\`\`json\n${JSON.stringify(SCORE)}\n\`\`\``, 3)).toEqual({
      ok: true,
      score: SCORE,
      adjusted: false,
    });
  });

  test('no JSON in the answer', () => {
    for (const reply of ['', 'できません', '{"system":', '}{', `{${' '.repeat(REPLY_MAX_CHARS)}}`]) {
      expect(parseReply(reply, 3)).toEqual({ ok: false, reason: 'not_json' });
    }
  });

  test.each([
    ['an unknown key', { ...SCORE, volume: 1 }],
    ['a missing key', { ...SCORE, system: undefined }],
    ['a list', [SCORE]],
    ['an unknown key in a scene', withScene({ size: 'xl' })],
    ['an unknown pattern', withScene({ pattern: 'laser' })],
    ['the stand-in pattern', withScene({ pattern: 'bars' })],
    ['an unknown face', withScene({ font: 'comic' })],
    ['a strong entrance', withScene({ entrance: 'scatter' })],
    ['a strong hold', withScene({ hold: 'shake' })],
    ['a section the song does not have', withScene({ section: 4 })],
    ['a place inside the intro', withScene({ section: 0, at: 0.5 })],
    ['half a section', withScene({ section: 1.5 })],
    ['a place past the section', withScene({ at: 1.2 })],
    ['a place that is no number', withScene({ at: '0' })],
    ['a first scene inside the first section', withScene({ at: 0.5 })],
    ['an unknown part', withScene({ part: 'drop' })],
    ['a null part', withScene({ part: null })],
    ['an unknown place of the strong motion', withScene({ strong: 'always' })],
    ['an unknown close', withScene({ close: 'explode' })],
    ['a scene without a time', { ...SCORE, scenes: EARLY_SCORE.scenes }],
    ['two scenes at one place', withScenes({}, {})],
    ['places out of order', withScenes({}, { at: 0.8 }, { at: 0.4 })],
    ['an unknown theme', { ...SCORE, theme: { ...theme, kind: 'dragon' } }],
    ['an unknown key in the theme', { ...SCORE, theme: { ...theme, lyrics: '港' } }],
    ['a theme read from nowhere', { ...SCORE, theme: { ...theme, from: [] } }],
    ['a theme read from the lyrics', { ...SCORE, theme: { ...theme, from: ['lyrics'] } }],
    ['a source named twice', { ...SCORE, theme: { ...theme, from: ['title', 'title'] } }],
    ['a first scene after the start', withScene({ section: 2 })],
    ['no scene', { ...SCORE, scenes: [] }],
    ['too many scenes', { ...SCORE, scenes: Array.from({ length: SCENES_MAX + 1 }, (_, i) => ({ ...scene, section: i + 1 })) }],
    ['scenes out of order', { ...SCORE, scenes: [scene, { ...scene, section: 3 }, { ...scene, section: 2 }] }],
    ['three faces', { ...SCORE, scenes: (['mincho', 'gothic', 'brush'] as const).map((font, i) => ({ ...scene, font, section: i + 1 })) }],
    ['an unknown family', { ...SCORE, palette: { family: 'neon' } }],
    ['a colour that is none', { ...SCORE, palette: { background: 'black', ink: '#FFFFFF', accent: '#FF8800' } }],
    ['a text too long', { ...SCORE, concept: '港'.repeat(121) }],
  ])('%s is refused', (_name, value) => {
    expect(readScore(value, 3)).toEqual(INVALID);
  });

  test('scenes may begin in the intro, and several times in one section', () => {
    const value = withScenes({ section: 0, part: 'intro' }, {}, { at: 0.5, strong: 'last', close: 'swell' }, { section: 3, close: 'settle' });
    expect(readScore(value, 3)).toMatchObject({ ok: true, score: { scenes: value.scenes } });
  });

  test('a score of the early form is read from the device, and again once this build has written it; Muse may not send one', () => {
    const read: ScoreOutcome = { ok: true, score: EARLY_READ, adjusted: false };
    expect(readScore(EARLY_SCORE)).toEqual(read);
    expect(readScore(JSON.parse(JSON.stringify(EARLY_READ)))).toEqual(read);
    for (const value of [EARLY_SCORE, EARLY_READ]) expect(parseReply(JSON.stringify(value), 3)).toEqual(INVALID);
  });
});

describe('the theme and the backgrounds', () => {
  const themed = (kind: string, ...patterns: string[]) => ({
    ...withScenes(...patterns.map((pattern, i) => ({ pattern, section: i + 1 }))),
    theme: { ...theme, kind },
  });

  test.each([
    ['snow', 'snow'],
    ['star', 'meteor'],
    ['sea', 'moonpath'],
    ['night', 'lantern'],
    ['rain', 'ripple'],
    ['flower', 'suminagashi'],
  ])('%s is staged by one of its own (%s) in some scene, or refused', (kind, pattern) => {
    expect(readScore(themed(kind, 'strings', pattern), 3)).toMatchObject({ ok: true });
    expect(readScore(themed(kind, 'strings', 'squeeze'), 3)).toEqual(OFF_THEME);
  });

  test('shooting stars only under a theme of the sky', () => {
    expect(readScore(themed('night', 'meteor'), 3)).toMatchObject({ ok: true });
    for (const kind of ['none', 'snow', 'rain']) {
      expect(readScore(themed(kind, 'snow', 'rain', 'meteor'), 3)).toEqual(OFF_THEME);
    }
    expect(readScore({ ...EARLY_SCORE, scenes: [{ ...EARLY_SCORE.scenes[0], pattern: 'meteor' }] })).toEqual(OFF_THEME);
  });

  test('a generic reason fails for a theme as for a scene; that none was found may be said plainly', () => {
    const reason = '曲の雰囲気に合わせた美しいテーマ。';
    expect(readScore({ ...SCORE, theme: { ...theme, reason } }, 3)).toEqual({ ok: false, reason: 'generic' });
    expect(readScore({ ...withScene({}), theme: { ...noTheme, reason } }, 3)).toMatchObject({ ok: true });
    expect(readScore({ ...withScene({}), theme: { ...noTheme, reason: '' } }, 3)).toEqual({ ok: false, reason: 'generic' });
  });
});

describe('words that would do for any song', () => {
  test.each(['疾走感のある爽やかな演出で、曲の世界観を表現する。', '美しい光と色で感動的な雰囲気を作る。', 'A beautiful and emotional scene.'])(
    '%s',
    (text) => expect(isGenericText(text)).toBe(true),
  );

  test('a text of this song’s own is none', () => {
    for (const text of [SCORE.concept, SCORE.invention, ...SCORE.scenes.map(({ reason }) => reason)]) {
      expect(isGenericText(text)).toBe(false);
    }
  });

  test('one generic text, or one reason for every scene, and the score is refused', () => {
    const generic: ScoreOutcome = { ok: false, reason: 'generic' };
    expect(readScore({ ...SCORE, concept: '疾走感のある爽やかな演出で、曲の世界観を表現する。' }, 3)).toEqual(generic);
    expect(readScore(withScene({ reason: '切ない雰囲気に合わせた美しい背景。' }), 3)).toEqual(generic);
    expect(readScore(withScene({ reason: '' }), 3)).toEqual(generic);
    expect(readScore({ ...SCORE, scenes: SCORE.scenes.map((s) => ({ ...s, reason: scene.reason })) }, 3)).toEqual(generic);
  });
});

describe('the colours', () => {
  const ground = Math.max(...PALETTE_FAMILIES.map(({ palette }) => contrastRatio(palette.background, '#000000')));

  test.each([
    { background: '#FFFFFF', ink: '#FFFFFF', accent: '#FFFFFF' },
    { background: '#0040FF', ink: '#333333', accent: '#000000' },
    { background: '#000000', ink: '#000000', accent: '#101010' },
  ])('$background / $ink / $accent is moved within the limits', (colors) => {
    const { background, ink, accent } = withinLimits(colors);
    expect(contrastRatio(background, '#000000')).toBeLessThanOrEqual(ground);
    expect(contrastRatio(ink, background)).toBeGreaterThanOrEqual(10);
    expect(contrastRatio(accent, background)).toBeGreaterThanOrEqual(3.5);
  });

  test('a score says when its colours were moved; once moved they stay', () => {
    const outcome = readScore({ ...SCORE, palette: { background: '#FFFFFF', ink: '#333333', accent: '#000000' } }, 3);
    if (!outcome.ok) throw new Error(outcome.reason);
    expect(outcome.adjusted).toBe(true);
    expect(readScore(outcome.score, 3)).toEqual({ ok: true, score: outcome.score, adjusted: false });
  });
});

describe('the scene at a place in the song', () => {
  const rain = SCORE.scenes[1]!;

  test('a section plays in the last scene begun; the intro in the first where it has none of its own', () => {
    const score = { ...SCORE, scenes: [scene, { ...rain, section: 3 }] };
    const at = (section: number) => sceneAt(score, { section, at: 0, half: 0.5 }).pattern;
    expect([0, 1, 2, 3, 9].map(at)).toEqual(['fog', 'fog', 'fog', 'rain', 'rain']);
  });

  test('inside a section a scene begins on the line nearest its place', () => {
    const score = { ...SCORE, scenes: [scene, { ...rain, section: 1, at: 0.5 }] };
    const lines = (count: number) => {
      const traits = lineTraitsOf(Array.from({ length: count }, (_, i) => `架空の行${'一二三四五'[i]}`));
      return traits.map((_, i) => sceneAt(score, linePlace(traits, i)).pattern);
    };
    expect(lines(5)).toEqual(['fog', 'fog', 'rain', 'rain', 'rain']);
    expect(lines(2)).toEqual(['fog', 'rain']);
    expect(lines(1)).toEqual(['rain']);
  });

  test('the places of the made-up song: the intro is section 0, a blank line stands with the line before it', () => {
    const traits = lineTraitsOf(LINES.map(({ text }) => text));
    expect([-1, 0, 1, 2, 3].map((i) => linePlace(traits, i))).toEqual([
      { section: 0, at: 0, half: 0 },
      { section: 1, at: 0, half: 0.5 },
      { section: 1, at: 1, half: 0.5 },
      { section: 1, at: 1, half: 0.5 },
      { section: 2, at: 0, half: 0.5 },
    ]);
  });
});
