import { useQuery } from "@tanstack/react-query";
import clsx from "clsx";
import { AlertTriangle, Copy, ExternalLink, EyeOff, History, MonitorPlay, MoreHorizontal, Play, Sparkles, Zap } from "lucide-react";
import { useMemo, useState } from "react";
import { useNavigate } from "react-router";
import { Chip, IconButton, Sheet, Spinner, Toggle } from "@/components/ui";
import { toast } from "@/components/toast";
import { useStreams } from "@/hooks/addons";
import { checkCached, DebridError } from "@/lib/debrid/client";
import { planStream, prepareStream, streamInfoHash, type StreamPlan } from "@/lib/debrid/plan";
import { debridProvider } from "@/lib/debrid/providers";
import { formatBytes } from "@/lib/playability";
import { lastStream, openExternally, rememberStream, storePlayback, type PlaybackRequest } from "@/lib/playback";
import type { AddonStream } from "@/lib/stremio/types";
import { useActiveDebrid } from "@/stores/debrid";
import { PLAYER_OPTIONS, useSettings } from "@/stores/settings";
import { progressKey } from "@/stores/sync";

export type StreamTarget = Omit<PlaybackRequest, "stream">;

type Assessed = { stream: AddonStream; play: StreamPlan; index: number };

export function StreamsSheet({ target, onClose }: { target: StreamTarget | null; onClose: () => void }) {
  return (
    <Sheet
      open={Boolean(target)}
      onClose={onClose}
      wide
      title={
        target ? (
          <span>
            {target.title}
            {target.season != null && target.episode != null && (
              <span className="ml-2 font-normal text-muted">
                S{target.season} · E{target.episode}
              </span>
            )}
          </span>
        ) : (
          ""
        )
      }
    >
      {target && <StreamsList target={target} onClose={onClose} />}
    </Sheet>
  );
}

