// 🧩 Kombo — uchtadan qatorga tizish (faqat Premium)
const test = require('node:test');
const assert = require('node:assert');
const { db, resetDb, settings } = require('./helpers');
const { signInitData } = require('../src/web/auth');
const E = require('../public/app/combo-engine');
const combo = require('../src/services/combo');
const leaderboard = require('../src/services/leaderboard');
const users = require('../src/services/users');

let server;
let base;
const auth = (id) => ({ Authorization: `tma ${signInitData({ id, first_name: `K${id}` }, process.env.BOT_TOKEN)}` });
async function call(path, id, { method = 'GET', body } = {}) {
  const res = await fetch(`${base}${path}`, { method, headers: { ...auth(id), ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, body: await res.json().catch(() => null) };
}
const U = 7401;
const U2 = 7402;
const FREE = 7403;
const user = (tg) => db.one('SELECT * FROM users WHERE telegram_id = $1', [tg]);

/** Avtomatik o'yinchi: har yurish — birinchi topilgan to'g'ri almashtirish, stepMs oralig'ida */
function autoplay(seed, { stepMs = 900, untilMs = 50000 } = {}) {
  const st = E.create(seed);
  const moves = [];
  for (let ms = stepMs; ms <= untilMs && ms <= E.limitMs(st); ms += stepMs) {
    let mv = null;
    for (let r = 0; r < E.ROWS && !mv; r += 1) {
      for (let c = 0; c < E.COLS && !mv; c += 1) {
        if (c + 1 < E.COLS && E.check(st, [r, c], [r, c + 1])) mv = [[r, c], [r, c + 1]];
        else if (r + 1 < E.ROWS && E.check(st, [r, c], [r + 1, c])) mv = [[r, c], [r + 1, c]];
      }
    }
    assert.ok(mv, 'har doim yurish bor');
    assert.ok(E.move(st, mv[0], mv[1], ms).ok);
    moves.push({ a: mv[0], b: mv[1], ms });
  }
  return { st, moves };
}

test.before(async () => {
  await resetDb();
  server = require('../src/web/server').createApp().listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
  for (const tg of [U, U2, FREE]) await call('/api/me', tg);
  await db.query("UPDATE users SET premium_expires_at = now() + interval '10 days' WHERE telegram_id = ANY($1)", [[U, U2]]);
});
test.after(async () => { server.close(); await db.pool.end(); });

test("mexanizm: bir xil seed — bir xil taxta, boshida tayyor qator yo'q va yurish bor", () => {
  const a = E.create('abc'); const b = E.create('abc'); const c = E.create('abd');
  assert.deepStrictEqual(E.snapshot(a), E.snapshot(b));
  assert.notDeepStrictEqual(E.snapshot(a), E.snapshot(c));
  assert.strictEqual(E.findMatches(a).cells.size, 0);
  assert.ok(E.hasMove(a));
  assert.strictEqual(a.board.length, 8);
  assert.strictEqual(a.board[0].length, 7);
});

test("mexanizm: qator hosil qilmaydigan, qo'shni bo'lmagan va vaqtdan keyingi yurish qabul qilinmaydi", () => {
  const st = E.create('rules');
  assert.strictEqual(E.move(st, [0, 0], [2, 0], 1000).reason, 'nomatch');
  assert.strictEqual(E.move(st, [0, 0], [0, 9], 1000).reason, 'nomatch');
  // qator hosil qilmaydigan qo'shni almashtirish
  let bad = null;
  for (let r = 0; r < E.ROWS && !bad; r += 1) for (let c = 0; c + 1 < E.COLS && !bad; c += 1) if (!E.check(st, [r, c], [r, c + 1])) bad = [[r, c], [r, c + 1]];
  const before = JSON.stringify(E.snapshot(st));
  assert.strictEqual(E.move(st, bad[0], bad[1], 1000).reason, 'nomatch');
  assert.strictEqual(JSON.stringify(E.snapshot(st)), before, "taxta o'zgarmaydi");
  assert.strictEqual(E.move(st, [0, 0], [0, 1], E.TIME_MS + 1).reason, 'over');
});

test("mexanizm: ochko, zanjir, vaqt bonusi (≤ 30 s) va qayta o'ynash bir xil natija beradi", () => {
  const { st, moves } = autoplay('replay-1', { stepMs: 700, untilMs: 90000 });
  assert.ok(st.score > 0 && st.crushes > 0);
  assert.ok(st.bonusMs <= E.BONUS_CAP_MS);
  const r = E.replay('replay-1', JSON.parse(JSON.stringify(moves)));
  assert.strictEqual(r.score, st.score);
  assert.strictEqual(r.rejected, 0);
  // Oxirgi zanjir/ochko FC to'pi uchun ikki baravar
  assert.strictEqual(E.VALUE[E.TYPES.indexOf('fc')], 2 * E.VALUE[E.TYPES.indexOf('boot')]);
  // Soxta yurishlar e'tiborsiz qoladi
  const fake = E.replay('replay-1', [{ a: [0, 0], b: [5, 5], ms: 100 }, ...moves]);
  assert.strictEqual(fake.rejected, 1);
  assert.strictEqual(fake.score, st.score);
});

test('mexanizm: bomba portlasa — qator va ustun tozalanadi, muzli to\'p qatorni muzlatadi', () => {
  const st = E.create('bomb');
  // Taxtani qo'lda: 0-qatorda [bomb, boot, boot] — bomba boot'larga yonma-yon qo'yilsa portlaydi
  const T = (name) => E.TYPES.indexOf(name);
  let id = 1000;
  const pattern = ['glove', 'flag', 'shirt', 'fc'];
  for (let r = 0; r < E.ROWS; r += 1) for (let c = 0; c < E.COLS; c += 1) st.board[r][c] = { id: id++, k: 'n', t: T(pattern[(r * 2 + c) % 4]) };
  st.board[1][0] = { id: id++, k: 'bomb', n: 8 };
  st.board[0][1] = { id: id++, k: 'n', t: T('boot') };
  st.board[0][2] = { id: id++, k: 'n', t: T('boot') };
  st.board[0][0] = { id: id++, k: 'n', t: T('glove') };
  st.board[4][4] = { id: id++, k: 'ice', n: 8 };
  st.nextId = id;
  const res = E.move(st, [1, 0], [0, 0], 1000);
  assert.ok(res.ok);
  const clear = res.steps.find((s) => s.type === 'clear');
  assert.deepStrictEqual(clear.blast, [0, 0]);
  assert.strictEqual(clear.cells.length, E.COLS + E.ROWS - 1);
  assert.strictEqual(clear.bonusMs, 2000);
  assert.strictEqual(st.bonusMs >= 2000, true);

  // Muz: yonidagi buyum qator bo'lib yo'q qilinsa — qatori muzlaydi, muzlagan buyum surilmaydi
  const s2 = E.create('ice');
  id = 5000;
  for (let r = 0; r < E.ROWS; r += 1) for (let c = 0; c < E.COLS; c += 1) s2.board[r][c] = { id: id++, k: 'n', t: T(pattern[(r * 2 + c) % 4]) };
  s2.board[7][3] = { id: id++, k: 'ice', n: 8 };
  s2.board[7][0] = { id: id++, k: 'n', t: T('boot') };
  s2.board[7][1] = { id: id++, k: 'n', t: T('boot') };
  s2.board[6][2] = { id: id++, k: 'n', t: T('boot') };
  s2.nextId = id;
  const r2 = E.move(s2, [6, 2], [7, 2], 2000);
  assert.ok(r2.ok);
  assert.deepStrictEqual(r2.steps.find((s) => s.type === 'clear').freezes, [{ row: 7 }]);
  assert.strictEqual(E.frozen(s2, 7, 5), true);
  assert.strictEqual(E.check(s2, [7, 5], [6, 5]), null, 'muzlagan buyum surilmaydi');
});

test('API: Premiumsiz — 402; boshlash, yakunlash, points va reyting', async () => {
  assert.strictEqual((await call('/api/combo', FREE)).status, 402);
  const st = await call('/api/combo', U);
  assert.strictEqual(st.status, 200);
  assert.deepStrictEqual({ limit: st.body.rules.limit, per: st.body.rules.perPoint, max: st.body.rules.maxPoints, sec: st.body.rules.timeSec }, { limit: 3, per: 8000, max: 5, sec: 60 });
  assert.strictEqual(st.body.left, 3);

  const g = (await call('/api/combo/start', U, { method: 'POST' })).body;
  assert.ok(g.seed && g.id);
  // ikki marta bosilsa — o'sha o'yin
  assert.strictEqual((await call('/api/combo/start', U, { method: 'POST' })).body.id, g.id);

  const { st: local, moves } = autoplay(g.seed, { stepMs: 900, untilMs: 50000 });
  await db.query("UPDATE combo_games SET created_at = now() - interval '55 seconds' WHERE id = $1", [g.id]);
  const fin = await call('/api/combo/finish', U, { method: 'POST', body: { moves } });
  assert.strictEqual(fin.status, 200);
  assert.strictEqual(fin.body.score, local.score, 'server ochkoni o\'zi qayta hisoblaydi');
  const pts = Math.min(5, Math.floor(local.score / 8000));
  assert.strictEqual(fin.body.points, pts);
  assert.strictEqual(fin.body.newBest, true);
  assert.strictEqual(fin.body.left, 2);
  const u = await user(U);
  assert.strictEqual(u.points_combo, pts);
  assert.ok(users.POINT_COLUMNS.includes('points_combo'));
  assert.strictEqual(users.totalPoints(u) >= pts, true);
  // o'yin reytingi va umumiy reyting
  leaderboard.clearRankingCache();
  const b = await call('/api/leaderboard/combo/weekly', U);
  assert.strictEqual(b.status, 200);
  assert.strictEqual(b.body.me.points, pts);
  assert.ok(leaderboard.GAME_KINDS.includes('combo'));
  const ov = await leaderboard.computeRanking('overall', leaderboard.range('weekly'));
  assert.strictEqual(ov.find((x) => x.telegram_id === String(U) || Number(x.telegram_id) === U).points, pts);
  // yakunlangan o'yin qayta yakunlanmaydi
  assert.strictEqual((await call('/api/combo/finish', U, { method: 'POST', body: { moves } })).status, 409);
  const st2 = (await call('/api/combo', U)).body;
  assert.strictEqual(st2.stats.played, 1);
  assert.strictEqual(st2.stats.best, local.score);
});

test("API: vaqtdan oldinga \"o'ynab\" yoki kech yuborilgan o'yin 0 ochko; noto'g'ri yurishlar — 400", async () => {
  const g = (await call('/api/combo/start', U2, { method: 'POST' })).body;
  const { moves } = autoplay(g.seed, { stepMs: 900, untilMs: 40000 });
  // o'yin hozirgina boshlangan, yurishlar esa 40 soniyagacha — imkonsiz
  const ahead = await call('/api/combo/finish', U2, { method: 'POST', body: { moves } });
  assert.strictEqual(ahead.status, 200);
  assert.strictEqual(ahead.body.score, 0);
  assert.strictEqual(ahead.body.expired, true);

  const g2 = (await call('/api/combo/start', U2, { method: 'POST' })).body;
  await db.query("UPDATE combo_games SET created_at = now() - interval '10 minutes' WHERE id = $1", [g2.id]);
  const late = await call('/api/combo/finish', U2, { method: 'POST', body: { moves: autoplay(g2.seed, { untilMs: 20000 }).moves } });
  assert.strictEqual(late.body.score, 0);
  assert.strictEqual((await call('/api/combo/start', U2, { method: 'POST' })).status, 200);
  assert.strictEqual((await call('/api/combo/finish', U2, { method: 'POST', body: { moves: 'x' } })).status, 400);
});

test('API: kunlik limit; tashlab ketilgan o\'yin 0 bilan yopiladi va limitga kiradi', async () => {
  // U2: 3 ta o'yin boshlangan (oxirgisi faol) — 4-si limitdan oshadi
  await db.query("UPDATE combo_games SET created_at = created_at - interval '1 minute' WHERE status = 'active'");
  const r = await call('/api/combo/start', U2, { method: 'POST' });
  assert.strictEqual(r.status, 409);
  assert.strictEqual(r.body.error, 'daily_limit');
  const left = await db.one("SELECT count(*)::int AS n FROM combo_games WHERE user_id = (SELECT id FROM users WHERE telegram_id = $1) AND status = 'active'", [U2]);
  assert.strictEqual(left.n, 0, "eski faol o'yin yopildi");
  assert.strictEqual((await call('/api/combo', U2)).body.left, 0);
  // Sozlama o'zgarsa — limit ham
  await settings.set('combo_daily_games', 5);
  assert.strictEqual((await call('/api/combo/start', U2, { method: 'POST' })).status, 200);
  assert.strictEqual(combo.pointsFor(100000, { perPoint: 8000, maxPoints: 5 }), 5);
  assert.strictEqual(combo.pointsFor(7999, { perPoint: 8000, maxPoints: 5 }), 0);
});
