import { Delete, Lock, LogOut } from "lucide-react";
import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { useSession, type Profile } from "@/stores/session";
import { Avatar, Button, Sheet, Spinner } from "@/components/ui";
import { Logo } from "@/components/Logo";

export function ProfilesPage() {
  const profiles = useSession((s) => s.profiles);
  const selectProfile = useSession((s) => s.selectProfile);
  const signOut = useSession((s) => s.signOut);
  const email = useSession((s) => s.email);
  const navigate = useNavigate();
  const location = useLocation();
  const [pinFor, setPinFor] = useState<Profile | null>(null);
  const from = (location.state as { from?: string } | null)?.from || "/";

  const enter = (profile: Profile) => {
    selectProfile(profile.profileIndex);
    navigate(from === "/profiles" ? "/" : from, { replace: true });
  };

  return (
    <div className="relative flex min-h-dvh flex-col items-center justify-center px-6 py-14">
      <div className="pointer-events-none absolute inset-x-0 top-0 h-[50vh] bg-[radial-gradient(60%_60%_at_50%_0%,rgb(139_108_255/0.18),transparent)]" />
      <div className="animate-rise-in relative flex w-full max-w-4xl flex-col items-center">
        <Logo size={44} />
        <h1 className="mt-8 text-center text-3xl font-bold tracking-tight sm:text-5xl">Who's watching?</h1>
        <div className="mt-12 flex flex-wrap justify-center gap-6 sm:gap-10">
          {profiles.map((profile, index) => (
            <button
              key={profile.id}
              onClick={() => (profile.pinEnabled ? setPinFor(profile) : enter(profile))}
              autoFocus={index === 0}
              className="group flex w-24 flex-col items-center gap-3 rounded-3xl p-2 sm:w-32"
              style={{ animationDelay: `${index * 50}ms` }}
            >
              <span className="relative rounded-[28px] ring-2 ring-transparent ring-offset-4 ring-offset-bg transition duration-200 group-hover:scale-105 group-hover:ring-white/70 group-focus-visible:scale-105 group-focus-visible:ring-white">
                <Avatar
                  name={profile.name}
                  url={profile.avatarUrl}
                  color={profile.avatarColor}
                  size={112}
                  className="!size-20 !rounded-[26px] !text-3xl sm:!size-28 sm:!text-4xl"
                />
                {profile.pinEnabled && (
                  <span className="absolute -right-1 -bottom-1 grid size-7 place-items-center rounded-full bg-bg text-muted ring-1 ring-line">
                    <Lock size={13} />
                  </span>
                )}
              </span>
              <span className="max-w-full truncate text-sm font-medium text-muted transition-colors group-hover:text-fg sm:text-base">
                {profile.name}
              </span>
            </button>
          ))}
        </div>
        <p className="mt-12 max-w-sm text-center text-xs text-faint">
          Manage profiles, avatars and PINs from the Nuvio app on your phone or TV — changes show up here automatically.
        </p>
        <Button variant="ghost" size="sm" className="mt-4" icon={<LogOut size={16} />} onClick={() => void signOut()}>
          Sign out{email ? ` of ${email}` : ""}
        </Button>
      </div>
      <PinSheet profile={pinFor} onClose={() => setPinFor(null)} onUnlocked={enter} />
    </div>
  );
}

function PinSheet({
  profile,
  onClose,
  onUnlocked
}: {
  profile: Profile | null;
  onClose: () => void;
  onUnlocked: (profile: Profile) => void;
}) {
  const verifyPin = useSession((s) => s.verifyPin);
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setPin("");
    setError(null);
  }, [profile]);

  useEffect(() => {
    if (!profile || pin.length !== 4 || busy) return;
    setBusy(true);
    verifyPin(profile.profileIndex, pin)
      .then(({ unlocked, retryAfter }) => {
        if (unlocked) onUnlocked(profile);
        else {
          setError(retryAfter > 0 ? `Too many attempts. Try again in ${retryAfter}s.` : "Wrong PIN");
          setPin("");
        }
      })
      .catch((e) => {
        setError(e instanceof Error ? e.message : String(e));
        setPin("");
      })
      .finally(() => setBusy(false));
  }, [pin, profile, busy, verifyPin, onUnlocked]);

  useEffect(() => {
    if (!profile) return;
    const onKey = (event: KeyboardEvent) => {
      if (/^\d$/.test(event.key)) setPin((p) => (p.length < 4 ? p + event.key : p));
      if (event.key === "Backspace") setPin((p) => p.slice(0, -1));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [profile]);

  const press = (digit: string) => setPin((p) => (p.length < 4 ? p + digit : p));

  return (
    <Sheet open={Boolean(profile)} onClose={onClose} title={profile ? `Enter PIN for ${profile.name}` : ""}>
      <div className="flex flex-col items-center pb-2">
        <div className="mt-2 mb-2 flex gap-3">
          {Array.from({ length: 4 }, (_, i) => (
            <span
              key={i}
              className={`size-3.5 rounded-full transition-colors ${i < pin.length ? "bg-white" : "bg-white/15"}`}
            />
          ))}
        </div>
        <div className="h-6 text-sm text-danger">{busy ? <Spinner size={16} className="text-muted" /> : error}</div>
        <div className="mt-2 grid grid-cols-3 gap-3">
          {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => (
            <button
              key={d}
              onClick={() => press(d)}
              className="size-16 rounded-full bg-white/6 text-xl font-semibold transition hover:bg-white/12 active:scale-95"
            >
              {d}
            </button>
          ))}
          <span />
          <button
            onClick={() => press("0")}
            className="size-16 rounded-full bg-white/6 text-xl font-semibold transition hover:bg-white/12 active:scale-95"
          >
            0
          </button>
          <button
            onClick={() => setPin((p) => p.slice(0, -1))}
            aria-label="Delete"
            className="grid size-16 place-items-center rounded-full text-muted transition hover:bg-white/8 active:scale-95"
          >
            <Delete size={22} />
          </button>
        </div>
      </div>
    </Sheet>
  );
}
