import { Compass } from "lucide-react";
import { useEffect, useMemo } from "react";
import { useSearchParams } from "react-router";
import { PageHeader } from "@/components/AppShell";
import { PosterCard, PosterGrid, PosterGridSkeleton } from "@/components/media";
import { Chip, EmptyState, Segmented, Spinner } from "@/components/ui";
import { typeLabel, useCatalog, useInstalledAddons } from "@/hooks/addons";
import { useInView } from "@/hooks/useInView";
import { catalogExtras } from "@/lib/stremio/client";
import { useSync, watchedKey } from "@/stores/sync";

export default function DiscoverPage() {
  const addons = useInstalledAddons();
  const [params, setParams] = useSearchParams();
  const watched = useSync((s) => s.watched);

  const catalogs = useMemo(
    () =>
      addons.flatMap((addon) =>
        (addon.manifest?.catalogs || [])
          .filter((c) => {
            const { required } = catalogExtras(c);
            return [...required].every((r) => r === "genre");
          })
          .map((catalog) => ({ addon, catalog, key: `${addon.baseUrl}|${catalog.type}|${catalog.id}` }))
      ),
    [addons]
  );
  const types = useMemo(() => Array.from(new Set(catalogs.map((c) => c.catalog.type))), [catalogs]);
  const type = params.get("type") && types.includes(params.get("type")!) ? params.get("type")! : types[0];
  const ofType = catalogs.filter((c) => c.catalog.type === type);
  const selected =
    ofType.find((c) => c.addon.baseUrl === params.get("addon") && c.catalog.id === params.get("catalog")) || ofType[0];
  const { genres, required } = selected ? catalogExtras(selected.catalog) : { genres: [], required: new Set<string>() };
  const genre = params.get("genre") || (required.has("genre") ? genres[0] : undefined);

  const update = (next: Record<string, string | undefined>) => {
    const merged = { type, addon: selected?.addon.baseUrl, catalog: selected?.catalog.id, genre, ...next };
    setParams(Object.fromEntries(Object.entries(merged).filter(([, v]) => v)) as Record<string, string>, { replace: true });
  };

  const query = useCatalog(selected?.addon.baseUrl, selected?.catalog.type || "", selected?.catalog.id || "", { genre }, Boolean(selected));
  const items = useMemo(() => {
    const seen = new Set<string>();
    return (query.data?.pages.flat() || []).filter((m) => !seen.has(m.id) && seen.add(m.id));
  }, [query.data]);

  const [sentinel, inView] = useInView<HTMLDivElement>("800px");
  useEffect(() => {
    if (inView && query.hasNextPage && !query.isFetchingNextPage) void query.fetchNextPage();
  }, [inView, query]);

  if (addons.length && !catalogs.length && addons.every((a) => a.status !== "loading")) {
    return <EmptyState icon={<Compass size={28} />} title="Nothing to discover yet" body="Install an addon with catalogs to browse here." />;
  }

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="Discover"
        right={
          types.length > 1 ? (
            <Segmented
              value={type}
              options={types.map((t) => ({ value: t, label: typeLabel(t) }))}
              onChange={(t) => setParams({ type: t }, { replace: true })}
            />
          ) : undefined
        }
      />
      <div className="no-scrollbar flex gap-2 overflow-x-auto px-[var(--page-x)] pb-3">
        {ofType.map((c) => (
          <Chip
            key={c.key}
            active={c.key === selected?.key}
            onClick={() => update({ addon: c.addon.baseUrl, catalog: c.catalog.id, genre: undefined })}
          >
            {c.catalog.name || c.catalog.id}
            {new Set(ofType.map((x) => x.addon.baseUrl)).size > 1 && (
              <span className="ml-1.5 opacity-50">{c.addon.entry.name || c.addon.manifest?.name}</span>
            )}
          </Chip>
        ))}
      </div>
      {genres.length > 0 && (
        <div className="no-scrollbar flex gap-2 overflow-x-auto px-[var(--page-x)] pb-5">
          {!required.has("genre") && (
            <Chip active={!genre} onClick={() => update({ genre: undefined })}>
              All genres
            </Chip>
          )}
          {genres.map((g) => (
            <Chip key={g} active={genre === g} onClick={() => update({ genre: g })}>
              {g}
            </Chip>
          ))}
        </div>
      )}
      <div className="px-[var(--page-x)] pt-2">
        {query.isLoading || !selected ? (
          <PosterGridSkeleton />
        ) : query.isError ? (
          <EmptyState title="This catalog didn't load" body={(query.error as Error)?.message} />
        ) : items.length === 0 ? (
          <EmptyState title="Nothing here" body="This catalog is empty for the current filters." />
        ) : (
          <PosterGrid>
            {items.map((item) => (
              <PosterCard key={item.id} item={item} fluid watched={Boolean(watched[watchedKey(item.id)])} />
            ))}
          </PosterGrid>
        )}
        <div ref={sentinel} className="grid h-24 place-items-center text-muted">
          {query.isFetchingNextPage && <Spinner />}
        </div>
      </div>
    </div>
  );
}
