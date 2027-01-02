import { act, fireEvent, render, userEvent, waitFor, within } from '@testing-library/react-native';
import type { ReactElement } from 'react';
import { StyleSheet } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { createEarEmitter } from '../audio/earStream';
import type { EarEmitter } from '../audio/earStream';
import type { EarFeatures, ListeningStatus } from '../audio/types';
import { useEar } from '../audio/useEar';
import type { Ear } from '../audio/useNativeEar';
import { FIXTURE_LRC, FIXTURE_TRACK } from '../dev/fixture/fixtureSong';
import { DEFAULT_PALETTE } from '../direction/types';
import { chromeTheme, withAlpha } from '../theme/chrome';
import { TYPE } from '../theme/tokens';
import { LINES as MUSE_LINES, SCORE, SONG } from '../preview/__tests__/museFixture';
import type { MuseLink } from '../preview/useMuseLink';
import { parseLrc } from '../recognition/lrc';
import { RECOGNITION_COPY } from '../recognition/recognitionCopy';
import { FOLLOW_PATROL_MS, SEARCH_BASE_MS } from '../recognition/songFollow';
import type { SyncReport } from '../recognition/syncReport';
import type {
  LyricResult,
  RecognitionViewState,
  TimestampedLyricResult,
  Track,
} from '../recognition/types';
import { useEarRecognition } from '../recognition/useEarRecognition';
import type { EarRecognitionController } from '../recognition/useEarRecognition';
import type { Intensity } from '../settings/intensity';
import { useSettings } from '../settings/useSettings';
import { OUTRO_MS } from '../sync/lineScheduler';
import { LyricStage } from '../typesetting/LyricStage';
import type { LyricStageProps } from '../typesetting/LyricStage';
import type { PatternChoice } from '../visualizer/patternChoice';
import { MusicageApp } from './MusicageApp';

jest.mock('../audio/useEar', () => ({ useEar: jest.fn() }));
jest.mock('../recognition/useEarRecognition', () => ({ useEarRecognition: jest.fn() }));
jest.mock('../settings/useSettings', () => ({ useSettings: jest.fn() }));
// No stored deck: the stage source keeps one of its own.
jest.mock('../settings/usePatternDeck', () => ({ usePatternDeck: () => undefined }));
// The Muse connection as the test sets it; no score is kept on this device.
let mockMuseLink: MuseLink;
jest.mock('../preview/useMuseLink', () => ({ useMuseLink: () => mockMuseLink }));
jest.mock('expo-file-system', () => ({
  Paths: { document: 'doc' },
  File: class {
    exists = false;
    create() {}
    write() {}
    delete() {}
  },
}));

// The dev frame-rate probe really runs under jest (requestAnimationFrame
// fires every ~10 ms) and after one second it appends " · <fps>" to the
// fixture pill label, which made the label assertions below time-dependent.
jest.mock('../dev/useFrameRate', () => ({
  useFrameRate: () => null,
}));

// The real stage renders (so its testIDs and the idle caption come from it);
// the wrapper only records the props the app hands it.
jest.mock('../typesetting/LyricStage', () => {
  const actual = jest.requireActual('../typesetting/LyricStage');
  const { createElement } = jest.requireActual('react');
  return {
    ...actual,
    LyricStage: jest.fn((props: object) => createElement(actual.LyricStage, props)),
  };
});

const METRICS = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 47, left: 0, right: 0, bottom: 34 },
};

type AppProps = { controlsHoldMs?: number; reducedMotion?: boolean };

const app = (props: AppProps = {}): ReactElement => (
  <SafeAreaProvider initialMetrics={METRICS}>
    <MusicageApp reducedMotion {...props} />
  </SafeAreaProvider>
);

const renderApp = (props: AppProps = {}) => render(app(props));

/**
 * The controls are hidden at rest (design spec §10.2): a tap on the stage
 * brings them up, for CONTROLS_HOLD_MS (5 s) unless the test shortens it.
 */
const showControls = async (screen: Awaited<ReturnType<typeof render>>) => {
  await fireEvent.press(screen.getByTestId('immersive-toggle'));
};

const lastStageProps = (): LyricStageProps => {
  const calls = (LyricStage as unknown as jest.Mock).mock.calls;
  const props = calls[calls.length - 1]?.[0] as LyricStageProps | undefined;
  if (props === undefined) throw new Error('LyricStage was never rendered');
  return props;
};

const nowPlayingCopy = ['NOW', 'PLAYING'].join(' ');

const track: Track = {
  trackId: 'shazam-1',
  title: '架空の歌',
  artist: '架空の人',
  album: null,
  artworkUrl: null,
};

const IDLE_STATE: RecognitionViewState = {
  phase: 'idle',
  result: null,
  message: null,
  retryable: false,
};

const UNAVAILABLE_STATE: RecognitionViewState = {
  phase: 'unavailable',
  result: null,
  message: RECOGNITION_COPY.unavailable,
  retryable: false,
};

interface EarOptions {
  kind?: Ear['kind'];
  status?: ListeningStatus;
  emitter?: EarEmitter;
}

const createEar = ({ kind = 'native', status = 'listening', emitter = createEarEmitter() }: EarOptions = {}) => ({
  kind,
  status,
  longResumeCount: 0,
  errorMessage: null,
  earStream: emitter,
  start: jest.fn().mockResolvedValue(undefined),
  retry: jest.fn().mockResolvedValue(undefined),
  recognizer: null,
}) satisfies Ear;

const createRecognition = (
  state: RecognitionViewState = IDLE_STATE,
  report: SyncReport | null = null,
  manualSyncs = 0,
) => ({
  state,
  report,
  manualSyncs,
  recognize: jest.fn(),
  adopt: jest.fn(),
  cancel: jest.fn(),
}) satisfies EarRecognitionController;

const createSettings = (autoRecognize = true, ready = true, pattern: PatternChoice = 'auto') => ({
  settings: {
    autoRecognize,
    pattern,
    intensity: 'normal' as Intensity,
    previewMaster: false,
    previewMode: false,
    bridgeToken: '',
    museMode: false,
  },
  ready,
  update: jest.fn().mockResolvedValue(undefined),
});

const frame = (timestampMs: number, level: number): EarFeatures => ({
  timestampMs,
  rms: level,
  low: level,
  mid: level,
  high: level,
});

/** Silence long enough for the engine to call it silent, then sound. */
const silenceThenSound = async (emitter: EarEmitter) => {
  for (let t = 0; t <= 700; t += 20) {
    await act(async () => emitter.emit(frame(t, 0)));
  }
  for (let t = 720; t <= 860; t += 20) {
    await act(async () => emitter.emit(frame(t, 0.3)));
  }
};

const createMuseLink = (over: Partial<MuseLink> = {}): MuseLink => ({
  available: false,
  status: null,
  actionFailed: false,
  send: null,
  saveToken: () => undefined,
  startPairing: () => undefined,
  stopPairing: () => undefined,
  ...over,
});

const mockApp = ({
  ear = createEar(),
  recognition = createRecognition(),
  settings = createSettings(),
  museLink = createMuseLink(),
}: {
  ear?: Ear;
  recognition?: EarRecognitionController;
  settings?: ReturnType<typeof createSettings>;
  museLink?: MuseLink;
} = {}) => {
  mockMuseLink = museLink;
  (useEar as jest.Mock).mockReturnValue(ear);
  (useEarRecognition as jest.Mock).mockReturnValue(recognition);
  (useSettings as jest.Mock).mockReturnValue(settings);
  return { ear, recognition, settings };
};

