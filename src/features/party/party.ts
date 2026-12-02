import type { RealtimeChannel } from "@supabase/supabase-js";
import { create } from "zustand";
import { getServer, rpc, RpcError, supabase } from "@/lib/backend";
import { getClientId } from "@/lib/storage";
import type { AddonStream } from "@/lib/stremio/types";
import { useSession } from "@/stores/session";
import {
  compactJson,
  decodeMedia,
  decodePlayback,
  decodePresence,
  decodePreview,
  decodeSnapshot,
  decodeStream,
  isNewer,
  isShareableStreamUrl,
  mediaKeyOf,
  normalizePartyCode,
  PartyClock,
  partyErrorMessage,
  type MemberStatus,
  type PartyMedia,
  type PartyMember,
  type PartyPlayback,
  type PartyPresence,
  type PartySnapshot,
  type PartyStream
} from "./protocol";

export type ActiveParty = {
  id: string;
  code: string;
  hostMemberId: string | null;
  hostOnly: boolean;
  media: PartyMedia;
  mediaKey: string;
  maxMembers: number;
  memberId: string;
  members: PartyMember[];
  presence: Record<string, PartyPresence>;
};

export type PartyNotice = { id: number; text: string };

type PartyState = {
  party: ActiveParty | null;
  playback: PartyPlayback | null;
  sharedStream: PartyStream | null;
  connected: boolean;
  busy: boolean;
  notice: PartyNotice | null;
};

export const useParty = create<PartyState>(() => ({
  party: null,
  playback: null,
  sharedStream: null,
  connected: false,
  busy: false,
  notice: null
}));

const HEARTBEAT_MS = 2 * 60 * 1000;
const PERSIST_DELAY_MS = 1200;

const clock = new PartyClock();
let channel: RealtimeChannel | null = null;
let heartbeat: ReturnType<typeof setInterval> | null = null;
let persistTimer: ReturnType<typeof setTimeout> | null = null;
let ownPresence: PartyPresence | null = null;
let noticeId = 0;
let ownStream: PartyStream | null = null;

const deviceId = () => getClientId();
export const partyClockNow = () => clock.nowMs();

export function isHost(party: ActiveParty | null) {
  return Boolean(party) && party!.memberId === party!.hostMemberId;
}
export function canControl(party: ActiveParty | null) {
  return Boolean(party) && (!party!.hostOnly || isHost(party));
}

function notify(text: string) {
  useParty.setState({ notice: { id: ++noticeId, text } });
}

function memberName(id: string | null | undefined) {
  return useParty.getState().party?.members.find((m) => m.id === id)?.display_name ?? "Someone";
}

function identity() {
  const session = useSession.getState();
  const profile = session.profiles.find((p) => p.profileIndex === session.activeProfile);
  const storagePrefix = `${getServer()?.backendUrl ?? ""}/storage/v1/object/`;
  return {
    p_device_id: deviceId(),
    p_display_name: profile?.name || session.email?.split("@")[0] || "Guest",
    p_avatar_url: profile?.avatarUrl && profile.avatarUrl.startsWith(storagePrefix) ? profile.avatarUrl : null,
    p_avatar_color: profile?.avatarColor ?? null,
    profileIndex: profile?.profileIndex ?? null
  };
}

async function partyRpc(fn: string, params: Record<string, unknown>) {
  return decodeSnapshot(await rpc(fn, params));
}

async function withProfile(fn: string, params: Record<string, unknown>, profileIndex: number | null) {
  if (profileIndex == null) return partyRpc(fn, params);
  try {
    return await partyRpc(fn, { ...params, p_profile_index: profileIndex });
  } catch (error) {
    if (error instanceof RpcError && error.code === "PGRST202") return partyRpc(fn, params);
    throw error;
  }
}

export async function partyAvailable(): Promise<boolean> {
  if (getServer()?.capabilities.watch_party === false) return false;
  try {
    return (await rpc<boolean>("watch_party_enabled")) === true;
  } catch {
    return false;
  }
}

export async function previewParty(code: string) {
  return decodePreview(await rpc("watch_party_preview", { p_code: normalizePartyCode(code) }));
}

