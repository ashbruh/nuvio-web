import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { env } from "@/env";
import { getClientId, readJson, writeJson } from "./storage";

export type ServerConfig = {
  backendUrl: string;
  publishableKey: string;
  capabilities: {
    email_password_auth?: boolean;
    tv_login?: boolean;
    watch_party?: boolean;
  };
};

const SERVER_KEY = "server";

export function normalizeBackendUrl(input: string) {
  let value = input.trim();
  if (!value) return "";
  if (!/^https?:\/\//i.test(value)) value = `https://${value}`;
  return value.replace(/\/+$/, "");
}

/** Fetches the public discovery document every Nuvio backend publishes. */
export async function discoverServer(url: string): Promise<ServerConfig> {
  const backendUrl = normalizeBackendUrl(url);
  const discoveryFetch =
    env.backendFallbackUrl && backendUrl === env.backendUrl ? fallbackFetch(backendUrl, env.backendFallbackUrl) : fetch;
  const response = await discoveryFetch(`${backendUrl}/.well-known/nuvio`, { cache: "no-store" });
  if (!response.ok) throw new Error(`This server did not answer as a Nuvio backend (${response.status}).`);
  const body = (await response.json()) as Partial<{
    service: string;
    backend_url: string;
    publishable_key: string;
    capabilities: ServerConfig["capabilities"];
  }>;
  if (body.service !== "nuvio" || !body.publishable_key) {
    throw new Error("This server did not answer as a Nuvio backend.");
  }
  return {
    backendUrl: normalizeBackendUrl(body.backend_url || backendUrl),
    publishableKey: body.publishable_key,
    capabilities: body.capabilities || {}
  };
}

let activeServer: ServerConfig | null = readJson<ServerConfig | null>(SERVER_KEY, null);
let client: SupabaseClient | null = null;

export function getServer(): ServerConfig | null {
  return activeServer;
}

/** Resolves the server to use at startup: a saved choice, then the configured default. */
export async function ensureServer(): Promise<ServerConfig> {
  if (activeServer && (env.allowCustomBackend || activeServer.backendUrl === env.backendUrl)) {
    // Refresh capabilities quietly; keep the cached config if the network fails.
    discoverServer(activeServer.backendUrl)
      .then((fresh) => {
        if (fresh.publishableKey === activeServer?.publishableKey) setServer(fresh, false);
      })
      .catch(() => {});
    return activeServer;
  }
  if (env.publishableKey) {
    const fallback: ServerConfig = {
      backendUrl: env.backendUrl,
      publishableKey: env.publishableKey,
      capabilities: { email_password_auth: true, tv_login: true }
    };
    try {
      return setServer(await discoverServer(env.backendUrl));
    } catch {
      return setServer(fallback);
    }
  }
  return setServer(await discoverServer(env.backendUrl));
}

export function setServer(config: ServerConfig, resetClient = true): ServerConfig {
  const changed =
    !activeServer ||
    activeServer.backendUrl !== config.backendUrl ||
    activeServer.publishableKey !== config.publishableKey;
  activeServer = config;
  writeJson(SERVER_KEY, config);
  if (changed && resetClient) client = null;
  return config;
}

/**
 * fetch for the backend client: when the default backend can't be reached
 * (network failure or a 502/503/504 from its gateway) and a fallback mirror is
 * configured, the same request is retried against the mirror.
 */
export function fallbackFetch(primary: string, fallback: string): typeof fetch {
  const base = primary.replace(/\/+$/, "");
  const mirror = fallback.replace(/\/+$/, "");
  return async (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const retryable = (status: number) => status === 502 || status === 503 || status === 504;
    if (!mirror || mirror === base || !url.startsWith(base)) return fetch(input, init);
    const toMirror = () => fetch(mirror + url.slice(base.length), init);
    try {
      const response = await fetch(input, init);
      return retryable(response.status) ? await toMirror().catch(() => response) : response;
    } catch (error) {
      if (init?.signal?.aborted) throw error;
      return toMirror();
    }
  };
}

export function supabase(): SupabaseClient {
  if (!activeServer) throw new Error("Backend not configured");
  if (!client) {
    const useFallback = Boolean(env.backendFallbackUrl) && activeServer.backendUrl === env.backendUrl;
    client = createClient(activeServer.backendUrl, activeServer.publishableKey, {
      ...(useFallback ? { global: { fetch: fallbackFetch(activeServer.backendUrl, env.backendFallbackUrl) } } : {}),
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: false,
        storageKey: `nuvio.auth.${new URL(activeServer.backendUrl).host}`
      },
      realtime: {
        // The Nuvio gateway routes realtime traffic by this query parameter.
        params: { nuvio_realtime: "1" }
      }
    });
  }
  return client;
}

export function avatarBaseUrl() {
  return `${activeServer?.backendUrl ?? env.backendUrl}/storage/v1/object/public/avatars`;
}

export class RpcError extends Error {
  code?: string;
  status?: number;
  constructor(message: string, code?: string, status?: number) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

/**
 * Calls a backend RPC. Newer servers accept p_origin_client_id on sync writes;
 * if this server has no such overload (PGRST202) the call is retried without it.
 */
export async function rpc<T = unknown>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const attempt = async (params: Record<string, unknown>) => {
    const { data, error, status } = await supabase().rpc(fn, params);
    if (error) throw new RpcError(error.message || `${fn} failed`, error.code, status);
    return data as T;
  };
  try {
    return await attempt(args);
  } catch (error) {
    if (error instanceof RpcError && error.code === "PGRST202" && "p_origin_client_id" in args) {
      const { p_origin_client_id: _omit, ...rest } = args;
      void _omit;
      return attempt(rest);
    }
    throw error;
  }
}

export const originClientId = () => getClientId();
