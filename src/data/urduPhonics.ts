import { LearningItem } from '../types/curriculum';

export type UrduVerbForm = 'banta' | 'banti' | 'bante';

export const URDU_VERB_PHRASES: Record<UrduVerbForm, { phrase: string; label: string }> = {
  banta: { phrase: 'سے بنتا ہے', label: 'بنتا ہے (Masc.)' },
  banti: { phrase: 'سے بنتی ہے', label: 'بنتی ہے (Fem.)' },
  bante: { phrase: 'سے بنتے ہیں', label: 'بنتے ہیں (Plural)' },
};

/**
 * Canonical spelled-out Urdu Haroof names so both Gemini TTS and ur-PK Web Speech
 * pronounce each alphabet's true letter name (Alif, Bay, Pay, Jeem...) rather than
 * an isolated consonant/vowel phoneme sound.
 */
export const URDU_LETTER_SPOKEN_NAMES: Record<string, string> = {
  'ا': 'الف',
  'آ': 'الف مد آ',
  'أ': 'الف',
  'إ': 'الف',
  'ب': 'بے',
  'پ': 'پے',
  'ت': 'تے',
  'ٹ': 'ٹے',
  'ث': 'ثے',
  'ج': 'جیم',
  'چ': 'چے',
  'ح': 'ہے',
  'خ': 'خے',
  'د': 'دال',
  'ڈ': 'ڈال',
  'ذ': 'ذال',
  'ر': 'رے',
  'ڑ': 'ڑے',
  'ز': 'زے',
  'ژ': 'ژے',
  'س': 'سین',
  'ش': 'شین',
  'ص': 'صاد',
  'ض': 'ضاد',
  'ط': 'طوئے',
  'ظ': 'ظوئے',
  'ع': 'عین',
  'غ': 'غین',
  'ف': 'فے',
  'ق': 'قاف',
  'ک': 'کاف',
  'ك': 'کاف',
  'گ': 'گاف',
  'ل': 'لام',
  'م': 'میم',
  'ن': 'نون',
  'ں': 'نون غنہ',
  'و': 'واؤ',
  'ؤ': 'واؤ',
  'ہ': 'ہے',
  'ھ': 'دو چشمی ہے',
  'ۃ': 'گول تے',
  'ء': 'ہمزہ',
  'ی': 'چھوٹی یے',
  'ي': 'چھوٹی یے',
  'ئ': 'ہمزہ یے',
  'ے': 'بڑی یے',
};

/**
 * Explicit Urdu grammatical agreement map for canonical Haroof seed nouns & common words.
 */
export const URDU_WORD_VERB_FORM: Record<string, UrduVerbForm> = {
  // Feminine singular nouns -> بنتی ہے
  'بلی': 'banti',
  'پتنگ': 'banti',
  'تتلی': 'banti',
  'ریل گاڑی': 'banti',
  'ژالہ باری': 'banti',
  'عینک': 'banti',
  'کتاب': 'banti',
  'گائے': 'banti',
  'مچھلی': 'banti',
  'چائے': 'banti',
  'بطخ': 'banti',
  'چھتری': 'banti',
  'گیند': 'banti',
  'گاڑی': 'banti',
  'کشتی': 'banti',
  'لڑکی': 'banti',
  'ٹوپی': 'banti',
  'چابی': 'banti',
  'روٹی': 'banti',
  'سبزی': 'banti',
  'بارش': 'banti',

  // Plural nouns -> بنتے ہیں
  'ظروف': 'bante',
  'پودے': 'bante',
  'تارے': 'bante',
  'بادل': 'banta',
  'پتے': 'bante',
  'جوتے': 'bante',
  'کپڑے': 'bante',
  'انگور': 'bante',
};

/**
 * Resolves the grammatical verb form ('banta' | 'banti' | 'bante') for a given Urdu noun.
 */
export function getDefaultUrduVerbForWord(word: string): UrduVerbForm {
  const clean = word.trim();
  if (!clean) return 'banta';
  return URDU_WORD_VERB_FORM[clean] ?? 'banta';
}

/**
 * Resolves the spelled-out spoken name for a single Urdu character or Harf.
 */
export function getUrduLetterSpokenName(symbolOrLetter: string): string {
  const clean = symbolOrLetter.trim();
  if (!clean) return '';
  return URDU_LETTER_SPOKEN_NAMES[clean] ?? clean;
}

