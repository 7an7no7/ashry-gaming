/* ============================================================================
   شطرنج — CHESS: every rule, the clock and the phone's player, once
   ----------------------------------------------------------------------------
   Shared by the page (inlined, SHARED_LISTS in tools/build-*.mjs) and the
   rooms server (bundled, FILES in rooms-worker/build.mjs), so a move on one
   phone, against the phone and in a room is judged by the very same code.
   No DOM, nothing runs at load but the tables, and every top-level name is
   prefixed chess / CHESS_ (the page and the Worker are each one scope).

   A game is one plain object (JSON, so a room keeps it in shared and a phone
   in appState):
     board  64 numbers, a1 = 0, b1 = 1 … h8 = 63. 0 empty; a piece is its
            kind (1 pawn, 2 knight, 3 bishop, 4 rook, 5 queen, 6 king) plus
            8 for black - so colour = piece >> 3, kind = piece & 7
     turn   0 white to move, 1 black
     castle what castling is still allowed: 1 white short, 2 white long,
            4 black short, 8 black long
     ep     the square a pawn just skipped (en passant), or -1
     half   moves since the last capture or pawn move (the fifty-move rule)
     full   the move number
     keys   the positions since the last capture or pawn move, for threefold
            repetition (chessKey: placement, side, castling, a capturable ep)

   A move from outside is { from, to, promo } with squares named 'e2', 'e4'
   and promo 'q' | 'r' | 'b' | 'n'. chessPlay(g, move) plays it if it is
   legal and returns what happened (its SAN, a capture, check, the end), or
   null. chessStatus(g) says whether the game is over: mate, stalemate,
   threefold repetition, the fifty-move rule (both automatic, as on every
   app a family has played on), or too little to mate on either side.

   The owner's rules (23 Sep 2026): the full rules - castling both ways with
   every condition, en passant, promotion with a choice, check, mate,
   stalemate, threefold, fifty moves, insufficient material, a draw offered
   and accepted, resigning; a clock off by default (3+2, 5+0, 10+0), running
   out losing unless the other side has nothing to mate with (then a draw);
   and in a tournament, a draw replayed once with the colours swapped, then
   an Armageddon game in which a draw counts as a win for Black
   (chessMatchNext below - the bracket's adapter).
   ========================================================================= */

/* The engine's first and last lines: the page cuts this file out of its own code between
   the two to run the computer's search in a Web Worker (chEngineSource, JS_Chess.html). */
function chessSrcBegin() {}

const CHESS_FILES = 'abcdefgh';
const CHESS_START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const CHESS_LETTERS = ' pnbrqk';            // a kind's letter, lower case
const CHESS_VALUE = [0, 100, 320, 330, 500, 900, 0];

// A move inside the engine is one number: from | to << 6 | promo kind << 12 | flags << 15.
const CHESS_F_CAP = 1, CHESS_F_EP = 2, CHESS_F_CASTLE = 4, CHESS_F_DOUBLE = 8, CHESS_F_PROMO = 16;
const chessMFrom = (m) => m & 63;
const chessMTo = (m) => (m >> 6) & 63;
const chessMPromo = (m) => (m >> 12) & 7;
const chessMFlags = (m) => m >> 15;
const chessMake = (from, to, promo, flags) => from | (to << 6) | (promo << 12) | (flags << 15);

/** 'e4' → 28, and back. -1 / '' when it isn't a square. */
function chessSq(name) {
  const s = String(name || '');
  if (s.length !== 2) return -1;
  const f = CHESS_FILES.indexOf(s[0]), r = s.charCodeAt(1) - 49;
  return f < 0 || r < 0 || r > 7 ? -1 : r * 8 + f;
}
const chessSqName = (sq) => (sq >= 0 && sq < 64 ? CHESS_FILES[sq & 7] + ((sq >> 3) + 1) : '');

/* --- the tables: where a knight, a king and a line can go from each square ------------ */

const CHESS_KNIGHT = [], CHESS_KING = [], CHESS_RAYS = [];
// Rook directions first (0-3), then the bishop's (4-7): [file step, rank step].
const CHESS_DIRS = [[0, 1], [0, -1], [1, 0], [-1, 0], [1, 1], [-1, 1], [1, -1], [-1, -1]];
(function chessTables() {
  for (let sq = 0; sq < 64; sq++) {
    const f = sq & 7, r = sq >> 3;
    const jumps = (list) => list.map(([df, dr]) => [f + df, r + dr]).filter(([x, y]) => x >= 0 && x < 8 && y >= 0 && y < 8).map(([x, y]) => y * 8 + x);
    CHESS_KNIGHT[sq] = jumps([[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]]);
    CHESS_KING[sq] = jumps([[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]]);
    CHESS_RAYS[sq] = CHESS_DIRS.map(([df, dr]) => {
      const out = [];
      for (let x = f + df, y = r + dr; x >= 0 && x < 8 && y >= 0 && y < 8; x += df, y += dr) out.push(y * 8 + x);
      return out;
    });
  }
})();

// Castling rights a move from or to a square takes away (the king's or a rook's home).
const CHESS_CASTLE_KEEP = new Array(64).fill(15);
CHESS_CASTLE_KEEP[4] = 15 & ~3; CHESS_CASTLE_KEEP[7] = 15 & ~1; CHESS_CASTLE_KEEP[0] = 15 & ~2;
CHESS_CASTLE_KEEP[60] = 15 & ~12; CHESS_CASTLE_KEEP[63] = 15 & ~4; CHESS_CASTLE_KEEP[56] = 15 & ~8;

/* --- hashing, for the phone's search (a table of what it has seen, and repetition) ------ */

const CHESS_Z = (function () {
  let seed = 0x9e3779b9;
  const next = () => {          // mulberry32
    seed = (seed + 0x6d2b79f5) | 0;
    let t = seed;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (t ^ (t >>> 14)) | 0;
  };
  const lane = () => {
    const piece = new Int32Array(16 * 64), castle = new Int32Array(16), ep = new Int32Array(8);
    for (let i = 0; i < piece.length; i++) piece[i] = next();
    for (let i = 0; i < 16; i++) castle[i] = next();
    for (let i = 0; i < 8; i++) ep[i] = next();
    return { piece, castle, ep, side: next() };
  };
  return [lane(), lane()];
})();

/* --- a position the engine works on: the game, plus the kings and the hash ------------- */

function chessPos(g) {
  const b = g.board.slice();
  const kings = [-1, -1];
  for (let sq = 0; sq < 64; sq++) if ((b[sq] & 7) === 6) kings[b[sq] >> 3] = sq;
  const rooks = g.rooks ? g.rooks.slice() : [7, 0, 7, 0];
  const keep = new Array(64).fill(15);
  if (kings[0] >= 0) keep[kings[0]] &= ~3;
  if (kings[1] >= 0) keep[kings[1]] &= ~12;
  keep[rooks[0]] &= ~1;
  keep[rooks[1]] &= ~2;
  keep[56 + rooks[2]] &= ~4;
  keep[56 + rooks[3]] &= ~8;
  const p = { b: b, side: g.turn ? 1 : 0, castle: g.castle | 0, ep: g.ep === undefined ? -1 : g.ep, half: g.half | 0, kings: kings, rooks: rooks, keep: keep, lo: 0, hi: 0, stack: [] };
  chessRehash(p);
  return p;
}

function chessRehash(p) {
  let lo = 0, hi = 0;
  for (let sq = 0; sq < 64; sq++) if (p.b[sq]) { lo ^= CHESS_Z[0].piece[p.b[sq] * 64 + sq]; hi ^= CHESS_Z[1].piece[p.b[sq] * 64 + sq]; }
  lo ^= CHESS_Z[0].castle[p.castle]; hi ^= CHESS_Z[1].castle[p.castle];
  if (p.ep >= 0) { lo ^= CHESS_Z[0].ep[p.ep & 7]; hi ^= CHESS_Z[1].ep[p.ep & 7]; }
  if (p.side) { lo ^= CHESS_Z[0].side; hi ^= CHESS_Z[1].side; }
  p.lo = lo; p.hi = hi;
}

/** Is `sq` attacked by side `by` (0 white, 1 black)? */
function chessAttacked(b, sq, by) {
  const f = sq & 7;
  if (by === 0) {
    if (f > 0 && sq >= 9 && b[sq - 9] === 1) return true;
    if (f < 7 && sq >= 7 && b[sq - 7] === 1) return true;
  } else {
    if (f < 7 && sq <= 54 && b[sq + 9] === 9) return true;
    if (f > 0 && sq <= 56 && b[sq + 7] === 9) return true;
  }
  const o = by << 3;
  const kn = CHESS_KNIGHT[sq];
  for (let i = 0; i < kn.length; i++) if (b[kn[i]] === (o | 2)) return true;
  const kg = CHESS_KING[sq];
  for (let i = 0; i < kg.length; i++) if (b[kg[i]] === (o | 6)) return true;
  const rays = CHESS_RAYS[sq];
  for (let d = 0; d < 8; d++) {
    const ray = rays[d];
    for (let i = 0; i < ray.length; i++) {
      const pc = b[ray[i]];
      if (!pc) continue;
      if ((pc >> 3) === by) {
        const k = pc & 7;
        if (k === 5 || (d < 4 ? k === 4 : k === 3)) return true;
      }
      break;
    }
  }
  return false;
}

const chessInCheckPos = (p) => chessAttacked(p.b, p.kings[p.side], p.side ^ 1);

/** Every move the side to move could make, before asking whether it leaves its king in check. */
function chessGen(p, out, capsOnly) {
  const b = p.b, side = p.side, own = side << 3, them = side ^ 1;
  for (let sq = 0; sq < 64; sq++) {
    const pc = b[sq];
    if (!pc || (pc >> 3) !== side) continue;
    const kind = pc & 7;
    if (kind === 1) {
      const dir = side ? -8 : 8, rank = sq >> 3, f = sq & 7;
      const last = side ? 1 : 6, start = side ? 6 : 1;
      const to = sq + dir;
      if (!b[to]) {
        if (rank === last) { for (let k = 5; k >= 2; k--) out.push(chessMake(sq, to, k, CHESS_F_PROMO)); }
        else if (!capsOnly) {
          out.push(chessMake(sq, to, 0, 0));
          if (rank === start && !b[to + dir]) out.push(chessMake(sq, to + dir, 0, CHESS_F_DOUBLE));
        }
      }
      for (let s = -1; s <= 1; s += 2) {
        if ((s < 0 && f === 0) || (s > 0 && f === 7)) continue;
        const t = to + s;
        const tp = b[t];
        if (tp && (tp >> 3) === them) {
          if (rank === last) { for (let k = 5; k >= 2; k--) out.push(chessMake(sq, t, k, CHESS_F_PROMO | CHESS_F_CAP)); }
          else out.push(chessMake(sq, t, 0, CHESS_F_CAP));
        } else if (t === p.ep) out.push(chessMake(sq, t, 0, CHESS_F_EP | CHESS_F_CAP));
      }
    } else if (kind === 2 || kind === 6) {
      const list = kind === 2 ? CHESS_KNIGHT[sq] : CHESS_KING[sq];
      for (let i = 0; i < list.length; i++) {
        const t = list[i], tp = b[t];
        if (!tp) { if (!capsOnly) out.push(chessMake(sq, t, 0, 0)); }
        else if ((tp >> 3) === them) out.push(chessMake(sq, t, 0, CHESS_F_CAP));
      }
      if (kind === 6 && !capsOnly) chessGenCastle(p, sq, out);
    } else {
      const rays = CHESS_RAYS[sq];
      const d0 = kind === 3 ? 4 : 0, d1 = kind === 4 ? 4 : 8;
      for (let d = d0; d < d1; d++) {
        const ray = rays[d];
        for (let i = 0; i < ray.length; i++) {
          const t = ray[i], tp = b[t];
          if (!tp) { if (!capsOnly) out.push(chessMake(sq, t, 0, 0)); continue; }
          if ((tp >> 3) === them) out.push(chessMake(sq, t, 0, CHESS_F_CAP));
          break;
        }
      }
    }
  }
  return out;
}

function chessCastleAllowed(b, kFrom, kTo, rf, rt, them) {
  const kStep = kTo > kFrom ? 1 : (kTo < kFrom ? -1 : 0);
  for (let s = kFrom; ; s += kStep) {
    if (chessAttacked(b, s, them)) return false;
    if (s === kTo) break;
  }
  if (kStep !== 0) {
    for (let s = kFrom + kStep; ; s += kStep) {
      if (s !== rf && b[s]) return false;
      if (s === kTo) break;
    }
  }
  const rStep = rt > rf ? 1 : (rt < rf ? -1 : 0);
  if (rStep !== 0) {
    for (let s = rf + rStep; ; s += rStep) {
      if (s !== kFrom && b[s]) return false;
      if (s === rt) break;
    }
  }
  return true;
}

/** Castling: the rights still there, the squares between empty, and the king not in, through or into check. */
function chessGenCastle(p, sq, out) {
  const b = p.b, side = p.side, them = side ^ 1;
  const kFrom = p.kings[side];
  if (sq !== kFrom) return;
  const rooks = p.rooks || [7, 0, 7, 0];
  const shortBit = side ? 4 : 1, longBit = side ? 8 : 2;
  const rankOffset = side ? 56 : 0;
  const rookPiece = (side << 3) | 4;

  if (p.castle & shortBit) {
    const rf = rankOffset + rooks[side ? 2 : 0];
    const kTo = rankOffset + 6;
    const rt = rankOffset + 5;
    if (b[rf] === rookPiece && chessCastleAllowed(b, kFrom, kTo, rf, rt, them)) {
      out.push(chessMake(kFrom, kTo, 0, CHESS_F_CASTLE));
    }
  }
  if (p.castle & longBit) {
    const rf = rankOffset + rooks[side ? 3 : 1];
    const kTo = rankOffset + 2;
    const rt = rankOffset + 3;
    if (b[rf] === rookPiece && chessCastleAllowed(b, kFrom, kTo, rf, rt, them)) {
      out.push(chessMake(kFrom, kTo, 0, CHESS_F_CASTLE));
    }
  }
}

