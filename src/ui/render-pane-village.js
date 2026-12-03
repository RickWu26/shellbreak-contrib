/* 天壳 / SHELLBREAK — 巢穴 pane 渲染。 */
(function (root) {
  'use strict';
  var SB = root.SB || (root.SB = {});
  SB.ui = SB.ui || {};
  var parts = SB.ui.renderParts || (SB.ui.renderParts = {});
  function tr(key, params, fallback) {
    var value = SB.i18n && SB.i18n.t ? SB.i18n.t(key, params) : '';
    return value || fallback || '';
  }
  function buildingName(id, fallback) {
    return SB.i18n && SB.i18n.buildingName ? SB.i18n.buildingName(id, fallback) : fallback;
  }
  function zoneName(id, fallback) {
    return SB.i18n && SB.i18n.zoneName ? SB.i18n.zoneName(id, fallback) : fallback;
  }
  function resourceName(id, fallback) {
    return SB.i18n && SB.i18n.resourceName ? SB.i18n.resourceName(id, fallback) : fallback;
  }
  function htmlText(value) {
    return String(value == null ? '' : value).replace(/[&<>\"']/g, function (ch) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '\"': '&quot;', "'": '&#39;' })[ch];
    });
  }

  function launchProgressPct(s, buildingId) {
    if (!s || !SB.economy || !SB.economy.launchCycleOf) return 0;
    var cycle = SB.economy.launchCycleOf(s);
    if (!(cycle > 0)) return 0;
    var nodeMode = SB.economy.launchNodeMode ? SB.economy.launchNodeMode(s) : false;
    var proc = Number(SB.economy.launchProcOf ? SB.economy.launchProcOf(s, buildingId, nodeMode) : 0);
    if (!isFinite(proc) || proc < 0) proc = 0;
    return Math.max(0, Math.min(100, Math.floor(((proc % cycle) / cycle) * 100)));
  }

  /* renderTick 每帧调用；每条只读本发射场计数器，并在整数百分比变化时改两处 DOM，
   * 不重画建筑列表，也不另开定时器。满发后的计时余数由结算逻辑清零/保留。 */
  function refreshLaunchProgress(s) {
    if (typeof document === 'undefined' || !document.querySelectorAll) return;
    var bars = document.querySelectorAll('[data-launch-progress]');
    for (var i = 0; i < bars.length; i++) {
      var bar = bars[i], id = bar.getAttribute('data-launch-progress');
      var pct = launchProgressPct(s, id), stamp = String(pct);
      if (bar.getAttribute('data-pct') === stamp) continue;
      bar.setAttribute('data-pct', stamp);
      bar.setAttribute('aria-valuenow', stamp);
      var fill = bar.querySelector('.launch-progress-track i');
      if (fill) fill.style.width = stamp + '%';
      var value = bar.querySelector('.launch-progress-value');
      if (value && value.textContent !== stamp + '%') value.textContent = stamp + '%';
    }
  }

  function paneVillage() {
    var s = SB.game.run(); let h = '';
    var buildingIconsShown = !!(SB.ui.render && SB.ui.render.buildingIconsShown && SB.ui.render.buildingIconsShown());
    /* 猫国开局唯一产能是手动点 "Gather catnip"（点一下 +1 猫薄荷）。
     * 本作对应物：点一下 +1 藻食——对齐 docs/DESIGN_v0.3.md §4「采集者 gatherer |
     * 藻食（手动也能点）」。手动采集产珊瑚是错的：那会把采集接到材料线上，
     * 珊瑚线从此由「采集」白送，珊瑚匠这个职业就没有存在理由了（见 config.js UNIT）。
     * 【开局路径（2026-09-26 硬上限 + 撤回「凿珊瑚」免费之后）】首座住房吃珊瑚
     *   （猫国 hut = wood），且人口是**硬上限** ⇒ 珊瑚那条线才是第一步：
     *   手动点「采珊瑚」100 下（0.1/次）→ 建礁口巢 → 上限 1 变 3 → 才有空位生人；
     *   生人同时还要口粮藻食 > GROW_KEEP。**先藻食后珊瑚那个顺序在硬上限下是错的**
     *   （建了菌圃也不生人），旧注释照 2026-09-25 的软容量写的，已改。 */
    /* 开局两条手动进项：藻食（食物线，攒够 15 建第一座深海菌圃）与珊瑚（材料线，
     * 攒够 10 建第一座礁口巢）。珊瑚给 0.1/次是刻意的——它是起步的零钱不是产线，
     * 真要用还得雇珊瑚匠（见 config.js 的 GATHER）。 */
    /* ⚠️ 按钮上的读数直接取 SB.GATHER，不在这里写死「+1 / +0.1」——
     * 写死的那一版曾经和 input.js 里真正入账的量对不上（那次是路径取错，
     * 这次是常数取错），玩家点一下发现和按钮上写的不一样。同源了之后
     * e2e 那条「读数与常数同源」断言才真的在守什么东西。 */
    var GA = SB.GATHER || { kelp: 1, coral: 1 };
    /* 自动点击角标（2026-10-28 用户：「只是提示正在自动点击」）。
     * 自动点击现在是**静默**的——不重画面板、只加资源（见 src/autoplay.js 的 ⑤），
     * 于是玩家唯一能感知它在跑的地方就是这一枚角标。读 s.perk.autoClick（0/1/2/3 = 次/秒），
     * 与 state.rebuildPerks 里 autoClicker1/2/3 三档叠加的口径同源，不自己数商品。
     * ⚠️ 刻意不加 animation / 呼吸灯：玩家报的问题就是「一直闪」，再给个动效等于换个方式闪。
     * ★ 2026-10-28 补：设置里可以暂停（s.autoClickOn === false）⇒ 角标改成「已暂停」灰态。
     *   若暂停时角标直接消失，玩家会以为 perks 丢了（买了东西却什么都没显示）。 */
    var _acRate = (s.perk && s.perk.autoClick) || 0;
    var _acOn = _acRate > 0 && !(s.autoClickOn === false);
    var _acTag = _acRate <= 0 ? ''
      : (_acOn
        ? '<span class="auto-click-tag" title="' + htmlText(tr('village.auto_click.active.tooltip', null, '轮回商店「潮讯自拾」：自动替你点这两个按钮，不随游戏倍速放大。可在 ⚙ 设置 → 自动 里暂停')) + '">' +
          htmlText(tr('village.auto_click.active.status', { clicksPerSecond: _acRate }, '自动点击中 · ' + _acRate + ' 次/秒')) + '</span>'
        : '<span class="auto-click-tag is-off" title="' + htmlText(tr('village.auto_click.paused.tooltip', null, '已在 ⚙ 设置 → 自动 里暂停；手动点这两个按钮不受影响')) + '">' +
          htmlText(tr('village.auto_click.paused.status', null, '自动点击已暂停')) + '</span>');
    /* ⚠️ 2026-10-16 用户「这里也统一一下」：两个采集按钮包进 .gather-btns，行加 .gather-row ——
     *   旧状两钮是 .row 的裸 flex 子项、无宽度约束，被文本列挤成逐字竖排，且「+1 / +0.1」
     *   宽窄不一。尺寸统一写进 CSS（见 50-module-polish）。 */
    var startupPopulation = SB.challenges && SB.challenges.startingPopulation ? SB.challenges.startingPopulation() : SB.CFG.POP_START;
    var nestBuilding = SB.habitat.buildingById('nest') || {};
    var kelpBuilding = SB.habitat.buildingById('kelp') || {};
    var coralCost = nestBuilding.cost && nestBuilding.cost.coral || 0;
    var kelpCost = kelpBuilding.cost && kelpBuilding.cost.kelp || 0;
    /* 2026-11-07：开局人口上限必须与 economy.popCap 同源。旧写法取 houseBase=1，
     * 挑战奖励生效时教程会变成「开局 6 人…人口上限 1 → 3」，与族民页的 6 / 6 打架。
     * 这里只算**裸开局**上限（houseBase + 挑战奖励增量），不带玩家后来盖的房 ——
     * 这句文案讲的是开局路径，不是当前状态；增量读的是同一个 startingPopulation()。 */
    var startingCap = (SB.BLD.houseBase || 0) + (startupPopulation - SB.CFG.POP_START);
    var startupHint = tr('village.startup.housing_food_hint', {
      startingPopulation: startupPopulation, passiveIncome: 0, coralCost: coralCost,
      oldPopulationCap: startingCap, newPopulationCap: startingCap + (SB.BLD.house || 0), kelpCost: kelpCost
    }, '开局 ' + startupPopulation + ' 人、0 自动收入，靠这个起步：先攒 5 珊瑚盖起礁口巢（人口上限 ' +
      startingCap + ' → ' + (startingCap + (SB.BLD.house || 0)) + '），再攒 15 藻食建深海菌圃让口粮跟上。');
    var growthHint = tr('village.population.growth.kelp_threshold', { kelpThreshold: SB.CFG.GROW_KEEP },
      '人口要涨得同时满足两条：住房没住满，且藻食高于 ' + SB.CFG.GROW_KEEP + '（低于此值会一直停摆）。');
    h += '<div class="row gather-row"><div><div class="nm">' + htmlText(tr('village.gather.manual.heading', null, '手动采集')) + _acTag + '</div>' +
      '<div class="ds">' + htmlText(startupHint) +
      /* 2026-10-27 用户：「是不是应该说明藻食低于 20 人口就不会增长」——
       * 这条规则原先只写在族民页的生育那一行，而玩家绝大多数时间待在巢穴页，
       * 于是出现「建完菌圃以为就会生人、结果人数纹丝不动」的困惑。
       * ⚠️ 门槛读 CFG.GROW_KEEP，不写死 20（改常数时文案自动跟）。 */
      '<b>' + htmlText(growthHint) + '</b></div></div>' +
      '<div class="gather-btns">' +
      '<button class="btn buy" data-gather="kelp">' + htmlText(tr('village.gather.kelp.button', { gatherAmount: GA.kelp }, '采藻食 +' + GA.kelp)) + '</button>' +
      '<button class="btn buy" data-gather="coral">' + htmlText(tr('village.gather.coral.button', { gatherAmount: GA.coral }, '采珊瑚 +' + GA.coral)) + '</button>' +
      '</div></div>';

    /* ── 海底火山周期已挪走（2026-09-26 用户要求）──
     * 它是**读天候的**，和天壳（冰封层厚度）是一类东西，摆在「巢穴」这堆建造动作里
     * 没有归属感。现在两条一起住在顶上的「自然环境」卡里，实现见 renderEnv。
     * 拆分口径：巢穴页只答「我要做什么」，自然环境只答「外面现在什么样」。 */

    /* ── 暖石开关已搬走（2026-09-27 用户要求）──
     * 它原来在这一页，现在住顶上「自然环境」卡里的独立容器 #envWarm（实现见 renderWarm）。
     * 搬的理由：它的效果**完全由天候决定**（只在寒流季烧），摆在建造成那一堆里，
     * 玩家是在「外面什么天候」的语境下才会想到它——那正是自然环境卡的语境。
     * 它**不是**一条环境读数而是一项玩家动作，所以不能塞进同样每帧重画的 #envVolcano，
     * 而是另开一个容器 + 状态签名节流（细节见 renderWarm）。 */
    /* ── 建筑按区分组渲染（2026-09-30 纯 UI 分区 A 方案）──
     * 外层按 BUILD_ZONES 顺序分区，区内沿用上面「露头/解锁」判定；
     * 某区零可见建筑时整段区标题隐藏（开局只露出礁栖核心 + 生息区，其余随进度展开）。
     * 露头逻辑与原平铺版完全一致，只是多了一层分区外壳。 */
    /* 消耗标注（2026-10-17 用户：「所有有消耗的建筑，消耗的东西也要写明，不光是暖石」）。
     * 只标暖石是**半截口径**：热泉炉同时吃金属、热液工坊吃热液能+金属，玩家挑「开几座」
     * 时看不到另一样就会开到缺料停摆。三个数全部来自 economy.consumeRates（与结算同式），
     * UI 不自己算乘区 —— 面板===结算家族。
     * 顺序由 SB.ui.consumeMeta.BUILDING_CONSUME 维护（与信息卡同源），天然对齐「金属在前 / 热液能在前」的语序。
     * ⚠️ 行为：该建筑吃的所有类型**始终列出**——满转给数值、停产给「（停产时为 0）」占位，不再「全 0 就不出行」。 */
    /* 2026-10-17 收口：消耗类型表统一走 SB.ui.consumeMeta（由 render-info.js 挂出），
     * 巢穴页控件行与信息卡共用同一份「吃哪几样 + IDLE 文案」，不再各写一份（单一数据源）。
     * ⚠️ 关键行为变更：之前「全 0（停产）就不出行」⇒ 玩家把工坊座数全关（让流给天穹钻机）
     *   时整行没有任何消耗标注，看着像「热液能消耗漏标」。现在改为**始终列出该建筑吃的所有类型**，
     *   满转给数值、停产给「（停产时为 0）」占位——与信息卡口径对齐，消耗类型永远可见。 */
    /* 2026-10-21：drawTag 已提升为共享 SB.ui.drawTag（render-info.js），巢穴页控件行直接调它，
     * 与信息卡、星图建筑管理三处同源，不再各写一份。 */
    for (var zi = 0; zi < (SB.BUILD_ZONES || []).length; zi++) {
      var z = SB.BUILD_ZONES[zi];
      var zRows = '';
      var zShown = 0;
      for (var i = 0; i < SB.BUILDINGS.length; i++) {
        var b = SB.BUILDINGS[i];
        if (b.zone !== z.id) continue;
        /* 没解锁的建筑整行不渲染——开局列表里只有深海菌圃一张脸，
         * 其余随 unlockScheme / requiredTech / 科技 eff.unlockBuild 逐个出现。
         * 露头是单向的：露过一次就永久可见（lv>0 或已记进 s.seen）。
         * 否则玩家一花藻食把库存压回阈值以下，刚冒出来的采石场/导流堤会当场消失，
         * 看着像「建筑自己跳出来又自己没了」——猫国 unlockable 同样只进不退。 */
        var lv = s.lvl[b.id] || 0;
        var isUnlocked = SB.habitat.unlocked(s, b);
        if (SB.habitat.retired && SB.habitat.retired(s, b)) continue;
        if (lv <= 0 && !(s.seen && s.seen[b.id]) && !isUnlocked) continue;
        if (isUnlocked) SB.habitat.reveal(s, b);
        /* ⚠️⚠️ 建筑升级型 = 同一座建筑改名字（2026-10-06 用户两次纠偏定死）。
         *   本作有四条升级项 desc 写的是「X升级：…」——鱼骨矿井 / 大学 / 城堡 / 深层矿井。
         *   它们的语义都是**那座建筑买下之后就地改名**，不是另造一座：
         *     砂矿坑 → 鱼骨矿井 → 深层矿井（两级链）
         *     研究所 → 大学
         *     议事厅 → 城堡
         *   ⇒ 这一行的 id、等级键、造价曲线**全程不变**，只有显示名与效果文案变。
         *   判据读 UPGRADES 的 `upgradesBuilding` 字段（声明在数据侧，见 config 那段注释），
         *   UI 侧只做一次通用查找 ⇒ 加第五个这种升级时不必再动这个文件。
         *   ⚠️【为什么不能靠改 `b.name` 实现】建筑定义是全局常量，被 costOf / 科技 / 分区
         *      多处共读，在那里改名会让所有跨模块读数一起变。改显示名是**纯 UI 动作**。
         *   ⚠️【链式取最深一级】矿坑有两级升级（鱼骨矿井 → 深层矿井），两件都装了时
         *      面板要显示**最后一级**的名字（深层矿井），所以按 UPGRADES 的声明顺序遍历、
         *      命中即记、继续往后覆盖 —— 而不是「命中就 break」。 */
        /* ⚠️ 变量名不许叫 `ui`：`SB.ui` 是本模块在文件末尾挂上去的**全局命名空间**
         *   （SB.ui.openIntro / SB.ui.render）。在这里 `var ui` 会把它遮蔽成循环下标，
         *   于是模块末尾 `SB.ui = SB.ui || {}` 读到数字 0 → falsy → 整个命名空间重建为空对象，
         *   页面启动即 `querySelector is not a function`。踩过一次，改名 `_upi`。 */
        /* 建筑卡与详情弹窗共用当前实际效果文案；移除独立的 desc / buildingDesc 旧文案源。 */
        var dispName = buildingName(b.id, b.name),
            dispDesc = (SB.ui && SB.ui.buildingInfoEffectText)
              ? SB.ui.buildingInfoEffectText(s, b, lv)
              : ((SB.ui && SB.ui.buildingDescText) ? SB.ui.buildingDescText(s, b) : b.desc);
        for (var _upi = 0; SB.UPGRADES && _upi < SB.UPGRADES.length; _upi++) {
          var _u = SB.UPGRADES[_upi];
          if (_u.upgradesBuilding === b.id && s.upgrades && s.upgrades[_u.id]) {
            dispName = SB.i18n && SB.i18n.contentName ? SB.i18n.contentName(_u.id, _u.name) : _u.name;
          }
        }
        /* 显示口径与信息卡「效果」段一致；卡片仍由 CSS 限行，点建筑名可看完整效果。 */
        var c = SB.economy.costOf(s, b.id);
        var ok = SB.economy.canAfford(s, c);
        var chronoDisabledCount = b.id === 'chrono_house' ? SB.habitat.chronoDisabledCount(s) : 0;
        var chronoReactivatedCount = b.id === 'chrono_house' ? SB.habitat.chronoReactivatedCount(s) : 0;
        var chronoBuildLocked = b.id === 'chrono_house' && chronoDisabledCount > 0;
        var chronoTechLocked = b.id === 'chrono_house' && !(s.techs && s.techs.reverse_time);
        var blocked = !SB.habitat.needMet(s, b) || chronoBuildLocked || chronoTechLocked;
        /* 按钮文案**一律带成本**。旧写法是「够钱写『建造』、不够才写成本」，于是
         * 恰好在最该看成本的那一刻（攒够了）成本从按钮上消失，而按钮宽度还会随库存
         * 反复跳变（够 → 变窄 → 花掉 → 又变宽），点起来像在躲手指。
         * 等级 >0 用「升级」、首级用「建造」：买的是同一件事，但玩家心里问的是
         * 「这一级要多少」，用词跟着等级走比一律写「建造」更答得上话。
         * 前置没满足时只说「需 XX」——那时按钮点不动，成本不是当下该看的信息。 */
        var neededBuilding = b.need ? SB.habitat.buildingById(b.need) : null;
        var neededName = neededBuilding ? buildingName(neededBuilding.id, neededBuilding.name) : '';
        var label = chronoBuildLocked
          ? tr('village.chrono.activation.build_locked', null, '请先激活失能逆时屋，之后才能建造新逆时屋。')
          : chronoTechLocked
          ? tr('village.chrono.activation.tech_locked', null, '需先研究逆时技术，才能激活失能逆时屋或建造新逆时屋。')
          : blocked
          ? tr('village.building.requirement.needs', { requiredBuilding: neededName }, '需 ' + neededName)
          : tr(lv > 0 ? 'village.building.action.upgrade' : 'village.building.action.build', null, lv > 0 ? '升级' : '建造') + ' ' + SB.economy.buildCostTxt(s, b.id, c, true);
        /* ⚠️ buildCostTxt 第 4 参 = true（2026-11-16）：成本串里的「已有」逐 tick 在变，
         * 不标记的话整个巢穴页每 2 秒整块重建（玩家报的「卡 / 点不动」主源之一）。
         * 标记只是包 span，DOM 结构不变；回填见 renderCommon.paintLiveCost。 */
        /* 轻车熟路首建免费（2026-10-28）：costOf 已把资源项乘 0，buildCostTxt 会输出「免费」。
         *   优先级：blocked / canalCap / maxReached 都在它上面 —— 那三个是「点不动」，
         *   免费只表示「不用花钱」，不能让一个点不动的按钮看起来可以点。 */
        /* 王国潮道的跨建筑钳制与 build()/lockReason() 同一条判定——不判它按钮会
         * 「亮着但点了没反应」（build 内部静默 return false）。 */
        var canalCap = b.id === 'canal' && (s.lvl.canal || 0) >= (s.lvl.lighthouse || 0);
        if (canalCap) label = tr('village.building.lighthouse_level_required', { lighthouseLevel: s.lvl.lighthouse || 0 }, '需先升灯塔（现 ' + (s.lvl.lighthouse || 0) + ' 级）');
        /* ERA10 市政（2026-10-20 · 虚境祭坛 `maxLvl:3`）：等级上限与 habitat.build **同判据**
         * （都读建筑条目的 maxLvl，不烤死数字）。跑到上限时按钮灰掉且文案直说，
         * 绝不能留一个「亮着但点了静默 return false」的按钮（与 canalCap 同一纪律）。 */
        var maxReached = !!(b.maxLvl && lv >= b.maxLvl);
        if (maxReached) label = tr('village.building.level_cap', { maxLevel: b.maxLvl }, '已达上限 ' + b.maxLvl + ' 级');
        /* 建造追踪（2026-10-29 · 玩家提议，用户拍板）：只在**这一级买不起**时出现。
         * 买得起就消失——那时该做的是直接点建造，多一个钮只是噪声。
         * 按钮是纯视图入口（只写 s.track），结算/成本一律不经过它。
         * ⚠️ 点击走 document 级委托（input.js 的 d.track 分支）：本面板每 2 秒整块重画，
         *    挂在按钮上的监听会随第一次重画失效，表现是「点不动但不报错」。
         * ⚠️ 追踪串带 `@lv`：等级一变（含挂机自动升级、离线补算）track-dock 会自动解除，
         *    否则挂机会把框永远钉在一个其实早已建成的目标上。 */
        var trackBtn = '';
        /* ⚠️ 2026-12-03：追踪钮两态同构（根治「升级按钮一会有一会没 → 整页重建 → 画面上下抖」）。
         * 旧写法 `!ok` 时整块有/无 ⇒ 库存跨成本线时 liveSig 变化、巢穴页整块 innerHTML 重写。
         * 现在只要这一级「可操作」（非前置门/封顶/灯塔钳制）就恒渲染，买得起时只挂
         * `data-afford-hidden` 由 CSS 隐藏；真值切换交给 renderCommon.paintAffordState 原地做。 */
        if (!blocked && !canalCap && !maxReached) {
          var _tkey = 'bld:' + b.id + '@' + lv;
          /* ⚠️ 2026-11-18（玩家报「同时追踪两个时按键又不变色」）：`s.track` 是**多目标串**
           * （`a|b|c`，见 track-dock.js 头注），`===` 只在「只追一个」时成立 ⇒ 追第二个的
           * 瞬间两颗按钮同时回落到未选中态。判定一律走 track.isTracked（自带 `@lv` 前缀匹配），
           * 与工坊升级项那颗（render-pane-workshop.js）同源，才不会三处各写一套。 */
          var _ton = (SB.ui.track && SB.ui.track.isTracked) ? SB.ui.track.isTracked('bld', b.id, s)
            : (s.track === _tkey);
          trackBtn = '<button type="button" class="btn track-toggle' + (_ton ? ' on' : '') + '"' +
            ' data-track="bld:' + b.id + '" data-afford-track="' + b.id + '" aria-pressed="' + (_ton ? 'true' : 'false') + '"' +
            (ok ? ' data-afford-hidden="1"' : '') +
            ' title="' + htmlText(tr(_ton ? 'village.building.track.tracked.tooltip' : 'village.building.track.action.tooltip', null,
              _ton ? '已追踪：材料够了会在屏幕角落提示，点提示框可直接跳回来' : '追踪这个建筑：材料够了在屏幕角落提示你')) + '">' +
            htmlText(tr(_ton ? 'ui.track_dock.button.stop_tracking' : 'village.building.track.action.button', null, _ton ? '停止追踪' : '追踪')) + '</button>';
        }
        /* 区域建筑自动建造/升级开关：权限由已完成市政的 autoBuildZones 决定，
         * 生息区归封建主义、贸易区域归重商主义；仍复用 s.autoUpg 与 data-auto。 */
        var autoBtn = '';
        if (SB.habitat.autoZoneUnlocked(s, z.id)) {
          var _au = !!(s.autoUpg && s.autoUpg[b.id]);
          /* 状态/动作一律走词库：这里先前按 locale 硬编码了 'On/Off'、'disable it'，
           * 等于在渲染器里养了第二套英文文案，既绕开登记表也会和术语表漂移。 */
          var _autoStatus = tr(_au ? 'village.automation.status.enabled' : 'village.automation.status.disabled',
            null, _au ? '已启用' : '已停用');
          var _autoAction = tr(_au ? 'village.automation.action.disable' : 'village.automation.action.enable',
            null, _au ? '停用' : '启用');
          /* 和升级按钮并排组成紧凑按钮组；保留独立的 data-auto 点击区。 */
          autoBtn = '<button type="button" class="btn tog auto-upgrade-toggle' + (_au ? ' on' : '') + '" data-auto="' + b.id + '"' +
            ' aria-pressed="' + (_au ? 'true' : 'false') + '"' +
            ' aria-label="' + htmlText(tr('village.building.auto_toggle.aria_label', { automationStatus: _autoStatus }, '自动建造 / 升级' + _autoStatus)) + '"' +
            ' title="' + htmlText(tr('village.building.auto_toggle.tooltip', { automationStatus: _autoStatus, toggleAction: _autoAction }, '自动建造 / 升级' + _autoStatus + '，点击' + (_au ? '停用' : '启用'))) + '">' +
            htmlText(tr('ui.settings.automation.title', null, '自动')) + '</button>';
        }
        /* 热泉炉「开几座」（2026-09-30 用户：「这行应该是选择开几个」）：建成（lv>0）后才出现。
         * 炉子是「金属+暖石 → 精铁」的持续消耗口，玩家按原料供给决定开几座。
         * 运行座数 = lv − 停用数（s.furnaceStop），结算在 economy.ironFlow。
         * ± 按钮走 document 级委托，所以 pane 每 2 秒重画也不会丢点击。 */
        var furnBtn = '';
        if (b.id === 'furnace' && lv > 0) {
          var _frun = Math.max(0, lv - Math.max(0, s.furnaceStop || 0));
          furnBtn = '<span class="furnctl' + (_frun > 0 ? ' on' : '') + '">' +
            '<button class="fbtn" data-furnace-dec="1" title="' + htmlText(tr('village.active_units.decrease_one')) + '"' +
            (_frun <= 0 ? ' disabled' : '') + '>−</button>' +
            '<b class="fnum">' + htmlText(tr('village.building.active_level_count', { activeCount: _frun, totalLevels: lv })) + '</b>' +
            '<button class="fbtn" data-furnace-inc="1" title="' + htmlText(tr('village.active_units.increase_one')) + '"' +
            (_frun >= lv ? ' disabled' : '') + '>＋</button>' +
            /* 金属 + 暖石 两样都标（2026-10-17）：原来只标暖石，玩家会以为炉子只烧石头。 */
            SB.ui.drawTag(s, 'furnace') +
            '</span>';
        }
        /* 砂矿坑「开几座」：矿坑本身是可停用建筑，按 furnaceStop 一类的停用数量控制。
         * 运行矿坑数同时决定矿脉产出加成；装有自动化钻探时，还决定钛/铀加成与热液能需求。 */
        var siltpitBtn = '';
        /* 2026-10-26 修复：开关是《自动化钻探》(upg_autodrill) 的效果（config-content.js:560
         *   「在巢穴面板启停砂矿坑」），未研究时不该出现——否则前期玩家停了矿坑只有亏
         *   （基础矿脉加成零成本纯正收益），与热泉炉「建出来就有」的口径不同。 */
        if (b.id === 'siltpit' && lv > 0 && s.upgrades && s.upgrades.upg_autodrill) {
          var _spstop = Math.max(0, Math.min(lv, Math.floor(s.siltpitStop || 0)));
          var _sprun = lv - _spstop;
          var _spAuto = !!(s.upgrades && s.upgrades.upg_autodrill);
          var _spExtra = '';
          if (_spAuto) {
            var _spPct = lv > 0 ? Math.round(_sprun / lv * 100) : 0;
            var _spHydro = _sprun * (SB.UNIT.drillHydro || 0.3);
            _spExtra = '<span class="fdraw" title="' + htmlText(tr('village.drilling.titanium_uranium.tooltip')) + '">' +
              htmlText(tr('village.drilling.output_and_cost', { outputBonusPercent: _spPct, hydrothermalEnergyUse: _spHydro.toFixed(2) })) + '</span>';
          }
          siltpitBtn = '<span class="furnctl' + (_sprun > 0 ? ' on' : '') + '">' +
            '<button class="fbtn" data-siltpit-dec="1" title="' + htmlText(tr('village.active_units.decrease_one')) + '"' +
            (_sprun <= 0 ? ' disabled' : '') + '>−</button>' +
            '<b class="fnum">' + htmlText(tr('village.building.active_level_count', { activeCount: _sprun, totalLevels: lv })) + '</b>' +
            '<button class="fbtn" data-siltpit-inc="1" title="' + htmlText(tr('village.active_units.increase_one')) + '"' +
            (_sprun >= lv ? ' disabled' : '') + '>＋</button>' + _spExtra +
            '</span>';
        }
        var terraVatBtn = '';
        if (b.id === 'terra_vat' && lv > 0) {
          var _tvstop = Math.max(0, Math.min(lv, Math.floor(s.terraVatStop || 0)));
          var _tvrun = lv - _tvstop;
          terraVatBtn = '<span class="furnctl' + (_tvrun > 0 ? ' on' : '') + '">' +
            '<button class="fbtn" data-terra-vat-dec="1" title="' + htmlText(tr('village.terra_vat.disable.tooltip', { populationCapReduction: SB.BLD.terraVatPop || 20 })) + '"' +
            (_tvrun <= 0 ? ' disabled' : '') + '>−</button>' +
            '<b class="fnum">' + htmlText(tr('village.building.active_level_count', { activeCount: _tvrun, totalLevels: lv })) + '</b>' +
            '<button class="fbtn" data-terra-vat-inc="1" title="' + htmlText(tr('village.terra_vat.enable.tooltip', {
              populationCapIncrease: SB.BLD.terraVatPop || 20,
              hydrothermalEnergyCost: SB.BLD.terraVatHydro || 100
            })) + '"' +
            (_tvrun >= lv ? ' disabled' : '') + '>＋</button>' +
            '<span class="fdraw" title="' + htmlText(tr('village.terra_vat.energy_source.tooltip')) + '">' + htmlText(tr('village.terra_vat.hydrothermal_demand.label', {
              hydrothermalEnergyDemand: _tvrun * (SB.BLD.terraVatHydro || 100)
            })) + '</span>' +
            '</span>';
        }
        /* 工坊「开几座」：基础工艺效率、工业机器人加成与耗流都按运行的工坊数量计算。 */
        var workshopBtn = '';
        /* 2026-10-26 修复：开关是《工业机器人》(upg_indrobot) 的效果（config-content.js:591
         *   「在巢穴面板启停工坊」），未研究时不渲染——理由同砂矿坑（停用前零成本纯亏）。 */
        if (b.id === 'workshop' && lv > 0 && s.upgrades && s.upgrades.upg_indrobot) {
          var _wsstop = Math.max(0, Math.min(lv, Math.floor(s.workshopStop || 0)));
          var _wsrun = lv - _wsstop;
          var _wsExtra = '';
          if (s.upgrades && s.upgrades.upg_indrobot) {
            var _wsPct = lv > 0 ? Math.round(_wsrun / lv * 100) : 0;
            var _wsHydro = _wsrun * (SB.UNIT.robotHydro || 3);
            _wsExtra = '<span class="fdraw" title="' + htmlText(tr('village.workshop.robotics.tooltip')) + '">' +
              htmlText(tr('village.workshop.output_and_cost', { outputBonusPercent: _wsPct, hydrothermalEnergyUse: _wsHydro.toFixed(2) })) + '</span>';
          }
          workshopBtn = '<span class="furnctl' + (_wsrun > 0 ? ' on' : '') + '">' +
            '<button class="fbtn" data-workshop-dec="1" title="' + htmlText(tr('village.active_units.decrease_one')) + '"' +
            (_wsrun <= 0 ? ' disabled' : '') + '>−</button>' +
            '<b class="fnum">' + htmlText(tr('village.building.active_level_count', { activeCount: _wsrun, totalLevels: lv })) + '</b>' +
            '<button class="fbtn" data-workshop-inc="1" title="' + htmlText(tr('village.active_units.increase_one')) + '"' +
            (_wsrun >= lv ? ' disabled' : '') + '>＋</button>' + _wsExtra +
            '</span>';
        }
        /* ERA11 恒星锻炉（2026-11-24 用户拍板）：太阳星环「暗物质档」开关。
         * 门控与 economy.solarRingDarkActive 三件套同源（升级 + 有等级）——装了恒星锻炉且有星环才出钮；
         * 复用现成 .btn.tog（与暖石/天穹钻机/G.E.E.K 同一套 on 高亮 + 已停机/已启动文案），不造新控件。
         * 按钮只反映手动开关态 s.solarRingOn；「是否真在烧」由 rates 面板的暗物质行体现，钮不再加侧标。 */
        var ringToggleBtn = '';
        if (b.id === 'solar_ring' && lv > 0 && s.upgrades && s.upgrades.upg_stellar_forge) {
          var _ringOn = !!s.solarRingOn;
          ringToggleBtn = '<button type="button" class="btn tog' + (_ringOn ? ' on' : '') +
            '" data-solar-ring="1" aria-pressed="' + (_ringOn ? 'true' : 'false') +
            '" title="' + htmlText(tr('village.solar_ring.dark.toggle.tooltip', null,
              '点击切换暗物质档：启动后太阳星环改烧 100 热液能 + 200 θ金属/秒，产 0.01 暗物质/秒，原 θ 产出停止；缺料时自动退回原 θ 产出。')) + '">' +
            htmlText(tr(_ringOn ? 'environment.machine.switch.enabled' : 'environment.machine.switch.disabled',
              null, _ringOn ? '已启动' : '已停机')) + '</button>';
        }
        /* 热液汽轮机「开几座」（2026-10-07，与热泉炉 furnaceStop 同口径）：建成（lv>0）后才出现。
         * 汽轮机每台恒烧暖石 5/s、产热液能流 1/s；玩家要省暖石（或没工坊/钻机吃流）时按下几座。
         * 运行座数 = lv − 停用数（s.turbineStop），结算在 economy.hydroAlloc（供给）/ steelFlow（暖石扣费）。
         * 复用 .furnctl 样式（−/＋/数字，绿=运转中），± 走 document 级委托防丢点击。 */
        var turbBtn = '';
        if (b.id === 'hydroturbine' && lv > 0) {
          var _trun = Math.max(0, lv - Math.max(0, s.turbineStop || 0));
          turbBtn = '<span class="furnctl' + (_trun > 0 ? ' on' : '') + '">' +
            '<button class="fbtn" data-turbine-dec="1" title="' + htmlText(tr('village.active_units.decrease_one')) + '"' +
            (_trun <= 0 ? ' disabled' : '') + '>−</button>' +
            '<b class="fnum">' + htmlText(tr('village.building.active_level_count', { activeCount: _trun, totalLevels: lv })) + '</b>' +
            '<button class="fbtn" data-turbine-inc="1" title="' + htmlText(tr('village.active_units.increase_one')) + '"' +
            (_trun >= lv ? ' disabled' : '') + '>＋</button>' +
            /* 汽轮机只烧暖石，走同一条 drawTag（口径统一：以后它若多吃一样不用再改这里）。 */
            SB.ui.drawTag(s, 'hydroturbine') +
            '</span>';
        }
        /* 热液工坊「开几座」（2026-10-07，与汽轮机 turbineStop / 热泉炉 furnaceStop 同口径）：建成（lv>0）后才出现。
         * 工坊吃热液能流产钢；玩家要「把流让给天穹钻机」或不想产钢时按下几座。
         * 运行座数 = lv − 停用数（s.hydroshopStop），结算在 economy.hydroAlloc（shopL）。复用 .furnctl 样式。 */
        var shopBtn = '';
        if (b.id === 'hydroshop' && lv > 0) {
          var _srun = Math.max(0, lv - Math.max(0, s.hydroshopStop || 0));
          shopBtn = '<span class="furnctl' + (_srun > 0 ? ' on' : '') + '">' +
            '<button class="fbtn" data-shop-dec="1" title="' + htmlText(tr('village.active_units.decrease_one')) + '"' +
            (_srun <= 0 ? ' disabled' : '') + '>−</button>' +
            '<b class="fnum">' + htmlText(tr('village.building.active_level_count', { activeCount: _srun, totalLevels: lv })) + '</b>' +
            '<button class="fbtn" data-shop-inc="1" title="' + htmlText(tr('village.active_units.increase_one')) + '"' +
            (_srun >= lv ? ' disabled' : '') + '>＋</button>' +
            /* 工坊原先一个消耗都没标（用户 2026-10-17 截图指出）：它吃 热液能 + 金属 两样。 */
            SB.ui.drawTag(s, 'hydroshop') +
            '</span>';
        }
        /* 轨道卫星「开几座」（2026-10-17 · spec §5，与 furnaceStop 同口径）：建成（lv>0）后才出现。
         * 卫星每级 +5/s 星空探索、运转耗 1 热液能/秒（与空间站同口径，停产停耗与星空贡献）；玩家要省星空推进时按下几颗。
         * 运行座数 = lv − 停用数（s.satelliteStop），结算在 economy.starRate。复用 .furnctl 样式。 */
        var satBtn = '';
        if (b.id === 'satellite' && lv > 0) {
          var _satrun = Math.max(0, lv - Math.max(0, s.satelliteStop || 0));
          satBtn = '<span class="furnctl' + (_satrun > 0 ? ' on' : '') + '">' +
            '<button class="fbtn" data-satellite-dec="1" title="' + htmlText(tr('village.active_units.decrease_one')) + '"' +
            (_satrun <= 0 ? ' disabled' : '') + '>−</button>' +
            '<b class="fnum">' + htmlText(tr('village.building.active_level_count', { activeCount: _satrun, totalLevels: lv })) + '</b>' +
            '<button class="fbtn" data-satellite-inc="1" title="' + htmlText(tr('village.active_units.increase_one')) + '"' +
            (_satrun >= lv ? ' disabled' : '') + '>＋</button>' +
            /* ERA7（2026-10-18 · 用户纠正补）：卫星每级耗 1 热液能/秒，与空间站同口径，
             * 走 drawTag 显示总额（drawTag 读 BUILDING_CONSUME + consumeRates 同式）。 */
            SB.ui.drawTag(s, 'satellite') +
            '</span>';
        }
        /* 空间站「开几座」（2026-10-17 · spec §5，与 satelliteStop 同口径）：建成（lv>0）后才出现。
         * 空间站每级 +10/s 星空探索、耗 2 热液能/秒；玩家要省热液能（或不想推星空）时按下几座。
         * 运行座数 = lv − 停用数（s.spacestationStop），结算在 economy.starRate（星空产出）+ hydroAlloc（热液耗）。
         * 复用 .furnctl 样式，并标出它的热液能消耗（drawTag 走 consumeRates 同式）。 */
        var ssBtn = '';
        if (b.id === 'spacestation' && lv > 0) {
          var _ssrun = Math.max(0, lv - Math.max(0, s.spacestationStop || 0));
          ssBtn = '<span class="furnctl' + (_ssrun > 0 ? ' on' : '') + '">' +
            '<button class="fbtn" data-spacestation-dec="1" title="' + htmlText(tr('village.active_units.decrease_one')) + '"' +
            (_ssrun <= 0 ? ' disabled' : '') + '>−</button>' +
            '<b class="fnum">' + htmlText(tr('village.building.active_level_count', { activeCount: _ssrun, totalLevels: lv })) + '</b>' +
            '<button class="fbtn" data-spacestation-inc="1" title="' + htmlText(tr('village.active_units.increase_one')) + '"' +
            (_ssrun >= lv ? ' disabled' : '') + '>＋</button>' +
            SB.ui.drawTag(s, 'spacestation') +
            '</span>';
        }
        /* ERA8 生物材料研究所「开几座」：一并控制四种原料、θ产出和热液能耗。 */
        var biomatlabBtn = '';
        if (b.id === 'biomatlab' && lv > 0) {
          var _blrun = Math.max(0, lv - Math.max(0, s.biomatlabStop || 0));
          biomatlabBtn = '<span class="furnctl' + (_blrun > 0 ? ' on' : '') + '">' +
            '<button class="fbtn" data-biomatlab-dec="1" title="' + htmlText(tr('village.active_units.decrease_one')) + '"' +
            (_blrun <= 0 ? ' disabled' : '') + '>−</button>' +
            '<b class="fnum">' + htmlText(tr('village.building.active_level_count', { activeCount: _blrun, totalLevels: lv })) + '</b>' +
            '<button class="fbtn" data-biomatlab-inc="1" title="' + htmlText(tr('village.active_units.increase_one')) + '"' +
            (_blrun >= lv ? ' disabled' : '') + '>＋</button>' +
            SB.ui.drawTag(s, 'biomatlab') + '</span>';
        }
        /* ERA10（2026-10-20 · 用户 ERA10 表「绝热材料」解锁1）：发射场制造模式切换。
         * ERA10 市政（2026-10-20）：判据从写死 `europa_launch` 改成建筑上的 `launchpad` 标记
         * ——泰拉/瑞亚两座新发射场自动获得同一个钮（三座共用一个 s.launchMode，
         * 它们是同一套制造体系，分开切只会让玩家以为是两套规则）。
         * 建成（lv>0）且完成《绝热材料》后才出钮（科技门与 economy-tick 2f 的 _nodeMode 同源）。
         * 点它在「太阳帆 ⇄ 戴森球节点」间切（s.launchMode，state.js seed 默认 'sail'）。
         * 复用 .furnctl 样式；按钮写当前制造品，并用 ⇄ 提示可切换。 */
        var elBtn = '';
        var launchCtl = '';
        if (b.launchpad && lv > 0) {
          var _launchRun = SB.economy && SB.economy.launchActiveLvl
            ? SB.economy.launchActiveLvl(s, b.id) : lv;
          launchCtl = '<span class="furnctl launch-count' + (_launchRun > 0 ? ' on' : '') + '">' +
            '<button class="fbtn" data-launch-dec="' + b.id + '" title="' + htmlText(tr('village.active_units.decrease_one')) + '"' +
            (_launchRun <= 0 ? ' disabled' : '') + '>−</button>' +
            '<b class="fnum">' + htmlText(tr('village.building.active_level_count', { activeCount: _launchRun, totalLevels: lv })) + '</b>' +
            '<button class="fbtn" data-launch-inc="' + b.id + '" title="' + htmlText(tr('village.active_units.increase_one')) + '"' +
            (_launchRun >= lv ? ' disabled' : '') + '>＋</button></span>';
        }
        if (b.launchpad && lv > 0 && s.techs && s.techs.adiabatic) {
          /* ERA11（2026-11-24）：复用原单钮，三态循环。按钮文字写「当前档」，title 写「点下去切到哪档」
           * （与旧行为一致）。当前档走 economy.launchModeOf，下一档走 economy.launchNextMode——
           * 与 input.toggleLaunchMode 同源，绝不各写一份循环顺序。 */
          var _curMode = SB.economy && SB.economy.launchModeOf ? SB.economy.launchModeOf(s)
            : (s.launchMode === 'node' ? 'node' : (s.launchMode === 'probe' ? 'probe' : 'sail'));
          var _nextMode = SB.economy && SB.economy.launchNextMode ? SB.economy.launchNextMode(s)
            : (_curMode === 'sail' ? 'node' : 'sail');
          var _launchUnit = SB.UNIT || {};
          var _sailModeParams = {
            uraniumRate: _launchUnit.launchSailUranium || 0.5,
            strongPropellantRate: _launchUnit.launchSailStrongProp || 0.3,
            adaptiveFilmRate: _launchUnit.launchSailThinafilm || 0.3,
            hydrothermalRate: _launchUnit.launchSailHydro || 4
          };
          var _nodeModeParams = {
            uraniumRate: _launchUnit.dysonNodeUranium || 5,
            strongPropellantRate: _launchUnit.dysonNodeStrongProp || 3,
            adaptiveFilmRate: _launchUnit.dysonNodeThinafilm || 3,
            titaniumAlloyRate: _launchUnit.dysonNodeTiplate || 30,
            hydrothermalRate: _launchUnit.dysonNodeHydro || 4
          };
          var _probeModeParams = {
            uraniumRate: _launchUnit.probeUranium || (10000 / 600),
            strongPropellantRate: _launchUnit.probeStrongProp || 10,
            adaptiveFilmRate: _launchUnit.probeThinafilm || 10,
            hydrothermalRate: _launchUnit.probeHydro || 4,
            cycleSeconds: SB.CFG && SB.CFG.PROBE_CYCLE || 600
          };
          var _curNameKey = _curMode === 'probe' ? 'village.launch.target.probes.name'
            : _curMode === 'node' ? 'village.launch.target.dyson_nodes.name'
            : 'village.launch.target.solar_sails.name';
          var _curNameFallback = _curMode === 'probe' ? '深空探针' : (_curMode === 'node' ? '戴森球节点' : '太阳帆');
          var _nextTipKey = _nextMode === 'probe' ? 'village.launch.mode.probe.tooltip'
            : _nextMode === 'node' ? 'village.launch.mode.dyson_node.tooltip'
            : 'village.launch.mode.solar_sail.tooltip';
          var _nextTipFallback = _nextMode === 'probe'
            ? '切换到深空探针模式。每级每秒消耗 {uraniumRate} 铀、{strongPropellantRate} 强工质火箭引擎、{adaptiveFilmRate} θ金属自适应薄膜和 {hydrothermalRate} 热液能；每 {cycleSeconds} 秒发射与本场等级相同数量的探针。'
            : (_nextMode === 'node'
              ? '切换到戴森节点模式。每级每秒消耗 {uraniumRate} 铀、{strongPropellantRate} 强工质火箭引擎、{adaptiveFilmRate} θ金属自适应薄膜、{titaniumAlloyRate} 钛合金板和 {hydrothermalRate} 热液能。'
              : '切换到太阳帆模式。每级每秒消耗 {uraniumRate} 铀、{strongPropellantRate} 强工质火箭引擎、{adaptiveFilmRate} θ金属自适应薄膜和 {hydrothermalRate} 热液能。');
          var _nextTipParams = _nextMode === 'probe' ? _probeModeParams
            : (_nextMode === 'node' ? _nodeModeParams : _sailModeParams);
          elBtn = '<span class="furnctl launch-mode' + (_curMode === 'node' || _curMode === 'probe' ? ' on' : '') + '">' +
            '<button class="fbtn launch-mode-toggle" data-launch-mode="1" title="' +
            htmlText(tr(_nextTipKey, _nextTipParams, _nextTipFallback)) +
            '"><span class="launch-mode-text">' + htmlText(tr(_curNameKey, null, _curNameFallback)) + '</span>' +
            '<span class="launch-mode-swap" aria-hidden="true">⇄</span></button></span>';
        }
        // 等级标签显式标注“等级”，避免孤立数字被误认成其他状态。
        // 潮纹馆带「虚级」（大潮纹馆 +3，按效果算、按建筑不算，见 wonder.libBonus）：
        // 等级直接写成「等级 1+3」——真实等级在前、虚级在后，一眼看出哪部分是白送的。
        // 其它建筑没有虚级通道，照旧只写一个数。
        var lvValueTxt = (b.id === 'library' && SB.wonder && SB.wonder.libBonus(s) > 0)
          ? lv + '+' + SB.wonder.libBonus(s) : lv;
        /* ERA10 市政：带等级上限的建筑显示「当前/上限」，让玩家一眼看到还剩几级可建。 */
        if (b.maxLvl) lvValueTxt = lv + '/' + b.maxLvl;
        /* tooltip 与可见标签是两种语义：`village.building.level.label` 是「等级 X」，
         * 之前被同时拿去当 tooltip，接上词库后 tooltip 会从「建筑等级 X」掉成「等级 X」。 */
        var lvTitle = b.maxLvl ? tr('village.building.level.current_cap.label', null, '建筑等级（当前/上限）')
          : tr('village.building.level.tooltip', { levelText: lvValueTxt }, '建筑等级 ' + lvValueTxt);
        if (b.id === 'library' && SB.wonder && SB.wonder.libBonus(s) > 0 && !b.maxLvl) {
          lvTitle = tr('village.building.level.virtual_bonus.tooltip', { wonderName: buildingName('great_library', '大潮纹馆') }, '含大潮纹馆虚级（只算科技产出效果，不算建筑等级、不加建造成本）');
        }
        var rowState = 'bld-row' + (lv > 0 ? ' is-owned' : '') + (blocked || canalCap ? ' is-blocked' : '') +
          (!blocked && !canalCap && !maxReached && ok ? ' is-ready' : '') +
          (!blocked && !canalCap && !maxReached && !ok ? ' is-unaffordable' : '') +
          (maxReached ? ' is-maxed' : '');
        /* 仅把“已满足前置、但库存不足”的资源差额展示在卡片上。
         * 数量与 track-dock / costOwnedTxt 走同一套存量取整和 enough 容差；
         * 前置未满足、等级封顶和灯塔等级钳制仍由原状态单独表达。 */
        var _shortfallHTML = '';
        /* ⚠️ 2026-12-03：与追踪钮同源的两态同构改造。
         * 旧写法 `!ok` 时整块有/无 ⇒ 跨成本线整页重建。现在只要这一级可操作就恒渲染容器，
         * 且**成本里的每一项都渲染 span**（够的项文案为「还差 0 X」，容器隐藏时看不见），
         * 项数不随 ok 变；ok 态只挂 data-afford-hidden 由 CSS 隐藏。 */
        if (!blocked && !canalCap && !maxReached && SB.economy && SB.economy.enough) {
          var _shortfallItems = [], _shortKey, _storageCapBlocked = false;
          for (_shortKey in c) {
            if (!Object.prototype.hasOwnProperty.call(c, _shortKey) || !(c[_shortKey] > 0)) continue;
            var _shortHaveRaw = _shortKey === 'pop' ? s.pop : (s.res && s.res[_shortKey]);
            var _shortHave = (typeof _shortHaveRaw === 'number' && isFinite(_shortHaveRaw)) ? Math.floor(_shortHaveRaw) : 0;
            /* 仓储超容警告是**结构性**的（成本 > 仓容，与库存多少无关），必须留在指纹里，
             * 不能像差额那样抹平。所以它只按容量判定，不跟着 ok 翻转。 */
            if (_shortKey !== 'pop' && SB.economy.capOf) {
              var _shortCap = SB.economy.capOf(s, _shortKey);
              if (typeof _shortCap === 'number' && isFinite(_shortCap) && c[_shortKey] > _shortCap + 1e-9) {
                _storageCapBlocked = true;
              }
            }
            /* 差额是**活数值**（攒资源时每 tick 都在变）。文案走 renderCommon.shortfallItemText
             * 这个唯一出口，再挂 data-live-short / data-live-need 让 paintLiveCost 原地改写；
             * 不标记的话，只要有一行差额在动，整个巢穴页就每 2 秒整块重建（2026-11-16）。
             * ⚠️ 2026-12-03：够的项也照样渲染（文案会是「还差 0 X」，容器隐藏时看不见），
             *    使成本项数在 ok 翻转时恒定 —— 项数变了同样会触发整页重建。 */
            var _sfFn = SB.ui && SB.ui.renderCommon && SB.ui.renderCommon.shortfallItemText;
            var _sfTxt = _sfFn ? _sfFn(s, _shortKey, c[_shortKey]) : '';
            _shortfallItems.push('<span class="bld-shortfall-item" data-live-short="' + _shortKey +
              '" data-live-need="' + c[_shortKey] + '">' + htmlText(_sfTxt) + '</span>');
          }
          if (_storageCapBlocked) {
            _shortfallItems.unshift('<span class="bld-storage-cap-warning">' + htmlText(tr('village.building.storage_cap.insufficient')) + '</span>');
          }
          _shortfallHTML = '<div class="bld-shortfalls" data-afford-shortfalls="' + b.id + '"' +
            (ok ? ' data-afford-hidden="1"' : '') + '>' + _shortfallItems.join('') + '</div>';
        }
        /* ERA10 市政（2026-10-20 · 虚境祭坛「每升一级按钮上就加一些血纹」）：
         * 血纹是**纯 CSS 装饰**（不做结算、不进 save）：按等级给行加 `void-lv-N`，
         * `60-star-map.css` 之外另开一块在 `40-atmosphere-theme.css`? 不——血纹放
         * `50-module-polish.css` 的祭坛段，纯伪元素，不引图片、不影响点击热区。 */
        if (b.id === 'void_altar') rowState += ' void-altar void-lv-' + lv;
        if (b.id === 'black_monolith') rowState += ' faith-monolith';
        var buildingIconHTML = buildingIconsShown && b.icon
          ? '<img class="building-icon" src="' + b.icon + '" alt="" aria-hidden="true" width="32" height="32">' : '';
        var launchProgressHTML = '';
        /* 缺料徽标（2026-10-28）：只在 b.launchpad 分支里被赋值，其余建筑恒为空串。
         * 声明在此处是因为它要拼进下面**名称行**的字符串里。 */
        var _lpLackHTML = '';
        if (b.launchpad && lv > 0) {
          var _lpNodeMode = SB.economy && SB.economy.launchNodeMode ? SB.economy.launchNodeMode(s) : false;
          var _lpPct = launchProgressPct(s, b.id);
          var _lpCosts = SB.economy && SB.economy.launchMaterialPer ? SB.economy.launchMaterialPer(s) : {};
          var _lpHydroPer = SB.economy && SB.economy.launchHydroPer ? SB.economy.launchHydroPer(s) : 4;
          var _lpNames = {
            uranium: resourceName('uranium', '铀'),
            strongProp: resourceName('strongProp', '强工质火箭引擎'),
            thinafilm: resourceName('thinafilm', 'θ金属自适应薄膜'),
            tiplate: resourceName('tiplate', '钛合金板'),
            hydro: resourceName('hydro', '热液能')
          };
          /* 2026-11-21 竣工自动停机（玩家反馈 A）：pct>=1 后三座发射场全停，
           * 面板不能再按「N 级 × 每秒单耗」摆耗料（那笔料已经不扣了）。
           * 判据只读 economy.dysonFull —— 与 tick 2f / rates / hydroAlloc / launchStatus 同源。 */
          var _lpStopped = (SB.economy && SB.economy.dysonFull) ? SB.economy.dysonFull(s) : false;
          var _lpCostRows = [
            { key: 'uranium', name: _lpNames.uranium, per: _lpCosts.uranium || 0 },
            { key: 'strongProp', name: _lpNames.strongProp, per: _lpCosts.strongProp || 0 },
            { key: 'thinafilm', name: _lpNames.thinafilm, per: _lpCosts.thinafilm || 0 },
            { key: 'tiplate', name: _lpNames.tiplate, per: _lpCosts.tiplate || 0 },
            { key: 'hydro', name: _lpNames.hydro, per: _lpHydroPer }
          ];
          var _lpCostShort = [], _lpCostFull = [];
          /* 停机时不摆耗料清单：那笔料确实已经不扣了（与 tick 2f 跳过整段同源）。 */
          if (!_lpStopped) for (var _lpc = 0; _lpc < _lpCostRows.length; _lpc++) {
            var _lpCost = _lpCostRows[_lpc];
            if (_lpCost.per <= 0) continue;
            var _lpTotal = _lpCost.per * _launchRun;
            var _lpRate = tr('village.launch.resource_rate.item', {
              resourceName: _lpCost.name,
              resourceAmount: _lpTotal.toFixed(2)
            });
            _lpCostShort.push(_lpRate);
            _lpCostFull.push(_lpRate);
          }
          /* ── 缺料 / 断流状态徽标（2026-10-28）──────────────────────────
           * 【为什么需要】三座发射场缺料时进度条就是不走，而「为什么」原本只写在
           *   `.launch-consumption` 的 title 里 —— 手机端没有 hover，等于永远看不见。
           *   与热泉炉那一批同一个病（JUDGMENTS 五点二十六），只是落点不同。
           * 【判据不在这里算】全部来自 `economy.launchStatus`（与 rates 的 `_elRunR`、
           *   tick 2f 的 && 链三处同源）。渲染层只负责把 lack 键翻成中文短名。
           * 【正常时一个字符都不加】避免制造噪声。
           * ⚠️ 徽标放在**操作列 .bld-ops**（flex），不是名称行 .bld-label ——
           *   后者是 `grid-template-columns: minmax(0,1fr) 64px` 两列网格，塞第三个子元素
           *   会占掉「第二行第一列」并被 1fr **拉成整条横幅**，同时把「制造太阳帆」按钮
           *   挤到右列（实测截图就是这样，难看且会跳位）。操作列是 flex，按内容宽度排，
           *   而且紧邻 −/＋ 与进度条，语义上更近。
           * ⚠️ 也不要塞进 .launch-progress：那个在 >900px 是 `position:absolute; bottom:-14px`，
           *   多一行会让它**向上**长高、压住本行文字。
           * ⚠️ 必须在本段之前算好，因为下面的 title 要带着它一起拼。 */
          var _lpLackName = '';
          var _lpSt = (SB.economy && SB.economy.launchStatus) ? SB.economy.launchStatus(s, b.id) : null;
          if (_lpStopped) {
            /* 竣工停机徽标（2026-11-21）：优先于缺料徽标 —— 停机时 launchStatus 恒 null，
             * 两者不可能同时成立；这里仍先判停机，防将来 launchStatus 语义变动后叠两条。 */
            _lpLackHTML = '<b class="lack-tag is-done" title="' + htmlText(tr('village.launch.auto_stop.tooltip', null, '戴森球已达标，三座发射场自动停机，不再消耗原料与热液能。')) + '">' +
              htmlText(tr('village.launch.auto_stop.badge', null, '已竣工 · 自动停机')) + '</b>';
          } else if (_lpSt && _lpSt.lack) {
            for (var _lpl = 0; _lpl < _lpCostRows.length; _lpl++) {
              if (_lpCostRows[_lpl].key === _lpSt.lack) { _lpLackName = _lpCostRows[_lpl].name; break; }
            }
            if (_lpLackName) {
              /* 发射场是**全有或全无**的门（够则满速、不够则整场停），所以恒为 is-stop；
               * 不给「开工 N%」——那是比例型建筑（工坊/研究所）的说法，用在这里就是撒谎。 */
              _lpLackHTML = '<b class="lack-tag is-stop">' + htmlText(tr('village.launch.resource_shortage.badge', { resourceName: _lpLackName })) + '</b>';
            }
          }
          var _lpCostTitle = _lpStopped
            ? tr('village.launch.auto_stop.tooltip', null, '戴森球已达标，三座发射场自动停机，不再消耗原料与热液能。')
            : tr('village.launch.resource_demand.tooltip', { resourceCostList: _lpCostFull.join(' · ') });
          if (_lpLackName) _lpCostTitle += ' ' + tr('village.launch.resource_shortage.status', { missingResource: _lpLackName });
          /* 停机时不再摆「N 级 × 每秒单耗」：那笔料确实不扣了，显示出来就是面板撒谎。 */
          var _lpCostHTML = _lpStopped ? ''
            : '<span class="launch-consumption" title="' + htmlText(_lpCostTitle) + '">' + htmlText(_lpCostShort.join(' · ')) + '</span>';
          var _lpTargetName = tr(_lpNodeMode ? 'village.launch.target.dyson_nodes.name' : 'village.launch.target.solar_sails.name');
          launchProgressHTML = '<div class="launch-progress" id="launch-progress-' + b.id + '" data-launch-progress="' + b.id + '" title="' + htmlText(tr('village.launch.progress.tooltip', { resourceDemandTooltip: _lpCostTitle })) + '" role="progressbar" aria-label="' +
            htmlText(tr('village.launch.progress.aria_label', { launchTarget: _lpTargetName })) + '" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + _lpPct + '" data-pct="' + _lpPct + '">' +
            '<span class="launch-progress-label">' + htmlText(tr('village.launch.progress.label')) + '</span><div class="launch-progress-track"><i style="width:' + _lpPct + '%"></i></div>' +
            '<span class="launch-progress-value">' + _lpPct + '%</span>' + _lpCostHTML + '</div>';
        }
        /* 角标必须包一层 wrapper：.bld-label 是「minmax(0,1fr) 64px」两列 grid，
         * 直接塞第三个子元素会被 1fr 拉成整条横幅（本文件 :540-546 的既有病历）。 */
        var _coTagHTML = (SB.ui.renderCommon && SB.ui.renderCommon.challengeTag)
          ? SB.ui.renderCommon.challengeTag(s, b) : '';
        var chronoStatusHTML = '', chronoActivationHTML = '';
        if (b.id === 'chrono_house' && chronoDisabledCount + chronoReactivatedCount > 0) {
          chronoStatusHTML = '<span class="tag chrono-house-status">' + htmlText(tr('village.chrono.activation.status', {
            disabledCount: chronoDisabledCount, reactivatedCount: chronoReactivatedCount
          }, '失能 ' + chronoDisabledCount + ' 座 · 已激活 ' + chronoReactivatedCount + ' 座')) + '</span>';
          if (chronoDisabledCount > 0) {
            var chronoMode = SB.habitat.chronoActivationMode();
            var activationCount = chronoMode === 'batch' ? chronoDisabledCount : 1;
            var activationCost = SB.habitat.chronoActivationCost(s, activationCount);
            var activationCostText = SB.economy.costOwnedTxt(s, activationCost, true);
            var activationTechLocked = !(s.techs && s.techs.reverse_time);
            var activationCostTitle = activationTechLocked
              ? tr('village.chrono.activation.tech_locked', null,
                '需先研究逆时技术，才能激活失能逆时屋或建造新逆时屋。')
              : tr('village.chrono.activation.button.tooltip', {
                activationCount: activationCount,
                resourceCostList: SB.economy.costTxt(activationCost)
              }, '本次激活 ' + activationCount + ' 座，费用：' + SB.economy.costTxt(activationCost) + '。');
            var activationKey = chronoMode === 'batch'
              ? 'village.chrono.activation.action.batch' : 'village.chrono.activation.action.single';
            var activationFallback = chronoMode === 'batch' ? '激活全部失能逆时屋' : '激活一座失能逆时屋';
            chronoActivationHTML = '<button type="button" class="btn chrono-activate" data-chrono-activate="1"' +
              (activationTechLocked || !SB.economy.canAfford(s, activationCost) ? ' disabled' : '') +
              ' title="' + htmlText(activationCostTitle) + '">' + htmlText(tr(activationKey, null, activationFallback)) + '</button>' +
              '<span class="launch-consumption chrono-activation-cost">' + activationCostText + '</span>';
          }
        }
        /* 运行数量控制和建筑名/等级共用标题行，避免把控制器单独撑成一整行。
         * 进度条/缺料状态仍留在 bld-ops；仅移动已有的 ± 控件，不更改事件委托。 */
        var _inlineRunControlsHTML = siltpitBtn + terraVatBtn + workshopBtn + furnBtn + turbBtn + shopBtn + satBtn + ssBtn + biomatlabBtn + launchCtl + ringToggleBtn;
        var _bldOpsHTML = _lpLackHTML + launchProgressHTML + chronoStatusHTML + chronoActivationHTML;
        zRows += '<div class="row ' + rowState + '" data-afford-row="' + b.id + '"><div class="bld-main' + (buildingIconHTML ? ' has-building-icon' : '') + '">' + buildingIconHTML +
          '<div class="bld-copy"><div class="nm"><span class="bld-label"><button type="button" class="building-name" data-build-info="' + b.id +
          '" aria-haspopup="dialog" title="' + htmlText(tr('village.building.info.tooltip', { buildingName: dispName }, '查看' + dispName + '的效果与建造信息')) + '">' + htmlText(dispName) + '</button>' +
          ' <span class="tag" data-lv="' + b.id + '" title="' + htmlText(lvTitle) + '">' + htmlText(tr('village.building.level.label', { levelText: lvValueTxt }, '等级 ' + lvValueTxt)) + '</span>' +
          (_coTagHTML ? '<span class="co-tag-wrap">' + _coTagHTML + '</span>' : '') +
          (elBtn ? '<span class="launch-mode-anchor">' + elBtn + '</span>' : '') +
          (_inlineRunControlsHTML ? '<span class="bld-run-controls">' + _inlineRunControlsHTML + '</span>' : '') +
          '</span>' + (_bldOpsHTML ? '<span class="bld-ops">' + _bldOpsHTML + '</span>' : '') + '</div>' +
          '<div class="ds">' + dispDesc + (blocked ? htmlText(tr('village.building.prerequisite.note', { requiredBuilding: neededName }, '（需先建成' + neededName + '）')) : '') +
          '</div></div></div>' +
          '<div class="buy-actions' + (autoBtn ? ' has-auto-toggle' : '') + (trackBtn ? ' has-track' : '') + '">' + _shortfallHTML + autoBtn +
          '<button class="btn buy" data-build="' + b.id + '" data-afford-buy="' + b.id + '"' + (ok && !blocked && !canalCap && !maxReached ? '' : ' disabled') + '><span class="bld-action-label">' + label + '</span></button>' +
          trackBtn + '</div></div>';
        zShown++;
      }
      /* 区标题按区着色（2026-09-30 晚）：--hc 交给 CSS 画左色条 + 同色文字，
       * 与最外层 cardhd 同一套语言（见 ZONE_COLOR）。
       * 2026-09-30 晚再补折叠：外包一层 .bzone，标题带 data-zfold（点击委托），
       * 正文进 .bzbody；折叠态从 ZONE_FOLDED 重拼（pane 每 2 秒重画，落类会被冲掉）。 */
      if (zShown > 0) {
        h += '<div class="bzone' + (SB.ui.render.isZoneFolded(z.id) ? ' folded' : '') +
          '" data-zone="' + z.id + '">' +
          '<div class="bztitle" data-zfold="' + z.id + '" style="--hc:' +
          (SB.ui.render.zoneColor(z.id) || 'var(--dim)') + '" title="' + htmlText(tr('village.zone.collapse_expand.tooltip')) + '">' +
          '<span class="bzcv">▾</span>' + htmlText(zoneName(z.id, z.name)) + '</div>' +
          '<div class="bzbody">' + zRows + '</div></div>';
      }
    }
    return h;
  }

  parts.paneVillage = paneVillage;
  parts.refreshLaunchProgress = refreshLaunchProgress;
})(typeof window !== 'undefined' ? window : globalThis);
