import { LanguageCode, LearningItem } from '../types/curriculum';
import {
  buildUrduAlphabetStatement,
  ensureSpelledUrduAlphabetPrompt,
} from '../data/urduPhonics';

class AudioPlaybackService {
  private audioCtx: AudioContext | null = null;
  private activeHtmlAudio: HTMLAudioElement | null = null;
  private soundEnabled = true;
  private profileAudioUrlResolver: ((itemId: string) => string | undefined) | null = null;

  setProfileAudioResolver(resolver: ((itemId: string) => string | undefined) | null): void {
    this.profileAudioUrlResolver = resolver;
  }

  setSoundEnabled(enabled: boolean): void {
    this.soundEnabled = enabled;
    if (!enabled) {
      this.stopAll();
    }
  }

  private getAudioContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.audioCtx) {
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (Ctx) {
        this.audioCtx = new Ctx();
      }
    }
    if (this.audioCtx && this.audioCtx.state === 'suspended') {
      this.audioCtx.resume().catch(() => {});
    }
    return this.audioCtx;
  }

  stopAll(): void {
    if (this.activeHtmlAudio) {
      this.activeHtmlAudio.pause();
      this.activeHtmlAudio.currentTime = 0;
      this.activeHtmlAudio = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  }

  /**
   * Plays a learning item's pronunciation:
   * 1. Active Profile's IndexedDB AudioAssetRecord (Blob ObjectURL)
   * 2. Custom uploaded offline audio clip (Data URL on LearningItem)
   * 3. Reachable HTTP/Data asset path
   * 4. Browser Web Speech API (en-US / ur-PK)
   */
  async playLearningItem(item: LearningItem): Promise<void> {
    if (!this.soundEnabled) return;
    this.stopAll();

    const profileUrl = this.profileAudioUrlResolver?.(item.id);
    if (profileUrl) {
      const played = await this.playAudioUrl(profileUrl);
      if (played) return;
    }

    if (item.customAudioDataUrl) {
      const played = await this.playAudioUrl(item.customAudioDataUrl);
      if (played) return;
    }

    if (
      item.audioAssetPath &&
      (item.audioAssetPath.startsWith('http') || item.audioAssetPath.startsWith('data:'))
    ) {
      const played = await this.playAudioUrl(item.audioAssetPath);
      if (played) return;
    }

    const spoken =
      item.language === 'ur' && item.moduleType === 'alphabet'
        ? ensureSpelledUrduAlphabetPrompt(item.symbol, item.label, item.phonicsPrompt)
        : item.phonicsPrompt || item.label;
    this.speakText(spoken, item.language);
  }

  /**
   * Spoken audio prompt specifically for Tracing Studio:
   * Checks profile audio / uploaded audio on the traced item first, then speaks:
   *   - Urdu Alphabet: "<LetterName>! <LetterName> سے بنتا ہے <Word>۔"
   *   - English Alphabet: "<Letter> is for <Word>"
   *   - Words & Counting: phonicsPrompt or label
   */
  async playTracingPrompt(item: LearningItem, linkedWord?: LearningItem): Promise<void> {
    if (!this.soundEnabled) return;
    this.stopAll();

    const profileUrl = this.profileAudioUrlResolver?.(item.id);
    if (profileUrl) {
      const played = await this.playAudioUrl(profileUrl);
      if (played) return;
    }

    if (item.customAudioDataUrl) {
      const played = await this.playAudioUrl(item.customAudioDataUrl);
      if (played) return;
    }

    if (
      item.audioAssetPath &&
      (item.audioAssetPath.startsWith('http') || item.audioAssetPath.startsWith('data:'))
    ) {
      const played = await this.playAudioUrl(item.audioAssetPath);
      if (played) return;
    }

    if (item.moduleType === 'alphabet') {
      if (item.language === 'ur') {
        const prompt =
          linkedWord && linkedWord.label && linkedWord.label !== item.label
            ? buildUrduAlphabetStatement(item.symbol, linkedWord.label)
            : ensureSpelledUrduAlphabetPrompt(item.symbol, item.label, item.phonicsPrompt);
        this.speakText(prompt, 'ur');
        return;
      }
      if (linkedWord) {
        this.speakText(`${item.symbol} is for ${linkedWord.label}`, 'en');
        return;
      }
    }

    this.speakText(item.phonicsPrompt || item.label, item.language);
  }

  async playBlob(blob: Blob): Promise<boolean> {
    this.stopAll();
    const url = URL.createObjectURL(blob);
    try {
      const ok = await this.playAudioUrl(url);
      return ok;
    } finally {
      window.setTimeout(() => URL.revokeObjectURL(url), 10000);
    }
  }

  private playAudioUrl(url: string): Promise<boolean> {
    return new Promise((resolve) => {
      try {
        const audio = new Audio(url);
        this.activeHtmlAudio = audio;
        audio.onended = () => resolve(true);
        audio.onerror = () => resolve(false);
        const promise = audio.play();
        if (promise) {
          promise.then(() => resolve(true)).catch(() => resolve(false));
        } else {
          resolve(true);
        }
      } catch {
        resolve(false);
      }
    });
  }

  speakText(text: string, language: LanguageCode): void {
    if (!this.soundEnabled || typeof window === 'undefined' || !('speechSynthesis' in window)) {
      return;
    }
    try {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      const voices = window.speechSynthesis.getVoices();
      const targetPrefix = language === 'ur' ? 'ur' : 'en';
      const preferredVoice =
        voices.find((v) => v.lang.toLowerCase().startsWith(language === 'ur' ? 'ur-pk' : 'en-us')) ||
        voices.find((v) => v.lang.toLowerCase().startsWith(targetPrefix));

      if (preferredVoice) {
        utterance.voice = preferredVoice;
      }
      utterance.lang = language === 'ur' ? 'ur-PK' : 'en-US';
      utterance.rate = language === 'ur' ? 0.82 : 0.86;
      utterance.pitch = 1.05;
      window.speechSynthesis.speak(utterance);
    } catch {
      // Fallback gracefully if speech synthesis is blocked
    }
  }

  playWoodTap(pitchStep = 0): void {
    if (!this.soundEnabled) return;
    const ctx = this.getAudioContext();
    if (!ctx) return;
    const pentatonic = [329.63, 369.99, 440.0, 493.88, 554.37, 659.25, 739.99, 880.0];
    const freq = pentatonic[Math.abs(pitchStep) % pentatonic.length];
    this.playMarimbaNote(ctx, freq, ctx.currentTime, 0.16, 0.14);
  }

  /**
   * Tactile "pop" chime for Urdu nuqtas & English i/j dots.
   */
  playDotPop(): void {
    if (!this.soundEnabled) return;
    const ctx = this.getAudioContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(980, now + 0.085);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(0.16, now + 0.014);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.15);
  }

  /**
   * Soft rising marimba tick played at progress milestones while sliding the Track arrow puck.
   */
  playPuckTick(progress = 0): void {
    if (!this.soundEnabled) return;
    const ctx = this.getAudioContext();
    if (!ctx) return;
    const clamped = Math.max(0, Math.min(1, progress));
    const freq = 392 + clamped * 330;
    this.playMarimbaNote(ctx, freq, ctx.currentTime, 0.085, 0.07);
  }

  /**
   * Gentle themed tactile cue played when tapping animated Montessori scene illustrations.
   */
  playVisualEffectCue(visualKey: string): void {
    if (!this.soundEnabled) return;
    const ctx = this.getAudioContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const warmKeys = new Set(['sun', 'star', 'moon', 'rainbow', 'flower', 'butterfly']);
    if (warmKeys.has(visualKey)) {
      this.playMarimbaNote(ctx, 587.33, now, 0.16, 0.09);
      this.playMarimbaNote(ctx, 783.99, now + 0.06, 0.18, 0.08);
    } else {
      this.playMarimbaNote(ctx, 440.0, now, 0.14, 0.11);
      this.playMarimbaNote(ctx, 554.37, now + 0.05, 0.14, 0.08);
    }
  }

  playStrokeSuccess(strokeIndex = 0): void {
    if (!this.soundEnabled) return;
    const ctx = this.getAudioContext();
    if (!ctx) return;
    const baseNotes = [440, 493.88, 554.37, 659.25, 739.99];
    const freq = baseNotes[strokeIndex % baseNotes.length];
    const now = ctx.currentTime;
    this.playMarimbaNote(ctx, freq, now, 0.22, 0.16);
    this.playMarimbaNote(ctx, freq * 1.25, now + 0.08, 0.24, 0.12);
  }

  playCelebration(): void {
    if (!this.soundEnabled) return;
    const ctx = this.getAudioContext();
    if (!ctx) return;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    const now = ctx.currentTime;
    notes.forEach((freq, idx) => {
      this.playMarimbaNote(ctx, freq, now + idx * 0.09, 0.34, 0.14);
    });
  }

  playGentleNudge(): void {
    if (!this.soundEnabled) return;
    const ctx = this.getAudioContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.playMarimbaNote(ctx, 261.63, now, 0.16, 0.09);
  }

  private playMarimbaNote(
    ctx: AudioContext,
    freq: number,
    startTime: number,
    duration: number,
    gainPeak: number
  ): void {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, startTime);

    gain.gain.setValueAtTime(0.001, startTime);
    gain.gain.exponentialRampToValueAtTime(gainPeak, startTime + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, startTime + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.02);
  }
}

