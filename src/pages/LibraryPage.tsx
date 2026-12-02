import { Bookmark, History } from "lucide-react";
import { useMemo, useState } from "react";
import { MobileHeader, PageHeader } from "@/components/AppShell";
import { PosterCard, PosterGrid, titleHref, WideCard } from "@/components/media";
import { Chip, EmptyState, Segmented } from "@/components/ui";
import { typeLabel } from "@/hooks/addons";
import { episodeLabel, formatRemaining, useContinueWatching } from "@/hooks/continueWatching";
import { useSync, watchedKey } from "@/stores/sync";

type Sort = "added" | "name" | "year";

export default function LibraryPage() {
  const library = useSync((s) => s.library);
  const watched = useSync((s) => s.watched);
  const progress = useSync((s) => s.progress);
  const [tab, setTab] = useState<"saved" | "history">("saved");
  const [type, setType] = useState<string>("all");
  const [sort, setSort] = useState<Sort>("added");
  const { items: continueItems } = useContinueWatching();

  const types = useMemo(() => Array.from(new Set(library.map((i) => i.contentType))), [library]);
  const items = useMemo(() => {
    const list = library.filter((i) => type === "all" || i.contentType === type);
    if (sort === "name") return [...list].sort((a, b) => a.name.localeCompare(b.name));
    if (sort === "year") return [...list].sort((a, b) => String(b.releaseInfo || "").localeCompare(String(a.releaseInfo || "")));
    return list;
  }, [library, type, sort]);

  return (
    <div className="animate-fade-in">
      <MobileHeader title="Library" />
      <div className="hidden lg:block">
        <PageHeader title="Library" subtitle="Saved titles and history, synced with every Nuvio app." />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 px-[var(--page-x)] pt-2 pb-5">
        <Segmented
          value={tab}
          onChange={setTab}
          options={[
            { value: "saved", label: `Saved${library.length ? ` · ${library.length}` : ""}` },
            { value: "history", label: "In progress" }
          ]}
        />
        {tab === "saved" && library.length > 0 && (
          <div className="flex items-center gap-2">
            <select
              value={sort}
              onChange={(e) => setSort(e.target.value as Sort)}
              className="h-9 rounded-full border border-line-strong bg-transparent px-3 text-[13px] text-muted outline-none"
              aria-label="Sort"
            >
              <option value="added">Recently added</option>
              <option value="name">A–Z</option>
              <option value="year">Release</option>
            </select>
          </div>
        )}
      </div>

      {tab === "saved" ? (
        library.length === 0 ? (
          <EmptyState icon={<Bookmark size={28} />} title="Your library is empty" body="Tap “Add to library” on any title to save it here — it shows up on your other devices too." />
        ) : (
          <>
            {types.length > 1 && (
              <div className="no-scrollbar flex gap-2 overflow-x-auto px-[var(--page-x)] pb-5">
                <Chip active={type === "all"} onClick={() => setType("all")}>
                  All
                </Chip>
                {types.map((t) => (
                  <Chip key={t} active={type === t} onClick={() => setType(t)}>
                    {typeLabel(t)}
                  </Chip>
                ))}
              </div>
            )}
            <div className="px-[var(--page-x)]">
              <PosterGrid>
                {items.map((item) => {
                  const p = progress[item.contentId];
                  return (
                    <PosterCard
                      key={`${item.contentType}:${item.contentId}`}
                      fluid
                      item={{
                        id: item.contentId,
                        type: item.contentType,
                        name: item.name,
                        poster: item.poster ?? undefined,
                        posterShape: item.posterShape?.toLowerCase(),
                        releaseInfo: item.releaseInfo ?? undefined,
                        imdbRating: item.imdbRating ?? undefined
                      }}
                      progress={p?.durationMs ? p.positionMs / p.durationMs : undefined}
                      watched={Boolean(watched[watchedKey(item.contentId)])}
                    />
                  );
                })}
              </PosterGrid>
            </div>
          </>
        )
      ) : continueItems.length === 0 ? (
        <EmptyState icon={<History size={28} />} title="Nothing in progress" body="Titles you start watching on any device appear here." />
      ) : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,var(--wide-w)),1fr))] gap-4 px-[var(--page-x)]">
          {continueItems.map((item) => (
            <div key={item.key} className="[&>div]:w-full">
              <WideCard
                to={`${titleHref(item.contentType, item.contentId)}?${new URLSearchParams({ video: item.videoId, autoplay: "1" })}`}
                image={item.video?.thumbnail || item.meta?.background || item.meta?.poster}
                title={item.meta?.name || item.contentId}
                subtitle={
                  item.kind === "next"
                    ? `Up next · ${episodeLabel(item.season, item.episode)}`
                    : [episodeLabel(item.season, item.episode), formatRemaining(item.remainingMs)].filter(Boolean).join(" · ")
                }
                progress={item.kind === "resume" ? item.progress : undefined}
              />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
