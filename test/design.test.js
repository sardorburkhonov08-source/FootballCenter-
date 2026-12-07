// ✨ Dizayn: profil rasmi (podium), profil boshi, rasmli bosh menyu, o'yin sahifasi ranglari
const test = require('node:test');
const assert = require('node:assert');
const { db, resetDb, createTestBot, settings } = require('./helpers');
const { signInitData } = require('../src/web/auth');
const menuCard = require('../src/services/menuCard');

let h;
let server;
let base;
const auth = (id, extra = {}) => ({ Authorization: `tma ${signInitData({ id, first_name: `D${id}`, ...extra }, process.env.BOT_TOKEN)}` });
const call = async (path, id, extra) => { const r = await fetch(`${base}${path}`, { headers: auth(id, extra) }); return { status: r.status, body: await r.json().catch(() => null) }; };

test.before(async () => {
  await resetDb();
  h = createTestBot();
  server = require('../src/web/server').createApp().listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(async () => { server.close(); await db.pool.end(); });

test("Telegram profil rasmi saqlanadi (faqat https://t.me/) va reyting podiumida beriladi", async () => {
  await call('/api/me', 7801, { photo_url: 'https://t.me/i/userpic/320/abc.jpg' });
  await call('/api/me', 7802, { photo_url: 'javascript:alert(1)' });
  const [a, b] = await Promise.all([7801, 7802].map((tg) => db.one('SELECT * FROM users WHERE telegram_id = $1', [tg])));
  assert.deepStrictEqual([a.photo_url, b.photo_url], ['https://t.me/i/userpic/320/abc.jpg', null]);
  // Rasm keyingi kirishda kelmasa — eskisi saqlanadi
  await call('/api/me', 7801);
  assert.strictEqual((await db.one('SELECT photo_url FROM users WHERE telegram_id = 7801')).photo_url, 'https://t.me/i/userpic/320/abc.jpg');
  await db.query("INSERT INTO penalty_games (user_id, status, result, points, finished_at) VALUES ($1, 'finished', 'win', 3, now()), ($2, 'finished', 'win', 1, now())", [a.id, b.id]);
  await db.query('UPDATE users SET points_penalty = 3 WHERE id = $1', [a.id]);
  const lb = (await call('/api/leaderboard/overall/daily', 7802)).body;
  assert.deepStrictEqual(lb.top.map((r) => [r.points, r.photo]), [[3, 'https://t.me/i/userpic/320/abc.jpg'], [1, null]]);
  assert.strictEqual((await call('/api/me', 7801)).body.user.photoUrl, 'https://t.me/i/userpic/320/abc.jpg');
  const prof = (await call('/api/profile', 7801)).body;
  assert.deepStrictEqual([prof.overall.points, prof.overall.weekPlace, prof.overall.streak], [3, 1, 0]);
});

test("🖼 bosh menyu — shaxsiy karta-rasm (sendPhoto) va menyu tugmalari; chatdagi xabarlar o'chirilmaydi", async () => {
  await settings.set('menu_image_enabled', true);
  await h.text(7803, '/start');
  await h.click(7803, 'lang:uz');
  h.clear();
  await h.click(7803, 'm:menu');
  const photo = h.calls.find((c) => c.method === 'sendPhoto');
  assert.ok(photo, 'rasm yuborildi');
  assert.match(photo.payload.caption, /^🏠 Asosiy menyu/);
  assert.ok(photo.payload.reply_markup.inline_keyboard.length > 2);
  assert.ok(!h.calls.some((c) => c.method === 'deleteMessage'), 'chatdagi xabarlar o\'chirilmaydi');
  const u = await db.one('SELECT * FROM users WHERE telegram_id = 7803');
  const png = await menuCard.renderPng(u);
  assert.strictEqual(png.subarray(1, 4).toString(), 'PNG');
  const svg = menuCard.svg({ ...(await menuCard.viewModel(u)), name: 'Sardor' });
  assert.ok(svg.includes('LV 1 · HAVASKOR') && svg.includes('ODDIY TARIF'));
  await settings.set('menu_image_enabled', false);
  h.clear();
  await h.click(7803, 'm:menu');
  assert.ok(!h.calls.some((c) => c.method === 'sendPhoto'), 'o\'chirilsa — matnli menyu');
});

test("🏁 boshlang'ich ekran rasm bilan: Web sahifa haqida ma'lumot, yashil Web App va Asosiy menyu tugmalari", async () => {
  await settings.set('menu_image_enabled', true);
  await h.text(7804, '/start');
  h.clear();
  await h.click(7804, 'lang:uz');
  const photo = h.calls.find((c) => c.method === 'sendPhoto');
  assert.ok(photo, 'rasm yuborildi');
  assert.match(photo.payload.caption, /^⚽ <b>FootballCenter<\/b>ga xush kelibsiz/);
  const kb = photo.payload.reply_markup.inline_keyboard.flat();
  assert.deepStrictEqual(kb.map((b) => (b.web_app ? 'web' : b.callback_data)), ['web', 'm:main']);
  assert.strictEqual(kb[0].style, 'success');
  const homeCard = require('../src/services/homeCard');
  assert.strictEqual(homeCard.renderPng('ru').subarray(1, 4).toString(), 'PNG');
  const svg = homeCard.svg('uz');
  assert.ok(svg.includes('WEB SAHIFA') && svg.includes('JONLI HISOB') && svg.includes('ASOSIY MENYU'));
  // Qayta /start — yana rasm bilan
  h.clear();
  await h.text(7804, '/start');
  assert.ok(h.calls.some((c) => c.method === 'sendPhoto'));
  await settings.set('menu_image_enabled', false);
});

test("🎨 brend: logotipdagi \"F\" belgisi bot rasmlarida va Mini App'da; fayllar beriladi", async () => {
  const brand = require('../src/services/brand');
  const homeCard = require('../src/services/homeCard');
  const shareCard = require('../src/services/shareCard');
  const channel = require('../src/services/channel');
  for (const s of [homeCard.svg('uz'), channel.resultsSvg('uz', '01.12.2026', [])]) {
    assert.ok(s.includes(brand.MARK_WHITE) && s.includes(brand.MARK_GREEN), 'F belgisi');
    assert.ok(s.includes(brand.C.bg) && s.includes(brand.C.green), 'brend ranglari');
    assert.ok(!/#1b5e3a|#0c1712/i.test(s), 'eski yashil fon yo\'q');
  }
  assert.ok(shareCard.svg({ lang: 'uz', name: 'A', points: 1, games: [], ach: { total: 0, earned: 0, list: [] }, link: null }).includes('>FOOTBALL<'));
  const mark = await fetch(`${base}/app/brand/mark.svg`);
  assert.strictEqual(mark.status, 200);
  assert.ok((await mark.text()).includes('#2BD46F'));
  assert.strictEqual((await fetch(`${base}/app/brand/logo.png`)).status, 200);
  const html = await (await fetch(`${base}/app/`)).text();
  assert.ok(html.includes('class="splash"') && html.includes('/app/brand/mark.svg'));
  const css = await (await fetch(`${base}/app/app.css`)).text();
  assert.ok(css.includes('--brand: #2BD46F') && css.includes("font-family: 'FC Display'"));
});

test("📖 o'yin ko'rsatmasi: har bir o'yin uchun 3 tilda 3 qadam; tavsiflarda texnik so'z yo'q", () => {
  const fs = require('fs');
  const path = require('path');
  const root = path.join(__dirname, '..', 'public', 'app');
  global.window = {};
  require(path.join(root, 'i18n.js'));
  const I = Object.values(global.window).find((x) => x && x.DICTS);
  const app = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
  const block = app.slice(app.indexOf('const GAMES = ['), app.indexOf('];', app.indexOf('const GAMES = [')));
  const keys = [...block.matchAll(/key: '(\w+)'/g)].map((m) => m[1]);
  assert.ok(keys.length >= 8);
  for (const lang of ['uz', 'ru', 'en']) {
    const d = I.DICTS[lang];
    assert.ok(d.howto_title && d.howto_ok, lang);
    for (const k of keys) for (const i of [1, 2, 3]) assert.ok(d[`howto_${k}_${i}`], `${lang} howto_${k}_${i}`);
    for (const [k, v] of Object.entries(d)) {
      if (/^games_\w+_desc$/.test(k)) assert.doesNotMatch(v, /sinov|тест|beta|1v1/i, `${lang} ${k}`);
    }
  }
  assert.ok(app.includes('function openGame(g)') && app.includes("'fc_howto'"));
  delete global.window;
});

test("🔽 Mini App: oddiy <select> o'rniga tanlash oynasi (taktikada maydon sxemasi, qidiruv)", () => {
  const fs = require('fs');
  const path = require('path');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app', 'app.js'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '..', 'public', 'app', 'app.css'), 'utf8');
  assert.ok(app.includes('function enhanceSelect(sel)') && app.includes('new MutationObserver') && app.includes("new Event('change'"));
  assert.ok(app.includes('function formationMini(f)') && css.includes('select.pick-native { display: none !important; }'));
  assert.ok(!/class: [^}]*'empty'/.test(app.slice(app.indexOf('function syncPickBtn'), app.indexOf('function enhanceSelect'))), "'.empty' umumiy klassi bilan to'qnashmasin");
});
