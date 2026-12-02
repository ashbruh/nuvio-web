import { Server } from "lucide-react";
import { useState } from "react";
import { env } from "@/env";
import { discoverServer, getServer, setServer } from "@/lib/backend";
import { useSession } from "@/stores/session";
import { Button, Sheet } from "./ui";

export function ServerPicker({ open, onClose }: { open: boolean; onClose: () => void }) {
  const current = getServer();
  const [url, setUrl] = useState(current?.backendUrl || env.backendUrl);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const apply = async (target: string) => {
    setBusy(true);
    setError(null);
    try {
      const config = await discoverServer(target);
      setServer(config);
      onClose();
      await useSession.getState().boot();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet open={open} onClose={onClose} title="Nuvio server">
      <p className="text-sm leading-relaxed text-muted">
        Use the official Nuvio backend, or point this app at your own self-hosted Nuvio server. Your account,
        addons and progress live on the server you pick.
      </p>
      <form
        className="mt-5 space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          void apply(url);
        }}
      >
        <label className="block text-xs font-semibold tracking-wide text-faint uppercase">Backend URL</label>
        <div className="flex items-center gap-2 rounded-2xl border border-line-strong bg-white/4 px-4 focus-within:border-accent">
          <Server size={18} className="shrink-0 text-faint" />
          <input
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            inputMode="url"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            placeholder="https://backend.example.com"
            className="h-12 w-full bg-transparent text-[15px] outline-none placeholder:text-faint"
          />
        </div>
        {error && <p className="text-sm text-danger">{error}</p>}
        <div className="flex flex-wrap gap-2 pt-2">
          <Button type="submit" variant="primary" loading={busy}>
            Connect
          </Button>
          {url !== env.backendUrl && (
            <Button type="button" variant="ghost" onClick={() => void apply(env.backendUrl)} disabled={busy}>
              Use default ({new URL(env.backendUrl).host})
            </Button>
          )}
        </div>
      </form>
    </Sheet>
  );
}
