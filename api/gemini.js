export const config = { runtime: 'edge' };

function resolvePublicGeminiModel(rawModel) {
  if (!rawModel) return 'gemini-2.5-flash';
  // Translate internal studio aliases to standard Google AI Studio / Gemini REST API model IDs for Vercel hosting
  if (rawModel === 'gemini-4-hydrogen' || rawModel === 'gemini-2.5-flash-preview-09-2025') {
    return 'gemini-2.5-flash';
  }
  if (rawModel === 'gemini-2.5-flash-image-preview' || rawModel === 'gemini-3.1-flash-lite-image') {
    return 'gemini-2.5-flash-image';
  }
  return rawModel;
}

async function callGeminiGenerateContent(model, apiKey, payload) {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${apiKey}`;
  return fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export default async function handler(req) {
  if (req.method !== 'POST') {
    return new Response('Method Not Allowed', { status: 405 });
  }

  const url = new URL(req.url);
  const rawModel = url.searchParams.get('model') || 'gemini-2.5-flash';
  const primaryModel = resolvePublicGeminiModel(rawModel);

  // Support standard Vercel environment variable names
  const GEMINI_API_KEY =
    process.env.GEMINI_API_KEY ||
    process.env.GOOGLE_API_KEY ||
    process.env.GOOGLE_GENERATIVE_AI_API_KEY;

  if (!GEMINI_API_KEY) {
    return new Response(
      JSON.stringify({
        error: 'Missing GEMINI_API_KEY in Vercel Environment Variables. Add GEMINI_API_KEY in Vercel Project Settings > Environment Variables and redeploy.',
      }),
      {
        status: 500,
        headers: { 'Content-Type': 'application/json' },
      }
    );
  }

  try {
    const rawBody = await req.json();
    const { contents, config: reqConfig, generationConfig, systemInstruction } = rawBody || {};
    const mergedGenerationConfig = {
      ...(generationConfig || {}),
      ...(reqConfig || {}),
    };

    const isImageModel = primaryModel.includes('image') || rawModel.includes('image');
    if (isImageModel && Array.isArray(mergedGenerationConfig.responseModalities)) {
      if (
        mergedGenerationConfig.responseModalities.length === 1 &&
        mergedGenerationConfig.responseModalities[0] === 'IMAGE'
      ) {
        mergedGenerationConfig.responseModalities = ['TEXT', 'IMAGE'];
      }
    }

    const restPayload = { contents };
    if (Object.keys(mergedGenerationConfig).length > 0) {
      restPayload.generationConfig = mergedGenerationConfig;
    }
    if (systemInstruction) {
      restPayload.systemInstruction =
        typeof systemInstruction === 'string'
          ? { parts: [{ text: systemInstruction }] }
          : systemInstruction;
    }

    let response = await callGeminiGenerateContent(primaryModel, GEMINI_API_KEY, restPayload);

    // Automatic model fallback if the requested preview/image model ID is unavailable on the user's API key tier
    if (!response.ok && (response.status === 404 || response.status === 400)) {
      const fallbackModel = isImageModel ? 'gemini-2.0-flash-exp-image-generation' : 'gemini-2.5-flash';
      if (fallbackModel !== primaryModel) {
        const retryResp = await callGeminiGenerateContent(fallbackModel, GEMINI_API_KEY, restPayload);
        if (retryResp.ok) {
          response = retryResp;
        }
      }
    }

    const data = await response.json();
    if (!response.ok) {
      return new Response(
        JSON.stringify({
          error: data?.error?.message || 'Gemini API request failed on Vercel',
          details: data?.error || data,
        }),
        {
          status: response.status,
          headers: { 'Content-Type': 'application/json' },
        }
      );
    }

    return new Response(JSON.stringify(data), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (error) {
    console.error('Gemini Proxy Error:', error);
    return new Response(
      JSON.stringify({ error: error?.message || 'Failed to call Gemini API' }),
      {
        status: 500,
        headers: { 'Content-Type': 'application/json' },
      }
    );
  }
}