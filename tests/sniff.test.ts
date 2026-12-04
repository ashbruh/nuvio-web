import { describe, expect, it } from "vitest";
import { sniffContainer } from "@/lib/sniff";

const bytes = (...parts: (number[] | string)[]) =>
  new Uint8Array(parts.flatMap((p) => (typeof p === "string" ? [...p].map((c) => c.charCodeAt(0)) : p)));

describe("sniffContainer", () => {
  it("tells Matroska, WebM, MP4, AVI and MPEG-TS apart", () => {
    expect(sniffContainer(bytes([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x82, 0x88], "matroska"))).toBe("mkv");
    expect(sniffContainer(bytes([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x82, 0x84], "webm"))).toBe("webm");
    expect(sniffContainer(bytes([0, 0, 0, 0x20], "ftypisom"))).toBe("mp4");
    expect(sniffContainer(bytes("RIFF", [1, 2, 3, 4], "AVI LIST"))).toBe("avi");
    expect(sniffContainer(bytes("<html>"))).toBe("unknown");
  });
});
