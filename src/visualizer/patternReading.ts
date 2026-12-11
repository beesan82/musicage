import type { VisualizerKey } from './patterns';
import { levelDb, OBSERVE_LIMIT_MS, PATTERN_RULES_VERSION, quantize } from './selectPattern';
import type { AcousticClass, AcousticSummary } from './selectPattern';

// The development readout of the song's pattern choice (settings sheet): the
// summary the rules saw, the classes it fell into, the key and the rules'
// version, so the thresholds can be checked against real sound on the device.
// The summary lives in memory for the session only; it is never stored (a
// pattern recalled from the store has no summary).

export interface PatternReading {
  key: VisualizerKey;
  version: number;
  /** What the key was chosen from; null when it was recalled from memory. */
  summary: AcousticSummary | null;
  /**
   * The observer could not hear enough within the limit, so the key is the
   * seed's fallback (selectPattern.ts fallbackPattern), not remembered. The
   * summary is then the little that was heard, not what chose the key.
   */
  fallback?: true;
}

const TEMPO: Record<AcousticClass['tempo'], string> = { slow: '遅い', mid: '中', fast: '速い', unknown: '不明' };
const ENERGY: Record<AcousticClass['energy'], string> = { low: '低', mid: '中', high: '高' };
const BALANCE: Record<AcousticClass['balance'], string> = { low: '低域優勢', even: '均等', high: '高域優勢' };
const STABILITY: Record<AcousticClass['stability'], string> = { steady: '安定', fair: '中', loose: '不安定' };

const db = (level: number) => `${Math.round(levelDb(level))}`;
const signed = (v: number) => `${v >= 0 ? '+' : '−'}${Math.abs(Math.round(v))}`;
const fixed = (v: number | null, digits: number) =>
  v === null || !Number.isFinite(v) ? '—' : v.toFixed(digits);

/** The readout's lines, top to bottom. */
export function patternReadingLines(reading: PatternReading | null): string[] {
  if (reading === null) return ['曲の確定後、音を 8 秒聴くと表示します'];
  const stale = reading.version === PATTERN_RULES_VERSION ? '' : `（現在 v${PATTERN_RULES_VERSION}）`;
  const origin = reading.fallback ? '観測できず' : reading.summary === null ? '記憶から' : '観測';
  const head = `${reading.key} · 規則 v${reading.version}${stale} · ${origin}`;
  if (reading.fallback) return [head, `${OBSERVE_LIMIT_MS / 1000} 秒で音が足りず、曲名から選んだキーです（記憶しません）`];
  const s = reading.summary;
  if (s === null) return [head, '記憶から出したキーなので、観測値はありません'];
  const c = quantize(s);
  const low = levelDb(s.low);
  const mid = levelDb(s.mid);
  const high = levelDb(s.high);
  return [
    head,
    `テンポ ${fixed(s.bpm, 0)} BPM（ばらつき ${fixed(s.bpmSpread, 3)}、拍あり ${Math.round(s.tempoCoverage * 100)}%）→ ${TEMPO[c.tempo]}`,
    `エネルギー ${fixed(s.energy, 2)}（${db(s.energy)} dBFS）→ ${ENERGY[c.energy]}`,
    `帯域 低 ${db(s.low)} / 中 ${db(s.mid)} / 高 ${db(s.high)} dBFS（低−中 ${signed(low - mid)}、高−中 ${signed(high - mid)} dB）→ ${BALANCE[c.balance]}`,
    `拍の安定度 ${fixed(s.confidence, 2)} → ${STABILITY[c.stability]}`,
  ];
}
