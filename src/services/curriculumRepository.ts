import {
  AppSettings,
  AudioAssetRecord,
  AudioAssetSource,
  AudioManifestEntry,
  CurriculumProfile,
  ExportBundle,
  LearningItem,
  TracePath,
} from '../types/curriculum';
import {
  DEFAULT_PROFILE_HIT_TOLERANCE,
  DEFAULT_PROFILE_STROKE_WIDTH,
  DEFAULT_SETTINGS,
  localDb,
  STORES,
} from './database';
import { SEED_LEARNING_ITEMS, SEED_TRACE_PATHS, SEED_VERSION } from '../data/seedCurriculum';
import { SEED_ITEM_MAP, SEED_TRACE_BY_ITEM_MAP } from './studioDiagnostics';
import {
  blobToDataUrl,
  dataUrlToBlob,
  guessAudioExtension,
  measureAudioDurationMs,
} from './audioService';
import { normalizeCanvasAspect } from './traceGeometry';

export const BASE_SEED_PROFILE_ID = '__base_seed__';
export const DEFAULT_PROFILE_ID = 'default-custom';

export type ItemLayerType = 'base' | 'override' | 'custom';

export const BASE_SEED_PROFILE_META: CurriculumProfile = {
  id: BASE_SEED_PROFILE_ID,
  name: 'Base Seed (Read-Only)',
  version: `${SEED_VERSION}.0.0`,
  description:
    'Immutable 226-entry canonical curriculum: 26 English letters, 38 Urdu Haroof, 142+ words, and 1–10 numbers.',
  isBaseSeed: true,
  defaultStrokeWidth: DEFAULT_PROFILE_STROKE_WIDTH,
  defaultHitTolerance: DEFAULT_PROFILE_HIT_TOLERANCE,
  itemOverrides: {},
  traceOverrides: {},
  addedItems: [],
  addedTraces: [],
  deletedItemIds: [],
  createdAt: '2026-01-15T09:00:00.000Z',
  updatedAt: '2026-01-15T09:00:00.000Z',
};

const MODULE_GROUP_ORDER: Record<string, number> = {
  'en-alphabet': 1,
  'ur-alphabet': 2,
  'en-word': 3,
  'ur-word': 4,
  'en-counting': 5,
  'ur-counting': 6,
};

function sortStudioItems(items: LearningItem[]): LearningItem[] {
  return [...items].sort((a, b) => {
    const ga = MODULE_GROUP_ORDER[`${a.language}-${a.moduleType}`] ?? 99;
    const gb = MODULE_GROUP_ORDER[`${b.language}-${b.moduleType}`] ?? 99;
    if (ga !== gb) return ga - gb;
    if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
    return a.id.localeCompare(b.id);
  });
}

function stableItemEqual(a: LearningItem, b: LearningItem): boolean {
  const norm = (x: LearningItem) => ({
    ...x,
    updatedAt: '',
    letterBreakdown: x.letterBreakdown ?? [],
    secondarySymbol: x.secondarySymbol ?? '',
    bilingualGloss: x.bilingualGloss ?? '',
    transliteration: x.transliteration ?? '',
    themeCategory: x.themeCategory ?? '',
    linkedLetter: x.linkedLetter ?? '',
    audioAssetPath: x.audioAssetPath ?? '',
    fontFamilyOverride: x.fontFamilyOverride ?? '',
  });
  return JSON.stringify(norm(a)) === JSON.stringify(norm(b));
}

function stableTraceEqual(a: TracePath, b: TracePath): boolean {
  const norm = (t: TracePath) => ({
    learningItemId: t.learningItemId,
    language: t.language,
    guideText: t.guideText,
    fontFamily: t.fontFamily,
    guideScale: Number((t.guideScale ?? 1).toFixed(3)),
    canvasAspect: normalizeCanvasAspect(t.canvasAspect) ?? null,
    previewZoom: t.previewZoom != null ? Number(t.previewZoom.toFixed(2)) : null,
    previewPan: t.previewPan
      ? {
          x: Number(t.previewPan.x.toFixed(4)),
          y: Number(t.previewPan.y.toFixed(4)),
        }
      : null,
    strokeWidth: t.strokeWidth ?? null,
    hitTolerance: t.hitTolerance ?? null,
    curveMode: t.curveMode ?? 'catmull-rom',
    strokes: [...t.strokes]
      .sort((x, y) => x.strokeIndex - y.strokeIndex)
      .map((s, idx) => ({
        strokeIndex: idx,
        directionHint: (s.directionHint ?? '').trim(),
        isDot: Boolean(s.isDot),
        points: s.points.map((p) => ({
          x: Number(p.x.toFixed(4)),
          y: Number(p.y.toFixed(4)),
          corner: Boolean(p.corner),
        })),
      })),
  });
  return JSON.stringify(norm(a)) === JSON.stringify(norm(b));
}

function computeSparseItemDiff(
  base: LearningItem,
  edited: LearningItem
): Partial<LearningItem> | null {
  if (stableItemEqual(base, edited)) return null;
  const diff: Partial<LearningItem> = {};
  const keys = Object.keys(edited) as Array<keyof LearningItem>;
  for (const key of keys) {
    if (key === 'id' || key === 'updatedAt') continue;
    if (JSON.stringify(edited[key]) !== JSON.stringify(base[key])) {
      (diff as Record<string, unknown>)[key] = edited[key];
    }
  }
  return Object.keys(diff).length > 0 ? diff : null;
}

export interface ResolvedProfileState {
  profile: CurriculumProfile;
  items: LearningItem[];
  traces: TracePath[];
  itemLayerMap: Map<string, ItemLayerType>;
  audioAssetMap: Map<string, AudioAssetRecord>;
}