export const audioService = new AudioPlaybackService();

export function guessAudioExtension(mimeType: string, fileName?: string): string {
  if (fileName && fileName.includes('.')) {
    const ext = fileName.split('.').pop()?.toLowerCase();
    if (ext && /^[a-z0-9]{2,5}$/.test(ext)) return ext;
  }
  const lower = mimeType.toLowerCase();
  if (lower.includes('mpeg') || lower.includes('mp3')) return 'mp3';
  if (lower.includes('wav')) return 'wav';
  if (lower.includes('ogg')) return 'ogg';
  if (lower.includes('mp4') || lower.includes('m4a')) return 'm4a';
  if (lower.includes('webm')) return 'webm';
  return 'webm';
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error('Failed to encode audio blob'));
    reader.readAsDataURL(blob);
  });
}

export function dataUrlToBlob(dataUrl: string): Blob {
  const [header, base64] = dataUrl.split(',');
  const mimeMatch = header?.match(/data:([^;]+)/);
  const mimeType = mimeMatch ? mimeMatch[1] : 'audio/webm';
  const binary = atob(base64 ?? '');
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}

export function measureAudioDurationMs(blob: Blob): Promise<number> {
  return new Promise((resolve) => {
    if (typeof window === 'undefined') {
      resolve(0);
      return;
    }
    const url = URL.createObjectURL(blob);
    const audio = new Audio();
    const cleanup = () => URL.revokeObjectURL(url);
    audio.preload = 'metadata';
    audio.onloadedmetadata = () => {
      const ms = Number.isFinite(audio.duration) ? Math.round(audio.duration * 1000) : 0;
      cleanup();
      resolve(ms);
    };
    audio.onerror = () => {
      cleanup();
      resolve(0);
    };
    audio.src = url;
  });
}

