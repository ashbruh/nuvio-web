import { describe, expect, it } from "vitest";
import { activeCues, parseSubtitles } from "@/features/player/subtitles";

describe("parseSubtitles", () => {
  it("parses SRT with tags and CRLF", () => {
    const cues = parseSubtitles("1\r\n00:00:01,000 --> 00:00:02,500\r\n<i>Hello</i> &amp; welcome\r\n\r\n2\r\n00:01:00,000 --> 00:01:02,000\r\nLine one\r\nLine two\r\n");
    expect(cues).toEqual([
      { start: 1, end: 2.5, text: "Hello & welcome" },
      { start: 60, end: 62, text: "Line one\nLine two" }
    ]);
  });

  it("parses WebVTT with cue settings and short timestamps", () => {
    const cues = parseSubtitles("WEBVTT\n\n00:05.000 --> 00:06.000 align:start\n<v Bob>Hi</v>\n");
    expect(cues).toEqual([{ start: 5, end: 6, text: "Hi" }]);
  });

  it("parses ASS dialogue with commas and override tags", () => {
    const raw = [
      "[Script Info]",
      "Title: test",
      "[Events]",
      "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
      "Dialogue: 0,0:00:03.50,0:00:05.00,Default,,0,0,0,,{\\i1}Well,{\\i0} hello\\Nthere"
    ].join("\n");
    expect(parseSubtitles(raw)).toEqual([{ start: 3.5, end: 5, text: "Well, hello\nthere" }]);
  });
});

describe("activeCues", () => {
  const cues = [
    { start: 0, end: 10, text: "long" },
    { start: 2, end: 3, text: "a" },
    { start: 5, end: 6, text: "b" }
  ];
  it("returns overlapping cues in order", () => {
    expect(activeCues(cues, 2.5).map((c) => c.text)).toEqual(["long", "a"]);
    expect(activeCues(cues, 4).map((c) => c.text)).toEqual(["long"]);
    expect(activeCues(cues, 11)).toEqual([]);
  });
});
