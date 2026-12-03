/* 天壳 / SHELLBREAK — e2e 回归：传承三选一的「重抽次数」机制（2026-12-03）。
 * 覆盖：
 *   ① 账本初值 0 / 旧档补齐 / 脏值收口
 *   ② 看广告 +3 真身（无每日上限，连看三次 = +9）
 *   ③ 星屑节点发新榜 +1、重抽消耗 1 且三张全换、重抽不自增
 *   ④ 池不足 / 次数不足不扣次数、不动选项
 *   ⑤ 浮层真身渲染出「重抽 / 看广告」两按钮与剩余次数（faithful DOM 桩）
 *   ⑥ 轮回不清（次数住 meta）、飞升掀幕两处清账
 *
 * ⚠️ 逻辑段用共享 SB（game.js 真身已加载），所有写过的 meta 字段在 finally 快照还原；
 *    UI 段自带 faithful DOM 桩加载真实 heritage-draft.js，不用共享 no-op 假 DOM。 */
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export function run({ SB, check }) {
  const meta = SB.game.meta();
  const snap = {
    rerolls: meta.heritageRerolls,
    node: meta.starPerks && meta.starPerks.starHeritageReroll,
    stardust: meta.stardust
  };
  try {
    /* ① 账本 */
    check('传承重抽次数初值为 0',
      SB.state.emptyMeta().heritageRerolls === 0,
      'empty=' + SB.state.emptyMeta().heritageRerolls);
    const dirty = Object.assign(SB.state.emptyMeta(), { heritageRerolls: -7.9 });
    const fixed = SB.state.normalizeMeta(JSON.parse(JSON.stringify(dirty)));
    check('旧档缺键补 0、脏值收口为 0',
      fixed.heritageRerolls === 0 && SB.state.normalizeMeta(JSON.parse(JSON.stringify(SB.state.emptyMeta()))).heritageRerolls === 0,
      'dirty=' + fixed.heritageRerolls);

    /* ② 广告真身：连看三次，证明无每日上限 */
    meta.heritageRerolls = 0;
    const beforeAd = meta.heritageRerolls;
    const ok1 = SB.game.grantHeritageAd();
    const ok2 = SB.game.grantHeritageAd();
    const ok3 = SB.game.grantHeritageAd();
    check('看广告 +3 真身：连看三次 = +9，不设每日上限',
      ok1 === true && ok2 === true && ok3 === true && meta.heritageRerolls === 9,
      'before=' + beforeAd + ' after=' + meta.heritageRerolls);

    /* ③ 节点发新榜 +1、重抽消耗 1 */
    meta.heritageRerolls = 0;
    meta.starPerks = meta.starPerks || {};
    meta.starPerks.starHeritageReroll = 1;
    const s = SB.state.freshRun(false);
    s.cards = [];
    const d1 = SB.heritage.onAnnex(s, 1);
    check('星屑节点已购：发新榜时重抽次数 +1',
      !!d1 && d1.options.length === 3 && meta.heritageRerolls === 1,
      'draft=' + JSON.stringify(d1 && d1.options) + ' left=' + meta.heritageRerolls);
    const oldOptions = d1.options.slice();
    const rerolled = SB.heritage.reroll(s, 0);
    const newOptions = s.war.heritage.pending[0].options.slice();
    check('重抽消耗 1 次且三张全换（不与原三张重合）',
      rerolled === true && meta.heritageRerolls === 0 &&
      newOptions.length === 3 && newOptions.every(id => oldOptions.indexOf(id) < 0),
      'old=' + oldOptions.join(',') + ' new=' + newOptions.join(',') + ' left=' + meta.heritageRerolls);
    check('重抽不给自己加次数（无自循环）',
      SB.heritage.reroll(s, 0) === false && meta.heritageRerolls === 0,
      'left=' + meta.heritageRerolls);

    /* ④ 池不足不扣次数：金卡榜 + 把天灾池全部装填 */
    meta.heritageRerolls = 4;
    const s2 = SB.state.freshRun(false);
    s2.cards = SB.heritage.poolForCrisis(s2).slice();
    const pend2 = { stage: 8, gold: true, options: s2.cards.slice(0, 3) };
    s2.war.heritage.pending = [pend2];
    const goldOptions = pend2.options.slice();
    check('天灾池已装填完：重抽失败且不扣次数、不动选项',
      SB.heritage.reroll(s2, 0) === false && meta.heritageRerolls === 4 &&
      pend2.options.join(',') === goldOptions.join(','),
      'left=' + meta.heritageRerolls + ' options=' + pend2.options.join(','));

    /* ⑤ 浮层真身 UI（faithful DOM 桩） */
    function makeEl(tag) {
      const el = {
        tagName: tag, _children: [], parentNode: null, _attrs: {}, _className: '', _classes: new Set(),
        dataset: {}, style: {}, textContent: '', disabled: false,
        setAttribute(name, value) { this._attrs[name] = String(value); },
        getAttribute(name) { return this._attrs[name]; },
        appendChild(child) { child.parentNode = this; this._children.push(child); return child; },
        removeChild(child) {
          const i = this._children.indexOf(child);
          if (i === -1) throw new Error('NotFoundError');
          this._children.splice(i, 1); child.parentNode = null; return child;
        },
        get children() { return this._children; }
      };
      Object.defineProperty(el, 'className', {
        get() { return this._className; },
        set(v) { this._className = v; this._classes = new Set(String(v).split(/\s+/).filter(Boolean)); }
      });
      el.classList = { add: c => el._classes.add(c), remove: c => el._classes.delete(c), contains: c => el._classes.has(c) };
      return el;
    }
    const layer = makeEl('div');
    layer.setAttribute('id', 'heritageDraftLayer');
    layer.className = 'heritage-draft-layer hidden';
    const doc = { createElement: makeEl, getElementById: id => (id === 'heritageDraftLayer' ? layer : null), querySelector: () => null };
    const uiSB = {
      i18n: { t: () => '' },
      CFG: { AD: { HERITAGE_REWARD: 3 } },
      game: { meta: () => ({ heritageRerolls: 2 }) },
      heritage: {
        pendingOf: s3 => s3._pend,
        nameOf: id => id,
        descOf: id => 'desc:' + id,
        roman: n => ['Ⅰ', 'Ⅱ', 'Ⅲ', 'Ⅳ', 'Ⅴ', 'Ⅵ', 'Ⅶ', 'Ⅷ'][(n | 0) - 1] || String(n)
      }
    };
    const sandbox = { window: null, document: doc, SB: uiSB, console, globalThis: null };
    sandbox.window = sandbox; sandbox.globalThis = sandbox;
    const uiCode = fs.readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)),
      '../../src/ui/heritage-draft.js'), 'utf8');
    vm.runInNewContext(uiCode, sandbox, { filename: 'heritage-draft.js' });
    const s3 = { _pend: [{ stage: 1, options: ['card_a', 'card_b', 'card_c'] }] };
    const draftUI = uiSB.ui.showHeritageDraft(s3);
    function walk(node, out) {
      out.push(node);
      for (const c of (node.children || [])) walk(c, out);
      return out;
    }
    const all = walk(layer, []);
    const rerollBtn = all.find(n => n.dataset && n.dataset.heritageReroll === '1');
    const adBtn = all.find(n => n.dataset && n.dataset.heritageAdReroll === '1');
    const countNode = all.find(n => n.className === 'heritage-reroll-count');
    check('浮层真身渲染重抽按钮 / 广告按钮 / 剩余次数',
      !!rerollBtn && !!adBtn && !!countNode && countNode.textContent === '重抽机会 2 次' &&
      adBtn.textContent === '看广告 +3 重抽',
      'reroll=' + !!rerollBtn + ' ad=' + !!adBtn + ' count=' + (countNode && countNode.textContent));
    uiSB.game.meta = () => ({ heritageRerolls: 0 });
    uiSB.ui.showHeritageDraft(s3);
    const zeroAll = walk(layer, []);
    const zeroBtn = zeroAll.find(n => n.dataset && n.dataset.heritageReroll === '1');
    check('次数为 0 时重抽按钮禁用（广告按钮仍可点）',
      !!zeroBtn && zeroBtn.disabled === true &&
      !!zeroAll.find(n => n.dataset && n.dataset.heritageAdReroll === '1'),
      'disabled=' + (zeroBtn && zeroBtn.disabled));
    uiSB.ui.closeHeritageDraft();

    /* ⑥ 轮回不清 / 飞升清账 */
    const fresh = SB.state.freshRun(true);
    check('重抽次数不住局内状态（轮回不会清）',
      typeof fresh.heritageRerolls === 'undefined' &&
      typeof SB.state.emptyMeta().heritageRerolls === 'number',
      'freshHasKey=' + Object.prototype.hasOwnProperty.call(fresh, 'heritageRerolls'));
    const prestigeCode = fs.readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)),
      '../../src/prestige.js'), 'utf8');
    const clears = (prestigeCode.match(/meta\.heritageRerolls = 0/g) || []).length;
    check('飞升掀幕与新周期两处都清重抽次数',
      clears >= 2, 'clears=' + clears);
  } finally {
    meta.heritageRerolls = snap.rerolls;
    if (meta.starPerks) meta.starPerks.starHeritageReroll = snap.node;
    meta.stardust = snap.stardust;
    SB.state.saveMeta(meta);   // 逻辑段 pushDraft / reroll 真身会落盘，这里把存档也还原
  }
}