/** Plays a move on the engine's position (undone by chessUndo). */
function chessDo(p, m) {
  const b = p.b, Z0 = CHESS_Z[0], Z1 = CHESS_Z[1];
  const from = m & 63, to = (m >> 6) & 63, promo = (m >> 12) & 7, flags = m >> 15;
  const pc = b[from], side = p.side;
  let cap = b[to], capSq = to;
  if (flags & CHESS_F_EP) { capSq = side ? to + 8 : to - 8; cap = b[capSq]; }
  // A 960 castle can put the king on its own rook's square: that rook is not a capture (it would
  // reset the fifty-move count and the repetition history). chessUndo's castle branch ignores cap.
  if (flags & CHESS_F_CASTLE) cap = 0;
  p.stack.push(m, cap, p.castle, p.ep, p.half, p.lo, p.hi);
  let lo = p.lo, hi = p.hi;
  if (flags & CHESS_F_CASTLE) {
    const isShort = (to & 7) === 6;
    const rooks = p.rooks || [7, 0, 7, 0];
    const rf = (side ? 56 : 0) + rooks[side ? (isShort ? 2 : 3) : (isShort ? 0 : 1)];
    const rt = (side ? 56 : 0) + (isShort ? 5 : 3);
    const rk = b[rf];
    b[from] = 0; lo ^= Z0.piece[pc * 64 + from]; hi ^= Z1.piece[pc * 64 + from];
    b[rf] = 0; lo ^= Z0.piece[rk * 64 + rf]; hi ^= Z1.piece[rk * 64 + rf];
    b[to] = pc; lo ^= Z0.piece[pc * 64 + to]; hi ^= Z1.piece[pc * 64 + to];
    b[rt] = rk; lo ^= Z0.piece[rk * 64 + rt]; hi ^= Z1.piece[rk * 64 + rt];
  } else {
    if (cap) { b[capSq] = 0; lo ^= Z0.piece[cap * 64 + capSq]; hi ^= Z1.piece[cap * 64 + capSq]; }
    const put = promo ? ((side << 3) | promo) : pc;
    b[from] = 0; lo ^= Z0.piece[pc * 64 + from]; hi ^= Z1.piece[pc * 64 + from];
    b[to] = put; lo ^= Z0.piece[put * 64 + to]; hi ^= Z1.piece[put * 64 + to];
  }
  if ((pc & 7) === 6) p.kings[side] = to;
  lo ^= Z0.castle[p.castle]; hi ^= Z1.castle[p.castle];
  p.castle &= (p.keep ? p.keep[from] & p.keep[to] : CHESS_CASTLE_KEEP[from] & CHESS_CASTLE_KEEP[to]);
  lo ^= Z0.castle[p.castle]; hi ^= Z1.castle[p.castle];
  if (p.ep >= 0) { lo ^= Z0.ep[p.ep & 7]; hi ^= Z1.ep[p.ep & 7]; }
  p.ep = flags & CHESS_F_DOUBLE ? (from + to) >> 1 : -1;
  if (p.ep >= 0) { lo ^= Z0.ep[p.ep & 7]; hi ^= Z1.ep[p.ep & 7]; }
  p.half = (pc & 7) === 1 || cap ? 0 : p.half + 1;
  p.side = side ^ 1;
  lo ^= Z0.side; hi ^= Z1.side;
  p.lo = lo; p.hi = hi;
}

function chessUndo(p) {
  const st = p.stack, n = st.length;
  const m = st[n - 7], cap = st[n - 6];
  p.castle = st[n - 5]; p.ep = st[n - 4]; p.half = st[n - 3]; p.lo = st[n - 2]; p.hi = st[n - 1];
  st.length = n - 7;
  const b = p.b;
  const from = m & 63, to = (m >> 6) & 63, promo = (m >> 12) & 7, flags = m >> 15;
  p.side ^= 1;
  const side = p.side;
  if (flags & CHESS_F_CASTLE) {
    const isShort = (to & 7) === 6;
    const rooks = p.rooks || [7, 0, 7, 0];
    const rf = (side ? 56 : 0) + rooks[side ? (isShort ? 2 : 3) : (isShort ? 0 : 1)];
    const rt = (side ? 56 : 0) + (isShort ? 5 : 3);
    b[to] = 0;
    b[rt] = 0;
    b[from] = (side << 3) | 6;
    b[rf] = (side << 3) | 4;
    p.kings[side] = from;
  } else {
    const moved = b[to];
    b[from] = promo ? ((side << 3) | 1) : moved;
    b[to] = 0;
    if (flags & CHESS_F_EP) b[side ? to + 8 : to - 8] = cap;
    else b[to] = cap;
    if ((moved & 7) === 6) p.kings[side] = from;
  }
}

// A move that passes (the phone's search: "if I did nothing, could they still not hurt me?").
function chessDoNull(p) {
  p.stack.push(0, 0, p.castle, p.ep, p.half, p.lo, p.hi);
  if (p.ep >= 0) { p.lo ^= CHESS_Z[0].ep[p.ep & 7]; p.hi ^= CHESS_Z[1].ep[p.ep & 7]; }
  p.ep = -1;
  p.side ^= 1;
  p.lo ^= CHESS_Z[0].side; p.hi ^= CHESS_Z[1].side;
}
function chessUndoNull(p) {
  const st = p.stack, n = st.length;
  p.castle = st[n - 5]; p.ep = st[n - 4]; p.half = st[n - 3]; p.lo = st[n - 2]; p.hi = st[n - 1];
  st.length = n - 7;
  p.side ^= 1;
}

/** The legal moves of a position, as engine numbers. */
function chessLegalPos(p, capsOnly) {
  const all = chessGen(p, [], capsOnly);
  const out = [];
  const side = p.side;
  for (let i = 0; i < all.length; i++) {
    chessDo(p, all[i]);
    if (!chessAttacked(p.b, p.kings[side], side ^ 1)) out.push(all[i]);
    chessUndo(p);
  }
  return out;
}

/** Counts the leaf positions `depth` moves deep: the standard check that a move generator is right. */
function chessPerft(g, depth) {
  const p = g.b ? g : chessPos(g);
  const walk = (d) => {
    const moves = chessGen(p, []);
    const side = p.side;
    let n = 0;
    for (let i = 0; i < moves.length; i++) {
      chessDo(p, moves[i]);
      if (!chessAttacked(p.b, p.kings[side], side ^ 1)) n += d <= 1 ? 1 : walk(d - 1);
      chessUndo(p);
    }
    return n;
  };
  return depth <= 0 ? 1 : walk(depth);
}

/* --- FEN, and a game made from it ------------------------------------------------------ */

function chessFromFen(fen) {
  const parts = String(fen || CHESS_START_FEN).trim().split(/\s+/);
  const board = new Array(64).fill(0);
  const rows = (parts[0] || '').split('/');
  if (rows.length !== 8) throw new Error('bad fen');
  rows.forEach((row, i) => {
    let f = 0;
    const r = 7 - i;
    for (const ch of row) {
      if (/\d/.test(ch)) { f += Number(ch); continue; }
      const k = CHESS_LETTERS.indexOf(ch.toLowerCase());
      if (k < 1 || f > 7) throw new Error('bad fen');
      board[r * 8 + f] = k | (ch === ch.toLowerCase() ? 8 : 0);
      f++;
    }
  });

  let wkF = -1, bkF = -1;
  for (let f = 0; f < 8; f++) {
    if (board[f] === 6) wkF = f;
    if (board[56 + f] === 14) bkF = f;
  }

  const c = parts[2] || '-';
  let castle = 0;
  let wK = -1, wQ = -1, bK = -1, bQ = -1;

  if (c !== '-') {
    for (const ch of c) {
      if (ch === 'K') {
        castle |= 1;
        let maxF = -1;
        for (let f = wkF + 1; f < 8; f++) if (board[f] === 4) maxF = f;
        wK = maxF >= 0 ? maxF : 7;
      } else if (ch === 'Q') {
        castle |= 2;
        let minF = -1;
        for (let f = 0; f < wkF; f++) if (board[f] === 4) { minF = f; break; }
        wQ = minF >= 0 ? minF : 0;
      } else if (ch === 'k') {
        castle |= 4;
        let maxF = -1;
        for (let f = bkF + 1; f < 8; f++) if (board[56 + f] === 12) maxF = f;
        bK = maxF >= 0 ? maxF : 7;
      } else if (ch === 'q') {
        castle |= 8;
        let minF = -1;
        for (let f = 0; f < bkF; f++) if (board[56 + f] === 12) { minF = f; break; }
        bQ = minF >= 0 ? minF : 0;
      } else if (ch >= 'A' && ch <= 'H') {
        const f = ch.charCodeAt(0) - 65;
        if (wkF >= 0 && f > wkF) { castle |= 1; wK = f; }
        else { castle |= 2; wQ = f; }
      } else if (ch >= 'a' && ch <= 'h') {
        const f = ch.charCodeAt(0) - 97;
        if (bkF >= 0 && f > bkF) { castle |= 4; bK = f; }
        else { castle |= 8; bQ = f; }
      }
    }
  }

  if (wK < 0) {
    let maxF = -1;
    for (let f = wkF + 1; f < 8; f++) if (board[f] === 4) maxF = f;
    wK = maxF >= 0 ? maxF : 7;
  }
  if (wQ < 0) {
    let minF = -1;
    for (let f = 0; f < wkF; f++) if (board[f] === 4) { minF = f; break; }
    wQ = minF >= 0 ? minF : 0;
  }
  if (bK < 0) {
    let maxF = -1;
    for (let f = bkF + 1; f < 8; f++) if (board[56 + f] === 12) maxF = f;
    bK = maxF >= 0 ? maxF : 7;
  }
  if (bQ < 0) {
    let minF = -1;
    for (let f = 0; f < bkF; f++) if (board[56 + f] === 12) { minF = f; break; }
    bQ = minF >= 0 ? minF : 0;
  }

  const g = {
    board: board,
    turn: parts[1] === 'b' ? 1 : 0,
    castle: castle,
    rooks: [wK, wQ, bK, bQ],
    ep: parts[3] && parts[3] !== '-' ? chessSq(parts[3]) : -1,
    half: Number(parts[4]) || 0,
    full: Number(parts[5]) || 1,
    keys: []
  };
  g.keys = [chessKey(g)];
  return g;
}

const chessNew = () => chessFromFen(CHESS_START_FEN);

const CHESS_960_KNIGHTS = [
  [0, 1], [0, 2], [0, 3], [0, 4],
  [1, 2], [1, 3], [1, 4],
  [2, 3], [2, 4],
  [3, 4]
];

/** Chess960 (Fischer Random) starting position (0-959, Scharnagl numbering) as FEN. */
function chess960Start(n) {
  const num = Math.max(0, Math.min(959, Number(n) || 0));
  const row = new Array(8).fill('');
  const b1 = num % 4;
  row[2 * b1 + 1] = 'B';
  const n1 = Math.floor(num / 4);
  const b2 = n1 % 4;
  row[2 * b2] = 'B';
  const n2 = Math.floor(n1 / 4);
  const q = n2 % 6;
  let emptyCount = 0;
  for (let f = 0; f < 8; f++) {
    if (!row[f]) {
      if (emptyCount === q) { row[f] = 'Q'; break; }
      emptyCount++;
    }
  }
  const n3 = Math.floor(n2 / 6);
  const [k1, k2] = CHESS_960_KNIGHTS[n3];
  const empties = [];
  for (let f = 0; f < 8; f++) if (!row[f]) empties.push(f);
  row[empties[k1]] = 'N';
  row[empties[k2]] = 'N';
  const rest = [];
  for (let f = 0; f < 8; f++) if (!row[f]) rest.push(f);
  row[rest[0]] = 'R';
  row[rest[1]] = 'K';
  row[rest[2]] = 'R';

  const w = row.join('');
  const b = w.toLowerCase();
  return `${b}/pppppppp/8/8/8/8/PPPPPPPP/${w} w KQkq - 0 1`;
}

const chess960Random = (rnd) => {
  const r = typeof rnd === 'function' ? rnd() : (typeof rnd === 'number' ? rnd : Math.random());
  return chess960Start(Math.floor(r * 960));
};

function chessPlacement(board) {
  let out = '';
  for (let r = 7; r >= 0; r--) {
    let run = 0;
    for (let f = 0; f < 8; f++) {
      const pc = board[r * 8 + f];
      if (!pc) { run++; continue; }
      if (run) { out += run; run = 0; }
      const l = CHESS_LETTERS[pc & 7];
      out += pc >> 3 ? l : l.toUpperCase();
    }
    if (run) out += run;
    if (r) out += '/';
  }
  return out;
}

function chessCastleText(c, g) {
  if (typeof c === 'object' && c !== null) { g = c; c = g.castle; }
  c = Number(c) || 0;
  if (!c) return '-';
  if (!g || !g.board) {
    return ((c & 1 ? 'K' : '') + (c & 2 ? 'Q' : '') + (c & 4 ? 'k' : '') + (c & 8 ? 'q' : '')) || '-';
  }
  const rooks = g.rooks || [7, 0, 7, 0];
  const b = g.board;
  let wk = -1, bk = -1;
  for (let sq = 0; sq < 64; sq++) {
    if (b[sq] === 6) wk = sq;
    else if (b[sq] === 14) bk = sq;
  }
  let out = '';
  if (c & 1) {
    const rf = rooks[0];
    const wkF = wk >= 0 ? (wk & 7) : 4;
    let maxF = -1;
    for (let f = wkF + 1; f < 8; f++) if (b[f] === 4) maxF = f;
    out += (maxF === rf) ? 'K' : CHESS_FILES[rf].toUpperCase();
  }
  if (c & 2) {
    const rf = rooks[1];
    const wkF = wk >= 0 ? (wk & 7) : 4;
    let minF = 8;
    for (let f = 0; f < wkF; f++) if (b[f] === 4) { minF = f; break; }
    out += (minF === rf) ? 'Q' : CHESS_FILES[rf].toUpperCase();
  }
  if (c & 4) {
    const rf = rooks[2];
    const bkF = bk >= 0 ? (bk & 7) : 4;
    let maxF = -1;
    for (let f = bkF + 1; f < 8; f++) if (b[56 + f] === 12) maxF = f;
    out += (maxF === rf) ? 'k' : CHESS_FILES[rf];
  }
  if (c & 8) {
    const rf = rooks[3];
    const bkF = bk >= 0 ? (bk & 7) : 4;
    let minF = 8;
    for (let f = 0; f < bkF; f++) if (b[56 + f] === 12) { minF = f; break; }
    out += (minF === rf) ? 'q' : CHESS_FILES[rf];
  }
  return out || '-';
}

function chessFen(g) {
  return [chessPlacement(g.board), g.turn ? 'b' : 'w', chessCastleText(g.castle, g), g.ep >= 0 ? chessSqName(g.ep) : '-', g.half | 0, g.full || 1].join(' ');
}

/**
 * Start FEN with one piece removed as odds (and castling right lost with the rook).
 * kind: 'pawn' (f-pawn) | 'knight' (b-knight) | 'rook' (a-rook) | 'queen'
 * side: 'w' | 'b' (or 0 | 1)
 */
function chessHandicapFen(kind, side) {
  const g = chessFromFen(CHESS_START_FEN);
  const s = (side === 'b' || side === 1) ? 1 : 0;
  let sq = -1;
  if (kind === 'pawn') {
    sq = s === 0 ? chessSq('f2') : chessSq('f7');
  } else if (kind === 'knight') {
    sq = s === 0 ? chessSq('b1') : chessSq('b8');
  } else if (kind === 'rook') {
    sq = s === 0 ? chessSq('a1') : chessSq('a8');
    if (s === 0) g.castle &= ~2;
    else g.castle &= ~8;
  } else if (kind === 'queen') {
    sq = s === 0 ? chessSq('d1') : chessSq('d8');
  }
  if (sq >= 0) g.board[sq] = 0;
  return chessFen(g);
}

