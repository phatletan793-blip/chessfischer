import { Chess } from '../vendor/chess.js';

/**
 * "Thử nước đi" — a chess.com-style analysis board layered on top of the
 * review board.
 *
 * The app itself is a review tool: the board only ever shows positions that
 * come out of a finished analysis, so nothing on it is draggable. This module
 * puts an interactive board on the same squares, reads the position the review
 * is currently showing, plays legal moves locally with chess.js and asks the
 * bundled Komodo worker for a multi-line evaluation after every move. Each
 * move is graded the way chess.com grades one, and the grade lands on the
 * square and in the move list.
 */

const WHITE = 'w';
const BLACK = 'b';
const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

const GLYPHS = {
  wK: '♔', wQ: '♕', wR: '♖', wB: '♗', wN: '♘', wP: '♙',
  bK: '♚', bQ: '♛', bR: '♜', bB: '♝', bN: '♞', bP: '♟',
};

const SEARCH_DEPTH = 12;
const MULTIPV = 3;

/* ------------------------------------------------------------------ */
/* move grading                                                       */
/* ------------------------------------------------------------------ */

const GRADE = {
  best: { icon: '★', color: '#81b64c', label: { vi: 'Nước tốt nhất', en: 'Best', fr: 'Meilleur' } },
  excellent: { icon: '✓', color: '#81b64c', label: { vi: 'Xuất sắc', en: 'Excellent', fr: 'Excellent' } },
  good: { icon: '●', color: '#95bb4a', label: { vi: 'Tốt', en: 'Good', fr: 'Bon' } },
  book: { icon: '📖', color: '#a88865', label: { vi: 'Khai cuộc', en: 'Book', fr: 'Théorie' } },
  inaccuracy: { icon: '?!', color: '#f7c631', label: { vi: 'Thiếu chính xác', en: 'Inaccuracy', fr: 'Imprécision' } },
  mistake: { icon: '?', color: '#ffa459', label: { vi: 'Sai lầm', en: 'Mistake', fr: 'Erreur' } },
  blunder: { icon: '??', color: '#fa412d', label: { vi: 'Sai nghiêm trọng', en: 'Blunder', fr: 'Gaffe' } },
};

/** chess.com's win-probability curve: centipawns -> 0..100. */
function winPercent(cp) {
  const bounded = Math.max(-1500, Math.min(1500, cp));
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * bounded)) - 1);
}

function cpOf(result) {
  if (!result) return null;
  if (typeof result.mate === 'number') return result.mate > 0 ? 1200 : -1200;
  return typeof result.cp === 'number' ? Math.round(result.cp * 100) : null;
}

/**
 * Grades a move the way chess.com does: both evaluations are converted to the
 * mover's point of view, then to win probability. Note the sign flip — the
 * score after the move belongs to the opponent, who is to move next.
 */
function classify(playedUci, bestUci, beforeCp, afterCp, mover) {
  if (beforeCp == null || afterCp == null) return 'good';
  const sign = mover === WHITE ? 1 : -1;
  const before = winPercent(beforeCp * sign);
  const after = winPercent(afterCp * -sign);
  const loss = (before - after) / 100;
  if (bestUci && playedUci && playedUci.slice(0, 4) === bestUci.slice(0, 4)) return 'best';
  if (loss < 0.02) return 'excellent';
  if (loss < 0.05) return 'good';
  if (loss < 0.1) return 'inaccuracy';
  if (loss < 0.2) return 'mistake';
  return 'blunder';
}

/* ------------------------------------------------------------------ */
/* copy                                                               */
/* ------------------------------------------------------------------ */

const COPY = {
  vi: {
    reset: 'Về vị trí đang xem',
    waiting: 'Đang tính…',
    best: 'Nước tốt nhất',
    lines: 'Gợi ý của engine',
    moves: 'Các nước đã thử',
    empty: 'Đi một nước để engine chấm điểm',
    start: 'Bắt đầu từ vị trí đang xem',
  },
  en: {
    reset: 'Back to the position',
    waiting: 'Thinking…',
    best: 'Best move',
    lines: 'Engine lines',
    moves: 'Your moves',
    empty: 'Play a move to get it graded',
    start: 'Starts from the position on the board',
  },
  fr: {
    reset: 'Revenir à la position',
    waiting: 'Réflexion…',
    best: 'Meilleur coup',
    lines: 'Lignes du moteur',
    moves: 'Vos coups',
    empty: 'Jouez un coup pour le noter',
    start: 'Part de la position affichée',
  },
};

