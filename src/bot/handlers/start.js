// /start, majburiy obuna, til tanlash, asosiy menyu
const { t, LANGS, LANG_PROMPT } = require('../../i18n');
const settings = require('../../services/settings');
const users = require('../../services/users');
const referral = require('../../services/referral');
const state = require('../state');
const ui = require('../ui');
const { formatDate } = require('../../services/time');
const config = require('../../config');

const MEMBER_STATUSES = ['creator', 'administrator', 'member'];

async function missingChannels(ctx) {
  if (!(await settings.get('force_sub_enabled')) || users.isAdmin(ctx.user)) return [];
  const channels = (await settings.get('force_sub_channels')) || [];
  const missing = [];
  for (const ch of channels) {
    try {
      const m = await ctx.api.getChatMember(ch.chat_id, ctx.from.id);
      const ok = MEMBER_STATUSES.includes(m.status) || (m.status === 'restricted' && m.is_member);
      if (!ok) missing.push(ch);
    } catch (e) {
      // Bot kanalda admin emas yoki kanal o'chirilgan — foydalanuvchini to'sib qo'ymaymiz
      console.warn(`[force-sub] ${ch.chat_id}: ${e.description || e.message}`);
    }
  }
  return missing;
}

async function showSubscribe(ctx, missing, notJoined = false) {
  const lang = ctx.lang;
  const rows = missing.map((ch) => [ui.urlBtn(t(lang, 'sub_channel_btn', { title: ch.title || ch.chat_id }), ch.url)]);
  rows.push([ui.btn(t(lang, 'confirm_btn'), 'sub:check')]);
  const text = notJoined ? `${t(lang, 'sub_not_joined')}\n\n${t(lang, 'sub_required')}` : t(lang, 'sub_required');
  await ui.show(ctx, text, ui.kb(rows));
}

/** Obunadan keyingi qadam: til tanlanmagan bo'lsa — til, aks holda menyu */
async function afterSubscription(ctx) {
  if (!ctx.user.language) {
    await ui.show(ctx, LANG_PROMPT, ui.langKb());
    return;
  }
  await ui.showHome(ctx);   // 🏁 ikki tugma: Web App va Asosiy menyu
}

async function sendDuelInvite(ctx, code) {
  const duels = require('../../services/duels');
  const d = await duels.byCode(code);
  if (!d || d.mode !== 'invite') return;
  const creator = await users.byId(d.creator_id);
  if (ctx.userCreated && creator && creator.ref_code) await referral.attach(ctx.user, creator.ref_code).catch(() => {});
  const lang = ctx.lang || 'uz';
  const url = config.webAppUrl ? `${config.webAppUrl}/?duel=${encodeURIComponent(code)}` : null;
  await ctx.reply(t(lang, 'duel_invite_msg', { name: users.displayName(creator), kind: t(lang, `duel_kind_${d.kind}`) }), {
    ...ui.HTML, reply_markup: url ? { inline_keyboard: [[{ text: t(lang, 'btn_duel_open'), web_app: { url } }]] } : undefined,
  });
}

/** 💥/⚽ Do'stning Crossbar / Keepy-uppy taklifi: t.me/<bot>?start=ag_<kod> */
async function sendArcadeInvite(ctx, code) {
  const m = await require('../../services/arcade').byCode(code);
  if (!m || m.mode !== 'invite') return;
  const creator = await users.byId(m.creator_id);
  if (ctx.userCreated && creator && creator.ref_code) await referral.attach(ctx.user, creator.ref_code).catch(() => {});
  const lang = ctx.lang || 'uz';
  const url = config.webAppUrl ? `${config.webAppUrl}/?ag=${encodeURIComponent(code)}` : null;
  await ctx.reply(t(lang, 'arcade_invite_msg', { name: users.displayName(creator), kind: t(lang, `arcade_kind_${m.kind}`) }), {
    ...ui.HTML, reply_markup: url ? { inline_keyboard: [[{ text: t(lang, 'btn_arcade_open'), web_app: { url } }]] } : undefined,
  });
}