/**
 * Any start without the giver's piece: the standard start through
 * chessHandicapFen; a 960 row the same way - the f-pawn, or the knight, the
 * rook (castling that side lost with it) or the queen nearest the a-file.
 * kind: 'none' | 'pawn' | 'knight' | 'rook' | 'queen' | 'time' (time takes no piece)
 * side: 'w' | 'b' (or 0 | 1)
 */
function chessOddsFen(fen, kind, side) {
  if (!kind || kind === 'none' || kind === 'time') return fen || CHESS_START_FEN;
  const s = (side === 'b' || side === 1) ? 1 : 0;
  if (!fen || fen === CHESS_START_FEN) return chessHandicapFen(kind, s);
  const g = chessFromFen(fen);
  if (!g) return fen;
  const rank = s ? 56 : 0, own = s ? 8 : 0;
  const find = (k) => { for (let f = 0; f < 8; f++) if (g.board[rank + f] === (k | own)) return rank + f; return -1; };
  let sq = -1;
  if (kind === 'pawn') sq = (s ? 48 : 8) + 5;
  else if (kind === 'knight') sq = find(2);
  else if (kind === 'queen') sq = find(5);
  else if (kind === 'rook') { sq = find(4); g.castle &= ~(s ? 8 : 2); }
  if (sq >= 0) g.board[sq] = 0;
  return chessFen(g);
}

/**
 * The position for threefold repetition: the pieces, the side to move, the
 * castling rights and an en passant square only when a pawn could really take
 * there (FIDE: a position is "the same" only if the same moves are possible).
 */
function chessKey(g) {
  let ep = '-';
  if (g.ep >= 0) {
    const p = chessPos(g);
    if (chessLegalPos(p, true).some(m => (m >> 15) & CHESS_F_EP)) ep = chessSqName(g.ep);
  }
  return [chessPlacement(g.board), g.turn ? 'b' : 'w', chessCastleText(g.castle, g), ep].join(' ');
}

/* --- the moves, as the page and the room see them ------------------------------------- */

const chessPromoLetter = (k) => (k >= 2 && k <= 5 ? CHESS_LETTERS[k] : '');

/** An engine move as { from, to, promo, san, … } for the page. */
function chessMoveInfo(p, m, legal) {
  const from = chessMFrom(m), to = chessMTo(m), flags = chessMFlags(m);
  const pc = p.b[from];
  return {
    from: chessSqName(from), to: chessSqName(to),
    promo: chessPromoLetter(chessMPromo(m)),
    piece: CHESS_LETTERS[pc & 7],
    capture: !!(flags & CHESS_F_CAP),
    ep: !!(flags & CHESS_F_EP),
    castle: flags & CHESS_F_CASTLE ? ((to & 7) === 6 ? 'short' : 'long') : '',
    san: chessSanPos(p, m, legal),
    uci: chessUciOf(p, m)
  };
}

/**
 * The move as stored in a game's record. Castling where the king doesn't go two squares (Chess960:
 * king f1 and rook h1) is stored as the king taking its own rook - the king step to the same
 * square is a different legal move, and chessFind takes the king-to-rook form as castling.
 */
function chessUciOf(p, m) {
  const from = chessMFrom(m), to = chessMTo(m);
  if ((chessMFlags(m) & CHESS_F_CASTLE) && Math.abs(to - from) !== 2) {
    const isShort = (to & 7) === 6;
    const rooks = p.rooks || [7, 0, 7, 0];
    return chessSqName(from) + chessSqName((p.side ? 56 : 0) + rooks[p.side ? (isShort ? 2 : 3) : (isShort ? 0 : 1)]);
  }
  return chessSqName(from) + chessSqName(to) + chessPromoLetter(chessMPromo(m));
}

/** Every legal move of the game, for the page: which squares a piece can go to. */
function chessLegalMoves(g) {
  const p = chessPos(g);
  const legal = chessLegalPos(p);
  return legal.map(m => ({
    from: chessSqName(chessMFrom(m)), to: chessSqName(chessMTo(m)),
    promo: chessPromoLetter(chessMPromo(m)),
    capture: !!(chessMFlags(m) & CHESS_F_CAP)
  }));
}

/** The engine number for { from, to, promo } if it is legal here, else 0. */
function chessFind(p, mv, legal) {
  if (!mv) return 0;
  const from = typeof mv.from === 'number' ? mv.from : chessSq(mv.from);
  let to = typeof mv.to === 'number' ? mv.to : chessSq(mv.to);
  // A move that carries its record form (uci) is read through it: a 960 castle where the king
  // moves one square is written as the king taking its rook, and its from/to alone is the king step.
  if (!mv.hq && typeof mv.uci === 'string' && /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(mv.uci) && chessSq(mv.uci.slice(0, 2)) === from) to = chessSq(mv.uci.slice(2, 4));
  if (from < 0 || to < 0) return 0;
  const want = CHESS_LETTERS.indexOf(String(mv.promo || '').toLowerCase().slice(0, 1));
  const list = legal || chessLegalPos(p);
  for (let i = 0; i < list.length; i++) {
    const m = list[i];
    if (chessMFrom(m) !== from) continue;
    const mTo = chessMTo(m);
    let match = (mTo === to);
    if (!match && (chessMFlags(m) & CHESS_F_CASTLE)) {
      const isShort = (mTo & 7) === 6;
      const rooks = p.rooks || [7, 0, 7, 0];
      const rf = (p.side ? 56 : 0) + rooks[p.side ? (isShort ? 2 : 3) : (isShort ? 0 : 1)];
      if (to === rf) match = true;
    }
    if (!match) continue;
    const pk = chessMPromo(m);
    if (!pk) return m;
    // A promotion needs its piece; one sent without it is the queen.
    if (pk === (want >= 2 && want <= 5 ? want : 5)) return m;
  }
  return 0;
}

/** Standard algebraic notation (Nf3, exd5, O-O, e8=Q+, Qh4#), letters in English; the page draws figurines. */
function chessSanPos(p, m, legal) {
  const from = chessMFrom(m), to = chessMTo(m), flags = chessMFlags(m);
  const pc = p.b[from], kind = pc & 7;
  let san;
  if (flags & CHESS_F_CASTLE) san = (to & 7) === 6 ? 'O-O' : 'O-O-O';
  else {
    const cap = !!(flags & CHESS_F_CAP);
    if (kind === 1) {
      san = (cap ? CHESS_FILES[from & 7] + 'x' : '') + chessSqName(to);
      if (flags & CHESS_F_PROMO) san += '=' + CHESS_LETTERS[chessMPromo(m)].toUpperCase();
    } else {
      // Another piece of the same kind that could go to the same square: say which one moved.
      const all = legal || chessLegalPos(p);
      const twins = all.filter(o => o !== m && chessMTo(o) === to && chessMFrom(o) !== from && p.b[chessMFrom(o)] === pc);
      let dis = '';
      if (twins.length) {
        const sameFile = twins.some(o => (chessMFrom(o) & 7) === (from & 7));
        const sameRank = twins.some(o => (chessMFrom(o) >> 3) === (from >> 3));
        if (!sameFile) dis = CHESS_FILES[from & 7];
        else if (!sameRank) dis = String((from >> 3) + 1);
        else dis = chessSqName(from);
      }
      san = CHESS_LETTERS[kind].toUpperCase() + dis + (cap ? 'x' : '') + chessSqName(to);
    }
  }
  chessDo(p, m);
  if (chessInCheckPos(p)) san += chessLegalPos(p).length ? '+' : '#';
  chessUndo(p);
  return san;
}

/** What each side still has on the board: { w: [kinds], b: [kinds] }, without the kings. */
function chessMaterial(board) {
  const out = { w: [], b: [] };
  for (let sq = 0; sq < 64; sq++) {
    const pc = board[sq];
    if (!pc || (pc & 7) === 6) continue;
    out[pc >> 3 ? 'b' : 'w'].push(pc & 7);
  }
  return out;
}

// A bishop's square colour: 0 dark (a1), 1 light.
const chessSqLight = (sq) => ((sq >> 3) + (sq & 7)) & 1;

/**
 * Nobody can mate: king against king; a king and one bishop or one knight
 * against a king; kings and bishops only, every bishop on squares of one colour.
 */
function chessInsufficient(board) {
  let minors = 0, knights = 0;
  const shades = new Set();
  for (let sq = 0; sq < 64; sq++) {
    const k = board[sq] & 7;
    if (!board[sq] || k === 6) continue;
    if (k === 1 || k === 4 || k === 5) return false;
    minors++;
    if (k === 2) knights++;
    else shades.add(chessSqLight(sq));
  }
  if (minors <= 1) return true;
  return knights === 0 && shades.size === 1;
}

/**
 * Could side `color` (0 white, 1 black) mate at all, with the other side's
 * help? Asked when the other side's time runs out: if not, it is a draw. A
 * pawn, a rook or a queen can; a lone king can't; a lone knight or bishops of
 * one colour only when the other side has something of its own to block with;
 * two minors of any other kind can.
 */
function chessCanMate(board, color) {
  let n = 0, b = 0, other = 0;
  const shades = new Set();
  for (let sq = 0; sq < 64; sq++) {
    const pc = board[sq];
    if (!pc || (pc & 7) === 6) continue;
    if ((pc >> 3) !== color) { other++; continue; }
    const k = pc & 7;
    if (k === 1 || k === 4 || k === 5) return true;
    if (k === 2) n++;
    else { b++; shades.add(chessSqLight(sq)); }
  }
  if (!n && !b) return false;
  if (n + b === 1) return other > 0;
  if (!n && shades.size === 1) return other > 0;
  return true;
}

/**
 * Is the game over? { over, result: 'w' | 'b' | 'd', reason, check }.
 * mate, stalemate, repetition (the same position the third time), fifty
 * (fifty moves each with no capture or pawn move), material (nobody can mate).
 */
function chessStatus(g) {
  const p = chessPos(g);
  const check = chessInCheckPos(p);
  const moves = chessLegalPos(p);
  if (!moves.length) return check ? { over: true, result: p.side ? 'w' : 'b', reason: 'mate', check: true } : { over: true, result: 'd', reason: 'stalemate', check: false };
  if (chessInsufficient(g.board)) return { over: true, result: 'd', reason: 'material', check: check };
  const key = (g.keys || [])[g.keys.length - 1];
  if (key && g.keys.filter(k => k === key).length >= 3) return { over: true, result: 'd', reason: 'repetition', check: check };
  if ((g.half | 0) >= 100) return { over: true, result: 'd', reason: 'fifty', check: check };
  return { over: false, result: '', reason: '', check: check };
}

/**
 * Plays { from, to, promo } on the game if it is legal. Returns null when it
 * isn't, else { from, to, promo, piece, capture (the kind taken, or ''), ep,
 * castle ('short' | 'long' | ''), san, check, status } - status is chessStatus
 * after the move.
 */
function chessPlay(g, mv) {
  // A hidden queen's move from a stored game ('e2e5*', chessFromUci's hq): the pawn on its square is
  // a queen from here on (الوزير المستخبي below). Nothing else ever passes hq, so standard chess is untouched.
  if (mv && mv.hq) return chessHqReveal(g, mv);
  const p = chessPos(g);
  const legal = chessLegalPos(p);
  const m = chessFind(p, mv, legal);
  if (!m) return null;
  const info = chessMoveInfo(p, m, legal);
  const flags = chessMFlags(m);
  const to = chessMTo(m);
  const capSq = flags & CHESS_F_EP ? (p.side ? to + 8 : to - 8) : to;
  const taken = flags & CHESS_F_CAP ? p.b[capSq] : 0;
  chessDo(p, m);
  g.board = p.b.slice();
  g.castle = p.castle;
  g.ep = p.ep;
  g.half = p.half;
  if (g.turn === 1) g.full = (g.full || 1) + 1;
  g.turn = p.side;
  if (g.half === 0) g.keys = [];
  g.keys = (g.keys || []).concat([chessKey(g)]);
  const status = chessStatus(g);
  info.capture = taken ? CHESS_LETTERS[taken & 7] : '';
  info.captureSq = taken ? chessSqName(capSq) : '';
  info.check = status.check;
  info.status = status;
  return info;
}

/** The king's square when the side to move is in check, else ''. */
function chessCheckSq(g) {
  const p = chessPos(g);
  return chessInCheckPos(p) ? chessSqName(p.kings[p.side]) : '';
}

/* --- the clock --------------------------------------------------------------------- */

// The owner's choices: off, 1+0, 3+0, 3+2, 5+0, 10+0 or 15+10 (minutes + seconds added after every move).
const CHESS_CLOCK_IDS = ['off', '1+0', '3+0', '3+2', '5+0', '10+0', '15+10'];
const CHESS_CLOCK_SPEC = {
  '1+0': [1, 0],
  '3+0': [3, 0],
  '3+2': [3, 2],
  '5+0': [5, 0],
  '10+0': [10, 0],
  '15+10': [15, 10]
};

const chessClockId = (v) => (CHESS_CLOCK_IDS.indexOf(String(v)) !== -1 ? String(v) : 'off');

/**
 * A clock for a new game, or null (off). left: each side's time in ms; at: when
 * the side to move's time started running (null until White's first move - the
 * first move is free, the clock starts with Black's).
 * If opts.odds is 'w' or 'b', the side giving odds starts with half the base time.
 */
function chessClockNew(id, opts) {
  const spec = CHESS_CLOCK_SPEC[chessClockId(id)];
  if (!spec) return null;
  const o = typeof opts === 'string' ? { odds: opts } : (opts || {});
  const base = spec[0] * 60000;
  const inc = spec[1] * 1000;
  const left = [base, base];
  if (o.odds === 'w' || o.odds === 0) left[0] = Math.round(base / 2);
  else if (o.odds === 'b' || o.odds === 1) left[1] = Math.round(base / 2);
  return { id: chessClockId(id), base: base, inc: inc, left: left, at: null };
}

/** How much time side `side` has at `now`. */
function chessClockLeft(clock, side, turn, now) {
  if (!clock) return Infinity;
  const run = clock.at !== null && clock.at !== undefined && side === turn ? Math.max(0, now - clock.at) : 0;
  return clock.left[side] - run;
}

/** Has the side to move run out of time (beyond `grace` ms)? */
const chessClockFlagged = (clock, turn, now, grace) => !!clock && clock.at !== null && clock.at !== undefined && chessClockLeft(clock, turn, turn, now) < -(grace || 0);

/**
 * The side to move has moved at `now`: their time comes off, the increment is
 * added, and the other side's starts. False (and nothing changed) if they had
 * run out of time beyond `grace` first. The first move of the game is free.
 */
function chessClockPress(clock, side, now, grace, firstMove) {
  if (!clock) return true;
  if (chessClockFlagged(clock, side, now, grace)) return false;
  if (clock.at !== null && clock.at !== undefined) clock.left[side] = Math.max(0, chessClockLeft(clock, side, side, now)) + clock.inc;
  else if (!firstMove) clock.left[side] += clock.inc;
  clock.at = now;
  return true;
}

/** Side `side` has run out of time: the other side wins, or it's a draw if they have nothing to mate with. */
const chessFlagResult = (board, side) => (chessCanMate(board, side ^ 1) ? (side ? 'w' : 'b') : 'd');

