import React, { useState } from 'react';
import { X } from 'lucide-react';
import {
  LanguageCode,
  LearningItem,
  ModuleType,
  WordThemeCategory,
} from '../../types/curriculum';
import { VISUAL_KEY_OPTIONS } from '../MontessoriIllustration';
import { buildUrduAlphabetStatement } from '../../data/urduPhonics';

interface Props {
  existingIds: Set<string>;
  defaultLanguage: LanguageCode;
  onCreate: (item: LearningItem) => Promise<void>;
  onClose: () => void;
}

export const AddItemModal: React.FC<Props> = ({
  existingIds,
  defaultLanguage,
  onCreate,
  onClose,
}) => {
  const [language, setLanguage] = useState<LanguageCode>(defaultLanguage);
  const [moduleType, setModuleType] = useState<ModuleType>('word');
  const [symbol, setSymbol] = useState('');
  const [label, setLabel] = useState('');
  const [bilingualGloss, setBilingualGloss] = useState('');
  const [transliteration, setTransliteration] = useState('');
  const [linkedLetter, setLinkedLetter] = useState('');
  const [themeCategory, setThemeCategory] = useState<WordThemeCategory>('home');
  const [visualKey, setVisualKey] = useState('star');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const buildSlugId = (): string => {
    const baseSource = (language === 'en' ? symbol || label : transliteration || bilingualGloss || 'item')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    const prefix = `${language}-${moduleType === 'alphabet' ? 'alpha' : moduleType}-${baseSource || 'entry'}`;
    if (!existingIds.has(prefix)) return prefix;
    return `${prefix}-${Date.now().toString().slice(-4)}`;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedSymbol = symbol.trim();
    const trimmedLabel = label.trim() || trimmedSymbol;
    if (!trimmedSymbol) {
      setError('Symbol / Word script is required.');
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const id = buildSlugId();
      const letters = Array.from(trimmedSymbol.replace(/\s+/g, ''));
      const newItem: LearningItem = {
        id,
        language,
        moduleType,
        symbol: trimmedSymbol,
        secondarySymbol:
          language === 'en' && moduleType === 'alphabet' && trimmedSymbol.length === 1
            ? trimmedSymbol.toLowerCase()
            : undefined,
        label: trimmedLabel,
        bilingualGloss: bilingualGloss.trim() || undefined,
        transliteration: transliteration.trim() || undefined,
        phonicsPrompt:
          language === 'ur' && moduleType === 'alphabet'
            ? buildUrduAlphabetStatement(trimmedSymbol, trimmedLabel)
            : trimmedLabel,
        themeCategory: moduleType === 'word' ? themeCategory : undefined,
        linkedLetter: linkedLetter.trim() || (letters[0] ?? undefined),
        letterBreakdown: moduleType === 'word' ? letters : undefined,
        numericValue: moduleType === 'counting' ? Number(trimmedSymbol) || 1 : undefined,
        visualKey,
        fontFamilyOverride:
          language === 'ur' ? "'Jameel Noori Nastaliq', 'Noto Nastaliq Urdu', serif" : undefined,
        accentTone: language === 'ur' ? 'sage' : 'cedar',
        sortOrder: 999,
        isActive: true,
        updatedAt: new Date().toISOString(),
      };
      await onCreate(newItem);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create item.');
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#2B241D]/45 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-item-title"
    >
      <div className="bg-[#FBF9F5] border border-[#DDD4C1] rounded-2xl w-full max-w-lg overflow-hidden shadow-lg">
        <div className="px-5 py-4 border-b border-[#DDD4C1] flex items-center justify-between bg-[#EFE9DC]/60">
          <div>
            <h2 id="add-item-title" className="font-display text-base font-bold text-[#2B241D]">
              Add New Word / Letter
            </h2>
            <p className="text-xs text-[#6E6256]">
              Creates a curriculum entry and opens it on the stroke canvas.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="w-8 h-8 rounded-lg border border-[#DDD4C1] bg-[#FBF9F5] flex items-center justify-center text-[#6E6256] hover:text-[#2B241D] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {error && (
            <div className="rounded-xl bg-[#B83B2E]/10 border border-[#B83B2E]/30 px-3.5 py-2.5 text-xs font-semibold text-[#B83B2E]">
              {error}
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <label className="space-y-1 text-xs font-semibold text-[#6E6256]">
              <span>Language</span>
              <select
                value={language}
                onChange={(e) => setLanguage(e.target.value as LanguageCode)}
                className="w-full min-h-[40px] px-3 rounded-xl bg-white border border-[#DDD4C1] text-sm text-[#2B241D]"
              >
                <option value="en">English (LTR)</option>
                <option value="ur">Urdu Nastaliq (RTL)</option>
              </select>
            </label>

            <label className="space-y-1 text-xs font-semibold text-[#6E6256]">
              <span>Entry Type</span>
              <select
                value={moduleType}
                onChange={(e) => setModuleType(e.target.value as ModuleType)}
                className="w-full min-h-[40px] px-3 rounded-xl bg-white border border-[#DDD4C1] text-sm text-[#2B241D]"
              >
                <option value="word">Vocabulary Word</option>
                <option value="alphabet">Letter (Alphabet / Harf)</option>
                <option value="counting">Number</option>
              </select>
            </label>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="space-y-1 text-xs font-semibold text-[#6E6256]">
              <span>{language === 'ur' ? 'Urdu Script / Symbol *' : 'Symbol / Word *'}</span>
              <input
                type="text"
                dir={language === 'ur' ? 'rtl' : 'ltr'}
                value={symbol}
                onChange={(e) => setSymbol(e.target.value)}
                placeholder={language === 'ur' ? 'مثلاً: کتاب' : 'e.g. Kite'}
                className={`w-full min-h-[42px] px-3 rounded-xl bg-white border border-[#DDD4C1] text-base text-[#2B241D] ${
                  language === 'ur' ? 'font-urdu-tight' : 'font-display font-semibold'
                }`}
              />
            </label>

            <label className="space-y-1 text-xs font-semibold text-[#6E6256]">
              <span>{language === 'ur' ? 'Urdu Label' : 'English Label *'}</span>
              <input
                type="text"
                dir={language === 'ur' ? 'rtl' : 'ltr'}
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder={language === 'ur' ? 'کتاب' : 'Kite'}
                className="w-full min-h-[42px] px-3 rounded-xl bg-white border border-[#DDD4C1] text-sm text-[#2B241D]"
              />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="space-y-1 text-xs font-semibold text-[#6E6256]">
              <span>{language === 'ur' ? 'English Gloss' : 'Urdu Gloss'}</span>
              <input
                type="text"
                dir={language === 'ur' ? 'ltr' : 'rtl'}
                value={bilingualGloss}
                onChange={(e) => setBilingualGloss(e.target.value)}
                placeholder={language === 'ur' ? 'Book' : 'پتنگ'}
                className="w-full min-h-[40px] px-3 rounded-xl bg-white border border-[#DDD4C1] text-sm text-[#2B241D]"
              />
            </label>

            <label className="space-y-1 text-xs font-semibold text-[#6E6256]">
              <span>Transliteration</span>
              <input
                type="text"
                value={transliteration}
                onChange={(e) => setTransliteration(e.target.value)}
                placeholder={language === 'ur' ? 'Kitaab (Book)' : 'K — Kite'}
                className="w-full min-h-[40px] px-3 rounded-xl bg-white border border-[#DDD4C1] text-sm text-[#2B241D]"
              />
            </label>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <label className="space-y-1 text-xs font-semibold text-[#6E6256]">
              <span>Linked Letter</span>
              <input
                type="text"
                dir={language === 'ur' ? 'rtl' : 'ltr'}
                value={linkedLetter}
                onChange={(e) => setLinkedLetter(e.target.value)}
                placeholder={language === 'ur' ? 'ک' : 'K'}
                className="w-full min-h-[40px] px-3 rounded-xl bg-white border border-[#DDD4C1] text-sm text-[#2B241D]"
              />
            </label>

            {moduleType === 'word' && (
              <label className="space-y-1 text-xs font-semibold text-[#6E6256]">
                <span>Theme Category</span>
                <select
                  value={themeCategory}
                  onChange={(e) => setThemeCategory(e.target.value as WordThemeCategory)}
                  className="w-full min-h-[40px] px-3 rounded-xl bg-white border border-[#DDD4C1] text-sm text-[#2B241D]"
                >
                  <option value="animals">Animals</option>
                  <option value="fruits">Fruits &amp; Food</option>
                  <option value="nature">Nature</option>
                  <option value="home">Home &amp; Everyday</option>
                </select>
              </label>
            )}

            <label className="space-y-1 text-xs font-semibold text-[#6E6256]">
              <span>Visual Icon Key</span>
              <select
                value={visualKey}
                onChange={(e) => setVisualKey(e.target.value)}
                className="w-full min-h-[40px] px-3 rounded-xl bg-white border border-[#DDD4C1] text-sm text-[#2B241D]"
              >
                {VISUAL_KEY_OPTIONS.map((k) => (
                  <option key={k.key} value={k.key}>
                    {k.label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="pt-2 flex items-center justify-end gap-2.5 border-t border-[#EFE9DC]">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] px-4 rounded-xl border border-[#DDD4C1] text-xs font-semibold text-[#6E6256] hover:text-[#2B241D] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="min-h-[40px] px-4 rounded-xl bg-[#3E7B5E] hover:bg-[#32644C] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
            >
              {saving ? 'Creating...' : 'Create & Open in Studio'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
