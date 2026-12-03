import clsx from "clsx";
import { ArrowLeft, Bookmark, BookmarkCheck, Check, CircleCheck, Clapperboard, Play, RotateCcw, Star } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router";
import { Artwork } from "@/components/media";
import { Button, EmptyState, IconButton, Sheet, Skeleton } from "@/components/ui";
import { toastError } from "@/components/toast";
import { useMeta, type ResolvedMeta } from "@/hooks/addons";
import { nextEpisode, sortedEpisodes } from "@/hooks/continueWatching";
import { useRatings } from "@/hooks/ratings";
import { planStream } from "@/lib/debrid/plan";
import { lastStream, storePlayback } from "@/lib/playback";
import { activeDebrid } from "@/stores/debrid";
import type { Video } from "@/lib/stremio/types";
import { StreamsSheet, type StreamTarget } from "@/features/streams/StreamsSheet";
import { useSettings } from "@/stores/settings";
import { COMPLETED_THRESHOLD, libraryKey, markWatched, progressKey, setInLibrary, useSync, watchedKey } from "@/stores/sync";

type PrimaryAction = { videoId: string; label: string; season?: number; episode?: number; resume: boolean; fraction: number };

export default function DetailsPage() {
  const params = useParams();
  const type = params.type!;
  const id = params.id!;
  const [search, setSearch] = useSearchParams();
  const navigate = useNavigate();
  const { data: meta, isLoading, isError, error } = useMeta(type, id);
  const progress = useSync((s) => s.progress);
  const watched = useSync((s) => s.watched);
  const inLibrary = useSync((s) => s.library.some((i) => libraryKey(i.contentType, i.contentId) === libraryKey(type, id)));
  const player = useSettings((s) => s.player);
  const [season, setSeason] = useState<number | null>(null);
  const [trailerOpen, setTrailerOpen] = useState(false);

  const episodes = useMemo(() => sortedEpisodes(meta), [meta]);
  const isSeries = episodes.length > 0;
  const seasons = useMemo(() => {
    const set = Array.from(new Set(episodes.map((e) => e.season!)));
    return [...set.filter((s) => s > 0).sort((a, b) => a - b), ...set.filter((s) => s === 0)];
  }, [episodes]);

  const primary: PrimaryAction | null = useMemo(() => {
    if (!meta) return null;
    if (!isSeries) {
      const p = progress[progressKey(id)];
      const fraction = p && p.durationMs ? p.positionMs / p.durationMs : 0;
      const resume = fraction > 0.01 && fraction < COMPLETED_THRESHOLD;
      return { videoId: meta.behaviorHints?.defaultVideoId || id, label: resume ? "Resume" : "Play", resume, fraction };
    }
    const entries = Object.values(progress)
      .filter((p) => p.contentId === id && p.season != null)
      .sort((a, b) => b.updatedAt - a.updatedAt);
    const latest = entries[0];
    if (latest) {
      const fraction = latest.durationMs ? latest.positionMs / latest.durationMs : 0;
      if (fraction < COMPLETED_THRESHOLD) {
        const video = episodes.find((e) => e.season === latest.season && e.episode === latest.episode);
        return {
          videoId: video?.id || latest.videoId,
          label: `Resume S${latest.season} E${latest.episode}`,
          season: latest.season!,
          episode: latest.episode!,
          resume: true,
          fraction
        };
      }
      const next = nextEpisode(meta, latest.season, latest.episode);
      if (next)
        return {
          videoId: next.id,
          label: `Play S${next.season} E${next.episode}`,
          season: next.season,
          episode: next.episode,
          resume: false,
          fraction: 0
        };
    }
    const firstUnwatched =
      episodes.find((e) => e.season! > 0 && !watched[watchedKey(id, e.season, e.episode)] && (!e.released || new Date(e.released) <= new Date())) ||
      episodes.find((e) => e.season! > 0) ||
      episodes[0];
    return firstUnwatched
      ? {
          videoId: firstUnwatched.id,
          label: `Play S${firstUnwatched.season} E${firstUnwatched.episode}`,
          season: firstUnwatched.season,
          episode: firstUnwatched.episode,
          resume: false,
          fraction: 0
        }
      : null;
  }, [meta, isSeries, progress, id, episodes, watched]);

  useEffect(() => {
    if (season == null && seasons.length) setSeason(primary?.season ?? seasons[0]);
  }, [seasons, primary, season]);

  const targetFor = useCallback(
    (video: { id: string; season?: number; episode?: number; title?: string; name?: string; thumbnail?: string } | null): StreamTarget | null => {
      if (!meta || !video) return null;
      return {
        type,
        id,
        videoId: video.id,
        season: video.season ?? null,
        episode: video.episode ?? null,
        title: meta.name,
        episodeTitle: video.name || video.title,
        poster: meta.poster,
        background: video.thumbnail || meta.background,
        logo: meta.logo
      };
    },
    [meta, type, id]
  );

  const videoParam = search.get("video");
  const streamTarget = useMemo(() => {
    if (!videoParam || !meta) return null;
    const video = episodes.find((e) => e.id === videoParam);
    return targetFor(video || { id: videoParam });
  }, [videoParam, meta, episodes, targetFor]);

  // ?play=1 opens the streams for the primary action; ?autoplay=1 resumes the last source.
  useEffect(() => {
    if (!meta) return;
    if (search.get("play") === "1" && primary) {
      setSearch({ video: primary.videoId }, { replace: true });
      return;
    }
    if (search.get("autoplay") === "1" && streamTarget) {
      const key = progressKey(id, streamTarget.season, streamTarget.episode);
      const last = lastStream(key);
      // Debrid sources need a fresh link: let the streams sheet's Resume button fetch it.
      if (last?.stream.url && player === "builtin" && !planStream(last.stream, activeDebrid()).debrid) {
        const request = { ...streamTarget, stream: last.stream };
        storePlayback(request);
        navigate("/watch", { state: request, replace: true });
      } else {
        setSearch({ video: streamTarget.videoId }, { replace: true });
      }
    }
  }, [meta, search, primary, streamTarget, id, player, navigate, setSearch]);

  const openStreams = (videoId: string) => setSearch({ video: videoId });
  const closeStreams = () => setSearch({}, { replace: true });

  const toggleLibrary = () => {
    if (!meta) return;
    setInLibrary(
      {
        contentId: id,
        contentType: type,
        name: meta.name,
        poster: meta.poster,
        posterShape: (meta.posterShape || "poster").toUpperCase(),
        background: meta.background,
        description: meta.description,
        releaseInfo: meta.releaseInfo,
        imdbRating: meta.imdbRating ? Number(meta.imdbRating) : null,
        genres: meta.genres,
        addonBaseUrl: meta.addonBaseUrl,
        addedAt: Date.now()
      },
      !inLibrary
    ).catch((e) => toastError(e));
  };

  const movieWatched = !isSeries && Boolean(watched[watchedKey(id)]);
  const trailer = meta?.trailerStreams?.find((t) => t.ytId)?.ytId || meta?.trailers?.find((t) => t.source)?.source;

  if (isError) {
    return (
      <EmptyState
        icon={<Clapperboard size={28} />}
        title="Couldn't load this title"
        body={(error as Error)?.message}
        action={<Button onClick={() => navigate(-1)}>Go back</Button>}
      />
    );
  }

  return (
    <div className="animate-fade-in">
      {/* Backdrop */}
      <div className="relative h-[46vh] min-h-[300px] w-full overflow-hidden sm:h-[62vh] lg:h-[76vh] lg:max-h-[820px]">
        {meta ? (
          <Artwork src={meta.background || meta.poster} alt="" className="absolute inset-0" fallback={<span />} />
        ) : (
          <div className="skeleton absolute inset-0 !rounded-none" />
        )}
        <div className="hero-fade absolute inset-0" />
        <div className="safe-top absolute top-0 left-0 p-3 lg:hidden">
          <IconButton label="Back" variant="glass" onClick={() => navigate(-1)}>
            <ArrowLeft size={20} />
          </IconButton>
        </div>
      </div>

      <div className="relative z-10 -mt-[22vh] px-[var(--page-x)] sm:-mt-[30vh] lg:-mt-[40vh]">
        {isLoading || !meta ? (
          <div className="max-w-2xl space-y-4">
            <Skeleton className="h-16 w-2/3" />
            <Skeleton className="h-4 w-1/2 rounded-full" />
            <Skeleton className="h-20 w-full" />
            <Skeleton className="h-12 w-48 rounded-full" />
          </div>
        ) : (
          <div className="animate-rise-in max-w-2xl">
            {meta.logo ? (
              <img src={meta.logo} alt={meta.name} className="mb-5 max-h-24 max-w-[78%] object-contain object-left drop-shadow-2xl sm:max-h-36" />
            ) : (
              <h1 className="mb-4 text-4xl font-extrabold tracking-tight text-balance sm:text-6xl">{meta.name}</h1>
            )}
            <MetaLine meta={meta} imdbId={/^tt\d+$/.test(id) ? id : (meta as { imdb_id?: string }).imdb_id} type={type} />
            {meta.description && <p className="mt-4 max-w-xl text-[15px] leading-relaxed text-white/80">{meta.description}</p>}

            <div className="mt-6 flex flex-wrap items-center gap-3">
              {primary && (
                <Button
                  variant="white"
                  size="lg"
                  icon={<Play size={18} className="fill-black" />}
                  onClick={() => openStreams(primary.videoId)}
                  className="relative overflow-hidden"
                >
                  {primary.label}
                  {primary.resume && (
                    <span className="absolute inset-x-0 bottom-0 h-1 bg-black/15">
                      <span className="block h-full bg-accent" style={{ width: `${primary.fraction * 100}%` }} />
                    </span>
                  )}
                </Button>
              )}
              <Button
                variant="secondary"
                size="lg"
                icon={inLibrary ? <BookmarkCheck size={18} className="text-accent-strong" /> : <Bookmark size={18} />}
                onClick={toggleLibrary}
              >
                {inLibrary ? "In library" : "Add to library"}
              </Button>
              {!isSeries && (
                <IconButton
                  label={movieWatched ? "Mark as unwatched" : "Mark as watched"}
                  variant="solid"
                  size="lg"
                  onClick={() => markWatched([{ contentId: id, contentType: type, title: meta.name }], !movieWatched).catch((e) => toastError(e))}
                >
                  {movieWatched ? <CircleCheck size={20} className="text-ok" /> : <Check size={20} />}
                </IconButton>
              )}
              {trailer && (
                <IconButton label="Watch trailer" variant="solid" size="lg" onClick={() => setTrailerOpen(true)}>
                  <Clapperboard size={20} />
                </IconButton>
              )}
            </div>
            <Credits meta={meta} />
          </div>
        )}

        {isSeries && meta && season != null && (
          <Episodes meta={meta} episodes={episodes} seasons={seasons} season={season} onSeason={setSeason} onPlay={(video) => openStreams(video.id)} />
        )}
      </div>

      <StreamsSheet target={streamTarget} onClose={closeStreams} />
      {trailer && (
        <Sheet open={trailerOpen} onClose={() => setTrailerOpen(false)} title="Trailer" wide>
          <div className="aspect-video overflow-hidden rounded-2xl bg-black">
            {trailerOpen && (
              <iframe
                className="size-full"
                src={`https://www.youtube-nocookie.com/embed/${encodeURIComponent(trailer)}?autoplay=1&rel=0`}
                title="Trailer"
                allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
                allowFullScreen
              />
            )}
          </div>
        </Sheet>
      )}
    </div>
  );
}

