import clsx from "clsx";
import { Copy, Crown, LogOut, Share2, UserMinus, X } from "lucide-react";
import { useEffect, useState } from "react";
import { Avatar, Button, IconButton, Spinner, Toggle } from "@/components/ui";
import { toast, toastError } from "@/components/toast";
import type { PlaybackRequest } from "@/lib/playback";
import {
  createParty,
  endParty,
  isHost,
  leaveParty,
  partyAvailable,
  partyInviteLink,
  removeMember,
  setHostOnly,
  useParty
} from "./party";
import { formatPartyCode, type MemberStatus } from "./protocol";

const STATUS_LABEL: Record<MemberStatus, string> = {
  browsing: "Browsing",
  loading: "Loading",
  buffering: "Buffering",
  ready: "Watching",
  behind: "Behind"
};

export function PartyPanel({
  request,
  video,
  onClose
}: {
  request: PlaybackRequest;
  video: HTMLVideoElement | null;
  onClose: () => void;
}) {
  const party = useParty((s) => s.party);
  const busy = useParty((s) => s.busy);
  const connected = useParty((s) => s.connected);
  const [available, setAvailable] = useState<boolean | null>(null);

  useEffect(() => {
    if (!party) void partyAvailable().then(setAvailable);
  }, [party]);

  const start = async () => {
    try {
      await createParty(
        {
          type: request.type,
          meta_id: request.id,
          meta_type: request.type,
          video_id: request.videoId,
          season: request.season ?? null,
          episode: request.episode ?? null,
          title: request.title,
          episode_title: request.episodeTitle ?? null,
          poster: request.poster ?? null,
          background: request.background ?? null,
          logo: request.logo ?? null,
          source: {
            filename: request.stream.behaviorHints?.filename ?? null,
            video_size: request.stream.behaviorHints?.videoSize ?? null,
            binge_group: request.stream.behaviorHints?.bingeGroup ?? null,
            addon_id: request.stream.addonId,
            name: request.stream.name ?? null
          }
        },
        video ? { paused: video.paused, position_ms: Math.trunc(video.currentTime * 1000), rate: video.playbackRate } : null
      );
    } catch (e) {
      toastError(e);
    }
  };

  const share = async (code: string) => {
    const url = partyInviteLink(code);
    if (navigator.share) {
      await navigator.share({ title: `Watch ${request.title} with me`, url }).catch(() => {});
    } else {
      await navigator.clipboard.writeText(url).then(() => toast("Invite link copied", "success"));
    }
  };

  return (
    <div className="absolute inset-0 z-30" onPointerUp={onClose}>
      <div
        className="animate-pop-in absolute top-16 right-3 w-[min(380px,calc(100vw-24px))] rounded-3xl border border-white/12 bg-[#101018]/95 p-5 shadow-2xl backdrop-blur-xl sm:right-6"
        onPointerUp={(e) => e.stopPropagation()}
        data-nav-scope
      >
        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-base font-semibold">Watch together</h3>
          <IconButton label="Close" size="sm" onClick={onClose}>
            <X size={18} />
          </IconButton>
        </div>

        {!party ? (
          available === null ? (
            <div className="grid place-items-center py-8 text-muted">
              <Spinner />
            </div>
          ) : available ? (
            <>
              <p className="text-sm leading-relaxed text-white/70">
                Start a party and share the code. Friends on Nuvio for web, phone or TV join and stay in sync — play, pause and
                seeking are shared.
              </p>
              <Button variant="primary" className="mt-5 w-full" loading={busy} onClick={() => void start()}>
                Start a watch party
              </Button>
            </>
          ) : (
            <p className="text-sm text-white/70">Watch parties aren't enabled on this Nuvio server.</p>
          )
        ) : (
          <>
            <div className="rounded-2xl bg-white/5 p-4 text-center">
              <div className="text-xs font-semibold tracking-wider text-white/50 uppercase">Party code</div>
              <div className="mt-1 font-mono text-3xl font-bold tracking-[0.2em]">{formatPartyCode(party.code)}</div>
              <div className="mt-3 flex justify-center gap-2">
                <Button size="sm" icon={<Share2 size={14} />} onClick={() => void share(party.code)}>
                  Invite
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  icon={<Copy size={14} />}
                  onClick={() => void navigator.clipboard.writeText(party.code).then(() => toast("Code copied", "success"))}
                >
                  Copy code
                </Button>
              </div>
            </div>

            <div className="mt-4 flex items-center justify-between text-xs text-white/50">
              <span>
                {party.members.length} / {party.maxMembers} members
              </span>
              <span className={clsx("inline-flex items-center gap-1.5", connected ? "text-ok" : "text-warn")}>
                <span className={clsx("size-1.5 rounded-full", connected ? "bg-ok" : "animate-pulse bg-warn")} />
                {connected ? "Live" : "Connecting"}
              </span>
            </div>
            <ul className="mt-2 space-y-1">
              {party.members.map((m) => {
                const presence = party.presence[m.id];
                return (
                  <li key={m.id} className="flex items-center gap-3 rounded-xl px-2 py-2">
                    <Avatar name={m.display_name} url={m.avatar_url} color={m.avatar_color ?? undefined} size={32} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 truncate text-sm font-medium">
                        {m.display_name}
                        {m.id === party.hostMemberId && <Crown size={13} className="text-warn" />}
                        {m.id === party.memberId && <span className="text-xs text-white/40">(you)</span>}
                      </div>
                      <div className="text-xs text-white/45">{presence ? STATUS_LABEL[presence.status] : "Offline"}</div>
                    </div>
                    {isHost(party) && m.id !== party.memberId && (
                      <IconButton label={`Remove ${m.display_name}`} size="sm" onClick={() => void removeMember(m.id).catch(toastError)}>
                        <UserMinus size={16} />
                      </IconButton>
                    )}
                  </li>
                );
              })}
            </ul>

            {isHost(party) && (
              <div className="mt-3 flex items-center justify-between gap-3 border-t border-white/10 pt-4">
                <div>
                  <div className="text-sm font-medium">Only I can control playback</div>
                  <div className="text-xs text-white/45">Others follow along</div>
                </div>
                <Toggle checked={party.hostOnly} onChange={(v) => void setHostOnly(v).catch(toastError)} label="Host-only controls" />
              </div>
            )}

            <div className="mt-4 flex gap-2">
              <Button variant="ghost" size="sm" icon={<LogOut size={15} />} onClick={() => void leaveParty()}>
                Leave
              </Button>
              {isHost(party) && (
                <Button variant="danger" size="sm" onClick={() => void endParty()}>
                  End for everyone
                </Button>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