/**
 * Formats an Urdu alphabet teaching sentence using grammatical agreement:
 * - Masculine: "<LetterName>! <LetterName> سے بنتا ہے <Word>۔"
 * - Feminine:  "<LetterName>! <LetterName> سے بنتی ہے <Word>۔"
 * - Plural:    "<LetterName>! <LetterName> سے بنتے ہیں <Word>۔"
 */
export function buildUrduAlphabetStatement(
  symbol: string,
  word: string,
  verbForm?: UrduVerbForm
): string {
  const letterName = getUrduLetterSpokenName(symbol);
  const cleanWord = word.trim();
  if (!letterName) return cleanWord;
  if (!cleanWord || cleanWord === symbol.trim() || cleanWord === letterName) {
    return letterName;
  }
  const resolvedVerb = verbForm ?? getDefaultUrduVerbForWord(cleanWord);
  const phrase = URDU_VERB_PHRASES[resolvedVerb].phrase;
  return `${letterName}! ${letterName} ${phrase} ${cleanWord}۔`;
}

/**
 * Detects whether an existing prompt uses بنتا ہے / بنتی ہے / بنتے ہیں or custom phrasing.
 */
export function detectUrduVerbForm(prompt?: string): UrduVerbForm | 'custom' {
  const text = (prompt ?? '').trim();
  if (!text) return 'banta';
  if (text.includes('سے بنتی ہے')) return 'banti';
  if (text.includes('سے بنتے ہیں')) return 'bante';
  if (text.includes('سے بنتا ہے')) return 'banta';
  return 'custom';
}

/**
 * Upgrades legacy bare-glyph Urdu alphabet prompts (e.g. "ا، انار") to spelled-out
 * Qaida sentences while preserving any custom or feminine/plural prompt text.
 */
export function ensureSpelledUrduAlphabetPrompt(
  symbol: string,
  word: string,
  existingPrompt?: string
): string {
  const trimmedPrompt = (existingPrompt ?? '').trim();
  const cleanSymbol = symbol.trim();
  const spokenName = getUrduLetterSpokenName(cleanSymbol);

  if (!trimmedPrompt) {
    return buildUrduAlphabetStatement(cleanSymbol, word);
  }

  // Already contains an explicit sentence or spelled-out letter name
  if (
    trimmedPrompt.includes('سے بنتا ہے') ||
    trimmedPrompt.includes('سے بنتی ہے') ||
    trimmedPrompt.includes('سے بنتے ہیں') ||
    (spokenName !== cleanSymbol && trimmedPrompt.startsWith(spokenName))
  ) {
    return trimmedPrompt;
  }

  // Legacy bare prompt like "ا، انار" -> upgrade using correct grammatical gender
  if (trimmedPrompt.startsWith(cleanSymbol) && /^[^\s]{1,2}[،.:\s]/.test(trimmedPrompt)) {
    return buildUrduAlphabetStatement(cleanSymbol, word);
  }

  return trimmedPrompt;
}

// ============================================================================
// BATCH DIALOGUE PRESET DROPDOWN & MULTI-LINE PASTE PARSER
// ============================================================================

export interface DialoguePresetOption {
  id: string;
  label: string;
  description: string;
  languageScope: 'all' | 'ur' | 'en';
  buildPrompt: (item: LearningItem) => string;
}