export function resolveProfileDataset(
  profile: CurriculumProfile,
  allAudioAssets: AudioAssetRecord[]
): ResolvedProfileState {
  const profileAudioMap = new Map<string, AudioAssetRecord>();
  for (const asset of allAudioAssets) {
    if (asset.profileId === profile.id) {
      profileAudioMap.set(asset.learningItemId, asset);
    }
  }

  if (profile.isBaseSeed || profile.id === BASE_SEED_PROFILE_ID) {
    const itemLayerMap = new Map<string, ItemLayerType>();
    for (const item of SEED_LEARNING_ITEMS) {
      itemLayerMap.set(item.id, 'base');
    }
    return {
      profile: BASE_SEED_PROFILE_META,
      items: sortStudioItems(SEED_LEARNING_ITEMS),
      traces: [...SEED_TRACE_PATHS],
      itemLayerMap,
      audioAssetMap: new Map(),
    };
  }

  const deletedSet = new Set(profile.deletedItemIds ?? []);
  const itemLayerMap = new Map<string, ItemLayerType>();
  const resolvedItems: LearningItem[] = [];
  const resolvedTraces: TracePath[] = [];

  for (const seedItem of SEED_LEARNING_ITEMS) {
    if (deletedSet.has(seedItem.id)) continue;
    const override = profile.itemOverrides[seedItem.id];
    const mergedItem: LearningItem = override ? { ...seedItem, ...override } : seedItem;
    const traceOverride = profile.traceOverrides[seedItem.id];
    const seedTrace = SEED_TRACE_BY_ITEM_MAP.get(seedItem.id);
    const hasAudio = profileAudioMap.has(seedItem.id);

    if (override || traceOverride || hasAudio) {
      itemLayerMap.set(seedItem.id, 'override');
    } else {
      itemLayerMap.set(seedItem.id, 'base');
    }

    resolvedItems.push(mergedItem);
    const rawTrace = traceOverride ?? seedTrace;
    if (rawTrace) {
      resolvedTraces.push({
        ...rawTrace,
        canvasAspect: normalizeCanvasAspect(rawTrace.canvasAspect),
      });
    }
  }

  const addedTraceMap = new Map(profile.addedTraces.map((t) => [t.learningItemId, t]));
  for (const added of profile.addedItems) {
    itemLayerMap.set(added.id, 'custom');
    resolvedItems.push(added);
    const rawAddedTrace = profile.traceOverrides[added.id] ?? addedTraceMap.get(added.id);
    if (rawAddedTrace) {
      resolvedTraces.push({
        ...rawAddedTrace,
        canvasAspect: normalizeCanvasAspect(rawAddedTrace.canvasAspect),
      });
    }
  }

  return {
    profile,
    items: sortStudioItems(resolvedItems),
    traces: resolvedTraces,
    itemLayerMap,
    audioAssetMap: profileAudioMap,
  };
}

export interface StudioInitializationResult {
  profiles: CurriculumProfile[];
  activeProfileId: string;
  audioAssets: AudioAssetRecord[];
  settings: AppSettings;
}

export class CurriculumRepository {
  private makeDefaultProfile(now = new Date().toISOString()): CurriculumProfile {
    return {
      id: DEFAULT_PROFILE_ID,
      name: 'Default Profile',
      version: '1.0.0',
      description: 'Primary editable curriculum profile layered over the 226-entry Base Seed.',
      defaultStrokeWidth: DEFAULT_PROFILE_STROKE_WIDTH,
      defaultHitTolerance: DEFAULT_PROFILE_HIT_TOLERANCE,
      itemOverrides: {},
      traceOverrides: {},
      addedItems: [],
      addedTraces: [],
      deletedItemIds: [],
      createdAt: now,
      updatedAt: now,
    };
  }

  async initialize(): Promise<StudioInitializationResult> {
    let settings = await localDb.getById<AppSettings>(STORES.APP_SETTINGS, 'singleton');
    let profiles = await localDb.getAll<CurriculumProfile>(STORES.CURRICULUM_PROFILES);
    let audioAssets = await localDb.getAll<AudioAssetRecord>(STORES.AUDIO_ASSETS);

    if (profiles.length === 0) {
      const now = new Date().toISOString();
      const defaultProfile = this.makeDefaultProfile(now);

      // Migrate any existing local IndexedDB edits from learning_items / trace_paths
      const legacyItems = await localDb.getAll<LearningItem>(STORES.LEARNING_ITEMS);
      const legacyTraces = await localDb.getAll<TracePath>(STORES.TRACE_PATHS);

      if (legacyItems.length > 0) {
        const legacyItemMap = new Map(legacyItems.map((i) => [i.id, i]));
        const legacyTraceMap = new Map(legacyTraces.map((t) => [t.learningItemId, t]));

        for (const seedItem of SEED_LEARNING_ITEMS) {
          const existing = legacyItemMap.get(seedItem.id);
          if (!existing) {
            defaultProfile.deletedItemIds.push(seedItem.id);
            continue;
          }
          const sparseDiff = computeSparseItemDiff(seedItem, existing);
          if (sparseDiff) {
            defaultProfile.itemOverrides[seedItem.id] = sparseDiff;
          }
          const existingTrace = legacyTraceMap.get(seedItem.id);
          const seedTrace = SEED_TRACE_BY_ITEM_MAP.get(seedItem.id);
          if (existingTrace && (!seedTrace || !stableTraceEqual(seedTrace, existingTrace))) {
            defaultProfile.traceOverrides[seedItem.id] = existingTrace;
          }
        }

        for (const item of legacyItems) {
          if (!SEED_ITEM_MAP.has(item.id)) {
            defaultProfile.addedItems.push(item);
            const t = legacyTraceMap.get(item.id);
            if (t) defaultProfile.addedTraces.push(t);
          }
        }
      }

      await localDb.put(STORES.CURRICULUM_PROFILES, defaultProfile);
      profiles = [defaultProfile];
    }

    if (!settings) {
      settings = {
        ...DEFAULT_SETTINGS,
        seedVersion: SEED_VERSION,
        activeProfileId: profiles[0]?.id ?? DEFAULT_PROFILE_ID,
      };
      await localDb.put(STORES.APP_SETTINGS, settings);
    } else if (!settings.activeProfileId) {
      settings = {
        ...settings,
        seedVersion: SEED_VERSION,
        activeProfileId: profiles[0]?.id ?? DEFAULT_PROFILE_ID,
      };
      await localDb.put(STORES.APP_SETTINGS, settings);
    }

    const activeId =
      settings.activeProfileId === BASE_SEED_PROFILE_ID ||
      profiles.some((p) => p.id === settings.activeProfileId)
        ? settings.activeProfileId!
        : profiles[0]?.id ?? BASE_SEED_PROFILE_ID;

    audioAssets = await localDb.getAll<AudioAssetRecord>(STORES.AUDIO_ASSETS);

    return {
      profiles: this.sortProfiles(profiles),
      activeProfileId: activeId,
      audioAssets,
      settings,
    };
  }

