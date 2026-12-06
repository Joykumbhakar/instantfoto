export default function handler(req, res) {
  const geminiConfigured = Boolean(
    process.env.GEMINI_API_KEY ||
      process.env.GOOGLE_API_KEY ||
      process.env.GOOGLE_GENERATIVE_AI_API_KEY
  );
  const removeBgConfigured = Boolean(
    process.env.REMOVE_BG_KEY ||
      process.env.REMOVEBG_API_KEY ||
      process.env.REMOVE_BG_API_KEY
  );

  return res.status(200).json({
    geminiConfigured,
    removeBgConfigured,
    freeNeuralBgReady: true,
    platform: process.env.VERCEL ? 'vercel' : 'node',
  });
}
