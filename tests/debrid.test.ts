import { describe, expect, it } from "vitest";
import { selectFile } from "@/lib/debrid/files";
import { planStream, streamInfoHash } from "@/lib/debrid/plan";
import type { Capabilities } from "@/lib/playability";

const chrome: Capabilities = {
  hls: true, dash: false, mkv: true, hevc: false, av1: true, vp9: true, dolbyVision: false,
  ac3: false, eac3: false, dts: false, truehd: false, flac: true, opus: true
};
const HASH = "0123456789abcdef0123456789abcdef01234567";
const rd = { service: "realdebrid" as const, apiKey: "k", transcode: true };
const tb = { service: "torbox" as const, apiKey: "k", transcode: true };

describe("streamInfoHash", () => {
  it("finds the hash on the stream, in a magnet, or in a resolve URL", () => {
    expect(streamInfoHash({ infoHash: HASH.toUpperCase() })).toBe(HASH);
    expect(streamInfoHash({ url: `magnet:?xt=urn:btih:${HASH}&dn=x` })).toBe(HASH);
    expect(streamInfoHash({ url: `https://torrentio.example/resolve/realdebrid/KEY/${HASH}/null/3/Show.S01E04.mkv` })).toBe(HASH);
    expect(streamInfoHash({ url: "https://cdn.example/video.mp4" })).toBeNull();
  });
});

describe("planStream", () => {
  const torrent = { infoHash: HASH, title: "Show S01E02 1080p x264 AAC", behaviorHints: { filename: "Show.S01E02.1080p.x264.AAC.mp4" } };
  const hevcTorrent = { infoHash: HASH, title: "Show S01E02 2160p HEVC DDP", behaviorHints: { filename: "Show.S01E02.2160p.HEVC.mkv" } };

  it("leaves streams alone without a debrid account", () => {
    expect(planStream(torrent, null, {}, chrome)).toMatchObject({ verdict: "unplayable", kind: "torrent" });
  });

  it("turns torrent results into debrid streams judged by their file", () => {
    expect(planStream(torrent, rd, {}, chrome)).toMatchObject({ verdict: "playable", kind: "debrid", debrid: { mode: "torrent" } });
  });

  it("hides torrents the service says aren't cached", () => {
    expect(planStream(torrent, tb, { [HASH]: false }, chrome)).toMatchObject({ verdict: "unplayable", reason: "Not cached on TorBox" });
    expect(planStream(torrent, tb, { [HASH]: true }, chrome).debrid?.cached).toBe(true);
  });

  it("uses a transcoded copy for files the browser can't decode, when the service has one", () => {
    expect(planStream(hevcTorrent, rd, {}, chrome)).toMatchObject({ verdict: "playable", debrid: { mode: "transcode" } });
    expect(planStream(hevcTorrent, tb, {}, chrome)).toMatchObject({ verdict: "unplayable", debrid: { mode: "torrent" } });
    expect(planStream(hevcTorrent, { ...rd, transcode: false }, {}, chrome).verdict).toBe("unplayable");
  });

  it("transcodes addon debrid links it can trace back to a torrent", () => {
    const link = { url: `https://torrentio.example/resolve/realdebrid/KEY/${HASH}/null/0/Movie.2160p.HEVC.mkv`, title: "Movie 2160p HEVC" };
    expect(planStream(link, rd, {}, chrome)).toMatchObject({ verdict: "playable", debrid: { mode: "transcode" } });
    // A plain link with no torrent behind it can't be transcoded.
    expect(planStream({ url: "https://cdn.example/Movie.HEVC.mkv" }, rd, {}, chrome).verdict).toBe("unplayable");
    // Header-protected links aren't a format problem.
    const headers = { ...link, behaviorHints: { proxyHeaders: { request: { Referer: "x" } } } };
    expect(planStream(headers, rd, {}, chrome).verdict).toBe("unplayable");
  });
});

describe("selectFile", () => {
  const pack = [
    { id: 1, path: "/Show.S01/Sample/sample.mkv", bytes: 5_000_000 },
    { id: 2, path: "/Show.S01/Show.S01E01.1080p.mkv", bytes: 900_000_000 },
    { id: 3, path: "/Show.S01/Show.S01E02.1080p.mkv", bytes: 950_000_000 },
    { id: 4, path: "/Show.S01/Show.S01E03.1080p.mkv", bytes: 990_000_000 },
    { id: 5, path: "/Show.S01/info.nfo", bytes: 1000 }
  ];
  it("prefers the addon's filename, then the episode, then the largest video", () => {
    expect(selectFile(pack, { filename: "Show.S01E03.1080p.mkv" })?.id).toBe(4);
    expect(selectFile(pack, { season: 1, episode: 2 })?.id).toBe(3);
    expect(selectFile(pack, {})?.id).toBe(4);
    expect(selectFile([{ id: 9, path: "readme.txt" }], {})).toBeNull();
  });
});
