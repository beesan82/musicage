import type { Track } from './types';

const LRCLIB_GET_ENDPOINT = 'https://lrclib.net/api/get';
const LRCLIB_SEARCH_ENDPOINT = 'https://lrclib.net/api/search';
const LRCLIB_CLIENT = 'MUSICAGE/1.0';

/**
 * When the recognizer knows the track's length, a search candidate counts as
 * the same recording only within this much of it (a live take or an edit of
 * the same title would otherwise be synced to the wrong clock).
 */
export const SEARCH_DURATION_TOLERANCE_MS = 3_000;

/**
 * Lyrics count as Japanese from this share of kana and kanji among their
 * letters (see japaneseRatio). Low on purpose: a Japanese song may be mostly
 * English, while a romaji transcription has next to none.
 */
export const JAPANESE_RATIO_MIN = 0.1;

export interface LrclibLyricsRecord {
  recordId: number | null;
  instrumental: boolean;
  syncedLyrics: string | null;
  plainLyrics: string | null;
}

/** One hit of /api/search (or the /api/get match): the record plus what it was filed under. */
export interface LrclibSearchCandidate {
  record: LrclibLyricsRecord;
  trackName: string;
  artistName: string;
  durationMs: number | null;
}

export type LrclibRequestErrorKind = 'aborted' | 'http' | 'malformed' | 'network' | 'rate_limited';

export class LrclibRequestError extends Error {
  readonly kind: LrclibRequestErrorKind;
  readonly retryAfterSeconds: number | null;

