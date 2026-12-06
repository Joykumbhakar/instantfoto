const DAILY_CREDIT_LIMIT = 10;
const deviceCreditsStore = globalThis.__govphotoCreditsStore || (globalThis.__govphotoCreditsStore = new Map());

function getTodayDateKey() {
  return new Date().toISOString().slice(0, 10);
}

function getDeviceKey(req, rawDeviceId) {
  const cleanId = String(rawDeviceId || req.headers['x-device-id'] || '').trim().slice(0, 80);
  if (cleanId) return `dev_${cleanId}`;
  const forwarded = req.headers['x-forwarded-for'];
  const ip = (typeof forwarded === 'string' ? forwarded.split(',')[0] : req.socket?.remoteAddress) || 'local';
  const ua = (req.headers['user-agent'] || 'browser').slice(0, 60);
  return `ip_${ip}_${ua}`;
}

export function getOrInitDeviceRecord(deviceKey) {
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

export default function handler(req, res) {
  const deviceKey = getDeviceKey(req, req.query?.deviceId);
  const rec = getOrInitDeviceRecord(deviceKey);
  return res.status(200).json({
    deviceId: rec.deviceKey,
    dateKey: rec.dateKey,
    date: rec.dateKey,
    credits: rec.credits,
    dailyLimit: rec.dailyLimit,
    history: rec.history.slice(0, 10),
  });
}