function currentLang() {
  const active = document.querySelector('.lang-switch button.active');
  const code = (active?.textContent || '').trim().toLowerCase();
  return COPY[code] ? code : 'vi';
}

/* ------------------------------------------------------------------ */
/* engine                                                             */
/* ------------------------------------------------------------------ */

class TryEngine {
  constructor() {
    this.worker = null;
    this.warmup = null;
    this.searching = false;
    this.next = null;
    this.running = false;
  }

  async ensure() {
    if (this.worker) {
      await this.warmup;
      return;
    }
    const worker = new Worker(new URL('../engine/torch.js', import.meta.url));
    // Plain UCI: the declarative analysis command ignores a bare FEN and
    // silently answers about the starting position.
    worker.postMessage('setoption name UseDeclarativePositionCommand value false');
    worker.postMessage('setoption name MultiPV value ' + MULTIPV);
    worker.postMessage('uci');
    this.worker = worker;
    this.warmup = new Promise((resolve) => setTimeout(resolve, 1800));
    await this.warmup;
  }

  terminate() {
    this.worker?.terminate();
    this.worker = null;
    this.warmup = null;
    this.searching = false;
    this.next?.resolve(null);
    this.next = null;
  }

  /**
   * One search at a time, one request kept. Scrubbing the review board fires a
   * new position every step; queueing them all would leave the panel minutes
   * behind the board, so a superseded request resolves null and is dropped.
   */
  evaluate(fen) {
    return new Promise((resolve) => {
      if (this.next) {
        this.next.resolve(null);
        this.next = null;
      }
      this.next = { fen, resolve };
      this.pump();
    });
  }

  async pump() {
    if (this.running) return;
    this.running = true;
    try {
      while (this.next) {
        const job = this.next;
        this.next = null;
        let result = null;
        try {
          result = await this.search(job.fen);
        } catch {
          result = null;
        }
        job.resolve(result);
      }
    } finally {
      this.running = false;
    }
  }

  async search(fen) {
    await this.ensure();
    const worker = this.worker;
    if (!worker) return null;

    return new Promise((resolve) => {
      const lines = new Map();
      let best = null;

      const snapshot = () => {
        const ordered = [...lines.values()].sort((a, b) => a.rank - b.rank);
        const top = ordered[0] || null;
        return {
          fen,
          cp: top ? top.cp : null,
          mate: top ? top.mate : null,
          best: best || (top ? top.pv[0] : null),
          lines: ordered,
        };
      };

      const finish = (value) => {
        clearTimeout(timer);
        worker.removeEventListener('message', onMessage);
        this.searching = false;
        resolve(value);
      };

      const timer = setTimeout(() => {
        if (this.searching && worker) worker.postMessage('stop');
        const snap = snapshot();
        finish(snap.lines.length ? snap : null);
      }, 30000);

      const onMessage = (event) => {
        const line = typeof event.data === 'string' ? event.data : '';
        if (!line) return;

        if (line.startsWith('info')) {
          const rankMatch = line.match(/multipv (\d+)/);
          const score = line.match(/score (cp|mate) (-?\d+)/);
          if (!score) return;
          const rank = rankMatch ? Number(rankMatch[1]) : 1;
          const pvMatch = line.match(/\spv (.+)$/);
          const entry = lines.get(rank) || { rank, cp: null, mate: null, pv: [] };
          if (score[1] === 'cp') {
            entry.cp = Number(score[2]) / 100;
            entry.mate = null;
          } else {
            entry.mate = Number(score[2]);
            entry.cp = null;
          }
          if (pvMatch) entry.pv = pvMatch[1].trim().split(/\s+/);
          lines.set(rank, entry);
          return;
        }

        if (line.startsWith('bestmove')) {
          best = line.split(/\s+/)[1] || null;
          const snap = snapshot();
          finish(snap.lines.length ? snap : null);
        }
      };

      worker.addEventListener('message', onMessage);
      if (this.searching) worker.postMessage('stop');
      worker.postMessage('position fen ' + fen);
      worker.postMessage('go depth ' + SEARCH_DEPTH);
      this.searching = true;
    });
  }
}

/* ------------------------------------------------------------------ */
/* state                                                              */
/* ------------------------------------------------------------------ */

