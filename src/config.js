import crypto from 'node:crypto';
import 'dotenv/config';

function parseBool(value, defaultValue = false) {
  if (value === undefined || value === null || value === '') return defaultValue;
  return ['true', '1', 'yes', 'on'].includes(String(value).trim().toLowerCase());
}

function parsePositiveInt(value, defaultValue) {
  const num = Number.parseInt(value, 10);
  return Number.isFinite(num) && num > 0 ? num : defaultValue;
}

export function loadConfig(env = process.env) {
  const immichUrl = (env.IMMICH_URL || '').trim().replace(/\/+$/, '');
  const immichApiKey = (env.IMMICH_API_KEY || '').trim();
  const appPin = (env.APP_PIN || '').trim();
  const filterModeRaw = (env.ALBUM_FILTER_MODE || 'contains').trim().toLowerCase();

  return {
    port: parsePositiveInt(env.PORT, 3000),
    immichUrl,
    immichApiKey,
    appTitle: (env.APP_TITLE || 'Notre Cadre Photo').trim() || 'Notre Cadre Photo',
    appPin,
    sessionSecret:
      (env.SESSION_SECRET || '').trim() ||
      crypto.createHash('sha256').update(`framedrop:${appPin}:${immichApiKey || 'local'}`).digest('hex'),
    albumFilter: (env.ALBUM_FILTER || '').trim(),
    albumFilterMode: filterModeRaw === 'prefix' ? 'prefix' : 'contains',
    lockAlbumFilter: parseBool(env.LOCK_ALBUM_FILTER, false),
    newAlbumPrefix: (env.NEW_ALBUM_PREFIX || '').trim(),
    allowVideos: parseBool(env.ALLOW_VIDEOS, false),
    maxFileSizeMb: parsePositiveInt(env.MAX_FILE_SIZE_MB, 100),
    kioskConfigPath: (env.KIOSK_CONFIG_PATH || '').trim(),
    kioskUrl: (env.KIOSK_URL || '').trim().replace(/\/+$/, ''),
    demoMode: parseBool(env.DEMO_MODE, false),
  };
}
