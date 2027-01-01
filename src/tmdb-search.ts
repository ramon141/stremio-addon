import type { DatabaseSync } from "node:sqlite";
import axios from "axios";
import { Kind, type Card } from "../web/lib/catalog.ts";
import { ApiUrl, REQUEST_TIMEOUT_MS } from "./constants.ts";
import { normalize } from "./parse.ts";

const MAX_RESULTS = 8;

export interface TmdbMatch {
  imdbId: string | null;
  poster: string | null;
  names: string[];
}

interface TmdbSearchResult {
  id: number;
  poster_path: string | null;
  title?: string;
  original_title?: string;
  name?: string;
  original_name?: string;
}

/** Sem espaços nem acentos: "cup head" e "Cuphead" ficam iguais. */
export const compact = (text: string): string => normalize(text).replaceAll(" ", "");

const fileName = (url: string | null): string | null => url?.split("/").at(-1) || null;

/** Procura no TMDB e devolve o que permite achar cada resultado na programação. */
export async function searchTmdb(db: DatabaseSync, text: string, kind: Kind, token: string): Promise<TmdbMatch[]> {
  const type = kind === Kind.Movie ? "movie" : "tv";
  const options = { headers: { Authorization: `Bearer ${token}` }, timeout: REQUEST_TIMEOUT_MS / 4 };
  const { data } = await axios.get<{ results: TmdbSearchResult[] }>(`${ApiUrl.Tmdb}/search/${type}`, {
    ...options,
    params: { query: text, language: "pt-BR" },
  });
  return Promise.all(
    data.results.slice(0, MAX_RESULTS).map(async (result): Promise<TmdbMatch> => {
      // O IMDb ID de cada resultado fica salvo: não é consultado de novo.
      const known = db.prepare("SELECT imdb_id FROM tmdb_ids WHERE type = ? AND tmdb_id = ?").get(type, result.id);
      let imdbId = known?.imdb_id ? String(known.imdb_id) : null;
      if (!known) {
        const external = await axios.get<{ imdb_id: string | null }>(`${ApiUrl.Tmdb}/${type}/${result.id}/external_ids`, options);
        imdbId = external.data.imdb_id || null;
        db.prepare("INSERT OR REPLACE INTO tmdb_ids (type, tmdb_id, imdb_id) VALUES (?, ?, ?)").run(type, result.id, imdbId);
      }
      const names = [result.title, result.original_title, result.name, result.original_name];
      return { imdbId, poster: result.poster_path, names: names.filter((name) => name !== undefined) };
    }),
  );
}

/** Acha os títulos pelo IMDb ID, pela capa ou pelo nome, na ordem de relevância do TMDB. */
export function matchCards(matches: TmdbMatch[], cards: Card[], keysByImdb: (imdbId: string) => string[]): Card[] {
  const found = matches.flatMap((match) => {
    const keys = new Set(match.imdbId ? keysByImdb(match.imdbId) : []);
    const poster = fileName(match.poster);
    const names = new Set(match.names.map(compact).filter(Boolean));
    return cards.filter(
      (card) => keys.has(card.id) || (poster !== null && fileName(card.poster) === poster) || names.has(compact(card.name)),
    );
  });
  return [...new Set(found)];
}