const state = {
  reviewFen: null,
  game: null,
  evalTimer: null,
  line: [],
  history: [],
  badges: new Map(),
  selected: null,
  targets: new Map(),
  eval: null,
  busy: false,
  orientation: 'white',
  templates: new Map(),
  engine: new TryEngine(),
  evalToken: 0,
  ticker: null,
  observer: null,
};

let layer = null;
let arrowLayer = null;
let panel = null;
let statusRow = null;
let linesBox = null;
let movesBox = null;

/* ------------------------------------------------------------------ */
/* react bridge: the position the review is currently showing         */
/* ------------------------------------------------------------------ */

function boardOptions() {
  const board = document.getElementById('chessboard-board');
  if (!board) return null;
  const key = Object.keys(board).find((k) => k.startsWith('__reactFiber$'));
  if (!key) return null;
  let fiber = board[key];
  let guard = 0;
  while (fiber && guard < 60) {
    const options = fiber.memoizedProps?.options;
    if (options && typeof options.position === 'string' && options.position.includes('/')) return options;
    fiber = fiber.return;
    guard += 1;
  }
  return null;
}

function reviewFen() {
  const options = boardOptions();
  if (options?.position) {
    state.orientation = options.boardOrientation === 'black' ? 'black' : 'white';
    return options.position;
  }
  return START_FEN;
}

/* ------------------------------------------------------------------ */
/* piece art: clone whatever the app is already drawing               */
/* ------------------------------------------------------------------ */

function captureTemplates() {
  if (state.templates.size >= 12) return;
  document.querySelectorAll('[id^="chessboard-piece-"]').forEach((node) => {
    const code = node.dataset.piece;
    if (!code || state.templates.has(code)) return;
    const svg = node.querySelector('svg');
    if (svg) state.templates.set(code, svg.outerHTML);
  });
}

/* ------------------------------------------------------------------ */
/* styles                                                             */
/* ------------------------------------------------------------------ */