/* --- a match in a bracket: the tournament's adapter ------------------------------------ */

/**
 * The owner's rule for a drawn match in a tournament: replay once with the
 * colours swapped; drawn again, one Armageddon game, where a draw counts as a
 * win for Black. match = { first: 'a' | 'b' (who has White in game 1),
 * games: [{ white: 'a' | 'b', result: 'w' | 'b' | 'd', armageddon }] }.
 * Returns { done: true, winner: 'a' | 'b' } or { done: false, white, armageddon }.
 * `rnd` picks White for the Armageddon game (drawn by lot).
 */
function chessMatchNext(match, rnd) {
  const games = (match && match.games) || [];
  const first = match && match.first === 'b' ? 'b' : 'a';
  const other = (x) => (x === 'a' ? 'b' : 'a');
  if (!games.length) return { done: false, white: first, armageddon: false };
  const last = games[games.length - 1];
  const result = last.armageddon ? chessArmageddonResult(last.result) : last.result;
  if (result === 'w') return { done: true, winner: last.white };
  if (result === 'b') return { done: true, winner: other(last.white) };
  if (games.length === 1) return { done: false, white: other(last.white), armageddon: false };
  const r = typeof rnd === 'function' ? rnd() : Math.random();
  return { done: false, white: r < 0.5 ? 'a' : 'b', armageddon: true };
}

/** Armageddon: a draw is a win for Black. */
const chessArmageddonResult = (result) => (result === 'd' ? 'b' : result);

/* --- the phone's player --------------------------------------------------------------- */

// Piece-square tables (Tomasz Michniewski's "simplified evaluation function"),
// written from White's side with a8 first: a white piece on sq reads [sq ^ 56].
const CHESS_PST = [
  null,
  [0, 0, 0, 0, 0, 0, 0, 0, 50, 50, 50, 50, 50, 50, 50, 50, 10, 10, 20, 30, 30, 20, 10, 10, 5, 5, 10, 25, 25, 10, 5, 5,
    0, 0, 0, 20, 20, 0, 0, 0, 5, -5, -10, 0, 0, -10, -5, 5, 5, 10, 10, -20, -20, 10, 10, 5, 0, 0, 0, 0, 0, 0, 0, 0],
  [-50, -40, -30, -30, -30, -30, -40, -50, -40, -20, 0, 0, 0, 0, -20, -40, -30, 0, 10, 15, 15, 10, 0, -30, -30, 5, 15, 20, 20, 15, 5, -30,
    -30, 0, 15, 20, 20, 15, 0, -30, -30, 5, 10, 15, 15, 10, 5, -30, -40, -20, 0, 5, 5, 0, -20, -40, -50, -40, -30, -30, -30, -30, -40, -50],
  [-20, -10, -10, -10, -10, -10, -10, -20, -10, 0, 0, 0, 0, 0, 0, -10, -10, 0, 5, 10, 10, 5, 0, -10, -10, 5, 5, 10, 10, 5, 5, -10,
    -10, 0, 10, 10, 10, 10, 0, -10, -10, 10, 10, 10, 10, 10, 10, -10, -10, 5, 0, 0, 0, 0, 5, -10, -20, -10, -10, -10, -10, -10, -10, -20],
  [0, 0, 0, 0, 0, 0, 0, 0, 5, 10, 10, 10, 10, 10, 10, 5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5,
    -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, 0, 0, 0, 5, 5, 0, 0, 0],
  [-20, -10, -10, -5, -5, -10, -10, -20, -10, 0, 0, 0, 0, 0, 0, -10, -10, 0, 5, 5, 5, 5, 0, -10, -5, 0, 5, 5, 5, 5, 0, -5,
    0, 0, 5, 5, 5, 5, 0, -5, -10, 5, 5, 5, 5, 5, 0, -10, -10, 0, 5, 0, 0, 0, 0, -10, -20, -10, -10, -5, -5, -10, -10, -20],
  [-30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30,
    -20, -30, -30, -40, -40, -30, -30, -20, -10, -20, -20, -20, -20, -20, -20, -10, 20, 20, 0, 0, 0, 0, 20, 20, 20, 30, 10, 0, 0, 10, 30, 20]
];
const CHESS_KING_END = [-50, -40, -30, -20, -20, -30, -40, -50, -30, -20, -10, 0, 0, -10, -20, -30, -30, -10, 20, 30, 30, 20, -10, -30, -30, -10, 30, 40, 40, 30, -10, -30,
  -30, -10, 30, 40, 40, 30, -10, -30, -30, -10, 20, 30, 30, 20, -10, -30, -30, -30, 0, 0, 0, 0, -30, -30, -50, -30, -30, -30, -30, -30, -30, -50];
// A pawn further up the board is worth more once the pieces are off: by rank, from its own side.
const CHESS_PAWN_END = [0, 0, 10, 20, 35, 60, 100, 0];
const CHESS_PHASE = [0, 0, 1, 1, 2, 4, 0];

const chessCenterDist = (sq) => Math.max(3 - (sq & 7), (sq & 7) - 4) + Math.max(3 - (sq >> 3), (sq >> 3) - 4);

/** The position from the side to move's point of view, in hundredths of a pawn. */
function chessEvaluate(p) {
  const b = p.b;
  let mg = [0, 0], eg = [0, 0], phase = 0, mat = [0, 0], pawns = [0, 0], bishops = [0, 0];
  for (let sq = 0; sq < 64; sq++) {
    const pc = b[sq];
    if (!pc) continue;
    const c = pc >> 3, k = pc & 7;
    const i = c ? sq : sq ^ 56;
    if (k === 6) { mg[c] += CHESS_PST[6][i]; eg[c] += CHESS_KING_END[i]; continue; }
    const v = CHESS_VALUE[k] + CHESS_PST[k][i];
    mg[c] += v; eg[c] += v;
    mat[c] += CHESS_VALUE[k];
    phase += CHESS_PHASE[k];
    if (k === 1) { pawns[c]++; eg[c] += CHESS_PAWN_END[c ? 7 - (sq >> 3) : sq >> 3]; }
    if (k === 3) bishops[c]++;
  }
  if (bishops[0] >= 2) { mg[0] += 30; eg[0] += 40; }
  if (bishops[1] >= 2) { mg[1] += 30; eg[1] += 40; }
  const ph = Math.min(24, phase);
  let score = Math.round(((mg[0] - mg[1]) * ph + (eg[0] - eg[1]) * (24 - ph)) / 24);
  // Mating a lone king: drive it to the edge and bring your own king close.
  const lead = mat[0] - mat[1];
  if (Math.abs(lead) >= 300) {
    const strong = lead > 0 ? 0 : 1, weak = strong ^ 1;
    if (!pawns[weak] && mat[weak] <= 330) {
      const wk = p.kings[weak], sk = p.kings[strong];
      const dist = Math.abs((wk & 7) - (sk & 7)) + Math.abs((wk >> 3) - (sk >> 3));
      const mop = 10 * chessCenterDist(wk) + 4 * (14 - dist);
      score += strong ? -mop : mop;
    }
  }
  return p.side ? -score : score;
}

const CHESS_MATE = 100000;
const CHESS_INF = 1000000;

/* --- the computer's strength: a rating from 400 to 2000 --------------------------------- */

// The owner's choice (23 Sep 2026): the computer has a rating, 400 to 2000 in
// steps of 100, and its strength really follows the number. A low rating
// looks one move ahead with no look at the captures that follow (so it
// leaves pieces hanging and grabs defended ones), wobbles its judgement, and
// now and then plays a move at random - the way a beginner does; each step
// up looks further, wobbles less and slips less, and 2000 searches for as
// long as a phone can spare (1.5 s) with none of it.
const CHESS_ELO_MIN = 400, CHESS_ELO_MAX = 2000, CHESS_ELO_STEP = 100;
const CHESS_ELO_DEPTH = [1, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 5, 5, 5, 6, 30, 30];

const chessElo = (v) => {
  const n = Math.round((Number(v) || 1200) / CHESS_ELO_STEP) * CHESS_ELO_STEP;
  return Math.max(CHESS_ELO_MIN, Math.min(CHESS_ELO_MAX, n));
};

/** What a rating means to the search: how deep, how long, how many positions, how much it wobbles and slips. */
function chessEloSettings(elo) {
  const e = chessElo(elo);
  const t = (e - CHESS_ELO_MIN) / (CHESS_ELO_MAX - CHESS_ELO_MIN);
  return {
    elo: e,
    depth: CHESS_ELO_DEPTH[(e - CHESS_ELO_MIN) / CHESS_ELO_STEP],
    nodes: Math.round(1500 * Math.pow(400, t)),
    ms: Math.round(120 + 1380 * t),
    noise: Math.round(220 * Math.pow(1 - t, 2)),
    blunder: 0.25 * Math.pow(1 - t, 3),
    qdepth: e < 700 ? 0 : e < 1000 ? 2 : 8
  };
}

/** A rating's name: 'beginner' (400-700), 'intermediate' (800-1200), 'strong' (1300-1600), 'expert' (1700-2000). */
const chessEloBand = (elo) => { const e = chessElo(elo); return e < 800 ? 'beginner' : e < 1300 ? 'intermediate' : e < 1700 ? 'strong' : 'expert'; };

// The old three levels, as ratings.
const CHESS_LEVEL_ELO = { easy: 600, medium: 1200, hard: 1800 };

/**
 * The phone's move: { from, to, promo } (never an illegal one), or null when
 * there is none. Iterative deepening alpha-beta with a table of positions
 * seen, the table's move and captures (the most valuable victim by the least
 * valuable attacker) first, killer moves and history, a check extension, a
 * null move, late moves searched shallower, and a quiescence search of
 * captures at the leaves. It stops at its time budget AND at a ceiling of
 * positions (a clock that stands still - a test, a throttled tab - can't hold
 * it for ever; see Traps), keeping the best move of the last depth it finished.
 * opts: { elo (or level), ms, nodes, depth, rnd, now } - the rating's numbers, overridden.
 */
function chessStyleBonus(p, m, style, g, side) {
  if (!style) return 0;
  const from = chessMFrom(m), to = chessMTo(m), flags = chessMFlags(m);
  const pc = p.b[to];
  const kind = pc & 7;
  let bonus = 0;

  if (style === 'attack') {
    if (chessInCheckPos(p)) bonus += 50;
    const enemyKing = p.kings[side ^ 1];
    if (enemyKing >= 0) {
      const ring = CHESS_KING[enemyKing];
      const attacks = chessAttacksFrom(p.b, to);
      for (let i = 0; i < ring.length; i++) {
        if (attacks.indexOf(ring[i]) !== -1) bonus += 15;
      }
    }
  } else if (style === 'solid') {
    const isEarly = (g && g.full ? g.full <= 8 : true);
    if (isEarly && kind === 5) bonus -= 40;
    const mat = chessMaterial(p.b);
    const wVal = mat.w.reduce((s, k) => s + CHESS_VALUE[k], 0);
    const bVal = mat.b.reduce((s, k) => s + CHESS_VALUE[k], 0);
    const diff = side === 0 ? (wVal - bVal) : (bVal - wVal);
    if (diff >= -50 && (flags & CHESS_F_CAP)) bonus += 30;
    const myKing = p.kings[side];
    if (myKing >= 0 && kind === 1) {
      const kFile = myKing & 7;
      const pFile = from & 7;
      if (Math.abs(pFile - kFile) <= 1) {
        const homeRank = side === 0 ? 1 : 6;
        if ((from >> 3) === homeRank) bonus -= 25;
      }
    }
    if (flags & CHESS_F_CASTLE) bonus += 25;
  }
  return bonus;
}

function chessBestMove(g, opts) {
  const o = opts || {};
  const L = chessEloSettings(o.elo !== undefined ? o.elo : (CHESS_LEVEL_ELO[o.level] || 1200));
  const rnd = typeof o.rnd === 'function' ? o.rnd : Math.random;
  const clockNow = typeof o.now === 'function' ? o.now : () => Date.now();
  const p = chessPos(g);
  // A hidden queen of its own (الوزير المستخبي): its queen moves are considered at the root only;
  // deeper, every hidden queen is the pawn it looks like.
  const extra = typeof o.hq === 'number' && o.hq >= 0 ? chessHqEngine(p, o.hq) : [];
  const root = chessLegalPos(p).concat(extra);
  if (!root.length) return null;
  const out = (m) => {
    if (m & CHESS_HQ_BIT) return { from: chessSqName(chessMFrom(m)), to: chessSqName(chessMTo(m)), promo: chessPromoLetter(chessMPromo(m)), hq: true };
    // A 960 castle where the king moves one square goes as the king taking its rook (chessUciOf), as
    // the record writes it: its from/to alone is the plain king step, and a room's move keeps only from/to.
    return chessFromUci(chessUciOf(p, m));
  };
  if (root.length === 1) return out(root[0]);
  if (L.blunder && rnd() < L.blunder) return out(root[Math.floor(rnd() * root.length)]);
  const res = chessSearch(p, g, {
    depth: o.depth || L.depth, ms: o.ms || L.ms, nodes: o.nodes || L.nodes, noise: o.noise !== undefined ? o.noise : L.noise,
    qdepth: L.qdepth, rnd: rnd, now: clockNow, style: o.style, extra: extra
  });
  return out(res.move || root[0]);
}

