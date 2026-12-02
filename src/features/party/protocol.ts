// Wire format and sync rules shared with the official Nuvio apps
// (Android core/party/*.kt, Smart TV js/core/party/*). Field names stay snake_case.

export const PARTY_CODE_LENGTH = 6;
export const PARTY_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export type MemberStatus = "browsing" | "loading" | "buffering" | "ready" | "behind";

export type PartySource = {
  info_hash?: string | null;
  file_idx?: number | null;
  filename?: string | null;
  video_size?: number | null;
  binge_group?: string | null;
  addon_id?: string | null;
  name?: string | null;
};

export type PartyMedia = {
  type: string;
  meta_id: string;
  meta_type: string;
  video_id?: string | null;
  season?: number | null;
  episode?: number | null;
  title: string;
  episode_title?: string | null;
  description?: string | null;
  poster?: string | null;
  background?: string | null;
  logo?: string | null;
  source?: PartySource | null;
};

export type PartyPlayback = {
  seq: number;
  member_id: string | null;
  paused: boolean;
  position_ms: number;
  rate: number;
  at: number;
  media_key: string | null;
  waiting: boolean;
};

export type PartyMember = { id: string; display_name: string; avatar_url?: string | null; avatar_color?: string | null };

export type PartyPresence = { member_id: string; status: MemberStatus; media_key: string | null; behind_ms: number | null };

export type PartyStream = {
  media_key: string;
  url: string;
  headers: Record<string, string>;
  name?: string | null;
  description?: string | null;
  addon_name: string;
  addon_id: string;
  addon_logo?: string | null;
  filename?: string | null;
  video_size?: number | null;
  binge_group?: string | null;
};

export type PartyInfo = {
  id: string;
  code: string;
  host_member_id: string | null;
  host_only: boolean;
  media: PartyMedia;
  playback: PartyPlayback | null;
  max_members: number;
};

export type PartySnapshot = {
  party: PartyInfo | null;
  members: PartyMember[];
  member_id: string | null;
  server_time_ms: number | null;
  error: string | null;
};

export type PartyPreview = {
  media: PartyMedia | null;
  host: PartyMember | null;
  members: number;
  max_members: number;
  error: string | null;
};

export function normalizePartyCode(input: string) {
  return String(input ?? "")
    .toUpperCase()
    .split("")
    .filter((c) => PARTY_CODE_ALPHABET.includes(c))
    .join("");
}

export const isValidPartyCode = (input: string) => normalizePartyCode(input).length === PARTY_CODE_LENGTH;

export function formatPartyCode(code: string) {
  const n = normalizePartyCode(code);
  return n.length === PARTY_CODE_LENGTH ? `${n.slice(0, 3)} ${n.slice(3)}` : n;
}

export function partyMediaKey(metaType: string, metaId: string, season?: number | null, episode?: number | null) {
  return [String(metaType ?? "").toLowerCase(), String(metaId ?? ""), season == null ? "" : String(season), episode == null ? "" : String(episode)].join("|");
}

export const mediaKeyOf = (media?: PartyMedia | null) =>
  media ? partyMediaKey(media.meta_type, media.meta_id, media.season, media.episode) : "";

export const isShareableStreamUrl = (url?: string | null) =>
  /^https?:\/\/(?!localhost|127\.|0\.0\.0\.0|\[::1\])[^\s/]+/i.test(String(url ?? ""));

export function partyErrorMessage(code: string | null | undefined) {
  switch (code) {
    case "party_not_found":
      return "That party doesn't exist or has ended.";
    case "party_full":
      return "This party is full.";
    case "removed":
    case "not_member":
      return "You were removed from the party.";
    case "party_ended":
      return "The party has ended.";
    case "rate_limited":
      return "Too many attempts — wait a moment and try again.";
    case "unavailable":
      return "Watch parties are unavailable on this server.";
    default:
      return code ? "Something went wrong with the watch party." : null;
  }
}

/** Drops nulls/undefined so payloads match what other clients send. */
export function compactJson<T>(value: T): T {
  if (Array.isArray(value)) return value.map(compactJson) as T;
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    Object.entries(value as Record<string, unknown>).forEach(([k, v]) => {
      if (v !== null && v !== undefined) out[k] = compactJson(v);
    });
    return out as T;
  }
  return value;
}

const isObj = (v: unknown): v is Record<string, unknown> => v != null && typeof v === "object" && !Array.isArray(v);
const str = (v: unknown) => (typeof v === "string" ? v : null);
const int = (v: unknown) => (typeof v === "number" && Number.isInteger(v) ? v : null);
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

export function decodeMedia(v: unknown): PartyMedia | null {
  if (!isObj(v) || typeof v.meta_id !== "string" || typeof v.meta_type !== "string") return null;
  return {
    type: str(v.type) || v.meta_type,
    meta_id: v.meta_id,
    meta_type: v.meta_type,
    video_id: str(v.video_id),
    season: int(v.season),
    episode: int(v.episode),
    title: str(v.title) || "",
    episode_title: str(v.episode_title),
    description: str(v.description),
    poster: str(v.poster),
    background: str(v.background),
    logo: str(v.logo),
    source: isObj(v.source) ? (v.source as PartySource) : null
  };
}

export function decodePlayback(v: unknown): PartyPlayback | null {
  if (!isObj(v)) return null;
  const seq = num(v.seq);
  const pos = num(v.position_ms);
  const at = num(v.at);
  if (seq == null || pos == null || at == null || typeof v.paused !== "boolean") return null;
  return {
    seq: Math.trunc(seq),
    member_id: str(v.member_id),
    paused: v.paused,
    position_ms: Math.trunc(pos),
    rate: num(v.rate) ?? 1,
    at: Math.trunc(at),
    media_key: str(v.media_key),
    waiting: v.waiting === true
  };
}

