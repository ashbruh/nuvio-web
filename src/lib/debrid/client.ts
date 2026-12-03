import { fileName, fileSize, selectFile, type DebridFile } from "./files";
import { debridProvider, type DebridService } from "./providers";

/**
 * Debrid APIs refuse browser (CORS) requests, so every call goes through the
 * container's relay at /relay/<service>/ (see docker/nginx.conf.template and
 * vite.config.ts). The relay only forwards to the three official API hosts.
 */

export class DebridError extends Error {
  constructor(
    message: string,
    readonly code: "auth" | "not_cached" | "no_file" | "no_transcode" | "unavailable" | "failed"
  ) {
    super(message);
  }
}

type Reply<T> = { ok: boolean; status: number; data: T | null };

async function call<T>(service: DebridService, apiKey: string, path: string, init: RequestInit = {}, timeoutMs = 30_000): Promise<Reply<T>> {
  const url = new URL(`/relay/${service}/${path.replace(/^\/+/, "")}`, window.location.origin);
  const headers = new Headers(init.headers);
  // Premiumize takes the key as a parameter; the others as a bearer token.
  if (service === "premiumize") url.searchParams.set("apikey", apiKey);
  else headers.set("Authorization", `Bearer ${apiKey}`);
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { ...init, headers, signal: controller.signal });
    const text = await response.text();
    let data: unknown = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = null;
    }
    if (response.status === 401 || response.status === 403) {
      throw new DebridError(`${debridProvider(service)?.name} rejected your API key.`, "auth");
    }
    if (response.status >= 502 && response.status <= 504) {
      throw new DebridError(`${debridProvider(service)?.name} isn't responding right now.`, "unavailable");
    }
    return { ok: response.ok, status: response.status, data: data as T };
  } catch (error) {
    if (error instanceof DebridError) throw error;
    throw new DebridError(`Couldn't reach ${debridProvider(service)?.name}.`, "unavailable");
  } finally {
    window.clearTimeout(timer);
  }
}

const form = (values: Record<string, string | string[]>) => {
  const body = new URLSearchParams();
  Object.entries(values).forEach(([k, v]) => (Array.isArray(v) ? v.forEach((x) => body.append(k, x)) : body.set(k, v)));
  return body;
};

const sleep = (ms: number) => new Promise((r) => window.setTimeout(r, ms));

// ---------- account ----------

export async function verifyDebridKey(service: DebridService, apiKey: string): Promise<string> {
  if (service === "realdebrid") {
    const r = await call<{ username?: string; type?: string }>(service, apiKey, "user");
    if (!r.ok) throw new DebridError("Real-Debrid didn't accept that key.", "auth");
    if (r.data?.type && r.data.type !== "premium") throw new DebridError("This Real-Debrid account isn't premium.", "auth");
    return r.data?.username || "Real-Debrid";
  }
  if (service === "torbox") {
    const r = await call<{ success?: boolean; data?: { email?: string } }>(service, apiKey, "v1/api/user/me");
    if (!r.ok || r.data?.success === false) throw new DebridError("TorBox didn't accept that key.", "auth");
    return r.data?.data?.email || "TorBox";
  }
  const r = await call<{ status?: string; customer_id?: string | number; premium_until?: number }>(service, apiKey, "api/account/info");
  if (!r.ok || r.data?.status !== "success") throw new DebridError("Premiumize didn't accept that key.", "auth");
  if (!r.data.premium_until || r.data.premium_until * 1000 < Date.now()) {
    throw new DebridError("This Premiumize account isn't premium.", "auth");
  }
  return `Premiumize #${r.data.customer_id ?? ""}`.trim();
}

// ---------- cache check ----------

/** Which of these info hashes the service already has (TorBox and Premiumize only). */
export async function checkCached(service: DebridService, apiKey: string, hashes: string[]): Promise<Record<string, boolean>> {
  const list = [...new Set(hashes.map((h) => h.toLowerCase()))].slice(0, 100);
  if (!list.length || !debridProvider(service)?.cacheCheck) return {};
  const result: Record<string, boolean> = {};
  if (service === "torbox") {
    const r = await call<{ data?: Record<string, unknown> | { hash?: string }[] | null }>(
      service,
      apiKey,
      "v1/api/torrents/checkcached?format=object&list_files=false",
      { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ hashes: list }) }
    );
    if (!r.ok) return {};
    const data = r.data?.data;
    const cached = new Set(
      (Array.isArray(data) ? data.map((d) => d?.hash) : Object.keys(data || {})).map((h) => String(h || "").toLowerCase())
    );
    list.forEach((h) => (result[h] = cached.has(h)));
    return result;
  }
  const r = await call<{ status?: string; response?: boolean[] }>(service, apiKey, "api/cache/check", {
    method: "POST",
    body: form({ "items[]": list })
  });
  if (!r.ok || r.data?.status !== "success" || !Array.isArray(r.data.response)) return {};
  list.forEach((h, i) => (result[h] = r.data!.response![i] === true));
  return result;
}

