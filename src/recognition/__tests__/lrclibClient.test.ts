import {
  JAPANESE_RATIO_MIN,
  japaneseRatio,
  LrclibRequestError,
  lookupLrclib,
  normalizeName,
  pickSearchCandidate,
  SEARCH_DURATION_TOLERANCE_MS,
  searchLrclib,
} from '../lrclibClient';
import type { LrclibLyricsRecord, LrclibSearchCandidate } from '../lrclibClient';
import type { Track } from '../types';

const testTrack: Track = {
  trackId: 'sk-1',
  title: 'Test Track',
  artist: 'Test Artist',
  album: 'Test Album',
  artworkUrl: null,
};

function jsonResponse(payload: unknown, status = 200, retryAfter: string | null = null): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: jest.fn().mockReturnValue(retryAfter) },
    json: jest.fn().mockResolvedValue(payload),
  } as unknown as Response;
}

describe('lookupLrclib', () => {
  it('sends track, artist and album only, with the required client header', async () => {
    const fetchMock = jest.fn().mockResolvedValue(
      jsonResponse({
        id: 42,
        instrumental: false,
        syncedLyrics: '[00:01.00]架空の行',
        plainLyrics: '架空の行',
      }),
    );

    await expect(lookupLrclib(testTrack, fetchMock as unknown as typeof fetch)).resolves.toEqual({
      recordId: 42,
      instrumental: false,
      syncedLyrics: '[00:01.00]架空の行',
      plainLyrics: '架空の行',
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0][0])).toContain('track_name=Test+Track');
    expect(String(fetchMock.mock.calls[0][0])).toContain('artist_name=Test+Artist');
    expect(String(fetchMock.mock.calls[0][0])).toContain('album_name=Test+Album');
    expect(String(fetchMock.mock.calls[0][0])).not.toContain('duration=');
    expect(fetchMock.mock.calls[0][1]).toMatchObject({
      headers: { 'Lrclib-Client': 'MUSICAGE/1.0' },
    });
  });

  it('maps LRCLIB 404 on every lookup and search to no record', async () => {
    const fetchMock = jest.fn().mockResolvedValue(jsonResponse({ ignored: true }, 404));

    await expect(lookupLrclib(testTrack, fetchMock as unknown as typeof fetch)).resolves.toBeNull();

    // The exact lookup, the same without the album, then the two searches.
    expect(fetchMock.mock.calls.map(([url]) => String(url))).toEqual([
      'https://lrclib.net/api/get?track_name=Test+Track&artist_name=Test+Artist&album_name=Test+Album',
      'https://lrclib.net/api/get?track_name=Test+Track&artist_name=Test+Artist',
      'https://lrclib.net/api/search?track_name=Test+Track&artist_name=Test+Artist',
      'https://lrclib.net/api/search?q=Test+Track+Test+Artist',
    ]);
  });

  it.each([undefined, 'not-a-number'])(
    'maps an absent or non-numeric LRCLIB id (%p) to null',
    async (id) => {
      const fetchMock = jest.fn().mockResolvedValue(jsonResponse({
        id,
        instrumental: false,
        syncedLyrics: null,
        plainLyrics: '架空の行',
      }));

      await expect(lookupLrclib(testTrack, fetchMock as unknown as typeof fetch)).resolves.toEqual({
        recordId: null,
        instrumental: false,
        syncedLyrics: null,
        plainLyrics: '架空の行',
      });
    },
  );

  it('maps LRCLIB 429 to a non-retried rate-limit error with a positive Retry-After value', async () => {
    const fetchMock = jest.fn().mockResolvedValue(jsonResponse({ ignored: true }, 429, '7'));

    try {
      await lookupLrclib(testTrack, fetchMock as unknown as typeof fetch);
      throw new Error('Expected lookupLrclib to reject');
    } catch (error) {
      expect(error).toBeInstanceOf(LrclibRequestError);
      expect(error).toMatchObject({ kind: 'rate_limited', retryAfterSeconds: 7 });
    }

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

// A /api/search hit as LRCLIB returns it (fictional records throughout).
const hit = (over: Record<string, unknown> = {}) => ({
  id: 7,
  trackName: 'Test Track',
  artistName: 'Test Artist',
  albumName: 'Test Album',
  duration: 200,
  instrumental: false,
  syncedLyrics: '[00:01.00]line',
  plainLyrics: 'line',
  ...over,
});

const recordOf = (h: ReturnType<typeof hit>): LrclibLyricsRecord => ({
  recordId: h.id as number,
  instrumental: h.instrumental as boolean,
  syncedLyrics: h.syncedLyrics as string | null,
  plainLyrics: h.plainLyrics as string | null,
});

// The same fictional song filed in Japanese and in Latin letters.
const JA = { syncedLyrics: '[00:01.00]架空の行を歌う', plainLyrics: '架空の行を歌う' };
const ROMAJI = { syncedLyrics: '[00:01.00]kakuu no gyou wo utau', plainLyrics: 'kakuu no gyou wo utau' };

describe('the /api/search fallback', () => {
  it('after a 404 on /api/get, searches by track and artist only (no album, no duration) and resolves the hit', async () => {
    const fetchMock = jest
      .fn()
      // With the album, then without it.
      .mockResolvedValueOnce(jsonResponse({ ignored: true }, 404))
      .mockResolvedValueOnce(jsonResponse({ ignored: true }, 404))
      .mockResolvedValueOnce(jsonResponse([hit()]));

    await expect(lookupLrclib(testTrack, fetchMock as unknown as typeof fetch)).resolves.toEqual(recordOf(hit()));

    expect(fetchMock).toHaveBeenCalledTimes(3);
    const searchUrl = String(fetchMock.mock.calls[2][0]);
    expect(searchUrl).toContain('https://lrclib.net/api/search?');
    expect(searchUrl).toContain('track_name=Test+Track');
    expect(searchUrl).toContain('artist_name=Test+Artist');
    expect(searchUrl).not.toContain('album_name=');
    expect(searchUrl).not.toContain('duration=');
    expect(fetchMock.mock.calls[2][1]).toMatchObject({
      headers: { 'Lrclib-Client': 'MUSICAGE/1.0' },
    });
  });

  it('an exact /api/get hit in Japanese never searches', async () => {
    const fetchMock = jest.fn().mockResolvedValue(jsonResponse(hit(JA)));
    await lookupLrclib(testTrack, fetchMock as unknown as typeof fetch);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('a search with no usable hit is lyrics unavailable (null), as before the fallback', async () => {
    const empty = jest.fn().mockResolvedValue(jsonResponse([]));
    await expect(searchLrclib(testTrack, empty as unknown as typeof fetch)).resolves.toBeNull();

    const nothing = jest.fn().mockResolvedValue(
      jsonResponse([hit({ syncedLyrics: null, plainLyrics: '  ', instrumental: false })]),
    );
    await expect(searchLrclib(testTrack, nothing as unknown as typeof fetch)).resolves.toBeNull();
  });

  it('skips entries that are not lyrics records instead of failing', async () => {
    const fetchMock = jest.fn().mockResolvedValue(jsonResponse(['junk', 42, null, hit()]));
    await expect(searchLrclib(testTrack, fetchMock as unknown as typeof fetch)).resolves.toEqual(recordOf(hit()));
  });

  it('a search 404 is null; a non-array payload is malformed; 429 is rate limited', async () => {
    const notFound = jest.fn().mockResolvedValue(jsonResponse({}, 404));
    await expect(searchLrclib(testTrack, notFound as unknown as typeof fetch)).resolves.toBeNull();

    const object = jest.fn().mockResolvedValue(jsonResponse({ not: 'an array' }));
    await expect(searchLrclib(testTrack, object as unknown as typeof fetch)).rejects.toMatchObject({ kind: 'malformed' });

    const limited = jest.fn().mockResolvedValue(jsonResponse({}, 429, '3'));
    await expect(searchLrclib(testTrack, limited as unknown as typeof fetch)).rejects.toMatchObject({
      kind: 'rate_limited',
      retryAfterSeconds: 3,
    });
  });

  describe('with the track’s length known, the exact match is held to it too', () => {
    const known: Track = { ...testTrack, durationMs: 200_000 };

    it('an exact match of another length (an edit under the same names) is passed over for the search', async () => {
      const fetchMock = jest
        .fn()
        .mockResolvedValueOnce(jsonResponse(hit({ id: 1, duration: 245 })))
        .mockResolvedValueOnce(jsonResponse([hit({ id: 1, duration: 245 }), hit({ id: 2, duration: 201 })]));
      await expect(lookupLrclib(known, fetchMock as unknown as typeof fetch)).resolves.toEqual(
        recordOf(hit({ id: 2, duration: 201 })),
      );
      expect(fetchMock).toHaveBeenCalledTimes(2);
      // The length is compared, never sent.
      for (const [url] of fetchMock.mock.calls) expect(String(url)).not.toContain('duration');
    });

    it('…and with nothing of the right length in the search either, there are no lyrics (never the wrong take)', async () => {
      const fetchMock = jest
        .fn()
        .mockResolvedValueOnce(jsonResponse(hit({ id: 1, duration: 245 })))
        // The same hits from both searches.
        .mockResolvedValue(jsonResponse([hit({ id: 1, duration: 245 }), hit({ id: 3, duration: 150 })]));
      await expect(lookupLrclib(known, fetchMock as unknown as typeof fetch)).resolves.toBeNull();
    });

    it('an exact match within the tolerance is taken without searching', async () => {
      const fetchMock = jest.fn().mockResolvedValue(jsonResponse(hit({ id: 4, duration: 202.9, ...JA })));
      await expect(lookupLrclib(known, fetchMock as unknown as typeof fetch)).resolves.toEqual(
        recordOf(hit({ id: 4, duration: 202.9, ...JA })),
      );
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('an exact match that reports no length is taken (nothing contradicts it)', async () => {
      const fetchMock = jest.fn().mockResolvedValue(jsonResponse(hit({ id: 5, duration: null, ...JA })));
      await expect(lookupLrclib(known, fetchMock as unknown as typeof fetch)).resolves.toEqual(
        recordOf(hit({ id: 5, duration: null, ...JA })),
      );
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('without a length (ShazamKit today) the exact match is taken whatever its length', async () => {
      const fetchMock = jest.fn().mockResolvedValue(jsonResponse(hit({ id: 6, duration: 999, ...JA })));
      await expect(lookupLrclib(testTrack, fetchMock as unknown as typeof fetch)).resolves.toEqual(
        recordOf(hit({ id: 6, duration: 999, ...JA })),
      );
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });
  });

  it('a search by length never takes a same-named hit far from the track’s length, even when it is the only synced one', async () => {
    const known: Track = { ...testTrack, durationMs: 200_000 };
    const fetchMock = jest.fn().mockResolvedValue(
      jsonResponse([
        hit({ id: 1, duration: 260 }), // same names, synced, a minute longer
        hit({ id: 2, duration: 199, syncedLyrics: null }), // right length, plain text only
      ]),
    );
    await expect(searchLrclib(known, fetchMock as unknown as typeof fetch)).resolves.toEqual(
      recordOf(hit({ id: 2, duration: 199, syncedLyrics: null })),
    );
  });

  it('a blank title never searches', async () => {
    const fetchMock = jest.fn();
    await expect(searchLrclib({ ...testTrack, title: ' ' }, fetchMock as unknown as typeof fetch)).resolves.toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('a song the exact lookup does not find', () => {
  /** Answers by URL; what is not given is a 404 (get) or an empty search, and a null search fails. */
  const lookupWith = (
    answers: { withoutAlbum?: unknown; byField?: unknown[]; byText?: unknown[] | null },
    track: Track = testTrack,
  ) => {
    const fetchMock = jest.fn(async (url: string): Promise<Response> => {
      if (url.includes('/api/get?')) {
        return url.includes('album_name=') || answers.withoutAlbum === undefined
          ? jsonResponse({}, 404)
          : jsonResponse(answers.withoutAlbum);
      }
      if (!url.includes('?q=')) return jsonResponse(answers.byField ?? []);
      return answers.byText === null ? jsonResponse({}, 500) : jsonResponse(answers.byText ?? []);
    });
    return { fetchMock, result: lookupLrclib(track, fetchMock as unknown as typeof fetch) };
  };
  const noAlbum: Track = { ...testTrack, album: null };

  it('filed under another album: found without the album, and nothing is searched', async () => {
    const other = hit({ id: 21, albumName: 'Another Album', ...JA });
    const { fetchMock, result } = lookupWith({ withoutAlbum: other });
    await expect(result).resolves.toEqual(recordOf(other));
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('a track without an album is looked up once, not twice', async () => {
    const { fetchMock, result } = lookupWith({ byField: [hit()] }, noAlbum);
    await expect(result).resolves.toEqual(recordOf(hit()));
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('in the free-text search only: the hit under both names is taken, synced and Japanese first', async () => {
    const plain = hit({ id: 22, ...JA, syncedLyrics: null });
    const romaji = hit({ id: 23, ...ROMAJI });
    const japanese = hit({ id: 24, ...JA, artistName: 'Test Artist feat. Guest' });
    const { fetchMock, result } = lookupWith({ byText: [plain, romaji, japanese] }, noAlbum);
    await expect(result).resolves.toEqual(recordOf(japanese));
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it.each<[string, Record<string, unknown>]>([
    ['another title by the same artist', { trackName: '架空の別の歌' }],
    ['a longer title by the same artist', { trackName: 'Test Track II' }],
    ['the same title by another artist', { artistName: 'Someone Else' }],
  ])('another song in the free-text search is not taken: %s', async (_name, names) => {
    const other = hit({ id: 25, ...JA, ...names });
    await expect(lookupWith({ byText: [other] }).result).resolves.toBeNull();
    // Nor for having the right length.
    await expect(lookupWith({ byText: [other] }, { ...testTrack, durationMs: 200_000 }).result).resolves.toBeNull();
  });

  it('the free-text search is not sent when the other finds the song, nor without an artist', async () => {
    const found = lookupWith({ byField: [hit()] });
    await found.result;
    const nameless = lookupWith({}, { ...testTrack, artist: ' ' });
    await expect(nameless.result).resolves.toBeNull();
    for (const { fetchMock } of [found, nameless]) {
      expect(fetchMock.mock.calls.some(([url]) => url.includes('?q='))).toBe(false);
    }
  });

  it('a free-text search that fails is a failed lookup, not a song without lyrics', async () => {
    await expect(lookupWith({ byText: null }).result).rejects.toMatchObject({ kind: 'http' });
  });
});

describe('an exact match that is not in Japanese', () => {
  // Answers by URL; the free-text (q) search finds nothing here.
  const lookupWith = (get: unknown, search: Response | Error, track: Track = testTrack) => {
    const fetchMock = jest.fn((url: string): Promise<Response> => {
      if (url.includes('/api/get?')) return Promise.resolve(jsonResponse(get));
      if (url.includes('?q=')) return Promise.resolve(jsonResponse([]));
      return search instanceof Error ? Promise.reject(search) : Promise.resolve(search);
    });
    return { fetchMock, result: lookupLrclib(track, fetchMock as unknown as typeof fetch) };
  };
  const romaji = hit({ id: 1, ...ROMAJI });
  const japanese = hit({ id: 2, ...JA });

  it('gives way to the Japanese version the search finds, sending the two names only', async () => {
    const { fetchMock, result } = lookupWith(romaji, jsonResponse([romaji, japanese]));
    await expect(result).resolves.toEqual(recordOf(japanese));
    expect(fetchMock.mock.calls.slice(1).map(([url]) => url)).toEqual([
      'https://lrclib.net/api/search?track_name=Test+Track&artist_name=Test+Artist',
      'https://lrclib.net/api/search?q=Test+Track+Test+Artist',
    ]);
  });

  it('stays when the search has no Japanese version (an English song, say)', async () => {
    const other = hit({ id: 3 });
    await expect(lookupWith(romaji, jsonResponse([other, romaji])).result).resolves.toEqual(recordOf(romaji));
    await expect(lookupWith(romaji, jsonResponse([])).result).resolves.toEqual(recordOf(romaji));
  });

  it('never trades synced lines for plain Japanese text, but plain gives way to plain or synced', async () => {
    const plainJapanese = hit({ id: 4, ...JA, syncedLyrics: null });
    const plainRomaji = hit({ id: 5, ...ROMAJI, syncedLyrics: null });
    await expect(lookupWith(romaji, jsonResponse([plainJapanese])).result).resolves.toEqual(recordOf(romaji));
    await expect(lookupWith(plainRomaji, jsonResponse([plainJapanese])).result).resolves.toEqual(
      recordOf(plainJapanese),
    );
    await expect(lookupWith(plainRomaji, jsonResponse([plainJapanese, japanese])).result).resolves.toEqual(
      recordOf(japanese),
    );
  });

  it('does not take a Japanese hit of another artist or, with the length known, of another length', async () => {
    const otherArtist = hit({ id: 6, ...JA, artistName: 'Someone Else' });
    await expect(lookupWith(romaji, jsonResponse([otherArtist])).result).resolves.toEqual(recordOf(romaji));

    const known: Track = { ...testTrack, durationMs: 200_000 };
    const otherLength = hit({ id: 7, ...JA, duration: 204 });
    await expect(lookupWith(romaji, jsonResponse([otherLength]), known).result).resolves.toEqual(recordOf(romaji));
    // Any Japanese version within the tolerance will do, even when the romaji one is nearer.
    const inRange = hit({ id: 8, ...JA, duration: 202 });
    await expect(lookupWith(romaji, jsonResponse([romaji, inRange]), known).result).resolves.toEqual(
      recordOf(inRange),
    );
  });

  it('survives a failed extra search, except when the lookup was cancelled', async () => {
    await expect(lookupWith(romaji, jsonResponse({}, 429, '3')).result).resolves.toEqual(recordOf(romaji));
    await expect(lookupWith(romaji, new Error('offline')).result).resolves.toEqual(recordOf(romaji));
    await expect(lookupWith(romaji, jsonResponse({ not: 'an array' })).result).resolves.toEqual(recordOf(romaji));

    const abort = new Error('cancelled');
    abort.name = 'AbortError';
    await expect(lookupWith(romaji, abort).result).rejects.toMatchObject({ kind: 'aborted' });
  });

  it('a record with no lyrics to read (instrumental or empty) is not searched past', async () => {
    for (const instrumental of [true, false]) {
      const silent = hit({ id: 9, syncedLyrics: null, plainLyrics: null, instrumental });
      const { fetchMock, result } = lookupWith(silent, jsonResponse([japanese]));
      await expect(result).resolves.toEqual(recordOf(silent));
      expect(fetchMock).toHaveBeenCalledTimes(1);
    }
  });

  it('is told by JAPANESE_RATIO_MIN: at the threshold there is no search, below it there is', async () => {
    for (const [latin, calls] of [[9, 1], [10, 3]] as const) {
      const exact = hit({ syncedLyrics: `[00:01.00]か${'a'.repeat(latin)}` });
      const { fetchMock, result } = lookupWith(exact, jsonResponse([]));
      await expect(result).resolves.toEqual(recordOf(exact));
      expect(fetchMock).toHaveBeenCalledTimes(calls);
    }
  });
});

describe('the free-text search for a Japanese version', () => {
  const known: Track = { ...testTrack, durationMs: 200_000 };
  const romaji = hit({ id: 1, ...ROMAJI });
  // The Japanese version filed with both names in each field.
  const misfiled = hit({
    id: 2,
    ...JA,
    trackName: 'Test Track - Test Artist',
    artistName: 'Test Track-Test Artist',
    duration: 201,
  });

  /** Looks up with the romaji version as the exact match; null makes that search fail. */
  const lookupWith = (
    byField: unknown[] | null,
    byText: unknown[] | null,
    track: Track = testTrack,
    get: unknown = romaji,
  ) => {
    const fetchMock = jest.fn((url: string): Promise<Response> => {
      if (url.includes('/api/get?')) return Promise.resolve(jsonResponse(get));
      const hits = url.includes('?q=') ? byText : byField;
      return Promise.resolve(hits === null ? jsonResponse({}, 500) : jsonResponse(hits));
    });
    return { fetchMock, result: lookupLrclib(track, fetchMock as unknown as typeof fetch) };
  };

  it.each<[string, Track]>([
    ['without a length', testTrack],
    ['with the length known', known],
  ])('finds the misfiled Japanese version when the other search is all romaji, %s', async (_name, track) => {
    const otherRomaji = hit({ id: 3, ...ROMAJI });
    const { fetchMock, result } = lookupWith([romaji, otherRomaji], [romaji, misfiled], track);
    await expect(result).resolves.toEqual(recordOf(misfiled));
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it.each<[string, Record<string, unknown>]>([
    ['another song by another artist', { trackName: '架空の別の歌', artistName: '架空の別の人' }],
    ['another song by the same artist', { trackName: '架空の別の歌' }],
    ['a longer title by the same artist', { trackName: 'Test Track II' }],
    ['the same title by another artist', { artistName: 'Someone Else' }],
    ['a hit with no artist', { artistName: '' }],
    ['a hit with no title', { trackName: '' }],
  ])('leaves %s alone, though it is Japanese and of the same length', async (_name, names) => {
    const other = hit({ id: 4, ...JA, ...names });
    await expect(lookupWith([romaji], [other]).result).resolves.toEqual(recordOf(romaji));
    await expect(lookupWith([romaji], [other], known).result).resolves.toEqual(recordOf(romaji));
  });

  it('does not let one name stand for both when the title is also the artist', async () => {
    const selfTitled: Track = { ...testTrack, title: 'Test', artist: 'Test' };
    const longer = hit({ id: 5, ...JA, trackName: 'Test Track', artistName: 'Test' });
    await expect(lookupWith([], [longer], selfTitled).result).resolves.toEqual(recordOf(romaji));
  });

  it('takes an artist filed with a guest, or without the track’s guest', async () => {
    const withGuest = hit({ id: 6, ...JA, artistName: 'Test Artist feat. Guest' });
    await expect(lookupWith([], [withGuest]).result).resolves.toEqual(recordOf(withGuest));

    const guestTrack: Track = { ...testTrack, artist: 'Test Artist feat. Guest' };
    const withoutGuest = hit({ id: 7, ...JA });
    await expect(lookupWith([], [withoutGuest], guestTrack).result).resolves.toEqual(recordOf(withoutGuest));
  });

  it('prefers a Japanese version within the tolerance to a romaji one of exactly the right length', async () => {
    const edge = { ...misfiled, duration: 203 };
    await expect(lookupWith([romaji], [romaji, edge], known).result).resolves.toEqual(recordOf(edge));
    // Without the track's length, the exact match's stands in for it.
    await expect(lookupWith([romaji], [romaji, edge]).result).resolves.toEqual(recordOf(edge));
  });

  it('takes no version of another length, or of none', async () => {
    for (const duration of [203.5, null]) {
      const other = { ...misfiled, duration };
      await expect(lookupWith([romaji], [other], known).result).resolves.toEqual(recordOf(romaji));
      await expect(lookupWith([romaji], [other]).result).resolves.toEqual(recordOf(romaji));
    }
  });

  it('goes by the names alone when neither the track nor the exact match has a length', async () => {
    const lengthless = hit({ id: 1, ...ROMAJI, duration: null });
    await expect(lookupWith([], [misfiled], testTrack, lengthless).result).resolves.toEqual(recordOf(misfiled));
  });

  it('among Japanese versions, puts synced lines before the nearer length, then takes the nearer', async () => {
    const plainRomaji = hit({ id: 1, ...ROMAJI, syncedLyrics: null });
    const plainNear = hit({ id: 8, ...JA, syncedLyrics: null });
    const syncedFar = { ...misfiled, id: 9, duration: 202 };
    const syncedNear = { ...misfiled, id: 10, duration: 201 };
    await expect(lookupWith([plainNear], [syncedFar], known, plainRomaji).result).resolves.toEqual(
      recordOf(syncedFar),
    );
    await expect(lookupWith([plainNear], [syncedFar, syncedNear], known, plainRomaji).result).resolves.toEqual(
      recordOf(syncedNear),
    );
  });

  it('counts a hit of both searches once', async () => {
    // One id with two texts, only to show which copy is used; the second would win on length.
    const first = hit({ id: 11, ...JA, duration: 202 });
    const again = hit({ id: 11, ...JA, syncedLyrics: '[00:01.00]架空の別の行' });
    await expect(lookupWith([first], [again]).result).resolves.toEqual(recordOf(first));
  });

  it('is not sent without an artist: the title alone cannot rule out another artist’s song', async () => {
    const { fetchMock, result } = lookupWith([romaji], [misfiled], { ...testTrack, artist: ' ' });
    await expect(result).resolves.toEqual(recordOf(romaji));
    expect(fetchMock.mock.calls.slice(1).map(([url]) => url)).toEqual([
      'https://lrclib.net/api/search?track_name=Test+Track',
    ]);
  });

  it('when one search fails the other still counts; when both fail the exact match stays', async () => {
    const japanese = hit({ id: 12, ...JA });
    await expect(lookupWith(null, [misfiled]).result).resolves.toEqual(recordOf(misfiled));
    await expect(lookupWith([japanese], null).result).resolves.toEqual(recordOf(japanese));
    await expect(lookupWith(null, null).result).resolves.toEqual(recordOf(romaji));
  });
});

describe('japaneseRatio', () => {
  const ratio = (syncedLyrics: string | null, plainLyrics: string | null = null) =>
    japaneseRatio({ recordId: 1, instrumental: false, syncedLyrics, plainLyrics });

  it('is the share of kana and kanji among the letters', () => {
    expect(ratio('かなカナー漢字々')).toBe(1);
    expect(ratio('ｶﾅ')).toBe(1);
    expect(ratio('かなab')).toBe(0.5);
    expect(ratio('kakuu no gyou')).toBe(0);
    expect(ratio('かな 123、!?')).toBe(1);
  });

  it('leaves time tags and metadata tags out', () => {
    expect(ratio('[00:01.00]かなab\n[01:02.345][02:03.45]カナcd')).toBe(0.5);
    expect(ratio('[ti:架空の歌]\n[ar:だれか]\n[00:01.00]kakuu')).toBe(0);
    expect(ratio('[by:someone]\n[00:01.00]かな')).toBe(1);
  });

  it('reads what the stage would show: synced, else plain; nothing to read is 0', () => {
    expect(ratio('[00:01.00]kana', 'かな')).toBe(0);
    expect(ratio(' ', 'かな')).toBe(1);
    expect(ratio(null, null)).toBe(0);
    expect(ratio('[00:01.00]')).toBe(0);
  });

  it('text without a single kana is not Japanese (a Chinese translation)', () => {
    expect(ratio('虚构歌词')).toBe(0);
  });

  it('the threshold is a tenth, so a mostly English Japanese song still counts', () => {
    expect(JAPANESE_RATIO_MIN).toBe(0.1);
  });
});

describe('pickSearchCandidate', () => {
  const candidate = (over: Record<string, unknown> = {}, meta: Partial<LrclibSearchCandidate> = {}): LrclibSearchCandidate => {
    const h = hit(over);
    return {
      record: recordOf(h),
      trackName: h.trackName as string,
      artistName: h.artistName as string,
      durationMs: (h.duration as number) * 1_000,
      ...meta,
    };
  };

  describe.each<[string, Track]>([
    ['without a length', testTrack],
    ['with the length known', { ...testTrack, durationMs: 200_000 }],
  ])('Japanese and romaji versions of one song, %s', (_name, track) => {
    it('prefers the Japanese version, whichever comes first', () => {
      const romaji = candidate({ id: 1, ...ROMAJI });
      const japanese = candidate({ id: 2, ...JA });
      expect(pickSearchCandidate(track, [romaji, japanese])?.recordId).toBe(2);
      expect(pickSearchCandidate(track, [japanese, romaji])?.recordId).toBe(2);
    });

    it('prefers all Japanese to Japanese with the romaji interleaved', () => {
      const mixed = candidate({ id: 1, syncedLyrics: `${JA.syncedLyrics}\n${ROMAJI.syncedLyrics}` });
      const japanese = candidate({ id: 2, ...JA });
      expect(pickSearchCandidate(track, [mixed, japanese])?.recordId).toBe(2);
    });

    it('synced romaji still beats plain Japanese text', () => {
      const plainJapanese = candidate({ id: 1, ...JA, syncedLyrics: null });
      const romaji = candidate({ id: 2, ...ROMAJI });
      expect(pickSearchCandidate(track, [plainJapanese, romaji])?.recordId).toBe(2);
    });

    it('between plain texts the Japanese one wins', () => {
      const plainRomaji = candidate({ id: 1, ...ROMAJI, syncedLyrics: null });
      const plainJapanese = candidate({ id: 2, ...JA, syncedLyrics: null });
      expect(pickSearchCandidate(track, [plainRomaji, plainJapanese])?.recordId).toBe(2);
    });

    it('with English versions only, search order decides as before', () => {
      expect(pickSearchCandidate(track, [candidate({ id: 1 }), candidate({ id: 2 })])?.recordId).toBe(1);
    });
  });

  describe('with the track’s length known', () => {
    const known: Track = { ...testTrack, durationMs: 200_000 };

    it('length still comes before language: the nearer romaji hit beats a farther Japanese one', () => {
      const romaji = candidate({ id: 1, ...ROMAJI, duration: 200 });
      const japanese = candidate({ id: 2, ...JA, duration: 202 });
      expect(pickSearchCandidate(known, [japanese, romaji])?.recordId).toBe(1);
    });

    it('takes the hit nearest in length within the tolerance, whatever its names say', () => {
      const near = candidate({ id: 1, duration: 201.5, trackName: 'Other Name' });
      const nearer = candidate({ id: 2, duration: 199.8, trackName: 'Another Name' });
      const far = candidate({ id: 3, duration: 180 });
      expect(pickSearchCandidate(known, [near, far, nearer])?.recordId).toBe(2);
      expect(SEARCH_DURATION_TOLERANCE_MS).toBe(3_000);
    });

    it('a same-named hit of another length is another recording: none in range means none at all', () => {
      const edit = candidate({ id: 1, duration: 203.5 });
      expect(pickSearchCandidate(known, [edit])).toBeNull();
      const justInside = candidate({ id: 2, duration: 203 });
      expect(pickSearchCandidate(known, [edit, justInside])?.recordId).toBe(2);
    });

    it('ignores hits without a length, and ties on length go to synced, then plain, then instrumental', () => {
      const noLength = candidate({ id: 1 }, { durationMs: null });
      expect(pickSearchCandidate(known, [noLength])).toBeNull();

      const instrumental = candidate({ id: 2, instrumental: true, syncedLyrics: null, plainLyrics: null });
      const plain = candidate({ id: 3, syncedLyrics: null });
      const synced = candidate({ id: 4 });
      expect(pickSearchCandidate(known, [instrumental, plain, synced])?.recordId).toBe(4);
      expect(pickSearchCandidate(known, [instrumental, plain])?.recordId).toBe(3);
      expect(pickSearchCandidate(known, [instrumental])?.recordId).toBe(2);
    });
  });

  describe('without a length (ShazamKit reports none)', () => {
    it('takes a hit whose normalised title and artist both equal the track’s', () => {
      const match = candidate({ id: 1 });
      const otherArtist = candidate({ id: 2, artistName: 'Someone Else' });
      const otherTitle = candidate({ id: 3, trackName: 'Test Track II' });
      expect(pickSearchCandidate(testTrack, [otherArtist, otherTitle, match])?.recordId).toBe(1);
      expect(pickSearchCandidate(testTrack, [otherArtist, otherTitle])).toBeNull();
    });

    it('matches across case, width, punctuation, spacing and a bracketed suffix', () => {
      const spelled = candidate({ id: 1, trackName: 'TEST  TRACK (Remastered 2009)', artistName: 'test-artist' });
      expect(pickSearchCandidate(testTrack, [spelled])?.recordId).toBe(1);
      const fullWidth = candidate({ id: 2, trackName: 'Ｔｅｓｔ Ｔｒａｃｋ', artistName: 'Test Artist' });
      expect(pickSearchCandidate(testTrack, [fullWidth])?.recordId).toBe(2);
    });

    it('prefers synced lyrics, then plain text, then an instrumental mark, then search order', () => {
      const plainFirst = candidate({ id: 1, syncedLyrics: null });
      const synced = candidate({ id: 2 });
      const syncedLater = candidate({ id: 3 });
      expect(pickSearchCandidate(testTrack, [plainFirst, synced, syncedLater])?.recordId).toBe(2);
      const instrumental = candidate({ id: 4, instrumental: true, syncedLyrics: null, plainLyrics: null });
      expect(pickSearchCandidate(testTrack, [instrumental, plainFirst])?.recordId).toBe(1);
    });

    it('a hit with nothing to show never counts, and a blank title matches nothing', () => {
      const empty = candidate({ id: 1, syncedLyrics: null, plainLyrics: null, instrumental: false });
      expect(pickSearchCandidate(testTrack, [empty])).toBeNull();
      expect(pickSearchCandidate({ ...testTrack, title: '()' }, [candidate({ trackName: '()' })])).toBeNull();
    });
  });
});

describe('normalizeName', () => {
  it('folds width and case, drops punctuation, symbols and spaces, and a bracketed suffix', () => {
    expect(normalizeName('Ｔｅｓｔ  Ｔｒａｃｋ!')).toBe('testtrack');
    expect(normalizeName('Test Track (Live at Nowhere)')).toBe('testtrack');
    expect(normalizeName('Test Track［2009 Remaster］')).toBe('testtrack');
    expect(normalizeName('架空の歌（別テイク）')).toBe('架空の歌');
    expect(normalizeName("Don't Stop - Edit")).toBe('dontstopedit');
  });

  it('keeps a name that is nothing but a bracket, and never transliterates scripts', () => {
    expect(normalizeName('(Untitled)')).toBe('untitled');
    expect(normalizeName('カクウ')).not.toBe(normalizeName('kakuu'));
  });
});
