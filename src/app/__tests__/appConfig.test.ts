import appJson from '../../../app.json';
import easJson from '../../../eas.json';
import packageJson from '../../../package.json';
import { DEFAULT_PALETTE } from '../../direction/types';

const PERMISSION_COPY = '周囲で流れている音楽を聴き取り、曲を認識して歌詞を表示するためにマイクを使用します。音声は端末の外に送らず、保存もしません（曲の照合には ShazamKit のフィンガープリントだけを使います）。';

test('the iOS app is com.musicage.app with a ShazamKit-era microphone copy', () => {
  expect(appJson.expo.ios.bundleIdentifier).toBe('com.musicage.app');
  expect(appJson.expo.ios.infoPlist.NSMicrophoneUsageDescription).toBe(PERMISSION_COPY);
  const audioPlugin = appJson.expo.plugins.find((p) => Array.isArray(p) && p[0] === 'expo-audio') as [string, { microphonePermission: string }];
  expect(audioPlugin[1].microphonePermission).toBe(PERMISSION_COPY);
  expect(JSON.stringify(appJson)).not.toMatch(/AudD/);
  expect(appJson.expo.extra.eas.projectId).toMatch(/^[0-9a-f-]{36}$/);
  expect(appJson.expo.owner).toBe('beesan');
  expect(appJson.expo.ios.infoPlist.ITSAppUsesNonExemptEncryption).toBe(false);
});

test('the Bluetooth copy says what it is for: pairing with Muse (design spec §12)', () => {
  const copy = appJson.expo.ios.infoPlist.NSBluetoothAlwaysUsageDescription;
  for (const word of ['Muse', 'ペアリング', 'Bluetooth']) expect(copy).toContain(word);
});

test('the speech copy says what it is for, where it happens, and that the text goes to Muse (design spec §13)', () => {
  const copy = appJson.expo.ios.infoPlist.NSSpeechRecognitionUsageDescription;
  for (const part of ['曲を推測するため', 'このiPhoneの中だけ', '音声は端末の外に送りません', '文字の一部', 'Museへ送ります']) {
    expect(copy).toContain(part);
  }
});

test('the launch screen stands on the ground the stage starts with', () => {
  expect(appJson.expo.splash.backgroundColor).toBe(DEFAULT_PALETTE.background);
  // Drawn by scripts/generate_icon.py, in the same build step as the icon.
  expect(appJson.expo.splash.image).toBe('./assets/splash.png');
});

test('the app is for iPhone, in portrait only', () => {
  expect(appJson.expo.ios.supportsTablet).toBe(false);
  expect(appJson.expo.orientation).toBe('portrait');
});

test('the privacy manifest declares no tracking and the APIs our own Swift calls', () => {
  const manifest = appJson.expo.ios.privacyManifests;
  expect(manifest.NSPrivacyTracking).toBe(false);
  expect(manifest.NSPrivacyAccessedAPITypes).toEqual([
    // MuseChatSession.swift: the chat's id, read by this app only.
    {
      NSPrivacyAccessedAPIType: 'NSPrivacyAccessedAPICategoryUserDefaults',
      NSPrivacyAccessedAPITypeReasons: ['CA92.1'],
    },
    // ExpoMusicageEarModule.swift: systemUptime and mach_absolute_time, to time the sound.
    {
      NSPrivacyAccessedAPIType: 'NSPrivacyAccessedAPICategorySystemBootTime',
      NSPrivacyAccessedAPITypeReasons: ['35F9.1'],
    },
  ]);
});

test('eas.json has a development client profile with internal distribution', () => {
  expect(easJson.build.development).toEqual({ developmentClient: true, distribution: 'internal' });
  expect(easJson.build.preview).toEqual({ distribution: 'internal' });
  expect(easJson.build.production).toEqual({});
  expect(easJson.cli.appVersionSource).toBe('remote');
});

test('expo-dev-client is a dependency and Expo Go keeps a start script', () => {
  expect(packageJson.dependencies['expo-dev-client']).toMatch(/^~57\./);
  expect(packageJson.scripts['start:go']).toBe('expo start --go');
});
