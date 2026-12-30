import { setTimeout as sleep } from "node:timers/promises";
import axios, { type AxiosRequestConfig } from "axios";
import {
  ApiUrl,
  HttpStatus,
  MediaType,
  ProviderName,
  REQUEST_ATTEMPTS,
  REQUEST_TIMEOUT_MS,
  RETRY_DELAY_MS,
  Workers,
} from "./constants.ts";
import { normalize } from "./parse.ts";

export interface Query {
  type: MediaType;
  title: string;
  year: number | null;
  posters: Set<string>;
}

export interface Provider {
  name: ProviderName;
  workers: number;
  disabled: boolean;
  find(query: Query): Promise<string | null>;
}

/** Chave recusada ou cota diária esgotada: o provedor sai da rodada. */
export class ProviderDisabled extends Error {}

const http = axios.create({ timeout: REQUEST_TIMEOUT_MS });

async function request<T>(config: AxiosRequestConfig): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return (await http.request<T>(config)).data;
    } catch (error) {
      if (!axios.isAxiosError(error)) throw error;
      const status = error.response?.status;
      // As mensagens não incluem a URL, que pode carregar a chave.
      const reason = status ? `HTTP ${status}` : error.message;
      if (status === HttpStatus.Unauthorized) throw new ProviderDisabled(reason);
      const retry = !status || status === HttpStatus.TooManyRequests || status >= HttpStatus.ServerError;
      if (!retry || attempt === REQUEST_ATTEMPTS) throw new Error(reason);
      await sleep(attempt * RETRY_DELAY_MS);
    }
  }
}

const sameTitle = (wanted: string, candidates: (string | undefined)[]): boolean =>
  candidates.some((candidate) => candidate !== undefined && normalize(candidate) === normalize(wanted));

const sameYear = (wanted: number | null, date: string | undefined): boolean =>
  wanted === null || !date || Math.abs(Number(date.slice(0, 4)) - wanted) <= 1;

interface TmdbResult {
  id: number;
  title?: string;
  original_title?: string;
  name?: string;
  original_name?: string;
  poster_path: string | null;
  release_date?: string;
  first_air_date?: string;
}

function tmdb(token: string): Provider {
  const get = <T>(url: string, params?: Record<string, string>) =>
    request<T>({ baseURL: ApiUrl.Tmdb, url, params, headers: { Authorization: `Bearer ${token}` } });

  return {
    name: ProviderName.Tmdb,
    workers: Workers[ProviderName.Tmdb],
    disabled: false,
    async find({ type, title, year, posters }) {
      const kind = type === MediaType.Movie ? "movie" : "tv";
      const search = await get<{ results: TmdbResult[] }>(`/search/${kind}`, { language: "pt-BR", query: title });
      const match =
        search.results.find((r) => r.poster_path !== null && posters.has(r.poster_path)) ??
        search.results.find(
          (r) =>
            sameTitle(title, [r.title, r.original_title, r.name, r.original_name]) &&
            sameYear(year, r.release_date ?? r.first_air_date),
        );
      if (!match) return null;
      const ids = await get<{ imdb_id?: string | null }>(`/${kind}/${match.id}/external_ids`);
      return ids.imdb_id || null;
    },
  };
}

interface TvdbResult {
  name: string;
  year?: string;
  aliases?: string[];
  translations?: Record<string, string>;
  remote_ids?: { id: string; sourceName: string }[];
}

function tvdb(apiKey: string): Provider {
  let token: Promise<string> | undefined;
  const login = async (): Promise<string> => {
    const body = await request<{ data: { token: string } }>({
      method: "POST",
      baseURL: ApiUrl.Tvdb,
      url: "/login",
      data: { apikey: apiKey },
    });
    return body.data.token;
  };

  return {
    name: ProviderName.Tvdb,
    workers: Workers[ProviderName.Tvdb],
    disabled: false,
    async find({ type, title, year }) {
      // Se o login falhar, a próxima consulta tenta de novo.
      token ??= login().catch((error: Error) => {
        token = undefined;
        throw error;
      });
      const body = await request<{ data?: TvdbResult[] }>({
        baseURL: ApiUrl.Tvdb,
        url: "/search",
        params: { type, limit: 10, query: title },
        headers: { Authorization: `Bearer ${await token}` },
      });
      const match = body.data?.find(
        (r) =>
          sameTitle(title, [r.name, r.translations?.por, r.translations?.pt, ...(r.aliases ?? [])]) &&
          sameYear(year, r.year),
      );
      return match?.remote_ids?.find((remote) => remote.sourceName === "IMDB")?.id ?? null;
    },
  };
}

interface OmdbResult {
  Response: "True" | "False";
  Title?: string;
  Year?: string;
  imdbID?: string;
  Error?: string;
}

function omdb(apiKey: string): Provider {
  return {
    name: ProviderName.Omdb,
    workers: Workers[ProviderName.Omdb],
    disabled: false,
    async find({ type, title, year }) {
      const body = await request<OmdbResult>({
        url: ApiUrl.Omdb,
        params: { apikey: apiKey, t: title, type, y: year ?? undefined },
      });
      return sameTitle(title, [body.Title]) ? (body.imdbID ?? null) : null;
    },
  };
}

export function createProviders(env: NodeJS.ProcessEnv): Provider[] {
  return [
    env.TMDB_API_TOKEN ? tmdb(env.TMDB_API_TOKEN) : null,
    env.TVDB_API_KEY ? tvdb(env.TVDB_API_KEY) : null,
    env.OMDB_API_KEY ? omdb(env.OMDB_API_KEY) : null,
  ].filter((provider) => provider !== null);
}