function chessSearch(p, g, o) {
  const start = o.now();
  const deadline = start + o.ms;
  const qmax = o.qdepth === undefined ? 8 : o.qdepth;
  const S = {
    nodes: 0, stop: false, must: true,
    tt: new Map(),
    killers: [], history: new Int32Array(64 * 64),
    path: []          // the hashes on the way here, for repetition
  };
  // The game's own history since the last capture or pawn move: a position met again there is a draw.
  const seen = new Set();
  (g.keys || []).slice(0, -1).forEach(k => {
    try { const q = chessPos(chessFromFen(k + ' 0 1')); seen.add(q.lo + ':' + q.hi); } catch (e) {}
  });
  const timeUp = () => {
    if (S.must) return false;
    if (S.nodes >= o.nodes || o.now() >= deadline) S.stop = true;
    return S.stop;
  };

  const mvvLva = (m) => {
    const t = p.b[chessMTo(m)];
    const victim = chessMFlags(m) & CHESS_F_EP ? 1 : (t & 7);
    return victim * 10 - (p.b[chessMFrom(m)] & 7);
  };
  const order = (moves, ply, ttMove) => {
    const k = S.killers[ply] || [];
    const scored = moves.map(m => {
      let s;
      if (m === ttMove) s = 1e9;
      else if (chessMFlags(m) & (CHESS_F_CAP | CHESS_F_PROMO)) s = 1e8 + mvvLva(m) * 100 + chessMPromo(m);
      else if (m === k[0]) s = 9e7;
      else if (m === k[1]) s = 8e7;
      else s = S.history[chessMFrom(m) * 64 + chessMTo(m)];
      return [s, m];
    });
    scored.sort((a, b) => b[0] - a[0]);
    return scored.map(x => x[1]);
  };

  const quiesce = (alpha, beta, ply, qd) => {
    S.nodes++;
    if ((S.nodes & 1023) === 0 && timeUp()) return 0;
    if (S.stop) return 0;
    const inCheck = chessInCheckPos(p);
    if (!inCheck || qd >= qmax) {
      const stand = chessEvaluate(p);
      if (stand >= beta) return stand;
      if (stand > alpha) alpha = stand;
      if (qd >= qmax) return stand;
    }
    const moves = order(chessGen(p, [], !inCheck), ply, 0);
    const side = p.side;
    let legal = 0;
    for (let i = 0; i < moves.length; i++) {
      const m = moves[i];
      chessDo(p, m);
      if (chessAttacked(p.b, p.kings[side], side ^ 1)) { chessUndo(p); continue; }
      legal++;
      const sc = -quiesce(-beta, -alpha, ply + 1, qd + 1);
      chessUndo(p);
      if (S.stop) return 0;
      if (sc >= beta) return sc;
      if (sc > alpha) alpha = sc;
    }
    if (inCheck && !legal) return -CHESS_MATE + ply;
    return alpha;
  };

  const negamax = (depth, alpha, beta, ply, allowNull) => {
    S.nodes++;
    if ((S.nodes & 1023) === 0 && timeUp()) return 0;
    if (S.stop) return 0;
    const key = p.lo + ':' + p.hi;
    if (ply > 0) {
      if (p.half >= 100) return 0;
      if (seen.has(key) || S.path.indexOf(key) !== -1) return 0;
      // Mate distance: nothing here can be better than mating at once.
      if (alpha < -CHESS_MATE + ply) alpha = -CHESS_MATE + ply;
      if (beta > CHESS_MATE - ply) beta = CHESS_MATE - ply;
      if (alpha >= beta) return alpha;
    }
    const inCheck = chessInCheckPos(p);
    if (inCheck) depth++;
    if (depth <= 0) return quiesce(alpha, beta, ply, 0);
    const ent = S.tt.get(p.lo);
    let ttMove = 0;
    if (ent && ent[0] === p.hi) {
      ttMove = ent[4];
      if (ply > 0 && ent[1] >= depth) {
        let sc = ent[3];
        if (sc > CHESS_MATE - 1000) sc -= ply; else if (sc < -CHESS_MATE + 1000) sc += ply;
        if (ent[2] === 0) return sc;
        if (ent[2] === 1 && sc >= beta) return sc;
        if (ent[2] === 2 && sc <= alpha) return sc;
      }
    }
    const side = p.side;
    // A null move: if passing still leaves us above beta, this line is good enough.
    if (allowNull && !inCheck && depth >= 3 && ply > 0 && beta < CHESS_MATE - 1000) {
      let big = 0;
      for (let sq = 0; sq < 64; sq++) { const pc = p.b[sq]; if (pc && (pc >> 3) === side && (pc & 7) > 1 && (pc & 7) < 6) { big++; break; } }
      if (big && chessEvaluate(p) >= beta) {
        chessDoNull(p);
        S.path.push(key);
        const sc = -negamax(depth - 3, -beta, -beta + 1, ply + 1, false);
        S.path.pop();
        chessUndoNull(p);
        if (S.stop) return 0;
        if (sc >= beta) return beta;
      }
    }
    const moves = order(chessGen(p, []), ply, ttMove);
    const a0 = alpha;
    let best = -CHESS_INF, bestMove = 0, legal = 0;
    S.path.push(key);
    for (let i = 0; i < moves.length; i++) {
      const m = moves[i];
      chessDo(p, m);
      if (chessAttacked(p.b, p.kings[side], side ^ 1)) { chessUndo(p); continue; }
      legal++;
      const quiet = !(chessMFlags(m) & (CHESS_F_CAP | CHESS_F_PROMO));
      let sc;
      if (legal > 4 && depth >= 3 && quiet && !inCheck && !chessInCheckPos(p)) {
        sc = -negamax(depth - 2, -alpha - 1, -alpha, ply + 1, true);
        if (sc > alpha && !S.stop) sc = -negamax(depth - 1, -beta, -alpha, ply + 1, true);
      } else sc = -negamax(depth - 1, -beta, -alpha, ply + 1, true);
      chessUndo(p);
      if (S.stop) { S.path.pop(); return 0; }
      if (sc > best) { best = sc; bestMove = m; }
      if (sc > alpha) alpha = sc;
      if (alpha >= beta) {
        if (quiet) {
          const k = S.killers[ply] || (S.killers[ply] = [0, 0]);
          if (k[0] !== m) { k[1] = k[0]; k[0] = m; }
          S.history[chessMFrom(m) * 64 + chessMTo(m)] += depth * depth;
        }
        break;
      }
    }
    S.path.pop();
    if (!legal) return inCheck ? -CHESS_MATE + ply : 0;
    let store = best;
    if (store > CHESS_MATE - 1000) store += ply; else if (store < -CHESS_MATE + 1000) store -= ply;
    if (S.tt.size > 400000) S.tt.clear();
    S.tt.set(p.lo, [p.hi, depth, best >= beta ? 1 : best <= a0 ? 2 : 0, store, bestMove]);
    return best;
  };

  // The root: every legal move (or only the ones asked about: chessCompareMoves), in the order the last depth ranked them.
  let rootMoves = order(o.only ? o.only.slice() : chessLegalPos(p).concat(o.extra || []), 0, 0);
  // A hidden queen's move at the root: the pawn becomes a queen first (and back after), the hash with it.
  const doRoot = (m) => {
    if (!(m & CHESS_HQ_BIT)) { chessDo(p, m); return; }
    const from = chessMFrom(m), pawn = p.b[from], queen = (pawn & 8) | 5;
    p.hqSave = [from, pawn, p.lo, p.hi];
    p.lo ^= CHESS_Z[0].piece[pawn * 64 + from] ^ CHESS_Z[0].piece[queen * 64 + from];
    p.hi ^= CHESS_Z[1].piece[pawn * 64 + from] ^ CHESS_Z[1].piece[queen * 64 + from];
    p.b[from] = queen;
    chessDo(p, m);
  };
  const undoRoot = (m) => {
    chessUndo(p);
    if (!(m & CHESS_HQ_BIT)) return;
    const sv = p.hqSave;
    p.b[sv[0]] = sv[1]; p.lo = sv[2]; p.hi = sv[3];
  };
  let bestMove = rootMoves[0], bestScore = -CHESS_INF, done = 0;
  const noise = {};
  if (o.noise) rootMoves.forEach(m => { noise[m] = Math.round((o.rnd() * 2 - 1) * o.noise); });
  const rootKey = p.lo + ':' + p.hi;
  let lastCompletedScores = [], currentScores = [];
  const side = p.side;
  for (let depth = 1; depth <= o.depth; depth++) {
    S.must = depth === 1;
    const scores = [];
    currentScores = scores;
    let alpha = -CHESS_INF, iterBest = 0, iterScore = -CHESS_INF;
    S.path = [rootKey];
    for (let i = 0; i < rootMoves.length; i++) {
      const m = rootMoves[i];
      doRoot(m);
      const sBonus = o.style ? chessStyleBonus(p, m, o.style, g, side) : 0;
      const fullWin = !!(o.noise || (o.lines && i < o.lines));
      const sc = -negamax(depth - 1, -CHESS_INF, fullWin ? CHESS_INF : -alpha, 1, true) + (noise[m] || 0) + sBonus;
      undoRoot(m);
      if (S.stop) break;
      scores.push([sc, m]);
      if (sc > iterScore) { iterScore = sc; iterBest = m; }
      if (sc > alpha) alpha = sc;
    }
    if (S.stop) {
      // A better first move found before time ran out is still better.
      if (iterBest && iterScore > bestScore && scores.length) { bestMove = iterBest; bestScore = iterScore; }
      break;
    }
    bestMove = iterBest; bestScore = iterScore; done = depth;
    scores.sort((a, b) => b[0] - a[0]);
    lastCompletedScores = scores.slice();
    rootMoves = scores.map(x => x[1]).concat(rootMoves.filter(m => !scores.some(x => x[1] === m)));
    if (Math.abs(bestScore) > CHESS_MATE - 1000) break;       // a mate found: no need to look deeper
  }
  let ranked = lastCompletedScores;
  if (!ranked.length || (currentScores.length >= Math.min(rootMoves.length, o.lines || 1) && currentScores.length > ranked.length)) {
    currentScores.sort((a, b) => b[0] - a[0]);
    ranked = currentScores.slice();
  }
  const seenRoot = new Set(ranked.map(x => x[1]));
  for (let i = 0; i < rootMoves.length; i++) {
    if (!seenRoot.has(rootMoves[i])) ranked.push([-CHESS_INF, rootMoves[i]]);
  }
  // The line it expects: the best move, then the table's best move from each position after it.
  const pv = [];
  if (o.pv && bestMove && !(bestMove & CHESS_HQ_BIT)) {
    let steps = 0;
    const walk = [bestMove];
    chessDo(p, bestMove); steps++;
    while (steps < 8) {
      const ent = S.tt.get(p.lo);
      if (!ent || ent[0] !== p.hi || !ent[4]) break;
      const m = ent[4];
      if (chessLegalPos(p).indexOf(m) === -1) break;
      walk.push(m);
      chessDo(p, m); steps++;
    }
    while (steps--) chessUndo(p);
    walk.forEach(m => pv.push(m));
  }
  return { move: bestMove, score: bestScore, depth: done, nodes: S.nodes, ms: o.now() - start, pv: pv, ranked: ranked };
}

/* ============================================================================
   The coach: what the engine sees, said in plain words
   ----------------------------------------------------------------------------
   The owner's coach mode (23 Sep 2026): a live coach against the computer (a
   warning before a blunder, a hint, a word after each of your moves, the
   pieces left hanging) and a review after every game (every move rated, an
   accuracy for each player, the evaluation as a graph, the key moments). All
   of it is worked out here, from the positions: a reason is a key and its
   facts ({ k: 'hang', piece: 'q', sq: 'd4' }), which the page turns into a
   sentence in Arabic or English. Nothing here is vague: a reason is only
   given when the position shows it (a piece that can be taken, a fork, a pin,
   a mate, material won or lost, the king's safety, development and the
   centre in the opening).

   The analysis is the search above with no wobble, bounded by a count of
   positions (not only time), so a review of a stored game comes out the same
   every time on a phone that isn't starved of time.
   ========================================================================= */

const CHESS_ANALYSE_NODES = 30000;

// How much worse than the engine's move (in hundredths of a pawn, after a
// score is held within ±1000 so a won game stays won) makes each verdict.
const CHESS_CLASS_LIMITS = { best: 15, good: 50, inaccuracy: 100, mistake: 300 };

/** A verdict from the centipawns lost: best, good, inaccuracy, mistake or blunder. */
function chessClassify(loss) {
  const l = Math.max(0, Number(loss) || 0);
  if (l <= CHESS_CLASS_LIMITS.best) return 'best';
  if (l < CHESS_CLASS_LIMITS.good) return 'good';
  if (l < CHESS_CLASS_LIMITS.inaccuracy) return 'inaccuracy';
  if (l < CHESS_CLASS_LIMITS.mistake) return 'mistake';
  return 'blunder';
}

/** A score held within ±1000 (a mate counts as the full 1000), for losses, accuracy and the graph. */
const chessClampCp = (score) => Math.max(-1000, Math.min(1000, Math.abs(score) > CHESS_MATE - 1000 ? Math.sign(score) * 1000 : score));

/** Winning chances in percent from a score (Lichess's curve). */
const chessWinPct = (cp) => 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * chessClampCp(cp))) - 1);

/** A move's accuracy from the winning chances it gave away (Lichess's formula): 100 for the engine's move. */
function chessMoveAccuracy(before, after) {
  const drop = Math.max(0, chessWinPct(before) - chessWinPct(after));
  return Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * drop) - 3.1669));
}

/** Moves to mate from a search score (positive: the side to move mates), or 0. */
const chessMateIn = (score) => (Math.abs(score) > CHESS_MATE - 1000 ? Math.sign(score) * Math.ceil((CHESS_MATE - Math.abs(score)) / 2) : 0);

/**
 * The engine's view of a position: { move, san, score (for the side to move),
 * mate (moves to mate, + for the side to move, - against), pv: [{ from, to,
 * promo, san }] }; a game over has no move. opts: { nodes, ms, now }.
 */
function chessAnalyse(g, opts) {
  const o = opts || {};
  const numLines = Math.max(1, Number(o.lines) || 1);
  const st = chessStatus(g);
  if (st.over) {
    const mated = st.reason === 'mate';
    const base = { over: true, move: null, san: '', score: mated ? -CHESS_MATE : 0, mate: 0, mated: mated, pv: [] };
    if (numLines > 1) base.lines = [];
    return base;
  }
  const p = chessPos(g);
  const res = chessSearch(p, g, {
    depth: o.depth || 30, ms: o.ms || 60000, nodes: o.nodes || CHESS_ANALYSE_NODES, noise: 0, qdepth: 8,
    rnd: () => 0.5, now: typeof o.now === 'function' ? o.now : () => Date.now(), pv: true,
    lines: numLines
  });
  const pv = [];
  res.pv.forEach(m => {
    const legal = chessLegalPos(p);
    pv.push({ from: chessSqName(chessMFrom(m)), to: chessSqName(chessMTo(m)), promo: chessPromoLetter(chessMPromo(m)), san: chessSanPos(p, m, legal), uci: chessUciOf(p, m) });
    chessDo(p, m);
  });
  for (let i = 0; i < res.pv.length; i++) chessUndo(p);
  const first = pv[0] || null;
  const out = {
    over: false, move: first ? { from: first.from, to: first.to, promo: first.promo, uci: first.uci } : null, san: first ? first.san : '',
    score: res.score, mate: chessMateIn(res.score), pv: pv, depth: res.depth
  };
  if (numLines > 1) {
    const legalAll = chessLegalPos(p);
    const ranked = res.ranked || [];
    out.lines = ranked.slice(0, numLines).map(entry => {
      const m = entry[1];
      const sc = entry[0];
      const from = chessSqName(chessMFrom(m));
      const to = chessSqName(chessMTo(m));
      const promo = chessPromoLetter(chessMPromo(m));
      const san = chessSanPos(p, m, legalAll);
      return {
        move: { from, to, promo, uci: chessUciOf(p, m) },
        from: from,
        to: to,
        promo: promo,
        san: san,
        score: sc,
        mate: chessMateIn(sc)
      };
    });
  }
  return out;
}

/**
 * A few moves of one position scored side by side, by one search to one depth with
 * a full window for each: [score for the side to move after each move, or null for
 * one that isn't legal]. Only those moves at the root, so the same count of
 * positions looks several moves deeper than a whole analysis. opts: chessAnalyse's.
 */
