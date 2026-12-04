import clsx from "clsx";
import type Hls from "hls.js";
import {
  ArrowLeft,
  AudioLines,
  Captions,
  Check,
  ChevronRight,
  Copy,
  Gauge,
  Layers,
  ListVideo,
  Maximize,
  Minimize,
  Pause,
  PictureInPicture2,
  Play,
  RotateCcw,
  RotateCw,
  SkipForward,
  SlidersHorizontal,
  Users,
  Volume1,
  Volume2,
  VolumeX
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Navigate, useLocation, useNavigate } from "react-router";
import { titleHref } from "@/components/media";
import { Button, Spinner } from "@/components/ui";
import { toast } from "@/components/toast";
import { useInstalledAddons, useMeta, useSubtitles } from "@/hooks/addons";
import { episodeLabel, nextEpisode } from "@/hooks/continueWatching";
import { assessStream, detectCapabilities } from "@/lib/playability";
import { probeContainer } from "@/lib/sniff";
import { downloadPlaylist, loadPlayback, openExternally, rememberStream, storePlayback, type PlaybackRequest } from "@/lib/playback";
import { planStream, prepareStream } from "@/lib/debrid/plan";
import { fetchStreams, supportsStreams } from "@/lib/stremio/client";
import type { AddonStream } from "@/lib/stremio/types";
import { activeDebrid } from "@/stores/debrid";
import { PLAYER_OPTIONS, useSettings, type PlayerChoice } from "@/stores/settings";
import { COMPLETED_THRESHOLD, flushProgress, markWatched, progressKey, recordProgress, useSync } from "@/stores/sync";
import { PartyPanel } from "@/features/party/PartyPanel";
import { partyMediaKey } from "@/features/party/protocol";
import { hostSwitchMedia, isHost, useParty } from "@/features/party/party";
import { usePartySync } from "@/features/party/usePartySync";
import { activeCues, languageName, loadSubtitleFile, type Cue } from "./subtitles";
import { useSkipSegments } from "./useSkipSegments";

export default function PlayerPage() {
  const location = useLocation();
  const request = (location.state as PlaybackRequest | null) || loadPlayback();
  if (!request?.stream?.url) return <Navigate to="/" replace />;
  return <Player key={`${request.videoId}|${request.stream.url}`} request={request} />;
}

type SubtitleOption = { id: string; label: string; lang: string; url?: string; hlsIndex?: number; source: string };
type Panel = "subtitles" | "audio" | "speed" | "quality" | "party" | null;

const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
type NativeAudioTrackList = {
  length: number;
  [i: number]: { label: string; language: string; enabled: boolean };
  addEventListener?: (type: string, fn: () => void) => void;
  removeEventListener?: (type: string, fn: () => void) => void;
};
/** Safari exposes a file's audio tracks; Chrome and Firefox don't (outside HLS). */
const nativeAudioTracks = (video: HTMLVideoElement | null) =>
  (video as (HTMLVideoElement & { audioTracks?: NativeAudioTrackList }) | null)?.audioTracks ?? null;
const audioTrackLabel = (t: { name: string; lang?: string }, i: number) => {
  const language = t.lang && t.lang !== "und" ? languageName(t.lang) : "";
  const name = t.name && t.name !== language ? t.name : "";
  return [language, name].filter(Boolean).join(" · ") || `Track ${i + 1}`;
};

const isSafari = () => /^((?!chrome|android|crios|fxios).)*safari/i.test(navigator.userAgent);