  constructor(kind: LrclibRequestErrorKind, retryAfterSeconds: number | null = null) {
    super(
      {
        aborted: 'Lyrics request was cancelled.',
        http: 'Lyrics request failed.',
        malformed: 'Lyrics response was invalid.',
        network: 'Lyrics request could not be completed.',
        rate_limited: 'Lyrics service is temporarily rate limited.',
      }[kind],
    );
    this.name = 'LrclibRequestError';
    this.kind = kind;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isAbort(error: unknown, signal: AbortSignal | undefined): boolean {
  return signal?.aborted === true || (error instanceof Error && error.name === 'AbortError');
}

function nullableString(value: unknown): string | null | undefined {
  return value === undefined || value === null || typeof value === 'string' ? value : undefined;
}

function nullableRecordId(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function parseRetryAfter(headers: Headers): number | null {
  const value = headers.get('Retry-After');
  const seconds = value ? Number(value) : NaN;

  return Number.isFinite(seconds) && seconds > 0 ? seconds : null;
}

function buildLookupUrl(track: Track): string {
  const params = new URLSearchParams({
    track_name: track.title,
    artist_name: track.artist,
  });

  if (track.album) {
    params.set('album_name', track.album);
  }

  return `${LRCLIB_GET_ENDPOINT}?${params.toString()}`;
}

/** The search sends the same two names and nothing else (no audio, no ids). */
function buildSearchUrl(track: Track): string {
  const params = new URLSearchParams({ track_name: track.title });
  if (track.artist.trim() !== '') {
    params.set('artist_name', track.artist);
  }
  return `${LRCLIB_SEARCH_ENDPOINT}?${params.toString()}`;
}

/** The free-text search: the same two names in one query, which also reaches misfiled records. */
function buildFreeTextSearchUrl(track: Track): string {
  const params = new URLSearchParams({ q: `${track.title.trim()} ${track.artist.trim()}` });
  return `${LRCLIB_SEARCH_ENDPOINT}?${params.toString()}`;
}

function toLyricsRecord(payload: unknown): LrclibLyricsRecord | null {
  if (!isRecord(payload) || typeof payload.instrumental !== 'boolean') {
    return null;
  }

  const syncedLyrics = nullableString(payload.syncedLyrics);
  const plainLyrics = nullableString(payload.plainLyrics);

  if (syncedLyrics === undefined || plainLyrics === undefined) {
    return null;
  }

  return {
    recordId: nullableRecordId(payload.id),
    instrumental: payload.instrumental,
    syncedLyrics,
    plainLyrics,
  };
}

/** A payload entry as a candidate; null when it is not a lyrics record (a search skips it). */
function toSearchCandidate(payload: unknown): LrclibSearchCandidate | null {
  const record = toLyricsRecord(payload);
  if (record === null || !isRecord(payload)) return null;
  const duration = payload.duration;
  return {
    record,
    trackName: typeof payload.trackName === 'string' ? payload.trackName : '',
    artistName: typeof payload.artistName === 'string' ? payload.artistName : '',
    durationMs:
      typeof duration === 'number' && Number.isFinite(duration) && duration > 0 ? duration * 1_000 : null,
  };
}

/**
 * A name as LRCLIB and ShazamKit might each spell it: compatibility forms
 * folded (full-width to ASCII, ligatures), lower case, a bracketed suffix
 * such as "(Remastered)" dropped unless the whole name is the bracket, and
 * every space, punctuation and symbol removed. Scripts are not transliterated:
 * an artist filed in katakana does not match one filed in Latin letters.
 */
export function normalizeName(name: string): string {
  const folded = name.normalize('NFKC').toLowerCase();
  const unbracketed = folded.replace(/\s*[(\[（【][^)\]）】]*[)\]）】]/gu, '');
  return (unbracketed.trim() === '' ? folded : unbracketed).replace(/[\s\p{P}\p{S}]+/gu, '');
}

/** One song by its names, however they are spelled (normalizeName); a name of symbols only stands as it is. */
export function nameKey({ title, artist }: Pick<Track, 'title' | 'artist'>): string {
  return [title, artist].map((name) => normalizeName(name) || name.trim()).join('/');
}

/** Whether the hit's normalised title and artist both equal the track's; a blank title equals nothing. */
function hasSameNames(track: Track, candidate: LrclibSearchCandidate): boolean {
  const title = normalizeName(track.title);
  return (
    title !== '' &&
    normalizeName(candidate.trackName) === title &&
    normalizeName(candidate.artistName) === normalizeName(track.artist)
  );
}

const PLAIN_RANK = 2;

/** What a record is worth to the stage: synced lines first, then text, then an instrumental mark. */
function lyricsRank(record: LrclibLyricsRecord): number {
  if (!record.instrumental && (record.syncedLyrics ?? '').trim() !== '') return 3;
  if (!record.instrumental && (record.plainLyrics ?? '').trim() !== '') return PLAIN_RANK;
  if (record.instrumental) return 1;
  return 0;
}

// Explicit ranges rather than \p{Script=…}, which Hermes is not known to support.
const KANA = /[\u3041-\u3096\u309d-\u309f\u30a1-\u30fa\u30fc-\u30ff\uff66-\uff9f]/gu;
const KANJI = /[\u3005\u3006\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\u{20000}-\u{323af}]/gu;
const LETTER = /\p{L}/gu;
/** Time tags and metadata tags ("[00:01.00]", "[ar:…]"), and section marks such as "[Chorus]". */
const BRACKET_TAG = /\[[^\]\n]*\]/gu;

function countMatches(text: string, pattern: RegExp): number {
  return text.match(pattern)?.length ?? 0;
}

/**
 * The share (0 to 1) of kana and kanji among the letters of the lyrics the
 * stage would show: the synced lines, else the plain text. Bracketed tags,
 * digits, punctuation and spaces are left out. Text without a single kana is 0,
 * so a Chinese translation does not pass for the Japanese original.
 */
export function japaneseRatio(record: LrclibLyricsRecord): number {
  const synced = record.syncedLyrics ?? '';
  const text = (synced.trim() !== '' ? synced : (record.plainLyrics ?? '')).replace(BRACKET_TAG, '');
  const kana = countMatches(text, KANA);
  if (kana === 0) return 0;
  return (kana + countMatches(text, KANJI)) / countMatches(text, LETTER);
}

