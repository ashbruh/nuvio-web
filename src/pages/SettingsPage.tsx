import clsx from "clsx";
import { Check, ChevronRight, Download, LayoutList, LogOut, MonitorSmartphone, Puzzle, RefreshCw, Tv, Users } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router";
import { MobileHeader, PageHeader } from "@/components/AppShell";
import { Avatar, Button, Segmented, Toggle } from "@/components/ui";
import { env } from "@/env";
import { DebridSettings } from "@/features/debrid/DebridSettings";
import { getServer } from "@/lib/backend";
import { detectCapabilities } from "@/lib/playability";
import { SUBTITLE_LANGUAGE_CHOICES } from "@/features/player/subtitles";
import { useActiveProfile, useSession } from "@/stores/session";
import { PLAYER_OPTIONS, useSettings } from "@/stores/settings";
import { pullAll, useSync } from "@/stores/sync";

type InstallPrompt = Event & { prompt: () => Promise<void> };
let deferredInstall: InstallPrompt | null = null;
if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferredInstall = e as InstallPrompt;
  });
}

export default function SettingsPage() {
  const s = useSettings();
  const profile = useActiveProfile();
  const email = useSession((x) => x.email);
  const signOut = useSession((x) => x.signOut);
  const syncing = useSync((x) => x.syncing);
  const lastPullAt = useSync((x) => x.lastPullAt);
  const syncError = useSync((x) => x.error);
  const navigate = useNavigate();
  const server = getServer();
  const [canInstall, setCanInstall] = useState(Boolean(deferredInstall));
  const caps = useMemo(() => detectCapabilities(), []);

  useEffect(() => {
    const on = () => setCanInstall(true);
    window.addEventListener("beforeinstallprompt", on);
    return () => window.removeEventListener("beforeinstallprompt", on);
  }, []);

  return (
    <div className="animate-fade-in">
      <MobileHeader title="Settings" />
      <div className="hidden lg:block">
        <PageHeader title="Settings" />
      </div>
      <div className="mx-auto max-w-3xl space-y-8 px-[var(--page-x)] pb-12">
        <Section>
          <div className="flex items-center gap-4 p-4">
            {profile && <Avatar name={profile.name} url={profile.avatarUrl} color={profile.avatarColor} size={52} />}
            <div className="min-w-0 flex-1">
              <div className="truncate font-semibold">{profile?.name}</div>
              <div className="truncate text-sm text-muted">{email}</div>
            </div>
            <Button size="sm" icon={<Users size={15} />} onClick={() => navigate("/profiles")}>
              Switch
            </Button>
          </div>
        </Section>

        <Section title="Playback">
          <div className="p-4">
            <div className="mb-3 text-sm font-medium">Default player</div>
            <div className="grid gap-2 sm:grid-cols-2">
              {PLAYER_OPTIONS.map((option) => (
                <button
                  key={option.id}
                  onClick={() => s.setPlayer(option.id)}
                  className={clsx(
                    "flex items-center gap-3 rounded-2xl border px-4 py-3 text-left transition-colors",
                    s.player === option.id ? "border-accent bg-accent-soft" : "border-line hover:border-line-strong hover:bg-white/3"
                  )}
                >
                  <span
                    className={clsx(
                      "grid size-5 shrink-0 place-items-center rounded-full border-2",
                      s.player === option.id ? "border-accent bg-accent" : "border-white/25"
                    )}
                  >
                    {s.player === option.id && <Check size={12} strokeWidth={3} />}
                  </span>
                  <span className="min-w-0">
                    <span className="block text-sm font-medium">{option.label}</span>
                    <span className="block truncate text-xs text-faint">{option.platforms}</span>
                  </span>
                </button>
              ))}
            </div>
            {s.player !== "builtin" && (
              <p className="mt-3 text-xs leading-relaxed text-faint">
                External players can't report progress back, so Continue Watching won't update for streams opened there. You can still mark
                episodes as watched.
              </p>
            )}
          </div>
          <SettingRow
            title="Hide streams this browser can't play"
            description={
              <>
                Filters out torrents and streams with codecs or containers this browser can't decode (HEVC, DTS, AVI, …).
                Turns on automatically with the built-in player and off with an external one.
              </>
            }
          >
            <Toggle checked={s.hideUnplayable} onChange={(v) => s.set("hideUnplayable", v)} label="Hide unplayable streams" />
          </SettingRow>
          <SettingRow title="Auto-play next episode" description="Starts the next episode from the same source when credits roll.">
            <Toggle checked={s.autoplayNext} onChange={(v) => s.set("autoplayNext", v)} label="Auto-play next episode" />
          </SettingRow>
          <SettingRow title="Skip intro & recap" description="Shows a skip button using community timestamps from IntroDB, and AniSkip for anime.">
            <Toggle checked={s.skipIntro} onChange={(v) => s.set("skipIntro", v)} label="Skip intro" />
          </SettingRow>
        </Section>

        {env.debridEnabled && (
          <Section title="Debrid">
            <DebridSettings />
          </Section>
        )}

        <Section title="Subtitles">
          <SettingRow title="Preferred language" description="Selected automatically when available.">
            <select
              value={s.preferredSubtitleLang}
              onChange={(e) => s.set("preferredSubtitleLang", e.target.value)}
              className="h-10 max-w-[48vw] rounded-xl border border-line-strong bg-elevated px-3 text-sm outline-none"
            >
              <option value="">Off</option>
              {SUBTITLE_LANGUAGE_CHOICES.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.name}
                </option>
              ))}
            </select>
          </SettingRow>
          <div className="space-y-5 p-4">
            <div className="relative grid h-32 place-items-end overflow-hidden rounded-2xl bg-[linear-gradient(135deg,#1e293b,#0f172a_45%,#3b0764)] pb-[var(--pos)]" style={{ "--pos": `${s.subtitleStyle.position}%` } as React.CSSProperties}>
              <span
                className="mb-2 px-2 font-semibold"
                style={{
                  color: s.subtitleStyle.color,
                  fontSize: `${18 * (s.subtitleStyle.size / 100)}px`,
                  textShadow: s.subtitleStyle.background === "shadow" ? "0 0 4px #000, 0 2px 3px #000" : undefined,
                  background: s.subtitleStyle.background === "box" ? "rgb(0 0 0 / 0.72)" : undefined,
                  borderRadius: 4
                }}
              >
                This is how subtitles will look.
              </span>
            </div>
            <SliderRow label="Size" value={s.subtitleStyle.size} min={60} max={180} step={10} suffix="%" onChange={(size) => s.set("subtitleStyle", { ...s.subtitleStyle, size })} />
            <SliderRow label="Position" value={s.subtitleStyle.position} min={2} max={30} step={1} suffix="%" onChange={(position) => s.set("subtitleStyle", { ...s.subtitleStyle, position })} />
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-sm text-muted">Color</span>
              <div className="flex gap-2">
                {["#ffffff", "#ffe066", "#a5f3fc", "#bbf7d0", "#fda4af"].map((c) => (
                  <button
                    key={c}
                    aria-label={`Color ${c}`}
                    onClick={() => s.set("subtitleStyle", { ...s.subtitleStyle, color: c })}
                    className={clsx("size-8 rounded-full ring-2 ring-offset-2 ring-offset-surface transition", s.subtitleStyle.color === c ? "ring-white" : "ring-transparent")}
                    style={{ background: c }}
                  />
                ))}
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-sm text-muted">Background</span>
              <Segmented
                value={s.subtitleStyle.background}
                onChange={(background) => s.set("subtitleStyle", { ...s.subtitleStyle, background })}
                options={[
                  { value: "none", label: "None" },
                  { value: "shadow", label: "Shadow" },
                  { value: "box", label: "Box" }
                ]}
              />
            </div>
          </div>
        </Section>

        <Section title="Home & appearance">
          <LinkRow to="/settings/home" icon={<LayoutList size={18} />} title="Home layout" description="Reorder and hide rows — synced with your other Nuvio apps" />
          <LinkRow to="/addons" icon={<Puzzle size={18} />} title="Addons" description="Install, order and configure addons" className="lg:hidden" />
          <SettingRow title="Poster size">
            <Segmented
              value={s.posterSize}
              onChange={(v) => s.set("posterSize", v)}
              options={[
                { value: "compact", label: "S" },
                { value: "comfortable", label: "M" },
                { value: "large", label: "L" }
              ]}
            />
          </SettingRow>
          <SettingRow title="Reduce motion" description="Turns off animations and transitions.">
            <Toggle checked={s.reduceMotion} onChange={(v) => s.set("reduceMotion", v)} label="Reduce motion" />
          </SettingRow>
        </Section>

        <Section title="Devices">
          <LinkRow to="/link" icon={<Tv size={18} />} title="Sign in a TV" description="Enter the code shown on Nuvio for TV" />
          <LinkRow to="/party" icon={<Users size={18} />} title="Join a watch party" description="Enter a friend's party code" />
          {canInstall && (
            <button
              className="flex w-full items-center gap-4 p-4 text-left hover:bg-white/3"
              onClick={() => {
                void deferredInstall?.prompt();
                deferredInstall = null;
                setCanInstall(false);
              }}
            >
              <span className="grid size-9 place-items-center rounded-xl bg-white/6 text-muted">
                <Download size={18} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium">Install app</span>
                <span className="block text-xs text-faint">Add Nuvio to your home screen or desktop</span>
              </span>
            </button>
          )}
        </Section>

        <Section title="Sync & server">
          <SettingRow
            title={server ? new URL(server.backendUrl).host : "Server"}
            description={
              syncError
                ? `Last sync had an error: ${syncError}`
                : lastPullAt
                  ? `Synced ${new Date(lastPullAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`
                  : "Not synced yet"
            }
          >
            <Button size="sm" icon={<RefreshCw size={15} className={syncing ? "animate-spin" : ""} />} disabled={syncing} onClick={() => void pullAll()}>
              Sync now
            </Button>
          </SettingRow>
          <div className="p-4">
            <div className="mb-2 flex items-center gap-2 text-sm font-medium">
              <MonitorSmartphone size={16} className="text-muted" /> What this browser can play
            </div>
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ["H.264", true],
                  ["HEVC", caps.hevc],
                  ["AV1", caps.av1],
                  ["VP9", caps.vp9],
                  ["Dolby Vision", caps.dolbyVision],
                  ["MKV", caps.mkv],
                  ["HLS", caps.hls],
                  ["AC3", caps.ac3],
                  ["E-AC3", caps.eac3],
                  ["DTS", caps.dts],
                  ["TrueHD", caps.truehd],
                  ["FLAC", caps.flac],
                  ["Opus", caps.opus]
                ] as const
              ).map(([label, ok]) => (
                <span
                  key={label}
                  className={clsx("rounded-md px-2 py-1 text-xs font-medium", ok ? "bg-ok/12 text-ok" : "bg-white/5 text-faint line-through")}
                >
                  {label}
                </span>
              ))}
            </div>
          </div>
        </Section>

        <div className="flex flex-col items-center gap-3 pt-2">
          <Button variant="danger" icon={<LogOut size={16} />} onClick={() => void signOut()}>
            Sign out
          </Button>
          <p className="text-xs text-faint">Nuvio Web {__APP_VERSION__} · Not affiliated with Stremio</p>
        </div>
      </div>
    </div>
  );
}

