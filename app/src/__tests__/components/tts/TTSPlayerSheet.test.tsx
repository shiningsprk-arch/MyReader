import React from 'react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor as waitForWithOptions,
} from '@testing-library/react';

vi.mock('@/hooks/useTranslation', () => ({
  useTranslation: () => (key: string, opts?: Record<string, unknown>) =>
    opts ? Object.entries(opts).reduce((s, [k, v]) => s.replace(`{{${k}}}`, String(v)), key) : key,
}));

vi.mock('@/hooks/useResponsiveSize', () => ({
  useResponsiveSize: (size: number) => size,
  useDefaultIconSize: () => 24,
}));

vi.mock('@/components/Dialog', () => ({
  default: ({
    isOpen,
    header,
    children,
  }: {
    isOpen: boolean;
    header?: React.ReactNode;
    children: React.ReactNode;
  }) =>
    isOpen ? (
      <div role='dialog'>
        {header}
        {children}
      </div>
    ) : null,
}));

const envConfig = {};
vi.mock('@/context/EnvContext', () => ({
  useEnv: () => ({ envConfig, appService: { hasHaptics: false } }),
}));

const { saveViewSettings } = vi.hoisted(() => ({
  saveViewSettings: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('@/helpers/settings', () => ({ saveViewSettings }));

const viewSettings: Record<string, unknown> = {};
const setViewSettings = vi.fn();
vi.mock('@/store/readerStore', () => ({
  useReaderStore: () => ({
    getViewSettings: () => viewSettings,
    setViewSettings,
  }),
}));

const settings = { globalViewSettings: { ttsRate: 1.0, ttsSentenceGap: 0.15 } };
const saveSettings = vi.fn();
const settingsState = { settings, setSettings: vi.fn(), saveSettings };
vi.mock('@/store/settingsStore', () => ({
  useSettingsStore: Object.assign(() => settingsState, { getState: () => settingsState }),
}));

const getBookData = vi.fn();
vi.mock('@/store/bookDataStore', () => ({
  useBookDataStore: () => ({ getBookData }),
}));

vi.mock('@/store/readerProgressStore', () => ({
  useBookProgress: () => ({ sectionLabel: 'Chapter 5' }),
}));

// Sign-in gating for the offline-audio row. Defaults to a signed-in user so
// the existing tests (which don't render the row) are unaffected; the gating
// test below flips this.
const { routerPush, mockAuth } = vi.hoisted(() => ({
  routerPush: vi.fn(),
  mockAuth: { user: { id: 'u' } as { id: string } | null },
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: routerPush }) }));
vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({ user: mockAuth.user, token: 'tok' }),
}));
vi.mock('@/app/reader/components/tts/TTSChaptersView', () => ({
  default: () => <div>chapters-view</div>,
}));

import TTSPlayerSheet from '@/app/reader/components/tts/TTSPlayerSheet';
import { useAuthUIStore } from '@/store/authUIStore';

const waitFor = <T,>(callback: () => T | Promise<T>) =>
  waitForWithOptions(callback, { interval: 1 });

const voiceGroups = [
  {
    id: 'edge',
    name: 'Edge TTS',
    voices: [
      { id: 'ava', name: 'Ava', lang: 'en-US', disabled: false },
      { id: 'guy', name: 'Guy', lang: 'en-US', disabled: false },
    ],
  },
];

