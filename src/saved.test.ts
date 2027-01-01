import assert from "node:assert/strict";
import { test } from "node:test";
import { Kind, SavedList, type Card } from "../web/lib/catalog.ts";
import { openDatabase } from "./db.ts";
import { markProgress, markSaved, readProgress, readSaved } from "./saved.ts";

test("listas guardadas: mais recente primeiro, sem repetir, remove e ignora o que sumiu", () => {
  const db = openDatabase(":memory:");
  const cards = new Map(
    ["globo", "sbt"].map((id): [string, Card] => [id, { id, kind: Kind.Channel, name: id, poster: null, category: "Abertos" }]),
  );
  for (const id of ["globo", "sbt", "globo", "sumiu"]) markSaved(db, SavedList.Favorites, id, true);
  assert.deepEqual(readSaved(db, cards).favorites.map((card) => card.id), ["globo", "sbt"]);
  markSaved(db, SavedList.Favorites, "globo", false);
  assert.deepEqual(readSaved(db, cards).favorites.map((card) => card.id), ["sbt"]);
  assert.deepEqual(readSaved(db, cards).recent, []);
});

test("onde parou: guarda o último ponto e esquece quando termina", () => {
  const db = openDatabase(":memory:");
  const progress = { season: 1, episode: 3, label: "Dublado", seconds: 600 };
  markProgress(db, "serie", { ...progress, seconds: 90 });
  markProgress(db, "serie", progress);
  assert.deepEqual(readProgress(db, "serie"), progress);
  markProgress(db, "serie", { ...progress, seconds: -1 });
  assert.equal(readProgress(db, "serie"), null);
});
