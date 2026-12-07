// O'tgan hafta o'yinlari Mini Manager va Hisobni top ro'yxatidan chiqadi (egasi talabi):
// hafta tugab, haftalik g'olib aniqlangach (seshanba 12:00) ko'rsatilmaydi; joriy hafta o'yinlari (tugaganlari ham) qoladi.
const test = require('node:test');
const assert = require('node:assert');
const { db, resetDb } = require('./helpers');
const users = require('../src/services/users');
const manager = require('../src/services/manager');
const scorePredict = require('../src/services/scorePredict');
const { weekRange } = require('../src/services/time');

test.before(resetDb);
test.after(async () => { await db.pool.end(); });

test("o'tgan hafta o'yinlari ro'yxatda ko'rinmaydi, joriy va kelgusi o'yinlar qoladi", async () => {
  const u = await users.upsertFromTelegram({ id: 7701, first_name: 'A' });
  const cur = weekRange();
  const prev = weekRange(new Date(cur.start.getTime() - 1));
  const H = 3600 * 1000;
  const rows = [
    [1, new Date(prev.start.getTime() + 24 * H), prev, 'finished'],          // o'tgan hafta, tugagan
    [2, new Date(cur.start.getTime() - 2 * H), prev, 'locked'],              // o'tgan hafta oxiri, hali hisoblanmagan
    [3, new Date(cur.start.getTime() + H), cur, 'finished'],                 // joriy hafta, tugagan
    [4, new Date(Date.now() + 24 * H), weekRange(new Date(Date.now() + 24 * H)), 'upcoming'],
  ];
  for (const [id, kick, w, status] of rows) {
    await db.query(
      `INSERT INTO mini_manager_games (api_match_id, home_team_name, away_team_name, kickoff_at, week_start, week_end, status)
       VALUES ($1, 'A', 'B', $2, $3, $4, $5)`, [id, kick, w.start, w.end, status],
    );
    await db.query("INSERT INTO score_games (api_match_id, home_team_name, away_team_name, kickoff_at, status) VALUES ($1, 'A', 'B', $2, $3)", [id, kick, status]);
  }
  const mm = await manager.listGames(u);
  assert.strictEqual(mm.length, 2);
  const mmKick = mm.map((g) => new Date(g.kickoffAt).getTime()).sort();
  assert.deepStrictEqual(mmKick, [rows[2][1].getTime(), rows[3][1].getTime()].sort());
  // Kelgusi o'yin birinchi turadi
  assert.strictEqual(new Date(mm[0].kickoffAt).getTime(), rows[3][1].getTime());

  const sp = await scorePredict.listGames(u);
  const spKick = sp.games.map((g) => new Date(g.kickoffAt).getTime()).sort();
  assert.deepStrictEqual(spKick, [rows[2][1].getTime(), rows[3][1].getTime()].sort());
});
