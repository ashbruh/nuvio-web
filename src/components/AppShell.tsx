import clsx from "clsx";
import { Bookmark, Compass, House, Puzzle, Search, Settings, Users } from "lucide-react";
import { useEffect, useRef } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router";
import { useActiveProfile } from "@/stores/session";
import { useSync } from "@/stores/sync";
import { PartyPill } from "@/features/party/PartyPill";
import { Avatar } from "./ui";
import { Logo } from "./Logo";

const NAV = [
  { to: "/", label: "Home", icon: House, end: true },
  { to: "/search", label: "Search", icon: Search },
  { to: "/discover", label: "Discover", icon: Compass },
  { to: "/library", label: "Library", icon: Bookmark },
  { to: "/addons", label: "Addons", icon: Puzzle, railOnly: true },
  { to: "/settings", label: "Settings", icon: Settings }
];

export function AppShell() {
  const profile = useActiveProfile();
  const syncing = useSync((s) => s.syncing);
  const location = useLocation();
  const navigate = useNavigate();
  const mainRef = useRef<HTMLElement>(null);

  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [location.pathname]);

  return (
    <div className="min-h-dvh lg:pl-[84px]">
      {/* Desktop / tablet-landscape / TV rail */}
      <nav
        aria-label="Main"
        className="fixed inset-y-0 left-0 z-40 hidden w-[84px] flex-col items-center gap-1 border-r border-line bg-bg/80 py-5 backdrop-blur-xl lg:flex"
      >
        <NavLink to="/" className="mb-6 rounded-2xl p-1" aria-label="Home">
          <Logo size={36} />
        </NavLink>
        {NAV.map(({ to, label, icon: Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            className={({ isActive }) =>
              clsx(
                "group flex w-[68px] flex-col items-center gap-1 rounded-2xl py-2.5 text-[11px] font-medium transition-colors",
                isActive ? "bg-white/10 text-fg" : "text-faint hover:bg-white/5 hover:text-fg"
              )
            }
          >
            {({ isActive }) => (
              <>
                <Icon size={22} strokeWidth={isActive ? 2.4 : 1.9} className={isActive ? "text-accent-strong" : ""} />
                {label}
              </>
            )}
          </NavLink>
        ))}
        <div className="mt-auto flex flex-col items-center gap-3">
          {syncing && <span className="size-1.5 animate-pulse rounded-full bg-accent" title="Syncing" />}
          <button
            onClick={() => navigate("/profiles")}
            className="rounded-full p-0.5 ring-2 ring-transparent transition hover:ring-white/30"
            aria-label="Switch profile"
            title={profile ? `${profile.name} · Switch profile` : "Switch profile"}
          >
            {profile ? (
              <Avatar name={profile.name} url={profile.avatarUrl} color={profile.avatarColor} size={40} />
            ) : (
              <Users size={22} />
            )}
          </button>
        </div>
      </nav>

      <main ref={mainRef} className="pb-[calc(76px+env(safe-area-inset-bottom))] lg:pb-10">
        <Outlet />
      </main>

      <PartyPill />

      {/* Phone / tablet-portrait tab bar */}
      <nav
        aria-label="Main"
        className="glass fixed inset-x-0 bottom-0 z-40 border-t border-line lg:hidden safe-bottom"
      >
        <div className="mx-auto grid h-[64px] max-w-xl grid-cols-5">
          {NAV.filter((n) => !n.railOnly).map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) =>
                clsx(
                  "flex flex-col items-center justify-center gap-1 text-[10.5px] font-medium transition-colors",
                  isActive ? "text-fg" : "text-faint"
                )
              }
            >
              {({ isActive }) => (
                <>
                  <Icon size={22} strokeWidth={isActive ? 2.4 : 1.9} className={isActive ? "text-accent-strong" : ""} />
                  {label}
                </>
              )}
            </NavLink>
          ))}
        </div>
      </nav>
    </div>
  );
}

/** Top bar used by pages on small screens (logo + profile). */
export function MobileHeader({ title, right }: { title?: string; right?: React.ReactNode }) {
  const profile = useActiveProfile();
  const navigate = useNavigate();
  return (
    <header className="safe-top flex items-center justify-between gap-3 px-[var(--page-x)] pt-4 pb-2 lg:hidden">
      {title ? <h1 className="text-2xl font-bold tracking-tight">{title}</h1> : <Logo size={30} withWord />}
      <div className="flex items-center gap-2">
        {right}
        {profile && (
          <button onClick={() => navigate("/profiles")} aria-label="Switch profile" className="rounded-full">
            <Avatar name={profile.name} url={profile.avatarUrl} color={profile.avatarColor} size={34} />
          </button>
        )}
      </div>
    </header>
  );
}

export function PageHeader({ title, subtitle, right }: { title: string; subtitle?: string; right?: React.ReactNode }) {
  return (
    <div className="safe-top flex flex-wrap items-end justify-between gap-4 px-[var(--page-x)] pt-6 pb-5 lg:pt-10">
      <div className="min-w-0">
        <h1 className="text-[28px] font-bold tracking-tight sm:text-4xl">{title}</h1>
        {subtitle && <p className="mt-1.5 text-sm text-muted">{subtitle}</p>}
      </div>
      {right}
    </div>
  );
}
