import { NATIVE_EVENTS, NATIVE_FUNCTIONS, NATIVE_MODULE_NAME } from '../types';

// The app's tsconfig has no Node types, hence the typed require (same as fonts.test.ts).
const { readFileSync } = require('fs') as {
  readFileSync(path: string, encoding: 'utf8'): string;
};
const MODULE_ROOT = `${(process as unknown as { cwd(): string }).cwd()}/modules/expo-musicage-ear`;
const ios = (f: string) => readFileSync(`${MODULE_ROOT}/ios/${f}`, 'utf8');

test('the Swift module declares exactly the JS contract', () => {
  const src = ios('ExpoMusicageEarModule.swift');
  expect(src).toContain(`Name("${NATIVE_MODULE_NAME}")`);
  expect(src).toContain(`Events(${NATIVE_EVENTS.map((e) => `"${e}"`).join(', ')})`);
  expect(src).toContain('Function("now")');
  for (const fn of NATIVE_FUNCTIONS.filter((f) => f !== 'now')) expect(src).toContain(`AsyncFunction("${fn}")`);
});
test('events carry only scalar fields named in the contract', () => {
  const src = ios('ExpoMusicageEarModule.swift');
  for (const key of ['"t"', '"rms"', '"low"', '"mid"', '"high"']) expect(src).toContain(key);
  for (const key of ['"trackId"', '"title"', '"artist"', '"album"', '"artworkUrl"', '"matchedAtNativeMs"', '"currentOffsetMs"']) expect(src).toContain(key);
  expect(src).not.toMatch(/sendEvent\([^)]*buffer/);
  expect(src).not.toMatch(/"signature"|"mediaItem"|"match":/);
});
test('the tap sits before the mute and the mic is never played back', () => {
  const src = ios('ExpoMusicageEarModule.swift');
  expect(src).toContain('mainMixerNode.outputVolume = 0');
  expect(src).toMatch(/analysisMixer\.installTap/);
  expect(src).not.toMatch(/analysisMixer\.(volume|outputVolume) = 0/);
});
test('a failed FFT setup is reported as audio_setup_failed, never a process abort', () => {
  const analyzer = ios('EarAnalyzer.swift');
  const module = ios('ExpoMusicageEarModule.swift');
  expect(analyzer).not.toContain('fatalError(');
  expect(analyzer).toMatch(/init\?\(sampleRate: Double = 48_000\)/);
  expect(module).toMatch(/guard let analyzer = EarAnalyzer\(sampleRate: 48_000\) else \{\s*throw EarSetupError\.\w+/);
  expect(module).toContain('"code": "audio_setup_failed"');
});
test('the audio session is released on every stop, including a setup that failed after activating it', () => {
  const src = ios('ExpoMusicageEarModule.swift');
  // Activation and release go through one pair of helpers guarded by a flag...
  expect(src).toContain('private func activateAudioSession() throws');
  expect(src).toContain('private func deactivateAudioSession()');
  expect(src.match(/setActive\(true\)/g)).toHaveLength(1);
  expect(src).toMatch(/setActive\(true\)\n\s*sessionActive = true/);
  // ...and stopListening releases the session unconditionally, not only when an engine was kept.
  const stop = src.slice(src.indexOf('private func stopListening()'), src.indexOf('// MARK: - Audio session'));
  expect(stop).toContain('deactivateAudioSession()');
  expect(stop).not.toMatch(/guard let engine = engine else \{ return \}/);
});
describe('the transcript (design spec §13), as text only: nothing here compiles or runs the Swift', () => {
  const src = ios('ExpoMusicageEarModule.swift');
  const section = (from: string, to: string) => {
    expect(src).toContain(from);
    return src.slice(src.indexOf(from), src.indexOf(to, src.indexOf(from)));
  };
  const begin = section('private func beginTranscript', 'private func transcriptDidUpdate');

  test('it is written on the device or not at all', () => {
    expect(begin).toMatch(/recognizer\.supportsOnDeviceRecognition[\s\S]*else \{ return \}/);
    expect(begin.indexOf('supportsOnDeviceRecognition')).toBeLessThan(begin.indexOf('recognitionTask('));
    expect(src.match(/requiresOnDeviceRecognition = true/g)).toHaveLength(1);
    expect(src).not.toContain('requiresOnDeviceRecognition = false');
  });
  test('the event carries the text alone, cut to its end', () => {
    expect(src.match(/sendEvent\("onTranscript"/g)).toHaveLength(1);
    expect(src).toContain('sendEvent("onTranscript", ["text": String(text.suffix(transcriptMaxCharacters))])');
  });
  test('it starts on request only, and ends with the listening', () => {
    expect(src.match(/self\.startTranscript\(\)/g)).toHaveLength(1);
    expect(section('AsyncFunction("startTranscript")', 'runOnQueue')).toContain('self.startTranscript()');
    const listen = section('private func stopListening()', '// MARK: - Audio session');
    expect(listen).toContain('stopTranscript()');
  });
  test('where it cannot run it stays silent: no error event, no prompt outside startTranscript', () => {
    const transcript = section('// MARK: - Transcript', '// MARK: - Interruptions');
    expect(transcript).not.toContain('onEarError');
    expect(src.match(/SFSpeechRecognizer\.requestAuthorization/g)).toHaveLength(1);
    expect(transcript).toContain('SFSpeechRecognizer.requestAuthorization');
  });
  test('the pod links Speech', () => {
    expect(ios('ExpoMusicageEar.podspec')).toMatch(/s\.frameworks\s*=.*'Speech'/);
  });
});
test('the module config targets apple only and names the module class', () => {
  const config = JSON.parse(readFileSync(`${MODULE_ROOT}/expo-module.config.json`, 'utf8'));
  expect(config).toEqual({ platforms: ['apple'], apple: { modules: ['ExpoMusicageEarModule'] } });
});
