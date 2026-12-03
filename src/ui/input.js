/* 天壳 / SHELLBREAK — 事件层
 * 全部交互走事件委托；数据变更一律调用动作函数，不在事件里直接改状态。
 */
(function (root) {
  'use strict';
  var SB = root.SB || (root.SB = {});
  var E = null;
  var folkControlPointerActive = false;
  var folkControlPointerGeneration = 0;
  /* ⚠️ 2026-10-31：指针保护必须有**墙钟兜底**（原实现只靠 pointerup/click 复位）。
   *   机制：render.js 的 renderPanes 在 folkControlPointerActive 为真时**整帧跳过** #pane-folk，
   *   目的是别在 pointerdown → 合成 click 的空档里把按钮节点换掉（换了 click 就没 target）。
   *   问题是复位只有两条路 —— pointerup / pointercancel（document 上）和真的 click 到达。
   *   **只要这三者一个都没来，标志就永久卡 true** ⇒ renderPanes 永远跳过族民面板 ⇒
   *   玩家点 ＋ / − / ×N，数据其实改了，但面板**永不重画**，表现就是「人口分配不了」：
   *   数字不动、按钮灰态不动、步长切了没反应。且它只活在 JS 内存里
   *   ⇒ 轮回/重开本周目不重置，安卓切后台再回来 JS 上下文也没重建 ⇒ 「重启几次都没恢复」。
   *   会丢事件的真实场景：手指按下后转为原生滚动（部分 WebKit 只发 pointercancel 到被捕获的元素）、
   *   手指移出视口松手、小游戏容器接管手势。
   *   兜底取 1500ms：远长于 down→click 的正常空档（<200ms），又短于一次 renderPanes 周期×1，
   *   最坏情况下玩家最多看到一帧没刷新，之后自愈。 */
  var FOLK_POINTER_GUARD_MS = 1500;
  var folkControlPointerDeadline = 0;

  /* §1 B1：移动端触点竞态防护（全局版，覆盖所有 pane）。
   * 机制：PANE_REFRESH 每 2 秒把 pane 整块 innerHTML 重写；移动端点按 = touchstart→touchend→合成 click，
   *   若重写发生在「按下」与「抬起」之间，目标节点被替换 → 浏览器不合成 click → 本文件的委托处理器收不到 → 「摁住无响应」。
   * 修复：pane 2 秒重写门前加「指针按下中不重写」闸门（game.js 的 PANE_REFRESH 分支读本函数）。
   * 与族民面板已有的 folkControlPointerActive 同构，但提升到全局、覆盖全部 pane；
   * 同样用墙钟兜底（PANE_POINTER_GUARD_MS）自愈，避免 pointerup 丢失导致标志卡死、pane 永不刷新。
   * 仅监听 pointer* 事件（覆盖 touch+mouse+pen）；window blur / 页面隐藏时清标记做二级兜底。 */
  var PANE_POINTER_GUARD_MS = 1500;
  var panePointerUntil = 0;
  function _panePointerDown() { panePointerUntil = Date.now() + PANE_POINTER_GUARD_MS; }
  function _panePointerUp() { panePointerUntil = 0; }
  function isPanePointerInteracting() {
    if (panePointerUntil && Date.now() > panePointerUntil) panePointerUntil = 0; // 墙钟兜底自愈
    return !!panePointerUntil;
  }
  if (typeof document !== 'undefined' && document.addEventListener) {
    document.addEventListener('pointerdown', _panePointerDown, true);
    document.addEventListener('pointerup', _panePointerUp, true);
    document.addEventListener('pointercancel', _panePointerUp, true);
    if (typeof window !== 'undefined' && window.addEventListener) {
      window.addEventListener('blur', _panePointerUp);
      window.addEventListener('pagehide', _panePointerUp);
      document.addEventListener('visibilitychange', function () { if (document.hidden) panePointerUntil = 0; });
    }
  }
  SB.ui = SB.ui || {};
  SB.ui.isPanePointerInteracting = isPanePointerInteracting;

  function run() { return SB.game.run(); }
  function emit(msg) { SB.game.emit(msg); }
  function tr(key, params) {
    var i18n = SB.i18n;
    return i18n && i18n.t ? i18n.t(key, params) : '';
  }
  function buildingName(id) {
    var i18n = SB.i18n;
    return i18n && i18n.buildingName ? i18n.buildingName(id) : '';
  }
  function unitLabel(key) { return tr(key); }
  function activeBuildingLog(name, active, total, unitKey, inactiveKey) {
    var inactiveNote = inactiveKey ? ' ' + tr(inactiveKey) : '';
    SB.game.log(tr('ui.log.building.active_count', {
      facilityName: name,
      activeCount: active,
      totalCount: total,
      unitLabel: unitLabel(unitKey),
      inactiveNote: inactiveNote
    }));
  }

  var FOLK_CONTROL_SELECTOR =
    '#pane-folk .folk-job-controls button[data-step], ' +
    '#pane-folk .folk-job-controls button[data-job], ' +
    '#pane-folk .folk-job-controls button[data-robot-job]';

  /* 族民动作仍走 document 的普通冒泡委托；只匹配三种明确的岗位动作。 */
  function handleFolkControlClick(e) {
    var target = e.target || {};
    var button = target.closest && target.closest(FOLK_CONTROL_SELECTOR);
    /* 轻量测试 DOM 没实现 closest；真实浏览器会走上面的分支。 */
    if (!button) {
      var targetData = target.dataset || {};
      if (targetData.step || targetData.job || targetData.robotJob) button = target;
    }
    if (!button) return false;

    dragMoved = false;
    folkControlPointerActive = false;
    folkControlPointerDeadline = 0;
    folkControlPointerGeneration++;
    if (button.disabled) return true;
    var d = button.dataset || {};
    if (d.step) {
      SB.ui.render.cycleJobStep();
      SB.game.markDirty(); SB.game.renderAll();
      return true;
    }

    var s = run();
    if (!s) return true;
    if (d.job) {
      if (SB.folk.assign(s, d.job, +d.d)) {
        SB.game.markDirty(); SB.game.renderAll();
      }
      SB.game.pumpTech(s, emit);
      return true;
    }
    if (d.robotJob) {
      if (SB.folk.assignRobot(s, d.robotJob, +d.d)) {
        SB.game.markDirty(); SB.game.renderAll();
      }
      SB.game.pumpTech(s, emit);
    }
    return true;
  }

  function onClick(e) {
    var rawTarget = e.target || {};
    /* 拖完松手浏览器还会补一个 click（落在起点元素上），会把「拖动长卷」当成
     * 「点了那个节点」。dragMoved 记着笔，这里吞掉那一次。
     * 只吞掉落在科技树滚动区里的合成 click。指针离开滚动区后若浏览器没有合成 click，
     * 下次真实点击可能先到岗位按钮；不能把全页面下一次 click 一刀切吞掉。 */
    if (dragMoved) {
      dragMoved = false;
      if (rawTarget.closest && rawTarget.closest('.techscroll')) return;
    }
    if (handleFolkControlClick(e)) return;
    var t = rawTarget;
    var d = t.dataset || {};
    /* 星屑炼金批量档位胶囊（2026-11-15）：纯界面动作，不读游戏状态，
     * 按逃生分支纪律必须排在 `var s = run(); if (!s) return;` 之前。 */
    var exStepBtn = t.closest && t.closest('[data-exchange-step]');
    if (!exStepBtn && d.exchangeStep !== undefined) exStepBtn = t;
    if (exStepBtn) {
      SB.ui.render.cycleExchangeStep();
      SB.game.markDirty(); SB.game.renderAll();
      return;
    }
    var metaTreeJump = t.closest && t.closest('[data-meta-tree-jump]');
    if (!metaTreeJump && d.metaTreeJump) metaTreeJump = t;
    if (metaTreeJump) {
      if (e.preventDefault) e.preventDefault();
      var treeKey = (metaTreeJump.dataset || {}).metaTreeJump;
      /* 2026-11-20（玩家反馈⑥）：目标树可能是折叠态（玩家把前面的树都收起来了），
       * 直接滚过去只会停在标题上、看不到任何节点 ⇒ 先展开再滚。
       * ⚠️ 必须先 expand + 重画，再重新取元素：renderPanes() 会整块重建 DOM，旧引用已失效。 */
      if (treeKey && SB.ui.renderParts && SB.ui.renderParts.isTreeFolded && SB.ui.renderParts.isTreeFolded(treeKey)) {
        SB.ui.renderParts.toggleTreeFold(treeKey);
        SB.ui.render.renderPanes();
      }
      var treeTarget = treeKey && root.document && root.document.getElementById('meta-tree-' + treeKey);
      if (treeTarget && treeTarget.scrollIntoView) treeTarget.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    /* ⚠️⚠️ 2026-10-28 P0：**逃生分支必须排在 `var s = run(); if (!s) return;` 之前**。
     *   事故：玩家报「从存档码导入后卡在更新日志，什么都点不动，重启也一样」。
     *   根因链：S 只在 `decideRun()` 判定 resumed/empty **成功**后才被赋值；一旦判定
     *   `blocked`（meta/run 解析失败、`migrateRun` 抛错、导入档非法、三处本机全空且
     *   救援没接上），`boot()` 直接 return，S 恒为 null。
     *   而旧代码把「关闭弹窗」「点弹窗外关闭」放在 S 判空**之后** ⇒ 这时点「知道了」
     *   走进 onClick 就被静默 return 掉 —— 弹窗永远关不掉；更糟的是
     *   `showLoadProblem()` 那个面板上的「导出原始存档救援包」也是同一道闸门后的按钮，
     *   **唯一能自救的出口一起被锁死**，玩家只能卸载。
     *   ⇒ 纪律：凡是「不读游戏状态就能执行的纯界面动作」（关弹窗、关面板、折叠、切视图）
     *     一律排在这里；后面新增分支时也不许把它们再挪回去。 */
    if (d.modalClose !== undefined) {
      SB.ui.render.hideModal();
      return;
    }
    /* 传承浮层「暂不择取 / ×」：纯界面动作，不读游戏状态 ⇒ 与上面同一条 P0 纪律，
     * 必须排在 `var s = run(); if (!s) return;` 之前。榜单仍在 s 里，下次可重开。 */
    var heritageClose = d.heritageClose !== undefined ? t
      : (t.closest ? t.closest('[data-heritage-close]') : null);
    if (heritageClose) {
      if (SB.ui && SB.ui.closeHeritageDraft) SB.ui.closeHeritageDraft();
      return;
    }
    /* 点弹窗外的遮罩关闭：只对树图 / 政体选择器开放（破壳结算、离线总结、终局演出
     * 都**不许**点外面就关 —— 那是需要玩家明确选择的)。这条策略与搬动前完全一致，
     * 只换了位置，没改语义。 */
    if (t.id === 'modal' && t.classList &&
        (t.classList.contains('tree-modal') || t.classList.contains('gov-picker-modal'))) {
      SB.ui.render.hideModal();
      return;
    }

    var s = run();
    if (!s) return;

    var chronoActivateButton = t.closest && t.closest('button[data-chrono-activate]');
    if (!chronoActivateButton && d.chronoActivate !== undefined) chronoActivateButton = t;
    if (chronoActivateButton) {
      if (!chronoActivateButton.disabled && SB.habitat.activateChrono(s, emit)) {
        SB.game.markDirty(); SB.game.renderAll();
      }
      return;
    }

    /* 传承（2026-11-11）：待选常驻条 → 打开独立浮层；卡面「择取」→ 单一逻辑入口。
     * ⚠️ 浮层不在 #pane-diplomacy 内（面板每 2 秒整块重画），榜单状态只在 s.war.heritage。 */
    var heritageOpen = d.heritageOpen !== undefined ? t
      : (t.closest ? t.closest('[data-heritage-open]') : null);
    if (heritageOpen) {
      if (SB.ui && SB.ui.showHeritageDraft) SB.ui.showHeritageDraft(s);
      return;
    }
    var heritagePick = d.heritagePick !== undefined ? t
      : (t.closest ? t.closest('[data-heritage-pick]') : null);
    if (heritagePick && heritagePick.dataset) {
      var hpIdx = Number(heritagePick.dataset.heritagePick);
      var hpId = heritagePick.dataset.heritageCard;
      var hpName = SB.heritage && SB.heritage.nameOf ? SB.heritage.nameOf(hpId) : hpId;
      var hpOk = SB.war && SB.war.chooseHeritage ? SB.war.chooseHeritage(s, hpIdx, hpId) : false;
      if (hpOk) {
        SB.game.markDirty(); SB.game.renderAll();
        SB.game.log(tr('ui.heritage.picked', { name: hpName }));
      }
      /* 还有榜就画下一张，无榜则关浮层；renderAll 只重画面板，不影响独立浮层。 */
      if (SB.ui && SB.ui.afterHeritagePick) SB.ui.afterHeritagePick(s);
      return;
    }
    /* 传承重抽（2026-12-03）：按钮在独立浮层内动态生成 ⇒ 走事件委托。
     * ⚠️ 重抽后必须重开浮层（不是 renderAll）：浮层不随面板重绘，次数/卡面都得从 s 重建。 */
    var heritageReroll = d.heritageReroll !== undefined ? t
      : (t.closest ? t.closest('[data-heritage-reroll]') : null);
    if (heritageReroll) {
      var rerolled = !!(SB.heritage && SB.heritage.reroll && SB.heritage.reroll(s, 0));
      var mm = SB.game.meta ? SB.game.meta() : null;
      SB.game.log(tr('ui.heritage.reroll.result.log', {
        count: mm ? Math.max(0, Math.floor(Number(mm.heritageRerolls) || 0)) : 0
      }, rerolled ? '已重抽，剩余 {count} 次' : '无法重抽：次数不足或已无更多可选传承。'));
      if (SB.ui && SB.ui.showHeritageDraft) SB.ui.showHeritageDraft(s);
      return;
    }
    var heritageAdReroll = d.heritageAdReroll !== undefined ? t
      : (t.closest ? t.closest('[data-heritage-ad-reroll]') : null);
    if (heritageAdReroll) {
      if (!SB.ad || !SB.ad.available || !SB.ad.available()) {
        SB.game.log(tr('ui.heritage.reroll.ad_unavailable.log', null, '广告暂不可用。'));
        return;
      }
      SB.ad.show(
        function () {
          if (SB.game && SB.game.grantHeritageAd) SB.game.grantHeritageAd();
          if (SB.ui && SB.ui.showHeritageDraft) SB.ui.showHeritageDraft(s);
        },
        function (why) {
          SB.game.log(tr('ui.heritage.reroll.ad_incomplete.log', null,
            why === 'unavailable' ? '广告暂不可用。' : '广告未看完，未发放重抽次数。'));
        }
      );
      return;
    }

    /* 终末危机的军事行动：沿用战争行动规则，但由 war.js 跳过战利品/吞并奖励。 */
    var crisisActionButton = d.crisisAction !== undefined ? t
      : (t.closest ? t.closest('[data-crisis-action]') : null);
    if (crisisActionButton && crisisActionButton.dataset && crisisActionButton.dataset.crisisAction) {
      var crisisActionId = crisisActionButton.dataset.crisisAction;
      var crisisResult = SB.war && SB.war.executeCrisisAction
        ? SB.war.executeCrisisAction(s, crisisActionId) : null;
      if (crisisResult && crisisResult.ok) {
        var crisisActionNameKey = crisisActionId === 'raid' ? 'ui.war.action.raid'
          : crisisActionId === 'invasion' ? 'ui.war.action.invasion' : 'ui.war.action.total_war';
        var crisisOutcomeKey = crisisResult.outcome === 'greatSuccess' ? 'ui.war.outcome.great_success'
          : crisisResult.outcome === 'success' ? 'ui.war.outcome.success' : 'ui.war.outcome.failure';
        SB.game.renderAll();
        SB.game.log(tr('ui.crisis.result.action', {
          actionName: tr(crisisActionNameKey),
          outcomeName: tr(crisisOutcomeKey),
          scaleLoss: SB.economy.fmtAmt(Math.max(0, crisisResult.scaleBefore - crisisResult.scaleAfter)),
          popLost: SB.economy.fmtAmt(crisisResult.popLost)
        }));
        if (crisisResult.defeated) SB.game.log(tr('ui.crisis.result.victory'));
      } else SB.game.log(tr('ui.crisis.action.unavailable'));
      return;
    }

    /* 外交与战役页：事件委托处理敌国行动、软实力、商路和吞并。结算始终由 war.js 执行。 */
    var warActionButton = d.warAction !== undefined ? t
      : (t.closest ? t.closest('[data-war-action]') : null);
    if (warActionButton && warActionButton.dataset && warActionButton.dataset.warAction) {
      var activeEnemy = SB.war && SB.war.currentEnemy ? SB.war.currentEnemy(s) : null;
      var warActionId = warActionButton.dataset.warAction;
      var actionResult = activeEnemy && SB.war.executeAction(s, activeEnemy.id, warActionId);
      if (actionResult && actionResult.ok) {
        var actionNameKey = warActionId === 'raid' ? 'ui.war.action.raid'
          : warActionId === 'invasion' ? 'ui.war.action.invasion' : 'ui.war.action.total_war';
        var outcomeKey = actionResult.outcome === 'greatSuccess' ? 'ui.war.outcome.great_success'
          : actionResult.outcome === 'success' ? 'ui.war.outcome.success' : 'ui.war.outcome.failure';
        var resourceFallback = SB.RESS && SB.RESS[actionResult.resourceId] ? SB.RESS[actionResult.resourceId].name : actionResult.resourceId;
        var localizedResourceName = SB.i18n && SB.i18n.resourceName
          ? SB.i18n.resourceName(actionResult.resourceId, resourceFallback) : resourceFallback;
        SB.game.markDirty(); SB.game.renderAll();
        SB.game.log(tr('ui.war.result.action', {
          actionName: tr(actionNameKey), outcomeName: tr(outcomeKey),
          scaleLoss: SB.economy.fmtAmt(actionResult.scaleLoss),
          popLost: SB.economy.fmtAmt(actionResult.popLost),
          lootAmount: SB.economy.fmtAmt(actionResult.lootAmount),
          resourceName: localizedResourceName,
          populationCapAward: actionResult.populationCapAward
        }));
      } else SB.game.log(tr('ui.war.action.unavailable'));
      return;
    }
    var warSoftButton = d.warSoft !== undefined ? t
      : (t.closest ? t.closest('[data-war-soft]') : null);
    if (warSoftButton && warSoftButton.dataset && warSoftButton.dataset.warSoft) {
      var softEnemy = SB.war && SB.war.currentEnemy ? SB.war.currentEnemy(s) : null;
      var softId = warSoftButton.dataset.warSoft;
      var softResult = softEnemy && SB.war.executeSoftPowerAction(s, softEnemy.id, softId);
      if (softResult && softResult.ok) {
        var softActionName = tr(softId === 'faith' ? 'ui.war.soft_power.faith' : 'ui.war.soft_power.culture');
        var softOutcomeName = tr(softResult.outcome === 'greatSuccess' ? 'ui.war.outcome.great_success'
          : softResult.outcome === 'success' ? 'ui.war.outcome.success' : 'ui.war.outcome.failure');
        SB.game.markDirty(); SB.game.renderAll();
        SB.game.log(tr('ui.war.result.soft_power', {
          actionName: softActionName, outcomeName: softOutcomeName,
          reductionPercent: (softResult.appliedReduction * 100).toFixed(1)
        }));
      } else SB.game.log(tr('ui.war.action.unavailable'));
      return;
    }
    var warRouteButton = d.warRoute !== undefined ? t
      : (t.closest ? t.closest('[data-war-route]') : null);
    if (warRouteButton) {
      var routeQuote = SB.war && SB.war.tradeRouteQuote ? SB.war.tradeRouteQuote(s) : null;
      var routeResult = SB.war && SB.war.establishTradeRoute ? SB.war.establishTradeRoute(s) : null;
      if (routeResult && routeResult.ok) {
        SB.game.markDirty(); SB.game.renderAll();
        SB.game.log(tr('ui.war.trade_route.establish', {
          nextLevel: routeResult.level, stoneCost: SB.economy.fmtAmt(routeResult.cost)
        }));
      } else SB.game.log(tr('ui.war.action.unavailable'));
      return;
    }
    var warAnnexButton = d.warAnnex !== undefined ? t
      : (t.closest ? t.closest('[data-war-annex]') : null);
    if (warAnnexButton) {
      var annexTarget = SB.war && SB.war.currentEnemy ? SB.war.currentEnemy(s) : null;
      var annexResult = annexTarget && SB.war.annexEnemy(s, annexTarget.id);
      if (annexResult && annexResult.ok) {
        SB.game.pumpCivic(s, emit);
        SB.game.markDirty(); SB.game.renderAll();
        SB.game.log(tr('ui.war.annex.success', {
          enemyName: tr(annexTarget.nameKey),
          populationCapAward: annexResult.populationCapAward,
          productionBonusPercent: annexResult.productionBonusPercent,
          totalProductionBonusPercent: annexResult.totalProductionBonusPercent
        }));
        /* 吞并当下自动弹一次三选一；关掉后由收藏墙常驻条重开。
         * 上线 / 离线补算不自动弹（只留角标），避免糊脸与撞非空闲 modal。 */
        if (annexResult.heritageDraft && SB.ui && SB.ui.showHeritageDraft) SB.ui.showHeritageDraft(s);
      } else SB.game.log(tr('ui.war.action.unavailable'));
      return;
    }

    var faithChoice = t.closest && t.closest('[data-faith-tenet]');
    if (!faithChoice && d.faithTenet !== undefined) faithChoice = t;
    if (faithChoice) {
      var faithData = faithChoice.dataset || {};
      if (SB.faith && SB.faith.choose(s, Number(faithData.faithThreshold), faithData.faithTenet)) {
        SB.game.markDirty();
        SB.game.renderAll();
      }
      return;
    }

    /* 顶栏资源格 → 资源详情面板（2026-10-29）：纯读数面板，不改游戏状态。
     * ⚠️ 从 target 往上 closest 回整格：`.res` 里还有图标/名称/速率几个子节点，
     *    点在子节点上也必须能开（与 [data-era]/[data-slot] 同一写法）。
     * ⚠️ 必须排在 `if (!s) return` 之后没问题（它读 rates 要 s），但要排在
     *    「点弹窗外关闭」那些纯界面动作**之后** —— 面板本身是 modal，点它自己的
     *    格子不涉及关闭逻辑。 */
    var resCell = t.closest && t.closest('[data-res-detail]');
    if (!resCell && d.resDetail !== undefined) resCell = t;
    if (resCell) {
      var resKey = (resCell.dataset || {}).resDetail;
      if (resKey && SB.ui.render.showResDetail) SB.ui.render.showResDetail(resKey);
      return;
    }

    /* 市政 / 工坊 / 挑战页内的二级标签是纯视图状态；由 render 模块保留跨 2 秒重绘的选择。 */
    if (d.civicView) {
      if (SB.ui.render.setCivicView(d.civicView)) SB.ui.render.renderPanes();
      return;
    }
    if (d.challengeView) {
      if (SB.ui.render.setChallengeView(d.challengeView)) SB.ui.render.renderPanes();
      return;
    }
    if (d.workshopView) {
      if (SB.ui.render.setWorkshopView(d.workshopView)) SB.ui.render.renderPanes();
      return;
    }
    var govPickerOpen = t.closest && t.closest('[data-gov-picker-open]');
    if (!govPickerOpen && d.govPickerOpen !== undefined) govPickerOpen = t;
    if (govPickerOpen) {
      SB.ui.render.openGovPicker();
      return;
    }
    /* 巢穴建筑图标显隐是持久化 UI 偏好，不改游戏状态；按钮在静态标题栏，列表重绘立即生效。 */
    if (d.buildingIconsToggle !== undefined) {
      SB.ui.render.toggleBuildingIcons();
      SB.ui.render.renderPanes();
      return;
    }

    /* 主页面分区卡片的折叠开关（2026-09-30 用户：各个区域可折叠，参考文明6）。
     * 纯视图动作：只翻卡片元素上的 folded 类（状态记在 render 模块里、可持久化），
     * **不碰任何游戏状态**，所以不 markDirty、也不补跑科技泵。
     * ⚠️ 走 document 级委托是必须的：卡片标题会随 pane 每 2 秒的重画被换掉，
     *    挂在标题节点上的监听随第一次重画一起失效（不报错、只是点不动了）。 */
    /* 点标题里的 ▾ 箭头 / 文字时 target 是 <span>，d.fold 取不到 ⇒ 往上 closest 兜底
     * （2026-11-18：玩家报「各区没法折叠」，真实浏览器复现箭头点击丢事件）。 */
    var foldBtn = d.fold !== undefined ? t : (t.closest && t.closest('[data-fold]'));
    var foldKey = foldBtn && foldBtn.dataset ? foldBtn.dataset.fold : undefined;
    if (foldKey !== undefined && foldKey !== null && foldKey !== '') {
      SB.ui.render.toggleCardFold(foldKey);
      return;
    }
    /* 巢穴页内「建筑分区」折叠（2026-09-30 晚，用户：「各个分区的折叠呢，没做啊」）：
     * 与上一分支同源——纯视图动作，只翻 render 模块里的 ZONE_FOLDED（并持久化），
     * **不碰游戏状态**，所以不 markDirty、也不补跑科技泵。
     * ⚠️ 与卡片折叠的差别：页内区标题所在的 HTML 每 2 秒被整块重画，状态由
     *    render.js 在重画时从 ZONE_FOLDED 重新拼出（落类会被冲掉）。 */
    var zfoldBtn = d.zfold !== undefined ? t : (t.closest && t.closest('[data-zfold]'));
    var zfoldKey = zfoldBtn && zfoldBtn.dataset ? zfoldBtn.dataset.zfold : undefined;
    if (zfoldKey !== undefined && zfoldKey !== null && zfoldKey !== '') {
      SB.ui.render.toggleZoneFold(zfoldKey);
      return;
    }
    /* 成就墙「轻车熟路」分区折叠（2026-10-24 · docs/ACHV_DESIGN_v0.3.md）：
     * 与上面两个折叠分支同族——纯视图动作，状态在 render-pane-challenges 模块里
     * （ACHV_FOLD + 持久化），**不碰游戏状态**。但分区内容是否铺开是渲染时决定的
     * （与 hidedone 同款），所以必须补一次 renderPanes 才能立刻看到效果。 */
    var achvFoldBtn = d.achvFold !== undefined ? t : (t.closest && t.closest('[data-achv-fold]'));
    var achvFoldKey = achvFoldBtn && achvFoldBtn.dataset ? achvFoldBtn.dataset.achvFold : undefined;
    if (achvFoldKey !== undefined && achvFoldKey !== null && achvFoldKey !== '') {
      if (SB.ui.renderParts && SB.ui.renderParts.toggleAchvFold) SB.ui.renderParts.toggleAchvFold(achvFoldKey);
      SB.ui.render.renderPanes();
      return;
    }
    /* 轮回商店「天赋树」折叠（2026-11-20 玩家反馈⑥「前面几个都点满了，每次要一直翻」）：
     * 与上一分支同族——纯视图动作，状态在 render-pane-meta 模块里（TREE_FOLD + 持久化），不碰游戏状态。
     * 折叠与否由渲染时 `is-folded` 类决定 ⇒ 必须补一次 renderPanes，否则下一次 2 秒重画会还原。 */
    var metaFoldBtn = d.metaFold !== undefined ? t : (t.closest && t.closest('[data-meta-fold]'));
    var metaFoldKey = metaFoldBtn && metaFoldBtn.dataset ? metaFoldBtn.dataset.metaFold : undefined;
    if (metaFoldKey !== undefined && metaFoldKey !== null && metaFoldKey !== '') {
      if (SB.ui.renderParts && SB.ui.renderParts.toggleTreeFold) SB.ui.renderParts.toggleTreeFold(metaFoldKey);
      SB.ui.render.renderPanes();
      return;
    }
    /* 工坊「隐藏已完成」（2026-10-05 用户「工坊要能隐藏显示已经完成项目」）：
     * 同样是纯视图动作（只翻 SB.store 的设备级偏好，2026-11-05 起不再写裸 localStorage），不碰游戏状态。
     * ⚠️ 与上面两个折叠分支的**关键差别**：卡片/区折叠是翻 DOM 上已有的类，
     *    而这个开关是「渲染时**跳不跳过这一行**」决定的 ⇒ **必须重画才生效**。
     *    忘了这次重画的话，按钮的文字会变（因为开关自身在标题行里）
     *    但列表不变 —— 看起来像只改字不生效。
     * ⚠️ 这里调 `renderPanes()` 而**不是** `renderAll()`：工坊面板写在 `#pane-workshop`，
     *    由 renderPanes 填（renderAll 只管顶栏资源与总页）。
     *    顶栏本来会跟着 2 秒节流重画，但开关要**立即**反馈，不能等。 */
    if (d.hidedone !== undefined && d.hidedone !== null && d.hidedone !== '') {
      SB.ui.render.toggleHideDone();
      SB.ui.render.renderPanes();
      return;
    }
    if (d.wonderHidedone !== undefined && d.wonderHidedone !== null && d.wonderHidedone !== '') {
      SB.ui.render.toggleWonderHideDone();
      SB.ui.render.renderPanes();
      return;
    }
    if (d.workshopTab !== undefined) {
      SB.ui.render.openWorkshopFromInfo();
      return;
    }
    if (d.buildInfo) {
      SB.ui.render.showBuildingInfo(d.buildInfo);
      return;
    }
    if (d.wonderInfo) {
      SB.ui.render.showWonderInfo(d.wonderInfo);
      return;
    }
    if (d.policyInfo) {
      SB.ui.render.showPolicyInfo(d.policyInfo);
      return;
    }
    if (d.infoItem && d.infoId) {
      SB.ui.render.showWorkshopInfo(d.infoItem, d.infoId);
      return;
    }
    /* ⚠️ `d.modalClose` 与「点遮罩关闭」两分支已上提到 S 判空之前（2026-10-28 P0），
     *   这里不要再放一份 —— 重复虽无害，但会让人误以为闸门后面还有一条逃生路。 */

    /* 追踪按钮（树节点里的 ★ / 科技·市政详情面板里那颗）：必须排在 [data-tree-node] 之前
     * —— ★ 在卡片（本身是 <button>）内部，点击会冒泡到 [data-tree-node]，
     * 不先截走就变成「点追踪 = 打开详情」，而且按钮看着有反应、实际没追踪上。
     * 2026-10-30 加，与 track-dock.js 的 syncButtons 成对。 */
    var trackToggle = t.closest && t.closest('[data-track-toggle]');
    if (trackToggle) {
      var tspec = ((trackToggle.dataset && trackToggle.dataset.trackToggle) || '').split(':');
      if (tspec.length >= 2 && SB.ui.track) {
        var tres = SB.ui.track.track(tspec[0], tspec.slice(1).join(':'));
        if (tres === 'full' && SB.ui.track.hint) SB.ui.track.hint();
      }
      return;
    }

    /* 科技树 / 市政树节点只做入口，内容和研究操作在 Civ6 式详情卡中。 */
    var treeNode = t.closest && t.closest('[data-tree-node]');
    if (treeNode) {
      SB.ui.render.showTreeDetail(treeNode.dataset.treeType, treeNode.dataset.treeId);
      return;
    }
    if (d.treeStudy) {
      var studied = false;
      if (d.treeStudy === 'tech') {
        studied = SB.habitat.study(s, d.tech, emit);
        SB.game.pumpTech(s, emit);
      } else if (d.treeStudy === 'civic') {
        studied = SB.civic.research(s, d.civic, emit);
        SB.game.pumpCivic(s, emit);
      }
      if (studied) {
        SB.ui.render.hideModal();
        SB.game.markDirty(); SB.game.renderAll();
      }
      return;
    }

    /* 每个动作后都补一次科技泵：尤里卡里有 built / total / job 三类，
     * 它们只被玩家动作改变。只靠循环里的 2 秒节流，点完要等一下才揭示，
     * 玩家会以为「点了没反应」。 */
    var buildButton = t.closest && t.closest('button[data-build]');
    if (!buildButton && d.build !== undefined) buildButton = t;
    var buildId = buildButton && buildButton.dataset ? buildButton.dataset.build : undefined;
    if (buildId) {
      if (SB.habitat.build(s, buildId, emit)) {
        /* 追踪目标一旦建成/升级就立刻解绑（不必等 track-dock 那一帧的 @lv 自动判定，
         * 否则小框会有最多 200ms 还在显示上一级的数字）。
         * ⚠️ 2026-11-18：`s.track` 是**多目标串**，旧写法两处都不成立：
         *   ① `indexOf(...) === 0` 只认第一项 ⇒ 第二个目标建成时不会被解绑；
         *   ② `clear()` 清的是全部 ⇒ 建成一个建筑，其它三个追踪一并被清掉。
         * 改成按 key 逐项摘除，只摘这个建筑自己那条。 */
        if (SB.ui.track && s.track) {
          var _bkeys = SB.ui.track.keys(s);
          for (var _bk = 0; _bk < _bkeys.length; _bk++) {
            if (_bkeys[_bk].indexOf('bld:' + buildId + '@') === 0) SB.ui.track.untrack(_bkeys[_bk]);
          }
        }
        SB.game.markDirty(); SB.game.renderAll();
      }
      SB.game.pumpTech(s, emit);
      return;
    }
    /* 建造追踪（2026-10-29 · 玩家提议）：按下按钮只把追踪目标写进 s.track，
     * 结算逻辑一概不经过这里（小框只是「读数 + 跳转」）。
     * ⚠️ 必须走 document 级委托：巢穴/工坊/奇观三个面板每 2 秒整块重画，
     *    挂在按钮上的监听会随第一次重画失效（表现为点不动、且不报错）。
     * ⚠️ 再点一次 = 取消（track-dock.track 内部做异或），否则玩家没有退出路径。 */
    if (d.track) {
      var _tk = String(d.track).split(':');
      if (SB.ui.track) SB.ui.track.track(_tk[0], _tk.slice(1).join(':'));
      SB.game.markDirty(); SB.game.renderAll();
      return;
    }
    /* 区域建筑自动建造/升级开关：翻 s.autoUpg[id]。
     * 真正的「自动买级」在 game.js 在线泵的 habitat.autoTick（2 秒一拍），
     * 这里只翻开关——动作语义与状态变更分离，是本文件头那条规矩。 */
    if (d.auto) {
      s.autoUpg = s.autoUpg || {};
      s.autoUpg[d.auto] = !s.autoUpg[d.auto];
      SB.game.markDirty(); SB.game.renderAll();
      return;
    }
    /* 热泉炉「开几座」（2026-09-30 用户：「这行应该是选择开几个」）：只改**停用数**
     * `s.furnaceStop`，结算在 economy.ironFlow 读它（运行座数 = 等级 − 停用数）。
     *   data-furnace-inc = 多开一座（停用数 −1）、data-furnace-dec = 少开一座（停用数 +1），
     *   两头都夹在 [0, lv]。老档无 furnaceStop 键 ⇒ 0（全开），迁移见 state.migrateRun。
     * ⚠️ 不写 `!s.furnaceStop` 那种真值判断：0 是合法值（全开），`!0` 会把它当成「没设过」。 */
    if (d.furnaceInc || d.furnaceDec) {
      var _flv = s.lvl.furnace || 0;
      var _fstop = Math.max(0, Math.min(s.furnaceStop || 0, _flv));
      _fstop += d.furnaceDec ? 1 : -1;
      _fstop = Math.max(0, Math.min(_fstop, _flv));
      if (_fstop !== (s.furnaceStop || 0)) {
        s.furnaceStop = _fstop;
        var _frun = _flv - _fstop;
        activeBuildingLog(
          buildingName('furnace'), _frun, _flv,
          'ui.unit.building_count',
          _frun === 0 ? 'ui.log.building.furnace.stopped_note' : null
        );
        SB.game.markDirty(); SB.game.renderAll();
      }
      return;
    }
    /* 砂矿坑「开几座」：只改停用数量 s.siltpitStop。矿坑总等级仍保留建造/升级数量，
     * 运行数 = 等级 − 停用数；矿脉加成、自动化钻探钛/铀加成与热液能消耗都读这一个数。 */
    if (d.siltpitInc || d.siltpitDec) {
      var _splv = s.lvl.siltpit || 0;
      var _spstop = Math.max(0, Math.min(_splv, Math.floor(s.siltpitStop || 0)));
      _spstop += d.siltpitDec ? 1 : -1;
      _spstop = Math.max(0, Math.min(_spstop, _splv));
      if (_spstop !== (s.siltpitStop || 0)) {
        s.siltpitStop = _spstop;
        var _sprun = _splv - _spstop;
        var _siltAutomationNote = '';
        if (s.upgrades && s.upgrades.upg_autodrill) {
          var _sppct = _splv > 0 ? Math.round(_sprun / _splv * 100) : 0;
          _siltAutomationNote = tr('ui.log.silt_pit.automation_note', {
            outputBonusPercent: _sppct,
            hydrothermalDemand: (_sprun * (SB.UNIT.drillHydro || 0.3)).toFixed(2)
          });
        }
        SB.game.log(tr('ui.log.silt_pit.running_and_bonus', {
          activeCount: _sprun,
          totalCount: _splv,
          automationNote: _siltAutomationNote
        }));
        SB.game.markDirty(); SB.game.renderAll();
      }
      return;
    }
    if (d.terraVatInc || d.terraVatDec) {
      var _tvlv = s.lvl.terra_vat || 0;
      var _tvstop = Math.max(0, Math.min(_tvlv, Math.floor(s.terraVatStop || 0)));
      _tvstop += d.terraVatDec ? 1 : -1;
      _tvstop = Math.max(0, Math.min(_tvstop, _tvlv));
      if (_tvstop !== (s.terraVatStop || 0)) {
        s.terraVatStop = _tvstop;
        var _tvrun = _tvlv - _tvstop;
        SB.game.log(tr('ui.log.terra_vat.running_and_demand', {
          activeCount: _tvrun,
          totalCount: _tvlv,
          hydrothermalDemand: _tvrun * 100
        }));
        SB.game.markDirty(); SB.game.renderAll();
      }
      return;
    }
    /* 工坊「开几座」：停用数量同时控制工坊自身的基础工艺效率、工业机器人加成与热液能需求。 */
    if (d.workshopInc || d.workshopDec) {
      var _wslv = s.lvl.workshop || 0;
      var _wsstop = Math.max(0, Math.min(_wslv, Math.floor(s.workshopStop || 0)));
      _wsstop += d.workshopDec ? 1 : -1;
      _wsstop = Math.max(0, Math.min(_wsstop, _wslv));
      if (_wsstop !== (s.workshopStop || 0)) {
        s.workshopStop = _wsstop;
        var _wsrun = _wslv - _wsstop;
        var _workshopRoboticsNote = '';
        if (s.upgrades && s.upgrades.upg_indrobot) {
          var _wspct = _wslv > 0 ? Math.round(_wsrun / _wslv * 100) : 0;
          _workshopRoboticsNote = tr('ui.log.workshop.robotics_note', {
            outputBonusPercent: _wspct,
            hydrothermalDemand: (_wsrun * (SB.UNIT.robotHydro || 3)).toFixed(2)
          });
        }
        SB.game.log(tr('ui.log.workshop.running_and_bonus', {
          activeCount: _wsrun,
          totalCount: _wslv,
          roboticsNote: _workshopRoboticsNote
        }));
        SB.game.markDirty(); SB.game.renderAll();
      }
      return;
    }
    /* 热液汽轮机「开几座」（2026-10-07，与热泉炉 furnaceStop 同口径）：只改**停用数**
     * `s.turbineStop`，结算在 economy.hydroAlloc（供给）/ steelFlow（暖石扣费）读它
     * （运行座数 = 等级 − 停用数）。data-turbine-inc = 开一座（停用数 −1）、
     * data-turbine-dec = 停一座（停用数 +1），两头都夹在 [0, lv]。老档无 turbineStop 键 ⇒ 0（全开）。
     * ⚠️ 不写 `!s.turbineStop` 那种真值判断：0 是合法值（全开），`!0` 会当成「没设过」。 */
    if (d.turbineInc || d.turbineDec) {
      var _tlv = s.lvl.hydroturbine || 0;
      var _tstop = Math.max(0, Math.min(s.turbineStop || 0, _tlv));
      _tstop += d.turbineDec ? 1 : -1;
      _tstop = Math.max(0, Math.min(_tstop, _tlv));
      if (_tstop !== (s.turbineStop || 0)) {
        s.turbineStop = _tstop;
        var _trun = _tlv - _tstop;
        activeBuildingLog(
          buildingName('hydroturbine'), _trun, _tlv,
          'ui.unit.building_count',
          _trun === 0 ? 'ui.log.building.turbine.stopped_note' : null
        );
        SB.game.markDirty(); SB.game.renderAll();
      }
      return;
    }
    /* 热液工坊「开几座」（2026-10-07，与 furnaceStop / turbineStop 同口径）：只改**停用数**
     * `s.hydroshopStop`，结算在 economy.hydroAlloc 读它（运行座数 = 等级 − 停用数）。
     * data-shop-inc = 开一座（停用数 −1）、data-shop-dec = 停一座（停用数 +1），夹在 [0, lv]。
     * 老档无 hydroshopStop 键 ⇒ 0（全开）。工坊吃的是流（热液能），停产不省可囤资源，只把流让给天穹钻机。 */
    if (d.shopInc || d.shopDec) {
      var _slv = s.lvl.hydroshop || 0;
      var _sstop = Math.max(0, Math.min(s.hydroshopStop || 0, _slv));
      _sstop += d.shopDec ? 1 : -1;
      _sstop = Math.max(0, Math.min(_sstop, _slv));
      if (_sstop !== (s.hydroshopStop || 0)) {
        s.hydroshopStop = _sstop;
        var _srun = _slv - _sstop;
        activeBuildingLog(
          buildingName('hydroshop'), _srun, _slv,
          'ui.unit.building_count',
          _srun === 0 ? 'ui.log.building.hydro_workshop.stopped_note' : null
        );
        SB.game.markDirty(); SB.game.renderAll();
      }
      return;
    }
    /* 轨道卫星「开几座」（2026-10-17 · spec §5，与 furnaceStop / turbineStop / hydroshopStop 同口径）：
     * 只改**停用数** `s.satelliteStop`，结算在 economy.starRate 读它（运行座数 = 等级 − 停用数）。
     * data-satellite-inc = 多开一颗（停用数 −1）、data-satellite-dec = 少开一颗（停用数 +1），夹在 [0, lv]。
     * 老档无 satelliteStop 键 ⇒ 0（全开）。卫星只产星空探索（每级 +5/s），停产只停星空贡献。 */
    if (d.satelliteInc || d.satelliteDec) {
      var _satlv = s.lvl.satellite || 0;
      var _satstop = Math.max(0, Math.min(s.satelliteStop || 0, _satlv));
      _satstop += d.satelliteDec ? 1 : -1;
      _satstop = Math.max(0, Math.min(_satstop, _satlv));
      if (_satstop !== (s.satelliteStop || 0)) {
        s.satelliteStop = _satstop;
        var _satrun = _satlv - _satstop;
        activeBuildingLog(
          buildingName('satellite'), _satrun, _satlv,
          'ui.unit.satellite_count',
          _satrun === 0 ? 'ui.log.building.satellite.stopped_note' : null
        );
        SB.game.syncSpacecraft(s);  // 星图：停几座 ⇒ 移除对应在轨航天器
        SB.game.markDirty(); SB.game.renderAll();
      }
      return;
    }
    /* 空间站「开几座」（2026-10-17 · spec §5，与 satelliteStop 同口径）：只改**停用数**
     * `s.spacestationStop`，结算在 economy.starRate（星空产出）与 economy.hydroAlloc（每级耗 2 热液能/秒）两处
     * （运行座数 = 等级 − 停用数）。data-spacestation-inc = 开一座（停用数 −1）、
     * data-spacestation-dec = 停一座（停用数 +1），夹在 [0, lv]。老档无此键 ⇒ 0（全开）。 */
    if (d.spacestationInc || d.spacestationDec) {
      var _stlv = s.lvl.spacestation || 0;
      var _ststop = Math.max(0, Math.min(s.spacestationStop || 0, _stlv));
      _ststop += d.spacestationDec ? 1 : -1;
      _ststop = Math.max(0, Math.min(_ststop, _stlv));
      if (_ststop !== (s.spacestationStop || 0)) {
        s.spacestationStop = _ststop;
        var _strun = _stlv - _ststop;
        activeBuildingLog(
          buildingName('spacestation'), _strun, _stlv,
          'ui.unit.building_count',
          _strun === 0 ? 'ui.log.building.station.stopped_note' : null
        );
        SB.game.syncSpacecraft(s);  // 星图：停几座 ⇒ 移除对应在轨航天器
        SB.game.markDirty(); SB.game.renderAll();
      }
      return;
    }
    /* ERA8 生物材料研究所「开几座」：停用座数同时控制四种原料、θ产出与热液能需求。 */
    if (d.biomatlabInc || d.biomatlabDec) {
      var _blv = s.lvl.biomatlab || 0;
      var _bstop = Math.max(0, Math.min(s.biomatlabStop || 0, _blv));
      _bstop += d.biomatlabDec ? 1 : -1;
      _bstop = Math.max(0, Math.min(_bstop, _blv));
      if (_bstop !== (s.biomatlabStop || 0)) {
        s.biomatlabStop = _bstop;
        var _brun = _blv - _bstop;
        activeBuildingLog(
          buildingName('biomaterials_research_institute'), _brun, _blv,
          'ui.unit.building_count',
          _brun === 0 ? 'ui.log.building.biomaterials_lab.stopped_note' : null
        );
        SB.game.markDirty(); SB.game.renderAll();
      }
      return;
    }
    if (d.tech) {
      if (SB.habitat.study(s, d.tech, emit)) { SB.game.markDirty(); SB.game.renderAll(); }
      SB.game.pumpTech(s, emit);   // 关键节点全清 ⇒ 这里就进下一纪元
      return;
    }
    if (d.tool) {
      var toolModal = t.closest && t.closest('.tree-modal');
      if (SB.workshop.buy(s, d.tool, emit)) {
        if (toolModal) SB.ui.render.hideModal();
        SB.game.markDirty(); SB.game.renderAll();
      }
      SB.game.pumpTech(s, emit);
      return;
    }
    /* 工艺制作：四颗档位按钮（+1 / +25 / +100 / 100%）。
     * ⚠️ `d.craftAmt` 是**已经算好的份数**，不是按钮 id —— 档位换算
     *    （固定下限与库存百分比取大）是 workshop.stepAmt 的职责，放在这里会让
     *    「UI 层算游戏逻辑」这种断链以后没法单独回归。 */
    if (d.craft) {
      var craftModal = t.closest && t.closest('.tree-modal');
      if (SB.workshop.craft(s, d.craft, d.craftAmt, emit)) {
        if (craftModal) SB.ui.render.hideModal();
        SB.game.markDirty(); SB.game.renderAll();
      }
      return;
    }
    var batchEdit = t.closest && t.closest('[data-abatch-edit]');
    if (batchEdit) {
      SB.ui.render.openAutoBatchDialog(batchEdit.dataset.abatchEdit);
      return;
    }
    /* 工坊自动制作槽：`data-aslot` = 占槽 / 选满仓档，`data-abatch` = 含无上限原料配方的批次数，
     * `data-apct` = 全部原料有上限时的满仓转制比例，`data-aoff` = 腾出槽。
     * ⚠️ 这里只**翻状态**（setSlot / setSlotBatch / clearSlot），真正制造在 game.js 在线泵的
     *    workshop.autoTick —— 与本文件里 data-auto（生息区自动升级）同一条分工。
     * ⚠️ 新增无上限配方时使用默认批次；后续修改走独立数字弹窗，不在被定时重画的 pane 内输入。 */
    if (d.aslot) {
      var _saved = d.abatch !== undefined
        ? SB.workshop.setSlotBatch(s, d.aslot, parseInt(d.abatch, 10))
        : SB.workshop.setSlot(s, d.aslot, parseFloat(d.apct));
      if (_saved) { SB.game.markDirty(); SB.game.renderAll(); }
      else SB.game.log(tr('ui.workshop.automation_slots.insufficient'));
      return;
    }
    if (d.aoff) {
      if (SB.workshop.clearSlot(s, d.aoff)) { SB.game.markDirty(); SB.game.renderAll(); }
      return;
    }
    /* 工艺升级项（2026-09-28 · era2 第三层）。⚠️ 与 `d.tool` 的区别不是文案而是**存量**：
     *   工具 → `s.tools`，升级项 → `s.upgrades`。同一件事分两个键，是为了让
     *   「这东西到底买过没有」只有一处可查（capOf 读 upgrades、产线读 tools，互不串）。
     * ⚠️ 没有补 pumpTech：升级项的门槛是科技（在 study 那一条里已经泵过了）与资源，
     *    它自己不改任何 built/job 类条件 —— 补泵等于每个点一下就多跑一次全树遍历。 */
    if (d.upgrade) {
      var upgradeModal = t.closest && t.closest('.tree-modal');
      if (SB.workshop.upgradeBuy(s, d.upgrade, emit)) {
        if (upgradeModal) SB.ui.render.hideModal();
        SB.game.markDirty(); SB.game.renderAll();
      }
      return;
    }
    var wonderBuildButton = t.closest && t.closest('button[data-wonder]');
    if (!wonderBuildButton && d.wonder !== undefined) wonderBuildButton = t;
    var wonderBuildId = wonderBuildButton && wonderBuildButton.dataset ? wonderBuildButton.dataset.wonder : undefined;
    if (wonderBuildId) {
      var wonderModal = wonderBuildButton.closest && wonderBuildButton.closest('.tree-modal');
      if (SB.workshop.build(s, wonderBuildId, emit)) {
        /* 奇观建成即解绑（与建筑同口径）。⚠️ 2026-11-18：多目标串下不能用 `===` 判
         * 也不用 `clear()`（那是清空全部）—— 按 key 精确摘除这一条。 */
        if (SB.ui.track && s.track) SB.ui.track.untrack('wonder:' + wonderBuildId);
        if (wonderModal) SB.ui.render.hideModal();
        SB.game.markDirty(); SB.game.renderAll();
      }
      SB.game.pumpTech(s, emit);
      return;
    }
    var civicEraTarget = d.civicEra !== undefined ? t : (t.closest && t.closest('.civic-erabtn[data-civic-era]'));
    var civicEraValue = civicEraTarget && civicEraTarget.dataset ? civicEraTarget.dataset.civicEra : undefined;
    if (civicEraValue !== undefined) {
      if (SB.ui.render.civicGoEra(+civicEraValue)) { SB.game.markDirty(); SB.game.renderAll(); }
      return;
    }
    /* ⚠️ 2026-10-20 真 bug（用户「手动采集珊瑚没反应」）：这里原先是裸的
     *   `t.closest('[data-era]')` —— 任何**祖先**带 data-era 就会被当成点了纪元按钮。
     *   而「页面材质随纪元」把 `data-era` 写在了 `<html>` 根元素上（render.js applyEraSkin，
     *   CSS 见 70-era-skins.css 的 :root[data-era]）⇒ 从任何按钮往上找，第一个命中的
     *   永远是根元素 ⇒ 本分支 return，**排在它后面的所有分支全部变成死代码**：
     *   采集(gather)、一键最大/最小(jobmax/jobmin)、市政研究(civic)、政策卡装填/卸下(slot/remove)、
     *   暖石(warm)、天穹钻机/地热(geek)、发射场模式(launchMode)、自动研究、挑战、购增益(perk)……
     *   症状是「点了完全没反应、日志不报错、控制台零异常」——静默吞点击，最难查的一类。
     *   修法：判定收到**真正的控件**上（`.erabtn` 只由 render-pane-research.eraNav 产出），
     *   而不是「祖先里有没有这个属性」。皮肤属性因此可以继续挂在根元素上，两边不再撞名。
     *   ⚠️ 别再退回宽判定：`[data-era]` 这种「祖先特征」判据，只要哪天有别的模块把同名
     *      属性挂到 body/html，就会重演同一次全站静默失联。 */
    var eraTarget = d.era !== undefined ? t : (t.closest && t.closest('.erabtn[data-era]'));
    var eraValue = eraTarget && eraTarget.dataset ? eraTarget.dataset.era : undefined;
    if (eraValue !== undefined) {
      /* 纪元导航按钮：纯视图动作 —— 切详情卡 + 把长卷滚到那一纪元的左边界。
       * 它不动任何游戏状态（纪元闸门在 tech.canStudy 里判），所以不补跑 pumpTech。
       * 已抵达的纪元才会真的滚；未来纪元的描述读得到，但滚过去只有空白，没意义。 */
      if (SB.ui.render.techGoEra(+eraValue)) { SB.game.markDirty(); SB.game.renderAll(); }
      return;
    }
    if (d.warm) {
      toggleWarm(SB.game.run());
      return;
    }
    /* 天元突破：钻头倍率 1× ⇄ 2×（按钮只在已点亮天赋时出现）。
     * 与发射场模式按钮同纪律：按钮内若加图标 span，从子元素点击要沿 DOM 找回委托按钮。 */
    var drillMulButton = d.drillMul !== undefined ? t : (t.closest && t.closest('button[data-drill-mul]'));
    if (drillMulButton) {
      toggleDrillMul(SB.game.run());
      return;
    }
    if (d.skydrill) {
      toggleSkydrill(SB.game.run());
      return;
    }
    if (d.geek) {
      toggleGeek(SB.game.run());
      return;
    }
    /* ERA10（2026-10-20）：欧罗巴冰面发射场制造模式切换（太阳帆 ⇄ 戴森球节点）。
     * 闸门 = 建成发射场且完成《绝热材料》（与 render-pane-village 的按钮显示条件同源）。
     * 只改 s.launchMode 一个字段，结算在 economy-tick 2f 读——切换的下一 tick 生效。 */
    /* 模式按钮内含文字/交换图标 span；从子元素点击时要沿 DOM 找回委托按钮。 */
    var launchModeButton = d.launchMode !== undefined
      ? t : (t.closest && t.closest('button[data-launch-mode]'));
    if (launchModeButton) {
      toggleLaunchMode(SB.game.run());
      return;
    }
    /* ERA11 恒星锻炉（2026-11-24）：太阳星环暗物质档开关，复用 .btn.tog（同暖石/天穹钻机）。
     * 只翻转 s.solarRingOn 一个字段；真正的产出/停 θ 判据在 economy.solarRingDarkFlowing，
     * 下一 tick 生效。按钮在 render-pane-village 只在装了锻炉且有星环等级时出现，这里再守一道防改档。 */
    if (d.solarRing !== undefined) {
      toggleSolarRing(SB.game.run());
      return;
    }
    /* 三座发射场分别「开几级」：停用数只影响本场耗材、热液能与批次发射量，
     * 本场周期余数保留；全部停用时本场进度暂停。data-launch-dec 停一级，inc 开一级。 */
    if (d.launchInc || d.launchDec) {
      var _launchId = d.launchInc || d.launchDec;
      var _launchDef = SB.habitat && SB.habitat.buildingById ? SB.habitat.buildingById(_launchId) : null;
      if (!_launchDef || !_launchDef.launchpad) return;
      var _launchTotal = Math.max(0, Math.floor((s.lvl && s.lvl[_launchId]) || 0));
      s.launchStops = s.launchStops || {};
      var _launchStop = Math.max(0, Math.min(_launchTotal, Math.floor(s.launchStops[_launchId] || 0)));
      _launchStop += d.launchDec ? 1 : -1;
      _launchStop = Math.max(0, Math.min(_launchTotal, _launchStop));
      if (_launchStop !== (s.launchStops[_launchId] || 0)) {
        s.launchStops[_launchId] = _launchStop;
        var _launchRun = _launchTotal - _launchStop;
        activeBuildingLog(
          buildingName(_launchId), _launchRun, _launchTotal,
          'ui.unit.level_count',
          _launchRun === 0 ? 'ui.log.launch_site.stopped_note' : null
        );
        SB.game.markDirty(); SB.game.renderAll();
      }
      return;
    }
    if (d.companyClose) {
      /* data-company-close="kelp" ⇒ d.companyClose === 'kelp'：只解散这一家。 */
      if (SB.closeCompany && SB.closeCompany(SB.game.run(), d.companyClose)) {
        SB.game.markDirty(); SB.game.renderAll();
        var _closedCompanyName = (s.companyNames && s.companyNames[d.companyClose]) || d.companyClose;
        SB.game.log(tr('ui.log.company.closed', { companyName: _closedCompanyName }));
      }
      return;
    }
    if (d.companyRebuild) {
      /* data-company-rebuild="coral" ⇒ d.companyRebuild === 'coral'：只重建这一家。 */
      if (SB.rebuildCompany && SB.rebuildCompany(SB.game.run(), d.companyRebuild)) {
        SB.game.markDirty(); SB.game.renderAll();
        var _rebuiltCompanyName = (s.companyNames && s.companyNames[d.companyRebuild]) || d.companyRebuild;
        SB.game.log(tr('ui.log.company.rebuilt', { companyName: _rebuiltCompanyName }));
      }
      return;
    }
    /* 自动研究拨动开关（2026-11-01 从轮回商店挪到科技页 / 市政页）。
     * ⚠️ 按钮内部是 .sw-track / .sw-knob 两层 span，玩家实际点到的是它们 ⇒ 必须从
     *   e.target 往上 closest 回 [data-auto-research]；直读 t.dataset 会像 data-perk
     *   那样「看着能点、点了毫无反应」（同一个坑，见下方 perkBtn 的注释）。
     * 锁定态（未买轮回天赋）是 span[data-auto-locked]，点它只给一句去哪解锁的话。 */
    var autoBtn = d.autoResearch !== undefined
      ? t
      : (t.closest ? t.closest('[data-auto-research]') : null);
    if (autoBtn && autoBtn.dataset && autoBtn.dataset.autoResearch) {
      var autoKind = autoBtn.dataset.autoResearch;
      var autoState = SB.prestige.toggleAutoResearch(autoKind);
      if (autoState !== null) {
        SB.game.markDirty(); SB.game.renderAll();
        SB.game.log(tr('ui.log.auto_research.toggled', {
          researchType: tr(autoKind === 'tech' ? 'ui.research.type.technology' : 'ui.research.type.civics'),
          automationState: tr(autoState ? 'ui.state.enabled' : 'ui.state.disabled')
        }));
      }
      return;
    }
    var autoLock = (t.closest && d.autoLocked === undefined)
      ? t.closest('[data-auto-locked]') : null;
    if (autoLock && autoLock.dataset && autoLock.dataset.autoLocked) {
      var lockTech = autoLock.dataset.autoLocked === 'tech';
      SB.game.log(tr('ui.log.auto_research.locked', {
        researchType: tr(lockTech ? 'ui.research.type.technology' : 'ui.research.type.civics'),
        perkName: tr(lockTech ? 'prestige.perk.auto_study.name' : 'prestige.perk.auto_civic.name'),
        perkBranch: tr(lockTech ? 'ui.prestige.tree.visionaries.name' : 'ui.prestige.tree.political_economy.name'),
        prestigePointCost: 20
      }));
      return;
    }
    /* 天赋节点（轮回树 data-perk / 星空树 data-star-perk，2026-10-24 修）。
     * 【症状】节点明明显示「可以点亮」、金色边框，点下去**毫无反应**（不报错、不扣点）。
     * 【根因】talentTreeMarkup 把 data-perk 挂在 `<button class="talent-node-button">` 上，
     *   而按钮内部叠着两层 `<span>`：`.talent-node-glyph`（CSS `width:100%;height:100%`，
     *   把整块图标盖满）与 `.talent-node-rank`（右上角角标）。玩家**实际点到的是 span**，
     *   于是上面 `var d = t.dataset`（t 就是 e.target）里根本没有 perk 键 ⇒ 整条 if 链
     *   没有一处命中，静默落到函数末尾。
     * 【为什么之前没抓到】e2e 只断言 `data-perk="id"` 出现在 HTML 里，**从不模拟点击**。
     * 【修法】与同文件 [data-era] / [data-slot] 一样，从 target 往上 closest 回按钮；
     *   ⚠️ 别退回直读 dataset —— 那是这条 bug 的原形状。
     *   轻量测试 DOM 没实现 closest，故此处分两支（与 22-25 行同一写法）。 */
    var perkBtn = (d.perk !== undefined || d.starPerk !== undefined)
      ? t
      : (t.closest ? t.closest('[data-perk],[data-star-perk]') : null);
    if (perkBtn && perkBtn.dataset) {
      var perkId = perkBtn.dataset.perk, starPerkId = perkBtn.dataset.starPerk;
      /* 2026-11-25：详情弹窗受设置开关控制（SB.uiPrefs.perkDetailPopupsEnabled，默认开）。
       * 开 → 点节点看详情（满级/等前置/积分不足也能看），购买移进气泡；
       * 关 → 完整回到 Ver1.4.0 前行为：点节点一击购买，按钮由渲染层按同样开关灰掉。
       * ⚠️ 开关只在这里和渲染层读，弹窗内 [data-*-perk-buy] 始终是唯一购买入口的另一条路。 */
      var detailPopups = (!SB.uiPrefs || SB.uiPrefs.perkDetailPopupsEnabled());
      if (detailPopups && starPerkId !== undefined && SB.ui.render && SB.ui.render.showStarPerkInfo) {
        SB.ui.render.showStarPerkInfo(starPerkId, perkBtn);
        return;
      }
      if (detailPopups && perkId !== undefined && SB.ui.render && SB.ui.render.showTidePerkInfo) {
        SB.ui.render.showTidePerkInfo(perkId, perkBtn);
        return;
      }
      /* 关掉开关后的直买路径：星屑走 buyStarPerk、轮回点走 buyPerk，与 Ver1.4.0 前逐字一致。 */
      if (starPerkId !== undefined && SB.prestige.buyStarPerk(starPerkId)) {
        SB.game.markDirty(); SB.game.renderAll();
      }
      if (perkId !== undefined && SB.prestige.buyPerk(perkId)) {
        SB.game.markDirty(); SB.game.renderAll();
      }
      return;
    }
    /* 详情气泡里的「点亮 · ✧N」：唯一真正扣星屑的入口，仍走同一个 buyStarPerk。 */
    if (d.starPerkBuy !== undefined) {
      if (SB.prestige.buyStarPerk(d.starPerkBuy)) {
        SB.ui.render.hideModal();
        SB.game.markDirty(); SB.game.renderAll();
      }
      return;
    }
    /* 轮回点详情气泡里的「点亮 · ✧N」：唯一扣轮回点的入口，与旧节点按钮共用 buyPerk。 */
    if (d.tidePerkBuy !== undefined) {
      if (SB.prestige.buyPerk(d.tidePerkBuy)) {
        SB.ui.render.hideModal();
        SB.game.markDirty(); SB.game.renderAll();
      }
      return;
    }
    if (d.starExchange) {
      /* 档位只从视图态读一次；实际成交笔数由 prestige 层按各自方向的余额钳制，
       * 不从 DOM 上的 data-* 读（防伪造 / 防余额已变时扣错）。 */
      var exWant = SB.ui.render.exchangeStep();
      var exchanged = d.starExchange === 'tide-to-stardust'
        ? SB.prestige.exchangeTideForStardust(exWant)
        : d.starExchange === 'stardust-to-tide' ? SB.prestige.exchangeStardustForTide(exWant) : 0;
      if (exchanged > 0) { SB.game.markDirty(); SB.game.renderAll(); }
      return;
    }
    if (d.challengeRelease) {
      /* 一次性解除本轮挑战限制（2026-11-03）：破壳后限制不再自动消失，由玩家自己决定何时撤。
       * 不可逆 —— release 内部置 challengeReleased，之后 active() 再也不返回本局挑战。
       * 挑战页这一处是破壳结果面板之外**唯一**的解除入口，别删。 */
      if (SB.challenges && SB.challenges.release && SB.challenges.release(SB.game.run())) {
        SB.game.markDirty(); SB.game.renderAll();
      }
      return;
    }
    if (d.challengeAbandon) {
      /* 主动结束进行中的飞升挑战（2026-11-29）：prepareAbandon 负责二次确认，
       * 裸点不会直接清账。abandon 内部清 meta 账本 + 本局挑战态，留在本局继续玩。 */
      if (SB.challenges && SB.challenges.prepareAbandon(d.challengeAbandon)) return;
      return;
    }
    if (d.challengeStart) {
      if (SB.challenges && SB.challenges.prepareStart(d.challengeStart)) return;
      return;
    }
    if (d.gather) {
      /* 手动采集两条线（2026-09-26 用户要求开局两种资源都点得到）：
       *   藻食 1/次 —— 猫国 Gather catnip 的对应物；
       *   珊瑚 0.1/次 —— 只有职业产出的 1/5。这个落差是刻意的：它的作用是
       *     **开局那几十秒别让玩家对材料线完全没操作**，而不是让点珊瑚成为 Substitute
       *     职业。若把它抬到与职业同量级，珊瑚匠（UNIT.coral 0.5/s）就白设了，
       *     材料线从「雇人」退化成「手速」。参见 config.js 的 GATHER。
       * 走 addRes 而不是直接改 s.res：受仓储上限约束，也不会绕过累计台账（got）。 */
      /* ⚠️ GATHER 挂在 SB 顶层（config.js 里是 NS.GATHER，不在 CFG 里），
       *   写成 SB.CFG.GATHER 会永远取到兜底值 1 —— 珊瑚那颗按钮实际按 1 在给，
       *   数字看着对、手感全错，而且没有任何断言会红（e2e 这条断言现在直接读
       *   SB.GATHER，把两边焊在一起）。 */
      var amt = (SB.GATHER ? SB.GATHER[d.gather] : 1) || 0;
      SB.economy.addRes(s, d.gather, amt);
      SB.game.markDirty(); SB.game.renderAll();
      SB.game.pumpTech(s, emit);   // 「累计产出」是几条尤里卡的条件
      return;
    }
    if (d.jobmax) {
      /* 一键最大：把所有闲置族民塞进该职业（受 jobUnlocked 门控）。 */
      if (SB.folk.assignMax(s, d.jobmax)) {
        SB.game.markDirty(); SB.game.renderAll();
      }
      SB.game.pumpTech(s, emit);   // job 类条件（几个学者 / 几个匠人）
      return;
    }
    if (d.jobmin) {
      /* 一键最小：把该职业清零（退回闲置）。 */
      if (SB.folk.assignMin(s, d.jobmin)) {
        SB.game.markDirty(); SB.game.renderAll();
      }
      SB.game.pumpTech(s, emit);
      return;
    }
    /* ---- 市政（2026-09-27）----
     * ⚠️ 三类动作之后都**不**补 pumpTech：市政的鼓舞条件是「建成工坊」「掌握海潮占卜」
     *    这类，它们只由建造 / 研究改变，而这两处已经各自补跑过了。
     *    反过来，**必须**补一次市政泵（pumpCivic）：研究《法典》会顺带派出政体、
     *    装填政策卡会改写产出 —— 面板上的政体块与速率就是那一帧起才对得上的。 */
    if (d.civic) {
      if (SB.civic.research(s, d.civic, emit)) {
        SB.game.markDirty(); SB.game.renderAll();
      }
      SB.game.pumpCivic(s, emit);
      return;
    }
    /* 政策卡「卸下」：点槽格里的「卸下」按钮（data-remove = 槽号，仅槽里有卡时出现）。
     * ⚠️ 必须在 slotBox 分支之前拦截——卸下按钮是槽格 <div data-slot> 的子元素，
     *   点它会被 t.closest('[data-slot]') 一并命中，不先拦就会走成「装卡」逻辑。
     * 费用按当前模型由 removeCard → setCardAt 在卸下时扣（装填免费、卸下收费）。 */
    if (d.remove !== undefined && d.remove !== null && d.remove !== '') {
      var _rSlot = +d.remove;
      if (SB.civic.removeCard(s, _rSlot, emit)) {
        SB.game.markDirty(); SB.game.renderAll();
      } else {
        var _rWhy = SB.civic.cardBlocked(s, null, _rSlot);
        var _removeCardId = s.cards && s.cards[_rSlot];
        if (!_removeCardId) {
          SB.game.log(tr('ui.log.policy_card.remove_failed.empty_slot'));
        } else {
          var _removePolicy = null;
          var _policies = SB.POLICIES || [];
          for (var _pi = 0; _pi < _policies.length; _pi++) {
            if (_policies[_pi] && _policies[_pi].id === _removeCardId) { _removePolicy = _policies[_pi]; break; }
          }
          if (_removePolicy && _removePolicy.locked) {
            var _removeCardName = tr('policy.card.end_of_prestige.name');
            SB.game.log(tr('ui.policy_card.remove.locked', { cardName: _removeCardName }));
          } else {
            var _removeCost = SB.civic.cardCost(s);
            var _removeCurrent = Math.floor((s.res && s.res.culture) || 0);
            if (_removeCost > _removeCurrent && !(s.cardFreeRemoves > 0)) {
              SB.game.log(tr('ui.policy_card.remove.insufficient_civic_points', {
                cost: _removeCost,
                current: _removeCurrent,
                freeRemovals: s.cardFreeRemoves || 0
              }));
            } else {
              SB.game.log(tr('ui.policy_card.remove_failed.generic'));
            }
          }
        }
      }
      SB.game.pumpCivic(s, emit);
      return;
    }
    /* 政策卡「点卡→点槽」两步选位（2026-10-13）：先点池里一张卡（d.card → 选中/取消），
     * 再点高亮的卡槽（data-slot）把 armed 卡装入该格（setCard 的 slot 参数走手动选槽）。
     * 类型不对或越界 ⇒ setCard 拒绝（返回 false），提示换个槽；已装在别的槽里也拒绝（不搬槽）。 */
    var slotBox = t.closest && t.closest('[data-slot]');
    if (slotBox && slotBox.dataset && slotBox.dataset.slot !== undefined) {
      var _cid = SB.ui.render.armedCard();
      if (_cid) {
        if (SB.civic.setCard(s, _cid, emit, +slotBox.dataset.slot)) {
          SB.ui.render.disarmCard();
          SB.game.markDirty(); SB.game.renderAll();
        } else {
          SB.game.log(tr('ui.policy_card.install.rejected'));
        }
      } else {
        /* 2026-10-27 用户要求：**没选中卡时点槽** → 直接弹出「能装进这个槽的卡」，
         * 点一张卡片立刻装上，省掉「先在池子里翻卡再回头点槽」那一步。
         * 两步法完全保留：已 armedCard 时走上面那条直接装（老习惯与回归断言都靠它）。 */
        if (SB.ui.render && SB.ui.render.openPolicyPicker) SB.ui.render.openPolicyPicker(+slotBox.dataset.slot);
        else SB.game.log(tr('ui.policy_card.install.select_first'));
      }
      SB.game.pumpCivic(s, emit);
      return;
    }
    if (d.card) {
      /* 2026-10-13 两步选位：点卡 = 选中/取消选中（render 模块级 armedCard），
       * 真正落槽由点高亮槽触发；再点同一张卡 = 取消选中。 */
      var _armedNow = SB.ui.render.armedCard();
      if (_armedNow === d.card) SB.ui.render.disarmCard();
      else SB.ui.render.armCard(d.card);
      SB.game.renderAll();
      return;
    }
    var govAction = t.closest && t.closest('[data-gov]');
    if (!govAction && d.gov) govAction = t;
    if (govAction) {
      var govId = (govAction.dataset || {}).gov;
      if (SB.civic.setGov(s, govId, emit)) {
        SB.ui.render.hideModal();
        SB.game.markDirty(); SB.game.renderAll();
      } else {
        /* 2026-10-14：换政体失败（没解锁 / 市政点不够）时给一句理由，
         * 否则按钮静默无反应，玩家以为「政体没法改」却不知是差市政点。 */
        var _gw = SB.civic.govBlocked(s, govId);
        if (_gw) {
          if (govId !== 'tribe' && SB.challenges && SB.challenges.governmentLocked && SB.challenges.governmentLocked(s)) {
            SB.game.log(tr('ui.log.government.change_failed.challenge_locked'));
          } else if (SB.civic.govOwned && !SB.civic.govOwned(s, govId)) {
            SB.game.log(tr('ui.log.government.change_failed.locked'));
          } else {
            var _govCost = SB.civic.govCost(s);
            var _govCurrent = Math.floor((s.res && s.res.culture) || 0);
            if (_govCost > 0 && (s.res.culture || 0) < _govCost) {
              SB.game.log(tr('ui.log.government.change_failed.insufficient_civic_points', {
                cost: _govCost,
                current: _govCurrent
              }));
            } else {
              SB.game.log(tr('ui.log.government.change_failed.generic'));
            }
          }
        }
      }
      SB.game.pumpCivic(s, emit);
      return;
    }
    /* 点击时间事件：拾取当前活动事件（天壳震动 / 深海火喷泉 / 信仰显圣 / 潮信石）。
     * data-omen 只在 #omen 横幅里出现，与上面各动作互不相干。 */
    if (d.omen) {
      if (SB.events && SB.events.claim(s, emit)) { SB.game.markDirty(); SB.game.renderAll(); }
      return;
    }
  }

  /* 暖石开关（保温法）。**只记账，不结算**——烧多少由 economy.tick 每个 tick 自己算，
   * 因为它得跟季节、跟库存、跟那个 dt 放在一起才算得对。这里拨了之后顶栏立刻变，
   * 但真正生效要等下一次 tick，这是对的：开关不该有「半个 tick」的效果。
   * ⚠️ 用 fire 的 dataset 传值，不走 change 事件：
   *    它是按钮不是 checkbox，玩家点的是「开/关」而不是某一瞬间的状态。 */
  function toggleWarm(s) {
    if (!s || !(s.techs && s.techs.thermal)) return false;
    s.warmOn = !s.warmOn;
    SB.game.markDirty(); SB.game.renderAll();
    SB.game.log(tr(s.warmOn ? 'ui.log.warmstone.enabled' : 'ui.log.warmstone.disabled'));
    return true;
  }

  /* ── 天穹钻机启动 / 停机（2026-10-07 用户：钻机造好之后加个启动按钮）────────
   * 闸门 = 奇观已建成（与 renderDrill 的显示条件同源：没建成这按钮根本不出现在页面上，
   * 这里再判一道防直达调用）。停摆（缺料）不回拨开关——补料后自动续转。 */
  function toggleSkydrill(s) {
    if (!s || !SB.wonder || !SB.wonder.owned(s).wonder_skydrill || SB.wonder.skydrillPostBreak(s)) return false;
    s.skydrillOn = !s.skydrillOn;
    /* 从「停」拨到「开」的瞬间清一下停摆位：上一轮停摆的提示已经过时，
     * 下一 tick tickShell 会按真实供需重新落位。 */
    if (s.skydrillOn) s.skydrillStarved = false;
    SB.game.markDirty(); SB.game.renderAll();
    SB.game.log(tr(s.skydrillOn ? 'ui.wonder.skydrill.started' : 'ui.wonder.skydrill.stopped'));
    return true;
  }

  /* ── 天元突破：天穹钻机钻头倍率 1× ⇄ 2×（2026-11-05）────────────────────
   * 闸门只认「本局已点亮天赋」（s.perk.drillOverdrive > 0）：倍率是**玩家设置**，
   * 不是机器动作，所以不像 toggleSkydrill 那样要求奇观已建成（没建成时按钮本就不上屏）。
   * ⚠️ 档位写 meta.skydrillMul（跨周目保留），绝不写 s.perk —— 后者会被
   *    syncDerivedPerks 按 meta 账本整表覆盖，存进去读一次档就丢。
   * ⚠️ 引擎侧只从 SB.shell.skydrillMul(s) 读，这里不直接改任何速率常量。 */
  function toggleDrillMul(s) {
    if (!s || !s.perk || !(s.perk.drillOverdrive > 0)) return false;
    var m = (SB.game && SB.game.meta) ? SB.game.meta() : null;
    if (!m) return false;
    var max = Number(SB.CFG.SKYDRILL_OVERDRIVE_MUL) || 2;
    m.skydrillMul = m.skydrillMul === max ? 1 : max;
    SB.state.saveMeta(m);
    SB.game.markDirty(); SB.game.renderAll();
    var _drillMul = Math.max(1, Number(m.skydrillMul) || 1);
    SB.game.log(tr('ui.log.skydrill.overdrive.changed', {
      multiplier: _drillMul,
      drillUseRate: SB.CFG.SKYDRILL_DRILL * _drillMul,
      shellBreakRate: SB.CFG.SKYDRILL_RATE * _drillMul
    }));
    return m.skydrillMul;
  }

  /* ── 星球重构机 G.E.E.K 启动 / 停机（ERA9 · 生态重塑解锁奇观，2026-10-19 实装）──
   * 闸门 = 奇观已建成（与 renderGeek 的显示条件同源：没建成这按钮不出现在页面上，这里再判一道防直达调用）。
   * 停摆（缺料）不回拨开关——补料后自动续转。运行态不加幸福度 −1（用户拍板）。 */
  function toggleGeek(s) {
    if (!s || !SB.wonder || !SB.wonder.owned(s).wonder_geek) return false;
    if (!s.geek) s.geek = { geekOn: false };
    s.geek.geekOn = !s.geek.geekOn;
    /* 从「停」拨到「开」的瞬间清一下停摆位：下一 tick tickShell 会按真实供需重新落位。 */
    if (s.geek.geekOn) s.geekStarved = false;
    SB.game.markDirty(); SB.game.renderAll();
    SB.game.log(tr(s.geek.geekOn ? 'ui.wonder.geek.started' : 'ui.wonder.geek.stopped'));
    return true;
  }

  /* ── ERA10（2026-10-20）：欧罗巴冰面发射场制造模式切换 ──────────────
   * 用户 ERA10 表「绝热材料」解锁1。闸门 = 发射场已建成（lv>0）且完成《绝热材料》
   * （与 render-pane-village 的 elBtn 显示条件、economy-tick 2f 的 _nodeMode 三处同源）。
   * 翻转 s.launchMode，并清零三座发射场两种模式的周期余数，避免切换后接续旧进度。 */
  function toggleLaunchMode(s) {
    /* ERA10 市政（2026-10-20）：判据从 s.lvl.europa_launch>0 换成 launchLvl>0——
     * 泰拉/瑞亚星发射场建好后同一个钮也生效（三座共用 s.launchMode，同一套制造体系）。 */
    if (!s || !(SB.economy && SB.economy.launchLvl && SB.economy.launchLvl(s) > 0)) return false;
    if (!(s.techs && s.techs.adiabatic)) return false;
    /* ERA11（2026-11-24 用户拍板顺序）：复用同一个单钮，双态翻转扩成三态循环
     *   sail → node → probe → sail。「下一档」与按钮文案共用 economy.launchNextMode，
     *   两处绝不各写一份（三处同源铁律）。 */
    var next = SB.economy.launchNextMode ? SB.economy.launchNextMode(s)
      : (s.launchMode === 'sail' ? 'node' : 'sail');
    s.launchMode = next;
    if (SB.economy.resetLaunchProcs) SB.economy.resetLaunchProcs(s);
    SB.game.markDirty(); SB.game.renderAll();
    var _launchMaterial = SB.economy.launchMaterialPer ? SB.economy.launchMaterialPer(s) : {};
    var _launchHydro = SB.economy.launchHydroPer ? SB.economy.launchHydroPer(s) : 4;
    var _launchParams = {
      uraniumRate: _launchMaterial.uranium || 0,
      strongPropellantRate: _launchMaterial.strongProp || 0,
      adaptiveFilmRate: _launchMaterial.thinafilm || 0,
      titaniumAlloyRate: _launchMaterial.tiplate || 0,
      hydrothermalRate: _launchHydro,
      cycleSeconds: SB.economy.launchCycleOf ? SB.economy.launchCycleOf(s) : 10
    };
    SB.game.log(tr(next === 'probe' ? 'ui.log.launch_mode.probe'
      : next === 'node' ? 'ui.log.launch_mode.dyson_node'
      : 'ui.log.launch_mode.solar_sail', _launchParams));
    return true;
  }

  /* ── ERA11 恒星锻炉：太阳星环暗物质档开关 ──────────────────────────
   * 门控与 render-pane-village 的按钮显示条件、economy.solarRingDarkActive 三件套同源：
   * 必须装了 upg_stellar_forge 且有太阳星环等级。只翻转 s.solarRingOn，不碰 hot 路径。
   * ⚠️ 缺料退回 θ 的判据在 economy.solarRingDarkFlowing，这里不重复算；下一 tick 自动生效。 */
  function toggleSolarRing(s) {
    if (!s || !(s.upgrades && s.upgrades.upg_stellar_forge)) return false;
    if (!((s.lvl && s.lvl.solar_ring || 0) > 0)) return false;
    s.solarRingOn = !s.solarRingOn;
    SB.game.markDirty(); SB.game.renderAll();
    SB.game.log(tr(s.solarRingOn
      ? 'ui.log.solar_ring.dark.started'
      : 'ui.log.solar_ring.dark.stopped', null,
      s.solarRingOn ? '太阳星环已切换到暗物质档。' : '太阳星环已切回原 θ 产出。'));
    return true;
  }

  /* ── 长卷横向拖动 ──────────────────────────────────────────────────
   * 长卷是 overflow-x:auto 的横滚容器：手机上手指滑是原生滚动（有惯性、能回弹，
   * 别自己造一个更差的），但**桌面鼠标按住左键是拖不动的**（只有 shift+滚轮能横滚），
   * 所以这里只补「指针拖动」这一条路。
   * ⚠️ 三个坑：
   *   ① 监听只能挂在 **document** 上做委托 —— .techscroll 每次重画都被换成一个新元素，
   *      挂在容器上会随着第一次重画一起失效（不报错、只是拖不动了）。
   *   ② 触屏（pointerType === 'touch'）**故意不接管**：原生滚动的手感比手写的好，
   *      接管只会把它变成一次卡顿的自定义滚动。
   *   ③ 位移不足 DRAG_MIN 时一律不算拖动，否则「按在节点上想点它」会被判成拖。 */
  var DRAG_MIN = 5;
  var dragState = null, dragMoved = false;

  function onPointerDown(e) {
    var t = e.target;
    folkControlPointerActive = !!(t && t.closest && t.closest('#pane-folk .folk-job-controls button'));
    /* 武装墙钟兜底（见文件头 FOLK_POINTER_GUARD_MS 那条注）：只有真的按在岗位按钮上才武装。 */
    folkControlPointerDeadline = folkControlPointerActive ? (Date.now() + FOLK_POINTER_GUARD_MS) : 0;
    /* 每次新指针操作都清掉上次树图拖动标记。触屏不接管拖动，但仍要清标记；
     * 否则上一次拖出页面且没有合成 click 时，后续触屏点击会被 onClick 当成拖动吞掉。 */
    dragMoved = false;
    folkControlPointerGeneration++;
    if (e.pointerType === 'touch') return;              // 触屏交给原生滚动
    if (e.button != null && e.button !== 0) return;     // 只接左键
    if (!t || !t.closest || !t.closest('.techscroll')) return;
    /* ⚠️ 容器从 closest 拿到就直接用，**不要再按 id 去 document 里取**
     *    （2026-09-27 市政树改成横卷之后踩到：市政 canvas 也带 .techscroll 类，
     *     但它的 id 是 civicScroll；按 id 取会拿到 techScroll 那个已游离的元素，
     *     于是「拖市政树」改的是科技树的滚动位置 —— 不报错，只是拖了动的是另一张图）。 */
    var box = t.closest('.techscroll');
    dragState = { x: e.clientX, box: box, left: (box ? box.scrollLeft : 0) || 0 };
    if (e.preventDefault) e.preventDefault();            // 别变成拖选文字
  }

  function onPointerMove(e) {
    if (!dragState) return;
    var dx = e.clientX - dragState.x;
    if (!dragMoved && Math.abs(dx) < DRAG_MIN) return;
    dragMoved = true;
    /* ⚠️ 容器**每次现取**：重画会把容器换成新元素，存下来的那个已经游离了
     *    （游离元素上的 scrollLeft 写入不报错，只是动的是一张看不见的图）。
     *    先在按下那次解析的结果上试，取不到再从当前 target 解析（拖动途中面板可能重画）。 */
    var box = dragState.box;
    if ((!box || !box.isConnected) && e.target && e.target.closest) {
      box = e.target.closest('.techscroll');
      dragState.box = box;
    }
    if (box) box.scrollLeft = dragState.left - dx;
    if (e.preventDefault) e.preventDefault();   // 拖过的地方别顺手选上文字
  }

  function onPointerUp() {
    dragState = null;
    /* 若 pointercancel 或浏览器没有合成 click，下一任务也要解除保护。延迟到当前输入序列结束，
     * 让 pointerup 与 click 之间排队的定时重画仍暂缓替换岗位按钮。 */
    if (folkControlPointerActive) {
      var generation = folkControlPointerGeneration;
      root.setTimeout(function () {
        if (generation === folkControlPointerGeneration) {
          folkControlPointerActive = false;
          folkControlPointerDeadline = 0;
        }
      }, 120);
    }
  }

  /* ⚠️ 读侧自愈（2026-10-31）：renderPanes 每 2 秒读一次这个函数，所以把兜底放在**读侧**
   *   就够了，不需要额外定时器。超时即清标志并让 generation 前进一步 ——
   *   前进一步是为了让 `onPointerUp` 里那个 120ms 的 setDelay 回调失效（它带 generation 校验），
   *   避免它按旧代次又清一次、把新一次按压的保护误撤掉。 */
  function isFolkControlPointerActive() {
    if (folkControlPointerActive && folkControlPointerDeadline && Date.now() > folkControlPointerDeadline) {
      folkControlPointerActive = false;
      folkControlPointerDeadline = 0;
      folkControlPointerGeneration++;
    }
    return folkControlPointerActive;
  }

  function onChange(e) {
    var t = e.target || {};
    /* 宗教命名框（2026-09-29）：data-religion 的 input 在 blur/回车（change 事件）时写回名字。
     * ⚠️ 只写不重建：renderReligion 用 gate 签名节流，改名不触发重画 ⇒ 输入框焦点/内容不动。 */
    if (t.dataset && t.dataset.religion !== undefined) {
      var s = run(); if (!s) return;
      /* ERA9 虚境信仰卡装填后信仰名锁死（覆盖并锁死），禁写回玩家自定义名。 */
      if (SB.civic && SB.civic.faithNameLocked && SB.civic.faithNameLocked(s)) return;
      s.religionName = (t.value || '').slice(0, 16);
      SB.game.markDirty();
      SB.game.maybeReligionPopup(s);   // 写入第一个名字 = 建立宗教 ⇒ 播「轮回」弹窗
      SB.game.renderAll();
    }
    /* 聚落命名框（2026-10-17 · ERA6+）：data-habitat 的 input 在 blur/回车（change 事件）时写回名字。
     * ⚠️ 只写不重建：renderHabitatName 用签名节流，改名不触发重画 ⇒ 输入框焦点/内容不动。
     *   本轮回有效，轮回重置（freshRun 把 habitatName 归 ''）。 */
    if (t.dataset && t.dataset.habitat !== undefined) {
      var s2 = run(); if (!s2) return;
      s2.habitatName = (t.value || '').slice(0, 16);
      SB.game.markDirty();
      SB.game.renderAll();
    }
  }

  function boot() {
    document.addEventListener('click', onClick);
    document.addEventListener('change', onChange);
    /* iOS Safari 的 :active 只在 document 上存在 touchstart 监听时才会在触屏按下时生效；
     * 主文档此前一个 touchstart 监听都没有 ⇒ 全部 .btn 的按压反馈（含纪元皮肤下沉）在
     * iOS 上整条失效——这就是「手机端点击没反馈」的根因之一。空函数 + passive：
     * 零开销、不拦截滚动、不影响点击（2026-10-25）。 */
    document.addEventListener('touchstart', function () {}, { passive: true });
    /* 拖动：pointerup / pointercancel 只是收尾，pointermove 必须也挂在 document 上 ——
     * 玩家常把指针拖出容器再松手，只听容器的就收不到结尾，dragMoved 会卡在 true。 */
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('pointermove', onPointerMove);
    document.addEventListener('pointerup', onPointerUp);
    document.addEventListener('pointercancel', onPointerUp);
    /* 关闭类按钮走普通 click → onClick 的 `d.modalClose` 分支（已上提到 S 判空之前，
     * 见第 81 行纪律注释）。2026-10-28 测试包曾在这里加过 `TEST_CLOSE_ON_POINTERDOWN`
     * 的「按下即关」捕获监听，随测试开关一并摘除：一是没有真机证据表明 iOS 真的丢 click，
     * 二是「按下就关」在玩家手指按偏又拖走时会误关面板。 */
  }

  SB.ui = SB.ui || {};
  SB.ui.input = {
    /* ⚠️ 2026-10-21 修复：导出表里曾残留 toggleIndRobot —— 工业机器人已从「全局开关 indRobotOn」
     *   重构为「按建筑停用数 workshopStop + industrialRobotOutputMul」（economy.js:1225/1230），
     *   函数本体已删、导出却还引用 ⇒ IIFE 末尾 ReferenceError ⇒ SB.ui.input 整块没赋上值 ⇒
     *   main.js:10 `SB.ui.input.boot()` 跟着崩 ⇒ 页面只剩空壳（资源/巢穴面板全空）。 */
    boot: boot, toggleSkydrill: toggleSkydrill, toggleDrillMul: toggleDrillMul, toggleGeek: toggleGeek,
    toggleLaunchMode: toggleLaunchMode, toggleSolarRing: toggleSolarRing,
    isFolkControlPointerActive: isFolkControlPointerActive
  };
})(typeof window !== 'undefined' ? window : globalThis);