function chessCompareMoves(g, moves, opts) {
  const o = opts || {};
  const p = chessPos(g);
  const legal = chessLegalPos(p);
  const ms = moves.map(mv => (mv && !mv.hq ? chessFind(p, mv, legal) : 0));
  const only = ms.filter((m, i) => m && ms.indexOf(m) === i);
  if (!only.length) return { depth: 0, scores: ms.map(() => null) };
  const res = chessSearch(p, g, {
    depth: o.depth || 30, ms: o.ms || 60000, nodes: o.nodes || CHESS_ANALYSE_NODES, noise: 0, qdepth: 8,
    rnd: () => 0.5, now: typeof o.now === 'function' ? o.now : () => Date.now(), lines: only.length, only: only
  });
  return {
    depth: res.depth,
    scores: ms.map(m => { const e = m ? res.ranked.find(x => x[1] === m) : null; return e && e[0] > -CHESS_INF ? e[0] : null; })
  };
}

/* --- what the board shows: attacks, hanging pieces, forks, pins ----------------------- */

/** The squares the piece on `from` attacks. */
function chessAttacksFrom(b, from) {
  const pc = b[from];
  if (!pc) return [];
  const k = pc & 7, c = pc >> 3, f = from & 7;
  if (k === 1) {
    const out = [];
    const d = c ? -8 : 8;
    if (f > 0 && from + d - 1 >= 0 && from + d - 1 < 64) out.push(from + d - 1);
    if (f < 7 && from + d + 1 >= 0 && from + d + 1 < 64) out.push(from + d + 1);
    return out;
  }
  if (k === 2) return CHESS_KNIGHT[from].slice();
  if (k === 6) return CHESS_KING[from].slice();
  const out = [];
  const d0 = k === 3 ? 4 : 0, d1 = k === 4 ? 4 : 8;
  for (let d = d0; d < d1; d++) {
    const ray = CHESS_RAYS[from][d];
    for (let i = 0; i < ray.length; i++) { out.push(ray[i]); if (b[ray[i]]) break; }
  }
  return out;
}

/** Every piece of side `by` that attacks `sq`. */
function chessAttackers(b, sq, by) {
  const out = [];
  for (let s = 0; s < 64; s++) {
    const pc = b[s];
    if (pc && (pc >> 3) === by && chessAttacksFrom(b, s).indexOf(sq) !== -1) out.push(s);
  }
  return out;
}

/**
 * Is the piece on `sq` in danger: attacked and not defended, or attacked by
 * something worth less than it? (A king is never "hanging".)
 */
function chessHanging(b, sq) {
  const pc = b[sq];
  if (!pc || (pc & 7) === 6) return false;
  const c = pc >> 3;
  const att = chessAttackers(b, sq, c ^ 1);
  if (!att.length) return false;
  if (!chessAttacked(b, sq, c)) return true;
  const cheapest = Math.min.apply(null, att.map(s => CHESS_VALUE[b[s] & 7] || 1000));
  return cheapest < CHESS_VALUE[pc & 7];
}

/**
 * The pieces in danger on the board: { w: ['d4', …], b: [...] } - attacked and
 * undefended, or attacked by something cheaper (the coach's "show threats").
 */
function chessThreats(g) {
  const out = { w: [], b: [] };
  for (let sq = 0; sq < 64; sq++) if (chessHanging(g.board, sq)) out[g.board[sq] >> 3 ? 'b' : 'w'].push(chessSqName(sq));
  return out;
}

/** Pieces of side `color` pinned to their king (or queen) by a line piece: [{ sq, by, to: 'k' | 'q' }]. */
function chessPins(b, color) {
  const out = [];
  for (let s = 0; s < 64; s++) {
    const pc = b[s];
    if (!pc || (pc >> 3) !== color || ((pc & 7) !== 6 && (pc & 7) !== 5)) continue;
    for (let d = 0; d < 8; d++) {
      const ray = CHESS_RAYS[s][d];
      let own = -1;
      for (let i = 0; i < ray.length; i++) {
        const q = b[ray[i]];
        if (!q) continue;
        if (own === -1) { if ((q >> 3) === color) { own = ray[i]; continue; } break; }
        const k = q & 7;
        if ((q >> 3) !== color && (k === 5 || (d < 4 ? k === 4 : k === 3)) && CHESS_VALUE[b[own] & 7] < CHESS_VALUE[pc & 7] + ((pc & 7) === 6 ? 10000 : 0)) {
          if (!((pc & 7) === 5 && k === 5)) out.push({ sq: chessSqName(own), by: chessSqName(ray[i]), to: (pc & 7) === 6 ? 'k' : 'q' });
        }
        break;
      }
    }
  }
  return out;
}

/** Material for `color` minus the other side's, in hundredths of a pawn. */
function chessMaterialDiff(b, color) {
  let d = 0;
  for (let s = 0; s < 64; s++) if (b[s] && (b[s] & 7) !== 6) d += (b[s] >> 3) === color ? CHESS_VALUE[b[s] & 7] : -CHESS_VALUE[b[s] & 7];
  return d;
}

const chessCloneGame = (g) => ({ board: g.board.slice(), turn: g.turn, castle: g.castle, rooks: (g.rooks || [7, 0, 7, 0]).slice(), ep: g.ep, half: g.half, full: g.full, keys: (g.keys || []).slice() });

/**
 * A line played out from `g` (a list of { from, to, promo }): what side
 * `color` gains or loses in material along it, and the most valuable piece of
 * its own that it loses (with the square it was taken on).
 */
function chessLineMaterial(g, line, color) {
  const q = chessCloneGame(g);
  const before = chessMaterialDiff(q.board, color);
  let lost = null;
  for (let i = 0; i < line.length; i++) {
    const info = chessPlay(q, line[i]);
    if (!info) break;
    if (info.capture && q.turn === color) {
      // The move just made (by the other side) took one of ours.
      const k = CHESS_LETTERS.indexOf(info.capture);
      if (!lost || CHESS_VALUE[k] > CHESS_VALUE[CHESS_LETTERS.indexOf(lost.piece)]) lost = { piece: info.capture, sq: info.captureSq, by: info.piece };
    }
    if (info.status.over) break;
  }
  return { gain: chessMaterialDiff(q.board, color) - before, lost: lost };
}

/** The pieces worth a knight or more (or the king) that the piece on `sq` attacks, for side `color`'s pieces. */
function chessForked(b, sq, victims) {
  const pc = b[sq];
  if (!pc) return [];
  const out = [];
  chessAttacksFrom(b, sq).forEach(t => {
    const v = b[t];
    if (!v || (v >> 3) !== victims) return;
    const k = v & 7;
    if (k === 6 || (k >= 2 && (CHESS_VALUE[k] > CHESS_VALUE[pc & 7] || !chessAttacked(b, t, victims)))) out.push(t);
  });
  return out;
}

const chessIsCentre = (sq) => sq === 27 || sq === 28 || sq === 35 || sq === 36;

/** What a move does, for a hint or praise: mate, a win of material, a fork, a check, castling, development, the centre. */
function chessMoveGood(g, mv, analysis) {
  const out = [];
  const color = g.turn;
  const q = chessCloneGame(g);
  const from = chessSq(mv.from), to = chessSq(mv.to);
  const kind = g.board[from] & 7;
  const wasHanging = chessHanging(g.board, from);
  const info = chessPlay(q, mv);
  if (!info) return out;
  if (analysis && analysis.mate > 0) { out.push({ k: 'mate_in', n: analysis.mate }); return out; }
  if (info.status.reason === 'mate') { out.push({ k: 'mate_in', n: 1 }); return out; }
  const line = analysis && analysis.pv && analysis.pv.length ? analysis.pv.slice(0, 5) : [mv];
  const mat = chessLineMaterial(g, line, color);
  const fork = chessForked(q.board, to, color ^ 1);
  if (fork.length >= 2 && !chessHanging(q.board, to)) out.push({ k: 'fork', piece: CHESS_LETTERS[kind], sq: mv.to, targets: fork.map(chessSqName) });
  else if (mat.gain >= 80 && info.capture) out.push({ k: 'wins', piece: info.capture, san: info.san });
  else if (mat.gain >= 200) out.push({ k: 'wins_later', san: info.san });
  if (wasHanging && !chessHanging(q.board, to)) out.push({ k: 'saves', piece: CHESS_LETTERS[kind] });
  if (info.castle) out.push({ k: 'castle' });
  if ((g.full || 1) <= 10 && (kind === 2 || kind === 3) && ((from >> 3) === (color ? 7 : 0))) out.push({ k: 'develop', piece: CHESS_LETTERS[kind] });
  if ((g.full || 1) <= 10 && kind === 1 && chessIsCentre(to)) out.push({ k: 'centre' });
  if (info.check && !out.length) out.push({ k: 'check' });
  if (!out.length) out.push({ k: 'improves' });
  return out;
}

/**
 * Why a move was worse than the engine's, from the position: what the other
 * side can do now (mate, take a piece left hanging, fork, pin, win material),
 * what the better move would have done (mate, win material), and in the
 * opening the king's safety, development and the centre.
 * gBefore: the position before; played / best: { from, to, promo };
 * before / after: chessAnalyse of the position before and after the move.
 */
function chessMoveBad(gBefore, played, best, before, after) {
  const out = [];
  const color = gBefore.turn;
  const q = chessCloneGame(gBefore);
  const info = chessPlay(q, played);
  if (!info) return out;
  const from = chessSq(played.from), to = chessSq(played.to);
  const kind = gBefore.board[from] & 7;
  // What the other side can do now.
  if (after && after.mate > 0) out.push({ k: 'mate_allowed', n: after.mate, san: after.san });
  else if (after && after.pv && after.pv.length) {
    const mat = chessLineMaterial(q, after.pv.slice(0, 5), color);
    const reply = after.pv[0];
    const rq = chessCloneGame(q);
    chessPlay(rq, reply);
    const rto = chessSq(reply.to);
    const fork = chessForked(rq.board, rto, color);
    const pinsBefore = chessPins(q.board, color).map(x => x.sq);
    const newPin = chessPins(rq.board, color).find(x => pinsBefore.indexOf(x.sq) === -1);
    if (mat.gain <= -150 && mat.lost) {
      const lostSq = chessSq(mat.lost.sq);
      if (chessHanging(q.board, lostSq) && q.board[lostSq]) out.push({ k: 'hang', piece: mat.lost.piece, sq: mat.lost.sq, san: reply.san });
      else if (fork.length >= 2) out.push({ k: 'fork_allowed', piece: CHESS_LETTERS[rq.board[rto] & 7], sq: reply.to, san: reply.san });
      else if (newPin) out.push({ k: 'pin_allowed', piece: CHESS_LETTERS[rq.board[chessSq(newPin.sq)] & 7], sq: newPin.sq, san: reply.san });
      else out.push({ k: 'loses', piece: mat.lost.piece, san: reply.san });
    } else if (fork.length >= 2 && mat.gain < 0) out.push({ k: 'fork_allowed', piece: CHESS_LETTERS[rq.board[rto] & 7], sq: reply.to, san: reply.san });
  }
  // What the better move would have done.
  if (best && (best.from !== played.from || best.to !== played.to || (best.promo || '') !== (played.promo || ''))) {
    if (before && before.mate > 0 && !(after && after.mate < 0)) out.push({ k: 'mate_missed', n: before.mate, san: before.san });
    else if (before && before.pv && before.pv.length) {
      const bm = chessLineMaterial(gBefore, before.pv.slice(0, 5), color);
      const pm = after && after.pv ? chessLineMaterial(q, after.pv.slice(0, 4), color).gain + (info.capture ? CHESS_VALUE[CHESS_LETTERS.indexOf(info.capture)] : 0) : 0;
      const bq = chessCloneGame(gBefore);
      const binfo = chessPlay(bq, best);
      // A capture that keeps what it takes, or a line that wins a piece: say what was there to win.
      if ((bm.gain >= 200 && bm.gain - pm >= 150) || (binfo && binfo.capture && bm.gain >= 80 && bm.gain - pm >= 80)) {
        out.push({ k: 'win_missed', san: before.san, piece: binfo && binfo.capture ? binfo.capture : '' });
      }
    }
  }
  // The opening: the king, the queen out early, development, the centre.
  if ((gBefore.full || 1) <= 12) {
    const rights = color ? 12 : 3;
    if (kind === 6 && !info.castle && (gBefore.castle & rights)) out.push({ k: 'king_walk' });
    else if (kind === 5 && (gBefore.full || 1) <= 6 && !info.capture) out.push({ k: 'queen_early' });
    if (best && !out.length) {
      const bk = gBefore.board[chessSq(best.from)] & 7;
      const bto = chessSq(best.to);
      if (bk === 6 && Math.abs(chessSq(best.to) - chessSq(best.from)) === 2) out.push({ k: 'castle_better', san: before ? before.san : '' });
      else if ((bk === 2 || bk === 3) && (chessSq(best.from) >> 3) === (color ? 7 : 0)) out.push({ k: 'develop_better', piece: CHESS_LETTERS[bk], san: before ? before.san : '' });
      else if (bk === 1 && chessIsCentre(bto)) out.push({ k: 'centre_better', san: before ? before.san : '' });
    }
  }
  if (!out.length && before && before.san) out.push({ k: 'better', san: before.san });
  void to;
  return out;
}

/**
 * Was a best move a sacrifice? It leaves the piece it moved where it can be
 * taken for less than it is worth, and the engine still likes it.
 */
function chessIsSacrifice(gBefore, mv, scoreAfter) {
  const q = chessCloneGame(gBefore);
  const info = chessPlay(q, mv);
  if (!info || info.status.over) return false;
  const to = chessSq(mv.to);
  const pc = q.board[to];
  if (!pc || (pc & 7) === 1 || (pc & 7) === 6) return false;
  const given = CHESS_VALUE[pc & 7] - (info.capture ? CHESS_VALUE[CHESS_LETTERS.indexOf(info.capture)] : 0);
  return given >= 200 && chessHanging(q.board, to) && scoreAfter >= -50;
}

/**
 * One move judged, from the analyses of the position before it and after it:
 * { cls, loss, accuracy, best: { from, to, promo, san }, reasons, scoreBefore,
 * scoreAfter (for the side that moved), mate }.
 */
