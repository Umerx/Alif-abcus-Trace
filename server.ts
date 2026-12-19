import 'dotenv/config';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import express from 'express';
import type { Request, Response } from 'express';
import { WebSocketServer, WebSocket } from 'ws';
import {
  GoogleGenAI,
  Modality,
  ThinkingLevel,
  Type,
} from '@google/genai';
import type { FunctionDeclaration, LiveServerMessage } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const DIST_DIR = path.resolve(__dirname, 'dist');
const HAS_DIST_BUILD = fs.existsSync(path.join(DIST_DIR, 'index.html'));
const IS_PROD =
  process.env.NODE_ENV === 'production' ||
  (process.env.NODE_ENV !== 'development' && HAS_DIST_BUILD);

// ============================================================================
// DEDICATED MODULE-SCOPE GEMINI CLIENTS (@google/genai 3.x)
// ============================================================================
function getApiKey(): string {
  return (process.env.GEMINI_API_KEY || '').trim();
}

let cachedKey = '';
let cachedAi: GoogleGenAI | null = null;
let cachedTtsAi: GoogleGenAI | null = null;
let cachedLiveAi: GoogleGenAI | null = null;

function ensureClients(): {
  ai: GoogleGenAI;
  ttsAi: GoogleGenAI;
  liveAi: GoogleGenAI;
} {
  const apiKey = getApiKey();
  if (!cachedAi || !cachedTtsAi || !cachedLiveAi || cachedKey !== apiKey) {
    cachedKey = apiKey;
    const httpOptions = {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    };
    cachedAi = new GoogleGenAI({ apiKey, httpOptions });
    // Speech generation (speechMetadata / speechConfig) requires v1beta
    cachedTtsAi = new GoogleGenAI({ apiKey, apiVersion: 'v1beta', httpOptions });
    // Live API (BidiGenerateContent) and /voices require v1beta
    cachedLiveAi = new GoogleGenAI({ apiKey, apiVersion: 'v1beta', httpOptions });
  }
  return { ai: cachedAi, ttsAi: cachedTtsAi, liveAi: cachedLiveAi };
}

function formatGeminiError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes('API_KEY_INVALID') || raw.includes('400')) {
    return {
      status: 400,
      message: `Gemini API request rejected (${raw}). Please verify your API key in Settings > Secrets.`,
    };
  }
  if (raw.includes('PERMISSION_DENIED') || raw.includes('403')) {
    return {
      status: 403,
      message:
        'Gemini API permission denied. Please verify your API key in Settings > Secrets.',
    };
  }
  if (raw.includes('RESOURCE_EXHAUSTED') || raw.includes('429')) {
    return {
      status: 429,
      message:
        'Gemini API quota reached (429). Please wait a moment or check your billing tier in Settings > Secrets.',
    };
  }
  return { status: 500, message: raw || 'Unexpected Gemini server error.' };
}

function assertApiKeyConfigured(res: Response): boolean {
  if (!getApiKey()) {
    res.status(503).json({
      error:
        'GEMINI_API_KEY is not configured on the server. Please add a Gemini API key in Settings > Secrets.',
    });
    return false;
  }
  return true;
}

// ============================================================================
// EXPRESS APP & API ROUTES
// ============================================================================
const app = express();
app.use(express.json({ limit: '6mb' }));

// Health check (never exposes secret values)
app.get('/api/gemini/health', (_req: Request, res: Response) => {
  res.json({
    ok: true,
    configured: Boolean(getApiKey()),
  });
});

// Curated + live voice listing
const FALLBACK_VOICES = [
  { id: 'Kore', display_name: 'Kore', gender: 'female', description: 'Clear, warm teaching voice' },
  { id: 'Zephyr', display_name: 'Zephyr', gender: 'female', description: 'Bright, friendly child-safe voice' },
  { id: 'Puck', display_name: 'Puck', gender: 'male', description: 'Lively, expressive narrator' },
  { id: 'Charon', display_name: 'Charon', gender: 'male', description: 'Calm, steady studio voice' },
  { id: 'Fenrir', display_name: 'Fenrir', gender: 'male', description: 'Deep, articulate storytelling voice' },
  { id: 'Aoede', display_name: 'Aoede', gender: 'female', description: 'Gentle, rhythmic educator voice' },
];