/** 👥 Do'stlar ligasi taklifi: t.me/<bot>?start=lg_<kod> → Mini App'da liga ochiladi (/app/?lg=<kod>) */
async function sendLeagueInvite(ctx, code) {
  const lg = await require('../../services/leagues').byCode(code);
  if (!lg) return;
  const owner = await users.byId(lg.owner_id);
  if (ctx.userCreated && owner && owner.ref_code) await referral.attach(ctx.user, owner.ref_code).catch(() => {});
  const lang = ctx.lang || 'uz';
  const url = config.webAppUrl ? `${config.webAppUrl}/?lg=${encodeURIComponent(code)}` : null;
  await ctx.reply(t(lang, 'lg_invite_msg', { name: users.displayName(owner), league: lg.name }), {
    ...ui.HTML, reply_markup: url ? { inline_keyboard: [[{ text: t(lang, 'btn_lg_open'), web_app: { url } }]] } : undefined,
  });
}

/** 🔎 Inline chaqiruv: t.me/<bot>?start=dch_<userId> — chaqiruvchi nomidan Quiz duel taklifi ochiladi */
async function sendChallenge(ctx, creatorId) {
  const creator = await users.byId(Number(creatorId));
  if (!creator || creator.id === ctx.user.id) return;
  if (ctx.userCreated && creator.ref_code) await referral.attach(ctx.user, creator.ref_code).catch(() => {});
  const lang = ctx.lang || 'uz';
  if (!users.isPremium(creator)) return;
  const duels = require('../../services/duels');
  // Chaqiruvchining hali hech kim qabul qilmagan taklifi bo'lsa — o'sha (har bosishda yangi duel ochilmasin)
  let d = await require('../../db/pool').one(
    `SELECT * FROM duels WHERE creator_id = $1 AND kind = 'quiz' AND mode = 'invite' AND status = 'waiting' AND opponent_id IS NULL
       AND expires_at > now() ORDER BY created_at DESC LIMIT 1`, [creator.id],
  );
  if (!d) try { d = await duels.create(creator, 'quiz', 'invite'); } catch (e) {
    if (e instanceof duels.DuelError) { await ctx.reply(t(lang, 'inl_duel_unavailable')); return; }
    throw e;
  }
  await sendDuelInvite(ctx, d.code);
}

/** 👋 Tanishtiruv: 3 qadam (nima bor → o'yinlar va points → Premium/karta/community), "Keyingi" tugmasi bilan */
async function showOnboarding(ctx, step) {
  const lang = ctx.lang;
  const text = `${t(lang, `ob_${step}`, { name: ctx.from.first_name || '' })}\n\n${'●'.repeat(step)}${'○'.repeat(3 - step)}  ${step}/3`;
  const rows = step < 3
    ? [[ui.btn(t(lang, 'ob_next'), `ob:${step + 1}`)], [ui.btn(t(lang, 'ob_skip'), 'ob:done')]]
    : [
      config.webAppUrl ? [{ text: t(lang, 'ob_open_games'), web_app: { url: `${config.webAppUrl}/` } }] : null,
      [ui.btn(t(lang, 'ob_start'), 'ob:done')],
    ];
  if (ctx.callbackQuery && /^ob:/.test(ctx.callbackQuery.data)) return ui.show(ctx, text, ui.kb(rows));
  return ctx.reply(text, { ...ui.HTML, reply_markup: ui.kb(rows) });
}

