import { SEED_LEARNING_ITEMS, SEED_TRACE_PATHS } from '../data/seedCurriculum';
import {
  AudioAssetRecord,
  ExportBundle,
  LearningItem,
  ProfileExportMetadata,
  TracePath,
  TraceStroke,
} from '../types/curriculum';
import type { ItemLayerType } from './curriculumRepository';

export const SEED_ITEM_MAP = new Map<string, LearningItem>(
  SEED_LEARNING_ITEMS.map((item) => [item.id, item])
);

export const SEED_TRACE_BY_ITEM_MAP = new Map<string, TracePath>(
  SEED_TRACE_PATHS.map((trace) => [trace.learningItemId, trace])
);

function normalizeStrokesForCompare(strokes: TraceStroke[]) {
  return [...strokes]
    .sort((a, b) => a.strokeIndex - b.strokeIndex)
    .map((s, idx) => ({
      strokeIndex: idx,
      directionHint: (s.directionHint ?? '').trim(),
      isDot: Boolean(s.isDot),
      points: s.points.map((p) => ({
        x: Number(p.x.toFixed(4)),
        y: Number(p.y.toFixed(4)),
        corner: Boolean(p.corner),
      })),
    }));
}

function normalizeItemForCompare(item: LearningItem) {
  return {
    id: item.id,
    language: item.language,
    moduleType: item.moduleType,
    symbol: item.symbol,
    secondarySymbol: item.secondarySymbol ?? '',
    label: item.label,
    bilingualGloss: item.bilingualGloss ?? '',
    transliteration: item.transliteration ?? '',
    phonicsPrompt: item.phonicsPrompt ?? '',
    themeCategory: item.themeCategory ?? '',
    linkedLetter: item.linkedLetter ?? '',
    letterBreakdown: item.letterBreakdown ?? [],
    numericValue: item.numericValue ?? null,
    visualKey: item.visualKey ?? 'star',
    audioAssetPath: item.audioAssetPath ?? '',
    fontFamilyOverride: item.fontFamilyOverride ?? '',
    sortOrder: item.sortOrder,
    isActive: item.isActive,
  };
}

function normalizeTraceForCompare(trace?: TracePath) {
  if (!trace) return null;
  return {
    learningItemId: trace.learningItemId,
    language: trace.language,
    guideText: trace.guideText,
    fontFamily: trace.fontFamily,
    guideScale: Number((trace.guideScale ?? 1).toFixed(3)),
    canvasAspect: trace.canvasAspect ?? null,
    previewZoom: trace.previewZoom != null ? Number(trace.previewZoom.toFixed(2)) : null,
    previewPan: trace.previewPan
      ? {
          x: Number(trace.previewPan.x.toFixed(4)),
          y: Number(trace.previewPan.y.toFixed(4)),
        }
      : null,
    strokeWidth: trace.strokeWidth ?? null,
    hitTolerance: trace.hitTolerance ?? null,
    strokes: normalizeStrokesForCompare(trace.strokes),
  };
}

export interface ItemDiagnostics {
  strokeCount: number;
  missingStrokes: boolean;
  missingCalloutsCount: number;
  hasMissingCallouts: boolean;
  isModified: boolean;
  isSeedItem: boolean;
  layer: ItemLayerType;
  hasCustomAudio: boolean;
  hasAudioAssetPath: boolean;
  needsAttention: boolean;
}

export function isItemModifiedFromSeed(
  item: LearningItem,
  trace?: TracePath
): boolean {
  const seedItem = SEED_ITEM_MAP.get(item.id);
  if (!seedItem) return true;
  const seedTrace = SEED_TRACE_BY_ITEM_MAP.get(item.id);

  const itemSame =
    JSON.stringify(normalizeItemForCompare(item)) ===
    JSON.stringify(normalizeItemForCompare(seedItem));
  if (!itemSame) return true;

  const traceSame =
    JSON.stringify(normalizeTraceForCompare(trace)) ===
    JSON.stringify(normalizeTraceForCompare(seedTrace));
  return !traceSame;
}

