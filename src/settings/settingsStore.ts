import { File, Paths } from 'expo-file-system';

import { isPatternChoice } from '../visualizer/patternChoice';
import type { PatternChoice } from '../visualizer/patternChoice';
import { cleanToken } from './bridgeToken';
import { DEFAULT_INTENSITY, isIntensity } from './intensity';
import type { Intensity } from './intensity';

export interface Settings {
  autoRecognize: boolean;
  /** The back pattern: drawn for each song (`auto`), or always this one. */
  pattern: PatternChoice;
  /** How strongly the back and the type move (`normal`: as before the setting). */
  intensity: Intensity;
  /**
   * The preview mode as a whole. Off, neither `previewMode` nor `museMode` is
   * in effect and their settings are not shown; both keep their own value.
   */
  previewMaster: boolean;
  /** Decisions chooses the background (design spec §11). The key is older than `previewMaster`. */
  previewMode: boolean;
  /**
   * The owner's token for the Decisions bridge; empty when there is none. A
   * secret: never print or log it, the sheet only says whether it is stored.
   */
  bridgeToken: string;
  /** Muse stages each song (design spec §12). Its token and pairing are in the Keychain, never here. */
  museMode: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  autoRecognize: true,
  pattern: 'auto',
  intensity: DEFAULT_INTENSITY,
  previewMaster: false,
  previewMode: false,
  bridgeToken: '',
  museMode: false,
};

function settingsFile(): File {
  return new File(Paths.document, 'musicage-settings.json');
}

export async function loadSettings(): Promise<Settings> {
  try {
    const file = settingsFile();
    if (!file.exists) return DEFAULT_SETTINGS;
    const parsed: unknown = JSON.parse(await file.text());
    if (!parsed || typeof parsed !== 'object') return DEFAULT_SETTINGS;
    // Each setting falls back on its own: a file from before `pattern` or
    // `intensity`, or a pattern this build no longer has, must not lose the
    // others.
    const { autoRecognize, pattern, intensity, previewMaster, previewMode, bridgeToken, museMode } =
      parsed as Partial<Record<keyof Settings, unknown>>;
    return {
      autoRecognize: typeof autoRecognize === 'boolean' ? autoRecognize : DEFAULT_SETTINGS.autoRecognize,
      pattern: isPatternChoice(pattern) ? pattern : DEFAULT_SETTINGS.pattern,
      intensity: isIntensity(intensity) ? intensity : DEFAULT_SETTINGS.intensity,
      // A file from before `previewMaster`: what was on stays on, and in sight.
      previewMaster:
        typeof previewMaster === 'boolean' ? previewMaster : previewMode === true || museMode === true,
      previewMode: typeof previewMode === 'boolean' ? previewMode : DEFAULT_SETTINGS.previewMode,
      bridgeToken: typeof bridgeToken === 'string' ? cleanToken(bridgeToken) : DEFAULT_SETTINGS.bridgeToken,
      museMode: typeof museMode === 'boolean' ? museMode : DEFAULT_SETTINGS.museMode,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export async function saveSettings(s: Settings): Promise<boolean> {
  try {
    const file = settingsFile();
    if (!file.exists) file.create();
    file.write(JSON.stringify(s));
    return true;
  } catch {
    return false;
  }
}
