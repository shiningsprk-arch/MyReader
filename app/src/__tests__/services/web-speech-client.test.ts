import { describe, test, expect, vi, beforeEach } from 'vitest';

vi.mock('@/utils/misc', () => ({
  getUserLocale: vi.fn((lang: string) => (lang === 'en' ? 'en-US' : lang)),
}));

import { TTSUtils } from '@/services/tts/TTSUtils';
import { WEB_SPEECH_INIT_TIMEOUT_MS, WebSpeechClient } from '@/services/tts/WebSpeechClient';

const makeVoice = (name: string, lang: string) =>
  ({
    name,
    lang,
    voiceURI: `${lang}.${name}`,
    localService: true,
    default: false,
  }) as SpeechSynthesisVoice;

const voices = [
  makeVoice('Aria', 'en-US'),
  makeVoice('Ana', 'en-US'),
  makeVoice('Sonia', 'en-GB'),
  makeVoice('Denise', 'fr-FR'),
];

describe('WebSpeechClient getVoices', () => {
  let client: WebSpeechClient;

  beforeEach(async () => {
    Object.defineProperty(window, 'speechSynthesis', {
      value: {
        getVoices: () => voices,
        cancel: vi.fn(),
        pause: vi.fn(),
        resume: vi.fn(),
        speak: vi.fn(),
      },
      configurable: true,
    });
    client = new WebSpeechClient();
    await client.init();
  });

  // #4033: the voice set must not change between parts of a single book that
  // mix region variants of the same language
  test('returns the same English voice set for any region variant', async () => {
    const names = async (lang: string) =>
      (await client.getVoices(lang))[0]!.voices.map((v) => v.name).sort();
    const us = await names('en-US');
    const gb = await names('en-GB');
    const en = await names('en');
    expect(gb).toEqual(us);
    expect(en).toEqual(us);
    expect(us).toEqual(['Ana', 'Aria', 'Sonia']);
  });

  test('lists voices of the requested locale first', async () => {
    const gb = await client.getVoices('en-GB');
    expect(gb[0]!.voices[0]!.name).toBe('Sonia');
  });

  test('does not include voices from other languages', async () => {
    const fr = await client.getVoices('fr-FR');
    expect(fr[0]!.voices.map((v) => v.name)).toEqual(['Denise']);
    const en = await client.getVoices('en-US');
    expect(en[0]!.voices.map((v) => v.name)).not.toContain('Denise');
  });

  test('does not support word boundaries (sentence highlight only)', () => {
    expect(client.getCapabilities().wordBoundaries).toBe(false);
  });
});

