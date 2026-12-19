export type LanguageCode = 'en' | 'ur';

export type DisplayLanguageMode = 'en' | 'ur' | 'bilingual';

export type ModuleType = 'alphabet' | 'word' | 'counting';

export type WordThemeCategory = 'animals' | 'fruits' | 'nature' | 'home';

export type ChildView = 'home' | 'learn' | 'trace' | 'count';

export type KidTemplateId = 'tiles' | 'storybook' | 'toddler';

export type TracingStage = 'track' | 'corridor' | 'freehand';

export type StrokeWidthPreset = 'thin' | 'medium' | 'bold';

export type CanvasAspectMode = 'square' | 'wide';

export type CanvasAspectRatio = '1:1' | '4:3' | '16:9';

export type TraceCurveMode = 'catmull-rom' | 'linear';

export type ThemeId =
  | 'montessori-wood'
  | 'low-glare-night'
  | 'meadow-sky'
  | 'high-contrast'
  | 'sunny-mango'
  | 'berry-blossom'
  | 'ocean-reef'
  | 'emerald-jungle'
  | 'aurora-arcade';

export type AnimationStyleId = 'calm' | 'gentle' | 'playful' | 'lively';

export interface NormalizedPoint {
  x: number; // 0..1 relative to trace canvas aspect box
  y: number; // 0..1 relative to trace canvas aspect box
  corner?: boolean; // True for a sharp bend / cusp vertex (breaks curve smoothing cleanly)
}

export interface TraceStroke {
  id: string;
  strokeIndex: number; // 0-based writing order
  points: NormalizedPoint[];
  directionHint?: string;
  isDot?: boolean; // True for Urdu nuqtas and English i/j dots
}

export interface TracePath {
  id: string;
  learningItemId: string;
  language: LanguageCode;
  guideText: string;
  fontFamily: string;
  guideScale: number; // 0.5..1.4 multiplier for background guide
  canvasAspect?: CanvasAspectRatio | CanvasAspectMode; // Unified aspect ratio ('1:1'|'4:3'|'16:9' or legacy 'square'|'wide')
  previewZoom?: number; // Saved camera magnification (0.5..6.0) synced with Child Preview
  previewPan?: NormalizedPoint; // Saved normalized pan offset relative to canvas center (0, 0)
  strokeWidth?: number; // Optional per-item normalized stroke width override (e.g. 0.038..0.085)
  hitTolerance?: number; // Optional per-item hit tolerance override (e.g. 0.10..0.24)
  curveMode?: TraceCurveMode; // 'catmull-rom' (default) or 'linear'
  strokes: TraceStroke[];
  updatedAt: string;
}

export interface LearningItem {
  id: string;
  language: LanguageCode;
  moduleType: ModuleType;
  symbol: string; // e.g. "A", "ا", "5"
  secondarySymbol?: string; // e.g. "a", "۵"
  label: string; // e.g. "Apple", "انار", "Five"
  bilingualGloss?: string; // e.g. "Pomegranate" for Urdu items or "سیب" for English
  transliteration?: string; // e.g. "Alif — Anaar"
  phonicsPrompt: string; // Spoken text for Web Speech fallback
  themeCategory?: WordThemeCategory; // Everyday theme for Early Words
  linkedLetter?: string; // Starting or featured letter for dynamic Alphabet -> Word filtering
  letterBreakdown?: string[]; // Ordered constituent letters for word decomposition
  numericValue?: number; // 1..10 for counting items
  visualKey: string; // Maps to built-in Montessori illustration SVG
  customImageDataUrl?: string; // Optional user-uploaded image data URL
  audioAssetPath?: string; // Optional static/asset path reference for Flutter/Web
  customAudioDataUrl?: string; // Optional user-uploaded offline audio data URL
  fontFamilyOverride?: string; // e.g. "'Jameel Noori Nastaliq', 'Noto Nastaliq Urdu', serif"
  accentTone?: 'cedar' | 'sage' | 'cobalt' | 'ochre';
  sortOrder: number;
  isActive: boolean;
  updatedAt: string;
}

export interface CurriculumProfile {
  id: string;
  name: string;
  version: string;
  description: string;
  isBaseSeed?: boolean;
  defaultStrokeWidth: number; // Normalized width ratio (e.g. 0.052)
  defaultHitTolerance: number; // Normalized checkpoint tolerance (e.g. 0.155)
  itemOverrides: Record<string, Partial<LearningItem>>;
  traceOverrides: Record<string, TracePath>;
  addedItems: LearningItem[];
  addedTraces: TracePath[];
  deletedItemIds: string[];
  createdAt: string;
  updatedAt: string;
}

export type AudioAssetSource = 'recording' | 'dropped_file' | 'live_capture' | 'ai_tts';

export interface AudioAssetRecord {
  id: string; // `${profileId}::${learningItemId}`
  profileId: string;
  learningItemId: string;
  fileName: string;
  mimeType: string;
  durationMs: number;
  source: AudioAssetSource;
  assetPath: string; // e.g. "assets/audio/default-custom/en-alpha-A.webm"
  blob: Blob;
  updatedAt: string;
}

export interface AudioManifestEntry {
  learningItemId: string;
  fileName: string;
  assetPath: string;
  mimeType: string;
  durationMs: number;
  source: AudioAssetSource | 'seed_path';
  dataUrl?: string; // Included only when exporting self-contained inline audio bundles
}

export interface ProfileExportMetadata {
  id: string;
  name: string;
  version: string;
  description: string;
  baseSeedVersion: number;
  defaultStrokeWidth: number;
  defaultHitTolerance: number;
}

export interface AppSettings {
  id: 'singleton';
  adminPin: string;
  preferredLanguage: DisplayLanguageMode;
  soundEnabled: boolean;
  guideOpacity: number; // 0.15..0.55
  handedness: 'right' | 'left';
  tracingStage?: TracingStage;
  strokeWidthPreset?: StrokeWidthPreset;
  kidTemplate?: KidTemplateId;
  animationStyle?: AnimationStyleId;
  controlsLocked?: boolean;
  hasCompletedLauncher?: boolean;
  seedVersion: number;
  activeProfileId?: string;
}

export interface ExportBundle {
  schemaVersion: string;
  exportedAt: string;
  appName: string;
  driftCompatible: boolean;
  profile?: ProfileExportMetadata;
  audioManifest?: AudioManifestEntry[];
  learningItems: LearningItem[];
  tracePaths: TracePath[];
}

export interface TraceSaveStatus {
  state: 'idle' | 'saving' | 'saved' | 'error';
  lastSavedAt?: string;
}

