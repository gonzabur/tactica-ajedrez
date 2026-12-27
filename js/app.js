/**
 * Navegación y pantallas que no son de juego. La ruta vive en el hash de la
 * URL, así que el botón "atrás" del móvil funciona sin más.
 */
window.App = (function () {
  var root = null;
  var currentRoute = "";

  // --- utilidades --------------------------------------------------------

  function esc(s) {
    return String(s).replace(/[&<>"]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
    });
  }

  function screen(className, html) {
    root.className = "screen " + className;
    root.innerHTML = html;
    root.scrollTop = 0;
  }

  function on(selector, handler) {
    root.querySelectorAll(selector).forEach(function (el) {
      el.addEventListener("click", handler);
    });
  }

  function go(hash) { window.location.hash = hash; }

  function backHeader(title, hash) {
    return '<header class="head">' +
      '<button class="icon-btn" data-nav="' + (hash || "#/") + '" aria-label="Volver">←</button>' +
      "<h1>" + esc(title) + "</h1><span class=\"head-spacer\"></span></header>";
  }

  function wireNav() {
    on("[data-nav]", function (e) {
      go(e.currentTarget.getAttribute("data-nav"));
    });
  }

  // --- inicio ------------------------------------------------------------

  function home() {
    if (window.Store.settings.section === "aperturas") { openingsHome(); return; }
    if (window.Store.settings.section === "partidas") { window.Games.home(); return; }

    var st = window.Store.state;
    var today = window.Store.solvedToday();
    var streak = window.Store.streak();
    var records = st.records;

    screen("screen-home",
      homeHead("tactica") +

      '<section class="rating-card" data-nav="#/progreso">' +
        '<div class="rating-main">' +
          '<span class="rating-label">Tu rating</span>' +
          '<span class="rating-value">' + st.rating + "</span>" +
        "</div>" +
        sparkline(st.stats.history) +
        '<div class="rating-foot">' +
          '<span><b>' + today + "</b> hoy</span>" +
          '<span><b>' + st.stats.solved + "</b> resueltos</span>" +
          '<span><b>' + streak + "</b> " + (streak === 1 ? "día seguido" : "días seguidos") + "</span>" +
        "</div>" +
      "</section>" +

      (st.stats.solved + st.stats.failed || st.placed ? dailyCard() : placementCard()) +

      '<div class="mode-grid">' +
        modeCard("#/supervivencia", "Supervivencia", "De fácil a imposible. 3 fallos.",
                 "survival", records.survival ? "Récord " + records.survival : "") +
        modeCard("#/clasificado", "Clasificado", "Puzzles a tu nivel exacto.",
                 "rated", "") +
        modeCard("#/temas", "Entrenamiento", "Aperturas, finales, clavadas, mates…",
                 "themes", "") +
        modeCard("#/contrarreloj", "Contrarreloj", "Todos los que puedas en 3 o 5 minutos.",
                 "rush", records.rush3 || records.rush5
                   ? "Récord " + Math.max(records.rush3, records.rush5) : "") +
        mistakesCard() +
      "</div>" +

      (st.lastRun && st.lastRun.length
        ? '<button class="link-row" data-nav="#/revision">Revisar la última partida' +
          "<span>›</span></button>"
        : "") +
      tabs("tactica")
    );
    wireNav();
    wireHome();
    on(".today-info", function (e) {
      e.stopPropagation();   // la tarjeta entera abre la sesión
      ask("Cada día, " + window.Modes.dailyState().goal + " puzzles elegidos para ti: errores tuyos que hoy toca " +
        "repasar, motivos en los que flojeas y puzzles a tu nivel.\n\nPuedes dejarla a medias y seguir más tarde. " +
        "Los puzzles nuevos cuentan para tu rating; repasar errores no lo cambia.\n\n" +
        "Si no la quieres aquí, quítala en Ajustes.", "Entendido");
    });
    on("[data-place]", function (e) {
      st.placed = true;
      window.Store.setRating(+e.currentTarget.getAttribute("data-place"));
      home();
    });
  }

  /** Primera vez: sin esto, los primeros puzzles salen todos a nivel 1200. */
  function placementCard() {
    return '<section class="today place"><b>¿Cuánto juegas?</b>' +
      "<small>Para que los primeros puzzles ya sean de tu nivel. Luego se ajusta solo.</small>" +
      '<div class="place-grid">' + [[700, "Estoy empezando"], [1100, "De vez en cuando"],
        [1500, "Juego a menudo"], [1900, "Compito"]].map(function (p) {
          return '<button class="btn ghost" data-place="' + p[0] + '">' + p[1] + "</button>";
        }).join("") + "</div></section>";
  }

  /** La sesión del día: lo primero que se ve y un solo toque para empezar.
   *  Se puede quitar en Ajustes; el aviso de aperturas se queda. */
  function dailyCard() {
    var due = window.Openings.dueItems().length;
    return (window.Store.settings.daily ? sessionCard() : "") +
      (due ? '<button class="link-row due-row" data-section="aperturas">' +
        (due === 1 ? "1 línea de aperturas toca hoy" : due + " líneas de aperturas tocan hoy") +
        "<span>›</span></button>" : "");
  }

  function sessionCard() {
    var d = window.Modes.dailyState();
    var full = d.done >= d.goal;
    var plan = window.Modes.dailyPlan(d.goal - d.done);
    var mix = [plan.due ? plan.due + (plan.due === 1 ? " error tuyo" : " errores tuyos") : "",
               plan.weak ? plan.weak + (plan.weak === 1 ? " motivo flojo" : " motivos flojos") : "",
               plan.rated ? plan.rated + " a tu nivel" : ""].filter(Boolean).join(" · ");
    var part = Math.min(1, d.done / d.goal);
    // toda la tarjeta lleva a la sesión; «Empezar» es el botón de verdad, para el teclado
    return '<div class="today' + (full ? " done" : "") + '" data-nav="#/hoy">' +
      '<svg class="ring" viewBox="0 0 44 44" aria-hidden="true"><circle cx="22" cy="22" r="19"/>' +
        '<circle class="on" cx="22" cy="22" r="19" pathLength="100" stroke-dasharray="' +
        (part * 100).toFixed(1) + ' 100"/><text x="22" y="22" dy=".35em">' + (full ? "✓" : d.done) + "</text></svg>" +
      '<span class="mode-text"><b>Sesión de hoy</b><small>' +
        (full ? "Hecha: " + d.ok + " de " + d.goal + " a la primera. ¿Otra?" : mix) + "</small></span>" +
      '<button class="today-info" aria-label="Qué es la sesión de hoy"><svg viewBox="0 0 24 24" fill="none" ' +
        'stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">' +
        '<circle cx="12" cy="12" r="9.5"/><path d="M12 11v5.5M12 7.4v.1"/></svg></button>' +
      '<button class="today-go">' + (full ? "Repetir" : d.done ? "Seguir" : "Empezar") + "</button></div>";
  }

  function mistakesCard() {
    var n = window.Mistakes.count, due = window.Mistakes.due().length;
    if (!n) return lockedCard("mistakes", "Tus errores", "Lo que falles se guarda aquí para que vuelva.");
    return modeCard("#/errores", "Tus errores", n === 1 ? "1 puzzle hasta que salga solo." : n + " puzzles hasta que salgan solos.",
      "mistakes", due ? due + " hoy" : "");
  }

  /** Cabecera de las pantallas principales. */
  function homeHead(section) {
    return '<header class="home-head"><h1>' + { tactica: "Táctica", aperturas: "Aperturas",
      partidas: "Partidas", progreso: "Progreso" }[section] + "</h1>" + themeButton() +
      '<button class="icon-btn" data-nav="#/ajustes" aria-label="Ajustes">' + GEAR + "</button>" +
    "</header>";
  }

  /** Barra de secciones: abajo en el móvil, a la izquierda en pantallas anchas. */
  function tabs(section) {
    var badge = { aperturas: window.Openings.dueItems().length };
    var chart = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" ' +
      'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 19V5M4 19h16M8 15l4-5 3 3 5-7"/></svg>';
    // blancas en el modo oscuro y negras en el claro; el CSS enseña la que toca
    var both = function (k) { return pieceImg("w" + k) + pieceImg("b" + k); };
    return '<nav class="tabs" aria-label="Secciones">' + [["tactica", "Táctica", both("N")],
      ["aperturas", "Aperturas", both("P")], ["partidas", "Partidas", both("K")],
      ["progreso", "Progreso", chart]].map(function (t) {
        return '<button data-section="' + t[0] + '"' + (t[0] === section ? ' class="on" aria-current="page"' : "") + ">" +
          "<i>" + t[2] + (badge[t[0]] ? "<em>" + badge[t[0]] + "</em>" : "") + "</i>" + t[1] + "</button>";
      }).join("") + "</nav>";
  }

  // Botón de modo claro/oscuro copiado del de la suite MKV a M4V (icono de
  // «Modo oscuro» del Centro de control de macOS): al pulsar, el icono se
  // encoge y gira media vuelta, el anillo en un sentido y el disco al revés.
  var themeTurn = 0;   // grados acumulados: cada cambio añade 180

  function themeButton() {
    var dark = resolvedTheme() === "dark";
    return '<button class="icon-btn theme-btn" id="theme-btn" aria-label="Cambiar a modo ' +
      (dark ? "claro" : "oscuro") + '"><svg viewBox="-20 -20 40 40" aria-hidden="true">' +
      '<circle r="12" fill="currentColor"/><circle r="9.6" class="hole"/>' +
      '<path id="theme-out" d="M0-9.6A9.6 9.6 0 0 0 0 9.6Z" fill="currentColor"/>' +
      '<circle id="theme-in-bg" r="4.8" class="hole"/>' +
      '<path id="theme-in" d="M0 4.8A4.8 4.8 0 0 0 0-4.8Z" fill="currentColor"/></svg></button>';
  }

  function drawThemeIcon(turn, scale) {
    var out = document.getElementById("theme-out");
    if (!out) return;
    out.setAttribute("transform", "scale(" + scale + ") rotate(" + turn + ")");
    document.getElementById("theme-in").setAttribute("transform", "scale(" + scale + ") rotate(" + -turn + ")");
    document.getElementById("theme-in-bg").setAttribute("transform", "scale(" + scale + ")");
  }

  function wireThemeButton() {
    var btn = root.querySelector("#theme-btn");
    drawThemeIcon(themeTurn, 1);
    btn.addEventListener("click", function () {
      if (btn.disabled) return;
      var dark = resolvedTheme() !== "dark";
      window.Store.setSetting("theme", dark ? "dark" : "light");
      applyAppearance();
      btn.setAttribute("aria-label", "Cambiar a modo " + (dark ? "claro" : "oscuro"));
      var from = themeTurn, start = null;
      themeTurn += 180;
      btn.disabled = true;
      requestAnimationFrame(function step(now) {
        start = start || now;
        var t = Math.min(1, (now - start) / 450);
        drawThemeIcon(from + 180 * t * t * (3 - 2 * t), 1 - 0.4 * Math.sin(Math.PI * t));
        if (t < 1) requestAnimationFrame(step); else btn.disabled = false;
      });
    });
  }

  function wireHome() {
    wireThemeButton();
    on("[data-section]", function (e) {
      var to = e.currentTarget.getAttribute("data-section");
      if (to === "progreso") { go("#/progreso"); return; }
      window.Store.setSetting("section", to);
      if (/^#?\/?$/.test(window.location.hash)) home(); else go("#/");
    });
  }

  /** Marca una opción de un grupo y desmarca las demás. */
  function mark(selector, chosen) {
    root.querySelectorAll(selector).forEach(function (el) {
      el.classList.toggle("on", el === chosen);
      el.setAttribute("aria-pressed", String(el === chosen));
    });
  }

  /** Pregunta con el estilo de la app. confirm() no sirve: hay navegadores
   *  integrados (y la app instalada) que lo ignoran. Sin `yes`, solo informa. */
  function ask(text, okLabel, yes) {
    var box = document.createElement("div");
    box.className = "gameover ask";
    box.setAttribute("role", "dialog");
    box.setAttribute("aria-modal", "true");
    box.innerHTML = '<div class="gameover-card"><p>' + esc(text) + '</p><div class="gameover-actions">' +
      '<button class="btn ' + (yes ? "danger" : "primary") + ' wide" data-ok>' + esc(okLabel) + "</button>" +
      (yes ? '<button class="btn ghost wide">Cancelar</button>' : "") + "</div></div>";
    var close = function () { box.remove(); window.removeEventListener("hashchange", close); };
    box.addEventListener("click", function (ev) {
      if (ev.target !== box && !ev.target.closest("button")) return;
      close();
      if (yes && ev.target.closest("[data-ok]")) yes();
    });
    window.addEventListener("hashchange", close);
    document.body.appendChild(box);
    box.querySelector("button:last-child").focus();
  }

  /** Menú de opciones: [[texto, función, ¿peligrosa?]]. */
  function choose(options) {
    var box = document.createElement("div");
    box.className = "gameover ask";
    box.setAttribute("role", "dialog");
    box.setAttribute("aria-modal", "true");
    box.innerHTML = '<div class="gameover-card"><div class="gameover-actions">' + options.map(function (o, i) {
      return '<button class="btn ' + (o[2] ? "danger" : "ghost") + ' wide" data-i="' + i + '">' + esc(o[0]) + "</button>";
    }).join("") + '<button class="btn ghost wide">Cancelar</button></div></div>';
    var close = function () { box.remove(); window.removeEventListener("hashchange", close); };
    box.addEventListener("click", function (ev) {
      var btn = ev.target.closest("button");
      if (ev.target !== box && !btn) return;
      close();
      if (btn && btn.hasAttribute("data-i")) options[+btn.getAttribute("data-i")][1]();
    });
    window.addEventListener("hashchange", close);
    document.body.appendChild(box);
    box.querySelector("button").focus();
  }

  // --- aperturas ---------------------------------------------------------

  var COLOR_NAME = { w: "Blancas", b: "Negras" };

  function openingsHome() {
    var O = window.Openings;
    var ops = O.selected();
    var html = homeHead("aperturas");

    if (!ops.length) {
      html += '<p class="lead">Elige un repertorio pequeño: 2 o 3 aperturas con blancas y ' +
        "una respuesta con negras contra 1.e4 y otra contra 1.d4. Las aprenderás poco a poco " +
        "y la app te las irá recordando justo cuando estés a punto de olvidarlas.</p>" +
        '<button class="btn primary wide" data-nav="#/aperturas/catalogo">Elegir aperturas</button>';
      screen("screen-home", html + tabs("aperturas"));
      wireNav();
      wireHome();
      return;
    }

    var due = O.dueItems().length;
    var learned = O.learnedItems().length;
    var next = O.nextToLearn();
    var today = O.learnedToday();

    var pending = O.pendingReview();
    html += '<div class="mode-grid">' +
      (pending
        ? modeCard("#/aperturas/repaso", "Seguir repasando",
            "Lo dejaste a medias: " + (pending.items.length === 1
              ? "queda 1 línea." : "quedan " + pending.items.length + " líneas."),
            "review", "")
        : due
        ? modeCard("#/aperturas/repaso", "Repasar",
            due + (due === 1 ? " línea toca hoy" : " líneas tocan hoy") + ", todas mezcladas.",
            "review", "")
        : learned
          ? modeCard("#/aperturas/repaso", "Repasar",
              "Nada pendiente hoy. Repaso libre de " +
              (learned === 1 ? "tu línea aprendida." : "tus " + learned + " líneas aprendidas."),
              "review", "")
          : lockedCard("review", "Repasar", "Aún no has aprendido ninguna línea.")) +
      (next
        ? modeCard("#/aperturas/aprender", "Aprender",
            next.opening.name + " · " + next.line.name, "learn",
            today >= O.NEW_PER_DAY ? "Ya llevas " + today + " hoy" : "")
        : lockedCard("learn", "Aprender", "Ya has aprendido todas las líneas.")) +
      "</div>";

    var gaps = O.gaps();
    if (gaps.length) {
      html += '<p class="gap-note">' + gaps.map(esc).join(" ") + "</p>";
    }

    html += '<h2 class="section-title">Tu repertorio</h2><div class="opening-list">' +
      ops.map(function (op) {
        var p = O.progress(op);
        return '<button class="opening-row" data-nav="#/aperturas/' + op.id + '">' +
          '<span class="opening-name"><b>' + esc(op.name) + "</b><small>" +
            COLOR_NAME[op.color] + "</small></span>" +
          '<span class="bar-track"><span class="bar-fill" style="width:' +
            Math.round(p.learned / p.total * 100) + '%"></span></span>' +
          '<small class="opening-count">' + p.learned + "/" + p.total + " aprendidas" +
            (p.solid ? "<br>" + p.solid + (p.solid === 1 ? " dominada" : " dominadas") : "") + "</small>" +
        "</button>";
      }).join("") + "</div>" +
      '<button class="link-row" data-nav="#/aperturas/catalogo">Cambiar aperturas<span>›</span></button>';

    screen("screen-home", html + tabs("aperturas"));
    wireNav();
    wireHome();
  }

  function lockedCard(kind, title, desc) {
    return '<div class="mode-card mode-' + kind + ' locked" aria-disabled="true">' +
      '<span class="mode-icon" aria-hidden="true">' + modeIcon(kind) + "</span>" +
      '<span class="mode-text"><b>' + esc(title) + "</b><small>" + esc(desc) + "</small></span></div>";
  }

  function openingsCatalog() {
    var O = window.Openings;
    var groups = [
      ["Con blancas", function (o) { return o.color === "w"; }],
      ["Con negras, contra 1.e4", function (o) { return o.color === "b" && o.against === "e4"; }],
      ["Con negras, contra 1.d4", function (o) { return o.color === "b" && o.against === "d4"; }]
    ];
    var html = backHeader("Elegir aperturas") +
      '<p class="lead">Marca las que quieras trabajar. Con 2 o 3 por color es suficiente: ' +
      "mejor pocas y bien sabidas. Puedes cambiarlas cuando quieras sin perder lo aprendido.</p>";

    groups.forEach(function (g) {
      html += '<h2 class="section-title">' + g[0] + "</h2><div class=\"mode-grid\">" +
        O.all().filter(g[1]).map(function (op) {
          var on = O.isSelected(op.id);
          return '<button class="opening-pick' + (on ? " on" : "") + '" data-pick="' + op.id + '" ' +
            'role="checkbox" aria-checked="' + on + '">' +
            '<span class="pick-box" aria-hidden="true"></span>' +
            '<span class="mode-text"><b>' + esc(op.name) + "</b>" +
              '<small class="pick-style">' + esc(op.style) + " · " + op.lines.length + " líneas</small>" +
              "<small>" + esc(op.summary) + "</small></span>" +
          "</button>";
        }).join("") + "</div>";
    });
    html += '<button class="btn primary wide catalog-done" data-nav="#/">Listo</button>';

    screen("screen-list", html);
    wireNav();
    on("[data-pick]", function (e) {
      window.Openings.toggle(e.currentTarget.getAttribute("data-pick"));
      var on = window.Openings.isSelected(e.currentTarget.getAttribute("data-pick"));
      e.currentTarget.classList.toggle("on", on);
      e.currentTarget.setAttribute("aria-checked", String(on));
    });
  }

  function openingDetail(id) {
    var O = window.Openings;
    var op = O.byId(id);
    if (!op) { go("#/"); return; }

    var html = backHeader(op.name) +
      '<p class="lead">' + esc(op.summary) + "</p>" +
      '<h2 class="section-title">Líneas</h2><div class="mode-grid">' +
      op.lines.map(function (line) {
        return '<button class="line-row" data-nav="#/aperturas/linea/' + line.id + '">' +
          '<span class="mode-text"><b>' + esc(line.name) + "</b>" +
            "<small>" + esc(window.Notation.text(line.idea)) + "</small>" +
            '<small class="line-moves">' + esc(sanLine(line.moves)) + "</small></span>" +
          '<span class="line-status">' + esc(statusText(O.status(line.id))) + "</span>" +
        "</button>";
      }).join("") + "</div>" +
      (O.isSelected(op.id) ? "" :
        '<p class="gap-note">Esta apertura no está en tu repertorio: puedes estudiar sus líneas, ' +
        "pero no saldrán en los repasos.</p>");

    screen("screen-list", html);
    wireNav();
  }

  /** "1.e4 e5 2.Nf3 Nc6" a partir de la lista de jugadas. */
  function sanLine(moves) {
    return moves.map(function (m, i) {
      return (i % 2 === 0 ? (i / 2 + 1) + "." : "") + window.Notation.san(m);
    }).join(" ");
  }

  function statusText(st) {
    if (st.kind === "new") return "Nueva";
    if (st.kind === "due") return "Toca hoy";
    var days = Math.round((new Date(st.due + "T12:00") - new Date(window.Store.todayKey() + "T12:00")) / 864e5);
    return days === 1 ? "Mañana" : "En " + days + " días";
  }

  function modeCard(hash, title, desc, kind, badge) {
    return '<button class="mode-card mode-' + kind + '" data-nav="' + hash + '">' +
      '<span class="mode-icon" aria-hidden="true">' + modeIcon(kind) + "</span>" +
      '<span class="mode-text"><b>' + esc(title) + "</b><small>" + esc(desc) + "</small></span>" +
      (badge ? '<span class="mode-badge">' + esc(badge) + "</span>" : "") +
      "</button>";
  }

  // Táctica usa las piezas blancas de «Propias 3». Como <img> y no en línea:
  // todas definen un clipPath "s0" y en línea se pisarían unas a otras.
  function pieceImg(piece) {
    return '<img src="data:image/svg+xml,' +
      encodeURIComponent(window.PIECE_SETS["propias-3"].pieces[piece]) + '" alt="">';
  }

  function modeIcon(kind) {
    var piece = { survival: "wN", rated: "wQ", themes: "wR", rush: "wB", learn: "wP",
                  mistakes: "bN", play: "wK", resume: "bK", "import": "bB", analysis: "bQ" }[kind];
    return piece ? pieceImg(piece) : { review: "↻" }[kind] || "♟";
  }

  // Rueda dentada al estilo de «gearshape» de SF Symbols (dibujo propio).
  var GEAR = '<svg class="gear" viewBox="0 0 24 24" fill="none" stroke="currentColor" ' +
    'stroke-width="1.7" stroke-linejoin="round"><path d="M19.55 9.67L22.05 10.27L22.05 13.73L19.55 14.33' +
    'L18.99 15.69L20.33 17.89L17.89 20.33L15.69 18.99L14.33 19.55L13.73 22.05L10.27 22.05L9.67 19.55' +
    'L8.31 18.99L6.11 20.33L3.67 17.89L5.01 15.69L4.45 14.33L1.95 13.73L1.95 10.27L4.45 9.67L5.01 8.31' +
    'L3.67 6.11L6.11 3.67L8.31 5.01L9.67 4.45L10.27 1.95L13.73 1.95L14.33 4.45L15.69 5.01L17.89 3.67' +
    'L20.33 6.11L18.99 8.31Z"/><circle cx="12" cy="12" r="3.4"/></svg>';

  /** Mini gráfica de la evolución del rating. */
  function sparkline(history) {
    if (!history || history.length < 2) {
      return '<div class="spark empty">Resuelve unos cuantos para ver tu evolución</div>';
    }
    var pts = history.slice(-60);
    var values = pts.map(function (p) { return p.r; });
    var min = Math.min.apply(null, values), max = Math.max.apply(null, values);
    var range = Math.max(40, max - min);
    var mid = (min + max) / 2;
    min = mid - range / 2; max = mid + range / 2;

    var w = 100, h = 34;
    var d = pts.map(function (p, i) {
      var x = pts.length === 1 ? 0 : (i / (pts.length - 1)) * w;
      var y = h - ((p.r - min) / (max - min)) * h;
      return (i ? "L" : "M") + x.toFixed(1) + " " + y.toFixed(1);
    }).join(" ");

    return '<svg class="spark" viewBox="0 0 ' + w + " " + h + '" preserveAspectRatio="none" ' +
      'aria-hidden="true"><path d="' + d + '" fill="none" stroke="currentColor" ' +
      'stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  }

  // --- temas -------------------------------------------------------------

  function themes() {
    var html = backHeader("Entrenamiento");
    html += '<p class="lead">Elige qué quieres practicar. Cada bloque agrupa puzzles con el mismo motivo, para que el patrón se te quede grabado.</p>';

    // El aleatorio va primero y destacado: es el que más se parece a jugar.
    // Justo debajo: practicar los motivos donde menos aciertas (mismo umbral
    // que "Dónde flojeas" en progreso). Bloqueada en gris hasta que haya
    // datos, en vez de escondida, para que se vea que la app la tiene
    // preparada y anime a seguir jugando. mode-grid les da el gap estándar
    // entre tarjetas (sin él, al ser <button>, se tocaban sin espacio).
    var weak = window.Store.weakestThemes(4);
    html += '<div class="mode-grid">' +
      '<button class="mode-card mode-random" data-nav="#/tema/aleatorio">' +
        '<span class="mode-icon" aria-hidden="true">⚄</span>' +
        '<span class="mode-text"><b>Aleatorio</b>' +
        "<small>Un motivo distinto cada vez, sin saber cuál toca</small></span>" +
        '<span class="mode-badge">Recomendado</span></button>' +
      (weak.length
        ? '<button class="mode-card mode-weak" data-nav="#/tema/debil">' +
          '<span class="mode-icon" aria-hidden="true">🎯</span>' +
          '<span class="mode-text"><b>Donde flojeas</b>' +
          "<small>Los motivos en los que menos aciertas</small></span></button>"
        : '<div class="mode-card mode-weak locked" aria-disabled="true">' +
          '<span class="mode-icon" aria-hidden="true">🎯</span>' +
          '<span class="mode-text"><b>Donde flojeas</b>' +
          "<small>Sigue jugando para desbloquear esto</small></span></div>") +
      "</div>";

    html += '<h2 class="section-title">O elige un motivo concreto</h2>';

    window.THEMES.groups.forEach(function (group) {
      var items = group.themes.filter(function (t) { return window.Data.themeCount(t) > 0; });
      if (!items.length) return;
      html += '<section class="theme-group"><h2>' + esc(group.name) + "</h2>" +
        '<p class="group-hint">' + esc(group.hint) + "</p><div class=\"theme-list\">";
      items.forEach(function (t) {
        var stats = window.Store.state.stats.byTheme[t];
        var total = stats ? stats.ok + stats.ko : 0;
        html += '<button class="theme-item" data-nav="#/tema/' + t + '">' +
          "<b>" + esc(window.THEMES.name(t)) + "</b>" +
          '<span class="theme-meta">' + window.Data.themeCount(t) + " puzzles" +
          (total ? " · " + Math.round(stats.ok / total * 100) + "% acierto" : "") +
          "</span></button>";
      });
      html += "</div></section>";
    });

    screen("screen-list", html);
    wireNav();
    matchHeight(".mode-random", ".mode-weak");
  }

  /**
   * Iguala el alto de b al de a. Hace falta para "Aleatorio"/"Donde
   * flojeas": llevan textos de distinta longitud y "Aleatorio" además una
   * insignia que le come sitio, así que en pantallas estrechas su texto
   * puede pasar a dos líneas y crecer -- algo que un min-height fijo en
   * CSS no puede seguir, porque cuánto crece depende del ancho exacto.
   */
  function matchHeight(a, b) {
    var elA = document.querySelector(a), elB = document.querySelector(b);
    if (!elA || !elB) return;
    elB.style.minHeight = elA.getBoundingClientRect().height + "px";
  }

  function themeDetail(themeId) {
    if (themeId === window.Modes.randomId) { randomDetail(); return; }
    if (themeId === window.Modes.weakId) { weakDetail(); return; }
    if (!window.THEMES.labels[themeId]) { go("#/temas"); return; }
    var stats = window.Store.state.stats.byTheme[themeId];
    var total = stats ? stats.ok + stats.ko : 0;

    screen("screen-list",
      backHeader(window.THEMES.name(themeId), "#/temas") +
      '<p class="lead">' + esc(window.THEMES.desc(themeId)) + "</p>" +
      '<div class="stat-strip">' +
        '<div><b>' + window.Data.themeCount(themeId) + "</b><span>disponibles</span></div>" +
        '<div><b>' + (stats ? stats.ok : 0) + "</b><span>resueltos</span></div>" +
        '<div><b>' + (total ? Math.round(stats.ok / total * 100) + "%" : "—") + "</b><span>acierto</span></div>" +
      "</div>" +
      levelSection(themeId)
    );
    wireNav();
  }

  /** El modo aleatorio no tiene tema propio, así que se describe aparte. */
  function randomDetail() {
    var st = window.Store.state;
    screen("screen-list",
      backHeader("Aleatorio", "#/temas") +
      '<p class="lead">Un motivo distinto en cada puzzle y sin saber cuál toca. Es lo más parecido a una partida de verdad: ahí tampoco te avisan de que viene una clavada. Antes de repetir motivo pasan todos los demás, así que también salen los raros.</p>' +
      '<div class="stat-strip">' +
        "<div><b>" + window.Modes.motifPool().length + "</b><span>motivos</span></div>" +
        "<div><b>" + st.rating + "</b><span>tu rating</span></div>" +
        "<div><b>" + st.stats.solved + "</b><span>resueltos</span></div>" +
      "</div>" +
      levelSection(window.Modes.randomId)
    );
    wireNav();
  }

  /** Tampoco tiene tema propio: el mazo son los motivos donde peor vas. */
  function weakDetail() {
    var weak = window.Store.weakestThemes(4, 6);
    screen("screen-list",
      backHeader("Donde flojeas", "#/temas") +
      '<p class="lead">Los motivos en los que menos aciertas, para reforzarlos. Se recalculan según avances: en cuanto mejores en uno, sale otro en su lugar.</p>' +
      '<div class="theme-list">' +
        weak.map(function (t) {
          return '<div class="theme-item static">' +
            "<b>" + esc(window.THEMES.name(t.id)) + "</b>" +
            '<span class="theme-meta">' + t.pct + "% acierto · " + t.n + " intentos</span></div>";
        }).join("") +
      "</div>" +
      levelSection(window.Modes.weakId)
    );
    wireNav();
  }

  function levelSection(themeId) {
    return '<h2 class="section-title">Dificultad</h2>' +
      '<div class="level-list">' +
        levelButton(themeId, "exigente", "Exigente",
          "Empieza por encima de tu nivel y se mueve según aciertes. Cuenta para tu rating.", true) +
        levelButton(themeId, "facil", "Fácil",
          "Por debajo de tu nivel, para coger el patrón") +
        levelButton(themeId, "medio", "A tu nivel",
          "Ajustado a tu rating actual") +
        levelButton(themeId, "todos", "Mezclado",
          "De todo, sin filtrar por dificultad") +
      "</div>";
  }

  function levelButton(themeId, level, name, desc, featured) {
    return '<button class="level-item' + (featured ? " featured" : "") + '" ' +
      'data-nav="#/tema/' + themeId + "/" + level + '">' +
      "<b>" + esc(name) + (featured ? "<em>recomendado</em>" : "") + "</b>" +
      "<small>" + esc(desc) + "</small><span>›</span></button>";
  }

  // --- contrarreloj ------------------------------------------------------

  function rushMenu() {
    var r = window.Store.state.records;
    screen("screen-list",
      backHeader("Contrarreloj") +
      '<p class="lead">Tantos puzzles como puedas antes de que se acabe el tiempo. Tres fallos también terminan la partida.</p>' +
      '<div class="level-list">' +
        '<button class="level-item" data-nav="#/contrarreloj/3"><b>3 minutos</b>' +
          "<small>" + (r.rush3 ? "Tu récord: " + r.rush3 : "Sin récord todavía") + "</small><span>›</span></button>" +
        '<button class="level-item" data-nav="#/contrarreloj/5"><b>5 minutos</b>' +
          "<small>" + (r.rush5 ? "Tu récord: " + r.rush5 : "Sin récord todavía") + "</small><span>›</span></button>" +
      "</div>"
    );
    wireNav();
  }

  // --- revisión de la última partida --------------------------------------

  var runFilter = "todos";

  /** Lista los puzzles de la última partida de supervivencia o contrarreloj. */
  function reviewList() {
    var run = window.Store.state.lastRun || [];

    if (!run.length) {
      screen("screen-list",
        backHeader("Revisión") +
        '<p class="lead">Aquí aparecerán los puzzles en cuanto termines una partida de Supervivencia o Contrarreloj, para que puedas repasar sobre todo los que fallaste.</p>' +
        '<div class="level-list">' +
          '<button class="level-item" data-nav="#/supervivencia"><b>Jugar a Supervivencia</b><span>›</span></button>' +
        "</div>");
      wireNav();
      return;
    }

    var fallos = run.filter(function (e) { return !e.ok; }).length;
    if (!fallos) runFilter = "todos";   // si no, la lista saldría vacía y sin botón para quitarlo
    var visibles = runFilter === "fallos"
      ? run.filter(function (e) { return !e.ok; })
      : run;

    var html = backHeader("Revisión") +
      '<p class="lead">Última partida: <b>' + run.length + "</b> puzzles, " +
      "<b>" + (run.length - fallos) + "</b> acertados y <b>" + fallos + "</b> fallados. " +
      "Toca cualquiera para volver a intentarlo con calma.</p>";

    if (fallos && fallos < run.length) {
      html += '<div class="filter-row">' +
        filterChip("todos", "Todos (" + run.length + ")") +
        filterChip("fallos", "Solo fallos (" + fallos + ")") +
        "</div>";
    }

    html += '<div class="run-list">';
    run.forEach(function (entry, i) {
      if (visibles.indexOf(entry) === -1) return;
      var puzzle = window.Data.get(entry.i);
      var tema = window.THEMES.ranked(puzzle.themes)[0];
      // el filtro viaja en la ruta: así "Siguiente" recorre lo mismo que la lista
      var sufijo = runFilter === "fallos" ? "/fallos" : "";
      html += '<button class="run-item ' + (entry.ok ? "ok" : "ko") + '" ' +
        'data-nav="#/revision/' + i + sufijo + '">' +
        '<span class="run-num">' + (i + 1) + "</span>" +
        '<span class="run-mark" aria-hidden="true">' + (entry.ok ? "✓" : "✗") + "</span>" +
        '<span class="run-text"><b>' + esc(tema ? window.THEMES.name(tema) : "Puzzle") + "</b>" +
        "<small>dificultad " + puzzle.rating +
        (entry.ok ? "" : " · lo fallaste") + "</small></span>" +
        '<span class="run-go" aria-hidden="true">›</span></button>';
    });
    html += "</div>";

    screen("screen-list", html);
    wireNav();

    on("[data-filter]", function (e) {
      runFilter = e.currentTarget.getAttribute("data-filter");
      reviewList();
    });
  }

  function filterChip(id, label) {
    return '<button class="filter-chip' + (runFilter === id ? " on" : "") + '" ' +
      'data-filter="' + id + '">' + esc(label) + "</button>";
  }

  // --- progreso ----------------------------------------------------------

  function progress() {
    var st = window.Store.state;
    var s = st.stats;
    var total = s.solved + s.failed;

    var themeRows = window.Store.weakestThemes(4);
    var weakest = themeRows.slice(0, 6);
    // los fuertes solo tienen sentido si no son los mismos que los débiles
    var strongest = themeRows.length >= 10
      ? themeRows.slice().reverse().slice(0, 6)
      : [];

    var played = st.games.filter(function (g) { return g.me; });
    var judged = played.filter(function (g) { return g.ev; }).slice(0, 10);

    screen("screen-home",
      homeHead("progreso") +
      '<section class="progress-hero">' +
        '<div class="rating-value big">' + st.rating + "</div>" +
        '<div class="rating-label">rating de puzzles</div>' +
        ratingChart(s.history) +
      "</section>" +

      '<div class="stat-strip">' +
        "<div><b>" + s.solved + "</b><span>resueltos</span></div>" +
        "<div><b>" + (total ? Math.round(s.solved / total * 100) + "%" : "—") + "</b><span>acierto</span></div>" +
        "<div><b>" + window.Store.streak() + "</b><span>días seguidos</span></div>" +
      "</div>" +

      '<h2 class="section-title">Récords</h2>' +
      '<div class="stat-strip">' +
        "<div><b>" + st.records.survival + "</b><span>supervivencia</span></div>" +
        "<div><b>" + st.records.rush3 + "</b><span>3 min</span></div>" +
        "<div><b>" + st.records.rush5 + "</b><span>5 min</span></div>" +
      "</div>" +

      (window.Mistakes.count || window.Mistakes.mastered || played.length
        ? '<h2 class="section-title">Errores y partidas</h2><div class="stat-strip">' +
          "<div><b>" + window.Mistakes.count + "</b><span>errores por superar</span></div>" +
          "<div><b>" + window.Mistakes.mastered + "</b><span>superados</span></div>" +
          "<div><b>" + (judged.length ? Math.round(judged.reduce(function (sum, g) {
            return sum + window.Games.judgeGame(g).acc[g.me === "w" ? 0 : 1]; }, 0) / judged.length) + "%" : "—") +
            "</b><span>precisión jugando</span></div></div>"
        : "") +

      '<h2 class="section-title">Actividad</h2>' + heatmap(s.days) +

      (weakest.length
        ? '<h2 class="section-title">Dónde flojeas</h2><p class="group-hint">Los temas con menos acierto: aquí es donde más vas a ganar.</p>' + bars(weakest)
        : '<p class="lead">Cuando lleves unos cuantos puzzles verás aquí en qué temas fallas más.</p>') +

      (strongest.length && strongest[0].pct > 0
        ? '<h2 class="section-title">Lo que llevas mejor</h2>' + bars(strongest)
        : "") +

      tabs("progreso")
    );
    wireNav();
    wireHome();
  }

  /** Evolución del rating con su escala: máximos, mínimos y fechas. */
  function ratingChart(history) {
    if (!history || history.length < 2) return sparkline(history);
    var values = history.map(function (p) { return p.r; });
    var step = Math.max.apply(null, values) - Math.min.apply(null, values) > 400 ? 200 : 100;
    var lo = Math.floor(Math.min.apply(null, values) / step) * step;
    var hi = Math.ceil(Math.max.apply(null, values) / step) * step;
    if (hi === lo) hi += step;
    var y = function (r) { return (hi - r) / (hi - lo) * 100; };
    var line = values.map(function (r, i) {
      return (i / (values.length - 1) * 100).toFixed(2) + " " + y(r).toFixed(1);
    }).join(" L");
    var grid = "", labels = "";
    for (var r = lo; r <= hi; r += step) {
      grid += "M0 " + y(r) + "H100";
      labels += '<span style="top:' + y(r) + '%">' + r + "</span>";
    }
    var day = function (p) { return new Date(p.t).toLocaleDateString("es-ES", { day: "numeric", month: "short" }); };
    return '<div class="chart"><div class="chart-plot"><svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">' +
      '<path class="grid" d="' + grid + '"/><path class="area" d="M0 100 L' + line + ' L100 100Z"/>' +
      '<path class="line" d="M' + line + '"/></svg><i style="top:' + y(values[values.length - 1]) + '%"></i></div>' +
      '<div class="chart-y">' + labels + '</div><div class="chart-x"><span>' + day(history[0]) + "</span><span>máximo " +
      Math.max.apply(null, values) + "</span><span>" + day(history[history.length - 1]) + "</span></div></div>";
  }

  function bars(rows) {
    return '<div class="bars">' + rows.map(function (r) {
      return '<div class="bar-row"><span class="bar-name">' + esc(window.THEMES.name(r.id)) + "</span>" +
        '<span class="bar-track"><span class="bar-fill" style="width:' + r.pct + '%"></span></span>' +
        '<span class="bar-pct">' + r.pct + "%</span></div>";
    }).join("") + "</div>";
  }

  /** Rejilla de actividad de las últimas 12 semanas. */
  function heatmap(days) {
    var cells = [];
    var d = new Date();
    d.setHours(12, 0, 0, 0);
    // retroceder hasta el lunes de hace 11 semanas
    var offset = (d.getDay() + 6) % 7;
    d.setDate(d.getDate() - offset - 11 * 7);

    for (var w = 0; w < 12; w++) {
      for (var day = 0; day < 7; day++) {
        var key = window.Store.todayKey(d);
        var n = days[key] || 0;
        var level = n === 0 ? 0 : n < 10 ? 1 : n < 30 ? 2 : n < 60 ? 3 : n < 120 ? 4 : 5;
        cells.push('<i class="hm l' + level + '" title="' + key + ": " + n + ' puzzles"></i>');
        d.setDate(d.getDate() + 1);
      }
    }
    return '<div class="heatmap">' + cells.join("") + "</div>" +
      '<div class="heatmap-legend"><span>menos</span><i class="hm l0"></i><i class="hm l1"></i>' +
      '<i class="hm l2"></i><i class="hm l3"></i><i class="hm l4"></i><i class="hm l5"></i><span>más</span></div>';
  }

  /**
   * Ancla el documento raíz a 0,0 y lo mantiene ahí.
   *
   * El CSS (html, body { overflow: hidden }) ya debería bastar por sí solo,
   * pero en iOS Safari hay casos donde el documento se desplaza igualmente
   * unos píxeles -- un rebote elástico, un cambio del tamaño de la barra de
   * direcciones, el visualViewport reajustándose -- y sin este cinturón de
   * seguridad no hay nada que lo devuelva a su sitio salvo recargar la app.
   * Todo el scroll real de la app vive en #app; el documento nunca debe
   * moverse.
   */
  function pinDocument() {
    var reset = function () {
      if (window.scrollY || window.scrollX ||
          document.documentElement.scrollTop || document.documentElement.scrollLeft) {
        window.scrollTo(0, 0);
      }
    };
    window.addEventListener("scroll", reset, { passive: true });
    window.addEventListener("orientationchange", reset);
    if (window.visualViewport) {
      window.visualViewport.addEventListener("resize", reset);
      window.visualViewport.addEventListener("scroll", reset);
    }
    reset();
  }

  /**
   * Quita el zoom de pellizco.
   *
   * Safari de iOS ignora `user-scalable=no` en el viewport desde iOS 10, así
   * que la única vía es cancelar los gestos. Se cancelan los eventos propios
   * de Safari y, por si acaso, cualquier movimiento con más de un dedo. El
   * desplazamiento normal, que es de un solo dedo, no se toca.
   *
   * En una app de tablero el pellizco casi nunca es intencionado: se dispara
   * al apoyar el pulgar mientras se mueve una pieza, y deja la partida a medio
   * ampliar. La contrapartida es que tampoco se puede ampliar a propósito;
   * quien lo necesite tiene el zoom del sistema en Ajustes de iOS.
   */
  function blockPinchZoom() {
    var stop = function (ev) { ev.preventDefault(); };

    // gestos de pellizco de Safari
    document.addEventListener("gesturestart", stop, { passive: false });
    document.addEventListener("gesturechange", stop, { passive: false });
    document.addEventListener("gestureend", stop, { passive: false });

    // y el pellizco visto como dos dedos moviéndose
    document.addEventListener("touchmove", function (ev) {
      if (ev.touches && ev.touches.length > 1) ev.preventDefault();
    }, { passive: false });
  }

  // --- aspecto -----------------------------------------------------------

  var BOARDS = [
    { id: "verde",   name: "Verde" },
    { id: "madera",  name: "Madera" },
    { id: "azul",    name: "Azul" },
    { id: "pizarra", name: "Pizarra" },
    { id: "lavanda", name: "Lavanda" },
    { id: "noche",   name: "Noche" }
  ];

  /** Tema efectivo: "automático" se resuelve mirando el ajuste del sistema. */
  function resolvedTheme() {
    var choice = window.Store.settings.theme || "auto";
    if (choice === "light" || choice === "dark") return choice;
    return window.matchMedia && window.matchMedia("(prefers-color-scheme: light)").matches
      ? "light" : "dark";
  }

  /** Estampa tema y tablero en <html>, de donde cuelga toda la paleta. */
  function applyAppearance() {
    var theme = resolvedTheme();
    var root = document.documentElement;
    root.setAttribute("data-ui-theme", theme);
    root.setAttribute("data-board", window.Store.settings.board || "verde");

    // que la barra de estado del móvil acompañe al fondo de la app
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", theme === "light" ? "#f1f3f6" : "#12141a");
  }

  // --- ajustes -----------------------------------------------------------

  /** Repinta Ajustes tras elegir algo, sin perder por dónde se iba. */
  function repaintSettings() {
    var y = root.scrollTop;
    settings();
    root.scrollTop = y;
  }

  function settings() {
    var s = window.Store.settings;
    var pieceSet = window.PIECE_SETS[s.pieces] || window.PIECE_SETS.cburnett;

    screen("screen-list",
      backHeader("Ajustes") +
      '<div class="switch-list">' +
        toggle("sound", "Sonido", "Efectos al mover y al acertar", s.sound) +
        toggle("coords", "Coordenadas", "Letras y números en el borde del tablero", s.coords) +
        toggle("daily", "Sesión de hoy", "La tarjeta con los puzzles del día en Táctica", s.daily) +
        toggle("spanish", "Notación española", "Cf3 y Dxd5 en vez de Nf3 y Qxd5", s.spanish) +
      "</div>" +

      '<h2 class="section-title">Aspecto</h2>' +

      '<h3 class="pref-label">Color del tablero</h3>' +
      '<div class="picker-grid">' + BOARDS.map(function (b) {
        return '<button class="picker-item' + (s.board === b.id ? " on" : "") + '" ' +
          'data-board-pick="' + b.id + '" data-board="' + b.id + '">' +
          '<span class="swatch" aria-hidden="true"><i></i><i></i><i></i><i></i></span>' +
          "<span>" + esc(b.name) + "</span></button>";
      }).join("") + "</div>" +

      '<h3 class="pref-label">Piezas</h3>' +
      '<div class="picker-grid">' + window.PIECE_SET_ORDER.map(function (id) {
        var set = window.PIECE_SETS[id];
        return '<button class="picker-item' + (s.pieces === id ? " on" : "") + '" ' +
          'data-pieces="' + id + '">' +
          '<span class="piece-preview" aria-hidden="true">' +
          "<i>" + set.pieces.wN + "</i><i>" + set.pieces.bQ + "</i></span>" +
          "<span>" + esc(set.name) + "</span></button>";
      }).join("") + "</div>" +
      '<p class="credit-line" id="piece-credit">' + esc(pieceSet.credit) + "</p>" +

      '<h2 class="section-title">Tu rating</h2>' +
      '<p class="group-hint">Si ya sabes más o menos tu nivel, ajústalo aquí y la app te servirá puzzles adecuados desde el principio.</p>' +
      '<div class="rating-set">' +
        '<button class="btn ghost" data-adj="-100">−100</button>' +
        '<span class="rating-value" id="rating-now">' + window.Store.state.rating + "</span>" +
        '<button class="btn ghost" data-adj="100">+100</button>' +
      "</div>" +

      '<h2 class="section-title">Datos</h2>' +
      '<p class="group-hint">Todo vive en este dispositivo: si lo pierdes o borras los datos del navegador, se pierde con él. Exporta un fichero de vez en cuando para tener una copia.</p>' +
      '<div class="data-actions">' +
        '<button class="btn ghost" data-act="export">Exportar</button>' +
        '<button class="btn ghost" data-act="import">Importar</button>' +
      "</div>" +
      '<input type="file" id="import-file" accept="application/json" hidden>' +
      '<button class="btn danger wide" data-act="reset">Borrar todo mi progreso</button>' +
      '<p class="credits">Puzzles de la base de datos abierta de <b>Lichess</b> (CC0). ' +
      "Reglas de ajedrez con chess.js (BSD). Motor <b>Stockfish 10</b> (GPLv3), en la versión " +
      "para navegador de Niklas Fiekas. Los juegos de piezas son obra de " +
      "distintos autores, cada uno con su licencia; el del juego elegido aparece " +
      "arriba, junto al selector.</p>" +
      '<p class="credit-line">Versión ' + window.APP_VERSION + " (" + window.APP_COMMIT + ")</p>"
    );
    wireNav();

    wireToggles();

    on("[data-board-pick]", function (e) {
      window.Store.setSetting("board", e.currentTarget.getAttribute("data-board-pick"));
      applyAppearance();
      repaintSettings();
    });

    on("[data-pieces]", function (e) {
      window.Store.setSetting("pieces", e.currentTarget.getAttribute("data-pieces"));
      repaintSettings();
    });

    on("[data-adj]", function (e) {
      var delta = parseInt(e.currentTarget.getAttribute("data-adj"), 10);
      var next = Math.max(window.Rating.MIN, Math.min(window.Rating.MAX,
        window.Store.state.rating + delta));
      window.Store.setRating(next);
      root.querySelector("#rating-now").textContent = next;
    });

    on('[data-act="export"]', function () {
      var blob = new Blob([window.Store.exportJson()], { type: "application/json" });
      var url = URL.createObjectURL(blob);
      var a = document.createElement("a");
      a.href = url;
      a.download = "tactica-progreso-" + window.Store.todayKey() + ".json";
      a.click();
      // no al momento: Safari aún puede estar leyéndolo
      window.setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
    });

    on('[data-act="import"]', function () {
      root.querySelector("#import-file").click();
    });

    root.querySelector("#import-file").addEventListener("change", function (e) {
      var file = e.target.files[0];
      e.target.value = "";
      if (!file) return;
      var reader = new FileReader();
      reader.onload = function () {
        try {
          window.Store.importJson(reader.result);
        } catch (err) {
          ask("No se ha podido importar: " + err.message, "Vale");
          return;
        }
        applyAppearance();
        go("#/");
      };
      ask("Esto reemplaza tu progreso actual (rating, récords, estadísticas) por el del fichero. ¿Seguro?",
        "Reemplazar", function () { reader.readAsText(file); });
    });

    on('[data-act="reset"]', function () {
      ask("Se borrarán tu rating, tus récords, tus errores guardados, tus partidas y el repertorio.", "Borrar todo", function () {
        window.Store.reset();
        applyAppearance();
        go("#/");
      });
    });
  }

  function wireToggles() {
    on("[data-toggle]", function (e) {
      var key = e.currentTarget.getAttribute("data-toggle");
      window.Store.setSetting(key, !window.Store.settings[key]);
      e.currentTarget.classList.toggle("on", window.Store.settings[key]);
      e.currentTarget.setAttribute("aria-checked", String(window.Store.settings[key]));
    });
  }

  function toggle(key, title, desc, value) {
    return '<button class="switch' + (value ? " on" : "") + '" role="switch" ' +
      'aria-checked="' + !!value + '" data-toggle="' + key + '">' +
      '<span class="switch-text"><b>' + esc(title) + "</b><small>" + esc(desc) + "</small></span>" +
      '<span class="switch-knob" aria-hidden="true"></span></button>';
  }

  // --- enrutado ----------------------------------------------------------

  function modeForRoute(route) {
    var parts = route.replace(/^#\/?/, "").split("/");
    switch (parts[0]) {
      case "hoy": return window.Modes.daily();
      case "errores": return window.Mistakes.mode(parts[1]);
      case "clasificado": return window.Modes.rated();
      case "supervivencia": return window.Modes.survival();
      case "contrarreloj":
        return parts[1] ? window.Modes.rush(parseInt(parts[1], 10)) : null;
      case "tema":
        return parts[2] ? window.Modes.theme(parts[1], parts[2]) : null;
      case "aperturas":
        if (parts[1] === "repaso") return window.Openings.review();
        if (parts[1] === "aprender") return window.Openings.learn();
        if (parts[1] === "linea" && parts[2]) return window.Openings.learn(parts[2]);
        return null;
      case "revision":
        // parts[2] es el filtro con el que se entró desde la lista
        return parts[1] ? window.Modes.review(parseInt(parts[1], 10), parts[2]) : null;
      default: return null;
    }
  }

  function route() {
    var hash = window.location.hash || "#/";
    currentRoute = hash;
    window.Play.stop();
    window.Analysis.close();
    window.Games.stop();

    var mode = modeForRoute(hash);
    if (mode) { window.Play.start(root, mode); return; }

    var parts = hash.replace(/^#\/?/, "").split("/");
    switch (parts[0]) {
      case "aperturas":
        if (parts[1] === "catalogo") openingsCatalog();
        else if (parts[1]) openingDetail(parts[1]);
        else home();
        break;
      case "temas": themes(); break;
      case "tema": themeDetail(parts[1]); break;
      case "contrarreloj": rushMenu(); break;
      case "revision": reviewList(); break;
      case "progreso": progress(); break;
      case "ajustes": settings(); break;
      case "partidas": window.Store.setSetting("section", "partidas"); home(); break;
      case "jugar": window.Games.setup(); break;
      case "partida": window.Games.play(root); break;
      case "informe": window.Games.report(root, parts[1]); break;
      case "importar": window.Games.importer(); break;
      case "analisis": window.Games.board(root); break;
      default: home();
    }
  }

  function replay() {
    var mode = modeForRoute(currentRoute);
    if (mode) window.Play.start(root, mode);
    else go("#/");
  }

  function boot() {
    root = document.getElementById("app");
    try {
      window.Data.init();
    } catch (e) {
      root.innerHTML = '<div class="fatal"><h1>No se han podido cargar los puzzles</h1>' +
        "<p>" + esc(e.message) + "</p></div>";
      return;
    }

    blockPinchZoom();
    pinDocument();
    applyAppearance();
    // en modo automático hay que reaccionar si el sistema cambia de tema
    // mientras la app está abierta
    if (window.matchMedia) {
      var query = window.matchMedia("(prefers-color-scheme: light)");
      var onChange = function () {
        if ((window.Store.settings.theme || "auto") === "auto") applyAppearance();
      };
      if (query.addEventListener) query.addEventListener("change", onChange);
      else if (query.addListener) query.addListener(onChange);   // Safari antiguo
    }

    document.addEventListener("pointerdown", function once() {
      window.Sound.unlock();
      document.removeEventListener("pointerdown", once);
    });

    window.addEventListener("hashchange", route);
    route();

    // La app instalada se queda en memoria días: al volver, lo de «hoy» en las
    // pantallas principales tiene que ser lo de hoy.
    var shownDay = window.Store.todayKey();
    var newDay = function () {
      if (document.hidden || shownDay === window.Store.todayKey()) return;
      shownDay = window.Store.todayKey();
      if (root.classList.contains("screen-home")) route();
    };
    document.addEventListener("visibilitychange", newDay);
    window.setInterval(newDay, 60000);
    document.body.classList.remove("loading");
  }

  return {
    boot: boot, replay: replay, route: route,
    // piezas de interfaz que usan las pantallas de js/games.js
    ui: { esc: esc, screen: screen, on: on, wireNav: wireNav, backHeader: backHeader, modeCard: modeCard,
          homeHead: homeHead, tabs: tabs, wireHome: wireHome, toggle: toggle, wireToggles: wireToggles,
          mark: mark, ask: ask, choose: choose }
  };
})();

document.addEventListener("DOMContentLoaded", window.App.boot);