/**
 * The one search hit to treat as this track's record, or null.
 * - With the track's length known: the hit nearest in length, within
 *   SEARCH_DURATION_TOLERANCE_MS; none in range means none at all (a same-named
 *   hit of another length is another recording, and syncing to it would fake a sync).
 * - Without a length: the hits whose normalised title and artist both equal
 *   the track's.
 * Ties go to the hit with synced lyrics, then plain text, then an
 * instrumental mark; then to the one with the higher japaneseRatio (LRCLIB
 * often holds a romaji transcription next to the original); then search order.
 * Hits with no lyrics and no instrumental mark never count. `namesFit` is the
 * names' rule without a length, for a search whose hits were held to another one.
 */
export function pickSearchCandidate(
  track: Track,
  candidates: readonly LrclibSearchCandidate[],
  namesFit: (track: Track, candidate: LrclibSearchCandidate) => boolean = hasSameNames,
): LrclibLyricsRecord | null {
  const usable = candidates
    .map((candidate, order) => ({
      candidate,
      order,
      rank: lyricsRank(candidate.record),
      japanese: japaneseRatio(candidate.record),
    }))
    .filter((c) => c.rank > 0);
  if (usable.length === 0) return null;

  const duration = knownDurationMs(track);
  if (duration !== null) {
    const inRange = usable
      .filter((c) => c.candidate.durationMs !== null)
      .map((c) => ({ ...c, distance: Math.abs((c.candidate.durationMs as number) - duration) }))
      .filter((c) => c.distance <= SEARCH_DURATION_TOLERANCE_MS)
      .sort(
        (a, b) => a.distance - b.distance || b.rank - a.rank || b.japanese - a.japanese || a.order - b.order,
      );
    return inRange[0]?.candidate.record ?? null;
  }

  const named = usable
    .filter((c) => namesFit(track, c.candidate))
    .sort((a, b) => b.rank - a.rank || b.japanese - a.japanese || a.order - b.order);
  return named[0]?.candidate.record ?? null;
}

const NOT_FOUND = Symbol('lrclib-not-found');

/** One GET with the client header; 404 is NOT_FOUND, every other failure an LrclibRequestError. */
async function requestJson(
  url: string,
  fetchImpl: typeof fetch,
  signal: AbortSignal | undefined,
): Promise<unknown | typeof NOT_FOUND> {
  let response: Response;

  try {
    response = await fetchImpl(url, {
      headers: { 'Lrclib-Client': LRCLIB_CLIENT },
      signal,
    });
  } catch (error) {
    throw new LrclibRequestError(isAbort(error, signal) ? 'aborted' : 'network');
  }

  if (response.status === 404) {
    return NOT_FOUND;
  }

  if (response.status === 429) {
    throw new LrclibRequestError('rate_limited', parseRetryAfter(response.headers));
  }

  if (!response.ok) {
    throw new LrclibRequestError('http');
  }

  try {
    return await response.json();
  } catch (error) {
    throw new LrclibRequestError(isAbort(error, signal) ? 'aborted' : 'malformed');
  }
}

/** The lyrics records one /api/search request returns. */
async function fetchSearchCandidates(
  url: string,
  fetchImpl: typeof fetch,
  signal: AbortSignal | undefined,
): Promise<LrclibSearchCandidate[]> {
  const payload = await requestJson(url, fetchImpl, signal);
  if (payload === NOT_FOUND) return [];
  if (!Array.isArray(payload)) {
    throw new LrclibRequestError('malformed');
  }

  return payload.map(toSearchCandidate).filter((c): c is LrclibSearchCandidate => c !== null);
}

/**
 * /api/search for the track, resolved to one record by pickSearchCandidate,
 * or null when nothing fits. A blank title is never sent. Errors mean the same
 * as for the exact lookup.
 */
