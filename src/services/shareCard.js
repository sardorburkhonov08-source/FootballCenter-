// 📤 Natija kartasi — Telegram Stories uchun rasm (1080×1920): umumiy points, har bir o'yindagi haftalik natija,
// yutuqlar va referral havola (shtrix-kod bilan). Rasm serverda chiziladi (@resvg/resvg-js), xotira keshi bilan.
const crypto = require('crypto');
const config = require('../config');
const users = require('./users');
const leaderboard = require('./leaderboard');
const achievements = require('./achievements');
const barcode = require('./barcode');
const fancard = require('./fancard');
const brand = require('./brand');
const { LOCALES } = require('../i18n');

const { esc, up, fit, num, toPng, plainT, cached, D, I } = fancard.draw;
const DESIGN = 2; // 2 — logotip bo'yicha yangi brend
const GAMES = [['manager', 'Mini Manager'], ['quiz', 'Football Quiz'], ['score', null]];

function signature(telegramId) {
  return crypto.createHmac('sha256', config.sessionSecret).update(`share:${telegramId}`).digest('hex').slice(0, 20);
}
function imagePath(telegramId) { return `/share/${telegramId}-${signature(telegramId)}.png`; }
function verifyImagePath(file) {
  const m = /^(\d+)-([a-f0-9]{20})\.png$/.exec(file || '');
  if (!m) return null;
  if (!crypto.timingSafeEqual(Buffer.from(signature(m[1])), Buffer.from(m[2]))) return null;
  return Number(m[1]);
}

function refLink(u) {
  if (!config.botUsername) return null;
  return u.ref_code ? `https://t.me/${config.botUsername}?start=ref_${u.ref_code}` : `https://t.me/${config.botUsername}`;
}

async function viewModel(u) {
  const lang = LOCALES[u.language] ? u.language : 'uz';
  const [boards, ach] = await Promise.all([
    Promise.all(GAMES.map(([kind]) => leaderboard.board(kind, 'weekly', u.id, 0))),
    achievements.forUser(u.id, lang),
  ]);
  const games = GAMES.map(([kind, name], i) => ({ kind, name, me: boards[i].me }));
  const v = {
    lang, name: users.displayName(u), points: users.totalPoints(u), games, ach, link: refLink(u),
  };
  v.key = [DESIGN, lang, v.name, v.points, ach.earned, ...games.map((g) => (g.me ? `${g.me.points}/${g.me.place}` : '-')), v.link].join(':');
  return v;
}

function svg(v) {
  const L = plainT(v.lang);
  const title = up(L('share_title'));
  const name = up(v.name);
  const rows = v.games.map((g, i) => {
    const y = 900 + i * 140;
    const label = up(g.name || L('share_score'));
    const pts = g.me ? num(g.me.points) : '0';
    const sub = `${L('share_week')} · ${g.me && g.me.place ? L('share_place', { place: g.me.place }) : '—'}`;
    return `<rect x="60" y="${y}" width="960" height="120" rx="22" fill="${brand.C.panel}" stroke="#ffffff" stroke-opacity=".08" stroke-width="2"/>
<path d="M60 ${y + 22}a22 22 0 0 1 22 -22h10v120H82a22 22 0 0 1 -22 -22z" fill="${brand.C.green}"/>
${brand.slant(110, y + 76, `${D} font-size="${fit(label, 46, 520)}" fill="#ffffff"`, esc(label))}
<text x="980" y="${y + 62}" ${D} font-size="50" text-anchor="end" fill="${brand.C.green}">${esc(pts)}</text>
<text x="980" y="${y + 96}" ${I} font-size="22" text-anchor="end" fill="${brand.C.muted}">${esc(sub)}</text>`;
  }).join('\n');
  const n = v.ach.total;
  const step = Math.min(70, 900 / n);
  const x0 = 540 - ((n - 1) * step) / 2;
  const dots = v.ach.list.map((a, i) => (a.earnedAt
    ? `<circle cx="${x0 + i * step}" cy="1420" r="24" fill="${brand.C.green}"/><circle cx="${x0 + i * step}" cy="1420" r="11" fill="${brand.C.bg}" opacity=".35"/>`
    : `<circle cx="${x0 + i * step}" cy="1420" r="22" fill="none" stroke="#3A3A3A" stroke-width="4"/>`)).join('');
  const achTitle = `${up(L('share_achievements'))}  ${v.ach.earned} / ${v.ach.total}`;
  const linkText = v.link ? v.link.replace(/^https:\/\//, '') : 'FootballCenter';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1920" viewBox="0 0 1080 1920">
${brand.background(1080, 1920)}
${brand.wordmark(540, 150, 74)}
${brand.slant(540, 318, `${D} font-size="${fit(title, 84, 960)}" text-anchor="middle" fill="#ffffff"`, esc(title))}
<text x="540" y="388" ${D} font-size="${fit(name, 54, 900)}" text-anchor="middle" fill="${brand.C.green}">${esc(name)}</text>
<circle cx="540" cy="620" r="196" fill="${brand.C.panel}" stroke="${brand.C.green}" stroke-width="10"/>
<text x="540" y="645" ${D} font-size="${fit(num(v.points), 140, 330, 0.55)}" text-anchor="middle" fill="#ffffff">${esc(num(v.points))}</text>
<text x="540" y="705" ${I} font-size="28" letter-spacing="3" text-anchor="middle" fill="${brand.C.muted}">${esc(up(L('share_points')))}</text>
${rows}
<text x="540" y="1360" ${D} font-size="40" text-anchor="middle" fill="#ffffff">${esc(achTitle)}</text>
${dots}
<rect x="60" y="1500" width="960" height="340" rx="32" fill="#ffffff"/>
<text x="540" y="1568" ${D} font-size="${fit(L('share_join'), 40, 880)}" text-anchor="middle" fill="#0A0A0A">${esc(L('share_join'))}</text>
${barcode.svgBars(v.link || 'https://t.me', 140, 1600, 800, 150, '#0A0A0A')}
<text x="540" y="1800" ${I} font-size="${fit(linkText, 28, 900, 0.6, 16)}" text-anchor="middle" fill="#0A0A0A">${esc(linkText)}</text>
</svg>`;
}

/** Ulashish ma'lumoti: rasm manzili (versiyali) va matn uchun havola */
async function info(user) {
  const u = await users.byId(user.id);
  const v = await viewModel(u);
  const ver = crypto.createHash('sha1').update(v.key).digest('hex').slice(0, 10);
  const path = `${imagePath(u.telegram_id)}?v=${ver}`;
  return { path, url: config.publicUrl ? `${config.publicUrl}${path}` : null, refLink: v.link };
}

async function renderPng(telegramId) {
  const u = await users.byTelegramId(telegramId);
  if (!u) return null;
  const v = await viewModel(u);
  return cached(`share:${u.id}:${v.key}`, () => toPng(svg(v)));
}

module.exports = { imagePath, verifyImagePath, info, renderPng, svg };