async function onStart(ctx) {
  await state.clear(ctx.from.id);
  const payload = (ctx.match || '').trim();
  if (ctx.userCreated && payload.startsWith('ref_')) {
    await referral.attach(ctx.user, payload.slice(4)).catch((e) => console.error('[referral]', e));
  }
  const missing = await missingChannels(ctx);
  if (missing.length) return showSubscribe(ctx, missing);
  // Mini App'dagi "💎 Premium sotib olish" tugmasi: t.me/<bot>?start=premium — Premium sahifasi darhol ochiladi
  if (payload === 'premium' && ctx.user.language) return require('./sections').showPremiumInfo(ctx);
  await afterSubscription(ctx);
  // ⚔️ Do'stning duel taklifi: t.me/<bot>?start=duel_<kod> — Mini App'da duel ochiladi
  if (payload.startsWith('duel_')) await sendDuelInvite(ctx, payload.slice(5));
  if (payload.startsWith('ag_')) await sendArcadeInvite(ctx, payload.slice(3));
  if (/^dch_\d+$/.test(payload)) await sendChallenge(ctx, payload.slice(4));
  if (payload.startsWith('lg_')) await sendLeagueInvite(ctx, payload.slice(3));
  return undefined;
}

function register(bot) {
  bot.command('start', onStart);
  // /Start, /START — katta harf bilan yozilsa ham ishlaydi
  bot.hears(/^\/start(?:@\w+)?(?:\s+(\S+))?\s*$/i, (ctx) => { ctx.match = ctx.match[1] || ''; return onStart(ctx); });

  bot.callbackQuery('sub:check', async (ctx) => {
    const missing = await missingChannels(ctx);
    if (missing.length) {
      await ctx.answerCallbackQuery();
      return showSubscribe(ctx, missing, true);
    }
    await ctx.answerCallbackQuery();
    return afterSubscription(ctx);
  });

  bot.callbackQuery(/^lang:(\w+)$/, async (ctx) => {
    const lang = ctx.match[1];
    if (!LANGS.includes(lang)) return ctx.answerCallbackQuery();
    const firstTime = !ctx.user.language;
    ctx.user = await users.setLanguage(ctx.from.id, lang);
    ctx.lang = lang;
    await ctx.answerCallbackQuery({ text: t(lang, 'lang_saved') });
    await ui.show(ctx, t(lang, 'lang_saved'), undefined);
    // 🎁 Birinchi marta til tanlaganda — sovg'a Premium haqida xabar
    if (firstTime && users.isPremium(ctx.user) && (await users.gotWelcomePremium(ctx.user.id))) {
      await ui.replyFx(ctx, t(lang, 'welcome_premium', { days: await settings.get('welcome_premium_days'), date: formatDate(ctx.user.premium_expires_at) }));
    }
    // 👋 Birinchi marta — 3 qadamli tanishtiruv (sinov, settings.onboarding_enabled)
    if (firstTime && (await settings.get('onboarding_enabled'))) return showOnboarding(ctx, 1);
    return ui.showHome(ctx, { fresh: true });
  });

  // 📋 Boshlang'ich ekrandagi "Asosiy menyu" — botdagi bo'limlar
  bot.callbackQuery('m:main', async (ctx) => {
    await state.clear(ctx.from.id);
    await ctx.answerCallbackQuery();
    await ui.showMenu(ctx);
  });

  bot.callbackQuery(/^ob:([1-3])$/, async (ctx) => {
    await ctx.answerCallbackQuery();
    return showOnboarding(ctx, Number(ctx.match[1]));
  });
  bot.callbackQuery('ob:done', async (ctx) => {
    await ctx.answerCallbackQuery();
    return ui.showHome(ctx);
  });

  bot.callbackQuery('m:menu', async (ctx) => {
    await state.clear(ctx.from.id);
    await ctx.answerCallbackQuery();
    await ui.showMenu(ctx);
  });

  bot.callbackQuery('cancel', async (ctx) => {
    await state.clear(ctx.from.id);
    await ctx.answerCallbackQuery({ text: t(ctx.lang, 'cancelled') });
    await ui.showMenu(ctx);
  });

  bot.callbackQuery('m:webapp_missing', (ctx) => ctx.answerCallbackQuery({ text: t(ctx.lang, 'webapp_not_configured'), show_alert: true }));

  bot.command('menu', async (ctx) => {
    await state.clear(ctx.from.id);
    await ui.showMenu(ctx);
  });
}

module.exports = { register, missingChannels };
