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

export interface Decision {
  /** One of the options asked about. */
  choice: string;
  confidence: number;
}

export type DecisionOutcome =
  /** By question; one that got no valid answer is missing. */
  | { ok: true; answers: Record<string, Decision>; elapsedMs: number }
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

/**
 * The answers that are one of the options asked about, with a confidence in
 * 0..1. None at all, or none for the background when it was asked, is no reply.
 */
function readAnswers(payload: unknown, { questions }: DecisionRequest): Record<string, Decision> | null {
  if (!isRecord(payload) || !isRecord(payload.answers)) return null;
  const read: Record<string, Decision> = {};
  for (const [question, { criteria }] of Object.entries(questions)) {
    const answer = payload.answers[question];
    if (!isRecord(answer)) continue;
    const { choice, confidence } = answer;
    if (typeof choice !== 'string' || !Object.hasOwn(criteria, choice)) continue;
    if (typeof confidence !== 'number' || !(confidence >= 0 && confidence <= 1)) continue;
    read[question] = { choice, confidence };
  }
  if (Object.keys(read).length === 0) return null;
  return Object.hasOwn(questions, QUESTION_KEY) && read[QUESTION_KEY] === undefined ? null : read;
}

/**
 * Asks the bridge once. Never rejects, and always settles within `timeoutMs`,
 * also when the body stalls after the headers or the fetch ignores its signal.
 * `elapsedMs` is measured here, the network included: it is what the stage waited.
 */
export async function decide(
  request: DecisionRequest,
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
    const answers = readAnswers(payload, request);
    return answers === null
      ? { ok: false, reason: 'malformed' }
      : { ok: true, answers, elapsedMs: performance.now() - startedAtMs };
  };

  try {
    return await Promise.race([ask(), timeout]);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
  }
}
