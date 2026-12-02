const PREFIX = "nuvio.";

export function readJson<T>(key: string, fallback: T): T {
  try {
    const value = localStorage.getItem(PREFIX + key);
    return value == null ? fallback : (JSON.parse(value) as T);
  } catch {
    return fallback;
  }
}

export function writeJson(key: string, value: unknown) {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch {
    // Quota exceeded or storage disabled: the app keeps working from memory.
  }
}

export function removeKey(key: string) {
  try {
    localStorage.removeItem(PREFIX + key);
  } catch {
    /* ignore */
  }
}

/** Removes every key of this app that belongs to one account/profile scope. */
export function removeByPrefix(prefix: string) {
  try {
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (key && key.startsWith(PREFIX + prefix)) keys.push(key);
    }
    keys.forEach((key) => localStorage.removeItem(key));
  } catch {
    /* ignore */
  }
}

const CLIENT_ID_KEY = "clientId";
const ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";

/** Stable per-installation id, sent as p_origin_client_id so other clients can
 * tell which device made a change (mirrors the official clients). */
export function getClientId(): string {
  const existing = readJson<string | null>(CLIENT_ID_KEY, null);
  if (existing && /^[A-Za-z0-9_-]{16,96}$/.test(existing)) return existing;
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  let suffix = "";
  bytes.forEach((byte) => (suffix += ALPHABET[byte % ALPHABET.length]));
  const id = `nuvio-webapp-${suffix}`;
  writeJson(CLIENT_ID_KEY, id);
  return id;
}
