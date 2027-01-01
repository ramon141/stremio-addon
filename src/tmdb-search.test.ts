import assert from "node:assert/strict";
import { test } from "node:test";
import { Kind, type Card } from "../web/lib/catalog.ts";
import { matchCards } from "./tmdb-search.ts";

test("acha por IMDb ID, capa ou nome, sem repetir", () => {
  const card = (id: string, name: string, poster: string): Card => ({ id, name, poster, kind: Kind.Movie, category: "Filmes" });
  const cards = [card("1", "Um", "https://x/um.jpg"), card("2", "Dois", "https://x/dois.jpg"), card("3", "Cup Head", ""), card("4", "Outro", "")];
  const matches = [
    { imdbId: "tt1", poster: "/dois.jpg", names: [] },
    { imdbId: null, poster: null, names: ["Cuphead", ""] },
    { imdbId: "tt1", poster: null, names: [] },
  ];
  assert.deepEqual(matchCards(matches, cards, (imdbId) => (imdbId === "tt1" ? ["1"] : [])).map((found) => found.id), ["1", "2", "3"]);
});
