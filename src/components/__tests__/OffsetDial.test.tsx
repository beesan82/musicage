import { act, fireEvent, render } from '@testing-library/react-native';
import { useState } from 'react';
import { StyleSheet } from 'react-native';
import type { ViewStyle } from 'react-native';

import { DIAL_SIZE, OffsetDial, OffsetReadout } from '../OffsetDial';

/** A touch `degrees` clockwise from the top of a dial whose corner is at (200, 600). */
const touchAt = (degrees: number, radius = 36) => {
  const a = (degrees * Math.PI) / 180;
  const locationX = DIAL_SIZE / 2 + radius * Math.sin(a);
  const locationY = DIAL_SIZE / 2 - radius * Math.cos(a);
  return { nativeEvent: { locationX, locationY, pageX: 200 + locationX, pageY: 600 + locationY } };
};

const setup = async (value = 0) => {
  const onChange = jest.fn();
  const onHold = jest.fn();
  let setValue: (next: number) => void = () => {};
  function Host() {
    const [held, setHeld] = useState(value);
    setValue = setHeld;
    return (
      <>
        <OffsetReadout value={held} />
        <OffsetDial
          onChange={(next) => {
            onChange(next);
            setHeld(next);
          }}
          onHold={onHold}
          value={held}
        />
      </>
    );
  }
  const screen = await render(<Host />);
  const dial = () => screen.getByTestId('offset-dial');
  const shown = () => screen.getByTestId('offset-value').props.children;
  return { screen, dial, shown, onChange, onHold, reset: (next: number) => setValue(next) };
};

test('turning clockwise brings the lyrics earlier, turning back undoes it', async () => {
  const { dial, shown, screen } = await setup();
  await fireEvent(dial(), 'responderGrant', touchAt(90));
  expect(shown()).toBe('±0.0秒');
  await fireEvent(dial(), 'responderMove', touchAt(150));
  expect(shown()).toBe('+0.5秒');
  expect(screen.getByText('歌詞を早める')).toBeTruthy();
  // On across the bottom, where the angle wraps.
  await fireEvent(dial(), 'responderMove', touchAt(210));
  expect(shown()).toBe('+1.0秒');
  await fireEvent(dial(), 'responderMove', touchAt(90));
  expect(shown()).toBe('±0.0秒');
  await fireEvent(dial(), 'responderMove', touchAt(30));
  expect(shown()).toBe('−0.5秒');
  expect(screen.getByText('歌詞を遅らせる')).toBeTruthy();
});

test('the next hold goes on from where the last one ended, wherever it takes hold', async () => {
  const { dial, shown } = await setup();
  await fireEvent(dial(), 'responderGrant', touchAt(0));
  await fireEvent(dial(), 'responderMove', touchAt(60));
  await fireEvent(dial(), 'responderRelease', touchAt(60));
  await fireEvent(dial(), 'responderGrant', touchAt(-120));
  expect(shown()).toBe('+0.5秒');
  await fireEvent(dial(), 'responderMove', touchAt(-60));
  expect(shown()).toBe('+1.0秒');
});

test('a touch crossing the centre turns nothing', async () => {
  const { dial, onChange } = await setup();
  await fireEvent(dial(), 'responderGrant', touchAt(0));
  await fireEvent(dial(), 'responderMove', touchAt(0, 2));
  await fireEvent(dial(), 'responderMove', touchAt(170));
  expect(onChange).not.toHaveBeenCalled();
});

test('a value set from outside is where the next turn starts', async () => {
  const { dial, shown, reset } = await setup(2_000);
  expect(shown()).toBe('+2.0秒');
  await act(async () => reset(0));
  expect(shown()).toBe('±0.0秒');
  await fireEvent(dial(), 'responderGrant', touchAt(0));
  await fireEvent(dial(), 'responderMove', touchAt(24));
  expect(shown()).toBe('+0.2秒');
});

test('it tells when a finger holds it, and lets go when it is taken away', async () => {
  const { dial, onHold, screen } = await setup();
  await fireEvent(dial(), 'responderGrant', touchAt(0));
  expect(onHold).toHaveBeenLastCalledWith(true);
  await fireEvent(dial(), 'responderRelease', touchAt(0));
  expect(onHold).toHaveBeenLastCalledWith(false);
  await fireEvent(dial(), 'responderGrant', touchAt(0));
  await screen.unmount();
  expect(onHold).toHaveBeenLastCalledWith(false);
});

test('the face turns with the value, and the accessibility steps move it by 0.1 s', async () => {
  const { dial, shown, screen } = await setup(1_000);
  const face = StyleSheet.flatten(screen.getByTestId('offset-dial-face').props.style as ViewStyle[]);
  expect((face as ViewStyle).transform).toEqual([{ rotate: '120deg' }]);
  await fireEvent(dial(), 'accessibilityAction', { nativeEvent: { actionName: 'increment' } });
  expect(shown()).toBe('+1.1秒');
  await fireEvent(dial(), 'accessibilityAction', { nativeEvent: { actionName: 'decrement' } });
  await fireEvent(dial(), 'accessibilityAction', { nativeEvent: { actionName: 'decrement' } });
  expect(shown()).toBe('+0.9秒');
});