const makeProps = (overrides: Record<string, unknown> = {}) => ({
  bookKey: 'b1',
  isOpen: true,
  ttsLang: 'en',
  isPlaying: true,
  hasTimeline: true,
  hasGapControl: false,
  timeoutOption: 0,
  timeoutTimestamp: 0,
  chapterRemainingSec: null as number | null,
  onClose: vi.fn(),
  onTogglePlay: vi.fn(),
  onBackward: vi.fn(),
  onForward: vi.fn(),
  onSetRate: vi.fn(),
  onSetSentenceGap: vi.fn(),
  onSetParagraphGap: vi.fn(),
  onGetVoices: vi.fn().mockResolvedValue(voiceGroups),
  onSetVoice: vi.fn(),
  onGetVoiceId: vi.fn().mockReturnValue('ava'),
  onSelectTimeout: vi.fn(),
  onSeek: vi.fn().mockResolvedValue(undefined),
  onSeekPreview: vi.fn(),
  onGetPlaybackInfo: vi
    .fn()
    .mockReturnValue({ position: 10, duration: 100, measuredFraction: 0.4 }),
  downloads: {
    supported: false,
    chapters: [],
    statuses: new Map(),
    cacheBytes: 0,
    download: { activeChapterKey: null, done: 0, total: 0 },
    downloadChapter: vi.fn().mockResolvedValue(undefined),
    downloadAll: vi.fn().mockResolvedValue(undefined),
    cancel: vi.fn(),
    statusOf: vi.fn().mockReturnValue('none'),
    refresh: vi.fn().mockResolvedValue(undefined),
  },
  activeSectionIndex: null as number | null,
  ...overrides,
});