function ensureStyles() {
  if (document.getElementById('cf-try-styles')) return;
  const style = document.createElement('style');
  style.id = 'cf-try-styles';
  style.textContent = `
    .board-stage { position: relative; }
    .board-stage.cf-live [id^="chessboard-piece-"] { visibility: hidden; }
    .cf-try-layer {
      position: absolute;
      inset: 0;
      z-index: 6;
      display: grid;
      grid-template-columns: repeat(8, 1fr);
      grid-template-rows: repeat(8, 1fr);
      touch-action: none;
      user-select: none;
      border-radius: 8px;
      overflow: hidden;
    }
    .cf-try-layer .cf-cell {
      position: relative;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .cf-try-layer .cf-cell.cf-selected::after {
      content: '';
      position: absolute;
      inset: 0;
      background: rgba(129, 182, 76, 0.42);
    }
    .cf-try-layer .cf-cell.cf-last::after {
      content: '';
      position: absolute;
      inset: 0;
      background: rgba(255, 213, 79, 0.32);
    }
    .cf-try-layer .cf-dot {
      position: absolute;
      width: 28%;
      height: 28%;
      border-radius: 50%;
      background: rgba(20, 26, 18, 0.3);
      pointer-events: none;
    }
    .cf-try-layer .cf-dot.cf-capture {
      width: 86%;
      height: 86%;
      background: transparent;
      box-shadow: inset 0 0 0 6px rgba(20, 26, 18, 0.26);
    }
    .cf-try-layer .cf-piece {
      position: absolute;
      inset: 0;
      pointer-events: none;
      filter: drop-shadow(0 2px 2px rgba(0, 0, 0, 0.28));
    }
    .cf-try-layer .cf-piece svg { width: 100%; height: 100%; display: block; }
    .cf-try-layer .cf-arrows {
      position: absolute;
      inset: 0;
      pointer-events: none;
      z-index: 3;
    }
    .cf-try-layer .cf-grade {
      position: absolute;
      right: 3%;
      bottom: 3%;
      z-index: 4;
      min-width: 38%;
      height: 38%;
      padding: 0 4px;
      border-radius: 999px;
      display: flex;
      align-items: center;
      justify-content: center;
      font: 800 clamp(10px, 1.5vw, 15px)/1 'Be Vietnam Pro', system-ui, sans-serif;
      color: #fff;
      box-shadow: 0 2px 6px rgba(0, 0, 0, 0.35);
      pointer-events: none;
    }

    .cf-try-panel {
      position: fixed;
      z-index: 39;
      max-height: calc(100vh - 24px);
      overflow-y: auto;
      overscroll-behavior: contain;
      display: flex;
      flex-direction: column;
      gap: 8px;
      padding: 0;
      font: 500 12.5px/1.35 'Be Vietnam Pro', system-ui, sans-serif;
      color: #dfe5ea;
    }
    .cf-card {
      background: rgba(16, 20, 26, 0.94);
      border: 1px solid rgba(255, 255, 255, 0.1);
      border-radius: 12px;
      padding: 10px 12px;
      box-shadow: 0 12px 30px rgba(0, 0, 0, 0.42);
    }
    .cf-status {
      display: flex;
      align-items: center;
      gap: 10px;
      justify-content: space-between;
    }
    .cf-status b { color: #f6d98b; font-weight: 700; }
    .cf-status .cf-actions { display: flex; gap: 6px; }
    .cf-status button {
      border: 1px solid rgba(255, 255, 255, 0.16);
      background: rgba(255, 255, 255, 0.06);
      color: inherit;
      font: inherit;
      padding: 5px 9px;
      border-radius: 8px;
      cursor: pointer;
      white-space: nowrap;
    }
    .cf-status button:hover { background: rgba(255, 255, 255, 0.14); }
    .cf-title {
      font-size: 10.5px;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: #8b98a4;
      margin-bottom: 6px;
    }
    .cf-line {
      display: grid;
      grid-template-columns: 18px 1fr auto;
      gap: 8px;
      align-items: baseline;
      padding: 4px 0;
      border-top: 1px solid rgba(255, 255, 255, 0.06);
    }
    .cf-line:first-of-type { border-top: 0; }
    .cf-line .cf-rank { color: #7f8b96; font-weight: 700; }
    .cf-line .cf-san { color: #f1f4f6; font-weight: 700; }
    .cf-line .cf-pv { color: #9aa6b2; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .cf-line .cf-cp { font-variant-numeric: tabular-nums; font-weight: 700; }
    .cf-line.cf-top .cf-cp, .cf-line.cf-top .cf-san { color: #9fd66b; }

    .cf-try-panel[data-compact='true'] {
      left: 10px;
      right: 10px;
      top: auto;
      bottom: 10px;
      width: auto;
      max-height: 60vh;
    }
    .cf-try-panel[data-compact='true'] .cf-card:not(.cf-status) { display: none; }
    .cf-try-panel[data-compact='true'][data-open='true'] .cf-card:not(.cf-status) { display: block; }
    .cf-try-panel[data-compact='true'] .cf-status { cursor: pointer; }
    .cf-try-panel[data-compact='true'] .cf-actions button { font-size: 0; padding: 6px 10px; }
    .cf-try-panel[data-compact='true'] .cf-actions button::before { content: '↺'; font-size: 15px; line-height: 1; }
    .cf-try-panel[data-compact='true'] .cf-status::before {
      content: '▴';
      color: #8b98a4;
      font-size: 11px;
      margin-right: 2px;
    }
    .cf-try-panel[data-compact='true'][data-open='true'] .cf-status::before { content: '▾'; }

    .cf-moves { display: flex; flex-wrap: wrap; gap: 4px 6px; max-height: 132px; overflow-y: auto; }
    .cf-move {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 3px 7px;
      border-radius: 7px;
      background: rgba(255, 255, 255, 0.05);
      font-weight: 600;
    }
    .cf-move .cf-ind {
      width: 15px; height: 15px; border-radius: 50%;
      display: inline-flex; align-items: center; justify-content: center;
      font-size: 9px; font-weight: 800; color: #fff;
    }
    .cf-move .cf-num { color: #7f8b96; font-weight: 700; }
    .cf-empty { color: #8b98a4; }
  `;
  document.head.appendChild(style);
}

/* ------------------------------------------------------------------ */
/* board layer                                                        */
/* ------------------------------------------------------------------ */

function buildLayer(stage) {
  if (!stage) return;
  if (layer && layer.isConnected) return;
  if (layer) layer.remove();

  layer = document.createElement('div');
  layer.className = 'cf-try-layer';
  for (let i = 0; i < 64; i += 1) {
    const cell = document.createElement('div');
    cell.className = 'cf-cell';
    layer.appendChild(cell);
  }

  arrowLayer = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  arrowLayer.setAttribute('class', 'cf-arrows');
  arrowLayer.setAttribute('viewBox', '0 0 800 800');
  arrowLayer.setAttribute('preserveAspectRatio', 'none');
  layer.appendChild(arrowLayer);

  stage.classList.add('cf-live');
  stage.appendChild(layer);
  layer.addEventListener('pointerdown', onPointerDown);
  // The review board sits underneath; its own click handlers must not fire.
  layer.addEventListener('click', (event) => event.stopPropagation());
}

