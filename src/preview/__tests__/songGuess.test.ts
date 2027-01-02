import { MUSE_MAX_INPUT_BYTES, utf8Length } from '../../../modules/expo-musicage-muse/src';
import type { AcousticSummary } from '../../visualizer/selectPattern';
import {
  buildGuessPrompt,
  GUESS_CONFIDENCE_MIN,
  HEARD_MAX_CHARS,
  HEARD_MIN_LETTERS,
  heardEnough,
  heardFragment,
  parseGuess,
} from '../songGuess';

// Made-up fragments, songs and artists throughout.
const SOUND: AcousticSummary = {
  bpm: 120,
  bpmSpread: 0.01,
  tempoCoverage: 1,
  confidence: 0.8,
  energy: 0.1,
  low: 0.1,
  mid: 0.1,
  high: 0.1,
};
const GUESS = {
  title: '架空の灯台',
  artist: '架空の楽団',
  confidence: 0.7,
  reason: '聞き取れた「灯台」と「錨」の語から、港の歌と判断した。',
};

const factsOf = (prompt: string): Record<string, unknown> => JSON.parse(prompt.slice(prompt.lastIndexOf('\n') + 1));

describe('what is sent', () => {
  it('is the fragment and the sound as numbers and codes, and nothing else', () => {
    const facts = factsOf(buildGuessPrompt('架空の港に\n灯がともる', SOUND));
    expect(Object.keys(facts)).toEqual(['heard', 'sound']);
    expect(facts.heard).toBe('架空の港に 灯がともる');
    expect(facts.sound).toMatch(/^[a-z_]+=[a-z0-9.-]+( [a-z_]+=[a-z0-9.-]+)*$/);
    expect(facts.sound).toContain('bpm=120');
    expect(factsOf(buildGuessPrompt('架空の断片', null))).toEqual({ heard: '架空の断片' });
  });

  it('lets no other field through, even when the types are bypassed', () => {
    const laden = { ...SOUND, audio: [0.123456], lyrics: '秘密の歌詞', tempo: '秘密の値' } as AcousticSummary;
    const prompt = buildGuessPrompt('架空の断片', laden);
    for (const secret of ['0.123456', '秘密']) expect(prompt).not.toContain(secret);
  });

  it('says that the fragment is a hearing, not the lyrics, and that it may be an arrangement', () => {
    const prompt = buildGuessPrompt('架空の断片', SOUND);
    for (const part of ['聞き取った断片', '確定した歌詞ではない', 'アレンジ版やライブ演奏の可能性']) {
      expect(prompt).toContain(part);
    }
  });

  it('keeps the end of a long transcript, within one message', () => {
    const long = `${'前'.repeat(5_000)}${'後'.repeat(HEARD_MAX_CHARS)}`;
    expect(heardFragment(long)).toBe('後'.repeat(HEARD_MAX_CHARS));
    expect(HEARD_MAX_CHARS).toBe(200);
    expect(utf8Length(buildGuessPrompt(long, SOUND))).toBeLessThanOrEqual(MUSE_MAX_INPUT_BYTES);
  });

  it('is worth sending from a few letters on', () => {
    expect(heardEnough('あ'.repeat(HEARD_MIN_LETTERS - 1))).toBe(false);
    expect(heardEnough(`${'あ'.repeat(HEARD_MIN_LETTERS - 1)} 、123`)).toBe(false);
    expect(heardEnough('あ'.repeat(HEARD_MIN_LETTERS))).toBe(true);
  });
});

describe('the answer', () => {
  const reply = (over: object = {}) => JSON.stringify({ candidate: { ...GUESS, ...over } });

  it('is one guess, also inside a code fence', () => {
    expect(parseGuess(reply())).toEqual(GUESS);
    expect(parseGuess(`\`\`\`json\n${reply()}\n\`\`\``)).toEqual(GUESS);
    expect(parseGuess(reply({ confidence: GUESS_CONFIDENCE_MIN }))).not.toBeNull();
  });

  it.each([
    ['none', '{"candidate":null}'],
    ['no JSON', '分かりません'],
    ['broken JSON', '{"candidate":{'],
    ['another form', '{"title":"架空の灯台"}'],
    ['a list', '{"candidate":[]}'],
    ['not sure enough', reply({ confidence: 0.49 })],
    ['a confidence off the scale', reply({ confidence: 70 })],
    ['a confidence in words', reply({ confidence: '高い' })],
    ['no title', reply({ title: ' ' })],
    ['a title that is no name', reply({ title: '不明' })],
    ['an artist that is no name', reply({ artist: 'Unknown Artist' })],
    ['a title on two lines', reply({ title: '架空の\n灯台' })],
    ['no reason', reply({ reason: '' })],
    ['a reason for any song', reply({ reason: '歌詞の雰囲気とメロディーの感じから選びました。' })],
  ])('%s: no guess', (_name, text) => {
    expect(parseGuess(text)).toBeNull();
  });
});
