import { Users } from "lucide-react";
import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router";
import { PageHeader } from "@/components/AppShell";
import { Artwork, titleHref } from "@/components/media";
import { Avatar, Button, Spinner } from "@/components/ui";
import { joinParty, previewParty, useParty } from "./party";
import { formatPartyCode, isValidPartyCode, normalizePartyCode, partyErrorMessage, type PartyPreview } from "./protocol";

export default function PartyJoinPage() {
  const params = useParams();
  const navigate = useNavigate();
  const [code, setCode] = useState(params.code ? normalizePartyCode(params.code) : "");
  const [preview, setPreview] = useState<PartyPreview | null>(null);
  const [loading, setLoading] = useState(false);
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const active = useParty((s) => s.party);

  useEffect(() => {
    setPreview(null);
    setError(null);
    if (!isValidPartyCode(code)) return;
    let cancelled = false;
    setLoading(true);
    previewParty(code)
      .then((p) => {
        if (cancelled) return;
        if (p.error) setError(partyErrorMessage(p.error));
        else setPreview(p);
      })
      .catch((e) => !cancelled && setError(e instanceof Error ? e.message : String(e)))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [code]);

  const join = async () => {
    setJoining(true);
    setError(null);
    try {
      const party = await joinParty(code);
      const media = party.media;
      navigate(`${titleHref(media.meta_type, media.meta_id)}?video=${encodeURIComponent(media.video_id || media.meta_id)}`, { replace: true });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setJoining(false);
    }
  };

  const full = preview && preview.max_members > 0 && preview.members >= preview.max_members;

  return (
    <div className="animate-fade-in">
      <PageHeader title="Join a watch party" subtitle="Enter the 6-character code your friend shared." />
      <div className="max-w-md px-[var(--page-x)]">
        <input
          value={formatPartyCode(code)}
          onChange={(e) => setCode(normalizePartyCode(e.target.value).slice(0, 6))}
          placeholder="ABC 123"
          autoFocus={!params.code}
          autoCapitalize="characters"
          autoComplete="off"
          spellCheck={false}
          className="h-16 w-full rounded-2xl border border-line-strong bg-white/5 text-center font-mono text-3xl font-bold tracking-[0.3em] uppercase outline-none placeholder:text-faint/60 focus:border-accent"
        />
        {loading && (
          <div className="mt-6 flex justify-center text-muted">
            <Spinner />
          </div>
        )}
        {error && <p className="mt-4 text-center text-sm text-danger">{error}</p>}
        {preview?.media && (
          <div className="animate-rise-in mt-6 overflow-hidden rounded-3xl border border-line bg-surface">
            <div className="relative aspect-video">
              <Artwork src={preview.media.background || preview.media.poster} alt={preview.media.title} className="absolute inset-0" />
              <div className="absolute inset-0 bg-gradient-to-t from-surface to-transparent" />
            </div>
            <div className="-mt-10 p-5">
              <div className="relative text-lg font-semibold">{preview.media.title}</div>
              {preview.media.season != null && (
                <div className="text-sm text-muted">
                  S{preview.media.season} · E{preview.media.episode}
                  {preview.media.episode_title ? ` · ${preview.media.episode_title}` : ""}
                </div>
              )}
              {preview.host && (
                <div className="mt-4 flex items-center gap-2 text-sm text-muted">
                  <Avatar name={preview.host.display_name} url={preview.host.avatar_url} color={preview.host.avatar_color ?? undefined} size={24} />
                  Hosted by <span className="text-fg">{preview.host.display_name}</span>
                  <span className="ml-auto inline-flex items-center gap-1">
                    <Users size={14} /> {preview.members}/{preview.max_members}
                  </span>
                </div>
              )}
              <Button variant="primary" className="mt-5 w-full" loading={joining} disabled={Boolean(full) || Boolean(active && active.code === code)} onClick={() => void join()}>
                {full ? "Party is full" : active?.code === code ? "You're in this party" : "Join party"}
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
