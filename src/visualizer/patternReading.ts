import type { DrawSource } from './patternDeck';
import type { VisualizerKey } from './patterns';
import { levelDb, OBSERVE_LIMIT_MS, quantize } from './selectPattern';
import type { AcousticClass, AcousticSummary } from './selectPattern';

// The development readout of the song's pattern choice (settings sheet): the
// key, how it was drawn, the summary the rules saw and the classes it fell
// into, so the thresholds can be checked against real sound on the device.
// It lives in memory while the song is on stage; it is never stored.

export interface PatternReading {
  key: VisualizerKey;
  /** Which cards the key was drawn from. Only for `row` did the classes in the summary narrow them. */
  from: DrawSource;
  /** What had been heard of the song at the draw. */
  summary: AcousticSummary;
  /**
   * The observer could not hear enough within the limit, so the row was the
   * table's last (selectPattern.ts). The summary is then the little that was
   * heard, not what chose the row.
   */
  fallback: boolean;
}

const TEMPO: Record<AcousticClass['tempo'], string> = { slow: '遅い', mid: '中', fast: '速い', unknown: '不明' };
const ENERGY: Record<AcousticClass['energy'], string> = { low: '低', mid: '中', high: '高' };
const BALANCE: Record<AcousticClass['balance'], string> = { low: '低域優勢', even: '均等', high: '高域優勢' };
const STABILITY: Record<AcousticClass['stability'], string> = { steady: '安定', fair: '中', loose: '不安定' };
const FROM: Record<DrawSource, string> = {
  row: '候補から抽選',
  wildcard: '残りの札すべてから抽選',
  newest: '新しい4種から抽選',
  rest: '候補は使用済み、残りの札から抽選',
};

const db = (level: number) => `${Math.round(levelDb(level))}`;
const signed = (v: number) => `${v >= 0 ? '+' : '−'}${Math.abs(Math.round(v))}`;
const fixed = (v: number | null, digits: number) =>
  v === null || !Number.isFinite(v) ? '—' : v.toFixed(digits);

/** The readout's lines, top to bottom. */
export function patternReadingLines(reading: PatternReading | null): string[] {
  if (reading === null) return ['曲の確定後、音を 8 秒聴くと表示します'];
  const origin = reading.fallback ? '観測できず' : '観測';
  const head = `${reading.key} · ${origin} · ${FROM[reading.from]}`;
  if (reading.fallback) return [head, `${OBSERVE_LIMIT_MS / 1000} 秒で音が足りず、曲の性格は使っていません`];
  const s = reading.summary;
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
