import assert from "node:assert/strict";
import { test } from "node:test";
import { directAddress } from "./play.ts";

const origin = "http://provedor.test:80/movie/usuario/segredo/1.mp4";

test("só entrega ao aparelho um endereço seguro e sem as credenciais", () => {
  assert.equal(directAddress(origin, "http://cdn.test:80/movie/abc/1.mp4"), "https://cdn.test/movie/abc/1.mp4");
  assert.equal(directAddress(origin, "http://cdn.test/usuario/1.mp4"), null);
  assert.equal(directAddress(origin, "http://cdn.test/1.mp4?token=segredo"), null);
  assert.equal(directAddress(origin, "/movie/usuario/segredo/2.mp4"), null);
  assert.equal(directAddress(origin, undefined), null);
});
