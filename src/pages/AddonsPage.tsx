import clsx from "clsx";
import { useQuery } from "@tanstack/react-query";
import { AlertCircle, ArrowDown, ArrowUp, Copy, Link2, Lock, Plus, Puzzle, Settings2, Trash2 } from "lucide-react";
import { useState } from "react";
import { MobileHeader, PageHeader } from "@/components/AppShell";
import { Button, EmptyState, IconButton, Sheet, Spinner, Toggle } from "@/components/ui";
import { toast, toastError } from "@/components/toast";
import { typeLabel, useInstalledAddons, type InstalledAddon } from "@/hooks/addons";
import { addonBaseUrl, fetchManifest, normalizeManifestUrl } from "@/lib/stremio/client";
import { saveAddons, useSync } from "@/stores/sync";

const SUGGESTED = [
  { name: "Cinemeta", url: "https://v3-cinemeta.strem.io/manifest.json", blurb: "Movie & series catalogs and metadata" },
  { name: "OpenSubtitles v3", url: "https://opensubtitles-v3.strem.io/manifest.json", blurb: "Subtitles in dozens of languages" }
];

export default function AddonsPage() {
  const addons = useInstalledAddons(true);
  const entries = useSync((s) => s.addons);
  const readOnly = useSync((s) => s.addonsReadOnly);
  const [installOpen, setInstallOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState<InstalledAddon | null>(null);

  const commit = async (next: typeof entries, message?: string) => {
    setBusy(true);
    try {
      await saveAddons(next);
      if (message) toast(message, "success");
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  };

  const move = (index: number, dir: -1 | 1) => {
    const next = [...entries];
    const target = index + dir;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target], next[index]];
    void commit(next);
  };

  return (
    <div className="animate-fade-in">
      <MobileHeader title="Addons" />
      <div className="hidden lg:block">
        <PageHeader
          title="Addons"
          subtitle="Order, enable and install addons. Changes sync to every Nuvio app on this profile."
          right={
            !readOnly && (
              <Button variant="primary" icon={<Plus size={18} />} onClick={() => setInstallOpen(true)}>
                Install addon
              </Button>
            )
          }
        />
      </div>
      <div className="mx-auto max-w-4xl px-[var(--page-x)] pb-10">
        {!readOnly && (
          <Button variant="primary" className="mb-5 w-full lg:hidden" icon={<Plus size={18} />} onClick={() => setInstallOpen(true)}>
            Install addon
          </Button>
        )}
        {readOnly && (
          <div className="mb-5 flex items-start gap-3 rounded-2xl border border-line bg-white/4 p-4 text-sm text-muted">
            <Lock size={18} className="mt-0.5 shrink-0" />
            This profile uses the main profile's addons. Switch to the main profile to change them.
          </div>
        )}
        {addons.length === 0 ? (
          <EmptyState icon={<Puzzle size={28} />} title="No addons installed" body="Install an addon by URL or pick one of the suggestions." />
        ) : (
          <ul className="space-y-2.5">
            {addons.map((addon, index) => {
              const m = addon.manifest;
              return (
                <li
                  key={addon.entry.url}
                  className={clsx(
                    "flex items-center gap-3 rounded-2xl border border-line bg-surface p-3 transition-opacity sm:gap-4 sm:p-4",
                    !addon.entry.enabled && "opacity-55"
                  )}
                >
                  <div className="grid size-12 shrink-0 place-items-center overflow-hidden rounded-xl bg-white/6 sm:size-14">
                    {m?.logo ? <img src={m.logo} alt="" className="size-full object-contain p-1.5" /> : <Puzzle size={22} className="text-faint" />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="truncate font-semibold">{addon.entry.name || m?.name || new URL(addon.baseUrl).host}</span>
                      {m?.version && <span className="shrink-0 text-xs text-faint">v{m.version}</span>}
                    </div>
                    {addon.status === "loading" && <div className="mt-0.5 text-xs text-faint">Loading manifest…</div>}
                    {addon.status === "error" && (
                      <div className="mt-0.5 flex items-center gap-1 text-xs text-danger">
                        <AlertCircle size={12} /> Unreachable ({addon.error})
                      </div>
                    )}
                    {m && (
                      <>
                        <div className="mt-0.5 line-clamp-1 text-xs text-muted sm:text-[13px]">{m.description}</div>
                        <div className="mt-1.5 hidden flex-wrap gap-1 sm:flex">
                          {(m.types || []).slice(0, 4).map((t) => (
                            <span key={t} className="rounded-md bg-white/6 px-1.5 py-0.5 text-[10.5px] font-medium text-muted">
                              {typeLabel(t)}
                            </span>
                          ))}
                          {(m.resources || []).map((r) => (typeof r === "string" ? r : r.name)).filter((r) => r !== "meta").slice(0, 4).map((r) => (
                            <span key={r} className="rounded-md bg-accent-soft px-1.5 py-0.5 text-[10.5px] font-medium text-accent-strong">
                              {r}
                            </span>
                          ))}
                        </div>
                      </>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-0.5 sm:gap-1">
                    {m?.behaviorHints?.configurable && (
                      <IconButton label="Configure" size="sm" onClick={() => window.open(`${addon.baseUrl}/configure`, "_blank", "noopener")}>
                        <Settings2 size={17} />
                      </IconButton>
                    )}
                    <IconButton
                      label="Copy URL"
                      size="sm"
                      className="hidden sm:inline-flex"
                      onClick={() => void navigator.clipboard.writeText(addon.entry.url).then(() => toast("Addon URL copied", "success"))}
                    >
                      <Copy size={16} />
                    </IconButton>
                    {!readOnly && (
                      <>
                        <div className="flex flex-col">
                          <button aria-label="Move up" disabled={busy || index === 0} onClick={() => move(index, -1)} className="grid h-6 w-8 place-items-center rounded-md text-faint hover:bg-white/8 hover:text-fg disabled:opacity-25">
                            <ArrowUp size={15} />
                          </button>
                          <button aria-label="Move down" disabled={busy || index === addons.length - 1} onClick={() => move(index, 1)} className="grid h-6 w-8 place-items-center rounded-md text-faint hover:bg-white/8 hover:text-fg disabled:opacity-25">
                            <ArrowDown size={15} />
                          </button>
                        </div>
                        <Toggle
                          checked={addon.entry.enabled}
                          disabled={busy}
                          label={`Enable ${m?.name || "addon"}`}
                          onChange={(enabled) => void commit(entries.map((e) => (e.url === addon.entry.url ? { ...e, enabled } : e)))}
                        />
                        <IconButton label="Remove" size="sm" onClick={() => setConfirmRemove(addon)} className="hover:!text-danger">
                          <Trash2 size={17} />
                        </IconButton>
                      </>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <InstallSheet open={installOpen} onClose={() => setInstallOpen(false)} />

      <Sheet
        open={Boolean(confirmRemove)}
        onClose={() => setConfirmRemove(null)}
        title="Remove addon?"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setConfirmRemove(null)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              loading={busy}
              onClick={() => {
                const target = confirmRemove!;
                setConfirmRemove(null);
                void commit(
                  entries.filter((e) => e.url !== target.entry.url),
                  `Removed ${target.manifest?.name || "addon"}`
                );
              }}
            >
              Remove
            </Button>
          </div>
        }
      >
        <p className="text-sm text-muted">
          {confirmRemove?.manifest?.name || "This addon"} will be removed from this profile on all your Nuvio apps. You can install it again any time.
        </p>
      </Sheet>
    </div>
  );
}

function InstallSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const entries = useSync((s) => s.addons);
  const [url, setUrl] = useState("");
  const [submitted, setSubmitted] = useState("");
  const [busy, setBusy] = useState(false);
  const normalized = submitted ? normalizeManifestUrl(submitted) : "";
  const preview = useQuery({
    queryKey: ["manifest", normalized],
    enabled: Boolean(normalized),
    queryFn: () => fetchManifest(normalized),
    retry: 0
  });
  const installed = entries.some((e) => e.url === normalized);

  const install = async (target: string) => {
    const manifestUrl = normalizeManifestUrl(target);
    if (entries.some((e) => e.url === manifestUrl)) {
      toast("That addon is already installed");
      return;
    }
    setBusy(true);
    try {
      const manifest = await fetchManifest(manifestUrl);
      await saveAddons([...entries, { url: manifestUrl, enabled: true }]);
      toast(`Installed ${manifest.name}`, "success");
      setUrl("");
      setSubmitted("");
      onClose();
    } catch (e) {
      toastError(e, "Couldn't install: ");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet open={open} onClose={onClose} title="Install addon">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          setSubmitted(url.trim());
        }}
        className="flex gap-2"
      >
        <div className="flex min-w-0 flex-1 items-center gap-2 rounded-2xl border border-line-strong bg-white/4 px-4 focus-within:border-accent">
          <Link2 size={17} className="shrink-0 text-faint" />
          <input
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://…/manifest.json or stremio://…"
            inputMode="url"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            className="h-12 w-full min-w-0 bg-transparent text-[15px] outline-none placeholder:text-faint"
          />
        </div>
        <Button type="submit" disabled={!url.trim()}>
          Check
        </Button>
      </form>

      {normalized && (
        <div className="mt-4 rounded-2xl border border-line bg-white/3 p-4">
          {preview.isLoading ? (
            <div className="flex items-center gap-3 text-sm text-muted">
              <Spinner size={18} /> Reading manifest…
            </div>
          ) : preview.isError ? (
            <p className="text-sm text-danger">Couldn't read an addon manifest at that address.</p>
          ) : preview.data ? (
            <div className="flex items-start gap-3">
              <div className="grid size-12 shrink-0 place-items-center overflow-hidden rounded-xl bg-white/6">
                {preview.data.logo ? <img src={preview.data.logo} alt="" className="size-full object-contain p-1.5" /> : <Puzzle size={20} />}
              </div>
              <div className="min-w-0 flex-1">
                <div className="font-semibold">
                  {preview.data.name} <span className="text-xs font-normal text-faint">v{preview.data.version}</span>
                </div>
                <p className="mt-1 text-[13px] text-muted">{preview.data.description}</p>
                <p className="mt-1 truncate text-xs text-faint">{addonBaseUrl(normalized)}</p>
                <Button variant="primary" size="sm" className="mt-3" loading={busy} disabled={installed} onClick={() => void install(normalized)}>
                  {installed ? "Already installed" : "Install"}
                </Button>
              </div>
            </div>
          ) : null}
        </div>
      )}

      <div className="mt-6">
        <h3 className="mb-2 text-xs font-semibold tracking-wide text-faint uppercase">Official</h3>
        <ul className="space-y-2">
          {SUGGESTED.map((s) => {
            const has = entries.some((e) => e.url === s.url);
            return (
              <li key={s.url} className="flex items-center justify-between gap-3 rounded-2xl bg-white/3 px-4 py-3">
                <div className="min-w-0">
                  <div className="text-sm font-medium">{s.name}</div>
                  <div className="truncate text-xs text-muted">{s.blurb}</div>
                </div>
                <Button size="sm" disabled={has || busy} onClick={() => void install(s.url)}>
                  {has ? "Installed" : "Install"}
                </Button>
              </li>
            );
          })}
        </ul>
        <p className="mt-4 text-xs leading-relaxed text-faint">
          Any Stremio-compatible addon works. Configure addons on their own website, then paste the resulting manifest link here.
        </p>
      </div>
    </Sheet>
  );
}