describe('MusicageApp', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('renders the stage, starts the ear, and shows LISTENING', async () => {
    const { ear } = mockApp();
    const screen = await renderApp();

    expect(screen.getByTestId('musicage-root')).toBeTruthy();
    expect(screen.getByTestId('lyric-stage')).toBeTruthy();
    expect(screen.getByText('MUSICAGE')).toBeTruthy();
    expect(screen.getByText('LISTENING')).toBeTruthy();
    expect(ear.start).toHaveBeenCalledTimes(1);
    expect(useEarRecognition).toHaveBeenCalledWith(ear.recognizer, 'listening');
  });

  it.each([
    ['denied', 'MIC OFF'],
    ['error', 'MIC ERROR'],
    ['idle', 'IDLE'],
  ] as const)('renders %s as %s over a quiet idle stage', async (status, expectedLabel) => {
    mockApp({ ear: createEar({ status }) });
    const screen = await renderApp();

    expect(screen.getByText(expectedLabel)).toBeTruthy();
    expect(screen.getByTestId('lyric-stage')).toBeTruthy();
    expect(lastStageProps().beat.pulse).toBe(0);
  });

  it('shows MATCHING while listening for a match and LYRICS while resolving', async () => {
    mockApp({
      recognition: createRecognition({ ...IDLE_STATE, phase: 'listening' }, { status: 'listening' }),
    });
    const screen = await renderApp();
    expect(screen.getByText('MATCHING')).toBeTruthy();
    await showControls(screen);
    expect(screen.getByRole('button', { name: '聴き取り中…' })).toBeTruthy();

    mockApp({ recognition: createRecognition({ ...IDLE_STATE, phase: 'resolving_lyrics' }) });
    await screen.rerender(app());
    expect(screen.getByText('LYRICS')).toBeTruthy();
    expect(screen.queryByText('MATCHING')).toBeNull();
  });

  it('starts the ear on mount but recognition only after an explicit press (when auto recognition is disabled)', async () => {
    const emitter = createEarEmitter();
    const { ear, recognition } = mockApp({
      ear: createEar({ emitter }),
      settings: createSettings(false),
    });
    const screen = await renderApp();
    expect(ear.start).toHaveBeenCalledTimes(1);

    await silenceThenSound(emitter);
    expect(recognition.recognize).not.toHaveBeenCalled();

    await showControls(screen);
    await fireEvent.press(screen.getByRole('button', { name: '曲を読み取る' }));
    expect(recognition.recognize).toHaveBeenCalledTimes(1);
  });

  it('a press while a press is being answered does not cancel the match', async () => {
    const { recognition } = mockApp({
      recognition: createRecognition({ ...IDLE_STATE, phase: 'listening' }, { status: 'listening' }),
    });
    const screen = await renderApp();

    await showControls(screen);
    await fireEvent.press(screen.getByRole('button', { name: '聴き取り中…' }));
    expect(recognition.cancel).not.toHaveBeenCalled();
    expect(recognition.recognize).not.toHaveBeenCalled();
  });

  it('a press while the app listens by itself is handed on as a press', async () => {
    const { recognition } = mockApp({
      recognition: createRecognition({ ...IDLE_STATE, phase: 'listening' }),
      settings: createSettings(false),
    });
    const screen = await renderApp();

    await showControls(screen);
    await fireEvent.press(screen.getByRole('button', { name: '曲を読み取る' }));
    expect(recognition.cancel).not.toHaveBeenCalled();
    expect(recognition.recognize).toHaveBeenCalledTimes(1);
    expect(recognition.recognize).toHaveBeenCalledWith('manual');
  });

  describe('what came of a press (design spec §10.3)', () => {
    it.each<[string, SyncReport, string]>([
      ['under way', { status: 'listening' }, '聴き取り中…'],
      ['a success', { status: 'synced', shiftMs: 800, atMs: 0 }, '同期しました（位置の補正 +0.8秒）'],
      ['a failure', { status: 'failed', reason: 'match_timeout', atMs: 0 }, RECOGNITION_COPY.match_timeout],
    ])('%s is readable with the controls gone', async (_name, report, text) => {
      mockApp({ recognition: createRecognition(IDLE_STATE, report) });
      const screen = await renderApp();
      expect(screen.queryByTestId('controls-stack')).toBeNull();
      expect(screen.getByTestId('sync-line').props.children).toBe(text);
    });

    it('a failure is printed once with the controls up', async () => {
      mockApp({
        recognition: createRecognition(
          { ...IDLE_STATE, message: RECOGNITION_COPY.match_timeout, retryable: true },
          { status: 'failed', reason: 'match_timeout', atMs: 0 },
        ),
      });
      const screen = await renderApp();
      await showControls(screen);
      expect(screen.getAllByText(RECOGNITION_COPY.match_timeout)).toHaveLength(1);
      expect(screen.getByRole('button', { name: 'もう一度読み取る' })).toBeTruthy();
    });
  });

  describe('the timing dial (design spec §10.5)', () => {
    // One array for all: a re-anchored result keeps its lines.
    const lines = [
      { startMs: 0, text: '夜の底で' },
      { startMs: 30_000, text: '走れ！' },
      { startMs: 600_000, text: '朝の端まで' },
    ];
    const synced = (trackId = 'shazam-1'): TimestampedLyricResult => ({
      kind: 'timestamped',
      track: { ...track, trackId },
      lines,
      anchor: { offsetMs: 29_000, anchoredAtMonotonicMs: performance.now() },
    });
    const increment = { nativeEvent: { actionName: 'increment' } };
    const lineIndex = () => {
      const { source } = lastStageProps();
      if (source.kind !== 'synced') throw new Error(`expected a synced source, got ${source.kind}`);
      return source.scheduled.index;
    };

    it('comes up with the controls of a synced song, and moves the line on stage', async () => {
      mockApp({ recognition: createRecognition({ ...IDLE_STATE, result: synced() }), settings: createSettings(false) });
      const screen = await renderApp();
      expect(screen.queryByTestId('offset-dial')).toBeNull();
      await showControls(screen);
      expect(screen.getByTestId('offset-value').props.children).toBe('±0.0秒');

      // A third of a turn clockwise and a bit: +1.2 s, past the 30 s mark.
      const at = (x: number, y: number) => ({ nativeEvent: { locationX: x, locationY: y, pageX: x, pageY: y } });
      const a = (144 * Math.PI) / 180;
      await fireEvent(screen.getByTestId('offset-dial'), 'responderGrant', at(44, 8));
      await fireEvent(
        screen.getByTestId('offset-dial'),
        'responderMove',
        at(44 + 36 * Math.sin(a), 44 - 36 * Math.cos(a)),
      );
      await fireEvent(screen.getByTestId('offset-dial'), 'responderRelease', at(44, 8));
      expect(screen.getByTestId('offset-value').props.children).toBe('+1.2秒');
      expect(lineIndex()).toBe(1);
    });

    it.each<[string, string, number]>([
      ['another song', 'shazam-2', 0],
      ['a pressed re-sync', 'shazam-1', 1],
    ])('goes back to 0 with %s, and stays through a re-anchor by the app itself', async (_name, trackId, syncs) => {
      const settings = createSettings(false);
      mockApp({ recognition: createRecognition({ ...IDLE_STATE, result: synced() }), settings });
      const screen = await renderApp();
      await showControls(screen);
      await fireEvent(screen.getByTestId('offset-dial'), 'accessibilityAction', increment);
      expect(screen.getByTestId('offset-value').props.children).toBe('+0.1秒');

      mockApp({ recognition: createRecognition({ ...IDLE_STATE, result: synced() }), settings });
      await screen.rerender(app());
      expect(screen.getByTestId('offset-value').props.children).toBe('+0.1秒');

      mockApp({ recognition: createRecognition({ ...IDLE_STATE, result: synced(trackId) }, null, syncs), settings });
      await screen.rerender(app());
      expect((await screen.findByTestId('offset-value')).props.children).toBe('±0.0秒');
    });

    it.each<LyricResult>([
      { kind: 'plain', track, text: '夜の底で' },
      { kind: 'lyrics_unavailable', track },
    ])('is not there without synced lyrics ($kind)', async (result) => {
      mockApp({ recognition: createRecognition({ ...IDLE_STATE, result }) });
      const screen = await renderApp();
      await showControls(screen);
      expect(screen.queryByTestId('offset-dial')).toBeNull();
      expect(screen.queryByTestId('offset-value')).toBeNull();
    });

    it('a finger on it keeps the controls up', async () => {
      mockApp({ recognition: createRecognition({ ...IDLE_STATE, result: synced() }), settings: createSettings(false) });
      const screen = await renderApp({ controlsHoldMs: 150 });
      await showControls(screen);
      const touch = { nativeEvent: { locationX: 44, locationY: 8, pageX: 44, pageY: 8 } };
      await fireEvent(screen.getByTestId('offset-dial'), 'responderGrant', touch);
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 400));
      });
      await fireEvent(screen.getByTestId('offset-dial'), 'responderRelease', touch);
      await waitFor(() => expect(screen.queryByTestId('controls-stack')).toBeNull());
    });
  });

  it('offers recognition and settings in the tapped-up controls, never a microphone stop, and no player controls', async () => {
    mockApp();
    const screen = await renderApp();
    await showControls(screen);

    expect(screen.getByRole('button', { name: '曲を読み取る' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '設定' })).toBeTruthy();
    // Design spec §10.2: there is no control to stop the microphone.
    expect(screen.queryByRole('button', { name: /マイク/ })).toBeNull();
    expect(screen.queryByTestId('microphone-button')).toBeNull();
    expect(screen.queryByText(nowPlayingCopy)).toBeNull();
    // The only play button is the development fixture pill, never a media player.
    const playButtons = screen.queryAllByRole('button', { name: /再生|pause|play/i });
    expect(playButtons.map((button) => button.props.testID)).toEqual(
      __DEV__ ? ['fixture-control'] : [],
    );
  });

  it('shows a plain-lyrics result as the lyric sheet, with its honest note', async () => {
    const plain: LyricResult = { kind: 'plain', track, text: '夜の底で' };
    mockApp({ recognition: createRecognition({ ...IDLE_STATE, result: plain }) });
    const screen = await renderApp();

    expect(lastStageProps().source).toMatchObject({
      kind: 'plain',
      text: '夜の底で',
      track: { title: track.title, artist: track.artist },
    });
    expect(screen.getByTestId('plain-note').props.text).toBe(RECOGNITION_COPY.lyrics_plain_sheet);
    expect(screen.getByTestId('plain-body')).toBeTruthy();
    expect(screen.queryByTestId('unsynced-note')).toBeNull();
    expect(screen.queryByTestId('idle-caption')).toBeNull();
    // The chrome takes the song's palette, as for a synced song.
    expect(lastStageProps().source.direction).not.toBeNull();
  });

  it('keeps a plain result with nothing printable as the nameplate, with its note', async () => {
    const plain: LyricResult = { kind: 'plain', track, text: '  \n \n' };
    mockApp({ recognition: createRecognition({ ...IDLE_STATE, result: plain }) });
    const screen = await renderApp();

    expect(lastStageProps().source).toMatchObject({ kind: 'unsynced', reason: 'plain' });
    expect(screen.getByTestId('unsynced-note').props.text).toBe(RECOGNITION_COPY.lyrics_unsynced);
  });

  it('renders the lyric stage in idle with no track', async () => {
    mockApp();
    const screen = await renderApp();

    expect(lastStageProps().source).toEqual({ kind: 'idle', direction: null, track: null });
    expect(screen.queryByTestId('idle-caption')).toBeNull();
  });

  it('in Expo Go the recognize button is disabled with the development build copy and the fixture still plays', async () => {
    const emitter = createEarEmitter();
    const { recognition } = mockApp({
      ear: createEar({ kind: 'meter', emitter }),
      recognition: createRecognition(UNAVAILABLE_STATE),
    });
    const screen = await renderApp();
    await showControls(screen);

    const button = screen.getByRole('button', { name: '曲を読み取る' });
    expect(button.props.accessibilityState).toEqual(expect.objectContaining({ disabled: true }));
    expect(screen.getByText(RECOGNITION_COPY.unavailable)).toBeTruthy();
    await fireEvent.press(button);
    expect(recognition.recognize).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByTestId('fixture-control'));
    const props = lastStageProps();
    if (props.source.kind !== 'synced') throw new Error(`expected a synced source, got ${props.source.kind}`);
    expect(props.source.track).toEqual(FIXTURE_TRACK);
    // Stop the fixture so its pill's refresh interval cannot fire after the test.
    await fireEvent(screen.getByTestId('fixture-control'), 'longPress');
  });

  it('auto recognition fires on the first sound when enabled and native, not when disabled or on the meter ear', async () => {
    const cases: Array<{ kind: Ear['kind']; autoRecognize: boolean; fires: boolean }> = [
      { kind: 'native', autoRecognize: true, fires: true },
      { kind: 'native', autoRecognize: false, fires: false },
      { kind: 'meter', autoRecognize: true, fires: false },
    ];
    for (const { kind, autoRecognize, fires } of cases) {
      const emitter = createEarEmitter();
      const { recognition } = mockApp({
        ear: createEar({ kind, emitter }),
        recognition: createRecognition(kind === 'meter' ? UNAVAILABLE_STATE : IDLE_STATE),
        settings: createSettings(autoRecognize),
      });
      const screen = await renderApp();

      // Silence never fires...
      for (let t = 0; t <= 700; t += 20) {
        await act(async () => emitter.emit(frame(t, 0)));
      }
      expect(recognition.recognize).not.toHaveBeenCalled();

      // ...the first sound does, once, only for the enabled native ear.
      for (let t = 720; t <= 860; t += 20) {
        await act(async () => emitter.emit(frame(t, 0.3)));
      }
      expect(recognition.recognize).toHaveBeenCalledTimes(fires ? 1 : 0);
      await screen.unmount();
    }
  });

  it.each([true, false])('checks once when listening resumes with automatic recognition %s', async (enabled) => {
    const ear = { ...createEar({ status: 'requesting' }), longResumeCount: 0 };
    const { recognition } = mockApp({ ear, settings: createSettings(enabled) });
    const screen = await renderApp();
    ear.longResumeCount++;
    await screen.rerender(app());
    expect(recognition.recognize).not.toHaveBeenCalled();
    ear.status = 'listening';
    await screen.rerender(app());
    await screen.rerender(app());
    expect(recognition.recognize).toHaveBeenCalledTimes(enabled ? 1 : 0);
  });

  it('does not auto-recognize while the ear is not listening', async () => {
    const emitter = createEarEmitter();
    const { recognition } = mockApp({ ear: createEar({ status: 'requesting', emitter }) });
    await renderApp();

    await silenceThenSound(emitter);
    expect(recognition.recognize).not.toHaveBeenCalled();
  });

  it('does not auto-recognize before the stored settings have loaded', async () => {
    const emitter = createEarEmitter();
    const { recognition } = mockApp({
      ear: createEar({ emitter }),
      settings: createSettings(true, false),
    });
    await renderApp();

    await silenceThenSound(emitter);
    expect(recognition.recognize).not.toHaveBeenCalled();
  });

  it('opens the settings sheet from the controls and toggles auto recognition', async () => {
    const { settings } = mockApp({ settings: createSettings(true) });
    const screen = await renderApp();
    expect(screen.queryByLabelText('曲の自動読み取り')).toBeNull();

    await showControls(screen);
    await fireEvent.press(screen.getByRole('button', { name: '設定' }));
    const toggle = screen.getByLabelText('曲の自動読み取り');
    expect(toggle.props.value).toBe(true);

    await fireEvent(toggle, 'valueChange', false);
    expect(settings.update).toHaveBeenCalledWith({ autoRecognize: false });

    await fireEvent.press(screen.getByRole('button', { name: '閉じる' }));
    expect(screen.queryByLabelText('曲の自動読み取り')).toBeNull();
  });

  it('hands the stage the pattern fixed in the settings, and saves another choice', async () => {
    const unavailable: LyricResult = { kind: 'lyrics_unavailable', track };
    const { settings } = mockApp({
      recognition: createRecognition({ ...IDLE_STATE, result: unavailable }),
      settings: createSettings(true, true, 'snow'),
    });
    const screen = await renderApp();
    expect(lastStageProps().source).toMatchObject({ kind: 'unsynced', pattern: 'snow' });

    await showControls(screen);
    await fireEvent.press(screen.getByTestId('background-option-auto'));
    expect(settings.update).toHaveBeenCalledWith({ pattern: 'auto' });
  });

  it('a background picked in the strip is on stage at once, in the middle of a line, and marked there', async () => {
    const synced: TimestampedLyricResult = {
      kind: 'timestamped',
      track,
      lines: [
        { startMs: 0, text: '夜の底で' },
        { startMs: 600_000, text: '朝の端まで' },
      ],
      anchor: { offsetMs: 0, anchoredAtMonotonicMs: performance.now() },
    };
    const recognition = createRecognition({ ...IDLE_STATE, result: synced });
    const { settings } = mockApp({ recognition });
    const screen = await renderApp();
    await showControls(screen);
    await screen.findByTestId('pattern-line-band-rule-bars');
    // `bars` is on until the song's draw: no item is on stage, 自動 is the choice.
    expect(screen.getByTestId('background-check-auto')).toBeTruthy();
    expect(screen.queryAllByTestId(/^background-shown-/)).toHaveLength(0);

    await fireEvent.press(screen.getByTestId('background-option-snow'));
    expect(settings.update).toHaveBeenCalledWith({ pattern: 'snow' });
    mockApp({ recognition, settings: createSettings(true, true, 'snow') });
    await screen.rerender(app());

    const { source } = lastStageProps();
    if (source.kind !== 'synced') throw new Error(`expected a synced source, got ${source.kind}`);
    expect(source.scheduled.index).toBe(0);
    expect(screen.getByTestId('pattern-line-band-rule-snow')).toBeTruthy();
    expect(screen.getByTestId('background-check-snow')).toBeTruthy();
    expect(screen.getByTestId('background-shown-snow')).toBeTruthy();
    expect(screen.queryByTestId('background-note')).toBeNull();
  });

  it('marks the background on stage under 自動 as well', async () => {
    // The lyric sheet always stands on `bars-bold` (design spec §9.1).
    const plain: LyricResult = { kind: 'plain', track, text: '夜の底で' };
    mockApp({ recognition: createRecognition({ ...IDLE_STATE, result: plain }) });
    const screen = await renderApp();
    await showControls(screen);

    expect(screen.getByTestId('background-check-auto')).toBeTruthy();
    expect(screen.getByTestId('background-shown-bars-bold')).toBeTruthy();
  });

  // Rewritten 2027-01-02: a back pattern now lies under the clock's own row, so
  // only a fixed foot pattern is out of view there. Rendered with motion, as
  // App.tsx does: under reduced motion no stage has an underlay.
  it('shows a fixed back pattern under the clock, and says that a fixed foot pattern does not show there', async () => {
    const moving: AppProps = { reducedMotion: false };
    mockApp({ settings: createSettings(true, true, 'snow') });
    const screen = await renderApp(moving);
    await showControls(screen);
    expect(screen.getByTestId('under-pattern-idle-band-rule-snow')).toBeTruthy();
    expect(screen.getByTestId('background-shown-snow')).toBeTruthy();
    expect(screen.queryByTestId('background-note')).toBeNull();

    mockApp({ settings: createSettings(true, true, 'wave') });
    await screen.rerender(app(moving));
    expect(screen.queryAllByTestId(/^under-pattern-/)).toHaveLength(0);
    expect(screen.getByText('時計と歌詞カードの画面では、この背景は出ません。')).toBeTruthy();

    mockApp({ settings: createSettings(true, true, 'bars') });
    await screen.rerender(app(moving));
    expect(screen.queryByTestId('background-note')).toBeNull();

    mockApp();
    await screen.rerender(app(moving));
    expect(screen.queryByTestId('background-note')).toBeNull();
  });

  it('says that a fixed back pattern does not show under 控えめ, and nothing of one at the foot', async () => {
    const unavailable: LyricResult = { kind: 'lyrics_unavailable', track };
    const recognition = createRecognition({ ...IDLE_STATE, result: unavailable });
    const subtle = (pattern: PatternChoice) => {
      const settings = createSettings(true, true, pattern);
      settings.settings.intensity = 'subtle';
      return settings;
    };
    mockApp({ recognition, settings: subtle('snow') });
    const screen = await renderApp();
    await showControls(screen);
    expect(screen.getByText('演出の強さが「控えめ」の間、この背景は出ません。')).toBeTruthy();

    mockApp({ recognition, settings: subtle('wave') });
    await screen.rerender(app());
    expect(screen.queryByTestId('background-note')).toBeNull();
  });

  it('the settings sheet holds the two settings and the preview mode, and no background choice', async () => {
    mockApp();
    const screen = await renderApp();
    await showControls(screen);
    await fireEvent.press(screen.getByRole('button', { name: '設定' }));

    const sheet = within(screen.getByTestId('settings-sheet'));
    expect(sheet.getByText('曲の自動読み取り')).toBeTruthy();
    expect(sheet.getByText('演出の強さ')).toBeTruthy();
    expect(sheet.getByText('プレビューモード')).toBeTruthy();
    expect(sheet.queryByText('Decisions（背景の選択）')).toBeNull();
    expect(sheet.queryByText('Muse接続（演出案）')).toBeNull();
    expect(sheet.queryAllByTestId(/^(pattern|background)-option-/)).toHaveLength(0);
  });

  it('the preview switch and the two under it each save their own value only', async () => {
    const settings = createSettings();
    Object.assign(settings.settings, {
      previewMaster: true,
      previewMode: true,
      bridgeToken: 'fake-token',
      museMode: true,
    });
    mockApp({ settings });
    const screen = await renderApp();
    await showControls(screen);
    await fireEvent.press(screen.getByRole('button', { name: '設定' }));
    for (const id of ['preview-row', 'decisions-row', 'muse-row']) {
      await fireEvent.press(screen.getByTestId(id));
    }
    expect(settings.update.mock.calls).toEqual([
      [{ previewMaster: false }],
      [{ previewMode: false }],
      [{ museMode: false }],
    ]);
  });

  it('shows the pattern readout in development builds only', async () => {
    const flags = globalThis as unknown as { __DEV__: boolean };
    const before = flags.__DEV__;
    try {
      for (const dev of [true, false]) {
        flags.__DEV__ = dev;
        mockApp();
        const screen = await renderApp();
        await showControls(screen);
        await fireEvent.press(screen.getByRole('button', { name: '設定' }));
        expect(screen.getByTestId('settings-sheet')).toBeTruthy();
        expect(screen.queryByTestId('pattern-reading') !== null).toBe(dev);
        await screen.unmount();
      }
    } finally {
      flags.__DEV__ = before;
    }
  });

  it('hands the stage the intensity, and saves another choice', async () => {
    const settings = createSettings();
    settings.settings.intensity = 'bold';
    mockApp({ settings });
    const screen = await renderApp();
    expect(lastStageProps().intensity).toBe('bold');

    await showControls(screen);
    await fireEvent.press(screen.getByRole('button', { name: '設定' }));
    await fireEvent.press(screen.getByTestId('intensity-option-subtle'));
    expect(settings.update).toHaveBeenCalledWith({ intensity: 'subtle' });
  });

  it('ignores a pattern choice until the settings have loaded', async () => {
    const { settings } = mockApp({ settings: createSettings(true, false) });
    const screen = await renderApp();

    await showControls(screen);
    await fireEvent.press(screen.getByTestId('background-option-rain'));
    await fireEvent.press(screen.getByRole('button', { name: '設定' }));
    await fireEvent.press(screen.getByTestId('intensity-option-bold'));
    expect(settings.update).not.toHaveBeenCalled();
  });

  it('ignores the auto recognition toggle until the settings have loaded', async () => {
    const { settings } = mockApp({ settings: createSettings(false, false) });
    const screen = await renderApp();

    await showControls(screen);
    await fireEvent.press(screen.getByRole('button', { name: '設定' }));
    await fireEvent(screen.getByLabelText('曲の自動読み取り'), 'valueChange', true);
    expect(settings.update).not.toHaveBeenCalled();
  });

  describe('the controls come up on a tap and leave by themselves (design spec §10.2)', () => {
    it('at rest the stage is alone: no controls are drawn', async () => {
      mockApp();
      const screen = await renderApp();

      expect(screen.queryByTestId('controls-stack')).toBeNull();
      expect(screen.queryByTestId('recognize-button')).toBeNull();
      expect(screen.queryByTestId('settings-button')).toBeNull();
      expect(screen.queryByTestId('background-strip')).toBeNull();
      expect(screen.getByRole('button', { name: '操作を表示' })).toBeTruthy();
      // The wordmark and the status are part of the object's face, not controls.
      expect(screen.getByText('MUSICAGE')).toBeTruthy();
      expect(screen.getByTestId('lyric-stage')).toBeTruthy();
    });

    it('a tap on the stage shows them, and a second tap sends them away', async () => {
      mockApp();
      const screen = await renderApp();
      const user = userEvent.setup();

      await user.press(screen.getByRole('button', { name: '操作を表示' }));
      await screen.findByRole('button', { name: '操作を隠す' });
      expect(screen.getByTestId('controls-stack').props.pointerEvents).toBe('auto');
      expect(screen.getByTestId('recognize-button')).toBeTruthy();
      expect(screen.getByTestId('settings-button')).toBeTruthy();

      await user.press(screen.getByRole('button', { name: '操作を隠す' }));
      await screen.findByRole('button', { name: '操作を表示' });
      expect(screen.queryByTestId('controls-stack')).toBeNull();
      expect(screen.getByText('MUSICAGE')).toBeTruthy();
    });

    it('they leave by themselves after the hold time', async () => {
      mockApp();
      const screen = await renderApp({ controlsHoldMs: 150 });

      await showControls(screen);
      expect(within(screen.getByTestId('controls-stack')).getByTestId('background-strip')).toBeTruthy();

      await waitFor(() => expect(screen.queryByTestId('controls-stack')).toBeNull());
      expect(screen.queryByTestId('background-strip')).toBeNull();
      expect(screen.getByRole('button', { name: '操作を表示' })).toBeTruthy();
    });

    it('they stay while the settings sheet is open, and leave after it closes', async () => {
      mockApp();
      const screen = await renderApp({ controlsHoldMs: 150 });

      await showControls(screen);
      await fireEvent.press(screen.getByRole('button', { name: '設定' }));
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 400));
      });
      expect(screen.getByTestId('controls-stack')).toBeTruthy();
      expect(screen.getByLabelText('曲の自動読み取り')).toBeTruthy();

      await fireEvent.press(screen.getByRole('button', { name: '閉じる' }));
      await waitFor(() => expect(screen.queryByTestId('controls-stack')).toBeNull());
    });

    it('a mic that is not running gets its way back there, with the reason', async () => {
      const { ear } = mockApp({ ear: createEar({ status: 'denied' }) });
      const screen = await renderApp();
      // Not on the stage at rest (spec §7: failures are read only with the controls up).
      expect(screen.queryByTestId('microphone-button')).toBeNull();

      await showControls(screen);
      expect(screen.getByText('マイクを許可すると、音に反応する映像が動きます。')).toBeTruthy();
      await fireEvent.press(screen.getByRole('button', { name: 'マイクをもう一度試す' }));
      expect(ear.retry).toHaveBeenCalledTimes(1);
    });

    it('with a synced song on stage the controls offer a re-sync, which asks for a match', async () => {
      const synced: TimestampedLyricResult = {
        kind: 'timestamped',
        track,
        lines: [{ startMs: 0, text: '夜の底で' }],
        anchor: { offsetMs: 0, anchoredAtMonotonicMs: performance.now() },
      };
      const { recognition } = mockApp({
        recognition: createRecognition({ ...IDLE_STATE, result: synced }),
        // Auto recognition off, so the only request is the pressed one.
        settings: createSettings(false),
      });
      const screen = await renderApp();

      await showControls(screen);
      await fireEvent.press(screen.getByRole('button', { name: '再同期' }));
      expect(recognition.recognize).toHaveBeenCalledTimes(1);
    });
  });

  it('shows the fixture control in development and activates fixture playback', async () => {
    mockApp();
    const screen = await renderApp();

    expect(screen.getByTestId('fixture-control')).toBeTruthy();
    expect(screen.getByText('FIX OFF')).toBeTruthy();
    expect(lastStageProps().source.kind).toBe('idle');

    await fireEvent.press(screen.getByTestId('fixture-control'));

    const props = lastStageProps();
    expect(screen.queryByText('FIX OFF')).toBeNull();
    if (props.source.kind !== 'synced') throw new Error(`expected a synced source, got ${props.source.kind}`);
    expect(props.source.track).toEqual(FIXTURE_TRACK);
    expect(props.source.lines.length).toBeGreaterThan(0);
    expect(props.source.direction.lines).toHaveLength(props.source.lines.length);
    // The scheduled line and the stage clock are both on performance.now().
    expect(props.nowMonotonicMs).toBeGreaterThanOrEqual(props.source.scheduled.startedAtMs);

    await fireEvent(screen.getByTestId('fixture-control'), 'longPress');
    expect(lastStageProps().source.kind).toBe('idle');
    expect(screen.getByText('FIX OFF')).toBeTruthy();
  });

  it('keeps the stage inside the drifting text layer', async () => {
    mockApp();
    const screen = await renderApp();

    const textLayer = screen.getByTestId('text-layer');
    expect(within(textLayer).getByTestId('lyric-stage')).toBeTruthy();
    expect(within(textLayer).getByText('MUSICAGE')).toBeTruthy();
  });

  it('does not re-anchor the stage clock on ear frames', async () => {
    const emitter = createEarEmitter();
    mockApp({ ear: createEar({ emitter }), settings: createSettings(false) });
    await renderApp();
    const anchor = lastStageProps().nowMonotonicMs;
    const renders = (LyricStage as unknown as jest.Mock).mock.calls.length;

    for (let t = 0; t <= 300; t += 20) {
      await act(async () => emitter.emit(frame(t, 0.1)));
    }

    expect((LyricStage as unknown as jest.Mock).mock.calls.length).toBeGreaterThan(renders);
    expect(lastStageProps().nowMonotonicMs).toBe(anchor);
  });

  describe('with a mocked monotonic clock', () => {
    // Jest's fake timers break Reanimated's mocked frame-callback registry, so
    // the 50 ms interval runs on real timers and only performance.now() is moved.
    let clockMs = 10_000;
    beforeEach(() => {
      clockMs = 10_000;
      jest.spyOn(performance, 'now').mockImplementation(() => clockMs);
    });
    afterEach(() => jest.restoreAllMocks());

    it('passes a timestamped result to the stage as a synced source', async () => {
      const result: TimestampedLyricResult = {
        kind: 'timestamped',
        track,
        lines: [
          { startMs: 0, text: '夜の底で' },
          { startMs: 4_000, text: '走れ！' },
        ],
        anchor: { offsetMs: 1_000, anchoredAtMonotonicMs: 10_000 },
      };
      mockApp({ recognition: createRecognition({ ...IDLE_STATE, result }) });
      await renderApp();

      const synced = () => {
        const { source } = lastStageProps();
        if (source.kind !== 'synced') throw new Error(`expected a synced source, got ${source.kind}`);
        return source;
      };
      expect(synced().lines).toBe(result.lines);
      expect(synced().track).toEqual({ title: track.title, artist: track.artist });
      expect(synced().scheduled.index).toBe(0);

      clockMs = 13_100; // song position 4_100 ms → line 1
      await waitFor(() => expect(synced().scheduled.index).toBe(1));
      expect(lastStageProps().nowMonotonicMs).toBe(synced().scheduled.startedAtMs);
    });

    it('follows a song change: a short gap in the middle of a recognized song asks for a match, and the stage keeps its song meanwhile', async () => {
      // A long made-up song, so the clock stays far from its last line.
      const result: TimestampedLyricResult = {
        kind: 'timestamped',
        track,
        lines: [
          { startMs: 0, text: '夜の底で' },
          { startMs: 4_000, text: '走れ！' },
          { startMs: 600_000, text: '朝の端まで' },
        ],
        anchor: { offsetMs: 1_000, anchoredAtMonotonicMs: 10_000 },
      };
      const emitter = createEarEmitter();
      const { recognition } = mockApp({
        ear: createEar({ emitter }),
        recognition: createRecognition({ ...IDLE_STATE, result }),
      });
      await renderApp();

      // Ear frames run on their own timestamps; the follower reads the clock.
      let frameMs = 0;
      const emit = async (level: number, forMs: number) => {
        for (const end = frameMs + forMs; frameMs < end; frameMs += 20) {
          clockMs += 20;
          await act(async () => emitter.emit(frame(frameMs, level)));
        }
      };

      // The first sound asks once, as before (the sure case).
      await emit(0.3, 300);
      expect(recognition.recognize).toHaveBeenCalledTimes(1);

      // Well inside the song, after the settle time: music, 2 s without sound
      // (too short to be "the needle was lifted"), then music again.
      // (Before the patrol interval is over: that is the next test.)
      clockMs = 50_000;
      await emit(0.3, 400);
      expect(recognition.recognize).toHaveBeenCalledTimes(1);
      await emit(0, 2_000);
      expect(recognition.recognize).toHaveBeenCalledTimes(1);
      await emit(0.3, 300);
      expect(recognition.recognize).toHaveBeenCalledTimes(2);

      // Nothing was confirmed, so the stage still shows the recognized song.
      const { source } = lastStageProps();
      if (source.kind !== 'synced') throw new Error(`expected a synced source, got ${source.kind}`);
      expect(source.lines).toBe(result.lines);

      // The next gap comes inside the interval: it does not ask again at once.
      await emit(0, 2_000);
      await emit(0.3, 300);
      expect(recognition.recognize).toHaveBeenCalledTimes(2);
    });

    it('follows a song change that gives no sign: with unbroken sound it asks for a match once the patrol interval has passed', async () => {
      // A long made-up song, so the clock stays far from its last line.
      const result: TimestampedLyricResult = {
        kind: 'timestamped',
        track,
        lines: [
          { startMs: 0, text: '夜の底で' },
          { startMs: 4_000, text: '走れ！' },
          { startMs: 600_000, text: '朝の端まで' },
        ],
        anchor: { offsetMs: 1_000, anchoredAtMonotonicMs: 10_000 },
      };
      const emitter = createEarEmitter();
      const { recognition } = mockApp({
        ear: createEar({ emitter }),
        recognition: createRecognition({ ...IDLE_STATE, result }),
      });
      await renderApp();

      // The same level throughout: no gap and no change of the sound.
      let frameMs = 0;
      const emit = async (forMs: number) => {
        for (const end = frameMs + forMs; frameMs < end; frameMs += 20) {
          clockMs += 20;
          await act(async () => emitter.emit(frame(frameMs, 0.3)));
        }
      };

      // The first sound asks once (the sure case).
      await emit(300);
      expect(recognition.recognize).toHaveBeenCalledTimes(1);

      // Short of the patrol interval: nothing.
      clockMs += FOLLOW_PATROL_MS - 5_000;
      await emit(300);
      expect(recognition.recognize).toHaveBeenCalledTimes(1);

      // Past it, with the music still going: it asks, and only once.
      clockMs += 5_000;
      await emit(300);
      expect(recognition.recognize).toHaveBeenCalledTimes(2);
      await emit(300);
      expect(recognition.recognize).toHaveBeenCalledTimes(2);

      // Asking changed nothing on stage.
      const { source } = lastStageProps();
      if (source.kind !== 'synced') throw new Error(`expected a synced source, got ${source.kind}`);
      expect(source.lines).toBe(result.lines);
    });

    it.each([true, false])('no song found with the music going on: listens again by itself only with automatic recognition (%s), and says so', async (auto) => {
      const emitter = createEarEmitter();
      const ear = createEar({ emitter });
      const settings = createSettings(auto);
      const recognition = createRecognition();
      const show = (state: Partial<RecognitionViewState>) =>
        mockApp({ ear, settings, recognition: { ...recognition, state: { ...IDLE_STATE, ...state } } });
      show({});
      const screen = await renderApp();

      let frameMs = 0;
      const emit = async (forMs: number, level = 0.3) => {
        for (const end = frameMs + forMs; frameMs < end; frameMs += 20) {
          clockMs += 20;
          await act(async () => emitter.emit(frame(frameMs, level)));
        }
      };
      const asked = auto ? 1 : 0;
      await emit(300);
      expect(recognition.recognize).toHaveBeenCalledTimes(asked);

      show({ phase: 'listening' });
      await screen.rerender(app());
      expect(screen.getByText('MATCHING')).toBeTruthy();
      clockMs += 20_000;
      show({ message: RECOGNITION_COPY.match_timeout, retryable: true });
      await screen.rerender(app());
      expect(screen.getByText(auto ? 'RETRYING' : 'LISTENING')).toBeTruthy();
      // No blinking: the same still dot as while listening.
      expect(screen.getByTestId('status-dot-filled')).toBeTruthy();
      await showControls(screen);
      expect(screen.queryAllByText(RECOGNITION_COPY.retrying)).toHaveLength(asked);

      clockMs += SEARCH_BASE_MS - 1_000;
      await emit(300);
      expect(recognition.recognize).toHaveBeenCalledTimes(asked);
      clockMs += 1_000;
      await emit(300);
      expect(recognition.recognize).toHaveBeenCalledTimes(asked * 2);
      if (auto) expect(recognition.recognize).toHaveBeenLastCalledWith('auto');

      // A silent room is waited on, not retried in.
      await emit(1_000, 0);
      expect(screen.getByText('LISTENING')).toBeTruthy();
      expect(screen.queryByText(RECOGNITION_COPY.retrying)).toBeNull();
    });

    describe('a guess at a song not found (design spec §13)', () => {
      const guess = { title: '架空の灯台', artist: '架空の楽団' };
      const reply = {
        candidate: { ...guess, confidence: 0.8, reason: '聞き取れた「灯台」と「錨」の語から、港の歌と判断した。' },
      };

      /** Two matches have found nothing while some words were heard. */
      const renderMissed = async (stored: object = {}) => {
        let transcribe: (t: { text: string }) => void = () => undefined;
        const recognizer = {
          startTranscript: jest.fn().mockResolvedValue(undefined),
          stopTranscript: jest.fn().mockResolvedValue(undefined),
          addTranscriptListener: jest.fn((l: typeof transcribe) => {
            transcribe = l;
            return { remove: () => undefined };
          }),
        };
        const emitter = createEarEmitter();
        const ear: Ear = { ...createEar({ emitter }), recognizer: recognizer as unknown as Ear['recognizer'] };
        const settings = createSettings();
        Object.assign(settings.settings, { previewMaster: true, museMode: true }, stored);
        const send = jest.fn(async (_text: string) => ({ ok: true, text: JSON.stringify(reply) }) as const);
        const museLink = createMuseLink({
          available: true,
          status: { pairing: 'paired', advertisedName: null, nodeId: 'fake-node', hasToken: true, error: null },
          send,
        });
        const recognition = createRecognition();
        const show = (state: Partial<RecognitionViewState>) =>
          mockApp({ ear, settings, museLink, recognition: { ...recognition, state: { ...IDLE_STATE, ...state } } });
        show({});
        const screen = await renderApp();
        for (let t = 0; t < 300; t += 20) {
          clockMs += 20;
          await act(async () => emitter.emit(frame(t, 0.3)));
        }
        const rerender = async (state: Partial<RecognitionViewState>) => {
          show(state);
          await screen.rerender(app());
        };
        for (let i = 0; i < 2; i += 1) {
          await rerender({ phase: 'listening' });
          await rerender({ message: RECOGNITION_COPY.match_timeout, retryable: true });
        }
        await act(async () => transcribe({ text: '架空の港に灯がともる' }));
        return { screen, recognition, recognizer, send, rerender };
      };

      it('stands on the stage without the controls, and a tap takes it', async () => {
        const { screen, recognition, send } = await renderMissed();
        await waitFor(() => expect(screen.getByText('これ？ 架空の灯台／架空の楽団')).toBeTruthy(), { timeout: 3_000 });
        expect(screen.queryByTestId('controls-stack')).toBeNull();
        expect(screen.getByText('RETRYING')).toBeTruthy();
        // The stage underneath is the one that answers the sound without a song.
        expect(lastStageProps().source.kind).toBe('idle');
        expect(send).toHaveBeenCalledTimes(1);
        // Nothing is confirmed by itself.
        expect(recognition.adopt).not.toHaveBeenCalled();
        await fireEvent.press(screen.getByTestId('guess-confirm'));
        expect(recognition.adopt).toHaveBeenCalledWith(expect.objectContaining(guess));
      });

      it('the cross turns it down without stopping the search', async () => {
        const { screen, recognition } = await renderMissed();
        await waitFor(() => expect(screen.getByTestId('guess-bar')).toBeTruthy(), { timeout: 3_000 });
        await fireEvent.press(screen.getByTestId('guess-reject'));
        expect(screen.queryByTestId('guess-bar')).toBeNull();
        expect(screen.getByText('RETRYING')).toBeTruthy();
        expect(recognition.adopt).not.toHaveBeenCalled();
        expect(recognition.cancel).not.toHaveBeenCalled();
      });

      it('goes as soon as ShazamKit has an answer', async () => {
        const { screen, rerender } = await renderMissed();
        await waitFor(() => expect(screen.getByTestId('guess-bar')).toBeTruthy(), { timeout: 3_000 });
        await rerender({ phase: 'listening' });
        expect(screen.getByTestId('guess-bar')).toBeTruthy();
        await rerender({ phase: 'resolving_lyrics' });
        expect(screen.queryByTestId('guess-bar')).toBeNull();
      });

      it.each([
        ['the preview mode off', { previewMaster: false }],
        ['the Muse connection off', { museMode: false }],
        ['automatic recognition off', { autoRecognize: false }],
      ])('%s: nothing is written down, asked or shown', async (_name, stored) => {
        const { screen, recognizer, send } = await renderMissed(stored);
        await act(async () => new Promise((resolve) => setTimeout(resolve, 1_500)));
        expect(recognizer.startTranscript).not.toHaveBeenCalled();
        expect(send).not.toHaveBeenCalled();
        expect(screen.queryByTestId('guess-bar')).toBeNull();
      });

      it('taken, its lyrics are the sheet that follows nothing, and the note says why', async () => {
        const result: LyricResult = { kind: 'plain', track, text: '夜の底で', unplaced: true };
        mockApp({ recognition: createRecognition({ ...IDLE_STATE, result }) });
        const screen = await renderApp();
        await waitFor(() => expect(screen.getByTestId('plain-note').props.text).toBe(RECOGNITION_COPY.lyrics_unplaced));
      });
    });

    describe('the preview mode (design spec §11)', () => {
      const unavailable: LyricResult = { kind: 'lyrics_unavailable', track };
      const realFetch = globalThis.fetch;
      const fetchMock = jest.fn();
      beforeEach(() => {
        fetchMock.mockReset();
        globalThis.fetch = fetchMock as unknown as typeof fetch;
      });
      afterEach(() => {
        globalThis.fetch = realFetch;
      });

      /** The app with a song that has been heard long enough for its draw. */
      const renderHeard = async (
        preview: { previewMaster?: boolean; previewMode: boolean; bridgeToken: string },
        pattern: PatternChoice = 'auto',
      ) => {
        const emitter = createEarEmitter();
        const settings = createSettings(false, true, pattern);
        Object.assign(settings.settings, { previewMaster: true }, preview);
        mockApp({
          ear: createEar({ emitter }),
          recognition: createRecognition({ ...IDLE_STATE, result: unavailable }),
          settings,
        });
        const screen = await renderApp();
        for (let t = 0; t < 12_000; t += 1_000) {
          await act(async () => {
            for (let s = t; s < t + 1_000; s += 50) {
              clockMs = 10_000 + s;
              emitter.emit(frame(clockMs, 0.3));
            }
          });
        }
        return screen;
      };
      const stagePattern = () => {
        const { source } = lastStageProps();
        return source.kind === 'idle' ? undefined : source.pattern;
      };

      it.each([
        ['Decisions off', { previewMaster: true, previewMode: false }],
        ['the preview mode off over it', { previewMaster: false, previewMode: true }],
      ])('%s: nothing is asked and nothing is printed', async (_name, off) => {
        const screen = await renderHeard({ ...off, bridgeToken: 'fake-token' });
        expect(stagePattern()).toBeTruthy();
        expect(screen.queryByTestId('preview-line-0')).toBeNull();
        expect(fetchMock).not.toHaveBeenCalled();
      });

      it('on without a token: the device chooses, and the stage says so', async () => {
        const screen = await renderHeard({ previewMode: true, bridgeToken: '' });
        expect(stagePattern()).toBeTruthy();
        expect(screen.getByText(/^端末内: .+（トークン未入力のため）$/)).toBeTruthy();
        expect(fetchMock).not.toHaveBeenCalled();
      });

      it('on: the answer goes on stage, and the request names no song', async () => {
        let asked = '';
        fetchMock.mockImplementation(async (_url: string, init: { body: string }) => {
          const { questions } = JSON.parse(init.body) as {
            questions: { background: { criteria: Record<string, string> } };
          };
          asked = Object.keys(questions.background.criteria)[0]!;
          return {
            ok: true,
            status: 200,
            json: async () => ({ answers: { background: { choice: asked, confidence: 0.82 } } }),
          };
        });
        const screen = await renderHeard({ previewMode: true, bridgeToken: 'fake-token' });
        await waitFor(() => expect(screen.getByText(/^Decisions: .+確信度0\.82/)).toBeTruthy(), { timeout: 3_000 });
        expect(stagePattern()).toBe(asked);
        expect(screen.getByText(/^端末内なら: /)).toBeTruthy();
        const body = (fetchMock.mock.calls[0]![1] as { body: string }).body;
        for (const secret of [track.title, track.artist, track.trackId, 'fake-token']) {
          expect(body).not.toContain(secret);
        }
      });

      it('a fixed background is never replaced, nor asked about', async () => {
        const screen = await renderHeard({ previewMode: true, bridgeToken: 'fake-token' }, 'snow');
        expect(stagePattern()).toBe('snow');
        expect(screen.getByText('固定中: 雪（Decisionsは選びません）')).toBeTruthy();
        expect(fetchMock).not.toHaveBeenCalled();
      });
    });

    describe('the Muse staging (design spec §12)', () => {
      const result: TimestampedLyricResult = {
        kind: 'timestamped',
        track: { ...track, ...SONG.track },
        lines: MUSE_LINES,
        anchor: { offsetMs: 1_000, anchoredAtMonotonicMs: 10_000 },
      };
      const paired = { pairing: 'paired', advertisedName: null, nodeId: 'fake-node', hasToken: true, error: null } as const;
      const renderMuse = async (send: MuseLink['send'], stored: object = {}, over: Partial<MuseLink> = {}) => {
        const settings = createSettings(false);
        Object.assign(settings.settings, { previewMaster: true, museMode: true }, stored);
        mockApp({
          recognition: createRecognition({ ...IDLE_STATE, result }),
          settings,
          museLink: createMuseLink({ available: true, status: paired, send, ...over }),
        });
        return renderApp({ controlsHoldMs: 60_000 });
      };
      const synced = () => {
        const { source } = lastStageProps();
        if (source.kind !== 'synced') throw new Error(`expected a synced source, got ${source.kind}`);
        return source;
      };
      const nextLine = async (index: number) => {
        clockMs = 10_000 - 1_000 + MUSE_LINES[index]!.startMs + 100;
        await waitFor(() => expect(synced().scheduled.index).toBe(index));
      };

      it('the score comes on with the next line; one tap goes to the default and back', async () => {
        let answer: (value: { ok: true; text: string }) => void = () => undefined;
        const send = jest.fn(
          (_text: string) => new Promise<{ ok: true; text: string }>((resolve) => {
            answer = resolve;
          }),
        );
        const screen = await renderMuse(send);
        await waitFor(() => expect(screen.getByText('既定の演出（AI案を生成中）')).toBeTruthy());
        expect(send).toHaveBeenCalledTimes(1);
        for (const { text } of MUSE_LINES) {
          if (text !== '') expect(send.mock.calls[0]![0]).not.toContain(text);
        }
        await waitFor(() => expect(synced().scheduled.index).toBe(0));
        const own = synced().direction;

        await act(async () => answer({ ok: true, text: JSON.stringify(SCORE) }));
        expect(screen.getByText('AI案「錨と灯台」に切り替え待ち')).toBeTruthy();
        expect(synced().direction).toBe(own);
        await nextLine(1);
        expect(synced().pattern).toBe('fog');
        expect(synced().direction).not.toBe(own);
        expect(screen.getByText('AI案「錨と灯台」')).toBeTruthy();

        await fireEvent.press(screen.getByTestId('muse-toggle'));
        expect(screen.getByText('既定の演出に切り替え待ち')).toBeTruthy();
        await nextLine(3);
        expect(synced().direction).toBe(own);
        await fireEvent.press(screen.getByTestId('muse-toggle'));
        await nextLine(4);
        expect(synced().pattern).toBe('rain');
        expect(send).toHaveBeenCalledTimes(1);
      });

      it('a failure leaves the default on, says why, and asks again only on a press', async () => {
        const send = jest.fn(async () => ({ ok: false, code: 'network' }) as const);
        const screen = await renderMuse(send);
        await waitFor(() => expect(screen.getByText('既定の演出（AI案なし・通信エラー）')).toBeTruthy());
        expect(synced().lines).toBe(result.lines);
        expect(screen.queryByTestId('muse-toggle')).toBeNull();
        await showControls(screen);
        expect(screen.getByTestId('muse-retry')).toBeTruthy();
        expect(send).toHaveBeenCalledTimes(1);
      });

      it.each([
        ['with a token it judges the moment only', 'fake-token', '強弱: 端末内（Decisionsの判断待ち・背景はAI案）'],
        ['without one it is stopped', '', 'Decisions: 停止中（トークン未入力・背景はAI案）'],
      ])('Decisions leaves the background to the score, and the stage says so: %s', async (_name, bridgeToken, line) => {
        const send = jest.fn(async () => ({ ok: true, text: JSON.stringify(SCORE) }) as const);
        const screen = await renderMuse(send, { previewMode: true, bridgeToken });
        await waitFor(() => expect(screen.getByTestId('muse-toggle')).toBeTruthy());
        await nextLine(1);
        expect(screen.getByText(line)).toBeTruthy();
        expect(lastStageProps().moment).toBeNull();
      });

      it('the log shows what was invented and from what', async () => {
        const send = jest.fn(async () => ({ ok: true, text: JSON.stringify(SCORE) }) as const);
        const screen = await renderMuse(send);
        await waitFor(() => expect(screen.getByTestId('muse-toggle')).toBeTruthy());
        expect(screen.queryByTestId('muse-log-open')).toBeNull();
        await showControls(screen);
        await fireEvent.press(screen.getByTestId('muse-log-open'));
        const log = within(screen.getByTestId('muse-log'));
        const reasons = [SCORE.theme!.reason, ...SCORE.scenes.map(({ reason }) => reason)];
        for (const text of [SCORE.system, SCORE.concept, SCORE.invention, ...reasons]) {
          expect(log.getByText(text)).toBeTruthy();
        }
        expect(log.getByText('テーマ: 雨（曲名・アルバム名から判断）')).toBeTruthy();
        expect(log.getByText('区間2（サビ）から: 雨')).toBeTruthy();
        await fireEvent.press(screen.getByTestId('muse-log-close'));
        expect(screen.queryByTestId('muse-log')).toBeNull();
      });

      it.each([
        ['off', { museMode: false }, {}, null],
        ['the preview mode off over it', { previewMaster: false }, {}, null],
        ['unpaired', {}, { status: { ...paired, pairing: 'unpaired' } }, '既定の演出（Museと未ペアリング）'],
      ] as const)('%s: nothing is asked, and the stage is the default’s', async (_name, stored, over, line) => {
        const send = jest.fn();
        const screen = await renderMuse(send, stored, over);
        await waitFor(() => expect(synced().scheduled.index).toBe(0));
        expect(send).not.toHaveBeenCalled();
        if (line === null) expect(screen.queryByTestId('muse-bar')).toBeNull();
        else expect(screen.getByText(line)).toBeTruthy();
      });
    });

    it('advances the fixture from its first line to its second on the scheduler tick', async () => {
      mockApp();
      const screen = await renderApp();
      await fireEvent.press(screen.getByTestId('fixture-control'));

      const scheduledLine = () => {
        const { source } = lastStageProps();
        if (source.kind !== 'synced') throw new Error(`expected a synced source, got ${source.kind}`);
        return { index: source.scheduled.index, startedAtMs: source.scheduled.startedAtMs };
      };
      expect(scheduledLine().index).toBe(-1);
      // Before the first line the song goes on: an interlude, which keeps the
      // song's pattern (design spec §9.4 decision 5), not the idle clock's.
      expect(lastStageProps().source).toMatchObject({ kind: 'synced', interlude: true });

      // The fixture's first line starts at 0:02 and its second at 0:06.
      clockMs += 2_050;
      await waitFor(() => expect(scheduledLine().index).toBe(0));
      expect(lastStageProps().source).toMatchObject({ kind: 'synced', interlude: false });
      const first = scheduledLine();
      expect(first.startedAtMs).toBe(clockMs);
      expect(lastStageProps().nowMonotonicMs).toBe(first.startedAtMs);

      clockMs += 4_000;
      await waitFor(() => expect(scheduledLine().index).toBe(1));
      const second = scheduledLine();
      expect(second.index).toBe(1);
      expect(second.startedAtMs).toBeGreaterThan(first.startedAtMs);
      // The anchor moves only with the line, onto the same clock reading.
      expect(lastStageProps().nowMonotonicMs).toBe(second.startedAtMs);
      await fireEvent(screen.getByTestId('fixture-control'), 'longPress');
    });

    it('returns the stage to idle 15 s after the last fixture line', async () => {
      mockApp();
      const screen = await renderApp();
      await fireEvent.press(screen.getByTestId('fixture-control'));

      const scheduled = () => {
        const { source } = lastStageProps();
        if (source.kind !== 'synced') throw new Error(`expected a synced source, got ${source.kind}`);
        return source.scheduled;
      };
      const lines = parseLrc(FIXTURE_LRC);
      const lastStartMs = lines[lines.length - 1]!.startMs;
      const startMs = clockMs;

      // On the last line, within the outro window...
      clockMs = startMs + lastStartMs + 1_000;
      await waitFor(() => expect(scheduled().index).toBe(lines.length - 1));

      // ...then past the last line + OUTRO_MS: idle again (index −1, empty).
      clockMs = startMs + lastStartMs + OUTRO_MS + 100;
      await waitFor(() => expect(scheduled().index).toBe(-1));
      const idle = scheduled();
      expect(idle.isEmpty).toBe(true);
      // Past the outro the song does not go on: not an interlude, so the
      // stage gives way to the clock and its `bars`.
      expect(lastStageProps().source).toMatchObject({ kind: 'synced', interlude: false });
      expect(idle.startedAtMs).toBe(clockMs);
      expect(lastStageProps().nowMonotonicMs).toBe(clockMs);

      // Later ticks keep the same idle schedule instead of re-anchoring.
      clockMs += 500;
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 120));
      });
      expect(scheduled()).toBe(idle);
      await fireEvent(screen.getByTestId('fixture-control'), 'longPress');
    });
  });
});

