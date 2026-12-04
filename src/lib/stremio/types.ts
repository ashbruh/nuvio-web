// Subset of the Stremio addon protocol that Nuvio addons speak.

export type ResourceDescriptor =
  | string
  | { name: string; types?: string[]; idPrefixes?: string[] };

export type ManifestExtra = {
  name: string;
  isRequired?: boolean;
  options?: string[];
  optionsLimit?: number;
};

export type ManifestCatalog = {
  type: string;
  id: string;
  name?: string;
  extra?: ManifestExtra[];
  extraSupported?: string[];
  extraRequired?: string[];
  showInHome?: boolean;
};

export type Manifest = {
  id: string;
  name: string;
  version?: string;
  description?: string;
  logo?: string;
  background?: string;
  types?: string[];
  resources?: ResourceDescriptor[];
  catalogs?: ManifestCatalog[];
  idPrefixes?: string[];
  behaviorHints?: { configurable?: boolean; configurationRequired?: boolean; adult?: boolean; p2p?: boolean };
};

export type MetaLink = { name: string; category: string; url: string };

export type Video = {
  id: string;
  title?: string;
  name?: string;
  season?: number;
  episode?: number;
  number?: number;
  released?: string;
  thumbnail?: string;
  overview?: string;
  description?: string;
  available?: boolean;
};

export type MetaPreview = {
  id: string;
  type: string;
  name: string;
  poster?: string;
  posterShape?: "poster" | "landscape" | "square" | string;
  background?: string;
  logo?: string;
  description?: string;
  releaseInfo?: string;
  imdbRating?: string | number;
  genres?: string[];
  year?: string | number;
};

export type Meta = MetaPreview & {
  /** Set by metadata addons (AIOMetadata, TMDB) whose ids aren't IMDb ids. */
  imdb_id?: string;
  videos?: Video[];
  runtime?: string;
  released?: string;
  cast?: string[];
  director?: string[] | string;
  writer?: string[] | string;
  links?: MetaLink[];
  trailers?: { source: string; type?: string }[];
  trailerStreams?: { ytId?: string; title?: string }[];
  country?: string;
  language?: string;
  awards?: string;
  website?: string;
  behaviorHints?: { defaultVideoId?: string | null; hasScheduledVideos?: boolean };
};

export type Stream = {
  url?: string;
  ytId?: string;
  infoHash?: string;
  fileIdx?: number;
  externalUrl?: string;
  /** Stremio's built-in usenet and archive streaming (no web link). */
  nzbUrl?: string;
  servers?: string[];
  rarUrls?: unknown[];
  zipUrls?: unknown[];
  name?: string;
  title?: string;
  description?: string;
  subtitles?: Subtitle[];
  sources?: string[];
  behaviorHints?: {
    notWebReady?: boolean;
    bingeGroup?: string;
    countryWhitelist?: string[];
    proxyHeaders?: { request?: Record<string, string>; response?: Record<string, string> };
    videoHash?: string;
    videoSize?: number;
    filename?: string;
  };
};

export type Subtitle = { id?: string; url: string; lang: string; label?: string };

/** A stream tagged with the addon that returned it. */
export type AddonStream = Stream & {
  addonId: string;
  addonName: string;
  addonLogo?: string;
  /** Set when the link came from the user's debrid account rather than the addon. */
  resolved?: { service: "realdebrid" | "torbox" | "premiumize"; transcoded: boolean; hls?: boolean; fallbackUrl?: string };
};
