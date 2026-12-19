import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  FileAudio,
  FolderOpen,
  Lock,
  Mic,
  Play,
  Radio,
  RotateCcw,
  Save,
  Search,
  Sliders,
  Square,
  Trash2,
  Upload,
  Volume2,
  X,
} from 'lucide-react';
import {
  AudioAssetRecord,
  AudioAssetSource,
  CurriculumProfile,
  LearningItem,
  TracePath,
} from '../../types/curriculum';
import {
  audioService,
  matchAudioFilenameToItem,
} from '../../services/audioService';
import { BASE_SEED_PROFILE_ID } from '../../services/curriculumRepository';
import { GeminiAudioBatchPanel } from './GeminiAudioBatchPanel';

type BatchSubTab = 'gemini' | 'drop' | 'record' | 'trace';

type SubsetPreset =
  | 'all'
  | 'ur-alphabet'
  | 'en-alphabet'
  | 'ur-word'
  | 'en-word'
  | 'counting'
  | 'missing-audio'
  | 'missing-strokes';

interface DroppedMatchRow {
  tempId: string;
  file: File;
  matchedItemId: string | null;
  confidence: 'exact' | 'slug' | 'label' | 'unmatched' | 'manual';
}

interface Props {
  activeProfile: CurriculumProfile;
  items: LearningItem[];
  traceByItemMap: Map<string, TracePath>;
  audioAssetMap: Map<string, AudioAssetRecord>;
  onCloneBaseSeed: () => void;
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
  onUpdateItem: (nextItem: LearningItem) => Promise<void>;
  onBatchUpdatePrompts: (
    updates: Array<{ itemId: string; phonicsPrompt: string }>
  ) => Promise<void>;
  onJumpToSingleItem: (itemId: string) => void;
}

const SUBSET_PRESETS: Array<{ id: SubsetPreset; label: string }> = [
  { id: 'all', label: 'All Items' },
  { id: 'ur-alphabet', label: '38 Urdu Haroof' },
  { id: 'en-alphabet', label: 'English A–Z' },
  { id: 'ur-word', label: 'Urdu Words' },
  { id: 'en-word', label: 'English Words' },
  { id: 'counting', label: 'Numbers 1–10' },
  { id: 'missing-audio', label: 'Missing Custom Audio' },
  { id: 'missing-strokes', label: 'Missing Strokes' },
];

