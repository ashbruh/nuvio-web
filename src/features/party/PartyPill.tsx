import { Play, Users } from "lucide-react";
import { useEffect } from "react";
import { useNavigate } from "react-router";
import { titleHref } from "@/components/media";
import { toast } from "@/components/toast";
import { storePlayback, type PlaybackRequest } from "@/lib/playback";
import { isHost, partyStreamToAddonStream, rejoinRememberedParty, useParty } from "./party";
import { formatPartyCode } from "./protocol";

/** Floating status for an active party while browsing (outside the player). */
export function PartyPill() {
  const party = useParty((s) => s.party);
  const shared = useParty((s) => s.sharedStream);
  const notice = useParty((s) => s.notice);
  const navigate = useNavigate();

  useEffect(() => {
    void rejoinRememberedParty();
  }, []);

  useEffect(() => {
    if (notice) toast(notice.text);
  }, [notice]);

  if (!party) return null;
  const media = party.media;
  const canJoinStream = !isHost(party) && shared && shared.media_key === party.mediaKey;

  const join = () => {
    if (canJoinStream) {
      const request: PlaybackRequest = {
        type: media.meta_type,
        id: media.meta_id,
        videoId: media.video_id || media.meta_id,
        season: media.season,
        episode: media.episode,
        title: media.title,
        episodeTitle: media.episode_title ?? undefined,
        poster: media.poster ?? undefined,
        background: media.background ?? undefined,
        logo: media.logo ?? undefined,
        stream: partyStreamToAddonStream(shared!)
      };
      storePlayback(request);
      navigate("/watch", { state: request });
    } else {
      navigate(`${titleHref(media.meta_type, media.meta_id)}?video=${encodeURIComponent(media.video_id || media.meta_id)}`);
    }
  };

  return (
    <div className="animate-rise-in glass fixed right-3 bottom-[calc(76px+env(safe-area-inset-bottom))] z-40 flex max-w-[calc(100vw-24px)] items-center gap-3 rounded-2xl border border-line py-2 pr-2 pl-3 shadow-2xl lg:right-6 lg:bottom-6">
      <span className="grid size-9 shrink-0 place-items-center rounded-full bg-accent-soft text-accent-strong">
        <Users size={18} />
      </span>
      <div className="min-w-0">
        <div className="truncate text-sm font-semibold">
          {media.title}
          {media.season != null && <span className="font-normal text-muted"> · S{media.season}E{media.episode}</span>}
        </div>
        <div className="text-xs text-muted">
          Party {formatPartyCode(party.code)} · {party.members.length} watching
        </div>
      </div>
      <button
        onClick={join}
        className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-white px-3.5 text-[13px] font-semibold text-black hover:bg-white/85"
      >
        <Play size={14} className="fill-black" />
        {canJoinStream ? "Join stream" : "Watch"}
      </button>
    </div>
  );
}
