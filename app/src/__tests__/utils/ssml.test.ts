import { describe, it, expect } from 'vitest';
import { filterSSMLWithLang, parseSSMLMarks, parseSSMLLang } from '@/utils/ssml';

// SSML with xml:lang on speak element (typical output from TTS with lang)
const ssmlWithLang = (lang: string, body: string) =>
  `<speak xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="${lang}">${body}</speak>`;

// SSML without xml:lang on speak element (output from TTS when document has no lang)
const ssmlNoLang = (body: string) =>
  `<speak xmlns="http://www.w3.org/2001/10/synthesis">${body}</speak>`;

describe('parseSSMLLang', () => {
  it('should extract lang from xml:lang attribute', () => {
    const ssml = ssmlWithLang('en', '<mark name="0"/>Hello');
    expect(parseSSMLLang(ssml)).toBe('en');
  });

  it('should normalize lang case (lowercase-UPPERCASE)', () => {
    const ssml = ssmlWithLang('en-us', '<mark name="0"/>Hello');
    expect(parseSSMLLang(ssml)).toBe('en-US');
  });

  it('should default to en when no xml:lang is present', () => {
    const ssml = ssmlNoLang('<mark name="0"/>Hello');
    expect(parseSSMLLang(ssml)).toBe('en');
  });

  it('should use primaryLang when no xml:lang and primaryLang differs from en', () => {
    const ssml = ssmlNoLang('<mark name="0"/>Bonjour');
    expect(parseSSMLLang(ssml, 'fr')).toBe('fr');
  });

  it('should use primaryLang when xml:lang is en but primaryLang differs', () => {
    const ssml = ssmlWithLang('en', '<mark name="0"/>Hola mundo');
    expect(parseSSMLLang(ssml, 'es')).toBe('es');
  });

  it('should keep document lang when it matches primaryLang', () => {
    const ssml = ssmlWithLang('fr', '<mark name="0"/>Bonjour');
    expect(parseSSMLLang(ssml, 'fr')).toBe('fr');
  });

  it('should keep non-en document lang even when primaryLang is different', () => {
    const ssml = ssmlWithLang('de', '<mark name="0"/>Hallo Welt');
    expect(parseSSMLLang(ssml, 'fr')).toBe('de');
  });

  it('should infer CJK lang from script when lang is en', () => {
    const ssml = ssmlNoLang('<mark name="0"/>こんにちは');
    expect(parseSSMLLang(ssml)).toBe('ja');
  });

  it('should infer Chinese from script when no lang', () => {
    const ssml = ssmlNoLang('<mark name="0"/>你好世界');
    expect(parseSSMLLang(ssml)).toBe('zh');
  });

  it('should infer Korean from script when no lang', () => {
    const ssml = ssmlNoLang('<mark name="0"/>안녕하세요');
    expect(parseSSMLLang(ssml)).toBe('ko');
  });
});

