import React, { useMemo } from 'react';
import {
  AlertTriangle,
  Layers,
  PanelLeftClose,
  PanelLeftOpen,
  PenLine,
  Plus,
  Search,
  Volume2,
  X,
} from 'lucide-react';
import { AudioAssetRecord, LearningItem, TracePath } from '../../types/curriculum';
import { getItemDiagnostics } from '../../services/studioDiagnostics';
import type { ItemLayerType } from '../../services/curriculumRepository';

export type ExplorerFilter =
  | 'all'
  | 'en'
  | 'ur'
  | 'alphabet'
  | 'word'
  | 'counting'
  | 'attention'
  | 'missingAudio';

interface Props {
  items: LearningItem[];
  traceByItemMap: Map<string, TracePath>;
  itemLayerMap: Map<string, ItemLayerType>;
  audioAssetMap: Map<string, AudioAssetRecord>;
  isReadOnly: boolean;
  selectedItemId: string;
  onSelectItem: (itemId: string) => void;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  activeFilter: ExplorerFilter;
  onFilterChange: (filter: ExplorerFilter) => void;
  onOpenAddModal: () => void;
  onCloneBaseSeed: () => void;
  collapsed?: boolean;
  onToggleCollapse?: () => void;
}

const FILTER_OPTIONS: Array<{ id: ExplorerFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'en', label: 'English' },
  { id: 'ur', label: 'Urdu' },
  { id: 'alphabet', label: 'Letters Only' },
  { id: 'word', label: 'Words Only' },
  { id: 'counting', label: 'Numbers' },
  { id: 'attention', label: 'Missing / Edited Traces' },
  { id: 'missingAudio', label: 'Missing Audio' },
];

