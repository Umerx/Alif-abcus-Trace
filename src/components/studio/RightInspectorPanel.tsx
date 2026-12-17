import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Code2,
  Copy,
  Edit3,
  FileText,
  Lock,
  PanelRightClose,
  PanelRightOpen,
  Plus,
  RotateCcw,
  Sparkles,
  Trash2,
  Upload,
  Volume2,
  X,
} from 'lucide-react';
import {
  AudioAssetRecord,
  AudioAssetSource,
  CanvasAspectRatio,
  CurriculumProfile,
  LanguageCode,
  LearningItem,
  ModuleType,
  TracePath,
  WordThemeCategory,
} from '../../types/curriculum';
import {
  getItemDiagnostics,
  validateSingleItemJson,
} from '../../services/studioDiagnostics';
import type { ItemLayerType } from '../../services/curriculumRepository';
import { audioService } from '../../services/audioService';
import { getAutoCanvasAspect, resolveCanvasAspect } from '../../services/traceGeometry';

interface Props {
  activeProfile: CurriculumProfile;
  isReadOnly: boolean;
  layer: ItemLayerType;
  audioAsset?: AudioAssetRecord;
  item: LearningItem;
  trace: TracePath;
  onUpdateItem: (nextItem: LearningItem) => void;
  onUpdateTrace: (nextTrace: TracePath) => void;
  onApplyRawSingleJson: (item: LearningItem, trace: TracePath) => Promise<void>;
  onRevertToSeed: (itemId: string) => Promise<void>;
  onDeleteItem: (itemId: string) => Promise<void>;
  onSaveAudioAsset: (
    itemId: string,
    blob: Blob,
    fileName: string,
    source: AudioAssetSource
  ) => Promise<void>;
  onDeleteAudioAsset: (itemId: string) => Promise<void>;
  onCloneBaseSeed: () => void;
  collapsed?: boolean;
  onToggleCollapse?: () => void;
}

const STROKE_COLORS = [
  '#C86D3B',
  '#2F5D8C',
  '#3E7B5E',
  '#8C5A2B',
  '#6D4C7D',
  '#2B7A78',
];

const FONT_PRESETS = [
  { label: 'Outfit (English Display)', value: 'Outfit, sans-serif' },
  {
    label: 'Jameel Noori Nastaliq / Noto Nastaliq Urdu',
    value: "'Jameel Noori Nastaliq', 'Noto Nastaliq Urdu', serif",
  },
  { label: 'Plus Jakarta Sans', value: '"Plus Jakarta Sans", sans-serif' },
];

