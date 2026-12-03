import { getServer, rpc, RpcError, supabase } from "./backend";

/**
 * "Scan to sign in" — the same device-login flow the Nuvio TV apps use:
 * 1. start_device_login_session creates a short-lived code and a link to
 *    this app's /link page (the QR content).
 * 2. A signed-in phone opens that link and approves it.
 * 3. We poll poll_tv_login_session until it reports "approved", then trade
 *    the code for a real session through the tv-logins-exchange function.
 * The random device nonce never leaves this browser except to the backend,
 * so only this tab can redeem the approval.
 */

export type QrLoginSession = {
  code: string;
  userCode: string;
  qrUrl: string;
  verificationUrl: string;
  expiresAt: number;
  pollMs: number;
  nonce: string;
};

export type QrPollStatus = "pending" | "approved" | "expired" | "consumed" | string;

const first = <T,>(value: T | T[] | null | undefined): T | undefined => (Array.isArray(value) ? value[0] : (value ?? undefined));

function makeNonce() {
  if (crypto.randomUUID) return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function browserDeviceName() {
  const ua = navigator.userAgent;
  const os = /Web0S|webOS/i.test(ua)
    ? "LG TV"
    : /Tizen/i.test(ua)
      ? "Samsung TV"
      : /AFT[A-Z]/.test(ua)
        ? "Fire TV"
        : /Android TV|GoogleTV|BRAVIA/i.test(ua)
          ? "Android TV"
          : /iPhone/.test(ua)
            ? "iPhone"
            : /iPad/.test(ua)
              ? "iPad"
              : /Android/.test(ua)
                ? "Android"
                : /Mac OS X/.test(ua)
                  ? "Mac"
                  : /Windows/.test(ua)
                    ? "Windows"
                    : /CrOS/.test(ua)
                      ? "ChromeOS"
                      : /Linux/.test(ua)
                        ? "Linux"
                        : "";
  const browser = /Edg\//.test(ua)
    ? "Edge"
    : /Firefox\//.test(ua)
      ? "Firefox"
      : /OPR\//.test(ua)
        ? "Opera"
        : /Chrome\//.test(ua)
          ? "Chrome"
          : /Safari\//.test(ua)
            ? "Safari"
            : "Browser";
  return `Nuvio Web · ${browser}${os ? ` on ${os}` : ""}`;
}

/** TVs and other remote-driven browsers, where typing a password is painful. */
export function looksLikeTv() {
  return /Web0S|webOS|Tizen|SmartTV|SMART-TV|AFT[A-Z]|Android TV|GoogleTV|BRAVIA|HbbTV|CrKey|Viera|NetCast/i.test(navigator.userAgent);
}

export function qrLoginAvailable() {
  return getServer()?.capabilities?.tv_login !== false;
}

const toMillis = (value: unknown) => {
  if (typeof value === "number") return value > 10_000_000_000 ? value : value * 1000;
  const parsed = Date.parse(String(value ?? ""));
  return Number.isNaN(parsed) ? Date.now() + 5 * 60_000 : parsed;
};

type DeviceRow = {
  device_code?: string;
  user_code?: string;
  verification_uri?: string;
  verification_uri_complete?: string;
  expires_at?: string;
  poll_interval_seconds?: number;
};
type LegacyRow = { code?: string; qr_content?: string; web_url?: string; expires_at?: string; poll_interval_seconds?: number };

export async function startQrLogin(): Promise<QrLoginSession> {
  const nonce = makeNonce();
  const origin = window.location.origin;
  try {
    const row = first(
      await rpc<DeviceRow[] | DeviceRow>("start_device_login_session", {
        p_device_nonce: nonce,
        p_redirect_base_url: `${origin}/link`,
        p_device_name: browserDeviceName(),
        p_device_type: looksLikeTv() ? "tv" : "web"
      })
    );
    if (!row?.device_code || !row.user_code) throw new Error("The server returned an incomplete sign-in code.");
    return {
      code: row.device_code,
      userCode: row.user_code,
      qrUrl: row.verification_uri_complete || `${origin}/link?code=${row.user_code}`,
      verificationUrl: row.verification_uri || `${origin}/link`,
      expiresAt: toMillis(row.expires_at),
      pollMs: Math.max(2, Number(row.poll_interval_seconds) || 3) * 1000,
      nonce
    };
  } catch (error) {
    // Older servers only have the QR-only TV flow.
    if (!(error instanceof RpcError && error.code === "PGRST202")) throw error;
    const row = first(
      await rpc<LegacyRow[] | LegacyRow>("start_tv_login_session", {
        p_device_nonce: nonce,
        p_redirect_base_url: `${origin}/tv-login`,
        p_device_name: browserDeviceName()
      })
    );
    if (!row?.code) throw new Error("The server returned an incomplete sign-in code.");
    return {
      code: row.code,
      userCode: "",
      qrUrl: row.qr_content || row.web_url || `${origin}/tv-login?code=${row.code}`,
      verificationUrl: `${origin}/tv-login`,
      expiresAt: toMillis(row.expires_at),
      pollMs: Math.max(2, Number(row.poll_interval_seconds) || 3) * 1000,
      nonce
    };
  }
}

export async function pollQrLogin(session: QrLoginSession): Promise<{ status: QrPollStatus; pollMs: number }> {
  const row = first(
    await rpc<{ status?: string; poll_interval_seconds?: number }[]>("poll_tv_login_session", {
      p_code: session.code,
      p_device_nonce: session.nonce
    })
  );
  return {
    status: row?.status || "pending",
    pollMs: row?.poll_interval_seconds ? Math.max(2, row.poll_interval_seconds) * 1000 : session.pollMs
  };
}

/** Redeems an approved code for a session; the auth listener then signs the app in. */
export async function completeQrLogin(session: QrLoginSession) {
  const server = getServer();
  if (!server) throw new Error("Backend not configured");
  const res = await fetch(`${server.backendUrl}/functions/v1/tv-logins-exchange`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      apikey: server.publishableKey,
      Authorization: `Bearer ${server.publishableKey}`
    },
    body: JSON.stringify({ code: session.code, device_nonce: session.nonce })
  });
  const body = (await res.json().catch(() => ({}))) as {
    access_token?: string;
    refresh_token?: string;
    accessToken?: string;
    refreshToken?: string;
    error?: string;
  };
  if (!res.ok) throw new Error(body.error || `Sign-in exchange failed (HTTP ${res.status})`);
  const access_token = body.access_token || body.accessToken;
  const refresh_token = body.refresh_token || body.refreshToken;
  if (!access_token || !refresh_token) throw new Error("The server didn't return a session.");
  const { error } = await supabase().auth.setSession({ access_token, refresh_token });
  if (error) throw new Error(error.message);
}
