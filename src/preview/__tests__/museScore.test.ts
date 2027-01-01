import { contrastRatio, PALETTE_FAMILIES } from '../../direction/palettes';
import { isGenericText, parseReply, readScore, REPLY_MAX_CHARS, SCENES_MAX, sceneAt, withinLimits } from '../museScore';
import type { ScoreOutcome } from '../museScore';
import { SCORE } from './museFixture';

const INVALID: ScoreOutcome = { ok: false, reason: 'invalid' };
const scene = SCORE.scenes[0]!;
const withScene = (patch: object) => ({ ...SCORE, scenes: [{ ...scene, ...patch }] });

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
    ['section 0', withScene({ section: 0 })],
    ['half a section', withScene({ section: 1.5 })],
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

test('a section plays in the last scene begun', () => {
  const score = { ...SCORE, scenes: [scene, { ...SCORE.scenes[1]!, section: 3 }] };
  expect([0, 1, 2, 9].map((section) => sceneAt(score, section).pattern)).toEqual(['fog', 'fog', 'rain', 'rain']);
});