app.get('/api/gemini/voices', async (req: Request, res: Response) => {
  if (!getApiKey()) {
    return res.json({ voices: FALLBACK_VOICES, source: 'fallback' });
  }
  try {
    const { liveAi } = ensureClients();
    const search = typeof req.query.search === 'string' ? req.query.search.trim().slice(0, 60) : undefined;
    const result = await liveAi.voices.list({
      type: ['prebuilt'],
      page_size: 40,
      ...(search ? { search } : {}),
    });
    const list = (result.voices ?? []).map((v) => ({
      id: v.id ?? '',
      display_name: v.display_name ?? v.id ?? '',
      gender: v.gender ?? '',
      description: v.description ?? '',
      language_code: v.language_code ?? '',
    })).filter((v) => Boolean(v.id));

    return res.json({
      voices: list.length > 0 ? list : FALLBACK_VOICES,
      source: list.length > 0 ? 'gemini' : 'fallback',
    });
  } catch {
    return res.json({ voices: FALLBACK_VOICES, source: 'fallback' });
  }
});

// Single-item / Batch TTS synthesis via gemini-3.8-flash-lite-tts & gemini-3.8-flash-tts
app.post('/api/gemini/tts', async (req: Request, res: Response) => {
  if (!assertApiKeyConfigured(res)) return;

  const { text, language, voiceName, style, ttsModelTier } = req.body ?? {};
  if (typeof text !== 'string' || !text.trim()) {
    return res.status(400).json({ error: 'TTS text is required.' });
  }
  const cleanText = text.trim().slice(0, 400);
  const safeVoice =
    typeof voiceName === 'string' && /^[A-Za-z0-9_-]{2,64}$/.test(voiceName.trim())
      ? voiceName.trim()
      : 'Kore';
  const isUrdu = language === 'ur';
  const speechLang = isUrdu ? 'ur-PK' : 'en-US';
  const langLabel = isUrdu ? 'Urdu (clear native Nastaliq pronunciation)' : 'English';
  const safeStyle =
    typeof style === 'string' && style.trim()
      ? style.trim().slice(0, 320)
      : `Warm, gentle Montessori teacher speaking ${langLabel} slowly and clearly for ages 3-6`;
  const modelId =
    ttsModelTier === 'design' ? 'gemini-3.8-flash-tts' : 'gemini-3.8-flash-lite-tts';

  try {
    const { ttsAi } = ensureClients();
    const interaction = await ttsAi.interactions.create({
      model: modelId,
      input: [
        {
          type: 'text',
          text: cleanText,
          annotations: [
            {
              type: 'speech_metadata',
              style: safeStyle,
            },
          ],
        },
      ],
      response_format: { type: 'audio' },
      generation_config: {
        speech_config: [
          {
            language: speechLang,
            voice: safeVoice,
          },
        ],
      },
      stream: false,
      store: false,
    } as Parameters<typeof ttsAi.interactions.create>[0] & { stream: false });

    const audioBase64 =
      interaction && typeof interaction === 'object' && 'output_audio' in interaction
        ? (interaction as { output_audio?: { data?: string } }).output_audio?.data
        : undefined;
    if (!audioBase64) {
      return res.status(502).json({
        error: 'Gemini TTS returned an empty audio response. Try a different prompt or voice.',
      });
    }

    return res.json({
      audioBase64,
      mimeType: 'audio/wav',
      voiceName: safeVoice,
      language: speechLang,
      model: modelId,
    });
  } catch (err) {
    const formatted = formatGeminiError(err);
    return res.status(formatted.status).json({ error: formatted.message });
  }
});

// Stroke-Order, Direction, Corner & Callout Assist via gemini-4-hydrogen
interface IncomingCandidateStroke {
  index: number;
  isDot: boolean;
  start: { x: number; y: number };
  end: { x: number; y: number };
  pointCount: number;
  points: Array<{ x: number; y: number; corner?: boolean }>;
}

