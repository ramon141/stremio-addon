import type { IncomingMessage, ServerResponse } from "node:http";
import type { DatabaseSync } from "node:sqlite";
import axios from "axios";
import {
  ApiRoute,
  Kind,
  PAGE_SIZE,
  type Browse,
  type Card,
  type Detail,
  type Hero,
  type Home,
  type PlaySource,
  type Row,
  type Season,
} from "../web/lib/catalog.ts";
import { ApiUrl, CHANNEL_ID_PREFIX, FIRST_CHANNEL_CATEGORIES, Language, REQUEST_TIMEOUT_MS } from "./constants.ts";
import { isSavedList, markProgress, markSaved, readProgress, readSaved } from "./saved.ts";
import { compact, matchCards, searchTmdb, type TmdbMatch } from "./tmdb-search.ts";

const ROW_SIZE = 20;
const HERO_SIZE = 6;
const HERO_CANDIDATES = 18;
const ROWS_PER_KIND = { [Kind.Channel]: 4, [Kind.Movie]: 8, [Kind.Series]: 8 } as const;
const FIRST_CATEGORY = "Lancamentos";
const STALE_MS = 60_000;

interface Entry {
  card: Card;
  search: string;
}

interface Catalog {
  entries: Entry[];
  byId: Map<string, Card>;
  version: number;
  builtAt: number;
}

interface TmdbMeta {
  backdrop: string | null;
  overview: string | null;
  year: number | null;
  rating: number | null;
}

interface TmdbResult {
  backdrop_path?: string | null;
  overview?: string;
  release_date?: string;
  first_air_date?: string;
  vote_average?: number;
}

const NO_META: TmdbMeta = { backdrop: null, overview: null, year: null, rating: null };

