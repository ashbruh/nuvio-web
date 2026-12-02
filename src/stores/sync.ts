import { create } from "zustand";
import { originClientId, rpc, RpcError, supabase } from "@/lib/backend";
import { readJson, writeJson } from "@/lib/storage";
import { normalizeManifestUrl } from "@/lib/stremio/client";
import { useSession } from "./session";

// ---------- types ----------

export type AddonEntry = { url: string; enabled: boolean; name?: string | null };

export type ProgressEntry = {
  key: string;
  contentId: string;
  contentType: string;
  videoId: string;
  season?: number | null;
  episode?: number | null;
  positionMs: number;
  durationMs: number;
  updatedAt: number;
};

export type WatchedEntry = {
  contentId: string;
  contentType: string;
  title: string;
  season?: number | null;
  episode?: number | null;
  watchedAt: number;
};

export type LibraryEntry = {
  contentId: string;
  contentType: string;
  name: string;
  poster?: string | null;
  posterShape?: string;
  background?: string | null;
  description?: string | null;
  releaseInfo?: string | null;
  imdbRating?: number | null;
  genres?: string[];
  addonBaseUrl?: string | null;
  addedAt: number;
};

export type HomeItem = {
  addon_id: string;
  type: string;
  catalog_id: string;
  enabled: boolean;
  order: number;
  custom_title: string;
  is_collection: boolean;
  collection_id: string;
};

export type HomeSettings = { items: HomeItem[]; hide_unreleased_content?: boolean };

export type CollectionSource = {
  addonId: string;
  addonBaseUrl?: string | null;
  type: string;
  catalogId: string;
  title?: string | null;
  genre?: string | null;
};
export type CollectionFolder = {
  id: string;
  title: string;
  coverImageUrl?: string | null;
  coverEmoji?: string | null;
  sources: CollectionSource[];
};
export type Collection = { id: string; title: string; backdropImageUrl?: string | null; folders: CollectionFolder[] };

// ---------- keys ----------

export const COMPLETED_THRESHOLD = 0.9;
const MIN_SYNC_DURATION_MS = 60_000;
const MAX_AMBIGUOUS_SECONDS = 8 * 60 * 60;
const SYNTHETIC_EPISODE_PREFIX = "__nuvio_episode__:";

export function progressKey(contentId: string, season?: number | null, episode?: number | null) {
  return season != null && episode != null ? `${contentId}_s${season}e${episode}` : contentId;
}

export function watchedKey(contentId: string, season?: number | null, episode?: number | null) {
  return `${contentId}|${season ?? ""}|${episode ?? ""}`;
}

export const libraryKey = (contentType: string, contentId: string) => `${contentType}:${contentId}`;

// ---------- row mapping ----------

type ProgressRow = {
  content_id: string;
  content_type: string;
  video_id?: string | null;
  season?: number | null;
  episode?: number | null;
  position?: number | null;
  duration?: number | null;
  last_watched?: number | null;
  progress_key?: string | null;
};

function toMs(value: number, durationLooksLikeSeconds: boolean) {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return Math.trunc(durationLooksLikeSeconds ? value * 1000 : value);
}

export function mapProgressRow(row: ProgressRow): ProgressEntry | null {
  if (!row?.content_id) return null;
  const rawDuration = Number(row.duration || 0);
  const rawPosition = Number(row.position || 0);
  // Some older clients wrote seconds; a duration under 8 hours "in ms" would be
  // under 29 seconds, so small values are seconds.
  const seconds =
    rawDuration > 0 ? rawDuration <= MAX_AMBIGUOUS_SECONDS : rawPosition > 0 && rawPosition <= MAX_AMBIGUOUS_SECONDS;
  const lastWatched = Number(row.last_watched || 0);
  const season = row.season ?? null;
  const episode = row.episode ?? null;
  let videoId = row.video_id || "";
  if (videoId.startsWith(SYNTHETIC_EPISODE_PREFIX) || videoId === "main" || !videoId) {
    videoId = season != null && episode != null ? `${row.content_id}:${season}:${episode}` : row.content_id;
  }
  return {
    key: row.progress_key || progressKey(row.content_id, season, episode),
    contentId: row.content_id,
    contentType: row.content_type || "movie",
    videoId,
    season,
    episode,
    positionMs: toMs(rawPosition, seconds),
    durationMs: toMs(rawDuration, seconds),
    updatedAt: lastWatched > 1_000_000_000_000 ? lastWatched : lastWatched * 1000 || Date.now()
  };
}