export function getItemDiagnostics(
  item: LearningItem,
  trace?: TracePath,
  layer?: ItemLayerType,
  audioAsset?: AudioAssetRecord
): ItemDiagnostics {
  const strokes = trace?.strokes ?? [];
  const strokeCount = strokes.length;
  const missingStrokes = strokeCount === 0;
  const missingCalloutsCount = strokes.filter(
    (s) => !(s.directionHint ?? '').trim()
  ).length;
  const hasMissingCallouts = strokeCount > 0 && missingCalloutsCount > 0;
  const isSeedItem = SEED_ITEM_MAP.has(item.id);
  const hasCustomAudio = Boolean(audioAsset) || Boolean(item.customAudioDataUrl);
  const hasAudioAssetPath = Boolean(item.audioAssetPath?.trim());
  const isModified = isItemModifiedFromSeed(item, trace) || Boolean(audioAsset);
  const resolvedLayer: ItemLayerType =
    layer ?? (!isSeedItem ? 'custom' : isModified ? 'override' : 'base');
  const needsAttention = missingStrokes || hasMissingCallouts || isModified;

  return {
    strokeCount,
    missingStrokes,
    missingCalloutsCount,
    hasMissingCallouts,
    isModified,
    isSeedItem,
    layer: resolvedLayer,
    hasCustomAudio,
    hasAudioAssetPath,
    needsAttention,
  };
}

export interface SingleItemBundlePayload {
  learningItem: LearningItem;
  tracePath: TracePath;
}

export function buildEmptyTracePath(item: LearningItem): TracePath {
  return {
    id: `trace-${item.id}`,
    learningItemId: item.id,
    language: item.language,
    guideText: item.symbol,
    fontFamily:
      item.fontFamilyOverride ||
      (item.language === 'ur'
        ? "'Jameel Noori Nastaliq', 'Noto Nastaliq Urdu', serif"
        : 'Outfit, sans-serif'),
    guideScale: item.language === 'ur' ? 0.9 : 1.0,
    strokes: [],
    updatedAt: new Date().toISOString(),
  };
}

