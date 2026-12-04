import type { Stream } from "./stremio/types";

/**
 * Decides whether a stream can play in this browser's built-in player.
 *
 * Addons describe streams in free text (name/title/description/filename), so
 * we extract container, codec and HDR hints from that text and test each one
 * against what this browser reports it can decode. A stream we know too little
 * about is "maybe": it is still shown, because hiding it would lose streams
 * that usually do play (most plain MP4/H.264 links carry no codec hints).
 */

export type Verdict = "playable" | "maybe" | "unplayable";

export type Capabilities = {
  hls: boolean;
  dash: boolean;
  mkv: boolean;
  hevc: boolean;
  av1: boolean;
  vp9: boolean;
  dolbyVision: boolean;
  ac3: boolean;
  eac3: boolean;
  dts: boolean;
  truehd: boolean;
  flac: boolean;
  opus: boolean;
};

export type StreamTraits = {
  container?: "mkv" | "mp4" | "webm" | "hls" | "dash" | "avi" | "ts" | "other";
  video?: "h264" | "hevc" | "av1" | "vp9" | "xvid";
  audio: ("aac" | "ac3" | "eac3" | "dts" | "truehd" | "flac" | "opus" | "mp3")[];
  dolbyVision: boolean;
  dolbyVisionOnly: boolean;
  hdr: boolean;
  resolution?: "4K" | "1440p" | "1080p" | "720p" | "480p" | "SD";
  sizeBytes?: number;
  cached?: boolean;
};

/** Why a stream was judged unplayable; "format" problems can be fixed by transcoding. */
export type UnplayableCode = "torrent" | "youtube" | "external" | "headers" | "protocol" | "format";

export type Playability = {
  verdict: Verdict;
  reason?: string;
  code?: UnplayableCode;
  kind: "http" | "hls" | "dash" | "torrent" | "external" | "youtube" | "debrid";
  traits: StreamTraits;
};

let cachedCaps: Capabilities | null = null;

function mse(type: string) {
  try {
    return typeof MediaSource !== "undefined" && MediaSource.isTypeSupported(type);
  } catch {
    return false;
  }
}

export function detectCapabilities(): Capabilities {
  if (cachedCaps) return cachedCaps;
  const video = document.createElement("video");
  const can = (type: string) => video.canPlayType(type) !== "" || mse(type);
  const ua = navigator.userAgent;
  const isFirefox = /firefox/i.test(ua);
  const isChromium = /chrome|chromium|crios|edg\//i.test(ua) && !isFirefox;
  const nativeHls = video.canPlayType("application/vnd.apple.mpegurl") !== "";
  cachedCaps = {
    hls: nativeHls || mse('video/mp4; codecs="avc1.42E01E,mp4a.40.2"'),
    dash: false,
    // Chromium sniffs Matroska as WebM and plays it when the codecs are supported.
    mkv: isChromium || video.canPlayType("video/x-matroska") !== "" || video.canPlayType("video/mkv") !== "",
    hevc: can('video/mp4; codecs="hvc1.1.6.L120.90"') || can('video/mp4; codecs="hev1.1.6.L120.90"'),
    av1: can('video/mp4; codecs="av01.0.08M.08"'),
    vp9: can('video/webm; codecs="vp9"'),
    dolbyVision: can('video/mp4; codecs="dvh1.05.06"'),
    ac3: can('audio/mp4; codecs="ac-3"'),
    eac3: can('audio/mp4; codecs="ec-3"'),
    dts: can('audio/mp4; codecs="dtsc"') || can('audio/mp4; codecs="dtsx"'),
    truehd: can('audio/mp4; codecs="mlpa"'),
    flac: can('audio/mp4; codecs="flac"') || can("audio/flac"),
    opus: can('audio/webm; codecs="opus"') || can('audio/mp4; codecs="opus"')
  };
  return cachedCaps;
}

/** For tests and for the diagnostics panel. */
export function setCapabilitiesForTesting(caps: Capabilities | null) {
  cachedCaps = caps;
}

function streamText(stream: Stream) {
  return [
    stream.name,
    stream.title,
    stream.description,
    stream.behaviorHints?.filename,
    stream.url ? safePath(stream.url) : ""
  ]
    .filter(Boolean)
    .join(" \n ");
}

function safePath(url: string) {
  try {
    return decodeURIComponent(new URL(url).pathname);
  } catch {
    return url;
  }
}

const SIZE_RE = /(\d+(?:[.,]\d+)?)\s?(TB|GB|MB|GiB|MiB|TiB)\b/i;

