import type { LyricLine } from '../../recognition/types';
import type { MuseSong } from '../musePrompt';
import type { MuseScore } from '../museScore';

// A made-up song and a made-up score for it.

const TEXTS = [
  '架空の港に灯がともる',
  '錆びた錨を数えてた',
  '',
  '帆を上げろ架空の船',
  '帆を上げろ架空の船',
  '',
  '潮の匂いの手紙を畳む',
  '誰もいない桟橋',
];

export const LINES: LyricLine[] = TEXTS.map((text, i) => ({ text, startMs: i * 5_000 }));

export const SONG: MuseSong = {
  key: 'fake-song-key',
  track: { title: '架空の港', artist: '架空の楽団', album: '架空の航海', durationMs: 200_000 },
  lines: LINES,
};

export const SCORE: MuseScore = {
  system: '錨と灯台',
  concept: '港町の倉庫に残る古い海図と、灯台の回転灯を下敷きにする。',
  invention: '題の「港」から、夜の桟橋に着く船の信号旗と、濡れた石畳の反射を組み合わせて考えた。',
  theme: {
    kind: 'rain',
    from: ['title', 'album'],
    reason: '「港」と「航海」から、時化の甲板に降る驟雨を推定した。',
  },
  palette: { family: 'ai' },
  scenes: [
    {
      section: 1,
      at: 0,
      part: 'verse',
      pattern: 'fog',
      font: 'mincho',
      entrance: 'fade',
      hold: 'breathe',
      strong: 'rule',
      close: 'keep',
      reason: '出航前の桟橋に立つ霧笛と、遠い灯台を重ねた。',
    },
    {
      section: 2,
      at: 0,
      part: 'chorus',
      pattern: 'rain',
      font: 'gothic',
      entrance: 'slide',
      hold: 'pulse',
      strong: 'rule',
      close: 'keep',
      reason: '繰り返す二行を、甲板を叩く驟雨の粒に見立てた。',
    },
  ],
};

/** The same score as a build before 42 wrote it: no theme, and scenes without a time. */
export const EARLY_SCORE = {
  system: SCORE.system,
  concept: SCORE.concept,
  invention: SCORE.invention,
  palette: SCORE.palette,
  scenes: SCORE.scenes.map(({ section, pattern, font, entrance, hold, reason }) => ({
    section,
    pattern,
    font,
    entrance,
    hold,
    reason,
  })),
};

/** What an early score is read as. */
export const EARLY_READ: MuseScore = {
  ...SCORE,
  theme: null,
  scenes: SCORE.scenes.map((scene) => ({ ...scene, part: null })),
};
