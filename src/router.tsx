import { lazy, Suspense, useEffect, type ReactNode } from "react";
import { createBrowserRouter, Navigate, Outlet, useLocation, useNavigate } from "react-router";
import { AppShell } from "./components/AppShell";
import { Toaster } from "./components/toast";
import { Spinner } from "./components/ui";
import { Logo } from "./components/Logo";
import { installSpatialNav } from "./lib/spatialNav";
import { useSession } from "./stores/session";
import { activateProfile, installBackgroundSync, resetSync } from "./stores/sync";
import { useSettings } from "./stores/settings";
import { LoginPage } from "./pages/LoginPage";
import { ProfilesPage } from "./pages/ProfilesPage";
import { HomePage } from "./pages/HomePage";
import { OfflinePage } from "./pages/OfflinePage";

const DiscoverPage = lazy(() => import("./pages/DiscoverPage"));
const SearchPage = lazy(() => import("./pages/SearchPage"));
const LibraryPage = lazy(() => import("./pages/LibraryPage"));
const DetailsPage = lazy(() => import("./pages/DetailsPage"));
const AddonsPage = lazy(() => import("./pages/AddonsPage"));
const SettingsPage = lazy(() => import("./pages/SettingsPage"));
const HomeLayoutPage = lazy(() => import("./pages/HomeLayoutPage"));
const PlayerPage = lazy(() => import("./features/player/PlayerPage"));
const LinkDevicePage = lazy(() => import("./pages/LinkDevicePage"));
const PartyJoinPage = lazy(() => import("./features/party/PartyJoinPage"));
const CollectionPage = lazy(() => import("./pages/CollectionPage"));

export function Splash({ label }: { label?: string }) {
  return (
    <div className="grid min-h-dvh place-items-center">
      <div className="animate-fade-in flex flex-col items-center gap-5 text-muted">
        <Logo size={56} />
        <Spinner size={22} />
        {label && <span className="text-sm">{label}</span>}
      </div>
    </div>
  );
}

function Lazy({ children }: { children: ReactNode }) {
  return <Suspense fallback={<div className="grid min-h-[60dvh] place-items-center text-muted"><Spinner /></div>}>{children}</Suspense>;
}

// Pages that work signed in without picking a profile (TV sign-in approval).
const PROFILE_OPTIONAL = [/^\/link/, /^\/tv-login/];

function Root() {
  const { status, profilesLoaded, activeProfile, userId } = useSession();
  const boot = useSession((s) => s.boot);
  const loadProfiles = useSession((s) => s.loadProfiles);
  const navigate = useNavigate();
  const location = useLocation();
  const posterSize = useSettings((s) => s.posterSize);
  const reduceMotion = useSettings((s) => s.reduceMotion);

  useEffect(() => {
    void boot();
    installBackgroundSync();
    return installSpatialNav(() => {
      if (window.history.length > 1) navigate(-1);
    });
  }, [boot, navigate]);

  useEffect(() => {
    document.documentElement.dataset.poster = posterSize;
    document.documentElement.dataset.reduceMotion = String(reduceMotion);
  }, [posterSize, reduceMotion]);

  useEffect(() => {
    if (status === "signedIn" && !profilesLoaded) {
      loadProfiles().catch(() => useSession.setState({ profilesLoaded: true }));
    }
    if (status === "signedOut") resetSync();
  }, [status, profilesLoaded, loadProfiles, userId]);

  useEffect(() => {
    if (status === "signedIn" && activeProfile != null && profilesLoaded) void activateProfile(activeProfile);
  }, [status, activeProfile, profilesLoaded]);

  if (status === "booting") return <Splash />;
  if (status === "offline") return <OfflinePage />;
  if (status === "signedOut") {
    // The login screen renders in place, so the URL (TV code, party invite) survives sign-in.
    const linkCode = /^\/(link|tv-login)\/?$/.test(location.pathname) ? (new URLSearchParams(location.search).get("code") ?? "").trim() : null;
    return (
      <>
        <LoginPage linkCode={linkCode} />
        <Toaster />
      </>
    );
  }
  if (!profilesLoaded) return <Splash label="Loading your profiles" />;
  const profileOptional = PROFILE_OPTIONAL.some((re) => re.test(location.pathname));
  if (activeProfile == null && !profileOptional && location.pathname !== "/profiles") {
    return <Navigate to="/profiles" replace state={{ from: location.pathname + location.search }} />;
  }
  return (
    <>
      <Outlet />
      <Toaster />
    </>
  );
}

export const router = createBrowserRouter([
  {
    element: <Root />,
    children: [
      { path: "/profiles", element: <ProfilesPage /> },
      { path: "/watch", element: <Lazy><PlayerPage /></Lazy> },
      { path: "/link", element: <Lazy><LinkDevicePage /></Lazy> },
      { path: "/tv-login", element: <Lazy><LinkDevicePage /></Lazy> },
      {
        element: <AppShell />,
        children: [
          { index: true, element: <HomePage /> },
          { path: "/discover", element: <Lazy><DiscoverPage /></Lazy> },
          { path: "/search", element: <Lazy><SearchPage /></Lazy> },
          { path: "/library", element: <Lazy><LibraryPage /></Lazy> },
          { path: "/title/:type/:id", element: <Lazy><DetailsPage /></Lazy> },
          { path: "/collection/:id", element: <Lazy><CollectionPage /></Lazy> },
          { path: "/addons", element: <Lazy><AddonsPage /></Lazy> },
          { path: "/settings", element: <Lazy><SettingsPage /></Lazy> },
          { path: "/settings/home", element: <Lazy><HomeLayoutPage /></Lazy> },
          { path: "/party", element: <Lazy><PartyJoinPage /></Lazy> },
          { path: "/party/:code", element: <Lazy><PartyJoinPage /></Lazy> },
          { path: "*", element: <Navigate to="/" replace /> }
        ]
      }
    ]
  }
]);