// ---------- resolving ----------

export type ResolveHint = {
  hash?: string | null;
  magnet?: string | null;
  sources?: string[];
  filename?: string | null;
  fileIdx?: number | null;
  season?: number | null;
  episode?: number | null;
};

export type ResolvedLink = {
  url: string;
  filename?: string;
  size?: number;
  /** A browser-friendly copy, when one was asked for and the service has it. */
  transcoded?: { url: string; hls: boolean; fallbackUrl?: string };
};

export function magnetFor(hint: ResolveHint) {
  if (hint.magnet) return hint.magnet;
  if (!hint.hash) return null;
  const trackers = (hint.sources || [])
    .filter((s) => /^tracker:/i.test(s))
    .map((s) => `&tr=${encodeURIComponent(s.replace(/^tracker:/i, ""))}`)
    .join("");
  return `magnet:?xt=urn:btih:${hint.hash}${trackers}`;
}

async function resolveRealDebrid(apiKey: string, hint: ResolveHint, transcode: boolean): Promise<ResolvedLink> {
  const magnet = magnetFor(hint);
  if (!magnet) throw new DebridError("This stream has no torrent to look up.", "failed");
  const added = await call<{ id?: string }>("realdebrid", apiKey, "torrents/addMagnet", { method: "POST", body: form({ magnet }) });
  const torrentId = added.data?.id;
  if (!added.ok || !torrentId) throw new DebridError("Real-Debrid couldn't add this torrent.", "failed");
  let keep = false;
  try {
    type Info = { status?: string; files?: (DebridFile & { id: number })[]; links?: string[] };
    let info = await call<Info>("realdebrid", apiKey, `torrents/info/${torrentId}`);
    // Freshly added magnets list their files a moment later.
    for (let i = 0; i < 4 && info.data?.status === "magnet_conversion"; i += 1) {
      await sleep(800);
      info = await call<Info>("realdebrid", apiKey, `torrents/info/${torrentId}`);
    }
    const file = selectFile(info.data?.files || [], hint);
    if (!file || file.id == null) throw new DebridError("No playable video was found in this torrent.", "no_file");
    await call("realdebrid", apiKey, `torrents/selectFiles/${torrentId}`, { method: "POST", body: form({ files: String(file.id) }) });
    for (let i = 0; i < 4; i += 1) {
      info = await call<Info>("realdebrid", apiKey, `torrents/info/${torrentId}`);
      if (info.data?.status === "downloaded" || !/queued|magnet_conversion|waiting_files_selection/.test(String(info.data?.status))) break;
      await sleep(700);
    }
    if (info.data?.status !== "downloaded" || !info.data.links?.[0]) {
      throw new DebridError("This torrent isn't cached on Real-Debrid.", "not_cached");
    }
    const unrestricted = await call<{ id?: string; download?: string; filename?: string; filesize?: number; streamable?: number }>(
      "realdebrid",
      apiKey,
      "unrestrict/link",
      { method: "POST", body: form({ link: info.data.links[0] }) }
    );
    if (!unrestricted.ok || !unrestricted.data?.download) throw new DebridError("Real-Debrid couldn't unlock this file.", "failed");
    keep = true;
    const link: ResolvedLink = {
      url: unrestricted.data.download,
      filename: unrestricted.data.filename || fileName(file),
      size: unrestricted.data.filesize || fileSize(file)
    };
    if (transcode && unrestricted.data.id) {
      type Variant = Record<string, string> | undefined;
      const t = await call<{ apple?: Variant; liveMP4?: Variant; h264WebM?: Variant }>(
        "realdebrid",
        apiKey,
        `streaming/transcode/${unrestricted.data.id}`
      );
      const pick = (v: Variant) => (v ? Object.values(v).find(Boolean) : undefined);
      const hls = pick(t.data?.apple);
      const mp4 = pick(t.data?.liveMP4) || pick(t.data?.h264WebM);
      if (!t.ok || !(hls || mp4)) throw new DebridError("Real-Debrid has no browser-friendly version of this file.", "no_transcode");
      link.transcoded = { url: (hls || mp4)!, hls: Boolean(hls), fallbackUrl: hls && mp4 ? mp4 : undefined };
    }
    return link;
  } finally {
    // Don't leave failed lookups in the user's torrent list.
    if (!keep) void call("realdebrid", apiKey, `torrents/delete/${torrentId}`, { method: "DELETE" }).catch(() => null);
  }
}

