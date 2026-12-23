/**
 * Notación. Por dentro todo va en inglés (es lo que hablan chess.js, Lichess y
 * el motor); aquí se traduce al pintar: R D T A C en vez de K Q R B N.
 */
window.Notation = (function () {
  var ES = { K: "R", Q: "D", R: "T", B: "A", N: "C" };
  var EN = { R: "K", D: "Q", T: "R", A: "B", C: "N" };

  function spanish() { return window.Store.settings.spanish !== false; }

  /** Una jugada suelta: "Rxe8=Q+" -> "Txe8=D+". */
  function san(move) {
    return spanish() ? move.replace(/[KQRBN]/g, function (c) { return ES[c]; }) : move;
  }

  /** Las jugadas que haya dentro de un texto; el resto no se toca. */
  function text(str) {
    if (!spanish() || !str) return str;
    return str.replace(/(^|[^A-Za-zÀ-ÿ0-9])([KQRBN])([a-h]?[1-8]?x?[a-h][1-8])/g,
      function (_, before, piece, rest) { return before + ES[piece] + rest; })
      .replace(/([a-h][18]=)([QRBN])/g, function (_, before, piece) { return before + ES[piece]; });
  }

  /** Rarezas de los PGN copiados de cualquier sitio: 0-0 con ceros, ++, figuritas. */
  function tidy(pgn) {
    var FIG = { "♔": "K", "♕": "Q", "♖": "R", "♗": "B", "♘": "N", "♙": "", "♚": "K", "♛": "Q", "♜": "R", "♝": "B", "♞": "N", "♟": "" };
    return pgn.replace(/[♔-♟]\uFE0E?/g, function (c) { return FIG[c[0]]; })
      .replace(/\b0-0-0\b/g, "O-O-O").replace(/\b0-0\b(?!-)/g, "O-O").replace(/\+\+/g, "+");
  }

  /** PGN escrito en castellano -> en inglés. Solo toca jugadas, no cabeceras. */
  function toEnglish(pgn) {
    return pgn.replace(/(^|[\s.…(])([RDTAC])([a-h]?[1-8]?x?[a-h][1-8])/g,
      function (_, before, piece, rest) { return before + EN[piece] + rest; })
      .replace(/([a-h][18]=)([DTAC])/g, function (_, before, piece) { return before + EN[piece]; });
  }

  return { san: san, text: text, tidy: tidy, toEnglish: toEnglish };
})();
