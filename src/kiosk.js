import fs from 'node:fs/promises';
import { parseDocument } from 'yaml';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?:@[^\s]+)?$/i;
const SPECIAL_ALBUM_KEYWORDS = new Set(['all', 'owned', 'shared', 'favorites', 'favourites', 'none']);
const ALLOWED_ORDERS = new Set(['random', 'newest', 'oldest']);

function makeError(message, statusCode = 400) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

function normalizeAlbumList(value) {
  if (!value) return [];
  const list = Array.isArray(value) ? value : [value];
  return list
    .map((item) => String(item ?? '').trim())
    .filter((item) => item.length > 0 && item.toLowerCase() !== 'none');
}

function validateAlbumIds(albumIds) {
  if (!Array.isArray(albumIds)) {
    throw makeError('La liste des albums est invalide.', 400);
  }
  const unique = [];
  const seen = new Set();
  for (const raw of albumIds) {
    const val = String(raw ?? '').trim();
    if (!val) continue;
    const lower = val.toLowerCase();
    if (!UUID_REGEX.test(val) && !SPECIAL_ALBUM_KEYWORDS.has(lower)) {
      throw makeError(`Identifiant d’album invalide : ${val}`, 400);
    }
    if (!seen.has(val)) {
      seen.add(val);
      unique.push(val);
    }
  }
  return unique;
}

function validateAlbumOrder(order) {
  if (order === undefined || order === null || order === '') return undefined;
  const clean = String(order).trim().toLowerCase();
  if (!ALLOWED_ORDERS.has(clean)) {
    throw makeError('Ordre d’affichage invalide (random, newest ou oldest).', 400);
  }
  return clean;
}

export function createKioskManager(config) {
  const configPath = config.kioskConfigPath;
  const kioskUrl = config.kioskUrl;

  // Demo mode (when no real KIOSK_CONFIG_PATH is provided)
  if (config.demoMode && !configPath) {
    const demoState = {
      albumIds: ['11111111-1111-4111-8111-111111111111'],
      albumOrder: 'random',
    };

    return {
      async getState() {
        return {
          enabled: true,
          configured: true,
          mode: 'demo',
          albumIds: [...demoState.albumIds],
          albumOrder: demoState.albumOrder,
          watchConfig: true,
          kioskUrl: kioskUrl || '',
        };
      },

      async updateState({ albumIds, albumOrder }) {
        const cleanIds = validateAlbumIds(albumIds);
        const cleanOrder = validateAlbumOrder(albumOrder);
        demoState.albumIds = cleanIds;
        if (cleanOrder) demoState.albumOrder = cleanOrder;
        return this.getState();
      },
    };
  }

  // Not configured
  if (!configPath) {
    return {
      async getState() {
        return {
          enabled: false,
          configured: false,
          mode: 'none',
          albumIds: [],
          albumOrder: 'random',
          watchConfig: false,
          kioskUrl: kioskUrl || '',
        };
      },

      async updateState() {
        throw makeError(
          'Immich Kiosk n’est pas connecté. Configurez KIOSK_CONFIG_PATH (montage de config.yaml) pour changer l’album affiché.',
          503
        );
      },
    };
  }

  // Real Immich Kiosk config.yaml manager with serialized writes
  let writeQueue = Promise.resolve();

  async function readDoc() {
    let raw;
    try {
      raw = await fs.readFile(configPath, 'utf8');
    } catch (err) {
      if (err.code === 'ENOENT') {
        throw makeError(
          `Le fichier de configuration Immich Kiosk est introuvable (${configPath}). Vérifiez le montage Docker.`,
          503
        );
      }
      throw makeError(`Impossible de lire la configuration Immich Kiosk : ${err.message}`, 500);
    }

    const doc = parseDocument(raw);
    if (doc.errors?.length) {
      throw makeError(`Le fichier config.yaml d’Immich Kiosk contient une erreur YAML.`, 500);
    }
    return doc;
  }

  function extractState(doc) {
    const js = doc.toJS() || {};
    const rawAlbums = js.albums !== undefined ? js.albums : js.album;
    const albumIds = normalizeAlbumList(rawAlbums);
    const rawOrder = String(js.album_order || 'random').toLowerCase();
    const albumOrder = ALLOWED_ORDERS.has(rawOrder) ? rawOrder : 'random';
    const watchConfig = Boolean(js.kiosk?.watch_config);

    return {
      enabled: true,
      configured: true,
      mode: 'file',
      albumIds,
      albumOrder,
      watchConfig,
      kioskUrl: kioskUrl || '',
    };
  }

  return {
    async getState() {
      const doc = await readDoc();
      return extractState(doc);
    },

    async updateState({ albumIds, albumOrder }) {
      const cleanIds = validateAlbumIds(albumIds);
      const cleanOrder = validateAlbumOrder(albumOrder);

      const task = writeQueue.then(async () => {
        const doc = await readDoc();

        // Preserve whichever key the user's config.yaml already uses (albums vs album)
        const usesSingular = doc.has('album') && !doc.has('albums');
        const targetKey = usesSingular ? 'album' : 'albums';

        doc.set(targetKey, cleanIds);

        if (cleanOrder) {
          doc.set('album_order', cleanOrder);
        }

        const updatedYaml = doc.toString();
        try {
          // Write in-place so Docker single-file bind mounts preserve inode & trigger watch_config
          await fs.writeFile(configPath, updatedYaml, 'utf8');
        } catch (err) {
          throw makeError(
            `Impossible d’enregistrer config.yaml (${err.code || err.message}). Vérifiez les permissions d’écriture sur le volume monté.`,
            500
          );
        }

        return extractState(doc);
      });

      writeQueue = task.catch(() => {});
      return task;
    },
  };
}