function MetaLine({ meta, imdbId, type }: { meta: ResolvedMeta; imdbId?: string; type: string }) {
  const parts = [meta.releaseInfo || meta.year, meta.runtime, meta.genres?.slice(0, 3).join(" · ")].filter(Boolean);
  const { data: ratings = [] } = useRatings(imdbId, type);
  return (
    <>
      {ratings.length > 0 && (
        <div className="mb-3 flex flex-wrap gap-2">
          {ratings.map((r) => (
            <span
              key={r.source}
              className="inline-flex items-center gap-1.5 rounded-full bg-black/35 px-2.5 py-1 text-xs backdrop-blur ring-1 ring-white/10"
              title={r.label}
            >
              {r.source === "imdb" && <Star size={12} className="fill-warn text-warn" />}
              <span className="font-bold text-fg">{r.display}</span>
              <span className="text-white/60">{r.label}</span>
            </span>
          ))}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-white/75">
        {ratings.length === 0 && meta.imdbRating && Number(meta.imdbRating) > 0 && (
          <span className="inline-flex items-center gap-1 font-semibold text-warn">
            <Star size={14} className="fill-warn" />
            {meta.imdbRating}
          </span>
        )}
        {parts.map((p, i) => (
          <span key={i}>{String(p)}</span>
        ))}
      </div>
    </>
  );
}

function Credits({ meta }: { meta: ResolvedMeta }) {
  const list = (value?: string[] | string) => (Array.isArray(value) ? value : value ? [value] : []);
  const cast = list(meta.cast).slice(0, 8);
  const director = list(meta.director);
  if (!cast.length && !director.length) return null;
  return (
    <dl className="mt-6 grid max-w-xl gap-1.5 text-[13px]">
      {director.length > 0 && (
        <div className="flex gap-2">
          <dt className="shrink-0 text-faint">Director</dt>
          <dd className="text-muted">{director.join(", ")}</dd>
        </div>
      )}
      {cast.length > 0 && (
        <div className="flex gap-2">
          <dt className="shrink-0 text-faint">Starring</dt>
          <dd className="line-clamp-2 text-muted">{cast.join(", ")}</dd>
        </div>
      )}
    </dl>
  );
}

function Episodes({
  meta,
  episodes,
  seasons,
  season,
  onSeason,
  onPlay
}: {
  meta: ResolvedMeta;
  episodes: (Video & { episode?: number })[];
  seasons: number[];
  season: number;
  onSeason: (season: number) => void;
  onPlay: (video: Video) => void;
}) {
  const progress = useSync((s) => s.progress);
  const watched = useSync((s) => s.watched);
  const list = episodes.filter((e) => e.season === season);
  const allWatched = list.length > 0 && list.every((e) => watched[watchedKey(meta.id, e.season, e.episode)]);

  const setWatched = (videos: Video[], value: boolean) =>
    markWatched(
      videos.map((v) => ({ contentId: meta.id, contentType: meta.type, title: meta.name, season: v.season, episode: v.episode })),
      value
    ).catch((e) => toastError(e));

  return (
    <section className="mt-12 max-w-5xl pb-10">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="no-scrollbar -mx-[var(--page-x)] flex gap-2 overflow-x-auto px-[var(--page-x)]">
          {seasons.map((s) => (
            <button
              key={s}
              onClick={() => onSeason(s)}
              className={clsx(
                "h-10 shrink-0 rounded-full px-4 text-sm font-semibold transition-colors",
                s === season ? "bg-white text-black" : "bg-white/8 text-muted hover:bg-white/14 hover:text-fg"
              )}
            >
              {s === 0 ? "Specials" : `Season ${s}`}
            </button>
          ))}
        </div>
        <Button variant="ghost" size="sm" icon={allWatched ? <RotateCcw size={15} /> : <Check size={15} />} onClick={() => void setWatched(list, !allWatched)}>
          {allWatched ? "Mark season unwatched" : "Mark season watched"}
        </Button>
      </div>
      <ol className="grid gap-2 lg:grid-cols-2">
        {list.map((ep) => {
          const p = progress[progressKey(meta.id, ep.season, ep.episode)];
          const fraction = p?.durationMs ? p.positionMs / p.durationMs : 0;
          const isWatched = Boolean(watched[watchedKey(meta.id, ep.season, ep.episode)]) || fraction >= COMPLETED_THRESHOLD;
          const upcoming = ep.released ? new Date(ep.released).getTime() > Date.now() : false;
          return (
            <li key={ep.id} className="group relative">
              <button onClick={() => onPlay(ep)} className="flex w-full gap-3 rounded-2xl p-2 text-left transition-colors hover:bg-white/5 sm:gap-4">
                <div className="relative aspect-video w-32 shrink-0 overflow-hidden rounded-xl sm:w-44">
                  <Artwork src={ep.thumbnail || meta.background} alt="" className="absolute inset-0" fallback={<span />} />
                  <span className="absolute inset-0 grid place-items-center bg-black/30 opacity-0 transition-opacity group-hover:opacity-100">
                    <Play size={22} className="fill-white" />
                  </span>
                  {fraction > 0 && fraction < COMPLETED_THRESHOLD && (
                    <span className="absolute inset-x-1.5 bottom-1.5 h-1 overflow-hidden rounded-full bg-white/25">
                      <span className="block h-full bg-accent" style={{ width: `${fraction * 100}%` }} />
                    </span>
                  )}
                </div>
                <div className="min-w-0 flex-1 py-0.5 pr-9">
                  <div className="truncate text-sm font-semibold">
                    <span className="text-faint">{ep.episode}.</span> {ep.name || ep.title || `Episode ${ep.episode}`}
                  </div>
                  <div className="mt-0.5 text-xs text-faint">
                    {ep.released ? new Date(ep.released).toLocaleDateString(undefined, { dateStyle: "medium" }) : ""}
                    {upcoming && <span className="ml-2 rounded bg-white/8 px-1.5 py-0.5 text-[10px] font-semibold text-muted">UPCOMING</span>}
                  </div>
                  {(ep.overview || ep.description) && (
                    <p className="mt-1.5 line-clamp-2 text-[13px] leading-snug text-muted">{ep.overview || ep.description}</p>
                  )}
                </div>
              </button>
              <IconButton
                label={isWatched ? "Mark as unwatched" : "Mark as watched"}
                size="sm"
                className={clsx("absolute top-3 right-3", isWatched && "!text-ok")}
                onClick={() => void setWatched([ep], !isWatched)}
              >
                {isWatched ? <CircleCheck size={18} /> : <Check size={18} />}
              </IconButton>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
