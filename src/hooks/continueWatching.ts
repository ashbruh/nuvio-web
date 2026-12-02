import { useQueries } from "@tanstack/react-query";
import { useMemo } from "react";
import type { Video } from "@/lib/stremio/types";
import { COMPLETED_THRESHOLD, useSync, type ProgressEntry } from "@/stores/sync";
import { metaQuery, useInstalledAddons, type ResolvedMeta } from "./addons";

export type ContinueItem = {
  key: string;
  contentId: string;
  contentType: string;
  kind: "resume" | "next";
  videoId: string;
  season?: number | null;
  episode?: number | null;
  progress: number;
  remainingMs: number;
  updatedAt: number;
  entries: ProgressEntry[];
  meta?: ResolvedMeta;
  video?: Video;
};

const MAX_ITEMS = 24;

export function sortedEpisodes(meta?: ResolvedMeta) {
  return (meta?.videos || [])
    .filter((v) => v.season != null && (v.episode ?? v.number) != null)
    .map((v) => ({ ...v, episode: v.episode ?? v.number }))
    .sort((a, b) => (a.season! - b.season!) * 10000 + (a.episode! - b.episode!));
}

/** The episode after (season, episode), skipping specials and unreleased episodes. */
export function nextEpisode(meta: ResolvedMeta | undefined, season?: number | null, episode?: number | null) {
  if (season == null || episode == null) return undefined;
  const list = sortedEpisodes(meta).filter((v) => v.season! > 0);
  const index = list.findIndex((v) => v.season === season && v.episode === episode);
  const next = index >= 0 ? list[index + 1] : list.find((v) => v.season! > season || (v.season === season && v.episode! > episode));
  if (!next) return undefined;
  if (next.released && new Date(next.released).getTime() > Date.now()) return undefined;
  return next;
}

export function useContinueWatching() {
  const progress = useSync((s) => s.progress);
  const addons = useInstalledAddons();

  const base = useMemo(() => {
    const byContent = new Map<string, ProgressEntry[]>();
    Object.values(progress)
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .forEach((entry) => {
        const list = byContent.get(entry.contentId) || [];
        list.push(entry);
        byContent.set(entry.contentId, list);
      });
    const items: ContinueItem[] = [];
    for (const [contentId, entries] of byContent) {
      const latest = entries[0];
      const fraction = latest.durationMs > 0 ? latest.positionMs / latest.durationMs : 0;
      const isSeries = latest.season != null && latest.episode != null;
      if (fraction >= COMPLETED_THRESHOLD && !isSeries) continue;
      items.push({
        key: latest.key,
        contentId,
        contentType: latest.contentType,
        kind: fraction >= COMPLETED_THRESHOLD ? "next" : "resume",
        videoId: latest.videoId,
        season: latest.season,
        episode: latest.episode,
        progress: fraction,
        remainingMs: Math.max(0, latest.durationMs - latest.positionMs),
        updatedAt: latest.updatedAt,
        entries
      });
      if (items.length >= MAX_ITEMS) break;
    }
    return items;
  }, [progress]);

  const metas = useQueries({ queries: base.map((item) => metaQuery(addons, item.contentType, item.contentId)) });

  return useMemo(() => {
    const out: ContinueItem[] = [];
    base.forEach((item, index) => {
      const meta = metas[index]?.data;
      if (item.kind === "next") {
        if (!meta) return; // can't know the next episode yet
        const next = nextEpisode(meta, item.season, item.episode);
        if (!next) return; // finished the series
        out.push({
          ...item,
          kind: "next",
          videoId: next.id,
          season: next.season,
          episode: next.episode,
          progress: 0,
          meta,
          video: next
        });
        return;
      }
      const video = meta?.videos?.find(
        (v) => v.id === item.videoId || (v.season === item.season && (v.episode ?? v.number) === item.episode)
      );
      out.push({ ...item, meta, video });
    });
    return { items: out, loading: metas.some((m) => m.isLoading) && out.length === 0 && base.length > 0 };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [base, ...metas.map((m) => m.dataUpdatedAt)]);
}

export function formatRemaining(ms: number) {
  const minutes = Math.round(ms / 60000);
  if (minutes < 1) return "Almost done";
  if (minutes < 60) return `${minutes}m left`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h}h ${m}m left` : `${h}h left`;
}

export const episodeLabel = (season?: number | null, episode?: number | null) =>
  season != null && episode != null ? `S${season} · E${episode}` : "";
