import clsx from "clsx";
import { Check, ExternalLink, KeyRound } from "lucide-react";
import { useState } from "react";
import { Button, Toggle } from "@/components/ui";
import { toast } from "@/components/toast";
import { DebridError, verifyDebridKey } from "@/lib/debrid/client";
import { DEBRID_PROVIDERS, debridProvider, type DebridService } from "@/lib/debrid/providers";
import { useDebrid } from "@/stores/debrid";

/** Settings → Debrid: connect one account with an API key (kept in this browser only). */
export function DebridSettings() {
  const { service, apiKey, transcode, connect, disconnect, setTranscode } = useDebrid();
  const connected = debridProvider(service);
  const [choice, setChoice] = useState<DebridService>(service ?? "realdebrid");
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const picked = debridProvider(choice)!;

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const account = await verifyDebridKey(choice, key.trim());
      connect(choice, key.trim());
      setKey("");
      toast(`Connected ${picked.name} (${account})`, "success");
    } catch (e) {
      setError(e instanceof DebridError ? e.message : "Couldn't check that key. Try again.");
    } finally {
      setBusy(false);
    }
  };

  if (connected && apiKey) {
    return (
      <>
        <div className="flex items-center gap-4 p-4">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-ok/15 text-sm font-bold text-ok">{connected.short}</span>
          <div className="min-w-0 flex-1">
            <div className="text-sm font-medium">{connected.name} connected</div>
            <div className="text-xs text-faint">
              Key ending …{apiKey.slice(-4)} · stored in this browser only
            </div>
          </div>
          <Button size="sm" onClick={disconnect}>
            Disconnect
          </Button>
        </div>
        <div className="flex items-center justify-between gap-4 p-4">
          <div className="min-w-0">
            <div className="text-sm font-medium">Browser-friendly versions</div>
            <div className="mt-0.5 text-xs leading-relaxed text-faint">
              {connected.transcode
                ? `For files this browser can't decode (HEVC, MKV, DTS…), play ${connected.name}'s converted H.264 copy in the built-in player. Quality may be lower than the original.`
                : `${connected.name} doesn't convert files, so streams this browser can't decode still need an external player.`}
            </div>
          </div>
          {connected.transcode && <Toggle checked={transcode} onChange={setTranscode} label="Use browser-friendly versions" />}
        </div>
        <div className="p-4 text-xs leading-relaxed text-faint">
          Torrent results from your addons now play through your {connected.name} account
          {connected.cacheCheck ? ", and ones it doesn't have cached are hidden" : ""}. Streams your addons already resolve with their own
          debrid setup keep working as before.
        </div>
      </>
    );
  }

  return (
    <form onSubmit={save} className="space-y-4 p-4">
      <p className="text-xs leading-relaxed text-faint">
        Connect a debrid account to play torrent results from your addons, and to play files this browser can't decode using the
        service's converted copy. Your key stays in this browser and is never synced.
      </p>
      <div className="grid gap-2 sm:grid-cols-3">
        {DEBRID_PROVIDERS.map((p) => (
          <button
            key={p.id}
            type="button"
            onClick={() => {
              setChoice(p.id);
              setError(null);
            }}
            className={clsx(
              "flex items-center gap-2.5 rounded-2xl border px-3.5 py-3 text-left text-sm font-medium transition-colors",
              choice === p.id ? "border-accent bg-accent-soft" : "border-line hover:border-line-strong hover:bg-white/3"
            )}
          >
            <span
              className={clsx(
                "grid size-5 shrink-0 place-items-center rounded-full border-2",
                choice === p.id ? "border-accent bg-accent" : "border-white/25"
              )}
            >
              {choice === p.id && <Check size={12} strokeWidth={3} />}
            </span>
            {p.name}
          </button>
        ))}
      </div>
      <div>
        <div className="flex items-center gap-2 rounded-2xl border border-line-strong bg-white/4 px-4 focus-within:border-accent">
          <KeyRound size={17} className="shrink-0 text-faint" />
          <input
            type="password"
            value={key}
            onChange={(e) => setKey(e.target.value)}
            placeholder={`${picked.name} API key`}
            autoComplete="off"
            spellCheck={false}
            className="h-12 w-full bg-transparent text-[15px] outline-none placeholder:text-faint"
          />
        </div>
        <a
          href={picked.keyUrl}
          target="_blank"
          rel="noreferrer"
          className="mt-2 inline-flex items-center gap-1 px-1 text-xs text-muted hover:text-fg"
        >
          Find it at {picked.keyHint} <ExternalLink size={12} />
        </a>
      </div>
      {error && <p className="text-sm text-danger">{error}</p>}
      <Button type="submit" variant="primary" loading={busy} disabled={key.trim().length < 10}>
        Connect {picked.name}
      </Button>
    </form>
  );
}
