import { createServer } from "node:http";
import sdk from "stremio-addon-sdk";
import { handleAdmin } from "./admin.ts";
import { createApi } from "./api.ts";
import {
  CHANNEL_CATALOG_ID,
  CHANNEL_ID_PREFIX,
  CHANNEL_PAGE_SIZE,
  CHANNEL_TYPE,
  DEFAULT_PORT,
  Language,
  MANIFEST_URL,
  MediaType,
} from "./constants.ts";
import { openDatabase } from "./db.ts";
import { normalize } from "./parse.ts";
import { handlePlay } from "./play.ts";
import { serveStatic } from "./static.ts";

const { addonBuilder, getRouter, publishToCentral } = sdk;

const db = openDatabase();
const findStreams = db.prepare(`
  SELECT DISTINCT s.url, s.language FROM titles t
  JOIN streams s ON s.key = t.key
  WHERE t.imdb_id = ? AND s.season = ? AND s.episode = ?
  ORDER BY s.language DESC
`);

const listChannels = db.prepare(`
  SELECT id, name, category, max(logo) AS logo FROM channels GROUP BY id ORDER BY min(rowid)
`);
const findChannel = db.prepare("SELECT name, category, logo, quality, url FROM channels WHERE id = ?");
const channelPreview = (id: string, row: ReturnType<typeof listChannels.all>[number]) => ({
  id,
  type: CHANNEL_TYPE,
  name: String(row.name),
  genres: [String(row.category)],
  poster: row.logo ? String(row.logo) : undefined,
  logo: row.logo ? String(row.logo) : undefined,
  posterShape: "square" as const,
});

/** As categorias vão no manifesto, então o addon é remontado a cada lista nova. */
function buildRouter() {
  const categories = db
    .prepare("SELECT DISTINCT category FROM channels ORDER BY category")
    .all()
    .map((row) => String(row.category));

  const builder = new addonBuilder({
    id: "org.moviesaddon",
    version: "1.1.0",
    name: "Filmes, Séries e Canais",
    description: "Filmes, séries e canais ao vivo",
    catalogs: [
      {
        type: CHANNEL_TYPE,
        id: CHANNEL_CATALOG_ID,
        name: "Canais ao vivo",
        extra: [{ name: "genre", options: categories }, { name: "search" }, { name: "skip" }],
      },
    ],
    resources: ["catalog", "meta", "stream"],
    types: [MediaType.Movie, MediaType.Series, CHANNEL_TYPE],
    idPrefixes: ["tt", CHANNEL_ID_PREFIX],
  });

  builder.defineCatalogHandler(async ({ extra }) => {
    const search = extra.search ? normalize(extra.search) : "";
    const skip = Number(extra.skip ?? 0);
    const metas = listChannels
      .all()
      .filter((row) => !extra.genre || row.category === extra.genre)
      .filter((row) => normalize(String(row.name)).includes(search))
      .slice(skip, skip + CHANNEL_PAGE_SIZE)
      .map((row) => channelPreview(String(row.id), row));
    return { metas };
  });

  builder.defineMetaHandler(async ({ id }) => {
    const row = findChannel.get(id);
    if (!row) throw new Error(`Canal desconhecido: ${id}`);
    return { meta: channelPreview(id, row) };
  });

  builder.defineStreamHandler(async ({ type, id }) => {
    console.log(`Solicitado stream para o ID: ${id}`);
    if (id.startsWith(CHANNEL_ID_PREFIX)) {
      const channelStreams = findChannel.all(id).map((row) => ({
        url: String(row.url),
        title: String(row.quality),
        behaviorHints: { notWebReady: true },
      }));
      return { streams: channelStreams };
    }
    const [imdbId, season = "0", episode = "0"] = id.split(":");
    const streams = findStreams.all(imdbId, Number(season), Number(episode)).map((row) => {
      const portuguese = row.language === Language.Portuguese;
      const title = type === MediaType.Movie ? (portuguese ? "🇧🇷" : "🇺🇸") : portuguese ? "PT" : "EN";
      return { url: String(row.url), title };
    });
    return { streams };
  });

  return getRouter(builder.getInterface());
}

let router = buildRouter();
const port = Number(process.env.PORT || DEFAULT_PORT);

const api = createApi(db);
const onListSaved = (): void => {
  router = buildRouter();
  api.reset();
};

createServer((request, response) => {
  if (api.handle(request, response)) return;
  if (handlePlay(request, response, db)) return;
  if (handleAdmin(request, response, db, onListSaved)) return;
  // O que não for rota do Stremio é arquivo do site.
  router(request, response, () => void serveStatic(response, request.url?.split("?")[0] ?? "/"));
}).listen(port, () => console.log(`Addon em http://127.0.0.1:${port}/manifest.json`));

if (process.env.PUBLISH !== "false") {
  // A tipagem do SDK diz void, mas a função devolve uma promise.
  Promise.resolve(publishToCentral(MANIFEST_URL)).catch((error: Error) => {
    console.log("Erro ao publicar no Central:", error.message);
  });
}