export const RightInspectorPanel: React.FC<Props> = ({
  activeProfile,
  isReadOnly,
  layer,
  audioAsset,
  item,
  trace,
  onUpdateItem,
  onUpdateTrace,
  onApplyRawSingleJson,
  onRevertToSeed,
  onDeleteItem,
  onSaveAudioAsset,
  onDeleteAudioAsset,
  onCloneBaseSeed,
  collapsed = false,
  onToggleCollapse,
}) => {
  const [activeTab, setActiveTab] = useState<'form' | 'json'>('form');
  const [newBreakdownTile, setNewBreakdownTile] = useState('');

  const [isEditingRawJson, setIsEditingRawJson] = useState(false);
  const [rawJsonDraft, setRawJsonDraft] = useState('');
  const [rawJsonError, setRawJsonError] = useState<string | null>(null);
  const [copiedJson, setCopiedJson] = useState(false);
  const [confirmRevert, setConfirmRevert] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const diagnostics = useMemo(
    () => getItemDiagnostics(item, trace, layer, audioAsset),
    [item, trace, layer, audioAsset]
  );

  const orderedStrokes = useMemo(
    () => [...trace.strokes].sort((a, b) => a.strokeIndex - b.strokeIndex),
    [trace.strokes]
  );

  const formattedSingleJson = useMemo(
    () =>
      JSON.stringify(
        {
          profileId: activeProfile.id,
          layer,
          audioAsset: audioAsset
            ? {
                fileName: audioAsset.fileName,
                assetPath: audioAsset.assetPath,
                source: audioAsset.source,
                durationMs: audioAsset.durationMs,
              }
            : null,
          learningItem: item,
          tracePath: {
            ...trace,
            strokes: orderedStrokes,
          },
        },
        null,
        2
      ),
    [activeProfile.id, layer, audioAsset, item, trace, orderedStrokes]
  );

  useEffect(() => {
    setIsEditingRawJson(false);
    setRawJsonError(null);
    setConfirmRevert(false);
    setConfirmDelete(false);
    setNewBreakdownTile('');
  }, [item.id, activeProfile.id]);

  useEffect(() => {
    if (!isEditingRawJson) {
      setRawJsonDraft(formattedSingleJson);
    }
  }, [formattedSingleJson, isEditingRawJson]);

  const isUrdu = item.language === 'ur';
  const breakdownList = item.letterBreakdown ?? [];

  const updateBreakdown = (nextList: string[]) => {
    if (isReadOnly) return;
    onUpdateItem({
      ...item,
      letterBreakdown: nextList,
    });
  };

  const handleAddBreakdownTile = () => {
    const val = newBreakdownTile.trim();
    if (!val || isReadOnly) return;
    updateBreakdown([...breakdownList, val]);
    setNewBreakdownTile('');
  };

  const handleAutoSplitBreakdown = () => {
    if (isReadOnly) return;
    const chars = Array.from((item.symbol || '').replace(/\s+/g, ''));
    updateBreakdown(chars);
  };

  const moveStroke = (idx: number, delta: -1 | 1) => {
    if (isReadOnly) return;
    const target = idx + delta;
    if (target < 0 || target >= orderedStrokes.length) return;
    const next = [...orderedStrokes];
    [next[idx], next[target]] = [next[target], next[idx]];
    onUpdateTrace({
      ...trace,
      strokes: next.map((s, i) => ({ ...s, strokeIndex: i })),
    });
  };

  const handleCopyJson = async () => {
    try {
      await navigator.clipboard.writeText(formattedSingleJson);
      setCopiedJson(true);
      window.setTimeout(() => setCopiedJson(false), 1600);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleApplyRawJson = async () => {
    if (isReadOnly) return;
    const res = validateSingleItemJson(rawJsonDraft, item.id);
    if (res.ok === false) {
      setRawJsonError(res.error);
      return;
    }
    setRawJsonError(null);
    await onApplyRawSingleJson(res.data.learningItem, res.data.tracePath);
    setIsEditingRawJson(false);
  };

  const handleSingleAudioUpload = async (file: File | undefined) => {
    if (!file || isReadOnly) return;
    await onSaveAudioAsset(item.id, file, file.name, 'dropped_file');
  };

  const autoAspect = getAutoCanvasAspect(item);
  const resolvedAspect = resolveCanvasAspect(item, trace);
  const hasSavedFraming =
    (trace.previewZoom !== undefined && Math.abs(trace.previewZoom - 1) >= 0.01) ||
    Boolean(
      trace.previewPan &&
        (Math.abs(trace.previewPan.x) >= 0.005 || Math.abs(trace.previewPan.y) >= 0.005)
    );

  if (collapsed) {
    return (
      <aside
        aria-label="Collapsed Metadata and JSON Inspector"
        className="w-full lg:w-12 shrink-0 bg-[#FBF9F5] border border-[#DDD4C1] rounded-2xl flex lg:flex-col items-center justify-between p-2 gap-2 lg:h-[calc(100vh-9.25rem)]"
      >
        <button
          type="button"
          onClick={onToggleCollapse}
          title="Expand Inspector Panel"
          aria-label="Expand Inspector Panel"
          className="w-8 h-8 rounded-lg bg-[#EFE9DC] border border-[#DDD4C1] flex items-center justify-center text-[#2B241D] hover:bg-[#E6DEC8] cursor-pointer shrink-0"
        >
          <PanelRightOpen className="w-4 h-4 text-[#2F5D8C]" />
        </button>
        <button
          type="button"
          onClick={onToggleCollapse}
          className="text-xs font-semibold text-[#6E6256] hover:text-[#2B241D] cursor-pointer lg:[writing-mode:vertical-rl] whitespace-nowrap"
        >
          Inspector · {activeTab === 'json' ? 'JSON' : 'Form'}
        </button>
        <span className="hidden lg:block w-8" />
      </aside>
    );
  }

  return (
    <aside
      aria-label="Metadata and Single-Item JSON Inspector"
      className="w-full lg:w-[355px] xl:w-[390px] shrink-0 bg-[#FBF9F5] border border-[#DDD4C1] rounded-2xl flex flex-col lg:h-[calc(100vh-9.25rem)] overflow-hidden"
    >
      {/* Tab Header */}
      <div className="px-4 py-3 border-b border-[#DDD4C1] bg-[#EFE9DC]/60 flex items-center justify-between gap-2 shrink-0">
        <div
          role="tablist"
          aria-label="Inspector tabs"
          className="inline-flex items-center p-0.5 bg-[#FBF9F5] border border-[#DDD4C1] rounded-xl"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'form'}
            onClick={() => setActiveTab('form')}
            className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
              activeTab === 'form'
                ? 'bg-[#2B241D] text-[#FBF9F5]'
                : 'text-[#6E6256] hover:text-[#2B241D]'
            }`}
          >
            <FileText className="w-3.5 h-3.5" />
            <span>Form</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'json'}
            onClick={() => setActiveTab('json')}
            className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
              activeTab === 'json'
                ? 'bg-[#2B241D] text-[#FBF9F5]'
                : 'text-[#6E6256] hover:text-[#2B241D]'
            }`}
          >
            <Code2 className="w-3.5 h-3.5" />
            <span>Single JSON</span>
          </button>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span
            className={`text-[11px] font-semibold whitespace-nowrap ${
              isReadOnly
                ? 'text-[#2F5D8C]'
                : layer === 'override'
                ? 'text-[#C86D3B]'
                : 'text-[#3E7B5E]'
            }`}
          >
            {isReadOnly ? 'Base Read-Only' : layer === 'override' ? 'Override' : layer === 'custom' ? 'Custom' : 'Base'}
          </span>
          {onToggleCollapse && (
            <button
              type="button"
              onClick={onToggleCollapse}
              title="Collapse Inspector Panel"
              aria-label="Collapse Inspector Panel"
              className="w-8 h-8 rounded-lg border border-[#DDD4C1] bg-[#FBF9F5] hover:bg-[#EFE9DC] flex items-center justify-center text-[#6E6256] hover:text-[#2B241D] cursor-pointer"
            >
              <PanelRightClose className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {activeTab === 'form' ? (
        <div className="flex-1 overflow-y-auto p-4 space-y-5">
          {isReadOnly && (
            <div className="rounded-xl bg-[#2F5D8C]/10 border border-[#2F5D8C]/30 p-3 flex items-center justify-between gap-2 text-xs">
              <span className="inline-flex items-center gap-1.5 text-[#2B241D]">
                <Lock className="w-3.5 h-3.5 text-[#2F5D8C]" />
                <span>Base Seed fields are locked.</span>
              </span>
              <button
                type="button"
                onClick={onCloneBaseSeed}
                className="text-xs font-semibold text-[#2F5D8C] hover:underline cursor-pointer"
              >
                Clone Profile
              </button>
            </div>
          )}

          {/* Profile Audio Clip Section */}
          <div className="rounded-xl bg-[#EFE9DC]/55 border border-[#DDD4C1] p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-xs font-bold text-[#2B241D]">
                Profile Audio Clip
              </h3>
              <button
                type="button"
                onClick={() => void audioService.playLearningItem(item)}
                className="text-xs font-semibold text-[#2F5D8C] hover:underline inline-flex items-center gap-1 cursor-pointer"
              >
                <Volume2 className="w-3.5 h-3.5" />
                <span>Play</span>
              </button>
            </div>

            {audioAsset ? (
              <div className="flex items-center justify-between gap-2 bg-white border border-[#DDD4C1] rounded-lg px-2.5 py-2 text-xs">
                <div className="min-w-0">
                  <p className="font-mono text-[11px] text-[#2B241D] truncate">
                    {audioAsset.fileName}
                  </p>
                  <p className="text-[11px] text-[#3E7B5E] font-semibold">
                    {audioAsset.source === 'recording' ? 'Mic Recording' : 'Dropped Audio'} ·{' '}
                    {(audioAsset.durationMs / 1000).toFixed(1)}s
                  </p>
                </div>
                {!isReadOnly && (
                  <button
                    type="button"
                    onClick={() => onDeleteAudioAsset(item.id)}
                    title="Remove custom audio"
                    className="p-1.5 text-[#6E6256] hover:text-[#B83B2E] cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            ) : (
              <p className="text-[11px] text-[#6E6256]">
                No custom clip in this profile. Plays Web Speech / seed fallback.
              </p>
            )}

            {!isReadOnly && (
              <label className="min-h-[34px] px-3 rounded-lg bg-white border border-[#DDD4C1] text-xs font-semibold text-[#2B241D] hover:bg-[#EFE9DC] inline-flex items-center gap-1.5 cursor-pointer">
                <Upload className="w-3.5 h-3.5 text-[#C86D3B]" />
                <span>{audioAsset ? 'Replace Audio File' : 'Upload Audio File'}</span>
                <input
                  type="file"
                  accept="audio/*,.mp3,.wav,.m4a,.ogg,.webm"
                  className="hidden"
                  onChange={(e) => void handleSingleAudioUpload(e.target.files?.[0])}
                />
              </label>
            )}
          </div>

          {/* Core Identity & Labels */}
          <fieldset disabled={isReadOnly} className="space-y-3 disabled:opacity-75">
            <h3 className="font-display text-xs font-bold text-[#6E6256] tracking-wide">
              Labels &amp; Classification
            </h3>

            <div className="grid grid-cols-2 gap-2.5">
              <label className="space-y-1 text-[11px] font-semibold text-[#6E6256]">
                <span>Language</span>
                <select
                  value={item.language}
                  onChange={(e) => {
                    const nextLang = e.target.value as LanguageCode;
                    onUpdateItem({
                      ...item,
                      language: nextLang,
                      fontFamilyOverride:
                        nextLang === 'ur'
                          ? "'Jameel Noori Nastaliq', 'Noto Nastaliq Urdu', serif"
                          : undefined,
                    });
                    onUpdateTrace({
                      ...trace,
                      language: nextLang,
                      fontFamily:
                        nextLang === 'ur'
                          ? "'Jameel Noori Nastaliq', 'Noto Nastaliq Urdu', serif"
                          : 'Outfit, sans-serif',
                    });
                  }}
                  className="w-full min-h-[38px] px-2.5 rounded-lg bg-white border border-[#DDD4C1] text-xs text-[#2B241D]"
                >
                  <option value="en">English (LTR)</option>
                  <option value="ur">Urdu (RTL)</option>
                </select>
              </label>

              <label className="space-y-1 text-[11px] font-semibold text-[#6E6256]">
                <span>Type</span>
                <select
                  value={item.moduleType}
                  onChange={(e) =>
                    onUpdateItem({ ...item, moduleType: e.target.value as ModuleType })
                  }
                  className="w-full min-h-[38px] px-2.5 rounded-lg bg-white border border-[#DDD4C1] text-xs text-[#2B241D]"
                >
                  <option value="alphabet">Letter (Alphabet / Harf)</option>
                  <option value="word">Word</option>
                  <option value="counting">Number</option>
                </select>
              </label>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <label className="space-y-1 text-[11px] font-semibold text-[#6E6256]">
                <span>{isUrdu ? 'Urdu Script (Symbol)' : 'Display Symbol'}</span>
                <input
                  type="text"
                  dir={isUrdu ? 'rtl' : 'ltr'}
                  value={item.symbol}
                  onChange={(e) => {
                    const val = e.target.value;
                    onUpdateItem({ ...item, symbol: val });
                    if (trace.guideText === item.symbol) {
                      onUpdateTrace({ ...trace, guideText: val });
                    }
                  }}
                  className={`w-full min-h-[42px] px-2.5 rounded-lg bg-white border border-[#DDD4C1] text-sm text-[#2B241D] ${
                    isUrdu ? 'font-urdu-tight text-lg' : 'font-display font-semibold'
                  }`}
                />
              </label>

              <label className="space-y-1 text-[11px] font-semibold text-[#6E6256]">
                <span>{isUrdu ? 'Urdu Label' : 'English Label'}</span>
                <input
                  type="text"
                  dir={isUrdu ? 'rtl' : 'ltr'}
                  value={item.label}
                  onChange={(e) => onUpdateItem({ ...item, label: e.target.value })}
                  className={`w-full min-h-[42px] px-2.5 rounded-lg bg-white border border-[#DDD4C1] text-sm text-[#2B241D] ${
                    isUrdu ? 'font-urdu-tight text-base' : ''
                  }`}
                />
              </label>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <label className="space-y-1 text-[11px] font-semibold text-[#6E6256]">
                <span>{isUrdu ? 'English Label / Gloss' : 'Urdu Label / Gloss'}</span>
                <input
                  type="text"
                  dir={isUrdu ? 'ltr' : 'rtl'}
                  value={item.bilingualGloss ?? ''}
                  onChange={(e) =>
                    onUpdateItem({ ...item, bilingualGloss: e.target.value || undefined })
                  }
                  placeholder={isUrdu ? 'e.g. Pomegranate' : 'مثلاً: سیب'}
                  className={`w-full min-h-[38px] px-2.5 rounded-lg bg-white border border-[#DDD4C1] text-xs text-[#2B241D] ${
                    !isUrdu ? 'font-urdu-tight text-sm' : ''
                  }`}
                />
              </label>

              <label className="space-y-1 text-[11px] font-semibold text-[#6E6256]">
                <span>Transliteration</span>
                <input
                  type="text"
                  value={item.transliteration ?? ''}
                  onChange={(e) =>
                    onUpdateItem({ ...item, transliteration: e.target.value || undefined })
                  }
                  className="w-full min-h-[38px] px-2.5 rounded-lg bg-white border border-[#DDD4C1] text-xs text-[#2B241D]"
                />
              </label>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <label className="space-y-1 text-[11px] font-semibold text-[#6E6256]">
                <span>Linked Letter Group</span>
                <input
                  type="text"
                  dir={isUrdu ? 'rtl' : 'ltr'}
                  value={item.linkedLetter ?? ''}
                  onChange={(e) =>
                    onUpdateItem({ ...item, linkedLetter: e.target.value || undefined })
                  }
                  placeholder={isUrdu ? 'ب' : 'A'}
                  className="w-full min-h-[38px] px-2.5 rounded-lg bg-white border border-[#DDD4C1] text-xs text-[#2B241D]"
                />
              </label>

              <label className="space-y-1 text-[11px] font-semibold text-[#6E6256]">
                <span>Theme Category</span>
                <select
                  value={item.themeCategory ?? ''}
                  onChange={(e) =>
                    onUpdateItem({
                      ...item,
                      themeCategory: (e.target.value || undefined) as
                        | WordThemeCategory
                        | undefined,
                    })
                  }
                  className="w-full min-h-[38px] px-2.5 rounded-lg bg-white border border-[#DDD4C1] text-xs text-[#2B241D]"
                >
                  <option value="">None (Letter / Number)</option>
                  <option value="animals">Animals</option>
                  <option value="fruits">Fruits &amp; Food</option>
                  <option value="nature">Nature</option>
                  <option value="home">Home &amp; Everyday</option>
                </select>
              </label>
            </div>

            <label className="block space-y-1 text-[11px] font-semibold text-[#6E6256]">
              <span>Spoken Phonics Prompt</span>
              <input
                type="text"
                dir={isUrdu ? 'rtl' : 'ltr'}
                value={item.phonicsPrompt}
                onChange={(e) => onUpdateItem({ ...item, phonicsPrompt: e.target.value })}
                className="w-full min-h-[38px] px-2.5 rounded-lg bg-white border border-[#DDD4C1] text-xs text-[#2B241D]"
              />
            </label>

            <div className="grid grid-cols-2 gap-2.5">
              <label className="space-y-1 text-[11px] font-semibold text-[#6E6256]">
                <span>Canvas Guide Text</span>
                <input
                  type="text"
                  dir={isUrdu ? 'rtl' : 'ltr'}
                  value={trace.guideText}
                  onChange={(e) => onUpdateTrace({ ...trace, guideText: e.target.value })}
                  className={`w-full min-h-[38px] px-2.5 rounded-lg bg-white border border-[#DDD4C1] text-xs text-[#2B241D] ${
                    isUrdu ? 'font-urdu-tight text-sm' : ''
                  }`}
                />
              </label>

              <label className="space-y-1 text-[11px] font-semibold text-[#6E6256]">
                <span>Guide Font</span>
                <select
                  value={trace.fontFamily}
                  onChange={(e) => onUpdateTrace({ ...trace, fontFamily: e.target.value })}
                  className="w-full min-h-[38px] px-2.5 rounded-lg bg-white border border-[#DDD4C1] text-xs text-[#2B241D]"
                >
                  {FONT_PRESETS.map((f) => (
                    <option key={f.value} value={f.value}>
                      {f.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </fieldset>

          {/* Canvas Size & Synced Child Framing */}
          <div className="pt-4 border-t border-[#EFE9DC] space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-xs font-bold text-[#6E6256] tracking-wide">
                Canvas Aspect &amp; Preview Framing
              </h3>
              {!isReadOnly && hasSavedFraming && (
                <button
                  type="button"
                  onClick={() =>
                    onUpdateTrace({
                      ...trace,
                      previewZoom: undefined,
                      previewPan: undefined,
                    })
                  }
                  className="text-[11px] font-semibold text-[#2F5D8C] hover:underline cursor-pointer"
                >
                  Reset Framing
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2.5 bg-[#F7F4EE] border border-[#DDD4C1] rounded-xl p-3 text-xs tabular-nums">
              <label className="space-y-1 text-[11px] font-semibold text-[#6E6256]">
                <span>Aspect Ratio</span>
                <select
                  disabled={isReadOnly}
                  value={trace.canvasAspect ?? 'auto'}
                  onChange={(e) => {
                    const val = e.target.value;
                    onUpdateTrace({
                      ...trace,
                      canvasAspect:
                        val === 'auto' ? undefined : (val as CanvasAspectRatio),
                    });
                  }}
                  className="w-full min-h-[34px] px-2 rounded-lg bg-white border border-[#DDD4C1] text-xs text-[#2B241D]"
                >
                  <option value="auto">Auto ({autoAspect})</option>
                  <option value="1:1">1:1 (Standard)</option>
                  <option value="4:3">4:3 (Wide)</option>
                  <option value="16:9">16:9 (Extra Wide)</option>
                </select>
              </label>

              <div className="space-y-1">
                <span className="block text-[11px] font-semibold text-[#6E6256]">
                  Synced Child Framing
                </span>
                <div className="min-h-[34px] px-2.5 rounded-lg bg-white border border-[#DDD4C1] flex items-center justify-between font-mono text-[11px] text-[#2B241D]">
                  <span>{resolvedAspect}</span>
                  <span>{Math.round((trace.previewZoom ?? 1) * 100)}%</span>
                </div>
              </div>
            </div>
          </div>

          {/* Per-Item Width & Hit-Tolerance Override */}
          <div className="pt-4 border-t border-[#EFE9DC] space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-xs font-bold text-[#6E6256] tracking-wide">
                Tracing Width &amp; Tolerance Override
              </h3>
              {!isReadOnly &&
                (trace.strokeWidth !== undefined || trace.hitTolerance !== undefined) && (
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateTrace({
                        ...trace,
                        strokeWidth: undefined,
                        hitTolerance: undefined,
                      })
                    }
                    className="text-[11px] font-semibold text-[#2F5D8C] hover:underline cursor-pointer"
                  >
                    Use Profile Default
                  </button>
                )}
            </div>

            <div className="grid grid-cols-2 gap-3 bg-[#F7F4EE] border border-[#DDD4C1] rounded-xl p-3">
              <label className="space-y-1 text-[11px] font-semibold text-[#6E6256] tabular-nums">
                <span className="flex justify-between">
                  <span>Stroke Width</span>
                  <span className="font-mono text-[#2B241D]">
                    {(trace.strokeWidth ?? activeProfile.defaultStrokeWidth).toFixed(3)}
                  </span>
                </span>
                <input
                  type="range"
                  disabled={isReadOnly}
                  min={0.032}
                  max={0.088}
                  step={0.004}
                  value={trace.strokeWidth ?? activeProfile.defaultStrokeWidth}
                  onChange={(e) =>
                    onUpdateTrace({ ...trace, strokeWidth: Number(e.target.value) })
                  }
                  className="w-full accent-[#C86D3B]"
                />
              </label>

              <label className="space-y-1 text-[11px] font-semibold text-[#6E6256] tabular-nums">
                <span className="flex justify-between">
                  <span>Hit Tolerance</span>
                  <span className="font-mono text-[#2B241D]">
                    {(trace.hitTolerance ?? activeProfile.defaultHitTolerance).toFixed(3)}
                  </span>
                </span>
                <input
                  type="range"
                  disabled={isReadOnly}
                  min={0.095}
                  max={0.25}
                  step={0.005}
                  value={trace.hitTolerance ?? activeProfile.defaultHitTolerance}
                  onChange={(e) =>
                    onUpdateTrace({ ...trace, hitTolerance: Number(e.target.value) })
                  }
                  className="w-full accent-[#2F5D8C]"
                />
              </label>
            </div>
          </div>

          {/* Letter-by-Letter Breakdown Tiles */}
          <div className="pt-4 border-t border-[#EFE9DC] space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-xs font-bold text-[#6E6256] tracking-wide">
                Letter-by-Letter Breakdown
              </h3>
              {!isReadOnly && (
                <button
                  type="button"
                  onClick={handleAutoSplitBreakdown}
                  className="text-[11px] font-semibold text-[#2F5D8C] hover:underline inline-flex items-center gap-1 cursor-pointer"
                >
                  <Sparkles className="w-3 h-3" />
                  <span>Auto-split from word</span>
                </button>
              )}
            </div>

            <div
              dir={isUrdu ? 'rtl' : 'ltr'}
              className="flex flex-wrap items-center gap-2 min-h-[44px] p-2 rounded-xl bg-[#F7F4EE] border border-[#DDD4C1]"
            >
              {breakdownList.length === 0 ? (
                <span className="text-[11px] text-[#6E6256] px-1">
                  No letter tiles configured.
                </span>
              ) : (
                breakdownList.map((tile, idx) => (
                  <div
                    key={`${tile}-${idx}`}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-[#DDD4C1]"
                  >
                    <span
                      className={`text-[#2B241D] font-bold ${
                        isUrdu ? 'font-urdu-tight text-base leading-[1.8]' : 'font-display text-sm'
                      }`}
                    >
                      {tile}
                    </span>
                    {!isReadOnly && (
                      <button
                        type="button"
                        onClick={() =>
                          updateBreakdown(breakdownList.filter((_, i) => i !== idx))
                        }
                        aria-label={`Remove tile ${tile}`}
                        className="text-[#6E6256] hover:text-[#B83B2E] cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>

            {!isReadOnly && (
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  dir={isUrdu ? 'rtl' : 'ltr'}
                  value={newBreakdownTile}
                  onChange={(e) => setNewBreakdownTile(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddBreakdownTile();
                    }
                  }}
                  placeholder={isUrdu ? 'حرف شامل کریں (مثلاً: ب)' : 'Add letter tile (e.g. C)'}
                  className="flex-1 min-h-[36px] px-2.5 rounded-lg bg-white border border-[#DDD4C1] text-xs text-[#2B241D]"
                />
                <button
                  type="button"
                  onClick={handleAddBreakdownTile}
                  className="min-h-[36px] px-3 rounded-lg bg-[#EFE9DC] border border-[#DDD4C1] text-xs font-semibold text-[#2B241D] hover:bg-[#E6DEC8] inline-flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add</span>
                </button>
              </div>
            )}
          </div>

          {/* Individual Stroke Action Callouts */}
          <div className="pt-4 border-t border-[#EFE9DC] space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-xs font-bold text-[#6E6256] tracking-wide">
                Stroke Order &amp; Callouts ({orderedStrokes.length})
              </h3>
              {diagnostics.hasMissingCallouts && (
                <span className="text-[11px] font-semibold text-[#B83B2E]">
                  {diagnostics.missingCalloutsCount} missing callout
                </span>
              )}
            </div>

            {orderedStrokes.length === 0 ? (
              <div className="rounded-xl bg-[#EFE9DC]/60 border border-[#DDD4C1] p-3.5 text-xs text-[#6E6256]">
                No strokes recorded yet. Use <strong>Record New Stroke</strong> or{' '}
                <strong>Place Dot / Nuqta</strong> on the center canvas.
              </div>
            ) : (
              <div className="space-y-2">
                {orderedStrokes.map((stroke, idx) => {
                  const color = STROKE_COLORS[idx % STROKE_COLORS.length];
                  const missingCallout = !(stroke.directionHint ?? '').trim();
                  return (
                    <div
                      key={stroke.id}
                      className={`rounded-xl border p-2.5 space-y-2 ${
                        missingCallout
                          ? 'bg-[#B83B2E]/5 border-[#B83B2E]/35'
                          : 'bg-white border-[#DDD4C1]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span
                            className="w-5 h-5 rounded-full text-white text-[11px] font-bold flex items-center justify-center shrink-0 tabular-nums"
                            style={{ backgroundColor: color }}
                          >
                            {idx + 1}
                          </span>
                          <span className="text-[11px] font-mono text-[#6E6256] tabular-nums">
                            {stroke.isDot ? 'Dot (1 pt)' : `${stroke.points.length} pts`}
                          </span>
                          <label className="inline-flex items-center gap-1 text-[11px] text-[#6E6256] cursor-pointer ml-1">
                            <input
                              type="checkbox"
                              disabled={isReadOnly}
                              checked={Boolean(stroke.isDot)}
                              onChange={(e) => {
                                const checked = e.target.checked;
                                onUpdateTrace({
                                  ...trace,
                                  strokes: orderedStrokes.map((s, i) =>
                                    i === idx ? { ...s, isDot: checked } : s
                                  ),
                                });
                              }}
                              className="accent-[#C86D3B]"
                            />
                            <span>Dot</span>
                          </label>
                        </div>

                        {!isReadOnly && (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => moveStroke(idx, -1)}
                              disabled={idx === 0}
                              aria-label="Move stroke earlier"
                              className="w-6 h-6 rounded border border-[#EFE9DC] flex items-center justify-center text-[#6E6256] hover:bg-[#EFE9DC] cursor-pointer disabled:opacity-30"
                            >
                              <ArrowUp className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => moveStroke(idx, 1)}
                              disabled={idx === orderedStrokes.length - 1}
                              aria-label="Move stroke later"
                              className="w-6 h-6 rounded border border-[#EFE9DC] flex items-center justify-center text-[#6E6256] hover:bg-[#EFE9DC] cursor-pointer disabled:opacity-30"
                            >
                              <ArrowDown className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                onUpdateTrace({
                                  ...trace,
                                  strokes: orderedStrokes
                                    .filter((_, i) => i !== idx)
                                    .map((s, newIdx) => ({ ...s, strokeIndex: newIdx })),
                                })
                              }
                              aria-label="Delete stroke"
                              className="w-6 h-6 rounded border border-[#EFE9DC] flex items-center justify-center text-[#6E6256] hover:text-[#B83B2E] cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        )}
                      </div>

                      <input
                        type="text"
                        disabled={isReadOnly}
                        value={stroke.directionHint ?? ''}
                        onChange={(e) => {
                          const val = e.target.value;
                          onUpdateTrace({
                            ...trace,
                            strokes: orderedStrokes.map((s, i) =>
                              i === idx ? { ...s, directionHint: val } : s
                            ),
                          });
                        }}
                        placeholder='Action callout (e.g. "Bay dot below")'
                        className="w-full px-2.5 py-1.5 rounded-lg bg-[#F7F4EE] border border-[#DDD4C1] text-xs text-[#2B241D]"
                      />
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Revert Override / Delete Item Footer */}
          {!isReadOnly && (
            <div className="pt-4 border-t border-[#EFE9DC] flex items-center justify-between gap-2">
              {layer === 'override' && diagnostics.isSeedItem ? (
                <button
                  type="button"
                  onClick={() => onRevertToSeed(item.id)}
                  className="min-h-[34px] px-3 rounded-lg border border-[#DDD4C1] text-xs font-semibold text-[#6E6256] hover:text-[#2B241D] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Revert Override to Base</span>
                </button>
              ) : (
                <span className="text-[11px] text-[#6E6256]">
                  {layer === 'custom' ? 'Added in profile' : 'Inheriting Base Seed'}
                </span>
              )}

              {confirmDelete ? (
                <div className="inline-flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => onDeleteItem(item.id)}
                    className="min-h-[32px] px-2.5 rounded-lg bg-[#B83B2E] text-white text-xs font-semibold cursor-pointer"
                  >
                    Confirm Delete
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(false)}
                    className="min-h-[32px] px-2 rounded-lg border border-[#DDD4C1] text-xs text-[#6E6256] cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  className="min-h-[34px] px-2.5 rounded-lg text-xs font-semibold text-[#6E6256] hover:text-[#B83B2E] inline-flex items-center gap-1 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Remove from Profile</span>
                </button>
              )}
            </div>
          )}
        </div>
      ) : (
        /* SINGLE ITEM JSON TAB */
        <div className="flex-1 flex flex-col overflow-hidden p-4 gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2 shrink-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={handleCopyJson}
                className="min-h-[34px] px-3 rounded-lg bg-[#EFE9DC] border border-[#DDD4C1] text-xs font-semibold text-[#2B241D] hover:bg-[#E6DEC8] inline-flex items-center gap-1.5 cursor-pointer"
              >
                {copiedJson ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-[#3E7B5E]" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy Item JSON</span>
                  </>
                )}
              </button>

              {!isReadOnly &&
                (!isEditingRawJson ? (
                  <button
                    type="button"
                    onClick={() => {
                      setRawJsonDraft(formattedSingleJson);
                      setRawJsonError(null);
                      setIsEditingRawJson(true);
                    }}
                    className="min-h-[34px] px-3 rounded-lg bg-[#2F5D8C] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>Edit Raw Item JSON</span>
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={handleApplyRawJson}
                      className="min-h-[34px] px-3 rounded-lg bg-[#3E7B5E] text-white text-xs font-semibold cursor-pointer"
                    >
                      Apply Changes
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setIsEditingRawJson(false);
                        setRawJsonError(null);
                        setRawJsonDraft(formattedSingleJson);
                      }}
                      className="min-h-[34px] px-2.5 rounded-lg border border-[#DDD4C1] text-xs font-semibold text-[#6E6256] cursor-pointer"
                    >
                      Cancel
                    </button>
                  </>
                ))}
            </div>

            {!isReadOnly && layer === 'override' && diagnostics.isSeedItem && (
              confirmRevert ? (
                <div className="inline-flex items-center gap-1">
                  <button
                    type="button"
                    onClick={async () => {
                      await onRevertToSeed(item.id);
                      setConfirmRevert(false);
                      setIsEditingRawJson(false);
                    }}
                    className="min-h-[32px] px-2.5 rounded-lg bg-[#B83B2E] text-white text-xs font-semibold cursor-pointer"
                  >
                    Confirm Revert
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmRevert(false)}
                    className="min-h-[32px] px-2 rounded-lg border border-[#DDD4C1] text-xs text-[#6E6256] cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmRevert(true)}
                  className="min-h-[34px] px-2.5 rounded-lg border border-[#DDD4C1] text-xs font-semibold text-[#6E6256] hover:text-[#B83B2E] inline-flex items-center gap-1 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Revert Override to Base</span>
                </button>
              )
            )}
          </div>

          {rawJsonError && (
            <div className="rounded-xl bg-[#B83B2E]/10 border border-[#B83B2E]/35 px-3 py-2 text-xs font-semibold text-[#B83B2E] shrink-0">
              {rawJsonError}
            </div>
          )}

          {isEditingRawJson ? (
            <textarea
              value={rawJsonDraft}
              onChange={(e) => setRawJsonDraft(e.target.value)}
              spellCheck={false}
              aria-label="Editable single-item JSON"
              className="flex-1 w-full p-3 rounded-xl bg-[#2B241D] text-[#EFE9DC] font-mono text-[11px] leading-relaxed resize-none focus:outline-none focus:ring-2 focus:ring-[#C86D3B]"
            />
          ) : (
            <pre className="flex-1 p-3 rounded-xl bg-[#2B241D] text-[#EFE9DC] font-mono text-[11px] leading-relaxed overflow-auto">
              {formattedSingleJson}
            </pre>
          )}
        </div>
      )}
    </aside>
  );
};