  private sortProfiles(profiles: CurriculumProfile[]): CurriculumProfile[] {
    return [...profiles].sort((a, b) => {
      if (a.id === DEFAULT_PROFILE_ID) return -1;
      if (b.id === DEFAULT_PROFILE_ID) return 1;
      return a.name.localeCompare(b.name);
    });
  }

  async getAllProfiles(): Promise<CurriculumProfile[]> {
    const list = await localDb.getAll<CurriculumProfile>(STORES.CURRICULUM_PROFILES);
    return this.sortProfiles(list);
  }

  async getAllAudioAssets(): Promise<AudioAssetRecord[]> {
    return localDb.getAll<AudioAssetRecord>(STORES.AUDIO_ASSETS);
  }

  async saveProfile(profile: CurriculumProfile): Promise<CurriculumProfile[]> {
    const stamped: CurriculumProfile = {
      ...profile,
      updatedAt: new Date().toISOString(),
    };
    await localDb.put(STORES.CURRICULUM_PROFILES, stamped);
    return this.getAllProfiles();
  }

  async createBlankProfile(meta: {
    name: string;
    version: string;
    description: string;
    defaultStrokeWidth: number;
    defaultHitTolerance: number;
  }): Promise<{ profile: CurriculumProfile; profiles: CurriculumProfile[] }> {
    const now = new Date().toISOString();
    const slug = meta.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    const id = `${slug || 'profile'}-${Date.now().toString().slice(-4)}`;
    const profile: CurriculumProfile = {
      id,
      name: meta.name.trim() || 'Custom Profile',
      version: meta.version.trim() || '1.0.0',
      description: meta.description.trim(),
      defaultStrokeWidth: meta.defaultStrokeWidth,
      defaultHitTolerance: meta.defaultHitTolerance,
      itemOverrides: {},
      traceOverrides: {},
      addedItems: [],
      addedTraces: [],
      deletedItemIds: [],
      createdAt: now,
      updatedAt: now,
    };
    await localDb.put(STORES.CURRICULUM_PROFILES, profile);
    return { profile, profiles: await this.getAllProfiles() };
  }

  async cloneProfile(
    sourceProfileId: string,
    meta: {
      name: string;
      version: string;
      description: string;
      defaultStrokeWidth?: number;
      defaultHitTolerance?: number;
      copyAudio?: boolean;
    }
  ): Promise<{
    profile: CurriculumProfile;
    profiles: CurriculumProfile[];
    audioAssets: AudioAssetRecord[];
  }> {
    const now = new Date().toISOString();
    const slug = meta.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    const newId = `${slug || 'profile'}-${Date.now().toString().slice(-4)}`;

    let source: CurriculumProfile | undefined;
    if (sourceProfileId === BASE_SEED_PROFILE_ID) {
      source = BASE_SEED_PROFILE_META;
    } else {
      source = await localDb.getById<CurriculumProfile>(
        STORES.CURRICULUM_PROFILES,
        sourceProfileId
      );
    }
    if (!source) source = BASE_SEED_PROFILE_META;

    const cloned: CurriculumProfile = {
      id: newId,
      name: meta.name.trim() || `${source.name} Copy`,
      version: meta.version.trim() || '1.0.0',
      description: meta.description.trim(),
      defaultStrokeWidth: meta.defaultStrokeWidth ?? source.defaultStrokeWidth,
      defaultHitTolerance: meta.defaultHitTolerance ?? source.defaultHitTolerance,
      itemOverrides: JSON.parse(JSON.stringify(source.itemOverrides ?? {})),
      traceOverrides: JSON.parse(JSON.stringify(source.traceOverrides ?? {})),
      addedItems: JSON.parse(JSON.stringify(source.addedItems ?? [])),
      addedTraces: JSON.parse(JSON.stringify(source.addedTraces ?? [])),
      deletedItemIds: [...(source.deletedItemIds ?? [])],
      createdAt: now,
      updatedAt: now,
    };

    await localDb.put(STORES.CURRICULUM_PROFILES, cloned);

    if (meta.copyAudio !== false && source.id !== BASE_SEED_PROFILE_ID) {
      const allAudio = await this.getAllAudioAssets();
      const sourceAudio = allAudio.filter((a) => a.profileId === source!.id);
      if (sourceAudio.length > 0) {
        const clonedAudio: AudioAssetRecord[] = sourceAudio.map((a) => {
          const ext = guessAudioExtension(a.mimeType, a.fileName);
          return {
            ...a,
            id: `${newId}::${a.learningItemId}`,
            profileId: newId,
            assetPath: `assets/audio/${newId}/${a.learningItemId}.${ext}`,
            updatedAt: now,
          };
        });
        await localDb.bulkPut(STORES.AUDIO_ASSETS, clonedAudio);
      }
    }

    return {
      profile: cloned,
      profiles: await this.getAllProfiles(),
      audioAssets: await this.getAllAudioAssets(),
    };
  }

