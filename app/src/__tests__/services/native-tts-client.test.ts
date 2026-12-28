import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
  addPluginListener: vi.fn().mockResolvedValue({ unregister: vi.fn() }),
}));

// Avoid pulling in the heavy TTSController module graph (foliate-js, etc.) — the
// native client only references it as a type.
vi.mock('@/services/tts/TTSController', () => ({ TTSController: class {} }));

import { NativeTTSClient } from '@/services/tts/NativeTTSClient';
import { addPluginListener, invoke } from '@tauri-apps/api/core';
import type { PluginListener } from '@tauri-apps/api/core';
import type { TTSMessageEvent } from '@/services/tts/TTSClient';

describe('NativeTTSClient.stop', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  test('resolves promptly when the native stop resolves', async () => {
    vi.mocked(invoke).mockResolvedValue(undefined);
    const client = new NativeTTSClient();

    await client.stop();

    expect(invoke).toHaveBeenCalledWith('plugin:native-tts|stop');
  });

  test('still resolves (bounded) when the native stop never resolves', async () => {
    // Regression for #4676: a hung native stop must not hang teardown
    // (controller.stop / shutdown), which would leave the TTS icon stuck.
    vi.mocked(invoke).mockReturnValue(new Promise(() => {}));
    const client = new NativeTTSClient();

    let settled = false;
    const p = client.stop().then(() => {
      settled = true;
    });

    // Pending until the timeout fires.
    await Promise.resolve();
    expect(settled).toBe(false);

    await vi.advanceTimersByTimeAsync(1500);
    await p;
    expect(settled).toBe(true);
  });
});

// ColorOS's TTS Accessibility Engine tags its Chinese voices `chn` (#9193),
// and espeak-ng through speech-dispatcher tags Mandarin `cmn`.
describe('NativeTTSClient Chinese voices tagged chn or cmn (#9193)', () => {
  const voices = [
    { id: 'coloros-xiaoyan', name: 'Xiaoyan', lang: 'chn' },
    { id: 'speechd:9:espeak-ngChinese (Mandarin)', name: 'Chinese (Mandarin)', lang: 'cmn' },
    { id: 'speechd:9:espeak-ngPinyin', name: 'Pinyin', lang: 'cmn-LATN-PINYIN' },
    { id: 'android-voice-en', name: 'Eddy', lang: 'en-US' },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(invoke).mockResolvedValue({ voices: structuredClone(voices) });
  });

  test('lists them under Chinese, not a language of their own', async () => {
    const client = new NativeTTSClient();
    expect((await client.getAllVoices()).map((voice) => voice.lang)).toEqual([
      'zh',
      'zh',
      'zh-LATN-PINYIN',
      'en-US',
    ]);
  });

  test('offers them for a Chinese book', async () => {
    const client = new NativeTTSClient();
    client.initialized = true;
    for (const lang of ['zh', 'zh-CN']) {
      const groups = await client.getVoices(lang);
      const ids = groups.flatMap((group) => group.voices.map((voice) => voice.id));
      expect(ids.sort()).toEqual(
        voices
          .slice(0, 3)
          .map((voice) => voice.id)
          .sort(),
      );
      expect(groups[0]!.disabled).toBe(false);
    }
    expect(await client.getVoiceIdFromLang('zh')).not.toBe('');
  });
});

describe('NativeTTSClient characters’ voices', () => {
  const NS = 'xmlns="http://www.w3.org/2001/10/synthesis"';
  const speak = async (voice: string) => {
    let onEvent = (_event: unknown) => {};
    vi.mocked(addPluginListener).mockImplementation(async (_plugin, _event, callback) => {
      onEvent = callback as (event: unknown) => void;
      return { unregister: vi.fn() } as unknown as PluginListener;
    });
    let utterance = 0;
    const voices = ['reader', 'tom'].map((id) => ({ id, name: id, lang: 'en-US' }));
    vi.mocked(invoke).mockReset();
    vi.mocked(invoke).mockImplementation(async (command) => {
      if (command === 'plugin:native-tts|init') return { success: true };
      if (command === 'plugin:native-tts|get_all_voices') return { voices };
      if (command !== 'plugin:native-tts|speak') return undefined;
      const utteranceId = String(++utterance);
      setTimeout(() => onEvent({ utteranceId, code: 'end' }), 0);
      return { utteranceId };
    });
    const client = new NativeTTSClient();
    await client.init();
    await client.getAllVoices();
    const ssml =
      `<speak ${NS} xml:lang="en"><mark name="0"/><voice name="${voice}">“Go,”</voice> said Tom. ` +
      '<mark name="1"/>It was late.</speak>';
    const events: TTSMessageEvent[] = [];
    for await (const event of client.speak(ssml, new AbortController().signal)) events.push(event);
    const said: unknown[] = [];
    let current: unknown;
    for (const [command, args] of vi.mocked(invoke).mock.calls) {
      const payload = (args as { payload?: Record<string, unknown> } | undefined)?.payload;
      if (command === 'plugin:native-tts|set_voice') current = payload!['voice'];
      if (command === 'plugin:native-tts|speak') said.push([current, payload!['text']]);
    }
    return { client, events, said };
  };

  test('speaks a quote in its character’s voice and goes back to the reading voice', async () => {
    const { client, said } = await speak('tom');
    expect(said).toEqual([
      ['tom', '“Go,”'],
      ['reader', 'said Tom. '],
      ['reader', 'It was late.'],
    ]);
    expect(client.getVoiceId()).toBe('reader');
  });

  test('reads with the reading voice when the device lacks the character’s', async () => {
    const { said } = await speak('edge-voice');
    expect(said[0]).toEqual(['reader', '“Go,”']);
  });

  // Sentence by sentence mode stops at an end.
  test('a sentence in parts ends once', async () => {
    const { events } = await speak('tom');
    expect(events.filter(({ code }) => code === 'end')).toHaveLength(2);
  });
});
