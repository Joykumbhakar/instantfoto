import { getOrInitDeviceRecord } from '../credits.js';

function getDeviceKey(req, rawDeviceId) {
  const cleanId = String(rawDeviceId || req.headers['x-device-id'] || '').trim().slice(0, 80);
  if (cleanId) return `dev_${cleanId}`;
  const forwarded = req.headers['x-forwarded-for'];
  const ip = (typeof forwarded === 'string' ? forwarded.split(',')[0] : req.socket?.remoteAddress) || 'local';
  const ua = (req.headers['user-agent'] || 'browser').slice(0, 60);
  return `ip_${ip}_${ua}`;
}

export default function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).send('Method Not Allowed');
  }

  const parsedBody = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
  const { deviceId, cost = 1, action = 'Studio Edit' } = parsedBody;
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

  return res.status(200).json({
    allowed: true,
    credits: rec.credits,
    dailyLimit: rec.dailyLimit,
    dateKey: rec.dateKey,
    history: rec.history.slice(0, 10),
  });
}
