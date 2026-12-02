import clsx from "clsx";
import { ChevronRight, Info, Play, Puzzle, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router";
import { MobileHeader } from "@/components/AppShell";
import { Artwork, PosterCard, Row, titleHref, WideCard } from "@/components/media";
import { Button, EmptyState, IconButton } from "@/components/ui";
import { toastError } from "@/components/toast";
import {
  useCatalog,
  useHomeRows,
  useInstalledAddons,
  type HomeCollectionRow,
  type HomeRow
} from "@/hooks/addons";
import { episodeLabel, formatRemaining, useContinueWatching } from "@/hooks/continueWatching";
import { useInView } from "@/hooks/useInView";
import type { MetaPreview } from "@/lib/stremio/types";
import { removeProgress, useSync, watchedKey } from "@/stores/sync";

export function HomePage() {
  const { rows, loading } = useHomeRows();
  const addons = useSync((s) => s.addons);
  const addonsLoaded = useSync((s) => s.addonsLoaded);
  const catalogRows = rows.filter((r): r is HomeRow => "catalog" in r);
  const heroRow = catalogRows[0];

  if (addonsLoaded && addons.length === 0) {
    return (
      <>
        <MobileHeader />
        <EmptyState
          icon={<Puzzle size={28} />}
          title="No addons yet"
          body="Addons provide the catalogs and streams you watch. Install one here, or from any other Nuvio app — they sync automatically."
          action={
            <Link to="/addons">
              <Button variant="primary">Browse addons</Button>
            </Link>
          }
        />
      </>
    );
  }

  return (
    <div className="animate-fade-in">
      <div className="absolute inset-x-0 top-0 z-10 lg:hidden">
        <MobileHeader />
      </div>
      {heroRow ? <Hero row={heroRow} /> : <div className="h-[56vh] skeleton !rounded-none" />}
      <div className="relative z-10 -mt-[min(14vh,120px)] space-y-8 sm:space-y-10">
        <ContinueWatchingRow />
        {loading
          ? Array.from({ length: 3 }, (_, i) => <Row key={i} title={<span className="skeleton inline-block h-5 w-40 rounded-full" />} loading>{null}</Row>)
          : rows.map((row) =>
              "catalog" in row ? <CatalogRow key={row.key} row={row} /> : <CollectionRow key={row.key} row={row} />
            )}
      </div>
    </div>
  );
}

function Hero({ row }: { row: HomeRow }) {
  const { data } = useCatalog(row.addon.baseUrl, row.catalog.type, row.catalog.id);
  const navigate = useNavigate();
  const items = useMemo(
    () => (data?.pages[0] || []).filter((m) => m.background || m.poster).slice(0, 6),
    [data]
  );
  const [index, setIndex] = useState(0);
  useEffect(() => {
    if (items.length < 2) return;
    const timer = setInterval(() => setIndex((i) => (i + 1) % items.length), 9000);
    return () => clearInterval(timer);
  }, [items.length]);
  const item: MetaPreview | undefined = items[index];

  return (
    <section className="relative h-[68vh] min-h-[440px] w-full overflow-hidden sm:h-[74vh] lg:h-[82vh] lg:max-h-[860px]">
      {items.map((m, i) => (
        <div
          key={m.id}
          className={clsx("absolute inset-0 transition-opacity duration-1000", i === index ? "opacity-100" : "opacity-0")}
          aria-hidden={i !== index}
        >
          <Artwork src={m.background || m.poster} alt="" className="absolute inset-0 scale-105" fallback={<span />} />
        </div>
      ))}
      <div className="hero-fade absolute inset-0" />
      {item && (
        <div key={item.id} className="animate-rise-in absolute inset-x-0 bottom-[max(18vh,150px)] px-[var(--page-x)] sm:bottom-[22vh]">
          <div className="max-w-xl">
            {item.logo ? (
              <img src={item.logo} alt={item.name} className="mb-5 max-h-24 max-w-[70%] object-contain object-left drop-shadow-2xl sm:max-h-32" />
            ) : (
              <h2 className="mb-4 text-4xl font-extrabold tracking-tight text-balance drop-shadow-xl sm:text-6xl">{item.name}</h2>
            )}
            <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-white/80">
              {item.imdbRating && <span className="font-semibold text-warn">★ {item.imdbRating}</span>}
              {item.releaseInfo && <span>{item.releaseInfo}</span>}
              {item.genres?.slice(0, 3).map((g) => (
                <span key={g} className="text-white/60">
                  {g}
                </span>
              ))}
            </div>
            {item.description && (
              <p className="line-clamp-3 hidden max-w-lg text-[15px] leading-relaxed text-white/75 sm:block">{item.description}</p>
            )}
            <div className="mt-6 flex gap-3">
              <Button variant="white" size="lg" icon={<Play size={18} className="fill-black" />} onClick={() => navigate(`${titleHref(item.type, item.id)}?play=1`)}>
                Play
              </Button>
              <Button variant="secondary" size="lg" icon={<Info size={18} />} onClick={() => navigate(titleHref(item.type, item.id))}>
                More info
              </Button>
            </div>
          </div>
        </div>
      )}
      {items.length > 1 && (
        <div className="absolute right-[var(--page-x)] bottom-[max(18vh,150px)] hidden gap-1.5 sm:bottom-[22vh] sm:flex">
          {items.map((m, i) => (
            <button
              key={m.id}
              aria-label={`Show ${m.name}`}
              tabIndex={-1}
              onClick={() => setIndex(i)}
              className={clsx("h-1.5 rounded-full transition-all", i === index ? "w-6 bg-white" : "w-1.5 bg-white/35 hover:bg-white/60")}
            />
          ))}
        </div>
      )}
    </section>
  );
}

function ContinueWatchingRow() {
  const { items, loading } = useContinueWatching();
  if (!loading && items.length === 0) return null;
  return (
    <Row title="Continue watching" loading={loading} wide>
      {items.map((item) => {
        const meta = item.meta;
        const name = meta?.name || item.contentId;
        const epTitle = item.video?.name || item.video?.title;
        const subtitle =
          item.kind === "next"
            ? `Up next · ${episodeLabel(item.season, item.episode)}${epTitle ? ` · ${epTitle}` : ""}`
            : [episodeLabel(item.season, item.episode), formatRemaining(item.remainingMs)].filter(Boolean).join(" · ");
        const params = new URLSearchParams({ video: item.videoId, autoplay: "1" });
        return (
          <WideCard
            key={item.key}
            to={`${titleHref(item.contentType, item.contentId)}?${params}`}
            image={item.video?.thumbnail || meta?.background || meta?.poster}
            title={name}
            subtitle={subtitle}
            progress={item.kind === "resume" ? item.progress : undefined}
            badge={
              item.kind === "next" ? (
                <span className="rounded-full bg-accent px-2 py-0.5 text-[11px] font-semibold">New episode</span>
              ) : undefined
            }
            actions={
              <IconButton
                label="Remove from Continue watching"
                variant="glass"
                size="sm"
                onClick={() => removeProgress(item.entries.map((e) => e.key)).catch((e) => toastError(e))}
              >
                <X size={16} />
              </IconButton>
            }
          />
        );
      })}
    </Row>
  );
}

function CatalogRow({ row }: { row: HomeRow }) {
  const [ref, inView] = useInView<HTMLDivElement>();
  const { data, isLoading, isError } = useCatalog(row.addon.baseUrl, row.catalog.type, row.catalog.id, {}, inView);
  const watched = useSync((s) => s.watched);
  const items = data?.pages[0] || [];
  if (isError || (data && items.length === 0)) return <div ref={ref} />;
  const seeAll = `/discover?${new URLSearchParams({ addon: row.addon.baseUrl, type: row.catalog.type, catalog: row.catalog.id })}`;
  return (
    <div ref={ref}>
      <Row
        title={row.title}
        loading={!inView || isLoading}
        action={
          <Link to={seeAll} className="flex shrink-0 items-center gap-0.5 text-[13px] font-medium text-muted hover:text-fg">
            See all <ChevronRight size={16} />
          </Link>
        }
      >
        {items.slice(0, 30).map((item) => (
          <PosterCard key={`${item.type}:${item.id}`} item={item} watched={Boolean(watched[watchedKey(item.id)])} className="snap-start" />
        ))}
      </Row>
    </div>
  );
}

function CollectionRow({ row }: { row: HomeCollectionRow }) {
  const collection = useSync((s) => s.collections.find((c) => c.id === row.collectionId));
  useInstalledAddons();
  if (!collection || !collection.folders.length) return null;
  return (
    <Row title={collection.title}>
      {collection.folders.map((folder) => (
        <Link
          key={folder.id}
          to={`/collection/${encodeURIComponent(collection.id)}?folder=${encodeURIComponent(folder.id)}`}
          className="focus-card group block w-[var(--wide-w)] shrink-0 snap-start"
        >
          <div className="relative aspect-[16/9] overflow-hidden rounded-[var(--radius-card)] bg-elevated ring-1 ring-white/6 transition-transform duration-300 group-hover:-translate-y-1">
            {folder.coverImageUrl ? (
              <Artwork src={folder.coverImageUrl} alt={folder.title} className="absolute inset-0" />
            ) : (
              <div className="absolute inset-0 grid place-items-center bg-gradient-to-br from-accent/40 to-sky-500/20 text-5xl">
                {folder.coverEmoji || "🎬"}
              </div>
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-black/80 to-transparent" />
            <div className="absolute bottom-3 left-3 text-base font-semibold">{folder.title}</div>
          </div>
        </Link>
      ))}
    </Row>
  );
}