function chessJudge(gBefore, played, before, after, opts) {
  // A 960 castle and the king step to the same square share from/to: their uci tells them apart.
  const same = before.move && before.move.from === played.from && before.move.to === played.to && (before.move.promo || '') === (played.promo || '')
    && (!before.move.uci || !played.uci || before.move.uci === played.uci);
  let bestScore = before.score;
  // After the move it is the other side's turn: their score, turned round.
  let playedScore = after.over ? (after.mated ? CHESS_MATE - 1 : 0) : -after.score;
  if (same) playedScore = Math.max(playedScore, bestScore);
  // The two searches above are separate, and the one after the move sees a move further: a
  // threat the engine's own move ran into too, seen only after the move played, read as that
  // move's fault - a "blunder" in a position where every move loses the same (the owner, 4 Oct
  // 2026). So a move that looks worse than the engine's is weighed again beside it, both moves
  // in one search to one depth, and that comparison is the verdict.
  let theyMate = after.mate > 0, weMate = before.mate > 0, lostAnyway = before.mate < 0;
  const looksWorse = chessClampCp(bestScore) - chessClampCp(playedScore) > CHESS_CLASS_LIMITS.good || (theyMate && !lostAnyway) || (weMate && !(playedScore > CHESS_MATE - 1000));
  // Stockfish's analyses (the page's chess coach, `sf: true`) see far deeper than a move: taken as they are.
  if (!same && !played.hq && before.move && !after.over && looksWorse && !before.sf) {
    // Twice the analysis' count of positions: measured against a search forty times as deep
    // (251 doubtful moves), verdicts two steps off went from 42 to 16 (the same count: 27).
    const o = opts || {};
    const cmp = chessCompareMoves(gBefore, [before.move, played], Object.assign({}, o, { nodes: 2 * (o.nodes || CHESS_ANALYSE_NODES) }));
    if (cmp.scores[0] !== null && cmp.scores[1] !== null) {
      bestScore = Math.max(cmp.scores[0], cmp.scores[1]);
      playedScore = cmp.scores[1];
      theyMate = playedScore < -(CHESS_MATE - 1000);
      weMate = bestScore > CHESS_MATE - 1000;
      lostAnyway = bestScore < -(CHESS_MATE - 1000);
    }
  }
  const loss = same ? 0 : Math.max(0, chessClampCp(bestScore) - chessClampCp(playedScore));
  let cls = same ? 'best' : chessClassify(loss);
  // Letting a mate slip, or walking into one, is never better than a mistake.
  if (!same && weMate && !(playedScore > CHESS_MATE - 1000) && (cls === 'best' || cls === 'good' || cls === 'inaccuracy')) cls = 'mistake';
  if (!same && theyMate && !lostAnyway) cls = 'blunder';
  if ((cls === 'best') && chessIsSacrifice(gBefore, played, chessClampCp(playedScore))) cls = 'brilliant';
  const reasons = cls === 'best' || cls === 'brilliant' || cls === 'good'
    ? chessMoveGood(gBefore, played, same ? before : null)
    : chessMoveBad(gBefore, played, before.move, before, after.mate > 0 && (!theyMate || lostAnyway) ? Object.assign({}, after, { mate: 0 }) : after);
  if (cls === 'brilliant') reasons.unshift({ k: 'sacrifice' });
  return {
    cls: cls, loss: Math.round(loss),
    accuracy: chessMoveAccuracy(bestScore, playedScore),
    best: before.move ? Object.assign({ san: before.san }, before.move) : null,
    reasons: reasons,
    scoreBefore: bestScore, scoreAfter: playedScore
  };
}

/* --- the review of a whole game, in slices ------------------------------------------ */

/** 'e2e4', 'e7e8q' - a move as four or five letters, for a stored game. */
const chessUci = (m) => (!m ? '' : typeof m.uci === 'string' && m.uci ? m.uci : m.from + m.to + (m.promo || '') + (m.hq ? '*' : ''));
// 'e2e5*' is a hidden queen's revealing move (الوزير المستخبي): the pawn on e2 turns into a queen, then goes to e5.
const chessFromUci = (s) => {
  const t = String(s);
  const out = { from: t.slice(0, 2), to: t.slice(2, 4), promo: /[qrbn]/.test(t.slice(4, 5)) ? t.slice(4, 5) : '' };
  if (t.slice(-1) === '*') out.hq = true;
  return out;
};

/**
 * A review to work through a position at a time (so the page never freezes):
 * record { start (FEN, or '' for the usual start), moves: ['e2e4', …] }.
 * chessReviewStep analyses the next position; chessReviewResult puts it together.
 */
function chessReviewBegin(record) {
  const g = record && record.start ? chessFromFen(record.start) : chessNew();
  const positions = [chessCloneGame(g)];
  const moves = [];
  const sans = [];
  ((record && record.moves) || []).some(u => {
    const mv = chessFromUci(u);
    const info = chessPlay(g, mv);
    if (!info) return true;
    // uci kept beside from/to: a 960 castle where the king moves one square replays as a castle, not a king step.
    moves.push(mv.hq ? { from: info.from, to: info.to, promo: info.promo, hq: true } : { from: info.from, to: info.to, promo: info.promo, uci: info.uci });
    sans.push(info.san + (mv.hq ? CHESS_HQ_MARK : ''));
    positions.push(chessCloneGame(g));
    return false;
  });
  return { positions: positions, moves: moves, sans: sans, analyses: [], i: 0 };
}

/**
 * One step of the work: judges the next move once the positions either side of it
 * are analysed (a move that looks worse than the engine's is weighed again beside
 * it, a search of its own), or else analyses the next position. True once every
 * position is analysed and every move judged. opts: chessAnalyse's.
 */
function chessReviewStep(rv, opts) {
  rv.judged = rv.judged || [];
  const j = rv.judged.length;
  if (j < rv.moves.length && rv.analyses[j + 1]) {
    rv.judged.push(chessJudge(rv.positions[j], rv.moves[j], rv.analyses[j], rv.analyses[j + 1], opts));
  } else if (rv.i < rv.positions.length) {
    rv.analyses[rv.i] = chessAnalyse(rv.positions[rv.i], opts);
    rv.i++;
  }
  return rv.i >= rv.positions.length && rv.judged.length >= rv.moves.length;
}

/** How far a review has got, 0 to 1 (a position analysed and a move judged count alike). */
const chessReviewDone = (rv) => (rv.i + (rv.judged ? rv.judged.length : 0)) / Math.max(1, rv.positions.length + rv.moves.length);

// A review kept with a game says how it was worked out: one from before the moves were
// weighed again side by side (4 Oct 2026) is worked out again when it is opened.
const CHESS_REVIEW_V = 3;   // 3: opening moves marked book (4 Oct 2026)

/**
 * The review: { moves: [{ san, color, cls, loss, accuracy, best, reasons,
 * eval (White's view after the move) }], accuracy: [White's, Black's] (null
 * for a side with no moves), graph: [White's view before the first move, and
 * after each], key: [{ i, kind: 'turn' | 'missed' | 'brilliant' }] }.
 */
function chessReviewResult(rv) {
  const out = { v: CHESS_REVIEW_V, moves: [], accuracy: [null, null], graph: [], key: [] };
  const white = (score, turn) => (turn === 0 ? score : -score);
  const a0 = rv.analyses[0];
  out.graph.push(chessClampCp(white(a0.over ? (a0.mated ? -CHESS_MATE : 0) : a0.score, rv.positions[0].turn)));
  const acc = [[], []];
  for (let i = 0; i < rv.moves.length; i++) {
    const gb = rv.positions[i];
    const j = (rv.judged && rv.judged[i]) || chessJudge(gb, rv.moves[i], rv.analyses[i], rv.analyses[i + 1]);
    // A move of a known opening (the page's opening book, `rv.book` plies from the start) is
    // "book", not graded - as chess.com and Lichess do (the owner, 4 Oct 2026) - and costs no accuracy.
    if (i < (rv.book || 0)) { j.cls = 'book'; j.accuracy = 100; j.reasons = [{ k: 'book' }]; }
    // A move that cost something keeps the line that punishes it (the other side's best answer and
    // what follows, four plies at most), for the review's «ليه؟», which plays it out on the board.
    const nextPv = rv.analyses[i + 1] && rv.analyses[i + 1].pv;
    if ((j.cls === 'inaccuracy' || j.cls === 'mistake' || j.cls === 'blunder') && nextPv && nextPv.length) j.reply = nextPv.slice(0, 4).map(chessUci);
    const color = gb.turn;
    j.san = rv.sans[i];
    j.color = color;
    j.eval = chessClampCp(white(j.scoreAfter, color));
    out.moves.push(j);
    out.graph.push(j.eval);
    acc[color].push(j.accuracy);
  }
  out.accuracy = acc.map(list => (list.length ? Math.round(list.reduce((a, b) => a + b, 0) / list.length * 10) / 10 : null));
  // The key moments: the turning points (the biggest swings in winning chances),
  // the chances missed (a mistake answered by another), and any brilliant move.
  const swings = out.moves.map((m, i) => ({ i: i, drop: chessWinPct(m.scoreBefore) - chessWinPct(m.scoreAfter), m: m }))
    .filter(x => x.m.cls === 'mistake' || x.m.cls === 'blunder');
  swings.forEach(x => {
    const prev = out.moves[x.i - 1];
    const missed = prev && (prev.cls === 'mistake' || prev.cls === 'blunder');
    out.key.push({ i: x.i, kind: missed ? 'missed' : 'turn', drop: Math.round(x.drop) });
  });
  out.moves.forEach((m, i) => { if (m.cls === 'brilliant') out.key.push({ i: i, kind: 'brilliant', drop: 0 }); });
  out.key.sort((a, b) => b.drop - a.drop);
  out.key = out.key.slice(0, 8).sort((a, b) => a.i - b.i);
  return out;
}

/** A whole review at once (the tests; a page goes a step at a time). */
function chessReview(record, opts) {
  const rv = chessReviewBegin(record);
  while (!chessReviewStep(rv, opts)) { /* next position */ }
  return chessReviewResult(rv);
}

/* --- الوزير المستخبي — HIDDEN QUEEN: a pawn that is secretly a queen ----------------------
   The owner's rules (24 Sep 2026): before the first move each player picks one of their own
   pawns. Until it is revealed it is a pawn for everything the other side can see or be affected
   by - it attacks only as a pawn, never gives check, and the other side's legal moves never
   depend on it - so the game object g stays an ordinary chess game in which it IS a pawn. Its
   owner may move it like a pawn (it stays hidden, the secret following it: a double step, a
   capture, en passant) or like a queen from its square: any queen move a pawn couldn't make,
   never onto a king. That move reveals it: the pawn becomes a queen and the queen move is played
   through chessPlay, capturing or checking like any queen move. Reaching the last rank still
   hidden it promotes like any pawn and the secret is gone; captured while hidden it is revealed
   ("👑 كان الوزير!") and counts as a queen for material.

   The secret is one small object per game, kept where each side's secrets live (the server's
   room._chq, the one-phone game's state) and never in g:
     { sq: [White's square, Black's] (-1 once revealed, captured, promoted, or none picked),
       pick: [the squares first picked], how: ['' hidden | 'reveal' | 'captured' | 'promoted', …],
       at: [the square where it was revealed, captured or promoted, or -1] }
   A revealing move is stored as 'e2e5*' (chessUci / chessFromUci), and chessPlay given
   { hq: true } turns the pawn into a queen first, so a stored game replays (the review, the PGN,
   the share card) with nothing else knowing about the variant.

   Decided here: a mate or a stalemate is judged with the hidden queen's moves too - a side whose
   only way out is its hidden queen is not mated (the game going on is then a tell; the rules
   can't be otherwise). The computer considers its own hidden queen's moves at the root only
   (chessBestMove's opts.hq).
   ========================================================================= */

const CHESS_HQ_BIT = 1 << 22;          // an engine move of a hidden queen (above every flag)
const CHESS_HQ_MARK = '👑';            // after a revealing move's SAN in a move list

/** A fresh secret: nobody has picked yet. */
const chessHqNew = () => ({ sq: [-1, -1], pick: [-1, -1], how: ['', ''], at: [-1, -1] });
const chessHqClone = (h) => ({ sq: h.sq.slice(), pick: h.pick.slice(), how: h.how.slice(), at: h.at.slice() });

/** The squares of a side's pawns (indices): what it may pick from. */
function chessHqPawns(g, color) {
  const out = [];
  for (let sq = 0; sq < 64; sq++) if (g.board[sq] === ((color << 3) | 1)) out.push(sq);
  return out;
}

/** Picks `sq` (an index or a name) for `color`: false when it isn't one of that side's pawns, or a pick is made already. */
function chessHqPick(h, g, color, sq) {
  const i = typeof sq === 'number' ? sq : chessSq(sq);
  if (i < 0 || g.board[i] !== ((color << 3) | 1) || h.pick[color] >= 0) return false;
  h.sq[color] = i; h.pick[color] = i; h.how[color] = ''; h.at[color] = -1;
  return true;
}

/** A random pawn of `color` (the computer's pick, the clock's, the host's): the square, or -1. */
function chessHqRandom(g, color, rnd) {
  const list = chessHqPawns(g, color);
  return list.length ? list[Math.floor((rnd || Math.random)() * list.length)] : -1;
}

/**
 * The hidden queen's extra moves on the engine's position, as engine numbers with CHESS_HQ_BIT:
 * the queen moves from `s` that a pawn there couldn't make, that don't leave the king in check and
 * never go onto a king. Empty unless `s` holds a pawn of the side to move.
 */
function chessHqEngine(p, s) {
  const pawn = s >= 0 && s < 64 ? p.b[s] : 0;
  if ((pawn & 7) !== 1 || (pawn >> 3) !== p.side) return [];
  // Where the pawn itself could go (before asking about its king): those are pawn moves.
  const pawnTos = new Set(chessGen(p, []).filter(m => chessMFrom(m) === s).map(chessMTo));
  p.b[s] = (pawn & 8) | 5;
  const out = chessLegalPos(p).filter(m => chessMFrom(m) === s && !pawnTos.has(chessMTo(m)) && (p.b[chessMTo(m)] & 7) !== 6);
  p.b[s] = pawn;
  return out.map(m => m | CHESS_HQ_BIT);
}

/** The hidden queen's extra moves for the page: [{ from, to, promo: '', capture, hq: true }]. */
function chessHqMoves(g, sq) {
  const s = typeof sq === 'number' ? sq : chessSq(sq);
  if (s < 0) return [];
  const p = chessPos(g);
  return chessHqEngine(p, s).map(m => ({
    from: chessSqName(chessMFrom(m)), to: chessSqName(chessMTo(m)), promo: '', capture: !!(chessMFlags(m) & CHESS_F_CAP), hq: true
  }));
}

/** Every move the side to move has, its hidden queen's included (`sq`: its square, or -1). */
const chessHqLegal = (g, sq) => chessLegalMoves(g).concat(chessHqMoves(g, sq));

/** A stored revealing move replayed (chessPlay's { hq: true }): the pawn turned into a queen, then its move. */
function chessHqReveal(g, mv) {
  const from = typeof mv.from === 'number' ? mv.from : chessSq(mv.from);
  const pawn = from >= 0 ? g.board[from] : 0;
  if ((pawn & 7) !== 1 || (pawn >> 3) !== g.turn) return null;
  const to = typeof mv.to === 'number' ? mv.to : chessSq(mv.to);
  if (to < 0 || (g.board[to] & 7) === 6) return null;
  g.board[from] = (pawn & 8) | 5;
  const info = chessPlay(g, { from: mv.from, to: mv.to });
  if (!info) { g.board[from] = pawn; return null; }
  info.hq = true;
  return info;
}

/**
 * Plays a move of the side to move on g with the secret h (both changed). Returns null when it
 * isn't legal, else chessPlay's info plus hq: { reveal (this move revealed the mover's hidden
 * queen), captured (the other side's hidden queen was taken), promoted (the mover's hidden pawn
 * promoted: the secret is gone) }, and uci - the move as stored ('e2e5*' for a reveal). A captured
 * hidden queen counts as a queen (info.capture 'q'); the game's end is judged with the next
 * side's hidden queen too.
 */