function squareOrder() {
  const cells = [];
  if (state.orientation === 'black') {
    for (let rank = 1; rank <= 8; rank += 1) {
      for (let file = 7; file >= 0; file -= 1) cells.push(FILES[file] + rank);
    }
  } else {
    for (let rank = 8; rank >= 1; rank -= 1) {
      for (let file = 0; file < 8; file += 1) cells.push(FILES[file] + rank);
    }
  }
  return cells;
}

function squareFromEvent(event) {
  if (!layer) return null;
  const rect = layer.getBoundingClientRect();
  if (!rect.width || !rect.height) return null;
  const col = Math.floor(((event.clientX - rect.left) / rect.width) * 8);
  const row = Math.floor(((event.clientY - rect.top) / rect.height) * 8);
  if (col < 0 || col > 7 || row < 0 || row > 7) return null;
  return squareOrder()[row * 8 + col] ?? null;
}

function render() {
  if (!layer || !state.game) return;
  const order = squareOrder();
  const cells = layer.querySelectorAll('.cf-cell');
  const board = state.game.board();
  const last = state.line[state.line.length - 1];

  cells.forEach((cell, index) => {
    const square = order[index];
    cell.querySelectorAll('.cf-piece, .cf-dot, .cf-grade').forEach((n) => n.remove());
    cell.classList.toggle('cf-selected', state.selected === square);
    cell.classList.toggle('cf-last', Boolean(last && (last.from === square || last.to === square)));

    const fileIndex = FILES.indexOf(square[0]);
    const rankIndex = Number(square[1]);
    const piece = board[8 - rankIndex]?.[fileIndex];
    if (piece) {
      const code = piece.color + piece.type.toUpperCase();
      const markup = state.templates.get(code);
      const holder = document.createElement('div');
      holder.className = 'cf-piece';
      if (markup) {
        holder.innerHTML = markup;
      } else {
        const glyph = GLYPHS[code];
        if (glyph) {
          holder.style.cssText = 'display:flex;align-items:center;justify-content:center;font-size:min(9vw,62px);line-height:1;color:' +
            (piece.color === 'w' ? '#fff' : '#111') + ';text-shadow:0 0 2px #000,0 0 2px #000;';
          holder.textContent = glyph;
        }
      }
      cell.appendChild(holder);
    }

    if (state.targets.has(square)) {
      const dot = document.createElement('span');
      dot.className = state.targets.get(square) ? 'cf-dot cf-capture' : 'cf-dot';
      cell.appendChild(dot);
    }

    const grade = state.badges.get(square);
    if (grade) {
      const meta = GRADE[grade];
      const badge = document.createElement('span');
      badge.className = 'cf-grade';
      badge.style.background = meta.color;
      badge.textContent = meta.icon;
      cell.appendChild(badge);
    }
  });

  drawArrow();
}

function squareCenter(square) {
  const index = squareOrder().indexOf(square);
  if (index < 0) return null;
  return { x: (index % 8) * 100 + 50, y: Math.floor(index / 8) * 100 + 50 };
}

function drawArrow() {
  if (!arrowLayer) return;
  arrowLayer.innerHTML = '';
  const best = state.eval?.best;
  if (!best || best.length < 4) return;
  const from = squareCenter(best.slice(0, 2));
  const to = squareCenter(best.slice(2, 4));
  if (!from || !to) return;

  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  const head = 34;
  const shaftStart = { x: from.x + ux * 26, y: from.y + uy * 26 };
  const shaftEnd = { x: to.x - ux * head, y: to.y - uy * head };
  const normal = { x: -uy, y: ux };

  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', 'M' + shaftStart.x + ' ' + shaftStart.y + 'L' + shaftEnd.x + ' ' + shaftEnd.y);
  path.setAttribute('stroke', 'rgba(129,182,76,0.92)');
  path.setAttribute('stroke-width', '20');
  path.setAttribute('stroke-linecap', 'round');
  path.setAttribute('fill', 'none');

  const tip = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  tip.setAttribute(
    'd',
    'M' + to.x + ' ' + to.y +
      'L' + (shaftEnd.x + normal.x * head * 0.62) + ' ' + (shaftEnd.y + normal.y * head * 0.62) +
      'L' + (shaftEnd.x - normal.x * head * 0.62) + ' ' + (shaftEnd.y - normal.y * head * 0.62) + 'Z',
  );
  tip.setAttribute('fill', 'rgba(129,182,76,0.92)');
  arrowLayer.append(path, tip);
}

