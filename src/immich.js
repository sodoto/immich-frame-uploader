import crypto from 'node:crypto';
import { openAsBlob } from 'node:fs';

function normalizeAlbum(album) {
  return {
    id: album.id,
    albumName: album.albumName || 'Untitled Album',
    description: album.description || '',
    assetCount: Number(album.assetCount ?? album.assets?.length ?? 0),
    albumThumbnailAssetId: album.albumThumbnailAssetId || null,
    updatedAt: album.updatedAt || album.createdAt || null,
    createdAt: album.createdAt || null,
    shared: Boolean(album.shared),
  };
}

function makeError(message, statusCode = 502, details = undefined) {
  const err = new Error(message);
  err.statusCode = statusCode;
  if (details !== undefined) err.details = details;
  return err;
}

async function parseErrorBody(response) {
  const text = await response.text().catch(() => '');
  if (!text) return `${response.status} ${response.statusText}`;
  try {
    const json = JSON.parse(text);
    if (Array.isArray(json.message)) return json.message.join('; ');
    return json.message || json.error || text;
  } catch {
    return text.slice(0, 300);
  }
}

export function createImmichClient(config) {
  if (config.demoMode) {
    return createDemoClient();
  }

  const baseUrl = config.immichUrl;
  const apiKey = config.immichApiKey;

  function ensureConfigured() {
    if (!baseUrl || !apiKey) {
      throw makeError(
        'Immich is not configured yet. Please set IMMICH_URL and IMMICH_API_KEY in your environment.',
        503
      );
    }
  }

  function authHeaders(extra = {}) {
    return {
      'x-api-key': apiKey,
      ...extra,
    };
  }

  async function apiFetch(path, options = {}) {
    ensureConfigured();
    const url = `${baseUrl}${path}`;
    let response;
    try {
      response = await fetch(url, {
        ...options,
        headers: authHeaders(options.headers || {}),
      });
    } catch (err) {
      throw makeError(
        `Could not reach Immich at ${baseUrl}. Check that Immich is running and reachable from this container.`,
        502,
        err.message
      );
    }
    return response;
  }

  async function buildUploadForm({ filePath, originalName, mimeType, fileCreatedAt, fileModifiedAt, fileSize, legacy }) {
    const blob = await openAsBlob(filePath, { type: mimeType || 'application/octet-stream' });
    const form = new FormData();
    form.append('assetData', blob, originalName);
    form.append('fileCreatedAt', fileCreatedAt);
    form.append('fileModifiedAt', fileModifiedAt);
    form.append('filename', originalName);

    if (legacy) {
      const fingerprint = crypto
        .createHash('sha1')
        .update(`${originalName}:${fileSize}:${fileModifiedAt}`)
        .digest('hex')
        .slice(0, 16);
      form.append('deviceAssetId', `framedrop-${fingerprint}`);
      form.append('deviceId', 'immich-frame-uploader');
    }

    return form;
  }

  return {
    isDemo: false,

    async checkConnection() {
      if (!baseUrl || !apiKey) {
        return {
          ok: false,
          configured: false,
          message: 'IMMICH_URL and IMMICH_API_KEY must be configured.',
        };
      }

      try {
        const res = await apiFetch('/api/albums', {
          headers: { Accept: 'application/json' },
        });

        if (res.ok) {
          return { ok: true, configured: true, message: 'Connected to Immich' };
        }

        const detail = await parseErrorBody(res);
        return {
          ok: false,
          configured: true,
          statusCode: res.status,
          message:
            res.status === 401 || res.status === 403
              ? `Immich rejected the API key (${detail}). Check key permissions.`
              : `Immich returned HTTP ${res.status}: ${detail}`,
        };
      } catch (err) {
        return {
          ok: false,
          configured: true,
          message: err.message,
        };
      }
    },

    async listAlbums() {
      const res = await apiFetch('/api/albums', {
        headers: { Accept: 'application/json' },
      });

      if (!res.ok) {
        const detail = await parseErrorBody(res);
        throw makeError(`Failed to load albums from Immich: ${detail}`, res.status);
      }

      const data = await res.json();
      if (!Array.isArray(data)) return [];
      return data
        .map(normalizeAlbum)
        .sort((a, b) => new Date(b.updatedAt || 0) - new Date(a.updatedAt || 0));
    },

    async createAlbum(albumName, description = '') {
      const res = await apiFetch('/api/albums', {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          albumName,
          ...(description ? { description } : {}),
        }),
      });

      if (!res.ok) {
        const detail = await parseErrorBody(res);
        throw makeError(`Failed to create album in Immich: ${detail}`, res.status);
      }

      const created = await res.json();
      return normalizeAlbum(created);
    },

    async uploadAsset(fileInfo) {
      // Try modern Immich v3+ payload first (no deviceAssetId/deviceId).
      let form = await buildUploadForm({ ...fileInfo, legacy: false });
      let res = await apiFetch('/api/assets', {
        method: 'POST',
        headers: { Accept: 'application/json' },
        body: form,
      });

      // Automatic compatibility fallback for Immich v1.x / v2.x which required deviceAssetId & deviceId.
      if (res.status === 400) {
        const errText = await parseErrorBody(res);
        if (/deviceAssetId|deviceId/i.test(errText)) {
          form = await buildUploadForm({ ...fileInfo, legacy: true });
          res = await apiFetch('/api/assets', {
            method: 'POST',
            headers: { Accept: 'application/json' },
            body: form,
          });
        } else {
          throw makeError(`Immich rejected "${fileInfo.originalName}": ${errText}`, 400);
        }
      }

      if (!res.ok) {
        const detail = await parseErrorBody(res);
        throw makeError(`Upload failed for "${fileInfo.originalName}": ${detail}`, res.status);
      }

      const result = await res.json();
      return {
        id: result.id,
        status: result.status || (res.status === 200 ? 'duplicate' : 'created'),
      };
    },

    async addAssetsToAlbum(albumId, assetIds) {
      const res = await apiFetch(`/api/albums/${encodeURIComponent(albumId)}/assets`, {
        method: 'PUT',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ ids: assetIds }),
      });

      if (!res.ok) {
        const detail = await parseErrorBody(res);
        throw makeError(`Failed to add photos to album: ${detail}`, res.status);
      }

      return res.json();
    },

    async fetchThumbnail(assetId) {
      const res = await apiFetch(`/api/assets/${encodeURIComponent(assetId)}/thumbnail`, {
        headers: { Accept: 'image/*' },
      });

      if (!res.ok) {
        return { ok: false, status: res.status };
      }

      const contentType = res.headers.get('content-type') || 'image/webp';
      const arrayBuffer = await res.arrayBuffer();
      return {
        ok: true,
        status: 200,
        contentType,
        buffer: Buffer.from(arrayBuffer),
      };
    },
  };
}

