import { describe, expect, it } from "vitest";
import { assessStream, parseTraits, type Capabilities } from "@/lib/playability";

const chrome: Capabilities = {
  hls: true, dash: false, mkv: true, hevc: false, av1: true, vp9: true, dolbyVision: false,
  ac3: false, eac3: false, dts: false, truehd: false, flac: true, opus: true
};
const safari: Capabilities = { ...chrome, mkv: false, hevc: true, av1: false, ac3: true, eac3: true, dolbyVision: true };

const http = (title: string, extra: Record<string, unknown> = {}) => ({ url: "https://cdn.example/video", title, ...extra });

describe("parseTraits", () => {
  it("reads container, codecs, HDR and size from addon text", () => {
    const t = parseTraits({
      url: "https://debrid.example/dl/The.Show.S01E02.2160p.WEB-DL.DDP5.1.DV.HDR10.HEVC.mkv",
      title: "💾 14.2 GB ⚡ [RD+]"
    });
    expect(t.container).toBe("mkv");
    expect(t.video).toBe("hevc");
    expect(t.audio).toContain("eac3");
    expect(t.dolbyVision).toBe(true);
    expect(t.dolbyVisionOnly).toBe(false);
    expect(t.resolution).toBe("4K");
    expect(t.cached).toBe(true);
    expect(t.sizeBytes).toBeGreaterThan(14 * 1024 ** 3);
  });

  it("prefers behaviorHints filename and size", () => {
    const t = parseTraits({ url: "https://x.example/abc", behaviorHints: { filename: "Movie.2019.1080p.x264.AAC.mp4", videoSize: 1234 } });
    expect(t.container).toBe("mp4");
    expect(t.video).toBe("h264");
    expect(t.audio).toEqual(["aac"]);
    expect(t.sizeBytes).toBe(1234);
  });
});

describe("assessStream", () => {
  it("rejects links a browser can never play", () => {
    expect(assessStream({ infoHash: "abc" }, chrome).kind).toBe("torrent");
    expect(assessStream({ ytId: "x" }, chrome).verdict).toBe("unplayable");
    expect(assessStream({ url: "magnet:?xt=urn:btih:abc" }, chrome).verdict).toBe("unplayable");
    expect(assessStream({ url: "https://x.example/a.avi" }, chrome).verdict).toBe("unplayable");
    expect(assessStream({ url: "https://x.example/a.mp4", behaviorHints: { proxyHeaders: { request: { Referer: "x" } } } }, chrome).verdict).toBe(
      "unplayable"
    );
  });

  it("judges codecs against the browser's capabilities", () => {
    const hevc = http("Show 1080p HEVC x265 AAC.mp4");
    expect(assessStream(hevc, chrome).verdict).toBe("unplayable");
    expect(assessStream(hevc, chrome).reason).toMatch(/HEVC/);
    expect(assessStream(hevc, safari).verdict).toBe("playable");

    const mkv = { url: "https://x.example/Movie.1080p.x264.AAC.mkv" };
    expect(assessStream(mkv, chrome).verdict).toBe("playable");
    expect(assessStream(mkv, safari).reason).toMatch(/MKV/);
  });

  it("only blocks surround audio when no browser-friendly track is listed", () => {
    expect(assessStream(http("Movie 1080p x264 DTS-HD MA.mp4"), chrome).reason).toMatch(/DTS/);
    expect(assessStream(http("Movie 1080p x264 DTS AAC.mp4"), chrome).verdict).toBe("playable");
    expect(assessStream(http("Movie 1080p x264 DD5.1.mp4"), safari).verdict).toBe("playable");
    expect(parseTraits(http("Movie DD+ 5.1")).audio).toEqual(["eac3"]);
    expect(assessStream(http("Movie 1080p x264 DD+ 5.1.mp4"), chrome).reason).toMatch(/E-AC3/);
  });

  it("treats Dolby Vision-only HEVC as unplayable without support", () => {
    expect(assessStream(http("Movie 2160p DV HEVC.mp4"), chrome).verdict).toBe("unplayable");
  });

  it("respects notWebReady unless the format is browser-native", () => {
    expect(assessStream({ url: "https://x.example/stream", behaviorHints: { notWebReady: true } }, chrome).verdict).toBe("unplayable");
    expect(assessStream({ url: "https://x.example/Movie.x264.mp4", behaviorHints: { notWebReady: true } }, chrome).verdict).toBe("playable");
  });

  it("marks HLS playable and unknown links as maybe", () => {
    expect(assessStream({ url: "https://x.example/master.m3u8" }, chrome)).toMatchObject({ verdict: "playable", kind: "hls" });
    expect(assessStream({ url: "https://x.example/resolve/123" }, chrome).verdict).toBe("maybe");
  });
});

describe("streams without a web link", () => {
  it("names Stremio-only usenet and archive streams instead of calling them external pages", () => {
    const nzb = assessStream({ nzbUrl: "https://indexer.example/get.nzb", servers: ["nntps://user:pass@news.example:563/20"] }, chrome);
    expect(nzb.verdict).toBe("unplayable");
    expect(nzb.reason).toMatch(/usenet/i);
    const rar = assessStream({ rarUrls: [{ url: "https://host.example/a.rar" }] }, chrome);
    expect(rar.reason).toMatch(/archive/i);
  });
});

describe("bare usenet release names", () => {
  const usenet = (filename: string, title = "") => ({ url: "https://aio.example/api/v1/engine/stream/tok", title, behaviorHints: { filename } });
  it("are treated as MKV where MKV can't play", () => {
    expect(assessStream(usenet("The.Show.S01E02.1080p.WEB-DL.AAC2.0.H.264-GRP"), safari).verdict).toBe("unplayable");
    expect(assessStream(usenet("The.Show.S01E02.1080p.WEB-DL.AAC2.0.H.264-GRP"), chrome).verdict).not.toBe("unplayable");
  });
  it("leave MP4 releases and files with extensions alone", () => {
    expect(assessStream(usenet("Movie.2020.1080p.WEBRip.x264-YTS"), safari).verdict).not.toBe("unplayable");
    expect(assessStream(usenet("Movie.2020.1080p.WEB-DL.H264.mp4"), safari).verdict).not.toBe("unplayable");
    expect(assessStream(usenet("Some Movie"), safari).verdict).not.toBe("unplayable");
  });
});
