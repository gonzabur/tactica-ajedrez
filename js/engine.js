/**
 * Motor de ajedrez: Stockfish 10 en WebAssembly, dentro de un Worker para que
 * pensar no congele el tablero. Se arranca la primera vez que hace falta, no
 * al abrir la app.
 *
 * Es un solo motor para todos, así que los encargos van en cola. Quien pida un
 * análisis largo debe cancelarlo al dejar de necesitarlo.
 *
 * En dist/ (la app en un fichero) no hay carpeta de la que leerlo: ahí
 * tools/build_single.py lo deja incrustado en window.ENGINE_INLINE.
 */
window.Engine = (function () {
  var PATH = "vendor/stockfish/";
  var START_TIMEOUT = 20000;   // con mala cobertura el .wasm puede tardar

  var worker = null;
  var broken = false;
  var alive = false;      // ya ha contestado alguna vez
  var queue = [];
  var job = null;
  var deadline = null;
  var crashes = 0;        // seguidas, sin un solo análisis bueno entre medias

  function makeWorker() {
    var inline = window.ENGINE_INLINE;
    if (!inline) return new Worker(PATH + "stockfish.wasm.js");
    // el script pisa su propio `Module`, así que el binario se le pasa por otra vía
    var js = inline.js.replace("Module.wasmBinary&&(wasmBinary=Module.wasmBinary)",
      "wasmBinary=self.ENGINE_WASM");
    var head = 'self.ENGINE_WASM=Uint8Array.from(atob("' + inline.wasm +
      '"),function(c){return c.charCodeAt(0)});';
    return new Worker(URL.createObjectURL(new Blob([head + js], { type: "text/javascript" })));
  }

  function boot() {
    if (worker || broken) return;
    try { worker = makeWorker(); } catch (e) { fail(); return; }
    worker.onerror = crash;
    worker.onmessage = onLine;
    send("uci");
    send("setoption name Contempt value 0");   // si no, infla la nota de quien mueve
  }

  function send(cmd) { worker.postMessage(cmd); }

  /** El motor se ha caído o no contesta: se arranca otro y se repite el encargo
   *  una vez. Si vuelve a caer, ese encargo se da por imposible y se sigue. */
  function crash() {
    window.clearTimeout(deadline);
    if (worker) { worker.terminate(); worker = null; }
    alive = false;
    if (++crashes > 3) { fail(); return; }
    var j = job;
    job = null;
    if (j) {
      if (j.cancelled || j.retried) j.resolve(null);
      else { j.retried = true; j.lines = []; j.depth = 0; queue.unshift(j); }
    }
    if (queue.length) { boot(); pump(); }
  }

  /** Sin motor la app sigue: quien espere un análisis recibe null. */
  function fail() {
    broken = true;
    if (worker) { worker.terminate(); worker = null; }
    var pending = (job ? [job] : []).concat(queue);
    job = null;
    queue = [];
    pending.forEach(function (j) { j.resolve(null); });
  }

  function onLine(ev) {
    var text = String(ev.data);
    alive = true;
    if (!job) return;
    if (text.indexOf("bestmove") === 0) {
      var done = job;
      job = null;
      crashes = 0;
      window.clearTimeout(deadline);
      done.resolve(done.cancelled ? null : result(done));
      pump();
      return;
    }
    if (job.cancelled || text.indexOf("info depth") !== 0) return;
    var line = parseInfo(text);
    if (!line) return;
    job.lines[line.rank - 1] = line;
    job.depth = line.depth;
    if (job.onInfo && line.rank === Math.min(job.multipv, job.lines.length)) job.onInfo(result(job));
  }

  function parseInfo(text) {
    var m = /^info depth (\d+) .*?multipv (\d+) score (cp|mate) (-?\d+) (?!lowerbound|upperbound).*? pv (.+)$/.exec(text);
    if (!m) return null;
    return {
      depth: +m[1], rank: +m[2],
      cp: m[3] === "cp" ? +m[4] : null,
      mate: m[3] === "mate" ? +m[4] : null,
      pv: m[5].trim().split(" ")
    };
  }

  function result(j) { return { depth: j.depth, lines: j.lines.filter(Boolean) }; }

  function pump() {
    if (job || !queue.length || !worker) return;
    job = queue.shift();
    deadline = window.setTimeout(crash, (alive ? 0 : START_TIMEOUT) + (job.movetime || 10000) + 8000);
    // sin restos de otros análisis, la misma posición da siempre la misma nota
    if (job.fresh) send("setoption name Clear Hash");
    send("setoption name MultiPV value " + job.multipv);
    send("position fen " + job.fen);
    send("go depth " + job.maxDepth + (job.movetime ? " movetime " + job.movetime : ""));
  }

  /**
   * Analiza una posición. Devuelve { promise, cancel }; la promesa da
   * { depth, lines: [{ cp | mate, pv }] }, de mejor a peor y desde el punto de
   * vista de quien mueve, o null si se cancela o no hay motor.
   */
  function analyse(fen, opts) {
    opts = opts || {};
    var j = {
      fen: fen, multipv: opts.multipv || 1, maxDepth: opts.depth || 16,
      movetime: opts.movetime || 0, fresh: opts.fresh, onInfo: opts.onInfo, lines: [], depth: 0
    };
    var promise = new Promise(function (resolve) { j.resolve = resolve; });
    boot();
    if (broken) j.resolve(null);
    else { queue.push(j); pump(); }

    return {
      promise: promise,
      cancel: function () {
        if (j.cancelled) return;
        j.cancelled = true;
        var at = queue.indexOf(j);
        if (at >= 0) { queue.splice(at, 1); j.resolve(null); }
        else if (job === j) send("stop");
      }
    };
  }

  // --- notas ------------------------------------------------------------

  /** Una línea reducida a centipeones; los mates, por encima de todo lo demás. */
  function score(line) {
    if (line.mate === null) return Math.max(-9000, Math.min(9000, line.cp));
    return line.mate > 0 ? 10000 - line.mate : -10000 - line.mate;
  }

  /** Probabilidad de ganar (0-100) para una nota. La curva es la de Lichess:
   *  así perder un peón con +9 no pesa lo mismo que perderlo en igualdad. */
  function winPct(cp) {
    var c = Math.max(-1000, Math.min(1000, cp));
    return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * c)) - 1);
  }

  /** "+1,4", "−0,3", "M3" para una nota de score(). */
  function label(cp) {
    if (Math.abs(cp) > 9500) return (cp < 0 ? "−" : "") + "M" + (10000 - Math.abs(cp));
    return (cp < 0 ? "−" : "+") + (Math.abs(cp) / 100).toFixed(1).replace(".", ",");
  }

  // --- el rival -----------------------------------------------------------

  /**
   * Niveles. Limitar solo la profundidad da un rival raro: no ve una combinación
   * pero nunca se equivoca en lo demás. Aquí se calculan varias jugadas y se
   * elige al azar entre las razonables: `loose` son los centipeones que está
   * dispuesto a dejarse y `slip` la probabilidad de jugar lo primero que ve.
   */
  var LEVELS = [
    { name: "Principiante", desc: "Se deja piezas a menudo", depth: 1, loose: 220, slip: .25 },
    { name: "Aprendiz",     desc: "Ve lo inmediato, y no siempre", depth: 2, loose: 140, slip: .14 },
    { name: "Aficionado",   desc: "Castiga las piezas colgadas", depth: 2, loose: 95, slip: .07 },
    { name: "Escolar",      desc: "Ve tácticas de dos jugadas", depth: 3, loose: 70, slip: .04 },
    { name: "Club",         desc: "Sólido, con algún despiste", depth: 4, loose: 45, slip: .02 },
    { name: "Torneo",       desc: "Rara vez perdona", depth: 6, loose: 28, slip: 0 },
    { name: "Maestro",      desc: "Calcula mucho más que tú", depth: 9, loose: 12, slip: 0 },
    { name: "Sin piedad",   desc: "Todo lo que da el motor", depth: 18, loose: 0, slip: 0 }
  ];

  /** Jugada (uci) del rival de ese nivel; { promise, cancel }. */
  function reply(fen, level) {
    var L = LEVELS[level];
    var task = analyse(fen, { depth: L.depth, movetime: 1500, multipv: L.loose ? 8 : 1 });
    return {
      cancel: task.cancel,
      promise: task.promise.then(function (res) {
        if (!res || !res.lines.length) return null;
        if (Math.random() < L.slip) {
          var legal = new window.Chess(fen).moves({ verbose: true });
          var m = legal[Math.floor(Math.random() * legal.length)];
          return m.from + m.to + (m.promotion || "");
        }
        return pickLoose(res.lines, L.loose);
      })
    };
  }

  function pickLoose(lines, loose) {
    if (!loose) return lines[0].pv[0];
    var best = score(lines[0]);
    var weights = lines.map(function (l) { return Math.exp((score(l) - best) / loose); });
    var r = Math.random() * weights.reduce(function (a, b) { return a + b; }, 0);
    for (var i = 0; i < lines.length; i++) { r -= weights[i]; if (r <= 0) return lines[i].pv[0]; }
    return lines[0].pv[0];
  }

  return {
    analyse: analyse, reply: reply, levels: LEVELS,
    score: score, winPct: winPct, label: label,
    get available() { return !broken && typeof Worker === "function" && typeof WebAssembly === "object"; }
  };
})();
