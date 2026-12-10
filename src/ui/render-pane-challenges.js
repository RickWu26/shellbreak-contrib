/* 天壳 / SHELLBREAK — 轮回挑战页渲染。挑战规则与进度由 SB.challenges 提供。
 * 2026-10-24：成就墙拆到独立页签（paneAchievements = 原 paneAchvWall），
 * 本文件只管挑战（docs/ACHV_DESIGN_v0.3.md §六「单独标签」）。 */
(function (root) {
  'use strict';
  var SB = root.SB || (root.SB = {});
  SB.ui = SB.ui || {};
  var parts = SB.ui.renderParts || (SB.ui.renderParts = {});

  /* 当前挑战的一行进度文案（2026-11-03 抽出）。抽出的原因：
   *   ① 水体污染原先没有专属分支 ⇒ 落进最后的 else，把**寒流禁火**的文案显示给自己
   *      （「非寒流季：保温法可正常使用」），玩家完全看不到污染阶段和戴森进度；
   *   ② 进度要同时出现在卡片与顶部提示条，两处各写一份必然分叉 —— 在这里单一化，
   *      新增挑战只改这一处。
   * 2026-11-04 背景：破壳后 goal 型挑战一度让 active() 返回 null（已修，见 challenges.active），
   *   当时《流浪泰拉》的 50 台发动机整段看不到进度，临时加过一块「壳外推进」只读块。
   *   现在卡片的 if (active) 正常渲染它，那块兜底已无可达路径，随修复一并删除。
   * 兜底不再借用别人的文案：任何未登记分支一律回落到自己的 goalText。 */
  function tr(key, params, fallback) {
    var value = SB.i18n && SB.i18n.t ? SB.i18n.t(key, params || {}) : '';
    return value || fallback || '';
  }
  function englishLocale() {
    return !!(SB.i18n && SB.i18n.getLocale && SB.i18n.getLocale() === 'en-US');
  }
  function tierNumberText(value) {
    var n = Math.max(1, Math.floor(Number(value) || 1));
    if (englishLocale()) return String(n);
    if (n > 9999999999999999) return String(n);
    var digits = '零一二三四五六七八九', units = ['', '十', '百', '千'], bigUnits = ['', '万', '亿', '兆'];
    function section(value) {
      var out = '', zeroPending = false, started = false;
      for (var place = 3; place >= 0; place--) {
        var digit = Math.floor(value / Math.pow(10, place)) % 10;
        if (!digit) { if (started && value % Math.pow(10, place) > 0) zeroPending = true; continue; }
        if (zeroPending) out += digits.charAt(0);
        if (!(place === 1 && digit === 1 && !started)) out += digits.charAt(digit);
        out += units[place];
        started = true;
        zeroPending = false;
      }
      return out;
    }
    var groups = [];
    while (n > 0) { groups.push(n % 10000); n = Math.floor(n / 10000); }
    var out = '', skipped = false;
    for (var i = groups.length - 1; i >= 0; i--) {
      var group = groups[i];
      if (!group) { if (out) skipped = true; continue; }
      if (out && (skipped || group < 1000)) out += digits.charAt(0);
      out += section(group) + (bigUnits[i] || '');
      skipped = false;
    }
    return out;
  }
  function definitionId(id) {
    return id === 'waterpollution' ? 'water_pollution' : id;
  }
  function definitionText(def, field, tierIndex) {
    var id = definitionId(def.id), key = '', fallback = '', params = {};
    if (field === 'kind') {
      var kinds = {
        '单次挑战': 'single_tier',
        '三档挑战': 'three_tier',
        '三档限时挑战': 'three_tier_timed',
        '终局挑战': 'endgame',
        '三档终局挑战': 'three_tier_endgame',
        '无限档挑战': 'unlimited_tier'
      };
      key = 'challenge.definition.kind.' + kinds[def.kind];
      fallback = def.kind;
    } else if (field === 'name') {
      if (def.id === 'land_gold' && Number(tierIndex) > 0) {
        key = 'challenge.definition.land_gold.name_tiered';
        params = { tierNumber: tierNumberText(Number(tierIndex) + 1) };
      } else key = def.id === 'waterpollution' ? 'challenge.water_pollution.name' : 'challenge.definition.' + id + '.name';
      fallback = def.name;
    } else if (field === 'summary' || field === 'rule') {
      key = 'challenge.definition.' + id + '.' + field;
      fallback = def[field] || '';
      if (def.id === 'science' && !englishLocale()) {
        var scribeName = SB.folk.jobName(SB.game.run(), 'scribe');
        key = field === 'summary' ? 'ui.challenge.summary.science' : 'ui.challenge.rule.science';
        return tr(key, { scribeName: scribeName }, fallback);
      }
    } else if (field === 'reward') {
      if (def.id === 'land_gold') {
        key = 'challenge.definition.land_gold.reward';
        params = { storageCapacityPercent: 100 * (Number(def.storageCapacityBonusPerTier) || 0.05) };
        fallback = '';
      } else if (def.tiers.length === 1) {
        key = 'challenge.definition.' + id + '.reward';
        fallback = def.reward || '';
      } else if (def.id === 'veil_temporal_pincer') {
        key = 'challenge.definition.veil_temporal_pincer.reward';
        fallback = def.rewards[tierIndex] || '';
      } else if (def.id === 'speedrun' || def.id === 'dyson_rush') {
        var rewardPercent = [5, 10, 15][tierIndex] || 5;
        key = 'challenge.definition.reward.all_production_' + rewardPercent + '_permanent';
        fallback = def.rewards[tierIndex] || '';
      } else {
        key = 'challenge.definition.' + id + '.reward.tier_' + (tierIndex + 1);
        fallback = def.rewards[tierIndex] || '';
      }
    } else if (field === 'goalText') {
      fallback = def.goalText || tr('ui.challenge.goal.theology_shellbreak', {}, '完成《神学》并凿穿天壳');
      if (!def.goalText) return fallback;
      if (def.id === 'drift_terra') {
        key = 'game.challenge.wandering_terra.tier1.goal';
        return tr(key, { engineCount: 50, energyAmount: '50M' }, fallback);
      }
      if (def.id === 'three_launch_sites') key = 'challenge.definition.three_launch_sites.goal';
      /* 飞升挑战系列（2026-11-20）：终点是研成《掀起帘幕》科技，不是戴森球/虚境飞升。
       * ⚠️ 必须在此拦截，否则会落进最后的 dyson_verge_ascent 分支显示「完成戴森球工程」。 */
      else if (def.id === 'veil_rush' || def.id === 'veil_abyss' || def.id === 'veil_starve'
        || def.id === 'veil_nofaith' || def.id === 'veil_turmoil' || def.id === 'veil_cramped'
        || def.id === 'veil_temporal_pincer' || def.id === 'veil_eternity_moment' || def.id === 'veil_one_way')
        key = 'challenge.definition.goal.veil_tech';
      else if (def.id === 'anarchy' || def.id === 'good_old_days' || def.id === 'eternity_moment')
        key = 'challenge.definition.goal.verge_ascent';
      else key = 'challenge.definition.goal.dyson_verge_ascent';
    } else if (field === 'tierLabel') {
      if (def.infiniteTiers) {
        key = 'challenge.definition.land_gold.tier_label';
        params = { tierNumber: tierNumberText(Number(tierIndex) + 1) };
        fallback = String(Number(tierIndex) + 1);
      } else fallback = def.tiers[tierIndex].label;
      var labels = {
        '完成挑战': 'challenge.definition.tier.complete',
        '第一档': 'challenge.definition.tier.tier_1',
        '第二档': 'challenge.definition.tier.tier_2',
        '第三档': 'challenge.definition.tier.tier_3',
        '32 小时档': 'challenge.definition.tier.32_hours',
        '16 小时档': 'challenge.definition.tier.16_hours',
        '8 小时档': 'challenge.definition.tier.8_hours',
        '4 小时档': 'challenge.definition.tier.4_hours',
        '星际远航': 'game.challenge.wandering_terra.tier1.name',
        '海渊澄明': 'challenge.definition.water_pollution.tier.label',
        '无政府纪元': 'challenge.definition.anarchy.tier.label',
        '旧制永存': 'challenge.definition.good_old_days.tier.label',
        '三地并举': 'challenge.definition.three_launch_sites.tier.label',
        '五倍永恒': 'challenge.definition.eternity_moment.tier_5',
        '十倍永恒': 'challenge.definition.eternity_moment.tier_10',
        '二十倍永恒': 'challenge.definition.eternity_moment.tier_20',
        '五倍档': 'challenge.definition.veil_eternity_moment.tier_5',
        '十倍档': 'challenge.definition.veil_eternity_moment.tier_10',
        '二十倍档': 'challenge.definition.veil_eternity_moment.tier_20',
        '三次轮回档': 'challenge.definition.veil_one_way.tier_3_rebirths',
        '两次轮回档': 'challenge.definition.veil_one_way.tier_2_rebirths',
        '一次轮回档': 'challenge.definition.veil_one_way.tier_1_rebirth'
      };
      if (!def.infiniteTiers) key = labels[fallback] || '';
    }
    return tr(key, params, fallback);
  }
  parts.challengeDefinitionText = definitionText;
  if (SB.challenges) SB.challenges.displayText = definitionText;

  function prerequisiteText(api, id, meta) {
    var state = api.prereqState(id, meta);
    if (!state) return '';
    var params = {
      requiredPrestiges: state.need,
      currentPrestiges: state.now,
      prestigesAfterStart: state.after,
      remainingPrestiges: state.lack
    };
    return tr(state.ok ? 'challenge.prerequisite.met' : 'challenge.prerequisite.unmet',
      params, api.prereqText(id, meta));
  }
  function challengeStatus(key) {
    var labels = {
      timed_out: '已超时',
      goal_met: '已达成',
      replay: '重复挑战',
      replay_in_progress: '重复挑战中',
      challenge_in_progress: '进行中',
      all_tiers_complete: '已完成',
      waiting_for_current: '等待当前挑战结束',
      locked: '轮回不足',
      next_tier_available: '下一档可挑战',
      not_completed: '尚未完成',
      tier_cleared: '已通关',
      next_tier: '下一档'
    };
    return tr('ui.challenge.status.' + key, {}, labels[key] || '');
  }
  var CHALLENGE_TIER_OPEN = {};
  parts.setChallengeTierOpen = function (id, open) {
    CHALLENGE_TIER_OPEN[id] = !!open;
  };

  function progressLine(s, api, def, tier) {
    var completed = tr('ui.challenge.progress.completed', {}, '挑战已达成 · 永久奖励已生效');
    if (s.challengeDone) return completed;
    if (def.id === 'veil_one_way') {
      var rebirthLimit = Number(tier && tier.rebirthLimit) || 0;
      return tr('ui.challenge.progress.veil_one_way', {
        rebirthCount: api.oneWayRebirthCount ? api.oneWayRebirthCount(s) : 0,
        rebirthLimit: rebirthLimit
      }, '');
    }
    var scribeName = SB.folk.jobName(s, 'scribe');
    if (def.id === 'drift_terra') {
      var prereq = api.prereqState ? api.prereqState(def.id) : null;
      return tr('ui.challenge.progress.drift_terra', {
        engineCount: (s.lvl && s.lvl.terra_engine) || 0,
        engineTarget: 50,
        coreCharge: SB.economy.fmtAmt((s.res && s.res.coreCharge) || 0),
        coreChargeTarget: '50M'
      }, '') + (prereq && !prereq.inRunOk ? tr('ui.challenge.prerequisite.progress_warning', {
        currentPrestiges: prereq.now,
        requiredPrestiges: prereq.need
      }, '') : '');
    }
    if (def.id === 'waterpollution') {
      var pst = (SB.economy.pollutionStage && SB.economy.pollutionStage(s)) || {};
      var stageKeys = ['clear_sea', 'turbid_flow', 'red_tide', 'dead_zone', 'blighted_deep'];
      var stageName = tr('challenge.pollution_stage.' + (stageKeys[pst.i] || 'clear_sea'), {}, pst.name || '澄海');
      return tr('ui.challenge.progress.water_pollution', {
        stageName: stageName,
        pollutionValue: SB.economy.fmtAmt(s.pollution || 0),
        dysonProgressPercent: Math.floor((SB.economy.dysonPct ? SB.economy.dysonPct(s) : 0) * 100)
      }, '');
    }
    if (def.id === 'anarchy') {
      var anarchyCards = (s.cards || []).filter(function (id) { return id && id !== 'card_cycle_terminus'; });
      return tr(anarchyCards.length ? 'ui.challenge.progress.anarchy.violations' : 'ui.challenge.progress.anarchy.no_cards', {
        violatingCardCount: anarchyCards.length
      }, '');
    }
    if (def.id === 'good_old_days') {
      return tr('ui.challenge.progress.government', {
        governmentName: SB.civic.govTitleName ? SB.civic.govTitleName(s) : '酋邦制'
      }, '');
    }
    if (def.id === 'three_launch_sites') {
      if (s.dysonDone && !s.dysonLaunchSitesReady)
        return tr('ui.challenge.progress.dyson_missing_launch_sites', {}, '');
      return tr('ui.challenge.progress.three_launch_sites', {
        europaLaunchLevel: (s.lvl && s.lvl.europa_launch) || 0,
        europaLaunchTarget: 11,
        terraLaunchLevel: (s.lvl && s.lvl.terra_launch) || 0,
        terraLaunchTarget: 11,
        enceladusLaunchLevel: (s.lvl && s.lvl.enceladus_launch) || 0,
        enceladusLaunchTarget: 11,
        dysonProgressPercent: Math.floor((SB.economy.dysonPct ? SB.economy.dysonPct(s) : 0) * 100)
      }, '');
    }
    if (def.id === 'eternity_moment') {
      /* ⚠️ 三个分母走 api.*Cap（本局档位快照），不要用 SB.CFG.* 兜底值替代：
       * 达成后限制虽撤，本局仍是该档难度，进度文案与竣工面板必须同口径。
       * 2026-11-09 面板撒谎修复，口径集中定义在 challenges.js 的 recordedMultiplier。 */
      var starCap = api.starCap ? api.starCap(s) : SB.CFG.STAR_CAP;
      var sailCap = api.dysonSailCap ? api.dysonSailCap(s) : SB.CFG.DYSON_SAIL_CAP;
      var nodeCap = api.dysonNodeCap ? api.dysonNodeCap(s) : SB.CFG.DYSON_NODE_CAP;
      return tr('ui.challenge.progress.eternity_moment', {
        tierMultiplier: tier.cap,
        shellProgress: Math.round(Math.max(0, s.shell || 0)).toLocaleString(),
        shellTarget: api.shellTarget(s).toLocaleString(),
        starExploration: Math.round((s.res && s.res.starExplore) || 0).toLocaleString(),
        starExplorationCap: starCap.toLocaleString(),
        solarSailCount: Math.floor(s.sunSails || 0).toLocaleString(),
        solarSailCap: sailCap.toLocaleString(),
        dysonNodeCount: Math.floor(s.dysonNodes || 0).toLocaleString(),
        dysonNodeCap: nodeCap.toLocaleString()
      }, '');
    }
    if (def.id === 'science') return tr('ui.challenge.progress.science', {
      scholarCount: (s.jobs && s.jobs.scholar) || 0,
      tierCap: tier.cap,
      scribeName: scribeName,
      scribeCount: (s.jobs && s.jobs.scribe) || 0
    }, '');
    if (def.id === 'small') return tr('ui.challenge.progress.small_country', {
      population: s.pop,
      tierCap: tier.cap
    }, '');
    if (def.id === 'abyss') return tr('ui.challenge.progress.abyssal_pressure', {
      productionPenaltyPercent: Math.round(tier.cap * 100)
    }, '');
    if (def.timed) {
      if (api.timedOut(s)) return tr('ui.challenge.progress.speedrun_timed_out', {}, '已超时 · 本档不能领取奖励');
      var remainingTime = api.formatClock(api.remainingSeconds(s));
      if (def.id === 'dyson_rush') return tr('ui.challenge.progress.dyson_rush', {
        remainingTime: remainingTime,
        dysonProgressPercent: Math.floor((SB.economy.dysonPct ? SB.economy.dysonPct(s) : 0) * 100)
      }, '');
      return tr('ui.challenge.progress.speedrun_remaining', { remainingTime: remainingTime }, '');
    }
    if (def.id === 'cold') return api.warmHeatingBlocked(s)
      ? tr('ui.challenge.rule.cold_season_active', {}, '寒流季：保温法禁用，产业仍可消耗暖石')
      : tr('ui.challenge.rule.cold_season_inactive', {}, '非寒流季：保温法可正常使用');
    return definitionText(def, 'goalText');
  }
  parts.challengeProgressLine = progressLine;

  /* ── 二级分区：轮回挑战 / 飞升挑战（2026-11-22 用户拍板 1A·2A·3A）──────────
   * 轮回挑战 = 不带 ascension 的 17 项 / 29 档；飞升挑战 = ascension:true 的 6 项 / 14 档。
   * 痛点来源：页面 kicker 一直印着「轮回挑战」，网格里却混着 6 项终点为终局科技
   * 《掀起帘幕》的飞升挑战 —— 玩家会误开「飞升苦旅」白打一整局（论坛 2026-11-21）。
   * ⚠️ 视图状态必须存模块变量：面板每 2 秒被 PANE_REFRESH 整块重写 innerHTML，
   *   存 DOM 上会被冲掉（与 civicView / workshopView 同一手法）。
   * ⚠️ 默认停在「轮回挑战」（1A）：飞升挑战是进阶内容，不该抢首屏。 */
  var challengeView = 'prestige';
  function ascensionViewUnlocked(meta, s, active) {
    var veilCount = Number(meta && meta.veil && meta.veil.count);
    if (isFinite(veilCount) && veilCount > 0) return true;

    /* 旧版把飞升挑战进度只存本局，后来才迁到 meta.activeAscensionChallenge。
     * 两个来源都检查，确保正在进行旧版挑战的存档不会被新门槛拦住。 */
    var challenges = SB.challenges;
    var current = active || (s && !s.challengeDone ? s.challenge : null);
    var currentDef = current && challenges && challenges.byId ? challenges.byId(current.id) : null;
    if (currentDef && currentDef.ascension) return true;
    var stored = meta && meta.activeAscensionChallenge;
    var storedDef = stored && challenges && challenges.byId ? challenges.byId(stored.id) : null;
    return !!(storedDef && storedDef.ascension);
  }
  function setChallengeView(view) {
    if (view !== 'prestige' && view !== 'ascension') return false;
    if (view === 'ascension' && SB.game
        && !ascensionViewUnlocked(SB.game.meta(), SB.game.run(), null)) return false;
    if (challengeView === view) return false;
    challengeView = view;
    return true;
  }
  function challengeGroupOf(def) { return def && def.ascension ? 'ascension' : 'prestige'; }
  parts.setChallengeView = setChallengeView;

  function paneChallenges() {
    var s = SB.game.run(), m = SB.game.meta(), api = SB.challenges;
    var list = api.list(), active = api.active(s);
    var activeGroup = active ? challengeGroupOf(api.byId(active.id)) : null;
    var ascensionUnlocked = ascensionViewUnlocked(m, s, active);
    /* 两组各算一份：已通关档数 / 总档数。徽标与概览统计都吃这一份，避免两套口径。
     * ⚠️ 无限档挑战（land_gold「寸土寸金」）按**二值**计价（2026-11-28 用户拍板）：
     *   分母记 1、分子记 min(已通关,1)。旧写法把 tierLimit 的 Infinity 直接当分母，
     *   页面上出现「0 / ∞」，玩家读不出还剩多少、也不知道通关过没有。
     *   `raw` 保留**真实**累加档数：它等于 challenges.prestigeTierCount / ascensionTierCount，
     *   而「每档 +10% 轮回点」的实际奖励正是按真实档数算的（prestige.js:198）。
     *   两者不能合并 —— 把 raw 也压成 1 会让面板上的 +N% 与真实到手收益对不上。 */
    var groups = {
      prestige: { done: 0, total: 0, raw: 0 },
      ascension: { done: 0, total: 0, raw: 0 }
    };
    var gi;
    for (gi = 0; gi < list.length; gi++) {
      var gdef = list[gi], gk = challengeGroupOf(gdef);
      var limit = api.tierLimit(gdef.id), cleared = api.tierDone(gdef.id, m);
      var binary = limit === Infinity;
      groups[gk].total += binary ? 1 : limit;
      groups[gk].done += binary ? (cleared > 0 ? 1 : 0) : cleared;
      groups[gk].raw += cleared;
    }
    if (challengeView === 'ascension' && !ascensionUnlocked) challengeView = 'prestige';
    var view = challengeView === 'ascension' ? 'ascension' : 'prestige';
    var cur = groups[view], isAsc = view === 'ascension';

    /* 排序列：进行中 → 可开 → 已完成（组内同序，不跨组比较）。 */
    var orderedList = [];
    for (gi = 0; gi < list.length; gi++)
      if (challengeGroupOf(list[gi]) === view) orderedList.push(list[gi]);
    orderedList.sort(function (a, b) {
      function phase(def) {
        if (active && active.id === def.id) return 0;
        var done = api.tierDone(def.id, m);
        if (done >= api.tierLimit(def.id)) return 3;
        if (active) return 2;
        var prereq = api.prereqState(def.id, m);
        return prereq && !prereq.ok ? 2 : 1;
      }
      return phase(a) - phase(b);
    });

    /* 奖励百分比走 raw（真实档数），不走展示用的 done：无限档每多通一档仍然 +10%。 */
    var bonusPercent = cur.raw * 10;
    var ratioText = tr('ui.challenge.overview.tier_ratio', { done: cur.done, total: cur.total },
      cur.done + ' / ' + cur.total + ' 档');
    var rateLabel = isAsc ? tr('ui.challenge.overview.ascension_points', {}, '飞升点获取')
      : tr('ui.challenge.overview.prestige_points', {}, '轮回点获取');
    var h = '<section class="challenge-overview"><div class="challenge-overview-title">' +
      '<span class="challenge-kicker">' + tr('ui.challenge.panel.kicker', {}, '挑战总览') + '</span><h2>' +
      tr('ui.challenge.panel.title', {}, '挑战') + '</h2><p>' +
      tr('ui.challenge.panel.intro', {}, '开启挑战会结算当前周目并立即开始新周目。各项挑战有各自的目标，达成后会立即结算永久奖励。') +
      '</p></div><div class="challenge-overview-stats"><div><small>' +
      tr('ui.challenge.overview.challenges_cleared', {}, '挑战通关') + '</small><b>' + ratioText +
      '</b></div><div><small>' + rateLabel +
      '</small><b>' + tr('ui.challenge.overview.prestige_bonus', { bonusPercent: bonusPercent }, '+' + bonusPercent + '%') +
      '</b></div></div></section>';

    /* 子标签：标签上带「已通关档数 / 总档数」（2A）。**另一个**标签里若有进行中的挑战
     * 就亮红点（3A，沿用工坊页 .subtab.avail 的现成样式）——否则玩家切过去就找不到自己的局。
     * ⚠️ 红点条件是 `activeGroup === v && !on`：只点「不住当前视图、但装着那局」的标签。
     *   写成 `activeGroup !== v` 会把红点点在当前标签上，正是要避免的反向错误。 */
    h += '<div class="panel-subtabs challenge-subtabs" role="group" aria-label="' +
      tr('ui.challenge.subtabs.aria_label', {}, '挑战分区') + '">';
    var views = ['prestige', 'ascension'];
    for (gi = 0; gi < views.length; gi++) {
      var v = views[gi], vc = groups[v], on = view === v;
      var locked = v === 'ascension' && !ascensionUnlocked;
      h += '<button type="button" class="subtab' + (on ? ' on' : '') +
        (locked ? ' locked' : '') +
        (activeGroup === v && !on ? ' avail' : '') +
        '" data-challenge-view="' + v + '" aria-pressed="' + on + '"' +
        (locked ? ' disabled aria-disabled="true"' : '') + '>' +
        (v === 'ascension' ? tr('ui.challenge.subtab.ascension', {}, '飞升挑战')
          : tr('ui.challenge.subtab.prestige', {}, '轮回挑战')) +
        '<span class="subcnt">' + vc.done + ' / ' + vc.total + '</span></button>';
    }
    h += '</div>';

    /* 锁定原因（2026-11-28）：只把按钮置灰不写理由 = 玩家点不动也不知道差什么。
     * 判据来自 docs/JUDGMENTS.md「按钮灰且不写原因」那一类，锁必须有可见的解释。 */
    if (!ascensionUnlocked) {
      h += '<div class="note challenge-locked-note">' +
        tr('ui.challenge.ascension_locked_hint', {},
          '飞升挑战需要先完成一次「掀起帘幕」（大轮回）后才会解锁。') + '</div>';
    }

    /* 跨分区提示（3A）：进行中的挑战在另一组时，本组顶部给一条窄条 + 「查看」直达，
     * 解决「切过去看不到自己那局」的困惑。 */
    if (active && activeGroup && activeGroup !== view) {
      var ad = api.byId(active.id);
      var adTier = api.normalizeTierIndex(active.id, active.tier);
      var adName = definitionText(ad, 'name', adTier), adTierName = definitionText(ad, 'tierLabel', adTier);
      h += '<div class="challenge-cross"><span>' +
        tr('ui.challenge.cross.active_notice', { challengeName: adName, tierName: adTierName },
          '进行中：' + adName + ' · ' + adTierName) + '</span>' +
        '<button type="button" class="btn challenge-cross-view" data-challenge-view="' + activeGroup + '">' +
        tr('ui.challenge.cross.view', {}, '查看') + '</button></div>';
    }

    if (!active) {
      /* 当前进度只显示在对应挑战卡中；没有进行中的挑战时，保留一次性规则说明。
       * 两个分区的通用奖励口径不同（轮回点 vs 飞升点），文案必须跟着切。 */
      h += '<div class="challenge-howto">' + (isAsc
        ? tr('ui.challenge.overview.bonus_info_ascension', { bonusPercent: 10 },
          '每档飞升挑战首次通关都会让之后的飞升点获取永久提高 10%。分档挑战必须逐档完成。')
        : tr('ui.challenge.overview.bonus_info', { bonusPercent: 10 },
          '每档挑战首次通关都会让之后的轮回点获取永久提高 10%。分档挑战必须逐档完成。')) +
        '</div>';
    }

    h += '<section class="challenge-grid">';
    for (var i = 0; i < orderedList.length; i++) {
      var d = orderedList[i], done = api.tierDone(d.id, m), isActive = active && active.id === d.id;
      var scribeName = SB.folk.jobName(s, 'scribe');
      var summary = definitionText(d, 'summary');
      var rule = definitionText(d, 'rule');
      var tierCount = api.tierLimit(d.id);
      var exhausted = done >= tierCount, next = d.infiniteTiers ? done : Math.min(done, tierCount - 1);
      var selectedTierIndex = isActive ? api.normalizeTierIndex(d.id, active.tier) : next;
      var challengeName = definitionText(d, 'name', selectedTierIndex);
      var blocked = !!active && !isActive;
      /* 开启前置（2026-11-05）：只挡「还没开始」的入口；已在进行中的档不受影响，
       * 老档 / 改档也要能继续看到自己的进度，而不是被门禁静默抹掉。 */
      var prereq = api.prereqState(d.id, m), gateBlocked = !!prereq && !prereq.ok;
      var activeTimedOut = isActive && api.timedOut(s);
      var statusKey = isActive ? (activeTimedOut ? 'tier_timed_out' : s.challengeDone ? 'goal_met' :
        active.replay === true ? 'replay_in_progress' : 'challenge_in_progress') :
        exhausted ? 'all_tiers_complete' : blocked ? 'waiting_for_current' : gateBlocked ? 'locked' :
          (tierCount > 1 ? 'next_tier_available' : 'not_completed');
      var status = challengeStatus(statusKey);
      var goalText = definitionText(d, 'goalText');
      h += '<article class="challenge-card' + (isActive ? ' is-active' : '') + (exhausted ? ' is-complete' : '') + '">';
      h += '<header class="challenge-card-head"><span class="challenge-icon" aria-hidden="true"><img src="' + d.badge + '" alt="">' +
        (exhausted ? '<img class="challenge-completion-medal" src="assets/challenges/challenge-completion-medal-v1-badge.webp" alt="">' : '') + '</span>' +
        '<div class="challenge-card-name"><h3>' + challengeName + '</h3><small>' + definitionText(d, 'kind') + ' · ' + summary + '</small></div>' +
        '<span class="challenge-status' + (exhausted ? ' done' : activeTimedOut ? ' failed' : isActive ? ' active' : gateBlocked ? ' locked' : '') + '">' + status + '</span></header>';
      h += '<div class="challenge-card-rule"><div class="challenge-rule-item"><small>' + tr('ui.challenge.run.restrictions', {}, '本轮限制') +
        (s.challengeReleased && !d.goal ? ' <em class="challenge-released">' + tr('ui.challenge.run.released', {}, '已解除') + '</em>' : '') +
        '</small><p>' + rule + '</p></div>' +
        (prereq ? '<p class="challenge-prereq' + (gateBlocked ? ' is-lack' : '') + '">' +
          prerequisiteText(api, d.id, m) + '</p>' : '') +
        '<div class="challenge-rule-item"><small>' + tr('ui.challenge.goal.label', {}, '通关目标') + '</small><p>' + goalText + '</p></div></div>';
      if (isActive) {
        var progressTier = api.tierAt(d.id, active.tier);
        var liveProgress = progressLine(s, api, d, progressTier);
        if (liveProgress && liveProgress !== goalText)
          h += '<div class="challenge-progress' + (activeTimedOut ? ' is-failed' : '') + '">' + liveProgress + '</div>';
      }

      if (tierCount > 1) {
        var focusTierIndex = selectedTierIndex;
        var focusTierHTML = '', otherTierHTML = '';
        var tierIndexes = [];
        if (d.infiniteTiers) tierIndexes.push(focusTierIndex);
        else for (var tix = 0; tix < d.tiers.length; tix++) tierIndexes.push(tix);
        for (var tix = 0; tix < tierIndexes.length; tix++) {
          var ti = tierIndexes[tix], td = api.tierAt(d.id, ti), tierActive = isActive && Number(active.tier) === ti;
          var tierState = tierActive ? challengeStatus(activeTimedOut ? 'tier_timed_out' : 'challenge_in_progress') :
            ti < done ? challengeStatus('tier_cleared') :
              ti === done && !blocked && !exhausted ? challengeStatus('next_tier') : challengeStatus('locked');
          /* ⚠️ 2026-11-15 玩家报「征服者人口上限没生效」顺带查出的第二处文案错：
           *    conqueror 的 tiers[].cap 是「敌方规模恢复倍率」(1.5 / 2 / 3)，**不是产出惩罚**。
           *    改前没有专属分支，落到 production_penalty 模板 ⇒ 面板印
           *    「本轮全产出 −150% / −200% / −300%」，数学上不可能，也与卡头
           *    「本轮限制：敌方规模恢复速度按档位 ×1.5 / ×2 / ×3」自相矛盾。
           *    奖励文案同源问题在三语词库的 conqueror.reward.tier_*（改后对齐 def.rewards）。 */
          var tierRule = d.id === 'veil_one_way' ? '' : d.id === 'land_gold' ? tr('ui.challenge.tier_rule.land_gold', {
            buildingCostIncreasePercent: Math.round(td.buildingCostSurcharge * 100)
          }, '') : d.id === 'science' ? tr('ui.challenge.tier_rule.science', {
            scribeName: scribeName,
            staffCap: td.cap
          }, '') : d.timed ? tr('ui.challenge.tier_rule.speedrun', {
            timeLimit: api.formatClock(td.cap)
          }, '') : d.id === 'eternity_moment' ? tr('ui.challenge.tier_rule.eternity_moment', {
            researchCostMultiplier: td.cap,
            endgameGoalMultiplier: td.cap
          }, '') : d.id === 'veil_eternity_moment' ? tr('ui.challenge.tier_rule.veil_eternity_moment', {
            challengeMultiplier: td.cap
          }, '研究成本 ×' + td.cap + ' · 天壳与掀幕星屑门槛 ×' + td.cap) : d.id === 'conqueror' ? tr('ui.challenge.tier_rule.conqueror', {
            recoveryMultiplier: td.cap
          }, '敌方规模恢复 ×' + td.cap) :
          /* ⚠️ 2026-11-21 档位惩罚文案同源：这两条 cap 都不是「全产出惩罚」。
           *    veil_starve cap = 破壳星屑结算收益压低比例；veil_cramped cap = 仓储上限压低比例。
           *    缺专属分支时会落到 production_penalty 模板，面板印「本轮全产出 −30%」这类
           *    与卡头规则自相矛盾的假文案（同 conqueror 2026-11-15 那次）。 */
          d.id === 'veil_starve' ? tr('ui.challenge.tier_rule.veil_starve', {
            stardustPenaltyPercent: Math.round(td.cap * 100)
          }, '破壳星屑结算收益 −' + Math.round(td.cap * 100) + '%') :
          d.id === 'veil_cramped' ? tr('ui.challenge.tier_rule.veil_cramped', {
            storagePenaltyPercent: Math.round(td.cap * 100)
          }, '仓储上限 −' + Math.round(td.cap * 100) + '%') :
          /* ⚠️ 2026-11-30 同源第三例（玩家截图「本轮全产出 -NaN%」）：
           *    veil_temporal_pincer 的档位字段是 disabledChronoHouses / populationBuildingSurcharge，
           *    **没有 cap**。缺分支时落到 production_penalty 模板，td.cap === undefined ⇒
           *    Math.round(undefined * 100) = NaN ⇒ 面板印「本轮全产出 −NaN%」。
           *    同时把兜底改成「cap 非有限数值就不输出」，避免第四个新挑战再犯同样的错。 */
          d.id === 'veil_temporal_pincer' ? tr('ui.challenge.tier_rule.veil_temporal_pincer', {
            disabledChronoHouses: td.disabledChronoHouses,
            populationSurchargePercent: Math.round(td.populationBuildingSurcharge * 100)
          }, '开局 ' + td.disabledChronoHouses + ' 座失能逆时屋 · 人口上限建筑消耗 +' +
            Math.round(td.populationBuildingSurcharge * 100) + '%') :
          (typeof td.cap === 'number' && isFinite(td.cap)) ? tr('ui.challenge.tier_rule.production_penalty', {
            productionPenaltyPercent: Math.round(td.cap * 100)
          }, '') : '';
          var tierLabel = definitionText(d, 'tierLabel', ti);
          var medalNumber = d.infiniteTiers ? tierNumberText(ti + 1) : ['Ⅰ', 'Ⅱ', 'Ⅲ'][ti];
          var tierHTML = '<div class="challenge-tier' + (ti < done ? ' done' : tierActive ? (activeTimedOut ? ' active failed' : ' active') : ti === done && !blocked && !exhausted ? ' next' : '') + '">' +
            '<span class="challenge-tier-medal" aria-hidden="true"><img src="' + d.badge + '" alt=""><i>' + medalNumber + '</i></span>' +
            '<div><b>' + tierLabel + '</b><span>' + tierState + '</span></div><small>' + tierRule + '</small>' +
            '<em>' + tr('ui.challenge.reward.tier', {
              rewardDescription: definitionText(d, 'reward', ti)
            }, '本档奖励：' + definitionText(d, 'reward', ti)) + '</em></div>';
          if (ti === focusTierIndex) focusTierHTML = tierHTML;
          else otherTierHTML += tierHTML;
        }
      if (d.infiniteTiers) h += '<div class="challenge-tiers challenge-tiers-infinite">' + focusTierHTML + '</div>';
      else h += '<details class="challenge-tier-details"' + (CHALLENGE_TIER_OPEN[d.id] ? ' open' : '') +
        ' ontoggle="SB.ui.renderParts.setChallengeTierOpen(\'' + d.id + '\',this.open)"><summary>' + focusTierHTML +
          '<span class="challenge-tier-expand">' + tr('ui.challenge.tiers.expand', {}, '') + '</span></summary>' +
          '<div class="challenge-tiers">' + otherTierHTML + '</div></details>';
      } else {
        h += '<div class="challenge-reward"><small>' + tr('ui.challenge.reward.permanent', {}, '永久奖励') +
          '</small><b>' + definitionText(d, 'reward', 0) + '</b></div>';
      }

      /* ⚠️ isActive 必须排在 exhausted 之前：重打已通关的挑战时两个条件同时为真，
       * 反过来的话「进行中」的卡会显示成「已完成」并再给一个开始按钮。 */
      if (isActive) {
        /* 破壳型挑战已判定（2026-11-03）：成绩定格，但门禁还挂着 —— 解除入口放在这张卡上，
         * 因为破壳结果面板是主路径，玩家关掉面板之后只有这里还找得到。一次性、不可逆。 */
        if (s.challengeDone && !d.goal && !activeTimedOut) {
          h += '<footer class="challenge-card-foot"><span>' + tr('ui.challenge.result.final_restriction', {}, '成绩已定格；限制生效中，解除后不可再打开。') + '</span>' +
            '<button class="btn challenge-release" type="button" data-challenge-release="' + d.id + '">' +
            tr('ui.challenge.action.release_restriction', {}, '解除限制') + '</button></footer>';
        } else {
          var activeFoot = activeTimedOut ? tr('ui.challenge.timeout.retry_hint', {}, '已超时；重开本周目后可重试，档位不会消耗。') :
            active.replay === true ? tr('ui.challenge.replay.no_repeat_reward', {}, '重复挑战：通关不重复发奖，只会把成绩刷进排行榜。') :
            s.challengeDone && d.goal ? tr('ui.challenge.goal.reward_claimed', {}, '目标已完成，永久奖励已入账；可以继续发展或开始新周目。') :
              d.goal ? tr('ui.challenge.goal.reward_on_completion', {}, '达成目标时永久奖励会立即生效；你可以继续发展或开始新周目。') :
                tr('ui.challenge.run.reward_on_completion', {}, '本轮限制生效中。通关后领取当前档奖励。');
          var activeButton = activeTimedOut ? challengeStatus('tier_timed_out') :
            active.replay === true ? challengeStatus('replay_in_progress') : challengeStatus('challenge_in_progress');
          /* 飞升挑战的账本跨周目续接，重开本周目也甩不掉（game.js startRun 自动装回），
           * 所以进行中的飞升挑战卡额外给一颗「结束本次挑战」。轮回挑战的账本只在本局，
           * 重开即可脱身，不开这颗按钮 —— 见页脚的既有说明。 */
          var abandonButton = d.ascension
            ? '<button class="btn challenge-abandon" type="button" data-challenge-abandon="' + d.id + '">' +
              tr('ui.challenge.action.abandon', {}, '结束本次挑战') + '</button>' : '';
          h += '<footer class="challenge-card-foot"><span>' + activeFoot +
            '</span><button class="btn" disabled>' + activeButton + '</button>' + abandonButton + '</footer>';
        }
      } else if (gateBlocked) {
        /* 门禁与 canStart 同源：按钮不给 data-challenge-start，委托永远不会触发 begin()。
         * 仍留一颗灰按钮（而不是整行消失），玩家能看见「为什么点不了」和差几次轮回。
         * ⚠️ 2026-11-06：口径从「第 N 周目」改为「N 次轮回」——cycle 现在只数合格轮回，
         *    「开始后 N 次」也不再一定是 now+1（本局不结算时原地不动）。 */
        h += '<footer class="challenge-card-foot"><span>' +
          (blocked ? tr('ui.challenge.run.must_finish', {}, '先结束当前挑战周目；') + ' ' : '') +
          tr('ui.challenge.prerequisite.card', {
            currentPrestiges: prereq.now,
            prestigesAfterStart: prereq.after,
            remainingPrestiges: prereq.lack
          }, '开启前置未满足：当前 ' + prereq.now + ' 次轮回，开始后 ' + prereq.after + ' 次，还差 ' + prereq.lack + ' 次。') +
          '</span><button class="btn" disabled>' + tr('ui.challenge.prerequisite.required', {
            requiredPrestiges: prereq.need
          }, '需 ' + prereq.need + ' 次轮回') + '</button></footer>';
      } else if (exhausted) {
        /* 2026-11-02 玩家反馈「挑战不能反复打」：全部通关后仍留入口，重打最高档。
         * 只刷榜、不再发奖（规则见 SB.challenges 的 startTier / isReplay 注释）。 */
        h += blocked
          ? '<footer class="challenge-card-foot"><span>' + tr('ui.challenge.replay.must_finish_run', {}, '永久奖励已生效。先结束当前挑战周目再重打。') +
            '</span><button class="btn" disabled>' + tr('ui.challenge.button.unavailable', {}, '暂不可开始') + '</button></footer>'
          : '<footer class="challenge-card-foot"><span></span><button class="btn challenge-start" type="button" data-challenge-start="' + d.id + '">' +
            tr('ui.challenge.button.replay_tier', {
              tierLabel: definitionText(d, 'tierLabel', d.tiers.length - 1)
            }, '再次挑战 · ' + definitionText(d, 'tierLabel', d.tiers.length - 1)) + '</button></footer>';
      } else if (blocked) {
        h += '<footer class="challenge-card-foot"><span>' + tr('ui.challenge.run.must_finish', {}, '先完成或重开当前挑战周目。') +
          '</span><button class="btn" disabled>' + tr('ui.challenge.button.unavailable', {}, '暂不可开始') + '</button></footer>';
      } else {
        h += '<footer class="challenge-card-foot"><span></span>' +
          '<button class="btn challenge-start" type="button" data-challenge-start="' + d.id + '">' +
          tr('ui.challenge.button.settle_and_start', {
            tierLabel: definitionText(d, 'tierLabel', next)
          }, '结算并挑战 · ' + definitionText(d, 'tierLabel', next)) + '</button></footer>';
      }
      h += '</article>';
    }
    h += '</section><div class="challenge-footnote">' +
      tr('ui.challenge.footer', {}, '挑战奖励跨周目保留。挑战失败或主动重开不会消耗档位，也不会领取奖励。已通关的挑战可再次挑战，只刷新排行榜成绩、不重复发奖。') +
      '</div>';
    return h;
  }

  /* ── 成就墙（2026-10-24 · docs/ACHV_DESIGN_v0.3.md）────────────────────────
   * 数据层全在 SB.achv：DEFS（allDefs）/ 本地账本 meta.achv（成就墙真源）/
   * 平台账本 meta.achievements 或 meta.achievementsSteam / 进度 progressOf。本文件只做呈现。
   * 折叠态是纯视图状态：模块级 ACHV_FOLD + localStorage 持久化，每次重画从状态
   * **重拼进 HTML**——本 pane 每 2 秒被 PANE_REFRESH 整块重画，落 DOM 类会被冲掉
   * （与 render.js 的 ZONE_FOLDED 同款判据，见那里 110-116 行的注）。
   * 默认策略：有进度的区展开、零进度的区折叠——53 条轻车熟路全铺开会把页面撑爆。
   * 「待同步」chip = 本地已挣、平台 ID 已回填但尚未发过（下次 boot 的 syncMeta 补发）；
   *   ID 全未回填时不显示（否则每条都挂 chip，只是噪音）。 */
  var ACHV_FOLD = {};
  var ACHV_FOLD_SAVE = 'sb.achvfold.v1';
  function loadAchvFold() {
    try {
      var raw = root.localStorage && root.localStorage.getItem(ACHV_FOLD_SAVE);
      if (raw) { var o = JSON.parse(raw); if (o && typeof o === 'object') ACHV_FOLD = o; }
    } catch (e) { ACHV_FOLD = {}; }
  }
  function saveAchvFold() {
    try { if (root.localStorage) root.localStorage.setItem(ACHV_FOLD_SAVE, JSON.stringify(ACHV_FOLD)); } catch (e) {}
  }
  function toggleAchvFold(id) {
    ACHV_FOLD[id] = !ACHV_FOLD[id];
    saveAchvFold();
    return ACHV_FOLD[id];
  }
  loadAchvFold();

  function achievementText(def, field) {
    if (!def) return '';
    var property = field === 'title' ? 'name' : 'desc';
    var fallback = def[property] || '';
    if (def.bld) {
      var buildingName = SB.i18n && SB.i18n.buildingName
        ? SB.i18n.buildingName(def.bld, def.bldName) : def.bldName;
      return tr('achievement.building.' + field, { buildingName: buildingName }, fallback);
    }
    if (def.key === 'driftTerra' && field === 'title')
      return tr('challenge.definition.drift_terra.name', {}, fallback);
    var slug = String(def.key || '').replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase();
    return tr('achievement.' + slug + '.' + field, {}, fallback);
  }

  function achvItemHTML(def, m, s, ready, progress) {
    var earned = !!(m.achv && m.achv[def.key]);
    var fired = SB.achv.platformSynced
      ? SB.achv.platformSynced(def.key, m)
      : !!(m.achievements && m.achievements[def.key]);
    var hasId = ready.indexOf(def.key) >= 0;
    var prog = earned ? null : progress;
    var title = achievementText(def, 'title'), description = achievementText(def, 'description');
    var icon = def.icon
      ? '<img src="' + def.icon + '" alt="">'
      : '<i class="achv-item-badge" aria-hidden="true">' + (def.bld ? '◈' : '★') + '</i>';
    var h = '<div class="achv-item' + (earned ? ' is-earned' : '') + (def.key === 'voidEnd' ? ' is-void-ending' : '') + '">';
    h += '<span class="achv-item-icon">' + icon + (earned
      ? '<img class="achv-earned-medal" src="assets/achievements/achievement-earned-medal-v1-badge.webp" alt="" aria-hidden="true">'
      : '') + '</span>';
    h += '<div class="achv-item-body"><b>' + title + '</b><small>' + description + '</small>';
    if (prog) {
      var pct = prog.max > 0 ? Math.max(2, Math.min(100, Math.round(prog.cur / prog.max * 100))) : 0;
      h += '<div class="achv-item-prog"><span style="width:' + pct + '%"></span></div><em>' + prog.label + '</em>';
    }
    h += '</div>';
    if (earned) {
      h += (hasId && !fired)
        ? '<span class="achv-item-chip" title="' + tr('ui.achievement.tooltip.pending_sync', {}, '已在本机账本登记，平台成就尚未发送；重进游戏或下次破壳会自动补发') + '">' + tr('ui.achievement.status.pending_sync', {}, '待同步') + '</span>'
        : '<span class="achv-item-state is-done">' + tr('ui.achievement.status.earned', {}, '已获得') + '</span>';
    } else {
      h += '<span class="achv-item-state">' + tr('ui.achievement.status.not_earned', {}, '未获得') + '</span>';
    }
    return h + '</div>';
  }

  /* 成就墙（2026-10-24 · docs/ACHV_DESIGN_v0.3.md）：**独立页签**的渲染入口。
   * 原先是拼在挑战页尾部的（paneChallenges 里调 paneAchvWall），用户要求
   * 「成就在挑战与成就里单独做一个标签」后拆出：render.js 的 PANES.achievements
   * 直接指向 paneAchvWall 本体（单一实现，不写第二份逻辑，与 paneWonder 同手法）。
   * 门与挑战页一致（meta.shopUnlocked = 首次轮回），见 game.setTab 与 initTabs。 */
  function achievementItemsByProgress(defs, m, s) {
    var items = [];
    for (var i = 0; i < defs.length; i++) {
      var def = defs[i], earned = !!(m.achv && m.achv[def.key]);
      var progress = earned ? null : SB.achv.progressOf(def.key, m, s);
      var max = progress && Number(progress.max), cur = progress && Number(progress.cur);
      var ratio = max > 0 ? Math.max(0, Math.min(1, cur / max)) : 0;
      items.push({ def: def, progress: progress, earned: earned, ratio: ratio, order: i });
    }
    items.sort(function (a, b) {
      var aGroup = a.ratio > 0 ? 0 : a.earned ? 1 : 2;
      var bGroup = b.ratio > 0 ? 0 : b.earned ? 1 : 2;
      if (aGroup !== bGroup) return aGroup - bGroup;
      if (aGroup === 0 && a.ratio !== b.ratio) return b.ratio - a.ratio;
      return a.order - b.order;
    });
    return items;
  }

  function paneAchievements() {
    return paneAchvWall();
  }

  function paneAchvWall() {
    var s = SB.game.run(), m = SB.game.meta();
    if (!SB.achv || !SB.achv.allDefs) return '';
    var defs = SB.achv.allDefs(), ready = SB.achv.readyKeys() || [];
    var earned = 0, i;
    for (i = 0; i < defs.length; i++) if (m.achv && m.achv[defs[i].key]) earned++;
    var earnedPercent = defs.length ? Math.round(earned / defs.length * 100) : 0;
    var h = '<section class="achv-wall"><header class="achv-wall-head">' +
      '<div><span class="achv-kicker">' + tr('ui.achievement.wall.kicker', {}, '成就') + '</span><h2>' + tr('ui.achievement.wall.title', {}, '成就墙') + '</h2>' +
      '<p>' + tr('ui.achievement.wall.summary', { achievementCount: defs.length }, '共 ' + defs.length + ' 项，跨周目保留。“轻车熟路”按建筑分区折叠，进度为跨周目累计等级。') + '</p>' +
      /* 2026-10-28（用户要求）：把「首建免费」这条福利明写在页面上。
       * ⚠️ 游戏里它只表现为建造按钮变成「免费」，不解释成因 ⇒ 玩家会当成显示 bug；
       *    这里是**唯一讲清因果的地方**，改福利口径（SB.habitat.freeFirstBuild）时同步改这句。 */
      '<p class="achv-rule">' + tr('ui.achievement.wall.first_build_rule', {}, '获得建筑“轻车熟路”成就后，该建筑在每个轮回首次建造时不消耗材料。') + '</p></div>' +
      '<div class="achv-wall-count"><small>' + tr('ui.achievement.status.earned', {}, '已获得') + '</small><b>' +
      tr('ui.achievement.wall.earned_count', { earnedCount: earned, totalCount: defs.length }, earned + ' / ' + defs.length) + '</b>' +
      '<div class="achv-wall-meter" aria-hidden="true"><span style="width:' + earnedPercent + '%"></span></div></div></header>';

    /* 将全部挑战专属成就放入挑战组，首次轮回仍与它们并列；其他静态成就归入里程碑。 */
    var baseEnd = 0;
    while (baseEnd < defs.length && !defs[baseEnd].bld) baseEnd++;
    var challengeDefs = [], milestoneDefs = [];
    for (i = 0; i < baseEnd; i++) {
      if (defs[i].challengeAchievement || defs[i].key === 'firstRebirth') challengeDefs.push(defs[i]);
      else milestoneDefs.push(defs[i]);
    }
    h += achvGroupHTML(tr('ui.achievement.group.challenge_prestige', {}, '挑战与轮回'), challengeDefs, 0, challengeDefs.length, m, s, ready);
    h += achvGroupHTML(tr('ui.achievement.group.civilization_milestones', {}, '文明里程碑'), milestoneDefs, 0, milestoneDefs.length, m, s, ready);

    /* 轻车熟路 53 条：按 BUILD_ZONES 分区（顺序即 UI 顺序），空区自动隐藏。
     * 折叠默认策略（设计稿 §六）：**有进度就展开**——该区有任一成就已获得，
     * 或任一建筑累计等级 > 0（玩家正在养成），都默认铺开；全白区才折叠。 */
    var zones = SB.BUILD_ZONES || [];
    for (var zi = 0; zi < zones.length; zi++) {
      var zid = zones[zi].id;
      var zdefs = [];
      for (i = 0; i < defs.length; i++) if (defs[i].bld && defs[i].zone === zid) zdefs.push(defs[i]);
      if (!zdefs.length) continue;
      var zEarned = 0, zProgress = false;
      for (i = 0; i < zdefs.length; i++) {
        if (m.achv && m.achv[zdefs[i].key]) zEarned++;
        else {
          var zp = SB.achv.progressOf(zdefs[i].key, m, s);
          if (zp && zp.cur > 0) zProgress = true;
        }
      }
      var folded = (zid in ACHV_FOLD) ? !!ACHV_FOLD[zid] : (zEarned === 0 && !zProgress);
      var zoneTitle = SB.i18n && SB.i18n.zoneName ? SB.i18n.zoneName(zid, zones[zi].name) : zones[zi].name;
      h += '<section class="achv-zone' + (folded ? ' is-folded' : '') + '" data-achv-zone="' + zid + '">' +
        '<button class="achv-zone-head" type="button" data-achv-fold="' + zid + '" title="' + tr('ui.achievement.zone.toggle_tooltip', {}, '点击折叠 / 展开') + '">' +
        '<span class="achv-zone-caret" aria-hidden="true">' + (folded ? '▸' : '▾') + '</span>' +
        '<b>' + zoneTitle + '</b><small>' + zEarned + ' / ' + zdefs.length + '</small></button>';
      if (!folded) {
        h += '<div class="achv-zone-items">';
        var zoneItems = achievementItemsByProgress(zdefs, m, s);
        for (i = 0; i < zoneItems.length; i++)
          h += achvItemHTML(zoneItems[i].def, m, s, ready, zoneItems[i].progress);
        h += '</div>';
      }
      h += '</section>';
    }
    return h + '</section>';
  }

  function achvGroupHTML(title, defs, from, to, m, s, ready) {
    var h = '<div class="achv-group"><h3 class="achv-group-title">' + title + '</h3><div class="achv-items">';
    var items = achievementItemsByProgress(defs.slice(from, to), m, s);
    for (var i = 0; i < items.length; i++)
      h += achvItemHTML(items[i].def, m, s, ready, items[i].progress);
    return h + '</div></div>';
  }

  parts.paneChallenges = paneChallenges;
  parts.paneAchievements = paneAchievements;
  parts.toggleAchvFold = toggleAchvFold;
})(typeof window !== 'undefined' ? window : globalThis);
