// 🖼 Botdagi rasmli bosh menyu (egasi talabi bilan): /start va "🏠 Menyu" — shaxsiy karta-rasm (1200×630):
// salom (Toshkent vaqtiga qarab), daraja va progress, umumiy points, haftalik o'rin, ketma-ket kunlar, kunlik vazifalar, tarif.
// Rasm serverda chiziladi (@resvg/resvg-js, muxlislik kartasi bilan umumiy yordamchilar), xotira keshi bilan.
const users = require('./users');
const levels = require('./levels');
const leaderboard = require('./leaderboard');
const fancard = require('./fancard');
const brand = require('./brand');
const { parts, formatDate } = require('./time');
const { LOCALES } = require('../i18n');

const { esc, up, fit, num, toPng, plainT, cached, D, I } = fancard.draw;
const DESIGN = 2; // 2 — logotip bo'yicha yangi brend

function greetKey(now = new Date()) {
  const h = parts(now).hour;
  return h < 5 ? 'mc_night' : h < 12 ? 'mc_morning' : h < 18 ? 'mc_day' : h < 23 ? 'mc_evening' : 'mc_night';
}

async function viewModel(u, now = new Date()) {
  const lang = LOCALES[u.language] ? u.language : 'uz';
  const premium = users.isPremium(u);
  const [lv, week, q] = await Promise.all([
    levels.forUser(u, lang),
    leaderboard.board('overall', 'weekly', u.id, 0),
    premium ? require('./quests').today(u, now).catch(() => null) : null,
  ]);
  const v = {
    lang, greet: greetKey(now), name: u.first_name || users.displayName(u), level: lv, points: users.totalPoints(u),
    place: week.me ? week.me.place : null, quests: q ? { done: q.done, total: q.total, claimed: q.claimed } : null,
    streak: q ? q.streak : 0, premium, allFree: users.premiumFree(), until: premium && !users.premiumFree() ? formatDate(u.premium_expires_at) : null,
  };
  v.key = [DESIGN, lang, v.greet, v.name, lv.level, lv.xp, v.place, v.quests && `${v.quests.done}/${v.quests.total}/${v.quests.claimed}`, v.streak, v.until, v.allFree].join(':');
  return v;
}

function svg(v) {
  const L = plainT(v.lang);
  const greet = up(L(v.greet, { name: v.name }));
  const lv = v.level;
  const pct = lv.next ? Math.max(0.03, Math.min(1, (lv.xp - lv.from) / (lv.next - lv.from))) : 1;
  const stat = (x, label, value, color = '#ffffff') => `<text x="${x}" y="402" ${I} font-size="20" letter-spacing="2" fill="${brand.C.muted}">${esc(up(label))}</text>
${brand.slant(x, 462, `${D} font-size="${fit(value, 56, 300)}" fill="${color}"`, esc(value))}`;
  const q = v.quests;
  const dots = q ? Array.from({ length: q.total }, (_, i) => (i < q.done
    ? `<circle cx="${520 + i * 44}" cy="548" r="15" fill="${brand.C.green}"/>`
    : `<circle cx="${520 + i * 44}" cy="548" r="14" fill="none" stroke="#4A4F4C" stroke-width="4"/>`)).join('') : '';
  const qText = q ? (q.claimed ? L('mc_quests_done') : L('mc_quests', { done: q.done, total: q.total })) : L('mc_quests_locked');
  const tariff = v.allFree ? L('mc_all_free') : v.premium ? L('mc_premium', { date: v.until }) : L('mc_free');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
${brand.background(1200, 630, { frame: false })}
${brand.lockup(70, 44, 54).svg}
${brand.slant(70, 186, `${D} font-size="${fit(greet, 70, 1060)}" fill="#ffffff"`, esc(greet))}
<rect x="70" y="214" width="${44 + [...`LV ${lv.level} · ${up(lv.name)}`].length * 16}" height="48" rx="12" fill="${brand.C.panel2}" stroke="${brand.C.green}" stroke-opacity=".6" stroke-width="2"/>
<text x="92" y="247" ${D} font-size="28" fill="${brand.C.green}">${esc(`LV ${lv.level} · ${up(lv.name)}`)}</text>
<rect x="70" y="290" width="1060" height="16" rx="8" fill="${brand.C.panel2}"/>
<rect x="70" y="290" width="${Math.round(1060 * pct)}" height="16" rx="8" fill="${brand.C.green}"/>
<text x="1130" y="340" ${I} font-size="20" text-anchor="end" fill="${brand.C.muted}">${esc(lv.next ? L('mc_next', { left: num(lv.next - lv.xp), n: lv.level + 1 }) : L('mc_max'))}</text>
${stat(70, L('mc_points'), num(v.points), brand.C.green)}
${stat(420, L('mc_place'), v.place ? `#${v.place}` : '—')}
${stat(770, L('mc_streak'), L('mc_days', { n: v.streak }))}
<rect x="0" y="500" width="1200" height="130" fill="${brand.C.panel}"/>
<rect x="0" y="500" width="1200" height="3" fill="${brand.C.green}" opacity=".5"/>
${brand.slant(70, 560, `${D} font-size="${fit(qText, 34, 410)}" fill="#ffffff"`, esc(up(qText)))}
${dots}
<text x="1130" y="560" ${I} font-size="${fit(tariff, 24, 300, 0.56)}" text-anchor="end" fill="${v.premium ? brand.C.gold : brand.C.muted}">${esc(tariff)}</text>
</svg>`;
}

async function renderPng(user, now = new Date()) {
  const u = await users.byId(user.id);
  const v = await viewModel(u, now);
  return cached(`menu:${u.id}:${v.key}`, () => toPng(svg(v)));
}

module.exports = { renderPng, svg, viewModel };
