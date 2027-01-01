export interface ClockConverter {
  readonly offsetMs: number;
  toJsMs(nativeMs: number): number;
  /**
   * Measures the offset between the two clocks again. The native clock
   * (`systemUptime`) stands still while the device sleeps and the JS one may
   * not, so an offset measured at launch can be wrong by the whole sleep: every
   * match after it would then anchor the lyrics off by the same amount.
   */
  recalibrate(): void;
}

export function createClockConverter(
  nativeNow: () => number,
  jsNow: () => number = () => performance.now(),
  samples = 5,
): ClockConverter {
  const measure = (): number => {
    const offsets: number[] = [];
    for (let i = 0; i < samples; i++) offsets.push(nativeNow() - jsNow());
    offsets.sort((a, b) => a - b);
    return offsets[Math.floor(offsets.length / 2)] ?? 0;
  };
  let offsetMs = measure();
  let last = -Infinity;
  return {
    get offsetMs() {
      return offsetMs;
    },
    toJsMs(nativeMs: number) {
      last = Math.max(last, nativeMs - offsetMs);
      return last;
    },
    recalibrate() {
      offsetMs = measure();
    },
  };
}