  async deleteProfile(
    profileId: string
  ): Promise<{ profiles: CurriculumProfile[]; audioAssets: AudioAssetRecord[] }> {
    if (profileId === BASE_SEED_PROFILE_ID) {
      throw new Error('Base Seed cannot be deleted.');
    }
    await localDb.delete(STORES.CURRICULUM_PROFILES, profileId);
    const allAudio = await this.getAllAudioAssets();
    for (const asset of allAudio) {
      if (asset.profileId === profileId) {
        await localDb.delete(STORES.AUDIO_ASSETS, asset.id);
      }
    }
    return {
      profiles: await this.getAllProfiles(),
      audioAssets: await this.getAllAudioAssets(),
    };
  }

  async saveItemInProfile(profileId: string, item: LearningItem): Promise<CurriculumProfile[]> {
    const profile = await localDb.getById<CurriculumProfile>(
      STORES.CURRICULUM_PROFILES,
      profileId
    );
    if (!profile) throw new Error(`Profile "${profileId}" not found.`);

    const now = new Date().toISOString();
    const stamped = { ...item, updatedAt: now };
    const seed = SEED_ITEM_MAP.get(item.id);

    const nextOverrides = { ...profile.itemOverrides };
    let nextAddedItems = [...profile.addedItems];

    if (seed) {
      const diff = computeSparseItemDiff(seed, stamped);
      if (diff) {
        nextOverrides[item.id] = diff;
      } else {
        delete nextOverrides[item.id];
      }
    } else {
      const idx = nextAddedItems.findIndex((i) => i.id === item.id);
      if (idx >= 0) nextAddedItems[idx] = stamped;
      else nextAddedItems.push(stamped);
    }

    return this.saveProfile({
      ...profile,
      itemOverrides: nextOverrides,
      addedItems: nextAddedItems,
    });
  }

  async batchUpdateItemPrompts(
    profileId: string,
    updates: Array<{ itemId: string; phonicsPrompt: string }>
  ): Promise<CurriculumProfile[]> {
    const profile = await localDb.getById<CurriculumProfile>(
      STORES.CURRICULUM_PROFILES,
      profileId
    );
    if (!profile) throw new Error(`Profile "${profileId}" not found.`);
    if (updates.length === 0) return this.getAllProfiles();

    const now = new Date().toISOString();
    const nextOverrides = { ...profile.itemOverrides };
    const nextAddedItems = [...profile.addedItems];

    for (const { itemId, phonicsPrompt } of updates) {
      const cleanPrompt = phonicsPrompt.trim();
      if (!cleanPrompt) continue;

      const seed = SEED_ITEM_MAP.get(itemId);
      if (seed) {
        const merged: LearningItem = {
          ...seed,
          ...(nextOverrides[itemId] ?? {}),
          phonicsPrompt: cleanPrompt,
          updatedAt: now,
        };
        const diff = computeSparseItemDiff(seed, merged);
        if (diff) {
          nextOverrides[itemId] = diff;
        } else {
          delete nextOverrides[itemId];
        }
      } else {
        const idx = nextAddedItems.findIndex((i) => i.id === itemId);
        if (idx >= 0) {
          nextAddedItems[idx] = {
            ...nextAddedItems[idx],
            phonicsPrompt: cleanPrompt,
            updatedAt: now,
          };
        }
      }
    }

    return this.saveProfile({
      ...profile,
      itemOverrides: nextOverrides,
      addedItems: nextAddedItems,
    });
  }

  async saveTraceInProfile(profileId: string, trace: TracePath): Promise<CurriculumProfile[]> {
    const profile = await localDb.getById<CurriculumProfile>(
      STORES.CURRICULUM_PROFILES,
      profileId
    );
    if (!profile) throw new Error(`Profile "${profileId}" not found.`);

    const now = new Date().toISOString();
    const normalized: TracePath = {
      ...trace,
      strokes: trace.strokes.map((s, idx) => ({ ...s, strokeIndex: idx })),
      updatedAt: now,
    };

    const seedTrace = SEED_TRACE_BY_ITEM_MAP.get(trace.learningItemId);
    const nextTraceOverrides = { ...profile.traceOverrides };
    let nextAddedTraces = [...profile.addedTraces];

    if (SEED_ITEM_MAP.has(trace.learningItemId)) {
      if (seedTrace && stableTraceEqual(seedTrace, normalized)) {
        delete nextTraceOverrides[trace.learningItemId];
      } else {
        nextTraceOverrides[trace.learningItemId] = normalized;
      }
    } else {
      const idx = nextAddedTraces.findIndex((t) => t.learningItemId === trace.learningItemId);
      if (idx >= 0) nextAddedTraces[idx] = normalized;
      else nextAddedTraces.push(normalized);
    }

    return this.saveProfile({
      ...profile,
      traceOverrides: nextTraceOverrides,
      addedTraces: nextAddedTraces,
    });
  }