/* ------------------------------------------------------------------ */
/* interaction                                                        */
/* ------------------------------------------------------------------ */

function clearSelection() {
  state.selected = null;
  state.targets = new Map();
  render();
}

function selectSquare(square) {
  const piece = state.game.get(square);
  if (!piece || piece.color !== state.game.turn()) {
    clearSelection();
    return;
  }
  state.selected = square;
  state.targets = new Map();
  state.game.moves({ square, verbose: true }).forEach((move) => {
    state.targets.set(move.to, Boolean(move.captured));
  });
  render();
}

function onPointerDown(event) {
  if (!state.game) return;
  const square = squareFromEvent(event);
  if (!square) return;
  event.preventDefault();
  event.stopPropagation();

  if (state.selected && state.targets.has(square)) {
    playMove(state.selected, square);
    return;
  }
  if (state.selected === square) {
    clearSelection();
    return;
  }
  selectSquare(square);
}

async function playMove(from, to) {
  const mover = state.game.turn();
  const piece = state.game.get(from);
  const promotion = piece?.type === 'p' && (to[1] === '8' || to[1] === '1') ? 'q' : undefined;
  const beforeCp = cpOf(state.eval);
  const beforeBest = state.eval?.best || null;

  let move;
  try {
    move = state.game.move({ from, to, promotion });
  } catch {
    clearSelection();
    return;
  }
  if (!move) {
    clearSelection();
    return;
  }

  if (state.evalTimer) {
    clearTimeout(state.evalTimer);
    state.evalTimer = null;
  }
  state.line.push(move);
  state.selected = null;
  state.targets = new Map();
  state.eval = null;
  state.busy = true;
  render();
  renderPanel();

  const token = ++state.evalToken;
  const result = await state.engine.evaluate(state.game.fen());
  if (token !== state.evalToken) return;
  state.busy = false;

  const afterCp = cpOf(result);
  const grade = classify(move.from + move.to + (move.promotion || ''), beforeBest, beforeCp, afterCp, mover);
  const entry = { san: move.san, color: mover, grade, number: Math.floor((state.history.length) / 2) + 1 };
  state.history.push(entry);
  state.badges.set(move.to, grade);

  state.eval = result;
  render();
  renderPanel();
  updateEvalBar(result);
}

function onKeyDown(event) {
  if (event.key === 'Escape') clearSelection();
}

/* ------------------------------------------------------------------ */
/* panels                                                             */
/* ------------------------------------------------------------------ */

function formatScore(cp, mate) {
  if (typeof mate === 'number') return '#' + Math.abs(mate);
  const value = typeof cp === 'number' ? cp : 0;
  const sign = value > 0 ? '+' : value < 0 ? '−' : '';
  return sign + Math.abs(value).toFixed(2);
}

/** Scores read from White's side, the way chess.com prints them. */
function whitePov(value) {
  const turn = state.game ? state.game.turn() : WHITE;
  return turn === WHITE ? value : -value;
}

function turnScore(result) {
  if (!result) return { text: '—', cp: null };
  if (typeof result.mate === 'number') {
    return { text: formatScore(null, whitePov(result.mate) ), cp: whitePov(result.mate) };
  }
  const cp = typeof result.cp === 'number' ? result.cp : 0;
  return { text: formatScore(whitePov(cp), null), cp: whitePov(cp) };
}

/** White's point of view, for the app's eval bar. */
function whiteScore(result) {
  const turn = state.game ? state.game.turn() : WHITE;
  const sign = turn === WHITE ? 1 : -1;
  if (!result) return 0;
  if (typeof result.mate === 'number') return sign * result.mate * 10;
  return sign * (typeof result.cp === 'number' ? result.cp : 0);
}

