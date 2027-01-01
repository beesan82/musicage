import type { VisualizerKey } from '../visualizer/patterns';
import { QUESTION_KEY } from './decisionRequest';
import type { DecisionRequest } from './decisionRequest';

// The Decisions bridge (a Cloudflare worker). The token is the owner's own,
// typed into the settings sheet. It goes into the Authorization header and
// nowhere else: no error, outcome or log carries it.

export const DECISIONS_URL = 'https://decisions-bridge.hachibader.workers.dev/decide';
/** An answer later than this is of no use to the stage, ms. */
export const DECISION_TIMEOUT_MS = 2_500;

export type DecisionFailure =
  | 'unauthorized'
  | 'rate_limited'
  | 'key_not_set'
  | 'upstream'
  | 'timeout'
  | 'network'
  | 'malformed';

export type DecisionOutcome =
  | { ok: true; key: VisualizerKey; confidence: number; elapsedMs: number }
  | { ok: false; reason: DecisionFailure };

export interface DecideOptions {
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  /** Aborted when the answer is no longer wanted. The outcome is then meaningless. */
  signal?: AbortSignal;
}

function failureOf(status: number): DecisionFailure {
  switch (status) {
    case 401:
      return 'unauthorized';
    case 429:
      return 'rate_limited';
    case 503:
      return 'key_not_set';
    default:
      return 'upstream';
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object';

/** The answer, if it is one of the options asked about with a confidence in 0..1. */
function readAnswer(
  payload: unknown,
  candidates: readonly VisualizerKey[],
): { key: VisualizerKey; confidence: number } | null {
  if (!isRecord(payload) || !isRecord(payload.answers)) return null;
  const answer = payload.answers[QUESTION_KEY];
  if (!isRecord(answer)) return null;
  const { choice, confidence } = answer;
  const key = candidates.find((candidate) => candidate === choice);
  if (key === undefined) return null;
  if (typeof confidence !== 'number' || !(confidence >= 0 && confidence <= 1)) return null;
  return { key, confidence };
}

/**
 * Asks the bridge once. Never rejects, and always settles within `timeoutMs`,
 * also when the body stalls after the headers or the fetch ignores its signal.
 * `elapsedMs` is measured here, the network included: it is what the stage waited.
 */
export async function decide(
  request: DecisionRequest,
  candidates: readonly VisualizerKey[],
  token: string,
  { fetchImpl = fetch, timeoutMs = DECISION_TIMEOUT_MS, signal }: DecideOptions = {},
): Promise<DecisionOutcome> {
  const startedAtMs = performance.now();
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal?.aborted) abort();
  signal?.addEventListener('abort', abort);

  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<DecisionOutcome>((resolve) => {
    timer = setTimeout(() => {
      resolve({ ok: false, reason: 'timeout' });
      abort();
    }, timeoutMs);
  });

  const ask = async (): Promise<DecisionOutcome> => {
    let response: Response;
    try {
      response = await fetchImpl(DECISIONS_URL, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(request),
        signal: controller.signal,
      });
    } catch {
      return { ok: false, reason: 'network' };
    }
    if (!response.ok) return { ok: false, reason: failureOf(response.status) };
    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      return { ok: false, reason: 'malformed' };
    }
    const answer = readAnswer(payload, candidates);
    return answer === null
      ? { ok: false, reason: 'malformed' }
      : { ok: true, ...answer, elapsedMs: performance.now() - startedAtMs };
  };

  try {
    return await Promise.race([ask(), timeout]);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
  }
}
