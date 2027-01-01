import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { DEFAULT_DB_PATH } from "./constants.ts";

export const databasePath = (): string => process.env.DB_PATH || DEFAULT_DB_PATH;

export function openDatabase(path = databasePath()): DatabaseSync {
  mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  // Banco antigo: streams é refeita a cada importação, então pode ser recriada. titles nunca é apagada.
  const columns = db.prepare("PRAGMA table_info(streams)").all();
  if (columns.length && !columns.some((column) => column.name === "poster")) db.exec("DROP TABLE streams");
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS titles (
      key TEXT PRIMARY KEY, name TEXT NOT NULL, imdb_id TEXT, provider TEXT
    );
    CREATE TABLE IF NOT EXISTS streams (
      key TEXT NOT NULL, season INTEGER NOT NULL, episode INTEGER NOT NULL,
      language TEXT NOT NULL, name TEXT NOT NULL, url TEXT NOT NULL,
      poster TEXT, category TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS channels (
      id TEXT NOT NULL, name TEXT NOT NULL, category TEXT NOT NULL,
      logo TEXT, quality TEXT NOT NULL, url TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS tmdb_ids (type TEXT NOT NULL, tmdb_id INTEGER NOT NULL, imdb_id TEXT, PRIMARY KEY (type, tmdb_id));
    CREATE TABLE IF NOT EXISTS watched (
      id TEXT NOT NULL, season INTEGER NOT NULL, episode INTEGER NOT NULL, label TEXT NOT NULL, seconds INTEGER NOT NULL,
      PRIMARY KEY (id, season, episode)
    );
    CREATE TABLE IF NOT EXISTS saved (list TEXT NOT NULL, id TEXT NOT NULL, PRIMARY KEY (list, id));
    CREATE INDEX IF NOT EXISTS channels_id ON channels (id);
    CREATE INDEX IF NOT EXISTS titles_imdb ON titles (imdb_id);
    CREATE INDEX IF NOT EXISTS streams_key ON streams (key, season, episode);
  `);
  // Banco com um ponto só por título: passa para um ponto por episódio.
  if (db.prepare("PRAGMA table_info(progress)").all().length) {
    db.exec("BEGIN; INSERT OR IGNORE INTO watched SELECT id, season, episode, label, seconds FROM progress; DROP TABLE progress; COMMIT;");
  }
  return db;
}
