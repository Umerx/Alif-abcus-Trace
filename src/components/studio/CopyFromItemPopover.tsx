import React, { useEffect, useMemo, useState } from 'react';
import { Check, Copy, Search, X } from 'lucide-react';
import { LearningItem, TracePath } from '../../types/curriculum';

export type CopyTraceMode = 'replace' | 'append';

interface Props {
  open: boolean;
  currentItemId: string;
  allItems: LearningItem[];
  traceByItemMap: Map<string, TracePath>;
  onApplyCopy: (payload: {
    sourceItem: LearningItem;
    sourceTrace: TracePath;
    mode: CopyTraceMode;
    copyFraming: boolean;
  }) => void;
  onClose: () => void;
}

export const CopyFromItemPopover: React.FC<Props> = ({
  open,
  currentItemId,
  allItems,
  traceByItemMap,
  onApplyCopy,
  onClose,
}) => {
  const [query, setQuery] = useState('');
  const [langFilter, setLangFilter] = useState<'all' | 'en' | 'ur'>('all');
  const [selectedSourceId, setSelectedSourceId] = useState<string>('');
  const [mode, setMode] = useState<CopyTraceMode>('replace');
  const [copyFraming, setCopyFraming] = useState(false);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setSelectedSourceId('');
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const candidates = useMemo(() => {
    const q = query.trim().toLowerCase();
    return allItems
      .filter((it) => {
        if (it.id === currentItemId) return false;
        if (langFilter !== 'all' && it.language !== langFilter) return false;
        const trace = traceByItemMap.get(it.id);
        if (!trace || trace.strokes.length === 0) return false;
        if (!q) return true;
        return (
          it.symbol.toLowerCase().includes(q) ||
          it.label.toLowerCase().includes(q) ||
          it.id.toLowerCase().includes(q) ||
          (it.bilingualGloss ?? '').toLowerCase().includes(q)
        );
      })
      .slice(0, 80);
  }, [allItems, currentItemId, langFilter, query, traceByItemMap]);

  const selectedSourceItem = useMemo(
    () => allItems.find((i) => i.id === selectedSourceId),
    [allItems, selectedSourceId]
  );
  const selectedSourceTrace = selectedSourceItem
    ? traceByItemMap.get(selectedSourceItem.id)
    : undefined;

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-[#2B241D]/35 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Copy Trace Data From Item"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-lg bg-[#FBF9F5] border border-[#C9BDAA] rounded-2xl shadow-lg overflow-hidden flex flex-col max-h-[82vh]">
        <div className="px-4 py-3 border-b border-[#DDD4C1] bg-[#F7F4EE] flex items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-bold text-[#2B241D]">
              Copy Trace From Curriculum Item
            </h2>
            <p className="text-xs text-[#6E6256]">
              Reuse authored strokes from another letter, number, or word.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="w-8 h-8 rounded-lg border border-[#DDD4C1] bg-white text-[#6E6256] hover:text-[#2B241D] flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-3.5 space-y-3 border-b border-[#EFE9DC]">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-3.5 h-3.5 text-[#6E6256] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search symbol, label, or ID..."
                className="w-full min-h-[36px] pl-8 pr-3 rounded-lg bg-white border border-[#DDD4C1] text-xs text-[#2B241D] focus:outline-none focus:border-[#2F5D8C]"
              />
            </div>

            <div className="inline-flex items-center p-0.5 bg-[#EFE9DC] border border-[#DDD4C1] rounded-lg">
              {(['all', 'en', 'ur'] as const).map((lang) => (
                <button
                  key={lang}
                  type="button"
                  onClick={() => setLangFilter(lang)}
                  className={`min-h-[30px] px-2.5 rounded-md text-xs font-semibold cursor-pointer ${
                    langFilter === lang
                      ? 'bg-[#2B241D] text-[#FBF9F5]'
                      : 'text-[#6E6256] hover:text-[#2B241D]'
                  }`}
                >
                  {lang === 'all' ? 'All' : lang === 'en' ? 'EN' : 'UR'}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="inline-flex items-center p-0.5 bg-[#EFE9DC] border border-[#DDD4C1] rounded-lg">
              <button
                type="button"
                onClick={() => setMode('replace')}
                className={`min-h-[30px] px-2.5 rounded-md text-xs font-semibold cursor-pointer ${
                  mode === 'replace'
                    ? 'bg-[#C86D3B] text-white'
                    : 'text-[#6E6256] hover:text-[#2B241D]'
                }`}
              >
                Replace Strokes
              </button>
              <button
                type="button"
                onClick={() => setMode('append')}
                className={`min-h-[30px] px-2.5 rounded-md text-xs font-semibold cursor-pointer ${
                  mode === 'append'
                    ? 'bg-[#2F5D8C] text-white'
                    : 'text-[#6E6256] hover:text-[#2B241D]'
                }`}
              >
                Append Strokes
              </button>
            </div>

            <label className="inline-flex items-center gap-1.5 text-xs text-[#2B241D] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={copyFraming}
                onChange={(e) => setCopyFraming(e.target.checked)}
                className="accent-[#2F5D8C]"
              />
              <span>Copy aspect &amp; zoom</span>
            </label>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-[#EFE9DC] min-h-[220px]">
          {candidates.length === 0 ? (
            <div className="p-8 text-center text-xs text-[#6E6256]">
              No matching authored items with strokes found.
            </div>
          ) : (
            candidates.map((it) => {
              const t = traceByItemMap.get(it.id);
              const strokeCount = t?.strokes.length ?? 0;
              const isSelected = it.id === selectedSourceId;
              const isUr = it.language === 'ur';
              return (
                <button
                  key={it.id}
                  type="button"
                  onClick={() => setSelectedSourceId(it.id)}
                  className={`w-full px-4 py-2.5 text-left flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                    isSelected ? 'bg-[#2F5D8C]/10' : 'hover:bg-[#F7F4EE]'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      dir={isUr ? 'rtl' : 'ltr'}
                      className={`min-w-[44px] h-9 px-2 rounded-lg bg-[#EFE9DC] border border-[#DDD4C1] inline-flex items-center justify-center text-[#2B241D] shrink-0 ${
                        isUr ? 'font-urdu-tight text-lg' : 'font-display text-base font-bold'
                      }`}
                    >
                      {it.symbol}
                    </span>
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[#2B241D] truncate">
                        {it.label}
                        {it.bilingualGloss ? ` · ${it.bilingualGloss}` : ''}
                      </p>
                      <p className="text-[11px] text-[#6E6256] font-mono tabular-nums truncate">
                        {it.id} · {strokeCount} {strokeCount === 1 ? 'stroke' : 'strokes'}
                        {t?.canvasAspect ? ` · ${t.canvasAspect}` : ''}
                      </p>
                    </div>
                  </div>
                  {isSelected && <Check className="w-4 h-4 text-[#2F5D8C] shrink-0" />}
                </button>
              );
            })
          )}
        </div>

        <div className="px-4 py-3 border-t border-[#DDD4C1] bg-[#F7F4EE] flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[36px] px-3.5 rounded-xl bg-white border border-[#DDD4C1] text-xs font-semibold text-[#6E6256] hover:text-[#2B241D] cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!selectedSourceItem || !selectedSourceTrace}
            onClick={() => {
              if (!selectedSourceItem || !selectedSourceTrace) return;
              onApplyCopy({
                sourceItem: selectedSourceItem,
                sourceTrace: selectedSourceTrace,
                mode,
                copyFraming,
              });
              onClose();
            }}
            className="min-h-[36px] px-4 rounded-xl bg-[#2F5D8C] hover:bg-[#254B72] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
          >
            <Copy className="w-3.5 h-3.5" />
            <span>
              {selectedSourceTrace
                ? `${mode === 'replace' ? 'Replace with' : 'Append'} ${
                    selectedSourceTrace.strokes.length
                  } ${selectedSourceTrace.strokes.length === 1 ? 'Stroke' : 'Strokes'}`
                : 'Select an Item'}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};
