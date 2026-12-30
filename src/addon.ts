import sdk from "stremio-addon-sdk";
import { DEFAULT_PORT, Language, MANIFEST_URL, MediaType } from "./constants.ts";
import { openDatabase } from "./db.ts";

const { addonBuilder, serveHTTP, publishToCentral } = sdk;

const db = openDatabase();
const findStreams = db.prepare(`
  SELECT DISTINCT s.url, s.language FROM titles t
  JOIN streams s ON s.key = t.key
  WHERE t.imdb_id = ? AND s.season = ? AND s.episode = ?
  ORDER BY s.language DESC
`);

const builder = new addonBuilder({
  id: "org.moviesaddon",
  version: "1.0.0",
  name: "Add-on de Filmes",
  description: "Streams de filmes e séries",
  catalogs: [],
  resources: ["stream"],
  types: [MediaType.Movie, MediaType.Series],
  idPrefixes: ["tt"],
});

builder.defineStreamHandler(async ({ type, id }) => {
  console.log(`Solicitado stream para o ID: ${id}`);
  const [imdbId, season = "0", episode = "0"] = id.split(":");
  const streams = findStreams.all(imdbId, Number(season), Number(episode)).map((row) => {
    const portuguese = row.language === Language.Portuguese;
    const title = type === MediaType.Movie ? (portuguese ? "🇧🇷" : "🇺🇸") : portuguese ? "PT" : "EN";
    return { url: String(row.url), title };
  });
  return { streams };
});

serveHTTP(builder.getInterface(), { port: Number(process.env.PORT || DEFAULT_PORT) });
// A tipagem do SDK diz void, mas a função devolve uma promise.
Promise.resolve(publishToCentral(MANIFEST_URL)).catch((error: Error) => {
  console.log("Erro ao publicar no Central:", error.message);
});
