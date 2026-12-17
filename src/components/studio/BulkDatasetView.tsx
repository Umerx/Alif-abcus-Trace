import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpDown,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  FileAudio,
  FileCode2,
  Layers,
  Mic,
  PenLine,
  Search,
  Table2,
  Upload,
  Volume2,
} from 'lucide-react';
import {
  AudioAssetRecord,
  CurriculumProfile,
  ExportBundle,
  LearningItem,
  TracePath,
} from '../../types/curriculum';
import { getItemDiagnostics } from '../../services/studioDiagnostics';
import type { ItemLayerType } from '../../services/curriculumRepository';
import {
  getFlutterDriftReferenceFiles,
  triggerTextDownload,
} from '../../services/driftExportService';
import { toLegacyCanvasAspect } from '../../services/traceGeometry';
import { SEED_VERSION } from '../../data/seedCurriculum';

export type BulkSubTab = 'table' | 'json';

type SortKey =
  | 'id'
  | 'language'
  | 'moduleType'
  | 'symbol'
  | 'strokes'
  | 'callouts'
  | 'audio'
  | 'layer';

type ValidationFilter =
  | 'all'
  | 'missingStrokes'
  | 'missingCallouts'
  | 'modified'
  | 'missingAudio'
  | 'en'
  | 'ur'
  | 'counting';

interface Props {
  activeProfile: CurriculumProfile;
  items: LearningItem[];
  traces: TracePath[];
  traceByItemMap: Map<string, TracePath>;
  itemLayerMap: Map<string, ItemLayerType>;
  audioAssetMap: Map<string, AudioAssetRecord>;
  activeSubTab: BulkSubTab;
  onChangeSubTab: (tab: BulkSubTab) => void;
  onSelectItemForEdit: (itemId: string) => void;
  onOpenImportModalWithText: (initialText?: string) => void;
  onBuildExportBundle: (includeInlineAudio: boolean) => Promise<ExportBundle>;
  onDownloadAllAudioClips: () => void;
}

