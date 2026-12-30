import { createReadStream, existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { parseArgs } from "node:util";
import { CORRECTIONS_FILE, MANUAL_SOURCE, MAX_CONSECUTIVE_ERRORS, NOT_FOUND_FILE, PROGRESS_EVERY, ProviderName } from "./constants.ts";
import { databasePath, openDatabase } from "./db.ts";
import { createGrouper, normalize, parseChannel, parseCorrections, parseEntry } from "./parse.ts";
import { createProviders, ProviderDisabled, type Provider, type Query } from "./providers.ts";

interface Job extends Query {
  key: string;
}

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { limit: { type: "string" }, retry: { type: "boolean" } },
});
const playlist = positionals[0];
if (!playlist) throw new Error("Uso: npm run import -- caminho/da/lista.m3u [--limit 100] [--retry]");

const providers = createProviders(process.env);
if (providers.length === 0) console.log("Sem chaves: filmes e séries novos ficam sem identificação.");

const dbPath = databasePath();
const db = openDatabase(dbPath);
const jobs = new Map<string, Job>();
const groupKey = createGrouper();
const insertStream = db.prepare("INSERT INTO streams VALUES (?, ?, ?, ?, ?, ?, ?, ?)");

// Os vídeos são regravados a cada importação; os códigos já descobertos são reaproveitados.
const insertChannel = db.prepare("INSERT INTO channels VALUES (?, ?, ?, ?, ?, ?)");
let streams = 0;
let channels = 0;
let info = "";
db.exec("BEGIN; DELETE FROM streams; DELETE FROM channels");
for await (const line of createInterface({ input: createReadStream(playlist), crlfDelay: Infinity })) {
  if (line.startsWith("#EXTINF")) {
    info = line;
    continue;
  }
  if (!info || line.startsWith("#")) continue;
  const item = parseEntry(info, line.trim());
  const channel = item ? null : parseChannel(info, line.trim());
  info = "";
  if (channel) {
    insertChannel.run(channel.id, channel.name, channel.category, channel.logo, channel.quality, channel.url);
    channels++;
  }
  if (!item) continue;
  const key = groupKey(item);
  const job = jobs.get(key) ?? { key, type: item.type, title: item.title, year: item.year, posters: new Set<string>() };
  if (item.poster) job.posters.add(item.poster);
  jobs.set(key, job);
  insertStream.run(key, item.season, item.episode, item.language, item.title, item.url, item.image, item.category);
  streams++;
}
if (streams === 0 && channels === 0) {
  db.exec("ROLLBACK");
  throw new Error("Nada reconhecido na lista; banco mantido como estava.");
}
db.exec("COMMIT");

const saveTitle = db.prepare("INSERT OR REPLACE INTO titles VALUES (?, ?, ?, ?)");
const corrections = existsSync(CORRECTIONS_FILE)
  ? parseCorrections(readFileSync(CORRECTIONS_FILE, "utf8"))
  : new Map<string, string>();
for (const job of jobs.values()) {
  const imdbId = corrections.get(normalize(job.title));
  if (imdbId) saveTitle.run(job.key, job.title, imdbId, MANUAL_SOURCE);
}

// Por padrão consulta só títulos novos; com --retry, só os que não foram encontrados antes.
const saved = new Map(
  db.prepare("SELECT key, imdb_id FROM titles").all().map((row) => [String(row.key), row.imdb_id !== null]),
);
const pending = [...jobs.values()]
  .filter((job) => (values.retry ? saved.get(job.key) === false : !saved.has(job.key)))
  .slice(0, Number(values.limit ?? Infinity));
console.log(JSON.stringify({ videos: streams, canais: channels, titulos: jobs.size, aConsultar: pending.length }));

const found: Record<ProviderName, number> = {
  [ProviderName.Tmdb]: 0,
  [ProviderName.Tvdb]: 0,
  [ProviderName.Omdb]: 0,
};
const errorsInRow = new Map<ProviderName, number>();
let next = 0;
let done = 0;
let notFound = 0;
let failed = 0;

/** Tenta primeiro o provedor do trabalhador e, se não achar, os demais. */
async function resolve(job: Job, first: Provider): Promise<void> {
  let hadError = false;
  for (const provider of [first, ...providers.filter((other) => other !== first)]) {
    if (provider.disabled) continue;
    try {
      const imdbId = await provider.find(job);
      errorsInRow.set(provider.name, 0);
      if (imdbId) {
        saveTitle.run(job.key, job.title, imdbId, provider.name);
        found[provider.name]++;
        return;
      }
    } catch (error) {
      hadError = true;
      const message = error instanceof Error ? error.message : String(error);
      const errors = (errorsInRow.get(provider.name) ?? 0) + 1;
      errorsInRow.set(provider.name, errors);
      if ((error instanceof ProviderDisabled || errors >= MAX_CONSECUTIVE_ERRORS) && !provider.disabled) {
        provider.disabled = true;
        console.log(`${provider.name} desativado: ${message}`);
      }
    }
  }
  // Com erro ou sem provedor, não grava: a próxima importação tenta de novo.
  if (hadError || providers.every((provider) => provider.disabled)) {
    failed++;
    return;
  }
  saveTitle.run(job.key, job.title, null, null);
  notFound++;
}

const report = () => console.log(JSON.stringify({ feitos: done, de: pending.length, found, notFound, failed }));

await Promise.all(
  providers.flatMap((provider) =>
    Array.from({ length: provider.workers }, async () => {
      while (!provider.disabled && next < pending.length) {
        await resolve(pending[next++], provider);
        if (++done % PROGRESS_EVERY === 0) report();
      }
    }),
  ),
);
report();

const missing = db.prepare("SELECT name FROM titles WHERE imdb_id IS NULL ORDER BY name").all();
writeFileSync(join(dirname(dbPath), NOT_FOUND_FILE), missing.map((row) => String(row.name)).join("\n"));
db.close();
