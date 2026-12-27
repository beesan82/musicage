const mockFile = { exists: true, text: jest.fn(), write: jest.fn(), create: jest.fn() };

jest.mock('expo-file-system', () => ({
  File: jest.fn(() => mockFile),
  Paths: { document: 'doc' },
}));

import { File } from 'expo-file-system';

import { PATTERN_OPTIONS } from '../../visualizer/patternChoice';
import { INTENSITY_OPTIONS } from '../intensity';
import { DEFAULT_SETTINGS,loadSettings, saveSettings } from '../settingsStore';

const FileMock = File as unknown as jest.Mock;

beforeEach(() => {
  mockFile.exists = true;
  mockFile.text.mockReset();
  mockFile.write.mockReset();
  mockFile.create.mockReset();
  FileMock.mockClear();
});

describe('settingsStore', () => {
  test('reads and writes one file, musicage-settings.json in the document directory', async () => {
    mockFile.text.mockResolvedValue('{"autoRecognize":false}');
    await loadSettings();
    await saveSettings({ autoRecognize: true, pattern: 'auto', intensity: 'normal' });

    expect(FileMock).toHaveBeenCalledTimes(2);
    for (const call of FileMock.mock.calls) {
      expect(call).toEqual(['doc', 'musicage-settings.json']);
    }
  });

  test('returns defaults when the file is missing or malformed', async () => {
    mockFile.exists = false;
    expect(await loadSettings()).toEqual(DEFAULT_SETTINGS);

    mockFile.exists = true;
    mockFile.text.mockResolvedValue('{not json');
    expect(await loadSettings()).toEqual(DEFAULT_SETTINGS);

    mockFile.text.mockResolvedValue('{"autoRecognize":"yes"}');
    expect(await loadSettings()).toEqual(DEFAULT_SETTINGS);

    mockFile.text.mockRejectedValue(new Error('io'));
    expect(await loadSettings()).toEqual(DEFAULT_SETTINGS);
  });

  test('round-trips autoRecognize', async () => {
    await saveSettings({ autoRecognize: false, pattern: 'auto', intensity: 'normal' });
    const written = mockFile.write.mock.calls[0][0] as string;
    mockFile.text.mockResolvedValue(written);
    expect(await loadSettings()).toEqual({ autoRecognize: false, pattern: 'auto', intensity: 'normal' });
  });

  test('round-trips every pattern choice', async () => {
    for (const { value } of PATTERN_OPTIONS) {
      mockFile.write.mockClear();
      await saveSettings({ autoRecognize: true, pattern: value, intensity: 'normal' });
      mockFile.text.mockResolvedValue(mockFile.write.mock.calls[0][0] as string);
      expect(await loadSettings()).toEqual({ autoRecognize: true, pattern: value, intensity: 'normal' });
    }
  });

  test('a missing or unknown pattern is `auto`, and keeps the other setting', async () => {
    for (const stored of ['{"autoRecognize":false}', '{"autoRecognize":false,"pattern":"curtain"}']) {
      mockFile.text.mockResolvedValue(stored);
      expect(await loadSettings()).toEqual({ autoRecognize: false, pattern: 'auto', intensity: 'normal' });
    }
  });

  test('the intensity is `normal` by default, and every one round-trips', async () => {
    expect(DEFAULT_SETTINGS.intensity).toBe('normal');
    expect(INTENSITY_OPTIONS.map(({ value }) => value)).toEqual(['subtle', 'normal', 'bold']);
    for (const { value } of INTENSITY_OPTIONS) {
      mockFile.write.mockClear();
      await saveSettings({ autoRecognize: true, pattern: 'fog', intensity: value });
      mockFile.text.mockResolvedValue(mockFile.write.mock.calls[0][0] as string);
      expect(await loadSettings()).toEqual({ autoRecognize: true, pattern: 'fog', intensity: value });
    }
  });

  test('a missing or unknown intensity is `normal`, and keeps the other settings', async () => {
    const others = '"autoRecognize":false,"pattern":"snow"';
    for (const stored of [`{${others}}`, `{${others},"intensity":"loud"}`, `{${others},"intensity":2}`]) {
      mockFile.text.mockResolvedValue(stored);
      expect(await loadSettings()).toEqual({ autoRecognize: false, pattern: 'snow', intensity: 'normal' });
    }
    mockFile.text.mockResolvedValue('{"autoRecognize":"yes","pattern":"curtain","intensity":"bold"}');
    expect(await loadSettings()).toEqual({ autoRecognize: true, pattern: 'auto', intensity: 'bold' });
  });

  test('saveSettings creates a missing file and returns true', async () => {
    mockFile.exists = false;
    expect(await saveSettings({ autoRecognize: true, pattern: 'auto', intensity: 'normal' })).toBe(true);
    expect(mockFile.create).toHaveBeenCalledTimes(1);
    expect(mockFile.write).toHaveBeenCalledTimes(1);
  });

  test('saveSettings does not create an existing file', async () => {
    mockFile.exists = true;
    await saveSettings({ autoRecognize: true, pattern: 'auto', intensity: 'normal' });
    expect(mockFile.create).not.toHaveBeenCalled();
  });

  test('saveSettings resolves false when write throws', async () => {
    mockFile.write.mockImplementation(() => {
      throw new Error('disk');
    });
    expect(await saveSettings({ autoRecognize: true, pattern: 'auto', intensity: 'normal' })).toBe(false);
    mockFile.write.mockReset();
  });
});
