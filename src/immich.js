import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import { openAsBlob } from 'node:fs';

function normalizeAsset(asset) {
  return {
    id: asset.id,
    originalFileName: asset.originalFileName || 'photo.jpg',
    type: asset.type || 'IMAGE',
    fileCreatedAt: asset.fileCreatedAt || asset.localDateTime || asset.createdAt || null,
    fileModifiedAt: asset.fileModifiedAt || asset.updatedAt || null,
    width: asset.exifInfo?.exifImageWidth || asset.width || null,
    height: asset.exifInfo?.exifImageHeight || asset.height || null,
  };
}

function normalizeAlbum(album) {
  const assets = Array.isArray(album.assets) ? album.assets.map(normalizeAsset) : undefined;
  return {
    id: album.id,
    albumName: album.albumName || 'Album sans titre',
    description: album.description || '',
    assetCount: Number(album.assetCount ?? assets?.length ?? 0),
    albumThumbnailAssetId: album.albumThumbnailAssetId || null,
    updatedAt: album.updatedAt || album.createdAt || null,
    createdAt: album.createdAt || null,
    shared: Boolean(album.shared),
    ...(assets !== undefined ? { assets } : {}),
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
        'Immich n’est pas encore configuré. Définissez IMMICH_URL et IMMICH_API_KEY dans votre environnement.',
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
        `Impossible de joindre Immich à l’adresse ${baseUrl}. Vérifiez qu’Immich est bien démarré.`,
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
          message: 'IMMICH_URL et IMMICH_API_KEY doivent être configurés.',
        };
      }

      try {
        const res = await apiFetch('/api/albums', {
          headers: { Accept: 'application/json' },
        });

        if (res.ok) {
          return { ok: true, configured: true, message: 'Connecté à Immich' };
        }

        const detail = await parseErrorBody(res);
        return {
          ok: false,
          configured: true,
          statusCode: res.status,
          message:
            res.status === 401 || res.status === 403
              ? `Immich a refusé la clé API (${detail}). Vérifiez ses permissions.`
              : `Immich a renvoyé HTTP ${res.status} : ${detail}`,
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
        throw makeError(`Impossible de charger les albums Immich : ${detail}`, res.status);
      }

      const data = await res.json();
      if (!Array.isArray(data)) return [];
      return data
        .map(normalizeAlbum)
        .sort((a, b) => new Date(b.updatedAt || 0) - new Date(a.updatedAt || 0));
    },

    async getAlbum(albumId) {
      const res = await apiFetch(`/api/albums/${encodeURIComponent(albumId)}`, {
        headers: { Accept: 'application/json' },
      });

      if (!res.ok) {
        const detail = await parseErrorBody(res);
        throw makeError(`Impossible de charger cet album : ${detail}`, res.status);
      }

      const data = await res.json();
      const album = normalizeAlbum(data);

      // Immich v1/v2 returns embedded `assets` directly; Immich v3 removed `assets` from GET /api/albums/{id}.
      if (Array.isArray(album.assets) && (album.assets.length > 0 || album.assetCount === 0)) {
        return album;
      }

      if (album.assetCount === 0) {
        album.assets = [];
        return album;
      }

      let lastAuthError = null;

      // Strategy 1: Public metadata search API (POST /api/search/metadata with albumIds)
      try {
        const collected = [];
        let page = 1;
        let nextCursor = null;
        const maxPages = 10;

        while (page <= maxPages) {
          const body = nextCursor
            ? { albumIds: [albumId], size: 250, cursor: nextCursor }
            : { albumIds: [albumId], size: 250, page };

          const searchRes = await apiFetch('/api/search/metadata', {
            method: 'POST',
            headers: {
              Accept: 'application/json',
              'Content-Type': 'application/json',
            },
            body: JSON.stringify(body),
          });

          if (searchRes.status === 401 || searchRes.status === 403) {
            lastAuthError = await parseErrorBody(searchRes);
            break;
          }
          if (!searchRes.ok) break;

          const searchJson = await searchRes.json();
          const items = Array.isArray(searchJson?.assets?.items)
            ? searchJson.assets.items
            : Array.isArray(searchJson?.items)
              ? searchJson.items
              : Array.isArray(searchJson)
                ? searchJson
                : [];

          for (const item of items) {
            collected.push(normalizeAsset(item));
          }

          if (searchJson?.assets?.nextCursor) {
            nextCursor = searchJson.assets.nextCursor;
            page += 1;
          } else if (searchJson?.assets?.nextPage) {
            page = Number(searchJson.assets.nextPage);
            if (!Number.isFinite(page) || page <= 1) break;
          } else {
            break;
          }
        }

        if (collected.length > 0) {
          album.assets = collected;
          return album;
        }
      } catch {
        // Fall through to timeline buckets fallback
      }

      // Strategy 2: Timeline buckets fallback (GET /api/timeline/buckets + /api/timeline/bucket)
      try {
        const bucketsRes = await apiFetch(
          `/api/timeline/buckets?albumId=${encodeURIComponent(albumId)}`,
          { headers: { Accept: 'application/json' } }
        );

        if (bucketsRes.status === 401 || bucketsRes.status === 403) {
          lastAuthError = lastAuthError || (await parseErrorBody(bucketsRes));
        } else if (bucketsRes.ok) {
          const buckets = await bucketsRes.json();
          const collected = [];

          if (Array.isArray(buckets)) {
            for (const bucket of buckets) {
              if (Array.isArray(bucket.assets) && bucket.assets.length > 0) {
                for (const item of bucket.assets) collected.push(normalizeAsset(item));
                continue;
              }
              const tb = bucket.timeBucket;
              if (!tb) continue;

              const bRes = await apiFetch(
                `/api/timeline/bucket?albumId=${encodeURIComponent(albumId)}&timeBucket=${encodeURIComponent(tb)}`,
                { headers: { Accept: 'application/json' } }
              );
              if (!bRes.ok) continue;
              const bData = await bRes.json();

              if (Array.isArray(bData)) {
                for (const item of bData) collected.push(normalizeAsset(item));
              } else if (bData && Array.isArray(bData.id)) {
                // Immich columnar timeline response format
                for (let i = 0; i < bData.id.length; i += 1) {
                  collected.push(
                    normalizeAsset({
                      id: bData.id[i],
                      originalFileName: bData.originalFileName?.[i] || 'photo.jpg',
                      type: bData.isImage?.[i] === false ? 'VIDEO' : 'IMAGE',
                      fileCreatedAt: bData.fileCreatedAt?.[i] || bData.localDateTime?.[i] || null,
                    })
                  );
                }
              }
            }
          }

          if (collected.length > 0) {
            album.assets = collected;
            return album;
          }
        }
      } catch {
        // Handled below
      }

      if (lastAuthError) {
        throw makeError(
          `Clé API Immich sans permission de lecture des photos (${lastAuthError}). Ajoutez « asset.read » à votre clé API dans Immich.`,
          403
        );
      }

      album.assets = [];
      return album;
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
        throw makeError(`Impossible de créer l’album dans Immich : ${detail}`, res.status);
      }

      const created = await res.json();
      return normalizeAlbum(created);
    },

    async updateAlbum(albumId, updates) {
      const payload = {};
      if (updates.albumName !== undefined) payload.albumName = updates.albumName;
      if (updates.description !== undefined) payload.description = updates.description;
      if (updates.albumThumbnailAssetId !== undefined) {
        payload.albumThumbnailAssetId = updates.albumThumbnailAssetId;
      }

      const res = await apiFetch(`/api/albums/${encodeURIComponent(albumId)}`, {
        method: 'PATCH',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        const detail = await parseErrorBody(res);
        throw makeError(`Impossible de modifier l’album : ${detail}`, res.status);
      }

      const updated = await res.json();
      return normalizeAlbum(updated);
    },

    async deleteAlbum(albumId) {
      const res = await apiFetch(`/api/albums/${encodeURIComponent(albumId)}`, {
        method: 'DELETE',
        headers: { Accept: 'application/json' },
      });

      if (!res.ok) {
        const detail = await parseErrorBody(res);
        throw makeError(
          res.status === 403
            ? `Clé API Immich sans permission de suppression d’album (${detail}). Ajoutez « album.delete » à votre clé API.`
            : `Impossible de supprimer l’album : ${detail}`,
          res.status
        );
      }

      return { ok: true };
    },

    async uploadAsset(fileInfo) {
      let form = await buildUploadForm({ ...fileInfo, legacy: false });
      let res = await apiFetch('/api/assets', {
        method: 'POST',
        headers: { Accept: 'application/json' },
        body: form,
      });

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
          throw makeError(`Immich a refusé « ${fileInfo.originalName} » : ${errText}`, 400);
        }
      }

      if (!res.ok) {
        const detail = await parseErrorBody(res);
        throw makeError(`Échec de l’envoi pour « ${fileInfo.originalName} » : ${detail}`, res.status);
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
        throw makeError(`Impossible d’ajouter les photos à l’album : ${detail}`, res.status);
      }

      return res.json();
    },

    async removeAssetsFromAlbum(albumId, assetIds) {
      // Immich v3 uses { assetIds }, while v1/v2 used { ids }. Try v3 first, fall back cleanly on 400.
      let res = await apiFetch(`/api/albums/${encodeURIComponent(albumId)}/assets`, {
        method: 'DELETE',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ assetIds }),
      });

      if (res.status === 400) {
        res = await apiFetch(`/api/albums/${encodeURIComponent(albumId)}/assets`, {
          method: 'DELETE',
          headers: {
            Accept: 'application/json',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ ids: assetIds }),
        });
      }

      if (!res.ok) {
        const detail = await parseErrorBody(res);
        throw makeError(`Impossible de retirer les photos de l’album : ${detail}`, res.status);
      }

      if (res.status === 204) return { ok: true };
      return res.json().catch(() => ({ ok: true }));
    },

    async fetchThumbnail(assetId, size = 'thumbnail') {
      const safeSize = ['thumbnail', 'preview', 'fullsize'].includes(size) ? size : 'thumbnail';
      const res = await apiFetch(
        `/api/assets/${encodeURIComponent(assetId)}/thumbnail?size=${encodeURIComponent(safeSize)}`,
        {
          headers: { Accept: 'image/*' },
        }
      );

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

  const demoAssets = new Map([
    [
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
      {
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
        originalFileName: 'coucher-soleil-salon.jpg',
        type: 'IMAGE',
        fileCreatedAt: new Date(now - 1000 * 60 * 60 * 24 * 2).toISOString(),
        palette: ['#E8A87C', '#C38D9E', 'Coucher de soleil', '#FFF4E6'],
      },
    ],
    [
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa5',
      {
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa5',
        originalFileName: 'balade-automne.jpg',
        type: 'IMAGE',
        fileCreatedAt: new Date(now - 1000 * 60 * 60 * 24 * 4).toISOString(),
        palette: ['#D97D54', '#7A4934', 'Balade en forêt', '#FFE9D6'],
      },
    ],
    [
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa6',
      {
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa6',
        originalFileName: 'jardin-matin.jpg',
        type: 'IMAGE',
        fileCreatedAt: new Date(now - 1000 * 60 * 60 * 24 * 7).toISOString(),
        palette: ['#8CB369', '#4A7C59', 'Jardin au matin', '#F2FAEB'],
      },
    ],
    [
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2',
      {
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2',
        originalFileName: 'cafe-dimanche.jpg',
        type: 'IMAGE',
        fileCreatedAt: new Date(now - 1000 * 60 * 60 * 24 * 3).toISOString(),
        palette: ['#85CDCA', '#41B3A3', 'Café du dimanche', '#E8FAF8'],
      },
    ],
    [
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa7',
      {
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa7',
        originalFileName: 'gateau-maison.jpg',
        type: 'IMAGE',
        fileCreatedAt: new Date(now - 1000 * 60 * 60 * 24 * 9).toISOString(),
        palette: ['#E2B49A', '#9C6644', 'Goûter en famille', '#FFF3EB'],
      },
    ],
    [
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3',
      {
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3',
        originalFileName: 'plage-ete-2026.jpg',
        type: 'IMAGE',
        fileCreatedAt: new Date(now - 1000 * 60 * 60 * 24 * 15).toISOString(),
        palette: ['#F6D365', '#FDA085', 'Plage au soleil', '#FFF9E6'],
      },
    ],
    [
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa8',
      {
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa8',
        originalFileName: 'voilier-mer.jpg',
        type: 'IMAGE',
        fileCreatedAt: new Date(now - 1000 * 60 * 60 * 24 * 16).toISOString(),
        palette: ['#56CCF2', '#2F80ED', 'Sortie en mer', '#EAF7FF'],
      },
    ],
    [
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4',
      {
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4',
        originalFileName: 'anniversaire-bougies.jpg',
        type: 'IMAGE',
        fileCreatedAt: new Date(now - 1000 * 60 * 60 * 24 * 25).toISOString(),
        palette: ['#D4A5A5', '#9A6B6B', 'Anniversaire', '#FDF0F0'],
      },
    ],
  ]);

  const storedBuffers = new Map(); // assetId -> { buffer, contentType }
  const uploadedHashes = new Map();

  const albums = [
    {
      id: '11111111-1111-4111-8111-111111111111',
      albumName: 'Cadre - Salon',
      description: 'Cadre photo principal du salon',
      assetIds: [
        'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
        'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa5',
        'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa6',
      ],
      albumThumbnailAssetId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
      updatedAt: new Date(now - 1000 * 60 * 45).toISOString(),
      createdAt: new Date(now - 1000 * 60 * 60 * 24 * 60).toISOString(),
      shared: true,
    },
    {
      id: '22222222-2222-4222-8222-222222222222',
      albumName: 'Cadre - Cuisine',
      description: 'Moments préférés en famille',
      assetIds: [
        'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2',
        'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa7',
      ],
      albumThumbnailAssetId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2',
      updatedAt: new Date(now - 1000 * 60 * 60 * 18).toISOString(),
      createdAt: new Date(now - 1000 * 60 * 60 * 24 * 30).toISOString(),
      shared: false,
    },
    {
      id: '33333333-3333-4333-8333-333333333333',
      albumName: 'Vacances d’été 2026',
      description: 'Photos à la plage',
      assetIds: [
        'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3',
        'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa8',
      ],
      albumThumbnailAssetId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3',
      updatedAt: new Date(now - 1000 * 60 * 60 * 24 * 5).toISOString(),
      createdAt: new Date(now - 1000 * 60 * 60 * 24 * 12).toISOString(),
      shared: true,
    },
    {
      id: '44444444-4444-4444-8444-444444444444',
      albumName: 'Fêtes et anniversaires',
      description: '',
      assetIds: ['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4'],
      albumThumbnailAssetId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4',
      updatedAt: new Date(now - 1000 * 60 * 60 * 24 * 14).toISOString(),
      createdAt: new Date(now - 1000 * 60 * 60 * 24 * 90).toISOString(),
      shared: false,
    },
  ];

  function serializeAlbum(album, includeAssets = false) {
    const base = {
      id: album.id,
      albumName: album.albumName,
      description: album.description,
      assetCount: album.assetIds.length,
      albumThumbnailAssetId: album.albumThumbnailAssetId || album.assetIds[0] || null,
      updatedAt: album.updatedAt,
      createdAt: album.createdAt,
      shared: album.shared,
    };
    if (includeAssets) {
      base.assets = album.assetIds
        .map((id) => demoAssets.get(id))
        .filter(Boolean)
        .map(normalizeAsset);
    }
    return base;
  }

  return {
    isDemo: true,

    async checkConnection() {
      return {
        ok: true,
        configured: true,
        demo: true,
        message: 'Mode Démo actif (serveur Immich simulé)',
      };
    },

    async listAlbums() {
      return albums
        .map((a) => serializeAlbum(a, false))
        .sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt));
    },

    async getAlbum(albumId) {
      const album = albums.find((a) => a.id === albumId);
      if (!album) throw makeError('Album introuvable.', 404);
      return serializeAlbum(album, true);
    },

    async createAlbum(albumName, description = '') {
      const album = {
        id: crypto.randomUUID(),
        albumName,
        description,
        assetIds: [],
        albumThumbnailAssetId: null,
        updatedAt: new Date().toISOString(),
        createdAt: new Date().toISOString(),
        shared: false,
      };
      albums.unshift(album);
      return serializeAlbum(album, false);
    },

    async updateAlbum(albumId, updates) {
      const album = albums.find((a) => a.id === albumId);
      if (!album) throw makeError('Album introuvable.', 404);
      if (updates.albumName !== undefined) album.albumName = updates.albumName;
      if (updates.description !== undefined) album.description = updates.description;
      if (updates.albumThumbnailAssetId !== undefined) {
        album.albumThumbnailAssetId = updates.albumThumbnailAssetId;
      }
      album.updatedAt = new Date().toISOString();
      return serializeAlbum(album, true);
    },

    async deleteAlbum(albumId) {
      const idx = albums.findIndex((a) => a.id === albumId);
      if (idx === -1) throw makeError('Album introuvable.', 404);
      albums.splice(idx, 1);
      return { ok: true };
    },

    async uploadAsset({ filePath, originalName, mimeType, fileCreatedAt }) {
      const buffer = filePath ? await fs.readFile(filePath).catch(() => null) : null;
      const hash = buffer
        ? crypto.createHash('sha1').update(buffer).digest('hex')
        : `${originalName}`;

      const existingId = uploadedHashes.get(hash);
      if (existingId) {
        return { id: existingId, status: 'duplicate' };
      }

      const id = crypto.randomUUID();
      uploadedHashes.set(hash, id);
      if (buffer && buffer.length > 0) {
        storedBuffers.set(id, { buffer, contentType: mimeType || 'image/jpeg' });
      }
      demoAssets.set(id, {
        id,
        originalFileName: originalName || 'photo.jpg',
        type: 'IMAGE',
        fileCreatedAt: fileCreatedAt || new Date().toISOString(),
        palette: ['#C88A65', '#8C5B3E', originalName || 'Nouvelle photo', '#FFF5EE'],
      });
      return { id, status: 'created' };
    },

    async addAssetsToAlbum(albumId, assetIds) {
      const album = albums.find((a) => a.id === albumId);
      if (!album) throw makeError('Album introuvable.', 404);
      for (const id of assetIds) {
        if (!album.assetIds.includes(id)) {
          album.assetIds.unshift(id);
        }
      }
      if (!album.albumThumbnailAssetId && album.assetIds[0]) {
        album.albumThumbnailAssetId = album.assetIds[0];
      }
      album.updatedAt = new Date().toISOString();
      return assetIds.map((id) => ({ id, success: true }));
    },

    async removeAssetsFromAlbum(albumId, assetIds) {
      const album = albums.find((a) => a.id === albumId);
      if (!album) throw makeError('Album introuvable.', 404);
      const removeSet = new Set(assetIds);
      album.assetIds = album.assetIds.filter((id) => !removeSet.has(id));
      if (removeSet.has(album.albumThumbnailAssetId)) {
        album.albumThumbnailAssetId = album.assetIds[0] || null;
      }
      album.updatedAt = new Date().toISOString();
      return { ok: true };
    },

    async fetchThumbnail(assetId, size = 'thumbnail') {
      const stored = storedBuffers.get(assetId);
      if (stored) {
        return {
          ok: true,
          status: 200,
          contentType: stored.contentType,
          buffer: stored.buffer,
        };
      }

      const asset = demoAssets.get(assetId);
      const [c1, c2, label, sun] = asset?.palette || ['#C88A65', '#8C5B3E', 'Photo', '#FFF5EE'];
      const w = size === 'preview' ? 1200 : 400;
      const h = size === 'preview' ? 800 : 300;
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 600 400">
        <defs>
          <linearGradient id="g" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stop-color="${c1}"/>
            <stop offset="100%" stop-color="${c2}"/>
          </linearGradient>
        </defs>
        <rect width="600" height="400" fill="url(#g)"/>
        <circle cx="445" cy="115" r="54" fill="${sun}" opacity="0.45"/>
        <circle cx="445" cy="115" r="34" fill="${sun}" opacity="0.75"/>
        <path d="M0 305 Q150 215 310 275 T600 250 L600 400 L0 400 Z" fill="rgba(38,33,29,0.2)"/>
        <path d="M0 340 Q200 280 390 325 T600 305 L600 400 L0 400 Z" fill="rgba(38,33,29,0.28)"/>
        <text x="32" y="366" font-family="system-ui, sans-serif" font-size="24" font-weight="600" fill="rgba(255,255,255,0.92)">${label}</text>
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
