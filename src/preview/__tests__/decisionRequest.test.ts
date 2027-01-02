import { earLevelFromDb } from '../../audio/earLevel';
import { lineTraitsOf } from '../../direction/lineTraits';
import { planStageVisualizer } from '../../visualizer/patterns';
import type { VisualizerKey } from '../../visualizer/patterns';
import { isDrawable } from '../../visualizer/registry';
import { patternCandidates, quantize, WILDCARD_CANDIDATES } from '../../visualizer/selectPattern';
import type { AcousticSummary } from '../../visualizer/selectPattern';
import {
  buildDecisionRequest,
  CANDIDATES_MAX,
  featureInput,
  MOMENT_QUESTIONS,
  momentOf,
  pickCandidates,
} from '../decisionRequest';
import type { MomentQuestion, PreviewFeatures } from '../decisionRequest';
import { NO_MOMENT, songMoment } from '../songMoment';

const MOMENTS = Object.keys(MOMENT_QUESTIONS) as MomentQuestion[];

const summary: AcousticSummary = {
  bpm: 124,
  bpmSpread: 0.01,
  tempoCoverage: 0.9,
  confidence: 0.7,
  energy: earLevelFromDb(-50),
  low: earLevelFromDb(-54),
  mid: earLevelFromDb(-54),
  high: earLevelFromDb(-66),
};

const features: PreviewFeatures = {
  summary,
  moment: { position: 0.4, section: 1, sections: 5, lineLength: 9, lineRepeated: true },
  energyChangeDb: 3,
  current: 'snow',
  recent: ['fog', 'wave'],
  intensity: 'normal',
};

describe('the request carries features of the sound only', () => {
  test('the whole input, written out', () => {
    expect(featureInput(features)).toBe(
      'tempo=mid bpm=124 energy=mid energy_dbfs=-50 energy_change_db=3 balance=even low_dbfs=-54 mid_dbfs=-54 ' +
        'high_dbfs=-66 stability=steady beat_confidence=0.70 position=0.40 section=2 sections=5 line_length=9 ' +
        'line_repeated=1 current=snow recent=fog,wave intensity=normal',
    );
  });

  test('what is not known is `na`', () => {
    const input = featureInput({
      ...features,
      summary: { ...summary, bpm: null, bpmSpread: null },
      moment: NO_MOMENT,
      energyChangeDb: null,
      recent: [],
    });
    expect(input).toContain('tempo=unknown bpm=na');
    expect(input).toContain('position=na section=na sections=na line_length=na line_repeated=na');
    expect(input).toContain('recent=na');
  });

  test('lyrics read for the moment leave only counts behind', () => {
    const texts = ['架空の夜の底で', '', '架空の朝へ走れ', '架空の朝へ走れ'];
    const lines = texts.map((text, i) => ({ text, startMs: i * 10_000 }));
    const moment = songMoment(lines, lineTraitsOf(texts), 2);
    expect(moment).toMatchObject({ lineLength: 7, lineRepeated: true });
    expect(moment.position).toBeCloseTo(2 / 3);

    const body = JSON.stringify(buildDecisionRequest({ ...features, moment }, ['snow', 'fog'], MOMENTS));
    for (const text of texts.filter((t) => t !== '')) expect(body).not.toContain(text);
    expect(body).not.toContain('架空');
  });

  test('a string forced into any field does not get through', () => {
    const LEAK = '架空の曲名と歌詞';
    const forced = {
      summary: Object.fromEntries(Object.keys(summary).map((key) => [key, LEAK])),
      moment: Object.fromEntries(Object.keys(NO_MOMENT).map((key) => [key, LEAK])),
      energyChangeDb: LEAK,
      current: LEAK,
      recent: [LEAK],
      intensity: LEAK,
      title: LEAK,
      artist: LEAK,
    } as unknown as PreviewFeatures;
    const body = JSON.stringify(buildDecisionRequest(forced, ['snow', LEAK as VisualizerKey]));
    expect(body).not.toContain(LEAK);
  });

  test('within the bridge’s limits, with every question in the one call', () => {
    const request = buildDecisionRequest(features, pickCandidates(summary, [], null), MOMENTS);
    expect(request.input.length).toBeLessThanOrEqual(2000);
    expect(Object.keys(request.questions)).toEqual(['background', ...MOMENTS]);
    for (const { type, instructions, criteria } of Object.values(request.questions)) {
      expect(type).toBe('choice');
      expect(instructions.length).toBeLessThanOrEqual(500);
      const options = Object.values(criteria);
      expect(options.length).toBeGreaterThanOrEqual(2);
      expect(options.length).toBeLessThanOrEqual(CANDIDATES_MAX);
      for (const text of options) expect(text.length).toBeLessThanOrEqual(200);
    }
  });
});