app.post('/api/gemini/stroke-assist', async (req: Request, res: Response) => {
  if (!assertApiKeyConfigured(res)) return;

  const { imageBase64, symbol, label, language, moduleType, strokes } = req.body ?? {};
  if (typeof symbol !== 'string' || !symbol.trim() || !Array.isArray(strokes) || strokes.length === 0) {
    return res.status(400).json({ error: 'Valid symbol and candidate strokes are required.' });
  }
  if (strokes.length > 48) {
    return res.status(400).json({ error: 'Too many candidate strokes (max 48).' });
  }

  const candidateList: IncomingCandidateStroke[] = strokes.map((s: Record<string, unknown>, idx: number) => ({
    index: typeof s.index === 'number' ? s.index : idx,
    isDot: Boolean(s.isDot),
    start: s.start as { x: number; y: number },
    end: s.end as { x: number; y: number },
    pointCount: Array.isArray(s.points) ? s.points.length : 0,
    points: Array.isArray(s.points) ? (s.points as Array<{ x: number; y: number; corner?: boolean }>).slice(0, 24) : [],
  }));

  const isUrdu = language === 'ur';
  const promptText = `You are a bilingual Montessori handwriting and calligraphy specialist (${
    isUrdu ? 'Urdu Nastaliq right-to-left script' : 'English print left-to-right script'
  }).
Target item: "${symbol.trim()}" (label: "${String(label ?? symbol).slice(0, 80)}", type: ${String(moduleType ?? 'alphabet')}, language: ${isUrdu ? 'Urdu RTL' : 'English LTR'}).

A centerline skeletonizer extracted ${candidateList.length} numbered candidate strokes from the rendered glyph (coordinates are normalized 0..1 where x=0 is left, x=1 is right, y=0 is top, y=1 is bottom).
For each candidate stroke, determine:
1. Proper pedagogical writing order (for English: top-to-bottom, left-to-right; for Urdu Nastaliq: right-to-left main letter bodies first, then nuqta dots and diacritics/harakat last).
2. Whether the stroke direction should be reversed (reverse: true if start/end are backwards for natural handwriting).
3. Whether the stroke is a dot/nuqta (isDot: true).
4. A short, child-friendly 2-6 word directionHint callout (e.g. "Pull straight down", "Sweep right to left", "Single dot below").
5. Indices of any interior points (1 .. pointCount-2) that represent a sharp bend/cusp corner (cornerPointIndices).

Include EVERY originalIndex from 0 to ${candidateList.length - 1} exactly once.

Candidate strokes JSON:
${JSON.stringify(
  candidateList.map((s) => ({
    originalIndex: s.index,
    isDot: s.isDot,
    start: s.start,
    end: s.end,
    pointCount: s.pointCount,
    points: s.points,
  }))
)}`;

  const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];
  if (typeof imageBase64 === 'string' && imageBase64.length > 32 && imageBase64.length < 3_500_000) {
    const cleanB64 = imageBase64.replace(/^data:image\/png;base64,/, '');
    parts.push({
      inlineData: {
        mimeType: 'image/png',
        data: cleanB64,
      },
    });
  }
  parts.push({ text: promptText });

  try {
    const { ai } = ensureClients();
    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: { parts },
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            orderedStrokes: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  originalIndex: { type: Type.INTEGER },
                  reverse: { type: Type.BOOLEAN },
                  isDot: { type: Type.BOOLEAN },
                  directionHint: { type: Type.STRING },
                  cornerPointIndices: {
                    type: Type.ARRAY,
                    items: { type: Type.INTEGER },
                  },
                },
                required: ['originalIndex', 'reverse', 'isDot', 'directionHint'],
              },
            },
            notes: { type: Type.STRING },
          },
          required: ['orderedStrokes'],
        },
      },
    });

    const parsed = JSON.parse((response.text ?? '{}').trim());
    return res.json(parsed);
  } catch (err) {
    const formatted = formatGeminiError(err);
    return res.status(formatted.status).json({ error: formatted.message });
  }
});

// ============================================================================
// HTTP SERVER + GEMINI LIVE WEBSOCKET BRIDGE (/api/live-audio)
// ============================================================================
const httpServer = http.createServer(app);
const liveWss = new WebSocketServer({ noServer: true });

