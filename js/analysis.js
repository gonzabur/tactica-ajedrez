/**
 * Tablero de análisis e informe de partida: la misma pantalla. El informe es un
 * análisis al que se le pasa una partida ya juzgada (`game`), y entonces añade
 * la gráfica, las precisiones y el salto de error en error.
 *
 * Se monta sobre un contenedor cualquiera. Desde un puzzle se abre como capa
 * encima de la partida, para poder volver al mismo sitio sin perder la sesión.
 */
window.Analysis = (function () {
  var open = null;   // { box, task, onKey, layer }

  var TEMPLATE =
    '<header class="play-head">' +
      '<button class="icon-btn" data-a="exit" aria-label="Volver">←</button>' +
      '<div class="play-title"><h1></h1><span class="sub"></span></div>' +
      '<button class="icon-btn" data-a="flip" aria-label="Girar el tablero">⇅</button>' +
    "</header>" +
    '<div class="hud"><div class="evalbar"><i></i><b></b></div></div>' +
    '<div class="board-wrap"><div class="board-host"></div></div>' +
    '<div class="movebar">' +
      '<button class="nav-btn" data-a="back" aria-label="Jugada anterior">‹</button>' +
      '<div class="moves"></div>' +
      '<button class="nav-btn" data-a="fwd" aria-label="Jugada siguiente">›</button>' +
    "</div>" +
    '<footer class="play-foot">' +
      '<div class="graph"></div><p class="verdict"></p><div class="pv-list"></div>' +
      '<div class="actions"></div>' +
    "</footer>";

  /**
   * p: { title, sub, fen, moves, at, orientation, game, onExit, actions }
   * `layer`: true para montarlo como capa sobre lo que haya.
   */
  function start(container, p, layer) {
    close();
    var box = container;
    if (layer) {
      box = document.createElement("div");
      document.body.appendChild(box);
    }
    box.className = "screen screen-play screen-analysis" + (layer ? " layer" : "") +
      (p.game ? " report" : "");
    box.innerHTML = TEMPLATE;
    var $ = function (sel) { return box.querySelector(sel); };
    var self = open = { box: box, layer: layer, task: null };
    var game = p.game || null;
    var line = null;       // jugadas de la partida: al salirse de ellas ya no hay juicio que enseñar

    $("h1").textContent = p.title || "Análisis";
    $(".sub").textContent = p.sub || "";

    var table = window.Table.create($(".board-host"), {
      noteOf: function () { return onGameLine() ? game.notes[table.at] : null; },
      canMove: function (at) {
        var g = new window.Chess(table.nodes[at].fen);
        return !g.game_over();
      },
      onView: function () { render(); think(); }
    });
    self.table = table;

    function onGameLine() {
      if (!game) return false;
      for (var i = 1; i <= table.at; i++) if (table.nodes[i].uci !== line[i - 1]) return false;
      return true;
    }

    /** Barra: cuánto blanco, según la probabilidad de ganar de las blancas. */
    function showEval(cp) {
      $(".evalbar i").style.width = window.Engine.winPct(cp).toFixed(1) + "%";
      $(".evalbar b").textContent = window.Engine.label(cp);
      $(".evalbar b").className = cp >= 0 ? "w" : "b";
    }

    function render() {
      var on = onGameLine();
      $(".moves").innerHTML = window.Table.movesHtml(table.nodes, table.at,
        on ? game.notes : null) || '<span class="mv-num">Mueve cualquier pieza</span>';
      window.Table.centerMove($(".moves"));
      $('[data-a="back"]').classList.toggle("off", table.at === 0);
      $('[data-a="fwd"]').classList.toggle("off", table.atEnd);
      if (game) {
        drawGraph(on ? table.at : -1);
        $(".verdict").innerHTML = on ? game.comment(table.at) : "Variante tuya, fuera de la partida.";
        var back = $('[data-a="return"]');
        if (back) back.hidden = on;
      }
    }

    function think() {
      if (self.task) self.task.cancel();
      table.board.setArrows(null);
      var fen = table.nodes[table.at].fen;
      var g = new window.Chess(fen);
      var side = g.turn() === "w" ? 1 : -1;
      if (g.game_over()) {
        $(".pv-list").innerHTML = '<p class="hint-note">' +
          (g.in_checkmate() ? "Jaque mate." : "Tablas.") + "</p>";
        showEval(g.in_checkmate() ? -side * 9999 : 0);
        return;
      }
      if (!window.Engine.available) { noEngine(); return; }
      var last = 0;
      var draw = function (res) {
        if (!res || open !== self) return;
        showEval(side * window.Engine.score(res.lines[0]));
        $(".pv-list").innerHTML = res.lines.map(function (l) { return pvRow(fen, l, side); }).join("");
        var uci = res.lines[0].pv[0];
        table.board.setArrows([{ from: uci.slice(0, 2), to: uci.slice(2, 4), kind: "own", plain: true }]);
      };
      self.task = window.Engine.analyse(fen, {
        multipv: game ? 1 : 3, depth: 20, movetime: 6000,
        onInfo: function (res) {
          // los primeros niveles van tan rápido que solo parpadearían
          var now = Date.now();
          if (res.depth < 8 || now - last < 150) return;
          last = now;
          draw(res);
        }
      });
      var mine = self.task;
      mine.promise.then(function (res) {
        if (self.task !== mine || open !== self) return;
        if (res) draw(res);
        else if (!window.Engine.available) noEngine();
      });
    }

    function noEngine() {
      $(".pv-list").innerHTML = '<p class="hint-note">El motor no se ha podido cargar en este navegador.</p>';
      $(".evalbar").hidden = true;
    }

    function pvRow(fen, l, side) {
      var g = new window.Chess(fen);
      var html = "";
      l.pv.slice(0, 8).every(function (uci, i) {
        var before = g.fen();
        var m = window.Explain.uciMove(g, uci);
        if (!m) return false;
        html += (i === 0 || m.color === "w" ? window.Explain.numbered(before, m.san)
          : window.Notation.san(m.san)) + " ";
        return true;
      });
      var cp = side * window.Engine.score(l);
      return '<button class="pv" data-uci="' + l.pv[0] + '"><b class="' + (cp >= 0 ? "w" : "b") + '">' +
        window.Engine.label(cp) + "</b><span>" + html + "</span></button>";
    }

    // --- informe --------------------------------------------------------

    /** Área blanca/negra de la partida entera. Se toca para saltar. */
    function drawGraph(at) {
      var ev = game.ev, n = ev.length - 1;
      if (n < 1) return;
      var pts = ev.map(function (cp, i) {
        return (i / n * 100).toFixed(2) + " " + (100 - window.Engine.winPct(cp)).toFixed(1);
      });
      var dots = Object.keys(game.marks).map(function (i) {
        return '<i class="dot ' + game.marks[i] + '" style="left:' + i / n * 100 + "%;top:" +
          (100 - window.Engine.winPct(ev[i])) + '%"></i>';
      }).join("");
      $(".graph").innerHTML = '<svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">' +
        '<path d="M0 100 L' + pts.join(" L") + ' L100 100Z"/><path class="mid" d="M0 50H100"/></svg>' +
        dots + (at >= 0 ? '<u style="left:' + at / n * 100 + '%"></u>' : "");
    }

    function jump(dir) {
      // los tuyos; si no has cometido ninguno, los que haya
      var all = Object.keys(game.marks).map(Number);
      var mine = all.filter(function (i) { return table.nodes0[i] === game.me; });
      if (!mine.length) mine = all;
      var next = dir > 0
        ? mine.filter(function (i) { return i > table.at; })[0]
        : mine.filter(function (i) { return i < table.at; }).pop();
      if (next === undefined) next = dir > 0 ? mine[0] : mine[mine.length - 1];
      if (next === undefined) return;
      backToGame(next);
    }

    function backToGame(i) {
      if (onGameLine() && table.nodes.length === line.length + 1) table.goTo(i);
      else table.load(p.fen, line, i);
    }

    function playHere() {
      window.Games.setupFrom({ fen: table.nodes[table.at].fen, name: "Posición del análisis" });
    }

    // --- controles --------------------------------------------------------

    var acts = [];
    if (game) {
      if (Object.keys(game.marks).length) acts.push('<button class="btn ghost" data-a="prev-error">‹ Error</button>',
                '<button class="btn ghost" data-a="next-error">Error ›</button>');
      acts.push('<button class="btn ghost" data-a="return" hidden>Volver a la partida</button>');
      if (p.practice) acts.push('<button class="btn primary" data-a="practice">Practicar ' + p.practice + "</button>");
      $('[data-a="flip"]').insertAdjacentHTML("beforebegin", '<button class="icon-btn" data-a="menu" aria-label="Más opciones">⋯</button>');
    } else {
        acts.push('<button class="btn primary" data-a="play">Jugar desde aquí</button>');
    }
    if (!layer && !game) acts.push('<button class="btn ghost" data-a="load">Cargar</button>');
    $(".actions").innerHTML = acts.join("");

    box.addEventListener("click", self.onClick = function (ev) {
      var pv = ev.target.closest(".pv");
      if (pv) { table.play(pv.getAttribute("data-uci")); return; }
      var mv = ev.target.closest("[data-ply]");
      if (mv) { table.goTo(+mv.getAttribute("data-ply")); return; }
      var graph = ev.target.closest(".graph");
      if (graph && game) {
        var r = graph.getBoundingClientRect();
        backToGame(Math.round((ev.clientX - r.left) / r.width * (game.ev.length - 1)));
        return;
      }
      var btn = ev.target.closest("[data-a]");
      switch (btn && btn.getAttribute("data-a")) {
        case "exit": if (p.onExit) p.onExit(); else window.location.hash = "#/partidas"; break;
        case "flip": table.board.flip(); break;
        case "back": table.goTo(table.at - 1); break;
        case "fwd": table.goTo(table.at + 1); break;
        case "prev-error": jump(-1); break;
        case "next-error": jump(1); break;
        case "return": backToGame(Math.min(table.at, line.length)); break;
        case "load": window.location.hash = "#/importar"; break;
        case "practice": p.onPractice(); break;
        case "menu": p.onMenu(playHere); break;
        case "play": playHere(); break;
      }
    });
    document.addEventListener("keydown", self.onKey = function (ev) {
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(ev.target.tagName)) return;
      if (ev.key === "ArrowLeft") { table.goTo(table.at - 1); ev.preventDefault(); }
      if (ev.key === "ArrowRight") { table.goTo(table.at + 1); ev.preventDefault(); }
      if (ev.key === "Escape" && layer) p.onExit();
    });

    line = p.moves || [];
    var turns = window.Table.build(p.fen, line);
    table.nodes0 = turns.map(function (n, i) { return i ? turns[i - 1].fen.split(" ")[1] : null; });
    table.board.setOrientation(p.orientation || "w");
    table.load(p.fen, line, p.at);
  }

  function close() {
    if (!open) return;
    var o = open;
    open = null;
    if (o.task) o.task.cancel();
    document.removeEventListener("keydown", o.onKey);
    o.box.removeEventListener("click", o.onClick);
    if (o.layer) o.box.remove();
  }

  return { start: start, close: close, get active() { return !!open; }, get table() { return open && open.table; } };
})();
