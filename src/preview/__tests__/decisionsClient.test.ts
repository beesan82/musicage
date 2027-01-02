import { buildDecisionRequest } from '../decisionRequest';
import type { PreviewFeatures } from '../decisionRequest';
import type { VisualizerKey } from '../../visualizer/patterns';
import { DECISION_TIMEOUT_MS, DECISIONS_URL, decide } from '../decisionsClient';

const TOKEN = 'fake-token';
const candidates: VisualizerKey[] = ['snow', 'fog'];
const FEATURES: PreviewFeatures = {
  summary: {
    bpm: 100,
    bpmSpread: 0.01,
    tempoCoverage: 1,
    confidence: 0.7,
    energy: 0.5,
    low: 0.5,
    mid: 0.5,
    high: 0.4,
  },
  moment: { position: null, section: null, sections: null, lineLength: null, lineRepeated: null },
  energyChangeDb: null,
  current: 'wave',
  recent: [],
  intensity: 'normal',
};
const request = buildDecisionRequest(FEATURES, candidates);

const reply = (status: number, payload: unknown = {}) =>
  jest.fn().mockResolvedValue({ ok: status === 200, status, json: async () => payload });
const answer = (choice: unknown, confidence: unknown) => ({
  answers: { background: { choice, confidence } },
  usage: {},
  elapsed_ms: 279,
});
const ask = (fetchImpl: jest.Mock, signal?: AbortSignal) =>
  decide(request, TOKEN, { fetchImpl: fetchImpl as unknown as typeof fetch, signal });

describe('the Decisions client', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  test('a good answer; the token is in the header and not in the body', async () => {
    const fetchImpl = reply(200, answer('snow', 0.82));
    expect(await ask(fetchImpl)).toEqual({
      ok: true,
      answers: { background: { choice: 'snow', confidence: 0.82 } },
      elapsedMs: expect.any(Number),
    });
    const [url, init] = fetchImpl.mock.calls[0] as [string, { headers: Record<string, string>; body: string }];
    expect(url).toBe(DECISIONS_URL);
    expect(init.headers.Authorization).toBe(`Bearer ${TOKEN}`);
    expect(init.body).not.toContain(TOKEN);
    expect(JSON.parse(init.body)).toEqual(request);
    expect(jest.getTimerCount()).toBe(0);
  });

  test.each([
    [401, 'unauthorized'],
    [429, 'rate_limited'],
    [503, 'key_not_set'],
    [502, 'upstream'],
    [500, 'upstream'],
  ])('%i is %s', async (status, reason) => {
    expect(await ask(reply(status))).toEqual({ ok: false, reason });
  });

  test.each<[string, unknown]>([
    ['no answers', {}],
    ['null', null],
    ['an option that was not asked about', answer('rain', 0.9)],
    ['no confidence', answer('snow', undefined)],
    ['a confidence out of range', answer('snow', 1.2)],
  ])('malformed: %s', async (_name, payload) => {
    expect(await ask(reply(200, payload))).toEqual({ ok: false, reason: 'malformed' });
  });

  describe('several questions in one call', () => {
    const both = buildDecisionRequest(FEATURES, candidates, ['motion', 'sway']);
    const moments = buildDecisionRequest(FEATURES, null, ['motion', 'sway']);
    const send = (asked: typeof both, answers: unknown) =>
      decide(asked, TOKEN, { fetchImpl: reply(200, { answers }) as unknown as typeof fetch });
    const snow = { choice: 'snow', confidence: 0.8 };
    const push = { choice: 'push', confidence: 0.6 };

    test('one that got no valid answer is missing, and what was not asked is dropped', async () => {
      const sent = { background: snow, motion: push, sway: { choice: 'push', confidence: 0.9 }, kime: { choice: 'yes', confidence: 1 } };
      expect(await send(both, sent)).toMatchObject({ ok: true, answers: { background: snow, motion: push } });
      const outcome = await send(both, sent);
      expect(outcome.ok && Object.keys(outcome.answers)).toEqual(['background', 'motion']);
    });

    test('without the background’s answer, or any at all, it is malformed', async () => {
      expect(await send(both, { motion: push })).toEqual({ ok: false, reason: 'malformed' });
      expect(await send(moments, { motion: push })).toMatchObject({ ok: true, answers: { motion: push } });
      expect(await send(moments, {})).toEqual({ ok: false, reason: 'malformed' });
    });
  });

  test('a body that is not JSON is malformed, a failed fetch is the network', async () => {
    const broken = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => {
        throw new SyntaxError('no json');
      },
    });
    expect(await ask(broken)).toEqual({ ok: false, reason: 'malformed' });
    expect(await ask(jest.fn().mockRejectedValue(new TypeError('offline')))).toEqual({
      ok: false,
      reason: 'network',
    });
  });

  test.each<[string, () => Promise<unknown>]>([
    ['the headers', () => new Promise(() => undefined)],
    [
      'the body',
      async () => ({ ok: true, status: 200, json: () => new Promise(() => undefined) }),
    ],
  ])('gives up when %s do not come in time, and aborts the request', async (_name, respond) => {
    const fetchImpl = jest.fn(respond);
    const outcome = ask(fetchImpl);
    await jest.advanceTimersByTimeAsync(DECISION_TIMEOUT_MS);
    expect(await outcome).toEqual({ ok: false, reason: 'timeout' });
    const init = (fetchImpl.mock.calls as unknown as [string, { signal: AbortSignal }][])[0]![1];
    expect(init.signal.aborted).toBe(true);
  });

  test('the caller’s abort reaches the fetch', async () => {
    const fetchImpl = jest.fn(() => new Promise(() => undefined));
    const controller = new AbortController();
    const outcome = ask(fetchImpl, controller.signal);
    controller.abort();
    const init = (fetchImpl.mock.calls as unknown as [string, { signal: AbortSignal }][])[0]![1];
    expect(init.signal.aborted).toBe(true);
    await jest.advanceTimersByTimeAsync(DECISION_TIMEOUT_MS);
    await outcome;
  });
});
