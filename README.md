# Nuvio Web

A fast, polished browser client for the [Nuvio](https://nuvio.tv) sync backend. Sign in with your Nuvio account and your addons, profiles, watch progress, library and Home layout follow you from your phone and TV to any browser. It works on phones, tablets, desktops and TV browsers, and it installs as an app (PWA).

```bash
docker run -d --name nuvio-web -p 8080:8080 ghcr.io/ashbruh/nuvio-web:latest
```

Then open `http://<your-server>:8080`.

## Features

**Sync with every Nuvio app**
- Profiles, including PIN-locked profiles and avatars.
- Addons: install, reorder, enable, disable and remove. Profiles that share the primary profile's addons stay read-only.
- Watch progress: resume where you stopped on any device, with Continue Watching and Next Up.
- Watched history, and a Library (saved titles).
- Home layout: catalog order, visibility and collections, shared with the Home screen of your other apps.
- Background sync when the tab regains focus, when you come back online, and every few minutes.

**Browsing**
- Home with a hero carousel, Continue Watching and lazy-loaded catalog rows.
- Discover, Search across all your addons, Library, and Collections.
- Title pages with seasons and episodes, trailers, and watched toggles.

**Playback**
- Built-in player:
  - HLS through hls.js, with native playback on Safari.
  - Subtitles from your addons (SRT, VTT and ASS) with size, colour, background, position and delay controls.
  - Audio and quality tracks, and playback speed.
  - Skip intro (IntroDB), an up-next countdown, and autoplay of the next episode from the same source.
  - Picture-in-picture, Media Session controls, and double-tap to seek.
  - Keyboard and remote shortcuts.
- External players: VLC, Infuse, IINA, Outplayer, nPlayer, Android intents, or an `.m3u` download.
- **Unplayable-stream filter:** the app checks what this browser can decode (HEVC, AV1, VP9, Dolby Vision, AC3/E-AC3/DTS/TrueHD audio, MKV, HLS and so on). It compares that with each stream's container, codecs and addon hints, and hides streams that won't play. The filter turns on automatically with the built-in player and off when you choose an external player; you can override it in Settings or per stream list.
- One tap brings back the source you last used for an episode.
- Skip intro covers anime too: AniSkip fills in what IntroDB doesn't have. Anime is matched through Kitsu or ARM IDs, so no API key is needed.

**Debrid (Real-Debrid, TorBox, Premiumize)**
- Connect an account in Settings → Debrid with your API key. The key stays in that browser and is never synced.
- Torrent results from your addons (for example Torrentio without debrid set up) play through your account. TorBox and Premiumize also report which torrents they have cached, and uncached ones are hidden.
- **Browser-friendly versions:** files a browser can't decode (HEVC, MKV, DTS…) can play in the built-in player using Real-Debrid's or Premiumize's converted H.264 copy. This works for torrent results and for links your addons already resolve through debrid. TorBox doesn't convert files.
- External players always get the original file.
- Debrid APIs block browser requests, so the container relays them at `/relay/…`. The relay only forwards to the three official API hosts and passes each visitor's own key through without storing it.

**Ratings**
- Title pages show IMDb, Rotten Tomatoes, audience, Metacritic, Letterboxd and other scores from MDBList when the container has an `MDBLIST_API_KEY`. The key stays on your server; browsers never see it. Answers are cached for a day.

**Watch Party**
- Create or join a party with a 6-letter code or invite link, using the same protocol as the Nuvio Android and TV apps.
- Playback stays in sync with drift correction. There is host-only control, and the host can switch the episode or share their stream.

**Devices**
- Sign in by QR code: the sign-in screen can show a QR code and a 6-letter code instead of a password form, and it does so by default on TV browsers. Scan the QR with a phone that's signed in to Nuvio Web, or enter the code at `/link`, then tap Approve. This is the same device-login flow the Nuvio TV apps use.
- Approve other devices: open `/link` and enter the code a Nuvio TV app shows, or open a TV QR link.
- TV and remote navigation: arrow keys and D-pad move focus between controls; Back works on webOS and Tizen; text scales up for 10-foot screens.
- Installable PWA with offline-safe caching of artwork.
- Optional custom backend for self-hosted Nuvio servers.

## Deploying on a VPS

### Docker Compose

```yaml
services:
  nuvio-web:
    image: ghcr.io/ashbruh/nuvio-web:latest
    restart: unless-stopped
    ports:
      - "8080:8080"
    environment:
      BACKEND_URL: "https://api.nuvio.tv"
```

```bash
docker compose up -d
```

To update:

```bash
docker compose pull && docker compose up -d
```

### Configuration

All settings are read when the container starts, so one image works with any backend.

| Variable | Default | What it does |
| --- | --- | --- |
| `BACKEND_URL` | `https://api.nuvio.tv` | The Nuvio backend to use. Point it at your self-hosted server if you run one. |
| `PUBLISHABLE_KEY` | *(empty)* | Only needed if the backend doesn't publish `/.well-known/nuvio`. |
| `ALLOW_CUSTOM_BACKEND` | `true` | Shows a server switcher on the sign-in screen. Set `false` to lock the app to `BACKEND_URL`. |
| `APP_NAME` | `Nuvio` | The name shown in the app. |
| `BACKEND_FALLBACK_URL` | *(empty)* | A mirror of `BACKEND_URL` that's tried when it can't be reached (network errors, 502/503/504). It must share the same publishable key. |
| `MDBLIST_API_KEY` | *(empty)* | Turns on ratings. Get a free key at [mdblist.com/preferences](https://mdblist.com/preferences). |
| `DEBRID_ENABLED` | `true` | Set `false` to hide debrid support and switch off the `/relay/` routes. |

### Behind Pangolin (or another proxy on a Docker network)

If your reverse proxy reaches containers over a shared Docker network, skip the published port and join that network. Point the proxy at `http://nuvio-web:8080`:

```yaml
networks:
  pangolin_frontend:
    external: true

services:
  nuvio-web:
    image: ghcr.io/ashbruh/nuvio-web:latest
    restart: unless-stopped
    networks: [pangolin_frontend]
    environment:
      MDBLIST_API_KEY: ""
```

This is also in the repo as [`docker-compose.pangolin.yml`](docker-compose.pangolin.yml). The relay's rate limits read the visitor's real IP from `X-Forwarded-For` when the request comes from a private Docker network.

### HTTPS (recommended)

Installing the app, the service worker, and picture-in-picture on some browsers all need HTTPS. Put the container behind a reverse proxy. With Caddy:

```
nuvio.example.com {
  reverse_proxy localhost:8080
}
```

With nginx:

```nginx
server {
  server_name nuvio.example.com;
  location / {
    proxy_pass http://127.0.0.1:8080;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Proto $scheme;
  }
}
```

The container answers `GET /healthz` for uptime checks.

### Images

Images are built for `linux/amd64` and `linux/arm64` on every push to `main`:

- `ghcr.io/ashbruh/nuvio-web:latest` follows `main`.
- `ghcr.io/ashbruh/nuvio-web:sha-<commit>` pins one build.
- Tags such as `v1.2.3` publish `1.2.3` and `1.2`.

## A note on playback

Browsers can only play what they can decode. Most debrid links are MKV files with HEVC video and surround audio, which Chrome and Firefox can't open. Those streams are filtered out when you use the built-in player. If a title only has those streams, switch to an external player in Settings, or turn the filter off to try anyway. Safari on Apple devices plays HEVC and Dolby audio, so more streams pass there.

A browser can't play torrents directly. Connect a debrid account in Settings to play torrent results, and to get browser-friendly versions of HEVC/MKV files from Real-Debrid or Premiumize.

## Development

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # unit tests
npm run typecheck
npm run build      # production build in dist/
```

The runtime config lives in `public/env.js` during development; in the container it's generated from the environment variables above.

Stack: React 19, React Router, TanStack Query, Zustand, Tailwind CSS 4, Vite, hls.js and supabase-js.

Nuvio Web is an independent client and isn't affiliated with the official Nuvio apps.
