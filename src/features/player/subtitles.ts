export type Cue = { start: number; end: number; text: string };

function toSeconds(stamp: string) {
  const match = /(?:(\d+):)?(\d{1,2}):(\d{1,2})[.,](\d{1,3})/.exec(stamp.trim());
  if (!match) return NaN;
  const [, h, m, s, ms] = match;
  return Number(h || 0) * 3600 + Number(m) * 60 + Number(s) + Number(ms.padEnd(3, "0")) / 1000;
}

const TAGS = /<\/?(?:i|b|u|font|c|v|ruby|rt|span)[^>]*>/gi;
const ASS_TAGS = /\{\\[^}]*\}/g;

function cleanText(text: string) {
  return text
    .replace(ASS_TAGS, "")
    .replace(TAGS, "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .trim();
}

/** Parses SRT and WebVTT into plain cues (styling is applied by the player). */
export function parseSubtitles(raw: string): Cue[] {
  const text = raw.replace(/^﻿/, "").replace(/\r\n?/g, "\n");
  if (/^\[Script Info\]/m.test(text)) return parseAss(text);
  const cues: Cue[] = [];
  for (const block of text.split(/\n{2,}/)) {
    const lines = block.split("\n").filter((l) => l.trim() !== "");
    const timeIndex = lines.findIndex((l) => l.includes("-->"));
    if (timeIndex < 0) continue;
    const [startRaw, endRaw] = lines[timeIndex].split("-->");
    const start = toSeconds(startRaw);
    const end = toSeconds(endRaw.split(/\s+/).filter(Boolean)[0] || "");
    if (!Number.isFinite(start) || !Number.isFinite(end)) continue;
    const body = cleanText(lines.slice(timeIndex + 1).join("\n"));
    if (body) cues.push({ start, end, text: body });
  }
  return cues.sort((a, b) => a.start - b.start);
}

function parseAss(text: string): Cue[] {
  const cues: Cue[] = [];
  let format: string[] = [];
  for (const line of text.split("\n")) {
    if (line.startsWith("Format:") && format.length === 0 && /Text/.test(line)) {
      format = line.slice(7).split(",").map((f) => f.trim());
    } else if (line.startsWith("Dialogue:") && format.length) {
      const parts = line.slice(9).split(",");
      const fields = parts.slice(0, format.length - 1).concat(parts.slice(format.length - 1).join(","));
      const get = (name: string) => fields[format.indexOf(name)]?.trim() ?? "";
      const start = toSeconds(get("Start") + "0");
      const end = toSeconds(get("End") + "0");
      const body = cleanText(get("Text").replace(/\\N/gi, "\n").replace(/\\h/g, " "));
      if (body && Number.isFinite(start) && Number.isFinite(end)) cues.push({ start, end, text: body });
    }
  }
  return cues.sort((a, b) => a.start - b.start);
}

/** Active cues at time t (binary search on start, then scan back for overlaps). */
export function activeCues(cues: Cue[], t: number): Cue[] {
  let lo = 0;
  let hi = cues.length - 1;
  let idx = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (cues[mid].start <= t) {
      idx = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  const out: Cue[] = [];
  for (let i = idx; i >= 0 && i > idx - 8; i -= 1) {
    if (cues[i].end > t) out.unshift(cues[i]);
  }
  return out;
}

export async function loadSubtitleFile(url: string, signal?: AbortSignal): Promise<Cue[]> {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const buffer = await response.arrayBuffer();
  // Many subtitle files are not UTF-8; fall back to Windows-1252 when decoding fails.
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(buffer);
  } catch {
    text = new TextDecoder("windows-1252").decode(buffer);
  }
  return parseSubtitles(text);
}

const LANGS: Record<string, string> = {
  eng: "English", en: "English", spa: "Spanish", es: "Spanish", fre: "French", fra: "French", fr: "French",
  ger: "German", deu: "German", de: "German", ita: "Italian", it: "Italian", por: "Portuguese", pt: "Portuguese",
  pob: "Portuguese (BR)", rus: "Russian", ru: "Russian", ara: "Arabic", ar: "Arabic", tur: "Turkish", tr: "Turkish",
  dut: "Dutch", nld: "Dutch", nl: "Dutch", pol: "Polish", pl: "Polish", swe: "Swedish", sv: "Swedish",
  nor: "Norwegian", no: "Norwegian", dan: "Danish", da: "Danish", fin: "Finnish", fi: "Finnish", gre: "Greek",
  ell: "Greek", el: "Greek", heb: "Hebrew", he: "Hebrew", hin: "Hindi", hi: "Hindi", jpn: "Japanese", ja: "Japanese",
  kor: "Korean", ko: "Korean", chi: "Chinese", zho: "Chinese", zh: "Chinese", cze: "Czech", ces: "Czech",
  hun: "Hungarian", hu: "Hungarian", rum: "Romanian", ron: "Romanian", ro: "Romanian", vie: "Vietnamese",
  ind: "Indonesian", tha: "Thai", ukr: "Ukrainian", per: "Persian", fas: "Persian", bul: "Bulgarian", hrv: "Croatian",
  srp: "Serbian", slv: "Slovenian", slo: "Slovak", may: "Malay", msa: "Malay"
};

export function languageName(code: string) {
  const key = (code || "").toLowerCase();
  return LANGS[key] || code || "Unknown";
}

export const SUBTITLE_LANGUAGE_CHOICES = Array.from(
  new Map(Object.entries(LANGS).filter(([k]) => k.length === 3).map(([k, v]) => [v, k])).entries()
)
  .map(([name, code]) => ({ code, name }))
  .sort((a, b) => a.name.localeCompare(b.name));
