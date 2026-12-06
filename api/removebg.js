export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).send('Method Not Allowed');
  }

  // Support REMOVE_BG_KEY, REMOVEBG_API_KEY, or REMOVE_BG_API_KEY in Vercel Environment Variables
  const REMOVE_BG_KEY =
    process.env.REMOVE_BG_KEY ||
    process.env.REMOVEBG_API_KEY ||
    process.env.REMOVE_BG_API_KEY;

  if (!REMOVE_BG_KEY) {
    return res.status(503).json({
      error: 'Missing REMOVE_BG_KEY in Vercel Environment Variables',
      fallback: 'client',
    });
  }

  try {
    const parsedBody =
      typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};

    const response = await fetch('https://api.remove.bg/v1.0/removebg', {
      method: 'POST',
      headers: {
        'X-Api-Key': REMOVE_BG_KEY,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(parsedBody),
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
    res.setHeader('Cache-Control', 'no-store');
    return res.send(Buffer.from(arrayBuffer));
  } catch (error) {
    return res.status(500).json({
      error: error.message || 'Remove.bg proxy failed',
      fallback: 'client',
    });
  }
}