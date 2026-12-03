/* 天壳 / SHELLBREAK — e2e 回归：击退终末危机后的 ERA9–11 金卡传承。
 * 2026-12-01。覆盖五件事：
 *   ① 卡池口径（ERA9–11、排除 challengeOnly/locked、排除 s.cards 已装填卡）
 *   ② awardCrisisDefeat 一次性发榜（stage Ⅷ / gold）与幂等
 *   ③ 择取保留 gold 标记、存档迁移不丢金卡
 *   ④ 危机页底部确实渲染传承墙（修复「危机吞掉七张卡」）
 *   ⑤ 空池兜底只提示、不重复抽
 *
 * ⚠️ 自带独立沙箱（loadNoDom + 真实生产文件），不复用全量 bot 的 SB：
 *    本套件会写 crisis/heritage/cards，避免污染前面的长局状态。 */
import fs from 'node:fs';
import vm from 'node:vm';
import { loadNoDom, ROOT } from '../load-sb.mjs';

export function run({ check }) {
  const { ctx, SB } = loadNoDom({});
  ctx.window = ctx;
  for (const rel of ['src/locales/zh-CN.js', 'src/i18n.js', 'src/war.js', 'src/ui/render-pane-war.js']) {
    vm.runInContext(fs.readFileSync(ROOT + '/' + rel, 'utf8'), ctx, { filename: rel });
  }

  const s = SB.state.freshRun(false);
  s.techs = s.techs || {};
  s.techs.beyond_veil = true;
  s.civics = s.civics || {};
  s.cards = [];
  SB.game = SB.game || {};
  SB.game.run = () => s;
  SB.game.markDirty = () => {};

  /* ① 卡池口径 */
  const pool = SB.heritage.poolForCrisis(s);
  check('天灾金卡池含 ERA10/11 且排除 locked 的飞升教条',
    pool.indexOf('card_our_sea') >= 0 && pool.indexOf('card_brain_in_net') >= 0 &&
    pool.indexOf('card_nihilism') < 0 && pool.indexOf('card_accelerationism') < 0,
    'pool=' + pool.join(','));

  s.cards = ['card_brain_in_net'];
  check('天灾金卡池剔除已装填政策卡（防影子差分双算）',
    SB.heritage.poolForCrisis(s).indexOf('card_brain_in_net') < 0,
    'slotted=card_brain_in_net');
  s.cards = [];

  /* ② 发榜与幂等 */
  s.crisis = {
    id: 'horde', currentScale: 0, defeated: true,
    storySeen: true, attackTimerInitialized: true, rewardGiven: false
  };
  const d1 = SB.war.awardCrisisDefeat(s);
  check('击退天灾发一榜三张金卡（stage Ⅷ）',
    !!d1 && d1.stage === 8 && d1.gold === true &&
    Array.isArray(d1.options) && d1.options.length === 3,
    JSON.stringify(d1));
  const d2 = SB.war.awardCrisisDefeat(s);
  check('重复调用 awardCrisisDefeat 不再发第二榜',
    d2 === null && s.crisis.rewardGiven === true,
    'rewardGiven=' + s.crisis.rewardGiven);

  /* ③ 择取与存档往返 */
  const picked = d1.options[0];
  check('择取金卡成功',
    SB.heritage.choose(s, 0, picked) === true,
    'picked=' + picked);
  const rec = SB.heritage.ownedRecords(s).filter(x => x && x.id === picked)[0];
  check('择取后保留 gold 与 stage Ⅷ 标记',
    !!rec && rec.stage === 8 && rec.gold === true,
    JSON.stringify(rec));

  const migrated = SB.state.migrateRun(JSON.parse(JSON.stringify(s)));
  const mGold = migrated && migrated.war && migrated.war.heritage && migrated.war.heritage.owned
    ? migrated.war.heritage.owned.filter(x => x && x.gold === true) : [];
  check('存档迁移保留金卡与 rewardGiven（否则读档即丢）',
    mGold.length === 1 && !!(migrated.crisis && migrated.crisis.rewardGiven === true),
    JSON.stringify({ gold: mGold, rewardGiven: migrated && migrated.crisis && migrated.crisis.rewardGiven }));

  /* ④ 危机页底部渲染传承墙 */
  const html = SB.ui.renderParts.paneWar();
  check('危机页仍显示危机面板且底部挂着传承墙',
    html.indexOf('crisis-archive') >= 0 &&
    html.indexOf('heritage-section') > html.indexOf('crisis-archive') &&
    html.indexOf('is-gold') >= 0,
    'len=' + html.length +
    ' crisis@' + html.indexOf('crisis-archive') +
    ' heritage@' + html.indexOf('heritage-section'));

  /* ⑤ 空池兜底 */
  const s2 = SB.state.freshRun(false);
  s2.techs = s.techs;
  s2.civics = {};
  s2.cards = SB.heritage.poolForCrisis(s2).slice();
  s2.crisis = {
    id: 'machine', currentScale: 0, defeated: true,
    storySeen: true, attackTimerInitialized: true, rewardGiven: false
  };
  SB.game.run = () => s2;
  const emptyDraft = SB.war.awardCrisisDefeat(s2);
  const emptyHtml = SB.ui.renderParts.paneWar();
  check('卡池为空时只提示、不重抽',
    emptyDraft === null && s2.crisis.rewardGiven === true &&
    emptyHtml.indexOf('heritage-crisis-note') >= 0,
    'draft=' + JSON.stringify(emptyDraft) + ' note@' + emptyHtml.indexOf('heritage-crisis-note'));

  SB.game.run = () => s;
}