function updateEvalBar(result) {
  if (!result) return;
  const white = document.querySelector('.eval-bar-white');
  const label = document.querySelector('.eval-bar-label');
  if (!white || !label) return;

  const score = whiteScore(result);
  const pct = Math.max(2, Math.min(98, 50 + score * 11.23));
  white.style.height = pct.toFixed(2) + '%';
  label.textContent = typeof result.mate === 'number'
    ? 'M' + Math.abs(result.mate)
    : Math.abs(score).toFixed(1);

  const whiteAhead = pct >= 50;
  const flipped = state.orientation === 'black';
  const atBottom = whiteAhead !== flipped;
  label.classList.toggle('bottom', atBottom);
  label.classList.toggle('top', !atBottom);
  label.classList.toggle('on-white', whiteAhead);
  label.classList.toggle('on-black', !whiteAhead);
}

function pvToSan(fen, pv) {
  try {
    const probe = new Chess(fen);
    const out = [];
    for (const uci of pv.slice(0, 6)) {
      const move = probe.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] || 'q' });
      if (!move) break;
      out.push(move.san);
    }
    return out.join(' ');
  } catch {
    return '';
  }
}

function buildPanel() {
  if (panel) return;
  panel = document.createElement('div');
  panel.className = 'cf-try-panel';

  statusRow = document.createElement('div');
  statusRow.className = 'cf-card cf-status';

  linesBox = document.createElement('div');
  linesBox.className = 'cf-card';

  movesBox = document.createElement('div');
  movesBox.className = 'cf-card';

  panel.append(statusRow, linesBox, movesBox);
  panel.dataset.open = 'false';
  statusRow.addEventListener('click', (event) => {
    if (panel.dataset.compact !== 'true') return;
    if (event.target instanceof Element && event.target.closest('button')) return;
    panel.dataset.open = panel.dataset.open === 'true' ? 'false' : 'true';
    placeChrome();
  });
  document.body.appendChild(panel);
}

function renderPanel() {
  if (!panel) return;
  const copy = COPY[currentLang()];
  const lang = currentLang();

  // status
  statusRow.innerHTML = '';
  const left = document.createElement('span');
  if (state.busy) {
    left.textContent = copy.waiting;
  } else if (state.eval) {
    const score = turnScore(state.eval);
    const san = pvToSan(state.game.fen(), state.eval.best ? [state.eval.best] : []).split(' ')[0];
    left.innerHTML = copy.best + ': <b>' + (san || state.eval.best || '—') + '</b> (' + score.text + ')';
  } else {
    left.textContent = copy.start;
  }
  const actions = document.createElement('span');
  actions.className = 'cf-actions';
  const reset = document.createElement('button');
  reset.type = 'button';
  reset.textContent = '↺ ' + copy.reset;
  reset.title = copy.reset;
  reset.addEventListener('click', (event) => {
    event.stopPropagation();
    resetToBase();
  });
  actions.append(reset);
  statusRow.append(left, actions);

  // engine lines
  const fenNow = state.game.fen();
  const lines = state.eval?.lines ?? [];
  if (!lines.length) {
    linesBox.innerHTML = '<div class="cf-title">' + copy.lines + '</div><div class="cf-empty">' +
      (state.busy ? copy.waiting : copy.empty) + '</div>';
  } else {
    const rows = lines.map((line, index) => {
      const score = formatScore(
        typeof line.cp === 'number' ? whitePov(line.cp) : null,
        typeof line.mate === 'number' ? whitePov(line.mate) : null,
      );
      const pv = pvToSan(fenNow, line.pv);
      const [first, ...rest] = pv.split(' ');
      return '<div class="cf-line' + (index === 0 ? ' cf-top' : '') + '">' +
        '<span class="cf-rank">' + (index + 1) + '</span>' +
        '<span><span class="cf-san">' + (first || '—') + '</span> <span class="cf-pv">' + rest.join(' ') + '</span></span>' +
        '<span class="cf-cp">' + score + '</span></div>';
    }).join('');
    linesBox.innerHTML = '<div class="cf-title">' + copy.lines + '</div>' + rows;
  }

  // move list
  const chips = state.history.map((move) => {
    const meta = GRADE[move.grade];
    const num = move.color === WHITE ? (Math.floor(state.history.indexOf(move) / 2) + 1) + '.' : '';
    return '<span class="cf-move">' + (num ? '<span class="cf-num">' + num + '</span>' : '') +
      '<span class="cf-ind" style="background:' + meta.color + '">' + meta.icon + '</span>' +
      move.san + '</span>';
  }).join('');
  movesBox.innerHTML = '<div class="cf-title">' + copy.moves + '</div>' +
    (chips ? '<div class="cf-moves">' + chips + '</div>' : '<div class="cf-empty">' + copy.empty + '</div>');

  const topGrade = state.history[state.history.length - 1];
  void lang;
  void topGrade;
}