export async function searchLrclib(
  track: Track,
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<LrclibLyricsRecord | null> {
  if (track.title.trim() === '') return null;
  return pickSearchCandidate(track, await fetchSearchCandidates(buildSearchUrl(track), fetchImpl, signal));
}

/**
 * Whether a hit of the free-text search is filed under the track's names,
 * compared as normalizeName spells them. Its title must be the track's, or hold
 * the title and the artist both ("Title - Artist"); its artist must contain the
 * track's or be contained in it ("Title-Artist", "Artist feat. Guest"). A title
 * that merely contains the track's is another song ("Title II"). A blank name
 * on either side matches nothing.
 */
function isFiledUnder(track: Track, candidate: LrclibSearchCandidate): boolean {
  const title = normalizeName(track.title);
  const artist = normalizeName(track.artist);
  const filedTitle = normalizeName(candidate.trackName);
  const filedArtist = normalizeName(candidate.artistName);
  if (title === '' || artist === '' || filedArtist === '') return false;

  // The title is taken out first, so that one name cannot stand for both.
  const titleFits =
    filedTitle === title || (filedTitle.includes(title) && filedTitle.replace(title, '').includes(artist));
  return titleFits && (filedArtist.includes(artist) || artist.includes(filedArtist));
}

/**
 * For a track the exact lookup has no record of: the title and artist search,
 * and only if that finds nothing either, the free-text one. A free-text hit
 * must be filed under the track's names (isFiledUnder), also where the length
 * is known, since that search answers with other songs too; among those that
 * are, pickSearchCandidate's order decides. Without an artist it is not sent.
 * A search that fails is passed on: it is no proof that there are no lyrics.
 */
async function findBySearch(
  track: Track,
  fetchImpl: typeof fetch,
  signal: AbortSignal | undefined,
): Promise<LrclibLyricsRecord | null> {
  const byField = await searchLrclib(track, fetchImpl, signal);
  if (byField !== null) return byField;
  if (normalizeName(track.title) === '' || normalizeName(track.artist) === '') return null;
  const byText = await fetchSearchCandidates(buildFreeTextSearchUrl(track), fetchImpl, signal);
  return pickSearchCandidate(
    track,
    byText.filter((candidate) => isFiledUnder(track, candidate)),
    () => true,
  );
}

/** A rescue search's hits; a failed one has none, and only a cancelled one is passed on. */
async function fetchRescueCandidates(
  url: string,
  fetchImpl: typeof fetch,
  signal: AbortSignal | undefined,
): Promise<LrclibSearchCandidate[]> {
  try {
    return await fetchSearchCandidates(url, fetchImpl, signal);
  } catch (error) {
    if (error instanceof LrclibRequestError && error.kind !== 'aborted') return [];
    throw error;
  }
}

/**
 * The exact match, or the Japanese version of it when the match has lyrics that
 * are not Japanese and a search holds one worth at least as much to the stage
 * (synced lines are never traded for plain text). A match already in Japanese,
 * or without lyrics, costs no request.
 *
 * Two searches run side by side: by title and artist, and by free text, which
 * finds records whose names are filed in the wrong fields. Without an artist
 * the free text would be the title alone, with nothing to tell another
 * artist's song by, so it is not sent.
 *
 * Every hit within SEARCH_DURATION_TOLERANCE_MS of the track's length (the exact
 * match's when the recognizer reported none) counts as the same recording, so
 * nearness never decides against a Japanese version: among them synced lines
 * come first, then the nearest length, then the higher japaneseRatio, then
 * search order. Names must fit; only a hit of the title and artist search may
 * go by the track's own length alone, as in pickSearchCandidate.
 */
async function preferJapaneseVersion(
  track: Track,
  exact: LrclibSearchCandidate,
  fetchImpl: typeof fetch,
  signal: AbortSignal | undefined,
): Promise<LrclibLyricsRecord> {
  const exactRank = lyricsRank(exact.record);
  if (exactRank < PLAIN_RANK || japaneseRatio(exact.record) >= JAPANESE_RATIO_MIN) return exact.record;
  if (track.title.trim() === '') return exact.record;

  const [byField, byText] = await Promise.all([
    fetchRescueCandidates(buildSearchUrl(track), fetchImpl, signal),
    normalizeName(track.artist) === ''
      ? Promise.resolve<LrclibSearchCandidate[]>([])
      : fetchRescueCandidates(buildFreeTextSearchUrl(track), fetchImpl, signal),
  ]);

  const trackDuration = knownDurationMs(track);
  const duration = trackDuration ?? exact.durationMs;
  const seen = new Set<number>();
  const japanese = [
    ...byField.filter((c) => trackDuration !== null || hasSameNames(track, c) || isFiledUnder(track, c)),
    ...byText.filter((c) => isFiledUnder(track, c)),
  ]
    .filter(({ record: { recordId } }) => {
      if (recordId === null) return true;
      if (seen.has(recordId)) return false;
      seen.add(recordId);
      return true;
    })
    .map(({ record, durationMs }, order) => ({
      record,
      order,
      rank: lyricsRank(record),
      japanese: japaneseRatio(record),
      distance: duration === null ? 0 : durationMs === null ? Infinity : Math.abs(durationMs - duration),
    }))
    .filter(
      (c) =>
        c.rank >= exactRank &&
        c.japanese >= JAPANESE_RATIO_MIN &&
        c.distance <= SEARCH_DURATION_TOLERANCE_MS,
    )
    .sort((a, b) => b.rank - a.rank || a.distance - b.distance || b.japanese - a.japanese || a.order - b.order);
  return japanese[0]?.record ?? exact.record;
}

/** The track's known length in ms, or null when the recognizer reported none. */
function knownDurationMs(track: Track): number | null {
  const duration = track.durationMs ?? null;
  return duration !== null && Number.isFinite(duration) && duration > 0 ? duration : null;
}

/**
 * True when both lengths are known and differ by more than the tolerance: the
 * exact lookup matched the names (and album) of another recording.
 */
function lengthDisagrees(track: Track, payload: unknown): boolean {
  const known = knownDurationMs(track);
  if (known === null || !isRecord(payload)) return false;
  const duration = payload.duration;
  if (typeof duration !== 'number' || !Number.isFinite(duration) || duration <= 0) return false;
  return Math.abs(duration * 1_000 - known) > SEARCH_DURATION_TOLERANCE_MS;
}

/**
 * The track's lyrics record: the exact /api/get match, else (LRCLIB may have
 * the song under another album) the exact match without the album, else the
 * best /api/search hit (see findBySearch), else null (lyrics unavailable).
 * Each step is a request only when the one before found nothing.
 * With the track's length known, an exact match whose own length is more than
 * SEARCH_DURATION_TOLERANCE_MS away is another recording filed under the same
 * names: it is passed over for the search, which applies the same rule. (An
 * exact match that reports no length is taken: nothing contradicts it.) The
 * length is only compared here; it is never sent. An exact match in romaji
 * gives way to a Japanese version (see preferJapaneseVersion).
 */
export async function lookupLrclib(
  track: Track,
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<LrclibLyricsRecord | null> {
  let payload = await requestJson(buildLookupUrl(track), fetchImpl, signal);

  if (payload === NOT_FOUND && track.album) {
    payload = await requestJson(buildLookupUrl({ ...track, album: null }), fetchImpl, signal);
  }
  if (payload === NOT_FOUND) {
    return findBySearch(track, fetchImpl, signal);
  }

  const exact = toSearchCandidate(payload);

  if (!exact) {
    throw new LrclibRequestError('malformed');
  }

  if (lengthDisagrees(track, payload)) {
    return findBySearch(track, fetchImpl, signal);
  }

  return preferJapaneseVersion(track, exact, fetchImpl, signal);
}
