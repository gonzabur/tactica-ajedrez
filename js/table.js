/**
 * Un tablero con la línea de jugadas detrás: lo que comparten la partida contra
 * la máquina y el análisis. (Los puzzles tienen la suya en puzzle.js, porque
 * allí la línea está escrita de antemano.)
 */
window.Table = (function () {

  /** Todo lo que hay que saber de una posición para pintarla. */
  function node(game, move) {
    var check = null;
    if (game.in_check()) {
      game.board().forEach(function (row, r) {
        row.forEach(function (p, f) {
          if (p && p.type === "k" && p.color === game.turn()) check = "abcdefgh"[f] + (8 - r);
        });
      });
    }
    return {
      fen: game.fen(), san: move ? move.san : null,
      uci: move ? move.from + move.to + (move.promotion || "") : null,
      from: move ? move.from : null, to: move ? move.to : null,
      captured: !!(move && move.captured), check: check, mate: game.in_checkmate()
    };
  }

  /** Lista de posiciones a partir de un FEN y sus jugadas (uci). Para en la primera ilegal. */
  function build(fen, moves) {
    var game = fen ? new window.Chess(fen) : new window.Chess();
    var nodes = [node(game, null)];
    (moves || []).every(function (uci) {
      var m = window.Explain.uciMove(game, uci);
      if (m) nodes.push(node(game, m));
      return !!m;
    });
    return nodes;
  }

  /**
   * opts.canMove(at): ¿se puede jugar desde esa posición?
   * opts.onMove(node): el usuario ha jugado. opts.onView(at): ha cambiado lo que se ve.
   * opts.noteOf(): juicio de la jugada que se ve, para su insignia.
   */
  function create(host, opts) {
    var nodes = build(null, []);
    var at = 0;
    var api;

    var board = window.Board.create(host, {
      coords: window.Store.settings.coords,
      pieces: window.Store.settings.pieces,
      onMove: function (from, to, promo) {
        window.Sound.unlock();
        var n = play(from + to + (promo || ""));
        if (n && opts.onMove) opts.onMove(n);
      }
    });

    function sync() {
      if (!opts.canMove(at)) { board.setInteractive(false); board.setDests({}); return; }
      var map = {};
      new window.Chess(nodes[at].fen).moves({ verbose: true }).forEach(function (m) {
        var tos = map[m.from] = map[m.from] || [];
        if (tos.indexOf(m.to) === -1) tos.push(m.to);
      });
      board.setDests(map);
      board.setInteractive(true);
    }

    function paint(animate) {
      var n = nodes[at];
      board.setPosition(n.fen, {
        animate: animate ? [n.from, n.to] : null,
        lastMove: n.from ? [n.from, n.to] : null, check: n.check, mate: n.mate,
        note: opts.noteOf ? opts.noteOf() : null
      });
      sync();
      if (opts.onView) opts.onView(at);
    }

    /** Juega desde la posición que se ve; lo que hubiera detrás se descarta. */
    function play(uci) {
      var game = new window.Chess(nodes[at].fen);
      var m = window.Explain.uciMove(game, uci);
      if (!m) return null;
      // si es la jugada que ya venía en la línea, se avanza sin perder el resto
      var next = nodes[at + 1];
      if (!next || next.uci !== m.from + m.to + (m.promotion || "")) {
        nodes = nodes.slice(0, at + 1).concat(node(game, m));
      }
      at++;
      paint(true);
      if (nodes[at].check) window.Sound.check();
      else if (nodes[at].captured) window.Sound.capture();
      else window.Sound.move();
      return nodes[at];
    }

    api = {
      board: board,
      play: play,
      sync: sync,
      load: function (fen, moves, where) {
        nodes = build(fen, moves);
        at = where === undefined ? nodes.length - 1 : Math.max(0, Math.min(where, nodes.length - 1));
        paint(false);
      },
      goTo: function (i) {
        if (i < 0 || i >= nodes.length || i === at) return;
        // un paso adelante se ve como jugada; cualquier otro salto, de golpe
        var step = i === at + 1;
        at = i;
        paint(step);
      },
      undo: function (n) {
        nodes = nodes.slice(0, Math.max(1, nodes.length - n));
        at = nodes.length - 1;
        paint(false);
      },
      get nodes() { return nodes; },
      get at() { return at; },
      get atEnd() { return at === nodes.length - 1; },
      get moves() { return nodes.slice(1).map(function (n) { return n.uci; }); }
    };
    return api;
  }

  /** Notación pulsable. `marks[i]` es la clase del juicio de la jugada i, si tiene. */
  function movesHtml(nodes, at, marks) {
    var f = nodes[0].fen.split(" ");
    var number = parseInt(f[5], 10) || 1, black = f[1] === "b" ? 1 : 0;
    var html = "";
    for (var i = 1; i < nodes.length; i++) {
      var ply = i - 1 + black, n = number + Math.floor(ply / 2);
      var num = ply % 2 === 0 ? n + "." : i === 1 ? n + "…" : "";
      var mark = marks && marks[i];
      // el número va pegado a su jugada, para que no se separen al partir la línea
      if (num) html += '<span class="mv-pair"><span class="mv-num">' + num + "</span>";
      html += '<button class="mv' + (i === at ? " on" : "") + (mark ? " " + mark : "") +
        '" data-ply="' + i + '">' + window.Notation.san(nodes[i].san) +
        (mark ? window.Board.GLYPH[mark] : "") + "</button>" + (num ? "</span>" : "");
    }
    return html;
  }

  /** Deja a la vista la jugada actual sin arrastrar la página. */
  function centerMove(box) {
    var on = box.querySelector(".mv.on");
    if (!on) { box.scrollLeft = 0; box.scrollTop = 0; return; }
    box.scrollLeft = on.offsetLeft - box.clientWidth / 2 + on.offsetWidth / 2;
    box.scrollTop = on.offsetTop - box.clientHeight / 2 + on.offsetHeight / 2;
  }

  /** Motivo por el que una partida ha terminado en esta posición, o null. */
  function ending(nodes) {
    var last = nodes[nodes.length - 1];
    var game = new window.Chess(last.fen);
    if (last.mate) return { result: game.turn() === "w" ? "0-1" : "1-0", text: "Jaque mate" };
    if (game.in_stalemate()) return { result: "1/2-1/2", text: "Tablas por ahogado" };
    if (game.insufficient_material()) return { result: "1/2-1/2", text: "Tablas: no queda material para dar mate" };
    if (parseInt(last.fen.split(" ")[4], 10) >= 100) return { result: "1/2-1/2", text: "Tablas por la regla de 50 jugadas" };
    var key = function (n) { return n.fen.split(" ").slice(0, 4).join(" "); };
    var same = nodes.filter(function (n) { return key(n) === key(last); }).length;
    if (same >= 3) return { result: "1/2-1/2", text: "Tablas por triple repetición" };
    return null;
  }

  /** Qué le pasa a un FEN que chess.js da por bueno pero no es una posición de
   *  verdad (el motor se cae con ellas). null si está bien. */
  function badFen(fen) {
    var g = new window.Chess();
    if (!g.validate_fen(fen).valid || !g.load(fen)) return "Ese FEN no es válido.";
    var board = fen.split(" ")[0], rows = board.split("/");
    if (board.replace(/[^K]/g, "").length !== 1 || board.replace(/[^k]/g, "").length !== 1) return "Tiene que haber un rey de cada color.";
    if (/p/i.test(rows[0] + rows[7])) return "No puede haber peones en la primera ni en la última fila.";
    var f = fen.split(" ");
    f[1] = f[1] === "w" ? "b" : "w";
    f[3] = "-";
    if (new window.Chess(f.join(" ")).in_check()) return "El bando que no mueve está en jaque: revisa a quién le toca.";
    return null;
  }

  return { badFen: badFen, create: create, build: build, movesHtml: movesHtml, centerMove: centerMove, ending: ending };
})();
