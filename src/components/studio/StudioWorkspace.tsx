import React, { useEffect, useMemo, useState } from 'react';
import { KeyRound, Palette, Sparkles } from 'lucide-react';
import {
  AnimationStyleId,
  AppSettings,
  AudioAssetRecord,
  AudioAssetSource,
  CurriculumProfile,
  ExportBundle,
  LearningItem,
  ThemeId,
  TracePath,
  TraceSaveStatus,
  TraceStroke,
} from '../../types/curriculum';
import type { ItemLayerType } from '../../services/curriculumRepository';
import { BASE_SEED_PROFILE_ID } from '../../services/curriculumRepository';
import { buildEmptyTracePath } from '../../services/studioDiagnostics';
import { THEME_OPTIONS } from '../../services/canvasThemeSync';
import { ANIMATION_OPTIONS } from '../../services/animationPresets';
import { TopStudioBar } from './TopStudioBar';
import { StudioViewMode, WorkspaceSubBar } from './WorkspaceSubBar';
import { ExplorerFilter, ExplorerSidebar } from './ExplorerSidebar';
import { InteractiveStrokeCanvas } from './InteractiveStrokeCanvas';
import { RightInspectorPanel } from './RightInspectorPanel';
import { AddItemModal } from './AddItemModal';
import { ImportDiffModal, ImportProfileStrategy } from './ImportDiffModal';
import { BulkDatasetView, BulkSubTab } from './BulkDatasetView';
import { ProfileModal, ProfileModalMode } from './ProfileModal';
import { SetBatchView } from './SetBatchView';
import { BatchSheetImporter } from './BatchSheetImporter';

interface Props {
  profiles: CurriculumProfile[];
  activeProfile: CurriculumProfile;
  audioAssets: AudioAssetRecord[];
  settings: AppSettings;
  themeId: ThemeId;
  animationStyle: AnimationStyleId;
  items: LearningItem[];
  traces: TracePath[];
  itemLayerMap: Map<string, ItemLayerType>;
  audioAssetMap: Map<string, AudioAssetRecord>;
  traceByItemMap: Map<string, TracePath>;
  copiedStrokeClipboard: { sourceItemId: string; stroke: TraceStroke } | null;
  initialSelectedItemId?: string | null;
  traceSaveStatus?: TraceSaveStatus;
  onSelectProfile: (profileId: string) => void;
  onSubmitNewOrCloneProfile: (
    mode: 'new' | 'clone',
    payload: {
      name: string;
      version: string;
      description: string;
      defaultStrokeWidth: number;
      defaultHitTolerance: number;
      copyAudio: boolean;
    }
  ) => Promise<void>;
  onUpdateProfileSettings: (updated: CurriculumProfile) => Promise<void>;
  onDeleteProfile: (profileId: string) => Promise<void>;
  onUpdateItem: (nextItem: LearningItem) => Promise<void>;
  onUpdateTrace: (nextTrace: TracePath) => Promise<void>;
  onApplyRawSingleJson: (nextItem: LearningItem, nextTrace: TracePath) => Promise<void>;
  onRevertToSeed: (itemId: string) => Promise<void>;
  onCreateItem: (newItem: LearningItem) => Promise<void>;
  onDeleteItem: (itemId: string) => Promise<void>;
  onCommitBatchSheet: (
    incomingItems: LearningItem[],
    mode: 'merge' | 'append'
  ) => Promise<{ importedCount: number; updatedCount: number }>;
  onSaveAudioAsset: (
    itemId: string,
    blob: Blob,
    fileName: string,
    source: AudioAssetSource
  ) => Promise<void>;
  onBulkSaveAudioAssets: (
    entries: Array<{
      learningItemId: string;
      blob: Blob;
      fileName: string;
      source: AudioAssetSource;
    }>
  ) => Promise<void>;
  onDeleteAudioAsset: (itemId: string) => Promise<void>;
  onBatchApplyTraceRules: (
    targetItemIds: string[],
    options: {
      strokeWidth?: number;
      hitTolerance?: number;
      applyAsProfileDefault?: boolean;
      clearPerItemOverrides?: boolean;
    }
  ) => Promise<void>;
  onBatchCopyBaseGeometry: (
    targetItemIds: string[],
    mode: 'restore_base_strokes' | 'copy_letter_strokes_to_words'
  ) => Promise<void>;
  onBatchUpdatePrompts: (
    updates: Array<{ itemId: string; phonicsPrompt: string }>
  ) => Promise<void>;
  onCopyStrokeToClipboard: (sourceItemId: string, stroke: TraceStroke) => void;
  onBuildExportBundle: (includeInlineAudio: boolean) => Promise<ExportBundle>;
  onDownloadAllAudioClips: () => void;
  onExportCurriculumJson: () => Promise<void>;
  onConfirmImport: (
    bundle: ExportBundle,
    strategy: ImportProfileStrategy,
    newProfileName?: string
  ) => Promise<void>;
  onResetDefaults: () => Promise<void>;
  onUpdateSettings: (nextSettings: AppSettings) => void;
  onChangeTheme: (themeId: ThemeId) => void;
  onChangeAnimationStyle: (style: AnimationStyleId) => void;
  onOpenLauncher: () => void;
  onExitToKidsMode: () => void;
  onNotify: (msg: string) => void;
}

