import { useQuery } from "@tanstack/react-query";

export type SkipSegment = { type: "intro" | "recap" | "outro"; start: number; end: number };

type IntroDbSegment = { start_sec?: number; end_sec?: number; start_ms?: number; end_ms?: number } | null;

function toSegment(type: SkipSegment["type"], raw: IntroDbSegment): SkipSegment | null {
  if (!raw) return null;
  const start = raw.start_sec ?? (raw.start_ms != null ? raw.start_ms / 1000 : NaN);
  const end = raw.end_sec ?? (raw.end_ms != null ? raw.end_ms / 1000 : NaN);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start || start < 0) return null;
  return { type, start, end };
}

/** Intro / recap / credits timestamps from IntroDB (same source as the official apps). */
export function useSkipSegments(imdbId: string | undefined, season?: number | null, episode?: number | null, enabled = true) {
  return useQuery({
    queryKey: ["introdb", imdbId, season, episode],
    enabled: enabled && Boolean(imdbId && /^tt\d+$/.test(imdbId) && season != null && episode != null),
    staleTime: 24 * 60 * 60 * 1000,
    retry: 0,
    queryFn: async ({ signal }) => {
      const url = new URL("https://api.introdb.app/segments");
      url.searchParams.set("imdb_id", imdbId!);
      url.searchParams.set("season", String(season));
      url.searchParams.set("episode", String(episode));
      const response = await fetch(url, { signal });
      if (!response.ok) return [] as SkipSegment[];
      const data = (await response.json()) as { intro?: IntroDbSegment; recap?: IntroDbSegment; outro?: IntroDbSegment };
      return [toSegment("recap", data.recap ?? null), toSegment("intro", data.intro ?? null), toSegment("outro", data.outro ?? null)]
        .filter((s): s is SkipSegment => Boolean(s))
        .sort((a, b) => a.start - b.start);
    }
  });
}
