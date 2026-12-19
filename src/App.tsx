import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, MotionConfig } from 'motion/react';
import { CheckCircle2, Lock, X } from 'lucide-react';
import {
  AnimationStyleId,
  AppSettings,
  AudioAssetRecord,
  AudioAssetSource,
  ChildView,
  CurriculumProfile,
  DisplayLanguageMode,
  ExportBundle,
  KidTemplateId,
  LearningItem,
  ThemeId,
  TracePath,
  TraceSaveStatus,
  TraceStroke,
} from './types/curriculum';
import {
  BASE_SEED_PROFILE_ID,
  BASE_SEED_PROFILE_META,
  curriculumRepository,
  DEFAULT_PROFILE_ID,
  resolveProfileDataset,
} from './services/curriculumRepository';
import { DEFAULT_SETTINGS } from './services/database';
import { audioService } from './services/audioService';
import { applyThemeAttribute } from './services/canvasThemeSync';
import {
  applyAnimationAttribute,
  getViewTransition,
  normalizeAnimationStyle,
} from './services/animationPresets';
import { loadThemePreference, saveThemePreference } from './services/themeDb';
import { triggerBlobDownload, triggerTextDownload } from './services/driftExportService';
import { buildEmptyTracePath } from './services/studioDiagnostics';
import { LanguageToolbar } from './components/LanguageToolbar';
import { HomeDesk } from './components/HomeDesk';
import { AlphabetWordStudio } from './components/AlphabetWordStudio';
import { GuidedTracingStudio } from './components/GuidedTracingStudio';
import { CountingStudio } from './components/CountingStudio';
import { ParentPinModal } from './components/ParentPinModal';
import { TemplateLauncherModal } from './components/TemplateLauncherModal';
import { ImportProfileStrategy } from './components/studio/ImportDiffModal';
import { StudioWorkspace } from './components/studio/StudioWorkspace';

const NAV_ITEMS: Array<{ view: ChildView; label: string }> = [
  { view: 'home', label: 'Home' },
  { view: 'learn', label: 'Letters' },
  { view: 'trace', label: 'Tracing' },
  { view: 'count', label: 'Counting' },
];

type PinModalPurpose = 'admin' | 'unlock-controls' | null;