describe('parseSSMLMarks', () => {
  describe('with lang in SSML', () => {
    it('should parse marks from SSML with lang', () => {
      const ssml = ssmlWithLang('en', '<mark name="0"/>Hello <mark name="1"/>world');
      const { plainText, marks } = parseSSMLMarks(ssml);

      expect(plainText).toBe('Hello world');
      expect(marks).toHaveLength(2);
      expect(marks[0]).toMatchObject({ name: '0', text: 'Hello ', language: 'en' });
      expect(marks[1]).toMatchObject({ name: '1', text: 'world', language: 'en' });
    });

    it('should assign correct offsets', () => {
      const ssml = ssmlWithLang('en', '<mark name="0"/>First <mark name="1"/>Second');
      const { marks } = parseSSMLMarks(ssml);

      expect(marks[0]).toMatchObject({ offset: 0, text: 'First ' });
      expect(marks[1]).toMatchObject({ offset: 6, text: 'Second' });
    });

    it('should handle lang blocks within SSML', () => {
      const ssml = ssmlWithLang(
        'en',
        '<mark name="0"/>Hello <lang xml:lang="fr"><mark name="1"/>Bonjour</lang>',
      );
      const { marks } = parseSSMLMarks(ssml);

      expect(marks[0]).toMatchObject({ text: 'Hello ', language: 'en' });
      expect(marks[1]).toMatchObject({ text: 'Bonjour', language: 'fr' });
    });

    it('should restore lang after closing lang block', () => {
      const ssml = ssmlWithLang(
        'en',
        '<mark name="0"/>Hello <lang xml:lang="de"><mark name="1"/>Welt</lang> <mark name="2"/>world',
      );
      const { marks } = parseSSMLMarks(ssml);

      expect(marks[0]!.language).toBe('en');
      expect(marks[1]!.language).toBe('de');
      expect(marks[2]!.language).toBe('en');
    });
  });

  describe('without lang in SSML (no lang document)', () => {
    it('should fall back to en when no lang and no primaryLang', () => {
      const ssml = ssmlNoLang('<mark name="0"/>Hello <mark name="1"/>world');
      const { plainText, marks } = parseSSMLMarks(ssml);

      expect(plainText).toBe('Hello world');
      expect(marks).toHaveLength(2);
      expect(marks[0]!.language).toBe('en');
      expect(marks[1]!.language).toBe('en');
    });

    it('should use primaryLang when no lang in SSML', () => {
      const ssml = ssmlNoLang('<mark name="0"/>Bonjour <mark name="1"/>monde');
      const { marks } = parseSSMLMarks(ssml, 'fr');

      expect(marks[0]!.language).toBe('fr');
      expect(marks[1]!.language).toBe('fr');
    });

    it('should use primaryLang with region code when no lang in SSML', () => {
      const ssml = ssmlNoLang('<mark name="0"/>Hola <mark name="1"/>mundo');
      const { marks } = parseSSMLMarks(ssml, 'es-MX');

      expect(marks[0]!.language).toBe('es');
      expect(marks[1]!.language).toBe('es');
    });

    it('should infer CJK language from text when no lang and no primaryLang', () => {
      const ssml = ssmlNoLang('<mark name="0"/>こんにちは');
      const { marks } = parseSSMLMarks(ssml);

      expect(marks[0]!.language).toBe('ja');
    });

    it('should infer Chinese from text when no lang and no primaryLang', () => {
      const ssml = ssmlNoLang('<mark name="0"/>你好世界');
      const { marks } = parseSSMLMarks(ssml);

      expect(marks[0]!.language).toBe('zh');
    });

    it('should infer Korean from text when no lang and no primaryLang', () => {
      const ssml = ssmlNoLang('<mark name="0"/>안녕하세요');
      const { marks } = parseSSMLMarks(ssml);

      expect(marks[0]!.language).toBe('ko');
    });
  });

  describe('edge cases', () => {
    it('should skip punctuation-only marks', () => {
      const ssml = ssmlWithLang(
        'en',
        '<mark name="0"/>Hello <mark name="1"/>... <mark name="2"/>world',
      );
      const { marks } = parseSSMLMarks(ssml);

      const names = marks.map((m) => m.name);
      expect(names).toContain('0');
      expect(names).not.toContain('1');
      expect(names).toContain('2');
    });

    it('should handle empty SSML body', () => {
      const ssml = ssmlWithLang('en', '');
      const { plainText, marks } = parseSSMLMarks(ssml);

      expect(plainText).toBe('');
      expect(marks).toHaveLength(0);
    });

    it('should handle SSML with only whitespace text', () => {
      const ssml = ssmlWithLang('en', '<mark name="0"/>   ');
      const { marks } = parseSSMLMarks(ssml);

      expect(marks).toHaveLength(0);
    });

    it('should handle emphasis tags without losing text', () => {
      const ssml = ssmlWithLang('en', '<mark name="0"/><emphasis>Important</emphasis> text');
      const { plainText } = parseSSMLMarks(ssml);

      expect(plainText).toContain('Important');
      expect(plainText).toContain('text');
    });
  });
});

describe('parseSSMLLang - regional defaults and 6392T regions', () => {
  const ssmlWithLang = (lang: string, body: string) =>
    `<speak xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="${lang}">${body}</speak>`;

  it('should use primaryLang when xml:lang is a regional en variant but primaryLang differs', () => {
    const ssml = ssmlWithLang(
      'EN-US',
      '<mark name="0"/>Ch\u01b0\u01a1ng 1: H\u00f9 Ng\u01b0\u1eddi Sao?',
    );
    expect(parseSSMLLang(ssml, 'vi')).toBe('vi');
  });

  it('should keep a regional en variant when the book is English', () => {
    const ssml = ssmlWithLang('en-GB', '<mark name="0"/>Hello world');
    expect(parseSSMLLang(ssml, 'en')).toBe('en-GB');
  });

  it('should convert the base of a regional ISO 639-2 tag to ISO 639-1', () => {
    expect(parseSSMLLang(ssmlWithLang('zho-CN', '<mark name="0"/>\u4f60\u597d'), 'zh')).toBe(
      'zh-CN',
    );
    expect(parseSSMLLang(ssmlWithLang('chi-CN', '<mark name="0"/>\u4f60\u597d'), 'zh')).toBe(
      'zh-CN',
    );
    expect(parseSSMLLang(ssmlWithLang('fra-CA', '<mark name="0"/>Bonjour'), 'fr')).toBe('fr-CA');
  });

  it('should infer Chinese for a short heading despite the Latin in its tags', () => {
    expect(parseSSMLLang(ssmlWithLang('en', '<mark name="0"/>\u7b2c\u4e00\u7ae0'))).toBe('zh');
  });
});

