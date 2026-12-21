import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cookieParser from 'cookie-parser';
import multer from 'multer';
import { loadConfig } from './config.js';
import { createImmichClient } from './immich.js';
import { createKioskManager } from './kiosk.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PUBLIC_DIR = path.resolve(__dirname, '../public');
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SESSION_COOKIE_NAME = 'framedrop_session';

const IMAGE_EXTENSIONS = new Set([
  '.jpg', '.jpeg', '.png', '.webp', '.heic', '.heif', '.avif', '.gif', '.bmp', '.tif', '.tiff', '.dng',
]);
const VIDEO_EXTENSIONS = new Set([
  '.mp4', '.mov', '.m4v', '.webm', '.avi', '.mkv', '.3gp',
]);

function safeEqual(a, b) {
  const bufA = Buffer.from(String(a));
  const bufB = Buffer.from(String(b));
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function makeSessionToken(config) {
  return crypto
    .createHmac('sha256', config.sessionSecret)
    .update(`pin-auth:${config.appPin}`)
    .digest('hex');
}

function isAllowedMediaFile(file, allowVideos) {
  const mime = (file.mimetype || '').toLowerCase();
  const ext = path.extname(file.originalname || '').toLowerCase();

  if (mime.startsWith('image/') || IMAGE_EXTENSIONS.has(ext)) return true;
  if (allowVideos && (mime.startsWith('video/') || VIDEO_EXTENSIONS.has(ext))) return true;
  // Some mobile browsers send HEIC as application/octet-stream
  if (mime === 'application/octet-stream' && IMAGE_EXTENSIONS.has(ext)) return true;
  return false;
}

function parseIsoDate(raw) {
  if (!raw) return new Date().toISOString();
  const num = Number(raw);
  const date = Number.isFinite(num) && num > 0 ? new Date(num) : new Date(raw);
  return Number.isNaN(date.getTime()) ? new Date().toISOString() : date.toISOString();
}

export function createApp(customConfig = loadConfig()) {
  const config = customConfig;
  const immich = createImmichClient(config);
  const kiosk = createKioskManager(config);
  const app = express();

  const uploadTempDir = path.join(os.tmpdir(), 'immich-frame-uploader');

  const upload = multer({
    storage: multer.diskStorage({
      destination: async (_req, _file, cb) => {
        try {
          await fs.mkdir(uploadTempDir, { recursive: true });
          cb(null, uploadTempDir);
        } catch (err) {
          cb(err);
        }
      },
      filename: (_req, file, cb) => {
        const ext = path.extname(file.originalname || '').slice(0, 12);
        cb(null, `${Date.now()}-${crypto.randomUUID()}${ext}`);
      },
    }),
    limits: {
      fileSize: config.maxFileSizeMb * 1024 * 1024,
      files: 1,
    },
    fileFilter: (_req, file, cb) => {
      if (isAllowedMediaFile(file, config.allowVideos)) {
        cb(null, true);
      } else {
        const err = new Error(
          config.allowVideos
            ? 'Type de fichier non pris en charge. Veuillez choisir des photos ou des vidéos.'
            : 'Seules les photos sont autorisées (JPEG, PNG, HEIC, WebP, etc.).'
        );
        err.statusCode = 400;
        cb(err);
      }
    },
  });

  // Simple in-memory rate limiting for PIN attempts per IP
  const pinAttempts = new Map();
  const MAX_PIN_ATTEMPTS = 10;
  const PIN_WINDOW_MS = 15 * 60 * 1000;

  function isAuthenticated(req) {
    if (!config.appPin) return true;
    const cookie = req.cookies?.[SESSION_COOKIE_NAME];
    if (!cookie) return false;
    return safeEqual(cookie, makeSessionToken(config));
  }

  function requireAuth(req, res, next) {
    if (isAuthenticated(req)) return next();
    return res.status(401).json({ error: 'Code PIN requis', pinRequired: true });
  }

  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());

  // Public config & auth status endpoint
  app.get('/api/config', (req, res) => {
    const authenticated = isAuthenticated(req);
    res.json({
      appTitle: config.appTitle,
      pinRequired: Boolean(config.appPin),
      authenticated,
      albumFilter: config.albumFilter,
      albumFilterMode: config.albumFilterMode,
      lockAlbumFilter: config.lockAlbumFilter,
      newAlbumPrefix: config.newAlbumPrefix,
      allowVideos: config.allowVideos,
      maxFileSizeMb: config.maxFileSizeMb,
      kioskEnabled: Boolean(config.kioskConfigPath || config.demoMode),
      kioskUrl: config.kioskUrl,
      demoMode: config.demoMode,
    });
  });

  app.post('/api/auth/pin', (req, res) => {
    if (!config.appPin) {
      return res.json({ authenticated: true });
    }

    const ip = req.ip || 'unknown';
    const now = Date.now();
    const record = pinAttempts.get(ip) || { count: 0, resetAt: now + PIN_WINDOW_MS };
    if (now > record.resetAt) {
      record.count = 0;
      record.resetAt = now + PIN_WINDOW_MS;
    }

    if (record.count >= MAX_PIN_ATTEMPTS) {
      return res.status(429).json({
        error: 'Trop de tentatives incorrectes. Veuillez patienter quelques minutes et réessayer.',
      });
    }

    const submittedPin = String(req.body?.pin || '').trim();
    if (!safeEqual(submittedPin, config.appPin)) {
      record.count += 1;
      pinAttempts.set(ip, record);
      return res.status(401).json({ error: 'Code PIN incorrect. Veuillez réessayer.' });
    }

    pinAttempts.delete(ip);
    const token = makeSessionToken(config);
    res.cookie(SESSION_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: 'lax',
      maxAge: 30 * 24 * 60 * 60 * 1000, // 30 days
    });
    return res.json({ authenticated: true });
  });

  app.post('/api/auth/logout', (_req, res) => {
    res.clearCookie(SESSION_COOKIE_NAME, { httpOnly: true, sameSite: 'lax' });
    res.json({ authenticated: false });
  });

  app.get('/api/health', async (_req, res) => {
    const status = await immich.checkConnection();
    res.status(status.ok ? 200 : 503).json(status);
  });

  // List Immich albums (supports optional server-side or query filter)
  app.get('/api/albums', requireAuth, async (req, res, next) => {
    try {
      const allAlbums = await immich.listAlbums();
      const showAll = !config.lockAlbumFilter && req.query.all === 'true';
      const customFilter =
        !config.lockAlbumFilter && typeof req.query.filter === 'string'
          ? req.query.filter.trim()
          : config.albumFilter;

      const activeFilter = showAll ? '' : customFilter;
      const mode = config.albumFilterMode;

      const filteredAlbums = activeFilter
        ? allAlbums.filter((album) => {
            const name = album.albumName.toLowerCase();
            const needle = activeFilter.toLowerCase();
            return mode === 'prefix' ? name.startsWith(needle) : name.includes(needle);
          })
        : allAlbums;

      res.json({
        albums: filteredAlbums,
        totalCount: allAlbums.length,
        filteredCount: filteredAlbums.length,
        activeFilter,
        filterMode: mode,
      });
    } catch (err) {
      next(err);
    }
  });

  // Get a single album with all its photos
  app.get('/api/albums/:albumId', requireAuth, async (req, res, next) => {
    try {
      const { albumId } = req.params;
      if (!UUID_REGEX.test(albumId)) {
        return res.status(400).json({ error: 'Identifiant d’album invalide.' });
      }
      const album = await immich.getAlbum(albumId);
      res.json({ album });
    } catch (err) {
      next(err);
    }
  });

  // Rename album or set its cover thumbnail
  app.patch('/api/albums/:albumId', requireAuth, async (req, res, next) => {
    try {
      const { albumId } = req.params;
      if (!UUID_REGEX.test(albumId)) {
        return res.status(400).json({ error: 'Identifiant d’album invalide.' });
      }

      const updates = {};
      if (req.body?.albumName !== undefined) {
        const cleanName = String(req.body.albumName).trim();
        if (!cleanName) {
          return res.status(400).json({ error: 'Veuillez entrer un nom d’album.' });
        }
        if (cleanName.length > 120) {
          return res.status(400).json({ error: 'Le nom de l’album est trop long (120 caractères max).' });
        }
        updates.albumName = cleanName;
      }

      if (req.body?.albumThumbnailAssetId !== undefined) {
        const thumbId = String(req.body.albumThumbnailAssetId).trim();
        if (!UUID_REGEX.test(thumbId)) {
          return res.status(400).json({ error: 'Identifiant de photo de couverture invalide.' });
        }
        updates.albumThumbnailAssetId = thumbId;
      }

      if (Object.keys(updates).length === 0) {
        return res.status(400).json({ error: 'Aucune modification fournie.' });
      }

      const album = await immich.updateAlbum(albumId, updates);
      res.json({ album });
    } catch (err) {
      next(err);
    }
  });

  // Delete an album (only removes the album; photos remain safely in Immich)
  app.delete('/api/albums/:albumId', requireAuth, async (req, res, next) => {
    try {
      const { albumId } = req.params;
      if (!UUID_REGEX.test(albumId)) {
        return res.status(400).json({ error: 'Identifiant d’album invalide.' });
      }

      await immich.deleteAlbum(albumId);

      // Clean up the deleted album from Immich Kiosk config if it was active
      let kioskUpdated = false;
      try {
        const kioskState = await kiosk.getState();
        if (kioskState.configured && kioskState.albumIds.includes(albumId)) {
          const remaining = kioskState.albumIds.filter((id) => id !== albumId);
          await kiosk.updateState({ albumIds: remaining, albumOrder: kioskState.albumOrder });
          kioskUpdated = true;
        }
      } catch {
        // Non-fatal if Kiosk config isn't writable/configured
      }

      res.json({ ok: true, id: albumId, kioskUpdated });
    } catch (err) {
      next(err);
    }
  });

  // Add existing Immich assets to an album (for copy/move between albums)
  app.put('/api/albums/:albumId/assets', requireAuth, async (req, res, next) => {
    try {
      const { albumId } = req.params;
      if (!UUID_REGEX.test(albumId)) {
        return res.status(400).json({ error: 'Identifiant d’album invalide.' });
      }
      const assetIds = Array.isArray(req.body?.assetIds) ? req.body.assetIds : [];
      const validIds = assetIds.filter((id) => UUID_REGEX.test(String(id)));
      if (validIds.length === 0) {
        return res.status(400).json({ error: 'Aucune photo sélectionnée.' });
      }

      await immich.addAssetsToAlbum(albumId, validIds);
      res.json({ ok: true, count: validIds.length });
    } catch (err) {
      next(err);
    }
  });

  // Remove assets from an album (originals remain safely in Immich library)
  app.delete('/api/albums/:albumId/assets', requireAuth, async (req, res, next) => {
    try {
      const { albumId } = req.params;
      if (!UUID_REGEX.test(albumId)) {
        return res.status(400).json({ error: 'Identifiant d’album invalide.' });
      }
      const assetIds = Array.isArray(req.body?.assetIds) ? req.body.assetIds : [];
      const validIds = assetIds.filter((id) => UUID_REGEX.test(String(id)));
      if (validIds.length === 0) {
        return res.status(400).json({ error: 'Aucune photo sélectionnée.' });
      }

      await immich.removeAssetsFromAlbum(albumId, validIds);
      res.json({ ok: true, count: validIds.length });
    } catch (err) {
      next(err);
    }
  });

  // Create a new Immich album
  app.post('/api/albums', requireAuth, async (req, res, next) => {
    try {
      const rawName = String(req.body?.albumName || '').trim();
      const description = String(req.body?.description || '').trim();

      if (!rawName) {
        return res.status(400).json({ error: 'Veuillez entrer un nom d’album.' });
      }
      if (rawName.length > 120) {
        return res.status(400).json({ error: 'Le nom de l’album est trop long (120 caractères max).' });
      }

      const created = await immich.createAlbum(rawName, description);
      res.status(201).json({ album: created });
    } catch (err) {
      next(err);
    }
  });

  // Upload a single photo and add it to the chosen album
  app.post('/api/upload', requireAuth, upload.single('photo'), async (req, res, next) => {
    const file = req.file;
    try {
      const albumId = String(req.body?.albumId || '').trim();
      if (!albumId || !UUID_REGEX.test(albumId)) {
        return res.status(400).json({ error: 'Veuillez d’abord sélectionner un album valide.' });
      }

      if (!file) {
        return res.status(400).json({ error: 'Aucune photo reçue.' });
      }

      const fileCreatedAt = parseIsoDate(req.body?.fileCreatedAt || req.body?.lastModified);
      const fileModifiedAt = parseIsoDate(req.body?.fileModifiedAt || req.body?.lastModified);

      const uploaded = await immich.uploadAsset({
        filePath: file.path,
        originalName: file.originalname || 'photo.jpg',
        mimeType: file.mimetype,
        fileCreatedAt,
        fileModifiedAt,
        fileSize: file.size,
      });

      if (!uploaded?.id) {
        return res.status(502).json({ error: 'Immich n’a pas renvoyé d’identifiant pour la photo.' });
      }

      await immich.addAssetsToAlbum(albumId, [uploaded.id]);

      // Optional: when saving an edited copy of a photo, remove the old version from this album
      const replaceAssetId = String(req.body?.replaceAssetId || '').trim();
      let replaced = false;
      if (replaceAssetId && UUID_REGEX.test(replaceAssetId) && replaceAssetId !== uploaded.id) {
        await immich.removeAssetsFromAlbum(albumId, [replaceAssetId]);
        replaced = true;
      }

      res.status(201).json({
        ok: true,
        assetId: uploaded.id,
        albumId,
        status: uploaded.status, // 'created' or 'duplicate' (still added to album!)
        replaced,
      });
    } catch (err) {
      next(err);
    } finally {
      if (file?.path) {
        await fs.unlink(file.path).catch(() => {});
      }
    }
  });

  // Immich Kiosk: get & update displayed album(s)
  app.get('/api/kiosk', requireAuth, async (_req, res, next) => {
    try {
      const state = await kiosk.getState();
      res.json(state);
    } catch (err) {
      next(err);
    }
  });

  app.put('/api/kiosk', requireAuth, async (req, res, next) => {
    try {
      const albumIds = req.body?.albumIds;
      const albumOrder = req.body?.albumOrder;
      const updated = await kiosk.updateState({ albumIds, albumOrder });
      res.json(updated);
    } catch (err) {
      next(err);
    }
  });

  // Securely proxy album/photo thumbnails and high-res previews without exposing the Immich API key
  app.get('/api/thumbnail/:assetId', requireAuth, async (req, res, next) => {
    try {
      const { assetId } = req.params;
      if (!UUID_REGEX.test(assetId)) {
        return res.status(400).end();
      }

      const size = typeof req.query.size === 'string' ? req.query.size : 'thumbnail';
      const thumb = await immich.fetchThumbnail(assetId, size);
      if (!thumb.ok) {
        return res.status(thumb.status || 404).end();
      }

      res.setHeader('Content-Type', thumb.contentType);
      res.setHeader('Cache-Control', 'private, max-age=3600');
      res.send(thumb.buffer);
    } catch (err) {
      next(err);
    }
  });

  // Static frontend assets (always revalidate HTML/JS/CSS via ETag so Docker updates apply immediately)
  app.use(
    express.static(PUBLIC_DIR, {
      index: 'index.html',
      setHeaders: (res, filePath) => {
        if (/\.(html|js|css|json)$/i.test(filePath)) {
          res.setHeader('Cache-Control', 'no-cache');
        } else {
          res.setHeader('Cache-Control', 'public, max-age=3600');
        }
      },
    })
  );

  // SPA fallback
  app.get('/{*splat}', (_req, res) => {
    res.sendFile(path.join(PUBLIC_DIR, 'index.html'));
  });

  // Centralized error handler
  app.use((err, _req, res, _next) => {
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(413).json({
          error: `La photo dépasse la limite de ${config.maxFileSizeMb} Mo.`,
        });
      }
      return res.status(400).json({ error: err.message });
    }

    const status = err.statusCode || 500;
    const message = err.message || 'Une erreur est survenue lors de la communication avec Immich.';
    if (status >= 500) {
      console.error('[FrameDrop Error]', message, err.details || '');
    }
    res.status(status).json({ error: message });
  });

  return app;
}

export function startServer(customConfig = loadConfig()) {
  const config = customConfig;
  const app = createApp(config);
  return app.listen(config.port, '0.0.0.0', () => {
    const modeLabel = config.demoMode ? 'DEMO MODE' : config.immichUrl || 'UNCONFIGURED';
    console.log(
      `[FrameDrop] Listening on http://0.0.0.0:${config.port} (Immich: ${modeLabel})`
    );
  });
}

// Start server when run directly
const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isDirectRun) {
  startServer();
}