export const StudioWorkspace: React.FC<Props> = ({
  profiles,
  activeProfile,
  audioAssets,
  settings,
  themeId,
  animationStyle,
  items,
  traces,
  itemLayerMap,
  audioAssetMap,
  traceByItemMap,
  copiedStrokeClipboard,
  initialSelectedItemId,
  traceSaveStatus,
  onSelectProfile,
  onSubmitNewOrCloneProfile,
  onUpdateProfileSettings,
  onDeleteProfile,
  onUpdateItem,
  onUpdateTrace,
  onApplyRawSingleJson,
  onRevertToSeed,
  onCreateItem,
  onDeleteItem,
  onCommitBatchSheet,
  onSaveAudioAsset,
  onBulkSaveAudioAssets,
  onDeleteAudioAsset,
  onBatchApplyTraceRules,
  onBatchCopyBaseGeometry,
  onBatchUpdatePrompts,
  onCopyStrokeToClipboard,
  onBuildExportBundle,
  onDownloadAllAudioClips,
  onExportCurriculumJson,
  onConfirmImport,
  onResetDefaults,
  onUpdateSettings,
  onChangeTheme,
  onChangeAnimationStyle,
  onOpenLauncher,
  onExitToKidsMode,
  onNotify,
}) => {
  const [viewMode, setViewMode] = useState<StudioViewMode>('single');
  const [bulkSubTab, setBulkSubTab] = useState<BulkSubTab>('table');
  const [selectedItemId, setSelectedItemId] = useState<string>(
    initialSelectedItemId || items[0]?.id || ''
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [activeFilter, setActiveFilter] = useState<ExplorerFilter>('all');

  const [showAddModal, setShowAddModal] = useState(false);
  const [leftPanelCollapsed, setLeftPanelCollapsed] = useState(false);
  const [rightPanelCollapsed, setRightPanelCollapsed] = useState(false);
  const [profileModal, setProfileModal] = useState<{
    open: boolean;
    mode: ProfileModalMode;
  }>({ open: false, mode: 'new' });
  const [importModalState, setImportModalState] = useState<{
    open: boolean;
    initialText?: string;
  }>({ open: false });

  const [pinDraft, setPinDraft] = useState(settings.adminPin);

  useEffect(() => {
    setPinDraft(settings.adminPin);
  }, [settings.adminPin]);

  useEffect(() => {
    if (initialSelectedItemId && items.some((i) => i.id === initialSelectedItemId)) {
      setSelectedItemId(initialSelectedItemId);
    }
  }, [initialSelectedItemId, items]);

  useEffect(() => {
    if (items.length > 0 && (!selectedItemId || !items.some((i) => i.id === selectedItemId))) {
      setSelectedItemId(items[0].id);
    }
  }, [items, selectedItemId]);

  const isReadOnly =
    Boolean(activeProfile.isBaseSeed) || activeProfile.id === BASE_SEED_PROFILE_ID;

  const existingIds = useMemo(() => new Set(items.map((i) => i.id)), [items]);

  const selectedItem = useMemo(
    () => items.find((i) => i.id === selectedItemId) ?? items[0],
    [items, selectedItemId]
  );

  const selectedTrace = useMemo(() => {
    if (!selectedItem) return undefined;
    return traceByItemMap.get(selectedItem.id) ?? buildEmptyTracePath(selectedItem);
  }, [selectedItem, traceByItemMap]);

  const handleSavePin = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = pinDraft.replace(/\D/g, '').slice(0, 4);
    if (clean.length !== 4) {
      onNotify('Parent PIN must be exactly 4 digits.');
      return;
    }
    onUpdateSettings({ ...settings, adminPin: clean });
    onNotify(`Updated Parent Studio PIN to ${clean}.`);
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#F7F4EE] text-[#2B241D]">
      <TopStudioBar
        onExitToKidsMode={onExitToKidsMode}
        onOpenLauncher={onOpenLauncher}
        onOpenImportModal={() => setImportModalState({ open: true })}
        onExportCurriculumJson={onExportCurriculumJson}
        onExportDriftSchema={() => {
          setViewMode('bulk');
          setBulkSubTab('json');
          onNotify('Opened Two-Way JSON & Flutter Drift SQLite Exporter.');
        }}
        onResetDefaults={onResetDefaults}
      />

      <WorkspaceSubBar
        profiles={profiles}
        activeProfile={activeProfile}
        allAudioAssets={audioAssets}
        viewMode={viewMode}
        onSelectProfile={onSelectProfile}
        onChangeViewMode={setViewMode}
        onOpenNewProfileModal={() => setProfileModal({ open: true, mode: 'new' })}
        onOpenCloneProfileModal={() => setProfileModal({ open: true, mode: 'clone' })}
        onOpenEditProfileModal={() => setProfileModal({ open: true, mode: 'edit' })}
      />

      <main className="flex-1 w-full">
        {viewMode === 'single' ? (
          <div className="max-w-[1680px] mx-auto px-4 lg:px-6 py-4 flex flex-col lg:flex-row gap-4 items-stretch">
            <ExplorerSidebar
              items={items}
              traceByItemMap={traceByItemMap}
              itemLayerMap={itemLayerMap}
              audioAssetMap={audioAssetMap}
              isReadOnly={isReadOnly}
              selectedItemId={selectedItem?.id ?? ''}
              onSelectItem={setSelectedItemId}
              searchQuery={searchQuery}
              onSearchChange={setSearchQuery}
              activeFilter={activeFilter}
              onFilterChange={setActiveFilter}
              onOpenAddModal={() => setShowAddModal(true)}
              onCloneBaseSeed={() => setProfileModal({ open: true, mode: 'clone' })}
              collapsed={leftPanelCollapsed}
              onToggleCollapse={() => setLeftPanelCollapsed((v) => !v)}
            />

            {selectedItem && selectedTrace ? (
              <>
                <InteractiveStrokeCanvas
                  activeProfile={activeProfile}
                  isReadOnly={isReadOnly}
                  item={selectedItem}
                  trace={selectedTrace}
                  allItems={items}
                  traceByItemMap={traceByItemMap}
                  copiedStrokeClipboard={copiedStrokeClipboard}
                  guideOpacity={settings.guideOpacity}
                  stageExpanded={leftPanelCollapsed || rightPanelCollapsed}
                  traceSaveStatus={traceSaveStatus}
                  onChangeGuideOpacity={(opacity) =>
                    onUpdateSettings({ ...settings, guideOpacity: opacity })
                  }
                  onUpdateTrace={onUpdateTrace}
                  onCopyStrokeToClipboard={onCopyStrokeToClipboard}
                  onNotify={onNotify}
                  onCloneBaseSeed={() => setProfileModal({ open: true, mode: 'clone' })}
                />

                <RightInspectorPanel
                  activeProfile={activeProfile}
                  isReadOnly={isReadOnly}
                  layer={itemLayerMap.get(selectedItem.id) ?? 'base'}
                  audioAsset={audioAssetMap.get(selectedItem.id)}
                  item={selectedItem}
                  trace={selectedTrace}
                  onUpdateItem={onUpdateItem}
                  onUpdateTrace={onUpdateTrace}
                  onApplyRawSingleJson={onApplyRawSingleJson}
                  onRevertToSeed={onRevertToSeed}
                  onDeleteItem={onDeleteItem}
                  onSaveAudioAsset={onSaveAudioAsset}
                  onDeleteAudioAsset={onDeleteAudioAsset}
                  onCloneBaseSeed={() => setProfileModal({ open: true, mode: 'clone' })}
                  collapsed={rightPanelCollapsed}
                  onToggleCollapse={() => setRightPanelCollapsed((v) => !v)}
                />
              </>
            ) : (
              <div className="flex-1 bg-[#FBF9F5] border border-[#DDD4C1] rounded-2xl p-10 flex flex-col items-center justify-center text-center gap-3">
                <p className="font-display text-lg font-bold text-[#2B241D]">
                  No curriculum items available
                </p>
                <p className="text-xs text-[#6E6256]">
                  Create a new English or Urdu entry, or switch profiles.
                </p>
                {!isReadOnly && (
                  <button
                    type="button"
                    onClick={() => setShowAddModal(true)}
                    className="min-h-[38px] px-4 rounded-xl bg-[#C86D3B] text-white text-xs font-semibold cursor-pointer"
                  >
                    Add New Word / Letter
                  </button>
                )}
              </div>
            )}
          </div>
        ) : viewMode === 'batch' ? (
          <SetBatchView
            activeProfile={activeProfile}
            items={items}
            traceByItemMap={traceByItemMap}
            audioAssetMap={audioAssetMap}
            onCloneBaseSeed={() => setProfileModal({ open: true, mode: 'clone' })}
            onSaveAudioAsset={onSaveAudioAsset}
            onBulkSaveAudioAssets={onBulkSaveAudioAssets}
            onDeleteAudioAsset={onDeleteAudioAsset}
            onBatchApplyTraceRules={onBatchApplyTraceRules}
            onBatchCopyBaseGeometry={onBatchCopyBaseGeometry}
            onUpdateItem={onUpdateItem}
            onBatchUpdatePrompts={onBatchUpdatePrompts}
            onJumpToSingleItem={(id) => {
              setSelectedItemId(id);
              setViewMode('single');
            }}
          />
        ) : viewMode === 'sheets' ? (
          <div className="max-w-[1680px] mx-auto px-4 lg:px-6 py-4 space-y-4">
            {isReadOnly && (
              <div className="bg-[#EFE9DC] border border-[#C86D3B]/40 rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs font-semibold text-[#2B241D]">
                  Active profile is <strong>Base Seed (Read-Only)</strong>. Clone or switch to an
                  editable profile before committing Excel/CSV rows.
                </p>
                <button
                  type="button"
                  onClick={() => setProfileModal({ open: true, mode: 'clone' })}
                  className="min-h-[34px] px-3 rounded-xl bg-[#C86D3B] text-white text-xs font-semibold cursor-pointer"
                >
                  Clone Base Seed
                </button>
              </div>
            )}
            <BatchSheetImporter
              existingItems={items}
              onCommitBatch={async (incomingItems, mode) => {
                if (isReadOnly) {
                  throw new Error('Cannot commit into Base Seed. Clone or select an editable profile.');
                }
                return onCommitBatchSheet(incomingItems, mode);
              }}
              onJumpToCurriculum={() => setViewMode('single')}
              jumpLabel="Open in Trace Studio"
            />
          </div>
        ) : (
          <div className="space-y-4">
            {/* Quick Parent PIN & Child Theme Settings Card */}
            <div className="max-w-[1680px] mx-auto px-4 lg:px-6 pt-4">
              <div className="bg-[#FBF9F5] border border-[#DDD4C1] rounded-2xl p-4 flex flex-wrap items-center justify-between gap-4">
                <div className="flex flex-wrap items-center gap-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-[#2B241D]">
                      <Palette className="w-4 h-4 text-[#C86D3B]" />
                      <span>Theme:</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {THEME_OPTIONS.map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => onChangeTheme(opt.id)}
                          title={opt.label}
                          className={`min-h-[32px] px-2.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                            themeId === opt.id
                              ? 'bg-[#2B241D] text-white border-[#2B241D]'
                              : 'bg-[#F7F4EE] text-[#2B241D] border-[#DDD4C1] hover:bg-[#EFE9DC]'
                          }`}
                        >
                          <span
                            className="w-2.5 h-2.5 rounded-full border border-white/40 shrink-0"
                            style={{ backgroundColor: opt.swatches.accent }}
                          />
                          <span>{opt.shortLabel}</span>
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-[#2B241D]">
                      <Sparkles className="w-4 h-4 text-[#2F5D8C]" />
                      <span>Motion:</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1">
                      {ANIMATION_OPTIONS.map((anim) => (
                        <button
                          key={anim.id}
                          type="button"
                          onClick={() => onChangeAnimationStyle(anim.id)}
                          title={anim.description}
                          className={`min-h-[32px] px-2.5 rounded-lg border text-xs font-semibold whitespace-nowrap cursor-pointer ${
                            animationStyle === anim.id
                              ? 'bg-[#2F5D8C] text-white border-[#2F5D8C]'
                              : 'bg-[#F7F4EE] text-[#2B241D] border-[#DDD4C1] hover:bg-[#EFE9DC]'
                          }`}
                        >
                          {anim.shortLabel}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <form onSubmit={handleSavePin} className="flex items-center gap-2">
                  <label
                    htmlFor="studio-pin-input"
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#6E6256]"
                  >
                    <KeyRound className="w-3.5 h-3.5 text-[#2F5D8C]" />
                    <span>Parent PIN:</span>
                  </label>
                  <input
                    id="studio-pin-input"
                    type="text"
                    inputMode="numeric"
                    maxLength={4}
                    value={pinDraft}
                    onChange={(e) => setPinDraft(e.target.value.replace(/\D/g, '').slice(0, 4))}
                    className="w-20 min-h-[32px] px-2.5 rounded-lg bg-white border border-[#DDD4C1] font-mono text-xs font-semibold text-center text-[#2B241D]"
                  />
                  <button
                    type="submit"
                    className="min-h-[32px] px-3 rounded-lg bg-[#2F5D8C] text-white text-xs font-semibold cursor-pointer"
                  >
                    Update PIN
                  </button>
                </form>
              </div>
            </div>

            <BulkDatasetView
              activeProfile={activeProfile}
              items={items}
              traces={traces}
              traceByItemMap={traceByItemMap}
              itemLayerMap={itemLayerMap}
              audioAssetMap={audioAssetMap}
              activeSubTab={bulkSubTab}
              onChangeSubTab={setBulkSubTab}
              onSelectItemForEdit={(id) => {
                setSelectedItemId(id);
                setViewMode('single');
              }}
              onOpenImportModalWithText={(initialText) =>
                setImportModalState({ open: true, initialText })
              }
              onBuildExportBundle={onBuildExportBundle}
              onDownloadAllAudioClips={onDownloadAllAudioClips}
            />
          </div>
        )}
      </main>

      {showAddModal && !isReadOnly && (
        <AddItemModal
          existingIds={existingIds}
          defaultLanguage={activeFilter === 'ur' ? 'ur' : 'en'}
          onCreate={async (newItem) => {
            await onCreateItem(newItem);
            setSelectedItemId(newItem.id);
            setViewMode('single');
          }}
          onClose={() => setShowAddModal(false)}
        />
      )}

      {profileModal.open && (
        <ProfileModal
          mode={profileModal.mode}
          sourceProfile={activeProfile}
          canDelete={profiles.length > 1}
          onSubmitNewOrClone={(payload) =>
            onSubmitNewOrCloneProfile(profileModal.mode === 'clone' ? 'clone' : 'new', payload)
          }
          onUpdateExisting={onUpdateProfileSettings}
          onDeleteProfile={onDeleteProfile}
          onClose={() => setProfileModal({ open: false, mode: 'new' })}
        />
      )}

      {importModalState.open && (
        <ImportDiffModal
          activeProfile={activeProfile}
          isReadOnly={isReadOnly}
          currentItems={items}
          currentTraces={traces}
          initialRawText={importModalState.initialText}
          onConfirmImport={onConfirmImport}
          onClose={() => setImportModalState({ open: false })}
        />
      )}
    </div>
  );
};
