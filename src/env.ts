type RuntimeEnv = {
  BACKEND_URL?: string;
  PUBLISHABLE_KEY?: string;
  ALLOW_CUSTOM_BACKEND?: string;
  APP_NAME?: string;
  BACKEND_FALLBACK_URL?: string;
  RATINGS_ENABLED?: string;
  DEBRID_ENABLED?: string;
};

declare global {
  interface Window {
    __NUVIO_ENV__?: RuntimeEnv;
  }
}

const raw: RuntimeEnv = (typeof window !== "undefined" && window.__NUVIO_ENV__) || {};

function flag(value: string | undefined, fallback: boolean) {
  if (value == null || value === "") return fallback;
  return /^(1|true|yes|on)$/i.test(value.trim());
}

export const env = {
  backendUrl: (raw.BACKEND_URL || "https://api.nuvio.tv").trim().replace(/\/+$/, ""),
  publishableKey: (raw.PUBLISHABLE_KEY || "").trim(),
  allowCustomBackend: flag(raw.ALLOW_CUSTOM_BACKEND, true),
  appName: (raw.APP_NAME || "Nuvio").trim(),
  /** Mirror of the default backend, tried when it can't be reached. */
  backendFallbackUrl: (raw.BACKEND_FALLBACK_URL || "").trim().replace(/\/+$/, ""),
  /** The container relays MDBList with a server-side key; off when no key is set. */
  ratingsEnabled: flag(raw.RATINGS_ENABLED, false),
  /** Debrid needs the container's relay (debrid APIs refuse browser requests). */
  debridEnabled: flag(raw.DEBRID_ENABLED, true)
};
