export type DebridService = "realdebrid" | "torbox" | "premiumize";

export type DebridProvider = {
  id: DebridService;
  name: string;
  short: string;
  /** Where the user finds their API key. */
  keyUrl: string;
  keyHint: string;
  /** Can ask the service whether a torrent is cached before trying it. */
  cacheCheck: boolean;
  /** Offers browser-friendly (H.264/AAC) versions of files it hosts. */
  transcode: boolean;
};

export const DEBRID_PROVIDERS: DebridProvider[] = [
  {
    id: "realdebrid",
    name: "Real-Debrid",
    short: "RD",
    keyUrl: "https://real-debrid.com/apitoken",
    keyHint: "real-debrid.com/apitoken",
    cacheCheck: false,
    transcode: true
  },
  {
    id: "torbox",
    name: "TorBox",
    short: "TB",
    keyUrl: "https://torbox.app/settings",
    keyHint: "torbox.app → Settings → API key",
    cacheCheck: true,
    transcode: false
  },
  {
    id: "premiumize",
    name: "Premiumize",
    short: "PM",
    keyUrl: "https://www.premiumize.me/account",
    keyHint: "premiumize.me/account → API key",
    cacheCheck: true,
    transcode: true
  }
];

export const debridProvider = (id: DebridService | null | undefined) => DEBRID_PROVIDERS.find((p) => p.id === id) ?? null;
