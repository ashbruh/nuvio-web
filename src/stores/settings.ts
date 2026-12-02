import { create } from "zustand";
import { readJson, writeJson } from "@/lib/storage";

export type PlayerChoice =
  | "builtin"
  | "vlc"
  | "infuse"
  | "iina"
  | "outplayer"
  | "nplayer"
  | "mxplayer"
  | "justplayer"
  | "playlist";

export type SubtitleStyle = {
  size: number; // percent of default
  color: string;
  background: "none" | "shadow" | "box";
  position: number; // percent from bottom
};

export type Settings = {
  player: PlayerChoice;
  /** Hides streams the built-in player can't play. Follows the player choice
   * (on for built-in, off for external players) but can be changed by hand. */
  hideUnplayable: boolean;
  autoplayNext: boolean;
  skipIntro: boolean;
  preferredSubtitleLang: string;
  subtitleStyle: SubtitleStyle;
  defaultVolume: number;
  posterSize: "compact" | "comfortable" | "large";
  reduceMotion: boolean;
};

const DEFAULTS: Settings = {
  player: "builtin",
  hideUnplayable: true,
  autoplayNext: true,
  skipIntro: true,
  preferredSubtitleLang: "",
  subtitleStyle: { size: 100, color: "#ffffff", background: "shadow", position: 8 },
  defaultVolume: 1,
  posterSize: "comfortable",
  reduceMotion: false
};

const KEY = "settings";

type SettingsState = Settings & {
  set: <K extends keyof Settings>(key: K, value: Settings[K]) => void;
  setPlayer: (player: PlayerChoice) => void;
  reset: () => void;
};

export const useSettings = create<SettingsState>((set, get) => {
  const persist = () => {
    const { set: _s, setPlayer: _p, reset: _r, ...values } = get();
    void _s;
    void _p;
    void _r;
    writeJson(KEY, values);
  };
  return {
    ...DEFAULTS,
    ...readJson<Partial<Settings>>(KEY, {}),
    set(key, value) {
      set({ [key]: value } as Partial<SettingsState>);
      persist();
    },
    setPlayer(player) {
      // The unplayable-stream filter tracks the player: built-in can only play
      // browser-friendly formats, external players handle (almost) everything.
      set({ player, hideUnplayable: player === "builtin" });
      persist();
    },
    reset() {
      set({ ...DEFAULTS });
      persist();
    }
  };
});

export const PLAYER_OPTIONS: { id: PlayerChoice; label: string; platforms: string }[] = [
  { id: "builtin", label: "Built-in player", platforms: "Every device · syncs progress" },
  { id: "vlc", label: "VLC", platforms: "iOS, Android, desktop" },
  { id: "infuse", label: "Infuse", platforms: "iOS, iPadOS, Apple TV, macOS" },
  { id: "iina", label: "IINA", platforms: "macOS" },
  { id: "outplayer", label: "Outplayer", platforms: "iOS, iPadOS" },
  { id: "nplayer", label: "nPlayer", platforms: "iOS, Android" },
  { id: "mxplayer", label: "MX Player", platforms: "Android" },
  { id: "justplayer", label: "Just Player", platforms: "Android" },
  { id: "playlist", label: "Download .m3u", platforms: "Any desktop player (mpv, VLC, PotPlayer)" }
];
