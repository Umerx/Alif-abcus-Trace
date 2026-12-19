import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Edit3,
  Loader2,
  Mic,
  Play,
  Radio,
  RefreshCw,
  RotateCcw,
  SkipForward,
  Sparkles,
  Square,
  Trash2,
  Volume2,
  Wand2,
} from 'lucide-react';
import {
  AudioAssetRecord,
  AudioAssetSource,
  CurriculumProfile,
  LearningItem,
} from '../../types/curriculum';
import { audioService } from '../../services/audioService';
import {
  buildUrduAlphabetStatement,
  detectUrduVerbForm,
  DIALOGUE_SCRIPT_PRESETS,
  ensureSpelledUrduAlphabetPrompt,
  parseBulkDialogueLines,
  URDU_VERB_PHRASES,
  UrduVerbForm,
} from '../../data/urduPhonics';

interface VoiceOption {
  id: string;
  display_name: string;
  gender?: string;
  description?: string;
}

interface Props {
  activeProfile: CurriculumProfile;
  isReadOnly: boolean;
  filteredItems: LearningItem[];
  audioAssetMap: Map<string, AudioAssetRecord>;
  onSaveAudioAsset: (
    itemId: string,
    blob: Blob,
    fileName: string,
    source: AudioAssetSource
  ) => Promise<void>;
  onDeleteAudioAsset: (itemId: string) => Promise<void>;
  onUpdateItem: (nextItem: LearningItem) => Promise<void>;
  onBatchUpdatePrompts: (
    updates: Array<{ itemId: string; phonicsPrompt: string }>
  ) => Promise<void>;
}

type GeminiAudioSubMode = 'live' | 'tts';
type PromptSourceMode =
  | 'phonics'
  | 'symbol_label'
  | 'label_only'
  | 'custom_rows'
  | 'bulk_paste';
type TtsModelTier = 'lite' | 'design';

interface UrduVoicePersona {
  id: string;
  label: string;
  recommendedVoice: string;
  modelTier: TtsModelTier;
  stylePrompt: string;
  summary: string;
}

const URDU_VOICE_PERSONAS: UrduVoicePersona[] = [
  {
    id: 'ustani_teacher',
    label: 'Ustani Ji · Montessori Teacher',
    recommendedVoice: 'Kore',
    modelTier: 'lite',
    stylePrompt:
      'Warm, gentle female Pakistani Urdu Montessori teacher (Ustani Ji) speaking standard ur-PK Urdu cleanly, always pronouncing full Urdu Harf names (Alif, Bay, Pay, Jeem) followed naturally by "se banta hai" statements slowly for ages 3 to 6.',
    summary: 'Slow, warm classroom Nastaliq pronunciation (Kore)',
  },
  {
    id: 'dadi_storyteller',
    label: 'Dadi / Nana · Storyteller',
    recommendedVoice: 'Aoede',
    modelTier: 'lite',
    stylePrompt:
      'Affectionate, melodic Urdu elder storyteller speaking ur-PK Urdu with warm rhythm, reading each Urdu letter name clearly before its full sentence for young children.',
    summary: 'Gentle, rhythmic bedtime storytelling cadence (Aoede)',
  },
  {
    id: 'phonics_coach',
    label: 'Haroof & Nuqta Coach',
    recommendedVoice: 'Puck',
    modelTier: 'lite',
    stylePrompt:
      'Crisp, articulate Urdu Qaida educator pronouncing exact full Haroof-e-Tahajji letter names (Alif, Bay, Pay, Ttay) and complete "se banta hai" teaching sentences clearly in standard ur-PK Urdu.',
    summary: 'Crisp Haroof-e-Tahajji letter-name clarity (Puck)',
  },
  {
    id: 'child_companion',
    label: 'Friendly Child-Safe Companion',
    recommendedVoice: 'Zephyr',
    modelTier: 'lite',
    stylePrompt:
      'Bright, patient, soft-spoken Urdu learning companion speaking encouraging, easy-to-repeat ur-PK Urdu letter names and short Qaida sentences for preschoolers.',
    summary: 'Bright, encouraging preschool voice (Zephyr)',
  },
  {
    id: 'custom_urdu_design',
    label: 'Custom Urdu Voice Design (Flash TTS)',
    recommendedVoice: 'Charon',
    modelTier: 'design',
    stylePrompt:
      'Calm, resonant Pakistani Urdu educator pronouncing full Harf names (Alif, Bay, Pay) followed by natural Qaida sentences slowly and clearly with regional warmth for early learners.',
    summary: 'Editable custom persona direction via gemini-3.8-flash-tts',
  },
];

const DEFAULT_VOICES: VoiceOption[] = [
  { id: 'Kore', display_name: 'Kore', gender: 'female', description: 'Clear, warm teaching voice' },
  { id: 'Zephyr', display_name: 'Zephyr', gender: 'female', description: 'Bright, friendly child-safe voice' },
  { id: 'Puck', display_name: 'Puck', gender: 'male', description: 'Lively, expressive narrator' },
  { id: 'Charon', display_name: 'Charon', gender: 'male', description: 'Calm, steady studio voice' },
  { id: 'Fenrir', display_name: 'Fenrir', gender: 'male', description: 'Articulate storytelling voice' },
  { id: 'Aoede', display_name: 'Aoede', gender: 'female', description: 'Gentle, rhythmic educator voice' },
];