function toRemoteProgress(entry: ProgressEntry) {
  return {
    content_id: entry.contentId,
    content_type: entry.contentType || "movie",
    video_id: entry.videoId || entry.contentId,
    season: entry.season ?? null,
    episode: entry.episode ?? null,
    position: Math.max(0, Math.trunc(entry.positionMs)),
    duration: Math.max(0, Math.trunc(entry.durationMs)),
    last_watched: entry.updatedAt,
    progress_key: entry.key
  };
}

type LibraryRow = {
  content_id: string;
  content_type: string;
  name?: string;
  poster?: string | null;
  poster_shape?: string | null;
  background?: string | null;
  description?: string | null;
  release_info?: string | null;
  imdb_rating?: number | null;
  genres?: string[] | null;
  addon_base_url?: string | null;
  added_at?: number | null;
};

const mapLibraryRow = (row: LibraryRow): LibraryEntry => ({
  contentId: row.content_id,
  contentType: row.content_type,
  name: row.name || "",
  poster: row.poster,
  posterShape: row.poster_shape || "POSTER",
  background: row.background,
  description: row.description,
  releaseInfo: row.release_info,
  imdbRating: row.imdb_rating,
  genres: row.genres || [],
  addonBaseUrl: row.addon_base_url,
  addedAt: Number(row.added_at || 0)
});

const toRemoteLibrary = (item: LibraryEntry) => ({
  content_id: item.contentId,
  content_type: item.contentType,
  name: item.name,
  poster: item.poster ?? null,
  poster_shape: item.posterShape || "POSTER",
  background: item.background ?? null,
  description: item.description ?? null,
  release_info: item.releaseInfo ?? null,
  imdb_rating: item.imdbRating ?? null,
  genres: item.genres || [],
  addon_base_url: item.addonBaseUrl ?? null,
  added_at: item.addedAt
});

type WatchedRow = {
  content_id: string;
  content_type: string;
  title?: string;
  season?: number | null;
  episode?: number | null;
  watched_at: number;
};

function normalizeCollections(raw: unknown): Collection[] {
  const source = Array.isArray(raw)
    ? raw
    : raw && typeof raw === "object" && Array.isArray((raw as { collections?: unknown[] }).collections)
      ? (raw as { collections: unknown[] }).collections
      : [];
  const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  return source
    .map((c) => {
      const col = c as Record<string, unknown>;
      const folders = (Array.isArray(col.folders) ? col.folders : [])
        .map((f) => {
          const folder = f as Record<string, unknown>;
          const rawSources = Array.isArray(folder.sources) && folder.sources.length ? folder.sources : folder.catalogSources;
          const sources = (Array.isArray(rawSources) ? rawSources : [])
            .map((s) => {
              const src = s as Record<string, unknown>;
              if (src.provider && src.provider !== "addon") return null;
              const addonId = str(src.addonId ?? src.addon_id ?? src.addonBaseUrl);
              const type = str(src.type ?? src.apiType).toLowerCase();
              const catalogId = str(src.catalogId ?? src.catalog_id);
              if (!addonId || !type || !catalogId) return null;
              return {
                addonId,
                addonBaseUrl: str(src.addonBaseUrl ?? src.addon_base_url) || null,
                type,
                catalogId,
                title: str(src.title ?? src.catalogName) || null,
                genre: str(src.genre) || null
              } satisfies CollectionSource;
            })
            .filter(Boolean) as CollectionSource[];
          const id = str(folder.id);
          const title = str(folder.title);
          if (!id || !title) return null;
          return {
            id,
            title,
            coverImageUrl: str(folder.coverImageUrl) || null,
            coverEmoji: str(folder.coverEmoji) || null,
            sources
          } satisfies CollectionFolder;
        })
        .filter(Boolean) as CollectionFolder[];
      const id = str(col.id);
      const title = str(col.title);
      if (!id || !title) return null;
      return { id, title, backdropImageUrl: str(col.backdropImageUrl) || null, folders } satisfies Collection;
    })
    .filter(Boolean) as Collection[];
}

// ---------- store ----------

type SyncState = {
  profileIndex: number | null;
  addonProfileIndex: number;
  addonsReadOnly: boolean;
  addons: AddonEntry[];
  addonsLoaded: boolean;
  progress: Record<string, ProgressEntry>;
  watched: Record<string, WatchedEntry>;
  library: LibraryEntry[];
  home: HomeSettings | null;
  collections: Collection[];
  lastPullAt: number;
  syncing: boolean;
  error: string | null;
};

const initial: SyncState = {
  profileIndex: null,
  addonProfileIndex: 1,
  addonsReadOnly: false,
  addons: [],
  addonsLoaded: false,
  progress: {},
  watched: {},
  library: [],
  home: null,
  collections: [],
  lastPullAt: 0,
  syncing: false,
  error: null
};

