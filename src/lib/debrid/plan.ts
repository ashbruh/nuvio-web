import { assessStream, type Capabilities, type Playability } from "@/lib/playability";
import type { AddonStream, Stream } from "@/lib/stremio/types";
import type { DebridConfig } from "@/stores/debrid";
import { resolveDebrid } from "./client";
import { debridProvider, type DebridService } from "./providers";

/**
 * How the user's debrid account changes what can play:
 * - "torrent": a torrent result (no link) becomes a direct link from the account.
 * - "transcode": a link the browser can't decode (HEVC, MKV, DTS…) is swapped
 *   for the service's H.264/AAC copy of the same file.
 */
export type DebridPlan = { service: DebridService; mode: "torrent" | "transcode"; cached: boolean | null };
export type StreamPlan = Playability & { debrid?: DebridPlan };

const HASH_IN_URL = /(?:^|[/=:])([a-f0-9]{40})(?=$|[/?&#.])/i;

/** The torrent info hash behind a stream: given directly, in a magnet, or in a debrid addon's resolve URL. */
export function streamInfoHash(stream: Stream): string | null {
  if (stream.infoHash && /^[a-f0-9]{40}$/i.test(stream.infoHash)) return stream.infoHash.toLowerCase();
  const url = stream.url || "";
  const magnet = /xt=urn:btih:([a-f0-9]{40})/i.exec(url);
  if (magnet) return magnet[1].toLowerCase();
  try {
    const path = /^https?:/i.test(url) ? new URL(url).pathname : "";
    return HASH_IN_URL.exec(path)?.[1].toLowerCase() ?? null;
  } catch {
    return null;
  }
}

/** File index inside the torrent: given directly, or in Torrentio-style paths (…/<hash>/<n>/<file>). */
function streamFileIdx(stream: Stream): number | null {
  if (stream.fileIdx != null && Number.isFinite(stream.fileIdx)) return stream.fileIdx;
  const match = /[a-f0-9]{40}\/(?:null\/)?(\d{1,4})(?:\/|$)/i.exec(stream.url || "");
  return match ? Number(match[1]) : null;
}

/** Judges the file inside a torrent as if it were a direct link, from the addon's text. */
function assessInnerFile(stream: Stream, caps?: Capabilities) {
  const name = stream.behaviorHints?.filename || "";
  const asLink: Stream = { ...stream, infoHash: undefined, url: `https://debrid.invalid/${encodeURIComponent(name)}` };
  return assessStream(asLink, caps);
}

export function planStream(
  stream: Stream,
  debrid: DebridConfig | null,
  cached: Record<string, boolean> = {},
  caps?: Capabilities
): StreamPlan {
  const base = assessStream(stream, caps);
  if (!debrid) return base;
  const provider = debridProvider(debrid.service)!;
  const hash = streamInfoHash(stream);
  const cacheState = hash && hash in cached ? cached[hash] : null;
  const canTranscode = provider.transcode && debrid.transcode;

  if (base.kind === "torrent") {
    if (!hash) return base;
    const inner = assessInnerFile(stream, caps);
    const plan: DebridPlan = { service: provider.id, mode: "torrent", cached: cacheState };
    if (cacheState === false) {
      return { ...inner, kind: "debrid", verdict: "unplayable", code: "torrent", reason: `Not cached on ${provider.name}`, debrid: plan };
    }
    if (inner.verdict === "unplayable" && inner.code === "format" && canTranscode) {
      return { ...inner, kind: "debrid", verdict: "playable", code: undefined, reason: undefined, debrid: { ...plan, mode: "transcode" } };
    }
    // An unidentified file inside a torrent is usually MKV; keep it "maybe".
    return { ...inner, kind: "debrid", debrid: plan };
  }

  if (base.verdict === "unplayable" && base.code === "format" && hash && canTranscode && base.kind === "http") {
    return { ...base, verdict: "playable", code: undefined, reason: undefined, debrid: { service: provider.id, mode: "transcode", cached: cacheState } };
  }
  return base;
}

/** Streams the app can do something with: a link, or a torrent the debrid account can open. */
export function hasPlayableSource(stream: Stream, debrid: DebridConfig | null) {
  return Boolean(stream.url && /^https?:/i.test(stream.url)) || planStream(stream, debrid).debrid != null;
}

/**
 * Turns a planned stream into one with a playable URL, asking the debrid
 * account when needed. External players get the original file (they decode
 * anything), the built-in player gets the transcoded copy when it needs one.
 */
export async function prepareStream(
  stream: AddonStream,
  debrid: DebridConfig | null,
  ctx: { season?: number | null; episode?: number | null },
  target: "builtin" | "external"
): Promise<AddonStream> {
  const plan = planStream(stream, debrid);
  if (!plan.debrid || !debrid) return stream;
  if (plan.debrid.mode === "transcode" && target === "external" && stream.url) return stream;
  const transcode = plan.debrid.mode === "transcode" && target === "builtin";
  const link = await resolveDebrid(
    debrid.service,
    debrid.apiKey,
    {
      hash: streamInfoHash(stream),
      magnet: stream.url?.startsWith("magnet:") ? stream.url : null,
      sources: stream.sources,
      filename: stream.behaviorHints?.filename,
      fileIdx: streamFileIdx(stream),
      season: ctx.season,
      episode: ctx.episode
    },
    transcode
  );
  return {
    ...stream,
    url: link.transcoded?.url || link.url,
    behaviorHints: {
      ...stream.behaviorHints,
      filename: link.filename || stream.behaviorHints?.filename,
      videoSize: link.size || stream.behaviorHints?.videoSize,
      ...(link.transcoded ? { notWebReady: false } : {})
    },
    resolved: {
      service: debrid.service,
      transcoded: Boolean(link.transcoded),
      hls: link.transcoded?.hls,
      fallbackUrl: link.transcoded?.fallbackUrl
    }
  };
}