export const BulkDatasetView: React.FC<Props> = ({
  activeProfile,
  items,
  traces,
  traceByItemMap,
  itemLayerMap,
  audioAssetMap,
  activeSubTab,
  onChangeSubTab,
  onSelectItemForEdit,
  onOpenImportModalWithText,
  onBuildExportBundle,
  onDownloadAllAudioClips,
}) => {
  const [search, setSearch] = useState('');
  const [validationFilter, setValidationFilter] = useState<ValidationFilter>('all');
  const [sortKey, setSortKey] = useState<SortKey>('id');
  const [sortAsc, setSortAsc] = useState(true);

  const [selectedJsonFile, setSelectedJsonFile] = useState<string>('curriculum_bundle.json');
  const [includeInlineAudio, setIncludeInlineAudio] = useState(false);
  const [builtBundle, setBuiltBundle] = useState<ExportBundle | null>(null);
  const [buildingBundle, setBuildingBundle] = useState(false);
  const [isEditingFullJson, setIsEditingFullJson] = useState(false);
  const [fullJsonDraft, setFullJsonDraft] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const enrichedRows = useMemo(() => {
    return items.map((item) => {
      const trace = traceByItemMap.get(item.id);
      const layer = itemLayerMap.get(item.id);
      const audioAsset = audioAssetMap.get(item.id);
      const diag = getItemDiagnostics(item, trace, layer, audioAsset);
      return { item, trace, audioAsset, diag };
    });
  }, [items, traceByItemMap, itemLayerMap, audioAssetMap]);

  const stats = useMemo(() => {
    let missingStrokes = 0;
    let missingCallouts = 0;
    let modified = 0;
    let customAudio = 0;
    let missingAudio = 0;
    for (const row of enrichedRows) {
      if (row.diag.missingStrokes) missingStrokes++;
      if (row.diag.hasMissingCallouts) missingCallouts++;
      if (row.diag.layer !== 'base') modified++;
      if (row.audioAsset) customAudio++;
      else missingAudio++;
    }
    return {
      total: enrichedRows.length,
      missingStrokes,
      missingCallouts,
      modified,
      customAudio,
      missingAudio,
    };
  }, [enrichedRows]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = enrichedRows.filter(({ item, audioAsset, diag }) => {
      if (validationFilter === 'missingStrokes' && !diag.missingStrokes) return false;
      if (validationFilter === 'missingCallouts' && !diag.hasMissingCallouts) return false;
      if (validationFilter === 'modified' && diag.layer === 'base') return false;
      if (validationFilter === 'missingAudio' && Boolean(audioAsset)) return false;
      if (validationFilter === 'en' && item.language !== 'en') return false;
      if (validationFilter === 'ur' && item.language !== 'ur') return false;
      if (validationFilter === 'counting' && item.moduleType !== 'counting') return false;

      if (q) {
        const hay = `${item.id} ${item.symbol} ${item.label} ${item.bilingualGloss ?? ''} ${
          item.transliteration ?? ''
        }`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const layerOrder: Record<ItemLayerType, number> = { base: 0, override: 1, custom: 2 };

    return [...list].sort((a, b) => {
      let cmp = 0;
      switch (sortKey) {
        case 'id':
          cmp = a.item.id.localeCompare(b.item.id);
          break;
        case 'language':
          cmp = a.item.language.localeCompare(b.item.language);
          break;
        case 'moduleType':
          cmp = a.item.moduleType.localeCompare(b.item.moduleType);
          break;
        case 'symbol':
          cmp = a.item.symbol.localeCompare(b.item.symbol);
          break;
        case 'strokes':
          cmp = a.diag.strokeCount - b.diag.strokeCount;
          break;
        case 'callouts':
          cmp = a.diag.missingCalloutsCount - b.diag.missingCalloutsCount;
          break;
        case 'audio':
          cmp = Number(Boolean(a.audioAsset)) - Number(Boolean(b.audioAsset));
          break;
        case 'layer':
          cmp = layerOrder[a.diag.layer] - layerOrder[b.diag.layer];
          break;
      }
      return sortAsc ? cmp : -cmp;
    });
  }, [enrichedRows, validationFilter, search, sortKey, sortAsc]);

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortAsc((v) => !v);
    } else {
      setSortKey(key);
      setSortAsc(true);
    }
  };

  // Synchronous baseline preview while async bundle builds (especially for inline base64 audio)
  const syncFallbackBundle: ExportBundle = useMemo(
    () => ({
      schemaVersion: '2.0.0',
      exportedAt: new Date().toISOString(),
      appName: 'Alif & Abacus',
      driftCompatible: true,
      profile: {
        id: activeProfile.id,
        name: activeProfile.name,
        version: activeProfile.version,
        description: activeProfile.description,
        baseSeedVersion: SEED_VERSION,
        defaultStrokeWidth: activeProfile.defaultStrokeWidth,
        defaultHitTolerance: activeProfile.defaultHitTolerance,
      },
      audioManifest: items
        .map((item) => {
          const customAsset = audioAssetMap.get(item.id);
          if (customAsset) {
            return {
              learningItemId: item.id,
              fileName: customAsset.fileName,
              assetPath: customAsset.assetPath,
              mimeType: customAsset.mimeType,
              durationMs: customAsset.durationMs,
              source: customAsset.source,
            };
          }
          if (item.audioAssetPath) {
            return {
              learningItemId: item.id,
              fileName: item.audioAssetPath.split('/').pop() ?? `${item.id}.mp3`,
              assetPath: item.audioAssetPath,
              mimeType: 'audio/mpeg',
              durationMs: 0,
              source: 'seed_path' as const,
            };
          }
          return null;
        })
        .filter((x): x is NonNullable<typeof x> => x !== null),
      learningItems: items,
      tracePaths: traces,
    }),
    [activeProfile, items, traces, audioAssetMap]
  );

  useEffect(() => {
    if (activeSubTab !== 'json') return;
    let cancelled = false;
    setBuildingBundle(true);
    onBuildExportBundle(includeInlineAudio)
      .then((bundle) => {
        if (!cancelled) {
          setBuiltBundle(bundle);
          setBuildingBundle(false);
        }
      })
      .catch(() => {
        if (!cancelled) setBuildingBundle(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeSubTab, includeInlineAudio, onBuildExportBundle, activeProfile, items, traces, audioAssetMap]);

  const liveBundle = builtBundle ?? syncFallbackBundle;
  const liveBundleJson = useMemo(() => JSON.stringify(liveBundle, null, 2), [liveBundle]);
  const driftFiles = useMemo(() => getFlutterDriftReferenceFiles(liveBundle), [liveBundle]);

  const activeFileContent = useMemo(() => {
    if (selectedJsonFile === 'curriculum_bundle.json') return liveBundleJson;
    return driftFiles.find((f) => f.filename === selectedJsonFile)?.content ?? liveBundleJson;
  }, [selectedJsonFile, liveBundleJson, driftFiles]);

  const handleCopy = async (content: string, key: string) => {
    try {
      await navigator.clipboard.writeText(content);
      setCopiedId(key);
      window.setTimeout(() => setCopiedId(null), 1600);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleDownloadBundle = async () => {
    const bundle = await onBuildExportBundle(includeInlineAudio);
    const safeSlug = activeProfile.id.replace(/[^a-z0-9-_]/gi, '-');
    triggerTextDownload(
      `${safeSlug}_curriculum_bundle.json`,
      JSON.stringify(bundle, null, 2),
      'application/json'
    );
  };

  const handleDownloadLegacyAlifBundle = async () => {
    const bundle = await onBuildExportBundle(false);
    const legacyBundle: ExportBundle = {
      ...bundle,
      tracePaths: bundle.tracePaths.map((t) => ({
        ...t,
        canvasAspect: toLegacyCanvasAspect(t.canvasAspect),
      })),
    };
    const safeSlug = activeProfile.id.replace(/[^a-z0-9-_]/gi, '-');
    triggerTextDownload(
      `${safeSlug}_alif_abacus_two_way.json`,
      JSON.stringify(legacyBundle, null, 2),
      'application/json'
    );
  };

  const handleDownloadAudioManifest = async () => {
    const bundle = await onBuildExportBundle(includeInlineAudio);
    const safeSlug = activeProfile.id.replace(/[^a-z0-9-_]/gi, '-');
    triggerTextDownload(
      `${safeSlug}_audio_manifest.json`,
      JSON.stringify(
        {
          profile: bundle.profile,
          audioManifest: bundle.audioManifest ?? [],
        },
        null,
        2
      ),
      'application/json'
    );
  };

  const handleDownloadDriftPack = async () => {
    const bundle = await onBuildExportBundle(includeInlineAudio);
    const files = getFlutterDriftReferenceFiles(bundle);
    for (const file of files) {
      triggerTextDownload(
        file.filename,
        file.content,
        file.language === 'json' ? 'application/json' : 'text/plain'
      );
    }
  };

  return (
    <div className="max-w-[1680px] mx-auto px-4 lg:px-6 py-5 space-y-5">
      {/* Sub-view Switcher & Quantitative Audit Summary */}
      <div className="bg-[#FBF9F5] border border-[#DDD4C1] rounded-2xl p-4 flex flex-wrap items-center justify-between gap-4">
        <div
          role="tablist"
          aria-label="Bulk dataset views"
          className="inline-flex items-center p-1 bg-[#EFE9DC] border border-[#DDD4C1] rounded-xl"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeSubTab === 'table'}
            onClick={() => onChangeSubTab('table')}
            className={`min-h-[36px] px-3.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
              activeSubTab === 'table'
                ? 'bg-[#FBF9F5] text-[#2B241D] border border-[#DDD4C1] shadow-2xs'
                : 'text-[#6E6256] hover:text-[#2B241D]'
            }`}
          >
            <Table2 className="w-3.5 h-3.5 text-[#2F5D8C]" />
            <span>Bulk Table &amp; Validation</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeSubTab === 'json'}
            onClick={() => onChangeSubTab('json')}
            className={`min-h-[36px] px-3.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
              activeSubTab === 'json'
                ? 'bg-[#FBF9F5] text-[#2B241D] border border-[#DDD4C1] shadow-2xs'
                : 'text-[#6E6256] hover:text-[#2B241D]'
            }`}
          >
            <FileCode2 className="w-3.5 h-3.5 text-[#C86D3B]" />
            <span>Full JSON / Drift Editor</span>
          </button>
        </div>

        {/* Unboxed Tabular Audit Metrics */}
        <div className="flex flex-wrap items-center gap-4 text-xs tabular-nums">
          <div>
            <span className="text-[#6E6256]">Profile: </span>
            <strong className="text-[#2B241D]">{activeProfile.name}</strong>
          </div>
          <span aria-hidden="true" className="text-[#DDD4C1]">
            |
          </span>
          <div>
            <span className="text-[#6E6256]">Items: </span>
            <strong className="font-mono text-[#2B241D]">{stats.total}</strong>
          </div>
          <span aria-hidden="true" className="text-[#DDD4C1]">
            |
          </span>
          <div>
            <span className="text-[#6E6256]">Missing Strokes: </span>
            <strong
              className={`font-mono ${
                stats.missingStrokes > 0 ? 'text-[#B83B2E]' : 'text-[#3E7B5E]'
              }`}
            >
              {stats.missingStrokes}
            </strong>
          </div>
          <span aria-hidden="true" className="text-[#DDD4C1]">
            |
          </span>
          <div>
            <span className="text-[#6E6256]">Missing Callouts: </span>
            <strong
              className={`font-mono ${
                stats.missingCallouts > 0 ? 'text-[#C86D3B]' : 'text-[#3E7B5E]'
              }`}
            >
              {stats.missingCallouts}
            </strong>
          </div>
          <span aria-hidden="true" className="text-[#DDD4C1]">
            |
          </span>
          <div>
            <span className="text-[#6E6256]">Overrides: </span>
            <strong className="font-mono text-[#2F5D8C]">{stats.modified}</strong>
          </div>
          <span aria-hidden="true" className="text-[#DDD4C1]">
            |
          </span>
          <div>
            <span className="text-[#6E6256]">Custom Audio: </span>
            <strong className="font-mono text-[#3E7B5E]">{stats.customAudio}</strong>
          </div>
        </div>
      </div>

      {activeSubTab === 'table' ? (
        <div className="bg-[#FBF9F5] border border-[#DDD4C1] rounded-2xl overflow-hidden">
          {/* Table Filter Toolbar */}
          <div className="p-4 border-b border-[#DDD4C1] bg-[#EFE9DC]/45 flex flex-wrap items-center justify-between gap-3">
            <div className="relative w-full sm:w-72">
              <Search className="w-3.5 h-3.5 text-[#6E6256] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter by ID, English, or Urdu..."
                className="w-full min-h-[36px] pl-8 pr-3 rounded-lg bg-white border border-[#DDD4C1] text-xs text-[#2B241D]"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'missingStrokes', label: `Missing Strokes (${stats.missingStrokes})` },
                  { id: 'missingCallouts', label: `Missing Callouts (${stats.missingCallouts})` },
                  { id: 'modified', label: `Overrides / Custom (${stats.modified})` },
                  { id: 'missingAudio', label: `Missing Audio (${stats.missingAudio})` },
                  { id: 'en', label: 'English' },
                  { id: 'ur', label: 'Urdu' },
                  { id: 'counting', label: 'Numbers' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setValidationFilter(opt.id)}
                  className={`min-h-[32px] px-2.5 rounded-lg text-[11px] font-semibold border cursor-pointer whitespace-nowrap ${
                    validationFilter === opt.id
                      ? 'bg-[#2B241D] text-[#FBF9F5] border-[#2B241D]'
                      : 'bg-white text-[#6E6256] border-[#DDD4C1] hover:text-[#2B241D]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Sortable Validation Table */}
          <div className="overflow-x-auto max-h-[calc(100vh-19.5rem)] overflow-y-auto">
            <table className="w-full text-left border-collapse">
              <thead className="sticky top-0 z-10 bg-[#EFE9DC] border-b border-[#DDD4C1] text-[11px] font-bold text-[#6E6256]">
                <tr>
                  {(
                    [
                      { key: 'id', label: 'ID' },
                      { key: 'language', label: 'Language' },
                      { key: 'moduleType', label: 'Type' },
                      { key: 'symbol', label: 'Word / Letter' },
                      { key: 'strokes', label: 'Strokes' },
                      { key: 'callouts', label: 'Callouts' },
                      { key: 'audio', label: 'Audio' },
                      { key: 'layer', label: 'Layer' },
                    ] as Array<{ key: SortKey; label: string }>
                  ).map((col) => (
                    <th key={col.key} className="px-3.5 py-2.5 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => toggleSort(col.key)}
                        className="inline-flex items-center gap-1 hover:text-[#2B241D] cursor-pointer"
                      >
                        <span>{col.label}</span>
                        <ArrowUpDown className="w-3 h-3 opacity-60" />
                      </button>
                    </th>
                  ))}
                  <th className="px-3.5 py-2.5 text-right whitespace-nowrap">Action</th>
                </tr>
              </thead>

              <tbody className="divide-y divide-[#DDD4C1]/65 text-xs">
                {filteredRows.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="px-4 py-10 text-center text-[#6E6256]">
                      No items match the current validation filter.
                    </td>
                  </tr>
                ) : (
                  filteredRows.map(({ item, audioAsset, diag }) => {
                    const isUrdu = item.language === 'ur';
                    const rowAlertBg = diag.missingStrokes
                      ? 'bg-[#B83B2E]/[0.05]'
                      : diag.hasMissingCallouts
                      ? 'bg-[#C86D3B]/[0.05]'
                      : '';

                    return (
                      <tr
                        key={item.id}
                        onClick={() => onSelectItemForEdit(item.id)}
                        className={`hover:bg-[#EFE9DC]/65 transition-colors cursor-pointer ${rowAlertBg}`}
                      >
                        <td className="px-3.5 py-2.5 font-mono text-[11px] text-[#2B241D] whitespace-nowrap">
                          {item.id}
                        </td>
                        <td className="px-3.5 py-2.5 whitespace-nowrap text-[#6E6256]">
                          {item.language === 'ur' ? 'Urdu (RTL)' : 'English (LTR)'}
                        </td>
                        <td className="px-3.5 py-2.5 whitespace-nowrap text-[#6E6256]">
                          {item.moduleType === 'alphabet'
                            ? 'Letter'
                            : item.moduleType === 'word'
                            ? 'Word'
                            : 'Number'}
                        </td>
                        <td className="px-3.5 py-2.5">
                          <div className="flex items-center gap-3">
                            <span
                              dir={isUrdu ? 'rtl' : 'ltr'}
                              className={
                                isUrdu
                                  ? 'font-urdu-tight text-lg text-[#2B241D] leading-[1.9]'
                                  : 'font-display text-sm font-bold text-[#2B241D]'
                              }
                            >
                              {item.symbol}
                            </span>
                            <span className="text-[#6E6256] truncate max-w-[200px]">
                              {isUrdu && item.bilingualGloss
                                ? item.bilingualGloss
                                : item.label}
                            </span>
                          </div>
                        </td>
                        <td className="px-3.5 py-2.5 font-mono tabular-nums whitespace-nowrap">
                          {diag.missingStrokes ? (
                            <span className="inline-flex items-center gap-1 font-semibold text-[#B83B2E]">
                              <AlertTriangle className="w-3.5 h-3.5" />
                              <span>0</span>
                            </span>
                          ) : (
                            <span className="text-[#3E7B5E] font-semibold">
                              {diag.strokeCount}
                            </span>
                          )}
                        </td>
                        <td className="px-3.5 py-2.5 whitespace-nowrap">
                          {diag.missingStrokes ? (
                            <span className="text-[#B83B2E] font-medium">No strokes</span>
                          ) : diag.hasMissingCallouts ? (
                            <span className="inline-flex items-center gap-1 text-[#C86D3B] font-semibold">
                              <AlertTriangle className="w-3.5 h-3.5" />
                              <span>{diag.missingCalloutsCount} missing</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-[#3E7B5E] font-medium">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>Complete</span>
                            </span>
                          )}
                        </td>
                        <td className="px-3.5 py-2.5 whitespace-nowrap">
                          {audioAsset ? (
                            <span className="inline-flex items-center gap-1 text-[#3E7B5E] font-semibold">
                              {audioAsset.source === 'recording' ? (
                                <Mic className="w-3 h-3" />
                              ) : (
                                <Volume2 className="w-3 h-3" />
                              )}
                              <span>{audioAsset.source === 'recording' ? 'Mic' : 'Clip'}</span>
                            </span>
                          ) : diag.hasAudioAssetPath ? (
                            <span className="text-[#6E6256] font-mono text-[11px]">Seed Path</span>
                          ) : (
                            <span className="text-[#6E6256]/70">TTS Only</span>
                          )}
                        </td>
                        <td className="px-3.5 py-2.5 whitespace-nowrap">
                          {diag.layer === 'custom' ? (
                            <span className="inline-flex items-center gap-1 text-[#C86D3B] font-semibold">
                              <PenLine className="w-3 h-3" />
                              <span>Custom</span>
                            </span>
                          ) : diag.layer === 'override' ? (
                            <span className="inline-flex items-center gap-1 text-[#2F5D8C] font-semibold">
                              <Layers className="w-3 h-3" />
                              <span>Override</span>
                            </span>
                          ) : (
                            <span className="text-[#6E6256]">Base</span>
                          )}
                        </td>
                        <td className="px-3.5 py-2.5 text-right whitespace-nowrap">
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#2F5D8C]">
                            <span>Open</span>
                            <ExternalLink className="w-3 h-3" />
                          </span>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        /* FULL JSON / DRIFT EDITOR */
        <div className="bg-[#FBF9F5] border border-[#DDD4C1] rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleDownloadBundle}
                className="min-h-[38px] px-3.5 rounded-xl bg-[#2F5D8C] text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download curriculum_bundle.json</span>
              </button>

              <button
                type="button"
                onClick={handleDownloadLegacyAlifBundle}
                title="Export JSON with square/wide aspects compatible with standalone Umerx/Alif-abcus"
                className="min-h-[38px] px-3.5 rounded-xl bg-[#EFE9DC] border border-[#DDD4C1] text-[#2B241D] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer hover:bg-[#E6DEC8]"
              >
                <Download className="w-3.5 h-3.5 text-[#2F5D8C]" />
                <span>Export Two-Way (Alif-abcus)</span>
              </button>

              <button
                type="button"
                onClick={handleDownloadAudioManifest}
                className="min-h-[38px] px-3.5 rounded-xl bg-[#3E7B5E] text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <FileAudio className="w-3.5 h-3.5" />
                <span>Download audio_manifest.json</span>
              </button>

              <button
                type="button"
                disabled={audioAssetMap.size === 0}
                onClick={onDownloadAllAudioClips}
                className="min-h-[38px] px-3.5 rounded-xl bg-[#EFE9DC] border border-[#DDD4C1] text-xs font-semibold text-[#2B241D] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-45"
              >
                <Volume2 className="w-3.5 h-3.5 text-[#3E7B5E]" />
                <span>Download Custom Clips ({audioAssetMap.size})</span>
              </button>

              <button
                type="button"
                onClick={handleDownloadDriftPack}
                className="min-h-[38px] px-3.5 rounded-xl bg-[#C86D3B] text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <FileCode2 className="w-3.5 h-3.5" />
                <span>Download Drift Export</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  onOpenImportModalWithText(isEditingFullJson ? fullJsonDraft : undefined)
                }
                className="min-h-[38px] px-3.5 rounded-xl bg-[#EFE9DC] border border-[#DDD4C1] text-xs font-semibold text-[#2B241D] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5 text-[#C86D3B]" />
                <span>Upload / Paste Full JSON</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex items-center gap-2 text-xs font-medium text-[#2B241D] cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeInlineAudio}
                  onChange={(e) => setIncludeInlineAudio(e.target.checked)}
                  className="accent-[#3E7B5E]"
                />
                <span>
                  Include inline base64 audio in JSON
                  {buildingBundle ? ' (encoding...)' : ''}
                </span>
              </label>

              {selectedJsonFile === 'curriculum_bundle.json' && (
                <button
                  type="button"
                  onClick={() => {
                    if (!isEditingFullJson) {
                      setFullJsonDraft(liveBundleJson);
                      setIsEditingFullJson(true);
                    } else {
                      setIsEditingFullJson(false);
                    }
                  }}
                  className="min-h-[36px] px-3 rounded-lg border border-[#DDD4C1] bg-white text-xs font-semibold text-[#2B241D] whitespace-nowrap cursor-pointer"
                >
                  {isEditingFullJson ? 'View Read-Only' : 'Edit Full Bundle Text'}
                </button>
              )}

              <button
                type="button"
                onClick={() =>
                  handleCopy(
                    isEditingFullJson ? fullJsonDraft : activeFileContent,
                    selectedJsonFile
                  )
                }
                className="min-h-[36px] px-3 rounded-lg border border-[#DDD4C1] bg-white text-xs font-semibold text-[#2B241D] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                {copiedId === selectedJsonFile ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-[#3E7B5E]" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* File Switcher */}
          <div className="flex flex-wrap items-center gap-2 border-b border-[#EFE9DC] pb-3">
            {[
              { id: 'curriculum_bundle.json', label: 'curriculum_bundle.json' },
              ...driftFiles.map((f) => ({ id: f.filename, label: f.filename })),
            ].map((tab) => {
              const active = selectedJsonFile === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setSelectedJsonFile(tab.id);
                    if (tab.id !== 'curriculum_bundle.json') {
                      setIsEditingFullJson(false);
                    }
                  }}
                  className={`min-h-[36px] px-3 rounded-lg font-mono text-xs font-medium whitespace-nowrap cursor-pointer ${
                    active
                      ? 'bg-[#2B241D] text-[#FBF9F5]'
                      : 'bg-[#EFE9DC] text-[#6E6256] hover:text-[#2B241D]'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {selectedJsonFile === 'curriculum_bundle.json' && isEditingFullJson ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2 text-xs text-[#6E6256]">
                <span>
                  Edit the full JSON below, then click <strong>Preview Diff &amp; Import</strong> to
                  validate and apply changes safely.
                </span>
                <button
                  type="button"
                  onClick={() => onOpenImportModalWithText(fullJsonDraft)}
                  className="min-h-[34px] px-3 rounded-lg bg-[#3E7B5E] text-white text-xs font-semibold cursor-pointer"
                >
                  Preview Diff &amp; Import
                </button>
              </div>
              <textarea
                value={fullJsonDraft}
                onChange={(e) => setFullJsonDraft(e.target.value)}
                spellCheck={false}
                className="w-full h-[520px] p-4 rounded-xl bg-[#2B241D] text-[#EFE9DC] font-mono text-xs leading-relaxed focus:outline-none focus:ring-2 focus:ring-[#C86D3B]"
              />
            </div>
          ) : (
            <pre className="p-4 rounded-xl bg-[#2B241D] text-[#EFE9DC] font-mono text-xs overflow-auto max-h-[540px] leading-relaxed">
              {activeFileContent}
            </pre>
          )}
        </div>
      )}
    </div>
  );
};