function applySnapshot(snapshot: PartySnapshot) {
  if (snapshot.error) {
    const message = partyErrorMessage(snapshot.error);
    teardown();
    if (message) notify(message);
    return;
  }
  const info = snapshot.party;
  if (!info) return;
  const current = useParty.getState().party;
  const memberId = snapshot.member_id || current?.memberId;
  if (!memberId) return;
  const presence = { ...(current?.presence || {}) };
  Object.keys(presence).forEach((key) => {
    if (!snapshot.members.some((m) => m.id === key)) delete presence[key];
  });
  useParty.setState({
    party: {
      id: info.id,
      code: info.code,
      hostMemberId: info.host_member_id,
      hostOnly: info.host_only,
      media: info.media,
      mediaKey: mediaKeyOf(info.media),
      maxMembers: info.max_members,
      memberId,
      members: snapshot.members,
      presence
    }
  });
  if (info.playback) accept(info.playback);
}

function send(event: string, payload: unknown) {
  void channel?.send({ type: "broadcast", event, payload: compactJson(payload) });
}

function accept(candidate: PartyPlayback) {
  const { party, playback } = useParty.getState();
  if (!party) return;
  if (candidate.media_key != null && candidate.media_key !== party.mediaKey) return;
  if (party.hostOnly && candidate.member_id !== party.hostMemberId) return;
  if (!isNewer(candidate, playback)) return;
  useParty.setState({ playback: candidate });
  if (candidate.member_id === party.memberId || !playback || playback.media_key !== candidate.media_key) return;
  const who = memberName(candidate.member_id);
  if (playback.paused !== candidate.paused) notify(`${who} ${candidate.paused ? "paused" : "resumed"}`);
  else if (Math.abs(playback.rate - candidate.rate) > 0.01) notify(`${who} changed speed to ${candidate.rate}×`);
}

async function onMessage(event: string, payload: Record<string, unknown>) {
  const { party, playback } = useParty.getState();
  if (!party) return;
  switch (event) {
    case "state": {
      const decoded = decodePlayback(payload);
      if (decoded) accept(decoded);
      break;
    }
    case "state_request":
      if (payload.member_id === party.memberId) return;
      if (ownPresence) send("status", ownPresence);
      if (isHost(party) && ownStream) send("stream", { member_id: party.memberId, stream: ownStream });
      if (playback) send("state", playback);
      break;
    case "status": {
      const decoded = decodePresence(payload);
      if (decoded) {
        useParty.setState({ party: { ...party, presence: { ...party.presence, [decoded.member_id]: decoded } } });
      }
      break;
    }
    case "control":
      if (typeof payload.host_only === "boolean" && payload.host_only !== party.hostOnly) {
        useParty.setState({ party: { ...party, hostOnly: payload.host_only } });
        if (!isHost(party)) notify(payload.host_only ? "Only the host can control playback now" : "Everyone can control playback now");
      }
      break;
    case "member_joined":
      await refresh();
      if (typeof payload.member_id === "string" && payload.member_id !== party.memberId) notify(`${memberName(payload.member_id)} joined`);
      break;
    case "member_left": {
      const id = typeof payload.member_id === "string" ? payload.member_id : null;
      if (id === party.memberId && payload.reason === "removed") {
        teardown();
        notify("You were removed from the party");
        return;
      }
      if (id) notify(`${memberName(id)} left`);
      await refresh();
      break;
    }
    case "ended":
      teardown();
      notify("The watch party has ended");
      break;
    case "media": {
      const media = decodeMedia(payload.media);
      if (!media) return;
      useParty.setState({
        party: { ...party, media, mediaKey: mediaKeyOf(media) },
        playback: payload.playback ? decodePlayback(payload.playback) : null,
        sharedStream: null
      });
      if (!isHost(party)) notify(`Now watching: ${media.title}${media.season != null ? ` S${media.season}E${media.episode}` : ""}`);
      break;
    }
    case "stream": {
      if (isHost(party) || payload.member_id !== party.hostMemberId) return;
      const stream = payload.stream ? decodeStream(payload.stream) : null;
      useParty.setState({ sharedStream: stream && isShareableStreamUrl(stream.url) ? stream : null });
      break;
    }
  }
}

async function refresh() {
  const party = useParty.getState().party;
  if (!party) return;
  try {
    applySnapshot(await partyRpc("watch_party_heartbeat", { p_party_id: party.id, p_device_id: deviceId() }));
  } catch {
    /* transient */
  }
}

async function syncClock() {
  for (let i = 0; i < 3; i += 1) {
    const sentAt = clock.mark();
    const server = await rpc<number>("watch_party_clock").catch(() => null);
    if (server != null && Number.isFinite(Number(server))) clock.addSample(Number(server), sentAt);
  }
}