  async saveItemAndTraceInProfile(
    profileId: string,
    item: LearningItem,
    trace: TracePath
  ): Promise<CurriculumProfile[]> {
    await this.saveItemInProfile(profileId, item);
    return this.saveTraceInProfile(profileId, trace);
  }

  async revertItemToBaseInProfile(
    profileId: string,
    itemId: string
  ): Promise<{ profiles: CurriculumProfile[]; audioAssets: AudioAssetRecord[] }> {
    const profile = await localDb.getById<CurriculumProfile>(
      STORES.CURRICULUM_PROFILES,
      profileId
    );
    if (!profile) throw new Error(`Profile "${profileId}" not found.`);

    const nextItemOverrides = { ...profile.itemOverrides };
    const nextTraceOverrides = { ...profile.traceOverrides };
    delete nextItemOverrides[itemId];
    delete nextTraceOverrides[itemId];

    const profiles = await this.saveProfile({
      ...profile,
      itemOverrides: nextItemOverrides,
      traceOverrides: nextTraceOverrides,
      deletedItemIds: profile.deletedItemIds.filter((id) => id !== itemId),
    });

    await localDb.delete(STORES.AUDIO_ASSETS, `${profileId}::${itemId}`);
    return {
      profiles,
      audioAssets: await this.getAllAudioAssets(),
    };
  }

  async deleteItemInProfile(
    profileId: string,
    itemId: string
  ): Promise<{ profiles: CurriculumProfile[]; audioAssets: AudioAssetRecord[] }> {
    const profile = await localDb.getById<CurriculumProfile>(
      STORES.CURRICULUM_PROFILES,
      profileId
    );
    if (!profile) throw new Error(`Profile "${profileId}" not found.`);

    const nextItemOverrides = { ...profile.itemOverrides };
    const nextTraceOverrides = { ...profile.traceOverrides };
    delete nextItemOverrides[itemId];
    delete nextTraceOverrides[itemId];

    let nextDeleted = [...profile.deletedItemIds];
    let nextAddedItems = profile.addedItems.filter((i) => i.id !== itemId);
    let nextAddedTraces = profile.addedTraces.filter((t) => t.learningItemId !== itemId);

    if (SEED_ITEM_MAP.has(itemId) && !nextDeleted.includes(itemId)) {
      nextDeleted.push(itemId);
    }

    const profiles = await this.saveProfile({
      ...profile,
      itemOverrides: nextItemOverrides,
      traceOverrides: nextTraceOverrides,
      addedItems: nextAddedItems,
      addedTraces: nextAddedTraces,
      deletedItemIds: nextDeleted,
    });

    await localDb.delete(STORES.AUDIO_ASSETS, `${profileId}::${itemId}`);
    return {
      profiles,
      audioAssets: await this.getAllAudioAssets(),
    };
  }

  async mergeBatchItemsInProfile(
    profileId: string,
    incomingItems: LearningItem[],
    mode: 'merge' | 'append'
  ): Promise<{ profiles: CurriculumProfile[]; importedCount: number; updatedCount: number }> {
    const profile = await localDb.getById<CurriculumProfile>(
      STORES.CURRICULUM_PROFILES,
      profileId
    );
    if (!profile) throw new Error(`Profile "${profileId}" not found.`);

    const resolved = resolveProfileDataset(profile, []);
    const existingIds = new Set(resolved.items.map((i) => i.id));
    const existingTraceMap = new Map(resolved.traces.map((t) => [t.learningItemId, t]));

    const nextOverrides = { ...profile.itemOverrides };
    const nextAddedMap = new Map(profile.addedItems.map((i) => [i.id, i]));
    const nextAddedTraceMap = new Map(profile.addedTraces.map((t) => [t.learningItemId, t]));
    const nextDeleted = new Set(profile.deletedItemIds ?? []);

    const now = new Date().toISOString();
    let importedCount = 0;
    let updatedCount = 0;

    for (const raw of incomingItems) {
      let itemId = raw.id;
      if (mode === 'append' && existingIds.has(itemId)) {
        itemId = `${raw.id}-${Date.now().toString(36).slice(-4)}`;
      }
      existingIds.add(itemId);
      nextDeleted.delete(itemId);

      const stamped: LearningItem = { ...raw, id: itemId, updatedAt: now };
      const seed = SEED_ITEM_MAP.get(itemId);
      if (seed) {
        updatedCount += 1;
        const diff = computeSparseItemDiff(seed, stamped);
        if (diff) nextOverrides[itemId] = diff;
        else delete nextOverrides[itemId];
      } else {
        if (nextAddedMap.has(itemId)) updatedCount += 1;
        else importedCount += 1;
        nextAddedMap.set(itemId, stamped);

        if (!existingTraceMap.has(itemId) && !nextAddedTraceMap.has(itemId)) {
          nextAddedTraceMap.set(itemId, {
            id: `trace-${itemId}`,
            learningItemId: itemId,
            language: stamped.language,
            guideText: stamped.symbol,
            fontFamily:
              stamped.fontFamilyOverride ||
              (stamped.language === 'ur'
                ? "'Jameel Noori Nastaliq', 'Noto Nastaliq Urdu', serif"
                : 'Outfit, sans-serif'),
            guideScale: stamped.language === 'ur' ? 0.9 : 1.0,
            strokes: [],
            updatedAt: now,
          });
        }
      }
    }

    const profiles = await this.saveProfile({
      ...profile,
      itemOverrides: nextOverrides,
      addedItems: Array.from(nextAddedMap.values()),
      addedTraces: Array.from(nextAddedTraceMap.values()),
      deletedItemIds: Array.from(nextDeleted),
    });

    return { profiles, importedCount, updatedCount };
  }

