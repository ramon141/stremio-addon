import assert from "node:assert/strict";
import { test } from "node:test";
import { Language } from "./constants.ts";
import { createGrouper, parseChannel, parseCorrections, parseEntry, type Item } from "./parse.ts";

const entry = (name: string, path: string, logo = ""): Item => {
  const item = parseEntry(`#EXTINF:-1 tvg-name="${name}" tvg-logo="${logo}" group-title="X",${name}`, `http://h/${path}/u/p/1.mp4`);
  assert.ok(item);
  return item;
};

test("episódio, idioma e ano", () => {
  const item = entry("Dexter [L] (2006) S02E05", "series");
  assert.deepEqual(
    [item.title, item.year, item.season, item.episode, item.language],
    ["Dexter", 2006, 2, 5, Language.English],
  );
  assert.equal(entry("Apenas um Show 1x2", "series").episode, 2);
});

test("canal ao vivo é ignorado", () => {
  assert.equal(parseEntry('#EXTINF:-1 tvg-name="CNN" group-title="Canais",CNN', "http://h/u/p/1"), null);
});

test("variações do mesmo título viram uma consulta", () => {
  const key = createGrouper();
  const logo = "https://image.tmdb.org/t/p/w600/abc.jpg";
  const first = key(entry("Apenas um Show S01E01", "series", logo));
  assert.equal(key(entry("Apenas um Sho S01E02", "series", logo)), first);
  assert.equal(key(entry("APENAS UM SHOW [L] S01E03", "series")), first);
});

test("correções manuais e marca de remake", () => {
  assert.equal(entry("Meia Noite e um (Remake)", "movie").title, "Meia Noite e um");
  assert.deepEqual([...parseCorrections("# x=tt1\nO Título: A=tt123\r\n")], [["o titulo a", "tt123"]]);
});

test("qualidades do mesmo canal se juntam", () => {
  const channel = (name: string) =>
    parseChannel(`#EXTINF:-1 tvg-name="${name}" group-title="Canais | Notícias",${name}`, "http://h/u/p/1");
  const full = channel("CNN Brasil FHD [H265]");
  assert.deepEqual([full?.name, full?.quality, full?.category], ["CNN Brasil", "FHD H265", "Notícias"]);
  assert.equal(channel("CNN Brasil SD")?.id, full?.id);
  assert.notEqual(channel("Telecine+")?.id, channel("Telecine")?.id);
});

test("capa completa e categoria", () => {
  const item = parseEntry(
    '#EXTINF:-1 tvg-name="X" tvg-logo="http://image.tmdb.org//t/p/w600/a.jpg" group-title="Filmes | Drama",X',
    "http://h/movie/u/p/1.mp4",
  );
  assert.deepEqual([item?.image, item?.category], ["https://image.tmdb.org/t/p/w600/a.jpg", "Drama"]);
});