export const DIALOGUE_SCRIPT_PRESETS: DialoguePresetOption[] = [
  {
    id: 'ur_qaida_auto',
    label: 'Urdu Qaida — Auto Gender (بنتا ہے / بنتی ہے)',
    description: 'Uses accurate masculine/feminine/plural verbs: "بے! بے سے بنتی ہے بلی۔"',
    languageScope: 'ur',
    buildPrompt: (item) => {
      if (item.moduleType === 'alphabet') {
        return buildUrduAlphabetStatement(item.symbol, item.label);
      }
      if (item.moduleType === 'counting') {
        return `${item.symbol}! یہ ہے ${item.label}۔`;
      }
      return `${item.label}۔ ${item.bilingualGloss ? `${item.bilingualGloss}۔` : ''}`.trim();
    },
  },
  {
    id: 'ur_qaida_short',
    label: 'Urdu Qaida — Short Classic (الف سے انار)',
    description: 'Spelled-out letter name + short phrase: "بے، بے سے بلی۔"',
    languageScope: 'ur',
    buildPrompt: (item) => {
      if (item.moduleType === 'alphabet') {
        const name = getUrduLetterSpokenName(item.symbol);
        return `${name}، ${name} سے ${item.label}۔`;
      }
      return `${item.label}۔`;
    },
  },
  {
    id: 'ur_qaida_question',
    label: 'Urdu Teacher Q&A (یہ کیا ہے؟ ...)',
    description: 'Interactive classroom cadence: "یہ ہے بے! بے سے بنتی ہے بلی۔"',
    languageScope: 'ur',
    buildPrompt: (item) => {
      if (item.moduleType === 'alphabet') {
        const name = getUrduLetterSpokenName(item.symbol);
        const verb = URDU_VERB_PHRASES[getDefaultUrduVerbForWord(item.label)].phrase;
        return `بچو! یہ ہے ${name}۔ ${name} ${verb} ${item.label}۔`;
      }
      if (item.moduleType === 'counting') {
        return `گنتی کریں! یہ ہے ${item.label}۔`;
      }
      return `آئیے پڑھیں: ${item.label}۔`;
    },
  },
  {
    id: 'ur_word_spelling',
    label: 'Urdu Word + Letter Breakdown',
    description: 'Spells out letter names before reading the word.',
    languageScope: 'ur',
    buildPrompt: (item) => {
      if (item.letterBreakdown && item.letterBreakdown.length > 0) {
        const spelled = item.letterBreakdown.map(getUrduLetterSpokenName).join('، ');
        return `${item.label}۔ ${spelled}، ${item.label}۔`;
      }
      return ensureSpelledUrduAlphabetPrompt(item.symbol, item.label, item.phonicsPrompt);
    },
  },
  {
    id: 'en_montessori',
    label: 'English Montessori ("A is for Apple.")',
    description: 'Clean letter-word phonics phrasing for English items.',
    languageScope: 'en',
    buildPrompt: (item) => {
      if (item.moduleType === 'alphabet') {
        return `${item.symbol}. ${item.symbol} is for ${item.label}.`;
      }
      if (item.moduleType === 'counting') {
        return `Number ${item.symbol}. ${item.label}.`;
      }
      if (item.letterBreakdown && item.letterBreakdown.length > 0) {
        return `${item.label}. ${item.letterBreakdown.join(', ')}. ${item.label}.`;
      }
      return `${item.label}.`;
    },
  },
];

export interface ParsedPasteMatch {
  item: LearningItem;
  dialogue: string;
  matchType: 'id' | 'symbol' | 'line_order';
}

/**
 * Parses pasted multi-line scripts into targeted item dialogue updates.
 * Supports:
 * 1) Keyed lines: "ur-alpha-bay | بے! بے سے بنتی ہے بلی۔" or "ب: بے! بے سے بنتی ہے بلی۔"
 * 2) Sequential lines: each non-empty line maps 1-to-1 onto targetItems in display order.
 */
export function parseBulkDialogueLines(
  rawText: string,
  targetItems: LearningItem[]
): { matches: ParsedPasteMatch[]; unmatchedLines: string[] } {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length === 0 || targetItems.length === 0) {
    return { matches: [], unmatchedLines: [] };
  }

  const byId = new Map<string, LearningItem>();
  const bySymbol = new Map<string, LearningItem>();
  for (const item of targetItems) {
    byId.set(item.id.toLowerCase(), item);
    if (!bySymbol.has(item.symbol)) {
      bySymbol.set(item.symbol, item);
    }
  }

  const matches: ParsedPasteMatch[] = [];
  const unmatchedLines: string[] = [];
  let seqIdx = 0;

  for (const line of lines) {
    // Check explicit delimiter forms: "key | dialogue", "key\tdialogue", or "key: dialogue"
    const delimMatch = line.match(/^([^|:\t]{1,64})\s*(?:\||\t|:)\s*(.+)$/);
    if (delimMatch) {
      const rawKey = delimMatch[1].trim();
      const body = delimMatch[2].trim();
      const idHit = byId.get(rawKey.toLowerCase());
      if (idHit && body) {
        matches.push({ item: idHit, dialogue: body, matchType: 'id' });
        continue;
      }
      const symHit = bySymbol.get(rawKey);
      if (symHit && body) {
        matches.push({ item: symHit, dialogue: body, matchType: 'symbol' });
        continue;
      }
    }

    // Sequential fallback onto ordered targetItems
    if (seqIdx < targetItems.length) {
      matches.push({
        item: targetItems[seqIdx],
        dialogue: line,
        matchType: 'line_order',
      });
      seqIdx++;
    } else {
      unmatchedLines.push(line);
    }
  }

  return { matches, unmatchedLines };
}
