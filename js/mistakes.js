/**
 * Mazo de errores: todo puzzle fallado, en el modo que sea, y los errores de
 * tus partidas que decidas guardar. Vuelven con repetición espaciada hasta que
 * salen bien tres veces, cada vez más separadas; entonces se dan por superados.
 */
window.Mistakes = (function () {
  var INTERVALS = [1, 4, 14];   // días hasta que vuelve, por caja. Tres aciertos:
                                 // con más, entraban fallos nuevos más deprisa de lo que salían
  var CAP = 600;
  var SESSION = 20;                    // tope por sesión, para que no abrume

  function st() { return window.Store.state.mistakes; }
  function today() { return window.Store.todayKey(); }
  function inDays(n) {
    var d = new Date();
    d.setDate(d.getDate() + n);
    return window.Store.todayKey(d);
  }

  function find(id) {
    for (var i = 0; i < st().cards.length; i++) if (st().cards[i].id === id) return st().cards[i];
    return null;
  }

  function put(card) {
    var old = find(card.id);
    if (old) { old.box = 0; old.due = inDays(1); }
    else {
      card.box = 0;
      card.due = inDays(1);
      st().cards.push(card);
      // lleno: se suelta lo que mejor llevas, no lo más antiguo
      if (st().cards.length > CAP) {
        var best = st().cards.reduce(function (a, b) { return b.box > a.box ? b : a; });
        st().cards.splice(st().cards.indexOf(best), 1);
      }
    }
    window.Store.save();
  }

  /** Un puzzle del banco. Se guarda también su índice para no buscarlo cada vez. */
  function add(puzzle) { put({ id: puzzle.id, i: puzzle.index }); }

  // sin la solución: al guardarla se afina con más cálculo y puede cambiar
  function ownId(own) { return "p:" + own.fen + (own.playerFirst ? "" : own.moves[0]); }

  /** Una posición de una partida propia: { fen, moves, accept, playerFirst, from }. */
  function addOwn(own) { put({ id: ownId(own), own: own }); }

  function has(own) { return !!find(ownId(own)); }

  /** Los errores de partidas se guardan al momento, con la jugada del informe.
   *  La primera vez que salen se miran con más calma, por si varias jugadas
   *  eran igual de buenas. Se cambian las listas en el sitio: son las mismas
   *  que tiene ya el puzzle en pantalla. */
  function refine(own) {
    if (own.fine || !window.Engine.available) return;
    var game = new window.Chess(own.fen);
    if (!own.playerFirst) window.Explain.uciMove(game, own.moves[0]);
    window.Engine.analyse(game.fen(), { depth: 18, movetime: 1200, multipv: 4 }).promise.then(function (res) {
      if (!res || !res.lines.length) return;
      var pct = function (l) { return window.Engine.winPct(window.Engine.score(l)); };
      own.moves[own.moves.length - 1] = res.lines[0].pv[0];
      own.accept.length = 0;
      res.lines.forEach(function (l) {
        // habiendo mate, solo vale otro mate
        if (pct(res.lines[0]) - pct(l) < 5 && (!(res.lines[0].mate > 0) || l.mate > 0)) own.accept.push(l.pv[0]);
      });
      own.fine = 1;
      window.Store.save();
    });
  }

  function toPuzzle(card) {
    if (card.own) {
      refine(card.own);
      return { index: -1, id: card.id, fen: card.own.fen, moves: card.own.moves,
               accept: card.own.accept, playerFirst: !!card.own.playerFirst,
               rating: 0, themes: [], from: card.own.from };
    }
    // si se rehace el banco los índices cambian, pero el id no
    var p = card.i < window.Data.count ? window.Data.get(card.i) : null;
    if (!p || p.id !== card.id) p = window.Data.byId(card.id);
    if (p) card.i = p.index;
    return p;
  }

  function due() {
    // Primero lo que lleva más retraso para su plazo. Ordenar por caja dejaba
    // siempre delante los fallos recientes, y los demás no se superaban nunca.
    var now = Date.parse(today());
    var late = function (c) {
      return ((now - Date.parse(c.due)) / 864e5 + 1) / INTERVALS[Math.min(c.box, INTERVALS.length - 1)];
    };
    return st().cards.filter(function (c) { return c.due <= today(); })
      .sort(function (a, b) { return late(b) - late(a) || b.box - a.box; });
  }

  /** Apunta un intento. Devuelve la frase para el jugador. */
  function grade(id, clean) {
    var c = find(id);
    if (!c) return "";
    window.Store.countToday();
    if (!clean) {
      c.box = 0;
      c.due = inDays(1);
      window.Store.save();
      return "Mañana vuelve a salir.";
    }
    c.box++;
    if (c.box >= INTERVALS.length) {
      st().cards.splice(st().cards.indexOf(c), 1);
      st().mastered++;
      window.Store.save();
      return "¡Superado! Ya no vuelve.";
    }
    c.due = inDays(INTERVALS[c.box]);
    window.Store.save();
    return "Vuelve en " + INTERVALS[c.box] + " días.";
  }

  function shuffle(a) {
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1)), t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  /** Modo para play.js. Sin nada pendiente es repaso libre: ahí acertar no
   *  adelanta el calendario, pero fallar sí lo devuelve al principio. Con
   *  `gameId`, solo los errores de esa partida. */
  function mode(gameId) {
    var free = !!gameId || !due().length;
    var pool = gameId ? st().cards.filter(function (c) { return c.own && String(c.own.game) === gameId; })
      : free ? st().cards.slice() : due();
    var queue = shuffle(pool.slice(0, SESSION));
    var total = queue.length, done = 0, ok = 0;
    var current = null, playing = false;

    return {
      id: "mistakes", title: gameId ? "Errores de la partida" : free ? "Repaso libre" : "Tus errores",
      backTo: gameId ? "#/informe/" + gameId : "#/",
      subtitle: "Hasta que salgan solos",
      allowRetry: true, allowHint: true, autoNext: false,
      lives: 0, timed: 0, affectsRating: false, countsOnLeave: true,

      next: function () {
        for (;;) {
          current = queue.shift() || null;
          if (!current) return null;
          var p = toPuzzle(current);
          if (p) { playing = true; return p; }
          st().cards.splice(st().cards.indexOf(current), 1);   // ya no está en el banco
          total--;
        }
      },

      result: function (res) {
        done++;
        playing = false;
        if (res.clean) ok++;
        var text = free && res.clean ? "" : grade(current.id, res.clean);
        return { text: (res.clean ? "¡Resuelto! " : "") + text };
      },

      hud: function () {
        return [
          { label: "Error", value: (done + (playing ? 1 : 0)) + " de " + total },
          { label: "A la primera", value: ok + "/" + done }
        ];
      },

      finish: function () {
        return {
          headline: total ? "Errores repasados" : "No hay errores que repasar",
          score: ok,
          rows: total ? [["Repasados", total], ["Te quedan en el mazo", st().cards.length],
                         ["Superados en total", st().mastered]] : []
        };
      }
    };
  }

  return { add: add, addOwn: addOwn, has: has, due: due, grade: grade, find: find,
           toPuzzle: toPuzzle, mode: mode,
           get count() { return st().cards.length; }, get mastered() { return st().mastered; } };
})();
