import { afterEach, describe, expect, it, vi } from "vitest";
import { mapAniSkip, mergeSegments, pickArmEntry } from "@/features/player/useSkipSegments";
import { mapMdbRatings } from "@/hooks/ratings";
import { fallbackFetch } from "@/lib/backend";

describe("anime skip", () => {
  const arm = [
    { myanimelist: 16498, media: "TV", "thetvdb-season": 1 },
    { myanimelist: 18397, media: "OVA", "thetvdb-season": 0 },
    { myanimelist: 25777, media: "TV", "thetvdb-season": 2 }
  ];
  it("picks the MAL entry for the requested season", () => {
    expect(pickArmEntry(arm, 1)).toBe(16498);
    expect(pickArmEntry(arm, 2)).toBe(25777);
    expect(pickArmEntry(arm, 5)).toBeNull();
    expect(pickArmEntry([], 1)).toBeNull();
  });

  it("maps AniSkip results and lets IntroDB win per segment type", () => {
    const ani = mapAniSkip({
      found: true,
      results: [
        { skipType: "op", interval: { startTime: 47, endTime: 137 } },
        { skipType: "ed", interval: { startTime: 1342, endTime: 1430 } },
        { skipType: "bogus", interval: { startTime: 1, endTime: 2 } }
      ]
    });
    expect(ani).toEqual([
      { type: "intro", start: 47, end: 137 },
      { type: "outro", start: 1342, end: 1430 }
    ]);
    const merged = mergeSegments([{ type: "intro", start: 50, end: 140 }], ani);
    expect(merged).toEqual([
      { type: "intro", start: 50, end: 140 },
      { type: "outro", start: 1342, end: 1430 }
    ]);
    expect(mapAniSkip({ found: false })).toEqual([]);
  });
});

describe("ratings", () => {
  it("formats known sources and drops empty ones", () => {
    const ratings = mapMdbRatings([
      { source: "tomatoes", value: 91 },
      { source: "imdb", value: 8.7 },
      { source: "metacritic", value: null },
      { source: "letterboxd", value: 4.15 },
      { source: "unknown", value: 5 }
    ]);
    expect(ratings.map((r) => `${r.label} ${r.display}`)).toEqual(["IMDb 8.7", "Rotten Tomatoes 91%", "Letterboxd 4.2"]);
  });
});

describe("fallbackFetch", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("retries against the mirror when the primary is unreachable or failing", async () => {
    const calls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        calls.push(url);
        if (url.startsWith("https://down.example")) throw new TypeError("network");
        if (url.startsWith("https://busy.example")) return new Response("", { status: 503 });
        return new Response("ok", { status: 200 });
      })
    );
    expect((await fallbackFetch("https://down.example", "https://mirror.example")("https://down.example/rest/v1/x?a=1")).status).toBe(200);
    expect(calls.at(-1)).toBe("https://mirror.example/rest/v1/x?a=1");
    expect((await fallbackFetch("https://busy.example", "https://mirror.example")("https://busy.example/auth/v1/token")).status).toBe(200);
    // Other hosts and healthy answers are left alone.
    calls.length = 0;
    await fallbackFetch("https://ok.example", "https://mirror.example")("https://ok.example/a");
    expect(calls).toEqual(["https://ok.example/a"]);
  });
});