export default function App() {
  const [loading, setLoading] = useState(true);
  const [profiles, setProfiles] = useState<CurriculumProfile[]>([]);
  const [activeProfileId, setActiveProfileId] = useState<string>(DEFAULT_PROFILE_ID);
  const [audioAssets, setAudioAssets] = useState<AudioAssetRecord[]>([]);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [themeId, setThemeId] = useState<ThemeId>('montessori-wood');

  // Navigation & Mode State (Unified Child Mode + Parent & Trace Studio)
  const [childView, setChildView] = useState<ChildView>(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const v = params.get('view');
      if (v === 'learn' || v === 'trace' || v === 'count' || v === 'home') return v;
    }
    return 'home';
  });
  const [pendingTraceItemId, setPendingTraceItemId] = useState<string | null>(() => {
    if (typeof window !== 'undefined') {
      return new URLSearchParams(window.location.search).get('item');
    }
    return null;
  });
  const [isTraceFocusMode, setIsTraceFocusMode] = useState(false);

  const [isStudioOpen, setIsStudioOpen] = useState(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      return params.get('mode') === 'studio' || params.get('view') === 'studio';
    }
    return false;
  });
  const [pinModalPurpose, setPinModalPurpose] = useState<PinModalPurpose>(null);
  const [showLauncherModal, setShowLauncherModal] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [traceSaveStatus, setTraceSaveStatus] = useState<TraceSaveStatus>({ state: 'idle' });

  const [copiedStrokeClipboard, setCopiedStrokeClipboard] = useState<{
    sourceItemId: string;
    stroke: TraceStroke;
  } | null>(() => {
    try {
      const raw = window.sessionStorage.getItem('font_tracer_stroke_clipboard');
      if (!raw) return null;
      const parsed = JSON.parse(raw) as { sourceItemId?: string; stroke?: TraceStroke };
      if (parsed?.stroke && Array.isArray(parsed.stroke.points)) {
        return {
          sourceItemId: parsed.sourceItemId ?? '',
          stroke: parsed.stroke,
        };
      }
    } catch {
      // ignore invalid session clipboard
    }
    return null;
  });

  // Synced ObjectURL cache so BOTH Kids Mode & Studio play custom IndexedDB blobs synchronously
  const audioUrlCacheRef = useRef<
    Map<string, { assetId: string; updatedAt: string; url: string }>
  >(new Map());

  const showToast = useCallback((msg: string) => {
    setToast(msg);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 3400);
    return () => window.clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    applyThemeAttribute(themeId);
  }, [themeId]);

  const animationStyle: AnimationStyleId = normalizeAnimationStyle(settings.animationStyle);

  useEffect(() => {
    applyAnimationAttribute(animationStyle);
  }, [animationStyle]);

  useEffect(() => {
    let mounted = true;
    Promise.all([curriculumRepository.initialize(), loadThemePreference()])
      .then(([snapshot, savedTheme]) => {
        if (!mounted) return;
        setProfiles(snapshot.profiles);
        setActiveProfileId(snapshot.activeProfileId);
        setAudioAssets(snapshot.audioAssets);
        setSettings(snapshot.settings);
        setThemeId(savedTheme);
        applyThemeAttribute(savedTheme);
        applyAnimationAttribute(normalizeAnimationStyle(snapshot.settings.animationStyle));
        audioService.setSoundEnabled(snapshot.settings.soundEnabled);
        setLoading(false);
      })
      .catch(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, []);

  const activeProfile = useMemo(() => {
    if (activeProfileId === BASE_SEED_PROFILE_ID) {
      return BASE_SEED_PROFILE_META;
    }
    return (
      profiles.find((p) => p.id === activeProfileId) ??
      profiles[0] ??
      BASE_SEED_PROFILE_META
    );
  }, [activeProfileId, profiles]);

  const resolved = useMemo(
    () => resolveProfileDataset(activeProfile, audioAssets),
    [activeProfile, audioAssets]
  );

  const { items, traces, itemLayerMap, audioAssetMap } = resolved;

  const traceByItemMap = useMemo(() => {
    const map = new Map<string, TracePath>();
    for (const t of traces) {
      map.set(t.learningItemId, t);
    }
    return map;
  }, [traces]);

  // Keep ObjectURL cache synchronized with active profile's audio clips for both Kids & Studio views
  useEffect(() => {
    const cache = audioUrlCacheRef.current;

    for (const [itemId, entry] of cache.entries()) {
      const current = audioAssetMap.get(itemId);
      if (
        !current ||
        current.id !== entry.assetId ||
        current.updatedAt !== entry.updatedAt
      ) {
        URL.revokeObjectURL(entry.url);
        cache.delete(itemId);
      }
    }

    for (const [itemId, asset] of audioAssetMap.entries()) {
      const existing = cache.get(itemId);
      if (!existing) {
        cache.set(itemId, {
          assetId: asset.id,
          updatedAt: asset.updatedAt,
          url: URL.createObjectURL(asset.blob),
        });
      }
    }

    audioService.setProfileAudioResolver((itemId) => audioUrlCacheRef.current.get(itemId)?.url);
  }, [audioAssetMap]);

  useEffect(() => {
    return () => {
      for (const entry of audioUrlCacheRef.current.values()) {
        URL.revokeObjectURL(entry.url);
      }
      audioUrlCacheRef.current.clear();
      audioService.setProfileAudioResolver(null);
    };
  }, []);

  const handleUpdateSettings = useCallback((nextSettings: AppSettings) => {
    setSettings(nextSettings);
    audioService.setSoundEnabled(nextSettings.soundEnabled);
    void curriculumRepository.saveSettings(nextSettings);
  }, []);

  const handleChangeTheme = useCallback((nextTheme: ThemeId) => {
    setThemeId(nextTheme);
    applyThemeAttribute(nextTheme);
    void saveThemePreference(nextTheme);
    audioService.playWoodTap(2);
  }, []);

  const handleSelectProfile = useCallback(
    (profileId: string) => {
      setActiveProfileId(profileId);
      const nextSettings: AppSettings = { ...settings, activeProfileId: profileId };
      handleUpdateSettings(nextSettings);
    },
    [settings, handleUpdateSettings]
  );

  const handleNavClick = useCallback((view: ChildView) => {
    audioService.stopAll();
    audioService.playWoodTap(view === 'home' ? 0 : view === 'learn' ? 1 : view === 'trace' ? 2 : 3);
    if (view !== 'trace') setIsTraceFocusMode(false);
    setChildView(view);
  }, []);

  const handleOpenTraceForItem = useCallback((item: LearningItem) => {
    audioService.stopAll();
    setPendingTraceItemId(item.id);
    setIsTraceFocusMode(false);
    setChildView('trace');
  }, []);

  const handleChangeTemplate = useCallback(
    (template: KidTemplateId) => {
      audioService.playWoodTap(1);
      handleUpdateSettings({ ...settings, kidTemplate: template });
    },
    [settings, handleUpdateSettings]
  );

  const handleChangeLanguage = useCallback(
    (language: DisplayLanguageMode) => {
      audioService.playWoodTap(0);
      handleUpdateSettings({ ...settings, preferredLanguage: language });
    },
    [settings, handleUpdateSettings]
  );

  const handleChangeAnimationStyle = useCallback(
    (nextStyle: AnimationStyleId) => {
      audioService.playWoodTap(3);
      applyAnimationAttribute(nextStyle);
      handleUpdateSettings({ ...settings, animationStyle: nextStyle });
    },
    [settings, handleUpdateSettings]
  );

  const handleToggleSound = useCallback(() => {
    const next = !settings.soundEnabled;
    handleUpdateSettings({ ...settings, soundEnabled: next });
    if (next) audioService.playWoodTap(2);
  }, [settings, handleUpdateSettings]);

  const handleLockControls = useCallback(() => {
    handleUpdateSettings({ ...settings, controlsLocked: true });
    audioService.playWoodTap(4);
  }, [settings, handleUpdateSettings]);

  const handleApplyLauncher = useCallback(
    (selection: {
      kidTemplate: KidTemplateId;
      preferredLanguage: DisplayLanguageMode;
      themeId: ThemeId;
      animationStyle: AnimationStyleId;
      controlsLocked: boolean;
    }) => {
      handleChangeTheme(selection.themeId);
      applyAnimationAttribute(selection.animationStyle);
      handleUpdateSettings({
        ...settings,
        kidTemplate: selection.kidTemplate,
        preferredLanguage: selection.preferredLanguage,
        animationStyle: selection.animationStyle,
        controlsLocked: selection.controlsLocked,
        hasCompletedLauncher: true,
      });
      setShowLauncherModal(false);
    },
    [handleChangeTheme, handleUpdateSettings, settings]
  );

  const handlePinUnlocked = useCallback(() => {
    const purpose = pinModalPurpose;
    setPinModalPurpose(null);
    if (purpose === 'unlock-controls') {
      handleUpdateSettings({ ...settings, controlsLocked: false });
      audioService.playStrokeSuccess(1);
    } else if (purpose === 'admin') {
      audioService.stopAll();
      setIsTraceFocusMode(false);
      setIsStudioOpen(true);
    }
  }, [pinModalPurpose, settings, handleUpdateSettings]);

  // ============================================================================
  // STUDIO PROFILE, TRACE & AUDIO HANDLERS
  // ============================================================================
  const handleSubmitNewOrCloneProfile = useCallback(
    async (
      mode: 'new' | 'clone',
      payload: {
        name: string;
        version: string;
        description: string;
        defaultStrokeWidth: number;
        defaultHitTolerance: number;
        copyAudio: boolean;
      }
    ) => {
      if (mode === 'clone') {
        const res = await curriculumRepository.cloneProfile(activeProfile.id, payload);
        setProfiles(res.profiles);
        setAudioAssets(res.audioAssets);
        handleSelectProfile(res.profile.id);
        showToast(`Cloned "${activeProfile.name}" into "${res.profile.name}".`);
      } else {
        const res = await curriculumRepository.createBlankProfile(payload);
        setProfiles(res.profiles);
        handleSelectProfile(res.profile.id);
        showToast(`Created profile "${res.profile.name}".`);
      }
    },
    [activeProfile.id, activeProfile.name, handleSelectProfile, showToast]
  );

  const handleUpdateProfileSettings = useCallback(
    async (updated: CurriculumProfile) => {
      const nextProfiles = await curriculumRepository.saveProfile(updated);
      setProfiles(nextProfiles);
      showToast(`Saved settings for "${updated.name}".`);
    },
    [showToast]
  );

  const handleDeleteProfile = useCallback(
    async (profileId: string) => {
      const res = await curriculumRepository.deleteProfile(profileId);
      setProfiles(res.profiles);
      setAudioAssets(res.audioAssets);
      const fallbackId = res.profiles[0]?.id ?? BASE_SEED_PROFILE_ID;
      handleSelectProfile(fallbackId);
      showToast('Deleted custom profile.');
    },
    [handleSelectProfile, showToast]
  );

  const handleUpdateItem = useCallback(
    async (nextItem: LearningItem) => {
      if (activeProfile.id === BASE_SEED_PROFILE_ID) return;
      setTraceSaveStatus((prev) => ({ ...prev, state: 'saving' }));
      try {
        const nextProfiles = await curriculumRepository.saveItemInProfile(
          activeProfile.id,
          nextItem
        );
        setProfiles(nextProfiles);
        setTraceSaveStatus({ state: 'saved', lastSavedAt: new Date().toISOString() });
      } catch {
        setTraceSaveStatus((prev) => ({ ...prev, state: 'error' }));
      }
    },
    [activeProfile.id]
  );

  const handleUpdateTrace = useCallback(
    async (nextTrace: TracePath) => {
      if (activeProfile.id === BASE_SEED_PROFILE_ID) return;
      setTraceSaveStatus((prev) => ({ ...prev, state: 'saving' }));
      try {
        const nextProfiles = await curriculumRepository.saveTraceInProfile(
          activeProfile.id,
          nextTrace
        );
        setProfiles(nextProfiles);
        setTraceSaveStatus({ state: 'saved', lastSavedAt: new Date().toISOString() });
      } catch {
        setTraceSaveStatus((prev) => ({ ...prev, state: 'error' }));
      }
    },
    [activeProfile.id]
  );

  const handleApplyRawSingleJson = useCallback(
    async (nextItem: LearningItem, nextTrace: TracePath) => {
      if (activeProfile.id === BASE_SEED_PROFILE_ID) return;
      setTraceSaveStatus((prev) => ({ ...prev, state: 'saving' }));
      try {
        const nextProfiles = await curriculumRepository.saveItemAndTraceInProfile(
          activeProfile.id,
          nextItem,
          nextTrace
        );
        setProfiles(nextProfiles);
        setTraceSaveStatus({ state: 'saved', lastSavedAt: new Date().toISOString() });
        showToast(`Updated "${nextItem.symbol}" inside "${activeProfile.name}".`);
      } catch {
        setTraceSaveStatus((prev) => ({ ...prev, state: 'error' }));
      }
    },
    [activeProfile.id, activeProfile.name, showToast]
  );

  const handleRevertToSeed = useCallback(
    async (itemId: string) => {
      if (activeProfile.id === BASE_SEED_PROFILE_ID) return;
      const res = await curriculumRepository.revertItemToBaseInProfile(activeProfile.id, itemId);
      setProfiles(res.profiles);
      setAudioAssets(res.audioAssets);
      showToast(`Reverted "${itemId}" to Base Seed defaults.`);
    },
    [activeProfile.id, showToast]
  );

  const handleCreateItem = useCallback(
    async (newItem: LearningItem) => {
      if (activeProfile.id === BASE_SEED_PROFILE_ID) return;
      const initialTrace = buildEmptyTracePath(newItem);
      const nextProfiles = await curriculumRepository.saveItemAndTraceInProfile(
        activeProfile.id,
        newItem,
        initialTrace
      );
      setProfiles(nextProfiles);
      showToast(`Added "${newItem.symbol}" (${newItem.id}) to "${activeProfile.name}".`);
    },
    [activeProfile.id, activeProfile.name, showToast]
  );

  const handleDeleteItem = useCallback(
    async (itemId: string) => {
      if (activeProfile.id === BASE_SEED_PROFILE_ID) return;
      const res = await curriculumRepository.deleteItemInProfile(activeProfile.id, itemId);
      setProfiles(res.profiles);
      setAudioAssets(res.audioAssets);
      showToast(`Removed "${itemId}" from "${activeProfile.name}".`);
    },
    [activeProfile.id, activeProfile.name, showToast]
  );

  const handleCommitBatchSheet = useCallback(
    async (incomingItems: LearningItem[], mode: 'merge' | 'append') => {
      const res = await curriculumRepository.mergeBatchItemsInProfile(
        activeProfile.id,
        incomingItems,
        mode
      );
      setProfiles(res.profiles);
      showToast(
        `Sheet committed: ${res.importedCount} added, ${res.updatedCount} updated in "${activeProfile.name}".`
      );
      return { importedCount: res.importedCount, updatedCount: res.updatedCount };
    },
    [activeProfile.id, activeProfile.name, showToast]
  );

  const handleSaveAudioAsset = useCallback(
    async (
      itemId: string,
      blob: Blob,
      fileName: string,
      source: AudioAssetSource
    ) => {
      if (activeProfile.id === BASE_SEED_PROFILE_ID) return;
      const nextAudio = await curriculumRepository.saveAudioAsset(
        activeProfile.id,
        itemId,
        blob,
        fileName,
        source
      );
      setAudioAssets(nextAudio);
      showToast(`Saved audio clip for "${itemId}".`);
    },
    [activeProfile.id, showToast]
  );

  const handleBulkSaveAudioAssets = useCallback(
    async (
      entries: Array<{
        learningItemId: string;
        blob: Blob;
        fileName: string;
        source: AudioAssetSource;
      }>
    ) => {
      if (activeProfile.id === BASE_SEED_PROFILE_ID) return;
      const nextAudio = await curriculumRepository.bulkSaveAudioAssets(
        activeProfile.id,
        entries
      );
      setAudioAssets(nextAudio);
      showToast(`Saved ${entries.length} audio clips to "${activeProfile.name}".`);
    },
    [activeProfile.id, activeProfile.name, showToast]
  );

  const handleDeleteAudioAsset = useCallback(
    async (itemId: string) => {
      if (activeProfile.id === BASE_SEED_PROFILE_ID) return;
      const nextAudio = await curriculumRepository.deleteAudioAsset(activeProfile.id, itemId);
      setAudioAssets(nextAudio);
      showToast(`Removed custom audio clip for "${itemId}".`);
    },
    [activeProfile.id, showToast]
  );

  const handleBatchApplyTraceRules = useCallback(
    async (
      targetItemIds: string[],
      options: {
        strokeWidth?: number;
        hitTolerance?: number;
        applyAsProfileDefault?: boolean;
        clearPerItemOverrides?: boolean;
      }
    ) => {
      if (activeProfile.id === BASE_SEED_PROFILE_ID) return;
      setTraceSaveStatus((prev) => ({ ...prev, state: 'saving' }));
      try {
        const nextProfiles = await curriculumRepository.batchApplyTraceRules(
          activeProfile.id,
          targetItemIds,
          options
        );
        setProfiles(nextProfiles);
        setTraceSaveStatus({ state: 'saved', lastSavedAt: new Date().toISOString() });
        showToast(
          options.applyAsProfileDefault
            ? `Updated default width/tolerance for "${activeProfile.name}".`
            : `Applied trace rules to ${targetItemIds.length} items.`
        );
      } catch {
        setTraceSaveStatus((prev) => ({ ...prev, state: 'error' }));
      }
    },
    [activeProfile.id, activeProfile.name, showToast]
  );

  const handleBatchCopyBaseGeometry = useCallback(
    async (
      targetItemIds: string[],
      mode: 'restore_base_strokes' | 'copy_letter_strokes_to_words'
    ) => {
      if (activeProfile.id === BASE_SEED_PROFILE_ID) return;
      setTraceSaveStatus((prev) => ({ ...prev, state: 'saving' }));
      try {
        const nextProfiles = await curriculumRepository.batchCopyBaseGeometry(
          activeProfile.id,
          targetItemIds,
          mode
        );
        setProfiles(nextProfiles);
        setTraceSaveStatus({ state: 'saved', lastSavedAt: new Date().toISOString() });
        showToast(
          mode === 'restore_base_strokes'
            ? `Restored Base Seed stroke paths for ${targetItemIds.length} items.`
            : `Copied linked letter strokes into ${targetItemIds.length} word entries.`
        );
      } catch {
        setTraceSaveStatus((prev) => ({ ...prev, state: 'error' }));
      }
    },
    [activeProfile.id, showToast]
  );

  const handleBatchUpdatePrompts = useCallback(
    async (updates: Array<{ itemId: string; phonicsPrompt: string }>) => {
      if (activeProfile.id === BASE_SEED_PROFILE_ID || updates.length === 0) return;
      setTraceSaveStatus((prev) => ({ ...prev, state: 'saving' }));
      try {
        const nextProfiles = await curriculumRepository.batchUpdateItemPrompts(
          activeProfile.id,
          updates
        );
        setProfiles(nextProfiles);
        setTraceSaveStatus({ state: 'saved', lastSavedAt: new Date().toISOString() });
        showToast(
          `Saved ${updates.length} custom ${updates.length === 1 ? 'dialogue' : 'dialogues'} to "${activeProfile.name}".`
        );
      } catch {
        setTraceSaveStatus((prev) => ({ ...prev, state: 'error' }));
      }
    },
    [activeProfile.id, activeProfile.name, showToast]
  );

  const handleCopyStrokeToClipboard = useCallback(
    (sourceItemId: string, stroke: TraceStroke) => {
      const cloned: TraceStroke = {
        ...stroke,
        points: stroke.points.map((p) =>
          p.corner ? { x: p.x, y: p.y, corner: true } : { x: p.x, y: p.y }
        ),
      };
      const payload = { sourceItemId, stroke: cloned };
      setCopiedStrokeClipboard(payload);
      try {
        window.sessionStorage.setItem('font_tracer_stroke_clipboard', JSON.stringify(payload));
      } catch {
        // ignore storage quota errors
      }
      if (navigator.clipboard?.writeText) {
        void navigator.clipboard.writeText(JSON.stringify(cloned, null, 2)).catch(() => {});
      }
      showToast(`Copied stroke #${stroke.strokeIndex + 1} from ${sourceItemId}.`);
    },
    [showToast]
  );

  const handleBuildExportBundle = useCallback(
    (includeInlineAudio: boolean) =>
      curriculumRepository.buildProfileExportBundle(activeProfile, audioAssets, {
        includeInlineAudio,
      }),
    [activeProfile, audioAssets]
  );

  const handleDownloadAllAudioClips = useCallback(() => {
    const entries = Array.from(audioAssetMap.values());
    for (const asset of entries) {
      triggerBlobDownload(asset.fileName, asset.blob);
    }
    showToast(`Downloaded ${entries.length} custom audio clips.`);
  }, [audioAssetMap, showToast]);

  const handleExportCurriculumJson = useCallback(async () => {
    const bundle = await handleBuildExportBundle(false);
    const safeSlug = activeProfile.id.replace(/[^a-z0-9-_]/gi, '-');
    triggerTextDownload(
      `${safeSlug}_curriculum_bundle.json`,
      JSON.stringify(bundle, null, 2),
      'application/json'
    );
    showToast(
      `Exported "${activeProfile.name}" (${bundle.learningItems.length} items, ${
        bundle.audioManifest?.length ?? 0
      } audio entries).`
    );
  }, [handleBuildExportBundle, activeProfile.id, activeProfile.name, showToast]);

  const handleConfirmImport = useCallback(
    async (
      bundle: ExportBundle,
      strategy: ImportProfileStrategy,
      newProfileName?: string
    ) => {
      const res = await curriculumRepository.importBundleIntoProfile(
        bundle,
        strategy,
        activeProfile.id,
        newProfileName
      );
      setProfiles(res.profiles);
      setAudioAssets(res.audioAssets);
      handleSelectProfile(res.activeProfileId);
      showToast(
        `Imported ${bundle.learningItems.length} items and ${bundle.tracePaths.length} trace paths (${strategy.replace('_', ' ')}).`
      );
    },
    [activeProfile.id, handleSelectProfile, showToast]
  );

  const handleResetDefaults = useCallback(async () => {
    const snapshot = await curriculumRepository.resetAllToSeedDefaults();
    setProfiles(snapshot.profiles);
    setActiveProfileId(snapshot.activeProfileId);
    setAudioAssets(snapshot.audioAssets);
    setSettings(snapshot.settings);
    showToast('Reset all profiles and audio clips to Base Seed defaults.');
  }, [showToast]);

  const activeKidTemplate: KidTemplateId = settings.kidTemplate ?? 'tiles';
  const controlsLocked = Boolean(settings.controlsLocked);

  return (
    <MotionConfig reducedMotion={animationStyle === 'calm' ? 'always' : 'user'}>
      {toast && (
        <div className="fixed bottom-4 right-4 z-[60] bg-[#2B241D] text-[#FBF9F5] border border-[#DDD4C1]/30 rounded-xl px-4 py-2.5 shadow-md flex items-center gap-2.5 text-xs font-medium">
          <CheckCircle2 className="w-4 h-4 text-[#74C69D] shrink-0" />
          <span>{toast}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            aria-label="Dismiss notification"
            className="text-[#EFE9DC]/70 hover:text-white cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {isStudioOpen && !loading ? (
        <StudioWorkspace
          profiles={profiles}
          activeProfile={activeProfile}
          audioAssets={audioAssets}
          settings={settings}
          themeId={themeId}
          items={items}
          traces={traces}
          itemLayerMap={itemLayerMap}
          audioAssetMap={audioAssetMap}
          traceByItemMap={traceByItemMap}
          copiedStrokeClipboard={copiedStrokeClipboard}
          initialSelectedItemId={pendingTraceItemId}
          traceSaveStatus={traceSaveStatus}
          onSelectProfile={handleSelectProfile}
          onSubmitNewOrCloneProfile={handleSubmitNewOrCloneProfile}
          onUpdateProfileSettings={handleUpdateProfileSettings}
          onDeleteProfile={handleDeleteProfile}
          onUpdateItem={handleUpdateItem}
          onUpdateTrace={handleUpdateTrace}
          onApplyRawSingleJson={handleApplyRawSingleJson}
          onRevertToSeed={handleRevertToSeed}
          onCreateItem={handleCreateItem}
          onDeleteItem={handleDeleteItem}
          onCommitBatchSheet={handleCommitBatchSheet}
          onSaveAudioAsset={handleSaveAudioAsset}
          onBulkSaveAudioAssets={handleBulkSaveAudioAssets}
          onDeleteAudioAsset={handleDeleteAudioAsset}
          onBatchApplyTraceRules={handleBatchApplyTraceRules}
          onBatchCopyBaseGeometry={handleBatchCopyBaseGeometry}
          onBatchUpdatePrompts={handleBatchUpdatePrompts}
          onCopyStrokeToClipboard={handleCopyStrokeToClipboard}
          onBuildExportBundle={handleBuildExportBundle}
          onDownloadAllAudioClips={handleDownloadAllAudioClips}
          onExportCurriculumJson={handleExportCurriculumJson}
          onConfirmImport={handleConfirmImport}
          onResetDefaults={handleResetDefaults}
          onUpdateSettings={handleUpdateSettings}
          onChangeTheme={handleChangeTheme}
          animationStyle={animationStyle}
          onChangeAnimationStyle={handleChangeAnimationStyle}
          onOpenLauncher={() => setShowLauncherModal(true)}
          onExitToKidsMode={() => setIsStudioOpen(false)}
          onNotify={showToast}
        />
      ) : (
        <div className="min-h-screen flex flex-col bg-[var(--background)] text-[var(--text-primary)]">
          {/* Clean 3-Zone Montessori Navigation Bar */}
          <header className="sticky top-0 z-30 bg-[var(--surface-overlay)] backdrop-blur-sm border-b border-[var(--border-subtle)]">
            <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
              {/* Brand */}
              <button
                type="button"
                onClick={() => handleNavClick('home')}
                className="font-display text-xl sm:text-2xl font-bold tracking-tight text-[var(--text-primary)] whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-guide)]"
              >
                Alif &amp; Abacus
              </button>

              {/* Center Tabs (Desktop/Tablet) */}
              <nav
                aria-label="Main child modules"
                className="hidden sm:flex items-center p-1 bg-[var(--surface-wood)] border border-[var(--border-subtle)] rounded-2xl"
              >
                {NAV_ITEMS.map((nav) => {
                  const active = childView === nav.view;
                  return (
                    <button
                      key={nav.view}
                      type="button"
                      onClick={() => handleNavClick(nav.view)}
                      className={`min-h-[40px] px-4 rounded-xl text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-guide)] ${
                        active
                          ? 'bg-[var(--surface-paper)] text-[var(--text-primary)] shadow-xs border border-[var(--border-subtle)]'
                          : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {nav.label}
                    </button>
                  );
                })}
              </nav>

              {/* Parent & Trace Studio Gate */}
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setPinModalPurpose('admin')}
                  className="min-h-[44px] px-3.5 rounded-xl bg-[var(--surface-paper)] border border-[var(--border-subtle)] text-xs sm:text-sm font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-guide)]"
                >
                  <Lock className="w-3.5 h-3.5" />
                  <span>Parent Studio</span>
                </button>
              </div>
            </div>
          </header>

          {/* Main Child Workspace */}
          <main
            className={`flex-1 w-full mx-auto px-4 sm:px-6 py-5 sm:py-7 pb-24 sm:pb-12 transition-[max-width] duration-200 ${
              childView === 'trace' ? 'max-w-[1400px]' : 'max-w-6xl'
            }`}
          >
            {loading ? (
              <div className="bg-[var(--surface-paper)] border border-[var(--border-subtle)] rounded-3xl p-12 text-center space-y-2">
                <p className="font-display text-xl font-semibold text-[var(--text-primary)]">
                  Preparing Alif &amp; Abacus Montessori Studio...
                </p>
                <p className="text-sm text-[var(--text-secondary)]">
                  Loading English A–Z, Urdu Haroof, trace paths, and local audio clips.
                </p>
              </div>
            ) : (
              <div className="space-y-5">
                <LanguageToolbar
                  kidTemplate={activeKidTemplate}
                  onChangeTemplate={handleChangeTemplate}
                  languageMode={settings.preferredLanguage}
                  onChangeLanguage={handleChangeLanguage}
                  soundEnabled={settings.soundEnabled}
                  onToggleSound={handleToggleSound}
                  themeId={themeId}
                  onChangeTheme={handleChangeTheme}
                  animationStyle={animationStyle}
                  onChangeAnimationStyle={handleChangeAnimationStyle}
                  controlsLocked={controlsLocked}
                  onLockControls={handleLockControls}
                  onRequestUnlockControls={() => setPinModalPurpose('unlock-controls')}
                  onOpenLauncher={() => setShowLauncherModal(true)}
                />

                <AnimatePresence mode="wait">
                  <motion.div
                    key={`${childView}-${activeKidTemplate}-${activeProfile.id}`}
                    initial={
                      animationStyle === 'calm'
                        ? { opacity: 0 }
                        : animationStyle === 'playful' || animationStyle === 'lively'
                        ? { opacity: 0, y: 12, scale: 0.985 }
                        : { opacity: 0, y: 8 }
                    }
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={
                      animationStyle === 'calm'
                        ? { opacity: 0 }
                        : { opacity: 0, y: -6, scale: 0.99 }
                    }
                    transition={getViewTransition(animationStyle)}
                  >
                    {childView === 'home' && (
                      <HomeDesk
                        languageMode={settings.preferredLanguage}
                        kidTemplate={activeKidTemplate}
                        animationStyle={animationStyle}
                        items={items}
                        traces={traces}
                        onNavigate={handleNavClick}
                      />
                    )}
                    {childView === 'learn' && (
                      <AlphabetWordStudio
                        languageMode={settings.preferredLanguage}
                        kidTemplate={activeKidTemplate}
                        animationStyle={animationStyle}
                        items={items}
                        onOpenTraceForItem={handleOpenTraceForItem}
                      />
                    )}
                    {childView === 'trace' && (
                      <GuidedTracingStudio
                        languageMode={settings.preferredLanguage}
                        kidTemplate={activeKidTemplate}
                        items={items}
                        traces={traces}
                        guideOpacity={settings.guideOpacity}
                        initialItemId={pendingTraceItemId}
                        onClearInitialItem={() => setPendingTraceItemId(null)}
                        handedness={settings.handedness ?? 'right'}
                        onChangeHandedness={(nextHandedness) =>
                          handleUpdateSettings({ ...settings, handedness: nextHandedness })
                        }
                        tracingStage={settings.tracingStage ?? 'track'}
                        onChangeTracingStage={(nextStage) =>
                          handleUpdateSettings({ ...settings, tracingStage: nextStage })
                        }
                        strokeWidthPreset={settings.strokeWidthPreset ?? 'medium'}
                        onChangeStrokeWidthPreset={(nextPreset) =>
                          handleUpdateSettings({ ...settings, strokeWidthPreset: nextPreset })
                        }
                        isFocusMode={isTraceFocusMode}
                        onToggleFocusMode={setIsTraceFocusMode}
                      />
                    )}
                    {childView === 'count' && (
                      <CountingStudio
                        languageMode={settings.preferredLanguage}
                        kidTemplate={activeKidTemplate}
                        animationStyle={animationStyle}
                        items={items}
                        onOpenTraceForItem={handleOpenTraceForItem}
                      />
                    )}
                  </motion.div>
                </AnimatePresence>
              </div>
            )}
          </main>

          {/* Mobile Compact Bottom Tab Bar */}
          {childView !== 'trace' && (
            <nav
              aria-label="Mobile navigation"
              className="sm:hidden fixed bottom-0 left-0 right-0 z-30 bg-[var(--surface-overlay)] backdrop-blur-md border-t border-[var(--border-subtle)]"
            >
              <div className="grid grid-cols-4 h-14">
                {NAV_ITEMS.map((nav) => {
                  const active = childView === nav.view;
                  return (
                    <button
                      key={nav.view}
                      type="button"
                      onClick={() => handleNavClick(nav.view)}
                      className={`flex items-center justify-center text-xs font-semibold cursor-pointer whitespace-nowrap ${
                        active ? 'text-[var(--accent-primary)]' : 'text-[var(--text-secondary)]'
                      }`}
                    >
                      {nav.label}
                    </button>
                  );
                })}
              </div>
            </nav>
          )}

          {/* Quiet Footer */}
          <footer className="hidden sm:block border-t border-[var(--border-subtle)] bg-[var(--background)]">
            <div className="max-w-6xl mx-auto px-6 py-4 flex items-center justify-between text-xs text-[var(--text-secondary)]">
              <span>Alif &amp; Abacus · Unified Bilingual Learning &amp; Trace Studio</span>
              <span>
                Active Profile: {activeProfile.name} · Two-Way Sync &amp; Drift Ready
              </span>
            </div>
          </footer>
        </div>
      )}

      {/* Parent Template & Theme Launcher Modal */}
      <TemplateLauncherModal
        key={showLauncherModal ? 'launcher-open' : 'launcher-closed'}
        isOpen={showLauncherModal}
        initialTemplate={activeKidTemplate}
        initialLanguage={settings.preferredLanguage}
        initialTheme={themeId}
        initialAnimation={animationStyle}
        initialLocked={controlsLocked}
        canDismiss={Boolean(settings.hasCompletedLauncher)}
        onConfirm={handleApplyLauncher}
        onClose={() => {
          setShowLauncherModal(false);
          if (!settings.hasCompletedLauncher) {
            handleUpdateSettings({ ...settings, hasCompletedLauncher: true });
          }
        }}
      />

      {/* Parent PIN Gate (Parent Studio & Unlocking Child Controls) */}
      <ParentPinModal
        isOpen={pinModalPurpose !== null}
        expectedPin={settings.adminPin}
        title={
          pinModalPurpose === 'unlock-controls'
            ? 'Unlock Child Controls'
            : 'Parent & Trace Studio Gate'
        }
        subtitle={
          pinModalPurpose === 'unlock-controls'
            ? 'Enter your 4-digit Parent PIN to unlock layout, language, and theme switching.'
            : 'Enter the 4-digit Parent PIN to access Trace Studio, Batch Audio, Excel/CSV Import, and Two-Way Sync.'
        }
        onUnlock={handlePinUnlocked}
        onClose={() => setPinModalPurpose(null)}
      />
    </MotionConfig>
  );
}