  async saveAudioAsset(
    profileId: string,
    learningItemId: string,
    blob: Blob,
    fileName: string,
    source: AudioAssetSource
  ): Promise<AudioAssetRecord[]> {
    const durationMs = await measureAudioDurationMs(blob);
    const ext = guessAudioExtension(blob.type, fileName);
    const record: AudioAssetRecord = {
      id: `${profileId}::${learningItemId}`,
      profileId,
      learningItemId,
      fileName,
      mimeType: blob.type || `audio/${ext}`,
      durationMs,
      source,
      assetPath: `assets/audio/${profileId}/${learningItemId}.${ext}`,
      blob,
      updatedAt: new Date().toISOString(),
    };
    await localDb.put(STORES.AUDIO_ASSETS, record);
    return this.getAllAudioAssets();
  }

  async bulkSaveAudioAssets(
    profileId: string,
    entries: Array<{
      learningItemId: string;
      blob: Blob;
      fileName: string;
      source: AudioAssetSource;
    }>
  ): Promise<AudioAssetRecord[]> {
    const now = new Date().toISOString();
    const records: AudioAssetRecord[] = [];
    for (const entry of entries) {
      const durationMs = await measureAudioDurationMs(entry.blob);
      const ext = guessAudioExtension(entry.blob.type, entry.fileName);
      records.push({
        id: `${profileId}::${entry.learningItemId}`,
        profileId,
        learningItemId: entry.learningItemId,
        fileName: entry.fileName,
        mimeType: entry.blob.type || `audio/${ext}`,
        durationMs,
        source: entry.source,
        assetPath: `assets/audio/${profileId}/${entry.learningItemId}.${ext}`,
        blob: entry.blob,
        updatedAt: now,
      });
    }
    if (records.length > 0) {
      await localDb.bulkPut(STORES.AUDIO_ASSETS, records);
    }
    return this.getAllAudioAssets();
  }

  async deleteAudioAsset(profileId: string, learningItemId: string): Promise<AudioAssetRecord[]> {
    await localDb.delete(STORES.AUDIO_ASSETS, `${profileId}::${learningItemId}`);
    return this.getAllAudioAssets();
  }

  async batchApplyTraceRules(
    profileId: string,
    targetItemIds: string[],
    options: {
      strokeWidth?: number;
      hitTolerance?: number;
      applyAsProfileDefault?: boolean;
      clearPerItemOverrides?: boolean;
    }
  ): Promise<CurriculumProfile[]> {
    const profile = await localDb.getById<CurriculumProfile>(
      STORES.CURRICULUM_PROFILES,
      profileId
    );
    if (!profile) throw new Error(`Profile "${profileId}" not found.`);

    const resolved = resolveProfileDataset(profile, []);
    const traceMap = new Map(resolved.traces.map((t) => [t.learningItemId, t]));
    const nextTraceOverrides = { ...profile.traceOverrides };
    let nextAddedTraces = [...profile.addedTraces];
    const now = new Date().toISOString();

    if (!options.applyAsProfileDefault) {
      for (const itemId of targetItemIds) {
        const cur = traceMap.get(itemId);
        if (!cur) continue;
        const updatedTrace: TracePath = {
          ...cur,
          strokeWidth: options.clearPerItemOverrides
            ? undefined
            : options.strokeWidth ?? cur.strokeWidth,
          hitTolerance: options.clearPerItemOverrides
            ? undefined
            : options.hitTolerance ?? cur.hitTolerance,
          updatedAt: now,
        };
        const seedTrace = SEED_TRACE_BY_ITEM_MAP.get(itemId);
        if (SEED_ITEM_MAP.has(itemId)) {
          if (seedTrace && stableTraceEqual(seedTrace, updatedTrace)) {
            delete nextTraceOverrides[itemId];
          } else {
            nextTraceOverrides[itemId] = updatedTrace;
          }
        } else {
          const idx = nextAddedTraces.findIndex((t) => t.learningItemId === itemId);
          if (idx >= 0) nextAddedTraces[idx] = updatedTrace;
          else nextAddedTraces.push(updatedTrace);
        }
      }
    }

    return this.saveProfile({
      ...profile,
      defaultStrokeWidth: options.applyAsProfileDefault
        ? options.strokeWidth ?? profile.defaultStrokeWidth
        : profile.defaultStrokeWidth,
      defaultHitTolerance: options.applyAsProfileDefault
        ? options.hitTolerance ?? profile.defaultHitTolerance
        : profile.defaultHitTolerance,
      traceOverrides: nextTraceOverrides,
      addedTraces: nextAddedTraces,
    });
  }

