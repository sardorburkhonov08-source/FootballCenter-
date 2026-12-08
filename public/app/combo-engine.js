// 🧩 Kombo (egasi talabi bilan, faqat Premium): futbol buyumlarini uchtadan qatorga tizish — 60 soniya.
// Bu fayl brauzerda ham (Mini App, window.FCCombo), serverda ham (require) bir xil ishlaydi: o'yin seed'dan
// deterministik — server o'yinchining yurishlarini (moves) shu kod bilan qayta o'ynab, natijani o'zi hisoblaydi.
// Qoidalar:
//  - Yonma-yon ikki buyum almashtiriladi; faqat 3+ qator hosil bo'lsa hisoblanadi.
//  - Bo'shliqlarga yangilari tushadi; har keyingi zanjir ko'paytiriladi: x2, x3, ...
//  - 💣 Bomba vaqti-vaqti bilan paydo bo'ladi: ikkita bir xil buyum bilan qatorga qo'yilsa — uchinchisi o'rnida portlab,
//    qatori va ustunini tozalaydi. 8 yurishda ishlatilmasa — o'chadi.
//  - ⏱ Vaqt: 4 ta — +1 s; 5+ yoki portlash — +2 s; x3 dan har zanjir — +1 s; bir o'yinda ko'pi bilan +30 s.
//  - 🧊 Muzli to'p: har 10 000 ochkoda (birinchi 10 soniyada emas) tushadi; yonidagi buyum yo'q qilinsa — qatori yoki
//    ustunini 3 yurishga muzlatadi (muzlagan buyumlar surilmaydi va qator hosil qilmaydi). 8 yurish tegilmasa — eriydi.
(function (root, factory) {
  const E = factory();
  if (typeof module === 'object' && module.exports) module.exports = E;
  else root.FCCombo = E;
}(typeof self !== 'undefined' ? self : this, () => {
  const COLS = 7;
  const ROWS = 8;
  const TYPES = ['fc', 'boot', 'glove', 'flag', 'shirt'];   // fc — FootballCenter to'pi (ikki baravar ochko)
  const VALUE = [120, 60, 60, 60, 60];
  const BOMB_VALUE = 60;
  const TIME_MS = 60000;
  const BONUS_CAP_MS = 30000;
  const BOMB_MOVES = 8;
  const BOMB_MIN_GAP = 5;       // bombalar orasida kamida shuncha yurish
  const BOMB_CHANCE = 30;       // % — har yurishdan keyin (bomba bo'lmasa va oraliq yetgan bo'lsa)
  const ICE_EVERY = 10000;
  const ICE_MIN_MS = 10000;
  const ICE_MOVES = 8;
  const FREEZE_MOVES = 3;
  const MIN_GAP_MS = 80;        // yurishlar orasidagi eng kam vaqt
  const MAX_MOVES = 1200;

  function hashSeed(str) {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < str.length; i += 1) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    return h >>> 0;
  }
  // mulberry32 — faqat butun sonlar, brauzer va Node'da bir xil
  function rnd(st) {
    st.rs = (st.rs + 0x6D2B79F5) >>> 0;
    let t = st.rs;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (t ^ (t >>> 14)) >>> 0;
  }
  const rint = (st, n) => rnd(st) % n;

  const piece = (st, t) => ({ id: st.nextId++, k: 'n', t });
  const inside = (r, c) => r >= 0 && r < ROWS && c >= 0 && c < COLS;
  const at = (st, r, c) => (inside(r, c) ? st.board[r][c] : null);
  const frozen = (st, r, c) => (st.frozenRows[r] || 0) > 0 || (st.frozenCols[c] || 0) > 0;
  const matchable = (st, r, c) => { const x = at(st, r, c); return !!x && x.k === 'n' && !frozen(st, r, c); };
  const same = (st, r1, c1, r2, c2, t) => matchable(st, r1, c1) && matchable(st, r2, c2) && st.board[r1][c1].t === t && st.board[r2][c2].t === t;

  /** Hamma 3+ qatorlar: { cells: Set('r,c'), runs: [uzunlik] } */
  function findMatches(st) {
    const cells = new Set();
    const runs = [];
    const scan = (len, get) => {
      let start = 0;
      for (let i = 1; i <= len; i += 1) {
        const a = i < len ? get(i) : null;
        const b = get(start);
        if (i < len && a && b && a.t === b.t) continue;
        if (b && i - start >= 3) { runs.push(i - start); for (let j = start; j < i; j += 1) cells.add(b.key(j)); }
        start = i;
      }
    };
    for (let r = 0; r < ROWS; r += 1) {
      scan(COLS, (c) => (matchable(st, r, c) ? { t: st.board[r][c].t, key: (j) => `${r},${j}` } : null));
    }
    for (let c = 0; c < COLS; c += 1) {
      scan(ROWS, (r) => (matchable(st, r, c) ? { t: st.board[r][c].t, key: (j) => `${j},${c}` } : null));
    }
    return { cells, runs };
  }

  /** (r, c) dagi bomba ikkita bir xil buyum bilan qatorda turibdimi */
  function bombLine(st, r, c) {
    for (let t = 0; t < TYPES.length; t += 1) {
      if (same(st, r, c - 2, r, c - 1, t) || same(st, r, c - 1, r, c + 1, t) || same(st, r, c + 1, r, c + 2, t)) return true;
      if (same(st, r - 2, c, r - 1, c, t) || same(st, r - 1, c, r + 1, c, t) || same(st, r + 1, c, r + 2, c, t)) return true;
    }
    return false;
  }

  function swapCells(st, a, b) {
    const x = st.board[a[0]][a[1]];
    st.board[a[0]][a[1]] = st.board[b[0]][b[1]];
    st.board[b[0]][b[1]] = x;
  }

  function okCell(p) { return Array.isArray(p) && p.length === 2 && Number.isInteger(p[0]) && Number.isInteger(p[1]) && inside(p[0], p[1]); }

  /** Almashtirish mumkinmi (taxtani o'zgartirmaydi). Qaytaradi: null — mumkin emas, aks holda { bombs } */
  function check(st, a, b) {
    if (!okCell(a) || !okCell(b) || Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) !== 1) return null;
    const x = at(st, a[0], a[1]); const y = at(st, b[0], b[1]);
    if (!x || !y || x.k === 'ice' || y.k === 'ice' || frozen(st, a[0], a[1]) || frozen(st, b[0], b[1])) return null;
    swapCells(st, a, b);
    const bombs = [a, b].filter((p) => st.board[p[0]][p[1]].k === 'bomb' && bombLine(st, p[0], p[1]));
    const m = findMatches(st);
    swapCells(st, a, b);
    return bombs.length || m.cells.size ? { bombs } : null;
  }

  function hasMove(st) {
    for (let r = 0; r < ROWS; r += 1) {
      for (let c = 0; c < COLS; c += 1) {
        if (c + 1 < COLS && check(st, [r, c], [r, c + 1])) return true;
        if (r + 1 < ROWS && check(st, [r, c], [r + 1, c])) return true;
      }
    }
    return false;
  }

  /** Taxtaning nusxasi (Mini App animatsiyasi uchun) */
  function snapshot(st) { return st.board.map((row) => row.map((x) => (x ? { id: x.id, k: x.k, t: x.t, n: x.n } : null))); }

  function gravity(st) {
    for (let c = 0; c < COLS; c += 1) {
      const col = [];
      for (let r = ROWS - 1; r >= 0; r -= 1) if (st.board[r][c]) col.push(st.board[r][c]);
      for (let r = ROWS - 1, i = 0; r >= 0; r -= 1, i += 1) st.board[r][c] = i < col.length ? col[i] : null;
      for (let r = ROWS - 1; r >= 0; r -= 1) if (!st.board[r][c]) st.board[r][c] = piece(st, rint(st, TYPES.length));
    }
  }

  /** Qator hosil qilmaydigan tur (bomba o'chganda, muz eriganda) */
  function calmType(st, r, c) {
    let t = rint(st, TYPES.length);
    for (let i = 0; i < TYPES.length; i += 1) {
      const tt = (t + i) % TYPES.length;
      st.board[r][c] = { id: st.nextId, k: 'n', t: tt };
      if (!findMatches(st).cells.size) { t = tt; break; }
    }
    st.board[r][c] = piece(st, t);
  }

  function randomNormal(st) {
    const list = [];
    for (let r = 0; r < ROWS; r += 1) for (let c = 0; c < COLS; c += 1) if (matchable(st, r, c)) list.push([r, c]);
    return list.length ? list[rint(st, list.length)] : null;
  }
  function find(st, k) {
    for (let r = 0; r < ROWS; r += 1) for (let c = 0; c < COLS; c += 1) if (st.board[r][c] && st.board[r][c].k === k) return [r, c];
    return null;
  }

  /** Yurish qolmasa — oddiy buyumlarni aralashtirish */
  function ensurePlayable(st) {
    if (hasMove(st)) return false;
    for (let attempt = 0; attempt < 40; attempt += 1) {
      if (attempt === 20) { st.frozenRows = {}; st.frozenCols = {}; }
      const pos = [];
      for (let r = 0; r < ROWS; r += 1) for (let c = 0; c < COLS; c += 1) if (matchable(st, r, c)) pos.push([r, c]);
      const items = pos.map(([r, c]) => st.board[r][c]);
      for (let i = items.length - 1; i > 0; i -= 1) { const j = rint(st, i + 1); [items[i], items[j]] = [items[j], items[i]]; }
      pos.forEach(([r, c], i) => { st.board[r][c] = items[i]; });
      if (!findMatches(st).cells.size && hasMove(st)) return true;
    }
    // Juda kam uchraydi: taxtani yangidan to'ldirish
    fill(st);
    return true;
  }

  function fill(st) {
    st.board = [];
    for (let r = 0; r < ROWS; r += 1) {
      const row = [];
      st.board.push(row);
      for (let c = 0; c < COLS; c += 1) {
        let t;
        do { t = rint(st, TYPES.length); } while (
          (c >= 2 && row[c - 1].t === t && row[c - 2].t === t) || (r >= 2 && st.board[r - 1][c].t === t && st.board[r - 2][c].t === t));
        row.push(piece(st, t));
      }
    }
    if (!hasMove(st)) ensurePlayable(st);
  }

  function create(seed) {
    const st = {
      rs: hashSeed(String(seed)), nextId: 1, board: [], score: 0, bonusMs: 0, moves: 0, lastMs: 0,
      crushes: 0, bestChain: 0, nextIceAt: ICE_EVERY, sinceBomb: 0, frozenRows: {}, frozenCols: {},
    };
    fill(st);
    return st;
  }

  const limitMs = (st) => TIME_MS + st.bonusMs;

  /**
   * Yurish: a, b — [qator, ustun], ms — o'yin boshidan o'tgan vaqt.
   * { ok: false, reason } yoki { ok: true, steps: [...] } — steps Mini App animatsiyasi uchun:
   *   swap {a,b} → clear {cells, ids, gained, mult, bonusMs, blast, freezes} → fall {board} → ... →
   *   fizzle/melt/spawn {at, what, board} → shuffle {board}
   */
  function move(st, a, b, ms) {
    ms = Number(ms);
    if (!Number.isFinite(ms) || ms < 0) return { ok: false, reason: 'bad' };
    if (st.moves && ms - st.lastMs < MIN_GAP_MS) return { ok: false, reason: 'time' };
    if (ms > limitMs(st)) return { ok: false, reason: 'over' };
    const c0 = check(st, a, b);
    if (!c0) return { ok: false, reason: 'nomatch' };
    st.lastMs = ms;
    st.moves += 1;
    swapCells(st, a, b);
    const steps = [{ type: 'swap', a, b }];
    const freshFreeze = new Set();
    let blast = c0.bombs.length ? c0.bombs[0] : null;
    let m = findMatches(st);
    let mult = 1;
    while (m.cells.size || blast) {
      const clear = new Set(m.cells);
      if (blast) {
        for (let c = 0; c < COLS; c += 1) clear.add(`${blast[0]},${c}`);
        for (let r = 0; r < ROWS; r += 1) clear.add(`${r},${blast[1]}`);
      }
      // 🧊 Yonidagi buyum yo'q qilingan muzli to'p — qatorini yoki ustunini muzlatadi va o'zi sinadi
      const freezes = [];
      for (let r = 0; r < ROWS; r += 1) {
        for (let c = 0; c < COLS; c += 1) {
          const x = st.board[r][c];
          if (!x || x.k !== 'ice' || clear.has(`${r},${c}`)) continue;
          const side = [[0, -1], [0, 1]].some(([dr, dc]) => m.cells.has(`${r + dr},${c + dc}`));
          const vert = [[-1, 0], [1, 0]].some(([dr, dc]) => m.cells.has(`${r + dr},${c + dc}`));
          if (!side && !vert) continue;
          if (side) { st.frozenRows[r] = FREEZE_MOVES; freshFreeze.add(`r${r}`); freezes.push({ row: r }); } else { st.frozenCols[c] = FREEZE_MOVES; freshFreeze.add(`c${c}`); freezes.push({ col: c }); }
          clear.add(`${r},${c}`);
        }
      }
      let gained = 0;
      const ids = [];
      const cells = [];
      for (const key of clear) {
        const [r, c] = key.split(',').map(Number);
        const x = st.board[r][c];
        if (!x) continue;
        gained += x.k === 'n' ? VALUE[x.t] : x.k === 'bomb' ? BOMB_VALUE : 0;
        ids.push(x.id); cells.push([r, c]);
        st.board[r][c] = null;
      }
      gained *= mult;
      let bonus = 0;
      for (const len of m.runs) bonus += len >= 5 ? 2000 : len === 4 ? 1000 : 0;
      if (blast) bonus += 2000;
      if (mult >= 3) bonus += 1000;
      const add = Math.max(0, Math.min(bonus, BONUS_CAP_MS - st.bonusMs));
      st.bonusMs += add;
      st.score += gained;
      st.crushes += m.runs.length + (blast ? 1 : 0);
      st.bestChain = Math.max(st.bestChain, mult);
      steps.push({ type: 'clear', cells, ids, gained, mult, bonusMs: add, blast, freezes });
      gravity(st);
      steps.push({ type: 'fall', board: snapshot(st) });
      blast = null;
      mult += 1;
      m = findMatches(st);
    }
    // Hisoblagichlar: muzlagan qatorlar, bomba, muzli to'p
    for (const [map, p] of [[st.frozenRows, 'r'], [st.frozenCols, 'c']]) {
      for (const k of Object.keys(map)) {
        if (freshFreeze.has(`${p}${k}`)) continue;
        map[k] -= 1;
        if (map[k] <= 0) delete map[k];
      }
    }
    for (const [k, what] of [['bomb', 'fizzle'], ['ice', 'melt']]) {
      const p = find(st, k);
      if (!p) continue;
      const x = st.board[p[0]][p[1]];
      x.n -= 1;
      if (x.n <= 0) { calmType(st, p[0], p[1]); steps.push({ type: what, at: p, board: snapshot(st) }); }
    }
    if (!find(st, 'ice') && st.score >= st.nextIceAt && ms >= ICE_MIN_MS) {
      const p = randomNormal(st);
      if (p) {
        st.board[p[0]][p[1]] = { id: st.nextId++, k: 'ice', n: ICE_MOVES };
        st.nextIceAt = (Math.floor(st.score / ICE_EVERY) + 1) * ICE_EVERY;
        steps.push({ type: 'spawn', what: 'ice', at: p, board: snapshot(st) });
      }
    }
    if (!find(st, 'bomb')) {
      st.sinceBomb += 1;
      if (st.sinceBomb >= BOMB_MIN_GAP && rint(st, 100) < BOMB_CHANCE) {
        const p = randomNormal(st);
        if (p) {
          st.board[p[0]][p[1]] = { id: st.nextId++, k: 'bomb', n: BOMB_MOVES };
          st.sinceBomb = 0;
          steps.push({ type: 'spawn', what: 'bomb', at: p, board: snapshot(st) });
        }
      }
    }
    if (ensurePlayable(st)) steps.push({ type: 'shuffle', board: snapshot(st) });
    return { ok: true, steps };
  }

  /** Server: yurishlarni qayta o'ynash. Noto'g'ri yurishlar hisobga olinmaydi; vaqt tugagach to'xtaydi. */
  function replay(seed, moves) {
    const st = create(seed);
    let rejected = 0;
    for (const mv of (Array.isArray(moves) ? moves : []).slice(0, MAX_MOVES)) {
      const r = move(st, mv && mv.a, mv && mv.b, mv && mv.ms);
      if (!r.ok) { if (r.reason === 'over') break; rejected += 1; }
    }
    return { score: st.score, crushes: st.crushes, bestChain: st.bestChain, bonusMs: st.bonusMs, moves: st.moves, lastMs: st.lastMs, rejected };
  }

  return {
    COLS, ROWS, TYPES, VALUE, TIME_MS, BONUS_CAP_MS, BOMB_MOVES, ICE_EVERY, ICE_MOVES, FREEZE_MOVES, MAX_MOVES,
    create, check, move, replay, limitMs, snapshot, findMatches, hasMove, frozen,
  };
}));
