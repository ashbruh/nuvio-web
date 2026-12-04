/**
 * Works out a video file's container from its first bytes. Usenet release
 * names carry no file extension, so an MKV can only be told from its content,
 * and Safari keeps downloading an MKV it can't open without ever reporting an error.
 */
export type SniffedContainer = "mkv" | "webm" | "mp4" | "avi" | "ts" | "unknown";

const ascii = (bytes: Uint8Array, start: number, length: number) =>
  String.fromCharCode(...bytes.subarray(start, start + length));

export function sniffContainer(bytes: Uint8Array): SniffedContainer {
  if (bytes.length >= 4 && bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) {
    // EBML header; the DocType says whether it's WebM or Matroska.
    return ascii(bytes, 0, Math.min(bytes.length, 64)).includes("webm") ? "webm" : "mkv";
  }
  if (bytes.length >= 8 && ["ftyp", "moov", "mdat", "free", "wide", "skip"].includes(ascii(bytes, 4, 4))) return "mp4";
  if (bytes.length >= 12 && ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 4) === "AVI ") return "avi";
  if (bytes.length >= 1 && bytes[0] === 0x47 && (bytes.length < 189 || bytes[188] === 0x47)) return "ts";
  return "unknown";
}

/** Reads the first bytes of a link (the servers that matter here allow it cross-origin). */
export async function probeContainer(url: string, signal: AbortSignal): Promise<SniffedContainer> {
  try {
    const response = await fetch(url, { headers: { Range: "bytes=0-199" }, signal, cache: "no-store" });
    if (!response.ok || !response.body) return "unknown";
    // Read only what we need, even if the server ignores the range.
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    while (total < 200) {
      const { value, done } = await reader.read();
      if (done || !value) break;
      chunks.push(value);
      total += value.length;
    }
    void reader.cancel().catch(() => {});
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.length;
    }
    return sniffContainer(bytes);
  } catch {
    return "unknown";
  }
}