function fmt(seconds: number) {
  if (!Number.isFinite(seconds) || seconds < 0) seconds = 0;
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`;
}

function Player({ request }: { request: PlaybackRequest }) {
  const navigate = useNavigate();
  const settings = useSettings();
  const containerRef = useRef<HTMLDivElement>(null);
  const [video, setVideo] = useState<HTMLVideoElement | null>(null);
  const hlsRef = useRef<Hls | null>(null);

  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [buffered, setBuffered] = useState(0);
  const [volume, setVolume] = useState(settings.defaultVolume);
  const [muted, setMuted] = useState(false);
  const [rate, setRate] = useState(1);
  const [loading, setLoading] = useState(true);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [slowStart, setSlowStart] = useState(false);
  const [controls, setControls] = useState(true);
  const [panel, setPanel] = useState<Panel>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [levels, setLevels] = useState<{ height: number; bitrate: number }[]>([]);
  const [level, setLevel] = useState(-1);
  const [audioTracks, setAudioTracks] = useState<{ name: string; lang?: string }[]>([]);
  const [audioTrack, setAudioTrack] = useState(0);
  const [hlsSubs, setHlsSubs] = useState<{ name: string; lang?: string }[]>([]);
  const [subId, setSubId] = useState<string | null>(null);
  const [cues, setCues] = useState<Cue[]>([]);
  // The subtitle whose file has been fetched (or failed), and whether the video may start:
  // it waits for the addons' subtitles and the preferred-language file, for 10 seconds at most.
  const [cuesFor, setCuesFor] = useState<string | null>(null);
  const [subsReady, setSubsReady] = useState(false);
  const [subDelay, setSubDelay] = useState(0);
  const [upNext, setUpNext] = useState<number | null>(null);
  const [upNextDismissed, setUpNextDismissed] = useState(false);
  const [seekFlash, setSeekFlash] = useState<{ dir: -1 | 1; id: number } | null>(null);

  const { type, id, videoId, season, episode, stream } = request;
  // Debrid transcodes come as HLS with an MP4 copy to fall back on.
  const [src, setSrc] = useState(stream.url!);
  const srcRef = useRef(src);
  srcRef.current = src;
  const fallbackUrl = stream.resolved?.fallbackUrl;
  const tryFallback = useCallback(() => {
    if (!fallbackUrl || srcRef.current === fallbackUrl) return false;
    setSrc(fallbackUrl);
    return true;
  }, [fallbackUrl]);
  const key = progressKey(id, season, episode);
  // Where "Open in another player" goes: the player picked in settings, else the usual apps here.
  const externalChoices: PlayerChoice[] = useMemo(() => {
    if (settings.player !== "builtin") return [settings.player];
    if (/iphone|ipad|ipod/i.test(navigator.userAgent) || (/macintosh/i.test(navigator.userAgent) && navigator.maxTouchPoints > 1)) return ["vlc", "infuse"];
    if (/android/i.test(navigator.userAgent)) return ["vlc", "justplayer"];
    return ["playlist"];
  }, [settings.player]);
  const externalLabel = (choice: PlayerChoice) =>
    choice === "playlist" ? "Open in another player" : `Open in ${PLAYER_OPTIONS.find((p) => p.id === choice)?.label ?? "another player"}`;
  const openIn = (choice: PlayerChoice) => {
    if (!stream.url) return;
    if (!openExternally(choice, stream.url, request.title)) downloadPlaylist(stream.url, request.title);
  };
  const mediaKey = partyMediaKey(type, id, season, episode);
  const { data: meta } = useMeta(type, id);
  const addons = useInstalledAddons();
  const next = useMemo(() => nextEpisode(meta, season, episode), [meta, season, episode]);
  // IntroDB needs an IMDb id; AIOMetadata titles often use tmdb:/tvdb: ids and carry the IMDb id in the meta.
  const skipId = /^(kitsu|mal):\d+/.test(id)
    ? id.split(":").slice(0, 2).join(":")
    : /^tt\d+/.test(id)
      ? id.split(":")[0]
      : meta?.imdb_id && /^tt\d+$/.test(meta.imdb_id)
        ? meta.imdb_id
        : undefined;
  const { data: segments = [] } = useSkipSegments(skipId, season, episode, settings.skipIntro);
  const party = useParty((s) => s.party);
  const sync = usePartySync(video, mediaKey, ready);

  const subtitleExtras = useMemo(
    () => ({
      filename: stream.behaviorHints?.filename,
      videoSize: stream.behaviorHints?.videoSize ? String(stream.behaviorHints.videoSize) : undefined,
      videoHash: stream.behaviorHints?.videoHash
    }),
    [stream]
  );
  const { list: addonSubs, settled: subsSettled } = useSubtitles(type, videoId, subtitleExtras);

  const subtitleOptions: SubtitleOption[] = useMemo(() => {
    const out: SubtitleOption[] = [];
    hlsSubs.forEach((t, i) => out.push({ id: `hls:${i}`, label: t.name || languageName(t.lang || ""), lang: t.lang || "", hlsIndex: i, source: "Embedded" }));
    (stream.subtitles || []).forEach((s, i) =>
      out.push({ id: `stream:${i}`, label: s.label || languageName(s.lang), lang: s.lang, url: s.url, source: stream.addonName })
    );
    const seen = new Set<string>();
    addonSubs.forEach((s) => {
      if (seen.has(s.url)) return;
      seen.add(s.url);
      out.push({ id: `addon:${s.id || s.url}`, label: languageName(s.lang), lang: s.lang, url: s.url, source: s.addonName });
    });
    return out;
  }, [hlsSubs, stream, addonSubs]);

  // ---------- source ----------
  useEffect(() => {
    if (!video || !src || !subsReady) return;
    let cancelled = false;
    let cleanupProbe = () => {};
    const url = src;
    const isHls =
      /\.m3u8(\?|$)/i.test(url) ||
      (url === stream.url && (stream.resolved ? Boolean(stream.resolved.hls) : assessStream(stream).kind === "hls"));
    setLoading(true);
    setError(null);
    const attachNative = () => {
      video.src = url;
    };
    // Safari (and Firefox) can't play MKV, and Safari never reports it: it just keeps
    // downloading. Usenet release names have no extension, so check the file itself first.
    const probe =
      !isHls && url === stream.url && /^https?:/i.test(url) && !detectCapabilities().mkv && !assessStream(stream).traits.container;
    if (probe) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 90000);
      void probeContainer(url, controller.signal).then((kind) => {
        clearTimeout(timer);
        if (cancelled) return;
        const browser = isSafari() ? "Safari" : "this browser";
        const problem =
          kind === "mkv"
            ? `This file is an MKV, which ${browser} can't play.`
            : kind === "avi"
              ? "This file is an AVI, which browsers can't play."
              : kind === "ts"
                ? `This file is an MPEG-TS, which ${browser} can't play directly.`
                : null;
        if (!problem) return attachNative();
        setError(`${problem} Open it in another player such as VLC or Infuse, or choose a stream that's an MP4.`);
        setLoading(false);
      });
      const previous = cleanupProbe;
      cleanupProbe = () => {
        previous();
        clearTimeout(timer);
        controller.abort();
      };
    } else if (isHls && !isSafari()) {
      void import("hls.js").then(({ default: HlsCtor }) => {
        if (cancelled) return;
        if (!HlsCtor.isSupported()) return attachNative();
        const hls = new HlsCtor({ enableWorker: true, backBufferLength: 60 });
        hlsRef.current = hls;
        hls.on(HlsCtor.Events.MANIFEST_PARSED, () => setLevels(hls.levels.map((l) => ({ height: l.height, bitrate: l.bitrate }))));
        hls.on(HlsCtor.Events.AUDIO_TRACKS_UPDATED, () => {
          setAudioTracks(hls.audioTracks.map((t) => ({ name: t.name, lang: t.lang })));
          setAudioTrack(Math.max(0, hls.audioTrack));
        });
        hls.on(HlsCtor.Events.SUBTITLE_TRACKS_UPDATED, () => setHlsSubs(hls.subtitleTracks.map((t) => ({ name: t.name, lang: t.lang }))));
        hls.on(HlsCtor.Events.ERROR, (_e, data) => {
          if (!data.fatal) return;
          if (data.type === HlsCtor.ErrorTypes.MEDIA_ERROR) hls.recoverMediaError();
          else if (!tryFallback()) setError(data.response?.code ? `The server answered ${data.response.code}.` : "The stream stopped responding.");
        });
        hls.loadSource(url);
        hls.attachMedia(video);
      });
    } else {
      attachNative();
    }
    return () => {
      cancelled = true;
      cleanupProbe();
      hlsRef.current?.destroy();
      hlsRef.current = null;
      video.removeAttribute("src");
      video.load();
    };
  }, [video, stream, src, tryFallback, subsReady]);

  // ---------- resume position ----------
  const startAt = useMemo(() => {
    if (request.startAt != null) return request.startAt / 1000;
    const saved = useSync.getState().progress[key];
    if (!saved || !saved.durationMs) return 0;
    const fraction = saved.positionMs / saved.durationMs;
    return fraction > 0.01 && fraction < COMPLETED_THRESHOLD ? saved.positionMs / 1000 : 0;
  }, [request.startAt, key]);

  // ---------- video events ----------
  const lastRecorded = useRef(0);
  const watchedMarked = useRef(false);
  const record = useCallback(() => {
    if (!video || !Number.isFinite(video.duration) || video.duration <= 0) return;
    recordProgress({
      contentId: id,
      contentType: type,
      videoId,
      season: season ?? null,
      episode: episode ?? null,
      positionMs: Math.trunc(video.currentTime * 1000),
      durationMs: Math.trunc(video.duration * 1000)
    });
  }, [video, id, type, videoId, season, episode]);

  useEffect(() => {
    if (!video) return;
    video.volume = volume;
    const onMeta = () => {
      setDuration(video.duration);
      if (startAt > 0 && !useParty.getState().party) {
        video.currentTime = startAt;
        toast(`Resuming from ${fmt(startAt)}`, "info", { label: "Start over", run: () => (video.currentTime = 0) });
      }
      setNativeAudio();
      void video.play().catch(() => setPlaying(false));
    };
    const setNativeAudio = () => {
      const tracks = nativeAudioTracks(video);
      if (tracks && tracks.length > 0 && !hlsRef.current) {
        const list = Array.from({ length: tracks.length }, (_, i) => ({ name: tracks[i].label, lang: tracks[i].language }));
        setAudioTracks(list);
        const enabled = Array.from({ length: tracks.length }, (_, i) => tracks[i].enabled).indexOf(true);
        setAudioTrack(enabled >= 0 ? enabled : 0);
      }
    };
    nativeAudioTracks(video)?.addEventListener?.("addtrack", setNativeAudio);
    const onTime = () => {
      setTime(video.currentTime);
      if (video.buffered.length) setBuffered(video.buffered.end(video.buffered.length - 1));
      if (Math.abs(video.currentTime - lastRecorded.current) >= 5) {
        lastRecorded.current = video.currentTime;
        record();
      }
      if (!watchedMarked.current && video.duration > 0 && video.currentTime / video.duration >= COMPLETED_THRESHOLD) {
        watchedMarked.current = true;
        void markWatched([{ contentId: id, contentType: type, title: request.title, season, episode }], true).catch(() => {});
      }
    };
    const onPlay = () => setPlaying(true);
    const onPause = () => {
      setPlaying(false);
      record();
      void flushProgress();
    };
    const onWaiting = () => setLoading(true);
    const onPlaying = () => {
      setLoading(false);
      setReady(true);
      setSlowStart(false);
    };
    const onCanPlay = () => {
      setLoading(false);
      setReady(true);
    };
    const onError = () => {
      const code = video.error?.code;
      if ((code === 2 || code === 4) && tryFallback()) return;
      setError(
        code === 4
          ? "This format isn't supported by your browser, or the link has expired."
          : code === 2
            ? "A network error interrupted the stream."
            : code === 3
              ? "The video couldn't be decoded by this browser."
              : "This stream couldn't be played."
      );
      setLoading(false);
    };
    const onRate = () => setRate(video.playbackRate);
    const onVolume = () => {
      setVolume(video.volume);
      setMuted(video.muted);
    };
    video.addEventListener("loadedmetadata", onMeta);
    video.addEventListener("durationchange", () => setDuration(video.duration));
    video.addEventListener("timeupdate", onTime);
    video.addEventListener("play", onPlay);
    video.addEventListener("pause", onPause);
    video.addEventListener("waiting", onWaiting);
    video.addEventListener("playing", onPlaying);
    video.addEventListener("canplay", onCanPlay);
    video.addEventListener("error", onError);
    video.addEventListener("ratechange", onRate);
    video.addEventListener("volumechange", onVolume);
    return () => {
      video.removeEventListener("loadedmetadata", onMeta);
      nativeAudioTracks(video)?.removeEventListener?.("addtrack", setNativeAudio);
      video.removeEventListener("timeupdate", onTime);
      video.removeEventListener("play", onPlay);
      video.removeEventListener("pause", onPause);
      video.removeEventListener("waiting", onWaiting);
      video.removeEventListener("playing", onPlaying);
      video.removeEventListener("canplay", onCanPlay);
      video.removeEventListener("error", onError);
      video.removeEventListener("ratechange", onRate);
      video.removeEventListener("volumechange", onVolume);
      record();
      void flushProgress();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [video]);

  useEffect(() => {
    rememberStream(key, request.original ?? stream);
  }, [key, stream, request.original]);

  // Slow start: after a while, say what the browser is waiting on; give up if the
  // server never sends any video (usenet and debrid links can stall on the server).
  const [loadStatus, setLoadStatus] = useState<string | null>(null);
  useEffect(() => {
    if (ready || error || !video || !subsReady) return;
    const startedAt = Date.now();
    const timer = setInterval(() => {
      const elapsed = Date.now() - startedAt;
      if (elapsed < 12000) return;
      setSlowStart(true);
      const gotData = video.readyState >= HTMLMediaElement.HAVE_METADATA || video.buffered.length > 0;
      // What the browser has so far, so a stall can be told apart from a slow server.
      const ranges = Array.from({ length: video.buffered.length }, (_, i) => `${fmt(video.buffered.start(i))}–${fmt(video.buffered.end(i))}`);
      const details = [
        `${Math.round(elapsed / 1000)}s`,
        video.readyState >= HTMLMediaElement.HAVE_METADATA
          ? `file info read${Number.isFinite(video.duration) ? ` (${fmt(video.duration)} long)` : ""}`
          : "no file info yet",
        `playing from ${fmt(video.currentTime)}`,
        ranges.length ? `buffered ${ranges.join(", ")}` : "nothing buffered",
        `state ${video.readyState}/${video.networkState}`
      ].join(" · ");
      setLoadStatus(
        (gotData
          ? "The video has started arriving but isn't ready to play yet."
          : "The server hasn't sent any video yet. Usenet and debrid links can take a while to prepare.") +
          "\n" +
          details
      );
      if (!gotData && elapsed >= 120000) {
        setError(
          "The server didn't send any video within two minutes. The file may still be preparing on the server, or it may not play in a browser. Try again later, or use another player."
        );
        setLoading(false);
        video.removeAttribute("src");
        video.load();
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [ready, error, video, src, subsReady]);

  // Host keeps the party on what is playing and shares the link.
  useEffect(() => {
    if (!party || !isHost(party) || !ready || !video) return;
    void hostSwitchMedia(
      {
        type,
        meta_id: id,
        meta_type: type,
        video_id: videoId,
        season: season ?? null,
        episode: episode ?? null,
        title: request.title,
        episode_title: request.episodeTitle ?? null,
        poster: request.poster ?? null,
        background: request.background ?? null,
        logo: request.logo ?? null,
        source: {
          filename: stream.behaviorHints?.filename ?? null,
          video_size: stream.behaviorHints?.videoSize ?? null,
          binge_group: stream.behaviorHints?.bingeGroup ?? null,
          addon_id: stream.addonId,
          name: stream.name ?? null
        }
      },
      stream,
      video.currentTime * 1000,
      video.paused
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [party?.id, party?.hostMemberId, ready]);

  // ---------- subtitles ----------
  const autoPicked = useRef(false);
  useEffect(() => {
    if (autoPicked.current || subId || !settings.preferredSubtitleLang || !subtitleOptions.length) return;
    const wanted = languageName(settings.preferredSubtitleLang);
    const match = subtitleOptions.find((o) => languageName(o.lang) === wanted);
    if (match) {
      autoPicked.current = true;
      setSubId(match.id);
    }
  }, [subtitleOptions, settings.preferredSubtitleLang, subId]);

  useEffect(() => {
    const option = subtitleOptions.find((o) => o.id === subId);
    const hls = hlsRef.current;
    if (hls) hls.subtitleTrack = option?.hlsIndex ?? -1;
    setCues([]);
    if (!option?.url) return;
    const controller = new AbortController();
    const id = subId;
    loadSubtitleFile(option.url, controller.signal)
      .then((loaded) => {
        setCues(loaded);
        setCuesFor(id);
      })
      .catch((e) => {
        if (controller.signal.aborted) return;
        setCuesFor(id);
        toast(`Couldn't load subtitles (${(e as Error).message})`, "error");
      });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subId]);

  // Start the video once subtitles are in: every addon answered, and the
  // preferred-language file (if there is one) downloaded. Never wait past 10s.
  useEffect(() => {
    if (subsReady) return;
    const timer = setTimeout(() => setSubsReady(true), 10000);
    return () => clearTimeout(timer);
  }, [subsReady]);
  useEffect(() => {
    if (subsReady || !subsSettled) return;
    const wanted = settings.preferredSubtitleLang ? languageName(settings.preferredSubtitleLang) : null;
    const preferred = wanted ? subtitleOptions.find((o) => languageName(o.lang) === wanted) : undefined;
    if (preferred && !subId) return; // the auto-pick above is choosing it (its update lands next render)
    const chosen = subtitleOptions.find((o) => o.id === subId);
    if (chosen?.url && cuesFor !== subId) return;
    setSubsReady(true);
  }, [subsReady, subsSettled, subtitleOptions, subId, cuesFor, settings.preferredSubtitleLang]);

  const visibleCues = useMemo(() => activeCues(cues, time - subDelay), [cues, time, subDelay]);

  // ---------- controls visibility ----------
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const poke = useCallback(() => {
    setControls(true);
    if (hideTimer.current) clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => {
      if (!videoRefPaused()) setControls(false);
    }, 3200);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [video]);
  const videoRefPaused = () => !video || video.paused;
  useEffect(() => {
    if (!playing) setControls(true);
    else poke();
  }, [playing, poke]);
  useEffect(() => {
    if (panel) setControls(true);
  }, [panel]);

  // ---------- actions ----------
  const togglePlay = useCallback(() => {
    if (!video) return;
    const willPause = !video.paused;
    if (!sync.act(willPause, video.currentTime * 1000, video.playbackRate)) {
      toast("The host controls playback in this party");
      return;
    }
    if (willPause) video.pause();
    else void video.play().catch(() => {});
    poke();
  }, [video, sync, poke]);

  const seekTo = useCallback(
    (seconds: number) => {
      if (!video) return;
      const target = Math.max(0, Math.min(seconds, Number.isFinite(video.duration) ? video.duration - 0.5 : seconds));
      if (!sync.act(video.paused, target * 1000, video.playbackRate)) {
        toast("The host controls playback in this party");
        return;
      }
      video.currentTime = target;
      setTime(target);
      poke();
    },
    [video, sync, poke]
  );

  const seekBy = useCallback(
    (delta: number) => {
      if (!video) return;
      seekTo(video.currentTime + delta);
      setSeekFlash({ dir: delta < 0 ? -1 : 1, id: Date.now() });
    },
    [video, seekTo]
  );

  const changeRate = (value: number) => {
    if (!video) return;
    if (!sync.act(video.paused, video.currentTime * 1000, value)) return;
    video.playbackRate = value;
  };

  const changeVolume = (value: number) => {
    if (!video) return;
    video.volume = Math.max(0, Math.min(1, value));
    video.muted = value === 0;
    settings.set("defaultVolume", video.volume);
  };

  const toggleFullscreen = useCallback(async () => {
    const el = containerRef.current;
    if (!el) return;
    if (document.fullscreenElement) {
      await document.exitFullscreen().catch(() => {});
      return;
    }
    if (el.requestFullscreen) {
      await el.requestFullscreen({ navigationUI: "hide" }).catch(() => {});
      await (screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> }).lock?.("landscape").catch(() => {});
    } else {
      (video as HTMLVideoElement & { webkitEnterFullscreen?: () => void })?.webkitEnterFullscreen?.();
    }
  }, [video]);

  useEffect(() => {
    const onChange = () => setFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  const exit = useCallback(() => {
    record();
    void flushProgress();
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0;
    if (idx > 0) navigate(-1);
    else navigate(titleHref(type, id), { replace: true });
  }, [navigate, record, type, id]);

  // ---------- next episode ----------
  const [advancing, setAdvancing] = useState(false);
  const playNext = useCallback(async () => {
    if (!next || advancing) return;
    setAdvancing(true);
    setUpNext(null);
    record();
    await flushProgress();
    const target = {
      type,
      id,
      videoId: next.id,
      season: next.season ?? null,
      episode: next.episode ?? null,
      title: request.title,
      episodeTitle: next.name || next.title,
      poster: request.poster,
      background: next.thumbnail || request.background,
      logo: request.logo
    };
    // Prefer the same release group from the same addon (bingeGroup), like the official apps.
    const sameAddon = addons.find((a) => a.manifest?.id === stream.addonId && a.manifest && supportsStreams(a.manifest, type, next.id));
    let chosen: AddonStream | null = null;
    let original: AddonStream | null = null;
    const debrid = activeDebrid();
    if (sameAddon?.manifest) {
      try {
        const list = (await fetchStreams(sameAddon.baseUrl, type, next.id)).map((s) => ({
          ...s,
          addonId: sameAddon.manifest!.id,
          addonName: sameAddon.entry.name || sameAddon.manifest!.name,
          addonLogo: sameAddon.manifest!.logo
        }));
        const group = (request.original ?? stream).behaviorHints?.bingeGroup;
        const playable = (s: AddonStream) => planStream(s, debrid).verdict !== "unplayable";
        original =
          (group && list.find((s) => s.behaviorHints?.bingeGroup === group && playable(s))) || list.find(playable) || null;
        chosen = original ? await prepareStream(original, debrid, next, "builtin") : null;
      } catch {
        chosen = null;
      }
    }
    if (chosen && original) {
      const nextRequest: PlaybackRequest = { ...target, stream: chosen, ...(chosen !== original ? { original } : {}) };
      storePlayback(nextRequest);
      navigate("/watch", { state: nextRequest, replace: true });
    } else {
      navigate(`${titleHref(type, id)}?video=${encodeURIComponent(next.id)}`, { replace: true });
    }
  }, [next, advancing, record, type, id, request, addons, stream, navigate]);

  const outro = segments.find((s) => s.type === "outro");
  useEffect(() => {
    if (!next || !settings.autoplayNext || !duration || upNext != null || advancing || upNextDismissed) return;
    const remaining = duration - time;
    const inCredits = outro ? time >= outro.start : remaining <= 25;
    if (inCredits && remaining > 1 && time > 60) setUpNext(10);
  }, [time, duration, next, settings.autoplayNext, upNext, outro, advancing, upNextDismissed]);

  useEffect(() => {
    if (upNext == null) return;
    if (upNext <= 0) {
      void playNext();
      return;
    }
    const timer = setTimeout(() => setUpNext((n) => (n == null ? null : n - 1)), 1000);
    return () => clearTimeout(timer);
  }, [upNext, playNext]);

  useEffect(() => {
    if (!video) return;
    const onEnded = () => {
      if (next && settings.autoplayNext) void playNext();
      else setControls(true);
    };
    video.addEventListener("ended", onEnded);
    return () => video.removeEventListener("ended", onEnded);
  }, [video, next, settings.autoplayNext, playNext]);

  const activeSkip = segments.find((s) => s.type !== "outro" && time >= s.start && time < s.end - 1);

  // ---------- keyboard / remote ----------
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement;
      if (target.closest("input[type=text], textarea, [data-nav-scope]")) return;
      const inControls = Boolean(target.closest("[data-player-controls]")) && controls;
      const handled = () => {
        event.preventDefault();
        event.stopPropagation();
      };
      switch (event.key) {
        case " ":
        case "k":
        case "MediaPlayPause":
          if (target.tagName === "BUTTON" && event.key === " " && inControls) return;
          handled();
          togglePlay();
          return;
        case "Enter":
          if (inControls) return;
          handled();
          if (!controls) poke();
          else togglePlay();
          return;
        case "ArrowLeft":
        case "j":
          if (inControls && event.key === "ArrowLeft") return;
          handled();
          seekBy(event.key === "j" ? -10 : -10);
          return;
        case "ArrowRight":
        case "l":
          if (inControls && event.key === "ArrowRight") return;
          handled();
          seekBy(10);
          return;
        case "ArrowUp":
          if (inControls) return;
          handled();
          poke();
          if (video) changeVolume(video.volume + 0.1);
          return;
        case "ArrowDown":
          if (inControls) return;
          handled();
          if (!controls) {
            poke();
            requestAnimationFrame(() => containerRef.current?.querySelector<HTMLElement>("[data-play-button]")?.focus());
          } else if (video) changeVolume(video.volume - 0.1);
          return;
        case "f":
          handled();
          void toggleFullscreen();
          return;
        case "m":
          handled();
          if (video) video.muted = !video.muted;
          return;
        case "c":
          handled();
          setPanel((p) => (p === "subtitles" ? null : "subtitles"));
          return;
        case "n":
        case "MediaTrackNext":
          handled();
          void playNext();
          return;
        case "s":
          if (activeSkip) {
            handled();
            seekTo(activeSkip.end);
          }
          return;
        case "Escape":
        case "Backspace":
        case "BrowserBack":
          handled();
          if (panel) setPanel(null);
          else if (document.fullscreenElement) void document.exitFullscreen();
          else exit();
          return;
      }
      if (event.keyCode === 461 || event.keyCode === 10009) {
        handled();
        if (panel) setPanel(null);
        else exit();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [video, controls, panel, togglePlay, seekBy, seekTo, toggleFullscreen, playNext, exit, activeSkip, poke]);

  // ---------- media session (lock screen / OS media keys) ----------
  useEffect(() => {
    if (!("mediaSession" in navigator)) return;
    const artwork = [request.background, request.poster].filter(Boolean).map((src) => ({ src: src! }));
    navigator.mediaSession.metadata = new MediaMetadata({
      title: season != null ? `${request.title} · S${season}E${episode}` : request.title,
      artist: request.episodeTitle || "",
      artwork
    });
    navigator.mediaSession.setActionHandler("play", () => togglePlay());
    navigator.mediaSession.setActionHandler("pause", () => togglePlay());
    navigator.mediaSession.setActionHandler("seekbackward", () => seekBy(-10));
    navigator.mediaSession.setActionHandler("seekforward", () => seekBy(10));
    navigator.mediaSession.setActionHandler("nexttrack", next ? () => void playNext() : null);
    return () => {
      navigator.mediaSession.metadata = null;
    };
  }, [request, season, episode, togglePlay, seekBy, next, playNext]);

  // ---------- touch: tap toggles controls, double-tap seeks ----------
  const lastTap = useRef<{ t: number; x: number } | null>(null);
  const tapTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onSurfacePointer = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === "mouse") {
      if (event.detail === 2) void toggleFullscreen();
      else togglePlay();
      return;
    }
    const rect = event.currentTarget.getBoundingClientRect();
    const x = (event.clientX - rect.left) / rect.width;
    const now = Date.now();
    if (lastTap.current && now - lastTap.current.t < 300) {
      if (tapTimer.current) clearTimeout(tapTimer.current);
      lastTap.current = null;
      if (x < 0.4) seekBy(-10);
      else if (x > 0.6) seekBy(10);
      else togglePlay();
      return;
    }
    lastTap.current = { t: now, x };
    tapTimer.current = setTimeout(() => {
      lastTap.current = null;
      if (controls && playing) setControls(false);
      else poke();
    }, 280);
  };

  const subtitleStyle = settings.subtitleStyle;
  const pct = duration ? (time / duration) * 100 : 0;
  const bufferedPct = duration ? (buffered / duration) * 100 : 0;
  const showUi = controls || !playing || Boolean(error);
  const hasPip = typeof document !== "undefined" && "pictureInPictureEnabled" in document && document.pictureInPictureEnabled;

  return (
    <div
      ref={containerRef}
      className={clsx("fixed inset-0 z-50 overflow-hidden bg-black select-none", !showUi && "cursor-none")}
      onPointerMove={(e) => e.pointerType === "mouse" && poke()}
    >
      <video
        ref={setVideo}
        className="absolute inset-0 size-full bg-black object-contain"
        playsInline
        preload="auto"
        poster={request.background}
      />

      {/* tap / click surface */}
      <div className="absolute inset-0" onPointerUp={onSurfacePointer} />

      {/* subtitles */}
      {visibleCues.length > 0 && (
        <div
          className="pointer-events-none absolute inset-x-0 flex flex-col items-center px-[6%] text-center transition-[bottom] duration-300"
          style={{ bottom: `${showUi ? Math.max(subtitleStyle.position, 16) : subtitleStyle.position}%` }}
        >
          {visibleCues.map((cue, i) => (
            <span
              key={i}
              className="mb-1 whitespace-pre-line leading-snug font-semibold"
              style={{
                color: subtitleStyle.color,
                fontSize: `calc(clamp(16px, 2.6vw, 44px) * ${subtitleStyle.size / 100})`,
                textShadow: subtitleStyle.background === "shadow" ? "0 0 4px #000, 0 2px 3px #000, 0 0 12px rgb(0 0 0 / 0.8)" : undefined,
                background: subtitleStyle.background === "box" ? "rgb(0 0 0 / 0.72)" : undefined,
                padding: subtitleStyle.background === "box" ? "0.1em 0.45em" : undefined,
                borderRadius: subtitleStyle.background === "box" ? "0.25em" : undefined
              }}
            >
              {cue.text}
            </span>
          ))}
        </div>
      )}

      {/* seek flash */}
      {seekFlash && (
        <div
          key={seekFlash.id}
          className={clsx(
            "animate-pop-in pointer-events-none absolute top-1/2 grid size-20 -translate-y-1/2 place-items-center rounded-full bg-black/45 text-sm font-semibold backdrop-blur",
            seekFlash.dir < 0 ? "left-[12%]" : "right-[12%]"
          )}
          onAnimationEnd={() => setTimeout(() => setSeekFlash(null), 350)}
        >
          {seekFlash.dir < 0 ? <RotateCcw size={22} /> : <RotateCw size={22} />}
          <span className="-mt-3 text-[11px]">10s</span>
        </div>
      )}

      {/* loading */}
      {loading && !error && (
        <div className="pointer-events-none absolute inset-0 grid place-items-center">
          <div className="flex flex-col items-center gap-4">
            <Spinner size={44} className="text-white" />
            {!subsReady && <span className="text-sm text-white/70">Loading subtitles…</span>}
            {slowStart && (
              <div className="pointer-events-auto flex max-w-sm flex-col items-center gap-3 px-6 text-center text-sm text-white/80">
                <span className="whitespace-pre-line">{loadStatus || "Still loading. The source may be slow."}</span>
                <div className="flex flex-wrap justify-center gap-2">
                  <Button size="sm" onClick={() => navigate(`${titleHref(type, id)}?video=${encodeURIComponent(videoId)}`, { replace: true })}>
                    Try another stream
                  </Button>
                  {stream.url &&
                    externalChoices.map((choice) => (
                      <Button key={choice} size="sm" icon={<Layers size={15} />} onClick={() => openIn(choice)}>
                        {externalLabel(choice)}
                      </Button>
                    ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* error */}
      {error && (
        <div className="absolute inset-0 grid place-items-center bg-black/70 p-6 backdrop-blur-sm">
          <div className="animate-pop-in max-w-md text-center">
            <h2 className="text-xl font-semibold">Playback failed</h2>
            <p className="mt-2 text-sm text-white/70">{error}</p>
            <div className="mt-6 flex flex-wrap justify-center gap-2">
              <Button variant="white" icon={<ListVideo size={16} />} onClick={() => navigate(`${titleHref(type, id)}?video=${encodeURIComponent(videoId)}`, { replace: true })}>
                Choose another stream
              </Button>
              {stream.url &&
                externalChoices.map((choice) => (
                  <Button key={choice} icon={<Layers size={16} />} onClick={() => openIn(choice)}>
                    {externalLabel(choice)}
                  </Button>
                ))}
              <Button
                variant="ghost"
                icon={<Copy size={16} />}
                onClick={() => void navigator.clipboard.writeText(stream.url!).then(() => toast("Link copied", "success"))}
              >
                Copy link
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* skip intro */}
      {activeSkip && !error && (
        <button
          onClick={() => seekTo(activeSkip.end)}
          className="animate-rise-in absolute right-[4%] bottom-[22%] z-10 flex items-center gap-2 rounded-xl border border-white/25 bg-black/55 px-5 py-3 text-sm font-semibold backdrop-blur-md transition hover:bg-white hover:text-black"
        >
          Skip {activeSkip.type === "recap" ? "recap" : "intro"}
          <ChevronRight size={16} />
        </button>
      )}

      {/* up next */}
      {upNext != null && next && (
        <div className="animate-rise-in absolute right-[4%] bottom-[22%] z-10 w-[min(360px,88vw)] overflow-hidden rounded-2xl border border-white/15 bg-black/70 backdrop-blur-xl">
          <div className="flex gap-3 p-3">
            {next.thumbnail && <img src={next.thumbnail} alt="" className="aspect-video w-28 rounded-lg object-cover" />}
            <div className="min-w-0 flex-1">
              <div className="text-xs text-white/60">Up next in {upNext}s</div>
              <div className="truncate text-sm font-semibold">
                {episodeLabel(next.season, next.episode)} · {next.name || next.title}
              </div>
              <div className="mt-2.5 flex gap-2">
                <Button size="sm" variant="white" onClick={() => void playNext()}>
                  Play now
                </Button>
                <Button size="sm" variant="ghost" onClick={() => {
                    setUpNext(null);
                    setUpNextDismissed(true);
                  }}>
                  Cancel
                </Button>
              </div>
            </div>
          </div>
          <div className="h-0.5 bg-white/15">
            <div className="h-full bg-accent transition-[width] duration-1000 ease-linear" style={{ width: `${((10 - upNext) / 10) * 100}%` }} />
          </div>
        </div>
      )}

      {/* chrome */}
      <div
        data-player-controls
        className={clsx("pointer-events-none absolute inset-0 transition-opacity duration-300", showUi ? "opacity-100" : "opacity-0")}
      >
        <div className="absolute inset-x-0 top-0 h-36 bg-gradient-to-b from-black/80 to-transparent" />
        <div className="absolute inset-x-0 bottom-0 h-48 bg-gradient-to-t from-black/90 to-transparent" />

        <div className="safe-top pointer-events-auto absolute inset-x-0 top-0 flex items-center gap-3 px-3 pt-3 sm:px-6 sm:pt-5">
          <CtrlButton label="Back" onClick={exit} disabled={!showUi}>
            <ArrowLeft size={22} />
          </CtrlButton>
          <div className="min-w-0 flex-1">
            <div className="truncate text-[15px] font-semibold sm:text-lg">{request.title}</div>
            {season != null && (
              <div className="truncate text-xs text-white/70 sm:text-sm">
                {episodeLabel(season, episode)}
                {request.episodeTitle ? ` · ${request.episodeTitle}` : ""}
              </div>
            )}
          </div>
          <CtrlButton label="Watch together" onClick={() => setPanel(panel === "party" ? null : "party")} active={Boolean(party)} disabled={!showUi}>
            <Users size={20} />
            {party && <span className="absolute -top-0.5 -right-0.5 size-2.5 rounded-full bg-ok ring-2 ring-black" />}
          </CtrlButton>
        </div>

        {/* center play (touch) */}
        <div className="pointer-events-none absolute inset-0 grid place-items-center">
          {!loading && !error && (
            <div className="pointer-events-auto flex items-center gap-10 [@media(hover:hover)]:hidden">
              <CtrlButton label="Back 10 seconds" onClick={() => seekBy(-10)} big disabled={!showUi}>
                <RotateCcw size={26} />
              </CtrlButton>
              <CtrlButton label={playing ? "Pause" : "Play"} onClick={togglePlay} big disabled={!showUi}>
                {playing ? <Pause size={34} className="fill-white" /> : <Play size={34} className="ml-1 fill-white" />}
              </CtrlButton>
              <CtrlButton label="Forward 10 seconds" onClick={() => seekBy(10)} big disabled={!showUi}>
                <RotateCw size={26} />
              </CtrlButton>
            </div>
          )}
        </div>

        <div className="safe-bottom pointer-events-auto absolute inset-x-0 bottom-0 px-3 pb-3 sm:px-6 sm:pb-5">
          <SeekBar
            value={pct}
            buffered={bufferedPct}
            duration={duration}
            segments={segments.map((s) => ({ from: (s.start / (duration || 1)) * 100, to: (s.end / (duration || 1)) * 100 }))}
            onSeek={(fraction) => seekTo(fraction * duration)}
            disabled={!showUi}
          />
          <div className="mt-1 flex items-center gap-1 sm:gap-2">
            <CtrlButton label={playing ? "Pause (k)" : "Play (k)"} onClick={togglePlay} data-play-button disabled={!showUi}>
              {playing ? <Pause size={22} className="fill-white" /> : <Play size={22} className="fill-white" />}
            </CtrlButton>
            <CtrlButton label="Back 10s (←)" onClick={() => seekBy(-10)} className="hidden sm:grid" disabled={!showUi}>
              <RotateCcw size={20} />
            </CtrlButton>
            <CtrlButton label="Forward 10s (→)" onClick={() => seekBy(10)} className="hidden sm:grid" disabled={!showUi}>
              <RotateCw size={20} />
            </CtrlButton>
            <div className="group/vol hidden items-center sm:flex">
              <CtrlButton label="Mute (m)" onClick={() => video && (video.muted = !video.muted)} disabled={!showUi}>
                {muted || volume === 0 ? <VolumeX size={20} /> : volume < 0.5 ? <Volume1 size={20} /> : <Volume2 size={20} />}
              </CtrlButton>
              <input
                type="range"
                className="range w-0 opacity-0 transition-all duration-200 group-hover/vol:w-24 group-hover/vol:opacity-100 focus:w-24 focus:opacity-100"
                min={0}
                max={1}
                step={0.05}
                value={muted ? 0 : volume}
                style={{ "--fill": `${(muted ? 0 : volume) * 100}%` } as React.CSSProperties}
                onChange={(e) => changeVolume(Number(e.target.value))}
                aria-label="Volume"
                tabIndex={showUi ? 0 : -1}
              />
            </div>
            <span className="ml-1 text-xs font-medium text-white/85 tabular-nums sm:text-sm">
              {fmt(time)} <span className="text-white/45">/ {fmt(duration)}</span>
            </span>
            <div className="flex-1" />
            {next && (
              <CtrlButton label="Next episode (n)" onClick={() => void playNext()} disabled={!showUi || advancing}>
                {advancing ? <Spinner size={18} /> : <SkipForward size={20} />}
              </CtrlButton>
            )}
            <CtrlButton label="Subtitles (c)" onClick={() => setPanel(panel === "subtitles" ? null : "subtitles")} active={Boolean(subId)} disabled={!showUi}>
              <Captions size={21} />
            </CtrlButton>
            <CtrlButton label="Audio" onClick={() => setPanel(panel === "audio" ? null : "audio")} active={audioTracks.length > 1 && audioTrack > 0} disabled={!showUi}>
              <AudioLines size={20} />
            </CtrlButton>
            {levels.length > 1 && (
              <CtrlButton label="Quality" onClick={() => setPanel(panel === "quality" ? null : "quality")} active={level !== -1} disabled={!showUi}>
                <SlidersHorizontal size={19} />
              </CtrlButton>
            )}
            <CtrlButton label="Playback speed" onClick={() => setPanel(panel === "speed" ? null : "speed")} active={rate !== 1} disabled={!showUi}>
              <Gauge size={20} />
            </CtrlButton>
            {hasPip && (
              <CtrlButton
                label="Picture in picture"
                className="hidden sm:grid"
                onClick={() => {
                  if (document.pictureInPictureElement) void document.exitPictureInPicture();
                  else void video?.requestPictureInPicture().catch(() => {});
                }}
                disabled={!showUi}
              >
                <PictureInPicture2 size={20} />
              </CtrlButton>
            )}
            <CtrlButton label="Fullscreen (f)" onClick={() => void toggleFullscreen()} disabled={!showUi}>
              {fullscreen ? <Minimize size={20} /> : <Maximize size={20} />}
            </CtrlButton>
          </div>
        </div>
      </div>

      {/* panels */}
      {panel && panel !== "party" && (
        <div className="absolute inset-0 z-20" onPointerUp={() => setPanel(null)}>
          <div
            className="animate-pop-in thin-scrollbar absolute right-3 bottom-24 max-h-[60vh] w-[min(340px,calc(100vw-24px))] overflow-y-auto rounded-2xl border border-white/12 bg-[#101018]/95 p-2 shadow-2xl backdrop-blur-xl sm:right-6"
            onPointerUp={(e) => e.stopPropagation()}
            data-nav-scope
          >
            {panel === "subtitles" && (
              <>
                <PanelTitle>Subtitles</PanelTitle>
                <PanelOption active={!subId} onClick={() => setSubId(null)}>
                  Off
                </PanelOption>
                {subtitleOptions.map((o) => (
                  <PanelOption key={o.id} active={subId === o.id} onClick={() => setSubId(o.id)} hint={o.source}>
                    {o.label}
                  </PanelOption>
                ))}
                {subtitleOptions.length === 0 && <p className="px-3 py-2 text-xs text-white/50">No subtitles found from your addons.</p>}
                {subId && (
                  <div className="mt-2 flex items-center justify-between border-t border-white/10 px-3 pt-3 pb-1 text-xs text-white/70">
                    Sync
                    <div className="flex items-center gap-2">
                      <button className="rounded-full bg-white/10 px-2.5 py-1 hover:bg-white/20" onClick={() => setSubDelay((d) => d - 0.25)}>
                        −0.25s
                      </button>
                      <span className="w-12 text-center tabular-nums">{subDelay > 0 ? "+" : ""}{subDelay.toFixed(2)}</span>
                      <button className="rounded-full bg-white/10 px-2.5 py-1 hover:bg-white/20" onClick={() => setSubDelay((d) => d + 0.25)}>
                        +0.25s
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}
            {panel === "speed" && (
              <>
                <PanelTitle>Playback speed</PanelTitle>
                {SPEEDS.map((s) => (
                  <PanelOption key={s} active={rate === s} onClick={() => changeRate(s)}>
                    {s === 1 ? "Normal" : `${s}×`}
                  </PanelOption>
                ))}
              </>
            )}
            {panel === "audio" && (
              <>
                <PanelTitle>Audio</PanelTitle>
                {audioTracks.length > 0 ? (
                  <>
                    {audioTracks.map((t, i) => (
                      <PanelOption
                        key={i}
                        active={audioTrack === i}
                        onClick={() => {
                          setAudioTrack(i);
                          if (hlsRef.current) hlsRef.current.audioTrack = i;
                          else {
                            const tracks = nativeAudioTracks(video);
                            if (tracks) for (let n = 0; n < tracks.length; n += 1) tracks[n].enabled = n === i;
                          }
                        }}
                      >
                        {audioTrackLabel(t, i)}
                      </PanelOption>
                    ))}
                  </>
                ) : (
                  <div className="space-y-3 px-3 py-2 text-xs leading-relaxed text-white/60">
                    <p>
                      {!ready
                        ? "Audio tracks appear once the video loads."
                        : nativeAudioTracks(video)
                          ? "This video has a single audio track."
                          : "This browser can't list or switch the audio tracks inside this file, so it plays the default one. To pick another language, open it in another player."}
                    </p>
                    {ready && !nativeAudioTracks(video) && stream.url && (
                      <div className="flex flex-wrap gap-2">
                        {externalChoices.map((choice) => (
                          <Button key={choice} size="sm" icon={<Layers size={15} />} onClick={() => openIn(choice)}>
                            {externalLabel(choice)}
                          </Button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
            {panel === "quality" && (
              <>
                {levels.length > 1 && (
                  <>
                    <PanelTitle>Quality</PanelTitle>
                    <PanelOption
                      active={level === -1}
                      onClick={() => {
                        setLevel(-1);
                        if (hlsRef.current) hlsRef.current.currentLevel = -1;
                      }}
                    >
                      Auto
                    </PanelOption>
                    {levels
                      .map((l, i) => ({ ...l, i }))
                      .sort((a, b) => b.height - a.height)
                      .map((l) => (
                        <PanelOption
                          key={l.i}
                          active={level === l.i}
                          hint={`${(l.bitrate / 1e6).toFixed(1)} Mbps`}
                          onClick={() => {
                            setLevel(l.i);
                            if (hlsRef.current) hlsRef.current.currentLevel = l.i;
                          }}
                        >
                          {l.height ? `${l.height}p` : `Level ${l.i + 1}`}
                        </PanelOption>
                      ))}
                  </>
                )}
              </>
            )}
          </div>
        </div>
      )}
      {panel === "party" && <PartyPanel request={request} video={video} onClose={() => setPanel(null)} />}
    </div>
  );
}

function CtrlButton({
  label,
  children,
  onClick,
  active,
  big,
  className,
  disabled,
  ...rest
}: {
  label: string;
  children: ReactNode;
  onClick: () => void;
  active?: boolean;
  big?: boolean;
  className?: string;
  disabled?: boolean;
  "data-play-button"?: boolean;
}) {
  return (
    <button
      aria-label={label}
      title={label}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      onPointerUp={(e) => e.stopPropagation()}
      tabIndex={disabled ? -1 : 0}
      className={clsx(
        "relative grid shrink-0 place-items-center rounded-full text-white transition hover:bg-white/15 active:scale-90",
        big ? "size-16 bg-black/35 backdrop-blur" : "size-10 sm:size-11",
        active && "text-accent-strong",
        className
      )}
      {...rest}
    >
      {children}
    </button>
  );
}

function SeekBar({
  value,
  buffered,
  duration,
  segments,
  onSeek,
  disabled
}: {
  value: number;
  buffered: number;
  duration: number;
  segments: { from: number; to: number }[];
  onSeek: (fraction: number) => void;
  disabled?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<number | null>(null);
  const [drag, setDrag] = useState<number | null>(null);
  const fractionAt = (clientX: number) => {
    const rect = ref.current!.getBoundingClientRect();
    return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
  };
  const shown = drag != null ? drag * 100 : value;
  return (
    <div
      ref={ref}
      role="slider"
      aria-label="Seek"
      aria-valuemin={0}
      aria-valuemax={Math.round(duration)}
      aria-valuenow={Math.round((value / 100) * duration)}
      tabIndex={disabled ? -1 : 0}
      className="group/seek relative flex h-6 cursor-pointer touch-none items-center"
      onPointerDown={(e) => {
        e.stopPropagation();
        (e.target as HTMLElement).setPointerCapture(e.pointerId);
        setDrag(fractionAt(e.clientX));
      }}
      onPointerMove={(e) => {
        const f = fractionAt(e.clientX);
        if (e.pointerType === "mouse") setHover(f);
        if (drag != null) setDrag(f);
      }}
      onPointerLeave={() => setHover(null)}
      onPointerUp={(e) => {
        e.stopPropagation();
        if (drag != null) onSeek(fractionAt(e.clientX));
        setDrag(null);
      }}
    >
      <div className="relative h-1 w-full overflow-hidden rounded-full bg-white/25 transition-[height] group-hover/seek:h-1.5">
        <div className="absolute inset-y-0 left-0 bg-white/35" style={{ width: `${buffered}%` }} />
        {segments.map((s, i) => (
          <div key={i} className="absolute inset-y-0 bg-white/30" style={{ left: `${s.from}%`, width: `${s.to - s.from}%` }} />
        ))}
        <div className="absolute inset-y-0 left-0 bg-accent" style={{ width: `${shown}%` }} />
      </div>
      <div
        className="absolute size-3.5 -translate-x-1/2 rounded-full bg-white shadow transition-transform group-hover/seek:scale-110"
        style={{ left: `${shown}%` }}
      />
      {hover != null && duration > 0 && (
        <div
          className="pointer-events-none absolute -top-8 -translate-x-1/2 rounded-md bg-black/80 px-2 py-0.5 text-xs font-medium tabular-nums"
          style={{ left: `${hover * 100}%` }}
        >
          {fmt(hover * duration)}
        </div>
      )}
    </div>
  );
}

function PanelTitle({ children }: { children: ReactNode }) {
  return <div className="px-3 pt-2 pb-1.5 text-[11px] font-semibold tracking-wider text-white/45 uppercase">{children}</div>;
}

function PanelOption({ active, children, hint, onClick }: { active?: boolean; children: ReactNode; hint?: string; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className={clsx("flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm transition-colors hover:bg-white/8", active && "text-white")}
    >
      <span className="grid size-4 place-items-center">{active && <Check size={16} className="text-accent-strong" />}</span>
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {hint && <span className="max-w-[45%] truncate text-xs text-white/40">{hint}</span>}
    </button>
  );
}