export const SetBatchView: React.FC<Props> = ({
  activeProfile,
  items,
  traceByItemMap,
  audioAssetMap,
  onCloneBaseSeed,
  onSaveAudioAsset,
  onBulkSaveAudioAssets,
  onDeleteAudioAsset,
  onBatchApplyTraceRules,
  onBatchCopyBaseGeometry,
  onUpdateItem,
  onBatchUpdatePrompts,
  onJumpToSingleItem,
}) => {
  const isReadOnly =
    Boolean(activeProfile.isBaseSeed) || activeProfile.id === BASE_SEED_PROFILE_ID;

  const [subTab, setSubTab] = useState<BatchSubTab>('gemini');
  const [subsetPreset, setSubsetPreset] = useState<SubsetPreset>('ur-alphabet');
  const [search, setSearch] = useState('');

  // Multi-file Audio Drop state
  const [droppedRows, setDroppedRows] = useState<DroppedMatchRow[]>([]);
  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const [savingDropBatch, setSavingDropBatch] = useState(false);
  const [dropNotice, setDropNotice] = useState<string | null>(null);

  // Sequential Recording Queue state
  const [queueIndex, setQueueIndex] = useState(0);
  const [isRecording, setIsRecording] = useState(false);
  const [recordingMs, setRecordingMs] = useState(0);
  const [micLevel, setMicLevel] = useState(0);
  const [pendingRecording, setPendingRecording] = useState<{
    itemId: string;
    blob: Blob;
    fileName: string;
  } | null>(null);
  const [recordError, setRecordError] = useState<string | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<number | null>(null);
  const analyserRef = useRef<{ ctx: AudioContext; rafId: number } | null>(null);

  // Batch Trace Rules state
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [batchStrokeWidth, setBatchStrokeWidth] = useState(activeProfile.defaultStrokeWidth);
  const [batchHitTolerance, setBatchHitTolerance] = useState(activeProfile.defaultHitTolerance);
  const [traceNotice, setTraceNotice] = useState<string | null>(null);

  useEffect(() => {
    setBatchStrokeWidth(activeProfile.defaultStrokeWidth);
    setBatchHitTolerance(activeProfile.defaultHitTolerance);
  }, [activeProfile.id, activeProfile.defaultStrokeWidth, activeProfile.defaultHitTolerance]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (subsetPreset === 'ur-alphabet' && !(item.language === 'ur' && item.moduleType === 'alphabet')) {
        return false;
      }
      if (subsetPreset === 'en-alphabet' && !(item.language === 'en' && item.moduleType === 'alphabet')) {
        return false;
      }
      if (subsetPreset === 'ur-word' && !(item.language === 'ur' && item.moduleType === 'word')) {
        return false;
      }
      if (subsetPreset === 'en-word' && !(item.language === 'en' && item.moduleType === 'word')) {
        return false;
      }
      if (subsetPreset === 'counting' && item.moduleType !== 'counting') {
        return false;
      }
      if (subsetPreset === 'missing-audio' && audioAssetMap.has(item.id)) {
        return false;
      }
      if (
        subsetPreset === 'missing-strokes' &&
        (traceByItemMap.get(item.id)?.strokes.length ?? 0) > 0
      ) {
        return false;
      }
      if (q) {
        const hay = `${item.id} ${item.symbol} ${item.label} ${item.bilingualGloss ?? ''} ${
          item.transliteration ?? ''
        }`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [items, subsetPreset, search, audioAssetMap, traceByItemMap]);

  // Keep queueIndex valid
  useEffect(() => {
    if (filteredItems.length === 0) {
      setQueueIndex(0);
    } else if (queueIndex >= filteredItems.length) {
      setQueueIndex(0);
    }
  }, [filteredItems.length, queueIndex]);

  // Keep selectedIds pruned to filteredItems on subset change
  useEffect(() => {
    setSelectedIds(new Set(filteredItems.map((i) => i.id)));
  }, [subsetPreset, activeProfile.id]);

  // Cleanup mic stream on unmount
  const stopMicHardware = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (analyserRef.current) {
      cancelAnimationFrame(analyserRef.current.rafId);
      analyserRef.current.ctx.close().catch(() => {});
      analyserRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setMicLevel(0);
  }, []);

  useEffect(() => {
    return () => {
      stopMicHardware();
    };
  }, [stopMicHardware]);

  // ============================================================================
  // MULTI-FILE AUDIO DROP HANDLERS
  // ============================================================================
  const ingestAudioFiles = useCallback(
    (fileList: FileList | null) => {
      if (!fileList || fileList.length === 0) return;
      const incoming: DroppedMatchRow[] = [];
      for (let i = 0; i < fileList.length; i++) {
        const file = fileList[i];
        if (
          !file.type.startsWith('audio/') &&
          !/\.(mp3|wav|m4a|ogg|webm|aac|flac)$/i.test(file.name)
        ) {
          continue;
        }
        const match = matchAudioFilenameToItem(file.name, items);
        incoming.push({
          tempId: `${file.name}-${file.size}-${i}-${Date.now()}`,
          file,
          matchedItemId: match.itemId,
          confidence: match.confidence,
        });
      }
      setDroppedRows((prev) => [...prev, ...incoming]);
      setDropNotice(null);
    },
    [items]
  );

  const matchedDropCount = droppedRows.filter((r) => Boolean(r.matchedItemId)).length;
  const unmatchedDropCount = droppedRows.length - matchedDropCount;

  const handleSaveMatchedDrops = async () => {
    if (isReadOnly || matchedDropCount === 0) return;
    setSavingDropBatch(true);
    try {
      const payload = droppedRows
        .filter((r): r is DroppedMatchRow & { matchedItemId: string } => Boolean(r.matchedItemId))
        .map((r) => ({
          learningItemId: r.matchedItemId,
          blob: r.file,
          fileName: r.file.name,
          source: 'dropped_file' as const,
        }));
      await onBulkSaveAudioAssets(payload);
      setDropNotice(
        `Saved ${payload.length} audio ${payload.length === 1 ? 'clip' : 'clips'} into "${activeProfile.name}".`
      );
      setDroppedRows((prev) => prev.filter((r) => !r.matchedItemId));
    } finally {
      setSavingDropBatch(false);
    }
  };

  // ============================================================================
  // SEQUENTIAL MIC RECORDING HANDLERS
  // ============================================================================
  const currentQueueItem = filteredItems[queueIndex];
  const currentSavedAudio = currentQueueItem
    ? audioAssetMap.get(currentQueueItem.id)
    : undefined;

  const startRecording = useCallback(async () => {
    if (isReadOnly || !currentQueueItem) return;
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setRecordError('Microphone recording is not supported in this browser.');
      return;
    }
    setRecordError(null);
    setPendingRecording(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/mp4')
        ? 'audio/mp4'
        : '';

      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);

      audioChunksRef.current = [];
      const itemIdSnapshot = currentQueueItem.id;

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };

      recorder.onstop = () => {
        const blobType = recorder.mimeType || 'audio/webm';
        const blob = new Blob(audioChunksRef.current, { type: blobType });
        const ext = blobType.includes('mp4') ? 'm4a' : 'webm';
        setPendingRecording({
          itemId: itemIdSnapshot,
          blob,
          fileName: `${itemIdSnapshot}.${ext}`,
        });
        stopMicHardware();
        setIsRecording(false);
      };

      // Live meter via Web Audio AnalyserNode
      try {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx) {
          const ctx = new AudioCtx();
          const source = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 256;
          source.connect(analyser);
          const data = new Uint8Array(analyser.frequencyBinCount);
          const tick = () => {
            analyser.getByteFrequencyData(data);
            const avg = data.reduce((s, v) => s + v, 0) / data.length;
            setMicLevel(Math.min(1, avg / 90));
            if (analyserRef.current) {
              analyserRef.current.rafId = requestAnimationFrame(tick);
            }
          };
          analyserRef.current = { ctx, rafId: requestAnimationFrame(tick) };
        }
      } catch {
        // Visualizer optional
      }

      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecording(true);
      setRecordingMs(0);
      const started = performance.now();
      timerRef.current = window.setInterval(() => {
        setRecordingMs(Math.round(performance.now() - started));
      }, 100);
    } catch (err) {
      stopMicHardware();
      setRecordError(
        err instanceof Error
          ? `Microphone permission error: ${err.message}`
          : 'Could not access microphone.'
      );
    }
  }, [isReadOnly, currentQueueItem, stopMicHardware]);

  const stopRecording = useCallback(() => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
  }, []);

  const handleKeepAndNext = useCallback(async () => {
    if (!currentQueueItem) return;
    if (pendingRecording && pendingRecording.itemId === currentQueueItem.id) {
      await onSaveAudioAsset(
        pendingRecording.itemId,
        pendingRecording.blob,
        pendingRecording.fileName,
        'recording'
      );
      setPendingRecording(null);
    }
    if (filteredItems.length > 0) {
      setQueueIndex((idx) => (idx + 1) % filteredItems.length);
    }
  }, [currentQueueItem, pendingRecording, onSaveAudioAsset, filteredItems.length]);

  const jumpToNextMissingAudio = () => {
    if (filteredItems.length === 0) return;
    for (let offset = 1; offset <= filteredItems.length; offset++) {
      const idx = (queueIndex + offset) % filteredItems.length;
      if (!audioAssetMap.has(filteredItems[idx].id)) {
        setQueueIndex(idx);
        setPendingRecording(null);
        return;
      }
    }
  };

  // Keyboard shortcuts inside Record tab
  useEffect(() => {
    if (subTab !== 'record') return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;

      if (e.key.toLowerCase() === 'r' && !isReadOnly) {
        e.preventDefault();
        if (isRecording) stopRecording();
        else void startRecording();
      } else if (e.key === ' ' && currentQueueItem) {
        e.preventDefault();
        if (pendingRecording && pendingRecording.itemId === currentQueueItem.id) {
          void audioService.playBlob(pendingRecording.blob);
        } else {
          void audioService.playLearningItem(currentQueueItem);
        }
      } else if (e.key === 'Enter' && !isReadOnly) {
        e.preventDefault();
        void handleKeepAndNext();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    subTab,
    isReadOnly,
    isRecording,
    startRecording,
    stopRecording,
    currentQueueItem,
    pendingRecording,
    handleKeepAndNext,
  ]);

  const subsetRecordedCount = useMemo(
    () => filteredItems.filter((i) => audioAssetMap.has(i.id)).length,
    [filteredItems, audioAssetMap]
  );

  return (
    <div className="max-w-[1680px] mx-auto px-4 lg:px-6 py-4 space-y-4">
      {/* Read-Only Base Seed Banner */}
      {isReadOnly && (
        <div className="bg-[#2F5D8C]/10 border border-[#2F5D8C]/35 rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-xs text-[#2B241D]">
            <Lock className="w-4 h-4 text-[#2F5D8C] shrink-0" />
            <span>
              <strong>Base Seed (Read-Only)</strong> is protected against batch modifications. Clone it
              into a custom profile to drop audio, record voices, or apply batch trace rules.
            </span>
          </div>
          <button
            type="button"
            onClick={onCloneBaseSeed}
            className="min-h-[34px] px-3.5 rounded-lg bg-[#2F5D8C] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Copy className="w-3.5 h-3.5" />
            <span>Clone to New Profile</span>
          </button>
        </div>
      )}

      {/* Subset Filter & Batch Workflow Bar */}
      <div className="bg-[#FBF9F5] border border-[#DDD4C1] rounded-2xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Batch Sub-tabs */}
          <div
            role="tablist"
            aria-label="Set batch tools"
            className="inline-flex flex-wrap items-center p-1 bg-[#EFE9DC] border border-[#DDD4C1] rounded-xl"
          >
            <button
              type="button"
              role="tab"
              aria-selected={subTab === 'gemini'}
              onClick={() => setSubTab('gemini')}
              className={`min-h-[36px] px-3.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                subTab === 'gemini'
                  ? 'bg-[#FBF9F5] text-[#2B241D] border border-[#DDD4C1] shadow-2xs'
                  : 'text-[#6E6256] hover:text-[#2B241D]'
              }`}
            >
              <Radio className="w-3.5 h-3.5 text-[#2F5D8C]" />
              <span>Gemini Live &amp; AI Audio</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={subTab === 'drop'}
              onClick={() => setSubTab('drop')}
              className={`min-h-[36px] px-3.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                subTab === 'drop'
                  ? 'bg-[#FBF9F5] text-[#2B241D] border border-[#DDD4C1] shadow-2xs'
                  : 'text-[#6E6256] hover:text-[#2B241D]'
              }`}
            >
              <Upload className="w-3.5 h-3.5 text-[#C86D3B]" />
              <span>Multi-File Audio Drop</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={subTab === 'record'}
              onClick={() => setSubTab('record')}
              className={`min-h-[36px] px-3.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                subTab === 'record'
                  ? 'bg-[#FBF9F5] text-[#2B241D] border border-[#DDD4C1] shadow-2xs'
                  : 'text-[#6E6256] hover:text-[#2B241D]'
              }`}
            >
              <Mic className="w-3.5 h-3.5 text-[#3E7B5E]" />
              <span>Sequential Record Queue</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={subTab === 'trace'}
              onClick={() => setSubTab('trace')}
              className={`min-h-[36px] px-3.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                subTab === 'trace'
                  ? 'bg-[#FBF9F5] text-[#2B241D] border border-[#DDD4C1] shadow-2xs'
                  : 'text-[#6E6256] hover:text-[#2B241D]'
              }`}
            >
              <Sliders className="w-3.5 h-3.5 text-[#2F5D8C]" />
              <span>Batch Trace Rules &amp; Geometry</span>
            </button>
          </div>

          <div className="flex items-center gap-4 text-xs tabular-nums text-[#6E6256]">
            <span>
              Active Subset:{' '}
              <strong className="font-mono text-[#2B241D]">{filteredItems.length}</strong> items
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Custom Audio:{' '}
              <strong className="font-mono text-[#3E7B5E]">
                {subsetRecordedCount}/{filteredItems.length}
              </strong>
            </span>
          </div>
        </div>

        {/* Subset Filter Presets + Search */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#EFE9DC]">
          <div className="flex flex-wrap items-center gap-1.5">
            {SUBSET_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => setSubsetPreset(preset.id)}
                className={`min-h-[30px] px-2.5 rounded-lg text-[11px] font-semibold border cursor-pointer whitespace-nowrap ${
                  subsetPreset === preset.id
                    ? 'bg-[#2B241D] text-[#FBF9F5] border-[#2B241D]'
                    : 'bg-[#F7F4EE] text-[#6E6256] border-[#DDD4C1] hover:text-[#2B241D]'
                }`}
              >
                {preset.label}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="w-3.5 h-3.5 text-[#6E6256] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter subset by ID or word..."
              className="w-full min-h-[34px] pl-8 pr-3 rounded-lg bg-white border border-[#DDD4C1] text-xs text-[#2B241D]"
            />
          </div>
        </div>
      </div>

      {/* TAB 0: GEMINI LIVE VOICE CAPTURE & AI BATCH TTS */}
      {subTab === 'gemini' && (
        <GeminiAudioBatchPanel
          activeProfile={activeProfile}
          isReadOnly={isReadOnly}
          filteredItems={filteredItems}
          audioAssetMap={audioAssetMap}
          onSaveAudioAsset={onSaveAudioAsset}
          onDeleteAudioAsset={onDeleteAudioAsset}
          onUpdateItem={onUpdateItem}
          onBatchUpdatePrompts={onBatchUpdatePrompts}
        />
      )}

      {/* TAB 1: MULTI-FILE / FOLDER AUDIO DROP */}
      {subTab === 'drop' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          <div className="lg:col-span-8 bg-[#FBF9F5] border border-[#DDD4C1] rounded-2xl p-5 space-y-4">
            {/* Drop Zone */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDraggingOver(true);
              }}
              onDragLeave={() => setIsDraggingOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDraggingOver(false);
                ingestAudioFiles(e.dataTransfer.files);
              }}
              className={`rounded-2xl border-2 border-dashed p-6 text-center space-y-3 transition-colors ${
                isDraggingOver
                  ? 'border-[#C86D3B] bg-[#C86D3B]/10'
                  : 'border-[#C9BDAA] bg-[#EFE9DC]/45'
              }`}
            >
              <FileAudio className="w-8 h-8 text-[#C86D3B] mx-auto" />
              <div className="space-y-1">
                <p className="font-display text-sm font-bold text-[#2B241D]">
                  Drop audio files or a folder here
                </p>
                <p className="text-xs text-[#6E6256]">
                  Filenames like <code className="font-mono">en-alpha-A.mp3</code>,{' '}
                  <code className="font-mono">ur-word-anaar.wav</code>, or{' '}
                  <code className="font-mono">apple.m4a</code> match item IDs automatically.
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                <label className="min-h-[36px] px-3.5 rounded-xl bg-[#2B241D] text-[#FBF9F5] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer">
                  <Upload className="w-3.5 h-3.5" />
                  <span>Select Audio Files</span>
                  <input
                    type="file"
                    multiple
                    accept="audio/*,.mp3,.wav,.m4a,.ogg,.webm"
                    className="hidden"
                    onChange={(e) => ingestAudioFiles(e.target.files)}
                  />
                </label>

                <label className="min-h-[36px] px-3.5 rounded-xl bg-[#FBF9F5] border border-[#DDD4C1] text-xs font-semibold text-[#2B241D] inline-flex items-center gap-1.5 cursor-pointer">
                  <FolderOpen className="w-3.5 h-3.5 text-[#C86D3B]" />
                  <span>Select Folder</span>
                  <input
                    type="file"
                    multiple
                    webkitdirectory=""
                    accept="audio/*"
                    className="hidden"
                    onChange={(e) => ingestAudioFiles(e.target.files)}
                  />
                </label>
              </div>
            </div>

            {dropNotice && (
              <div className="rounded-xl bg-[#3E7B5E]/10 border border-[#3E7B5E]/35 px-3.5 py-2.5 flex items-center gap-2 text-xs font-semibold text-[#3E7B5E]">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{dropNotice}</span>
              </div>
            )}

            {/* Match Review Table */}
            {droppedRows.length > 0 && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-[#2B241D] tabular-nums">
                    Queued Files: {droppedRows.length} ·{' '}
                    <span className="text-[#3E7B5E]">{matchedDropCount} matched</span> ·{' '}
                    <span className={unmatchedDropCount > 0 ? 'text-[#B83B2E]' : 'text-[#6E6256]'}>
                      {unmatchedDropCount} unmatched
                    </span>
                  </p>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setDroppedRows([])}
                      className="min-h-[34px] px-3 rounded-lg border border-[#DDD4C1] text-xs font-semibold text-[#6E6256] cursor-pointer"
                    >
                      Clear Queue
                    </button>
                    <button
                      type="button"
                      disabled={isReadOnly || matchedDropCount === 0 || savingDropBatch}
                      onClick={handleSaveMatchedDrops}
                      className="min-h-[34px] px-3.5 rounded-lg bg-[#3E7B5E] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
                    >
                      <Save className="w-3.5 h-3.5" />
                      <span>
                        {savingDropBatch
                          ? 'Saving...'
                          : `Save ${matchedDropCount} Matched Clips to Profile`}
                      </span>
                    </button>
                  </div>
                </div>

                <div className="border border-[#DDD4C1] rounded-xl overflow-hidden max-h-[360px] overflow-y-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="sticky top-0 bg-[#EFE9DC] border-b border-[#DDD4C1] text-[11px] font-bold text-[#6E6256]">
                      <tr>
                        <th className="px-3 py-2">Filename</th>
                        <th className="px-3 py-2">Match</th>
                        <th className="px-3 py-2">Target Curriculum Item</th>
                        <th className="px-3 py-2 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#DDD4C1]/70">
                      {droppedRows.map((row) => (
                        <tr
                          key={row.tempId}
                          className={!row.matchedItemId ? 'bg-[#B83B2E]/[0.05]' : 'bg-white'}
                        >
                          <td className="px-3 py-2 font-mono text-[11px] text-[#2B241D]">
                            {row.file.name}
                          </td>
                          <td className="px-3 py-2 whitespace-nowrap">
                            {row.matchedItemId ? (
                              <span className="inline-flex items-center gap-1 text-[#3E7B5E] font-semibold">
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>{row.confidence}</span>
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-[#B83B2E] font-semibold">
                                <AlertTriangle className="w-3.5 h-3.5" />
                                <span>Unmatched</span>
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2">
                            <select
                              value={row.matchedItemId ?? ''}
                              onChange={(e) => {
                                const val = e.target.value || null;
                                setDroppedRows((prev) =>
                                  prev.map((r) =>
                                    r.tempId === row.tempId
                                      ? {
                                          ...r,
                                          matchedItemId: val,
                                          confidence: val ? 'manual' : 'unmatched',
                                        }
                                      : r
                                  )
                                );
                              }}
                              className="w-full min-h-[32px] px-2 rounded-lg bg-[#F7F4EE] border border-[#DDD4C1] text-xs text-[#2B241D]"
                            >
                              <option value="">— Select target item —</option>
                              {items.map((it) => (
                                <option key={it.id} value={it.id}>
                                  {it.id} · {it.symbol} ({it.label})
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="px-3 py-2 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => void audioService.playBlob(row.file)}
                                title="Preview audio file"
                                className="w-7 h-7 rounded border border-[#DDD4C1] inline-flex items-center justify-center text-[#2F5D8C] hover:bg-[#EFE9DC] cursor-pointer"
                              >
                                <Play className="w-3 h-3 fill-current" />
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setDroppedRows((prev) =>
                                    prev.filter((r) => r.tempId !== row.tempId)
                                  )
                                }
                                title="Remove from queue"
                                className="w-7 h-7 rounded border border-[#DDD4C1] inline-flex items-center justify-center text-[#6E6256] hover:text-[#B83B2E] cursor-pointer"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>

          {/* Right Column: Subset Missing Audio Slots */}
          <div className="lg:col-span-4 bg-[#FBF9F5] border border-[#DDD4C1] rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-sm font-bold text-[#2B241D]">
                Subset Audio Status
              </h3>
              <span className="text-[11px] font-mono text-[#6E6256] tabular-nums">
                {filteredItems.length - subsetRecordedCount} missing
              </span>
            </div>

            <div className="max-h-[420px] overflow-y-auto divide-y divide-[#DDD4C1]/65 border border-[#DDD4C1] rounded-xl">
              {filteredItems.map((item, idx) => {
                const asset = audioAssetMap.get(item.id);
                const isUrdu = item.language === 'ur';
                return (
                  <div
                    key={item.id}
                    className="px-3 py-2 flex items-center justify-between gap-2 text-xs bg-white"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        dir={isUrdu ? 'rtl' : 'ltr'}
                        className={`shrink-0 ${
                          isUrdu
                            ? 'font-urdu-tight text-base leading-[1.9]'
                            : 'font-display font-bold'
                        }`}
                      >
                        {item.symbol}
                      </span>
                      <span className="font-mono text-[11px] text-[#6E6256] truncate">
                        {item.id}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {asset ? (
                        <>
                          <button
                            type="button"
                            onClick={() => void audioService.playLearningItem(item)}
                            className="text-[11px] font-semibold text-[#3E7B5E] inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Volume2 className="w-3.5 h-3.5" />
                            <span>{asset.source === 'recording' ? 'Mic' : 'Clip'}</span>
                          </button>
                          {!isReadOnly && (
                            <button
                              type="button"
                              onClick={() => onDeleteAudioAsset(item.id)}
                              title="Remove custom clip"
                              className="text-[#6E6256] hover:text-[#B83B2E] cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          )}
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setQueueIndex(idx);
                            setSubTab('record');
                          }}
                          className="text-[11px] font-semibold text-[#C86D3B] hover:underline cursor-pointer"
                        >
                          Record
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: SEQUENTIAL RECORD & REVIEW QUEUE */}
      {subTab === 'record' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Left Queue Rail */}
          <div className="lg:col-span-4 bg-[#FBF9F5] border border-[#DDD4C1] rounded-2xl overflow-hidden">
            <div className="px-4 py-3 border-b border-[#DDD4C1] bg-[#EFE9DC]/60 flex items-center justify-between">
              <span className="font-display text-xs font-bold text-[#2B241D]">
                Queue ({filteredItems.length})
              </span>
              <button
                type="button"
                onClick={jumpToNextMissingAudio}
                className="text-[11px] font-semibold text-[#C86D3B] hover:underline cursor-pointer"
              >
                Next Missing
              </button>
            </div>
            <div className="max-h-[480px] overflow-y-auto divide-y divide-[#DDD4C1]/65">
              {filteredItems.map((item, idx) => {
                const active = idx === queueIndex;
                const hasClip = audioAssetMap.has(item.id);
                const isUrdu = item.language === 'ur';
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setQueueIndex(idx);
                      setPendingRecording(null);
                    }}
                    className={`w-full text-left px-3.5 py-2.5 flex items-center justify-between gap-2 cursor-pointer ${
                      active ? 'bg-[#EFE9DC] font-semibold' : 'hover:bg-[#F7F4EE]'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="font-mono text-[11px] text-[#6E6256] w-6 tabular-nums">
                        {idx + 1}.
                      </span>
                      <span
                        dir={isUrdu ? 'rtl' : 'ltr'}
                        className={
                          isUrdu
                            ? 'font-urdu-tight text-lg leading-[1.9] text-[#2B241D]'
                            : 'font-display text-sm font-bold text-[#2B241D]'
                        }
                      >
                        {item.symbol}
                      </span>
                      <span className="text-xs text-[#6E6256] truncate">
                        {isUrdu && item.bilingualGloss ? item.bilingualGloss : item.label}
                      </span>
                    </div>
                    <span
                      className={`text-[11px] font-semibold shrink-0 ${
                        hasClip ? 'text-[#3E7B5E]' : 'text-[#B83B2E]'
                      }`}
                    >
                      {hasClip ? 'Recorded' : 'Missing'}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right Recording Deck */}
          <div className="lg:col-span-8 bg-[#FBF9F5] border border-[#DDD4C1] rounded-2xl p-6 space-y-6">
            {!currentQueueItem ? (
              <div className="p-8 text-center text-sm text-[#6E6256]">
                No items in the selected subset filter.
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#EFE9DC]">
                  <span className="font-mono text-xs text-[#6E6256] tabular-nums">
                    Item {queueIndex + 1} of {filteredItems.length} · {currentQueueItem.id}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setQueueIndex(
                          (idx) => (idx - 1 + filteredItems.length) % filteredItems.length
                        );
                        setPendingRecording(null);
                      }}
                      className="min-h-[34px] px-3 rounded-lg border border-[#DDD4C1] text-xs font-semibold text-[#2B241D] inline-flex items-center gap-1 cursor-pointer"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                      <span>Prev</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setQueueIndex((idx) => (idx + 1) % filteredItems.length);
                        setPendingRecording(null);
                      }}
                      className="min-h-[34px] px-3 rounded-lg border border-[#DDD4C1] text-xs font-semibold text-[#2B241D] inline-flex items-center gap-1 cursor-pointer"
                    >
                      <span>Next</span>
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Large Prompt Card */}
                <div className="rounded-2xl paper-sheet p-6 text-center space-y-3">
                  <div
                    dir={currentQueueItem.language === 'ur' ? 'rtl' : 'ltr'}
                    className={
                      currentQueueItem.language === 'ur'
                        ? 'font-urdu text-6xl text-[#2B241D] py-2'
                        : 'font-display text-6xl font-bold text-[#2B241D]'
                    }
                  >
                    {currentQueueItem.symbol}
                  </div>
                  <div className="space-y-1">
                    <p className="font-display text-lg font-bold text-[#2B241D]">
                      {currentQueueItem.label}
                      {currentQueueItem.bilingualGloss
                        ? ` · ${currentQueueItem.bilingualGloss}`
                        : ''}
                    </p>
                    <p className="text-xs text-[#6E6256]">
                      Prompt: <strong>{currentQueueItem.phonicsPrompt}</strong>
                      {currentQueueItem.transliteration
                        ? ` (${currentQueueItem.transliteration})`
                        : ''}
                    </p>
                  </div>
                </div>

                {recordError && (
                  <div className="rounded-xl bg-[#B83B2E]/10 border border-[#B83B2E]/35 px-3.5 py-2.5 text-xs font-semibold text-[#B83B2E]">
                    {recordError}
                  </div>
                )}

                {/* Microphone Controls & Level Bar */}
                <div className="bg-[#EFE9DC]/65 border border-[#DDD4C1] rounded-2xl p-4 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2.5">
                      {!isRecording ? (
                        <button
                          type="button"
                          disabled={isReadOnly}
                          onClick={startRecording}
                          className="min-h-[44px] px-4 rounded-xl bg-[#B83B2E] hover:bg-[#9E3126] text-white text-xs font-bold inline-flex items-center gap-2 cursor-pointer disabled:opacity-45"
                        >
                          <Mic className="w-4 h-4" />
                          <span>
                            {pendingRecording || currentSavedAudio
                              ? 'Re-record (R)'
                              : 'Start Recording (R)'}
                          </span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={stopRecording}
                          className="min-h-[44px] px-4 rounded-xl bg-[#2B241D] text-white text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
                        >
                          <Square className="w-3.5 h-3.5 fill-current" />
                          <span>Stop ({(recordingMs / 1000).toFixed(1)}s)</span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => {
                          if (
                            pendingRecording &&
                            pendingRecording.itemId === currentQueueItem.id
                          ) {
                            void audioService.playBlob(pendingRecording.blob);
                          } else {
                            void audioService.playLearningItem(currentQueueItem);
                          }
                        }}
                        className="min-h-[44px] px-3.5 rounded-xl bg-[#FBF9F5] border border-[#DDD4C1] text-xs font-semibold text-[#2B241D] inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Volume2 className="w-4 h-4 text-[#2F5D8C]" />
                        <span>
                          {pendingRecording ? 'Preview New Take (Space)' : 'Play Current (Space)'}
                        </span>
                      </button>

                      {currentSavedAudio && !isReadOnly && (
                        <button
                          type="button"
                          onClick={() => onDeleteAudioAsset(currentQueueItem.id)}
                          className="min-h-[44px] px-3 rounded-xl border border-[#DDD4C1] bg-white text-xs font-semibold text-[#6E6256] hover:text-[#B83B2E] inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Remove Clip</span>
                        </button>
                      )}
                    </div>

                    <button
                      type="button"
                      disabled={isReadOnly || isRecording}
                      onClick={handleKeepAndNext}
                      className="min-h-[44px] px-4 rounded-xl bg-[#3E7B5E] hover:bg-[#32644C] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      <span>
                        {pendingRecording ? 'Save Take & Next (Enter)' : 'Keep & Next (Enter)'}
                      </span>
                    </button>
                  </div>

                  {/* Level Bar & Current Status */}
                  <div className="space-y-1.5">
                    <div className="h-2 rounded-full bg-[#DDD4C1] overflow-hidden">
                      <div
                        className="h-full bg-[#C86D3B] transition-all duration-75"
                        style={{ width: `${Math.round(micLevel * 100)}%` }}
                      />
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-[#6E6256]">
                      <span>
                        {pendingRecording
                          ? `Unsaved new take ready (${pendingRecording.fileName})`
                          : currentSavedAudio
                          ? `Saved in profile: ${currentSavedAudio.fileName} (${(
                              currentSavedAudio.durationMs / 1000
                            ).toFixed(1)}s)`
                          : 'No custom clip yet — currently falls back to Web Speech TTS'}
                      </span>
                      <span className="font-mono">Shortcuts: R record · Space play · Enter next</span>
                    </div>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: BATCH TRACE RULES & BASE GEOMETRY */}
      {subTab === 'trace' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Left: Selectable Items in Subset */}
          <div className="lg:col-span-7 bg-[#FBF9F5] border border-[#DDD4C1] rounded-2xl overflow-hidden">
            <div className="px-4 py-3 border-b border-[#DDD4C1] bg-[#EFE9DC]/60 flex flex-wrap items-center justify-between gap-2">
              <span className="font-display text-xs font-bold text-[#2B241D] tabular-nums">
                Selected: {selectedIds.size} of {filteredItems.length}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedIds(new Set(filteredItems.map((i) => i.id)))}
                  className="text-xs font-semibold text-[#2F5D8C] hover:underline cursor-pointer"
                >
                  Select All
                </button>
                <span aria-hidden="true" className="text-[#DDD4C1]">
                  |
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedIds(new Set())}
                  className="text-xs font-semibold text-[#6E6256] hover:underline cursor-pointer"
                >
                  Clear
                </button>
              </div>
            </div>

            <div className="max-h-[460px] overflow-y-auto divide-y divide-[#DDD4C1]/65">
              {filteredItems.map((item) => {
                const trace = traceByItemMap.get(item.id);
                const checked = selectedIds.has(item.id);
                const isUrdu = item.language === 'ur';
                return (
                  <div
                    key={item.id}
                    className="px-3.5 py-2 flex items-center justify-between gap-3 text-xs hover:bg-[#F7F4EE]"
                  >
                    <label className="flex items-center gap-3 min-w-0 cursor-pointer flex-1">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) => {
                          const next = new Set(selectedIds);
                          if (e.target.checked) next.add(item.id);
                          else next.delete(item.id);
                          setSelectedIds(next);
                        }}
                        className="accent-[#2F5D8C]"
                      />
                      <span
                        dir={isUrdu ? 'rtl' : 'ltr'}
                        className={
                          isUrdu
                            ? 'font-urdu-tight text-lg leading-[1.9] text-[#2B241D]'
                            : 'font-display text-sm font-bold text-[#2B241D]'
                        }
                      >
                        {item.symbol}
                      </span>
                      <span className="font-mono text-[11px] text-[#6E6256] truncate">
                        {item.id}
                      </span>
                    </label>

                    <div className="flex items-center gap-3 shrink-0 font-mono text-[11px] tabular-nums">
                      <span className="text-[#6E6256]">
                        {trace?.strokes.length ?? 0} strokes
                      </span>
                      <span className="text-[#2F5D8C]">
                        tol {(trace?.hitTolerance ?? activeProfile.defaultHitTolerance).toFixed(2)}
                        {trace?.hitTolerance !== undefined ? '*' : ''}
                      </span>
                      <button
                        type="button"
                        onClick={() => onJumpToSingleItem(item.id)}
                        className="font-sans font-semibold text-[#C86D3B] hover:underline cursor-pointer"
                      >
                        Edit
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Right: Batch Stroke Width, Hit Tolerance & Geometry Actions */}
          <div className="lg:col-span-5 bg-[#FBF9F5] border border-[#DDD4C1] rounded-2xl p-5 space-y-5">
            <div>
              <h3 className="font-display text-sm font-bold text-[#2B241D]">
                Stroke Width &amp; Hit-Tolerance Rules
              </h3>
              <p className="text-xs text-[#6E6256] mt-0.5">
                Configure consistent tracing feel across the profile or push explicit per-item
                overrides onto selected entries.
              </p>
            </div>

            {traceNotice && (
              <div className="rounded-xl bg-[#3E7B5E]/10 border border-[#3E7B5E]/35 px-3 py-2 text-xs font-semibold text-[#3E7B5E]">
                {traceNotice}
              </div>
            )}

            <div className="space-y-4 bg-[#EFE9DC]/55 border border-[#DDD4C1] rounded-xl p-4">
              <label className="block space-y-1.5 text-xs font-semibold text-[#6E6256] tabular-nums">
                <span className="flex justify-between">
                  <span>Stroke Width Ratio</span>
                  <span className="font-mono text-[#2B241D]">
                    {batchStrokeWidth.toFixed(3)}
                  </span>
                </span>
                <input
                  type="range"
                  min={0.032}
                  max={0.088}
                  step={0.004}
                  value={batchStrokeWidth}
                  onChange={(e) => setBatchStrokeWidth(Number(e.target.value))}
                  className="w-full accent-[#C86D3B]"
                />
                <div className="flex gap-1.5 pt-1">
                  {[
                    { label: 'Thin', val: 0.038 },
                    { label: 'Standard', val: 0.052 },
                    { label: 'Toddler Bold', val: 0.07 },
                  ].map((p) => (
                    <button
                      key={p.label}
                      type="button"
                      onClick={() => setBatchStrokeWidth(p.val)}
                      className="px-2 py-1 rounded bg-white border border-[#DDD4C1] text-[11px] font-semibold text-[#2B241D] cursor-pointer"
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </label>

              <label className="block space-y-1.5 text-xs font-semibold text-[#6E6256] tabular-nums pt-2 border-t border-[#DDD4C1]">
                <span className="flex justify-between">
                  <span>Hit-Tolerance Radius</span>
                  <span className="font-mono text-[#2B241D]">
                    {batchHitTolerance.toFixed(3)}
                  </span>
                </span>
                <input
                  type="range"
                  min={0.095}
                  max={0.25}
                  step={0.005}
                  value={batchHitTolerance}
                  onChange={(e) => setBatchHitTolerance(Number(e.target.value))}
                  className="w-full accent-[#2F5D8C]"
                />
                <div className="flex gap-1.5 pt-1">
                  {[
                    { label: 'Strict', val: 0.115 },
                    { label: 'Standard', val: 0.155 },
                    { label: 'Toddler Wide', val: 0.21 },
                  ].map((p) => (
                    <button
                      key={p.label}
                      type="button"
                      onClick={() => setBatchHitTolerance(p.val)}
                      className="px-2 py-1 rounded bg-white border border-[#DDD4C1] text-[11px] font-semibold text-[#2B241D] cursor-pointer"
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </label>
            </div>

            <div className="space-y-2">
              <button
                type="button"
                disabled={isReadOnly}
                onClick={async () => {
                  await onBatchApplyTraceRules([], {
                    strokeWidth: batchStrokeWidth,
                    hitTolerance: batchHitTolerance,
                    applyAsProfileDefault: true,
                  });
                  setTraceNotice(
                    `Updated profile defaults for "${activeProfile.name}" (width ${batchStrokeWidth.toFixed(
                      3
                    )}, tolerance ${batchHitTolerance.toFixed(3)}).`
                  );
                }}
                className="w-full min-h-[40px] px-4 rounded-xl bg-[#2F5D8C] hover:bg-[#254B73] text-white text-xs font-semibold cursor-pointer disabled:opacity-45"
              >
                Save as Profile Default ({activeProfile.name})
              </button>

              <button
                type="button"
                disabled={isReadOnly || selectedIds.size === 0}
                onClick={async () => {
                  const ids = Array.from(selectedIds);
                  await onBatchApplyTraceRules(ids, {
                    strokeWidth: batchStrokeWidth,
                    hitTolerance: batchHitTolerance,
                    applyAsProfileDefault: false,
                  });
                  setTraceNotice(
                    `Applied width/tolerance override to ${ids.length} selected items.`
                  );
                }}
                className="w-full min-h-[40px] px-4 rounded-xl bg-[#C86D3B] hover:bg-[#B25C2E] text-white text-xs font-semibold cursor-pointer disabled:opacity-45"
              >
                Apply Override to Selected ({selectedIds.size} items)
              </button>

              <button
                type="button"
                disabled={isReadOnly || selectedIds.size === 0}
                onClick={async () => {
                  const ids = Array.from(selectedIds);
                  await onBatchApplyTraceRules(ids, {
                    clearPerItemOverrides: true,
                    applyAsProfileDefault: false,
                  });
                  setTraceNotice(
                    `Cleared per-item width/tolerance overrides on ${ids.length} items (now using profile defaults).`
                  );
                }}
                className="w-full min-h-[36px] px-4 rounded-xl border border-[#DDD4C1] bg-white text-xs font-semibold text-[#6E6256] hover:text-[#2B241D] cursor-pointer disabled:opacity-45"
              >
                Inherit Profile Default on Selected
              </button>
            </div>

            {/* Copy Base Geometry Actions */}
            <div className="pt-4 border-t border-[#EFE9DC] space-y-2">
              <h4 className="font-display text-xs font-bold text-[#6E6256]">
                Batch Stroke Geometry Actions
              </h4>

              <button
                type="button"
                disabled={isReadOnly || selectedIds.size === 0}
                onClick={async () => {
                  const ids = Array.from(selectedIds);
                  await onBatchCopyBaseGeometry(ids, 'copy_letter_strokes_to_words');
                  setTraceNotice(
                    `Copied linked letter base strokes into ${ids.length} selected entries.`
                  );
                }}
                className="w-full min-h-[38px] px-3.5 rounded-xl bg-[#EFE9DC] border border-[#DDD4C1] text-xs font-semibold text-[#2B241D] hover:bg-[#E6DEC8] inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-45"
              >
                <Copy className="w-3.5 h-3.5 text-[#2F5D8C]" />
                <span>Copy Linked Letter Strokes into Selected Words</span>
              </button>

              <button
                type="button"
                disabled={isReadOnly || selectedIds.size === 0}
                onClick={async () => {
                  const ids = Array.from(selectedIds);
                  await onBatchCopyBaseGeometry(ids, 'restore_base_strokes');
                  setTraceNotice(
                    `Restored Base Seed strokes on ${ids.length} selected items (audio preserved).`
                  );
                }}
                className="w-full min-h-[38px] px-3.5 rounded-xl border border-[#DDD4C1] bg-white text-xs font-semibold text-[#6E6256] hover:text-[#B83B2E] inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-45"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Restore Base Seed Strokes on Selected</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