// ============================================================================
// PCM <-> BASE64 & WAV ENCODING HELPERS
// ============================================================================
function float32ToInt16(input: Float32Array): Int16Array {
  const out = new Int16Array(input.length);
  for (let i = 0; i < input.length; i++) {
    const s = Math.max(-1, Math.min(1, input[i]));
    out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  return out;
}

function int16ToBase64(pcm: Int16Array): string {
  const bytes = new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64ToUint8Array(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function encodeInt16ChunksToWavBlob(chunks: Int16Array[], sampleRate = 16000): Blob | null {
  const totalSamples = chunks.reduce((sum, c) => sum + c.length, 0);
  if (totalSamples < Math.round(sampleRate * 0.15)) {
    return null;
  }

  // Flatten and gently trim leading/trailing dead silence
  const merged = new Int16Array(totalSamples);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.length;
  }

  const threshold = 320;
  let start = 0;
  let end = merged.length - 1;
  while (start < end && Math.abs(merged[start]) < threshold) start++;
  while (end > start && Math.abs(merged[end]) < threshold) end--;

  // Add 180ms padding around detected speech if voice was present
  const pad = Math.round(sampleRate * 0.18);
  const hasVoice = end - start > Math.round(sampleRate * 0.1);
  const sliceStart = hasVoice ? Math.max(0, start - pad) : 0;
  const sliceEnd = hasVoice ? Math.min(merged.length, end + pad) : merged.length;
  const trimmed = merged.subarray(sliceStart, sliceEnd);

  const dataByteLen = trimmed.length * 2;
  const buffer = new ArrayBuffer(44 + dataByteLen);
  const view = new DataView(buffer);

  const writeStr = (pos: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(pos + i, s.charCodeAt(i));
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataByteLen, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // Linear PCM
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // Byte rate
  view.setUint16(32, 2, true); // Block align
  view.setUint16(34, 16, true); // Bits per sample
  writeStr(36, 'data');
  view.setUint32(40, dataByteLen, true);

  let writeOffset = 44;
  for (let i = 0; i < trimmed.length; i++) {
    view.setInt16(writeOffset, trimmed[i], true);
    writeOffset += 2;
  }

  return new Blob([buffer], { type: 'audio/wav' });
}

function buildItemSpeechText(
  item: LearningItem,
  mode: PromptSourceMode,
  draftPrompts?: Record<string, string>
): string {
  if (mode === 'custom_rows' || mode === 'bulk_paste') {
    const draft = draftPrompts?.[item.id]?.trim();
    if (draft) return draft;
  }
  if (mode === 'label_only') {
    return item.label || item.symbol;
  }
  if (mode === 'symbol_label') {
    if (item.language === 'ur' && item.moduleType === 'alphabet') {
      return buildUrduAlphabetStatement(item.symbol, item.label);
    }
    return item.symbol === item.label ? item.label : `${item.symbol}. ${item.label}`;
  }
  if (item.language === 'ur' && item.moduleType === 'alphabet') {
    return ensureSpelledUrduAlphabetPrompt(item.symbol, item.label, item.phonicsPrompt);
  }
  return item.phonicsPrompt || item.label || item.symbol;
}

export const GeminiAudioBatchPanel: React.FC<Props> = ({
  activeProfile,
  isReadOnly,
  filteredItems,
  audioAssetMap,
  onSaveAudioAsset,
  onDeleteAudioAsset,
  onUpdateItem,
  onBatchUpdatePrompts,
}) => {
  const [mode, setMode] = useState<GeminiAudioSubMode>('live');
  const [voices, setVoices] = useState<VoiceOption[]>(DEFAULT_VOICES);
  const [selectedVoice, setSelectedVoice] = useState<string>('Zephyr');
  const [ttsVoice, setTtsVoice] = useState<string>('Kore');
  const [ttsStyle, setTtsStyle] = useState<string>(
    'Warm, gentle Montessori teacher speaking English slowly and clearly for ages 3 to 6.'
  );
  const [urduPersonaId, setUrduPersonaId] = useState<string>(URDU_VOICE_PERSONAS[0].id);
  const [urduVoice, setUrduVoice] = useState<string>(URDU_VOICE_PERSONAS[0].recommendedVoice);
  const [urduStyle, setUrduStyle] = useState<string>(URDU_VOICE_PERSONAS[0].stylePrompt);
  const [urduModelTier, setUrduModelTier] = useState<TtsModelTier>(
    URDU_VOICE_PERSONAS[0].modelTier
  );
  const [promptSource, setPromptSource] = useState<PromptSourceMode>('phonics');
  const [overwriteExisting, setOverwriteExisting] = useState(false);
  const [serverStatus, setServerStatus] = useState<
    'checking' | 'connected' | 'missing_key' | 'offline'
  >('checking');

  // Custom Dialogue, Row Verb Switcher & Bulk Paste State
  const [selectedItemIds, setSelectedItemIds] = useState<Set<string>>(() => new Set());
  const [expandedEditIds, setExpandedEditIds] = useState<Set<string>>(() => new Set());
  const [rowDraftPrompts, setRowDraftPrompts] = useState<Record<string, string>>({});
  const [savingPromptId, setSavingPromptId] = useState<string | null>(null);
  const [selectedPresetId, setSelectedPresetId] = useState<string>(
    DIALOGUE_SCRIPT_PRESETS[0].id
  );
  const [bulkPasteText, setBulkPasteText] = useState<string>('');
  const [isApplyingBatchPrompts, setIsApplyingBatchPrompts] = useState(false);
  const [dialogueNotice, setDialogueNotice] = useState<string | null>(null);

  // ============================================================================
  // LIVE VOICE CAPTURE STATE & REFS (Stale-closure safe)
  // ============================================================================
  const [liveQueueIdx, setLiveQueueIdx] = useState(0);
  const [liveStatus, setLiveStatus] = useState<'idle' | 'connecting' | 'connected'>('idle');
  const [liveError, setLiveError] = useState<string | null>(null);
  const [liveMicLevel, setLiveMicLevel] = useState(0);
  const [liveInputTranscript, setLiveInputTranscript] = useState('');
  const [liveOutputTranscript, setLiveOutputTranscript] = useState('');
  const [liveTakeSeconds, setLiveTakeSeconds] = useState(0);
  const [liveLastSavedNote, setLiveLastSavedNote] = useState<string | null>(null);
  const [isCaptureArmed, setIsCaptureArmed] = useState(true);

  const wsRef = useRef<WebSocket | null>(null);
  const inputCtxRef = useRef<AudioContext | null>(null);
  const outputCtxRef = useRef<AudioContext | null>(null);
  const nextPlayTimeRef = useRef<number>(0);
  const activeOutputSourcesRef = useRef<AudioBufferSourceNode[]>([]);
  const streamRef = useRef<MediaStream | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const takeChunksRef = useRef<Int16Array[]>([]);
  const isCaptureArmedRef = useRef<boolean>(true);
  isCaptureArmedRef.current = isCaptureArmed;

  const filteredItemsRef = useRef<LearningItem[]>(filteredItems);
  filteredItemsRef.current = filteredItems;
  const liveQueueIdxRef = useRef<number>(liveQueueIdx);
  liveQueueIdxRef.current = liveQueueIdx;

  // Keep queue index in bounds when subset changes
  useEffect(() => {
    if (filteredItems.length === 0) {
      setLiveQueueIdx(0);
    } else if (liveQueueIdx >= filteredItems.length) {
      setLiveQueueIdx(0);
    }
  }, [filteredItems.length, liveQueueIdx]);

  // Load Gemini server health and voice presets once
  useEffect(() => {
    let active = true;
    fetch('/api/gemini/health')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active) return;
        if (data && data.ok) {
          setServerStatus(data.configured ? 'connected' : 'missing_key');
        } else {
          setServerStatus('offline');
        }
      })
      .catch(() => {
        if (active) setServerStatus('offline');
      });

    fetch('/api/gemini/voices')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data || !Array.isArray(data.voices) || data.voices.length === 0) return;
        setVoices(data.voices);
      })
      .catch(() => {
        // Fallback voice presets remain active
      });
    return () => {
      active = false;
    };
  }, []);

  const stopOutputPlayback = useCallback(() => {
    for (const src of activeOutputSourcesRef.current) {
      try {
        src.stop();
      } catch {
        // ignore
      }
    }
    activeOutputSourcesRef.current = [];
    if (outputCtxRef.current) {
      nextPlayTimeRef.current = outputCtxRef.current.currentTime;
    }
  }, []);

  const scheduleModelPcmChunk = useCallback((base64Pcm: string) => {
    const ctx = outputCtxRef.current;
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    const bytes = base64ToUint8Array(base64Pcm);
    const sampleCount = Math.floor(bytes.byteLength / 2);
    if (sampleCount === 0) return;

    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const float32 = new Float32Array(sampleCount);
    for (let i = 0; i < sampleCount; i++) {
      float32[i] = view.getInt16(i * 2, true) / 32768;
    }

    const audioBuffer = ctx.createBuffer(1, sampleCount, 24000);
    audioBuffer.copyToChannel(float32, 0);

    const source = ctx.createBufferSource();
    source.buffer = audioBuffer;
    source.connect(ctx.destination);

    const now = ctx.currentTime;
    const startAt = Math.max(now + 0.015, nextPlayTimeRef.current);
    source.start(startAt);
    nextPlayTimeRef.current = startAt + audioBuffer.duration;
    activeOutputSourcesRef.current.push(source);
    source.onended = () => {
      activeOutputSourcesRef.current = activeOutputSourcesRef.current.filter((s) => s !== source);
    };
  }, []);

  const sendLiveContextUpdate = useCallback((idx: number, announce = true) => {
    const ws = wsRef.current;
    const list = filteredItemsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN || list.length === 0) return;
    const item = list[idx];
    if (!item) return;
    ws.send(
      JSON.stringify({
        type: 'contextUpdate',
        currentItem: {
          id: item.id,
          symbol: item.symbol,
          label: item.label,
          language: item.language,
          phonicsPrompt:
            item.language === 'ur' && item.moduleType === 'alphabet'
              ? ensureSpelledUrduAlphabetPrompt(item.symbol, item.label, item.phonicsPrompt)
              : item.phonicsPrompt,
          transliteration: item.transliteration,
        },
        position: { index: idx, total: list.length },
        announce,
      })
    );
  }, []);

  const clearTakeBuffer = useCallback(() => {
    takeChunksRef.current = [];
    setLiveTakeSeconds(0);
  }, []);

  const commitCurrentLiveTakeAndAdvance = useCallback(async () => {
    const list = filteredItemsRef.current;
    const idx = liveQueueIdxRef.current;
    const item = list[idx];
    if (!item || isReadOnly) return;

    const wavBlob = encodeInt16ChunksToWavBlob(takeChunksRef.current, 16000);
    clearTakeBuffer();

    if (wavBlob) {
      await onSaveAudioAsset(item.id, wavBlob, `${item.id}.wav`, 'live_capture');
      setLiveLastSavedNote(`Saved live take for ${item.symbol} (${item.id})`);
    } else {
      setLiveLastSavedNote(`Advanced past ${item.id} (no voice audio captured in buffer)`);
    }

    if (list.length > 0) {
      const nextIdx = (idx + 1) % list.length;
      setLiveQueueIdx(nextIdx);
      liveQueueIdxRef.current = nextIdx;
      setLiveInputTranscript('');
      sendLiveContextUpdate(nextIdx, true);
    }
  }, [isReadOnly, onSaveAudioAsset, clearTakeBuffer, sendLiveContextUpdate]);

  const stopLiveSession = useCallback(() => {
    if (processorRef.current) {
      try {
        processorRef.current.disconnect();
      } catch {
        // ignore
      }
      processorRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (inputCtxRef.current) {
      inputCtxRef.current.close().catch(() => {});
      inputCtxRef.current = null;
    }
    stopOutputPlayback();
    if (outputCtxRef.current) {
      outputCtxRef.current.close().catch(() => {});
      outputCtxRef.current = null;
    }
    if (wsRef.current) {
      try {
        if (wsRef.current.readyState === WebSocket.OPEN) {
          wsRef.current.send(JSON.stringify({ type: 'stop' }));
        }
        wsRef.current.close();
      } catch {
        // ignore
      }
      wsRef.current = null;
    }
    setLiveStatus('idle');
    setLiveMicLevel(0);
  }, [stopOutputPlayback]);

  useEffect(() => {
    return () => {
      stopLiveSession();
    };
  }, [stopLiveSession]);

  const startLiveSession = useCallback(async () => {
    if (isReadOnly) return;
    if (filteredItems.length === 0) {
      setLiveError('Select a subset with at least one curriculum item first.');
      return;
    }
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setLiveError('Microphone capture is not supported in this browser.');
      return;
    }

    stopLiveSession();
    setLiveError(null);
    setLiveInputTranscript('');
    setLiveOutputTranscript('');
    setLiveLastSavedNote(null);
    clearTakeBuffer();
    setLiveStatus('connecting');

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
        },
      });
      streamRef.current = stream;

      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) {
        throw new Error('Web Audio API is unavailable.');
      }

      // Live API strict rule: 16kHz input capture, 24kHz model output playback
      const inputCtx = new AudioCtx({ sampleRate: 16000 });
      const outputCtx = new AudioCtx({ sampleRate: 24000 });
      inputCtxRef.current = inputCtx;
      outputCtxRef.current = outputCtx;
      nextPlayTimeRef.current = outputCtx.currentTime;

      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${proto}//${window.location.host}/api/live-audio`);
      wsRef.current = ws;

      ws.onopen = () => {
        const idx = liveQueueIdxRef.current;
        const item = filteredItemsRef.current[idx];
        ws.send(
          JSON.stringify({
            type: 'start',
            voiceName: selectedVoice,
            currentItem: item
              ? {
                  id: item.id,
                  symbol: item.symbol,
                  label: item.label,
                  language: item.language,
                  phonicsPrompt:
                    item.language === 'ur' && item.moduleType === 'alphabet'
                      ? ensureSpelledUrduAlphabetPrompt(item.symbol, item.label, item.phonicsPrompt)
                      : item.phonicsPrompt,
                  transliteration: item.transliteration,
                }
              : undefined,
            position: { index: idx, total: filteredItemsRef.current.length },
          })
        );
      };

      ws.onmessage = (event) => {
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(String(event.data));
        } catch {
          return;
        }

        if (msg.type === 'ready') {
          setLiveStatus('connected');
          const source = inputCtx.createMediaStreamSource(stream);
          const processor = inputCtx.createScriptProcessor(4096, 1, 1);
          processorRef.current = processor;

          processor.onaudioprocess = (ev) => {
            const floatData = ev.inputBuffer.getChannelData(0);
            // Compute RMS mic meter
            let sumSq = 0;
            for (let i = 0; i < floatData.length; i++) {
              sumSq += floatData[i] * floatData[i];
            }
            const rms = Math.sqrt(sumSq / floatData.length);
            setLiveMicLevel(Math.min(1, rms * 5.2));

            const pcm16 = float32ToInt16(floatData);

            // Buffer clean spoken take locally (cap at 18s rolling buffer per card)
            if (isCaptureArmedRef.current) {
              takeChunksRef.current.push(pcm16);
              const maxChunks = Math.ceil((16000 * 18) / 4096);
              if (takeChunksRef.current.length > maxChunks) {
                takeChunksRef.current.shift();
              }
              const totalSamples = takeChunksRef.current.reduce((s, c) => s + c.length, 0);
              setLiveTakeSeconds(Number((totalSamples / 16000).toFixed(1)));
            }

            if (ws.readyState === WebSocket.OPEN) {
              ws.send(
                JSON.stringify({
                  type: 'audio',
                  data: int16ToBase64(pcm16),
                })
              );
            }
          };

          source.connect(processor);
          processor.connect(inputCtx.destination);
          return;
        }

        if (msg.type === 'audio' && typeof msg.data === 'string') {
          scheduleModelPcmChunk(msg.data);
          return;
        }

        if (msg.type === 'interrupted') {
          stopOutputPlayback();
          return;
        }

        if (msg.type === 'inputTranscript' && typeof msg.text === 'string') {
          setLiveInputTranscript((prev) => `${prev} ${msg.text}`.trim().slice(-240));
          return;
        }

        if (msg.type === 'outputTranscript' && typeof msg.text === 'string') {
          setLiveOutputTranscript((prev) => `${prev} ${msg.text}`.trim().slice(-240));
          return;
        }

        if (msg.type === 'toolAction' && typeof msg.name === 'string') {
          const list = filteredItemsRef.current;
          const idx = liveQueueIdxRef.current;
          if (msg.name === 'save_and_next_item') {
            void commitCurrentLiveTakeAndAdvance();
          } else if (msg.name === 'skip_item' && list.length > 0) {
            clearTakeBuffer();
            const nextIdx = (idx + 1) % list.length;
            setLiveQueueIdx(nextIdx);
            liveQueueIdxRef.current = nextIdx;
            setLiveInputTranscript('');
            sendLiveContextUpdate(nextIdx, true);
          } else if (msg.name === 'repeat_item') {
            clearTakeBuffer();
            setLiveInputTranscript('');
            setLiveLastSavedNote('Cleared take buffer — speak the pronunciation again.');
          } else if (msg.name === 'previous_item' && list.length > 0) {
            clearTakeBuffer();
            const prevIdx = (idx - 1 + list.length) % list.length;
            setLiveQueueIdx(prevIdx);
            liveQueueIdxRef.current = prevIdx;
            setLiveInputTranscript('');
            sendLiveContextUpdate(prevIdx, true);
          }
          return;
        }

        if (msg.type === 'error' && typeof msg.message === 'string') {
          setLiveError(msg.message);
          stopLiveSession();
          return;
        }

        if (msg.type === 'closed') {
          setLiveStatus('idle');
        }
      };

      ws.onerror = () => {
        setLiveError('Could not connect to Gemini Live WebSocket endpoint (/api/live-audio).');
        stopLiveSession();
      };

      ws.onclose = () => {
        setLiveStatus('idle');
      };
    } catch (err) {
      stopLiveSession();
      setLiveError(
        err instanceof Error ? err.message : 'Failed to start Gemini Live voice session.'
      );
    }
  }, [
    isReadOnly,
    filteredItems.length,
    selectedVoice,
    stopLiveSession,
    clearTakeBuffer,
    scheduleModelPcmChunk,
    stopOutputPlayback,
    commitCurrentLiveTakeAndAdvance,
    sendLiveContextUpdate,
  ]);

  // ============================================================================
  // GEMINI AI BATCH TTS STATE & RUNNER
  // ============================================================================
  const [isBatchRunning, setIsBatchRunning] = useState(false);
  const [batchProgress, setBatchProgress] = useState({ done: 0, total: 0, errors: 0 });
  const [activeTtsItemId, setActiveTtsItemId] = useState<string | null>(null);
  const [rowStatusMap, setRowStatusMap] = useState<
    Record<string, { state: 'done' | 'error'; message?: string }>
  >({});
  const [ttsGlobalError, setTtsGlobalError] = useState<string | null>(null);
  const [testingLang, setTestingLang] = useState<'en' | 'ur' | null>(null);
  const batchAbortRef = useRef<AbortController | null>(null);

  const targetScopeItems = useMemo(() => {
    if (selectedItemIds.size === 0) return filteredItems;
    const subset = filteredItems.filter((item) => selectedItemIds.has(item.id));
    return subset.length > 0 ? subset : filteredItems;
  }, [filteredItems, selectedItemIds]);

  const ttsTargetQueue = useMemo(() => {
    if (overwriteExisting) return targetScopeItems;
    return targetScopeItems.filter((item) => !audioAssetMap.has(item.id));
  }, [targetScopeItems, audioAssetMap, overwriteExisting]);

  const activeDialoguePreset = useMemo(
    () =>
      DIALOGUE_SCRIPT_PRESETS.find((p) => p.id === selectedPresetId) ?? DIALOGUE_SCRIPT_PRESETS[0],
    [selectedPresetId]
  );

  const parsedBulkPaste = useMemo(
    () => parseBulkDialogueLines(bulkPasteText, targetScopeItems),
    [bulkPasteText, targetScopeItems]
  );

  const handleToggleRowSelect = (itemId: string) => {
    setSelectedItemIds((prev) => {
      const next = new Set(prev);
      if (next.has(itemId)) next.delete(itemId);
      else next.add(itemId);
      return next;
    });
  };

  const handleToggleInlineEditor = (item: LearningItem) => {
    setExpandedEditIds((prev) => {
      const next = new Set(prev);
      if (next.has(item.id)) {
        next.delete(item.id);
      } else {
        next.add(item.id);
        setRowDraftPrompts((drafts) => ({
          ...drafts,
          [item.id]: drafts[item.id] ?? buildItemSpeechText(item, 'phonics'),
        }));
      }
      return next;
    });
  };

  const handleSaveSingleRowDialogue = async (item: LearningItem, explicitText?: string) => {
    if (isReadOnly) return;
    const nextPrompt = (
      explicitText ??
      rowDraftPrompts[item.id] ??
      buildItemSpeechText(item, 'phonics')
    ).trim();
    if (!nextPrompt) return;
    setSavingPromptId(item.id);
    setDialogueNotice(null);
    try {
      await onUpdateItem({
        ...item,
        phonicsPrompt: nextPrompt,
      });
      setRowDraftPrompts((prev) => ({ ...prev, [item.id]: nextPrompt }));
      setDialogueNotice(`Saved "${item.symbol}" dialogue to shared database.`);
    } finally {
      setSavingPromptId(null);
    }
  };

  const handleChangeUrduRowVerb = async (item: LearningItem, modeChoice: UrduVerbForm | 'custom') => {
    if (modeChoice === 'custom') {
      setExpandedEditIds((prev) => new Set(prev).add(item.id));
      setRowDraftPrompts((prev) => ({
        ...prev,
        [item.id]: prev[item.id] ?? buildItemSpeechText(item, 'phonics'),
      }));
      return;
    }
    const nextSentence = buildUrduAlphabetStatement(item.symbol, item.label, modeChoice);
    setRowDraftPrompts((prev) => ({ ...prev, [item.id]: nextSentence }));
    if (!isReadOnly) {
      await handleSaveSingleRowDialogue(item, nextSentence);
    }
  };

  const handleApplyPresetToTarget = async () => {
    if (isReadOnly || targetScopeItems.length === 0) return;
    const scopedItems =
      activeDialoguePreset.languageScope === 'all'
        ? targetScopeItems
        : targetScopeItems.filter((i) => i.language === activeDialoguePreset.languageScope);

    if (scopedItems.length === 0) {
      setDialogueNotice(
        `No ${activeDialoguePreset.languageScope === 'ur' ? 'Urdu' : 'English'} items in current target rows.`
      );
      return;
    }

    setIsApplyingBatchPrompts(true);
    setDialogueNotice(null);
    try {
      const updates = scopedItems.map((item) => ({
        itemId: item.id,
        phonicsPrompt: activeDialoguePreset.buildPrompt(item),
      }));
      await onBatchUpdatePrompts(updates);
      setRowDraftPrompts((prev) => {
        const next = { ...prev };
        for (const u of updates) next[u.itemId] = u.phonicsPrompt;
        return next;
      });
      setDialogueNotice(
        `Applied "${activeDialoguePreset.label}" to ${updates.length} items and synced with Child Mode.`
      );
    } finally {
      setIsApplyingBatchPrompts(false);
    }
  };

  const handleLoadTargetIntoPasteBox = () => {
    const lines = targetScopeItems.map(
      (item) => `${item.symbol} | ${buildItemSpeechText(item, 'phonics', rowDraftPrompts)}`
    );
    setBulkPasteText(lines.join('\n'));
    setDialogueNotice(
      `Loaded ${lines.length} rows into the script editor. Edit any line and click Apply & Save.`
    );
  };

  const handleApplyBulkPaste = async () => {
    if (isReadOnly || parsedBulkPaste.matches.length === 0) return;
    setIsApplyingBatchPrompts(true);
    setDialogueNotice(null);
    try {
      const updates = parsedBulkPaste.matches.map((m) => ({
        itemId: m.item.id,
        phonicsPrompt: m.dialogue,
      }));
      await onBatchUpdatePrompts(updates);
      setRowDraftPrompts((prev) => {
        const next = { ...prev };
        for (const u of updates) next[u.itemId] = u.phonicsPrompt;
        return next;
      });
      setDialogueNotice(
        `Saved ${updates.length} pasted ${updates.length === 1 ? 'dialogue' : 'dialogues'} to shared database.`
      );
    } finally {
      setIsApplyingBatchPrompts(false);
    }
  };

  const activeUrduPersona = useMemo(
    () => URDU_VOICE_PERSONAS.find((p) => p.id === urduPersonaId) ?? URDU_VOICE_PERSONAS[0],
    [urduPersonaId]
  );

  const handleSelectUrduPersona = useCallback((personaId: string) => {
    const preset = URDU_VOICE_PERSONAS.find((p) => p.id === personaId);
    if (!preset) return;
    setUrduPersonaId(preset.id);
    setUrduVoice(preset.recommendedVoice);
    setUrduStyle(preset.stylePrompt);
    setUrduModelTier(preset.modelTier);
  }, []);

  const generateSingleTtsItem = useCallback(
    async (item: LearningItem, signal?: AbortSignal): Promise<void> => {
      const text = buildItemSpeechText(item, promptSource, rowDraftPrompts);
      const isUrdu = item.language === 'ur';
      const response = await fetch('/api/gemini/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal,
        body: JSON.stringify({
          text,
          language: item.language,
          voiceName: isUrdu ? urduVoice : ttsVoice,
          style: isUrdu ? urduStyle : ttsStyle,
          ttsModelTier: isUrdu ? urduModelTier : 'lite',
        }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(
          typeof payload.error === 'string'
            ? payload.error
            : `TTS failed with HTTP ${response.status}`
        );
      }
      if (typeof payload.audioBase64 !== 'string' || !payload.audioBase64) {
        throw new Error('Empty audio payload returned from Gemini TTS.');
      }

      // Gemini 3.8 unary TTS returns a complete WAV file (RIFF header included)
      const bytes = base64ToUint8Array(payload.audioBase64);
      const wavBlob = new Blob([bytes.buffer as ArrayBuffer], { type: 'audio/wav' });
      await onSaveAudioAsset(item.id, wavBlob, `${item.id}.wav`, 'ai_tts');
    },
    [
      promptSource,
      rowDraftPrompts,
      ttsVoice,
      ttsStyle,
      urduVoice,
      urduStyle,
      urduModelTier,
      onSaveAudioAsset,
    ]
  );

  const handleRunBatchTts = useCallback(async () => {
    if (isReadOnly || isBatchRunning || ttsTargetQueue.length === 0) return;
    setTtsGlobalError(null);
    setRowStatusMap({});
    const abortCtrl = new AbortController();
    batchAbortRef.current = abortCtrl;
    setIsBatchRunning(true);
    setBatchProgress({ done: 0, total: ttsTargetQueue.length, errors: 0 });

    let done = 0;
    let errors = 0;

    for (const item of ttsTargetQueue) {
      if (abortCtrl.signal.aborted) break;
      setActiveTtsItemId(item.id);
      try {
        await generateSingleTtsItem(item, abortCtrl.signal);
        done++;
        setRowStatusMap((prev) => ({ ...prev, [item.id]: { state: 'done' } }));
      } catch (err) {
        if (abortCtrl.signal.aborted) break;
        errors++;
        const msg = err instanceof Error ? err.message : 'Generation error';
        setRowStatusMap((prev) => ({
          ...prev,
          [item.id]: { state: 'error', message: msg },
        }));
        // Stop early on auth/key missing errors instead of failing 100 times
        if (msg.includes('GEMINI_API_KEY') || msg.includes('403') || msg.includes('401')) {
          setTtsGlobalError(msg);
          break;
        }
      }
      setBatchProgress({ done, total: ttsTargetQueue.length, errors });
    }

    setActiveTtsItemId(null);
    setIsBatchRunning(false);
    batchAbortRef.current = null;
  }, [isReadOnly, isBatchRunning, ttsTargetQueue, generateSingleTtsItem]);

  const handleStopBatchTts = () => {
    batchAbortRef.current?.abort();
  };

  const handleTestVoiceSample = async (lang: 'en' | 'ur') => {
    if (testingLang !== null) return;
    setTestingLang(lang);
    setTtsGlobalError(null);
    const sampleItem = filteredItems.find((item) => item.language === lang);
    const sampleText = sampleItem
      ? buildItemSpeechText(sampleItem, promptSource)
      : lang === 'ur'
      ? 'الف! الف سے بنتا ہے انار۔'
      : 'A is for Apple.';
    try {
      const response = await fetch('/api/gemini/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: sampleText,
          language: lang,
          voiceName: lang === 'ur' ? urduVoice : ttsVoice,
          style: lang === 'ur' ? urduStyle : ttsStyle,
          ttsModelTier: lang === 'ur' ? urduModelTier : 'lite',
        }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(typeof payload.error === 'string' ? payload.error : 'Voice preview failed.');
      }
      const bytes = base64ToUint8Array(payload.audioBase64);
      const blob = new Blob([bytes.buffer as ArrayBuffer], { type: 'audio/wav' });
      await audioService.playBlob(blob);
    } catch (err) {
      setTtsGlobalError(err instanceof Error ? err.message : 'Voice preview failed.');
    } finally {
      setTestingLang(null);
    }
  };

  const currentLiveItem = filteredItems[liveQueueIdx];
  const currentLiveSavedAsset = currentLiveItem ? audioAssetMap.get(currentLiveItem.id) : undefined;

  return (
    <div className="space-y-4">
      {/* Sub-mode Toggle: Gemini Live Voice Capture vs Gemini AI Batch TTS */}
      <div className="bg-[#FBF9F5] border border-[#DDD4C1] rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center p-1 bg-[#EFE9DC] border border-[#DDD4C1] rounded-xl">
          <button
            type="button"
            onClick={() => setMode('live')}
            className={`min-h-[36px] px-3.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
              mode === 'live'
                ? 'bg-[#2B241D] text-[#FBF9F5]'
                : 'text-[#6E6256] hover:text-[#2B241D]'
            }`}
          >
            <Radio className="w-3.5 h-3.5 text-[#C86D3B]" />
            <span>Gemini Live Voice Capture</span>
          </button>

          <button
            type="button"
            onClick={() => {
              if (liveStatus !== 'idle') stopLiveSession();
              setMode('tts');
            }}
            className={`min-h-[36px] px-3.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
              mode === 'tts'
                ? 'bg-[#2F5D8C] text-white'
                : 'text-[#6E6256] hover:text-[#2B241D]'
            }`}
          >
            <Wand2 className="w-3.5 h-3.5" />
            <span>Gemini AI Batch TTS</span>
          </button>
        </div>

        <div className="flex flex-col sm:items-end gap-0.5 text-xs text-[#6E6256]">
          <p>
            {mode === 'live'
              ? 'Speak naturally through your subset—say "Save and next", "Repeat", or "Skip" hands-free.'
              : `Synthesize studio-clear WAV clips into "${activeProfile.name}" and export with your audio manifest.`}
          </p>
          <p className="text-[11px] font-mono tabular-nums text-[#6E6256]">
            {serverStatus === 'connected'
              ? 'Gemini Server Connected · Live Urdu ASR & AI TTS ready · Offline playback via IndexedDB + ur-PK Web Speech'
              : serverStatus === 'missing_key'
              ? 'API Key Not Set on Server · Offline playback, WAV upload & ur-PK/en-US embedded phonetics stay active'
              : serverStatus === 'offline'
              ? 'Static / Offline Mode · Gemini Live ASR & AI TTS need Node server · Saved WAV + ur-PK browser speech active'
              : 'Checking Gemini server status...'}
          </p>
        </div>
      </div>

      {(serverStatus === 'offline' || serverStatus === 'missing_key') && (
        <div className="rounded-2xl bg-[#EFE9DC]/65 border border-[#DDD4C1] px-4 py-3 flex items-start gap-2.5 text-xs text-[#2B241D]">
          <AlertTriangle className="w-4 h-4 text-[#C86D3B] shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <p className="font-semibold">
              {serverStatus === 'offline'
                ? 'Static / Offline Mode — Gemini Live Transcription & Batch TTS Unavailable'
                : 'Gemini Server Key Missing — Using Local Audio & Embedded Phonetics'}
            </p>
            <p className="text-[11px] text-[#6E6256] leading-relaxed">
              Live microphone ASR (including Urdu &amp; English speech transcripts) and Gemini TTS synthesis require the Node backend with <span className="font-mono">GEMINI_API_KEY</span>.
              In static or offline deployments (such as GitHub Pages), saved IndexedDB WAV clips, uploaded ZIP packs, <span className="font-mono">ur-PK</span>/<span className="font-mono">en-US</span> Web Speech fallback, and each item&apos;s embedded <span className="font-mono">phonicsPrompt</span> &amp; gloss work locally without extra downloads.
            </p>
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* MODE 1: GEMINI LIVE REAL-TIME VOICE BATCH CAPTURE                    */}
      {/* ==================================================================== */}
      {mode === 'live' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Left Queue Rail */}
          <div className="lg:col-span-4 bg-[#FBF9F5] border border-[#DDD4C1] rounded-2xl overflow-hidden">
            <div className="px-4 py-3 border-b border-[#DDD4C1] bg-[#EFE9DC]/60 flex items-center justify-between">
              <span className="font-display text-xs font-bold text-[#2B241D]">
                Live Batch Queue ({filteredItems.length})
              </span>
              <span className="text-[11px] font-mono text-[#6E6256] tabular-nums">
                {filteredItems.filter((i) => audioAssetMap.has(i.id)).length}/{filteredItems.length} saved
              </span>
            </div>
            <div className="max-h-[500px] overflow-y-auto divide-y divide-[#DDD4C1]/65">
              {filteredItems.map((item, idx) => {
                const active = idx === liveQueueIdx;
                const asset = audioAssetMap.get(item.id);
                const isUrdu = item.language === 'ur';
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setLiveQueueIdx(idx);
                      liveQueueIdxRef.current = idx;
                      clearTakeBuffer();
                      setLiveInputTranscript('');
                      if (liveStatus === 'connected') {
                        sendLiveContextUpdate(idx, true);
                      }
                    }}
                    className={`w-full text-left px-3.5 py-2.5 flex items-center justify-between gap-2 cursor-pointer ${
                      active ? 'bg-[#EFE9DC] font-semibold' : 'hover:bg-[#F7F4EE]'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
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
                        asset ? 'text-[#3E7B5E]' : 'text-[#B83B2E]'
                      }`}
                    >
                      {asset
                        ? asset.source === 'ai_tts'
                          ? 'AI TTS'
                          : asset.source === 'live_capture'
                          ? 'Live'
                          : 'Saved'
                        : 'Missing'}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right Gemini Live Producer Deck */}
          <div className="lg:col-span-8 bg-[#FBF9F5] border border-[#DDD4C1] rounded-2xl p-5 space-y-5">
            {/* Session Connection Controls */}
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#EFE9DC]">
              <div className="flex flex-wrap items-center gap-2.5">
                {liveStatus === 'idle' ? (
                  <button
                    type="button"
                    disabled={isReadOnly || filteredItems.length === 0}
                    onClick={() => void startLiveSession()}
                    className="min-h-[42px] px-4 rounded-xl bg-[#C86D3B] hover:bg-[#B25C2E] text-white text-xs font-bold inline-flex items-center gap-2 cursor-pointer disabled:opacity-45 whitespace-nowrap"
                  >
                    <Mic className="w-4 h-4" />
                    <span>Start Gemini Live Session</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={stopLiveSession}
                    className="min-h-[42px] px-4 rounded-xl bg-[#B83B2E] hover:bg-[#9E3126] text-white text-xs font-bold inline-flex items-center gap-2 cursor-pointer whitespace-nowrap"
                  >
                    <Square className="w-3.5 h-3.5 fill-current" />
                    <span>
                      {liveStatus === 'connecting' ? 'Connecting...' : 'End Live Session'}
                    </span>
                  </button>
                )}

                <label className="inline-flex items-center gap-2 text-xs text-[#6E6256]">
                  <span className="font-semibold">Producer Voice:</span>
                  <select
                    value={selectedVoice}
                    disabled={liveStatus !== 'idle'}
                    onChange={(e) => setSelectedVoice(e.target.value)}
                    className="min-h-[36px] px-2.5 rounded-lg bg-white border border-[#DDD4C1] text-xs font-semibold text-[#2B241D]"
                  >
                    {voices.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.display_name || v.id}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="flex items-center gap-2 text-xs font-semibold tabular-nums">
                {liveStatus === 'connected' ? (
                  <span className="inline-flex items-center gap-1.5 text-[#3E7B5E]">
                    <span className="w-2 h-2 rounded-full bg-[#3E7B5E]" />
                    <span>Live Connected · 16kHz in / 24kHz out</span>
                  </span>
                ) : liveStatus === 'connecting' ? (
                  <span className="inline-flex items-center gap-1.5 text-[#2F5D8C]">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Opening Gemini Live...</span>
                  </span>
                ) : (
                  <span className="text-[#6E6256]">Session Idle</span>
                )}
              </div>
            </div>

            {liveError && (
              <div className="rounded-xl bg-[#B83B2E]/10 border border-[#B83B2E]/35 px-3.5 py-2.5 flex items-start gap-2 text-xs font-semibold text-[#B83B2E]">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{liveError}</span>
              </div>
            )}

            {liveLastSavedNote && (
              <div className="rounded-xl bg-[#3E7B5E]/10 border border-[#3E7B5E]/35 px-3.5 py-2 flex items-center gap-2 text-xs font-semibold text-[#3E7B5E]">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{liveLastSavedNote}</span>
              </div>
            )}

            {!currentLiveItem ? (
              <div className="p-8 text-center text-sm text-[#6E6256]">
                No items match the current subset filter.
              </div>
            ) : (
              <>
                {/* Active Prompt Card */}
                <div className="rounded-2xl paper-sheet p-5 text-center space-y-2.5">
                  <div className="flex items-center justify-between text-[11px] font-mono text-[#6E6256] tabular-nums">
                    <span>
                      Card {liveQueueIdx + 1} / {filteredItems.length} · {currentLiveItem.id}
                    </span>
                    <span>
                      {currentLiveSavedAsset
                        ? `Current clip: ${currentLiveSavedAsset.fileName} (${currentLiveSavedAsset.source})`
                        : 'No custom clip yet'}
                    </span>
                  </div>

                  <div
                    dir={currentLiveItem.language === 'ur' ? 'rtl' : 'ltr'}
                    className={
                      currentLiveItem.language === 'ur'
                        ? 'font-urdu text-6xl text-[#2B241D] py-2'
                        : 'font-display text-6xl font-bold text-[#2B241D]'
                    }
                  >
                    {currentLiveItem.symbol}
                  </div>
                  <div>
                    <p className="font-display text-lg font-bold text-[#2B241D]">
                      {currentLiveItem.label}
                      {currentLiveItem.bilingualGloss
                        ? ` · ${currentLiveItem.bilingualGloss}`
                        : ''}
                    </p>
                    <p className="text-xs text-[#6E6256]">
                      Say aloud:{' '}
                      <strong>
                        {currentLiveItem.language === 'ur' &&
                        currentLiveItem.moduleType === 'alphabet'
                          ? ensureSpelledUrduAlphabetPrompt(
                              currentLiveItem.symbol,
                              currentLiveItem.label,
                              currentLiveItem.phonicsPrompt
                            )
                          : currentLiveItem.phonicsPrompt}
                      </strong>
                    </p>
                  </div>
                </div>

                {/* Live Audio Meter, Take Buffer & Hands-Free Actions */}
                <div className="bg-[#EFE9DC]/65 border border-[#DDD4C1] rounded-2xl p-4 space-y-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={isReadOnly || liveTakeSeconds < 0.2}
                        onClick={() => void commitCurrentLiveTakeAndAdvance()}
                        className="min-h-[38px] px-3.5 rounded-xl bg-[#3E7B5E] hover:bg-[#32644C] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40 whitespace-nowrap"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        <span>Save Buffered Take ({liveTakeSeconds.toFixed(1)}s) &amp; Next</span>
                      </button>

                      <button
                        type="button"
                        disabled={liveTakeSeconds < 0.2}
                        onClick={() => {
                          const blob = encodeInt16ChunksToWavBlob(takeChunksRef.current, 16000);
                          if (blob) void audioService.playBlob(blob);
                        }}
                        className="min-h-[38px] px-3 rounded-xl bg-white border border-[#DDD4C1] text-xs font-semibold text-[#2B241D] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40 whitespace-nowrap"
                      >
                        <Play className="w-3.5 h-3.5 text-[#2F5D8C] fill-current" />
                        <span>Preview Buffer</span>
                      </button>

                      <button
                        type="button"
                        onClick={clearTakeBuffer}
                        className="min-h-[38px] px-3 rounded-xl bg-white border border-[#DDD4C1] text-xs font-semibold text-[#6E6256] hover:text-[#2B241D] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Clear Take</span>
                      </button>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          clearTakeBuffer();
                          const prev = (liveQueueIdx - 1 + filteredItems.length) % filteredItems.length;
                          setLiveQueueIdx(prev);
                          liveQueueIdxRef.current = prev;
                          if (liveStatus === 'connected') sendLiveContextUpdate(prev, true);
                        }}
                        className="min-h-[34px] px-2.5 rounded-lg bg-white border border-[#DDD4C1] text-xs font-semibold text-[#2B241D] inline-flex items-center gap-1 cursor-pointer"
                      >
                        <ChevronLeft className="w-3.5 h-3.5" />
                        <span>Prev</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          clearTakeBuffer();
                          const next = (liveQueueIdx + 1) % filteredItems.length;
                          setLiveQueueIdx(next);
                          liveQueueIdxRef.current = next;
                          if (liveStatus === 'connected') sendLiveContextUpdate(next, true);
                        }}
                        className="min-h-[34px] px-2.5 rounded-lg bg-white border border-[#DDD4C1] text-xs font-semibold text-[#2B241D] inline-flex items-center gap-1 cursor-pointer"
                      >
                        <SkipForward className="w-3.5 h-3.5" />
                        <span>Skip</span>
                      </button>
                    </div>
                  </div>

                  {/* Mic Meter + Buffer Arm Toggle */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] text-[#6E6256]">
                      <label className="inline-flex items-center gap-1.5 font-semibold text-[#2B241D] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={isCaptureArmed}
                          onChange={(e) => setIsCaptureArmed(e.target.checked)}
                          className="accent-[#C86D3B]"
                        />
                        <span>Auto-buffer microphone audio for active card</span>
                      </label>
                      <span className="font-mono tabular-nums">
                        Voice commands: &ldquo;Save and next&rdquo; · &ldquo;Repeat&rdquo; · &ldquo;Skip&rdquo;
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-[#DDD4C1] overflow-hidden">
                      <div
                        className="h-full bg-[#C86D3B] transition-all duration-75"
                        style={{ width: `${Math.round(liveMicLevel * 100)}%` }}
                      />
                    </div>
                  </div>

                  {/* Live Transcripts */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 pt-1 text-xs">
                    <div className="rounded-xl bg-white border border-[#DDD4C1] p-2.5 min-h-[58px]">
                      <p className="text-[10px] font-bold text-[#6E6256] mb-1">
                        Your Live Transcript · Server Gemini ASR (EN / UR)
                      </p>
                      <p className="text-[#2B241D]">
                        {liveInputTranscript ||
                          (serverStatus === 'connected'
                            ? 'Speak the letter or word aloud once connected...'
                            : 'Offline / static fallback: relies on embedded phonics prompt & gloss above (live ASR offline).')}
                      </p>
                    </div>
                    <div className="rounded-xl bg-white border border-[#DDD4C1] p-2.5 min-h-[58px]">
                      <p className="text-[10px] font-bold text-[#2F5D8C] mb-1">
                        Gemini Live Producer · Online Only
                      </p>
                      <p className="text-[#2B241D]">
                        {liveOutputTranscript ||
                          (serverStatus === 'connected'
                            ? 'Ready to guide your batch capture session.'
                            : 'Local WAV mic capture & saved IndexedDB playback stay available offline.')}
                      </p>
                    </div>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* MODE 2: GEMINI AI BATCH TTS SYNTHESIS                                */}
      {/* ==================================================================== */}
      {mode === 'tts' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Left Configuration & Run Deck */}
          <div className="lg:col-span-5 bg-[#FBF9F5] border border-[#DDD4C1] rounded-2xl p-5 space-y-4">
            <div className="space-y-1">
              <h3 className="font-display text-sm font-bold text-[#2B241D] flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-[#2F5D8C]" />
                <span>Batch Voice Synthesis Settings</span>
              </h3>
              <p className="text-xs text-[#6E6256]">
                Generates 24kHz WAV clips via Gemini TTS and saves each directly into your active
                profile&apos;s IndexedDB audio store.
              </p>
            </div>

            <div className="space-y-4">
              {/* Spoken Prompt Source */}
              <label className="block space-y-1 text-xs font-semibold text-[#2B241D]">
                <span>Spoken Text Source</span>
                <select
                  value={promptSource}
                  disabled={isBatchRunning}
                  onChange={(e) => setPromptSource(e.target.value as PromptSourceMode)}
                  className="w-full min-h-[38px] px-2.5 rounded-lg bg-white border border-[#DDD4C1] text-xs text-[#2B241D]"
                >
                  <option value="phonics">
                    Phonics Prompt (e.g. &ldquo;بے! بے سے بنتی ہے بلی۔&rdquo;)
                  </option>
                  <option value="symbol_label">
                    Symbol + Label (Auto Qaida: &ldquo;بے! بے سے بنتی ہے بلی۔&rdquo;)
                  </option>
                  <option value="label_only">Word / Label Only</option>
                  <option value="custom_rows">Custom Per-Row Dialogue (Inline Editor)</option>
                  <option value="bulk_paste">Bulk Paste &amp; Presets Dropdown</option>
                </select>
              </label>

              {/* Urdu Persona & Voice Router Section */}
              <div className="pt-3 border-t border-[#EFE9DC] space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-bold text-[#2B241D]">Urdu Voice &amp; Persona (ur-PK)</p>
                    <p className="text-[11px] text-[#6E6256]">{activeUrduPersona.summary}</p>
                  </div>
                  <button
                    type="button"
                    disabled={testingLang !== null}
                    onClick={() => void handleTestVoiceSample('ur')}
                    className="min-h-[34px] px-3 rounded-lg bg-[#EFE9DC] hover:bg-[#E6DEC8] border border-[#DDD4C1] text-xs font-semibold text-[#2B241D] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-45 shrink-0"
                  >
                    {testingLang === 'ur' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Volume2 className="w-3.5 h-3.5 text-[#3E7B5E]" />
                    )}
                    <span>Test Urdu</span>
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <label className="block space-y-1 text-[11px] font-semibold text-[#6E6256]">
                    <span>Urdu Persona Preset</span>
                    <select
                      value={urduPersonaId}
                      disabled={isBatchRunning}
                      onChange={(e) => handleSelectUrduPersona(e.target.value)}
                      className="w-full min-h-[36px] px-2.5 rounded-lg bg-white border border-[#DDD4C1] text-xs font-semibold text-[#2B241D]"
                    >
                      {URDU_VOICE_PERSONAS.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.label}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="block space-y-1 text-[11px] font-semibold text-[#6E6256]">
                    <span>Urdu Voice Speaker</span>
                    <select
                      value={urduVoice}
                      disabled={isBatchRunning}
                      onChange={(e) => setUrduVoice(e.target.value)}
                      className="w-full min-h-[36px] px-2.5 rounded-lg bg-white border border-[#DDD4C1] text-xs font-semibold text-[#2B241D]"
                    >
                      {voices.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.display_name || v.id}
                          {v.gender ? ` (${v.gender})` : ''}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <label className="block space-y-1 text-[11px] font-semibold text-[#6E6256]">
                  <span>
                    Urdu Persona Direction{' '}
                    {urduModelTier === 'design' ? '· Flash TTS Voice Design' : '· Flash Lite TTS'}
                  </span>
                  <textarea
                    rows={2}
                    disabled={isBatchRunning}
                    value={urduStyle}
                    onChange={(e) => setUrduStyle(e.target.value)}
                    className="w-full p-2.5 rounded-lg bg-white border border-[#DDD4C1] text-xs text-[#2B241D]"
                  />
                </label>
              </div>

              {/* English Voice & Style Section */}
              <div className="pt-3 border-t border-[#EFE9DC] space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-bold text-[#2B241D]">English Voice &amp; Style (en-US)</p>
                    <p className="text-[11px] text-[#6E6256]">Used automatically for English items</p>
                  </div>
                  <button
                    type="button"
                    disabled={testingLang !== null}
                    onClick={() => void handleTestVoiceSample('en')}
                    className="min-h-[34px] px-3 rounded-lg bg-[#EFE9DC] hover:bg-[#E6DEC8] border border-[#DDD4C1] text-xs font-semibold text-[#2B241D] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-45 shrink-0"
                  >
                    {testingLang === 'en' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Volume2 className="w-3.5 h-3.5 text-[#2F5D8C]" />
                    )}
                    <span>Test English</span>
                  </button>
                </div>

                <label className="block space-y-1 text-[11px] font-semibold text-[#6E6256]">
                  <span>English Voice Speaker</span>
                  <select
                    value={ttsVoice}
                    disabled={isBatchRunning}
                    onChange={(e) => setTtsVoice(e.target.value)}
                    className="w-full min-h-[36px] px-2.5 rounded-lg bg-white border border-[#DDD4C1] text-xs font-semibold text-[#2B241D]"
                  >
                    {voices.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.display_name || v.id}
                        {v.description ? ` — ${v.description}` : ''}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block space-y-1 text-[11px] font-semibold text-[#6E6256]">
                  <span>English Delivery Direction</span>
                  <textarea
                    rows={2}
                    disabled={isBatchRunning}
                    value={ttsStyle}
                    onChange={(e) => setTtsStyle(e.target.value)}
                    className="w-full p-2.5 rounded-lg bg-white border border-[#DDD4C1] text-xs text-[#2B241D]"
                  />
                </label>
              </div>

              <label className="flex items-center gap-2 text-xs text-[#2B241D] cursor-pointer pt-1">
                <input
                  type="checkbox"
                  disabled={isBatchRunning}
                  checked={overwriteExisting}
                  onChange={(e) => setOverwriteExisting(e.target.checked)}
                  className="accent-[#2F5D8C]"
                />
                <span>Overwrite existing custom audio clips in this subset</span>
              </label>
            </div>

            {ttsGlobalError && (
              <div className="rounded-xl bg-[#B83B2E]/10 border border-[#B83B2E]/35 px-3 py-2.5 flex items-start gap-2 text-xs font-semibold text-[#B83B2E]">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{ttsGlobalError}</span>
              </div>
            )}

            {/* Progress & Run / Stop Actions */}
            <div className="pt-3 border-t border-[#EFE9DC] space-y-3">
              {isBatchRunning || batchProgress.total > 0 ? (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs font-mono tabular-nums text-[#2B241D]">
                    <span>
                      Progress: {batchProgress.done}/{batchProgress.total} saved
                    </span>
                    {batchProgress.errors > 0 && (
                      <span className="text-[#B83B2E]">{batchProgress.errors} failed</span>
                    )}
                  </div>
                  <div className="h-2 rounded-full bg-[#EFE9DC] overflow-hidden">
                    <div
                      className="h-full bg-[#3E7B5E] transition-all duration-200"
                      style={{
                        width: `${
                          batchProgress.total > 0
                            ? Math.round(
                                ((batchProgress.done + batchProgress.errors) /
                                  batchProgress.total) *
                                  100
                              )
                            : 0
                        }%`,
                      }}
                    />
                  </div>
                </div>
              ) : null}

              <div className="flex items-center gap-2">
                {!isBatchRunning ? (
                    <button
                    type="button"
                    disabled={isReadOnly || ttsTargetQueue.length === 0}
                    onClick={() => void handleRunBatchTts()}
                    className="flex-1 min-h-[42px] px-4 rounded-xl bg-[#2F5D8C] hover:bg-[#254B72] text-white text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-45 whitespace-nowrap"
                  >
                    <Wand2 className="w-4 h-4" />
                    <span>
                      Generate {ttsTargetQueue.length}{' '}
                      {selectedItemIds.size > 0
                        ? ttsTargetQueue.length === 1
                          ? 'Selected Clip'
                          : 'Selected Clips'
                        : ttsTargetQueue.length === 1
                        ? 'Clip'
                        : 'Clips'}{' '}
                      with Gemini TTS
                    </span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleStopBatchTts}
                    className="flex-1 min-h-[42px] px-4 rounded-xl bg-[#B83B2E] text-white text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
                  >
                    <Square className="w-3.5 h-3.5 fill-current" />
                    <span>Stop Batch Generation</span>
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Right Subset Queue, Dialogue Composer & Individual Item Triggers */}
          <div className="lg:col-span-7 bg-[#FBF9F5] border border-[#DDD4C1] rounded-2xl overflow-hidden">
            <div className="px-4 py-3 border-b border-[#DDD4C1] bg-[#EFE9DC]/60 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-display text-xs font-bold text-[#2B241D] tabular-nums">
                  Subset TTS Queue ({filteredItems.length} items · {ttsTargetQueue.length} queued
                  {selectedItemIds.size > 0 ? ` · ${selectedItemIds.size} checked` : ''})
                </span>
                <span className="text-[11px] font-mono text-[#6E6256] tabular-nums">
                  EN: {ttsVoice} · UR: {urduVoice}
                </span>
              </div>

              <div className="flex items-center gap-1.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setSelectedItemIds(new Set(filteredItems.map((i) => i.id)))}
                  className="px-2 py-1 rounded-md border border-[#DDD4C1] bg-white hover:bg-[#EFE9DC] font-semibold text-[#2B241D] cursor-pointer whitespace-nowrap"
                >
                  Check All
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setSelectedItemIds(
                      new Set(filteredItems.filter((i) => i.language === 'ur').map((i) => i.id))
                    )
                  }
                  className="px-2 py-1 rounded-md border border-[#DDD4C1] bg-white hover:bg-[#EFE9DC] font-semibold text-[#2B241D] cursor-pointer whitespace-nowrap"
                >
                  Check Urdu
                </button>
                {selectedItemIds.size > 0 && (
                  <button
                    type="button"
                    onClick={() => setSelectedItemIds(new Set())}
                    className="px-2 py-1 rounded-md border border-[#DDD4C1] bg-white hover:bg-[#EFE9DC] font-semibold text-[#6E6256] cursor-pointer whitespace-nowrap"
                  >
                    Clear ({selectedItemIds.size})
                  </button>
                )}
              </div>
            </div>

            {/* Bulk Paste & Presets Dropdown Composer */}
            {promptSource === 'bulk_paste' && (
              <div className="px-4 py-3.5 border-b border-[#DDD4C1] bg-[#EFE9DC]/35 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-bold text-[#2B241D]">
                      Bulk Paste &amp; Dialogue Presets Dropdown
                    </p>
                    <p className="text-[11px] text-[#6E6256]">
                      Applies to {selectedItemIds.size > 0 ? `${selectedItemIds.size} checked` : `all ${filteredItems.length} visible`} items and saves directly into shared Child Mode phonicsPrompt.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleLoadTargetIntoPasteBox}
                    className="min-h-[32px] px-2.5 rounded-lg border border-[#DDD4C1] bg-white hover:bg-[#EFE9DC] text-[11px] font-semibold text-[#2B241D] cursor-pointer whitespace-nowrap"
                  >
                    Load Target Rows into Editor
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end">
                  <label className="sm:col-span-8 block space-y-1 text-[11px] font-semibold text-[#6E6256]">
                    <span>Dialogue Preset Script</span>
                    <select
                      value={selectedPresetId}
                      disabled={isApplyingBatchPrompts || isBatchRunning}
                      onChange={(e) => setSelectedPresetId(e.target.value)}
                      className="w-full min-h-[36px] px-2.5 rounded-lg bg-white border border-[#DDD4C1] text-xs font-semibold text-[#2B241D]"
                    >
                      {DIALOGUE_SCRIPT_PRESETS.map((preset) => (
                        <option key={preset.id} value={preset.id}>
                          {preset.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button
                    type="button"
                    disabled={isReadOnly || isApplyingBatchPrompts || isBatchRunning}
                    onClick={() => void handleApplyPresetToTarget()}
                    className="sm:col-span-4 min-h-[36px] px-3 rounded-lg bg-[#2F5D8C] hover:bg-[#254B72] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-45 whitespace-nowrap"
                  >
                    {isApplyingBatchPrompts ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Check className="w-3.5 h-3.5" />
                    )}
                    <span>Apply Preset &amp; Save</span>
                  </button>
                </div>

                <p className="text-[11px] text-[#6E6256]">{activeDialoguePreset.description}</p>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-semibold text-[#2B241D]">
                      Paste Custom Dialogue Lines (one per line, or{' '}
                      <span className="font-mono">ب | بے! بے سے بنتی ہے بلی۔</span>)
                    </span>
                    <span className="font-mono tabular-nums text-[#6E6256]">
                      {parsedBulkPaste.matches.length} matched
                      {parsedBulkPaste.unmatchedLines.length > 0
                        ? ` · ${parsedBulkPaste.unmatchedLines.length} extra`
                        : ''}
                    </span>
                  </div>
                  <textarea
                    rows={4}
                    dir="auto"
                    disabled={isReadOnly || isApplyingBatchPrompts}
                    value={bulkPasteText}
                    onChange={(e) => setBulkPasteText(e.target.value)}
                    placeholder={`ب | بے! بے سے بنتی ہے بلی۔\nپ | پے! پے سے بنتی ہے پتنگ۔\nت | تے! تے سے بنتی ہے تتلی۔`}
                    className="w-full p-2.5 rounded-lg bg-white border border-[#DDD4C1] text-xs text-[#2B241D] leading-relaxed"
                  />
                  {parsedBulkPaste.matches.length > 0 && (
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <span className="text-[11px] text-[#6E6256] truncate max-w-[360px]">
                        Next: {parsedBulkPaste.matches[0].item.symbol} →{' '}
                        {parsedBulkPaste.matches[0].dialogue}
                      </span>
                      <button
                        type="button"
                        disabled={isReadOnly || isApplyingBatchPrompts}
                        onClick={() => void handleApplyBulkPaste()}
                        className="min-h-[34px] px-3 rounded-lg bg-[#3E7B5E] hover:bg-[#32644C] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45 whitespace-nowrap"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>
                          Apply {parsedBulkPaste.matches.length} Pasted{' '}
                          {parsedBulkPaste.matches.length === 1 ? 'Dialogue' : 'Dialogues'} &amp; Save
                        </span>
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}

            {dialogueNotice && (
              <div className="px-4 py-2 border-b border-[#DDD4C1] bg-[#3E7B5E]/10 text-[11px] font-semibold text-[#3E7B5E] flex items-center justify-between gap-2">
                <span>{dialogueNotice}</span>
                <button
                  type="button"
                  onClick={() => setDialogueNotice(null)}
                  className="text-[#6E6256] hover:text-[#2B241D] cursor-pointer"
                >
                  Dismiss
                </button>
              </div>
            )}

            <div className="max-h-[540px] overflow-y-auto divide-y divide-[#DDD4C1]/65">
              {filteredItems.map((item) => {
                const asset = audioAssetMap.get(item.id);
                const status = rowStatusMap[item.id];
                const isGenerating = activeTtsItemId === item.id;
                const isUrdu = item.language === 'ur';
                const isUrduAlpha = isUrdu && item.moduleType === 'alphabet';
                const speechText = buildItemSpeechText(item, promptSource, rowDraftPrompts);
                const isChecked = selectedItemIds.has(item.id);
                const isEditingRow =
                  promptSource === 'custom_rows' || expandedEditIds.has(item.id);
                const draftValue = rowDraftPrompts[item.id] ?? speechText;
                const savedSpeech = buildItemSpeechText(item, 'phonics');
                const isDirty = draftValue.trim() !== savedSpeech.trim();
                const currentVerbChoice = detectUrduVerbForm(draftValue);

                return (
                  <div
                    key={item.id}
                    className={`px-3.5 py-2.5 space-y-2 text-xs ${
                      isGenerating ? 'bg-[#2F5D8C]/10' : isChecked ? 'bg-[#EFE9DC]/45' : 'bg-white'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2.5">
                      <div className="min-w-0 flex items-center gap-2.5">
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => handleToggleRowSelect(item.id)}
                          aria-label={`Select ${item.id}`}
                          className="accent-[#2F5D8C] shrink-0 cursor-pointer"
                        />
                        <span
                          dir={isUrdu ? 'rtl' : 'ltr'}
                          className={`shrink-0 ${
                            isUrdu
                              ? 'font-urdu-tight text-lg leading-[1.9] text-[#2B241D]'
                              : 'font-display text-sm font-bold text-[#2B241D]'
                          }`}
                        >
                          {item.symbol}
                        </span>
                        <div className="min-w-0">
                          <p className="font-mono text-[11px] text-[#6E6256] truncate">
                            {isUrdu ? 'UR' : 'EN'} · {item.id}
                          </p>
                          <p
                            dir={isUrdu ? 'rtl' : 'ltr'}
                            className="text-[11px] text-[#2B241D] truncate"
                          >
                            {speechText}
                          </p>
                          {status?.state === 'error' && status.message && (
                            <p className="text-[10px] font-semibold text-[#B83B2E] truncate">
                              {status.message}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {isUrduAlpha && !isReadOnly && (
                          <select
                            aria-label={`Urdu verb form for ${item.symbol}`}
                            value={currentVerbChoice}
                            disabled={isBatchRunning || savingPromptId === item.id}
                            onChange={(e) =>
                              void handleChangeUrduRowVerb(
                                item,
                                e.target.value as UrduVerbForm | 'custom'
                              )
                            }
                            className="h-7 px-1.5 rounded-md border border-[#DDD4C1] bg-[#F7F4EE] text-[11px] font-semibold text-[#2B241D] cursor-pointer"
                          >
                            <option value="banta">{URDU_VERB_PHRASES.banta.label}</option>
                            <option value="banti">{URDU_VERB_PHRASES.banti.label}</option>
                            <option value="bante">{URDU_VERB_PHRASES.bante.label}</option>
                            <option value="custom">Custom text</option>
                          </select>
                        )}

                        {!isReadOnly && (
                          <button
                            type="button"
                            onClick={() => handleToggleInlineEditor(item)}
                            title="Edit dialogue text for this item"
                            className={`h-7 px-2 rounded-md border text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer ${
                              isEditingRow
                                ? 'border-[#2F5D8C] bg-[#2F5D8C]/10 text-[#2F5D8C]'
                                : 'border-[#DDD4C1] bg-[#F7F4EE] text-[#6E6256] hover:text-[#2B241D]'
                            }`}
                          >
                            <Edit3 className="w-3 h-3" />
                            <span>Edit</span>
                          </button>
                        )}

                        {isGenerating ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#2F5D8C]">
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            <span>Generating...</span>
                          </span>
                        ) : (
                          <>
                            {asset && (
                              <button
                                type="button"
                                onClick={() => void audioService.playLearningItem(item)}
                                title={`Play ${asset.fileName}`}
                                className="h-7 px-2 rounded-md border border-[#3E7B5E]/40 bg-[#3E7B5E]/10 text-[#3E7B5E] text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Volume2 className="w-3 h-3" />
                                <span>{asset.source === 'ai_tts' ? 'AI TTS' : 'Clip'}</span>
                              </button>
                            )}

                            {!isReadOnly && (
                              <button
                                type="button"
                                disabled={isBatchRunning}
                                onClick={async () => {
                                  setActiveTtsItemId(item.id);
                                  setTtsGlobalError(null);
                                  try {
                                    await generateSingleTtsItem(item);
                                    setRowStatusMap((prev) => ({
                                      ...prev,
                                      [item.id]: { state: 'done' },
                                    }));
                                  } catch (err) {
                                    const msg =
                                      err instanceof Error ? err.message : 'TTS generation failed';
                                    setRowStatusMap((prev) => ({
                                      ...prev,
                                      [item.id]: { state: 'error', message: msg },
                                    }));
                                  } finally {
                                    setActiveTtsItemId(null);
                                  }
                                }}
                                title="Generate or regenerate this item with Gemini TTS"
                                className="h-7 px-2 rounded-md border border-[#DDD4C1] bg-[#F7F4EE] hover:bg-[#EFE9DC] text-[11px] font-semibold text-[#2F5D8C] inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
                              >
                                <RefreshCw className="w-3 h-3" />
                                <span>{asset ? 'Regen' : 'Generate'}</span>
                              </button>
                            )}

                            {asset && !isReadOnly && (
                              <button
                                type="button"
                                disabled={isBatchRunning}
                                onClick={() => onDeleteAudioAsset(item.id)}
                                title="Delete custom audio"
                                className="w-7 h-7 rounded-md border border-[#DDD4C1] flex items-center justify-center text-[#6E6256] hover:text-[#B83B2E] cursor-pointer disabled:opacity-40"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    </div>

                    {/* Inline Custom Dialogue Editor */}
                    {isEditingRow && !isReadOnly && (
                      <div className="pl-6 flex flex-wrap sm:flex-nowrap items-center gap-2">
                        <input
                          type="text"
                          dir="auto"
                          disabled={isBatchRunning || savingPromptId === item.id}
                          value={draftValue}
                          onChange={(e) =>
                            setRowDraftPrompts((prev) => ({
                              ...prev,
                              [item.id]: e.target.value,
                            }))
                          }
                          placeholder="Type custom Urdu or English dialogue..."
                          className="flex-1 min-w-[200px] h-8 px-2.5 rounded-lg border border-[#DDD4C1] bg-white text-xs text-[#2B241D]"
                        />
                        <button
                          type="button"
                          disabled={!isDirty || savingPromptId === item.id}
                          onClick={() => void handleSaveSingleRowDialogue(item)}
                          className="h-8 px-3 rounded-lg bg-[#3E7B5E] hover:bg-[#32644C] text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-40 whitespace-nowrap"
                        >
                          {savingPromptId === item.id ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <Check className="w-3 h-3" />
                          )}
                          <span>{isDirty ? 'Save Dialogue' : 'Saved'}</span>
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