function normalizeToken(val: string): string {
  return val
    .toLowerCase()
    .replace(/\.[^/.]+$/, '')
    .replace(/[\s_]+/g, '-')
    .replace(/[^a-z0-9-\u0600-\u06FF]/g, '')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

export function matchAudioFilenameToItem(
  fileName: string,
  items: LearningItem[]
): { itemId: string | null; confidence: 'exact' | 'slug' | 'label' | 'unmatched' } {
  const baseNoExt = fileName.replace(/\.[^/.]+$/, '');
  const lowerNoExt = baseNoExt.toLowerCase();
  const normalized = normalizeToken(fileName);

  // 1. Exact ID match (case-insensitive)
  for (const item of items) {
    if (item.id.toLowerCase() === lowerNoExt) {
      return { itemId: item.id, confidence: 'exact' };
    }
  }

  // 2. Normalized ID match (e.g. en_alpha_a.mp3 -> en-alpha-A, ur_word_saib -> ur-word-saib)
  for (const item of items) {
    if (normalizeToken(item.id) === normalized) {
      return { itemId: item.id, confidence: 'slug' };
    }
  }

  // 3. Match by audioAssetPath filename stem
  for (const item of items) {
    if (item.audioAssetPath) {
      const stem = item.audioAssetPath.split('/').pop() ?? '';
      if (normalizeToken(stem) === normalized) {
        return { itemId: item.id, confidence: 'slug' };
      }
    }
  }

  // 4. Match by normalized label or transliteration word (only if unique)
  const labelMatches = items.filter((item) => {
    const labelNorm = normalizeToken(item.label);
    const glossNorm = item.bilingualGloss ? normalizeToken(item.bilingualGloss) : '';
    const translitFirst = item.transliteration
      ? normalizeToken(item.transliteration.split(/[\s(—-]+/)[0] ?? '')
      : '';
    return (
      (labelNorm && labelNorm === normalized) ||
      (glossNorm && glossNorm === normalized) ||
      (translitFirst && translitFirst === normalized)
    );
  });

  if (labelMatches.length === 1) {
    return { itemId: labelMatches[0].id, confidence: 'label' };
  }

  return { itemId: null, confidence: 'unmatched' };
}