const LIVE_QUEUE_TOOLS: FunctionDeclaration[] = [
  {
    name: 'save_and_next_item',
    description:
      'Saves the teacher/speaker recorded pronunciation clip for the current curriculum item and advances to the next item in the batch queue. Call when the user says "save", "save and next", "next", "done", or confirms a good take.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        reason: { type: Type.STRING, description: 'Brief confirmation note' },
      },
    },
  },
  {
    name: 'skip_item',
    description:
      'Skips the current curriculum item without saving and advances to the next item. Call when the user says "skip".',
    parameters: {
      type: Type.OBJECT,
      properties: {
        reason: { type: Type.STRING },
      },
    },
  },
  {
    name: 'repeat_item',
    description:
      'Clears the current audio buffer so the user can re-record the current curriculum item cleanly. Call when the user says "repeat", "redo", "again", or "retry".',
    parameters: {
      type: Type.OBJECT,
      properties: {
        reason: { type: Type.STRING },
      },
    },
  },
  {
    name: 'previous_item',
    description: 'Moves back to the previous item in the batch queue.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        reason: { type: Type.STRING },
      },
    },
  },
];

function buildLiveSystemInstruction(
  item?: {
    id: string;
    symbol: string;
    label: string;
    language: string;
    phonicsPrompt?: string;
    transliteration?: string;
  },
  position?: { index: number; total: number }
): string {
  const itemDesc = item
    ? `Current item (${(position?.index ?? 0) + 1} of ${position?.total ?? 1}): ID "${item.id}", Symbol "${item.symbol}", Label "${item.label}", Language: ${
        item.language === 'ur' ? 'Urdu' : 'English'
      }${item.phonicsPrompt ? `, Prompt: "${item.phonicsPrompt}"` : ''}${
        item.transliteration ? `, Transliteration: "${item.transliteration}"` : ''
      }.`
    : 'Awaiting the first curriculum item from the studio.';

  return `You are a concise, warm audio studio producer assisting a curriculum author recording English and Urdu pronunciation clips for Alif & Abacus (ages 3-6).
${itemDesc}
Rules:
- Keep spoken responses ultra-brief (under 6 words) so you never talk over the author's recording takes.
- For Urdu items, expect and model full letter names (Alif, Bay, Pay, Jeem) followed by "se banta hai" statements rather than isolated phonetic sounds.
- When the author speaks the target letter/word clearly, wait briefly or acknowledge crisply ("Great take—say save or next").
- Whenever the author says "save", "save and next", "next", or "good", call save_and_next_item immediately.
- Whenever the author says "skip", call skip_item.
- Whenever the author says "repeat", "redo", or "again", call repeat_item.
- Whenever the author says "back" or "previous", call previous_item.`;
}

