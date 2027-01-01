import { NATIVE_EVENTS, NATIVE_FUNCTIONS, NATIVE_MODULE_CLASS, NATIVE_MODULE_NAME } from '../types';

// The app's tsconfig has no Node types, hence the typed require (same as the ear's).
const { existsSync, readdirSync, readFileSync } = require('fs') as {
  existsSync(path: string): boolean;
  readdirSync(path: string): string[];
  readFileSync(path: string, encoding: 'utf8'): string;
};
const MODULE_ROOT = `${(process as unknown as { cwd(): string }).cwd()}/modules/expo-musicage-muse`;
const CONFIG = `${MODULE_ROOT}/expo-module.config.json`;
const MODULE_SOURCE = `${MODULE_ROOT}/ios/${NATIVE_MODULE_CLASS}.swift`;

const hasConfig = existsSync(CONFIG);
const hasSwift = existsSync(MODULE_SOURCE);

test('the module is linked only together with its Swift source', () => {
  expect(hasConfig).toBe(hasSwift);
});

// Skipped, and reported as skipped, until the Swift port is in the repository.
(hasSwift ? describe : describe.skip)('the Swift module (not ported yet when skipped)', () => {
  const ios = (file: string) => readFileSync(`${MODULE_ROOT}/ios/${file}`, 'utf8');

  test('declares exactly the JS contract', () => {
    const src = ios(`${NATIVE_MODULE_CLASS}.swift`);
    expect(src).toContain(`Name("${NATIVE_MODULE_NAME}")`);
    expect(src).toContain(`Events(${NATIVE_EVENTS.map((e) => `"${e}"`).join(', ')})`);
    const declared = [...src.matchAll(/(?:Async)?Function\("(\w+)"\)/g)].map((match) => match[1]);
    expect(declared.sort()).toEqual([...NATIVE_FUNCTIONS].sort());
  });

  test('the config targets apple only and names the module class', () => {
    expect(JSON.parse(readFileSync(CONFIG, 'utf8'))).toEqual({
      platforms: ['apple'],
      apple: { modules: [NATIVE_MODULE_CLASS] },
    });
  });

  test('nothing is printed to the log', () => {
    for (const file of readdirSync(`${MODULE_ROOT}/ios`).filter((name) => name.endsWith('.swift'))) {
      expect(ios(file)).not.toMatch(/\b(print|NSLog|os_log|debugPrint)\(/);
    }
  });
});