function StreamsList({ target, onClose }: { target: StreamTarget; onClose: () => void }) {
  const { groups, loading } = useStreams(target.type, target.videoId, target.id);
  const player = useSettings((s) => s.player);
  const hideUnplayable = useSettings((s) => s.hideUnplayable);
  const setSetting = useSettings((s) => s.set);
  const [addonFilter, setAddonFilter] = useState<string>("all");
  const [showMenu, setShowMenu] = useState<string | null>(null);
  const [resolving, setResolving] = useState<string | null>(null);
  const navigate = useNavigate();
  const key = progressKey(target.id, target.season, target.episode);
  const previous = lastStream(key);
  const debrid = useActiveDebrid();
  const provider = debridProvider(debrid?.service);

  // Ask the debrid service which torrent results it already has (TorBox / Premiumize).
  const torrentHashes = useMemo(
    () =>
      [...new Set(groups.flatMap((g) => g.streams.filter((s) => !s.url || s.url.startsWith("magnet:")).map(streamInfoHash)))]
        .filter((h): h is string => Boolean(h))
        .sort(),
    [groups]
  );
  const { data: cached = {} } = useQuery({
    queryKey: ["debrid-cache", debrid?.service, debrid?.apiKey, torrentHashes],
    enabled: Boolean(debrid && provider?.cacheCheck && torrentHashes.length),
    staleTime: 5 * 60 * 1000,
    retry: 0,
    queryFn: () => checkCached(debrid!.service, debrid!.apiKey, torrentHashes)
  });

  const assessed = useMemo(
    () =>
      groups.map((group) => ({
        ...group,
        items: group.streams.map<Assessed>((stream, index) => ({ stream, play: planStream(stream, debrid, cached), index }))
      })),
    [groups, debrid, cached]
  );

  const totalHidden = hideUnplayable
    ? assessed.reduce((n, g) => n + g.items.filter((i) => i.play.verdict === "unplayable").length, 0)
    : 0;
  const visibleGroups = assessed
    .filter((g) => addonFilter === "all" || g.addon.baseUrl === addonFilter)
    .map((g) => ({
      ...g,
      items: hideUnplayable ? g.items.filter((i) => i.play.verdict !== "unplayable") : g.items
    }));
  const visibleCount = visibleGroups.reduce((n, g) => n + g.items.length, 0);

  const play = async (original: AddonStream, how: "default" | "builtin" | "external", rowId = "resume") => {
    if (resolving) return;
    const external = how === "external" || (how === "default" && player !== "builtin");
    let stream = original;
    if (planStream(original, debrid).debrid) {
      setResolving(rowId);
      try {
        stream = await prepareStream(original, debrid, target, external ? "external" : "builtin");
      } catch (error) {
        toast(error instanceof DebridError ? error.message : "Your debrid service couldn't open this stream.", "error");
        return;
      } finally {
        setResolving(null);
      }
    }
    // Remember the addon's stream, not the short-lived debrid link.
    rememberStream(key, original);
    if (external) {
      if (!stream.url) {
        toast("This stream has no direct link to open.", "error");
        return;
      }
      const choice = player === "builtin" ? "playlist" : player;
      openExternally(choice, stream.url, target.title);
      if (choice !== "playlist") toast(`Opening in ${PLAYER_OPTIONS.find((p) => p.id === choice)?.label}…`);
      return;
    }
    if (!stream.url) {
      toast("This stream can't be played in the browser.", "error");
      return;
    }
    const request: PlaybackRequest = { ...target, stream, ...(stream !== original ? { original } : {}) };
    storePlayback(request);
    onClose();
    navigate("/watch", { state: request });
  };

  const copy = async (stream: AddonStream) => {
    if (!stream.url || stream.url.startsWith("magnet:")) return;
    await navigator.clipboard.writeText(stream.url).then(
      () => toast("Link copied", "success"),
      () => toast("Couldn't copy the link", "error")
    );
  };

  return (
    <div className="pt-1">
      {/* filters */}
      <div className="no-scrollbar -mx-5 flex gap-2 overflow-x-auto px-5 pb-3 sm:-mx-6 sm:px-6">
        <Chip active={addonFilter === "all"} onClick={() => setAddonFilter("all")}>
          All
        </Chip>
        {assessed.map((g) => (
          <Chip key={g.addon.baseUrl} active={addonFilter === g.addon.baseUrl} onClick={() => setAddonFilter(g.addon.baseUrl)}>
            <span className="inline-flex items-center gap-1.5">
              {g.addon.entry.name || g.addon.manifest?.name}
              {g.loading ? <Spinner size={12} /> : <span className="opacity-60">{g.streams.length}</span>}
            </span>
          </Chip>
        ))}
      </div>

      <div className="mb-4 flex items-center justify-between gap-4 rounded-2xl bg-white/4 px-4 py-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-sm font-medium">
            <EyeOff size={16} className="shrink-0 text-muted" />
            Hide streams this browser can't play
          </div>
          <div className="mt-0.5 text-xs text-faint">
            {hideUnplayable
              ? totalHidden
                ? `${totalHidden} hidden (${debrid ? "uncached torrents" : "torrents"}, unsupported codecs or containers)`
                : "Nothing hidden for this title"
              : player === "builtin"
                ? "Showing everything, including streams that may fail"
                : "Off because you use an external player"}
          </div>
        </div>
        <Toggle checked={hideUnplayable} onChange={(v) => setSetting("hideUnplayable", v)} label="Hide unplayable streams" />
      </div>

      {previous && (previous.stream.url || planStream(previous.stream, debrid).debrid) && (
        <button
          onClick={() => void play(previous.stream, "default")}
          className="mb-4 flex w-full items-center gap-3 rounded-2xl border border-accent/40 bg-accent-soft px-4 py-3 text-left transition hover:bg-accent/25"
        >
          <History size={18} className="shrink-0 text-accent-strong" />
          <div className="min-w-0 flex-1">
            <div className="text-sm font-semibold">Resume with your last source</div>
            <div className="truncate text-xs text-muted">
              {previous.stream.addonName} · {(previous.stream.title || previous.stream.description || previous.stream.name || "").split("\n")[0]}
            </div>
          </div>
          {resolving === "resume" ? <Spinner size={18} className="shrink-0" /> : <Play size={18} className="shrink-0 fill-current" />}
        </button>
      )}

      {visibleGroups.map((group) =>
        group.items.length === 0 && !group.loading && !group.error ? null : (
          <section key={group.addon.baseUrl} className="mb-5">
            <div className="mb-2 flex items-center gap-2 px-1">
              {group.addon.manifest?.logo && <img src={group.addon.manifest.logo} alt="" className="size-5 rounded" />}
              <h3 className="text-xs font-semibold tracking-wide text-faint uppercase">
                {group.addon.entry.name || group.addon.manifest?.name}
              </h3>
              {group.loading && <Spinner size={12} className="text-faint" />}
              {group.error && <span className="text-xs text-danger/80">· failed to load</span>}
            </div>
            <ul className="space-y-1.5">
              {group.items.map(({ stream, play: verdict, index }) => {
                const id = `${group.addon.baseUrl}#${index}`;
                const lines = (stream.title || stream.description || "").split("\n").filter(Boolean);
                const nameLines = (stream.name || "").split("\n").filter(Boolean);
                const t = verdict.traits;
                return (
                  <li key={id} className="relative">
                    <div
                      className={clsx(
                        "group flex items-stretch gap-1 rounded-2xl bg-white/[0.035] ring-1 ring-transparent transition hover:bg-white/[0.07] hover:ring-line focus-within:ring-white/30",
                        verdict.verdict === "unplayable" && player === "builtin" && "opacity-60"
                      )}
                    >
                      <button
                        onClick={() => void play(stream, "default", id)}
                        aria-busy={resolving === id}
                        className="flex min-w-0 flex-1 items-start gap-3 rounded-2xl p-3 text-left"
                      >
                        <div className="w-[72px] shrink-0 pt-0.5 sm:w-[88px]">
                          <div className="text-[13px] leading-tight font-bold whitespace-pre-line">{nameLines.join("\n") || group.addon.manifest?.name}</div>
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="line-clamp-3 text-[13px] leading-snug whitespace-pre-line text-fg/85">
                            {lines.join("\n") || stream.behaviorHints?.filename || "Stream"}
                          </div>
                          <div className="mt-2 flex flex-wrap gap-1.5">
                            {t.resolution && <Badge>{t.resolution}</Badge>}
                            {t.hdr && <Badge tone="accent">{t.dolbyVision ? "Dolby Vision" : "HDR"}</Badge>}
                            {t.video && t.video !== "h264" && <Badge>{t.video.toUpperCase()}</Badge>}
                            {t.sizeBytes ? <Badge>{formatBytes(t.sizeBytes)}</Badge> : null}
                            {(t.cached || verdict.debrid?.cached) && (
                              <Badge tone="ok">
                                <Zap size={10} className="fill-current" /> Cached
                              </Badge>
                            )}
                            {verdict.debrid && verdict.debrid.mode === "torrent" && verdict.verdict !== "unplayable" && (
                              <Badge tone="accent">via {provider?.name}</Badge>
                            )}
                            {verdict.debrid?.mode === "transcode" && player === "builtin" && (
                              <Badge tone="accent">
                                <Sparkles size={10} /> {provider?.short} browser version
                              </Badge>
                            )}
                            {player === "builtin" && verdict.verdict === "unplayable" && (
                              <Badge tone="warn">
                                <AlertTriangle size={10} /> {verdict.reason}
                              </Badge>
                            )}
                            {player === "builtin" && verdict.verdict === "maybe" && <Badge>Unverified format</Badge>}
                          </div>
                        </div>
                      </button>
                      {resolving === id && <Spinner size={18} className="my-auto shrink-0 text-muted" />}
                      <IconButton
                        label="More options"
                        size="sm"
                        className="my-3 mr-2"
                        onClick={() => setShowMenu(showMenu === id ? null : id)}
                      >
                        <MoreHorizontal size={18} />
                      </IconButton>
                    </div>
                    {showMenu === id && (
                      <div className="animate-pop-in mt-1.5 flex flex-wrap gap-2 px-1">
                        {player === "builtin" ? (
                          <MenuButton icon={<ExternalLink size={14} />} onClick={() => void play(stream, "external", id)}>
                            Download .m3u for another player
                          </MenuButton>
                        ) : (
                          <MenuButton icon={<MonitorPlay size={14} />} onClick={() => void play(stream, "builtin", id)}>
                            Play in browser
                          </MenuButton>
                        )}
                        {stream.url && !stream.url.startsWith("magnet:") && (
                          <MenuButton icon={<Copy size={14} />} onClick={() => void copy(stream)}>
                            Copy link
                          </MenuButton>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        )
      )}

      {loading && visibleCount === 0 && (
        <div className="flex flex-col items-center gap-3 py-14 text-sm text-muted">
          <Spinner />
          Asking your addons for streams…
        </div>
      )}
      {!loading && visibleCount === 0 && (
        <div className="py-12 text-center text-sm text-muted">
          {groups.length === 0 ? (
            "None of your addons provide streams for this title."
          ) : totalHidden > 0 ? (
            <>
              No browser-playable streams found.{" "}
              <button className="font-semibold text-fg underline underline-offset-4" onClick={() => setSetting("hideUnplayable", false)}>
                Show all {totalHidden}
              </button>
            </>
          ) : (
            "No streams found."
          )}
        </div>
      )}
    </div>
  );
}

function Badge({ children, tone }: { children: React.ReactNode; tone?: "accent" | "ok" | "warn" }) {
  return (
    <span
      className={clsx(
        "inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10.5px] font-semibold tracking-wide",
        !tone && "bg-white/8 text-muted",
        tone === "accent" && "bg-accent-soft text-accent-strong",
        tone === "ok" && "bg-ok/15 text-ok",
        tone === "warn" && "bg-warn/15 text-warn"
      )}
    >
      {children}
    </span>
  );
}

function MenuButton({ icon, children, onClick }: { icon: React.ReactNode; children: React.ReactNode; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className="inline-flex h-8 items-center gap-1.5 rounded-full bg-white/8 px-3 text-xs font-medium text-fg/90 hover:bg-white/14"
    >
      {icon}
      {children}
    </button>
  );
}