async function resolveTorBox(apiKey: string, hint: ResolveHint): Promise<ResolvedLink> {
  const magnet = magnetFor(hint);
  if (!magnet) throw new DebridError("This stream has no torrent to look up.", "failed");
  const body = new FormData();
  body.set("magnet", magnet);
  body.set("add_only_if_cached", "true");
  body.set("allow_zip", "false");
  const created = await call<{ success?: boolean; data?: { torrent_id?: number; id?: number } }>(
    "torbox",
    apiKey,
    "v1/api/torrents/createtorrent",
    { method: "POST", body }
  );
  const torrentId = created.data?.data?.torrent_id ?? created.data?.data?.id;
  if (!torrentId) {
    throw created.status === 409 || created.data?.success === false
      ? new DebridError("This torrent isn't cached on TorBox.", "not_cached")
      : new DebridError("TorBox couldn't add this torrent.", "failed");
  }
  const listed = await call<{ data?: { files?: DebridFile[] } }>("torbox", apiKey, `v1/api/torrents/mylist?id=${torrentId}&bypass_cache=true`);
  const file = selectFile(listed.data?.data?.files || [], hint);
  if (!file || file.id == null) throw new DebridError("No playable video was found in this torrent.", "no_file");
  const query = new URLSearchParams({ token: apiKey, torrent_id: String(torrentId), file_id: String(file.id), zip_link: "false", redirect: "false" });
  const dl = await call<{ data?: string }>("torbox", apiKey, `v1/api/torrents/requestdl?${query}`);
  if (!dl.ok || typeof dl.data?.data !== "string") throw new DebridError("TorBox couldn't create a link for this file.", "failed");
  return { url: dl.data.data, filename: fileName(file), size: fileSize(file) };
}

async function resolvePremiumize(apiKey: string, hint: ResolveHint, transcode: boolean): Promise<ResolvedLink> {
  const magnet = magnetFor(hint);
  if (!magnet) throw new DebridError("This stream has no torrent to look up.", "failed");
  const r = await call<{ status?: string; message?: string; content?: DebridFile[] }>("premiumize", apiKey, "api/transfer/directdl", {
    method: "POST",
    body: form({ src: magnet })
  });
  if (r.data?.status !== "success") {
    const message = String(r.data?.message || "").toLowerCase();
    throw message.includes("cache") || message.includes("not found")
      ? new DebridError("This torrent isn't cached on Premiumize.", "not_cached")
      : new DebridError(r.data?.message || "Premiumize couldn't open this torrent.", "failed");
  }
  const file = selectFile(r.data.content || [], hint);
  if (!file?.link) throw new DebridError("No playable video was found in this torrent.", "no_file");
  const link: ResolvedLink = { url: file.link, filename: fileName(file), size: fileSize(file) };
  if (transcode) {
    if (!file.stream_link || (file.transcode_status && file.transcode_status !== "finished")) {
      throw new DebridError("Premiumize hasn't made a browser-friendly version of this file.", "no_transcode");
    }
    link.transcoded = { url: file.stream_link, hls: /\.m3u8(\?|$)/i.test(file.stream_link) };
  }
  return link;
}

export async function resolveDebrid(service: DebridService, apiKey: string, hint: ResolveHint, transcode = false): Promise<ResolvedLink> {
  switch (service) {
    case "realdebrid":
      return resolveRealDebrid(apiKey, hint, transcode);
    case "torbox":
      if (transcode) throw new DebridError("TorBox doesn't offer browser-friendly versions.", "no_transcode");
      return resolveTorBox(apiKey, hint);
    case "premiumize":
      return resolvePremiumize(apiKey, hint, transcode);
  }
}
