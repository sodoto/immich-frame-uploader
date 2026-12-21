import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/server.js';
import { loadConfig } from '../src/config.js';

function startTestServer(envOverrides = {}) {
  const config = loadConfig({
    DEMO_MODE: 'true',
    APP_TITLE: 'Cadre Photo Test',
    ALBUM_FILTER: 'Cadre',
    ALBUM_FILTER_MODE: 'contains',
    ...envOverrides,
  });
  const app = createApp(config);
  const server = http.createServer(app);
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({
        baseUrl: `http://127.0.0.1:${port}`,
        close: () => new Promise((r) => server.close(r)),
      });
    });
  });
}

test('config, filtered albums, all albums, create album, and upload photo workflow', async () => {
  const srv = await startTestServer();
  try {
    // 1. Config endpoint
    const cfgRes = await fetch(`${srv.baseUrl}/api/config`);
    assert.equal(cfgRes.status, 200);
    const cfg = await cfgRes.json();
    assert.equal(cfg.appTitle, 'Cadre Photo Test');
    assert.equal(cfg.albumFilter, 'Cadre');
    assert.equal(cfg.pinRequired, false);
    assert.equal(cfg.demoMode, true);

    // 2. Filtered albums (default ALBUM_FILTER=Frame)
    const filteredRes = await fetch(`${srv.baseUrl}/api/albums`);
    assert.equal(filteredRes.status, 200);
    const filtered = await filteredRes.json();
    assert.equal(filtered.albums.length, 2);
    assert.equal(filtered.totalCount, 4);
    assert.ok(filtered.albums.every((a) => a.albumName.includes('Cadre')));

    // 3. All albums toggle
    const allRes = await fetch(`${srv.baseUrl}/api/albums?all=true`);
    assert.equal(allRes.status, 200);
    const all = await allRes.json();
    assert.equal(all.albums.length, 4);

    // 4. Create new album
    const createRes = await fetch(`${srv.baseUrl}/api/albums`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ albumName: 'Cadre - Vacances' }),
    });
    assert.equal(createRes.status, 201);
    const { album: created } = await createRes.json();
    assert.equal(created.albumName, 'Cadre - Vacances');
    assert.ok(created.id);

    // 5. Upload a photo into the new album
    const form = new FormData();
    form.append('albumId', created.id);
    form.append('lastModified', String(Date.now()));
    form.append('photo', new Blob([Buffer.from([0xff, 0xd8, 0xff, 0xe0])], { type: 'image/jpeg' }), 'beach.jpg');

    const upRes = await fetch(`${srv.baseUrl}/api/upload`, { method: 'POST', body: form });
    assert.equal(upRes.status, 201);
    const uploaded = await upRes.json();
    assert.equal(uploaded.ok, true);
    assert.equal(uploaded.status, 'created');
    assert.equal(uploaded.albumId, created.id);

    // 6. Uploading the same photo again handles duplicate cleanly
    const dupForm = new FormData();
    dupForm.append('albumId', created.id);
    dupForm.append('photo', new Blob([Buffer.from([0xff, 0xd8, 0xff, 0xe0])], { type: 'image/jpeg' }), 'beach.jpg');
    const dupRes = await fetch(`${srv.baseUrl}/api/upload`, { method: 'POST', body: dupForm });
    assert.equal(dupRes.status, 201);
    const dup = await dupRes.json();
    assert.equal(dup.status, 'duplicate');

    // 7. Thumbnail proxy serves image
    const thumbRes = await fetch(`${srv.baseUrl}/api/thumbnail/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1`);
    assert.equal(thumbRes.status, 200);
    assert.match(thumbRes.headers.get('content-type') || '', /image\//);
  } finally {
    await srv.close();
  }
});

