import { create } from "zustand";
import { avatarBaseUrl, ensureServer, rpc, supabase, type ServerConfig } from "@/lib/backend";
import { readJson, removeByPrefix, writeJson } from "@/lib/storage";

export type Profile = {
  id: string;
  profileIndex: number;
  name: string;
  avatarColor: string;
  avatarUrl: string | null;
  usesPrimaryAddons: boolean;
  pinEnabled: boolean;
};

type AvatarRow = { id: string; storage_path: string; bg_color?: string | null };
type ProfileRow = {
  id: string;
  profile_index: number;
  name: string;
  avatar_color_hex?: string | null;
  avatar_id?: string | null;
  avatar_url?: string | null;
  uses_primary_addons?: boolean | null;
  pin_enabled?: boolean | null;
};

type Status = "booting" | "offline" | "signedOut" | "signedIn";

type SessionState = {
  status: Status;
  bootError: string | null;
  server: ServerConfig | null;
  userId: string | null;
  email: string | null;
  ownerId: string | null;
  profiles: Profile[];
  profilesLoaded: boolean;
  activeProfile: number | null;
  boot: () => Promise<void>;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (email: string, password: string) => Promise<{ needsConfirmation: boolean }>;
  signOut: () => Promise<void>;
  loadProfiles: () => Promise<void>;
  selectProfile: (profileIndex: number) => void;
  leaveProfile: () => void;
  verifyPin: (profileIndex: number, pin: string) => Promise<{ unlocked: boolean; retryAfter: number }>;
};

let avatarCache: Map<string, AvatarRow> | null = null;

async function avatarCatalog() {
  if (avatarCache) return avatarCache;
  try {
    const rows = await rpc<AvatarRow[]>("get_avatar_catalog");
    avatarCache = new Map((rows || []).map((row) => [row.id, row]));
  } catch {
    avatarCache = new Map();
  }
  return avatarCache;
}

function resolveAvatar(row: ProfileRow, catalog: Map<string, AvatarRow>) {
  if (row.avatar_url && /^https?:\/\//.test(row.avatar_url)) return row.avatar_url;
  const entry = row.avatar_id ? catalog.get(row.avatar_id) : undefined;
  if (entry?.storage_path) return `${avatarBaseUrl()}/${entry.storage_path.replace(/^\/+/, "")}`;
  return null;
}

const activeKey = (userId: string) => `activeProfile.${userId}`;

export const useSession = create<SessionState>((set, get) => ({
  status: "booting",
  bootError: null,
  server: null,
  userId: null,
  email: null,
  ownerId: null,
  profiles: [],
  profilesLoaded: false,
  activeProfile: null,

  async boot() {
    try {
      const server = await ensureServer();
      set({ server });
      const client = supabase();
      const { data } = await client.auth.getSession();
      const user = data.session?.user ?? null;
      client.auth.onAuthStateChange((event, session) => {
        if (event === "SIGNED_OUT" || !session) {
          set({ status: "signedOut", userId: null, email: null, profiles: [], activeProfile: null, ownerId: null });
        } else if (session.user.id !== get().userId) {
          set({
            status: "signedIn",
            userId: session.user.id,
            email: session.user.email ?? null,
            activeProfile: readJson<number | null>(activeKey(session.user.id), null)
          });
        }
      });
      if (user) {
        set({
          status: "signedIn",
          userId: user.id,
          email: user.email ?? null,
          activeProfile: readJson<number | null>(activeKey(user.id), null)
        });
      } else {
        set({ status: "signedOut" });
      }
    } catch (error) {
      set({ status: "offline", bootError: error instanceof Error ? error.message : String(error) });
    }
  },

  async signIn(email, password) {
    const { error } = await supabase().auth.signInWithPassword({ email: email.trim(), password });
    if (error) throw new Error(error.message);
  },

  async signUp(email, password) {
    const { data, error } = await supabase().auth.signUp({ email: email.trim(), password });
    if (error) throw new Error(error.message);
    return { needsConfirmation: !data.session };
  },

  async signOut() {
    const userId = get().userId;
    await supabase().auth.signOut().catch(() => {});
    if (userId) removeByPrefix(`u.${userId}.`);
    set({ status: "signedOut", userId: null, email: null, profiles: [], profilesLoaded: false, activeProfile: null });
  },

  async loadProfiles() {
    const [rows, catalog, owner] = await Promise.all([
      rpc<ProfileRow[]>("sync_pull_profiles"),
      avatarCatalog(),
      rpc<string>("get_sync_owner").catch(() => get().userId)
    ]);
    const profiles = (rows || [])
      .map<Profile>((row) => ({
        id: row.id,
        profileIndex: row.profile_index,
        name: row.name || `Profile ${row.profile_index}`,
        avatarColor: row.avatar_color_hex || "#7c5cff",
        avatarUrl: resolveAvatar(row, catalog),
        usesPrimaryAddons: Boolean(row.uses_primary_addons),
        pinEnabled: Boolean(row.pin_enabled)
      }))
      .sort((a, b) => a.profileIndex - b.profileIndex);
    // An account without profiles still has the implicit primary profile 1.
    if (!profiles.length) {
      profiles.push({
        id: "primary",
        profileIndex: 1,
        name: "Main",
        avatarColor: "#7c5cff",
        avatarUrl: null,
        usesPrimaryAddons: false,
        pinEnabled: false
      });
    }
    const active = get().activeProfile;
    set({
      profiles,
      profilesLoaded: true,
      ownerId: owner || get().userId,
      activeProfile: active != null && profiles.some((p) => p.profileIndex === active) ? active : null
    });
  },

  selectProfile(profileIndex) {
    const userId = get().userId;
    if (userId) writeJson(activeKey(userId), profileIndex);
    set({ activeProfile: profileIndex });
  },

  leaveProfile() {
    const userId = get().userId;
    if (userId) writeJson(activeKey(userId), null);
    set({ activeProfile: null });
  },

  async verifyPin(profileIndex, pin) {
    const rows = await rpc<{ unlocked: boolean; retry_after_seconds: number }[] | { unlocked: boolean; retry_after_seconds: number }>(
      "verify_profile_pin",
      { p_profile_id: profileIndex, p_pin: pin }
    );
    const row = Array.isArray(rows) ? rows[0] : rows;
    return { unlocked: Boolean(row?.unlocked), retryAfter: Number(row?.retry_after_seconds || 0) };
  }
}));

export function useActiveProfile(): Profile | null {
  return useSession((s) => s.profiles.find((p) => p.profileIndex === s.activeProfile) ?? null);
}

/** Storage scope for data that belongs to the signed-in account and profile. */
export function profileScope() {
  const { userId, activeProfile } = useSession.getState();
  return `u.${userId ?? "anon"}.p${activeProfile ?? 0}`;
}
