// Paired quotation marks used for dialogue across CJK and Western books:
// Chinese “”/‘’, Japanese 「」/『』, French «», German „“ plus ASCII "". See
// dialogueHighlight in readest for the full dialogue-highlighting feature;
// roleVoices only needs the same quote scanner over one paragraph's text.
const DIALOGUE_PATTERN =
  /“[^“”]+?[”"]|„[^„“]+?[“"]|"[^"\n]+?"|«[^«»]+?[»]|「[^「」]+?[」]|『[^『』]+?[』]|‘(?:[^‘’\n]|’(?=\p{L})|\p{L}’(?=[\s\p{Pd}]))*?(?![‘’“”„«»「」『』"'])\p{P}’(?!\p{L})|‘(?:[^‘’]|’(?=\p{L})){1,300}?’(?!\p{L})/gu;

// A quote holding inner quotes in the same marks (“my spiritual “children”;
// my dog”). Only within one paragraph.
const NESTED_DIALOGUE_PATTERN =
  /“[^“”\n]*(?:“[^“”\n]*”[^“”\n]*)+”|„[^„“\n]*(?:„[^„“\n]*“[^„“\n]*)+“|«[^«»\n]*(?:«[^«»\n]*»[^«»\n]*)+»/gu;

type Region = { start: number; end: number };

/** The quotes of one paragraph's text, in the marks of any language: as long as they are. */
export const findDialogue = (text: string): Region[] => {
  const raw: Region[] = [];
  for (const pattern of [DIALOGUE_PATTERN, NESTED_DIALOGUE_PATTERN]) {
    pattern.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(text))) {
      raw.push({ start: match.index, end: match.index + match[0].length });
    }
  }
  // Drop nested/overlapping regions, keeping the outermost-earliest.
  raw.sort((a, b) => a.start - b.start || b.end - a.end);
  const regions: Region[] = [];
  let lastEnd = -1;
  for (const region of raw) {
    if (region.start >= lastEnd) {
      regions.push(region);
      lastEnd = region.end;
    }
  }
  return regions;
};
