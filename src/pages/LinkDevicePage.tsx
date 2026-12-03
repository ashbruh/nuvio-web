import { CircleCheck, MonitorSmartphone, Tv } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { Logo } from "@/components/Logo";
import { Button, Spinner } from "@/components/ui";
import { rpc } from "@/lib/backend";
import { useSession } from "@/stores/session";

type DeviceInfo = { device_name?: string | null; device_type?: string | null; message?: string | null; success?: boolean };

const first = <T,>(value: T | T[] | null | undefined): T | undefined => (Array.isArray(value) ? value[0] : (value ?? undefined));

// QR codes from Nuvio TV carry a 32-character hex token; codes typed on this
// page are 6-character device codes. Both are approved for the signed-in account.
const isQrToken = (code: string) => /^[0-9a-f]{32}$/i.test(code);
const normalizeUserCode = (code: string) => code.toUpperCase().replace(/[^23456789ABCDEFGHJKMNPQRSTUVWXYZ]/g, "").slice(0, 6);

export default function LinkDevicePage() {
  const [params] = useSearchParams();
  const urlCode = (params.get("code") || "").trim();
  const email = useSession((s) => s.email);
  const [code, setCode] = useState(isQrToken(urlCode) ? urlCode : normalizeUserCode(urlCode));
  const [device, setDevice] = useState<DeviceInfo | null>(null);
  const [state, setState] = useState<"idle" | "checking" | "ready" | "approving" | "done">("idle");
  const [error, setError] = useState<string | null>(null);
  const qr = isQrToken(code);
  const isTv = qr || !device?.device_type || device.device_type === "tv";
  const thing = isTv ? "TV" : "device";

  useEffect(() => {
    setError(null);
    setDevice(null);
    if (qr) {
      setState("ready");
      return;
    }
    if (code.length !== 6) {
      setState("idle");
      return;
    }
    let cancelled = false;
    setState("checking");
    rpc<DeviceInfo[] | DeviceInfo>("get_device_login_session", { p_user_code: code })
      .then((rows) => {
        if (cancelled) return;
        const row = first(rows);
        if (row?.success === false) {
          setError(row.message || "That code isn't valid or has expired.");
          setState("idle");
        } else {
          setDevice(row ?? null);
          setState("ready");
        }
      })
      .catch((e) => {
        if (cancelled) return;
        setError(e instanceof Error ? e.message : String(e));
        setState("idle");
      });
    return () => {
      cancelled = true;
    };
  }, [code, qr]);

  const approve = async () => {
    setState("approving");
    setError(null);
    try {
      const rows = qr
        ? await rpc<DeviceInfo[] | DeviceInfo>("approve_tv_login_session", { p_code: code })
        : await rpc<DeviceInfo[] | DeviceInfo>("approve_device_login_session", { p_user_code: code });
      const row = first(rows);
      if (row && row.success === false) throw new Error(row.message || "Couldn't approve this sign-in.");
      if (row?.device_name) setDevice(row);
      setState("done");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setState("ready");
    }
  };

  return (
    <div className="grid min-h-dvh place-items-center px-5 py-10">
      <div className="animate-rise-in w-full max-w-sm text-center">
        <div className="mb-8 flex justify-center">
          <Logo size={48} />
        </div>
        {state === "done" ? (
          <>
            <CircleCheck size={56} className="mx-auto text-ok" />
            <h1 className="mt-5 text-2xl font-bold">You're all set</h1>
            <p className="mt-2 text-sm text-muted">
              {device?.device_name ? `${device.device_name} is` : `Your ${thing} is`} now signed in as {email}. It may take a few
              seconds to finish on the {thing}.
            </p>
            <Link to="/" className="mt-8 inline-block">
              <Button>Back to Nuvio</Button>
            </Link>
          </>
        ) : (
          <>
            <div className="mx-auto mb-5 grid size-16 place-items-center rounded-2xl bg-white/6 text-muted">
              {isTv ? <Tv size={30} /> : <MonitorSmartphone size={30} />}
            </div>
            <h1 className="text-2xl font-bold">Sign in a {thing}</h1>
            <p className="mt-2 text-sm text-muted text-balance">
              {qr ? "Approve this sign-in to connect your TV to" : `Enter the code shown on your ${thing} to sign it in as`}{" "}
              <span className="text-fg">{email}</span>.
            </p>
            {!qr && (
              <input
                value={code}
                onChange={(e) => setCode(normalizeUserCode(e.target.value))}
                placeholder="ABC234"
                autoFocus
                autoCapitalize="characters"
                autoComplete="one-time-code"
                spellCheck={false}
                className="mt-7 h-16 w-full rounded-2xl border border-line-strong bg-white/5 text-center font-mono text-3xl font-bold tracking-[0.35em] uppercase outline-none placeholder:text-faint/50 focus:border-accent"
              />
            )}
            <div className="mt-4 min-h-6 text-sm">
              {state === "checking" && <Spinner size={18} className="mx-auto text-muted" />}
              {device?.device_name && state === "ready" && (
                <span className="text-muted">
                  Device: <span className="text-fg">{device.device_name}</span>
                </span>
              )}
              {error && <span className="text-danger">{error}</span>}
            </div>
            <Button variant="primary" size="lg" className="mt-4 w-full" disabled={state !== "ready" && state !== "approving"} loading={state === "approving"} onClick={() => void approve()}>
              Approve sign-in
            </Button>
            <Link to="/" className="mt-4 inline-block text-sm text-faint hover:text-fg">
              Cancel
            </Link>
          </>
        )}
      </div>
    </div>
  );
}
