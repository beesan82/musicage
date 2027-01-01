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

/** The kept score; null without one, or when it no longer passes the check. */
export async function loadMuseScore(songKey: string): Promise<MuseScore | null> {
  try {
    const file = scoreFile(songKey);
    if (!file.exists) return null;
    const outcome = readScore(JSON.parse(await file.text()));
    return outcome.ok ? outcome.score : null;
  } catch {
    return null;
  }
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
