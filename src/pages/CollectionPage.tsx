import { useQueries } from "@tanstack/react-query";
import { useMemo } from "react";
import { useParams, useSearchParams } from "react-router";
import { PageHeader } from "@/components/AppShell";
import { PosterCard, PosterGrid, PosterGridSkeleton } from "@/components/media";
import { Chip, EmptyState } from "@/components/ui";
import { useInstalledAddons } from "@/hooks/addons";
import { fetchCatalog } from "@/lib/stremio/client";
import type { MetaPreview } from "@/lib/stremio/types";
import { useSync, watchedKey } from "@/stores/sync";

export default function CollectionPage() {
  const { id } = useParams();
  const [params, setParams] = useSearchParams();
  const collection = useSync((s) => s.collections.find((c) => c.id === id));
  const addons = useInstalledAddons();
  const watched = useSync((s) => s.watched);
  const folder = collection?.folders.find((f) => f.id === params.get("folder")) || collection?.folders[0];

  const sources = useMemo(
    () =>
      (folder?.sources || []).map((source) => {
        const addon =
          addons.find((a) => a.manifest?.id === source.addonId) ||
          addons.find((a) => source.addonBaseUrl && a.baseUrl === source.addonBaseUrl.replace(/\/manifest\.json$/, ""));
        return { source, baseUrl: addon?.baseUrl };
      }),
    [folder, addons]
  );
  const results = useQueries({
    queries: sources.map(({ source, baseUrl }) => ({
      queryKey: ["catalog-flat", baseUrl, source.type, source.catalogId, source.genre],
      enabled: Boolean(baseUrl),
      staleTime: 30 * 60 * 1000,
      queryFn: ({ signal }: { signal: AbortSignal }) =>
        fetchCatalog(baseUrl!, source.type, source.catalogId, { genre: source.genre || undefined }, signal)
    }))
  });
  const items = useMemo(() => {
    const seen = new Set<string>();
    const out: MetaPreview[] = [];
    results.forEach((r) => (r.data || []).forEach((m) => !seen.has(m.id) && seen.add(m.id) && out.push(m)));
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, results.map((r) => r.dataUpdatedAt));

  if (!collection) return <EmptyState title="Collection not found" body="It may have been removed on another device." />;

  return (
    <div className="animate-fade-in">
      <PageHeader title={collection.title} />
      {collection.folders.length > 1 && (
        <div className="no-scrollbar flex gap-2 overflow-x-auto px-[var(--page-x)] pb-5">
          {collection.folders.map((f) => (
            <Chip key={f.id} active={f.id === folder?.id} onClick={() => setParams({ folder: f.id }, { replace: true })}>
              {f.coverEmoji ? `${f.coverEmoji} ` : ""}
              {f.title}
            </Chip>
          ))}
        </div>
      )}
      <div className="px-[var(--page-x)] pb-10">
        {results.some((r) => r.isLoading) && items.length === 0 ? (
          <PosterGridSkeleton />
        ) : items.length === 0 ? (
          <EmptyState title="Nothing here yet" body="The catalogs in this folder are empty or come from addons you don't have installed." />
        ) : (
          <PosterGrid>
            {items.map((item) => (
              <PosterCard key={item.id} item={item} fluid watched={Boolean(watched[watchedKey(item.id)])} />
            ))}
          </PosterGrid>
        )}
      </div>
    </div>
  );
}
