type RuntimeEnv = {
  BACKEND_URL?: string;
  PUBLISHABLE_KEY?: string;
  ALLOW_CUSTOM_BACKEND?: string;
  APP_NAME?: string;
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
  appName: (raw.APP_NAME || "Nuvio").trim()
};
