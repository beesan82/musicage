import { File, Paths } from 'expo-file-system';

import { fnv1a } from '../direction/hash';
import type { Track } from '../recognition/types';
import { readScore } from './museScore';
import type { MuseScore } from './museScore';

// The scores the owner kept, one file a song, on the device. A file is named
// by a hash and holds the score alone: no title, no artist, no lyrics.

const normalized = (name: string) => name.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();

/** Title and artist, normalized and hashed: the same song under another ShazamKit id is the same song. */
export function songKeyOf({ title, artist }: Pick<Track, 'title' | 'artist'>): string {
  const name = `${normalized(title)}\n${normalized(artist)}`;
  return [name, `\n${name}`].map((text) => fnv1a(text).toString(16).padStart(8, '0')).join('');
}

function scoreFile(songKey: string): File {
  return new File(Paths.document, `musicage-muse-score-${songKey}.json`);
}

/** Why a kept score is not used. */
export type StoreFailure =
  /** The file cannot be read, or holds no JSON. */
  | 'stored_unreadable'
  /** It does not pass the check (museScore.ts). */
  | 'stored_invalid';

export type StoredScore =
  | { kind: 'none' }
  | { kind: 'ok'; score: MuseScore }
  | { kind: 'refused'; reason: StoreFailure };

/** The kept score, also one of the early form. One that cannot be used says why, and does not pass for none. */
export async function loadMuseScore(songKey: string): Promise<StoredScore> {
  let value: unknown;
  try {
    const file = scoreFile(songKey);
    if (!file.exists) return { kind: 'none' };
    value = JSON.parse(await file.text());
  } catch {
    return { kind: 'refused', reason: 'stored_unreadable' };
  }
  const outcome = readScore(value);
  return outcome.ok ? { kind: 'ok', score: outcome.score } : { kind: 'refused', reason: 'stored_invalid' };
}

export async function saveMuseScore(songKey: string, score: MuseScore): Promise<boolean> {
  try {
    const file = scoreFile(songKey);
    if (!file.exists) file.create();
    file.write(JSON.stringify(score));
    return true;
  } catch {
    return false;
  }
}

export async function deleteMuseScore(songKey: string): Promise<boolean> {
  try {
    const file = scoreFile(songKey);
    if (file.exists) file.delete();
    return true;
  } catch {
    return false;
  }
}
