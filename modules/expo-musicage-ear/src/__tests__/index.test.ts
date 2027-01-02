import { createClockConverter } from '../clockConverter';
import { ExpoMusicageEar, createEarModule } from '../index';

function makeNative() {
  const listeners: Record<string, (e: unknown) => void> = {};
  const native = { now: () => 0, startListening: jest.fn(), stopListening: jest.fn(), listenForMatch: jest.fn(), cancelMatch: jest.fn(), startTranscript: jest.fn(), stopTranscript: jest.fn(),
    addListener: jest.fn((name: string, l: (e: unknown) => void) => { listeners[name] = l; return { remove: jest.fn() }; }) };
  const converter = { offsetMs: 100, toJsMs: (ms: number) => ms - 100, recalibrate: jest.fn() };
  const ear = createEarModule(native as never, converter);
  return { listeners, native, ear, converter };
}

test('ExpoMusicageEar is null when the native module is absent (Expo Go, jest)', () => {
  expect(ExpoMusicageEar).toBeNull();
});
test('createEarModule converts events and routes an invalid match to the error listener', () => {
  const { listeners, ear } = makeNative();
  const onFeatures = jest.fn(); const onRecognition = jest.fn(); const onError = jest.fn();
  ear.addFeaturesListener(onFeatures); ear.addRecognitionListener(onRecognition); ear.addErrorListener(onError);
  listeners.onFeatures!({ t: 300, rms: 0.5, low: 0.5, mid: 0.5, high: 0.5 });
  expect(onFeatures).toHaveBeenCalledWith({ timestampMs: 200, rms: 0.5, low: 0.5, mid: 0.5, high: 0.5 });
  listeners.onRecognition!({ trackId: '', title: '', artist: '', matchedAtNativeMs: 0, currentOffsetMs: 0 });
  expect(onRecognition).not.toHaveBeenCalled();
  expect(onError).toHaveBeenCalledWith({ code: 'invalid_match' });
  listeners.onRecognition!({ trackId: 't', title: 'S', artist: 'A', matchedAtNativeMs: 1100, currentOffsetMs: 30000 });
  expect(onRecognition).toHaveBeenCalledWith({ trackId: 't', title: 'S', artist: 'A', matchedAtMonotonicMs: 1000, currentOffsetMs: 30000 });
});
test('a match after a sleep is anchored on the JS clock of now, not on the launch offset', () => {
  const listeners: Record<string, (e: unknown) => void> = {};
  let nativeMs = 1_000;
  let jsMs = 0;
  const native = {
    now: () => nativeMs,
    addListener: (name: string, l: (e: unknown) => void) => { listeners[name] = l; return { remove: jest.fn() }; },
  };
  const ear = createEarModule(native as never, createClockConverter(() => nativeMs, () => jsMs));
  const onRecognition = jest.fn();
  ear.addRecognitionListener(onRecognition);
  // A 60 s sleep: only the JS clock went on.
  nativeMs = 5_000;
  jsMs = 64_000;
  listeners.onRecognition!({ trackId: 't', title: 'S', artist: 'A', matchedAtNativeMs: 5_000, currentOffsetMs: 30_000 });
  expect(onRecognition).toHaveBeenCalledWith(expect.objectContaining({ matchedAtMonotonicMs: 64_000, currentOffsetMs: 30_000 }));
});
test('starting to listen measures the clocks again', async () => {
  const { ear, converter } = makeNative();
  await ear.startListening();
  expect(converter.recalibrate).toHaveBeenCalledTimes(1);
});
test('commands pass straight through to the native module', async () => {
  const { native, ear } = makeNative();
  await ear.listenForMatch(20_000);
  expect(native.listenForMatch).toHaveBeenCalledWith(20_000);
  await ear.startListening(); await ear.stopListening(); await ear.cancelMatch();
  expect(native.startListening).toHaveBeenCalledTimes(1);
  expect(native.stopListening).toHaveBeenCalledTimes(1);
  expect(native.cancelMatch).toHaveBeenCalledTimes(1);
  await ear.startTranscript(); await ear.stopTranscript();
  expect(native.startTranscript).toHaveBeenCalledTimes(1);
  expect(native.stopTranscript).toHaveBeenCalledTimes(1);
});
test('a transcript is its text and nothing else the native side might add', () => {
  const { listeners, ear } = makeNative();
  const onTranscript = jest.fn();
  ear.addTranscriptListener(onTranscript);
  listeners.onTranscript!({ text: '架空の断片', audio: [0.1] });
  expect(onTranscript).toHaveBeenCalledWith({ text: '架空の断片' });
});
test('a build without the transcript functions rejects instead of throwing', async () => {
  const ear = createEarModule({ now: () => 0 } as never, createClockConverter(() => 0));
  await expect(ear.startTranscript()).rejects.toThrow();
});
