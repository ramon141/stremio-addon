import assert from "node:assert/strict";
import { test } from "node:test";
import { staticFile } from "./static.ts";

test("arquivos estáticos não saem da pasta nem expõem a administração", () => {
  assert.match(staticFile("/") ?? "", /web\/out\/index\.html$/);
  assert.match(staticFile("/admin", true) ?? "", /web\/out\/admin\.html$/);
  for (const path of ["/../../.env", "/%2e%2e/%2e%2e/.env", "/admin.html", "//admin", "/x/../admin.txt", "/%"]) {
    assert.equal(staticFile(path), null, path);
  }
});
