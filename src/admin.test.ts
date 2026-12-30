import assert from "node:assert/strict";
import { test } from "node:test";
import { isRefreshDue } from "./admin.ts";
import { REFRESH_INTERVAL_MS, REFRESH_RETRY_MS } from "./constants.ts";

test("lista do link vence em 24h e respeita a espera após uma tentativa", () => {
  const now = 10 * REFRESH_INTERVAL_MS;
  assert.ok(isRefreshDue(null, 0, now));
  assert.ok(isRefreshDue(now - REFRESH_INTERVAL_MS, 0, now));
  assert.ok(!isRefreshDue(now - REFRESH_INTERVAL_MS + 1, 0, now));
  assert.ok(!isRefreshDue(null, now - REFRESH_RETRY_MS + 1, now));
});