function Section({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <section>
      {title && <h2 className="mb-2 px-1 text-xs font-semibold tracking-wider text-faint uppercase">{title}</h2>}
      <div className="divide-y divide-line overflow-hidden rounded-3xl border border-line bg-surface">{children}</div>
    </section>
  );
}

function SettingRow({ title, description, children }: { title: string; description?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 p-4">
      <div className="min-w-0">
        <div className="text-sm font-medium">{title}</div>
        {description && <div className="mt-0.5 text-xs leading-relaxed text-faint">{description}</div>}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

function LinkRow({ to, icon, title, description, className }: { to: string; icon: ReactNode; title: string; description?: string; className?: string }) {
  return (
    <Link to={to} className={clsx("flex items-center gap-4 p-4 transition-colors hover:bg-white/3", className)}>
      <span className="grid size-9 place-items-center rounded-xl bg-white/6 text-muted">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium">{title}</span>
        {description && <span className="block truncate text-xs text-faint">{description}</span>}
      </span>
      <ChevronRight size={18} className="text-faint" />
    </Link>
  );
}

function SliderRow({ label, value, min, max, step, suffix, onChange }: { label: string; value: number; min: number; max: number; step: number; suffix?: string; onChange: (v: number) => void }) {
  return (
    <label className="flex items-center gap-4">
      <span className="w-20 shrink-0 text-sm text-muted">{label}</span>
      <input
        type="range"
        className="range flex-1"
        min={min}
        max={max}
        step={step}
        value={value}
        style={{ "--fill": `${((value - min) / (max - min)) * 100}%` } as React.CSSProperties}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      <span className="w-12 text-right text-sm tabular-nums">
        {value}
        {suffix}
      </span>
    </label>
  );
}
