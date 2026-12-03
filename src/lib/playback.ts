import type { AddonStream } from "./stremio/types";
import { readJson, writeJson } from "./storage";
import type { PlayerChoice } from "@/stores/settings";

/** Everything the player needs, passed through history state + sessionStorage
 * so a reload of /watch keeps playing. */
export type PlaybackRequest = {
  type: string;
  id: string;
  videoId: string;
  season?: number | null;
  episode?: number | null;
  title: string;
  episodeTitle?: string;
  poster?: string;
  background?: string;
  logo?: string;
  stream: AddonStream;
  /** The addon's stream when `stream` is a debrid-resolved copy of it (links expire, so this is what gets remembered). */
  original?: AddonStream;
  startAt?: number; // ms; overrides saved progress
  partyCode?: string;
};

const PLAYBACK_KEY = "nuvio.playback";

export function storePlayback(request: PlaybackRequest) {
  sessionStorage.setItem(PLAYBACK_KEY, JSON.stringify(request));
}

export function loadPlayback(): PlaybackRequest | null {
  try {
    const raw = sessionStorage.getItem(PLAYBACK_KEY);
    return raw ? (JSON.parse(raw) as PlaybackRequest) : null;
  } catch {
    return null;
  }
}

// ---- last stream per episode (local to this device, like the official apps) ----

type LastStream = { stream: AddonStream; at: number };

export function rememberStream(progressKey: string, stream: AddonStream) {
  const all = readJson<Record<string, LastStream>>("lastStreams", {});
  all[progressKey] = { stream, at: Date.now() };
  // Keep the 200 most recent.
  const trimmed = Object.fromEntries(
    Object.entries(all)
      .sort((a, b) => b[1].at - a[1].at)
      .slice(0, 200)
  );
  writeJson("lastStreams", trimmed);
}

export function lastStream(progressKey: string): LastStream | null {
  return readJson<Record<string, LastStream>>("lastStreams", {})[progressKey] ?? null;
}

// ---- external players ----

function androidIntent(url: string, pkg: string, title: string) {
  const parsed = new URL(url);
  const scheme = parsed.protocol.replace(":", "");
  return `intent://${parsed.host}${parsed.pathname}${parsed.search}#Intent;scheme=${scheme};type=video/*;package=${pkg};S.title=${encodeURIComponent(title)};end`;
}

export function externalPlayerUrl(choice: PlayerChoice, url: string, title: string): string | null {
  const enc = encodeURIComponent(url);
  const isApple = /iphone|ipad|ipod|macintosh/i.test(navigator.userAgent);
  switch (choice) {
    case "vlc":
      if (/android/i.test(navigator.userAgent)) return androidIntent(url, "org.videolan.vlc", title);
      return isApple ? `vlc-x-callback://x-callback-url/stream?url=${enc}` : `vlc://${url}`;
    case "infuse":
      return `infuse://x-callback-url/play?url=${enc}`;
    case "iina":
      return `iina://weblink?url=${enc}&new_window=1`;
    case "outplayer":
      return `outplayer://${url}`;
    case "nplayer":
      return `nplayer-${url}`;
    case "mxplayer":
      return androidIntent(url, "com.mxtech.videoplayer.ad", title);
    case "justplayer":
      return androidIntent(url, "com.brouken.player", title);
    default:
      return null;
  }
}

export function downloadPlaylist(url: string, title: string) {
  const body = `#EXTM3U\n#EXTINF:-1,${title.replace(/[\r\n]/g, " ")}\n${url}\n`;
  const blob = new Blob([body], { type: "audio/x-mpegurl" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = `${title.replace(/[^\w\s.-]/g, "").trim() || "stream"}.m3u`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 5000);
}

export function openExternally(choice: PlayerChoice, url: string, title: string) {
  if (choice === "playlist") {
    downloadPlaylist(url, title);
    return true;
  }
  const target = externalPlayerUrl(choice, url, title);
  if (!target) return false;
  window.location.href = target;
  return true;
}