export function createApi(db: DatabaseSync) {
  let catalog: Catalog | null = null;
  const metaCache = new Map<string, Promise<TmdbMeta>>();
  const searchCache = new Map<string, Promise<TmdbMatch[]>>();

  const dataVersion = (): number => Number(db.prepare("PRAGMA data_version").get()?.data_version);

  const priority = (category: string): number => {
    const position = FIRST_CHANNEL_CATEGORIES.indexOf(category);
    return position < 0 ? FIRST_CHANNEL_CATEGORIES.length : position;
  };
  const byCategory = (first: string, second: string): number =>
    priority(first) - priority(second) || first.localeCompare(second, "pt-BR");

  /** Os ~25 mil cartões ficam em memória: agrupar 300 mil linhas a cada pedido seria lento. */
  function load(): Catalog {
    const version = dataVersion();
    // Outra conexão (a importação) grava o tempo todo; refaz no máximo uma vez por minuto.
    if (catalog && (catalog.version === version || Date.now() - catalog.builtAt < STALE_MS)) return catalog;

    const videos = db
      .prepare("SELECT key AS id, name, poster, category, min(rowid) AS first FROM streams GROUP BY key ORDER BY first DESC")
      .all()
      .map((row): Card => ({
        id: String(row.id),
        kind: String(row.id).startsWith(`${Kind.Movie}|`) ? Kind.Movie : Kind.Series,
        name: String(row.name),
        poster: row.poster ? String(row.poster) : null,
        category: String(row.category),
      }));
    const channels = db
      .prepare("SELECT id, name, max(logo) AS poster, category, min(rowid) AS first FROM channels GROUP BY id ORDER BY first")
      .all()
      .map((row): Card => ({
        id: String(row.id),
        kind: Kind.Channel,
        name: String(row.name),
        poster: row.poster ? String(row.poster) : null,
        category: String(row.category),
      }))
      // A ordenação mantém a ordem da lista dentro de cada categoria.
      .sort((first, second) => byCategory(first.category, second.category));
    const cards = [...channels, ...videos];
    // Filmes e séries são listados em ordem alfabética; canais mantêm a ordem por categoria.
    const byName = new Intl.Collator("pt-BR", { numeric: true });
    const listed = [...channels, ...videos.toSorted((first, second) => byName.compare(first.name, second.name))];
    catalog = {
      entries: listed.map((card) => ({ card, search: compact(card.name) })),
      byId: new Map(cards.map((card) => [card.id, card])),
      version,
      builtAt: Date.now(),
    };
    return catalog;
  }

  async function fetchMeta(imdbId: string, kind: Kind, token: string): Promise<TmdbMeta> {
    const { data } = await axios.get<{ movie_results: TmdbResult[]; tv_results: TmdbResult[] }>(
      `${ApiUrl.Tmdb}/find/${encodeURIComponent(imdbId)}`,
      {
        params: { external_source: "imdb_id", language: "pt-BR" },
        headers: { Authorization: `Bearer ${token}` },
        timeout: REQUEST_TIMEOUT_MS / 4,
      },
    );
    const result = kind === Kind.Movie ? data.movie_results[0] : data.tv_results[0];
    if (!result) return NO_META;
    const year = Number((result.release_date ?? result.first_air_date ?? "").slice(0, 4));
    return {
      backdrop: result.backdrop_path ? `https://image.tmdb.org/t/p/w1280${result.backdrop_path}` : null,
      overview: result.overview || null,
      year: year || null,
      rating: result.vote_average || null,
    };
  }

  function meta(card: Card): Promise<TmdbMeta> {
    const token = process.env.TMDB_API_TOKEN;
    const row = db.prepare("SELECT imdb_id FROM titles WHERE key = ?").get(card.id);
    if (!token || !row?.imdb_id) return Promise.resolve(NO_META);
    const imdbId = String(row.imdb_id);
    let cached = metaCache.get(imdbId);
    if (!cached) {
      // Falha não fica guardada: o próximo pedido tenta de novo.
      cached = fetchMeta(imdbId, card.kind, token).catch(() => {
        metaCache.delete(imdbId);
        return NO_META;
      });
      metaCache.set(imdbId, cached);
    }
    return cached;
  }

  function categoriesBySize(cards: Card[]): [string, Card[]][] {
    const groups = new Map<string, Card[]>();
    for (const card of cards) {
      const group = groups.get(card.category);
      if (group) group.push(card);
      else groups.set(card.category, [card]);
    }
    const rank = ([name, items]: [string, Card[]]) => (name === FIRST_CATEGORY ? Infinity : items.length);
    return [...groups].sort((a, b) => rank(b) - rank(a));
  }

  async function heroes(all: Card[]): Promise<Hero[]> {
    const identified = new Set(
      db.prepare("SELECT key FROM titles WHERE imdb_id IS NOT NULL").all().map((row) => String(row.key)),
    );
    const videos = all.filter((card) => card.poster && identified.has(card.id));
    const launches = videos.filter((card) => card.category === FIRST_CATEGORY);
    const series = videos.filter((card) => card.kind === Kind.Series);
    // Intercala lançamentos e séries, sem repetir.
    const mixed = Array.from({ length: HERO_CANDIDATES }, (_, i) => [launches[i], series[i], videos[i]]).flat();
    const candidates = [...new Set(mixed.filter((card) => card !== undefined))].slice(0, HERO_CANDIDATES);
    const enriched = await Promise.all(
      candidates.map(async (card): Promise<Hero> => {
        const { backdrop, overview } = await meta(card);
        return { ...card, backdrop, overview };
      }),
    );
    const complete = enriched.filter((hero) => hero.backdrop && hero.overview);
    return (complete.length ? complete : enriched).slice(0, HERO_SIZE);
  }

  async function home(): Promise<Home> {
    // A página inicial do site mostra os mais novos primeiro: usa a ordem da lista.
    const cards = [...load().byId.values()];
    const rows: Row[] = [Kind.Channel, Kind.Movie, Kind.Series].flatMap((kind) =>
      categoriesBySize(cards.filter((card) => card.kind === kind))
        .slice(0, ROWS_PER_KIND[kind])
        .map(([category, items]) => ({
          title: category,
          kind,
          category,
          items: [...items.filter((card) => card.poster), ...items.filter((card) => !card.poster)].slice(0, ROW_SIZE),
        })),
    );
    return { hero: await heroes(cards), rows };
  }

  /** Nome que não existe na lista: pergunta ao TMDB quais títulos são esses. */
  async function findOutside(text: string, kind: string | null, cards: Card[]): Promise<Card[]> {
    const token = process.env.TMDB_API_TOKEN;
    if (!token || (kind !== Kind.Movie && kind !== Kind.Series)) return [];
    const key = `${kind}|${compact(text)}`;
    let cached = searchCache.get(key);
    if (!cached) {
      cached = searchTmdb(db, text, kind, token).catch((error: Error) => {
        console.log(error.message);
        searchCache.delete(key);
        return [];
      });
      searchCache.set(key, cached);
    }
    const byImdb = db.prepare("SELECT key FROM titles WHERE imdb_id = ?");
    return matchCards(await cached, cards, (imdbId) => byImdb.all(imdbId).map((row) => String(row.key)));
  }

  async function browse(query: URLSearchParams): Promise<Browse> {
    const kind = query.get("kind");
    const category = query.get("category");
    const search = compact(query.get("search") ?? "");
    const skip = Math.max(0, Math.trunc(Number(query.get("skip"))) || 0);
    const ofKind = load().entries.filter((entry) => !kind || entry.card.kind === kind);
    let matches = ofKind
      .filter((entry) => (!category || entry.card.category === category) && entry.search.includes(search))
      .map((entry) => entry.card);
    if (search && !category && !matches.length) {
      matches = await findOutside(query.get("search") ?? "", kind, ofKind.map((entry) => entry.card));
    }
    return {
      items: matches.slice(skip, skip + PAGE_SIZE),
      total: matches.length,
      categories: [...new Set(ofKind.map((entry) => entry.card.category))].sort(byCategory),
    };
  }

  function channelSources(id: string): PlaySource[] {
    return db
      .prepare("SELECT rowid AS row, quality FROM channels WHERE id = ? ORDER BY rowid")
      .all(id)
      .map((row) => ({ url: `/play/channel/${row.row}`, label: String(row.quality) }));
  }

  /** Numera rótulos repetidos: "Dublado", "Dublado 2". */
  function addSource(sources: PlaySource[], rowid: number, language: string): void {
    const label = language === Language.Portuguese ? "Dublado" : "Legendado";
    const same = sources.filter((source) => source.label.startsWith(label)).length;
    sources.push({ url: `/play/video/${rowid}`, label: same ? `${label} ${same + 1}` : label });
  }

  async function detail(id: string): Promise<Detail | null> {
    const card = load().byId.get(id);
    if (!card) return null;
    if (id.startsWith(CHANNEL_ID_PREFIX)) {
      return { ...card, ...NO_META, sources: channelSources(id), seasons: [], progress: null };
    }
    const rows = db
      .prepare(
        "SELECT rowid AS row, season, episode, language FROM streams WHERE key = ? ORDER BY season, episode, language DESC, rowid",
      )
      .all(id);
    const sources: PlaySource[] = [];
    const seasons: Season[] = [];
    for (const row of rows) {
      if (card.kind === Kind.Movie) {
        addSource(sources, Number(row.row), String(row.language));
        continue;
      }
      let season = seasons.at(-1);
      if (season?.season !== Number(row.season)) seasons.push((season = { season: Number(row.season), episodes: [] }));
      let episode = season.episodes.at(-1);
      if (episode?.episode !== Number(row.episode)) {
        season.episodes.push((episode = { episode: Number(row.episode), sources: [] }));
      }
      addSource(episode.sources, Number(row.row), String(row.language));
    }
    return { ...card, ...(await meta(card)), sources, seasons, progress: readProgress(db, id) };
  }

  function send(response: ServerResponse, status: number, body: object): void {
    response.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
    response.end(JSON.stringify(body));
  }

  function saved(response: ServerResponse, method: string | undefined, query: URLSearchParams): void {
    const list = query.get("list");
    const id = query.get("id");
    if (method === "POST") {
      if (!isSavedList(list) || !id) return send(response, 400, { error: "Pedido inválido." });
      markSaved(db, list, id, query.get("on") === "1");
    }
    send(response, 200, readSaved(db, load().byId));
  }

  function progress(response: ServerResponse, method: string | undefined, query: URLSearchParams): void {
    const id = query.get("id");
    const seconds = Math.trunc(Number(query.get("seconds")));
    if (method !== "POST" || !id || !Number.isFinite(seconds)) return send(response, 400, { error: "Pedido inválido." });
    markProgress(db, id, {
      season: Number(query.get("season")) || 0,
      episode: Number(query.get("episode")) || 0,
      label: query.get("label") ?? "",
      seconds,
    });
    send(response, 200, {});
  }

  async function respond(request: IncomingMessage, response: ServerResponse, path: string, query: URLSearchParams): Promise<void> {
    if (path === ApiRoute.Progress) return progress(response, request.method, query);
    if (path === ApiRoute.Saved) return saved(response, request.method, query);
    if (path === ApiRoute.Home) return send(response, 200, await home());
    if (path === ApiRoute.Browse) return send(response, 200, await browse(query));
    const found = path === ApiRoute.Detail ? await detail(query.get("id") ?? "") : null;
    if (found) return send(response, 200, found);
    send(response, 404, { error: "Não encontrado." });
  }

  return {
    /** Chamado quando uma lista nova é gravada. */
    reset(): void {
      catalog = null;
    },
    /** Retorna false quando a rota não é da API do site. */
    handle(request: IncomingMessage, response: ServerResponse): boolean {
      const [path, ...query] = (request.url ?? "").split("?");
      if (!path.startsWith("/api/")) return false;
      respond(request, response, path, new URLSearchParams(query.join("?"))).catch((error: Error) => {
        console.log(error.message);
        if (!response.headersSent) send(response, 500, { error: "Falha ao ler o catálogo." });
      });
      return true;
    },
  };
}