export const ExplorerSidebar: React.FC<Props> = ({
  items,
  traceByItemMap,
  itemLayerMap,
  audioAssetMap,
  isReadOnly,
  selectedItemId,
  onSelectItem,
  searchQuery,
  onSearchChange,
  activeFilter,
  onFilterChange,
  onOpenAddModal,
  onCloneBaseSeed,
  collapsed = false,
  onToggleCollapse,
}) => {
  const diagnosticsMap = useMemo(() => {
    const map = new Map<string, ReturnType<typeof getItemDiagnostics>>();
    for (const item of items) {
      map.set(
        item.id,
        getItemDiagnostics(
          item,
          traceByItemMap.get(item.id),
          itemLayerMap.get(item.id),
          audioAssetMap.get(item.id)
        )
      );
    }
    return map;
  }, [items, traceByItemMap, itemLayerMap, audioAssetMap]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter((item) => {
      const diag = diagnosticsMap.get(item.id);
      if (activeFilter === 'en' && item.language !== 'en') return false;
      if (activeFilter === 'ur' && item.language !== 'ur') return false;
      if (activeFilter === 'alphabet' && item.moduleType !== 'alphabet') return false;
      if (activeFilter === 'word' && item.moduleType !== 'word') return false;
      if (activeFilter === 'counting' && item.moduleType !== 'counting') return false;
      if (activeFilter === 'attention' && !diag?.needsAttention) return false;
      if (activeFilter === 'missingAudio' && diag?.hasCustomAudio) return false;

      if (q) {
        const hay = `${item.id} ${item.symbol} ${item.label} ${item.bilingualGloss ?? ''} ${
          item.transliteration ?? ''
        } ${item.linkedLetter ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [items, diagnosticsMap, activeFilter, searchQuery]);

  const attentionCount = useMemo(() => {
    let count = 0;
    diagnosticsMap.forEach((d) => {
      if (d.needsAttention) count++;
    });
    return count;
  }, [diagnosticsMap]);

  if (collapsed) {
    return (
      <aside
        aria-label="Collapsed Curriculum Explorer"
        className="w-full lg:w-12 shrink-0 bg-[#EFE9DC]/65 border border-[#DDD4C1] rounded-2xl flex lg:flex-col items-center justify-between p-2 gap-2 lg:h-[calc(100vh-9.25rem)]"
      >
        <button
          type="button"
          onClick={onToggleCollapse}
          title="Expand Curriculum Explorer"
          aria-label="Expand Curriculum Explorer"
          className="w-8 h-8 rounded-lg bg-[#FBF9F5] border border-[#DDD4C1] flex items-center justify-center text-[#2B241D] hover:bg-[#E6DEC8] cursor-pointer shrink-0"
        >
          <PanelLeftOpen className="w-4 h-4 text-[#C86D3B]" />
        </button>
        <button
          type="button"
          onClick={onToggleCollapse}
          className="text-xs font-semibold text-[#6E6256] hover:text-[#2B241D] cursor-pointer lg:[writing-mode:vertical-rl] lg:rotate-180 whitespace-nowrap"
        >
          Explorer ({filteredItems.length})
        </button>
        <span className="hidden lg:block w-8" />
      </aside>
    );
  }

  return (
    <aside
      aria-label="Curriculum & Word List Explorer"
      className="w-full lg:w-[295px] xl:w-[315px] shrink-0 bg-[#EFE9DC]/65 border border-[#DDD4C1] rounded-2xl flex flex-col lg:h-[calc(100vh-9.25rem)] overflow-hidden"
    >
      {/* Sidebar Header & Add Button */}
      <div className="p-3.5 border-b border-[#DDD4C1] bg-[#FBF9F5] space-y-3 shrink-0">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h2 className="font-display text-sm font-bold text-[#2B241D] truncate">
              Curriculum Explorer
            </h2>
            <p className="text-[11px] text-[#6E6256] tabular-nums">
              {filteredItems.length} of {items.length} entries
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => (isReadOnly ? onCloneBaseSeed() : onOpenAddModal())}
              className="min-h-[34px] px-2.5 rounded-lg bg-[#C86D3B] hover:bg-[#B25C2E] text-white text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{isReadOnly ? 'Clone to Add' : 'Add'}</span>
            </button>
            {onToggleCollapse && (
              <button
                type="button"
                onClick={onToggleCollapse}
                title="Collapse Curriculum Explorer"
                aria-label="Collapse Curriculum Explorer"
                className="w-8 h-8 rounded-lg border border-[#DDD4C1] bg-[#F7F4EE] hover:bg-[#EFE9DC] flex items-center justify-center text-[#6E6256] hover:text-[#2B241D] cursor-pointer shrink-0"
              >
                <PanelLeftClose className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {/* Search Input */}
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-[#6E6256] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search English, Urdu, or ID..."
            aria-label="Search curriculum items"
            className="w-full min-h-[36px] pl-8 pr-8 rounded-lg bg-[#F7F4EE] border border-[#DDD4C1] text-xs text-[#2B241D] placeholder:text-[#6E6256]/70 focus:outline-none focus:border-[#2F5D8C]"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              aria-label="Clear search"
              className="absolute right-2 top-1/2 -translate-y-1/2 text-[#6E6256] hover:text-[#2B241D] p-1 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Interactive Filter Buttons */}
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Explorer filters">
          {FILTER_OPTIONS.map((opt) => {
            const active = activeFilter === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => onFilterChange(opt.id)}
                className={`min-h-[28px] px-2 py-0.5 rounded-md text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer border ${
                  active
                    ? 'bg-[#2B241D] text-[#FBF9F5] border-[#2B241D]'
                    : 'bg-[#F7F4EE] text-[#6E6256] border-[#DDD4C1] hover:text-[#2B241D] hover:bg-[#EFE9DC]'
                }`}
              >
                {opt.label}
                {opt.id === 'attention' && attentionCount > 0 ? (
                  <span className="ml-1 font-mono tabular-nums opacity-80">
                    ({attentionCount})
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      </div>

      {/* Scrollable Item List */}
      <div className="flex-1 overflow-y-auto divide-y divide-[#DDD4C1]/70 min-h-[260px]">
        {filteredItems.length === 0 ? (
          <div className="p-6 text-center space-y-2">
            <p className="text-sm font-semibold text-[#2B241D]">No matching items</p>
            <p className="text-xs text-[#6E6256]">
              Clear your search or switch filters to see all letters and words.
            </p>
            <button
              type="button"
              onClick={() => {
                onSearchChange('');
                onFilterChange('all');
              }}
              className="min-h-[34px] px-3 rounded-lg bg-[#FBF9F5] border border-[#DDD4C1] text-xs font-semibold text-[#2B241D] cursor-pointer"
            >
              Show All Items
            </button>
          </div>
        ) : (
          filteredItems.map((item) => {
            const diag = diagnosticsMap.get(item.id)!;
            const selected = item.id === selectedItemId;
            const isUrdu = item.language === 'ur';

            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectItem(item.id)}
                className={`w-full text-left px-3.5 py-2.5 transition-colors flex items-center justify-between gap-3 cursor-pointer ${
                  selected
                    ? 'bg-[#FBF9F5] ring-1 ring-inset ring-[#2F5D8C]'
                    : 'hover:bg-[#FBF9F5]/75'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    dir={isUrdu ? 'rtl' : 'ltr'}
                    className={`w-12 h-11 rounded-lg border flex items-center justify-center shrink-0 overflow-visible px-1 ${
                      selected
                        ? 'bg-[#2F5D8C]/10 border-[#2F5D8C]/40 text-[#2B241D]'
                        : 'bg-[#FBF9F5] border-[#DDD4C1] text-[#2B241D]'
                    } ${
                      isUrdu
                        ? 'font-urdu-tight text-lg leading-[1.9]'
                        : 'font-display text-base font-bold'
                    }`}
                  >
                    <span className="truncate max-w-full">{item.symbol}</span>
                  </div>

                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="text-xs font-semibold text-[#2B241D] truncate">
                        {isUrdu && item.bilingualGloss ? item.bilingualGloss : item.label}
                      </span>
                      {!isUrdu && item.bilingualGloss && (
                        <span
                          className="text-[11px] text-[#6E6256] font-urdu-tight truncate"
                          dir="rtl"
                        >
                          {item.bilingualGloss}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 text-[11px] text-[#6E6256] truncate">
                      <span className="font-mono truncate">{item.id}</span>
                      {diag.hasCustomAudio && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-0.5 text-[#2F5D8C] font-semibold shrink-0">
                            <Volume2 className="w-3 h-3" />
                            <span>Audio</span>
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                {/* Status Indicators */}
                <div className="flex flex-col items-end gap-0.5 shrink-0 text-[11px] tabular-nums">
                  {diag.missingStrokes ? (
                    <span className="inline-flex items-center gap-1 font-semibold text-[#B83B2E]">
                      <AlertTriangle className="w-3 h-3" />
                      <span>Missing</span>
                    </span>
                  ) : (
                    <span className="font-mono text-[#3E7B5E] font-medium">
                      {diag.strokeCount} {diag.strokeCount === 1 ? 'stroke' : 'strokes'}
                    </span>
                  )}

                  {diag.layer === 'override' ? (
                    <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-[#C86D3B]">
                      <Layers className="w-2.5 h-2.5" />
                      <span>Override</span>
                    </span>
                  ) : diag.layer === 'custom' ? (
                    <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-[#2F5D8C]">
                      <PenLine className="w-2.5 h-2.5" />
                      <span>Custom</span>
                    </span>
                  ) : null}
                </div>
              </button>
            );
          })
        )}
      </div>
    </aside>
  );
};
