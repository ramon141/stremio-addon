import assert from "node:assert/strict";
import { test } from "node:test";
import { hasSession, isPublicPath, sessionToken } from "./access.ts";

test("só arquivos do Next dispensam senha, sem atalho por '..'", () => {
  assert.ok(isPublicPath("/_next/static/app.js"));
  assert.ok(isPublicPath("/logo.svg"));
  assert.ok(!isPublicPath("/_next/../api/home"));
  assert.ok(!isPublicPath("/_next/%2e%2e/api/home"));
  assert.ok(!isPublicPath("/api/home"));
});

test("sessão vale só com a senha atual", () => {
  const cookie = `outro=1; sessao=${sessionToken("123")}`;
  assert.ok(hasSession(cookie, "123"));
  assert.ok(!hasSession(cookie, "456"));
  assert.ok(!hasSession(undefined, "123"));
});
