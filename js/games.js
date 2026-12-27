/**
 * Partidas: jugar contra la máquina, traer las tuyas de chess.com o Lichess y
 * el informe que las repasa. Los errores del informe se pueden guardar en el
 * mazo de js/mistakes.js, que es para lo que sirve todo esto.
 */
window.Games = (function () {
  var HISTORY = 40;
  var active = null;     // pantalla de partida en curso
  var pendingStart = null;   // { fen, name, color }: desde dónde empieza la próxima
  var reporting = null;  // tarea de informe en marcha

  function st() { return window.Store.state; }
  function ui() { return window.App.ui; }
  function esc(s) { return ui().esc(s); }

  function gameById(id) {
    return st().games.filter(function (g) { return String(g.id) === String(id); })[0] || null;
  }

  function keep(record) {
    // la misma partida importada dos veces no se duplica
    var same = st().games.filter(function (g) {
      return g.moves === record.moves && g.w === record.w && g.b === record.b && g.src !== "máquina";
    })[0];
    if (same) {   // vuelta a traer, quizá para corregir de qué lado se jugaba
      same.me = record.me;
      window.Store.save();
      return same;
    }
    while (gameById(record.id)) record.id++;
    st().games.unshift(record);
    st().games = st().games.slice(0, HISTORY);
    window.Store.save();
    return record;
  }

  // --- pantalla de la sección ---------------------------------------------

  function home() {
    var U = ui(), g = st().game;
    U.screen("screen-home", U.homeHead("partidas") +
      '<div class="mode-grid">' +
        (g ? U.modeCard("#/partida", "Seguir la partida",
            window.Engine.levels[g.level].name + " · jugada " + (Math.floor(g.moves.length / 2) + 1), "resume", "") : "") +
        U.modeCard("#/jugar", "Jugar contra la máquina", "Ocho niveles. Te avisa si te dejas algo.", "play", "") +
        U.modeCard("#/importar", "Analizar mis partidas", "Tráelas de Chess.com o Lichess, o pega un PGN.", "import", "") +
        U.modeCard("#/analisis", "Tablero de análisis", "Mueve libremente con el motor al lado.", "analysis", "") +
      "</div>" +
      (st().games.length
        ? '<h2 class="section-title">Últimas partidas</h2><div class="run-list">' +
          st().games.map(gameRow).join("") + "</div>"
        : '<p class="lead empty-note">Aquí aparecerán tus partidas. De cada una sale un informe con tus errores, listos para practicarlos como puzzles.</p>') +
      U.tabs("partidas"));
    U.wireNav();
    U.wireHome();
  }

  function gameRow(g) {
    var won = g.res === "1/2-1/2" ? "draw" : !g.me ? "" : (g.res === "1-0") === (g.me === "w") ? "ok" : "ko";
    if (g.res === "*") won = "";
    var mark = { ok: "✓", ko: "✗", draw: "½" }[won] || "·";
    var rival = g.me === "w" ? g.b : g.me === "b" ? g.w : g.w + " – " + g.b;
    var date = new Date(g.t).toLocaleDateString("es-ES", { day: "numeric", month: "short" });
    var acc = g.ev && g.me ? Math.round(judgeGame(g).acc[g.me === "w" ? 0 : 1]) : null;
    return '<button class="run-item ' + won + '" data-nav="#/informe/' + g.id + '">' +
      '<span class="run-mark" aria-hidden="true">' + mark + "</span>" +
      '<span class="run-text"><b>' + esc(rival) + "</b><small>" +
        (g.me ? (g.me === "w" ? "Blancas" : "Negras") + " · " : "") + date +
        (g.src !== "máquina" ? " · " + esc(g.src) : "") + "</small></span>" +
      (acc !== null ? '<span class="mode-badge">' + acc + " %</span>" : "") +
      '<span class="run-go" aria-hidden="true">›</span></button>';
  }

  // --- preparar una partida -------------------------------------------------

  function setupFrom(start) {
    pendingStart = start;
    if (window.location.hash === "#/jugar") setup(); else window.location.hash = "#/jugar";
  }

  /** Posición final de una línea de apertura, para seguir jugando desde ahí. */
  function fromLine(item) {
    var game = new window.Chess();
    var moves = item.line.moves.map(function (san) {
      var m = game.move(san);
      return m.from + m.to + (m.promotion || "");
    });
    return { fen: null, moves: moves, color: item.opening.color,
             name: item.opening.name + " · " + item.line.name, line: item.line.id };
  }

  function setup() {
    var U = ui(), s = window.Store.settings;
    var from = pendingStart;
    var color = from && from.color ? from.color : from && from.fen ? from.fen.split(" ")[1] : "r";
    var ops = window.Openings.selected();
    if (!ops.length) ops = window.Openings.all();

    U.screen("screen-list", U.backHeader("Nueva partida", "#/partidas") +
      '<h2 class="section-title first">Rival</h2><div class="pick-grid">' +
        window.Engine.levels.map(function (L, i) {
          return '<button class="pick' + (i === s.level ? " on" : "") + '" data-level="' + i +
            '" aria-pressed="' + (i === s.level) + '"><b>' + L.name + "</b><small>" + L.desc + "</small></button>";
        }).join("") + "</div>" +
      '<h2 class="section-title">Juegas con</h2><div class="segmented">' +
        [["w", "Blancas"], ["r", "Al azar"], ["b", "Negras"]].map(function (c) {
          return '<button data-color="' + c[0] + '"' + (c[0] === color ? ' class="on"' : "") + ">" + c[1] + "</button>";
        }).join("") + "</div>" +
      '<h2 class="section-title">Empezar desde</h2>' +
      '<div class="select-wrap"><select id="start-from" aria-label="Posición inicial">' +
        '<option value="">La posición inicial</option>' +
        (from && from.fen ? '<option value="fen" selected>' + esc(from.name) + "</option>" : "") +
        ops.map(function (op) {
          return '<optgroup label="' + esc(op.name) + '">' + op.lines.map(function (l) {
            return '<option value="' + l.id + '"' + (from && from.line === l.id ? " selected" : "") + ">" +
              esc(l.name) + "</option>";
          }).join("") + "</optgroup>";
        }).join("") + "</select></div>" +
      '<h2 class="section-title">Ayuda</h2>' +
      '<div class="switch-list">' + U.toggle("coach", "Entrenador",
        "Si cometes un error grave, te lo explica y puedes rectificar", s.coach) + "</div>" +
      '<button class="btn primary wide big-go" data-go-play>Empezar</button>');
    U.wireNav();
    U.wireToggles();

    U.on("[data-level]", function (e) {
      window.Store.setSetting("level", +e.currentTarget.getAttribute("data-level"));
      U.mark("[data-level]", e.currentTarget);
    });
    U.on("[data-color]", function (e) {
      color = e.currentTarget.getAttribute("data-color");
      U.mark("[data-color]", e.currentTarget);
    });
    document.getElementById("start-from").addEventListener("change", function (e) {
      if (e.target.value === "fen") return;
      pendingStart = e.target.value ? fromLine(window.Openings.findLine(e.target.value)) : null;
      setup();
    });
    U.on("[data-go-play]", function () {
      var begin = function () {
        var f = pendingStart || {};
        st().game = {
          level: s.level, coach: s.coach, t: Date.now(),
          color: color === "r" ? (Math.random() < .5 ? "w" : "b") : color,
          fen: f.fen || null, moves: (f.moves || []).slice(), base: (f.moves || []).length,
          name: f.name || "", hints: 0
        };
        pendingStart = null;
        window.Store.save();
        window.location.hash = "#/partida";
      };
      if (st().game) U.ask("Tienes una partida a medias. Si empiezas otra, se pierde.", "Empezar otra", begin);
      else begin();
    });
  }

  // --- la partida -----------------------------------------------------------

  var TEMPLATE =
    '<header class="play-head">' +
      '<button class="icon-btn" data-g="exit" aria-label="Salir">←</button>' +
      '<div class="play-title"><h1></h1><span class="sub"></span></div>' +
      '<button class="icon-btn" data-g="flip" aria-label="Girar el tablero">⇅</button>' +
    "</header>" +
    '<div class="hud"><div class="taken-row"></div></div>' +
    '<div class="board-wrap"><div class="board-host"></div></div>' +
    '<div class="movebar">' +
      '<button class="nav-btn" data-g="back" aria-label="Jugada anterior">‹</button>' +
      '<div class="moves"></div>' +
      '<button class="nav-btn" data-g="fwd" aria-label="Jugada siguiente">›</button>' +
    "</div>" +
    '<footer class="play-foot"><p class="status"></p><div class="puzzle-info coach"></div>' +
      '<div class="actions"></div></footer>' +
    '<div class="gameover" hidden></div>';

  function play(root) {
    var g = st().game;
    if (!g) { window.location.hash = "#/jugar"; return; }
    root.className = "screen screen-play screen-game";
    root.innerHTML = TEMPLATE;
    var $ = function (sel) { return root.querySelector(sel); };
    var self = active = { tasks: [] };
    var me = g.color;
    var phase = "busy";      // busy | mine | thinking | warned | over
    var before = null;       // análisis de la posición en la que me toca (para el entrenador)
    var L = window.Engine.levels[g.level];

    $("h1").textContent = L.name;
    $(".sub").textContent = g.name || "Partida desde el principio";

    var table = window.Table.create($(".board-host"), {
      canMove: function () { return phase === "mine" && table.atEnd; },
      onMove: function (n) { afterMine(n); },
      onView: function () { renderMoves(); }
    });
    self.table = table;

    function run(task) { self.tasks.push(task); return task.promise; }
    function alive() { return active === self; }
    function turn() { return table.nodes[table.nodes.length - 1].fen.split(" ")[1]; }
    function status(text, kind) { $(".status").textContent = text; $(".status").className = "status " + (kind || ""); }
    function note(html) { $(".coach").innerHTML = html || ""; }
    function save() { g.moves = table.moves; window.Store.save(); }

    function renderMoves() {
      $(".moves").innerHTML = window.Table.movesHtml(table.nodes, table.at);
      window.Table.centerMove($(".moves"));
      $('[data-g="back"]').classList.toggle("off", table.at === 0);
      $('[data-g="fwd"]').classList.toggle("off", table.atEnd);
      $(".movebar").classList.toggle("browsing", !table.atEnd);
      $(".taken-row").innerHTML = takenHtml(table.nodes[table.at].fen, me);
    }

    function actions() {
      $(".actions").innerHTML = phase === "warned"
        ? '<button class="btn primary" data-g="takeback">Rectificar</button>' +
          '<button class="btn ghost" data-g="insist">Seguir así</button>'
        : '<button class="btn ghost" data-g="undo">Deshacer</button>' +
          '<button class="btn ghost" data-g="hint">Pista</button>' +
          '<button class="btn ghost" data-g="resign">Rendirse</button>';
    }

    /** Me toca: mientras pienso, el motor va mirando la posición para el entrenador. */
    function myTurn() {
      phase = "mine";
      table.sync();
      status("Te toca", "turn " + me);
      actions();
      before = null;
      if (!g.coach) return;
      var fen = table.nodes[table.nodes.length - 1].fen;
      run(window.Engine.analyse(fen, { depth: 14, movetime: 900 })).then(function (res) {
        if (res && res.lines.length) before = { fen: fen, line: res.lines[0] };
      });
    }

    function theirTurn() {
      phase = "thinking";
      table.sync();
      actions();
      status(L.name + " está pensando…", "turn " + (me === "w" ? "b" : "w"));
      var fen = table.nodes[table.nodes.length - 1].fen;
      var shown = Date.now();
      run(window.Engine.reply(fen, g.level)).then(function (uci) {
        if (!alive() || phase !== "thinking") return;
        if (!uci) {
          status("El motor no se ha podido cargar en este navegador.", "bad");
          return;
        }
        // contestar al instante marea: se deja un respiro para ver la jugada propia
        window.setTimeout(function () {
          if (!alive() || phase !== "thinking") return;
          table.goTo(table.nodes.length - 1);
          table.play(uci);
          save();
          if (!checkEnd()) myTurn();
        }, Math.max(0, 550 - (Date.now() - shown)));
      });
    }

    function afterMine(n) {
      note("");
      table.board.setArrows(null);
      cancelTasks();
      save();
      if (checkEnd()) return;
      var prev = table.nodes[table.nodes.length - 2].fen;
      if (!g.coach) { theirTurn(); return; }
      phase = "busy";
      table.sync();
      if (before && before.fen === prev) { check(n, prev, before.line); return; }
      // se ha movido antes de que el motor acabara de mirar: es justo cuando
      // más se falla, así que se mira ahora
      run(window.Engine.analyse(prev, { depth: 12, movetime: 500 })).then(function (res) {
        if (!alive() || phase !== "busy") return;
        if (res && res.lines.length) check(n, prev, res.lines[0]); else theirTurn();
      });
    }

    /** Si la jugada tira mucho de lo que había, se avisa antes de que conteste el rival. */
    function check(n, prev, line) {
      if (line.pv[0] === n.uci) { theirTurn(); return; }
      var had = window.Engine.winPct(window.Engine.score(line));
      run(window.Engine.analyse(n.fen, { depth: 12, movetime: 500 })).then(function (res) {
        if (!alive() || phase !== "busy") return;
        var now = res && res.lines.length ? 100 - window.Engine.winPct(window.Engine.score(res.lines[0])) : had;
        if (had - now < 15) { theirTurn(); return; }
        var why = window.Explain.why(prev, n.uci, res.lines[0]);
        phase = "warned";
        if (table.atEnd) table.board.setNote("blunder");
        status("¿Seguro que " + window.Notation.san(n.san) + "?", "meh");
        note(why ? '<p class="line-plan">' + esc(why.text) + "</p>" : "");
        if (why) arrow(why.moves[0], "attack");
        actions();
      });
    }

    function arrow(uci, kind) {
      table.board.setArrows([{ from: uci.slice(0, 2), to: uci.slice(2, 4), kind: kind, plain: true }]);
    }

    function cancelTasks() {
      self.tasks.forEach(function (t) { t.cancel(); });
      self.tasks = [];
    }

    /** Vuelve a la última posición en la que me tocaba. */
    function undo() {
      if (phase === "over") return;
      cancelTasks();
      var plies = turn() === me ? 2 : 1;
      if (table.nodes.length - 1 - plies < g.base) return;
      table.undo(plies);
      table.board.setArrows(null);
      note("");
      save();
      myTurn();
    }

    function hint() {
      if (phase !== "mine") return;
      table.goTo(table.nodes.length - 1);
      status("Buscando…", "");
      var fen = table.nodes[table.nodes.length - 1].fen;
      run(window.Engine.analyse(fen, { depth: 15, movetime: 900 })).then(function (res) {
        if (!alive() || phase !== "mine" || !res || !res.lines.length) return;
        g.hints++;
        arrow(res.lines[0].pv[0], "own");
        var san = window.Explain.uciMove(new window.Chess(fen), res.lines[0].pv[0]).san;
        status("Una buena jugada: " + window.Notation.san(san), "good");
      });
    }

    function checkEnd() {
      var end = window.Table.ending(table.nodes);
      if (!end) return false;
      finish(end);
      return true;
    }

    function finish(end) {
      phase = "over";
      cancelTasks();
      table.sync();
      var draw = end.result === "1/2-1/2";
      var won = !draw && (end.result === "1-0") === (me === "w");
      if (won) window.Sound.win(); else if (!draw) window.Sound.lose();
      var names = [me === "w" ? "Tú" : L.name, me === "w" ? L.name : "Tú"];
      st().game = null;
      var record = keep({
        id: g.t, t: Date.now(), w: names[0], b: names[1], me: me, res: end.result, end: end.text,
        src: "máquina", fen: g.fen, moves: table.moves.join(" "), base: g.base
      });
      window.Store.save();
      status(end.text, won ? "good" : draw ? "" : "bad");
      var box = $(".gameover");
      // un respiro para ver el mate en el tablero antes de taparlo
      window.setTimeout(function () {
        if (!alive()) return;
        box.hidden = false;
        box.innerHTML = '<div class="gameover-card"><h2>' + (won ? "¡Has ganado!" : draw ? "Tablas" : "Has perdido") +
          '</h2><p class="lead">' + esc(end.text) + ".</p>" +
          '<div class="gameover-actions">' +
          '<button class="btn primary wide" data-g="report">Ver el informe</button>' +
          '<button class="btn ghost wide" data-g="rematch">Otra partida</button>' +
          '<button class="btn ghost wide" data-g="exit">Volver</button></div></div>';
        self.record = record;
      }, end.text === "Jaque mate" ? 1500 : 500);
    }

    self.click = function (ev) {
      var mv = ev.target.closest("[data-ply]");
      if (mv) { table.goTo(+mv.getAttribute("data-ply")); return; }
      var btn = ev.target.closest("[data-g]");
      switch (btn && btn.getAttribute("data-g")) {
        case "exit": window.location.hash = "#/partidas"; break;
        case "flip": table.board.flip(); break;
        case "back": table.goTo(table.at - 1); break;
        case "fwd": table.goTo(table.at + 1); break;
        case "undo": case "takeback": undo(); break;
        case "insist": note(""); table.board.setArrows(null); theirTurn(); break;
        case "hint": hint(); break;
        case "report": window.location.hash = "#/informe/" + self.record.id; break;
        case "rematch": window.location.hash = "#/jugar"; break;
        case "resign":
          if (phase === "over") return;
          ui().ask("¿Rendirte y dar la partida por perdida?", "Rendirse", function () {
            if (alive() && phase !== "over") finish({ result: me === "w" ? "0-1" : "1-0", text: "Te has rendido" });
          });
          break;
      }
    };
    self.key = function (ev) {
      if (ev.key === "ArrowLeft") { table.goTo(table.at - 1); ev.preventDefault(); }
      if (ev.key === "ArrowRight") { table.goTo(table.at + 1); ev.preventDefault(); }
    };
    self.root = root;
    self.cancel = cancelTasks;
    root.addEventListener("click", self.click);
    document.addEventListener("keydown", self.key);

    table.board.setOrientation(me);
    table.load(g.fen, g.moves);
    if (checkEnd()) return;
    if (turn() === me) myTurn(); else theirTurn();
  }

  /** Piezas de más de cada bando, para no tener que contar. */
  function takenHtml(fen, me) {
    var V = { p: 1, n: 3, b: 3, r: 5, q: 9 };
    var set = window.PIECE_SETS[window.Store.settings.pieces] || window.PIECE_SETS.cburnett;
    var diff = {}, sum = 0;
    fen.split(" ")[0].replace(/[a-z]/gi, function (c) {
      var k = c.toLowerCase();
      if (k === "k") return;
      var sign = (c === k ? "b" : "w") === me ? 1 : -1;
      diff[k] = (diff[k] || 0) + sign;
      sum += sign * V[k];
    });
    var side = function (sign) {
      var other = (sign > 0) === (me === "w") ? "b" : "w";   // se enseñan las que le faltan al otro
      var icons = "qrbnp".split("").map(function (k) {
        var n = Math.max(0, sign * (diff[k] || 0)), out = "";
        while (n--) {
          out += '<img alt="" src="data:image/svg+xml,' + encodeURIComponent(set.pieces[other + k.toUpperCase()]) + '">';
        }
        return out;
      }).join("");
      return (icons ? "<u>" + icons + "</u>" : "") + (sign * sum > 0 ? "<b>+" + sign * sum + "</b>" : "");
    };
    return '<span><small>Tú</small>' + side(1) + "</span><span>" + side(-1) + "<small>Rival</small></span>";
  }

  function stop() {
    if (reporting) { reporting.cancelled = true; if (reporting.task) reporting.task.cancel(); reporting = null; }
    if (!active) return;
    var a = active;
    active = null;
    a.cancel();
    a.root.removeEventListener("click", a.click);
    document.removeEventListener("keydown", a.key);
  }

  // --- informe --------------------------------------------------------------

  /** Precisión de una jugada (0-100) según lo que baja la probabilidad de ganar. */
  function moveAccuracy(drop) {
    return Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * Math.max(0, drop)) - 3.1669));
  }

  function verdict(drop) { return drop >= 15 ? "blunder" : drop >= 10 ? "mistake" : drop >= 5 ? "slip" : null; }

  /**
   * A partir de las notas de cada posición (siempre vistas por blancas), qué
   * jugadas fueron malas y la precisión de cada bando. `base` son las jugadas
   * dadas (una apertura cargada), que no se juzgan. `isBest[i]`: era la que
   * quería el motor; si la nota baja es solo que ha mirado más hondo después.
   */
  var OPENING = 10;   // medias jugadas: tan pronto, una imprecisión es más gusto que error

  /** Con la partida ganada la probabilidad apenas se mueve, y dejarse la dama o
   *  un mate en uno salía como buena jugada. Aquí se mira aparte. */
  function wasted(had, now) {
    var mateIn = had > 9500 ? 10000 - had : 0;
    if (mateIn) return now > 9500 || mateIn > 4 ? null : mateIn <= 2 ? "mistake" : "slip";
    if (had < 0 || had > 3000) return null;
    return had - now >= 700 ? "mistake" : had - now >= 350 ? "slip" : null;
  }

  function judge(ev, sides, base, isBest) {
    var marks = {}, acc = { w: [], b: [] };
    for (var i = (base || 0) + 1; i < ev.length; i++) {
      var sign = sides[i] === "w" ? 1 : -1;
      var drop = window.Engine.winPct(sign * ev[i - 1]) - window.Engine.winPct(sign * ev[i]);
      if (isBest && isBest[i]) { acc[sides[i]].push(100); continue; }
      acc[sides[i]].push(moveAccuracy(drop));
      var v = verdict(drop);
      var spoiled = v ? null : wasted(sign * ev[i - 1], sign * ev[i]);
      if (spoiled) { v = spoiled; acc[sides[i]][acc[sides[i]].length - 1] = v === "mistake" ? 40 : 70; }
      if (v && !(v === "slip" && i <= OPENING)) marks[i] = v;
    }
    var mean = function (a) { return a.length ? a.reduce(function (x, y) { return x + y; }, 0) / a.length : 100; };
    return { marks: marks, acc: [mean(acc.w), mean(acc.b)] };
  }

  function report(root, id) {
    var g = gameById(id);
    if (!g) { window.location.hash = "#/partidas"; return; }
    if (g.ev) { showReport(root, g); return; }

    var moves = g.moves.split(" ").filter(Boolean);
    var nodes = window.Table.build(g.fen, moves);
    var me = reporting = { cancelled: false, task: null };
    ui().screen("screen-list", ui().backHeader("Informe", "#/partidas") +
      '<div class="working"><div class="working-num">0 %</div><div class="bar-track"><span class="bar-fill"></span></div>' +
      '<p class="lead">Repasando la partida jugada a jugada…</p></div>');
    ui().wireNav();

    // Dos vueltas: una rápida por todas las posiciones y otra solo por las que
    // parecen un error, con más tiempo, y las que podrían llevar !! o !, con la
    // segunda mejor jugada. Con la rápida sola, el vaivén normal de la nota
    // tachaba de imprecisas jugadas de libro.
    // lo ya mirado se guarda: si se sale a medias, se sigue desde ahí
    var half = g.half || { ev: [], best: [] };
    var ev = half.ev, best = half.best, i = Math.min(ev.length, best.length), doubts = null, total, good = {};
    (function step() {
      if (me.cancelled) return;
      if (doubts === null && i >= nodes.length) {
        var seen = {};
        Object.keys(judge(ev, sidesOf(nodes), g.base).marks).forEach(function (m) { seen[m - 1] = 1; seen[m] = 1; });
        doubts = Object.keys(seen).map(function (at) { return { at: +at }; })
          .concat(promising(nodes, ev, best, g.base).map(function (n) { return { at: n - 1, praise: n }; }));
        total = doubts.length;
      }
      if (doubts && !doubts.length) {
        g.ev = ev;
        g.best = best.join(" ");
        g.good = good;
        delete g.half;
        reporting = null;
        window.Store.save();
        showReport(root, g);
        return;
      }
      var job = doubts && doubts.shift(), at = job ? job.at : i++;
      if (!doubts && at && at % 6 === 0) { g.half = half; window.Store.save(); }
      var pct = job ? 60 + 40 * (total - doubts.length - 1) / total : 60 * at / nodes.length;
      root.querySelector(".working-num").textContent = Math.round(pct) + " %";
      root.querySelector(".bar-fill").style.width = pct + "%";
      var game = new window.Chess(nodes[at].fen);
      var side = game.turn() === "w" ? 1 : -1;
      if (game.game_over()) {
        ev[at] = game.in_checkmate() ? -side * 10000 : 0; best[at] = "-"; step(); return;
      }
      if (job && job.praise) {
        me.task = window.Engine.analyse(nodes[at].fen, { depth: 13, movetime: 1500, multipv: 2, fresh: true });
        me.task.promise.then(function (res) {
          if (me.cancelled) return;
          var p = praise(nodes, job.praise, res);
          if (p) good[job.praise] = p;
          step();
        });
        return;
      }
      me.task = window.Engine.analyse(nodes[at].fen, doubts ? { depth: 17, movetime: 4000, fresh: true }
        : { depth: 13, movetime: 1500, fresh: true });
      me.task.promise.then(function (res) {
        if (me.cancelled) return;
        if (!res || !res.lines.length) {
          root.querySelector(".working").innerHTML = '<p class="lead">El motor no se ha podido cargar en este navegador, y sin él no hay informe.</p>';
          return;
        }
        ev[at] = side * window.Engine.score(res.lines[0]);
        best[at] = res.lines[0].pv.slice(0, 8).join(",");
        step();
      });
    })();
  }

  /** Juicio de una partida ya analizada. Sale de lo guardado, sin volver a montar las posiciones. */
  function judgeGame(g) {
    var moves = g.moves.split(" "), best = g.best.split(" ");
    var white = !g.fen || g.fen.split(" ")[1] === "w";
    var at = function (fn) { return g.ev.map(function (_, i) { return i ? fn(i) : null; }); };
    return judge(g.ev, at(function (i) { return (i % 2 === 1) === white ? "w" : "b"; }), g.base,
      at(function (i) { return best[i - 1].split(",")[0] === moves[i - 1]; }));
  }

  /**
   * ¿Merece !! o ! la jugada i? `res`: las dos mejores del motor en la posición
   * anterior. !!: la mejor, y entregando material sin tenerlo ya ganado. !: la
   * única buena, si no se veía sola. En una posición perdida, ninguna.
   */
  function praise(nodes, i, res) {
    var top = res && res.lines[0], second = res && res.lines[1];
    if (!second || top.pv[0] !== nodes[i].uci) return null;
    var win = window.Engine.winPct(window.Engine.score(top));
    var other = window.Engine.winPct(window.Engine.score(second));
    if (win < 40) return null;
    if (other < 90 && window.Explain.sacrifice(nodes[i - 1].fen, nodes[i].uci)) return "brill";
    return win - other >= 15 && !window.Explain.obvious(nodes[i - 1].fen, nodes[i].uci, nodes[i - 1].to) ? "great" : null;
  }

  /** Jugadas que podrían llevar !! o !: las que coinciden con el motor sin estar perdido. */
  function promising(nodes, ev, best, base) {
    var sides = sidesOf(nodes);
    return nodes.map(function (n, i) { return i; }).filter(function (i) {
      return i > (base || 0) && best[i - 1].split(",")[0] === nodes[i].uci &&
        window.Engine.winPct((sides[i] === "w" ? 1 : -1) * ev[i - 1]) >= 40 &&
        (window.Explain.sacrifice(nodes[i - 1].fen, nodes[i].uci) ||
          !window.Explain.obvious(nodes[i - 1].fen, nodes[i].uci, nodes[i - 1].to));
    });
  }

  /** sides[i]: quién hizo la jugada i. */
  function sidesOf(nodes) {
    return nodes.map(function (n, i) { return i ? nodes[i - 1].fen.split(" ")[1] : null; });
  }

  function showReport(root, g) {
    var moves = g.moves.split(" ").filter(Boolean);
    var nodes = window.Table.build(g.fen, moves);
    var sides = sidesOf(nodes);
    var best = g.best.split(" ");
    var j = judgeGame(g);
    var WORD = { blunder: "Error grave", mistake: "Error", slip: "Imprecisión" };
    var notes = Object.assign({}, g.good, j.marks);   // si al mirarla mejor resultó un error, manda el error
    var toSave = errorsOf(g, nodes, sides, j.marks);

    window.Analysis.start(root, {
      title: g.w + " – " + g.b, sub: [g.res === "*" ? "" : g.res.replace("1/2-1/2", "½–½"), g.end].filter(Boolean).join(" · ") || "Informe",
      fen: g.fen, moves: moves, at: 0, orientation: g.me || "w",
      game: {
        ev: g.ev, marks: j.marks, notes: notes, me: g.me,
        comment: function (i) {
          if (i <= (g.base || 0)) return summary(j, sides, g);
          var pv = best[i - 1].split(",");
          var prev = nodes[i - 1].fen;
          var bestSan = window.Notation.san(window.Explain.uciMove(new window.Chess(prev), pv[0]).san);
          if (!j.marks[i]) {
            if (notes[i] === "brill") return '<b class="brill">Brillante.</b> Entrega material y es la mejor.';
            if (notes[i] === "great") return '<b class="great">Gran jugada.</b> Era la única buena.';
            if (pv[0] === nodes[i].uci) return "<b>La mejor.</b>";
            var s = sides[i] === "w" ? 1 : -1;
            var drop = window.Engine.winPct(s * g.ev[i - 1]) - window.Engine.winPct(s * g.ev[i]);
            return (drop < 2 ? "Buena jugada. El motor prefería " : "Se puede jugar, aunque era mejor ") + bestSan + ".";
          }
          var side = sides[i] === "w" ? 1 : -1;
          var had = side * g.ev[i - 1];
          if (had > 9500 && -side * g.ev[i] > -9500) {
            return '<b class="' + j.marks[i] + '">' + WORD[j.marks[i]] + ".</b> Había mate" +
              (had === 9999 ? ": " : " en " + (10000 - had) + ", empezando por ") + bestSan + ".";
          }
          var cp = -side * g.ev[i];
          var why = best[i] === "-" ? null : window.Explain.why(prev, nodes[i].uci, {
            pv: best[i].split(","), cp: cp, mate: cp > 9500 ? 10000 - cp : null
          }, !g.me ? sides[i] : sides[i] === g.me ? null : "rival");
          return '<b class="' + j.marks[i] + '">' + WORD[j.marks[i]] + ".</b> " +
            (why ? esc(why.text) + " " : "") + "Era mejor " + bestSan + ".";
        }
      },
      practice: toSave.length, onPractice: function () {
        // se guardan ya, y se entra a practicarlos; afinar las soluciones se
        // hace al salir cada uno (Mistakes.refine)
        toSave.forEach(function (e) { if (!window.Mistakes.has(e)) window.Mistakes.addOwn(e); });
        window.location.hash = "#/errores/" + g.id;
      },
      onMenu: function (playHere) { menu(root, g, playHere); },
      onExit: function () { window.location.hash = "#/partidas"; }
    });
  }

  function menu(root, g, playHere) {
    var side = function (me) {
      return function () { g.me = me; window.Store.save(); showReport(root, g); };
    };
    var opts = [["Jugar desde esta posición", playHere]];
    if (g.src !== "máquina") {
      if (g.me !== "w") opts.push(["Yo llevaba las blancas", side("w")]);
      if (g.me !== "b") opts.push(["Yo llevaba las negras", side("b")]);
    }
    // los informes de antes de la 2.0.3 no buscaban !! ni !
    if (!g.good) opts.push(["Repetir el informe", function () {
      delete g.ev;
      window.Analysis.close();
      report(root, g.id);
    }]);
    opts.push(["Borrar esta partida", function () {
      ui().ask("Se borrará la partida y su informe. Los errores que ya practicas se quedan.", "Borrar", function () {
        st().games.splice(st().games.indexOf(g), 1);
        window.Store.save();
        window.location.hash = "#/partidas";
      });
    }, true]);
    ui().choose(opts);
  }

  function summary(j, sides, g) {
    var count = function (side) {
      var n = { blunder: 0, mistake: 0, slip: 0 };
      Object.keys(j.marks).forEach(function (i) { if (sides[i] === side) n[j.marks[i]]++; });
      return n;
    };
    var row = function (side, name) {
      var n = count(side);
      return "<tr><th>" + esc(name) + "</th><td><b>" + Math.round(j.acc[side === "w" ? 0 : 1]) + " %</b></td>" +
        '<td class="blunder">' + n.blunder + '</td><td class="mistake">' + n.mistake +
        '</td><td class="slip">' + n.slip + "</td></tr>";
    };
    return '<table class="acc"><tr><th></th><td>Precisión</td><td>Graves</td><td>Errores</td><td>Imprec.</td></tr>' +
      row("w", g.w) + row("b", g.b) + "</table>";
  }

  /** Errores propios de la partida, en el formato de Mistakes.addOwn(). */
  function errorsOf(g, nodes, sides, marks) {
    if (!g.me) return [];
    var best = g.best.split(" ");
    return Object.keys(marks).map(Number).filter(function (i) {
      return sides[i] === g.me && marks[i] !== "slip";
    }).map(function (i) {
      var rival = g.me === "w" ? g.b : g.w;
      var move = best[i - 1].split(",")[0];
      var own = { accept: [move], game: g.id, from: "Tu partida contra " + rival };
      // como en los puzzles: se parte de la jugada anterior del rival, si la hay
      if (i >= 2) { own.fen = nodes[i - 2].fen; own.moves = [nodes[i - 1].uci, move]; }
      else { own.fen = nodes[i - 1].fen; own.moves = [move]; own.playerFirst = true; }
      return own;
    });
  }

  // --- importar ---------------------------------------------------------------

  /** PGN (también en castellano) -> registro de partida. Lanza si no se entiende. */
  function fromPgn(pgn, extra) {
    var game = new window.Chess();
    pgn = window.Notation.tidy(pgn);
    var english = window.Notation.toEnglish(pgn);
    if (!game.load_pgn(pgn, { sloppy: true }) && !game.load_pgn(english, { sloppy: true })) {
      // en el idioma que llegue más lejos: «Rb1» es torre en inglés y rey en castellano
      var a = firstBad(pgn), b = firstBad(english);
      throw new Error(b.n > a.n ? b.text : a.text);
    }
    if (game.header().FEN && window.Table.badFen(game.header().FEN)) throw new Error(window.Table.badFen(game.header().FEN));
    var h = game.header();
    var moves = game.history({ verbose: true }).map(function (m) { return m.from + m.to + (m.promotion || ""); });
    if (!moves.length) throw new Error("El PGN no trae jugadas.");
    var rec = {
      id: Date.now(), t: Date.now(), w: h.White || "Blancas", b: h.Black || "Negras",
      me: null, res: h.Result || "*", src: "PGN", fen: h.FEN || null, moves: moves.join(" ")
    };
    for (var k in extra) rec[k] = extra[k];
    return rec;
  }

  /** Dónde se atasca un PGN que no se entiende, para poder corregirlo. */
  function firstBad(pgn) {
    var game = new window.Chess(), n = 0, bad = "";
    pgn.replace(/\[[^\]]*\]/g, " ").replace(/\{[^}]*\}/g, " ").replace(/\([^()]*\)/g, " ")
      .replace(/\d+\.+/g, " ").replace(/\$\d+/g, " ").split(/\s+/).filter(Boolean).some(function (t) {
        if (/^(1-0|0-1|1\/2-1\/2|\*)$/.test(t)) return true;
        if (game.move(t, { sloppy: true })) { n++; return false; }
        bad = t;
        return true;
      });
    return { n: n, text: n && bad ? "No se puede jugar «" + window.Notation.san(bad) + "» en la jugada " + (Math.floor(n / 2) + 1) +
      (n % 2 ? " de las negras." : " de las blancas.") : "No se entiende el PGN." };
  }

  function same(a, b) { return String(a).toLowerCase() === String(b).toLowerCase(); }

  function fetchOk(url, opts) {
    return fetch(url, opts).then(function (r) {
      if (r.status === 404) throw new Error("No existe ese usuario.");
      if (!r.ok) throw new Error("El servidor ha contestado con un error (" + r.status + ").");
      return r;
    });
  }

  var FOUND = 20;    // partidas que se enseñan al buscar
  var MONTHS = 36;   // meses con partidas que se miran como mucho

  var SOURCES = {
    "chess.com": function (user) {
      var api = "https://api.chess.com/pub/player/" + encodeURIComponent(user.toLowerCase()) + "/games/archives";
      return fetchOk(api).then(function (r) { return r.json(); }).then(function (d) {
        // mes a mes hacia atrás hasta juntar las que se enseñan; de uno en uno,
        // que es como pide Chess.com que se use su API
        var months = (d.archives || []).slice(-MONTHS), games = [];
        return (function older() {
          if (games.length >= FOUND || !months.length) return games.slice(0, FOUND);
          return fetchOk(months.pop()).then(function (r) { return r.json(); }).then(function (m) {
            games = games.concat((m.games || []).slice().reverse().filter(function (g) {
              return g.rules === "chess" && g.pgn;
            }));
            return older();
          }, function (err) {
            if (games.length) return games.slice(0, FOUND);   // mejor las que ya hay que ninguna
            throw err;
          });
        })();
      }).then(function (games) {
        return games.map(function (g) {
          return { white: g.white.username + " (" + g.white.rating + ")", black: g.black.username + " (" + g.black.rating + ")",
                   me: same(g.white.username, user) ? "w" : "b", t: g.end_time * 1000, pgn: g.pgn };
        });
      });
    },
    "Lichess": function (user) {
      var api = "https://lichess.org/api/games/user/" + encodeURIComponent(user) + "?max=" + FOUND + "&pgnInJson=true&clocks=false&evals=false";
      return fetchOk(api, { headers: { Accept: "application/x-ndjson" } }).then(function (r) { return r.text(); })
        .then(function (text) {
          return text.split("\n").filter(Boolean).map(function (l) { return JSON.parse(l); })
            .filter(function (g) { return g.variant === "standard" && g.pgn; })
            .map(function (g) {
              var name = function (p) {
                return p.user ? p.user.name + " (" + p.rating + ")" : p.aiLevel ? "Stockfish " + p.aiLevel : "Anónimo";
              };
              var w = g.players.white, b = g.players.black;
              return { white: name(w), black: name(b), me: w.user && same(w.user.name, user) ? "w" : "b",
                       t: g.createdAt, pgn: g.pgn };
            });
        });
    }
  };

  function importer() {
    var U = ui(), s = window.Store.settings, src = s.users.last || "chess.com";
    U.screen("screen-list", U.backHeader("Analizar mis partidas", "#/partidas") +
      '<div class="segmented two">' + Object.keys(SOURCES).map(function (k) {
        return '<button data-src="' + k + '"' + (k === src ? ' class="on"' : "") + ">" + (k === "chess.com" ? "Chess.com" : k) + "</button>";
      }).join("") + "</div>" +
      '<form class="user-form"><input id="user" type="text" autocapitalize="off" autocorrect="off" autocomplete="off" ' +
        'spellcheck="false" aria-label="Tu usuario" placeholder="Tu usuario"><button class="btn primary">Buscar</button></form>' +
      '<p class="group-hint">Solo lee tus partidas públicas; no hace falta contraseña. Esto sí necesita conexión.</p>' +
      '<div class="found"></div>' +
      '<h2 class="section-title">O pega una partida</h2>' +
      '<textarea id="pgn" rows="5" spellcheck="false" aria-label="PGN o FEN" placeholder="PGN o FEN. Vale también con las jugadas en castellano: 1.e4 e5 2.Cf3 Cc6…"></textarea>' +
      '<div class="segmented" id="pgn-side">' + [["w", "Era blancas"], ["b", "Era negras"], ["", "No es mía"]].map(function (c, i) {
        return '<button data-side="' + c[0] + '"' + (i === 0 ? ' class="on"' : "") + ">" + c[1] + "</button>";
      }).join("") + "</div>" +
      '<p class="status bad" id="pgn-error"></p>' +
      '<button class="btn primary wide" data-paste>Analizar</button>');
    U.wireNav();

    var user = document.getElementById("user"), found = document.querySelector(".found");
    var side = "w", list = [];
    user.value = s.users[src] || "";

    U.on("[data-src]", function (e) {
      src = e.currentTarget.getAttribute("data-src");
      U.mark("[data-src]", e.currentTarget);
      user.value = s.users[src] || "";
      found.innerHTML = "";
    });
    U.on("[data-side]", function (e) {
      side = e.currentTarget.getAttribute("data-side");
      U.mark("[data-side]", e.currentTarget);
    });

    document.querySelector(".user-form").addEventListener("submit", function (e) {
      e.preventDefault();
      var name = user.value.trim(), asked = src;
      if (!name) { user.focus(); return; }
      user.blur();
      found.innerHTML = '<p class="hint-note">Buscando…</p>';
      SOURCES[asked](name).then(function (games) {
        if (src !== asked || !found.isConnected) return;
        s.users[asked] = name;
        s.users.last = asked;
        window.Store.save();
        list = games;
        found.innerHTML = games.length ? '<div class="run-list">' + games.map(function (g, i) {
          return '<button class="run-item" data-game="' + i + '"><span class="run-text"><b>' +
            esc(g.me === "w" ? g.black : g.white) + "</b><small>" + (g.me === "w" ? "Blancas" : "Negras") + " · " +
            new Date(g.t).toLocaleDateString("es-ES", { day: "numeric", month: "long" }) +
            '</small></span><span class="run-go" aria-hidden="true">›</span></button>';
        }).join("") + "</div>" : '<p class="hint-note">Ese usuario no tiene partidas recientes.</p>';
      }).catch(function (err) {
        if (src !== asked || !found.isConnected) return;
        // un fallo de red llega como TypeError, con un mensaje en inglés que no ayuda
        found.innerHTML = '<p class="status bad">' + esc(err instanceof TypeError
          ? "No se ha podido conectar con " + asked + ". ¿Hay conexión?" : err.message) + "</p>";
      });
    });
    found.addEventListener("click", function (e) {
      var b = e.target.closest("[data-game]");
      if (!b) return;
      var g = list[+b.getAttribute("data-game")];
      try {
        openRecord(fromPgn(g.pgn, { w: g.white, b: g.black, me: g.me, t: g.t, src: src }));
      } catch (err) { b.querySelector("small").textContent = err.message; }
    });

    U.on("[data-paste]", function () {
      var text = document.getElementById("pgn").value.trim();
      var error = document.getElementById("pgn-error");
      error.textContent = "";
      if (!text) { document.getElementById("pgn").focus(); return; }
      if (/^([rnbqkpRNBQKP1-8]+\/){7}/.test(text)) {
        var fen = text.split(/\s+/);
        fen = fen.concat(["w", "-", "-", "0", "1"].slice(fen.length - 1)).slice(0, 6).join(" ");
        if (window.Table.badFen(fen)) { error.textContent = window.Table.badFen(fen); return; }
        openFen(fen);
        return;
      }
      try { openRecord(fromPgn(text, { me: side || null })); }
      catch (err) { error.textContent = err.message; }
    });
  }

  var pendingFen = null;
  function openFen(fen) { pendingFen = fen; window.location.hash = "#/analisis"; }
  function openRecord(rec) { window.location.hash = "#/informe/" + keep(rec).id; }

  function board(root) {
    var fen = pendingFen;
    pendingFen = null;
    window.Analysis.start(root, { title: "Análisis", fen: fen, moves: [],
      orientation: fen ? fen.split(" ")[1] : "w",
      onExit: function () { window.location.hash = "#/partidas"; } });
  }

  return {
    home: home, setup: setup, setupFrom: setupFrom, fromLine: fromLine, play: play, stop: stop,
    report: report, importer: importer, board: board, judge: judge, judgeGame: judgeGame, praise: praise, fromPgn: fromPgn,
    get table() { return active && active.table; }
  };
})();
