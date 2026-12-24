import { File, Paths } from 'expo-file-system';

import { isPatternChoice } from '../visualizer/patternChoice';
import type { PatternChoice } from '../visualizer/patternChoice';

export interface Settings {
  autoRecognize: boolean;
  /** The back pattern: drawn for each song (`auto`), or always this one. */
  pattern: PatternChoice;
}

export const DEFAULT_SETTINGS: Settings = { autoRecognize: true, pattern: 'auto' };

function settingsFile(): File {
  return new File(Paths.document, 'musicage-settings.json');
}

export async function loadSettings(): Promise<Settings> {
  try {
    const file = settingsFile();
    if (!file.exists) return DEFAULT_SETTINGS;
    const parsed: unknown = JSON.parse(await file.text());
    if (!parsed || typeof parsed !== 'object') return DEFAULT_SETTINGS;
    // Each setting falls back on its own: a file from before `pattern`, or a
    // pattern this build no longer has, must not lose the others.
    const { autoRecognize, pattern } = parsed as Partial<Record<keyof Settings, unknown>>;
    return {
      autoRecognize: typeof autoRecognize === 'boolean' ? autoRecognize : DEFAULT_SETTINGS.autoRecognize,
      pattern: isPatternChoice(pattern) ? pattern : DEFAULT_SETTINGS.pattern,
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
