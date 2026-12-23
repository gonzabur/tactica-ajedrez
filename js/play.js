/**
 * Pantalla de juego. Es la misma para todos los modos: recibe un objeto de
 * modes.js y se limita a pedirle puzzles, contarle resultados y pintar su
 * marcador.
 */
window.Play = (function () {
  var mode = null;
  var board = null;
  var player = null;
  var root = null;
  var els = {};
  var clock = null;
  var secondsLeft = 0;
  var puzzleClock = null;
  var puzzleSecondsLeft = 0;
  var over = false;
  var counted = false;     // ¿se ha anotado ya el resultado del puzzle en curso?
  var pending = null;      // temporizador del salto al siguiente puzzle
  var planFor = null;      // aperturas: línea ya terminada cuyo plan se dibuja con flechas
  var lastOutcome = {};    // lo que devolvió el modo al acabar el último puzzle
  var hintTimers = [];     // pistas que llegan solas si el jugador se atasca
  var hintLevel = 0;       // 0 sin pista, 1 parpadea la pieza, 2 también el destino
  var why = null;          // última jugada equivocada: { task, before, uci, res } para explicarla
  var timedOut = false;    // el puzzle se ha perdido por tiempo, no por una jugada
  var showing = null;      // temporizadores de la refutación que se está enseñando
  var hintPly = -1;        // jugada para la que ya corre la cuenta de las pistas

  var TEMPLATE =
    '<header class="play-head">' +
      '<button class="icon-btn" data-act="exit" aria-label="Salir">←</button>' +
      '<div class="play-title"><h1></h1><span class="sub"></span></div>' +
      '<button class="icon-btn" data-act="flip" aria-label="Girar el tablero">⇅</button>' +
    '</header>' +
    '<div class="hud"></div>' +
    '<div class="board-wrap"><div class="board-host"></div></div>' +
    '<div class="movebar">' +
      '<button class="nav-btn" data-act="back" aria-label="Jugada anterior">‹</button>' +
      '<div class="moves"></div>' +
      '<button class="nav-btn" data-act="fwd" aria-label="Jugada siguiente">›</button>' +
    "</div>" +
    '<footer class="play-foot">' +
      '<p class="status"></p>' +
      // El hueco de las etiquetas del puzzle existe desde el principio, aunque
      // esté vacío: si apareciera al resolver, el pie crecería y el tablero se
      // recolocaría hacia arriba justo cuando estás mirándolo.
      '<div class="puzzle-info"></div>' +
      '<div class="actions"></div>' +
    '</footer>' +
    '<div class="gameover" hidden></div>';

  function start(container, selected) {
    stop();
    mode = selected;
    over = false;
    root = container;
    root.className = "screen screen-play" + (mode.notes ? " with-notes" : "") +
      (mode.guided ? " guided" : "");
    root.innerHTML = TEMPLATE;

    els = {
      title: root.querySelector(".play-title h1"),
      sub: root.querySelector(".play-title .sub"),
      hud: root.querySelector(".hud"),
      host: root.querySelector(".board-host"),
      status: root.querySelector(".status"),
      info: root.querySelector(".puzzle-info"),
      actions: root.querySelector(".actions"),
      gameover: root.querySelector(".gameover"),
      movebar: root.querySelector(".movebar"),
      moves: root.querySelector(".moves"),
      back: root.querySelector('[data-act="back"]'),
      fwd: root.querySelector('[data-act="fwd"]')
    };

    els.title.textContent = mode.title;
    els.sub.textContent = mode.subtitle || "";

    root.querySelector('[data-act="exit"]').addEventListener("click", function () {
      window.location.hash = mode.backTo || "#/";
    });
    root.querySelector('[data-act="flip"]').addEventListener("click", function () {
      board.flip();
    });

    board = window.Board.create(els.host, {
      coords: window.Store.settings.coords,
      pieces: window.Store.settings.pieces,
      onMove: function (from, to, promo) {
        window.Sound.unlock();
        player.onUserMove(from, to, promo);
      }
    });

    player = window.PuzzlePlayer.create(board, {
      onLoad: onPuzzleLoad,
      onMovePlayed: onMovePlayed,
      onWrong: onWrong,
      onSolved: onSolved,
      onRevealed: onRevealed,
      onFailed: onRevealed,
      onLine: renderMoves,
      onTurn: onTurn,
      onProgress: function () {
        stopHints();   // jugada hecha: la pista se quita ya, sin esperar a la respuesta
        if (why) { forgetWhy(); renderActions("playing"); }
        if (!mode.guided) setStatus("¡Bien! Sigue.", "good");
      }
    });

    els.back.addEventListener("click", function () { player.back(); });
    els.fwd.addEventListener("click", function () { player.forward(); });
    els.moves.addEventListener("click", function (ev) {
      var btn = ev.target.closest("[data-ply]");
      if (btn) player.goTo(parseInt(btn.getAttribute("data-ply"), 10));
    });
    document.addEventListener("keydown", onKey);

    if (mode.timed) startClock(mode.timed);
    renderHud();
    nextPuzzle();
  }

  function onKey(ev) {
    if (!player || window.Analysis.active) return;
    if (ev.key === "Enter" || ev.key === " ") {
      // el botón principal, salvo que el foco ya esté en uno
      var main = !els.gameover.hidden ? null : els.actions.querySelector(".btn.primary");
      if (main && ev.target.tagName !== "BUTTON") { main.click(); ev.preventDefault(); }
      return;
    }
    if (showing) return;
    if (ev.key === "ArrowLeft") { player.back(); ev.preventDefault(); }
    if (ev.key === "ArrowRight") { player.forward(); ev.preventDefault(); }
  }

  function stop() {
    if (mode && !over) leave();
    document.removeEventListener("keydown", onKey);
    if (player) player.stop();
    forgetWhy();
    if (clock) { window.clearInterval(clock); clock = null; }
    stopPuzzleClock();
    stopHints();
    if (pending) { window.clearTimeout(pending); pending = null; }
    player = null;
    board = null;
    mode = null;
  }

  /** Salir a medias no borra lo hecho: el puzzle ya fallado cuenta, y la
   *  partida de supervivencia o contrarreloj se guarda como terminada. */
  function leave() {
    if (player.failedHere && !counted && (mode.affectsRating || mode.abandon || mode.countsOnLeave)) {
      mode.result({ puzzle: player.puzzle, clean: false, failed: true });
    }
    if (mode.abandon) mode.abandon();
  }

  // --- ciclo de puzzles --------------------------------------------------

  function nextPuzzle() {
    var puzzle = mode.next();
    if (!puzzle) {
      if (mode.onExhausted) { mode.onExhausted(); return; }
      var summary = mode.finish ? mode.finish() : { reason: "sin-puzzles" };
      finish(summary, summary.headline);
      return;
    }
    player.load(puzzle);
  }

  function onPuzzleLoad(puzzle, color) {
    planFor = null;
    counted = false;
    timedOut = false;
    forgetWhy();
    lastOutcome = {};
    stopHints();
    hintPly = -1;
    board.setArrows(null);
    board.setGuide(null);
    setStatus(mode.loadText ? mode.loadText(puzzle, color)
      : (color === "w" ? "Juegan las blancas" : "Juegan las negras"), "turn " + color);
    renderActions("playing");
    if (mode.puzzleSeconds) startPuzzleClock(mode.puzzleSeconds);
    renderHud();
  }

  /** Aprender: marca en el tablero la jugada que toca y la dice. */
  function onTurn(ply) {
    // Tras una jugada equivocada el turno se devuelve al jugador y esto se
    // llama otra vez para la MISMA jugada: la cuenta de las pistas no debe
    // volver a empezar, o cada fallo regalaría tiempo.
    if (ply !== hintPly) { hintPly = ply; startHints(); }
    if (!mode.guided) {
      // de memoria: se avisa de que toca, sin decir qué
      if (mode.hintAfter) setStatus(mode.turnText || "Te toca", "turn " + (player.puzzle.playerFirst ? "w" : "b"));
      return;
    }
    var uci = player.puzzle.moves[ply];
    board.setGuide([uci.slice(0, 2), uci.slice(2, 4)]);
    setStatus("Te toca: " + window.Notation.san(player.puzzle.line.moves[ply]),
      "turn " + (player.puzzle.playerFirst ? "w" : "b"));
  }

  /**
   * Pistas por tiempo (aprender, de memoria). La cuenta empieza cuando le
   * toca mover al jugador: a los `mode.hintAfter[0]` segundos empieza a
   * parpadear la pieza y a los `[1]` también el destino, a contratiempo. No
   * dejan de parpadear hasta que se hace la jugada, y nada reinicia la
   * cuenta: ni tocar una pieza ni equivocarse.
   */
  function startHints() {
    stopHints();
    var after = mode.hintAfter;
    if (!after) return;
    hintTimers.push(window.setTimeout(function () { hintLevel = 1; showHint(); }, after[0] * 1000));
    hintTimers.push(window.setTimeout(function () { hintLevel = 2; showHint(); }, after[1] * 1000));
  }

  function stopHints() {
    hintTimers.forEach(function (t) { window.clearTimeout(t); });
    hintTimers = [];
    hintLevel = 0;
    if (player) player.holdHint(false);
  }

  /** Pinta la pista que toque; mirando jugadas anteriores se esconde, porque
   *  las casillas son las de la posición actual. */
  function showHint() {
    if (!player) return;
    player.holdHint(hintLevel > 0 && player.atLive, hintLevel > 1);
  }

  function onMovePlayed(move, game) {
    stopHints();
    if (!window.Store.settings.sound) return;
    if (game.in_check()) window.Sound.check();
    else if (move.captured) window.Sound.capture();
    else window.Sound.move();
  }

  function onWrong(uci, before) {
    if (window.Store.settings.sound) window.Sound.wrong();
    if (mode.allowRetry) {
      setStatus("No es esa. Prueba otra vez.", "bad");
      // en las aperturas la jugada puede ser buena, solo que no es la del repertorio
      if (!player.puzzle.line && window.Engine.available) {
        prepareWhy(uci, before);
        renderActions("playing");
      }
      return;
    }
    setStatus("Fallo. Podrás repasarlo al terminar.", "bad");
    player.fail();
  }

  // --- por qué no era esa --------------------------------------------------

  /** Se calcula nada más fallar: cuando se pulse el botón ya estará listo. */
  function prepareWhy(uci, before) {
    forgetWhy();
    var game = new window.Chess(before);
    window.Explain.uciMove(game, uci);
    var mine = why = { before: before, uci: uci, over: game.game_over() };
    if (mine.over) return;
    mine.task = window.Engine.analyse(game.fen(), { depth: 17, movetime: 1200 });
    mine.task.promise.then(function (res) {
      mine.done = true;
      mine.res = res;
      if (mine.wanted && mine === why) showWhy();
    });
  }

  function forgetWhy() {
    if (why && why.task) why.task.cancel();
    if (showing) showing.forEach(window.clearTimeout);
    why = null;
    showing = null;
  }

  /** Enseña en el tablero la respuesta que castiga la jugada equivocada. No
   *  destapa la solución: solo por qué lo que se ha intentado no vale. */
  function showWhy() {
    if (!why || showing) return;
    if (!why.done && !why.over) { why.wanted = true; setStatus("Pensando…", ""); return; }
    var told = why.over ? { text: "Es tablas: el rival se queda sin jugadas.", moves: [] }
      : why.res && why.res.lines.length ? window.Explain.why(why.before, why.uci, why.res.lines[0]) : null;
    if (!told) { setStatus("No se ha podido analizar esa jugada.", "meh"); return; }

    stopHints();
    showing = [];
    player.suspend(true);
    board.setArrows(null);
    setOff(els.back, true);
    setOff(els.fwd, true);
    var game = new window.Chess(why.before);
    var first = window.Explain.uciMove(new window.Chess(why.before), why.uci);
    board.setPosition(why.before, {});
    setStatus(window.Explain.numbered(why.before, first.san) + " no funciona", "bad");
    els.info.innerHTML = '<p class="why-text">' + told.text + "</p>";
    [why.uci].concat(told.moves).forEach(function (uci, i) {
      showing.push(window.setTimeout(function () {
        var m = window.Explain.uciMove(game, uci);
        if (!m) return;
        board.setPosition(game.fen(), { animate: [m.from, m.to], lastMove: [m.from, m.to] });
        if (m.captured) window.Sound.capture(); else window.Sound.move();
      }, 350 + i * 850));
    });
    els.actions.innerHTML = '<button class="btn primary wide">Volver al puzzle</button>';
    els.actions.firstChild.addEventListener("click", function () {
      showing.forEach(window.clearTimeout);
      showing = null;
      els.info.innerHTML = "";
      player.suspend(false);
      renderMoves(player.line, player.viewIndex);
      setStatus("Prueba otra vez.", "turn " + board.orientation);
      renderActions("playing");
    });
  }

  /** Abre el análisis encima: al cerrarlo, la sesión sigue donde estaba. */
  function openAnalysis() {
    var line = player.line;
    window.Analysis.start(null, {
      title: "Análisis", sub: "Puzzle " + (player.puzzle.rating || ""), fen: line[0].fen,
      moves: line.slice(1).map(function (n) { return n.uci; }),
      at: player.puzzle.playerFirst ? 0 : 1, orientation: board.orientation,
      onExit: window.Analysis.close
    }, true);
  }

  function onSolved(res) {
    stopPuzzleClock();
    if (window.Store.settings.sound) {
      if (res.mate) window.Sound.win(); else window.Sound.right();
    }
    stopHints();
    forgetWhy();
    counted = true;
    var outcome = mode.result(res) || {};
    lastOutcome = outcome;
    renderHud();

    if (outcome.over) { finish(mode.finish ? mode.finish() : {}); return; }

    if (outcome.text) {
      setStatus(outcome.text, res.clean ? "good" : "meh");
    } else if (res.clean) {
      setStatus(deltaText(res.mate ? "¡Jaque mate!" : "¡Resuelto!", outcome.delta), "good");
    } else {
      setStatus(deltaText(res.mate
        ? "Jaque mate, pero con ayuda."
        : "Resuelto, pero con ayuda.", outcome.delta), "meh");
    }

    if (mode.autoNext) {
      // tras un mate, un respiro para ver caer al rey; contra el reloj no, que cuesta tiempo
      pending = window.setTimeout(nextPuzzle, res.mate && !mode.timed ? 1600 : 1000);
    } else {
      renderActions("solved", res.puzzle);
    }
  }

  /** Tras enseñar la solución: cuenta el fallo y sigue. */
  function onRevealed(puzzle) {
    stopPuzzleClock();
    counted = true;
    var outcome = mode.result({ puzzle: puzzle, clean: false, failed: true, timeout: timedOut }) || {};
    lastOutcome = outcome;
    renderHud();
    if (outcome.over) { finish(mode.finish ? mode.finish() : {}); return; }
    if (mode.autoNext) {
      pending = window.setTimeout(nextPuzzle, 500);
    } else {
      setStatus("Esta era la solución.", "bad");
      renderActions("solved", puzzle);
    }
  }

  function deltaText(base, delta) {
    if (delta === undefined || delta === null || !mode.affectsRating) return base;
    return base + "  " + (delta >= 0 ? "+" : "") + delta;
  }

  /**
   * Notación de lo jugado, con la numeración real de la partida: el puzzle
   * empieza a media partida, así que el número sale del FEN y no de cero.
   * Cada jugada es pulsable para saltar a esa posición.
   */
  function renderMoves(line, viewAt) {
    var info = player.startInfo;
    var html = "";

    for (var i = 1; i < line.length; i++) {
      var ply = (i - 1) + (info.side === "b" ? 1 : 0);
      var white = ply % 2 === 0;
      var number = info.number + Math.floor(ply / 2);

      // el número solo delante de las blancas; si el puzzle arranca con negras,
      // la primera jugada se escribe "23…" como es costumbre
      if (white) html += '<span class="mv-num">' + number + ".</span>";
      else if (i === 1) html += '<span class="mv-num">' + number + "…</span>";

      html += '<button class="mv' + (i === viewAt ? " on" : "") + '" ' +
        'data-ply="' + i + '">' + window.Notation.san(line[i].san) + "</button>";
    }

    // vacío mientras no hay jugadas: son 400 ms y un texto ahí solo parpadea
    els.moves.innerHTML = html;
    if (mode.noteAt) els.info.textContent = window.Notation.text(mode.noteAt(player.puzzle, viewAt - 1));
    if (mode.guided) board.setGuide(null);
    showPlan(viewAt === line.length - 1);
    showHint();
    // Sin el atributo `disabled`: iOS trata los toques rápidos sobre un botón
    // desactivado como un doble toque sobre contenido "muerto" e intenta
    // ampliar, y como el zoom está bloqueado el tablero da un tirón arriba y
    // abajo. Así el botón sigue recibiendo el toque (goTo ya no hace nada
    // en los extremos).
    setOff(els.back, viewAt <= 0);
    setOff(els.fwd, viewAt >= line.length - 1);
    // mientras se mira atrás, la flecha de volver se destaca
    els.movebar.classList.toggle("browsing", viewAt < line.length - 1);

    var actual = els.moves.querySelector(".mv.on");
    if (actual) {
      // se centra a mano para no arrastrar el desplazamiento de la página
      els.moves.scrollLeft =
        actual.offsetLeft - els.moves.clientWidth / 2 + actual.offsetWidth / 2;
    }
  }

  /**
   * Aperturas: al terminar una línea, las flechas numeradas del plan que
   * sigue. Solo sobre la posición final: al retroceder con las flechas de
   * jugadas se quitan, porque están pensadas para esa posición.
   */
  function showPlan(atEnd) {
    var arrows = planFor && atEnd ? window.Openings.planArrows(planFor.line) : [];
    board.setArrows(arrows);
    // aprendiendo, la caja es la nota de la jugada: la leyenda va detrás
    if (arrows.length && mode.noteAt) els.info.insertAdjacentHTML("beforeend", arrowLegend(arrows));
  }

  /** Qué significa cada color, solo de los que salen en estas flechas. */
  function arrowLegend(arrows) {
    var names = { own: "tu plan", attack: "presión", opp: "rival" };
    var html = "";
    ["own", "attack", "opp"].forEach(function (kind) {
      if (arrows.some(function (a) { return a.kind === kind; })) {
        html += '<span class="' + kind + '"><i></i>' + names[kind] + "</span>";
      }
    });
    return '<p class="arrow-legend">' + html + "</p>";
  }

  function setOff(btn, off) {
    btn.classList.toggle("off", off);
    btn.setAttribute("aria-disabled", off ? "true" : "false");
  }

  // --- marcador y controles ---------------------------------------------

  function renderHud() {
    if (mode.hudHtml) { els.hud.innerHTML = mode.hudHtml(); return; }
    var items = mode.hud ? mode.hud() : [];
    if (mode.timed) {
      items = [{ label: "Tiempo", value: formatTime(secondsLeft), danger: secondsLeft <= 15 }]
        .concat(items);
    }
    if (mode.puzzleSeconds) {
      items = items.concat([{ label: "Puzzle", value: String(puzzleSecondsLeft), danger: puzzleSecondsLeft <= 10 }]);
    }
    els.hud.innerHTML = items.map(function (item) {
      // value y trend van en la misma fila (no una tercera línea apilada):
      // si no, el marcador crece en alto en cuanto sale el trend y empuja
      // el tablero hacia abajo justo al resolver.
      return '<div class="hud-item' + (item.danger ? " danger" : "") + '">' +
        '<span class="hud-label">' + item.label + "</span>" +
        '<span class="hud-value-row">' +
          '<span class="hud-value">' + item.value + "</span>" +
          (item.trend ? '<span class="hud-trend ' + (item.trend >= 0 ? "up" : "down") + '">' +
            (item.trend >= 0 ? "+" : "") + item.trend + "</span>" : "") +
        "</span></div>";
    }).join("");
  }

  function renderActions(phase, puzzle) {
    var html = "";
    if (phase === "playing") {
      if (mode.guided) {
        // aprendiendo: la jugada ya está marcada en el tablero
      } else if (mode.playingNote) {
        html += '<span class="hint-note">' + mode.playingNote + "</span>";
      } else if (mode.allowHint) {
        html += '<button class="btn ghost" data-act="hint">Pista</button>';
        if (why) html += '<button class="btn ghost why" data-act="why">¿Por qué no?</button>';
        html += '<button class="btn ghost" data-act="solution">' + (why ? "Solución" : "Ver solución") + "</button>";
      } else {
        html += '<span class="hint-note">Sin ayudas en este modo</span>';
      }
    } else if (phase === "solved") {
      if (window.Engine.available && !lastOutcome.nextLabel) {
        html += puzzle.line
          ? '<button class="btn ghost" data-act="playon">Jugar desde aquí</button>'
          : '<button class="btn ghost" data-act="analyse">Analizar</button>';
      }
      html += '<button class="btn primary" data-act="next">' +
        (lastOutcome.nextLabel || "Siguiente") + "</button>";
    }
    els.actions.innerHTML = html;

    if (mode.noteAt) { /* aprendiendo: la caja es de las notas, la rellena renderMoves */ }
    else if (phase === "solved" && puzzle) renderPuzzleInfo(puzzle);
    else els.info.innerHTML = "";

    // el plan y sus flechas, al terminar del todo: no entre pasada y pasada
    if (phase === "solved" && puzzle && puzzle.line && lastOutcome.plan !== false) {
      planFor = puzzle;
      showPlan(player.atLive);
    }

    els.actions.querySelectorAll("[data-act]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var act = btn.getAttribute("data-act");
        if (act === "hint") { player.hint(); setStatus("Mueve esa pieza.", "meh"); }
        if (act === "why") { showWhy(); }
        if (act === "analyse") { openAnalysis(); }
        if (act === "playon") { window.Games.setupFrom(window.Games.fromLine(player.puzzle)); }
        if (act === "solution") { forgetWhy(); player.reveal(); }
        if (act === "next") { nextPuzzle(); }
      });
    });
  }

  /** Al resolver, se muestran los motivos del puzzle: es donde se aprende. */
  function renderPuzzleInfo(puzzle) {
    if (puzzle.line) {
      // aperturas: el nombre de la variante recién jugada, para asociarlo, y
      // la nota de la última jugada, que cuenta los planes que siguen
      var plan = puzzle.line.notes[puzzle.line.moves.length - 1];
      els.info.innerHTML =
        '<div class="chips"><span class="chip">' + puzzle.line.name + "</span>" +
        '<span class="chip muted">' + puzzle.opening.name + "</span></div>" +
        (plan ? '<p class="line-plan">' + window.Notation.text(plan) + "</p>" : "") +
        arrowLegend(window.Openings.planArrows(puzzle.line));
      return;
    }
    if (puzzle.from) {
      els.info.innerHTML = '<div class="chips"><span class="chip">' +
        window.App.ui.esc(puzzle.from) + "</span></div>";
      tellSolution(puzzle);
      return;
    }
    var interesting = window.THEMES.ranked(puzzle.themes).slice(0, 3);
    if (!interesting.length) return;

    els.info.innerHTML =
      '<div class="chips">' + interesting.map(function (t) {
        return '<span class="chip">' + window.THEMES.name(t) + "</span>";
      }).join("") + '<span class="chip muted">' + puzzle.rating + "</span></div>" +
      '<p class="theme-desc">' + window.THEMES.desc(interesting[0]) + "</p>";
    tellSolution(puzzle);
  }

  /** Encima de la definición del motivo, por qué funciona en ESTA posición. El
   *  motor sigue la línea un poco más, para no contar piezas que se recuperan. */
  function tellSolution(puzzle) {
    var show = function (told) {
      if (!told || !player || player.puzzle !== puzzle || !player.solved || !els.info.isConnected) return false;
      var chips = els.info.querySelector(".chips");
      if (!chips || els.info.querySelector(".why-text")) return false;
      chips.insertAdjacentHTML("afterend", '<p class="why-text">' + told.text + "</p>");
      return true;
    };
    var game = new window.Chess(puzzle.fen);
    puzzle.moves.forEach(function (uci) { window.Explain.uciMove(game, uci); });
    if (game.game_over() || !window.Engine.available) { show(window.Explain.solution(puzzle, null)); return; }
    window.Engine.analyse(game.fen(), { depth: 14, movetime: 500 }).promise.then(function (res) {
      show(window.Explain.solution(puzzle, res && res.lines[0]));
    });
  }

  function setStatus(text, kind) {
    els.status.textContent = text;
    els.status.className = "status " + (kind || "");
  }

  // --- reloj -------------------------------------------------------------

  function startClock(seconds) {
    secondsLeft = seconds;
    clock = window.setInterval(function () {
      secondsLeft--;
      if (secondsLeft <= 5 && secondsLeft > 0 && window.Store.settings.sound) window.Sound.tick();
      renderHud();
      if (secondsLeft <= 0) {
        window.clearInterval(clock);
        clock = null;
        player.stop();
        finish(mode.finish ? mode.finish() : {}, "Se acabó el tiempo");
      }
    }, 1000);
  }

  function formatTime(total) {
    var m = Math.floor(total / 60), s = total % 60;
    return m + ":" + String(s).padStart(2, "0");
  }

  /** Cuenta atrás por puzzle (contrarreloj): si se agota, se da por fallado
   *  igual que una jugada equivocada, sin destapar la solución. */
  function startPuzzleClock(seconds) {
    stopPuzzleClock();
    puzzleSecondsLeft = seconds;
    puzzleClock = window.setInterval(function () {
      puzzleSecondsLeft--;
      renderHud();
      if (puzzleSecondsLeft <= 0) {
        stopPuzzleClock();
        timedOut = !player.failedHere;
        player.fail();
      }
    }, 1000);
  }

  function stopPuzzleClock() {
    if (puzzleClock) { window.clearInterval(puzzleClock); puzzleClock = null; }
  }

  // --- fin de partida ----------------------------------------------------

  function finish(summary, headline) {
    if (over) return;
    over = true;
    stopHints();
    if (clock) { window.clearInterval(clock); clock = null; }
    if (pending) { window.clearTimeout(pending); pending = null; }
    player.stop();
    board.setInteractive(false);

    if (window.Store.settings.sound) {
      // sin vidas en juego (aperturas) llegar al final es haber terminado, no perder
      if (summary.record || !mode.lives) window.Sound.win(); else window.Sound.lose();
    }
    window.Store.save();

    var rows = (summary.rows || []).slice();
    if (summary.bestStreak) rows.push(["Racha más larga", summary.bestStreak]);
    if (summary.hardest) rows.push(["Problema más difícil resuelto", summary.hardest]);
    if (summary.avgSeconds) rows.push(["Tiempo medio por problema", formatTime(summary.avgSeconds)]);
    if (summary.best !== undefined) rows.push(["Tu récord", summary.best]);

    // Puesto de esta partida entre las tuyas (no hay servidor: el ranking
    // es contra ti mismo)
    var rank = summary.rank;
    var rankHtml = rank
      ? '<div class="rank-strip">' + [["Hoy", rank.day], ["Esta semana", rank.week],
          ["Todo el tiempo", rank.all]].map(function (r) {
            return "<div><span>" + r[0] + "</span><b>#" + r[1] + "</b></div>";
          }).join("") + "</div>"
      : "";

    els.gameover.hidden = false;
    els.gameover.innerHTML =
      '<div class="gameover-card">' +
        (summary.record ? '<div class="record-badge">¡Récord nuevo!</div>' : "") +
        "<h2>" + (headline || "Fin de la partida") + "</h2>" +
        (summary.score !== undefined ? '<div class="big-score">' + summary.score + "</div>" : "") +
        rankHtml +
        '<dl class="summary">' + rows.map(function (r) {
          return "<dt>" + r[0] + "</dt><dd>" + r[1] + "</dd>";
        }).join("") + "</dl>" +
        (summary.detailHtml || "") +
        '<div class="gameover-actions">' +
          '<button class="btn primary wide" data-act="again">Otra vez</button>' +
          (summary.review
            ? '<button class="btn ghost wide" data-act="review">Revisar los ' +
              summary.review + " puzzles</button>"
            : "") +
          '<button class="btn ghost wide" data-act="home">Volver al inicio</button>' +
        "</div>" +
      "</div>";

    els.gameover.querySelector('[data-act="again"]').addEventListener("click", function () {
      window.App.replay();
    });
    els.gameover.querySelector('[data-act="home"]').addEventListener("click", function () {
      window.location.hash = "#/";
    });
    Array.prototype.forEach.call(els.gameover.querySelectorAll("[data-go]"), function (el) {
      el.addEventListener("click", function () { window.location.hash = el.getAttribute("data-go"); });
    });
    var revisar = els.gameover.querySelector('[data-act="review"]');
    if (revisar) {
      revisar.addEventListener("click", function () { window.location.hash = "#/revision"; });
    }
  }

  return {
    start: start,
    stop: stop,
    /** Puzzle en curso. Útil para depurar desde la consola. */
    get puzzle() { return player ? player.puzzle : null; }
  };
})();
