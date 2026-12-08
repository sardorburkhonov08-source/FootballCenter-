// 🧩 Kombo (egasi talabi bilan, faqat Premium): futbol buyumlarini uchtadan qatorga tizish — 60 soniya (+30 s gacha bonus).
// O'yin brauzerda silliq o'ynalishi uchun server faqat seed beradi; o'yinchi oxirida yurishlarini ({ a, b, ms })
// yuboradi va server ularni public/app/combo-engine.js bilan qayta o'ynab, ochkoni o'zi hisoblaydi.
// Ochko → points: floor(ochko / combo_score_per_point), ko'pi bilan combo_max_points. Kuniga combo_daily_games ta o'yin.
// Tashlab ketilgan o'yin (vaqti o'tgan yoki yangisi boshlangan) 0 ochko bilan yopiladi va kunlik limitga kiradi.
const crypto = require('crypto');
const db = require('../db/pool');
const settings = require('./settings');
const { dayStart } = require('./time');
const E = require('../../public/app/combo-engine');

class ComboError extends Error {}

const GRACE_MS = 30000;               // tarmoq va animatsiya uchun zaxira
const STALE_MS = E.TIME_MS + E.BONUS_CAP_MS + GRACE_MS;
const RESUME_MS = 5000;               // ikki marta bosilgan "Boshlash" — o'sha o'yin qaytadi
const CLOCK_SKEW_MS = 5000;

async function rules() {
  const s = await settings.getMany(['combo_daily_games', 'combo_score_per_point', 'combo_max_points']);
  return {
    limit: Number(s.combo_daily_games), perPoint: Math.max(1, Number(s.combo_score_per_point)), maxPoints: Number(s.combo_max_points),
    timeSec: E.TIME_MS / 1000, bonusCapSec: E.BONUS_CAP_MS / 1000,
  };
}

function pointsFor(score, r) { return Math.max(0, Math.min(r.maxPoints, Math.floor(score / r.perPoint))); }

function publicGame(g) { return { id: g.id, seed: g.seed, startedAt: g.created_at }; }

/** Tashlab ketilgan o'yinni 0 ochko bilan yopish */
async function expire(q, id) {
  await q.query(
    `UPDATE combo_games SET status = 'finished', score = 0, points = 0, detail = '{"expired":true}'::jsonb, finished_at = now()
     WHERE id = $1 AND status = 'active'`, [id],
  );
}

const todayCount = (q, userId) => q.query('SELECT count(*)::int AS n FROM combo_games WHERE user_id = $1 AND created_at >= $2', [userId, dayStart()])
  .then((r) => r.rows[0].n);

async function state(user) {
  const stale = await db.one("SELECT id FROM combo_games WHERE user_id = $1 AND status = 'active' AND created_at < now() - $2 * interval '1 millisecond'", [user.id, STALE_MS]);
  if (stale) await expire(db.pool, stale.id);
  const [r, today, stats] = await Promise.all([
    rules(),
    todayCount(db.pool, user.id),
    db.one(
      `SELECT count(*)::int AS played, COALESCE(max(score), 0)::int AS best, COALESCE(sum(points), 0)::int AS points
       FROM combo_games WHERE user_id = $1 AND status = 'finished'`, [user.id],
    ),
  ]);
  return { rules: r, today, left: Math.max(0, r.limit - today), stats };
}

async function start(user) {
  const r = await rules();
  const act = await db.one("SELECT * FROM combo_games WHERE user_id = $1 AND status = 'active'", [user.id]);
  if (act) {
    if (Date.now() - new Date(act.created_at).getTime() < RESUME_MS) return publicGame(act);
    await expire(db.pool, act.id);   // tashlab ketilgan o'yin — 0 ochko (limit tekshiruvidan oldin, alohida)
  }
  try {
    return await db.tx(async (c) => {
      if (await todayCount(c, user.id) >= r.limit) throw new ComboError('daily_limit');
      const seed = crypto.randomBytes(8).toString('hex');
      return publicGame((await c.query('INSERT INTO combo_games (user_id, seed) VALUES ($1, $2) RETURNING *', [user.id, seed])).rows[0]);
    });
  } catch (e) {
    if (e.code === '23505') return publicGame(await db.one("SELECT * FROM combo_games WHERE user_id = $1 AND status = 'active'", [user.id]));
    throw e;
  }
}

function checkMoves(moves) {
  if (!Array.isArray(moves) || moves.length > E.MAX_MOVES) throw new ComboError('bad_moves');
  for (const m of moves) {
    if (!m || typeof m !== 'object' || !Array.isArray(m.a) || !Array.isArray(m.b) || !Number.isFinite(Number(m.ms))) throw new ComboError('bad_moves');
  }
}

/** moves — [{ a: [qator, ustun], b: [qator, ustun], ms }] (ms — o'yin boshidan) */
async function finish(user, moves) {
  checkMoves(moves);
  const r = await rules();
  return db.tx(async (c) => {
    const g = (await c.query("SELECT * FROM combo_games WHERE user_id = $1 AND status = 'active' FOR UPDATE", [user.id])).rows[0];
    if (!g) throw new ComboError('no_game');
    const elapsed = Date.now() - new Date(g.created_at).getTime();
    const res = E.replay(g.seed, moves);
    // Haqiqiy vaqtdan uzoq o'ylab bo'lmaydi; vaqtdan oldinga ham "o'ynab" bo'lmaydi
    const late = elapsed > E.TIME_MS + res.bonusMs + GRACE_MS;
    const ahead = res.lastMs > elapsed + CLOCK_SKEW_MS;
    const valid = !late && !ahead;
    const score = valid ? res.score : 0;
    const points = pointsFor(score, r);
    const prev = (await c.query("SELECT COALESCE(max(score), 0)::int AS best FROM combo_games WHERE user_id = $1 AND status = 'finished'", [user.id])).rows[0].best;
    const detail = { crushes: res.crushes, bestChain: res.bestChain, bonusSec: res.bonusMs / 1000, moves: res.moves, rejected: res.rejected, ...(valid ? {} : { expired: true }) };
    await c.query(
      "UPDATE combo_games SET status = 'finished', score = $2, points = $3, detail = $4::jsonb, finished_at = now() WHERE id = $1",
      [g.id, score, points, JSON.stringify(detail)],
    );
    if (points) await c.query('UPDATE users SET points_combo = points_combo + $2 WHERE id = $1', [user.id, points]);
    const left = Math.max(0, r.limit - await todayCount(c, user.id));
    return { score, points, best: Math.max(prev, score), newBest: score > prev, left, ...detail };
  }).then((x) => { require('./achievements').checkLater(user.id); return x; });
}

module.exports = { ComboError, rules, pointsFor, state, start, finish, STALE_MS, GRACE_MS };