test('optional PIN authentication gates API routes until unlocked', async () => {
  const srv = await startTestServer({ APP_PIN: '2468' });
  try {
    // Blocked without PIN
    const blocked = await fetch(`${srv.baseUrl}/api/albums`);
    assert.equal(blocked.status, 401);

    // Wrong PIN fails
    const wrong = await fetch(`${srv.baseUrl}/api/auth/pin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin: '0000' }),
    });
    assert.equal(wrong.status, 401);

    // Correct PIN sets cookie and unlocks
    const ok = await fetch(`${srv.baseUrl}/api/auth/pin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin: '2468' }),
    });
    assert.equal(ok.status, 200);
    const setCookie = ok.headers.get('set-cookie');
    assert.ok(setCookie && setCookie.includes('framedrop_session='));

    const cookieHeader = setCookie.split(';')[0];
    const unlocked = await fetch(`${srv.baseUrl}/api/albums`, {
      headers: { Cookie: cookieHeader },
    });
    assert.equal(unlocked.status, 200);
  } finally {
    await srv.close();
  }
});

test('serves static frontend assets and PWA manifest', async () => {
  const srv = await startTestServer();
  try {
    for (const [assetPath, expectedType] of [
      ['/', 'text/html'],
      ['/styles.css', 'text/css'],
      ['/app.js', 'javascript'],
      ['/photo-editor.js', 'javascript'],
      ['/manifest.json', 'application/json'],
      ['/sw.js', 'javascript'],
      ['/icon.svg', 'image/svg+xml'],
      ['/apple-touch-icon.png', 'image/png'],
      ['/icon-192.png', 'image/png'],
      ['/icon-512.png', 'image/png'],
    ]) {
      const res = await fetch(`${srv.baseUrl}${assetPath}`);
      assert.equal(res.status, 200, `Expected 200 for ${assetPath}`);
      const contentType = (res.headers.get('content-type') || '').toLowerCase();
      assert.ok(contentType.includes(expectedType), `Expected ${expectedType} in ${contentType}`);
    }
  } finally {
    await srv.close();
  }
});

test('real Immich HTTP client works for v3 and falls back cleanly for legacy deviceAssetId servers', async () => {
  let uploadCalls = 0;
  let lastAlbumAttach = null;
  const albumId = '55555555-5555-4555-8555-555555555555';
  const assetId = '66666666-6666-4666-8666-666666666666';

  const mockImmich = http.createServer(async (req, res) => {
    assert.equal(req.headers['x-api-key'], 'secret-test-key');

    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = Buffer.concat(chunks).toString('utf8');

    if (req.method === 'POST' && req.url === '/api/assets') {
      uploadCalls += 1;
      if (!body.includes('name="deviceAssetId"')) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ message: ['deviceAssetId should not be empty'] }));
        return;
      }
      res.writeHead(201, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ id: assetId, status: 'created' }));
      return;
    }

    if (req.method === 'PUT' && req.url === `/api/albums/${albumId}/assets`) {
      lastAlbumAttach = JSON.parse(body);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify([{ id: assetId, success: true }]));
      return;
    }

    res.writeHead(404);
    res.end();
  });

  await new Promise((r) => mockImmich.listen(0, '127.0.0.1', r));
  const mockPort = mockImmich.address().port;

  const srv = await startTestServer({
    DEMO_MODE: 'false',
    IMMICH_URL: `http://127.0.0.1:${mockPort}`,
    IMMICH_API_KEY: 'secret-test-key',
  });

  try {
    const form = new FormData();
    form.append('albumId', albumId);
    form.append('photo', new Blob([Buffer.from([0xff, 0xd8, 0xff, 0xe0])], { type: 'image/jpeg' }), 'family.jpg');

    const res = await fetch(`${srv.baseUrl}/api/upload`, { method: 'POST', body: form });
    assert.equal(res.status, 201);
    const json = await res.json();
    assert.equal(json.assetId, assetId);
    assert.equal(uploadCalls, 2); // First v3 attempt + automatic legacy retry
    assert.deepEqual(lastAlbumAttach, { ids: [assetId] });
  } finally {
    await srv.close();
    await new Promise((r) => mockImmich.close(r));
  }
});

