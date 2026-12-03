import { useQuery } from "@tanstack/react-query";
import { env } from "@/env";

export type Rating = { source: string; label: string; display: string; url?: string };

type MdbRating = { source?: string; value?: number | null; score?: number | null; votes?: number | null; url?: string | null };

// The sources worth showing, in order, with how each one is usually written.
const SOURCES: { source: string; label: string; format: (value: number) => string }[] = [
  { source: "imdb", label: "IMDb", format: (v) => v.toFixed(1) },
  { source: "tomatoes", label: "Rotten Tomatoes", format: (v) => `${Math.round(v)}%` },
  { source: "popcorn", label: "Audience", format: (v) => `${Math.round(v)}%` },
  { source: "metacritic", label: "Metacritic", format: (v) => String(Math.round(v)) },
  { source: "letterboxd", label: "Letterboxd", format: (v) => v.toFixed(1) },
  { source: "myanimelist", label: "MyAnimeList", format: (v) => v.toFixed(2) },
  { source: "trakt", label: "Trakt", format: (v) => `${Math.round(v)}%` }
];

export function mapMdbRatings(ratings: MdbRating[] | undefined): Rating[] {
  if (!Array.isArray(ratings)) return [];
  return SOURCES.flatMap(({ source, label, format }) => {
    const r = ratings.find((x) => x.source === source);
    const value = r?.value;
    if (value == null || !Number.isFinite(value) || value <= 0) return [];
    return [{ source, label, display: format(value), url: r?.url || undefined }];
  });
}

/** Ratings from MDBList, through the container's relay (which holds the API key). */
export function useRatings(imdbId: string | undefined, type: string) {
  return useQuery({
    queryKey: ["ratings", imdbId, type],
    enabled: env.ratingsEnabled && Boolean(imdbId && /^tt\d{5,10}$/.test(imdbId)),
    staleTime: 24 * 60 * 60 * 1000,
    retry: 0,
    queryFn: async ({ signal }) => {
      const kind = type === "movie" ? "movie" : "show";
      const response = await fetch(`/relay/mdblist/imdb/${kind}/${imdbId}`, { signal });
      if (!response.ok) return [] as Rating[];
      const body = (await response.json()) as { ratings?: MdbRating[] };
      return mapMdbRatings(body.ratings);
    }
  });
}
