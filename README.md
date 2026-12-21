# Immich Frame Uploader

A warm, mobile-first web app designed to make adding photos to an Immich-powered photo frame effortless. Pick an existing album (with cover thumbnails) or create a new one, select photos from your phone's camera roll, and send them straight to Immich.

## Features

- **Zero-friction uploads**: Server-side Immich API key means no Immich login screen needed on home Wi-Fi (with an optional simple family PIN via `APP_PIN`).
- **Existing albums & quick creation**: Visual album grid with cover thumbnails, remembers the last-used album, and lets you create a new album inline.
- **Optional album name filter**: Filter to only show photo-frame albums by default (e.g. `ALBUM_FILTER=Frame`), with a one-tap toggle to view all albums unless locked.
- **Smart duplicate handling**: If a photo was already auto-backed up by the Immich mobile app, it seamlessly links the existing photo to the chosen album instead of failing or duplicating.
- **Mobile-first & installable**: Works smoothly on iPhone (including HEIC photos) and Android, and can be saved to the home screen like a native app.
- **Immich v1 / v2 / v3 compatible**: Uses the modern Immich API and automatically handles legacy upload fields for older Immich versions.

---

## Quick Start (Docker)

### 1. Create an Immich API Key

1. Open Immich in your browser.
2. Go to **Account Settings -> API Keys -> New API Key**.
3. Give it a name like `Photo Frame Uploader` and enable these permissions:
   - `album.read`
   - `album.create`
   - `album.update` *(rename albums & change cover photo)*
   - `album.delete` *(delete an album — photos remain safe in Immich)*
   - `albumAsset.create`
   - `albumAsset.delete` *(remove/move photos or replace edited photos in an album)*
   - `asset.read` *(list photos inside an album on Immich v3+)*
   - `asset.upload`
   - `asset.view`
4. Copy the generated key.

### 2. Configure `.env`

Copy `.env.example` to `.env` and fill in your Immich URL and API key:

```bash
cp .env.example .env
```

Example `.env`:

```env
IMMICH_URL=http://192.168.1.50:2283
IMMICH_API_KEY=your-immich-api-key-here
APP_TITLE=Our Photo Frame

# Optional: only show albums matching "Frame" by default (still toggleable to "All albums")
ALBUM_FILTER=Frame
NEW_ALBUM_PREFIX=Frame - 

# Optional: add a simple 4-digit PIN (leave blank for instant access on home Wi-Fi)
APP_PIN=
```

### 3. Run with Docker Compose

Using the pre-built multi-arch image (`linux/amd64` + `linux/arm64`) published automatically to GHCR:

```bash
docker compose pull
docker compose up -d
```

*(Or, if you prefer building locally from source, uncomment `build: .` in `docker-compose.yml` and run `docker compose up -d --build`.)*

Then open **`http://<your-server-ip>:3040`** on your phone or computer.

> **Tip (Same Docker Network as Immich):** If Immich runs on the same server, uncomment the `immich_default` network lines in `docker-compose.yml` and set `IMMICH_URL=http://immich_server:2283`.

---

## Add to Your Wife's Phone Home Screen

- **iPhone (Safari):** Open `http://<your-server-ip>:3040` -> tap the **Share** button -> **Add to Home Screen**.
- **Android (Chrome):** Open `http://<your-server-ip>:3040` -> tap the **⋮ menu** -> **Add to Home screen** / **Install app**.

---

## Connecter Immich Kiosk (choisir l'album affiché sur le cadre)

L'onglet **« Sur le cadre »** permet de sélectionner en un clic un ou plusieurs albums à afficher sur **Immich Kiosk** (ainsi que l'ordre : Aléatoire, Plus récentes, Plus anciennes), sans jamais éditer manuellement le fichier YAML.

1. Dans le fichier `config.yaml` de votre **Immich Kiosk**, vérifiez que le rechargement automatique est activé :
   ```yaml
   kiosk:
     watch_config: true
   ```
2. Dans `docker-compose.yml`, montez ce fichier `config.yaml` dans le conteneur :
   ```yaml
   volumes:
     - /chemin/vers/immich-kiosk/config.yaml:/kiosk/config.yaml
   ```
3. Dans votre `.env`, ajoutez :
   ```env
   KIOSK_CONFIG_PATH=/kiosk/config.yaml
   KIOSK_URL=http://192.168.1.50:3001   # optionnel : ajoute un bouton "Ouvrir le cadre"
   ```

Les commentaires et tous vos autres réglages dans `config.yaml` sont entièrement préservés ; seuls `albums` (ou `album`) et `album_order` sont mis à jour, et Immich Kiosk rafraîchit le cadre photo automatiquement.

---

## Configuration Options

| Variable | Default | Description |
| --- | --- | --- |
| `IMMICH_URL` | *(required)* | Base URL of your Immich server (e.g. `http://immich_server:2283`) |
| `IMMICH_API_KEY` | *(required)* | Immich API key (kept strictly server-side) |
| `PORT` | `3000` | Internal HTTP port |
| `APP_TITLE` | `Notre Cadre Photo` | Title shown in the app header |
| `APP_PIN` | *(empty)* | Optional numeric PIN to gate access (remembered for 30 days via cookie) |
| `SESSION_SECRET` | *(auto)* | Secret used to sign the PIN session cookie |
| `ALBUM_FILTER` | *(empty)* | Default album name filter (case-insensitive, e.g. `Cadre`) |
| `ALBUM_FILTER_MODE` | `contains` | `contains` or `prefix` matching for `ALBUM_FILTER` |
| `LOCK_ALBUM_FILTER` | `false` | Set `true` to hide the "Tous les albums" toggle and filter setting in the UI |
| `NEW_ALBUM_PREFIX` | *(empty)* | Prefix automatically pre-filled when creating a new album (e.g. `Cadre - `) |
| `KIOSK_CONFIG_PATH` | *(empty)* | Path to Immich Kiosk's mounted `config.yaml` (e.g. `/kiosk/config.yaml`) |
| `KIOSK_URL` | *(empty)* | Optional URL of your Immich Kiosk screen |
| `ALLOW_VIDEOS` | `false` | Set `true` to allow video uploads in addition to photos |
| `MAX_FILE_SIZE_MB` | `100` | Maximum size per uploaded file in MB |
| `DEMO_MODE` | `false` | Set `true` to preview the UI with mock albums (no Immich needed) |

---

## Local Development & Demo Mode

Requires Node.js 20+:

```bash
npm install
npm run demo    # Launches on http://localhost:3000 with sample albums
npm test        # Runs automated API tests
```
