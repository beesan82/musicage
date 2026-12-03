import { act, renderHook } from '@testing-library/react-native';

import {
  CONTROLS_HOLD_MS,
  CONTROLS_LEAVE_MS,
  nextControlsPhase,
  useTransientControls,
} from '../useTransientControls';
import type { TransientControlsOptions } from '../useTransientControls';

describe('nextControlsPhase', () => {
  test('a tap brings the controls up from hidden or leaving, and sends shown ones away', () => {
    expect(nextControlsPhase('hidden', 'tap', 320)).toBe('shown');
    expect(nextControlsPhase('leaving', 'tap', 320)).toBe('shown');
    expect(nextControlsPhase('shown', 'tap', 320)).toBe('leaving');
    expect(nextControlsPhase('shown', 'tap', 0)).toBe('hidden');
  });

  test('the timeout only sends shown controls away', () => {
    expect(nextControlsPhase('shown', 'timeout', 320)).toBe('leaving');
    expect(nextControlsPhase('shown', 'timeout', 0)).toBe('hidden');
    expect(nextControlsPhase('hidden', 'timeout', 320)).toBe('hidden');
    expect(nextControlsPhase('leaving', 'timeout', 320)).toBe('leaving');
  });
});

describe('useTransientControls', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  const setup = (options: TransientControlsOptions = {}) =>
    renderHook((props: TransientControlsOptions) => useTransientControls(props), {
      initialProps: options,
    });
  const advance = (ms: number) => act(async () => jest.advanceTimersByTime(ms));

  test('starts hidden and stays hidden until a tap', async () => {
    const hook = await setup();
    expect(hook.result.current.phase).toBe('hidden');
    await advance(60_000);
    expect(hook.result.current.phase).toBe('hidden');
  });

  test('a tap shows the controls; they leave by themselves after the hold time, then are gone', async () => {
    const hook = await setup();
    await act(async () => hook.result.current.toggle());
    expect(hook.result.current.phase).toBe('shown');

    await advance(CONTROLS_HOLD_MS - 1);
    expect(hook.result.current.phase).toBe('shown');
    await advance(1);
    expect(hook.result.current.phase).toBe('leaving');
    await advance(CONTROLS_LEAVE_MS);
    expect(hook.result.current.phase).toBe('hidden');
  });

  test('without a leave time (reduced motion) they are gone at once', async () => {
    const hook = await setup({ leaveMs: 0 });
    await act(async () => hook.result.current.toggle());
    await advance(CONTROLS_HOLD_MS);
    expect(hook.result.current.phase).toBe('hidden');
  });

  test('a second tap sends them away without waiting', async () => {
    const hook = await setup({ leaveMs: 0 });
    await act(async () => hook.result.current.toggle());
    await advance(1_000);
    await act(async () => hook.result.current.toggle());
    expect(hook.result.current.phase).toBe('hidden');
  });

  test('a tap while they are leaving brings them back for a full hold time', async () => {
    const hook = await setup();
    await act(async () => hook.result.current.toggle());
    await advance(CONTROLS_HOLD_MS);
    expect(hook.result.current.phase).toBe('leaving');

    await act(async () => hook.result.current.toggle());
    expect(hook.result.current.phase).toBe('shown');
    await advance(CONTROLS_HOLD_MS - 1);
    expect(hook.result.current.phase).toBe('shown');
  });

  test('a touch on a control starts the hold time over', async () => {
    const hook = await setup({ leaveMs: 0 });
    await act(async () => hook.result.current.toggle());
    await advance(CONTROLS_HOLD_MS - 500);
    await act(async () => hook.result.current.keep());
    await advance(CONTROLS_HOLD_MS - 500);
    expect(hook.result.current.phase).toBe('shown');
    await advance(500);
    expect(hook.result.current.phase).toBe('hidden');
  });

  test('pinned controls do not time out; unpinned, the hold time starts over', async () => {
    const hook = await setup({ leaveMs: 0 });
    await act(async () => hook.result.current.toggle());
    await hook.rerender({ leaveMs: 0, pinned: true });
    await advance(60_000);
    expect(hook.result.current.phase).toBe('shown');

    await hook.rerender({ leaveMs: 0, pinned: false });
    await advance(CONTROLS_HOLD_MS - 1);
    expect(hook.result.current.phase).toBe('shown');
    await advance(1);
    expect(hook.result.current.phase).toBe('hidden');
  });

  test('a custom hold time is respected', async () => {
    const hook = await setup({ holdMs: 200, leaveMs: 0 });
    await act(async () => hook.result.current.toggle());
    await advance(199);
    expect(hook.result.current.phase).toBe('shown');
    await advance(1);
    expect(hook.result.current.phase).toBe('hidden');
  });
});