export const useSync = create<SyncState>(() => ({ ...initial }));

const dirtyProgress = new Set<string>();
let pushTimer: ReturnType<typeof setTimeout> | null = null;
let pushing: Promise<void> | null = null;

function scope() {
  const { userId } = useSession.getState();
  const profile = useSync.getState().profileIndex;
  return `u.${userId ?? "anon"}.p${profile ?? 0}`;
}

function cache() {
  const s = useSync.getState();
  if (s.profileIndex == null) return;
  writeJson(`${scope()}.cache`, {
    addons: s.addons,
    progress: s.progress,
    watched: s.watched,
    library: s.library,
    home: s.home,
    collections: s.collections
  });
}

function profileArgs() {
  return { p_profile_id: useSync.getState().profileIndex ?? 1 };
}

function errorText(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

// ---------- pulls ----------

async function pullAddons() {
  const session = useSession.getState();
  const profile = session.profiles.find((p) => p.profileIndex === useSync.getState().profileIndex);
  const usesPrimary = Boolean(profile && profile.profileIndex !== 1 && profile.usesPrimaryAddons);
  const addonProfileIndex = usesPrimary ? 1 : (profile?.profileIndex ?? 1);
  const owner = session.ownerId || session.userId;
  const { data, error } = await supabase()
    .from("addons")
    .select("url,name,enabled,sort_order")
    .eq("user_id", owner!)
    .eq("profile_id", addonProfileIndex)
    .order("sort_order", { ascending: true });
  if (error) throw new RpcError(error.message, error.code);
  const seen = new Set<string>();
  const addons: AddonEntry[] = [];
  for (const row of (data || []) as { url: string; name?: string | null; enabled?: boolean | null }[]) {
    const url = normalizeManifestUrl(row.url || "");
    if (!url || seen.has(url)) continue;
    seen.add(url);
    addons.push({ url, enabled: row.enabled !== false, name: row.name || null });
  }
  useSync.setState({ addons, addonsLoaded: true, addonProfileIndex, addonsReadOnly: usesPrimary });
}

async function pullProgress() {
  const rows = await rpc<ProgressRow[]>("sync_pull_watch_progress", profileArgs());
  const remote: Record<string, ProgressEntry> = {};
  for (const row of rows || []) {
    const entry = mapProgressRow(row);
    if (entry && (!remote[entry.key] || remote[entry.key].updatedAt < entry.updatedAt)) remote[entry.key] = entry;
  }
  // Keep local changes that have not reached the server yet.
  const local = useSync.getState().progress;
  dirtyProgress.forEach((key) => {
    const mine = local[key];
    if (mine && (!remote[key] || remote[key].updatedAt <= mine.updatedAt)) remote[key] = mine;
  });
  useSync.setState({ progress: remote });
}

async function pullWatched() {
  const rows = await rpc<WatchedRow[]>("sync_pull_watched_items", { ...profileArgs(), p_page: 1, p_page_size: 100000 });
  const watched: Record<string, WatchedEntry> = {};
  for (const row of rows || []) {
    if (!row?.content_id) continue;
    watched[watchedKey(row.content_id, row.season, row.episode)] = {
      contentId: row.content_id,
      contentType: row.content_type,
      title: row.title || "",
      season: row.season,
      episode: row.episode,
      watchedAt: Number(row.watched_at || 0)
    };
  }
  useSync.setState({ watched });
}

async function pullLibrary() {
  const items: LibraryEntry[] = [];
  for (let offset = 0; offset < 10000; offset += 500) {
    const rows = await rpc<LibraryRow[]>("sync_pull_library", { ...profileArgs(), p_limit: 500, p_offset: offset });
    (rows || []).forEach((row) => row?.content_id && items.push(mapLibraryRow(row)));
    if (!rows || rows.length < 500) break;
  }
  useSync.setState({ library: items.sort((a, b) => b.addedAt - a.addedAt) });
}

async function pullHome() {
  const rows = await rpc<{ settings_json?: HomeSettings }[] | { settings_json?: HomeSettings }>(
    "sync_pull_home_catalog_settings",
    { ...profileArgs(), p_platform: "home_catalog_shared" }
  ).catch(() => null);
  const row = Array.isArray(rows) ? rows[0] : rows;
  const json = row?.settings_json;
  if (json && Array.isArray(json.items)) {
    const items = json.items
      .map((item, index) => ({
        addon_id: String(item.addon_id || ""),
        type: String(item.type || "").toLowerCase(),
        catalog_id: String(item.catalog_id || ""),
        enabled: item.enabled !== false,
        order: Number.isFinite(Number(item.order)) ? Number(item.order) : index,
        custom_title: String(item.custom_title || ""),
        is_collection: Boolean(item.is_collection),
        collection_id: String(item.collection_id || "")
      }))
      .filter((item) => (item.is_collection ? item.collection_id : item.addon_id && item.type && item.catalog_id))
      .sort((a, b) => a.order - b.order);
    useSync.setState({ home: { ...json, items } });
  } else {
    useSync.setState({ home: null });
  }
}

async function pullCollections() {
  const rows = await rpc<{ collections_json?: unknown }[] | { collections_json?: unknown }>(
    "sync_pull_collections",
    profileArgs()
  ).catch(() => null);
  const row = Array.isArray(rows) ? rows[0] : rows;
  useSync.setState({ collections: normalizeCollections(row?.collections_json ?? []) });
}

export async function pullAll() {
  const state = useSync.getState();
  if (state.profileIndex == null || state.syncing) return;
  useSync.setState({ syncing: true, error: null });
  const results = await Promise.allSettled([
    pullAddons(),
    pullProgress(),
    pullWatched(),
    pullLibrary(),
    pullHome(),
    pullCollections()
  ]);
  const failed = results.find((r) => r.status === "rejected") as PromiseRejectedResult | undefined;
  useSync.setState({
    syncing: false,
    lastPullAt: Date.now(),
    addonsLoaded: true,
    error: failed ? errorText(failed.reason) : null
  });
  cache();
}

/** Switches the sync store to a profile: shows the cached copy at once, then refreshes. */
export async function activateProfile(profileIndex: number) {
  if (useSync.getState().profileIndex === profileIndex && useSync.getState().lastPullAt) return;
  await flushProgress();
  dirtyProgress.clear();
  useSync.setState({ ...initial, profileIndex });
  const cached = readJson<Partial<SyncState> | null>(`${scope()}.cache`, null);
  if (cached) useSync.setState({ ...cached, addonsLoaded: Boolean(cached.addons?.length) });
  await pullAll();
}

export function resetSync() {
  dirtyProgress.clear();
  useSync.setState({ ...initial });
}

// ---------- addons ----------

export async function saveAddons(addons: AddonEntry[]) {
  const state = useSync.getState();
  if (state.addonsReadOnly) throw new Error("This profile uses the main profile's addons.");
  const previous = state.addons;
  useSync.setState({ addons });
  cache();
  try {
    await rpc("sync_push_addons", {
      p_profile_id: state.addonProfileIndex,
      p_addons: addons.map((addon, index) => ({
        url: addon.url,
        sort_order: index,
        enabled: addon.enabled,
        ...(addon.name ? { name: addon.name } : {})
      })),
      p_origin_client_id: originClientId()
    });
  } catch (error) {
    useSync.setState({ addons: previous });
    cache();
    throw error;
  }
}

// ---------- progress ----------

export function recordProgress(entry: Omit<ProgressEntry, "key" | "updatedAt"> & { updatedAt?: number }) {
  if (!entry.contentId || entry.durationMs <= 0) return;
  const key = progressKey(entry.contentId, entry.season, entry.episode);
  const next: ProgressEntry = { ...entry, key, updatedAt: entry.updatedAt ?? Date.now() };
  useSync.setState((s) => ({ progress: { ...s.progress, [key]: next } }));
  if (next.durationMs >= MIN_SYNC_DURATION_MS) {
    dirtyProgress.add(key);
    schedulePush(30_000);
  }
}

function schedulePush(delay: number) {
  if (pushTimer) return;
  pushTimer = setTimeout(() => {
    pushTimer = null;
    void flushProgress();
  }, delay);
}

export async function flushProgress(): Promise<void> {
  if (pushTimer) {
    clearTimeout(pushTimer);
    pushTimer = null;
  }
  if (pushing) await pushing;
  if (!dirtyProgress.size || useSync.getState().profileIndex == null) return;
  const keys = Array.from(dirtyProgress);
  const progress = useSync.getState().progress;
  const entries = keys.map((key) => progress[key]).filter(Boolean);
  keys.forEach((key) => dirtyProgress.delete(key));
  if (!entries.length) return;
  pushing = rpc("sync_push_watch_progress", {
    ...profileArgs(),
    p_entries: entries.map(toRemoteProgress),
    p_origin_client_id: originClientId()
  })
    .then(() => cache())
    .catch((error) => {
      keys.forEach((key) => dirtyProgress.add(key));
      schedulePush(120_000);
      console.warn("Progress push failed", error);
    })
    .finally(() => {
      pushing = null;
    });
  await pushing;
}

/** Removes titles from Continue Watching on every device. */
export async function removeProgress(keys: string[]) {
  if (!keys.length) return;
  useSync.setState((s) => {
    const progress = { ...s.progress };
    keys.forEach((key) => {
      delete progress[key];
      dirtyProgress.delete(key);
    });
    return { progress };
  });
  cache();
  await rpc("sync_delete_watch_progress", {
    ...profileArgs(),
    p_keys: keys,
    p_origin_client_id: originClientId()
  });
}

// ---------- watched ----------

export async function markWatched(items: Omit<WatchedEntry, "watchedAt">[], watched: boolean) {
  if (!items.length) return;
  const now = Date.now();
  const previous = useSync.getState().watched;
  const next = { ...previous };
  items.forEach((item) => {
    const key = watchedKey(item.contentId, item.season, item.episode);
    if (watched) next[key] = { ...item, watchedAt: now };
    else delete next[key];
  });
  useSync.setState({ watched: next });
  cache();
  try {
    if (watched) {
      await rpc("sync_push_watched_items", {
        ...profileArgs(),
        p_items: items.map((item) => ({
          content_id: item.contentId,
          content_type: item.contentType,
          title: item.title || "",
          season: item.season ?? null,
          episode: item.episode ?? null,
          watched_at: now
        })),
        p_origin_client_id: originClientId()
      });
    } else {
      await rpc("sync_delete_watched_items", {
        ...profileArgs(),
        p_keys: items.map((item) => ({
          content_id: item.contentId,
          ...(item.season != null ? { season: item.season } : {}),
          ...(item.episode != null ? { episode: item.episode } : {})
        })),
        p_origin_client_id: originClientId()
      });
    }
  } catch (error) {
    useSync.setState({ watched: previous });
    cache();
    throw error;
  }
}

export function isWatched(contentId: string, season?: number | null, episode?: number | null) {
  return Boolean(useSync.getState().watched[watchedKey(contentId, season, episode)]);
}

// ---------- library ----------

export async function setInLibrary(item: LibraryEntry, saved: boolean) {
  const previous = useSync.getState().library;
  const key = libraryKey(item.contentType, item.contentId);
  const rest = previous.filter((entry) => libraryKey(entry.contentType, entry.contentId) !== key);
  const next = saved ? [{ ...item, addedAt: item.addedAt || Date.now() }, ...rest] : rest;
  useSync.setState({ library: next });
  cache();
  try {
    if (saved) {
      await rpc("sync_push_library_items", {
        ...profileArgs(),
        p_items: [toRemoteLibrary(next[0])],
        p_origin_client_id: originClientId()
      }).catch(async (error) => {
        if (error instanceof RpcError && error.code === "PGRST202") {
          await rpc("sync_push_library", { ...profileArgs(), p_items: next.map(toRemoteLibrary) });
        } else throw error;
      });
    } else {
      await rpc("sync_delete_library_items", {
        ...profileArgs(),
        p_keys: [{ content_id: item.contentId, content_type: item.contentType }],
        p_origin_client_id: originClientId()
      }).catch(async (error) => {
        if (error instanceof RpcError && error.code === "PGRST202") {
          await rpc("sync_push_library", { ...profileArgs(), p_items: next.map(toRemoteLibrary) });
        } else throw error;
      });
    }
  } catch (error) {
    useSync.setState({ library: previous });
    cache();
    throw error;
  }
}

// ---------- home layout ----------

export async function saveHome(settings: HomeSettings) {
  const previous = useSync.getState().home;
  const items = settings.items.map((item, index) => ({ ...item, order: index }));
  const next = { ...settings, items };
  useSync.setState({ home: next });
  cache();
  try {
    await rpc("sync_push_home_catalog_settings", {
      ...profileArgs(),
      p_settings_json: next,
      p_platform: "home_catalog_shared",
      p_origin_client_id: originClientId()
    });
  } catch (error) {
    useSync.setState({ home: previous });
    cache();
    throw error;
  }
}

// ---------- background refresh ----------

let refreshInstalled = false;
export function installBackgroundSync() {
  if (refreshInstalled) return;
  refreshInstalled = true;
  const maybePull = () => {
    if (document.visibilityState !== "visible") return;
    if (Date.now() - useSync.getState().lastPullAt > 60_000) void pullAll();
  };
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") void flushProgress();
    else maybePull();
  });
  window.addEventListener("focus", maybePull);
  window.addEventListener("online", maybePull);
  window.addEventListener("pagehide", () => void flushProgress());
  setInterval(maybePull, 3 * 60_000);
}