describe('a stray ideograph in an English paragraph (#8048)', () => {
  const ssmlWithLang = (lang: string, body: string) =>
    `<speak xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="${lang}">${body}</speak>`;
  const ssml = ssmlWithLang(
    'en',
    '<mark name="0"/>\u201cWhat\u2026?\u201d <mark name="1"/>She unfolded it gingerly as Ranni looked on, ' +
      'clearly trying \u4e00 and failing \u4e00 to stifle a smile. <mark name="2"/>F\u00edli laughed.',
  );

  it('should keep the paragraph in English', () => {
    expect(parseSSMLLang(ssml, 'en')).toBe('en');
  });

  it('should read every sentence with the English voice', () => {
    const { marks } = parseSSMLMarks(ssml, 'en');
    expect(marks.map((mark) => mark.language)).toEqual(['en', 'en', 'en']);
  });

  it('should keep a fragment holding only the ideograph in English', () => {
    const { marks } = parseSSMLMarks(
      ssmlWithLang('en', '<mark name="0"/>He paused<break/>\u4e00<break/>and went on.'),
      'en',
    );
    expect(marks.map((mark) => mark.language)).toEqual(['en', 'en', 'en']);
  });

  it('should keep a word split by an inline tag whole', () => {
    const ssml = ssmlWithLang('en', '<mark name="0"/>\u4f60\u597d i<emphasis>Phone</emphasis>');
    expect(parseSSMLLang(ssml)).toBe('zh');
    expect(parseSSMLMarks(ssml).marks.map((mark) => mark.language)).toEqual(['zh', 'zh']);
  });

  it('should keep the words apart that a tag and a space separate', () => {
    const ssml = ssmlWithLang('en', '<mark name="0"/>One<break/> two<break/> three \u4e00\u4e8c.');
    expect(parseSSMLLang(ssml)).toBe('en');
    expect(parseSSMLMarks(ssml).marks.map((mark) => mark.language)).toEqual(['en', 'en', 'en']);
  });

  it('should keep the words apart that a space alone between two tags separates', () => {
    const ssml = ssmlWithLang('en', '<mark name="0"/>One<break/> <break/>two \u4e00\u4e8c.');
    expect(parseSSMLLang(ssml)).toBe('en');
    expect(parseSSMLMarks(ssml).marks.map((mark) => mark.language)).toEqual(['en', 'en']);
  });

  it('should infer an explicit language scope apart from the text around it', () => {
    const ssml = ssmlWithLang(
      'en',
      '<mark name="0"/><lang xml:lang="en">Hello </lang>\u4f60\u597d<mark name="1"/>one two three four.',
    );
    expect(parseSSMLMarks(ssml).marks.map((mark) => mark.language)).toEqual(['en', 'zh', 'en']);
  });

  it('should not count an escaped symbol as an English word', () => {
    const ssml = ssmlWithLang('en', '<mark name="0"/>&lt;\u4e2d\u6587&gt;');
    expect(parseSSMLLang(ssml)).toBe('zh');
    expect(parseSSMLMarks(ssml).marks.map((mark) => mark.language)).toEqual(['zh']);
  });

  it('should count a space after a language scope with the text it separates', () => {
    const ssml = ssmlWithLang(
      'en',
      '<mark name="0"/>One<lang xml:lang="fr"> (bonjour)</lang> <emphasis>two \u4e00\u4e8c.</emphasis>',
    );
    expect(parseSSMLMarks(ssml).marks.map((mark) => mark.language)).toEqual(['en', 'fr', 'en']);
  });

  it('should keep an explicit language inside the sentence', () => {
    const { marks } = parseSSMLMarks(
      ssmlWithLang('en', '<mark name="0"/>She said <lang xml:lang="fr">bonjour</lang> and left.'),
      'en',
    );
    expect(marks.map((mark) => mark.language)).toEqual(['en', 'fr', 'en']);
  });
});

describe('filterSSMLWithLang - nested language spans (#7957)', () => {
  const ssmlWithLang = (lang: string, body: string) =>
    `<speak xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="${lang}">${body}</speak>`;

  it('should keep an outer block with a nested language span whole', () => {
    const ssml = ssmlWithLang(
      'fr',
      '<lang xml:lang="zh"><mark name="0"/>\u4f60\u597d <lang xml:lang="de">Guten Tag</lang> \u4e16\u754c</lang><mark name="1"/>Bonjour.',
    );
    const filtered = filterSSMLWithLang(ssml, 'zh', 'fr');
    expect(filtered).toContain('Guten Tag');
    expect(filtered).toContain('\u4f60\u597d');
    expect(filtered).toContain('\u4e16\u754c');
    expect(filtered).not.toContain('Bonjour');
  });
});
