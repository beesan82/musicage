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
const PREVIEW_OFF = { previewMaster: false, previewMode: false, bridgeToken: '', museMode: false };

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
    await saveSettings({ autoRecognize: true, pattern: 'auto', intensity: 'normal', ...PREVIEW_OFF });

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
    await saveSettings({ autoRecognize: false, pattern: 'auto', intensity: 'normal', ...PREVIEW_OFF });
    const written = mockFile.write.mock.calls[0][0] as string;
    mockFile.text.mockResolvedValue(written);
    expect(await loadSettings()).toEqual({ autoRecognize: false, pattern: 'auto', intensity: 'normal', ...PREVIEW_OFF });
  });

  test('round-trips every pattern choice', async () => {
    for (const { value } of PATTERN_OPTIONS) {
      mockFile.write.mockClear();
      await saveSettings({ autoRecognize: true, pattern: value, intensity: 'normal', ...PREVIEW_OFF });
      mockFile.text.mockResolvedValue(mockFile.write.mock.calls[0][0] as string);
      expect(await loadSettings()).toEqual({ autoRecognize: true, pattern: value, intensity: 'normal', ...PREVIEW_OFF });
    }
  });

  test('a missing or unknown pattern is `auto`, and keeps the other setting', async () => {
    for (const stored of ['{"autoRecognize":false}', '{"autoRecognize":false,"pattern":"curtain"}']) {
      mockFile.text.mockResolvedValue(stored);
      expect(await loadSettings()).toEqual({ autoRecognize: false, pattern: 'auto', intensity: 'normal', ...PREVIEW_OFF });
    }
  });

  test('the intensity is `normal` by default, and every one round-trips', async () => {
    expect(DEFAULT_SETTINGS.intensity).toBe('normal');
    expect(INTENSITY_OPTIONS.map(({ value }) => value)).toEqual(['subtle', 'normal', 'bold']);
    for (const { value } of INTENSITY_OPTIONS) {
      mockFile.write.mockClear();
      await saveSettings({ autoRecognize: true, pattern: 'fog', intensity: value, ...PREVIEW_OFF });
      mockFile.text.mockResolvedValue(mockFile.write.mock.calls[0][0] as string);
      expect(await loadSettings()).toEqual({ autoRecognize: true, pattern: 'fog', intensity: value, ...PREVIEW_OFF });
    }
  });

  test('a missing or unknown intensity is `normal`, and keeps the other settings', async () => {
    const others = '"autoRecognize":false,"pattern":"snow"';
    for (const stored of [`{${others}}`, `{${others},"intensity":"loud"}`, `{${others},"intensity":2}`]) {
      mockFile.text.mockResolvedValue(stored);
      expect(await loadSettings()).toEqual({ autoRecognize: false, pattern: 'snow', intensity: 'normal', ...PREVIEW_OFF });
    }
    mockFile.text.mockResolvedValue('{"autoRecognize":"yes","pattern":"curtain","intensity":"bold"}');
    expect(await loadSettings()).toEqual({ autoRecognize: true, pattern: 'auto', intensity: 'bold', ...PREVIEW_OFF });
  });

  test('the preview mode is off without a token by default, and both round-trip', async () => {
    expect(DEFAULT_SETTINGS).toMatchObject(PREVIEW_OFF);
    const stored = { ...DEFAULT_SETTINGS, previewMode: true, bridgeToken: 'fake-token' };
    await saveSettings(stored);
    mockFile.text.mockResolvedValue(mockFile.write.mock.calls[0][0] as string);
    expect(await loadSettings()).toEqual(stored);
  });

  test('a broken preview setting falls back on its own, and a token loses its spaces', async () => {
    mockFile.text.mockResolvedValue('{"pattern":"snow","previewMode":"yes","bridgeToken":7}');
    expect(await loadSettings()).toEqual({ ...DEFAULT_SETTINGS, pattern: 'snow' });
    mockFile.text.mockResolvedValue('{"previewMode":true,"bridgeToken":" fake-token\\n"}');
    expect(await loadSettings()).toEqual({
      ...DEFAULT_SETTINGS,
      previewMaster: true,
      previewMode: true,
      bridgeToken: 'fake-token',
    });
  });

  test.each([
    ['Decisions on', { previewMode: true, museMode: false }, true],
    ['Muse on', { previewMode: false, museMode: true }, true],
    ['both on', { previewMode: true, museMode: true }, true],
    ['both off', { previewMode: false, museMode: false }, false],
  ])('a file from before the preview switch, %s: nothing stored is lost', async (_name, modes, previewMaster) => {
    const old = { autoRecognize: false, pattern: 'snow', intensity: 'bold', bridgeToken: 'fake-token', ...modes };
    for (const file of [old, { ...old, previewMaster: 'yes' }]) {
      mockFile.text.mockResolvedValue(JSON.stringify(file));
      expect(await loadSettings()).toEqual({ ...old, previewMaster });
    }
  });

  test('the preview switch off keeps what is under it, over a restart', async () => {
    const stored = {
      ...DEFAULT_SETTINGS,
      previewMaster: false,
      previewMode: true,
      bridgeToken: 'fake-token',
      museMode: true,
    };
    await saveSettings(stored);
    mockFile.text.mockResolvedValue(mockFile.write.mock.calls[0]?.[0]);
    expect(await loadSettings()).toEqual(stored);
  });

  test('the Muse staging is off by default, round-trips, and falls back on its own', async () => {
    const stored = { ...DEFAULT_SETTINGS, museMode: true };
    await saveSettings(stored);
    mockFile.text.mockResolvedValue(mockFile.write.mock.calls[0]?.[0]);
    expect(await loadSettings()).toEqual(stored);
    mockFile.text.mockResolvedValue('{"pattern":"snow","museMode":1}');
    expect(await loadSettings()).toEqual({ ...DEFAULT_SETTINGS, pattern: 'snow' });
  });

  test('saveSettings creates a missing file and returns true', async () => {
    mockFile.exists = false;
    expect(await saveSettings({ autoRecognize: true, pattern: 'auto', intensity: 'normal', ...PREVIEW_OFF })).toBe(true);
    expect(mockFile.create).toHaveBeenCalledTimes(1);
    expect(mockFile.write).toHaveBeenCalledTimes(1);
  });

  test('saveSettings does not create an existing file', async () => {
    mockFile.exists = true;
    await saveSettings({ autoRecognize: true, pattern: 'auto', intensity: 'normal', ...PREVIEW_OFF });
    expect(mockFile.create).not.toHaveBeenCalled();
  });

  test('saveSettings resolves false when write throws', async () => {
    mockFile.write.mockImplementation(() => {
      throw new Error('disk');
    });
    expect(await saveSettings({ autoRecognize: true, pattern: 'auto', intensity: 'normal', ...PREVIEW_OFF })).toBe(false);
    mockFile.write.mockReset();
  });
});
