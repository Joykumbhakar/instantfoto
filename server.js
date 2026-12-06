import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = 3000;
const HOST = '0.0.0.0';

app.use(express.json({ limit: '50mb' }));

function getGeminiClient() {
  const apiKey =
    process.env.GEMINI_API_KEY ||
    process.env.GOOGLE_API_KEY ||
    process.env.GOOGLE_GENERATIVE_AI_API_KEY;
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function getRemoveBgKey() {
  return (
    process.env.REMOVE_BG_KEY ||
    process.env.REMOVEBG_API_KEY ||
    process.env.REMOVE_BG_API_KEY ||
    ''
  );
}

app.get('/api/status', (_req, res) => {
  return res.json({
    geminiConfigured: Boolean(
      process.env.GEMINI_API_KEY ||
        process.env.GOOGLE_API_KEY ||
        process.env.GOOGLE_GENERATIVE_AI_API_KEY
    ),
    removeBgConfigured: Boolean(getRemoveBgKey()),
    freeNeuralBgReady: true,
    platform: process.env.VERCEL ? 'vercel' : 'node',
  });
});

function normalizeModelName(rawModel) {
  if (!rawModel) return 'gemini-4-hydrogen';
  if (rawModel === 'gemini-2.5-flash-preview-09-2025') return 'gemini-4-hydrogen';
  if (rawModel === 'gemini-2.5-flash-image-preview') return 'gemini-3.1-flash-lite-image';
  return rawModel;
}

async function handleGeminiProxy(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).send('Method Not Allowed');
  }

  const ai = getGeminiClient();
  if (!ai) {
    return res.status(500).json({
      error: 'Missing Gemini API Key. Please add GEMINI_API_KEY in your Environment Variables.',
    });
  }

  const model = normalizeModelName(req.query.model);

  try {
    const { contents, config, generationConfig, systemInstruction } = req.body || {};
    const mergedConfig = {
      ...(generationConfig || {}),
      ...(config || {}),
    };
    if (systemInstruction && !mergedConfig.systemInstruction) {
      mergedConfig.systemInstruction = systemInstruction;
    }

    // For gemini-3.1-flash-lite-image, allow both text and image modalities so SDK image output succeeds reliably
    if (model.includes('image') && Array.isArray(mergedConfig.responseModalities)) {
      if (mergedConfig.responseModalities.length === 1 && mergedConfig.responseModalities[0] === 'IMAGE') {
        mergedConfig.responseModalities = ['TEXT', 'IMAGE'];
      }
    }

    const params = {
      model,
      contents,
    };
    if (Object.keys(mergedConfig).length > 0) {
      params.config = mergedConfig;
    }

    const response = await ai.models.generateContent(params);
    let text = '';
    try {
      text = response.text || '';
    } catch (_) {
      text = '';
    }

    return res.status(200).json({
      candidates: response.candidates,
      text,
    });
  } catch (error) {
    console.error('Gemini Proxy Error:', error);
    const status = error?.status || 500;
    return res.status(status).json({
      error: error?.message || 'Failed to call Gemini API',
    });
  }
}

app.all('/api/gemini', handleGeminiProxy);
app.all('/api/gemini_backend_route', handleGeminiProxy);

// --- Device-Bound Daily Credits System (1 Device, 1 User = 10 Credits / Day) ---
const DAILY_CREDIT_LIMIT = 10;
const deviceCreditsStore = new Map();

function getTodayDateKey() {
  return new Date().toISOString().slice(0, 10);
}

function getDeviceKey(req, rawDeviceId) {
  const cleanId = String(rawDeviceId || '').trim().slice(0, 80);
  if (cleanId) return `dev_${cleanId}`;
  const forwarded = req.headers['x-forwarded-for'];
  const ip = (typeof forwarded === 'string' ? forwarded.split(',')[0] : req.socket?.remoteAddress) || 'local';
  const ua = (req.headers['user-agent'] || 'browser').slice(0, 60);
  return `ip_${ip}_${ua}`;
}

function getOrInitDeviceRecord(deviceKey) {
  const today = getTodayDateKey();
  let rec = deviceCreditsStore.get(deviceKey);
  if (!rec || rec.dateKey !== today) {
    rec = {
      deviceKey,
      dateKey: today,
      credits: DAILY_CREDIT_LIMIT,
      dailyLimit: DAILY_CREDIT_LIMIT,
      history: [],
    };
    deviceCreditsStore.set(deviceKey, rec);
  }
  return rec;
}

app.get('/api/credits', (req, res) => {
  const deviceKey = getDeviceKey(req, req.query.deviceId);
  const rec = getOrInitDeviceRecord(deviceKey);
  return res.json({
    deviceId: rec.deviceKey,
    dateKey: rec.dateKey,
    credits: rec.credits,
    dailyLimit: rec.dailyLimit,
    history: rec.history.slice(0, 10),
  });
});

app.post('/api/credits/use', (req, res) => {
  const { deviceId, cost = 1, action = 'Studio Edit' } = req.body || {};
  const numericCost = Math.max(1, Math.min(10, Number(cost) || 1));
  const deviceKey = getDeviceKey(req, deviceId);
  const rec = getOrInitDeviceRecord(deviceKey);

  if (rec.credits < numericCost) {
    return res.status(403).json({
      allowed: false,
      credits: rec.credits,
      dailyLimit: rec.dailyLimit,
      dateKey: rec.dateKey,
      error: `Daily credit limit reached (${rec.credits}/${rec.dailyLimit} left). Resets tomorrow!`,
    });
  }

  rec.credits -= numericCost;
  rec.history.unshift({
    action,
    cost: numericCost,
    remaining: rec.credits,
    time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
  });

  return res.json({
    allowed: true,
    credits: rec.credits,
    dailyLimit: rec.dailyLimit,
    dateKey: rec.dateKey,
    history: rec.history.slice(0, 10),
  });
});

app.all('/api/removebg', async (req, res) => {
  if (req.method !== 'POST') {
    return res.status(405).send('Method Not Allowed');
  }

  const REMOVE_BG_KEY = getRemoveBgKey();
  if (!REMOVE_BG_KEY) {
    return res.status(503).json({
      error: 'Missing Remove.bg API Key',
      fallback: 'client',
    });
  }

  try {
    const response = await fetch('https://api.remove.bg/v1.0/removebg', {
      method: 'POST',
      headers: {
        'X-Api-Key': REMOVE_BG_KEY,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(req.body),
    });

    if (!response.ok) {
      const errText = await response.text();
      console.error('Remove.bg Error:', errText);
      return res.status(response.status).json({
        error: 'Remove.bg processing failed',
        details: errText,
        fallback: 'client',
      });
    }

    const arrayBuffer = await response.arrayBuffer();
    res.setHeader('Content-Type', 'image/png');
    return res.send(Buffer.from(arrayBuffer));
  } catch (error) {
    return res.status(500).json({
      error: error.message,
      fallback: 'client',
    });
  }
});

app.use(express.static(path.join(__dirname)));

app.listen(PORT, HOST, () => {
  console.log(`Server running at http://${HOST}:${PORT}`);
});
