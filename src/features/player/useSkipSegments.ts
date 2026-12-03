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

async function getJson<T>(url: string, signal?: AbortSignal): Promise<T | null> {
  try {
    const response = await fetch(url, { signal });
    return response.ok ? ((await response.json()) as T) : null;
  } catch {
    return null;
  }
}

// ---------- IntroDB (all shows) ----------

async function introDb(imdbId: string, season: number, episode: number, signal?: AbortSignal) {
  const url = new URL("https://api.introdb.app/segments");
  url.searchParams.set("imdb_id", imdbId);
  url.searchParams.set("season", String(season));
  url.searchParams.set("episode", String(episode));
  const data = await getJson<{ intro?: IntroDbSegment; recap?: IntroDbSegment; outro?: IntroDbSegment }>(url.href, signal);
  if (!data) return [];
  return [toSegment("recap", data.recap ?? null), toSegment("intro", data.intro ?? null), toSegment("outro", data.outro ?? null)].filter(
    (s): s is SkipSegment => Boolean(s)
  );
}

// ---------- AniSkip (anime) ----------

export type ArmEntry = { myanimelist?: number; media?: string; "thetvdb-season"?: number; "themoviedb-season"?: number };

/** The MyAnimeList entry for one TV season of an IMDb series (anime seasons are separate MAL entries). */
export function pickArmEntry(entries: ArmEntry[], season: number): number | null {
  const tv = entries.filter((e) => e.myanimelist && (e.media === "TV" || e.media === "ONA" || !e.media));
  const bySeason = tv.find((e) => e["thetvdb-season"] === season) || tv.find((e) => e["themoviedb-season"] === season);
  if (bySeason) return bySeason.myanimelist!;
  return season === 1 && tv.length ? tv[0].myanimelist! : null;
}

type AniSkipPayload = { found?: boolean; results?: { skipType?: string; interval?: { startTime?: number; endTime?: number } }[] };

export function mapAniSkip(payload: AniSkipPayload | null): SkipSegment[] {
  if (!payload?.found || !Array.isArray(payload.results)) return [];
  const typeOf: Record<string, SkipSegment["type"]> = { op: "intro", "mixed-op": "intro", ed: "outro", "mixed-ed": "outro", recap: "recap" };
  return payload.results
    .map((r) => {
      const type = typeOf[String(r.skipType)];
      const start = Number(r.interval?.startTime);
      const end = Number(r.interval?.endTime);
      return type && Number.isFinite(start) && Number.isFinite(end) && end > start ? { type, start, end } : null;
    })
    .filter((s): s is SkipSegment => Boolean(s));
}

async function malIdFor(contentId: string, season: number | null, signal?: AbortSignal): Promise<number | null> {
  const [prefix, raw] = contentId.split(":");
  if (prefix === "mal" && /^\d+$/.test(raw || "")) return Number(raw);
  if (prefix === "kitsu" && /^\d+$/.test(raw || "")) {
    const data = await getJson<{ data?: { attributes?: { externalSite?: string; externalId?: string } }[] }>(
      `https://kitsu.io/api/edge/anime/${raw}/mappings?filter[externalSite]=myanimelist/anime`,
      signal
    );
    const id = data?.data?.find((m) => m.attributes?.externalSite === "myanimelist/anime")?.attributes?.externalId;
    return id && /^\d+$/.test(id) ? Number(id) : null;
  }
  if (/^tt\d+$/.test(contentId) && season) {
    const entries = await getJson<ArmEntry[]>(`https://arm.haglund.dev/api/v2/imdb?id=${contentId}`, signal);
    return Array.isArray(entries) ? pickArmEntry(entries, season) : null;
  }
  return null;
}

async function aniSkip(malId: number, episode: number, signal?: AbortSignal) {
  const url = new URL(`https://api.aniskip.com/v2/skip-times/${malId}/${episode}`);
  ["op", "ed", "recap", "mixed-op", "mixed-ed"].forEach((t) => url.searchParams.append("types[]", t));
  url.searchParams.set("episodeLength", "0");
  return mapAniSkip(await getJson<AniSkipPayload>(url.href, signal));
}

/** IntroDB first; AniSkip fills in any segment type IntroDB doesn't have. */
export function mergeSegments(primary: SkipSegment[], extra: SkipSegment[]) {
  const have = new Set(primary.map((s) => s.type));
  const seen = new Set<string>();
  return [...primary, ...extra.filter((s) => !have.has(s.type))]
    .filter((s) => (seen.has(s.type) ? false : (seen.add(s.type), true)))
    .sort((a, b) => a.start - b.start);
}

/**
 * Intro / recap / credits timestamps: IntroDB for any show (same source as the
 * official apps), plus AniSkip for anime, found through Kitsu or ARM mappings.
 */
export function useSkipSegments(contentId: string | undefined, season?: number | null, episode?: number | null, enabled = true) {
  return useQuery({
    queryKey: ["skip-segments", contentId, season, episode],
    enabled: enabled && Boolean(contentId && episode != null),
    staleTime: 24 * 60 * 60 * 1000,
    retry: 0,
    queryFn: async ({ signal }) => {
      const id = contentId!;
      const isImdb = /^tt\d+$/.test(id);
      const [fromIntroDb, malId] = await Promise.all([
        isImdb && season != null ? introDb(id, season, episode!, signal) : Promise.resolve([]),
        malIdFor(id, season ?? null, signal)
      ]);
      const fromAniSkip = malId ? await aniSkip(malId, episode!, signal) : [];
      return mergeSegments(fromIntroDb, fromAniSkip);
    }
  });
}
