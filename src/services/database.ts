import Dexie, { type EntityTable } from 'dexie';
import {
  AppSettings,
  AudioAssetRecord,
  CurriculumProfile,
  LearningItem,
  TracePath,
} from '../types/curriculum';

const DB_NAME = 'AlifAbacusOfflineDB';

export const STORES = {
  LEARNING_ITEMS: 'learning_items',
  TRACE_PATHS: 'trace_paths',
  APP_SETTINGS: 'app_settings',
  CURRICULUM_PROFILES: 'curriculum_profiles',
  AUDIO_ASSETS: 'audio_assets',
} as const;

export type StoreName = (typeof STORES)[keyof typeof STORES];

export interface LocalDatabaseAdapter {
  getAll<T>(storeName: StoreName): Promise<T[]>;
  getById<T>(storeName: StoreName, id: string): Promise<T | undefined>;
  put<T extends { id: string }>(storeName: StoreName, value: T): Promise<void>;
  bulkPut<T extends { id: string }>(storeName: StoreName, values: T[]): Promise<void>;
  delete(storeName: StoreName, id: string): Promise<void>;
  clear(storeName: StoreName): Promise<void>;
}

class MemoryFallbackAdapter implements LocalDatabaseAdapter {
  private stores: Record<StoreName, Map<string, unknown>> = {
    [STORES.LEARNING_ITEMS]: new Map(),
    [STORES.TRACE_PATHS]: new Map(),
    [STORES.APP_SETTINGS]: new Map(),
    [STORES.CURRICULUM_PROFILES]: new Map(),
    [STORES.AUDIO_ASSETS]: new Map(),
  };

  async getAll<T>(storeName: StoreName): Promise<T[]> {
    return Array.from(this.stores[storeName].values()) as T[];
  }

  async getById<T>(storeName: StoreName, id: string): Promise<T | undefined> {
    return this.stores[storeName].get(id) as T | undefined;
  }

  async put<T extends { id: string }>(storeName: StoreName, value: T): Promise<void> {
    this.stores[storeName].set(value.id, value);
  }

  async bulkPut<T extends { id: string }>(storeName: StoreName, values: T[]): Promise<void> {
    for (const v of values) {
      this.stores[storeName].set(v.id, v);
    }
  }

  async delete(storeName: StoreName, id: string): Promise<void> {
    this.stores[storeName].delete(id);
  }

  async clear(storeName: StoreName): Promise<void> {
    this.stores[storeName].clear();
  }
}

class AlifStudioDexieDB extends Dexie {
  learning_items!: EntityTable<LearningItem, 'id'>;
  trace_paths!: EntityTable<TracePath, 'id'>;
  app_settings!: EntityTable<AppSettings, 'id'>;
  curriculum_profiles!: EntityTable<CurriculumProfile, 'id'>;
  audio_assets!: EntityTable<AudioAssetRecord, 'id'>;

  constructor() {
    super(DB_NAME);
    this.version(1).stores({
      learning_items: 'id, language, moduleType, sortOrder',
      trace_paths: 'id, learningItemId',
      app_settings: 'id',
    });
    this.version(2).stores({
      learning_items: 'id, language, moduleType, sortOrder',
      trace_paths: 'id, learningItemId',
      app_settings: 'id',
      curriculum_profiles: 'id, updatedAt',
      audio_assets: 'id, profileId, learningItemId',
    });
  }
}

class DexieDatabaseAdapter implements LocalDatabaseAdapter {
  private db: AlifStudioDexieDB | null = null;
  private fallback: MemoryFallbackAdapter | null = null;

  private getDb(): AlifStudioDexieDB {
    if (!this.db) {
      this.db = new AlifStudioDexieDB();
    }
    return this.db;
  }

  private async runWithFallback<T>(
    op: (db: AlifStudioDexieDB) => Promise<T>,
    memOp: (mem: MemoryFallbackAdapter) => Promise<T>
  ): Promise<T> {
    if (this.fallback) {
      return memOp(this.fallback);
    }
    try {
      const db = this.getDb();
      if (!db.isOpen()) {
        await db.open();
      }
      return await op(db);
    } catch {
      this.fallback = new MemoryFallbackAdapter();
      return memOp(this.fallback);
    }
  }

  async getAll<T>(storeName: StoreName): Promise<T[]> {
    return this.runWithFallback(
      async (db) => {
        const table = db.table<T, string>(storeName);
        return table.toArray();
      },
      (mem) => mem.getAll<T>(storeName)
    );
  }

  async getById<T>(storeName: StoreName, id: string): Promise<T | undefined> {
    return this.runWithFallback(
      async (db) => {
        const table = db.table<T, string>(storeName);
        return table.get(id);
      },
      (mem) => mem.getById<T>(storeName, id)
    );
  }

  async put<T extends { id: string }>(storeName: StoreName, value: T): Promise<void> {
    await this.runWithFallback(
      async (db) => {
        const table = db.table<T, string>(storeName);
        await table.put(value);
      },
      (mem) => mem.put(storeName, value)
    );
  }

  async bulkPut<T extends { id: string }>(storeName: StoreName, values: T[]): Promise<void> {
    await this.runWithFallback(
      async (db) => {
        const table = db.table<T, string>(storeName);
        await table.bulkPut(values);
      },
      (mem) => mem.bulkPut(storeName, values)
    );
  }

  async delete(storeName: StoreName, id: string): Promise<void> {
    await this.runWithFallback(
      async (db) => {
        const table = db.table<unknown, string>(storeName);
        await table.delete(id);
      },
      (mem) => mem.delete(storeName, id)
    );
  }

  async clear(storeName: StoreName): Promise<void> {
    await this.runWithFallback(
      async (db) => {
        const table = db.table<unknown, string>(storeName);
        await table.clear();
      },
      (mem) => mem.clear(storeName)
    );
  }
}

export const localDb: LocalDatabaseAdapter = new DexieDatabaseAdapter();

export const DEFAULT_PROFILE_STROKE_WIDTH = 0.052;
export const DEFAULT_PROFILE_HIT_TOLERANCE = 0.155;

export const DEFAULT_SETTINGS: AppSettings = {
  id: 'singleton',
  adminPin: '1234',
  preferredLanguage: 'en',
  soundEnabled: true,
  guideOpacity: 0.28,
  handedness: 'right',
  tracingStage: 'track',
  strokeWidthPreset: 'medium',
  kidTemplate: 'tiles',
  animationStyle: 'gentle',
  controlsLocked: false,
  hasCompletedLauncher: false,
  seedVersion: 3,
  activeProfileId: 'default-custom',
};

export interface DatabaseSnapshot {
  items: LearningItem[];
  traces: TracePath[];
  settings: AppSettings;
}
