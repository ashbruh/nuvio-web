import { describe, expect, it } from "vitest";
import { correction, expectedPositionMs, formatPartyCode, isNewer, isValidPartyCode, normalizePartyCode, partyMediaKey } from "@/features/party/protocol";
import { addonBaseUrl, normalizeManifestUrl, parseVideoId } from "@/lib/stremio/client";

const playback = (over: Record<string, unknown> = {}) =>
  ({ position_ms: 10_000, paused: false, rate: 1, at: 1_000, seq: 1, member_id: "a", ...over }) as never;

describe("party codes", () => {
  it("normalizes and validates", () => {
    expect(normalizePartyCode(" abc-d2f ")).toBe("ABCD2F");
    expect(isValidPartyCode("abc d2f")).toBe(true);
    expect(isValidPartyCode("ABC01")).toBe(false);
    expect(formatPartyCode("abcd2f")).toBe("ABC D2F");
    expect(partyMediaKey("Series", "tt1", 1, 2)).toBe("series|tt1|1|2");
  });
});

describe("sync maths", () => {
  it("projects the host position forward while playing", () => {
    expect(expectedPositionMs(playback(), 3_000)).toBe(12_000);
    expect(expectedPositionMs(playback({ paused: true }), 3_000)).toBe(10_000);
    expect(expectedPositionMs(playback(), 3_000, 11_000)).toBe(11_000);
  });

  it("seeks on large drift and nudges small drift", () => {
    expect(correction(20_000, 10_000, playback(), false)).toEqual({ type: "seek", positionMs: 10_000 });
    expect(correction(10_400, 10_000, playback(), false)).toEqual({ type: "nudge", rate: 0.95 });
    expect(correction(9_600, 10_000, playback(), false)).toEqual({ type: "nudge", rate: 1.05 });
    expect(correction(10_100, 10_000, playback(), false)).toEqual({ type: "in-sync" });
    expect(correction(10_100, 10_000, playback(), true)).toMatchObject({ type: "nudge" });
  });

  it("orders playback updates by sequence, then member id", () => {
    expect(isNewer(playback({ seq: 2 }), playback({ seq: 1 }))).toBe(true);
    expect(isNewer(playback({ seq: 1, member_id: "b" }), playback({ seq: 1, member_id: "a" }))).toBe(true);
    expect(isNewer(playback({ seq: 1 }), null)).toBe(true);
  });
});

describe("stremio helpers", () => {
  it("normalizes manifest URLs", () => {
    expect(normalizeManifestUrl("stremio://addon.example/abc/manifest.json")).toBe("https://addon.example/abc/manifest.json");
    expect(normalizeManifestUrl("addon.example/")).toBe("https://addon.example/manifest.json");
    expect(addonBaseUrl("https://addon.example/x/manifest.json")).toBe("https://addon.example/x");
  });
  it("parses video ids", () => {
    expect(parseVideoId("tt0944947:1:3")).toEqual({ id: "tt0944947", season: 1, episode: 3 });
    expect(parseVideoId("kitsu:123:4:5")).toEqual({ id: "kitsu:123", season: 4, episode: 5 });
    expect(parseVideoId("tt0111161")).toEqual({ id: "tt0111161" });
  });
});
