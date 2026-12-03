import { CircleCheck, RefreshCw, Smartphone } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { encode } from "uqr";
import { completeQrLogin, pollQrLogin, startQrLogin, type QrLoginSession } from "@/lib/qrLogin";
import { Button, Spinner } from "./ui";

/** Renders a QR code as one SVG path (crisp at any size, tiny DOM). */
export function QrCode({ value, className }: { value: string; className?: string }) {
  const { path, size } = useMemo(() => {
    const qr = encode(value, { ecc: "M", border: 2 });
    let d = "";
    qr.data.forEach((row, y) => row.forEach((on, x) => on && (d += `M${x} ${y}h1v1h-1z`)));
    return { path: d, size: qr.size };
  }, [value]);
  return (
    <svg viewBox={`0 0 ${size} ${size}`} className={className} shapeRendering="crispEdges" role="img" aria-label="Sign-in QR code">
      <rect width={size} height={size} fill="#fff" />
      <path d={path} fill="#0a0a0f" />
    </svg>
  );
}

const MAX_AUTO_RENEWALS = 6;

type State =
  | { kind: "loading" }
  | { kind: "ready"; session: QrLoginSession }
  | { kind: "approving" }
  | { kind: "stale" }
  | { kind: "error"; message: string };

export function QrSignIn() {
  const [state, setState] = useState<State>({ kind: "loading" });
  const [now, setNow] = useState(() => Date.now());
  const renewals = useRef(0);
  const generation = useRef(0);

  const start = useCallback(async () => {
    const gen = ++generation.current;
    setState({ kind: "loading" });
    try {
      const session = await startQrLogin();
      if (gen === generation.current) setState({ kind: "ready", session });
    } catch (e) {
      if (gen === generation.current) setState({ kind: "error", message: e instanceof Error ? e.message : String(e) });
    }
  }, []);

  useEffect(() => {
    void start();
    return () => {
      generation.current += 1;
    };
  }, [start]);

  // Poll until the phone approves, the code expires, or this view unmounts.
  const session = state.kind === "ready" ? state.session : null;
  useEffect(() => {
    if (!session) return;
    const gen = generation.current;
    let timer: number | undefined;
    const renew = () => {
      if (renewals.current < MAX_AUTO_RENEWALS) {
        renewals.current += 1;
        void start();
      } else setState({ kind: "stale" });
    };
    const tick = async (delay: number) => {
      timer = window.setTimeout(async () => {
        if (gen !== generation.current) return;
        if (Date.now() > session.expiresAt) return renew();
        try {
          const { status, pollMs } = await pollQrLogin(session);
          if (gen !== generation.current) return;
          if (status === "approved") {
            setState({ kind: "approving" });
            try {
              await completeQrLogin(session); // the session store takes over from here
            } catch (e) {
              if (gen === generation.current) setState({ kind: "error", message: e instanceof Error ? e.message : String(e) });
            }
            return;
          }
          if (status === "expired" || status === "consumed") return renew();
          void tick(pollMs);
        } catch (e) {
          if (gen !== generation.current) return;
          // The server forgot this code (expired and cleaned up): get a fresh one.
          if (e instanceof Error && /invalid tv login session/i.test(e.message)) return renew();
          // Anything else is usually a network blip: back off and keep polling.
          void tick(session.pollMs * 2);
        }
      }, delay);
    };
    void tick(session.pollMs);
    return () => window.clearTimeout(timer);
  }, [session, start]);

  useEffect(() => {
    if (!session) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [session]);

  const restart = () => {
    renewals.current = 0;
    void start();
  };

  if (state.kind === "approving") {
    return (
      <Panel>
        <div className="grid place-items-center gap-4 py-16 text-center">
          <CircleCheck size={48} className="text-ok" />
          <p className="font-semibold">Approved, signing you in…</p>
        </div>
      </Panel>
    );
  }
  if (state.kind === "error" || state.kind === "stale") {
    return (
      <Panel>
        <div className="grid place-items-center gap-4 py-12 text-center">
          <p className="text-sm text-muted text-balance">
            {state.kind === "stale" ? "The sign-in code expired." : state.message || "Couldn't create a sign-in code."}
          </p>
          <Button onClick={restart}>
            <RefreshCw size={16} /> New code
          </Button>
        </div>
      </Panel>
    );
  }

  const remaining = session ? Math.max(0, Math.round((session.expiresAt - now) / 1000)) : 0;
  const linkHost = session ? session.verificationUrl.replace(/^https?:\/\//, "") : "";

  return (
    <Panel>
      <div className="flex flex-col items-center text-center">
        <div className="relative aspect-square w-full max-w-[240px] overflow-hidden rounded-2xl bg-white p-2 shadow-[0_10px_40px_-10px_rgb(139_108_255/0.5)]">
          {session ? (
            <QrCode value={session.qrUrl} className="size-full" />
          ) : (
            <div className="grid size-full place-items-center">
              <Spinner className="text-black/40" />
            </div>
          )}
        </div>
        <p className="mt-5 flex items-center gap-2 text-[15px] font-semibold">
          <Smartphone size={18} className="text-accent-strong" /> Scan with your phone
        </p>
        <p className="mt-1.5 text-sm text-muted text-balance">Sign in on your phone if asked, then tap Approve.</p>
        {session?.userCode && (
          <>
            <div className="mt-5 text-xs text-faint">
              or go to <span className="font-medium text-muted">{linkHost}</span> and enter
            </div>
            <div className="mt-2 font-mono text-3xl font-bold tracking-[0.3em] tabular-nums" aria-label={`Code ${session.userCode.split("").join(" ")}`}>
              {session.userCode}
            </div>
          </>
        )}
        {session && (
          <div className="mt-4 text-xs text-faint tabular-nums">
            {remaining > 0 ? `New code in ${Math.floor(remaining / 60)}:${String(remaining % 60).padStart(2, "0")}` : "Refreshing…"}
          </div>
        )}
      </div>
    </Panel>
  );
}

function Panel({ children }: { children: React.ReactNode }) {
  return <div className="rounded-3xl border border-line bg-surface/70 p-6 backdrop-blur">{children}</div>;
}