/* ------------------------------------------------------------------ */
/* floating chrome placement                                          */
/* ------------------------------------------------------------------ */

function placeChrome() {
  if (!panel) return;
  const compact = window.innerWidth <= 760;
  panel.dataset.compact = String(compact);

  if (compact) {
    // Narrow screens: a bar pinned to the bottom, folded until tapped.
    panel.style.left = '';
    panel.style.top = '';
    panel.style.width = '';
    return;
  }

  const sidePanel = document.querySelector('.side-panel');
  if (!sidePanel) return;
  const rect = sidePanel.getBoundingClientRect();
  const height = panel.offsetHeight;
  const wanted = Math.round(rect.bottom + 14);
  // Never let the panel hang off the bottom of a short window.
  const top = Math.min(wanted, Math.max(12, window.innerHeight - height - 12));
  panel.style.left = Math.round(rect.left) + 'px';
  panel.style.top = top + 'px';
  panel.style.width = Math.round(rect.width) + 'px';
}

/* ------------------------------------------------------------------ */
/* lifecycle                                                          */
/* ------------------------------------------------------------------ */

function mount() {
  ensureStyles();
  captureTemplates();
  buildPanel();
  syncToReview(true);
  placeChrome();
  window.addEventListener('resize', placeChrome);
  window.addEventListener('scroll', placeChrome, { passive: true });
  window.addEventListener('keydown', onKeyDown);
  // The engine worker lives as long as the page; release it on unload.
  window.addEventListener('pagehide', () => state.engine.terminate(), { once: true });

  if (!state.ticker) state.ticker = setInterval(tick, 250);
  if (!state.observer) {
    state.observer = new MutationObserver(placeChrome);
    state.observer.observe(document.body, { childList: true, subtree: true });
  }
}

/**
 * The board is always live. Whenever the review moves to another position the
 * what-if line follows it, so there is nothing to switch on or off.
 */
function syncToReview(force) {
  const options = boardOptions();
  const fen = options?.position || START_FEN;
  const orientation = options?.boardOrientation === 'black' ? 'black' : 'white';
  if (!force && fen === state.reviewFen && orientation === state.orientation) return;

  state.reviewFen = fen;
  state.orientation = orientation;
  state.game = new Chess(fen);
  state.line = [];
  state.history = [];
  state.badges = new Map();
  state.selected = null;
  state.targets = new Map();

  const stage = document.querySelector('.board-stage');
  if (stage) buildLayer(stage);
  render();
  scheduleEval(fen, force ? 0 : 220);
}

/**
 * Scrubbing the move list walks past every position in the game. Searching
 * each one would keep the panel a dozen moves behind, so the search only starts
 * once the review has been still for a moment.
 */
function scheduleEval(fen, delay) {
  if (state.evalTimer) clearTimeout(state.evalTimer);
  state.evalTimer = setTimeout(() => {
    state.evalTimer = null;
    requestEval(fen);
  }, delay);
}

function requestEval(fen) {
  if (state.evalTimer) {
    clearTimeout(state.evalTimer);
    state.evalTimer = null;
  }
  const token = ++state.evalToken;
  state.busy = true;
  state.eval = null;
  renderPanel();
  state.engine.evaluate(fen).then((result) => {
    if (token !== state.evalToken || !state.game) return;
    state.busy = false;
    state.eval = result;
    render();
    renderPanel();
    updateEvalBar(result);
  });
}

function tick() {
  if (panel) panel.style.display = document.getElementById('chessboard-board') ? 'flex' : 'none';
  placeChrome();
  const stage = document.querySelector('.board-stage');
  if (stage) {
    if (!stage.classList.contains('cf-live')) stage.classList.add('cf-live');
    if (!layer || !layer.isConnected) {
      buildLayer(stage);
      render();
    }
  }
  syncToReview(false);
}

function resetToBase() {
  state.game = new Chess(state.reviewFen || START_FEN);
  state.line = [];
  state.history = [];
  state.badges = new Map();
  state.selected = null;
  state.targets = new Map();
  render();
  requestEval(state.game.fen());
}

/* ------------------------------------------------------------------ */
/* boot                                                               */
/* ------------------------------------------------------------------ */

function boot() {
  if (!document.getElementById('chessboard-board')) {
    setTimeout(boot, 400);
    return;
  }
  captureTemplates();
  mount();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot, { once: true });
} else {
  boot();
}
