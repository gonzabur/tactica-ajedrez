/**
 * Pone en palabras lo que el motor solo dice con números: por qué una jugada
 * es mala. Sigue la línea que castiga el error y cuenta qué se pierde en ella.
 */
window.Explain = (function () {
  var VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
  var ONE = { p: "un peón", n: "un caballo", b: "un alfil", r: "una torre", q: "la dama" };
  var MANY = { p: "peones", n: "caballos", b: "alfiles", r: "torres", q: "damas" };
  var WINDOW = 8;   // medias jugadas de la línea que se miran

  function uciMove(game, uci) {
    return game.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  }

  /** ["n","p","p"] -> "un caballo y dos peones" */
  function list(pieces) {
    var parts = ["q", "r", "b", "n", "p"].map(function (k) {
      var n = pieces.filter(function (p) { return p === k; }).length;
      if (!n) return "";
      return n === 1 ? ONE[k] : (["", "", "dos", "tres", "cuatro"][n] || n) + " " + MANY[k];
    }).filter(Boolean);
    return parts.length < 2 ? parts.join("")
      : parts.slice(0, -1).join(", ") + " y " + parts[parts.length - 1];
  }

  /** Quita de las dos listas lo que se ha cambiado por lo mismo (alfil y caballo valen igual). */
  function cancel(lost, won) {
    lost = lost.slice(); won = won.slice();
    lost.slice().forEach(function (p) {
      for (var i = 0; i < won.length; i++) {
        if (VALUE[won[i]] === VALUE[p]) {
          won.splice(i, 1);
          lost.splice(lost.indexOf(p), 1);
          return;
        }
      }
    });
    return { lost: lost, won: won };
  }

  function worth(pieces) {
    return pieces.reduce(function (sum, p) { return sum + VALUE[p]; }, 0);
  }

  /** Material que saca quien mueve capturando en `sq`, si se cambia hasta que deja de convenir. */
  function exchange(game, sq) {
    var cost = function (m) { return m.piece === "k" ? 99 : VALUE[m.piece]; };
    var m = game.moves({ verbose: true }).filter(function (x) {
      return x.to === sq && x.captured && x.captured !== "k";
    }).sort(function (a, b) { return cost(a) - cost(b); })[0];
    if (!m) return 0;
    game.move(m);
    var gain = VALUE[m.captured] - exchange(game, sq);
    game.undo();
    return Math.max(0, gain);
  }

  /** Lo más que puede ganar quien mueve en una sola casilla. */
  function hanging(game) {
    var seen = {};
    game.moves({ verbose: true }).forEach(function (m) { if (m.captured) seen[m.to] = 1; });
    return Math.max.apply(null, [0].concat(Object.keys(seen).map(function (sq) { return exchange(game, sq); })));
  }

  /** ¿La jugada deja material a propósito? Lo que ya estaba colgado antes no cuenta. */
  function sacrifice(before, uci) {
    var game = new window.Chess(before);
    var m = uciMove(game, uci);
    var after = hanging(game);
    if (after - (m.captured ? VALUE[m.captured] : 0) < 2) return false;
    var f = before.split(" ");
    f[1] = f[1] === "w" ? "b" : "w";
    f[3] = "-";
    return after - hanging(new window.Chess(f.join(" "))) >= 2;
  }

  /** Jugada que se ve sola: mate, coronar, recapturar en `last` o comer algo gratis. */
  function obvious(before, uci, last) {
    var game = new window.Chess(before);
    var m = uciMove(game, uci);
    return game.in_checkmate() || !!m.promotion ||
      !!m.captured && (m.to === last || VALUE[m.captured] - exchange(game, m.to) >= 2);
  }

  /** "24…Dxf3" con el número real de la partida. */
  function numbered(fen, san) {
    var f = fen.split(" ");
    return f[5] + (f[1] === "w" ? "." : "…") + window.Notation.san(san);
  }

  /** Las frases de why(), según de quién sea la jugada mala. */
  function voice(who) {
    if (!who) return {
      lose: "pierdes", crown: "el rival corona", winning: "Sigues ganando, pero había algo bastante mejor.",
      ahead: "Quedas algo mejor, pero la posición daba para más.",
      level: "No pierdes nada, pero la ocasión se escapa: queda igualado.",
      worse: "El rival queda mejor.", lostIt: "El rival se queda con la partida ganada."
    };
    if (who === "rival") return {
      lose: "el rival pierde", crown: "coronas", winning: "El rival sigue ganando, pero tenía algo bastante mejor.",
      ahead: "El rival queda algo mejor, pero la posición daba para más.",
      level: "El rival deja escapar su ventaja: queda igualado.",
      worse: "Ahora quedas mejor tú.", lostIt: "Te quedas con la partida ganada."
    };
    var it = who === "w" ? "as blancas" : "as negras", other = who === "w" ? "as negras" : "as blancas";
    return {
      lose: "l" + it + " pierden", crown: "l" + other + " coronan",
      winning: "L" + it + " siguen ganando, pero tenían algo bastante mejor.",
      ahead: "L" + it + " quedan algo mejor, pero la posición daba para más.",
      level: "L" + it + " dejan escapar su ventaja: queda igualado.",
      worse: "L" + other + " quedan mejor.", lostIt: "L" + other + " se quedan con la partida ganada."
    };
  }

  /**
   * `before`: posición antes de la jugada mala. `uci`: esa jugada. `line`: la
   * mejor línea del motor desde la posición resultante, vista por el rival.
   * `who`: de quién es la jugada. Nada, tuya; "rival"; o "w"/"b" si no se sabe
   * qué bando llevabas.
   * Devuelve { text, moves }: la frase y las jugadas (uci) que la demuestran.
   */
  function why(before, uci, line, who) {
    var say = voice(who);
    var game = new window.Chess(before);
    var first = uciMove(game, uci);
    if (!first || !line || !line.pv.length) return null;
    var after = game.fen();
    var me = first.color;
    var lost = [], won = first.captured ? [first.captured] : [];
    var promoted = false;
    var steps = [];

    for (var i = 0; i < Math.min(line.pv.length, WINDOW); i++) {
      var m = uciMove(game, line.pv[i]);
      if (!m) break;
      if (m.captured) (m.color === me ? won : lost).push(m.captured);
      if (m.promotion && m.color !== me) promoted = true;
      var net = cancel(lost, won);
      steps.push({ san: m.san, lost: net.lost, won: net.won, promoted: promoted,
                   gain: worth(net.lost) - worth(net.won) + (promoted ? 8 : 0) });
    }
    if (!steps.length) return null;
    var replySan = numbered(after, steps[0].san);

    if (line.mate !== null && line.mate > 0) {
      return {
        text: line.mate === 1 ? "Permite mate: " + replySan + "."
          : "Permite mate en " + line.mate + ", empezando por " + replySan + ".",
        moves: line.pv.slice(0, Math.min(line.mate * 2 - 1, line.pv.length))
      };
    }

    // Lo perdido solo cuenta cuando ya no se recupera: se mira cómo queda la
    // cuenta tras la contestación propia, no nada más capturar el rival.
    var settled = [];
    for (var k = 0; k < steps.length; k += 2) {
      settled.push({ at: k, step: steps[k + 1] || steps[k],
                     gain: steps[k + 1] ? Math.min(steps[k].gain, steps[k + 1].gain) : steps[k].gain });
    }
    var most = Math.max.apply(null, settled.map(function (s) { return s.gain; }));
    var rival = window.Engine.score(line);

    if (most >= 1 && rival >= 40) {
      var hit = settled.filter(function (s) { return s.gain >= Math.max(1, most * .8); })[0];
      var s = hit.step;
      return {
        text: "Tras " + replySan + (s.promoted && !s.lost.length
          ? " " + say.crown + " un peón."
          : " " + say.lose + " " + (list(s.lost) || "material") +
            (s.won.length ? " a cambio de " + list(s.won) : "") + "."),
        moves: line.pv.slice(0, hit.at + 1)
      };
    }

    return {
      text: (rival <= -200 ? say.winning : rival <= -60 ? say.ahead : rival < 60 ? say.level
        : rival < 300 ? say.worse : say.lostIt) + " La respuesta es " + replySan + ".",
      moves: line.pv.slice(0, 3)   // sin pérdida clara, ayuda ver cómo sigue
    };
  }

  /** Qué pieza movida ataca qué: ["k","q"]. Para nombrar las dos víctimas de una horquilla. */
  function targets(game, from) {
    var f = game.fen().split(" ");
    f[1] = f[1] === "w" ? "b" : "w";
    f[3] = "-";
    var me = game.get(from), g = new window.Chess(f.join(" "));
    var out = g.moves({ verbose: true }).filter(function (m) {
      return m.from === from && m.captured && VALUE[m.captured] > 1;
    }).map(function (m) { return m.captured; });
    // el jaque se mira aparte: comerse el rey no es una jugada
    if (game.in_check()) {
      var alone = new window.Chess();
      alone.clear();
      game.board().forEach(function (row, r) {
        row.forEach(function (p, c) {
          var sq = "abcdefgh"[c] + (8 - r);
          // solo la pieza movida puede dar el jaque: se quitan las demás propias salvo peones y rey
          if (p && (p.color !== me.color || sq === from || p.type === "k")) alone.put(p, sq);
        });
      });
      var a = alone.fen().split(" ");
      a[1] = game.turn();
      if (new window.Chess(a.join(" ")).in_check()) out.unshift("k");
    }
    return out;
  }

  var THE = { k: "al rey", q: "a la dama", r: "a la torre", b: "al alfil", n: "al caballo", p: "al peón" };
  var MOVER = { p: "El peón", n: "El caballo", b: "El alfil", r: "La torre", q: "La dama", k: "El rey" };

  /**
   * Por qué funciona la solución de un puzzle: qué se gana y con qué idea.
   * `next` es la mejor línea del motor desde el final, para no cantar como
   * ganada una pieza que el rival recupera a la siguiente. Devuelve null si no
   * hay nada seguro que decir.
   */
  function solution(puzzle, next) {
    var game = new window.Chess(puzzle.fen);
    var at = puzzle.playerFirst ? 0 : 1;
    if (at) uciMove(game, puzzle.moves[0]);
    var before = game.fen(), me = game.turn();
    var first = uciMove(game, puzzle.moves[at]);
    if (!first) return null;
    var lead = numbered(before, first.san), idea = "";
    if (puzzle.themes.indexOf("fork") !== -1) {
      var hit = targets(game, first.to);
      if (hit.length > 1) idea = " " + MOVER[game.get(first.to).type] + " ataca a la vez " + (hit[0] === hit[1] ? "a dos " + MANY[hit[0]] : THE[hit[0]] + " y " + THE[hit[1]]) + ".";
    }
    var lost = [], won = first.captured ? [first.captured] : [], crowned = !!first.promotion;
    var rest = puzzle.moves.slice(at + 1), end = rest.length;
    var all = rest.concat(next ? next.pv.slice(0, 6) : []);
    var best = null;
    var weigh = function () {
      var net = cancel(lost, won);
      net.gain = worth(net.won) - worth(net.lost) + (crowned ? 8 : 0);
      if (!best || net.gain < best.gain) best = net;
    };
    for (var i = 0; i <= all.length; i++) {
      if (game.in_checkmate()) {
        if (game.turn() === me) return null;
        var n = Math.floor(i / 2) + 1;
        return { text: (n === 1 ? lead + " es mate." : lead + " fuerza el mate en " + n + ".") + (n === 1 ? "" : idea) };
      }
      // la cuenta se cierra con la contestación del rival, nunca a medio cambio
      if (i >= end && (i - end) % 2 === (next ? 1 : 0)) weigh();
      var m = all[i] && uciMove(game, all[i]);
      if (!m) break;
      if (m.captured) (m.color === me ? won : lost).push(m.captured);
      if (m.promotion && m.color === me) crowned = true;
    }
    if (next && next.mate !== null && next.mate < 0) return { text: lead + " lleva a un mate imparable." + idea };
    var mine = next ? -window.Engine.score(next) : null;
    if (!best || best.gain < 1) {
      if (mine === null) return idea ? { text: lead + "." + idea } : null;
      return { text: lead + (mine >= 300 ? " deja la partida ganada" : mine >= 80 ? " deja ventaja"
        : mine > -80 ? " salva la partida: queda igualada" : " es lo que más resiste") +
        (Math.abs(mine) >= 80 ? " (" + window.Engine.label(mine) + ")." : ".") + idea };
    }
    if (crowned && worth(best.won) < 3) return { text: lead + ": el peón corona." + idea };
    return { text: lead + (mine !== null && mine < 100 ? " recupera " : " gana ") + (list(best.won) || "material") +
      (best.lost.length ? " a cambio de " + list(best.lost) : "") + "." + idea };
  }

  return { solution: solution, why: why, uciMove: uciMove, numbered: numbered, sacrifice: sacrifice, obvious: obvious };
})();