describe('TTSPlayerSheet', () => {
  beforeEach(() => {
    viewSettings['ttsRate'] = 1.0;
    viewSettings['ttsSentenceGap'] = 0.15;
    viewSettings['isEink'] = false;
    delete viewSettings['ttsVoice'];
    delete viewSettings['ttsRoles'];
    saveViewSettings.mockReset().mockResolvedValue(undefined);
    getBookData.mockReturnValue({
      book: { title: 'Alice in Wonderland', coverImageUrl: null },
    });
    // Default: signed-in user (the row-less tests never hit the gate).
    mockAuth.user = { id: 'u' };
    useAuthUIStore.setState({ isLoginDialogOpen: false });
  });

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  test('shows title, chapter, scrubber, and transport on the main view', async () => {
    render(<TTSPlayerSheet {...makeProps()} />);
    expect(screen.getByText('Alice in Wonderland')).toBeTruthy();
    expect(screen.getByText('Chapter 5')).toBeTruthy();
    expect(screen.getByRole('slider')).toBeTruthy();
    expect(screen.getByLabelText('Previous Paragraph')).toBeTruthy();
    expect(screen.getByLabelText('Next Paragraph')).toBeTruthy();
    // Compact one-row controls: speed / voice / sleep timer buttons.
    expect(screen.getByLabelText('Speed')).toBeTruthy();
    expect(screen.getByLabelText('Sleep Timer')).toBeTruthy();
    expect(await waitFor(() => screen.getByText('Ava'))).toBeTruthy(); // voice button caption
    // The main view carries no header label (vertical space).
    expect(screen.queryByText('Read Aloud')).toBeNull();
  });

  test('degrades without a timeline: no scrubber, estimate text instead', () => {
    render(
      <TTSPlayerSheet
        {...makeProps({
          hasTimeline: false,
          chapterRemainingSec: 300,
          onGetPlaybackInfo: vi.fn().mockReturnValue(null),
        })}
      />,
    );
    expect(screen.queryByRole('slider')).toBeNull();
    expect(screen.getByText(/5:00 left in chapter/)).toBeTruthy();
  });

  test('transport buttons pass paragraph/sentence semantics', () => {
    const props = makeProps();
    render(<TTSPlayerSheet {...props} />);
    fireEvent.click(screen.getByLabelText('Previous Paragraph'));
    expect(props.onBackward).toHaveBeenCalledWith(false);
    fireEvent.click(screen.getByLabelText('Previous Sentence'));
    expect(props.onBackward).toHaveBeenCalledWith(true);
    fireEvent.click(screen.getByLabelText('Next Sentence'));
    expect(props.onForward).toHaveBeenCalledWith(true);
    fireEvent.click(screen.getByLabelText('Next Paragraph'));
    expect(props.onForward).toHaveBeenCalledWith(false);
  });

  test('main view offers a close button since desktop has no drag handle', () => {
    const props = makeProps();
    render(<TTSPlayerSheet {...props} />);
    fireEvent.click(screen.getByLabelText('Close'));
    expect(props.onClose).toHaveBeenCalled();
  });

  test('main view keeps the cover clear of the sheet top edge on desktop', () => {
    // The sheet content is pulled up (mt-[-4px]) to tuck under the mobile
    // drag handle; on sm+ the handle is hidden and the main view needs its
    // own top padding or the cover clips into the rounded top edge.
    getBookData.mockReturnValue({
      book: { title: 'Alice in Wonderland', coverImageUrl: 'blob:cover' },
    });
    const { container } = render(<TTSPlayerSheet {...makeProps()} />);
    const cover = container.querySelector('img');
    expect(cover).toBeTruthy();
    expect(cover?.parentElement?.className).toContain('sm:pt-4');
  });

  test('the speed caption pads and truncates like its sibling captions', () => {
    // 'Geschwindigkeit' (de) overflows the compact button edge-to-edge
    // without the max-w-full/truncate/px-1 combo the other captions use.
    render(<TTSPlayerSheet {...makeProps()} />);
    const caption = screen.getByText('Speed');
    expect(caption.className).toContain('max-w-full');
    expect(caption.className).toContain('truncate');
    expect(caption.className).toContain('px-1');
  });

  test('speed button drills into the ruler and releasing a drag persists the rate', () => {
    const props = makeProps();
    render(<TTSPlayerSheet {...props} />);
    fireEvent.click(screen.getByLabelText('Speed'));
    const slider = screen.getByRole('slider', { name: 'Speed' });
    fireEvent.change(slider, { target: { value: '1.5' } });
    expect(props.onSetRate).not.toHaveBeenCalled();
    fireEvent.pointerUp(slider);
    expect(props.onSetRate).toHaveBeenCalledWith(1.5);
    expect(viewSettings['ttsRate']).toBe(1.5);
    expect(settings.globalViewSettings.ttsRate).toBe(1.5);
    expect(saveSettings).toHaveBeenCalled();
  });

  test('gap control is absent for a non-Edge client (hasGapControl false)', () => {
    const props = makeProps({ hasGapControl: false });
    render(<TTSPlayerSheet {...props} />);
    fireEvent.click(screen.getByLabelText('Speed'));
    expect(screen.queryByText(/Sentence Pause/)).toBeNull();
    expect(screen.queryByRole('slider', { name: 'Sentence Pause' })).toBeNull();
  });

  test('sentence pause ruler shows for an Edge client and a drag persists the gap', () => {
    const props = makeProps({ hasGapControl: true });
    render(<TTSPlayerSheet {...props} />);
    fireEvent.click(screen.getByLabelText('Speed'));
    expect(screen.getByText(/Sentence Pause/)).toBeTruthy();
    const slider = screen.getByRole('slider', { name: 'Sentence Pause' });
    fireEvent.change(slider, { target: { value: '0.4' } });
    expect(props.onSetSentenceGap).not.toHaveBeenCalled();
    fireEvent.pointerUp(slider);
    expect(props.onSetSentenceGap).toHaveBeenCalledWith(0.4);
    expect(viewSettings['ttsSentenceGap']).toBe(0.4);
    expect(settings.globalViewSettings.ttsSentenceGap).toBe(0.4);
    expect(saveSettings).toHaveBeenCalled();
  });

  test('the speed view carries the paragraph pause ruler for every client', () => {
    const props = makeProps({ hasGapControl: false });
    render(<TTSPlayerSheet {...props} />);
    // No dedicated sub-view or main-row button anymore.
    expect(screen.queryByLabelText('Paragraph Gap')).toBeNull();
    fireEvent.click(screen.getByLabelText('Speed'));
    expect(screen.getByText(/Paragraph Pause/)).toBeTruthy();
    const slider = screen.getByRole('slider', { name: 'Paragraph Pause' });
    fireEvent.change(slider, { target: { value: '0.75' } });
    fireEvent.pointerUp(slider);
    expect(props.onSetParagraphGap).toHaveBeenCalledWith(0.75);
    expect(viewSettings['ttsParagraphGap']).toBe(0.75);
    expect(saveSettings).toHaveBeenCalled();
  });

  test('voice button drills into the voice list and selects a voice', async () => {
    const props = makeProps();
    render(<TTSPlayerSheet {...props} />);
    fireEvent.click(screen.getByLabelText('Voice'));
    fireEvent.click(await waitFor(() => screen.getByText('Guy')));
    expect(props.onSetVoice).toHaveBeenCalledWith('guy', 'en-US');
    expect(viewSettings['ttsVoice']).toBe('guy');
  });

  test('timer button drills into the timer list and selects a timeout', async () => {
    const props = makeProps();
    render(<TTSPlayerSheet {...props} />);
    fireEvent.click(screen.getByLabelText('Sleep Timer'));
    // The translation mock interpolates, so options render as real labels.
    fireEvent.click(screen.getByText('30 minutes'));
    expect(props.onSelectTimeout).toHaveBeenCalledWith('b1', 1800);
  });

  const makeDownloads = (over: Record<string, unknown> = {}) => ({
    supported: true,
    chapters: [{ key: 'c1', label: 'One', depth: 0, startSection: 0, endSection: 1 }],
    statuses: new Map(),
    cacheBytes: 0,
    download: { activeChapterKey: null, done: 0, total: 0 },
    downloadChapter: vi.fn().mockResolvedValue(undefined),
    downloadAll: vi.fn().mockResolvedValue(undefined),
    cancel: vi.fn(),
    statusOf: vi.fn().mockReturnValue('complete'),
    refresh: vi.fn().mockResolvedValue(undefined),
    ...over,
  });

  test('offline audio row: a signed-in user opens the chapters view directly', () => {
    const props = makeProps({ downloads: makeDownloads() });
    render(<TTSPlayerSheet {...props} />);
    const row = screen.getByLabelText('Offline Audio');
    expect(screen.getByText('1 of 1 downloaded')).toBeTruthy();
    fireEvent.click(row);
    expect(screen.getByText('chapters-view')).toBeTruthy();
    expect(routerPush).not.toHaveBeenCalled();
  });

  test('offline audio row: a signed-out user is prompted to sign in', () => {
    mockAuth.user = null;
    const props = makeProps({ downloads: makeDownloads() });
    render(<TTSPlayerSheet {...props} />);
    expect(screen.getByText('Download chapters for offline playback')).toBeTruthy();
    fireEvent.click(screen.getByLabelText('Offline Audio'));
    expect(useAuthUIStore.getState().isLoginDialogOpen).toBe(true);
    expect(props.onClose).toHaveBeenCalled();
    expect(screen.queryByText('chapters-view')).toBeNull();
  });

  test('reopening the sheet returns to the main view', async () => {
    const props = makeProps();
    const { rerender } = render(<TTSPlayerSheet {...props} />);
    fireEvent.click(screen.getByLabelText('Voice'));
    expect(await waitFor(() => screen.getByText('Guy'))).toBeTruthy();
    rerender(<TTSPlayerSheet {...props} isOpen={false} />);
    rerender(<TTSPlayerSheet {...props} isOpen={true} />);
    expect(screen.getByLabelText('Previous Paragraph')).toBeTruthy();
    expect(screen.queryByText('Guy')).toBeNull();
  });
  test('bilingual book offers its other language and remembers that language default voice', async () => {
    getBookData.mockReturnValue({
      book: {
        title: 'Bilingual',
        coverImageUrl: null,
        metadata: { language: ['en', 'fr'] },
      },
    });
    localStorage.clear();
    const { TTSUtils } = await import('@/services/tts/TTSUtils');
    const onGetVoices = vi.fn().mockResolvedValue([
      {
        id: 'edge',
        name: 'Edge TTS',
        engine: 'edge-tts',
        voices: [
          { id: 'ava', name: 'Ava', lang: 'en-US', disabled: false },
          { id: 'amelie', name: 'Amelie', lang: 'fr-FR', disabled: false },
        ],
      },
    ]);
    render(<TTSPlayerSheet {...makeProps({ onGetVoices })} />);
    fireEvent.click(screen.getByLabelText('Voice'));
    const select = await waitFor(() => screen.getByLabelText('Language'));
    fireEvent.change(select, { target: { value: 'fr' } });
    await waitFor(() => expect(onGetVoices).toHaveBeenCalledWith('fr', true));
    fireEvent.click(await waitFor(() => screen.getByText('Amelie')));
    expect(TTSUtils.getDefaultVoice('fr')).toEqual({ engine: 'edge-tts', voiceId: 'amelie' });
  });

  describe('Multi-role Narration', () => {
    type Roles = { enabled: boolean; characters: Record<string, unknown>[] };
    const saved = () => viewSettings['ttsRoles'] as Roles | undefined;
    const tom = { id: 't', name: 'Tom', aliases: ['Thomas'], voices: { en: 'guy', fr: 'jean' } };
    const anna = { id: 'a', name: 'Anna', aliases: [], voices: {} };

    const open = async (overrides = {}, props = makeProps(overrides)) => {
      // The store tells the open player about a save.
      let changed = () => {};
      saveViewSettings.mockImplementation((_env, _key, key: string, value) => {
        viewSettings[key] = value;
        changed();
      });
      const Player = () => {
        const [, rerender] = React.useReducer((n: number) => n + 1, 0);
        changed = rerender;
        return <TTSPlayerSheet {...props} />;
      };
      const view = render(<Player />);
      fireEvent.click(screen.getByLabelText('Voice'));
      await waitFor(() => screen.getByText('Guy'));
      fireEvent.click(screen.getByText('Multi-role Narration'));
      return {
        props,
        close: () => view.rerender(<TTSPlayerSheet {...props} isOpen={false} />),
      };
    };
    const type = (label: string, value: string) =>
      fireEvent.change(screen.getByLabelText(label), { target: { value } });
    const back = () => fireEvent.click(screen.getByLabelText('Go Back'));

    test('adding the first character and picking a voice turns it on for this book', async () => {
      const { props } = await open();
      fireEvent.click(screen.getByText('Add Character'));
      type('Name', ' Tom ');
      fireEvent.blur(screen.getByLabelText('Name'));
      type('Also known as', 'Thomas, Tommy，Tom');
      fireEvent.blur(screen.getByLabelText('Also known as'));
      fireEvent.click(screen.getByText('Voice'));
      fireEvent.click(await waitFor(() => screen.getByText('Guy')));

      expect(saved()).toEqual({
        enabled: true,
        characters: [
          {
            id: expect.any(String),
            name: 'Tom',
            aliases: ['Thomas', 'Tommy'],
            voices: { en: 'guy' },
          },
        ],
      });
      // This book only, and the reading voice stays as it was.
      expect(saveViewSettings).toHaveBeenLastCalledWith(
        envConfig,
        'b1',
        'ttsRoles',
        saved(),
        true,
        false,
      );
      expect(props.onSetVoice).not.toHaveBeenCalled();
      expect(viewSettings['ttsVoice']).toBeUndefined();
      expect(screen.getByLabelText('Name')).toBeTruthy();
      expect(screen.getByText('Guy')).toBeTruthy();
    });

    test('each screen goes back to the one before it', async () => {
      viewSettings['ttsRoles'] = { enabled: true, characters: [tom] };
      await open();
      fireEvent.click(screen.getByText('Tom'));
      fireEvent.click(screen.getByText('Voice'));
      back();
      expect(screen.getByLabelText('Name')).toBeTruthy();
      back();
      expect(screen.getByText('Add Character')).toBeTruthy();
      back();
      expect(screen.getByText('Multi-role Narration')).toBeTruthy();
      back();
      expect(screen.getByLabelText('Previous Paragraph')).toBeTruthy();
    });

    test('a character is not offered another engine’s voices while theirs load', async () => {
      viewSettings['ttsRoles'] = { enabled: true, characters: [tom] };
      const other = {
        id: 'other',
        name: 'Other',
        voices: [{ id: 'zoe', name: 'Zoe', lang: 'en-US' }],
      };
      let load = () => {};
      await open({
        onGetVoices: vi.fn((_lang: string, engineOnly: boolean) =>
          engineOnly
            ? new Promise((resolve) => (load = () => resolve(voiceGroups)))
            : Promise.resolve([...voiceGroups, other]),
        ),
      });
      fireEvent.click(screen.getByText('Tom'));
      fireEvent.click(screen.getByText('Voice'));
      expect(screen.queryByText('Zoe')).toBeNull();
      await waitFor(() => load());
      expect(screen.getByText('Guy')).toBeTruthy();
      expect(screen.queryByText('Zoe')).toBeNull();
    });

    test('a name still being typed is kept on going back, and on closing the player', async () => {
      const { close } = await open();
      fireEvent.click(screen.getByText('Add Character'));
      type('Name', 'Tom');
      back();
      expect(saved()?.characters.map(({ name }) => name)).toEqual(['Tom']);
      fireEvent.click(screen.getByText('Tom'));
      type('Name', 'Thomas');
      close();
      expect(saved()?.characters.map(({ name }) => name)).toEqual(['Thomas']);
    });

    test('a character without a name is never saved', async () => {
      await open();
      fireEvent.click(screen.getByText('Add Character'));
      type('Also known as', 'Thomas');
      fireEvent.blur(screen.getByLabelText('Also known as'));
      fireEvent.click(screen.getByText('Voice'));
      expect(document.activeElement).toBe(screen.getByLabelText('Name'));
      back();
      expect(saved()).toBeUndefined();
    });

    test('an emptied name goes back to the one it had', async () => {
      viewSettings['ttsRoles'] = { enabled: true, characters: [tom] };
      await open();
      fireEvent.click(screen.getByText('Tom'));
      type('Name', ' ');
      fireEvent.blur(screen.getByLabelText('Name'));
      expect((screen.getByLabelText('Name') as HTMLInputElement).value).toBe('Tom');
      expect(saved()?.characters).toEqual([tom]);
    });

    test('Default takes only this language’s voice away', async () => {
      viewSettings['ttsRoles'] = { enabled: false, characters: [anna, tom] };
      await open();
      fireEvent.click(screen.getByText('Tom'));
      fireEvent.click(screen.getByText('Voice'));
      fireEvent.click(await waitFor(() => screen.getByText('Default')));
      expect(saved()).toEqual({
        enabled: false,
        characters: [anna, { ...tom, voices: { fr: 'jean' } }],
      });
    });

    test('a deleted character stays deleted, whatever was being typed', async () => {
      viewSettings['ttsRoles'] = { enabled: true, characters: [anna, tom] };
      await open();
      fireEvent.click(screen.getByText('Tom'));
      type('Name', 'Thomas');
      fireEvent.click(screen.getByText('Delete'));
      expect(saved()).toEqual({ enabled: true, characters: [anna] });
      expect(screen.getByText('Anna')).toBeTruthy();
    });

    test('the switch turns the voices off and keeps the characters', async () => {
      viewSettings['ttsRoles'] = { enabled: true, characters: [tom] };
      await open();
      fireEvent.click(screen.getByRole('checkbox', { name: 'Multi-role Narration' }));
      expect(saved()).toEqual({ enabled: false, characters: [tom] });
    });

    test('offers the voices of the engine reading now', async () => {
      viewSettings['ttsRoles'] = { enabled: true, characters: [tom] };
      const { props } = await open();
      await waitFor(() => expect(props.onGetVoices).toHaveBeenLastCalledWith('en', true));
      fireEvent.click(screen.getByText('Tom'));
      fireEvent.click(screen.getByText('Voice'));
      back();
      expect(screen.getByLabelText('Name')).toBeTruthy();
      back();
      expect(screen.getByText('Add Character')).toBeTruthy();
      back();
      await waitFor(() => expect(props.onGetVoices).toHaveBeenLastCalledWith('en', false));
      back();
      expect(screen.getByLabelText('Previous Paragraph')).toBeTruthy();
    });
  });
});
