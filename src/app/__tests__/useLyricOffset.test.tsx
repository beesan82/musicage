import { act, renderHook } from '@testing-library/react-native';

import { useLyricOffset } from '../useLyricOffset';

interface Props {
  trackId: string | null;
  syncs: number;
}

const setup = () => {
  const seen: [string | null, number, number][] = [];
  const hook = renderHook(
    ({ trackId, syncs }: Props) => {
      const held = useLyricOffset(trackId, syncs);
      seen.push([trackId, syncs, held[0]]);
      return held;
    },
    { initialProps: { trackId: 'a', syncs: 1 } as Props },
  );
  return { hook, seen };
};

test('a correction holds for its song while nothing is re-synced by hand', async () => {
  const { result, rerender } = await setup().hook;
  await act(async () => result.current[1](1_200));
  expect(result.current[0]).toBe(1_200);
  // The patrol re-anchors the song: same track, no press.
  await rerender({ trackId: 'a', syncs: 1 });
  expect(result.current[0]).toBe(1_200);
});

test.each<[string, Props]>([
  ['another song', { trackId: 'b', syncs: 1 }],
  ['a pressed re-sync that succeeded', { trackId: 'a', syncs: 2 }],
])('%s puts it back to 0, with no render in between that still has it', async (_name, next) => {
  const { hook, seen } = setup();
  const { result, rerender } = await hook;
  await act(async () => result.current[1](1_200));
  await rerender(next);
  expect(result.current[0]).toBe(0);
  const after = seen.filter(([trackId, syncs]) => trackId === next.trackId && syncs === next.syncs);
  expect(after.every(([, , offset]) => offset === 0)).toBe(true);
  // The first song coming back does not bring its correction back.
  await rerender({ trackId: 'a', syncs: 1 });
  expect(result.current[0]).toBe(0);
});