describe('MusicageApp chrome (stage F)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  const styleOf = (element: { props: { style?: unknown } }) =>
    StyleSheet.flatten(element.props.style as never) as Record<string, unknown>;

  const stagePalette = () => lastStageProps().source.direction?.palette ?? DEFAULT_PALETTE;

  it('marks the status with a still dot: hollow idle, filled listening, ringed matching', async () => {
    mockApp({ ear: createEar({ status: 'idle' }) });
    const screen = await renderApp();
    expect(screen.getByTestId('status-dot-hollow')).toBeTruthy();

    mockApp();
    await screen.rerender(app());
    expect(screen.getByTestId('status-dot-filled')).toBeTruthy();

    mockApp({ recognition: createRecognition({ ...IDLE_STATE, phase: 'listening' }) });
    await screen.rerender(app());
    const ring = styleOf(screen.getByTestId('status-dot-ringed'));
    expect(ring.borderColor).toBe(DEFAULT_PALETTE.accent);
    expect(ring.borderWidth).toBe(1);
  });

  it('prints the wordmark and status from the stage palette and follows a palette change', async () => {
    mockApp();
    const screen = await renderApp();

    const before = chromeTheme(DEFAULT_PALETTE);
    expect(styleOf(screen.getByTestId('wordmark'))).toMatchObject({
      color: withAlpha(before.ink, 0.85),
      ...TYPE.note,
      letterSpacing: 5,
    });
    expect(styleOf(screen.getByText('LISTENING'))).toMatchObject({
      color: before.inkMuted,
      ...TYPE.note,
    });

    await showControls(screen);
    await fireEvent.press(screen.getByTestId('fixture-control'));
    const fixture = chromeTheme(stagePalette());
    expect(fixture.ink).not.toBe(before.ink);
    expect(styleOf(screen.getByTestId('wordmark')).color).toBe(withAlpha(fixture.ink, 0.85));
    expect(styleOf(screen.getByTestId('recognize-button')).borderColor).toBe(fixture.accent);

    await fireEvent.press(screen.getByTestId('fixture-palette'));
    const next = chromeTheme(stagePalette());
    expect(next.ink).not.toBe(fixture.ink);
    expect(styleOf(screen.getByTestId('wordmark')).color).toBe(withAlpha(next.ink, 0.85));
    expect(styleOf(screen.getByTestId('fixture-palette')).borderColor).toBe(next.border);

    await fireEvent(screen.getByTestId('fixture-control'), 'longPress');
  });

  it('uses the system font until fonts are handed in, then the gothic', async () => {
    mockApp();
    const screen = await renderApp();
    expect(styleOf(screen.getByTestId('wordmark')).fontFamily).toBeUndefined();

    await screen.rerender(
      <SafeAreaProvider initialMetrics={METRICS}>
        <MusicageApp chromeFonts={{ regular: 'Gothic-R', bold: 'Gothic-B' }} reducedMotion />
      </SafeAreaProvider>,
    );
    expect(styleOf(screen.getByTestId('wordmark')).fontFamily).toBe('Gothic-B');
    expect(styleOf(screen.getByText('LISTENING')).fontFamily).toBe('Gothic-R');
  });
});
