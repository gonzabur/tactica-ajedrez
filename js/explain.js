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

  /** "24…Dxf3" con el número real de la partida. */
  function numbered(fen, san) {
    var f = fen.split(" ");
    return f[5] + (f[1] === "w" ? "." : "…") + window.Notation.san(san);
  }

  /**
   * `before`: posición antes de la jugada mala. `uci`: esa jugada. `line`: la
   * mejor línea del motor desde la posición resultante, vista por el rival.
   * Devuelve { text, moves }: la frase y las jugadas (uci) que la demuestran.
   */
  function why(before, uci, line) {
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
          ? " el rival corona un peón."
          : " pierdes " + (list(s.lost) || "material") +
            (s.won.length ? " a cambio de " + list(s.won) : "") + "."),
        moves: line.pv.slice(0, hit.at + 1)
      };
    }

    return {
      text: (rival <= -200 ? "Sigues ganando, pero había algo bastante mejor."
        : rival <= -60 ? "Quedas algo mejor, pero la posición daba para más."
        : rival < 60 ? "No pierdes nada, pero la ocasión se escapa: queda igualado."
        : rival < 300 ? "El rival queda mejor." : "El rival se queda con la partida ganada.") + " La respuesta es " + replySan + ".",
      moves: line.pv.slice(0, 1)
    };
  }

  return { why: why, uciMove: uciMove, numbered: numbered };
})();