export function validateSingleItemJson(
  rawJson: string,
  expectedItemId: string
): { ok: true; data: SingleItemBundlePayload } | { ok: false; error: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? `JSON syntax error: ${err.message}` : 'Invalid JSON syntax.',
    };
  }

  if (!parsed || typeof parsed !== 'object') {
    return { ok: false, error: 'Payload must be a JSON object with learningItem and tracePath.' };
  }

  const obj = parsed as Record<string, unknown>;
  const rawItem = obj.learningItem as Partial<LearningItem> | undefined;
  const rawTrace = obj.tracePath as Partial<TracePath> | undefined;

  if (!rawItem || typeof rawItem !== 'object') {
    return { ok: false, error: 'Missing "learningItem" object.' };
  }
  if (!rawItem.id || typeof rawItem.id !== 'string') {
    return { ok: false, error: 'learningItem.id must be a non-empty string.' };
  }
  if (rawItem.id !== expectedItemId) {
    return {
      ok: false,
      error: `learningItem.id ("${rawItem.id}") must match selected item ("${expectedItemId}").`,
    };
  }
  if (rawItem.language !== 'en' && rawItem.language !== 'ur') {
    return { ok: false, error: 'learningItem.language must be "en" or "ur".' };
  }
  if (
    rawItem.moduleType !== 'alphabet' &&
    rawItem.moduleType !== 'word' &&
    rawItem.moduleType !== 'counting'
  ) {
    return { ok: false, error: 'learningItem.moduleType must be "alphabet", "word", or "counting".' };
  }
  if (!rawItem.symbol || typeof rawItem.symbol !== 'string') {
    return { ok: false, error: 'learningItem.symbol is required.' };
  }
  if (!rawItem.label || typeof rawItem.label !== 'string') {
    return { ok: false, error: 'learningItem.label is required.' };
  }

  const now = new Date().toISOString();
  const validatedItem: LearningItem = {
    ...(rawItem as LearningItem),
    phonicsPrompt:
      typeof rawItem.phonicsPrompt === 'string' && rawItem.phonicsPrompt.trim()
        ? rawItem.phonicsPrompt
        : rawItem.label,
    visualKey: typeof rawItem.visualKey === 'string' && rawItem.visualKey ? rawItem.visualKey : 'star',
    sortOrder: typeof rawItem.sortOrder === 'number' ? rawItem.sortOrder : 1,
    isActive: typeof rawItem.isActive === 'boolean' ? rawItem.isActive : true,
    updatedAt: now,
  };

  if (!rawTrace || typeof rawTrace !== 'object') {
    return { ok: false, error: 'Missing "tracePath" object.' };
  }
  if (!Array.isArray(rawTrace.strokes)) {
    return { ok: false, error: 'tracePath.strokes must be an array.' };
  }

  const normalizedStrokes: TraceStroke[] = [];
  for (let i = 0; i < rawTrace.strokes.length; i++) {
    const s = rawTrace.strokes[i] as Partial<TraceStroke>;
    if (!s || !Array.isArray(s.points) || s.points.length === 0) {
      return { ok: false, error: `Stroke ${i + 1} must contain at least one {x, y} point.` };
    }
    const pts = [];
    for (let j = 0; j < s.points.length; j++) {
      const p = s.points[j];
      if (
        !p ||
        typeof p.x !== 'number' ||
        typeof p.y !== 'number' ||
        Number.isNaN(p.x) ||
        Number.isNaN(p.y)
      ) {
        return { ok: false, error: `Stroke ${i + 1}, point ${j + 1} must have numeric x and y.` };
      }
      if (p.x < 0 || p.x > 1 || p.y < 0 || p.y > 1) {
        return {
          ok: false,
          error: `Stroke ${i + 1}, point ${j + 1} coordinates must stay normalized between 0 and 1.`,
        };
      }
      pts.push({
        x: Number(p.x.toFixed(4)),
        y: Number(p.y.toFixed(4)),
        ...(p.corner ? { corner: true } : {}),
      });
    }
    normalizedStrokes.push({
      id: typeof s.id === 'string' && s.id ? s.id : `${validatedItem.id}-s${i}`,
      strokeIndex: i,
      points: pts,
      directionHint: typeof s.directionHint === 'string' ? s.directionHint : undefined,
      isDot: Boolean(s.isDot) || pts.length === 1,
    });
  }

  const validatedTrace: TracePath = {
    id: typeof rawTrace.id === 'string' && rawTrace.id ? rawTrace.id : `trace-${validatedItem.id}`,
    learningItemId: validatedItem.id,
    language: validatedItem.language,
    guideText:
      typeof rawTrace.guideText === 'string' && rawTrace.guideText.trim()
        ? rawTrace.guideText
        : validatedItem.symbol,
    fontFamily:
      typeof rawTrace.fontFamily === 'string' && rawTrace.fontFamily.trim()
        ? rawTrace.fontFamily
        : validatedItem.language === 'ur'
        ? "'Jameel Noori Nastaliq', 'Noto Nastaliq Urdu', serif"
        : 'Outfit, sans-serif',
    guideScale:
      typeof rawTrace.guideScale === 'number' && rawTrace.guideScale >= 0.4 && rawTrace.guideScale <= 1.5
        ? rawTrace.guideScale
        : 1.0,
    canvasAspect:
      rawTrace.canvasAspect === '1:1' ||
      rawTrace.canvasAspect === '4:3' ||
      rawTrace.canvasAspect === '16:9'
        ? rawTrace.canvasAspect
        : rawTrace.canvasAspect === 'square'
        ? '1:1'
        : rawTrace.canvasAspect === 'wide'
        ? '16:9'
        : undefined,
    curveMode:
      rawTrace.curveMode === 'linear' || rawTrace.curveMode === 'catmull-rom'
        ? rawTrace.curveMode
        : undefined,
    previewZoom:
      typeof rawTrace.previewZoom === 'number' &&
      rawTrace.previewZoom >= 0.5 &&
      rawTrace.previewZoom <= 6.0
        ? Number(rawTrace.previewZoom.toFixed(2))
        : undefined,
    previewPan:
      rawTrace.previewPan &&
      typeof rawTrace.previewPan === 'object' &&
      typeof rawTrace.previewPan.x === 'number' &&
      typeof rawTrace.previewPan.y === 'number' &&
      !Number.isNaN(rawTrace.previewPan.x) &&
      !Number.isNaN(rawTrace.previewPan.y)
        ? {
            x: Number(Math.max(-0.85, Math.min(0.85, rawTrace.previewPan.x)).toFixed(4)),
            y: Number(Math.max(-0.85, Math.min(0.85, rawTrace.previewPan.y)).toFixed(4)),
          }
        : undefined,
    strokeWidth:
      typeof rawTrace.strokeWidth === 'number' &&
      rawTrace.strokeWidth >= 0.02 &&
      rawTrace.strokeWidth <= 0.14
        ? rawTrace.strokeWidth
        : undefined,
    hitTolerance:
      typeof rawTrace.hitTolerance === 'number' &&
      rawTrace.hitTolerance >= 0.06 &&
      rawTrace.hitTolerance <= 0.3
        ? rawTrace.hitTolerance
        : undefined,
    strokes: normalizedStrokes,
    updatedAt: now,
  };

  return {
    ok: true,
    data: {
      learningItem: validatedItem,
      tracePath: validatedTrace,
    },
  };
}