  async batchCopyBaseGeometry(
    profileId: string,
    targetItemIds: string[],
    mode: 'restore_base_strokes' | 'copy_letter_strokes_to_words'
  ): Promise<CurriculumProfile[]> {
    const profile = await localDb.getById<CurriculumProfile>(
      STORES.CURRICULUM_PROFILES,
      profileId
    );
    if (!profile) throw new Error(`Profile "${profileId}" not found.`);

    const resolved = resolveProfileDataset(profile, []);
    const itemMap = new Map(resolved.items.map((i) => [i.id, i]));
    const traceMap = new Map(resolved.traces.map((t) => [t.learningItemId, t]));
    const nextTraceOverrides = { ...profile.traceOverrides };
    let nextAddedTraces = [...profile.addedTraces];
    const now = new Date().toISOString();

    for (const itemId of targetItemIds) {
      const item = itemMap.get(itemId);
      const curTrace = traceMap.get(itemId);
      if (!item || !curTrace) continue;

      if (mode === 'restore_base_strokes') {
        const seedTrace = SEED_TRACE_BY_ITEM_MAP.get(itemId);
        if (!seedTrace) continue;
        const updated: TracePath = {
          ...curTrace,
          strokes: JSON.parse(JSON.stringify(seedTrace.strokes)),
          updatedAt: now,
        };
        if (stableTraceEqual(seedTrace, updated)) {
          delete nextTraceOverrides[itemId];
        } else {
          nextTraceOverrides[itemId] = updated;
        }
      } else {
        // Copy linked letter's base seed geometry as starting strokes
        const linkedChar = item.linkedLetter || item.symbol.charAt(0);
        const letterSeed = SEED_LEARNING_ITEMS.find(
          (s) =>
            s.language === item.language &&
            s.moduleType === 'alphabet' &&
            (s.symbol === linkedChar || s.secondarySymbol === linkedChar)
        );
        const letterTrace = letterSeed
          ? SEED_TRACE_BY_ITEM_MAP.get(letterSeed.id)
          : undefined;
        if (!letterTrace || letterTrace.strokes.length === 0) continue;

        const updated: TracePath = {
          ...curTrace,
          strokes: letterTrace.strokes.map((s, idx) => ({
            ...s,
            id: `${item.id}-s${idx}`,
            strokeIndex: idx,
          })),
          updatedAt: now,
        };

        if (SEED_ITEM_MAP.has(itemId)) {
          nextTraceOverrides[itemId] = updated;
        } else {
          const idx = nextAddedTraces.findIndex((t) => t.learningItemId === itemId);
          if (idx >= 0) nextAddedTraces[idx] = updated;
          else nextAddedTraces.push(updated);
        }
      }
    }

    return this.saveProfile({
      ...profile,
      traceOverrides: nextTraceOverrides,
      addedTraces: nextAddedTraces,
    });
  }

  async saveSettings(settings: AppSettings): Promise<AppSettings> {
    await localDb.put(STORES.APP_SETTINGS, settings);
    return settings;
  }

  async resetAllToSeedDefaults(): Promise<StudioInitializationResult> {
    await localDb.clear(STORES.LEARNING_ITEMS);
    await localDb.clear(STORES.TRACE_PATHS);
    await localDb.clear(STORES.CURRICULUM_PROFILES);
    await localDb.clear(STORES.AUDIO_ASSETS);

    const defaultProfile = this.makeDefaultProfile();
    await localDb.put(STORES.CURRICULUM_PROFILES, defaultProfile);
    const settings: AppSettings = {
      ...DEFAULT_SETTINGS,
      seedVersion: SEED_VERSION,
      activeProfileId: DEFAULT_PROFILE_ID,
    };
    await localDb.put(STORES.APP_SETTINGS, settings);

    return {
      profiles: [defaultProfile],
      activeProfileId: DEFAULT_PROFILE_ID,
      audioAssets: [],
      settings,
    };
  }

  async buildProfileExportBundle(
    profile: CurriculumProfile,
    allAudioAssets: AudioAssetRecord[],
    options: { includeInlineAudio?: boolean } = {}
  ): Promise<ExportBundle> {
    const resolved = resolveProfileDataset(profile, allAudioAssets);
    const audioManifest: AudioManifestEntry[] = [];

    const exportedItems: LearningItem[] = [];
    for (const item of resolved.items) {
      const customAsset = resolved.audioAssetMap.get(item.id);
      if (customAsset) {
        const entry: AudioManifestEntry = {
          learningItemId: item.id,
          fileName: customAsset.fileName,
          assetPath: customAsset.assetPath,
          mimeType: customAsset.mimeType,
          durationMs: customAsset.durationMs,
          source: customAsset.source,
        };
        if (options.includeInlineAudio) {
          entry.dataUrl = await blobToDataUrl(customAsset.blob);
        }
        audioManifest.push(entry);
        exportedItems.push({
          ...item,
          audioAssetPath: customAsset.assetPath,
        });
      } else {
        if (item.audioAssetPath) {
          audioManifest.push({
            learningItemId: item.id,
            fileName: item.audioAssetPath.split('/').pop() ?? `${item.id}.mp3`,
            assetPath: item.audioAssetPath,
            mimeType: 'audio/mpeg',
            durationMs: 0,
            source: 'seed_path',
          });
        }
        exportedItems.push(item);
      }
    }

    return {
      schemaVersion: '2.0.0',
      exportedAt: new Date().toISOString(),
      appName: 'Alif & Abacus',
      driftCompatible: true,
      profile: {
        id: profile.id,
        name: profile.name,
        version: profile.version,
        description: profile.description,
        baseSeedVersion: SEED_VERSION,
        defaultStrokeWidth: profile.defaultStrokeWidth,
        defaultHitTolerance: profile.defaultHitTolerance,
      },
      audioManifest,
      learningItems: exportedItems,
      tracePaths: resolved.traces,
    };
  }

