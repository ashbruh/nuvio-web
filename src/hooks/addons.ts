import { useInfiniteQuery, useQueries, useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import {
  addonBaseUrl,
  catalogShowsOnHome,
  catalogSupportsSearch,
  fetchCatalog,
  fetchManifest,
  fetchMeta,
  fetchStreams,
  fetchSubtitles,
  supportsMeta,
  supportsStreams,
  supportsSubtitles
} from "@/lib/stremio/client";
import type { AddonStream, Manifest, ManifestCatalog, Meta, MetaPreview, Subtitle } from "@/lib/stremio/types";
import { useSync, type AddonEntry } from "@/stores/sync";

export type InstalledAddon = {
  entry: AddonEntry;
  baseUrl: string;
  manifest?: Manifest;
  status: "loading" | "ready" | "error";
  error?: string;
};

const HOUR = 60 * 60 * 1000;

export const manifestQuery = (url: string) => ({
  queryKey: ["manifest", url],
  queryFn: () => fetchManifest(url),
  staleTime: 6 * HOUR,
  gcTime: 24 * HOUR,
  retry: 1
});

/** Every installed addon with its manifest (fetched in parallel, cached). */
export function useInstalledAddons(includeDisabled = false): InstalledAddon[] {
  const addons = useSync((s) => s.addons);
  const list = useMemo(() => (includeDisabled ? addons : addons.filter((a) => a.enabled)), [addons, includeDisabled]);
  const results = useQueries({ queries: list.map((a) => manifestQuery(a.url)) });
  return useMemo(
    () =>
      list.map((entry, index) => {
        const result = results[index];
        return {
          entry,
          baseUrl: addonBaseUrl(entry.url),
          manifest: result?.data,
          status: result?.isError ? "error" : result?.data ? "ready" : "loading",
          error: result?.error ? String((result.error as Error).message) : undefined
        } satisfies InstalledAddon;
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [list, ...results.map((r) => r.dataUpdatedAt), ...results.map((r) => r.errorUpdatedAt)]
  );
}

export type HomeRow = {
  key: string;
  title: string;
  addon: InstalledAddon;
  catalog: ManifestCatalog;
};

export type HomeCollectionRow = { key: string; collectionId: string };

const TYPE_LABEL: Record<string, string> = { movie: "Movies", series: "Series", tv: "TV", channel: "Channels", anime: "Anime" };
export const typeLabel = (type: string) => TYPE_LABEL[type] || type.charAt(0).toUpperCase() + type.slice(1);

/** Home rows in the synced Nuvio order, with hidden rows removed. */
export function useHomeRows(): { rows: (HomeRow | HomeCollectionRow)[]; loading: boolean } {
  const addons = useInstalledAddons();
  const home = useSync((s) => s.home);
  const collections = useSync((s) => s.collections);

  return useMemo(() => {
    const byKey = new Map<string, HomeRow>();
    const naturalOrder: string[] = [];
    for (const addon of addons) {
      if (!addon.manifest) continue;
      for (const catalog of addon.manifest.catalogs || []) {
        if (!catalogShowsOnHome(catalog)) continue;
        const key = `${addon.manifest.id}_${catalog.type}_${catalog.id}`;
        if (byKey.has(key)) continue;
        byKey.set(key, {
          key,
          title: `${catalog.name || catalog.id} · ${typeLabel(catalog.type)}`,
          addon,
          catalog
        });
        naturalOrder.push(key);
      }
    }
    const rows: (HomeRow | HomeCollectionRow)[] = [];
    const used = new Set<string>();
    for (const item of home?.items || []) {
      if (item.is_collection) {
        if (item.enabled && collections.some((c) => c.id === item.collection_id)) {
          rows.push({ key: `collection_${item.collection_id}`, collectionId: item.collection_id });
        }
        used.add(`collection_${item.collection_id}`);
        continue;
      }
      const key = `${item.addon_id}_${item.type}_${item.catalog_id}`;
      used.add(key);
      const row = byKey.get(key);
      if (row && item.enabled) rows.push(item.custom_title ? { ...row, title: item.custom_title } : row);
    }
    for (const collection of collections) {
      const key = `collection_${collection.id}`;
      if (!used.has(key)) rows.unshift({ key, collectionId: collection.id });
    }
    naturalOrder.filter((key) => !used.has(key)).forEach((key) => rows.push(byKey.get(key)!));
    return { rows, loading: addons.some((a) => a.status === "loading") && rows.length === 0 };
  }, [addons, home, collections]);
}

export function useCatalog(
  baseUrl: string | undefined,
  type: string,
  catalogId: string,
  extra: Record<string, string | undefined> = {},
  enabled = true
) {
  return useInfiniteQuery({
    queryKey: ["catalog", baseUrl, type, catalogId, extra],
    enabled: Boolean(baseUrl) && enabled,
    initialPageParam: 0,
    staleTime: 30 * 60 * 1000,
    queryFn: ({ pageParam, signal }) =>
      fetchCatalog(baseUrl!, type, catalogId, { ...extra, skip: pageParam || undefined }, signal),
    getNextPageParam: (lastPage, pages) =>
      lastPage.length > 0 && pages.length < 40 ? pages.reduce((n, p) => n + p.length, 0) : undefined
  });
}

export type ResolvedMeta = Meta & { addonBaseUrl?: string };

/** Query options that load a meta from the first installed addon able to describe it. */
export function metaQuery(addons: InstalledAddon[], type: string | undefined, id: string | undefined) {
  const candidates = addons.filter((a) => a.manifest && type && id && supportsMeta(a.manifest, type, id));
  const ready = addons.every((a) => a.status !== "loading");
  return {
    queryKey: ["meta", type, id, candidates.map((c) => c.baseUrl).join("|")],
    enabled: Boolean(type && id) && (candidates.length > 0 || ready),
    staleTime: HOUR,
    gcTime: 6 * HOUR,
    retry: 0,
    queryFn: async ({ signal }: { signal: AbortSignal }): Promise<ResolvedMeta> => {
      let lastError: unknown = null;
      for (const addon of candidates) {
        try {
          const meta = await fetchMeta(addon.baseUrl, type!, id!, signal);
          if (meta) return { ...meta, addonBaseUrl: addon.baseUrl };
        } catch (error) {
          lastError = error;
        }
      }
      throw lastError instanceof Error ? lastError : new Error("No addon could load this title");
    }
  };
}

/** Finds a meta from the first installed addon that can describe this id. */
export function useMeta(type: string | undefined, id: string | undefined) {
  const addons = useInstalledAddons();
  return useQuery(metaQuery(addons, type, id));
}

export function useStreams(type: string | undefined, videoId: string | undefined, contentId?: string) {
  const addons = useInstalledAddons();
  const sources = useMemo(
    () =>
      addons.filter(
        (a) =>
          a.manifest &&
          type &&
          videoId &&
          (supportsStreams(a.manifest, type, videoId) || (contentId ? supportsStreams(a.manifest, type, contentId) : false))
      ),
    [addons, type, videoId, contentId]
  );
  const results = useQueries({
    queries: sources.map((addon) => ({
      queryKey: ["streams", addon.baseUrl, type, videoId],
      staleTime: 10 * 60 * 1000,
      retry: 0,
      queryFn: async ({ signal }: { signal: AbortSignal }): Promise<AddonStream[]> => {
        const streams = await fetchStreams(addon.baseUrl, type!, videoId!, signal);
        return streams.map((stream) => ({
          ...stream,
          addonId: addon.manifest!.id,
          addonName: addon.entry.name || addon.manifest!.name,
          addonLogo: addon.manifest!.logo
        }));
      }
    }))
  });
  const groups = sources.map((addon, index) => ({
    addon,
    streams: results[index]?.data || [],
    loading: results[index]?.isLoading ?? true,
    error: results[index]?.isError ? String((results[index].error as Error)?.message || "Failed") : null
  }));
  const manifestsLoading = addons.some((a) => a.status === "loading");
  return { groups, loading: manifestsLoading || groups.some((g) => g.loading) };
}

export function useSubtitles(type: string | undefined, videoId: string | undefined, extra: Record<string, string | undefined> = {}) {
  const addons = useInstalledAddons();
  const sources = addons.filter((a) => a.manifest && type && videoId && supportsSubtitles(a.manifest, type, videoId));
  const results = useQueries({
    queries: sources.map((addon) => ({
      queryKey: ["subtitles", addon.baseUrl, type, videoId, extra],
      staleTime: HOUR,
      retry: 0,
      queryFn: async ({ signal }: { signal: AbortSignal }) => {
        const subs = await fetchSubtitles(addon.baseUrl, type!, videoId!, extra, signal);
        return subs.map((s) => ({ ...s, addonName: addon.manifest!.name }));
      }
    }))
  });
  const list = useMemo(
    () => results.flatMap((r) => (r.data || []) as (Subtitle & { addonName: string })[]),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    results.map((r) => r.dataUpdatedAt)
  );
  // Every subtitle addon has answered (or failed), and no manifest is still loading.
  const settled = !addons.some((a) => a.status === "loading") && results.every((r) => !r.isPending);
  return { list, settled };
}

export type SearchGroup = { key: string; title: string; type: string; items: MetaPreview[]; loading: boolean };

export function useSearch(query: string) {
  const addons = useInstalledAddons();
  const catalogs = useMemo(() => {
    const list: { key: string; title: string; addon: InstalledAddon; catalog: ManifestCatalog }[] = [];
    for (const addon of addons) {
      for (const catalog of addon.manifest?.catalogs || []) {
        if (!catalogSupportsSearch(catalog)) continue;
        list.push({
          key: `${addon.baseUrl}|${catalog.type}|${catalog.id}`,
          title: `${typeLabel(catalog.type)} · ${addon.entry.name || addon.manifest!.name}`,
          addon,
          catalog
        });
      }
    }
    return list;
  }, [addons]);
  const trimmed = query.trim();
  const results = useQueries({
    queries: catalogs.map((c) => ({
      queryKey: ["search", c.key, trimmed],
      enabled: trimmed.length >= 2,
      staleTime: 10 * 60 * 1000,
      retry: 0,
      queryFn: ({ signal }: { signal: AbortSignal }) =>
        fetchCatalog(c.addon.baseUrl, c.catalog.type, c.catalog.id, { search: trimmed }, signal)
    }))
  });
  const groups: SearchGroup[] = catalogs.map((c, index) => ({
    key: c.key,
    title: c.title,
    type: c.catalog.type,
    items: results[index]?.data || [],
    loading: Boolean(results[index]?.isFetching)
  }));
  return { groups, hasSearchCatalogs: catalogs.length > 0 };
}