function chessHqPlay(g, h, mv) {
  if (!mv) return null;
  const side = g.turn;
  const own = h.sq[side], opp = h.sq[side ^ 1];
  const from = typeof mv.from === 'number' ? mv.from : chessSq(mv.from);
  const to = typeof mv.to === 'number' ? mv.to : chessSq(mv.to);
  let info = null, reveal = false, promoted = false;
  if (own >= 0 && from === own && chessHqEngine(chessPos(g), own).some(m => chessMTo(m) === to)) {
    info = chessHqReveal(g, { from: from, to: to });
    if (!info) return null;
    reveal = true;
    h.sq[side] = -1; h.how[side] = 'reveal'; h.at[side] = to;
  } else {
    info = chessPlay(g, { from: mv.from, to: mv.to, promo: mv.promo });
    if (!info) return null;
    if (own >= 0 && from === own) {
      if (info.promo) { h.sq[side] = -1; h.how[side] = 'promoted'; h.at[side] = to; promoted = true; }
      else h.sq[side] = to;
    }
  }
  let captured = false;
  if (opp >= 0 && info.captureSq && chessSq(info.captureSq) === opp) {
    h.sq[side ^ 1] = -1; h.how[side ^ 1] = 'captured'; h.at[side ^ 1] = opp;
    info.capture = 'q';
    captured = true;
  }
  // "No move" is judged with the hidden queen's moves as well: a way out is a way out.
  const st = info.status;
  const next = h.sq[g.turn];
  if (st && st.over && (st.reason === 'mate' || st.reason === 'stalemate') && next >= 0 && chessHqEngine(chessPos(g), next).length) {
    info.status = { over: false, result: '', reason: '', check: st.check };
    if (/#$/.test(info.san)) info.san = info.san.slice(0, -1) + '+';
  }
  info.hq = { reveal: reveal, captured: captured, promoted: promoted };
  info.uci = info.from + info.to + (info.promo || '') + (reveal ? '*' : '');
  return info;
}

/** A hidden-queen game again from its start, its picks and its stored moves: { g, h, sans, lost, last, infos }. */
function chessHqReplay(start, picks, hist) {
  const g = start ? chessFromFen(start) : chessNew();
  const h = chessHqNew();
  [0, 1].forEach(c => { if (picks && picks[c] >= 0) chessHqPick(h, g, c, picks[c]); });
  const sans = [], lost = [[], []], infos = [];
  let last = null;
  (hist || []).some(u => {
    const mover = g.turn;
    const info = chessHqPlay(g, h, chessFromUci(u));
    if (!info) return true;
    infos.push(info);
    sans.push(info.san + (info.hq.reveal ? CHESS_HQ_MARK : ''));
    if (info.capture) lost[1 - mover].push(info.capture);
    last = info;
    return false;
  });
  return { g: g, h: h, sans: sans, lost: lost, last: last, infos: infos };
}

/* --- باغ هاوس — BUGHOUSE: two boards, the hands, drops --------------------------------
   The owner's rules (24 Sep 2026): four players on two boards, partners on
   different boards with opposite colours. What you take goes to your partner's
   hand; on your move you may drop a piece from your hand onto an empty square
   instead of moving - a pawn never on the first or last row, a drop may give
   check or mate, and a promoted piece taken goes over as a pawn.

   A bughouse board is an ordinary game (everything above plays it: the moves,
   check, castling, en passant, promotion) plus two fields:
     hand      { w: { q, r, b, n, p }, b: { ... } } - what each side can drop
     promoted  the squares (indices) of pieces that were pawns
   A drop is { drop: 'n', to: 'f3' }; its SAN is 'N@f3' ('P@e4' for a pawn).

   Only these functions know about drops, so standard chess (and every perft
   number) is exactly what it was. In bughouse the game ends on a mate only:
   no repetition, fifty moves or "too little to mate" - a piece can always
   arrive - and a side with no move and nothing to drop, not in check, waits
   for its partner to send one (stuck), its clock running. A mate is judged
   with the hand as it is: a piece that might come later doesn't save it.
   What a capture gives is returned (info.gives), and the room puts it in the
   partner's hand on the other board (chessBugGive).
   ========================================================================= */

const CHESS_BUG_KINDS = ['q', 'r', 'b', 'n', 'p'];
const chessBugSideHand = () => ({ q: 0, r: 0, b: 0, n: 0, p: 0 });
const chessBugHandNew = () => ({ w: chessBugSideHand(), b: chessBugSideHand() });

/** A bughouse board: the start (or a FEN), empty hands, nothing promoted. */
function chessBugNew(fen) {
  const g = chessFromFen(fen || CHESS_START_FEN);
  g.hand = chessBugHandNew();
  g.promoted = [];
  return g;
}

/** A copy of a bughouse board (chessCloneGame, the hands and the promoted squares too). */
function chessBugClone(g) {
  const c = chessCloneGame(g);
  const h = g.hand || chessBugHandNew();
  c.hand = { w: Object.assign(chessBugSideHand(), h.w), b: Object.assign(chessBugSideHand(), h.b) };
  c.promoted = (g.promoted || []).slice();
  return c;
}

/** Every legal drop of the side to move: [{ drop: 'n', to: 'f3' }]. */
function chessBugDrops(g) {
  const side = g.turn ? 1 : 0;
  const mine = ((g.hand || {})[side ? 'b' : 'w']) || {};
  const kinds = CHESS_BUG_KINDS.filter(l => (mine[l] | 0) > 0);
  if (!kinds.length) return [];
  const b = g.board.slice();
  let king = -1;
  for (let sq = 0; sq < 64; sq++) if (b[sq] === ((side << 3) | 6)) king = sq;
  const out = [];
  kinds.forEach(l => {
    const k = CHESS_LETTERS.indexOf(l);
    const pc = (side << 3) | k;
    for (let sq = 0; sq < 64; sq++) {
      if (b[sq]) continue;
      if (k === 1 && (sq < 8 || sq >= 56)) continue;
      b[sq] = pc;
      const ok = king < 0 || !chessAttacked(b, king, side ^ 1);
      b[sq] = 0;
      if (ok) out.push({ drop: l, to: chessSqName(sq) });
    }
  });
  return out;
}

/** Every legal move and drop, for the page: [{ from, to, promo, capture } | { drop, to }]. */
const chessBugLegal = (g) => chessLegalMoves(g).concat(chessBugDrops(g));

/**
 * Is the board's game over? Mate only (with the hand as it is). stuck: no move
 * and nothing to drop, not in check - the side waits for a piece.
 */
function chessBugStatus(g) {
  const p = chessPos(g);
  const check = chessInCheckPos(p);
  if (chessLegalPos(p).length || chessBugDrops(g).length) return { over: false, result: '', reason: '', check: check, stuck: false };
  if (check) return { over: true, result: p.side ? 'w' : 'b', reason: 'mate', check: true, stuck: false };
  return { over: false, result: '', reason: '', check: false, stuck: true };
}

/**
 * Plays a move ({ from, to, promo }) or a drop ({ drop, to }) if it is legal.
 * Returns null when it isn't, else what chessPlay says (from, to, promo, piece,
 * capture, captureSq, castle, san, check, status - chessBugStatus) plus drop
 * (the letter dropped, or '') and gives (the letter the capture sends to the
 * partner: 'p' for a promoted piece, '' when nothing was taken).
 */
function chessBugPlay(g, mv) {
  if (!mv) return null;
  if (!g.hand) g.hand = chessBugHandNew();
  const side = g.turn ? 1 : 0;
  let info;
  if (mv.drop) {
    const l = String(mv.drop).toLowerCase().slice(0, 1);
    const to = typeof mv.to === 'number' ? chessSqName(mv.to) : String(mv.to || '');
    if (!chessBugDrops(g).some(d => d.drop === l && d.to === to)) return null;
    const sq = chessSq(to);
    g.board = g.board.slice();
    g.board[sq] = (side << 3) | CHESS_LETTERS.indexOf(l);
    g.hand[side ? 'b' : 'w'][l]--;
    g.ep = -1;
    g.half = (g.half | 0) + 1;
    if (side === 1) g.full = (g.full || 1) + 1;
    g.turn = side ^ 1;
    g.keys = [];
    info = { from: '', to: to, drop: l, promo: '', piece: l, capture: '', captureSq: '', ep: false, castle: '', gives: '', san: l.toUpperCase() + '@' + to };
  } else {
    const p = chessPos(g);
    const legal = chessLegalPos(p);
    const m = chessFind(p, mv, legal);
    if (!m) return null;
    info = chessMoveInfo(p, m, legal);
    const flags = chessMFlags(m);
    const from = chessMFrom(m), to = chessMTo(m);
    const capSq = flags & CHESS_F_EP ? (p.side ? to + 8 : to - 8) : to;
    const taken = flags & CHESS_F_CAP ? p.b[capSq] : 0;
    const promoted = new Set(g.promoted || []);
    info.gives = taken ? (promoted.has(capSq) ? 'p' : CHESS_LETTERS[taken & 7]) : '';
    promoted.delete(capSq);
    if (promoted.has(from)) { promoted.delete(from); promoted.add(to); }
    if (flags & CHESS_F_PROMO) promoted.add(to);
    chessDo(p, m);
    g.board = p.b.slice();
    g.castle = p.castle;
    g.ep = p.ep;
    g.half = p.half;
    if (side === 1) g.full = (g.full || 1) + 1;
    g.turn = p.side;
    g.keys = [];
    g.promoted = Array.from(promoted).sort((a, b) => a - b);
    info.drop = '';
    info.capture = taken ? CHESS_LETTERS[taken & 7] : '';
    info.captureSq = taken ? chessSqName(capSq) : '';
    info.san = info.san.replace(/[+#]$/, '');
  }
  const status = chessBugStatus(g);
  info.san += status.over ? '#' : status.check ? '+' : '';
  info.check = status.check;
  info.status = status;
  return info;
}

/**
 * What a capture on board `board` by `color` (0 white, 1 black) sends: the
 * letter goes to the partner - the other board, the other colour.
 */
function chessBugGive(games, board, color, letter) {
  if (!letter) return;
  const g = games[1 - board];
  if (!g.hand) g.hand = chessBugHandNew();
  const key = color ? 'w' : 'b';
  g.hand[key][letter] = (g.hand[key][letter] | 0) + 1;
}

/** A side's hand as a count, and its worth in hundredths of a pawn. */
const chessBugHandCount = (h) => CHESS_BUG_KINDS.reduce((a, l) => a + ((h || {})[l] | 0), 0);
const chessBugHandValue = (h) => CHESS_BUG_KINDS.reduce((a, l) => a + ((h || {})[l] | 0) * CHESS_VALUE[CHESS_LETTERS.indexOf(l)], 0);

/** Does this move or drop mate (the board's mate, with the hands as they are)? */
function chessBugMates(g, mv) {
  const info = chessBugPlay(chessBugClone(g), mv);
  return !!info && info.status.over;
}

/** Would this drop give check? (Asked before the mate test, which costs more.) */
function chessBugDropChecks(g, d) {
  const side = g.turn ? 1 : 0;
  const b = g.board.slice();
  b[chessSq(d.to)] = (side << 3) | CHESS_LETTERS.indexOf(d.drop);
  for (let sq = 0; sq < 64; sq++) if (b[sq] === (((side ^ 1) << 3) | 6)) return chessAttacked(b, sq, side);
  return false;
}

/**
 * The computer's move on a bughouse board (the owner: easy and hard, a normal
 * move choice plus sensible drops). First a drop that mates, then a move that
 * mates; then, with something worth dropping in hand (a piece, or two pawns),
 * a drop on a safe square near the other king (a check counts for more); else
 * the chess engine's move, cheap enough for the server (a few thousand
 * positions at most). Easy sees a mate most of the time, drops at random among
 * safe squares and plays at a low rating. opts: { level: 'easy' | 'hard', rnd }.
 * Returns { from, to, promo } or { drop, to }, or null when there is nothing.
 */
function chessBugBotMove(g, opts) {
  const o = opts || {};
  const rnd = typeof o.rnd === 'function' ? o.rnd : Math.random;
  const hard = o.level === 'hard';
  const side = g.turn ? 1 : 0;
  const drops = chessBugDrops(g);
  const moves = chessLegalMoves(g);
  if (!drops.length && !moves.length) return null;
  const pickOne = (list) => list[Math.floor(rnd() * list.length)];
  if (hard || rnd() < 0.6) {
    const mateDrops = drops.filter(d => chessBugDropChecks(g, d) && chessBugMates(g, d));
    if (mateDrops.length) return pickOne(mateDrops);
    const mateMoves = moves.filter(mv => {
      const info = chessBugPlay(chessBugClone(g), mv);
      return !!info && info.status.over;
    });
    if (mateMoves.length) return pickOne(mateMoves);
  }
  const hand = (g.hand || {})[side ? 'b' : 'w'] || {};
  const worth = chessBugHandValue(hand);
  const wantDrop = drops.length && (!moves.length || worth >= 300 || (hand.p | 0) >= 2 || (!hard && rnd() < 0.25));
  if (wantDrop) {
    let king = -1;
    for (let sq = 0; sq < 64; sq++) if (g.board[sq] === (((side ^ 1) << 3) | 6)) king = sq;
    const scored = drops.map(d => {
      const sq = chessSq(d.to), k = CHESS_LETTERS.indexOf(d.drop);
      const b = g.board.slice();
      b[sq] = (side << 3) | k;
      const att = chessAttackers(b, sq, side ^ 1);
      const cheapest = att.length ? Math.min.apply(null, att.map(s => CHESS_VALUE[b[s] & 7] || 1000)) : Infinity;
      const safe = !att.length || (chessAttacked(b, sq, side) && cheapest >= CHESS_VALUE[k]);
      const dist = king >= 0 ? Math.max(Math.abs((sq & 7) - (king & 7)), Math.abs((sq >> 3) - (king >> 3))) : 4;
      let score = (safe ? 100 : -400) + (8 - dist) * 12 + CHESS_VALUE[k] / 20;
      if (chessBugDropChecks(g, d)) score += 40;
      // A pawn does best a little way up the board.
      if (k === 1) score += (side ? 7 - (sq >> 3) : sq >> 3) * 4;
      return { d: d, score: score, safe: safe };
    });
    const safe = scored.filter(x => x.safe);
    if (!moves.length) {
      scored.sort((a, b) => b.score - a.score);
      return (hard ? scored[0] : pickOne(safe.length ? safe : scored)).d;
    }
    if (safe.length) {
      if (!hard) return pickOne(safe).d;
      safe.sort((a, b) => b.score - a.score);
      if (safe[0].score >= 150) return safe[0].d;
    }
  }
  if (!moves.length) return drops[0];
  const mv = chessBestMove(g, hard ? { elo: 1500, depth: 2, nodes: 2500, ms: 60, rnd: rnd } : { elo: 600, depth: 1, nodes: 400, ms: 30, rnd: rnd });
  return mv || moves[0];
}

function chessSrcEnd() {}