function createDemoClient() {
  const now = Date.now();
  const albums = [
    {
      id: '11111111-1111-4111-8111-111111111111',
      albumName: 'Cadre - Salon',
      description: 'Cadre photo principal du salon',
      assetCount: 42,
      albumThumbnailAssetId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
      updatedAt: new Date(now - 1000 * 60 * 45).toISOString(),
      createdAt: new Date(now - 1000 * 60 * 60 * 24 * 60).toISOString(),
      shared: true,
    },
    {
      id: '22222222-2222-4222-8222-222222222222',
      albumName: 'Cadre - Cuisine',
      description: 'Moments préférés en famille',
      assetCount: 19,
      albumThumbnailAssetId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2',
      updatedAt: new Date(now - 1000 * 60 * 60 * 18).toISOString(),
      createdAt: new Date(now - 1000 * 60 * 60 * 24 * 30).toISOString(),
      shared: false,
    },
    {
      id: '33333333-3333-4333-8333-333333333333',
      albumName: 'Vacances d’été 2026',
      description: 'Photos à la plage',
      assetCount: 84,
      albumThumbnailAssetId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3',
      updatedAt: new Date(now - 1000 * 60 * 60 * 24 * 5).toISOString(),
      createdAt: new Date(now - 1000 * 60 * 60 * 24 * 12).toISOString(),
      shared: true,
    },
    {
      id: '44444444-4444-4444-8444-444444444444',
      albumName: 'Fêtes et anniversaires',
      description: '',
      assetCount: 31,
      albumThumbnailAssetId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4',
      updatedAt: new Date(now - 1000 * 60 * 60 * 24 * 14).toISOString(),
      createdAt: new Date(now - 1000 * 60 * 60 * 24 * 90).toISOString(),
      shared: false,
    },
  ];

  const uploadedNames = new Map();

  const demoPalettes = {
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1': ['#E8A87C', '#C38D9E', 'Salon'],
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2': ['#85CDCA', '#41B3A3', 'Cuisine'],
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3': ['#F6D365', '#FDA085', 'Vacances'],
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4': ['#D4A5A5', '#9A6B6B', 'Souvenirs'],
  };

  return {
    isDemo: true,

    async checkConnection() {
      return {
        ok: true,
        configured: true,
        demo: true,
        message: 'Running in Demo Mode (mock Immich server)',
      };
    },

    async listAlbums() {
      return [...albums].sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt));
    },

    async createAlbum(albumName, description = '') {
      const album = {
        id: crypto.randomUUID(),
        albumName,
        description,
        assetCount: 0,
        albumThumbnailAssetId: null,
        updatedAt: new Date().toISOString(),
        createdAt: new Date().toISOString(),
        shared: false,
      };
      albums.unshift(album);
      return album;
    },

    async uploadAsset({ originalName }) {
      const existingId = uploadedNames.get(originalName);
      if (existingId) {
        return { id: existingId, status: 'duplicate' };
      }
      const id = crypto.randomUUID();
      uploadedNames.set(originalName, id);
      return { id, status: 'created' };
    },

    async addAssetsToAlbum(albumId, assetIds) {
      const album = albums.find((a) => a.id === albumId);
      if (!album) {
        throw makeError('Album not found', 404);
      }
      album.assetCount += assetIds.length;
      album.updatedAt = new Date().toISOString();
      if (!album.albumThumbnailAssetId && assetIds[0]) {
        album.albumThumbnailAssetId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
      }
      return assetIds.map((id) => ({ id, success: true }));
    },

    async fetchThumbnail(assetId) {
      const [c1, c2, label] = demoPalettes[assetId] || ['#C88A65', '#8C5B3E', 'Photo'];
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="240" viewBox="0 0 320 240">
        <defs>
          <linearGradient id="g" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stop-color="${c1}"/>
            <stop offset="100%" stop-color="${c2}"/>
          </linearGradient>
        </defs>
        <rect width="320" height="240" fill="url(#g)"/>
        <circle cx="235" cy="72" r="32" fill="rgba(255,255,255,0.28)"/>
        <path d="M0 190 Q90 125 180 170 T320 155 L320 240 L0 240 Z" fill="rgba(38,33,29,0.22)"/>
        <text x="20" y="218" font-family="system-ui, sans-serif" font-size="14" font-weight="600" fill="rgba(255,255,255,0.85)">${label}</text>
      </svg>`;
      return {
        ok: true,
        status: 200,
        contentType: 'image/svg+xml',
        buffer: Buffer.from(svg, 'utf8'),
      };
    },
  };
}