  async importBundleIntoProfile(
    bundle: ExportBundle,
    strategy: 'merge_active' | 'replace_active' | 'fork_new',
    activeProfileId: string,
    newProfileName?: string
  ): Promise<{
    profiles: CurriculumProfile[];
    activeProfileId: string;
    audioAssets: AudioAssetRecord[];
  }> {
    if (!bundle || !Array.isArray(bundle.learningItems) || !Array.isArray(bundle.tracePaths)) {
      throw new Error('Invalid JSON bundle: missing learningItems or tracePaths arrays.');
    }

    let targetProfileId = activeProfileId;
    const now = new Date().toISOString();

    if (strategy === 'fork_new' || activeProfileId === BASE_SEED_PROFILE_ID) {
      const name = newProfileName?.trim() || bundle.profile?.name || 'Imported Profile';
      const created = await this.createBlankProfile({
        name,
        version: bundle.profile?.version ?? '1.0.0',
        description: bundle.profile?.description ?? 'Imported from JSON bundle',
        defaultStrokeWidth: bundle.profile?.defaultStrokeWidth ?? DEFAULT_PROFILE_STROKE_WIDTH,
        defaultHitTolerance: bundle.profile?.defaultHitTolerance ?? DEFAULT_PROFILE_HIT_TOLERANCE,
      });
      targetProfileId = created.profile.id;
    }

    const profile = await localDb.getById<CurriculumProfile>(
      STORES.CURRICULUM_PROFILES,
      targetProfileId
    );
    if (!profile) throw new Error(`Target profile "${targetProfileId}" not found.`);

    const baseProfile: CurriculumProfile =
      strategy === 'replace_active'
        ? {
            ...profile,
            itemOverrides: {},
            traceOverrides: {},
            addedItems: [],
            addedTraces: [],
            deletedItemIds: [],
          }
        : { ...profile };

    if (bundle.profile) {
      baseProfile.defaultStrokeWidth =
        bundle.profile.defaultStrokeWidth ?? baseProfile.defaultStrokeWidth;
      baseProfile.defaultHitTolerance =
        bundle.profile.defaultHitTolerance ?? baseProfile.defaultHitTolerance;
      if (strategy === 'replace_active') {
        baseProfile.version = bundle.profile.version ?? baseProfile.version;
      }
    }

    const incomingItemIds = new Set(bundle.learningItems.map((i) => i.id));
    if (strategy === 'replace_active') {
      baseProfile.deletedItemIds = SEED_LEARNING_ITEMS.filter(
        (s) => !incomingItemIds.has(s.id)
      ).map((s) => s.id);
    }

    const nextItemOverrides = { ...baseProfile.itemOverrides };
    const nextTraceOverrides = { ...baseProfile.traceOverrides };
    const nextAddedMap = new Map(baseProfile.addedItems.map((i) => [i.id, i]));
    const nextAddedTraceMap = new Map(baseProfile.addedTraces.map((t) => [t.learningItemId, t]));

    for (const item of bundle.learningItems) {
      const seed = SEED_ITEM_MAP.get(item.id);
      if (seed) {
        const diff = computeSparseItemDiff(seed, item);
        if (diff) nextItemOverrides[item.id] = diff;
        else delete nextItemOverrides[item.id];
      } else {
        nextAddedMap.set(item.id, { ...item, updatedAt: now });
      }
    }

    for (const rawTrace of bundle.tracePaths) {
      const normalizedAspect = normalizeCanvasAspect(rawTrace.canvasAspect);
      const existingTrace =
        nextTraceOverrides[rawTrace.learningItemId] ??
        nextAddedTraceMap.get(rawTrace.learningItemId) ??
        SEED_TRACE_BY_ITEM_MAP.get(rawTrace.learningItemId);

      // Two-way smart merge: preserve richer Studio metadata (corner flags, previewZoom, previewPan, width/tolerance)
      // when importing a bundle from Umerx/Alif-abcus that might omit those optional fields.
      const mergedTrace: TracePath = {
        ...rawTrace,
        canvasAspect: normalizedAspect ?? normalizeCanvasAspect(existingTrace?.canvasAspect),
        previewZoom: rawTrace.previewZoom ?? existingTrace?.previewZoom,
        previewPan: rawTrace.previewPan ?? existingTrace?.previewPan,
        strokeWidth: rawTrace.strokeWidth ?? existingTrace?.strokeWidth,
        hitTolerance: rawTrace.hitTolerance ?? existingTrace?.hitTolerance,
        curveMode: rawTrace.curveMode ?? existingTrace?.curveMode,
        updatedAt: now,
      };

      const seedTrace = SEED_TRACE_BY_ITEM_MAP.get(mergedTrace.learningItemId);
      if (SEED_ITEM_MAP.has(mergedTrace.learningItemId)) {
        if (seedTrace && stableTraceEqual(seedTrace, mergedTrace)) {
          delete nextTraceOverrides[mergedTrace.learningItemId];
        } else {
          nextTraceOverrides[mergedTrace.learningItemId] = mergedTrace;
        }
      } else {
        nextAddedTraceMap.set(mergedTrace.learningItemId, mergedTrace);
      }
    }

    await this.saveProfile({
      ...baseProfile,
      itemOverrides: nextItemOverrides,
      traceOverrides: nextTraceOverrides,
      addedItems: Array.from(nextAddedMap.values()),
      addedTraces: Array.from(nextAddedTraceMap.values()),
    });

    // Restore inline audio clips from audioManifest if present
    if (Array.isArray(bundle.audioManifest)) {
      const audioToSave: Array<{
        learningItemId: string;
        blob: Blob;
        fileName: string;
        source: AudioAssetSource;
      }> = [];
      for (const entry of bundle.audioManifest) {
        if (entry.dataUrl && entry.dataUrl.startsWith('data:')) {
          const blob = dataUrlToBlob(entry.dataUrl);
          audioToSave.push({
            learningItemId: entry.learningItemId,
            blob,
            fileName: entry.fileName,
            source: entry.source === 'recording' ? 'recording' : 'dropped_file',
          });
        }
      }
      if (audioToSave.length > 0) {
        await this.bulkSaveAudioAssets(targetProfileId, audioToSave);
      }
    }

    return {
      profiles: await this.getAllProfiles(),
      activeProfileId: targetProfileId,
      audioAssets: await this.getAllAudioAssets(),
    };
  }
}

export const curriculumRepository = new CurriculumRepository();
