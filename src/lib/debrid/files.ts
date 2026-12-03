/**
 * Picks the file to play out of a torrent's file list (season packs hold many).
 * Same order of preference as the official Nuvio apps: the addon's filename,
 * then the SxxExx pattern, then the addon's file index, then the largest video.
 */

const VIDEO_EXT = /\.(mp4|mkv|webm|avi|mov|m4v|ts|m2ts|wmv|flv)$/i;

export type DebridFile = {
  id?: number | string;
  name?: string;
  short_name?: string;
  path?: string;
  size?: number;
  bytes?: number;
  link?: string;
  mimetype?: string;
  stream_link?: string;
  transcode_status?: string;
};

export function fileName(file: DebridFile) {
  return String(file.name || file.short_name || file.path || "").split(/[\\/]/).filter(Boolean).pop() || "";
}

export const fileSize = (file: DebridFile) => Number(file.size ?? file.bytes ?? 0) || 0;

const normalized = (value: string | null | undefined) =>
  String(value || "")
    .split(/[\\/]/)
    .filter(Boolean)
    .pop()
    ?.replace(/\.[^.]+$/, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim() || "";

function isVideo(file: DebridFile) {
  if (String(file.mimetype || "").toLowerCase().startsWith("video/")) return true;
  return VIDEO_EXT.test(fileName(file));
}

function episodePatterns(season?: number | null, episode?: number | null) {
  if (!season || !episode || season <= 0 || episode <= 0) return [];
  const s2 = String(season).padStart(2, "0");
  const e2 = String(episode).padStart(2, "0");
  return [`s${s2}e${e2}`, `s${season}e${e2}`, `${season}x${e2}`, `${season}x${episode}`];
}

export function selectFile(
  files: DebridFile[],
  hint: { filename?: string | null; fileIdx?: number | null; season?: number | null; episode?: number | null }
): DebridFile | null {
  const videos = files.filter(isVideo);
  if (!videos.length) return null;

  const wanted = normalized(hint.filename);
  if (wanted) {
    const match = videos.find((f) => {
      const name = normalized(fileName(f));
      return name && (name === wanted || name.includes(wanted) || wanted.includes(name));
    });
    if (match) return match;
  }

  const patterns = episodePatterns(hint.season, hint.episode);
  if (patterns.length) {
    const match = videos.find((f) => {
      const name = fileName(f).toLowerCase().replace(/[\s._-]+/g, "");
      return patterns.some((p) => name.includes(p));
    });
    if (match) return match;
  }

  if (hint.fileIdx != null && Number.isFinite(hint.fileIdx)) {
    const byIndex = files[hint.fileIdx];
    if (byIndex && isVideo(byIndex)) return byIndex;
    const byId = videos.find((f) => String(f.id) === String(hint.fileIdx));
    if (byId) return byId;
  }

  return videos.reduce((best, f) => (fileSize(f) > fileSize(best) ? f : best), videos[0]);
}
