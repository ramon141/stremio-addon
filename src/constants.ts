export const MediaType = { Movie: "movie", Series: "series" } as const;
export type MediaType = (typeof MediaType)[keyof typeof MediaType];

export const Language = { Portuguese: "portuguese", English: "english" } as const;
export type Language = (typeof Language)[keyof typeof Language];

export const ProviderName = { Tmdb: "tmdb", Tvdb: "tvdb", Omdb: "omdb" } as const;
export type ProviderName = (typeof ProviderName)[keyof typeof ProviderName];

export const CHANNEL_ID_PREFIX = "tv:";
export const CHANNEL_GROUP = "Canais";
/** Categorias que aparecem primeiro, nesta ordem; as outras seguem em ordem alfabética. */
export const FIRST_CHANNEL_CATEGORIES: readonly string[] = ["Globo", "Abertos", "RecordTV"];
export const DEFAULT_QUALITY = "SD";

export const ApiUrl = {
  Tmdb: "https://api.themoviedb.org/3",
  Tvdb: "https://api4.thetvdb.com/v4",
  Omdb: "https://www.omdbapi.com/",
} as const;

export const Workers = { [ProviderName.Tmdb]: 20, [ProviderName.Tvdb]: 8, [ProviderName.Omdb]: 2 } as const;

export const HttpStatus = { Unauthorized: 401, TooManyRequests: 429, ServerError: 500 } as const;

export const REQUEST_TIMEOUT_MS = 20_000;
export const REQUEST_ATTEMPTS = 3;
export const RETRY_DELAY_MS = 2_000;
export const MAX_CONSECUTIVE_ERRORS = 10;
export const PROGRESS_EVERY = 100;

export const DEFAULT_DB_PATH = "data/addon.db";
export const CORRECTIONS_FILE = "correcoes.txt";
export const MANUAL_SOURCE = "manual";
export const NOT_FOUND_FILE = "nao-encontrados.txt";
export const DEFAULT_PORT = 7000;

export const LOGIN_PATH = "/login";
export const SESSION_COOKIE = "sessao";
export const SESSION_SECONDS = 10 * 365 * 24 * 60 * 60;
export const LOGIN_ATTEMPTS = 10;
export const LOGIN_WINDOW_MS = 10 * 60_000;

export const AdminRoute = {
  Page: "/admin",
  Status: "/admin/status",
  Upload: "/admin/upload",
  Url: "/admin/url",
  Refresh: "/admin/refresh",
} as const;
export const ADMIN_HEADER = "x-admin";
export const PLAYLIST_FILE = "lista.m3u";
export const PLAYLIST_HEADER = "#EXTM3U";
export const PLAYLIST_USER_AGENT = "VLC/3.0.20";
export const MAX_PLAYLIST_BYTES = 300 * 1024 * 1024;
export const MAX_URL_BODY_BYTES = 8 * 1024;
export const DOWNLOAD_TIMEOUT_MS = 5 * 60_000;
export const PLAYLIST_LINK_FILE = "lista-link.txt";
export const REFRESH_INTERVAL_MS = 24 * 60 * 60_000;
export const REFRESH_RETRY_MS = 60 * 60_000;
export const REFRESH_CHECK_MS = 60_000;
