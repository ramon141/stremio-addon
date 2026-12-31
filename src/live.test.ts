import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mock, test } from "node:test";
import { runInThisContext } from "node:vm";

test("ao vivo: espera a reserva, segura quando esvazia e desiste após as reconexões", () => {
  mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"] });
  const scope = { window: {} as { startLive: (...args: object[]) => () => void } };
  Object.assign(globalThis, scope);
  runInThisContext(readFileSync("web/public/live.js", "utf8"));

  let end = 0;
  let opened = 0;
  let failed = false;
  const video = {
    paused: true,
    currentTime: 0,
    buffered: { length: 1, start: () => 0, end: () => end },
    play() { this.paused = false; },
    pause() { this.paused = true; },
    setAttribute() {},
    addEventListener() {},
    removeEventListener() {},
    removeAttribute() {},
  };
  const mpegts = {
    Events: { ERROR: "error", LOADING_COMPLETE: "complete" },
    createPlayer: () => (opened++, { on() {}, attachMediaElement() {}, load() {}, destroy() {} }),
  };
  scope.window.startLive(mpegts, video, "url" as never, { onBuffering() {}, onBlocked() {}, onFail: () => (failed = true) } as object);

  end = 5;
  mock.timers.tick(500);
  assert.ok(video.paused);
  end = 9;
  mock.timers.tick(500);
  assert.ok(!video.paused);
  video.currentTime = 8.8;
  mock.timers.tick(500);
  assert.ok(video.paused);
  for (let second = 0; second < 120; second++) mock.timers.tick(1000);
  assert.equal(opened, 6);
  assert.ok(failed);
});
