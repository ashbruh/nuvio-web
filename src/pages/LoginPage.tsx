import { Eye, EyeOff, Mail, MonitorSmartphone, QrCode, Server } from "lucide-react";
import { useState } from "react";
import { env } from "@/env";
import { getServer } from "@/lib/backend";
import { useSession } from "@/stores/session";
import { Button, Segmented } from "@/components/ui";
import { QrSignIn } from "@/components/QrSignIn";
import { looksLikeTv, qrLoginAvailable } from "@/lib/qrLogin";
import { Logo } from "@/components/Logo";
import { ServerPicker } from "@/components/ServerPicker";
import { toast } from "@/components/toast";

/**
 * `linkCode` is set (possibly empty) when this page was opened on /link, usually
 * from another screen's QR code or link (/link?code=…): signing in here approves that screen, so the page says
 * so and offers no QR code of its own.
 */
export function LoginPage({ linkCode }: { linkCode?: string | null }) {
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [serverOpen, setServerOpen] = useState(false);
  const linking = linkCode != null;
  const qrAvailable = qrLoginAvailable() && !linking;
  const [method, setMethod] = useState<"password" | "qr">(() => (qrAvailable && looksLikeTv() ? "qr" : "password"));
  const showQr = mode === "signin" && qrAvailable && method === "qr";
  const signIn = useSession((s) => s.signIn);
  const signUp = useSession((s) => s.signUp);
  const server = getServer();
  const host = server ? new URL(server.backendUrl).host : "";

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (mode === "signin") {
        await signIn(email, password);
      } else {
        const { needsConfirmation } = await signUp(email, password);
        if (needsConfirmation) {
          toast("Check your inbox to confirm your email, then sign in.", "success", undefined, 8000);
          setMode("signin");
        }
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="relative grid min-h-dvh place-items-center overflow-clip px-5 py-10">
      <div className="pointer-events-none absolute inset-0">
        <div className="absolute -top-1/3 left-1/2 h-[80vh] w-[120vw] -translate-x-1/2 rounded-full bg-[radial-gradient(closest-side,rgb(139_108_255/0.28),transparent)] blur-2xl" />
        <div className="absolute right-[-20%] bottom-[-30%] h-[60vh] w-[70vw] rounded-full bg-[radial-gradient(closest-side,rgb(56_189_248/0.12),transparent)] blur-2xl" />
      </div>

      <div className="animate-rise-in relative w-full max-w-[400px]">
        {linking ? (
          <div className="mb-8 flex flex-col items-center text-center">
            <span className="grid size-16 place-items-center rounded-2xl bg-accent-soft text-accent-strong">
              <MonitorSmartphone size={30} />
            </span>
            <h1 className="mt-6 text-3xl font-bold tracking-tight">Sign in your other screen</h1>
            <p className="mt-2 text-[15px] text-muted text-balance">
              {mode === "signin"
                ? "Sign in to your Nuvio account here first. Next you'll approve the screen that showed you this code."
                : "Create your account here first. Next you'll approve the screen that showed you this code."}
            </p>
            {linkCode && !/^[0-9a-f]{32}$/i.test(linkCode) && linkCode.length <= 12 && (
              <div className="mt-4 rounded-xl border border-line bg-white/4 px-4 py-2 font-mono text-lg font-bold tracking-[0.3em]">
                {linkCode.toUpperCase()}
              </div>
            )}
          </div>
        ) : (
          <div className="mb-9 flex flex-col items-center text-center">
            <Logo size={60} />
            <h1 className="mt-6 text-3xl font-bold tracking-tight">{mode === "signin" ? `Welcome to ${env.appName}` : "Create your account"}</h1>
            <p className="mt-2 text-[15px] text-muted text-balance">
              {mode === "signin"
                ? showQr
                  ? "Approve this screen from your phone. No typing needed."
                  : "Sign in with your Nuvio account to pick up right where you left off."
                : "One account for your addons, library and progress on every device."}
            </p>
          </div>
        )}

        {mode === "signin" && qrAvailable && (
          <div className="mb-5 flex justify-center">
            <Segmented
              value={method}
              onChange={setMethod}
              options={[
                {
                  value: "password",
                  label: (
                    <span className="flex items-center gap-1.5">
                      <Mail size={15} /> Email
                    </span>
                  )
                },
                {
                  value: "qr",
                  label: (
                    <span className="flex items-center gap-1.5">
                      <QrCode size={15} /> QR code
                    </span>
                  )
                }
              ]}
            />
          </div>
        )}

        {showQr ? (
          <QrSignIn />
        ) : (
          <form onSubmit={submit} className="space-y-3">
            <input
              type="email"
              required
              autoComplete="email"
              placeholder="Email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="h-13 w-full rounded-2xl border border-line-strong bg-white/5 px-4 text-[15px] outline-none transition-colors placeholder:text-faint focus:border-accent focus:bg-white/7"
            />
            <div className="relative">
              <input
                type={show ? "text" : "password"}
                required
                minLength={6}
                autoComplete={mode === "signin" ? "current-password" : "new-password"}
                placeholder="Password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="h-13 w-full rounded-2xl border border-line-strong bg-white/5 pr-12 pl-4 text-[15px] outline-none transition-colors placeholder:text-faint focus:border-accent focus:bg-white/7"
              />
              <button
                type="button"
                onClick={() => setShow((v) => !v)}
                aria-label={show ? "Hide password" : "Show password"}
                className="absolute top-1/2 right-2 grid size-9 -translate-y-1/2 place-items-center rounded-full text-faint hover:text-fg"
              >
                {show ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
            {error && <p className="px-1 text-sm text-danger">{error}</p>}
            <Button type="submit" variant="primary" size="lg" loading={busy} className="!mt-5 w-full">
              {mode === "signin" ? (linking ? "Sign in and continue" : "Sign in") : "Create account"}
            </Button>
          </form>
        )}

        <div className="mt-6 text-center text-sm text-muted">
          {mode === "signin" ? "New to Nuvio? " : "Already have an account? "}
          <button
            className="font-semibold text-fg underline-offset-4 hover:underline"
            onClick={() => {
              setMode(mode === "signin" ? "signup" : "signin");
              setError(null);
            }}
          >
            {mode === "signin" ? "Create an account" : "Sign in"}
          </button>
        </div>

        {env.allowCustomBackend && (
          <button
            onClick={() => setServerOpen(true)}
            className="mx-auto mt-10 flex items-center gap-2 rounded-full px-4 py-2 text-xs text-faint transition-colors hover:bg-white/5 hover:text-muted"
          >
            <Server size={14} />
            {host || "Choose server"}
          </button>
        )}
      </div>
      <ServerPicker open={serverOpen} onClose={() => setServerOpen(false)} />
    </div>
  );
}