describe('the questions of the moment', () => {
  test('are fixed texts: the song changes the input and nothing else', () => {
    const other: PreviewFeatures = { ...features, moment: NO_MOMENT, current: 'meteor', recent: [], intensity: 'bold' };
    expect(buildDecisionRequest(other, null, MOMENTS).questions).toEqual(
      buildDecisionRequest(features, null, MOMENTS).questions,
    );
  });

  test('a string forced into any field does not get through beside them either', () => {
    const LEAK = '架空の曲名と歌詞';
    const forced = {
      ...features,
      moment: Object.fromEntries(Object.keys(NO_MOMENT).map((key) => [key, LEAK])),
      current: LEAK,
      recent: [LEAK],
      theme: LEAK,
      title: LEAK,
    } as unknown as PreviewFeatures;
    expect(JSON.stringify(buildDecisionRequest(forced, null, MOMENTS))).not.toContain(LEAK);
  });

  test('without the background, only what is asked about', () => {
    expect(Object.keys(buildDecisionRequest(features, null, ['motion', 'sway']).questions)).toEqual(['motion', 'sway']);
  });

  test('the answers become the stage’s moment; a missing one changes nothing', () => {
    expect(
      momentOf({
        motion: { choice: 'push' },
        sway: { choice: 'less' },
        kime: { choice: 'yes' },
        theme: { choice: 'more' },
      }),
    ).toEqual({ strong: 'more', sway: 'less', kime: true, theme: 'more' });
    expect(momentOf({ motion: { choice: 'hold' }, kime: { choice: 'no' } })).toEqual({
      strong: 'less',
      sway: 'keep',
      kime: false,
      theme: 'keep',
    });
    expect(momentOf({})).toEqual({ strong: 'keep', sway: 'keep', kime: false, theme: 'keep' });
  });
});

describe('the twelve candidates', () => {
  test('the song’s row and the device’s draw always have a seat', () => {
    const row = patternCandidates(quantize(summary));
    const device = WILDCARD_CANDIDATES.find((key) => !row.includes(key))!;
    for (const random of [() => 0, () => 0.5, () => 0.999]) {
      const picked = pickCandidates(summary, [], device, random);
      expect(picked).toHaveLength(CANDIDATES_MAX);
      expect(new Set(picked).size).toBe(CANDIDATES_MAX);
      expect(picked).toEqual(expect.arrayContaining([...row, device]));
      expect(picked).not.toContain('bars');
    }
  });

  test('the current and the recent ones are left out, also of the row', () => {
    const row = patternCandidates(quantize(summary));
    const excluded: VisualizerKey[] = [row[0]!, 'fog', 'snow', 'rain'];
    const picked = pickCandidates(summary, excluded, null);
    expect(picked).toHaveLength(CANDIDATES_MAX);
    for (const key of excluded) expect(picked).not.toContain(key);
  });

  test('every pattern can come up, and each is drawn under the stage’s own plan', () => {
    const seen = new Set<VisualizerKey>();
    for (let i = 0; i < 300; i += 1) pickCandidates(summary, [], null).forEach((key) => seen.add(key));
    expect([...seen].sort()).toEqual([...WILDCARD_CANDIDATES].sort());
    for (const key of seen) {
      for (const stage of ['synced', 'interlude', 'nameplate'] as const) {
        const plan = planStageVisualizer(stage, key, isDrawable, 'bold');
        expect(plan.key).toBe(key);
        expect(plan.opacityScale).toBeLessThanOrEqual(1);
      }
    }
  });
});
