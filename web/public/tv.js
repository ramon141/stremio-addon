// Versão de TV. Compatível com Chromium 68: sem "?." nem "??". Testar com: npm run test:tv
  "use strict";
  var KEY = { left: 37, up: 38, right: 39, down: 40, channelUp: 33, channelDown: 34, enter: 13, back: 461, esc: 27, play: 415, pause: 19, stop: 413, forward: 417, rewind: 412 };
  // Caixas da tela inicial, na ordem em que aparecem. Os desenhos são fixos (nunca vêm da lista).
  var SECTIONS = [
    ["favorites", "Favoritos", "M12 2l3 6.3 6.9 1-5 4.8 1.2 6.9-6.1-3.3L5.900 21l1.2-6.900-5-4.800 6.900-1z"],
    ["channel", "TV", "M3 7h18v12H3zM8 2.500l4 3.300 4-3.300 1 1.200L13.800 6h-3.600L7 3.700zM7 20.500h10V22H7z"],
    ["movie", "Filmes", "M4 4h3l2 4h3L10 4h3l2 4h3l-2-4h4v16H4z"],
    ["series", "Séries", "M2 6h14v12H2zM18 8h2v12H6v-2h12zM21 11h1.5v11H10v-1.500h11z"],
    ["search", "Procurar", "M10 3a7 7 0 015.600 11.200l5.200 5.200-1.400 1.400-5.200-5.200A7 7 0 1110 3zm0 2a5 5 0 100 10 5 5 0 000-10z"]
  ];
  var SEEK_SECONDS = 30;
  var CHOOSE_MS = 350;
  var SAVE_EVERY_SECONDS = 10;
  // Abaixo disso ainda não começou; faltando menos que o final, já terminou.
  var MIN_SECONDS = 30;
  var END_SECONDS = 60;
  var OSD_MS = 5000;
  var STALL_MS = 40000;
  var RECENT = "recent";
  var MY_LIST = "favorites";
  // Listas que ficavam só no aparelho: são enviadas ao servidor uma única vez.
  var LOCAL_LISTS = [["favorites", "tv:lista"], ["recent", "tv:recentes"]];
  var lists = { favorites: [], recent: [] };
  var byId = function (id) { return document.getElementById(id); };
  var tab = "home";
  var lastFocus = null;
  var playing = null;
  var live = null;
  var osdTimer = 0;
  var stallTimer = 0;
  var request = 0;

  // Nomes vêm da lista do usuário: sempre por textContent, nunca como HTML.
  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  }
  function button(className, text, action) {
    var node = el("button", className, text);
    node.onclick = action;
    return node;
  }
  // Imagens só são carregadas quando aparecem na tela: poupa a memória da TV.
  var observer = new IntersectionObserver(function (entries) {
    entries.forEach(function (entry) {
      if (!entry.isIntersecting) return;
      observer.unobserve(entry.target);
      var image = entry.target.firstChild;
      if (image) image.src = image.getAttribute("data-src");
    });
  });
  function picture(url, lazy) {
    var image = el("img");
    image.alt = "";
    image.onerror = function () { image.remove(); };
    image.setAttribute(lazy ? "data-src" : "src", url);
    return image;
  }
  function art(card, lazy) {
    var box = el("span", "art");
    if (card.poster) {
      box.appendChild(picture(card.poster, lazy));
      if (lazy) observer.observe(box);
    }
    return box;
  }
  function tile(card) {
    var node = button("card " + card.kind, "", function () { openDetail(card.id); });
    node.appendChild(art(card, true));
    node.appendChild(el("span", "name", card.name));
    return node;
  }
  // Favoritos e assistidos ficam no servidor: valem para a TV, o computador e o celular.
  function mark(list, id, on) {
    var query = "list=" + list + "&id=" + encodeURIComponent(id) + "&on=" + (on ? 1 : 0);
    return fetch("/api/saved?" + query, { method: "POST", credentials: "same-origin" }).then(function (response) {
      if (!response.ok) throw new Error(response.status);
      return response.json();
    }).then(function (data) { lists = data; });
  }
  function keep(list, card) {
    lists[list] = [card].concat(lists[list].filter(function (item) { return item.id !== card.id; }));
    mark(list, card.id, true).catch(function () {});
  }
  function sendLocalLists() {
    var queue = Promise.resolve();
    LOCAL_LISTS.forEach(function (entry) {
      var items = [];
      try { items = JSON.parse(localStorage.getItem(entry[1])) || []; } catch (error) { return; }
      // Do mais antigo para o mais novo, para manter a ordem.
      items.reverse().forEach(function (item) {
        queue = queue.then(function () { return mark(entry[0], item.id, true); });
      });
      queue = queue.then(function () { localStorage.removeItem(entry[1]); });
    });
    return queue;
  }
  function isFavorite(card) {
    return lists.favorites.some(function (item) { return item.id === card.id; });
  }
  function favoriteLabel(card) {
    return isFavorite(card) ? "★ Favorito" : "☆ Favoritar";
  }
  function listButton(card) {
    var node = button("pill", favoriteLabel(card), function () {
      if (isFavorite(card)) {
        lists.favorites = lists.favorites.filter(function (item) { return item.id !== card.id; });
        mark(MY_LIST, card.id, false).catch(function () {});
      } else keep(MY_LIST, card);
      node.textContent = favoriteLabel(card);
    });
    return node;
  }
  function get(path, done) {
    // Antes do Chromium 72 o cookie da senha só vai junto quando pedido.
    fetch(path, { credentials: "same-origin" }).then(function (response) {
      if (response.status === 401) location.href = "/login?next=tv";
      if (!response.ok) throw new Error(response.status);
      return response.json();
    }).then(done).catch(function () {
      var box = byId("main");
      box.textContent = "";
      box.appendChild(el("h2", "", "Não foi possível carregar."));
      box.appendChild(button("pill", "Tentar de novo", function () { show(tab); }));
    });
  }

  function titleOf(name) {
    return SECTIONS.filter(function (entry) { return entry[0] === name; })[0][1];
  }
  function show(name) {
    var previous = tab;
    tab = name;
    request++;
    var box = byId("main");
    box.textContent = "";
    window.scrollTo(0, 0);
    byId("back").hidden = name === "home";
    byId("section").textContent = name === "home" ? "" : titleOf(name);
    if (name === "home") return showMenu(box, previous);
    if (name === "favorites") return showFavorites(box);
    if (name === "search") return showSearch(box);
    byId("back").focus();
    showGrid(box, name);
  }

  function showMenu(box, previous) {
    var menu = el("div", "menu");
    SECTIONS.forEach(function (section) {
      var tile = button("tile " + section[0], "", function () { show(section[0]); });
      tile.setAttribute("data-tab", section[0]);
      tile.innerHTML = '<svg viewBox="0 0 24 24"><path d="' + section[2] + '"/></svg>';
      tile.appendChild(el("span", "", section[1]));
      menu.appendChild(tile);
    });
    box.appendChild(menu);
    (menu.querySelector("[data-tab=" + previous + "]") || menu.firstChild).focus();
  }

  function cardGrid(box, cards) {
    var grid = el("div", "grid");
    cards.forEach(function (card) { grid.appendChild(tile(card)); });
    box.appendChild(grid);
  }
  function showFavorites(box) {
    var current = ++request;
    byId("back").focus();
    box.appendChild(el("p", "notice loading", "Carregando…"));
    get("/api/saved", function (data) {
      if (current !== request) return;
      box.textContent = "";
      lists = data;
      drawFavorites(box);
    });
  }
  function drawFavorites(box) {
    var favorites = lists.favorites;
    var recent = lists.recent;
    if (favorites.length) cardGrid(box, favorites);
    else box.appendChild(el("p", "notice", "Nenhum favorito ainda. Abra um canal, filme ou série e escolha Favoritar."));
    if (recent.length) {
      box.appendChild(el("h2", "", "Assistidos há pouco"));
      cardGrid(box, recent);
    }
    (box.querySelector(".card") || byId("back")).focus();
  }

  // Categorias à esquerda, títulos à direita: passar pela categoria já troca a lista.
  function showGrid(box, kind) {
    var side = el("div", "side");
    var content = el("div", "content");
    var grid = el("div", "grid");
    var more = button("pill", "Carregar mais", function () { load(false); });
    var category = "";
    var count = 0;
    var pending = 0;
    content.appendChild(grid);
    content.appendChild(more);
    box.appendChild(side);
    box.appendChild(content);
    more.hidden = true;
    function choose(name, chip) {
      clearTimeout(pending);
      if (name === category) return;
      var selected = side.querySelector(".on");
      if (selected) selected.classList.remove("on");
      chip.classList.add("on");
      category = name;
      count = 0;
      grid.textContent = "";
      more.hidden = true;
      window.scrollTo(0, 0);
      load(false);
    }
    function load(first) {
      var current = ++request;
      if (!count) {
        grid.textContent = "";
        grid.appendChild(el("p", "notice loading", "Carregando…"));
      }
      var query = "kind=" + kind + "&skip=" + count + "&category=" + encodeURIComponent(category);
      get("/api/browse?" + query, function (page) {
        if (current !== request) return;
        if (first) {
          [""].concat(page.categories).forEach(function (name) {
            var chip = button("pill" + (name ? "" : " on"), name || "Tudo", function () { choose(name, chip); });
            // Espera um instante: descendo rápido pela lista não carrega categoria por categoria.
            chip.onfocus = function () {
              clearTimeout(pending);
              pending = setTimeout(function () { if (chip.isConnected) choose(name, chip); }, CHOOSE_MS);
            };
            side.appendChild(chip);
          });
          side.firstChild.focus();
        }
        var waiting = grid.querySelector(".notice");
        if (waiting) waiting.remove();
        var start = grid.children.length;
        page.items.forEach(function (card) { grid.appendChild(tile(card)); });
        count += page.items.length;
        more.hidden = count >= page.total;
        if (!first && start && grid.children[start]) grid.children[start].focus();
      });
    }
    load(true);
  }

  function showSearch(box) {
    var form = el("form");
    var input = el("input");
    var results = el("div");
    input.placeholder = "Nome do filme, série ou canal";
    var search = el("button", "pill on", "Pesquisar");
    form.appendChild(input);
    form.appendChild(search);
    box.appendChild(form);
    box.appendChild(results);
    form.onsubmit = function (event) {
      event.preventDefault();
      var text = input.value.trim();
      if (!text) return;
      var current = ++request;
      var waiting = 3;
      var found = 0;
      var status = el("p", "notice loading", "Procurando “" + text + "”…");
      results.textContent = "";
      results.appendChild(status);
      // Tira o foco do campo (fecha o teclado da TV) sem perder o lugar.
      search.focus();
      [["movie", "Filmes"], ["series", "Séries"], ["channel", "Canais"]].forEach(function (pair) {
        var section = el("div");
        section.className = "row";
        results.appendChild(section);
        get("/api/browse?kind=" + pair[0] + "&search=" + encodeURIComponent(text), function (page) {
          if (current !== request) return;
          waiting--;
          found += page.items.length;
          if (!waiting) {
            if (found) status.remove();
            else {
              status.className = "notice";
              status.textContent = "Nada encontrado para “" + text + "”. Tente outro nome.";
            }
          }
          if (!page.items.length) return;
          section.appendChild(el("h2", "", pair[1]));
          var grid = el("div", "grid");
          page.items.forEach(function (card) { grid.appendChild(tile(card)); });
          section.appendChild(grid);
        });
      });
    };
    input.focus();
  }

  function openDetail(id, refreshing) {
    if (!refreshing) lastFocus = document.activeElement;
    var box = byId("detail");
    box.textContent = "Carregando...";
    box.hidden = false;
    get("/api/detail?id=" + encodeURIComponent(id), function (data) {
      if (box.hidden) return;
      box.textContent = "";
      var backdrop = el("div", "backdrop");
      // Sem imagem de fundo, a capa ampliada em baixa resolução vira um desfoque.
      var image = data.backdrop || (data.poster && data.poster.replace(/\/w\d+_and_h\d+_bestv2\//, "/w92/"));
      if (image && data.kind !== "channel") backdrop.appendChild(picture(image));
      backdrop.appendChild(el("div", "shade"));
      var top = el("div", "detail " + data.kind);
      var info = el("div", "info");
      var facts = el("div");
      var actions = el("div", "wrap");
      top.appendChild(art(data));
      top.appendChild(info);
      info.appendChild(el("h1", "", data.name));
      info.appendChild(facts);
      if (data.kind === "channel") facts.appendChild(el("span", "fact live", "Ao vivo"));
      [data.year, data.rating ? "★ " + data.rating.toFixed(1) : null, data.category].filter(Boolean).forEach(function (fact) {
        facts.appendChild(el("span", "fact", String(fact)));
      });
      info.appendChild(el("p", "", data.overview || ""));
      info.appendChild(actions);
      box.appendChild(backdrop);
      box.appendChild(top);
      var resume = data.seasons.length ? null : data.progress[0];
      if (resume && data.sources.length) {
        var previous = data.sources.filter(function (candidate) { return candidate.label === resume.label; })[0] || data.sources[0];
        actions.appendChild(button("pill on", "▶ Continuar (" + time(resume.seconds) + ")", function () {
          play(data, previous, data.name, null, { season: 0, episode: 0, from: resume.seconds });
        }));
      }
      data.sources.forEach(function (source) {
        var text = resume ? "Do início (" + source.label + ")" : "▶ " + source.label;
        actions.appendChild(button("pill", text, function () { play(data, source, data.name, null, { season: 0, episode: 0, from: 0 }); }));
      });
      var favorite = listButton(data);
      actions.appendChild(favorite);
      get("/api/saved", function (saved) {
        lists = saved;
        if (favorite.isConnected) favorite.textContent = favoriteLabel(data);
      });
      if (data.seasons.length) showSeasons(box, data);
      var first = box.querySelector("button");
      if (first) first.focus();
    });
  }

  function sameEpisode(first, second) {
    return first.season === second.season && first.episode === second.episode;
  }
  function savedSeconds(progress, item) {
    var found = progress.filter(function (entry) { return sameEpisode(entry, item); })[0];
    return found ? found.seconds : 0;
  }
  function showSeasons(box, data) {
    var chips = el("div", "wrap");
    var list = el("div", "wrap");
    var queue = [];
    data.seasons.forEach(function (season) {
      season.episodes.forEach(function (episode) {
        queue.push({ name: data.name + " T" + season.season + " E" + episode.episode, season: season.season, episode: episode.episode, sources: episode.sources });
      });
    });
    function start(index, label) {
      if (!queue[index]) return closePlayer();
      var item = queue[index];
      var source = item.sources.filter(function (candidate) { return candidate.label === label; })[0] || item.sources[0];
      var after = queue[index + 1] || null;
      var from = savedSeconds(data.progress, item);
      // Botões de episódio anterior e próximo: guarda o ponto deste e retoma o do outro.
      var jump = function (offset) {
        var target = queue[index + offset];
        if (!target) return;
        saveProgress(false);
        sendProgress(target.season, target.episode, savedSeconds(data.progress, target));
        start(index + offset, label);
      };
      var spot = { season: item.season, episode: item.episode, from: from, after: after, jump: jump, hasPrevious: index > 0 };
      play(data, source, item.name, after ? function () { start(index + 1, label); } : null, spot);
    }
    function select(season, chip) {
      Array.prototype.forEach.call(chips.children, function (node) { node.className = "pill"; });
      chip.className = "pill on";
      list.textContent = "";
      season.episodes.forEach(function (episode) {
        episode.sources.forEach(function (source) {
          var suffix = episode.sources.length > 1 ? " (" + source.label + ")" : "";
          var name = data.name + " T" + season.season + " E" + episode.episode;
          list.appendChild(button("pill", "Episódio " + episode.episode + suffix, function () {
            start(queue.map(function (queued) { return queued.name; }).indexOf(name), source.label);
          }));
        });
      });
    }
    data.seasons.forEach(function (season) {
      var chip = button("pill", "Temporada " + season.season, function () { select(season, chip); });
      chips.appendChild(chip);
    });
    box.appendChild(chips);
    box.appendChild(list);
    var saved = data.progress[0];
    var current = 0;
    var index = -1;
    data.seasons.forEach(function (season, position) { if (saved && season.season === saved.season) current = position; });
    queue.forEach(function (item, position) { if (saved && item.season === saved.season && item.episode === saved.episode) index = position; });
    select(data.seasons[current], chips.children[current]);
    var first = queue[Math.max(index, 0)];
    var code = "T" + first.season + ":E" + first.episode;
    var text = index < 0 ? "▶ Assistir " + code : "▶ Continuar " + code + (saved.seconds ? " (" + time(saved.seconds) + ")" : "");
    var watch = button("pill on", text, function () {
      start(Math.max(index, 0), index < 0 ? first.sources[0].label : saved.label);
    });
    var actions = box.querySelector(".info .wrap");
    actions.insertBefore(watch, actions.firstChild);
  }

  function osd(message) {
    byId("message").textContent = message || "";
    byId("osd").hidden = false;
    clearTimeout(osdTimer);
    // Pausado, os botões ficam na tela.
    var paused = playing && byId("video").paused && byId("spinner").hidden;
    if (!message && !paused) osdTimer = setTimeout(function () {
      if (document.activeElement.closest("#controls")) document.activeElement.blur();
      byId("osd").hidden = true;
    }, OSD_MS);
  }

  function release() {
    clearTimeout(stallTimer);
    if (live) { live(); live = null; }
    var video = byId("video");
    video.removeAttribute("src");
    video.load();
  }

  // spot: episódio e segundo de onde começar (canais não têm).
  function play(data, source, title, next, spot) {
    var video = byId("video");
    var isLive = data.kind === "channel";
    if (!playing) lastFocus = document.activeElement;
    keep(RECENT, data);
    release();
    playing = { id: data.id, progress: data.progress, label: source.label, spot: spot, sent: spot ? spot.from : 0, live: isLive, next: next, changed: Boolean(playing && playing.changed), opener: playing ? playing.opener : lastFocus };
    document.activeElement.blur();
    byId("player").hidden = false;
    byId("title").textContent = title;
    byId("progress").hidden = isLive;
    byId("previous").hidden = !(spot && spot.hasPrevious);
    byId("next").hidden = !(spot && spot.after);
    byId("rewind").hidden = isLive;
    byId("forward").hidden = isLive;
    byId("clock").textContent = isLive ? "Ao vivo" : "";
    byId("spinner").hidden = false;
    osd("Carregando...");
    stallTimer = setTimeout(fail, STALL_MS);
    if (isLive && window.mpegts && mpegts.isSupported()) {
      live = startLive(mpegts, video, new URL(source.url, location.href).href, {
        onBuffering: function (active) { if (active) byId("spinner").hidden = false; },
        onBlocked: function () {},
        onFail: fail
      });
    } else {
      live = holdFilm(video, function () {});
      video.src = source.url;
      // Sem início automático na tag: no canal ao vivo quem dá o play é a reserva.
      var started = video.play();
      if (started) started.catch(function () {});
    }
  }

  function fail() {
    release();
    byId("spinner").hidden = true;
    osd("O vídeo não chegou. O provedor pode estar recusando ou outro aparelho está usando a assinatura. Aperte voltar.");
  }

  // Um envio depois do outro, para o servidor receber na ordem.
  var saving = Promise.resolve();
  function sendProgress(season, episode, seconds) {
    var query = "id=" + encodeURIComponent(playing.id) + "&season=" + season + "&episode=" + episode + "&label=" + encodeURIComponent(playing.label) + "&seconds=" + seconds;
    playing.changed = true;
    saving = saving.then(function () {
      return fetch("/api/progress?" + query, { method: "POST", credentials: "same-origin" });
    }).catch(function () {});
    // A cópia desta tela acompanha, para os botões de episódio saberem os pontos novos.
    var spot = { season: season, episode: episode };
    for (var position = playing.progress.length - 1; position >= 0; position--) {
      if (sameEpisode(playing.progress[position], spot)) playing.progress.splice(position, 1);
    }
    if (seconds >= 0) playing.progress.unshift({ season: season, episode: episode, label: playing.label, seconds: seconds });
  }
  // Guarda onde parou. Perto do fim, o ponto passa a ser o próximo episódio.
  function saveProgress(finished) {
    var video = byId("video");
    if (!playing || playing.live || !video.duration) return;
    var spot = playing.spot;
    if (finished || video.duration - video.currentTime < END_SECONDS) {
      sendProgress(spot.season, spot.episode, -1);
      if (spot.after) sendProgress(spot.after.season, spot.after.episode, savedSeconds(playing.progress, spot.after));
      return;
    }
    if (video.currentTime < MIN_SECONDS) return;
    playing.sent = video.currentTime;
    sendProgress(spot.season, spot.episode, Math.floor(video.currentTime));
  }

  function closePlayer() {
    saveProgress(false);
    var ended = playing;
    playing = null;
    release();
    byId("player").hidden = true;
    if (!ended) return;
    // Redesenha a tela do título para o botão Continuar aparecer com o ponto novo.
    if (ended.changed && !byId("detail").hidden) {
      return saving.then(function () { if (!playing && !byId("detail").hidden) openDetail(ended.id, true); });
    }
    if (ended.opener) ended.opener.focus();
  }

  var video = byId("video");
  video.onplaying = function () { clearTimeout(stallTimer); byId("spinner").hidden = true; osd(""); };
  video.onwaiting = function () { byId("spinner").hidden = false; };
  // Quanto da reserva de 8 segundos já chegou.
  setInterval(function () {
    var box = byId("percent");
    box.hidden = !playing || byId("spinner").hidden;
    if (box.hidden) return;
    var ahead = 0;
    for (var position = 0; position < video.buffered.length; position++) {
      if (video.buffered.start(position) <= video.currentTime + 0.5 && video.buffered.end(position) > video.currentTime) ahead = video.buffered.end(position) - video.currentTime;
    }
    box.textContent = Math.min(100, Math.round(ahead / 8 * 100)) + "%";
  }, 500);
  function time(seconds) {
    var total = Math.floor(seconds);
    var two = function (value) { return (value < 10 ? "0" : "") + value; };
    return two(Math.floor(total / 3600)) + ":" + two(Math.floor(total / 60) % 60) + ":" + two(total % 60);
  }
  video.onerror = function () { if (playing && video.getAttribute("src")) fail(); };
  video.onloadedmetadata = function () {
    var from = playing.live ? 0 : playing.spot.from;
    if (from && from < video.duration - END_SECONDS) video.currentTime = from;
  };
  video.ontimeupdate = function () {
    if (!playing || playing.live || !video.duration) return;
    byId("progress").firstChild.style.width = (100 * video.currentTime / video.duration) + "%";
    byId("clock").textContent = time(video.currentTime) + " de " + time(video.duration);
    if (Math.abs(video.currentTime - playing.sent) >= SAVE_EVERY_SECONDS) saveProgress(false);
  };
  video.onended = function () {
    if (playing.live) return fail();
    saveProgress(true);
    if (playing.next) return playing.next();
    playing.live = true;
    closePlayer();
  };

  // Enquanto carrega, não dá para furar a espera.
  function loading() {
    return !byId("spinner").hidden;
  }
  function togglePause() {
    if (loading()) return;
    if (video.paused) video.play(); else video.pause();
  }
  // O botão mostra a próxima ação: pausar enquanto toca, continuar quando está pausado.
  function showPaused(paused) {
    byId("toggle").className = paused ? "paused" : "";
    byId("toggle").querySelector("span").textContent = paused ? "Continuar" : "Pausar";
    if (playing && !byId("message").textContent) osd("");
  }
  video.onplay = function () { showPaused(false); };
  video.onpause = function () { showPaused(true); };
  // Mouse e toque: mexer mostra os botões, clicar na imagem pausa.
  byId("player").onmousemove = function () { if (playing && !byId("message").textContent) osd(""); };
  video.onclick = togglePause;
  byId("toggle").onclick = togglePause;
  byId("leave").onclick = closePlayer;
  byId("rewind").onclick = function () { video.currentTime -= SEEK_SECONDS; };
  byId("forward").onclick = function () { video.currentTime += SEEK_SECONDS; };

  function jump(offset) {
    if (playing && playing.spot && playing.spot.jump) playing.spot.jump(offset);
  }
  byId("previous").onclick = function () { jump(-1); };
  byId("next").onclick = function () { jump(1); };
  // Controle remoto: seta para baixo entra nos botões, para cima sai.
  function buttonKey(code) {
    var active = document.activeElement;
    if (!active.closest("#controls")) {
      if (code !== KEY.down) return false;
      osd(byId("message").textContent);
      (loading() ? byId("leave") : byId("toggle")).focus();
      return true;
    }
    if (code === KEY.up) active.blur();
    else if (code === KEY.enter) active.click();
    else if (code === KEY.left || code === KEY.right) {
      var buttons = Array.prototype.filter.call(byId("controls").children, function (node) { return node.getClientRects().length; });
      var target = buttons[buttons.indexOf(active) + (code === KEY.left ? -1 : 1)];
      if (target) target.focus();
    } else if (code !== KEY.down) return false;
    if (playing && !byId("message").textContent) osd("");
    return true;
  }

  function playerKey(code) {
    if (code === KEY.back || code === KEY.esc || code === KEY.stop) return closePlayer();
    if (buttonKey(code)) return;
    if (code === KEY.channelUp) return jump(1);
    if (code === KEY.channelDown) return jump(-1);
    if (code === KEY.enter) togglePause();
    if (code === KEY.play && !loading()) video.play();
    if (code === KEY.pause) video.pause();
    if (!playing.live && (code === KEY.right || code === KEY.forward)) video.currentTime += SEEK_SECONDS;
    if (!playing.live && (code === KEY.left || code === KEY.rewind)) video.currentTime -= SEEK_SECONDS;
    if (!byId("message").textContent) osd("");
  }

  function move(dx, dy) {
    var scope = byId("detail").hidden ? document.body : byId("detail");
    if (active && active.closest("header") && dy > 0 && scope === document.body) window.scrollTo(0, 0);
    var active = document.activeElement;
    var inSide = active.closest(".side");
    var inContent = active.closest(".content");
    if (inSide && dx > 0) {
      var firstCard = document.querySelector(".content .card");
      if (firstCard) focusAndShow(firstCard);
      return;
    }
    // Cima e baixo ficam dentro da própria coluna.
    if (dy && (inSide || inContent) && scope === document.body) scope = inSide || inContent;
    var center = function (node) {
      var box = node.getBoundingClientRect();
      return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
    };
    var from = active === document.body ? { x: 0, y: 0 } : center(active);
    var best = null;
    var bestScore = Infinity;
    Array.prototype.forEach.call(scope.querySelectorAll("button, input"), function (node) {
      if (node === active || !node.getClientRects().length) return;
      var to = center(node);
      var forward = (to.x - from.x) * dx + (to.y - from.y) * dy;
      if (forward <= 1) return;
      var sideways = Math.abs((to.x - from.x) * dy) + Math.abs((to.y - from.y) * dx);
      // Esquerda e direita ficam na mesma linha.
      if (dx && sideways > 40) return;
      var score = forward + sideways * 3;
      if (score < bestScore) { best = node; bestScore = score; }
    });
    // Saindo dos títulos pela esquerda, volta para a categoria escolhida, não para a que está na mesma altura.
    if (inContent && dx < 0 && !(best && best.closest(".content"))) best = document.querySelector(".side .on");
    if (!best && dy < 0 && (inSide || inContent)) best = byId("back");
    if (best) focusAndShow(best);
  }

  function focusAndShow(best) {
    best.focus();
    // No topo da página volta a rolagem para o começo.
    if (best.closest("header") || best.closest(".menu")) return window.scrollTo(0, 0);
    best.scrollIntoView({ block: "center", inline: "center" });
  }

  document.addEventListener("keydown", function (event) {
    var code = event.keyCode;
    if (playing) { event.preventDefault(); return playerKey(code); }
    if (code === KEY.back || code === KEY.esc) {
      event.preventDefault();
      if (!byId("detail").hidden) {
        byId("detail").hidden = true;
        // Favoritos pode ter mudado dentro da tela do título.
        if (tab === "favorites") return show(tab);
        if (lastFocus) lastFocus.focus();
        return;
      }
      if (tab !== "home") return show("home");
      return window.close();
    }
    var field = document.activeElement;
    // No fim do texto a seta para a direita sai do campo e vai para o botão.
    var typing = field.tagName === "INPUT" && !(code === KEY.right && field.selectionStart === field.value.length);
    var moves = {};
    moves[KEY.up] = [0, -1];
    moves[KEY.down] = [0, 1];
    if (!typing) { moves[KEY.left] = [-1, 0]; moves[KEY.right] = [1, 0]; }
    if (!moves[code]) return;
    event.preventDefault();
    move(moves[code][0], moves[code][1]);
  });

  byId("back").onclick = function () { show("home"); };
  sendLocalLists().catch(function () {});
  show("home");