liveWss.on('connection', (clientWs: WebSocket) => {
  type LiveSession = Awaited<ReturnType<GoogleGenAI['live']['connect']>>;
  let session: LiveSession | null = null;
  let closed = false;

  const safeSend = (payload: Record<string, unknown>) => {
    if (!closed && clientWs.readyState === WebSocket.OPEN) {
      clientWs.send(JSON.stringify(payload));
    }
  };

  const closeSession = () => {
    closed = true;
    if (session) {
      try {
        session.close();
      } catch {
        // ignore
      }
      session = null;
    }
  };

  clientWs.on('message', async (rawData) => {
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(rawData.toString());
    } catch {
      safeSend({ type: 'error', message: 'Malformed WebSocket message.' });
      return;
    }

    const type = msg.type;

    if (type === 'start') {
      if (!getApiKey()) {
        safeSend({
          type: 'error',
          message:
            'GEMINI_API_KEY is not configured on the server. Add your key in Settings > Secrets.',
        });
        return;
      }

      if (session) {
        try {
          session.close();
        } catch {
          // ignore
        }
        session = null;
      }

      const voiceName =
        typeof msg.voiceName === 'string' && /^[A-Za-z0-9_-]{2,64}$/.test(msg.voiceName)
          ? msg.voiceName
          : 'Zephyr';
      const currentItem = msg.currentItem as
        | {
            id: string;
            symbol: string;
            label: string;
            language: string;
            phonicsPrompt?: string;
            transliteration?: string;
          }
        | undefined;
      const position = msg.position as { index: number; total: number } | undefined;

      try {
        const { liveAi } = ensureClients();
        session = await liveAi.live.connect({
          model: 'gemini-4-live',
          config: {
            responseModalities: [Modality.AUDIO],
            inputAudioTranscription: {},
            outputAudioTranscription: {},
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName },
              },
            },
            tools: [{ functionDeclarations: LIVE_QUEUE_TOOLS }],
            systemInstruction: buildLiveSystemInstruction(currentItem, position),
          },
          callbacks: {
            onopen: () => {
              safeSend({ type: 'ready', voiceName });
            },
            onmessage: (message: LiveServerMessage) => {
              const content = message.serverContent;
              if (content?.inputTranscription?.text) {
                safeSend({
                  type: 'inputTranscript',
                  text: content.inputTranscription.text,
                });
              }
              if (content?.outputTranscription?.text) {
                safeSend({
                  type: 'outputTranscript',
                  text: content.outputTranscription.text,
                });
              }
              for (const part of content?.modelTurn?.parts ?? []) {
                if (part.inlineData?.data) {
                  safeSend({
                    type: 'audio',
                    data: part.inlineData.data,
                  });
                }
              }
              if (content?.interrupted) {
                safeSend({ type: 'interrupted' });
              }
              if (content?.turnComplete) {
                safeSend({ type: 'turnComplete' });
              }

              const calls = message.toolCall?.functionCalls ?? [];
              if (calls.length > 0 && session) {
                for (const call of calls) {
                  safeSend({
                    type: 'toolAction',
                    name: call.name,
                    args: call.args ?? {},
                  });
                }
                session.sendToolResponse({
                  functionResponses: calls.map((call) => ({
                    id: call.id,
                    name: call.name,
                    response: { ok: true, status: 'executed' },
                  })),
                });
              }
            },
            onerror: (err: unknown) => {
              const formatted = formatGeminiError(err);
              safeSend({ type: 'error', message: formatted.message });
            },
            onclose: () => {
              safeSend({ type: 'closed' });
            },
          },
        });
      } catch (err) {
        const formatted = formatGeminiError(err);
        safeSend({ type: 'error', message: formatted.message });
      }
      return;
    }

    if (type === 'audio' && session && typeof msg.data === 'string' && msg.data.length <= 262_144) {
      try {
        session.sendRealtimeInput({
          audio: {
            data: msg.data,
            mimeType: 'audio/pcm;rate=16000',
          },
        });
      } catch (err) {
        const formatted = formatGeminiError(err);
        safeSend({ type: 'error', message: formatted.message });
      }
      return;
    }

    if (type === 'text' && session && typeof msg.text === 'string') {
      try {
        session.sendRealtimeInput({
          text: msg.text.slice(0, 400),
        });
      } catch {
        // ignore transient send errors
      }
      return;
    }

    if (type === 'contextUpdate' && session) {
      const currentItem = msg.currentItem as
        | {
            id: string;
            symbol: string;
            label: string;
            language: string;
            phonicsPrompt?: string;
            transliteration?: string;
          }
        | undefined;
      const position = msg.position as { index: number; total: number } | undefined;
      try {
        session.sendContextUpdate({
          systemInstruction: buildLiveSystemInstruction(currentItem, position),
        });
        if (currentItem && msg.announce) {
          session.sendRealtimeInput({
            text: `Next item ready: "${currentItem.symbol}" (${currentItem.label}). Announce it in 3 words or fewer.`,
          });
        }
      } catch {
        // fallback gracefully if session closed mid-update
      }
      return;
    }

    if (type === 'stop') {
      closeSession();
      safeSend({ type: 'closed' });
    }
  });

  clientWs.on('close', closeSession);
  clientWs.on('error', closeSession);
});

httpServer.on('upgrade', (request, socket, head) => {
  let pathname = '/';
  try {
    pathname = new URL(request.url ?? '/', 'http://localhost').pathname;
  } catch {
    socket.destroy();
    return;
  }
  if (pathname === '/api/live-audio') {
    liveWss.handleUpgrade(request, socket, head, (ws) => {
      liveWss.emit('connection', ws, request);
    });
  }
});

// ============================================================================
// VITE DEV MIDDLEWARE OR PRODUCTION STATIC ASSETS
// ============================================================================
async function startServer() {
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(DIST_DIR));
    app.use((_req, res) => {
      res.sendFile(path.join(DIST_DIR, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(
      `Tracing & Word List Studio server (${IS_PROD ? 'production' : 'development'}) listening on http://0.0.0.0:${PORT}`
    );
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