function connect() {
  const party = useParty.getState().party;
  if (!party) return;
  const client = supabase();
  channel = client.channel(`watch-party:${party.id}`, {
    config: { private: true, broadcast: { self: false, ack: false }, presence: { key: party.memberId } }
  });
  channel
    .on("broadcast", { event: "*" }, (message) => void onMessage(message.event, (message.payload || {}) as Record<string, unknown>))
    .on("presence", { event: "sync" }, () => {
      const current = useParty.getState().party;
      if (!current || !channel) return;
      const state = channel.presenceState() as Record<string, Record<string, unknown>[]>;
      const presence: Record<string, PartyPresence> = {};
      Object.entries(state).forEach(([key, metas]) => {
        const decoded = decodePresence({ ...(metas?.[0] || {}), member_id: key });
        if (decoded) presence[key] = decoded;
      });
      useParty.setState({ party: { ...current, presence } });
    })
    .subscribe((status) => {
      const connected = status === "SUBSCRIBED";
      useParty.setState({ connected });
      if (connected) {
        const p = useParty.getState().party;
        if (!p) return;
        setPresence(ownPresence?.status ?? "browsing", ownPresence?.media_key ?? null);
        send("state_request", { member_id: p.memberId });
      }
    });
  heartbeat = setInterval(() => void refresh(), HEARTBEAT_MS);
  void syncClock();
}

function teardown() {
  if (heartbeat) clearInterval(heartbeat);
  if (persistTimer) clearTimeout(persistTimer);
  heartbeat = null;
  persistTimer = null;
  if (channel) void supabase().removeChannel(channel);
  channel = null;
  ownPresence = null;
  ownStream = null;
  clock.reset();
  useParty.setState({ party: null, playback: null, sharedStream: null, connected: false, busy: false });
}

async function start(run: () => Promise<PartySnapshot>) {
  useParty.setState({ busy: true });
  try {
    const snapshot = await run();
    if (snapshot.error || !snapshot.party) throw new Error(partyErrorMessage(snapshot.error) || "Couldn't start the watch party");
    teardown();
    applySnapshot(snapshot);
    connect();
    return useParty.getState().party!;
  } finally {
    useParty.setState({ busy: false });
  }
}

export function createParty(media: PartyMedia, playback: Omit<PartyPlayback, "seq" | "member_id" | "at" | "media_key" | "waiting"> | null) {
  const who = identity();
  const { profileIndex, ...params } = who;
  return start(() =>
    withProfile(
      "watch_party_create",
      {
        ...params,
        p_media: compactJson(media),
        p_playback: playback
          ? compactJson({ ...playback, seq: 1, member_id: null, at: Date.now(), media_key: mediaKeyOf(media), waiting: false })
          : null
      },
      profileIndex
    )
  );
}

export async function joinParty(code: string) {
  const who = identity();
  const { profileIndex, ...params } = who;
  const party = await start(() => withProfile("watch_party_join", { p_code: normalizePartyCode(code), ...params }, profileIndex));
  setTimeout(() => send("member_joined", { member_id: party.memberId }), 800);
  return party;
}

export async function leaveParty() {
  const party = useParty.getState().party;
  if (!party) return;
  send("member_left", { member_id: party.memberId, reason: "left" });
  await rpc("watch_party_leave", { p_party_id: party.id, p_device_id: deviceId() }).catch(() => {});
  teardown();
}

export async function endParty() {
  const party = useParty.getState().party;
  if (!party) return;
  send("ended", { reason: "ended" });
  await rpc("watch_party_end", { p_party_id: party.id, p_device_id: deviceId() }).catch(() => {});
  teardown();
}

export async function setHostOnly(hostOnly: boolean) {
  const party = useParty.getState().party;
  if (!party || !isHost(party)) return;
  applySnapshot(await partyRpc("watch_party_set_host_only", { p_party_id: party.id, p_device_id: deviceId(), p_host_only: hostOnly }));
  send("control", { host_only: hostOnly });
}

export async function removeMember(memberId: string) {
  const party = useParty.getState().party;
  if (!party || !isHost(party)) return;
  applySnapshot(await partyRpc("watch_party_remove_member", { p_party_id: party.id, p_device_id: deviceId(), p_member_id: memberId }));
  send("member_left", { member_id: memberId, reason: "removed", host_member_id: party.hostMemberId });
}