describe('WebSpeechClient init', () => {
  test('times out when voices never arrive', async () => {
    vi.useFakeTimers();
    try {
      const synth = {
        getVoices: () => [] as SpeechSynthesisVoice[],
        onvoiceschanged: null as (() => void) | null,
        cancel: vi.fn(),
        pause: vi.fn(),
        resume: vi.fn(),
        speak: vi.fn(),
      };
      Object.defineProperty(window, 'speechSynthesis', {
        value: synth,
        configurable: true,
      });
      const client = new WebSpeechClient();
      const pending = client.init();
      let settled = false;
      void pending.then(() => {
        settled = true;
      });
      await vi.advanceTimersByTimeAsync(WEB_SPEECH_INIT_TIMEOUT_MS - 1);
      expect(settled).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      await expect(pending).resolves.toBe(true);
      expect(vi.getTimerCount()).toBe(0);
      expect(synth.onvoiceschanged).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});

// Chrome on Android reports voice locales with an underscore (en_US).
describe('WebSpeechClient Android locale voices (#7683)', () => {
  const androidVoices = [
    makeVoice('Japanese Japan', 'ja_JP'),
    makeVoice('English United Kingdom', 'en_GB'),
    makeVoice('English United States', 'en_US'),
  ];
  let client: WebSpeechClient;

  beforeEach(async () => {
    Object.defineProperty(window, 'speechSynthesis', {
      value: {
        getVoices: () => androidVoices,
        cancel: vi.fn(),
        pause: vi.fn(),
        resume: vi.fn(),
        speak: vi.fn(),
      },
      configurable: true,
    });
    client = new WebSpeechClient();
    await client.init();
  });

  test('offers Android voices for a book in a language without a region', async () => {
    const groups = await client.getVoices('ja');

    expect(groups[0]!.disabled).toBe(false);
    expect(groups[0]!.voices.map((voice) => voice.name)).toEqual(['Japanese Japan']);
    expect(await client.getWebSpeechVoiceFromLang('ja')).toBe(androidVoices[0]);
  });

  test("puts the Android voice of the book's region first", async () => {
    const groups = await client.getVoices('en-US');

    expect(groups[0]!.voices.map((voice) => voice.name)).toEqual([
      'English United States',
      'English United Kingdom',
    ]);
    expect(await client.getWebSpeechVoiceFromLang('en-US')).toBe(androidVoices[2]);
  });
});

// Chrome reads a voice's language from the system engine: espeak-ng tags
// Mandarin `cmn`, and ColorOS's TTS Accessibility Engine `chn` (#9193).
describe('WebSpeechClient Chinese voices tagged chn or cmn (#9193)', () => {
  const chineseVoices = [
    makeVoice('Xiaoyan', 'chn'),
    makeVoice('Chinese (Mandarin) espeak-ng', 'cmn'),
    makeVoice('English United States', 'en-US'),
  ];
  let client: WebSpeechClient;

  beforeEach(async () => {
    Object.defineProperty(window, 'speechSynthesis', {
      value: {
        getVoices: () => chineseVoices,
        cancel: vi.fn(),
        pause: vi.fn(),
        resume: vi.fn(),
        speak: vi.fn(),
      },
      configurable: true,
    });
    client = new WebSpeechClient();
    await client.init();
  });

  test('offers them for a Chinese book', async () => {
    const groups = await client.getVoices('zh-CN');

    expect(groups[0]!.disabled).toBe(false);
    expect(groups[0]!.voices.map((voice) => voice.name).sort()).toEqual([
      'Chinese (Mandarin) espeak-ng',
      'Xiaoyan',
    ]);
    expect(await client.getWebSpeechVoiceFromLang('zh')).not.toBeNull();
  });

  test('lists them under Chinese, not a language of their own', async () => {
    expect((await client.getAllVoices()).map((voice) => voice.lang)).toEqual(['zh', 'zh', 'en-US']);
  });
});

describe('WebSpeechClient characters’ voices', () => {
  const speak = async (voice: string) => {
    const said: (string | undefined)[][] = [];
    vi.stubGlobal('SpeechSynthesisUtterance', class {});
    Object.defineProperty(window, 'speechSynthesis', {
      value: {
        getVoices: () => voices,
        cancel: vi.fn(),
        // One utterance is reused, so read it as it is spoken.
        speak: (utterance: SpeechSynthesisUtterance) => {
          said.push([utterance.voice?.name, utterance.text.trim()]);
          utterance.onend?.({} as SpeechSynthesisEvent);
        },
      },
      configurable: true,
    });
    const client = new WebSpeechClient();
    await client.init();
    client.setPrimaryLang('en');
    TTSUtils.setPreferredVoice(client.name, 'en', 'en-US.Aria');
    const ssml =
      `<speak version="1.0" xml:lang="en"><mark name="0"/><voice name="${voice}">“Go,”</voice> ` +
      'said Tom. <mark name="1"/>It was late.</speak>';
    let ends = 0;
    for await (const { code } of client.speak(ssml, new AbortController().signal)) {
      if (code === 'end') ends++;
    }
    vi.unstubAllGlobals();
    localStorage.clear();
    return { client, said, ends };
  };

  test('speaks a quote in its character’s voice, and ends the sentence once', async () => {
    const { client, said, ends } = await speak('en-GB.Sonia');
    expect(said).toEqual([
      ['Sonia', '“Go,”'],
      ['Aria', 'said Tom.'],
      ['Aria', 'It was late.'],
    ]);
    expect(ends).toBe(2);
    expect(client.getVoiceId()).toBe('en-US.Aria');
  });

  test('reads with the reading voice when the browser lacks the character’s', async () => {
    const { said } = await speak('fr-FR.Denise');
    expect(new Set(said.map(([name]) => name))).toEqual(new Set(['Aria']));
  });
});
