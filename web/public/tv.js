// Versão de TV. Compatível com Chromium 68: sem "?." nem "??". Testar com: npm run test:tv
  "use strict";
  var KEY = { left: 37, up: 38, right: 39, down: 40, enter: 13, back: 461, esc: 27, play: 415, pause: 19, stop: 413, forward: 417, rewind: 412 };
  var TABS = [["home", "Início"], ["movie", "Filmes"], ["series", "Séries"], ["channel", "Canais ao vivo"], ["search", "Buscar"]];
  var SEEK_SECONDS = 30;
  var OSD_MS = 5000;
  var STALL_MS = 40000;
  var HERO_MS = 8000;
  var RECENT = "tv:recentes";
  var MY_LIST = "tv:lista";
  var heroTimer = 0;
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
  function saved(key) {
    try { return JSON.parse(localStorage.getItem(key)) || []; } catch (error) { return []; }
  }
  function keep(key, card) {
    var list = saved(key).filter(function (item) { return item.id !== card.id; });
    list.unshift({ id: card.id, kind: card.kind, name: card.name, poster: card.poster, category: card.category });
    localStorage.setItem(key, JSON.stringify(list.slice(0, 30)));
  }
  function listButton(card) {
    var has = function () { return saved(MY_LIST).some(function (item) { return item.id === card.id; }); };
    var label = function () { return has() ? "✓ Na minha lista" : "+ Minha lista"; };
    var node = button("pill", label(), function () {
      if (has()) localStorage.setItem(MY_LIST, JSON.stringify(saved(MY_LIST).filter(function (item) { return item.id !== card.id; })));
      else keep(MY_LIST, card);
      node.textContent = label();
    });
    return node;
  }
  // Os cartões de cada fileira só são criados quando ela se aproxima da tela.
  var rowObserver = new IntersectionObserver(function (entries) {
    entries.forEach(function (entry) {
      if (!entry.isIntersecting) return;
      rowObserver.unobserve(entry.target);
      entry.target.className = "rail";
      entry.target.cards.forEach(function (card) { entry.target.appendChild(tile(card)); });
    });
  }, { rootMargin: "700px 0px" });
  function row(title, cards) {
    var section = el("section", "row");
    var rail = el("div", "rail pending" + (cards[0] && cards[0].kind === "channel" ? " channels" : ""));
    rail.cards = cards;
    section.appendChild(el("h2", "", title));
    section.appendChild(rail);
    rowObserver.observe(rail);
    return section;
  }
  function hero(items) {
    var box = el("section", "hero");
    var text = el("div", "hero-text");
    var dots = el("div", "dots");
    var title = el("h1");
    var overview = el("p");
    var actions = el("div");
    var current = 0;
    var slides = items.map(function (item) {
      var slide = el("div", "slide");
      slide.appendChild(picture(item.backdrop || item.poster, true));
      box.appendChild(slide);
      dots.appendChild(el("i"));
      return slide;
    });
    function select(index) {
      current = index;
      // Carrega só a imagem atual e a próxima.
      [index, (index + 1) % slides.length].forEach(function (position) {
        var image = slides[position].firstChild;
        if (image && !image.getAttribute("src")) image.src = image.getAttribute("data-src");
      });
      slides.forEach(function (slide, position) {
        slide.className = "slide" + (position === index ? " on" : "");
        dots.children[position].className = position === index ? "on" : "";
      });
      title.textContent = items[index].name;
      overview.textContent = items[index].overview || items[index].category;
      text.className = "hero-text";
      void text.offsetWidth; // reinicia a animação do texto
      text.className = "hero-text in";
    }
    actions.appendChild(button("pill on", "▶ Assistir", function () { openDetail(items[current].id); }));
    actions.appendChild(button("pill", "+ Minha lista", function () { keep(MY_LIST, items[current]); this.textContent = "✓ Na minha lista"; }));
    text.appendChild(title);
    text.appendChild(overview);
    text.appendChild(actions);
    box.appendChild(el("div", "shade"));
    box.appendChild(text);
    box.appendChild(dots);
    select(0);
    heroTimer = setInterval(function () {
      if (byId("detail").hidden && !playing) {
        actions.lastChild.textContent = "+ Minha lista";
        select((current + 1) % items.length);
      }
    }, HERO_MS);
    return box;
  }
  function loading(box) {
    var rail = el("div", "rail");
    for (var count = 0; count < 8; count++) rail.appendChild(el("div", "skeleton"));
    box.appendChild(rail);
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

  function show(name) {
    tab = name;
    var current = ++request;
    var box = byId("main");
    box.textContent = "";
    clearInterval(heroTimer);
    window.scrollTo(0, 0);
    Array.prototype.forEach.call(document.querySelectorAll("#nav button"), function (node) {
      node.className = "pill" + (node.getAttribute("data-tab") === name ? " on" : "");
    });
    if (name === "search") return showSearch(box);
    if (name !== "home") box.appendChild(el("h1", "page", TABS.filter(function (entry) { return entry[0] === name; })[0][1]));
    if (name !== "home") return showGrid(box, name, "");
    loading(box);
    get("/api/home", function (home) {
      if (current !== request) return;
      box.textContent = "";
      if (home.hero.length) box.appendChild(hero(home.hero));
      [["Continuar assistindo", saved(RECENT)], ["Minha lista", saved(MY_LIST)]].forEach(function (pair) {
        if (pair[1].length) box.appendChild(row(pair[0], pair[1]));
      });
      home.rows.forEach(function (item) { box.appendChild(row(item.title, item.items)); });
    });
  }

  function showGrid(box, kind, category) {
    var current = ++request;
    var heading = box.querySelector("h1.page");
    var chips = el("div", "rail");
    var grid = el("div", "grid");
    var more = button("pill", "Carregar mais", function () { load(false); });
    var count = 0;
    box.textContent = "";
    if (heading) box.appendChild(heading);
    box.appendChild(chips);
    box.appendChild(grid);
    box.appendChild(more);
    more.hidden = true;
    function load(first) {
      var query = "kind=" + kind + "&skip=" + count + "&category=" + encodeURIComponent(category);
      get("/api/browse?" + query, function (page) {
        if (current !== request) return;
        if (first) {
          [""].concat(page.categories).forEach(function (name) {
            var chip = button("pill" + (name === category ? " on" : ""), name || "Tudo", function () { showGrid(box, kind, name); });
            chips.appendChild(chip);
          });
          chips.querySelector(".on").focus();
        }
        var start = grid.children.length;
        page.items.forEach(function (card) { grid.appendChild(tile(card)); });
        count += page.items.length;
        more.hidden = count >= page.total;
        if (!first && grid.children[start]) grid.children[start].focus();
      });
    }
    load(true);
  }

  function showSearch(box) {
    var form = el("form");
    var input = el("input");
    var results = el("div");
    input.placeholder = "Nome do filme, série ou canal";
    form.appendChild(input);
    box.appendChild(form);
    box.appendChild(results);
    form.onsubmit = function (event) {
      event.preventDefault();
      var text = input.value.trim();
      if (!text) return;
      var current = ++request;
      results.textContent = "";
      input.blur();
      [["movie", "Filmes"], ["series", "Séries"], ["channel", "Canais"]].forEach(function (pair) {
        var section = el("div");
        section.className = "row";
        results.appendChild(section);
        get("/api/browse?kind=" + pair[0] + "&search=" + encodeURIComponent(text), function (page) {
          if (current !== request || !page.items.length) return;
          section.appendChild(el("h2", "", pair[1]));
          var grid = el("div", "grid");
          page.items.forEach(function (card) { grid.appendChild(tile(card)); });
          section.appendChild(grid);
        });
      });
    };
    input.focus();
  }

  function openDetail(id) {
    lastFocus = document.activeElement;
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
      data.sources.forEach(function (source) {
        actions.appendChild(button("pill", "▶ " + source.label, function () { play(data, source, data.name, null); }));
      });
      actions.appendChild(listButton(data));
      if (data.seasons.length) showSeasons(box, data);
      var first = box.querySelector("button");
      if (first) first.focus();
    });
  }

  function showSeasons(box, data) {
    var chips = el("div", "wrap");
    var list = el("div", "wrap");
    var queue = [];
    data.seasons.forEach(function (season) {
      season.episodes.forEach(function (episode) {
        queue.push({ name: data.name + " T" + season.season + " E" + episode.episode, sources: episode.sources });
      });
    });
    function start(index, label) {
      if (!queue[index]) return closePlayer();
      var item = queue[index];
      var source = item.sources.filter(function (candidate) { return candidate.label === label; })[0] || item.sources[0];
      play(data, source, item.name, queue[index + 1] ? function () { start(index + 1, label); } : null);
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
    select(data.seasons[0], chips.children[0]);
    var firstSeason = data.seasons[0];
    var watch = button("pill on", "▶ Assistir T" + firstSeason.season + ":E" + firstSeason.episodes[0].episode, function () {
      start(0, firstSeason.episodes[0].sources[0].label);
    });
    var actions = box.querySelector(".info .wrap");
    actions.insertBefore(watch, actions.firstChild);
  }

  function osd(message) {
    byId("message").textContent = message || "";
    byId("osd").hidden = false;
    clearTimeout(osdTimer);
    if (!message) osdTimer = setTimeout(function () { byId("osd").hidden = true; }, OSD_MS);
  }

  function release() {
    clearTimeout(stallTimer);
    if (live) { live(); live = null; }
    var video = byId("video");
    video.removeAttribute("src");
    video.load();
  }

  function play(data, source, title, next) {
    var video = byId("video");
    var isLive = data.kind === "channel";
    if (!playing) lastFocus = document.activeElement;
    keep(RECENT, data);
    release();
    playing = { key: "tv:" + title, live: isLive, next: next, opener: playing ? playing.opener : lastFocus };
    document.activeElement.blur();
    byId("player").hidden = false;
    byId("title").textContent = title;
    byId("progress").hidden = isLive;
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

  function closePlayer() {
    var opener = playing && playing.opener;
    playing = null;
    release();
    byId("player").hidden = true;
    if (opener) opener.focus();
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
    var saved = Number(localStorage.getItem(playing.key));
    if (!playing.live && saved && saved < video.duration - 60) video.currentTime = saved;
  };
  video.ontimeupdate = function () {
    if (!playing || playing.live || !video.duration) return;
    byId("progress").firstChild.style.width = (100 * video.currentTime / video.duration) + "%";
    byId("clock").textContent = time(video.currentTime) + " de " + time(video.duration);
    if (video.currentTime > 30) localStorage.setItem(playing.key, String(Math.floor(video.currentTime)));
  };
  video.onended = function () {
    if (playing.live) return fail();
    localStorage.removeItem(playing.key);
    if (playing.next) playing.next(); else closePlayer();
  };

  function playerKey(code) {
    if (code === KEY.back || code === KEY.esc || code === KEY.stop) return closePlayer();
    if (code === KEY.enter) { if (video.paused) video.play(); else video.pause(); }
    if (code === KEY.play) video.play();
    if (code === KEY.pause) video.pause();
    if (!playing.live && (code === KEY.right || code === KEY.forward)) video.currentTime += SEEK_SECONDS;
    if (!playing.live && (code === KEY.left || code === KEY.rewind)) video.currentTime -= SEEK_SECONDS;
    if (!byId("message").textContent) osd("");
  }

  function move(dx, dy) {
    var scope = byId("detail").hidden ? document.body : byId("detail");
    if (active && active.closest("header") && dy > 0 && scope === document.body) window.scrollTo(0, 0);
    var active = document.activeElement;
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
    if (!best) return;
    best.focus();
    // No topo da página (menu e destaque) volta a rolagem para o começo.
    if (best.closest("header") || best.closest(".hero")) return window.scrollTo(0, 0);
    best.scrollIntoView({ block: "center", inline: "center" });
  }

  document.addEventListener("keydown", function (event) {
    var code = event.keyCode;
    if (playing) { event.preventDefault(); return playerKey(code); }
    if (code === KEY.back || code === KEY.esc) {
      event.preventDefault();
      if (!byId("detail").hidden) { byId("detail").hidden = true; if (lastFocus) lastFocus.focus(); return; }
      if (tab !== "home") { show("home"); return document.querySelector("#nav button").focus(); }
      return window.close();
    }
    var typing = document.activeElement.tagName === "INPUT";
    var moves = {};
    moves[KEY.up] = [0, -1];
    moves[KEY.down] = [0, 1];
    if (!typing) { moves[KEY.left] = [-1, 0]; moves[KEY.right] = [1, 0]; }
    if (!moves[code]) return;
    event.preventDefault();
    move(moves[code][0], moves[code][1]);
  });

  TABS.forEach(function (pair) {
    var node = button("pill", pair[1], function () { show(pair[0]); });
    node.setAttribute("data-tab", pair[0]);
    byId("nav").appendChild(node);
  });
  show("home");
  document.querySelector("#nav button").focus();
