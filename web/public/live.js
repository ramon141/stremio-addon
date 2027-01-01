// Canal ao vivo com reserva e reconexão. Usado pelo site e pela TV (Chromium 68: sem "?." nem "??").
(function () {
  "use strict";
  var CUSHION_SECONDS = 8;
  var EMPTY_SECONDS = 0.5;
  var TICK_MS = 500;
  var MAX_FILL_MS = 30000; // conexão muito lenta: começa com o que tiver
  var SILENCE_MS = 12000;
  var HEALTHY_MS = 30000;
  var STUCK_MS = 4000; // parado, o navegador pode deixar de baixar
  var RECONNECT_MS = 2000; // o provedor aceita só uma conexão: espera a anterior cair
  var MAX_RECONNECTS = 5;

  window.startLive = function (mpegts, video, url, callbacks) {
    var player = null;
    var timer = 0;
    var retryTimer = 0;
    var reconnects = 0;
    var filling, fillingSince, lastEnd, lastDataAt, healthySince;

    function buffering(active) {
      filling = active;
      // Marca na própria tag para a tela não confundir com a pausa do usuário.
      if (active) video.setAttribute("data-buffering", "1");
      else video.removeAttribute("data-buffering");
      callbacks.onBuffering(active);
    }
    // A TV trava antes de a reserva zerar: qualquer travada volta a juntar os segundos.
    function stalled() {
      if (filling || video.paused || video.seeking) return;
      fillingSince = Date.now();
      buffering(true);
      video.pause();
    }
    video.addEventListener("waiting", stalled);
    // Só o usuário dá play durante a espera (a reserva sai dela antes): começa já, com o que chegou.
    function skip() {
      if (!filling) return;
      buffering(false);
      healthySince = Date.now();
    }
    video.addEventListener("play", skip);
    function close() {
      clearInterval(timer);
      if (player) player.destroy();
      player = null;
    }
    function retry(type, info) {
      if (!player) return;
      close();
      if (reconnects >= MAX_RECONNECTS) return callbacks.onFail(type, info);
      reconnects++;
      buffering(true);
      retryTimer = setTimeout(open, RECONNECT_MS);
    }
    function tick() {
      var now = Date.now();
      var ranges = video.buffered;
      var ahead = 0;
      if (ranges.length) {
        var last = ranges.length - 1;
        var end = ranges.end(last);
        if (end > lastEnd) { lastEnd = end; lastDataAt = now; }
        // Depois de um buraco na transmissão, salta para o trecho novo.
        if (filling && video.currentTime < ranges.start(last)) video.currentTime = ranges.start(last);
        ahead = end - video.currentTime;
      }
      if (now - lastDataAt > SILENCE_MS && !(video.paused && !filling)) return retry();
      if (filling) {
        if (ahead >= CUSHION_SECONDS || (ahead > 1 && now - fillingSince > MAX_FILL_MS)) {
          buffering(false);
          healthySince = now;
          var started = video.play();
          if (started) started.catch(function (error) { if (error.name === "NotAllowedError") callbacks.onBlocked(); });
        }
      } else if (ahead < EMPTY_SECONDS && !video.paused) {
        fillingSince = now;
        buffering(true);
        video.pause();
      } else if (now - healthySince > HEALTHY_MS) {
        reconnects = 0;
      }
    }
    function open() {
      player = mpegts.createPlayer(
        { type: "mpegts", isLive: true, url: url },
        // A limpeza do que já passou evita encher a memória da TV.
        { lazyLoad: false, liveBufferLatencyChasing: false, autoCleanupSourceBuffer: true, autoCleanupMaxBackwardDuration: 60, autoCleanupMinBackwardDuration: 30 }
      );
      player.on(mpegts.Events.ERROR, function (type, detail, info) { retry(type, info); });
      player.on(mpegts.Events.LOADING_COMPLETE, function () { retry(); });
      player.attachMediaElement(video);
      player.load();
      lastEnd = 0;
      lastDataAt = fillingSince = Date.now();
      buffering(true);
      timer = setInterval(tick, TICK_MS);
    }

    open();
    return function () {
      clearTimeout(retryTimer);
      close();
      video.removeEventListener("waiting", stalled);
      video.removeEventListener("play", skip);
      video.removeAttribute("data-buffering");
    };
  };
  // Filmes e séries: ao travar, só retoma com a reserva completa. Devolve a função que desliga.
  window.holdFilm = function (video, onBlocked) {
    var timer = 0;
    function release() {
      clearInterval(timer);
      timer = 0;
      video.removeAttribute("data-buffering");
    }
    function hold() {
      if (timer || video.paused) return;
      var since = Date.now();
      var best = 0;
      var grewAt = since;
      // Sem isto o navegador pode baixar só o começo enquanto o vídeo espera parado.
      video.preload = "auto";
      video.setAttribute("data-buffering", "1");
      video.pause();
      timer = setInterval(function () {
        var ahead = 0;
        for (var position = 0; position < video.buffered.length; position++) {
          if (video.buffered.start(position) <= video.currentTime + 0.5 && video.buffered.end(position) > video.currentTime) ahead = video.buffered.end(position) - video.currentTime;
        }
        if (ahead > best) { best = ahead; grewAt = Date.now(); }
        var atEnd = video.duration && video.currentTime + ahead >= video.duration - 0.5;
        var gaveUp = ahead > 1 && (Date.now() - since > MAX_FILL_MS || Date.now() - grewAt > STUCK_MS);
        if (ahead < CUSHION_SECONDS && !atEnd && !gaveUp) return;
        release();
        var started = video.play();
        if (started) started.catch(function (error) { if (error.name === "NotAllowedError") onBlocked(); });
      }, TICK_MS);
    }
    video.addEventListener("waiting", hold);
    // Play pedido pelo usuário durante a espera: começa já.
    video.addEventListener("play", release);
    return function () {
      video.removeEventListener("waiting", hold);
      video.removeEventListener("play", release);
      release();
    };
  };
})();