export function decodeMember(v: unknown): PartyMember | null {
  if (!isObj(v) || typeof v.id !== "string" || typeof v.display_name !== "string") return null;
  return { id: v.id, display_name: v.display_name, avatar_url: str(v.avatar_url), avatar_color: str(v.avatar_color) };
}

const STATUSES: MemberStatus[] = ["browsing", "loading", "buffering", "ready", "behind"];
export function decodePresence(v: unknown): PartyPresence | null {
  if (!isObj(v) || typeof v.member_id !== "string") return null;
  const status = STATUSES.includes(v.status as MemberStatus) ? (v.status as MemberStatus) : "browsing";
  const behind = num(v.behind_ms);
  return { member_id: v.member_id, status, media_key: str(v.media_key), behind_ms: behind == null ? null : Math.trunc(behind) };
}

export function decodeSnapshot(v: unknown): PartySnapshot {
  const s = isObj(v) ? v : {};
  let party: PartyInfo | null = null;
  if (isObj(s.party)) {
    const media = decodeMedia(s.party.media);
    if (typeof s.party.id === "string" && typeof s.party.code === "string" && media) {
      party = {
        id: s.party.id,
        code: s.party.code,
        host_member_id: str(s.party.host_member_id),
        host_only: s.party.host_only === true,
        media,
        playback: decodePlayback(s.party.playback),
        max_members: int(s.party.max_members) ?? 3
      };
    }
  }
  return {
    party,
    members: Array.isArray(s.members) ? (s.members.map(decodeMember).filter(Boolean) as PartyMember[]) : [],
    member_id: str(s.member_id),
    server_time_ms: num(s.server_time_ms),
    error: str(s.error)
  };
}

export function decodePreview(v: unknown): PartyPreview {
  const s = isObj(v) ? v : {};
  return {
    media: decodeMedia(s.media),
    host: decodeMember(s.host),
    members: int(s.members) ?? 0,
    max_members: int(s.max_members) ?? 0,
    error: str(s.error)
  };
}

export function decodeStream(v: unknown): PartyStream | null {
  if (!isObj(v) || typeof v.media_key !== "string" || typeof v.url !== "string") return null;
  const headers = isObj(v.headers) ? (Object.fromEntries(Object.entries(v.headers).filter(([, x]) => typeof x === "string")) as Record<string, string>) : {};
  return {
    media_key: v.media_key,
    url: v.url,
    headers,
    name: str(v.name),
    description: str(v.description),
    addon_name: str(v.addon_name) || "",
    addon_id: str(v.addon_id) || "",
    addon_logo: str(v.addon_logo),
    filename: str(v.filename),
    video_size: num(v.video_size),
    binge_group: str(v.binge_group)
  };
}

// ---- sync rules (PartySync.kt) ----

export const NUDGE_START_MS = 250;
export const NUDGE_STOP_MS = 80;
export const SEEK_THRESHOLD_MS = 1500;
export const PAUSED_TOLERANCE_MS = 500;
export const NUDGE_FACTOR = 0.05;

export function expectedPositionMs(playback: PartyPlayback, nowMs: number, durationMs = 0) {
  const position = playback.paused ? playback.position_ms : playback.position_ms + Math.trunc(Math.max(0, nowMs - playback.at) * playback.rate);
  const clamped = Math.max(0, position);
  return durationMs > 0 ? Math.min(clamped, durationMs) : clamped;
}

export function isNewer(candidate: PartyPlayback, current: PartyPlayback | null) {
  if (!current) return true;
  if (candidate.seq !== current.seq) return candidate.seq > current.seq;
  return String(candidate.member_id ?? "") > String(current.member_id ?? "");
}

export type Correction = { type: "in-sync" } | { type: "seek"; positionMs: number } | { type: "nudge"; rate: number };

export function correction(localMs: number, expectedMs: number, playback: PartyPlayback, nudging: boolean): Correction {
  const drift = localMs - expectedMs;
  const distance = Math.abs(drift);
  if (playback.paused) return distance > PAUSED_TOLERANCE_MS ? { type: "seek", positionMs: expectedMs } : { type: "in-sync" };
  const threshold = nudging ? NUDGE_STOP_MS : NUDGE_START_MS;
  if (distance > SEEK_THRESHOLD_MS) return { type: "seek", positionMs: expectedMs };
  if (distance > threshold) return { type: "nudge", rate: playback.rate * (drift > 0 ? 1 - NUDGE_FACTOR : 1 + NUDGE_FACTOR) };
  return { type: "in-sync" };
}

/** Server clock estimate: keep the sample with the shortest round trip. */
export class PartyClock {
  private anchorServer: number | null = null;
  private anchorMark: number | null = null;
  private bestRtt = Number.POSITIVE_INFINITY;
  mark() {
    return performance.now();
  }
  nowMs() {
    if (this.anchorServer == null || this.anchorMark == null) return Date.now();
    return Math.trunc(this.anchorServer + (performance.now() - this.anchorMark));
  }
  addSample(serverMs: number, sentAt: number) {
    const rtt = Math.max(0, Math.trunc(performance.now() - sentAt));
    if (rtt > this.bestRtt) return;
    this.bestRtt = rtt;
    this.anchorServer = serverMs + Math.trunc(rtt / 2);
    this.anchorMark = performance.now();
  }
  reset() {
    this.anchorServer = null;
    this.anchorMark = null;
    this.bestRtt = Number.POSITIVE_INFINITY;
  }
}
