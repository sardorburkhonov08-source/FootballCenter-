// 🎨 FootballCenter brendi (egasi bergan logotip bo'yicha): qora fon, oq va yashil qiya "F", "FOOTBALL" — qiya qalin,
// "CENTER" — yashil, keng harf oralig'i, ikki yonida chiziq. Bot rasmlari (bosh ekran, menyu, reyting, kanal, natija kartasi)
// shu yerdagi ranglar va belgidan foydalanadi. Mini App'da xuddi shu ranglar — public/app/app.css (--brand).
const D = 'font-family="Oswald" font-weight="700"';

const C = {
  bg: '#0A0A0A',
  panel: '#151515',
  panel2: '#1E1E1E',
  line: '#2B2B2B',
  green: '#2BD46F',
  greenDeep: '#1B9C52',
  white: '#FFFFFF',
  text: '#F2F2F2',
  muted: '#9AA09C',
  gold: '#F2C94C',
};

// Logotipdagi "F" belgisi (744×324 koordinatalarda, logotipdan o'lchab olingan)
const MARK_W = 744;
const MARK_H = 324;
const MARK_WHITE = 'M258 8 738 6 566 92 270 94 6 300z';
const MARK_GREEN = 'M277 121h270l-107 83H287l-67 47L6 319z';

/** "F" belgisi: chap-yuqori burchagi (x, y), kengligi w */
function mark(x, y, w, { white = C.white, green = C.green, opacity = 1 } = {}) {
  const s = w / MARK_W;
  return `<g transform="translate(${x} ${y}) scale(${s.toFixed(4)})"${opacity < 1 ? ` opacity="${opacity}"` : ''}><path d="${MARK_WHITE}" fill="${white}"/><path d="${MARK_GREEN}" fill="${green}"/></g>`;
}

/** Qiya yozuv (logotipdagi kabi): (x, y) — tayanch nuqta; attrs — font va rang */
function slant(x, y, attrs, content, skew = -11) {
  return `<g transform="translate(${x} ${y}) skewX(${skew})"><text x="0" y="0" ${attrs}>${content}</text></g>`;
}

/** Qiya chiziq (parallelogramm) */
function bar(x, y, w, h, fill = C.green) {
  const k = h * 0.6;
  return `<path d="M${(x + k).toFixed(1)} ${y.toFixed(1)}h${w.toFixed(1)}l${(-k).toFixed(1)} ${h.toFixed(1)}h${(-w).toFixed(1)}z" fill="${fill}"/>`;
}

/**
 * "FOOTBALL" + "— CENTER —" yozuvi. (cx, y) — "FOOTBALL" tayanch chizig'ining o'rtasi, size — "FOOTBALL" balandligi.
 * anchor: 'middle' | 'start' (start bo'lsa cx — chap chet).
 */
function wordmark(cx, y, size, { anchor = 'middle', color = C.white } = {}) {
  const w = size * 3.3;                  // "FOOTBALL" taxminiy kengligi (Oswald Bold)
  const mid = anchor === 'middle' ? cx : cx + w / 2;
  const cs = size * 0.42;                // "CENTER" o'lchami
  const step = cs * 1.12;                // harflar orasidagi masofa (logotipdagi keng oraliq)
  const cy = y + size * 0.78;
  const half = 2.5 * step + cs * 0.4;                // "CENTER" yarim kengligi (harf oralig'i bilan)
  const gap = size * 0.22;
  const len = size * 0.85;
  const lh = Math.max(2, size * 0.05);
  const lineY = cy - cs * 0.55;
  return `${slant(mid, y, `${D} font-size="${size}" text-anchor="middle" fill="${color}"`, 'FOOTBALL')}
${[...'CENTER'].map((ch, i) => slant(mid + (i - 2.5) * step, cy, `${D} font-size="${cs.toFixed(1)}" text-anchor="middle" fill="${C.green}"`, ch)).join('')}
${bar(mid - half - gap - len, lineY, len, lh)}
${bar(mid + half + gap, lineY, len, lh)}`;
}

/** Gorizontal lockup: belgi (balandligi h) + o'ngida "FOOTBALL / CENTER". (x, y) — chap-yuqori burchak. Kengligini qaytaradi. */
function lockup(x, y, h) {
  const mw = h * (MARK_W / MARK_H);
  const size = h * 0.62;
  return {
    svg: `${mark(x, y, mw)}
${slant(x + mw + h * 0.28, y + size * 0.98, `${D} font-size="${size.toFixed(1)}" fill="${C.white}"`, 'FOOTBALL')}
${slant(x + mw + h * 0.3, y + h * 0.98, `${D} font-size="${(size * 0.44).toFixed(1)}" letter-spacing="${(size * 0.24).toFixed(1)}" fill="${C.green}"`, 'CENTER')}`,
    width: mw + h * 0.28 + size * 2.62,
  };
}

/** Umumiy fon: qora, o'ng tepada katta xira "F", chap pastda yashil tezlik chiziqlari, ingichka ramka */
function background(W, H, { frame = true, glow = true } = {}) {
  const big = Math.max(W, H) * 0.95;
  return `<rect width="${W}" height="${H}" fill="${C.bg}"/>
${glow ? `<defs><radialGradient id="brandGlow" cx="1" cy="0" r=".85"><stop offset="0" stop-color="${C.green}" stop-opacity=".16"/><stop offset="1" stop-color="${C.green}" stop-opacity="0"/></radialGradient></defs>
<rect width="${W}" height="${H}" fill="url(#brandGlow)"/>` : ''}
${mark(W - big * 0.62, -big * 0.05, big, { white: '#FFFFFF', green: C.green, opacity: 0.05 })}
<g fill="${C.green}" opacity=".9"><path d="M0 ${H - 22}h${W * 0.34}l-14 8H0z"/></g>
<g fill="${C.white}" opacity=".9"><path d="M${W * 0.66} 0h${W * 0.34}v8H${W * 0.66 - 14}z"/></g>
${frame ? `<rect x="10" y="10" width="${W - 20}" height="${H - 20}" rx="34" fill="none" stroke="${C.white}" stroke-opacity=".08" stroke-width="2"/>` : ''}`;
}

module.exports = { C, D, bar, mark, slant, wordmark, lockup, background, MARK_W, MARK_H, MARK_WHITE, MARK_GREEN };
