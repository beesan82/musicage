import { act, renderHook } from '@testing-library/react-native';

import * as store from '../patternDeckStore';
import { usePatternDeck } from '../usePatternDeck';

jest.mock('../patternDeckStore', () => ({ loadPatternDeck: jest.fn(), savePatternDeck: jest.fn() }));

const loadPatternDeck = store.loadPatternDeck as jest.Mock;
const savePatternDeck = store.savePatternDeck as jest.Mock;

test('goes on from the stored deck and stores it after each card taken', async () => {
  loadPatternDeck.mockResolvedValue({ opening: false, drawn: ['rain'] });
  savePatternDeck.mockResolvedValue(false);
  const { result, rerender } = await renderHook(() => usePatternDeck());
  await act(async () => undefined);
  const deck = result.current;

  // Drawing alone stores nothing.
  expect(deck.draw(['rain', 'fog']).key).not.toBe('rain');
  expect(savePatternDeck).not.toHaveBeenCalled();
  deck.take('fog');
  expect(savePatternDeck).toHaveBeenCalledWith({ opening: false, drawn: ['rain', 'fog'] });

  await rerender(undefined);
  expect(result.current).toBe(deck);
});
