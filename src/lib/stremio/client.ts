import type { Manifest, ManifestCatalog, Meta, MetaPreview, Stream, Subtitle } from "./types";

const DEFAULT_TIMEOUT = 15000;

export function normalizeManifestUrl(input: string): string {
  let url = input.trim();
  if (!url) return "";
  url = url.replace(/^stremio:\/\//i, "https://");
  if (!/^https?:\/\//i.test(url)) url = `https://${url}`;
  url = url.replace(/\/+$/, "");
  if (!/\/manifest\.json$/i.test(url)) url = `${url}/manifest.json`;
  return url;
}

export function addonBaseUrl(manifestUrl: string): string {
  return normalizeManifestUrl(manifestUrl).replace(/\/manifest\.json$/i, "");
}

export async function fetchJson<T>(url: string, timeoutMs = DEFAULT_TIMEOUT, signal?: AbortSignal): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new DOMException("Timed out", "TimeoutError")), timeoutMs);
  const onAbort = () => controller.abort(signal?.reason);
  signal?.addEventListener("abort", onAbort);
  try {
    const response = await fetch(url, { signal: controller.signal, headers: { Accept: "application/json" } });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return (await response.json()) as T;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
  }
}

export async function fetchManifest(manifestUrl: string): Promise<Manifest> {
  const manifest = await fetchJson<Manifest>(normalizeManifestUrl(manifestUrl), 12000);
  if (!manifest || typeof manifest.id !== "string") throw new Error("Not a valid addon manifest");
  return manifest;
}

function resourceMatches(
  manifest: Manifest,
  resource: string,
  type: string,
  id?: string
): boolean {
  for (const entry of manifest.resources || []) {
    const name = typeof entry === "string" ? entry : entry.name;
    if (name !== resource) continue;
    const types = (typeof entry === "string" ? null : entry.types) || manifest.types || [];
    if (types.length && !types.includes(type)) continue;
    const prefixes = (typeof entry === "string" ? null : entry.idPrefixes) ?? manifest.idPrefixes;
    if (id && prefixes && prefixes.length && !prefixes.some((prefix) => id.startsWith(prefix))) continue;
    return true;
  }
  return false;
}

export const supportsMeta = (m: Manifest, type: string, id: string) => resourceMatches(m, "meta", type, id);
export const supportsStreams = (m: Manifest, type: string, id: string) => resourceMatches(m, "stream", type, id);
export const supportsSubtitles = (m: Manifest, type: string, id: string) =>
  resourceMatches(m, "subtitles", type, id);

export function catalogExtras(catalog: ManifestCatalog) {
  const extras = catalog.extra || [];
  const supported = new Set([...(catalog.extraSupported || []), ...extras.map((e) => e.name)]);
  const required = new Set([
    ...(catalog.extraRequired || []),
    ...extras.filter((e) => e.isRequired).map((e) => e.name)
  ]);
  const genres = extras.find((e) => e.name === "genre")?.options || [];
  return { supported, required, genres };
}

/** Home rows only use catalogs that work without parameters. */
export function catalogShowsOnHome(catalog: ManifestCatalog) {
  const { required } = catalogExtras(catalog);
  if (required.size > 0) return false;
  return catalog.showInHome !== false;
}

export function catalogSupportsSearch(catalog: ManifestCatalog) {
  return catalogExtras(catalog).supported.has("search");
}

function extrasPath(extra: Record<string, string | number | undefined>) {
  const parts = Object.entries(extra)
    .filter(([, value]) => value !== undefined && value !== "" && value !== 0)
    .map(([key, value]) => `${key}=${encodeURIComponent(String(value))}`);
  return parts.length ? `/${parts.join("&")}` : "";
}

export async function fetchCatalog(
  baseUrl: string,
  type: string,
  catalogId: string,
  extra: Record<string, string | number | undefined> = {},
  signal?: AbortSignal
): Promise<MetaPreview[]> {
  const url = `${baseUrl}/catalog/${type}/${encodeURIComponent(catalogId)}${extrasPath(extra)}.json`;
  const body = await fetchJson<{ metas?: MetaPreview[] }>(url, DEFAULT_TIMEOUT, signal);
  return Array.isArray(body?.metas) ? body.metas.filter((m) => m && m.id) : [];
}

export async function fetchMeta(baseUrl: string, type: string, id: string, signal?: AbortSignal): Promise<Meta | null> {
  const body = await fetchJson<{ meta?: Meta }>(
    `${baseUrl}/meta/${type}/${encodeURIComponent(id)}.json`,
    DEFAULT_TIMEOUT,
    signal
  );
  return body?.meta && body.meta.id ? body.meta : null;
}

export async function fetchStreams(baseUrl: string, type: string, videoId: string, signal?: AbortSignal) {
  const body = await fetchJson<{ streams?: Stream[] }>(
    `${baseUrl}/stream/${type}/${encodeURIComponent(videoId)}.json`,
    30000,
    signal
  );
  return Array.isArray(body?.streams) ? body.streams : [];
}

export async function fetchSubtitles(
  baseUrl: string,
  type: string,
  videoId: string,
  extra: Record<string, string | number | undefined> = {},
  signal?: AbortSignal
): Promise<Subtitle[]> {
  const body = await fetchJson<{ subtitles?: Subtitle[] }>(
    `${baseUrl}/subtitles/${type}/${encodeURIComponent(videoId)}${extrasPath(extra)}.json`,
    DEFAULT_TIMEOUT,
    signal
  );
  return Array.isArray(body?.subtitles) ? body.subtitles.filter((s) => s && s.url) : [];
}

/** Parses Stremio video ids like "tt0944947:1:3" into their parts. */
export function parseVideoId(videoId: string): { id: string; season?: number; episode?: number } {
  const parts = videoId.split(":");
  if (parts.length >= 3) {
    const episode = Number(parts.pop());
    const season = Number(parts.pop());
    if (Number.isInteger(season) && Number.isInteger(episode)) return { id: parts.join(":"), season, episode };
  }
  return { id: videoId };
}