export function parseTraits(stream: Stream): StreamTraits {
  const text = streamText(stream);
  const lower = text.toLowerCase();
  const file = (stream.behaviorHints?.filename || (stream.url ? safePath(stream.url) : "")).toLowerCase();

  let container: StreamTraits["container"];
  const ext = /\.(mkv|mp4|m4v|webm|m3u8|mpd|avi|ts|mov)(?:$|[?#\s])/i.exec(file)?.[1]?.toLowerCase();
  if (ext === "mkv") container = "mkv";
  else if (ext === "mp4" || ext === "m4v" || ext === "mov") container = "mp4";
  else if (ext === "webm") container = "webm";
  else if (ext === "m3u8") container = "hls";
  else if (ext === "mpd") container = "dash";
  else if (ext === "avi") container = "avi";
  else if (ext === "ts") container = "ts";
  else if (/\.mkv\b/.test(lower)) container = "mkv";

  let video: StreamTraits["video"];
  if (/\b(hevc|x\.?265|h\.?265)\b/i.test(text)) video = "hevc";
  else if (/\bav1\b/i.test(text)) video = "av1";
  else if (/\bvp9\b/i.test(text)) video = "vp9";
  else if (/\b(x\.?264|h\.?264|avc)\b/i.test(text)) video = "h264";
  else if (/\b(xvid|divx)\b/i.test(text)) video = "xvid";

  const audio: StreamTraits["audio"] = [];
  const add = (codec: StreamTraits["audio"][number]) => !audio.includes(codec) && audio.push(codec);
  if (/\b(true-?hd)\b/i.test(text)) add("truehd");
  if (/\bdts(?:[-\s.]?(?:hd|x|ma|es))?\b/i.test(text)) add("dts");
  if (/\b(e-?ac-?3|eac3|ddp(?:\s?\d\.\d)?|dolby digital plus)\b|\bdd\+/i.test(text)) add("eac3");
  else if (/\b(ac-?3|dd(?:\s?[257]\.[01])|dolby digital)\b/i.test(text)) add("ac3");
  if (/\baac\b/i.test(text)) add("aac");
  if (/\bflac\b/i.test(text)) add("flac");
  if (/\bopus\b/i.test(text)) add("opus");
  if (/\bmp3\b/i.test(text)) add("mp3");

  const dolbyVision = /\b(dv|dovi|dolby[\s.-]?vision)\b/i.test(text);
  const hdr10 = /\bhdr(?:10\+?)?\b/i.test(text);
  const resolution: StreamTraits["resolution"] = /\b(2160p|4k|uhd)\b/i.test(text)
    ? "4K"
    : /\b1440p\b/i.test(text)
      ? "1440p"
      : /\b1080p\b/i.test(text)
        ? "1080p"
        : /\b720p\b/i.test(text)
          ? "720p"
          : /\b(480p|576p)\b/i.test(text)
            ? "480p"
            : undefined;

  let sizeBytes = stream.behaviorHints?.videoSize;
  if (!sizeBytes) {
    const match = SIZE_RE.exec(text);
    if (match) {
      const value = Number(match[1].replace(",", "."));
      const unit = match[2].toUpperCase();
      const mult = unit.startsWith("T") ? 1024 ** 4 : unit.startsWith("G") ? 1024 ** 3 : 1024 ** 2;
      sizeBytes = Math.round(value * mult);
    }
  }

  return {
    container,
    video,
    audio,
    dolbyVision,
    dolbyVisionOnly: dolbyVision && !hdr10,
    hdr: hdr10 || dolbyVision,
    resolution,
    sizeBytes,
    cached: /(\[(rd|ad|pm|tb|dl|ed|oc)\+\]|⚡|instant|cached)/i.test(text)
  };
}

const AUDIO_LABEL: Record<string, string> = {
  ac3: "Dolby Digital (AC3)",
  eac3: "Dolby Digital Plus (E-AC3)",
  dts: "DTS",
  truehd: "Dolby TrueHD",
  flac: "FLAC",
  opus: "Opus"
};

/**
 * Usenet results (AIOStreams' engine, NZB services) name the file after the release,
 * with no extension, and those releases are nearly always MKV. Safari would just keep
 * downloading one, so browsers without MKV support treat them as MKV. YTS/YIFY
 * releases are MP4 and are left alone.
 */
export function looksLikeBareRelease(stream: Stream): boolean {
  const name = (stream.behaviorHints?.filename || "").trim();
  if (!name || /\s/.test(name) || /\.[a-z0-9]{2,4}$/i.test(name)) return false;
  if (/\b(yts|yify)\b/i.test(name) || /\bmp4\b/i.test(`${name} ${streamText(stream)}`)) return false;
  return /[._-](2160p|1080p|720p|576p|480p|x26[45]|h\.?26[45]|hevc|web-?dl|webrip|blu-?ray|bdrip|brrip|hdtv|remux)([._-]|$)/i.test(name);
}

export function assessStream(stream: Stream, caps: Capabilities = detectCapabilities()): Playability {
  const traits = parseTraits(stream);

  if (!stream.url) {
    if (stream.infoHash) return { verdict: "unplayable", kind: "torrent", code: "torrent", reason: "Torrent stream", traits };
    if (stream.ytId) return { verdict: "unplayable", kind: "youtube", code: "youtube", reason: "YouTube link", traits };
    if (stream.nzbUrl) return { verdict: "unplayable", kind: "external", code: "external", reason: "Usenet stream for Stremio's own player", traits };
    if (stream.rarUrls?.length || stream.zipUrls?.length) {
      return { verdict: "unplayable", kind: "external", code: "external", reason: "Archive stream for Stremio's own player", traits };
    }
    return { verdict: "unplayable", kind: "external", code: "external", reason: "Opens an external page", traits };
  }

  const url = stream.url;
  if (/^magnet:/i.test(url)) return { verdict: "unplayable", kind: "torrent", code: "torrent", reason: "Torrent stream", traits };
  if (!/^https?:\/\//i.test(url)) return { verdict: "unplayable", kind: "external", code: "external", reason: "Unsupported link", traits };

  const kind: Playability["kind"] =
    traits.container === "hls" ? "hls" : traits.container === "dash" ? "dash" : "http";
  const fail = (reason: string, code: UnplayableCode = "format"): Playability => ({ verdict: "unplayable", kind, code, reason, traits });

  if (stream.behaviorHints?.proxyHeaders?.request && Object.keys(stream.behaviorHints.proxyHeaders.request).length) {
    return fail("Needs custom request headers", "headers");
  }
  if (kind === "dash" && !caps.dash) return fail("DASH streams aren't supported", "protocol");
  if (kind === "hls" && !caps.hls) return fail("HLS isn't supported here", "protocol");
  if (traits.container === "avi") return fail("AVI files don't play in browsers");
  if (traits.container === "ts") return fail("MPEG-TS files don't play directly in browsers");
  if (traits.container === "mkv" && !caps.mkv) return fail("This browser can't open MKV files");
  if (!traits.container && !caps.mkv && looksLikeBareRelease(stream)) return fail("Most likely an MKV, which this browser can't open");
  if (traits.video === "xvid") return fail("XviD/DivX video isn't supported");
  if (traits.video === "hevc" && !caps.hevc) return fail("HEVC (H.265) isn't supported by this browser");
  if (traits.video === "av1" && !caps.av1) return fail("AV1 isn't supported by this device");
  if (traits.video === "vp9" && !caps.vp9) return fail("VP9 isn't supported by this browser");
  if (traits.dolbyVisionOnly && !caps.dolbyVision && !caps.hevc) return fail("Dolby Vision isn't supported");

  // Only fail on audio when no browser-friendly track is advertised alongside it.
  const friendlyAudio = traits.audio.some((a) => a === "aac" || a === "mp3" || (a === "opus" && caps.opus));
  if (!friendlyAudio) {
    const blocked = traits.audio.find((a) => a in AUDIO_LABEL && !caps[a as keyof Capabilities]);
    if (blocked) return fail(`${AUDIO_LABEL[blocked]} audio isn't supported by this browser`);
  }

  if (stream.behaviorHints?.notWebReady) {
    // The addon itself says this link needs transcoding. Trust it unless the
    // stream is clearly a browser-native format.
    const nativeFormat =
      (traits.container === "mp4" || traits.container === "webm" || traits.container === "hls") &&
      (!traits.video || traits.video === "h264" || (traits.video === "hevc" && caps.hevc));
    if (!nativeFormat) return fail("The addon marks this link as not web-ready");
  }

  // Everything we could identify passed the checks above; with no hints at all
  // the stream is shown but flagged as unverified.
  const verdict: Verdict = kind === "hls" || traits.container || traits.video ? "playable" : "maybe";
  return { verdict, kind, traits };
}

export function formatBytes(bytes?: number) {
  if (!bytes || bytes <= 0) return "";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toFixed(value >= 10 || unit < 3 ? 0 : 1)} ${units[unit]}`;
}