test('Immich Kiosk config.yaml manager updates albums and order while preserving comments and other keys', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'kiosk-test-'));
  const configPath = path.join(tmpDir, 'config.yaml');
  const initialYaml = `# Configuration Immich Kiosk
immich_url: "http://immich_server:2283"
refresh: 60

# Albums affichés sur le cadre
albums:
  - "11111111-1111-4111-8111-111111111111"

album_order: random

kiosk:
  watch_config: true
`;
  await fs.writeFile(configPath, initialYaml, 'utf8');

  const srv = await startTestServer({
    KIOSK_CONFIG_PATH: configPath,
    KIOSK_URL: 'http://192.168.1.50:3001',
  });

  try {
    // Read initial Kiosk state
    const getRes = await fetch(`${srv.baseUrl}/api/kiosk`);
    assert.equal(getRes.status, 200);
    const initial = await getRes.json();
    assert.equal(initial.configured, true);
    assert.equal(initial.mode, 'file');
    assert.equal(initial.watchConfig, true);
    assert.equal(initial.kioskUrl, 'http://192.168.1.50:3001');
    assert.deepEqual(initial.albumIds, ['11111111-1111-4111-8111-111111111111']);
    assert.equal(initial.albumOrder, 'random');

    // Update active albums & order
    const newIds = [
      '22222222-2222-4222-8222-222222222222',
      '33333333-3333-4333-8333-333333333333',
    ];
    const putRes = await fetch(`${srv.baseUrl}/api/kiosk`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ albumIds: newIds, albumOrder: 'newest' }),
    });
    assert.equal(putRes.status, 200);
    const updated = await putRes.json();
    assert.deepEqual(updated.albumIds, newIds);
    assert.equal(updated.albumOrder, 'newest');

    // Verify YAML file kept comments & unrelated settings intact
    const savedText = await fs.readFile(configPath, 'utf8');
    assert.ok(savedText.includes('# Configuration Immich Kiosk'));
    assert.ok(savedText.includes('immich_url: "http://immich_server:2283"'));
    assert.ok(savedText.includes('refresh: 60'));
    assert.ok(savedText.includes('watch_config: true'));
    assert.ok(savedText.includes('22222222-2222-4222-8222-222222222222'));
    assert.ok(savedText.includes('33333333-3333-4333-8333-333333333333'));
    assert.ok(savedText.includes('album_order: newest'));
  } finally {
    await srv.close();
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('album photo browsing, rename, cover update, move/remove, and edited photo replacement', async () => {
  const srv = await startTestServer();
  try {
    const salonId = '11111111-1111-4111-8111-111111111111';
    const cuisineId = '22222222-2222-4222-8222-222222222222';

    // 1. Get album photos
    const detailRes = await fetch(`${srv.baseUrl}/api/albums/${salonId}`);
    assert.equal(detailRes.status, 200);
    const { album } = await detailRes.json();
    assert.equal(album.assets.length, 3);
    const secondPhotoId = album.assets[1].id;

    // 2. Rename album & set cover thumbnail
    const patchRes = await fetch(`${srv.baseUrl}/api/albums/${salonId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ albumName: 'Cadre - Grand Salon', albumThumbnailAssetId: secondPhotoId }),
    });
    assert.equal(patchRes.status, 200);
    const patched = await patchRes.json();
    assert.equal(patched.album.albumName, 'Cadre - Grand Salon');
    assert.equal(patched.album.albumThumbnailAssetId, secondPhotoId);

    // 3. Copy photo to another album & remove from source
    const copyRes = await fetch(`${srv.baseUrl}/api/albums/${cuisineId}/assets`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ assetIds: [secondPhotoId] }),
    });
    assert.equal(copyRes.status, 200);

    const removeRes = await fetch(`${srv.baseUrl}/api/albums/${salonId}/assets`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ assetIds: [secondPhotoId] }),
    });
    assert.equal(removeRes.status, 200);

    const afterMove = await (await fetch(`${srv.baseUrl}/api/albums/${salonId}`)).json();
    assert.equal(afterMove.album.assets.length, 2);
    assert.ok(!afterMove.album.assets.some((a) => a.id === secondPhotoId));

    // 4. Upload edited photo with replaceAssetId
    const targetOldId = afterMove.album.assets[0].id;
    const form = new FormData();
    form.append('albumId', salonId);
    form.append('replaceAssetId', targetOldId);
    form.append('photo', new Blob([Buffer.from([0xff, 0xd8, 0xff, 0xdb, 1, 2, 3])], { type: 'image/jpeg' }), 'edited.jpg');

    const editRes = await fetch(`${srv.baseUrl}/api/upload`, { method: 'POST', body: form });
    assert.equal(editRes.status, 201);
    const editJson = await editRes.json();
    assert.equal(editJson.replaced, true);

    const afterEdit = await (await fetch(`${srv.baseUrl}/api/albums/${salonId}`)).json();
    assert.equal(afterEdit.album.assets.length, 2);
    assert.ok(afterEdit.album.assets.some((a) => a.id === editJson.assetId));
    assert.ok(!afterEdit.album.assets.some((a) => a.id === targetOldId));

    // 5. High-res preview thumbnail endpoint works
    const previewRes = await fetch(`${srv.baseUrl}/api/thumbnail/${editJson.assetId}?size=preview`);
    assert.equal(previewRes.status, 200);
    assert.match(previewRes.headers.get('content-type') || '', /image\//);

    // 6. Delete album removes it from albums AND cleans it out of Immich Kiosk state
    const delRes = await fetch(`${srv.baseUrl}/api/albums/${salonId}`, { method: 'DELETE' });
    assert.equal(delRes.status, 200);
    const delJson = await delRes.json();
    assert.equal(delJson.ok, true);
    assert.equal(delJson.kioskUpdated, true);

    const kioskAfterDel = await (await fetch(`${srv.baseUrl}/api/kiosk`)).json();
    assert.ok(!kioskAfterDel.albumIds.includes(salonId));
  } finally {
    await srv.close();
  }
});

test('Immich v3 getAlbum fetches assets via POST /api/search/metadata and falls back to columnar timeline buckets', async () => {
  const albumId = '77777777-7777-4777-8777-777777777777';
  const photo1 = '88888888-8888-4888-8888-888888888881';
  const photo2 = '88888888-8888-4888-8888-888888888882';
  let searchMode = 'metadata';

  const mockImmich = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = Buffer.concat(chunks).toString('utf8');

    // Immich v3 GET /api/albums/{id} returns metadata only (no assets array)
    if (req.method === 'GET' && req.url === `/api/albums/${albumId}`) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          id: albumId,
          albumName: 'Cadre Salon v3',
          assetCount: 2,
          albumThumbnailAssetId: photo1,
        })
      );
      return;
    }

    if (req.method === 'POST' && req.url === '/api/search/metadata') {
      if (searchMode === 'metadata') {
        const parsed = JSON.parse(body);
        assert.deepEqual(parsed.albumIds, [albumId]);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            assets: {
              items: [
                { id: photo1, originalFileName: 'p1.jpg', type: 'IMAGE' },
                { id: photo2, originalFileName: 'p2.jpg', type: 'IMAGE' },
              ],
            },
          })
        );
        return;
      }
      res.writeHead(404);
      res.end();
      return;
    }

    if (req.method === 'GET' && req.url.startsWith('/api/timeline/buckets')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify([{ timeBucket: '2026-06-01T00:00:00.000Z', count: 2 }]));
      return;
    }

    if (req.method === 'GET' && req.url.startsWith('/api/timeline/bucket?')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          id: [photo1, photo2],
          fileCreatedAt: ['2026-06-01T10:00:00.000Z', '2026-06-02T10:00:00.000Z'],
          isImage: [true, true],
        })
      );
      return;
    }

    res.writeHead(404);
    res.end();
  });

  await new Promise((r) => mockImmich.listen(0, '127.0.0.1', r));
  const mockPort = mockImmich.address().port;

  const srv = await startTestServer({
    DEMO_MODE: 'false',
    IMMICH_URL: `http://127.0.0.1:${mockPort}`,
    IMMICH_API_KEY: 'test-key',
  });

  try {
    // 1. Metadata search path
    const res1 = await fetch(`${srv.baseUrl}/api/albums/${albumId}`);
    assert.equal(res1.status, 200);
    const json1 = await res1.json();
    assert.equal(json1.album.assets.length, 2);
    assert.equal(json1.album.assets[0].id, photo1);

    // 2. Columnar timeline bucket fallback path
    searchMode = 'timeline';
    const res2 = await fetch(`${srv.baseUrl}/api/albums/${albumId}`);
    assert.equal(res2.status, 200);
    const json2 = await res2.json();
    assert.equal(json2.album.assets.length, 2);
    assert.equal(json2.album.assets[1].id, photo2);
  } finally {
    await srv.close();
    await new Promise((r) => mockImmich.close(r));
  }
});