/** Publishes a local play/pause/seek/speed change to everyone. */
export function publishPlayback(paused: boolean, positionMs: number, rate: number) {
  const { party, playback } = useParty.getState();
  if (!party || !canControl(party)) return false;
  const next: PartyPlayback = {
    seq: (playback?.seq ?? 0) + 1,
    member_id: party.memberId,
    paused,
    position_ms: Math.max(0, Math.trunc(positionMs)),
    rate: Math.min(4, Math.max(0.25, rate)),
    at: clock.nowMs(),
    media_key: party.mediaKey,
    waiting: false
  };
  useParty.setState({ playback: next });
  send("state", next);
  if (persistTimer) clearTimeout(persistTimer);
  persistTimer = setTimeout(() => {
    const latest = useParty.getState().playback;
    const p = useParty.getState().party;
    if (!p || !latest) return;
    void partyRpc("watch_party_update", { p_party_id: p.id, p_device_id: deviceId(), p_playback: compactJson(latest) })
      .then(applySnapshot)
      .catch(() => {});
  }, PERSIST_DELAY_MS);
  return true;
}

export function setPresence(status: MemberStatus, mediaKey: string | null, behindMs: number | null = null) {
  const party = useParty.getState().party;
  if (!party) return;
  const next: PartyPresence = { member_id: party.memberId, status, media_key: mediaKey, behind_ms: behindMs };
  if (ownPresence && ownPresence.status === next.status && ownPresence.media_key === next.media_key) return;
  ownPresence = next;
  useParty.setState({ party: { ...party, presence: { ...party.presence, [party.memberId]: next } } });
  void channel?.track(compactJson(next));
  send("status", next);
}

/** Host: switch the party to what is playing now and share a playable link. */
export async function hostSwitchMedia(media: PartyMedia, stream: AddonStream | null, positionMs: number, paused: boolean) {
  const party = useParty.getState().party;
  if (!party || !isHost(party)) return;
  const key = mediaKeyOf(media);
  if (key !== party.mediaKey) {
    const playback: PartyPlayback = {
      seq: (useParty.getState().playback?.seq ?? 0) + 1,
      member_id: party.memberId,
      paused,
      position_ms: Math.trunc(positionMs),
      rate: 1,
      at: clock.nowMs(),
      media_key: key,
      waiting: false
    };
    useParty.setState({ party: { ...party, media, mediaKey: key }, playback });
    send("media", { media, playback });
    void partyRpc("watch_party_update", { p_party_id: party.id, p_device_id: deviceId(), p_media: compactJson(media), p_playback: compactJson(playback) })
      .then(applySnapshot)
      .catch(() => {});
  }
  shareStream(stream, key);
}

export function shareStream(stream: AddonStream | null, mediaKey: string) {
  const party = useParty.getState().party;
  if (!party || !isHost(party)) return;
  ownStream =
    stream?.url && isShareableStreamUrl(stream.url)
      ? {
          media_key: mediaKey,
          url: stream.url,
          headers: {},
          name: stream.name ?? null,
          description: stream.title || stream.description || null,
          addon_name: stream.addonName,
          addon_id: stream.addonId,
          addon_logo: stream.addonLogo ?? null,
          filename: stream.behaviorHints?.filename ?? null,
          video_size: stream.behaviorHints?.videoSize ?? null,
          binge_group: stream.behaviorHints?.bingeGroup ?? null
        }
      : null;
  send("stream", { member_id: party.memberId, stream: ownStream });
}

export function partyStreamToAddonStream(stream: PartyStream): AddonStream {
  return {
    url: stream.url,
    name: stream.name ?? undefined,
    title: stream.description ?? undefined,
    addonId: stream.addon_id,
    addonName: stream.addon_name || "Host",
    addonLogo: stream.addon_logo ?? undefined,
    behaviorHints: {
      filename: stream.filename ?? undefined,
      videoSize: stream.video_size ?? undefined,
      bingeGroup: stream.binge_group ?? undefined
    }
  };
}

export function partyInviteLink(code: string) {
  return `${window.location.origin}/party/${normalizePartyCode(code)}`;
}

// A reload keeps you in the party: the code is remembered for this tab and the
// join is repeated on startup (the server treats the same device as the same member).
const ACTIVE_CODE_KEY = "nuvio.partyCode";
useParty.subscribe((state, previous) => {
  if (state.party?.code === previous.party?.code) return;
  if (state.party) sessionStorage.setItem(ACTIVE_CODE_KEY, state.party.code);
  else sessionStorage.removeItem(ACTIVE_CODE_KEY);
});

export async function rejoinRememberedParty() {
  const code = sessionStorage.getItem(ACTIVE_CODE_KEY);
  if (!code || useParty.getState().party) return;
  try {
    await joinParty(code);
  } catch {
    sessionStorage.removeItem(ACTIVE_CODE_KEY);
  }
}