export interface BundleDiffSummary {
  incomingProfile?: ProfileExportMetadata;
  audioManifestCount: number;
  inlineAudioClipsCount: number;
  itemsAdded: string[];
  itemsUpdated: string[];
  itemsRemoved: string[];
  itemsUnchanged: number;
  tracesAdded: string[];
  tracesUpdated: string[];
  tracesRemoved: string[];
  tracesUnchanged: number;
  bundle: ExportBundle;
}

export function validateAndComputeBundleDiff(
  rawJson: string,
  currentItems: LearningItem[],
  currentTraces: TracePath[],
  mode: 'merge' | 'replace'
): { ok: true; diff: BundleDiffSummary } | { ok: false; error: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? `JSON syntax error: ${err.message}` : 'Invalid JSON syntax.',
    };
  }

  if (!parsed || typeof parsed !== 'object') {
    return { ok: false, error: 'Bundle must be a JSON object.' };
  }

  const bundle = parsed as ExportBundle;
  if (!Array.isArray(bundle.learningItems) || !Array.isArray(bundle.tracePaths)) {
    return {
      ok: false,
      error: 'Invalid bundle: requires "learningItems" and "tracePaths" arrays.',
    };
  }

  for (const item of bundle.learningItems) {
    if (!item || !item.id || !item.symbol || !item.language || !item.moduleType) {
      return {
        ok: false,
        error: `Invalid learningItem entry (id: ${item?.id ?? 'unknown'}).`,
      };
    }
  }

  for (const trace of bundle.tracePaths) {
    if (!trace || !trace.id || !trace.learningItemId || !Array.isArray(trace.strokes)) {
      return {
        ok: false,
        error: `Invalid tracePath entry (id: ${trace?.id ?? 'unknown'}).`,
      };
    }
  }

  const currentItemMap = new Map(currentItems.map((i) => [i.id, i]));
  const currentTraceMap = new Map(currentTraces.map((t) => [t.id, t]));
  const incomingItemIds = new Set(bundle.learningItems.map((i) => i.id));
  const incomingTraceIds = new Set(bundle.tracePaths.map((t) => t.id));

  const itemsAdded: string[] = [];
  const itemsUpdated: string[] = [];
  let itemsUnchanged = 0;

  for (const inc of bundle.learningItems) {
    const cur = currentItemMap.get(inc.id);
    if (!cur) {
      itemsAdded.push(inc.id);
    } else if (
      JSON.stringify(normalizeItemForCompare(cur)) !==
      JSON.stringify(normalizeItemForCompare(inc))
    ) {
      itemsUpdated.push(inc.id);
    } else {
      itemsUnchanged++;
    }
  }

  const itemsRemoved =
    mode === 'replace'
      ? currentItems.filter((i) => !incomingItemIds.has(i.id)).map((i) => i.id)
      : [];

  const tracesAdded: string[] = [];
  const tracesUpdated: string[] = [];
  let tracesUnchanged = 0;

  for (const inc of bundle.tracePaths) {
    const cur = currentTraceMap.get(inc.id);
    if (!cur) {
      tracesAdded.push(inc.id);
    } else if (
      JSON.stringify(normalizeTraceForCompare(cur)) !==
      JSON.stringify(normalizeTraceForCompare(inc))
    ) {
      tracesUpdated.push(inc.id);
    } else {
      tracesUnchanged++;
    }
  }

  const tracesRemoved =
    mode === 'replace'
      ? currentTraces.filter((t) => !incomingTraceIds.has(t.id)).map((t) => t.id)
      : [];

  const audioManifestCount = Array.isArray(bundle.audioManifest) ? bundle.audioManifest.length : 0;
  const inlineAudioClipsCount = Array.isArray(bundle.audioManifest)
    ? bundle.audioManifest.filter((a) => Boolean(a.dataUrl)).length
    : 0;

  return {
    ok: true,
    diff: {
      incomingProfile: bundle.profile,
      audioManifestCount,
      inlineAudioClipsCount,
      itemsAdded,
      itemsUpdated,
      itemsRemoved,
      itemsUnchanged,
      tracesAdded,
      tracesUpdated,
      tracesRemoved,
      tracesUnchanged,
      bundle,
    },
  };
}
