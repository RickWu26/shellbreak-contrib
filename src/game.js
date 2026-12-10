/* 天壳 / SHELLBREAK — 核心协调层
 * 唯一持有 S（周目状态）与 meta（跨周目状态）的模块。
 * 其它模块一律通过 SB.game.run() / SB.game.meta() 取状态，并由本层负责渲染调度。
 */
(function (root) {
  'use strict';
  var SB = root.SB || (root.SB = {});
  var CFG = SB.CFG;

  var S = null;
  var meta = SB.state.loadMeta();
  var suppressExitSave = false;
  var bootUiReady = false;
  var speed = 1;
  var tab = 'village';
  var dirty = true;
  var LOG_MAX = 40, logLines = [];

  function run() { return S; }
  function state() { return meta; }
  /* 首座轨道卫星后，星屑商店作为跨周目入口永久开放；不依赖当前周目还保有卫星。 */
  function stardustShopUnlocked() {
    if (meta && meta.stardustShopUnlocked) return true;
    if (S && S.lvl && S.lvl.satellite >= 1) {
      meta.stardustShopUnlocked = true;
      SB.state.saveMeta(meta);
      return true;
    }
    return false;
  }
  function unlockStardustShop() {
    if (meta && !meta.stardustShopUnlocked) {
      meta.stardustShopUnlocked = true;
      SB.state.saveMeta(meta);
      dirty = true;
    }
    return !!(meta && meta.stardustShopUnlocked);
  }
  function getTab() { return tab; }
  /* 省电（2026-11-24）：挂机无操作超过 UI_IDLE_MS 就暂停所有装饰动画。
   * 判据收在一处：当前页签 + 页面可见性 + 玩家是否挂机。只发 UI 信号
   * （html 的 ui-idle 类 / 星图 iframe 的 active 消息），不读写任何游戏状态字段，
   * 不触发 dirty 与存档；经济推进、离线补算、排行榜上报一概不受影响。 */
  var UI_IDLE_MS = 120000;
  var uiIdle = false;
  var uiIdleTimer = 0;
  function syncMotion() {
    var html = document && document.documentElement;
    if (html && html.classList) html.classList.toggle('ui-idle', !!uiIdle);
    if (SB.ui.background && SB.ui.background.setIdle) SB.ui.background.setIdle(uiIdle);
    if (SB.ui.renderParts && SB.ui.renderParts.setStarMapActive)
      SB.ui.renderParts.setStarMapActive(getTab() === 'star-map' && !document.hidden && !uiIdle);
  }
  function markActive() {
    if (uiIdleTimer && root.clearTimeout) root.clearTimeout(uiIdleTimer);
    if (uiIdle) { uiIdle = false; syncMotion(); }
    if (!root.setTimeout) return;   /* 无计时器的假环境不启用 idle，保持与 setInterval 守卫同风格 */
    uiIdleTimer = root.setTimeout(function () {
      uiIdleTimer = 0;
      if (document.hidden) return;   /* 后台由 vis-hidden 负责，不叠两层 */
      uiIdle = true;
      syncMotion();
    }, UI_IDLE_MS);
  }
  function setTab(k) {
    /* 旧版 / 外部入口仍可能请求 star-dome；导向轮回商店内的星屑二级页签。 */
    if (k === 'star-dome') {
      if (!stardustShopUnlocked()) return;
      if (SB.ui.render && SB.ui.render.setMetaShopView) SB.ui.render.setMetaShopView('stardust');
      k = 'meta';
    }
    /* 科技面板的门（SB.tech.panelOpen 读结绳的尤里卡条件，见 tech.js）。
     * 这里与 render 的 tab onclick 是两道闸，同一件事写两遍是刻意的：
     * setTab 是公开 API，弹窗回调之类不经过 tab 的事件委托也能调到它。 */
    if (k === 'tech' && S && SB.tech && !SB.tech.panelOpen(S)) return;
    /* 工坊页的门是「建成工坊」这座建筑。与科技页同一套两道闸的写法，
     * 免得将来某条直达路径（比如工坊建造成功后的提示）绕过 tab onclick 把灰页签点亮。 */
    if (k === 'workshop' && S && !(S.lvl && S.lvl.workshop > 0)) return;
    /* 奇观页的门是「研究过石工」那项科技（用户要的「第一个就让石工解锁」）。
     * ⚠️ 与上面两道闸同理：就算页签已经因为灰态切换被点亮，直达路径也进不去。 */
    if (k === 'wonder' && S && !(S.techs && S.techs.masonry)) return;
    /* 局外商店页（meta 页）：首次合格轮回开放轮回点商店，首座卫星永久开放星屑商店。
     * 直达路径也必须经过同一门；挑战入口仍另行要求真实轮回解锁。 */
    if (k === 'meta' && !meta.shopUnlocked && !stardustShopUnlocked()) return;
    /* 帷幕页签（2026-11-17 晚新增）：门 = 已掀过幕（meta.veil）。与 render.js 的
     * tab onclick / syncTabLocks 是同一件事写三遍，理由同上面几道：直达路径也要过门。 */
    if (k === 'veil' && !(meta && meta.veil)) return;
    if (k === 'challenges' && !meta.shopUnlocked) return;
    /* 成就页签（2026-10-24 从「挑战与成就」拆出）：与挑战**同一道门**
     * （首次轮回开放），直达路径（弹窗/测试）也必须过它。 */
    if (k === 'achievements' && !meta.shopUnlocked) return;
    /* 信仰页的门 = 完成「神学」（与资源行/产出线的 gate 同源，走 resUnlocked 这一处定义）。
     * 与上面几道闸同一套写法：直达路径（弹窗/测试）走 setTab 也进不去。 */
    if (k === 'faith' && S && !(SB.economy && SB.economy.resUnlocked(S, 'faith'))) return;
    if (k === 'star-map' && S && !(S.shellOpened && S.shell <= 0)) return;
    /* 切走帷幕页时把页内视图退回大厅（不碰 DOM，只改视图状态）：
     * 下次点「帷幕」总是先看到三条路径，而不是上次停留的某个装配台。 */
    if (k !== 'veil' && SB.ui.veilHub && SB.ui.veilHub.leave) SB.ui.veilHub.leave();
    tab = k; dirty = true;
    var keys = SB.ui.render.PANE_KEYS;
    for (var i = 0; i < keys.length; i++) {
      var node = document.getElementById('pane-' + keys[i]);
      if (node) node.classList.toggle('hidden', keys[i] !== k);
    }
    /* ⚠️ 页签高亮也在这里同步。它原先**只**写在 tab 的 onclick 里，于是任何走
     *    setTab 的路径（最典型的是开门弹窗里那句「去看看」——它直接调 setTab('tech')）
     *    都只换了 pane，把高亮留在「巢穴」上：页签写着巢穴、底下画着科技。
     *    放在这里之后，onclick 那段就只剩「点了谁」这一件事，两边不再各记一份状态。
     *    （2026-09-26 写探针时撞见：截图里科技页是好的，页签却没亮。） */
    var tabs = document.querySelectorAll('.tab');
    for (i = 0; i < tabs.length; i++)
      tabs[i].classList.toggle('on', tabs[i].dataset.tab === k);
    render();
    /* 动画启停统一走 syncMotion（页签 / 前后台 / 挂机三态），只发 UI 信号，不碰存档。 */
    syncMotion();
  }
  function setSpeed(v) { speed = v; }
  /* 看广告加速倍率：玩家所选档位（speed）× 这个系数。广告时间银行（S.ad.ms）>0 且开关打开时 = MUL，否则 1。
   * 在线：loop() 里 loop.acc += elapsed*speed*adMul() 实现 2×。
   * 离线：drainCatchUp 对覆盖到的真实秒吃 adMul()（2×）并扣减银行，余额耗尽自动回落 1×；
   *    主循环里的银行扣减段用 !loop.job 守卫，离线不重复 nibble（见 loop 内注释）。
   * 与 config.js:51「墙钟真实时间，关游戏也在走」一致——银行离线也流逝，且离线对应时段按 2× 结算。 */
  function adMul() {
    return (S && S.ad && S.ad.on && S.ad.ms > 0) ? (SB.CFG.AD && SB.CFG.AD.MUL || 2) : 1;
  }
  /* 看完广告发奖：往时间银行累加 BOOST_MIN 分钟，封顶 BOOST_CAP_MIN；发完默认打开开关。
   * 这是「看一次广告 +30min 2×」的落地处，由 src/ad.js 的奖励回调调用。 */
  function grantAdBoost() {
    if (!S) return;
    if (!S.ad) S.ad = { ms: 0, on: true };
    var C = SB.CFG.AD || {};
    var cap = (C.BOOST_CAP_MIN || 360) * 60000;
    var add = (C.BOOST_MIN || 30) * 60000;
    S.ad.ms = Math.min(cap, S.ad.ms + add);
    S.ad.on = true;
    dirty = true; renderAll();
    log(gameText('game.ad_boost.granted.log', {
      boostMinutes: C.BOOST_MIN || 30,
      bankDuration: fmtDur(S.ad.ms / 1000)
    }, '看广告获得 {boostMinutes} 分钟 2× 加速（累计 {bankDuration}）。'));
  }
  /* 顶栏「2× 加速」开关：只切 S.ad.on，不碰余额。关着时余额冻结（不流逝），等于囤着以后用。 */
  function toggleAdBoost() {
    if (!S || !S.ad) return;
    S.ad.on = !S.ad.on;
    dirty = true; renderAll();
    var hasTime = S.ad.ms > 0;
    var toggleKey = S.ad.on
      ? (hasTime ? 'game.ad_boost.toggle.enabled.remaining.log' : 'game.ad_boost.toggle.enabled.empty.log')
      : (hasTime ? 'game.ad_boost.toggle.disabled.remaining.log' : 'game.ad_boost.toggle.disabled.empty.log');
    var toggleParams = hasTime ? { duration: fmtDur(S.ad.ms / 1000) } : null;
    var toggleFallback = S.ad.on
      ? (hasTime ? '2× 加速已开启（剩余 {duration}）。' : '2× 加速已开启（无剩余时间）。')
      : (hasTime ? '2× 加速已关闭（剩余 {duration}）。' : '2× 加速已关闭（无剩余时间）。');
    log(gameText(toggleKey, toggleParams, toggleFallback));
  }

  /* 「看广告 +1 轮回点」用的本地日期键（YYYY-M-D），跨天自动重置当日计数。 */
  function todayKey() {
    var d = new Date();
    return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate();
  }
  /* 取当日已看计数（跨天 / 旧档无键 ⇒ 重置）。直接复用 meta.adRebirth（跨周目保留，只按日期归零）。 */
  function adRebirthState(m) {
    var st = (m && m.adRebirth) || {};
    if (!st || typeof st !== 'object' || st.date !== todayKey()) st = { date: todayKey(), count: 0 };
    if (typeof st.count !== 'number' || st.count < 0) st.count = 0;
    return st;
  }
  /* 看完「+1 轮回点」广告发奖：meta.tide +1，且当日次数 +1 并落盘；达每日上限则拒发。
   * 与 grantAdBoost 同口径——只有 SB.ad.show 判定「看完」才调用，不看白送。
   * 每日上限 AD.REBIRTH_DAILY_MAX（10），按本地日期滑动窗口重置，不随倍速/离线变化。 */
  function grantRebirthAd() {
    if (!S) return false;
    var m = state();
    if (!m) return false;
    var max = (SB.CFG && SB.CFG.AD && SB.CFG.AD.REBIRTH_DAILY_MAX) || 10;
    var st = adRebirthState(m);
    if (st.count >= max) {
      log(gameText('game.ad_rebirth.limit_reached.log', { dailyMax: max }, '今日「看广告 +1 轮回点」已看满 {dailyMax} 次，明天再来。'));
      return false;
    }
    st.count += 1;
    st.date = todayKey();
    m.adRebirth = st;
    m.tide = (m.tide || 0) + 1;          // 累计轮回点 +1（与破壳/挑战同账本，跨周目保留）
    m.tideEarnedTotal = (m.tideEarnedTotal || 0) + 1;
    SB.state.saveMeta(m);
    dirty = true; renderAll();
    log(gameText('game.ad_rebirth.reward.log', {
      claimCount: st.count,
      dailyMax: max,
      totalPrestigePoints: m.tide
    }, '看广告获得 1 轮回点（今日第 {claimCount}/{dailyMax} 次，累计 {totalPrestigePoints}）。'));
    return true;
  }

  /* 「看广告 +0.1 飞升点」（2026-11-18）：与 rebirth 广告平行、各自独立计数的每日限次。
   * 取当日已看次数（跨天 / 旧档无键 ⇒ 重置）。meta.adVeil 跨周目保留，只按日期归零。 */
  function adVeilState(m) {
    var st = (m && m.adVeil) || {};
    if (!st || typeof st !== 'object' || st.date !== todayKey()) st = { date: todayKey(), count: 0 };
    if (typeof st.count !== 'number' || st.count < 0) st.count = 0;
    return st;
  }
  /* 看完「+0.1 飞升点」广告发奖：meta.veil.points += VEIL_REWARD，当日次数 +1 落盘；满额拒发。
   * ⚠️ 门控：飞升点存在 meta.veil.points，未掀幕（veil===null）时**没有账本**，这里直接拒发。
   *    UI 侧 renderAd 也会隐藏按钮，但这是运行时兜底——防绕过 UI 直接调函数。
   * 与 grantRebirthAd 同口径：只有 SB.ad.show 判定「看完」才调用；不看白送。 */
  function grantVeilAd() {
    if (!S) return false;
    var m = state();
    if (!m) return false;
    var C = (SB.CFG && SB.CFG.AD) || {};
    var reward = (typeof C.VEIL_REWARD === 'number' && C.VEIL_REWARD > 0) ? C.VEIL_REWARD : 0.1;
    var max = C.VEIL_DAILY_MAX || 10;
    /* 未掀幕 ⇒ 无飞升点账本 ⇒ 拒发（不建账：veil===null 是首次掀幕的判据）。 */
    if (!m.veil || typeof m.veil !== 'object') return false;
    var st = adVeilState(m);
    if (st.count >= max) {
      log(gameText('game.ad_veil.limit_reached.log', { dailyMax: max }, '今日「看广告 +0.1 飞升点」已看满 {dailyMax} 次，明天再来。'));
      return false;
    }
    st.count += 1;
    st.date = todayKey();
    m.adVeil = st;
    /* 两位小数取整：0.1 连加 10 次在 IEEE754 下 = 0.9999999999999999，
     * 玩家攒满 10 次想买 1 点器官会被 points>=cost 判失败。与 doVeil「不取整但留两位」口径一致。 */
    m.veil.points = Math.round(((m.veil.points || 0) + reward) * 100) / 100;
    m.veil.lifetimePoints = Math.round(((m.veil.lifetimePoints || 0) + reward) * 100) / 100;  // 历史累计同口径
    SB.state.saveMeta(m);
    dirty = true; renderAll();
    log(gameText('game.ad_veil.reward.log', {
      claimCount: st.count,
      dailyMax: max,
      reward: reward,
      totalPoints: m.veil.points
    }, '看广告获得 {reward} 飞升点（今日第 {claimCount}/{dailyMax} 次，累计 {totalPoints}）。'));
    return true;
  }

  /* 看完「+3 传承重抽」广告发奖（2026-12-03）：用户拍板**不设每日上限**，次数要重抽才消耗。
   * 与 grantRebirthAd 同口径——只有 SB.ad.show 判定「看完」才调用，不看白送。
   * 次数住 meta（跨普通轮回保留、飞升掀幕清零）；按钮在传承浮层内动态生成，
   * 点击走 input.js 的事件委托，故这里不绑固定 DOM 节点。 */
  function grantHeritageAd() {
    if (!S) return false;
    var m = state();
    if (!m) return false;
    var C = (SB.CFG && SB.CFG.AD) || {};
    var reward = (typeof C.HERITAGE_REWARD === 'number' && C.HERITAGE_REWARD > 0) ? C.HERITAGE_REWARD : 3;
    m.heritageRerolls = Math.max(0, Math.floor((Number(m.heritageRerolls) || 0) + reward));
    SB.state.saveMeta(m);
    dirty = true; renderAll();
    log(gameText('game.ad_heritage.reward.log', { reward: reward, totalRerolls: m.heritageRerolls },
      '看广告获得 {reward} 次传承重抽（当前 {totalRerolls} 次）。'));
    return true;
  }

  function log(msg) {
    logLines.push('· ' + msg);
    if (logLines.length > LOG_MAX) logLines.splice(0, logLines.length - LOG_MAX);
    var node = document.getElementById('log');
    if (node) {
      node.innerHTML = logLines.slice().reverse().map(function (x) { return '<div>' + x + '</div>'; }).join('');
    }
  }
  function clearLog() { logLines = []; var n = document.getElementById('log'); if (n) n.innerHTML = ''; }

  function startRun(options) {
    /* 旧版本中尚未写入永久解锁旗的存档，也在离开已建卫星的周目时补记。 */
    if (S && S.lvl && S.lvl.satellite >= 1) unlockStardustShop();
    /* 局数 / 轮回两个计数在这里彻底分开（2026-11-06 用户拍板）：
     *   · `runs`  每开一局 +1（软重置、开挑战、真轮回都算）——只服务「第几局」显示与
     *             存档新旧比较，**不参与任何收益计算**；
     *   · `cycle` 合格轮回次数，只在 prestige.doBreak 过资格门时 +1（见 prestige.js）。
     * 旧口径只有 cycle，且这里无条件 +1 ⇒ 玩家连点「重开本周目」就能零成本涨周目数，
     * 而下列读点全读 cycle：潮汐之树 dyn:'loop5'（0.05×cycle，无上限）、《黑历史蓝图》
     * 尤里卡（cycle≥15）、市政鼓舞（3/7/10/15）、艺术品 +10%/cycle、「轮回次数」排行榜
     * （submitRankPeriodic 每 5 分钟把 m.cycle 报上去）⇒ 重开 20 次白拿 +100% 工坊/炉火产出、
     * 重开 15 次白拿一张 1470 万科技点的尤里卡。天赋文案「+5%×轮回次数」承诺的本来就是
     * 轮回次数，实现此前读局数。
     * ⛔ 存量档不回溯：老 cycle 已被软重置推高，保留原值（既得利益不收回，也不再继续涨）。 */
    meta.runs = (meta.runs || 0) + 1;
    if (!meta.cycle) meta.cycle = 1;   // 全新档（emptyMeta 给 0）首局 = 第 1 次轮回之前
    /* 轮回商店只在「第一次真正的轮回」后解锁——即【建立宗教】（religionSeen）之后的那次
     * 破冰结算 doBreak。未建立宗教时玩家只能「重开本周目」（普通重置，此时只有 runs+1、
     * cycle 不动，见本函数开头），那本来就不是轮回：doBreak 发 0 点，且 shopUnlocked
     * 保持 false，轮回商店整页锁死。
     * 故 startRun 此处不碰 shopUnlocked；它的解锁由 prestige.doBreak 在真实轮回发生时置位，
     * 旧档（已有跨周目进度）由 loadMeta 迁移补双解锁。 */
    var prev = S;
    /* 收录旧档本周目已经采用过的政体。新版本会在 setGov 时实时记账；这次兼容把更新前
     * 存在 s.govAdopted 的选择并入跨周目账本，供「美好旧日」解锁对应被动卡。 */
    if (prev && prev.govAdopted && SB.civic && SB.civic.recordGovAdoption) {
      for (var _govId in prev.govAdopted) if (prev.govAdopted[_govId]) SB.civic.recordGovAdoption(_govId, meta);
      if (prev.gov) SB.civic.recordGovAdoption(prev.gov, meta);
    }
    S = SB.state.freshRun(true);
    /* 三类自动化「记忆上周目」播种（2026-11-18 用户拍，默认全开）：
     *   upg      → 上一局的 s.autoUpg 逐建筑开关搬进新局（freshRun 给空表，这里按需覆盖）；
     *   slots    → 上一局的 s.autoSlots 自动制作槽搬进新局，按新局 slotCap 截断；
     *   research → m.autoResearch 本就在 meta；「关」= 这次开新局把它重置为「关」。
     * 权限不变：autoUpg 搬过来后，autoTick 仍按 autoZoneUnlocked 判权限（新周目科技树重置
     * ⇒ 没解锁的区域即便开关在也不会自动建，重新解锁即生效 —— 状态不丢、又不会越权）。 */
    applyAutoMemory(S, prev);
    /* 看广告的时间银行跨周目继承（2026-11-06 用户拍板 A 方案）：
     * `s.ad.ms` 是玩家花真实时间看激励视频换来的余额，换局（轮回 / 重开本周目 / 开挑战）
     * 不该把它抹掉 —— 此前 freshRun 硬编码 `ad:{ms:0}` 且 startRun 无任何搬运，等于每次都作废，
     * 最多白丢 BOOST_CAP_MIN（6 小时）。同一次 startRun 里 autoClickOn / audioMuted /
     * audioVolume 都有显式继承，只有这条没有 ⇒ 属遗漏，不是设计。
     * ⚠️ 必须新建对象，不能 `S.ad = prev.ad` —— 两局共用一个引用会互相改余额。
     * ⚠️ 旧档的 ms 可能是 NaN / 负数 / 字符串：非有限值一律不回填。`Math.min(cap, NaN)` = NaN，
     *   会把面板显示与 adMul 一起污染成「有余额但永远 1×」。
     * ⚠️ 硬重置「清空存档」走 wipeSave 的 freshRun(false)，不经这里 ⇒ 清档仍会清余额（预期）。 */
    var _prevAdMs = (prev && prev.ad) ? Number(prev.ad.ms) : 0;
    if (isFinite(_prevAdMs) && _prevAdMs > 0) {
      var _adCapMs = ((SB.CFG.AD && SB.CFG.AD.BOOST_CAP_MIN) || 360) * 60000;
      S.ad = { ms: Math.min(_adCapMs, _prevAdMs), on: prev.ad.on !== false };
    }
    /* 2026-10-24 轻车熟路记账（docs/ACHV_DESIGN_v0.3.md §四·1）：离开本周目前，把本周目
     * 各建筑已购等级增量并入跨周目账本。唯一写入漏斗 = habitat.build 的 s.lvl[id]++，
     * 故这里只合并增量、不碰 lvl 本体；startRun 是周目切换唯一入口（nextCycle /
     * resetRun / 挑战开始三条路都过它），合并不会漏也不会重。 */
    if (prev && prev.buildingLvlRun) {
      var _blt = meta.buildingLvlTotal || (meta.buildingLvlTotal = {});
      for (var _blk in prev.buildingLvlRun) {
        var _blv = prev.buildingLvlRun[_blk];
        if (typeof _blv === 'number' && _blv > 0) _blt[_blk] = (_blt[_blk] || 0) + _blv;
      }
    }
    var runChallenge = options && options.challenge ? options.challenge : null;
    var explicitChallengeStart = !!runChallenge;
    if (!runChallenge && meta.activeAscensionChallenge) runChallenge = meta.activeAscensionChallenge;
    /* 旧版本只把飞升挑战放在本局存档里。升级后第一次换局时补进周期账本，
     * 之后普通轮回/重开都能继续同一个飞升挑战。 */
    if (!runChallenge && !meta.activeAscensionChallenge && prev && prev.challenge && !prev.challengeDone) {
      var prevChallengeDef = SB.challenges && SB.challenges.byId ? SB.challenges.byId(prev.challenge.id) : null;
      if (prevChallengeDef && prevChallengeDef.ascension) runChallenge = prev.challenge;
    }
    var runChallengeDef = runChallenge && SB.challenges && SB.challenges.byId
      ? SB.challenges.byId(runChallenge.id) : null;
    if (runChallenge && runChallengeDef) {
      var runTier = SB.challenges.normalizeTierIndex
        ? SB.challenges.normalizeTierIndex(runChallengeDef, runChallenge.tier)
        : Math.max(0, Math.min(runChallengeDef.tiers.length - 1, runChallenge.tier | 0));
      var runStartedAt = Number(runChallenge.startedAt);
      if (!(runStartedAt > 0) || !isFinite(runStartedAt)) runStartedAt = Date.now();
      if (runChallengeDef.ascension) {
        var storedChallenge = !explicitChallengeStart && meta.activeAscensionChallenge;
        if (storedChallenge && storedChallenge.id === runChallenge.id && (storedChallenge.tier | 0) === runTier
            && Number(storedChallenge.startedAt) > 0)
          runStartedAt = Number(storedChallenge.startedAt);
        var challengeStartRebirths = null;
        if (runChallenge.id === 'veil_one_way') {
          challengeStartRebirths = Number(runChallenge.startRebirths);
          if (explicitChallengeStart) challengeStartRebirths = Number(meta.rebirths) || 0;
          else if (storedChallenge && storedChallenge.id === runChallenge.id
              && isFinite(Number(storedChallenge.startRebirths)))
            challengeStartRebirths = Number(storedChallenge.startRebirths);
          else if (!isFinite(challengeStartRebirths)) challengeStartRebirths = Number(meta.rebirths) || 0;
          challengeStartRebirths = Math.max(0, Math.floor(challengeStartRebirths));
        }
        meta.activeAscensionChallenge = {
          id: runChallenge.id, tier: runTier,
          replay: runChallenge.replay === true, startedAt: runStartedAt
        };
        if (runChallenge.id === 'veil_one_way') meta.activeAscensionChallenge.startRebirths = challengeStartRebirths;
      } else {
        meta.activeAscensionChallenge = null;
      }
      S.challenge = { id: runChallenge.id, tier: runTier, startedAt: runStartedAt, replay: runChallenge.replay === true };
      if (runChallenge.id === 'veil_one_way') S.challenge.startRebirths = challengeStartRebirths;
      /* 新挑战必须从未解除态起算；飞升挑战在普通轮回之间持续有效。 */
      S.challengeReleased = false;
      if (SB.challenges && SB.challenges.applyShellTarget) SB.challenges.applyShellTarget(S);
      if (explicitChallengeStart && runChallenge.id === 'veil_temporal_pincer') {
        var initialChronoCount = Math.max(0, Math.floor(Number(runChallengeDef.tiers[runTier].disabledChronoHouses) || 0));
        if (initialChronoCount > 0) {
          S.chrono.disabledCount = (S.chrono.disabledCount || 0) + initialChronoCount;
          S.seen.chrono_house = 1;
        }
      }
    } else if (explicitChallengeStart) {
      meta.activeAscensionChallenge = null;
    }
    if (SB.economy && SB.economy.lockSeasonLengths) SB.economy.lockSeasonLengths(S, meta);
    /* ⚠️ 2026-11-02（玩家报「轮回工巧 / 轮回炉火还是没生效」）：
     * 这行是「潮汐之树 derivePerksFromMeta」之前的遗物（基线 aa3647d3 就在，744e8497 才引入派生）。
     * 现在 freshRun 已经按 meta 把**整张天赋表**重算过，这里再用「上一局」的表整表覆盖 ⇒ 派生结果被丢掉：
     *   · 常规节点（纯加法、与周目无关）值恰好相同 ⇒ 一直没人发现；
     *   · dyn:'loop5'（轮回工巧 craftLoop / 轮回炉火 furnaceLoop+hydroLoop）按 cycle 重算 ⇒
     *     被冻在「上一次购买那一局」的值上，甚至整表归 0（购买后没等到自动存档就关掉游戏）⇒
     *     商店徽标写着「⟳ 联动 · 当前 +X%」，工坊/热泉炉实际一点不加 —— 就是玩家说的「没生效」。
     * ⇒ 只有**没有 meta** 的地基场景（sim 裸夹具）才保留旧表兜底。 */
    if (prev && prev.perk && !meta) S.perk = Object.assign(SB.state.emptyPerks(), prev.perk);
    /* 自动点击开关跨周目继承（2026-10-28 用户拍）：freshRun 给的是 true，必须用 meta 偏好盖上，
     * 否则「暂停」在破壳后会被静默重置成开。 */
    applyAutoClickPref(S);
    applyAudioPref(S);   // 背景音乐偏好跨周目继承（2026-10-31，同 autoClick 两层范式）
    SB.state.saveMeta(meta);
    clearLog();
    /* 2026-11-06：cycle 收紧为「合格轮回次数」⇒ 这句话不再能说「第 N 周目」（软重置不会推进
     * cycle，玩家会看到同一个数字重复出现）。改用 runs 报局数，轮回次数单独标出来。 */
    log(gameText('game.run.started.log', {
      runNumber: meta.runs,
      prestigeCount: meta.cycle,
      shellThickness: S.iceShell
    }, '第 {runNumber} 局开始 · 已轮回 {prestigeCount} 次。冰封壳厚度 {shellThickness}。'));
    log(gameText('game.run.opening_tip.log', {
      population: S.pop,
      habitatTab: gameText('ui.habitat.name', null, '巢穴'),
      kelpNeeded: 15,
      kelpFarmName: SB.i18n && SB.i18n.buildingName
        ? SB.i18n.buildingName('kelp', '藻场') : '藻场',
      peopleTab: gameText('ui.pane.people.title', null, '族民')
    }, '提示：开局有 {population} 名族民和 0 资源。在「{habitatTab}」页采集 {kelpNeeded} 藻食建第一座{kelpFarmName}，再回「{peopleTab}」页雇佣。'));
    log(gameText('game.shell.final_layer.hint', {
      shellStopPercent: Math.round(((SB.CFG && SB.CFG.SHELL && SB.CFG.SHELL.FLOOR_AT) || 0.25) * 100)
    }, '壳薄到 {shellStopPercent}% 会停手；凿穿最后一段要建成天穹钻机，并在自然环境卡里启动它。'));
    dirty = true;
    renderAll();
    if (tab === 'star-map') setTab('village');
    SB.state.saveRun(snapshot(S));   // 新周目必须立刻落盘，否则刷新会丢掉这一局
    if (SB.saveTransfer && SB.saveTransfer.backupSoon) SB.saveTransfer.backupSoon();
  }

  // 继续未完成的上一周目（刷新页面时）
  function resumeRun(saved) {
    S = saved;
    if (SB.faith && SB.faith.syncRun && SB.faith.syncRun(S)) markDirty();
    /* 季长自愈（2026-10-31）：除了「缺版本号」的老档，还有一种格局要重算 ——
     * meta 已记「流浪泰拉完成」但本局季长还是旧的（seasonRewardAtStart=false）。
     * 那是奖励入账只写了 meta 没写 run 的存档（修复前的产物），不重算的话
     * 寒流季时长 ×0.5 这条永久奖励对老档永久失效。
     * preserveSeasonTurn=true：只换表、不重置换季游标，避免读档时把当前冰封季重掷一次。 */
    var _rewardNow = !!(meta.challenges && meta.challenges.completed && meta.challenges.completed.drift_terra);
    if (SB.economy && SB.economy.lockSeasonLengths &&
        (!S.seasonLengthsVersion || (_rewardNow && !S.seasonRewardAtStart))) {
      SB.economy.lockSeasonLengths(S, meta, !!S.seasonLengthsVersion);
      SB.state.saveRun(snapshot(S));
    }
    /* 兼容更新前已经建成卫星但尚未记永久解锁旗的存档。 */
    if (S && S.lvl && S.lvl.satellite >= 1) unlockStardustShop();
    /* 2026-10-24 老档补偿（docs/ACHV_DESIGN_v0.3.md §四·1，事项 3 用户拍「要」）：
     * 功能上线前的存档，S.lvl 里的等级从未计入 meta.buildingLvlTotal。首次续档时按
     * 当前周目等级给每座建筑兜底一笔（此前周目的等级早已转化为轮回点与旧日遗产，不追溯）。
     * 幂等二闸（都在才 seed，缺一即跳过）：
     *   ① !meta.bldLvlSeeded——旗随 meta 持久化，刷新/二次续档不重复 seed；
     *   ② buildingLvlRun 为空——新代码跑过的存档该表非空（§四·1 唯一漏斗在记增量），
     *      非空说明这笔等级早已/即将由 startRun 合并计入，不能再按 lvl 兜底（防双计）。
     * ⚠️ 只有 _t 非空才覆盖：新玩家第 2+ 周目（lvl 全 0）续档时 _t 为空，
     *    若无条件覆盖会把上周目已合并进账本的等级抹成 0（数据丢失）。 */
    if (S && S.lvl && meta && !meta.bldLvlSeeded &&
        (!S.buildingLvlRun || Object.keys(S.buildingLvlRun).length === 0)) {
      var _t = {};
      for (var _bid in S.lvl) if (S.lvl[_bid] > 0) _t[_bid] = S.lvl[_bid];
      if (Object.keys(_t).length) {
        meta.buildingLvlTotal = _t;
        log(gameText('game.save.achievement_seed.log', {
          buildingTypeCount: Object.keys(_t).length
        }, '检测到早期存档：已将现有建筑等级登记入成就进度（共 {buildingTypeCount} 类）。'));
      }
      meta.bldLvlSeeded = true;
      SB.state.saveMeta(meta);
    }
    /* 未结算的破壳是一个待玩家选择的持久状态；刷新后必须仍停在结算界面。
     * 已结算的旧档则沿用原行为，恢复为可继续发展的破壳后周目。 */
    if (S.shellOpened && !(S.broken && !S.breakSettled)) S.broken = false;
    if (!S.perk) S.perk = SB.state.emptyPerks();
    /* 老档纠正（2026-11-02 起，2026-11-04 扩到全部派生键）：s.perk 不是权威态，
     * migrateRun 只校验不重算，会拿存档里的 raw.perk 整表覆盖运行态。凡是 meta 账本
     * 已买、而存档写下时 s.perk 还没跟上的键（轮回商店 autoCraft / loop5 联动等），
     * 读档后都会「买了却不起效」。按当前 meta 重算整份派生 perk 是幂等的，
     * 不会与购买时即时到账那份叠加 ⇒ 读档即修正，不必等下一个周目。
     * 同步落盘：不写回去的话，玩家下次进游戏还会看到同一份旧值。 */
    if (SB.state.syncDerivedPerks && SB.state.syncDerivedPerks(S, meta)) SB.state.saveRun(snapshot(S));
    /* 政策卡归位兜底（2026-11-19）：老档可能在换政体/加槽后的旧逻辑下留下错配卡
     * （sci 卡落在 grow 槽、逐槽提示「不对口」）。读档时按最终槽配方归位一次，
     * reseatCards 幂等——卡已在最优槽就不动，不会每次读档反复搬家。 */
    if (SB.civic && SB.civic.reseatCards) SB.civic.reseatCards(S, null);
    /* 自动点击开关跨周目继承（2026-10-28）：
     *   ① 一次性认领 —— meta 里**没有**这个键（= 玩家从未拨过开关，属于「先装开关、后装继承」
     *      的档）而本局存档里有布尔值 ⇒ 认领存档里的值。不认领就会把玩家已设的「暂停」抹成开。
     *   ② 之后 meta 是唯一来源，续档一律按偏好覆盖本局（两边本应相同；不同只可能来自
     *      改过配置的旧档，此时以玩家最后拨过的偏好为准）。 */
    if (meta.autoClickOn === undefined && typeof S.autoClickOn === 'boolean') {
      meta.autoClickOn = S.autoClickOn;
      SB.state.saveMeta(meta);
    }
    applyAutoClickPref(S);
    applyAudioPref(S);   // 背景音乐偏好跨周目继承
    meta.cycle = Math.max(1, meta.cycle);
    dirty = true;
    if (S._repairedResources && S._repairedResources.length) {
      var repairedNames = S._repairedResources.map(function (id) {
        var def = SB.RESS && SB.RESS[id];
        var fallback = def && def.name ? def.name : id;
        return SB.i18n && SB.i18n.resourceName ? SB.i18n.resourceName(id, fallback) : fallback;
      });
      var resourceSeparator = SB.i18n && SB.i18n.getLocale && SB.i18n.getLocale() === 'en-US' ? ', ' : '、';
      log(gameText('game.save.corrupt_resources_repaired.log', {
        resetValue: 0,
        resourceNames: repairedNames.join(resourceSeparator)
      }, '检测到旧存档中的资源数值损坏，已保护性重置为 {resetValue}：{resourceNames}。旧数值无法从存档反推。'));
      delete S._repairedResources;
    }
    reportUnseatedChallengeCards(S);
    if (!S.broken) log(gameText('game.run.resumed.log', {
      hours: (S.t / 3600).toFixed(2), shellThickness: Math.round(S.shell)
    }, '已恢复上次进度：已游玩 {hours} 小时，壳厚 {shellThickness}。'));
    renderAll();
  }

  function nextCycle() {
    SB.ui.render.hideModal();
    SB.state.clearRun();
    startRun();
  }
  /* 软重置「重开本周目」：丢弃当前这局的建筑/资源/族民，但保留 meta——
   * 轮回点、破层层级、已购增益、科技记录都还在。周目计数 +1，因为结构上这已经是新的一周目。 */
  function resetRun() {
    SB.ui.render.hideModal();
    startRun();
  }
  /* 重开按钮的结算分流（2026-10-05 拍板）：本局研究完《神学》⇒ 走真正轮回结算（doBreak），
   * 否则仅软重置。判据与 prestige.qualified 同源，不另写第二份。暴露出来供 e2e 钉住。 */
  function routeReset(s) { return SB.prestige.qualified(s) ? 'break' : 'reset'; }

  /* 硬重置「清空存档」：连 meta 一起抹掉，回第 1 周目的全新档。
   * 这是唯一会毁掉跨周目进度的操作，必须走弹窗 + 显式勾选确认，绝不做静默清空。 */
  function wipeSave() {
    SB.ui.render.hideModal();
    SB.state.clearRun();
    /* 2026-10-29：尸检副本也要一起清。它是自动留的、玩家不知道它的存在，
     * 清档后还留着会让面板显示一份「幽灵旧档」。诊断记录（diag）**不清** —— 它不含
     * 任何进度内容，而清档之后恰恰是最需要它的时候（能证明这次清档发生在什么时候）。 */
    if (SB.store && SB.store.emergencyClear) SB.store.emergencyClear();
    /* 2026-10-27：三处一起清（localStorage + tap.setStorage + tapfile）。
     * 原先只 removeItem(SAVE_KEY)，备份里那份还在 ⇒ 下次启动会把旧档读回来、清档无效。 */
    if (SB.state.clearMeta) SB.state.clearMeta();
    else { try { root.localStorage && root.localStorage.removeItem(SB.CFG.SAVE_KEY); } catch (e) {} }
    meta = SB.state.emptyMeta();
    meta.cycle = 1;   // 清档后回到「第 1 次轮回之前」
    meta.runs = 1;    // 且是第 1 局（freshRun 不经 startRun，故这里显式给）
    SB.state.saveMeta(meta);
    S = SB.state.freshRun(false);
    applyAutoClickPref(S);   // meta 已重置 ⇒ 偏好归「开」，这里只是让本局与之一致
    applyAudioPref(S);   // 背景音乐偏好：meta 重置后归默认（开 + 满音量）
    clearLog();
    log(gameText('game.save.cleared.log', { cycleNumber: 1 },
      '存档已清空，回到第 {cycleNumber} 周目。轮回点与破层层级一并抹去。'));
    dirty = true;
    renderAll();
    if (tab === 'star-map') setTab('village');
    SB.state.saveRun(snapshot(S));
    if (SB.store && SB.store.flushNativeSync) SB.store.flushNativeSync();
    /* meta 被重置 ⇒ seenVersion 归空 = 逻辑上「未读」。同步一次让红点与状态一致
     * （本会话若已读过更新日志，changelogSigned 仍会把它压住，不会反向点亮）。 */
    syncChangelogDot();
  }

  /* 玩家主动选择轮回时才结算当前最新发展分。
   * 2026-11-03 起没有「留在本局」这条分支了 —— 破壳之后本来就在本局继续玩，
   * 原 stay() 的全部作用（把 s.broken 改回 false 让经济复活）已经不需要，
   * 而且它有害：broken 变 false 会让挑战限制在破壳后重新生效。 */
  function settleBreak() {
    if (!S || !S.shellOpened || S.shell > 0 || S.breakSettled) return null;
    var report = SB.prestige.doBreak(S, emit, { silent: true });
    if (report) SB.ui.render.showBreakPanel(report);
    return report;
  }

  /* 破壳结果面板的「结算并轮回」：入账 + 换周目，一步走完（2026-11-03 用户拍板）。
   * 旧流程是两步（先 doBreak 把面板重弹一次、再点「开始轮回」），玩家感受是
   * 「我点了轮回，它又让我轮回一次，而且选项还少了一个」。
   * ⚠️ doBreak 要传 silent:true —— 否则它会自己再弹一次结算面板，紧接着就被 nextCycle 关掉。 */
  function settleAndCycle() {
    if (S && S.shellOpened && S.shell <= 0 && !S.breakSettled) {
      SB.prestige.doBreak(S, emit, { silent: true });
    }
    nextCycle();
  }

  /* 星图天体清单（萨图恩行星系，与 star-map-frame.html 的 data-id 对齐）。
   * europa 是航天器局部轨道载体（已发射卫星/空间站沿其局部轨道运行，见 frame foot 注释）。
   * 供 recordLaunch 校验、state-migrate 已知天体白名单、星图 iframe 渲染使用。 */
  SB.STAR_MAP_BODIES = [
    { id: 'enceladus', name: '恩克拉多斯' },
    { id: 'rhea', name: '瑞亚' },
    { id: 'titan', name: '泰坦' },
    { id: 'europa', name: '欧罗巴' },
    { id: 'ring', name: '萨图恩环' }
  ];

  /* 星图航天器同步（造即发射）：把 S.spacecraft 幂等对齐到当前运行座数。
   * 轨道卫星/空间站是普通建筑（可叠建多座、用 *Stop「开几座」），其「运行座数」
   * 即本轮回在轨航天器数。未破壳不发射；europa 必须是合法天体（局部轨道载体）。
   * 返回是否发生改变；本函数只改写数组并落盘，渲染由调用方/主循环负责。 */
  function syncSpacecraft(s) {
    if (!s || !s.shellOpened || s.shell > 0) return false;
    var bodies = SB.STAR_MAP_BODIES || [], hasEuropa = false;
    for (var bi = 0; bi < bodies.length; bi++) if (bodies[bi].id === 'europa') hasEuropa = true;
    if (!hasEuropa) return false;
    if (!Array.isArray(s.spacecraft)) s.spacecraft = [];
    var satRun = Math.max(0, ((s.lvl && s.lvl.satellite) || 0) - (s.satelliteStop || 0));
    var staRun = Math.max(0, ((s.lvl && s.lvl.spacestation) || 0) - (s.spacestationStop || 0));
    var existSat = 0, existSta = 0;
    for (var i = 0; i < s.spacecraft.length; i++) {
      var t = s.spacecraft[i] && s.spacecraft[i].type;
      if (t === 'satellite') existSat++; else if (t === 'station') existSta++;
    }
    if (existSat === satRun && existSta === staRun) return false;  // 已对齐，幂等早退
    var seq = s.spacecraft.length || 0, ns = 0, nt = 0, list = [];
    function newId() { return 'craft-' + (++seq); }
    for (var a = 0; a < satRun; a++) {
      ns++;
      list.push({ id: newId(), type: 'satellite', body: 'europa', name: '卫星 ' + ns,
        generatedName: true, launchedAt: s.t || 0 });
    }
    for (var b = 0; b < staRun; b++) {
      nt++;
      list.push({ id: newId(), type: 'station', body: 'europa', name: '空间站 ' + nt,
        generatedName: true, launchedAt: s.t || 0 });
    }
    s.spacecraft = list;
    SB.state.saveRun(snapshot(S));
    dirty = true;
    return true;
  }

  /* 发射系统接入点：发射动作完成后登记航天器，由星图展示并随本周目保存。
   * 资源消耗和发射条件由未来的发射玩法决定，这里只接受已完成的发射结果。 */
  function recordLaunch(type, body, name) {
    if (!S || !S.shellOpened || S.shell > 0) return null;
    if (type !== 'satellite' && type !== 'station') return null;
    var bodies = SB.STAR_MAP_BODIES || [], known = false;
    for (var i = 0; i < bodies.length; i++) if (bodies[i].id === body) known = true;
    if (!known) return null;
    if (!Array.isArray(S.spacecraft)) S.spacecraft = [];
    if (S.spacecraft.length >= 200) return null;
    var seq = S.spacecraft.length + 1, id;
    do { id = 'craft-' + seq++; }
    while (S.spacecraft.some(function (x) { return x && x.id === id; }));
    var generatedName = !(typeof name === 'string' && name.trim());
    var item = { id: id, type: type, body: body,
      name: generatedName ? (type === 'station' ? '空间站 ' : '卫星 ') + (seq - 1) : name.trim().slice(0, 50),
      generatedName: generatedName, launchedAt: S.t || 0 };
    S.spacecraft.push(item);
    SB.state.saveRun(snapshot(S));
    dirty = true; renderAll();
    return item;
  }

  function render() { if (dirty) { dirty = false; SB.ui.render.renderAll(); } }
  /* ⚠️ 2026-11-07：SB.audio.sync() 是 BGM 的唯一驱动，此前**全仓库零调用** ⇒
   *  跨纪元后音乐永远不换，只有重开游戏重新 init 才会重新选曲（玩家报「第一首切第二首
   *  要重开游戏才行」）。renderAll 由任意交互触发，loop 里 PANE_REFRESH 每 2 秒置脏兜底，
   *  足够驱动阶段切换、池内 shuffle 与后台 ended 被吞掉的补刀。
   *  ⚠️ 必须在 syncAudioSetting() **之前**调：面板读 currentTrack()，顺序反了会晚一帧。 */
  function renderAll() {
    dirty = false;
    SB.ui.render.renderAll();
    fireAscensionEnding();
    if (SB.audio && SB.audio.sync) SB.audio.sync();
    syncAutoClickSetting();
    syncChronoActivationSetting();
    syncAutoMemorySetting();
    syncAudioSetting();
  }
  /* 升维科技是最终结局的唯一入口。若另一张共用 #modal 的面板正在显示，先让它结束；
   * 循环的下一次完整重绘会再检查，不让结局文案被其他弹窗覆盖。 */
  function fireAscensionEnding() {
    if (!bootUiReady || !S || !S.techs || !S.techs.ascend_dimension || !meta || meta.ascendDone) return;
    var modal = root.document && root.document.getElementById('modal');
    if (!modal || !modal.classList || !modal.classList.contains('hidden')) return;
    var show = SB.ui && SB.ui.render && SB.ui.render.showAscensionEnding;
    if (typeof show === 'function') show(S);
  }
  function completeAscensionEnding() {
    if (!meta || meta.ascendDone) return false;
    meta.ascendDone = true;
    SB.state.saveMeta(meta);
    return true;
  }
  function markDirty() { dirty = true; }

  /* ══ 设置栏「自动点击」开关（2026-10-28 用户要求）════════════════════════════
   * 【为什么需要】自动点击以前只有「买没买」一个维度：买了就永久每秒采 1~3 次，
   *   玩家想暂停（例如就想手点、或想让藻食别涨太快挤掉别的条件）没有任何入口。
   * 【为什么不是 localStorage 偏好】它决定本局每帧要不要执行采集，
   *   必须跟着存档走 —— 换设备 / 云存档恢复后行为得一致（主题、分辨率那类才属于浏览器偏好）。
   * 【两层：s.autoClickOn + meta.autoClickOn】2026-10-28 用户拍「跨周目继承状态」。
   *   s.autoClickOn    = 本局实际行为（autoplay 只认这个，e2e 也只钉这个）；
   *   meta.autoClickOn = 跨周目偏好（startRun 播种进新局；玩家拨开关时两边同写）。
   *   ⇒ 拨成「暂停」后破壳开新周目仍是暂停。破壳不是新安装，玩家刚表达的意图不该被重置。
   *   迁移：meta 里没这个键（= 从未拨过）且当前存档有布尔值 ⇒ 一次性认领存档里的值，
   *   这样「先装了开关、后装了继承」的档不会把玩家已设的暂停抹成开。
   * 【默认值】`s.autoClickOn === false` 才算关，缺字段 = 开。老存档因此零迁移、
   *   行为与改动前完全一致（`migrateRun` 只校验不重算，别指望它补字段，见 JUDGMENTS 五点）。
   * 【为什么 UI 增量更新】开关本身就在这个面板里：整块重写 innerHTML 会把玩家正在点的
   *   那个 checkbox 换掉 ⇒ 这一下点击丢失（与 envWarm / renderAd 同一条纪律）。
   *   syncAutoClickSetting 只写 checked / disabled / textContent / class，从不重建节点。
   */
  function autoClickRate(s) { return (s && s.perk && s.perk.autoClick) || 0; }
  function autoClickOwned(s) { return autoClickRate(s) > 0; }
  /* 对外唯一判据：真的在自动采集吗（拥有 + 没被玩家关掉）。 */
  function autoClickEnabled(s) { return autoClickOwned(s) && !(s && s.autoClickOn === false); }
  /* 跨周目偏好：meta 里没键 = 开（缺字段一律按开，与 s 侧同一条口径）。 */
  function autoClickPref() { return !(meta && meta.autoClickOn === false); }
  /* 把偏好播种进本局（startRun / resumeRun / wipeSave 三处唯一入口都过它）。
   * ⚠️ 只动 s.autoClickOn，不清 autoClickAcc：开关边界由玩家那次拨动负责（见 bindAutoClickSetting）。 */
  function applyAutoClickPref(s) { if (s) s.autoClickOn = autoClickPref(); return s; }
  /* 玩家拨开关：两处同写。meta 侧落盘 ⇒ 下次开新周目仍是他选的那个状态。 */
  function setAutoClickPref(on) {
    if (!meta) return;
    meta.autoClickOn = !!on;
    SB.state.saveMeta(meta);
  }

  /* ══ 三类自动化「记忆上周目」（2026-11-18 用户拍）════════════════════════════
   * 【要解决的问题】区域建筑自动开关 s.autoUpg、工坊自动槽 s.autoSlots 都是**当局字段**，
   *   freshRun 每次给空 ⇒ 玩家每轮回都要重新拨一遍；自动研究 m.autoResearch 虽在 meta，
   *   但也缺一个「要不要带过去」的开关。三个偏好住 meta.memAuto，默认全开（缺字段 = 开）。
   * 【两层：s.<状态> + meta.memAuto.<kind>】
   *   s.autoUpg / s.autoSlots    = 当局真值（autoTick / workshop.autoTick 只认这个）；
   *   meta.memAuto.upg / slots   = 跨周目偏好（startRun 播种进新局）；
   *   meta.memAuto.research      = 控制 m.autoResearch 在开新局时是否被重置。
   * 【为什么 research 特殊】它本身就是跨周目状态（在 meta），不是当局字段。所以没有
   *   「播种进 s」这一步——「关」的语义是开新局时把 m.autoResearch 清零（用户拍板）。 */
  function autoMemoryPref(kind) {
    var mm = (meta && meta.memAuto) || {};
    return mm[kind] !== false;   // 缺字段 / 脏值一律按开，与 state.normalizeMeta 同口径
  }
  function setAutoMemoryPref(kind, on) {
    if (!meta) return;
    if (!meta.memAuto || typeof meta.memAuto !== 'object' || Array.isArray(meta.memAuto)) meta.memAuto = {};
    meta.memAuto[kind] = !!on;
    SB.state.saveMeta(meta);
  }
  /* 在 startRun 的 freshRun 之后调。prev 是上一局的 S（可能是 undefined：全新档首局）。 */
  function applyAutoMemory(s, prev) {
    if (!s) return s;
    /* ① 区域建筑自动开关：逐项拷布尔，防引用串局。 */
    if (autoMemoryPref('upg')) {
      if (prev && prev.autoUpg && typeof prev.autoUpg === 'object' && !Array.isArray(prev.autoUpg)) {
        var upg = {};
        for (var k in prev.autoUpg) if (prev.autoUpg[k] === true) upg[k] = true;
        s.autoUpg = upg;
      }
    } // 关 ⇒ 保持 freshRun 给的 {}
    /* ② 工坊自动制作槽：新周目科技/升级树重置 ⇒ 按新局 slotCap 截断，空槽 / 脏项 /
     *   新局永远造不了的后期配方一律丢弃（2026-11-24「轮回自动栏被占满」bug）。
     *   ⚠️ 判据走 workshop.craftUnlocked（只判 need/needCivic、不判工坊）—— 不能拿
     *   craftBlocked 当门：新局工坊还没建，那道门会把所有配方判死、自动栏全空。
     *   逐项浅拷，防两局共用同一个槽对象引用（否则改动会串到上一局的存档快照）。 */
    if (autoMemoryPref('slots')) {
      if (prev && Array.isArray(prev.autoSlots) && prev.autoSlots.length) {
        var cap = (SB.workshop && SB.workshop.slotCap) ? SB.workshop.slotCap(s) : 0;
        var slots = [];
        for (var i = 0; i < prev.autoSlots.length && slots.length < cap; i++) {
          var sl = prev.autoSlots[i];
          if (!sl || typeof sl !== 'object' || typeof sl.id !== 'string') continue;
          /* 不存在的配方 id / 新局未解锁的配方都不带过去：它们占着槽不产，
           * 还会让工坊页的「槽满」判据把新配方按钮禁掉。 */
          var rc = SB.workshop && SB.workshop.craftById ? SB.workshop.craftById(sl.id) : null;
          if (!rc) continue;
          if (SB.workshop.craftUnlocked && !SB.workshop.craftUnlocked(s, rc)) continue;
          var copy = { id: sl.id };
          if (typeof sl.pct === 'number' && isFinite(sl.pct)) copy.pct = sl.pct;
          else if (sl.batch && typeof sl.batch === 'number' && isFinite(sl.batch)) copy.batch = sl.batch;
          else continue;   // 既无 pct 又无 batch = 无效槽，不带过去
          slots.push(copy);
        }
        s.autoSlots = slots;
      }
    } // 关 ⇒ 保持 freshRun 给的 []
    /* ③ 自动研究：状态在 meta，「关」= 开新局时重置为关（不清日志/其他 meta）。 */
    if (!autoMemoryPref('research') && meta && meta.autoResearch) {
      meta.autoResearch = { tech: false, civic: false };
    }
    return s;
  }
  /* 轮回商店开没开 —— 与 setTab('meta') 那道门同源，否则会出现
   * 「提示点这里去买」但点了没反应（新手期商店还没开放的阶段正是如此）。 */
  function shopOpen() { return !!(meta && meta.shopUnlocked); }

  function syncAutoClickSetting() {
    if (!document) return;
    var box = document.getElementById('autoClickToggle');
    if (!box) return;
    var s = S, rate = autoClickRate(s), owned = autoClickOwned(s), on = autoClickEnabled(s);
    box.disabled = !owned;
    box.checked = on;
    var row = document.getElementById('autoClickRow');
    if (row) row.classList.toggle('is-locked', !owned);
    var hint = document.getElementById('autoClickHint');
    if (hint) {
      var i18n = SB.i18n && SB.i18n.t ? SB.i18n : null;
      var branch = gameText('ui.prestige.tree.remnants.name', null, '先人孑遗');
      var perk = gameText('prestige.perk.tidal_auto_click.name', null, '潮讯自拾');
      var next = !owned
        ? (shopOpen() ? (i18n ? i18n.t('game.autoclick.not_owned.shop_open_hint', { perkName: perk, perkBranch: branch }) : '未拥有 —— 到「轮回商店 · 先人孑遗」购买「潮讯自拾」（点此行直达）')
          : (i18n ? i18n.t('game.autoclick.not_owned.shop_locked_hint', { perkName: perk, perkBranch: branch }) : '未拥有 —— 首次破壳后商店开放，届时在「轮回商店 · 先人孑遗」购买「潮讯自拾」'))
        : (on
          ? (i18n ? i18n.t('game.autoclick.active_hint', { automationName: perk, clickRate: rate }) : '已拥有「潮讯自拾」· 每秒 ' + rate + ' 次，不受游戏倍速影响')
          /* 暂停态特意点明「跨周目保留」：破壳后新周目仍是关，否则玩家会以为买的东西丢了。 */
          : (i18n ? i18n.t('game.autoclick.paused.hint') : '已暂停：不再自动采集，手动点「手动采集」照旧可用（跨周目保留）'));
      if (hint.textContent !== next) hint.textContent = next;
    }
  }

  function bindAutoClickSetting() {
    if (!document) return;
    var box = document.getElementById('autoClickToggle');
    if (box) box.onchange = function () {
      if (!autoClickOwned(S)) { syncAutoClickSetting(); return; }   // 理论上 disabled，兜一层
      S.autoClickOn = !!box.checked;
      setAutoClickPref(S.autoClickOn);   // 跨周目偏好同步落盘（meta），新周目继承这个值
      /* 预算清零：关掉再打开时不该把停用期间攒下的「欠账」一次补掉
       * （acc 是按 dt×rate 累积的，停用期间不再累加，这里清零只为让开关边界干净）。 */
      S.autoClickAcc = 0;
      dirty = true; renderAll();
      log(gameText(S.autoClickOn ? 'game.autoclick.enabled.log' : 'game.autoclick.paused.log', null,
        S.autoClickOn ? '自动点击已开启。' : '自动点击已暂停（手动采集照旧）。'));
    };
    var row = document.getElementById('autoClickRow');
    if (row) row.addEventListener('click', function () {
      /* 未拥有时整行是个「广告位」：点一下直接送到轮回商店，并收起设置浮层。
       * ⚠️ 已拥有时**不要**在这里做任何事 —— 否则点 checkbox 会被这里抢走（事件冒泡）。 */
      if (autoClickOwned(S)) return;
      var det = document.querySelector('.ui-settings');
      if (!shopOpen()) {
        log(gameText('game.autoclick.shop_locked.log', { perkName: perk, perkBranch: branch },
          '「{perkName}」在「轮回商店 · {perkBranch}」；首次破壳后商店才会开放。'));
        return;
      }
      if (det && det.open) det.open = false;
      setTab('meta');
      log(gameText('game.autoclick.shop_open.navigate.log', { perkBranch: branch, perkName: perk },
        '已跳到轮回商店：在「{perkBranch}」里购买「{perkName}」即可自动点击。'));
    });
  }

  function syncChronoActivationSetting() {
    if (!document) return;
    var select = document.getElementById('chronoActivationMode');
    if (select) select.value = meta && meta.chrono && meta.chrono.activationMode === 'batch' ? 'batch' : 'individual';
  }
  function bindChronoActivationSetting() {
    if (!document) return;
    var select = document.getElementById('chronoActivationMode');
    if (!select) return;
    select.onchange = function () {
      if (!meta.chrono || typeof meta.chrono !== 'object') meta.chrono = { carriedCount: 0, activationMode: 'individual' };
      meta.chrono.activationMode = select.value === 'batch' ? 'batch' : 'individual';
      SB.state.saveMeta(meta);
      syncChronoActivationSetting();
    };
  }

  /* ── 三类自动化记忆开关：设置面板绑定 + 增量同步（照抄自动点击的静态结构纪律）──
   * ⚠️ 只写 checked，从不重建节点 —— 否则玩家正在点的那一下会被换掉。
   * 这三个是「跨周目偏好」，直接读写 meta.memAuto，不牵涉当局状态 s（所以无需 disabled）。 */
  var AUTO_MEMORY_KINDS = [
    { key: 'upg', box: 'memAutoUpgToggle', label: 'ui.settings.mem_upg.label', labelZh: '记忆建筑自动开关' },
    { key: 'slots', box: 'memAutoSlotsToggle', label: 'ui.settings.mem_slots.label', labelZh: '记忆工坊自动槽' },
    { key: 'research', box: 'memAutoResearchToggle', label: 'ui.settings.mem_research.label', labelZh: '记忆自动研究' }
  ];
  function syncAutoMemorySetting() {
    if (!document) return;
    for (var i = 0; i < AUTO_MEMORY_KINDS.length; i++) {
      var box = document.getElementById(AUTO_MEMORY_KINDS[i].box);
      if (box) box.checked = autoMemoryPref(AUTO_MEMORY_KINDS[i].key);
    }
  }
  function bindAutoMemorySetting() {
    if (!document) return;
    for (var i = 0; i < AUTO_MEMORY_KINDS.length; i++) {
      (function (def) {
        var box = document.getElementById(def.box);
        if (!box) return;
        box.onchange = function () {
          setAutoMemoryPref(def.key, !!box.checked);
          log(gameText(box.checked ? 'game.automemory.enabled.log' : 'game.automemory.disabled.log',
            { automationName: gameText(def.label, null, def.labelZh) },
            box.checked ? '已开启「{automationName}」跨周目记忆，下个周目生效。'
                        : '已关闭「{automationName}」跨周目记忆，下个周目生效。'));
        };
      })(AUTO_MEMORY_KINDS[i]);
    }
  }

  /* ══ 设置栏「音乐」段（2026-10-31 新增）：静音 + BGM 音量 + 当前曲目显示 ════════════
   * 【两层模型，照抄自动点击】s.audioMuted / s.audioVolume = 本局行为（audio.js 只读这两个）；
   *    meta.audioMuted / meta.audioVolume = 跨周目偏好（startRun 播种进新局，玩家拨开关时两边同写）。
   *    判据同 autoClick：缺字段 = 开 + 满音量；meta 里只有「玩家真的拨过」才出现这两个键，
   *    resumeRun 才能给老档做一次性认领（迁移只校验不重算，不指望它补默认值）。
   * 【曲名/作者不写死】全部来自 CFG.AUDIO（config.js），这里只读取并拼成「《曲名》— 作者（阶段）」。
   * 【UI 增量更新】与自动点击同一纪律：只写 checked / value / textContent / class，从不重建节点，
   *    否则玩家正在拖的滑块会被换掉、这一下输入丢失。 */
  function audioMutedPref() { return !!(meta && meta.audioMuted === true); }
  function audioVolPref() {
    if (meta && typeof meta.audioVolume === 'number') return meta.audioVolume;
    return (SB.CFG && SB.CFG.AUDIO) ? SB.CFG.AUDIO.defaultVolume : 1;
  }
  /* ⚠️ 手动选曲偏好（2026-11-07）必须先过白名单：meta 来自存档，改档 / 版本回退留下的
   *    任意串若直接播种进 s.audioTrack，下拉框会找不到 option 而显示空白，且 audio.js 的
   *    manualId() 会把它降级成自动 ⇒ 面板与引擎口径不一致。非法值一律当 ''（自动）。 */
  function audioTrackPref() {
    var v = meta && meta.audioTrack, c = SB.CFG && SB.CFG.AUDIO;
    if (!c || !c.tracks || typeof v !== 'string' || !v || v === 'auto') return '';
    return Object.prototype.hasOwnProperty.call(c.tracks, v) ? v : '';
  }
  function applyAudioPref(s) {
    if (s) { s.audioMuted = audioMutedPref(); s.audioVolume = audioVolPref(); s.audioTrack = audioTrackPref(); }
    return s;
  }
  function setAudioPref() {
    if (!meta) return;
    // 以「本局当前值」为准回写 meta（只有玩家真的拨过才落键；S 初值已由 applyAudioPref 铺好）
    if (S) {
      meta.audioMuted = !!S.audioMuted;
      meta.audioVolume = (typeof S.audioVolume === 'number') ? S.audioVolume : 1;
      meta.audioTrack = (typeof S.audioTrack === 'string') ? S.audioTrack : '';
    }
    SB.state.saveMeta(meta);
  }

  function audioTrackName(track) {
    if (!track) return '';
    var keys = {
      underIce: 'music.track.under_the_ice.title',
      firmament: 'music.track.toward_the_firmament.title',
      glance: 'music.track.glance_to_the_stars.title',
      waltz: 'music.track.waltz_among_the_stars.title',
      celestial: 'music.track.celestial_game.title',
      radiance: 'music.track.age_of_radiance.title'
    };
    return gameText(keys[track.id], null, track.name);
  }
  function audioPoolLabel(pool) {
    if (!pool) return '';
    var keys = {
      under_ice: 'game.audio.phase.era_1_4',
      first_stars: 'game.audio.phase.era_5_7',
      star_sea: 'game.audio.phase.era_8_10'
    };
    return gameText(keys[pool.id], null, pool.label);
  }
  function syncAudioSetting() {
    if (!document) return;
    var s = S;
    var muteBox = document.getElementById('audioMuteToggle');
    if (muteBox && muteBox.checked !== !!(s && s.audioMuted)) muteBox.checked = !!(s && s.audioMuted);
    var vol = document.getElementById('audioVolume');
    if (vol) {
      var v = (s && typeof s.audioVolume === 'number') ? Math.round(s.audioVolume * 100) : 100;
      if (Number(vol.value) !== v) vol.value = String(v);
    }
    var np = document.getElementById('audioNowPlaying');
    if (np && SB.audio && SB.audio.currentTrack) {
      var t = SB.audio.currentTrack();
      var trackName = audioTrackName(t);
      var artistName = t && t.author === '百景乐团'
        ? gameText('music.artist.baijing_ensemble', null, t.author) : (t && t.author);
      /* ⚠️ 2026-11-07：阶段文案跟着**纪元段池**走，不再按 s.broken 写死「破壳前/后」。
       *  旧写法是纯函数按 broken 算，破壳后面板显示《向着天穹》、声音却仍是《冰壳之下》
       *  —— 那个「假切换」正是靠文案掩盖的。现在 currentTrack() 返回真实在播曲目，
       *  phase 取同一份 pool，两者同源。 */
      var pool = SB.audio.currentPool ? SB.audio.currentPool() : null;
      /* ⚠️ 手动锁定时不能显示纪元段：锁的可能是 era8 的曲、当前却在 era1，
       *    面板写「纪元 1–4」就是上一轮刚修掉的同类假信息。这里改显示「手动锁定」。 */
      var locked = SB.audio.manualTrack ? SB.audio.manualTrack() : null;
      var phase = locked
        ? gameText('game.audio.track_select.manual_lock', null, '手动锁定')
        : audioPoolLabel(pool);
      var next = t
        ? gameText('game.audio.now_playing', {
          trackName: trackName, artistName: artistName, audioPhase: phase
        }, '《{trackName}》— {artistName}（{audioPhase}）')
        : gameText('game.audio.track_not_configured', null, '（未配置曲目）');
      if (np.textContent !== next) np.textContent = next;
    }
    syncAudioTrackSelect();
  }

  /* 手动选曲下拉（2026-11-07）：选项只在首次绑定时建一次，之后每次刷新只做**增量**
   * 更新（select.value + option 文案）。⚠️ 与自动点击/音量同一纪律：绝不重建节点，
   * 否则玩家正展开的下拉会被换掉、这一下选择丢失。名称由音频曲目语义 key 提供。 */
  function audioTrackOptions() {
    var c = SB.CFG && SB.CFG.AUDIO;
    if (!c || !c.tracks || !c.pools) return [];
    var out = [], seen = {};
    (c.pools || []).forEach(function (p) {
      (p.tracks || []).forEach(function (id) {
        var t = c.tracks[id];
        if (t && !seen[id]) { seen[id] = 1; out.push({ id: id, t: t, pool: p }); }
      });
    });
    return out;
  }
  function syncAudioTrackSelect() {
    if (!document) return;
    var sel = document.getElementById('audioTrackSelect');
    if (!sel) return;
    if (sel.options.length) {
      var autoTxt = gameText('game.audio.track_select.auto', null, '自动（按纪元）');
      if (sel.options[0].textContent !== autoTxt) sel.options[0].textContent = autoTxt;
      var list = audioTrackOptions();
      for (var i = 0; i < list.length && i + 1 < sel.options.length; i++) {
        var o = list[i], nm = audioTrackName(o.t);
        /* ⚠️ 只放曲名，别拼段名：select 的 min-content 宽度由最长 option 决定，
         *   390px 设置面板里「《星间徜徉》· 纪元 5–7」会把整行撑出横向滚动。
         *   段名信息已经在「正在播放」那行里了。 */
        var txt = nm;
        if (sel.options[i + 1].textContent !== txt) sel.options[i + 1].textContent = txt;
      }
      var lbl = document.getElementById('audioTrackLabel');
      if (lbl) {
        var lt = gameText('game.audio.track_select.label', null, '曲目选择');
        if (lbl.textContent !== lt) lbl.textContent = lt;
        if (sel.getAttribute('aria-label') !== lt) sel.setAttribute('aria-label', lt);
      }
    }
    /* 以本局 S.audioTrack 为准（玩家刚拨过、还没落盘时 meta 还是旧值）；
     * 非法值归一到 ''，否则 select.value 赋值失败会显示空白。 */
    var raw = (S && typeof S.audioTrack === 'string') ? S.audioTrack : audioTrackPref();
    var ids = audioTrackOptions().map(function (o) { return o.id; });
    var want = (raw && ids.indexOf(raw) >= 0) ? raw : '';
    if (sel.value !== want) sel.value = want;
  }

  function bindAudioSetting() {
    if (!document) return;
    /* ⚠️ 语言切换必须重刷音频段（2026-11-07 真实浏览器抓到）：i18n.refresh() 的 apply()
     *    会把带 data-i18n 的「正在播放」直接写成 Loading…/读取中…，而 render.js 的
     *    locale-changed 监听只调 SB.ui.render.renderAll()，不碰设置栏的音频段 ⇒
     *    下拉 option 文案还是上一语言、「正在播放」卡在 Loading…。这里补一次同源重刷。 */
    if (root.addEventListener) {
      root.addEventListener('shellbreak:locale-changed', function () { syncAudioSetting(); }, false);
    }
    /* 选项只在这里建一次（曲名来自 CFG.AUDIO，不在 HTML 里写死）。之后 syncAudioSetting
     * 每次只增量刷 value 与 option 文案，绝不重建节点 —— 否则玩家正展开的下拉会被换掉。 */
    var sel = document.getElementById('audioTrackSelect');
    if (sel && !sel.options.length) {
      var opts = audioTrackOptions();
      var autoOpt = document.createElement('option');
      autoOpt.value = '';
      autoOpt.textContent = gameText('game.audio.track_select.auto', null, '自动（按纪元）');
      sel.appendChild(autoOpt);
      opts.forEach(function (o) {
        var op = document.createElement('option');
        op.value = o.id;
        op.textContent = audioTrackName(o.t);
        sel.appendChild(op);
      });
      sel.onchange = function () {
        if (!S) return;
        /* 写运行态 → 引擎立即生效（audio.js 的 setTrack 内部会 sync()）→ 落盘跨周目偏好。
         * setTrack 会做白名单归一化，所以 S.audioTrack 用它的返回值，别直接信 DOM。 */
        var v = (SB.audio && SB.audio.setTrack) ? SB.audio.setTrack(sel.value) : (S.audioTrack = sel.value, sel.value);
        S.audioTrack = v;
        setAudioPref();
        syncAudioSetting();
      };
    }
    var muteBox = document.getElementById('audioMuteToggle');
    if (muteBox) muteBox.onchange = function () {
      if (!S) return;
      S.audioMuted = !!muteBox.checked;
      if (SB.audio && SB.audio.setMuted) SB.audio.setMuted(S.audioMuted);
      setAudioPref();              // 跨周目偏好同步落盘
      syncAudioSetting();
    };
    var vol = document.getElementById('audioVolume');
    if (vol) {
      vol.oninput = function () {
        if (!S) return;
        var v = Number(vol.value) / 100;
        S.audioVolume = v;
        if (SB.audio && SB.audio.setVolume) SB.audio.setVolume(v);
        syncAudioSetting();
      };
      // 拖动结束才落盘 meta，避免 input 事件风暴把存档刷爆
      vol.onchange = function () { setAudioPref(); };
    }
  }

  function emit(msg) { log(msg); markDirty(); }

  /* 科技泵：尤里卡揭示 + 纪元推进（实现见 tech.js 的 SB.tech.pump）。
   *
   * 【为什么节流】尤里卡条件里有 `rate` 类（要跑一遍 rates()，含加工限流、地热、祭坛烧燃料），
   * 每 tick 全扫一遍等于把最贵的那部分算 10 次/秒，而揭示结果通常几秒才变一次。
   * 于是按累计逻辑时间每 TECH_PUMP 秒扫一次，并在建造/研究/雇佣/采集后**立刻补一次**——
   * built / total / job 这几类条件正是靠这些动作改变的，让它们等 2 秒等于「点了没反应」。
   * 【为什么 emit 可为 null】离线补算一秒内要跑几千 tick，揭示播报得攒到最后统一发。
   *
   * ⚠️ 置脏（markDirty）**只在这个泵真的改了东西时**（2026-09-26 修）。
   *    以前这里无条件 markDirty()，于是每 2 秒（而且是**逻辑秒** —— 10× 速下就是 0.2 秒）
   *    五个 pane 被整块重建一次。两个后果：
   *      ① 科技长卷的 scrollLeft 归零 —— innerHTML 一重写，滚动容器就换了一个元素，
   *         玩家刚滑到后面的纪元就被拽回最左边（用户 2026-09-26 报的那个现象）；
   *      ② pane 里的按钮都会经历「按下与抬起之间被换掉」，那一次点击整个丢失
   *         （render.js 里那条「每帧重画的容器里不许放按钮」讲的就是这件事，
   *          而无条件的泵等于悄悄把「只在脏标记时重画」变成了「每 0.2 秒重画」）。
   *    面板读数的周期刷新不靠这里，挪到 loop 里的 PANE_REFRESH（**墙钟**，不随倍速放大）。 */
  var TECH_PUMP = 2;
  /* 补算专用的泵周期（2026-11-17）。
   * 为什么必须与 TECH_PUMP 分开：泵周期的唯一作用是「揭示/自动化能多快响应」，
   * 而离线补算期间没人看着面板，一次 8h 补算里泵要跑上万次，其中绝大多数是空扫。
   * 但 TECH_PUMP 是在线**手感**参数（玩家点建造要 ≤2 秒看到尤里卡），动它等于让在线变钝。
   * 实测（tmp/_cdp_stepsize.mjs，1h gap）：只把 OFFLINE_STEP 抬到 8 完全无效 ——
   *   offlineStep 里 `dt = min(dt, TECH_PUMP - j.tp)` 会立刻把它夹回 2 秒；
   *   两者一起放到 8，步数 4.1× 减少、墙钟 5.1×，且 1h 终态逐字段一致
   *   （季节/生育/饥荒/暖石/生长期在 offlineStep 里各自独立夹刀，不受泵影响）。
   * ⚠️ 代价：补算期间自动建造/自动研究的响应从 2 游戏秒放宽到 8 游戏秒。
   *   对 8h 总量无实质影响，但**前期/中期档**（离线期间还在自动解锁）体感会变钝，
   *   所以这个数只给补算用。在线与 30× 快进仍走 TECH_PUMP。 */
  var CATCHUP_PUMP = 8;
  function pumpTech(s, emit) {
    if (!s || !SB.tech || !SB.tech.pump) return;
    var eraBefore = s.era;
    var revealed = SB.tech.pump(s, emit || null) || 0;
    maybeSciencePopup(s);      // 它自己在真弹的时候置脏
    /* 推进纪元也算「变了」：advanceEra 会把新纪元的节点整批转可见，那一帧必须重画。
     * 用 s.era 前后对比判断，而不是让 pump 返回更多东西 —— 返回值已经是「新揭示条数」，
     * 两件事共用一个返回值，将来只改一处就会漏掉另一处。 */
    if (revealed > 0 || s.era !== eraBefore) markDirty();
  }

  /* 市政泵（2026-09-27）。与技术泵同构、同一节奏（TECH_PUMP 逻辑秒一次），
   * 于是「鼓舞条件达成 → 市政揭示」与「尤里卡达成 → 科技揭示」在玩家眼里是同一件事。
   * ⚠️ 必须**单独**有这一个泵：civics.pump 只扫市政表，塞进 tech 的 pump 里会在
   *    技术表迭代时顺带扫一遍无关数据，将来两边各自加条件就分不清谁该重画了。 */
  function pumpCivic(s, emit) {
    if (!s || !SB.civic || !SB.civic.pump) return;
    if (SB.civic.pump(s, emit || null) > 0) markDirty();
  }

  /* 多个系统可能在同一轮同时跨过门槛（例如离线补算一次完成了议事厅与石工）。
   * 叙事弹窗不能互相覆盖，所以统一进一个小队列；当前卡片关闭后再开下一张。 */
  var storyQueue = [], storyQueueBusy = false;
  /* 设置开关「标签页解锁介绍与跳转」（2026-11-13）：玩家可在设置里关闭所有系统页签
   * 解锁叙事弹窗及其自动跳转。存 localStorage shellbreak.tabUnlockStories，默认开（v!=='0'）。
   * 关掉后 queueStory 直接早退——各 maybeXxxPopup 在 queueStory 之前已置位的记账 flag 仍生效
   * （不会重复触发），只是不再弹窗、不再切页。 */
  function tabUnlockStoriesEnabled() {
    try {
      if (typeof localStorage !== 'undefined' && localStorage) {
        return localStorage.getItem('shellbreak.tabUnlockStories') !== '0';
      }
    } catch (e) {}
    return true;
  }
  function queueStory(o) {
    if (!tabUnlockStoriesEnabled()) return;   // 设置关：不弹解锁叙事、不切页
    /* 详情卡、离线面板等旧路径可能直接调用 hideModal()，没有机会经过
     * 叙事按钮的 onOk。看到覆盖层已经关掉，就把队列从这个中间态解开。 */
    var modal = document.getElementById('modal');
    if (storyQueueBusy && modal && modal.classList.contains('hidden')) storyQueueBusy = false;
    storyQueue.push(o);
    openNextStory();
  }
  function openNextStory() {
    if (storyQueueBusy || !storyQueue.length) return;
    storyQueueBusy = true;
    var o = storyQueue.shift(), done = o.onOk;
    o.onOk = function () {
      if (done) done();
      storyQueueBusy = false;
      openNextStory();
    };
    /* 关闭键专用：只收尾队列、不执行 o.onOk（不切页）。避免「连着修建筑」时
     * 解锁叙事弹窗把玩家强制拽去新页签（客户反馈 2026-11-13）。 */
    o.dismiss = function () {
      storyQueueBusy = false;
      openNextStory();
    };
    SB.ui.render.storyPanel(o);
  }

  /* 科研面板开门那一刻（docs/TECH_TREE_v0.3.md §2.1，台词由用户 2026-09-25 给定）：
   * 建成第 5 座深海藻场 ⇒ 一个叙事弹窗 + 科技页翻开 + 结绳已在树上（已掌握）。
   * 【为什么挂在 pump 上而不是挂在建造按钮里】门的开合本身是派生的（panelOpen 读结绳的
   * cond），要触发只需「条件一旦跨过就播一次」；pump 恰好每 2 秒跑一次、
   * 玩家动作后又补跑一次，两类情况都覆盖：
   *   ① 玩家自己建到第 5 座 → 建造按钮末尾的那次补跑立刻弹；
   *   ② 离线期间跨过去的 → 补算里的 pump 会弹，不会像离线播报那样被吞掉。
   * 【为什么记账先于弹窗】弹窗回调里要切页、要重渲染，把置位放到回调之后，
   * 同一帧的第二次 pump（构建循环里 2 秒一次 + 动作补跑）就会再弹一遍。 */
  function maybeSciencePopup(s) {
    if (!s || !SB.tech || !SB.tech.panelOpen || SB.tech.popupSeen(s)) return;
    if (!SB.tech.panelOpen(s)) return;
    SB.tech.markPopupSeen(s);
    /* 攒到现在的尤里卡一次性摊开（用户 2026-09-26：「尤里卡等解锁科技之后一起展示」）。
     * 放在弹窗**之前**：玩家被弹窗截住注意力时，日志已经把「这段时间亮了哪些科技」铺好了，
     * 关掉弹窗正好接上按钮那句「进入科技页」。
     * 这条路径同时覆盖在线与离线：离线补算期间 pumpTech 传的是 emit=null（不刷屏），
     * 回来时 finishCatchUp 会走同一个 maybeSciencePopup，攒下的一条都不会丢。 */
    SB.tech.flushEureka(s, emit);
    markDirty();
    /* 【为什么把那段解释性 body 删掉（2026-09-26 用户要求）】
     * 原来那段「分得清今天与明天，就得有人去想明天……」是在替玩家解释这一页是什么，
     * 而按钮、页签名、树上高亮的「结绳（已掌握）」已经把同一件事说了三遍。
     * 用户的原话是「这个不要，就显示『科技页解锁』，按钮是『进入科技页』」。
     * 那两句鲛人打结的台词是用户 2026-09-25 亲自给的（见 TECH_TREE_v0.3.md §2.1），
     * 保留 —— 它们是叙事，不是说明。 */
    queueStory({
      kind: 'tech',
      title: '科技页解锁',
      lines: [
        '鲛人将细小坚韧的深海藻类打了个结，「这代表今天，」他说。',
        '随后，他又打了第二个结，「这代表明天。」'
      ],
      ok: '进入科技页',
      onOk: function () {
        if (S === s) setTab('tech');
        var node = document.getElementById('techrow-writing');
        /* ⚠️ 必须显式写 `inline:'center'`。科技页是**横卷**（树比视口宽得多），
         *    默认 inline 是 'nearest' —— 目标在右侧视口外时它不会把 scrollLeft 推过去，
         *    玩家点「进入科技页」之后看到的还是左边空白，结绳在屏幕外几百像素。 */
        if (node && node.scrollIntoView) {
          node.scrollIntoView({ block: 'center', inline: 'center' });
        }
      }
    });
  }

  /* 其余系统页签的开门叙事。门槛全部复用现有系统判定，弹窗只负责记账与表现。 */
  function maybeCivicPopup(s) {
    if (!s || s.civicPopup || !SB.civic || !SB.civic.panelOpen || !SB.civic.panelOpen(s)) return;
    s.civicPopup = true;
    markDirty();
    queueStory({
      kind: 'civic', icon: '▤', title: '市政页解锁',
      lines: [
        '这是鲛人们第一次围坐在同一张石桌旁。',
        '集中食物、分配任务、解决分歧……文明从这里开始。'
      ],
      unlockTitle: '市政系统已开放',
      unlockCopy: '现在可以研究市政、选择政体，并装配政策卡。',
      ok: '进入市政页',
      onOk: function () { if (S === s) setTab('civic'); }
    });
  }

  function maybeFaithPopup(s) {
    if (!s || s.faithPopup || !SB.economy || !SB.economy.resUnlocked || !SB.economy.resUnlocked(s, 'faith')) return;
    s.faithPopup = true;
    markDirty();
    queueStory({
      kind: 'faith', icon: '✧', title: '信仰页解锁',
      lines: [
        '祭司把潮汐、族民与深海火光刻在同一张薄石板上。',
        '但为何每一位祭司对此都有不同的理解呢？'
      ],
      unlockTitle: '信仰系统已开放',
      unlockCopy: '现在可以查看信仰产出、全局加成，并为你的宗教命名。',
      ok: '进入信仰页',
      onOk: function () { if (S === s) setTab('faith'); }
    });
  }

  /* ══ 更新日志提示（2026-10-28 用户拍板：**不再自动弹窗**，改成红点）════════════════
   * 【形态】meta.seenVersion ≠ CFG.VERSION ⇒ 页脚「更新日志」按钮右上角亮一个红点
   *   （class `.btn.has-new`，样式在 css/00-core.css）。玩家自己点开面板 → 记 seenVersion、
   *   熄红点。「更新日志」按钮本身随时可点，不因为已读就消失。
   * 【为什么不再弹】自动弹窗（2026-10-11 立 / 2026-10-25 删 / 2026-10-27 恢复）会在启动
   *   那一刻抢焦点，与「iOS 玩家卡在更新日志点不动」的事故纠缠难分；红点零打扰、不遮挡、
   *   不参与 #modal 竞争，信息也不丢。
   * ⚠️ 用 === 全等比较，不做版本号大小解析：版本名口径已由 v0.MAJOR.MINOR 改为 Ver1.0.x，
   *   解析比较会跟着格式变，全等「名字变了就亮」最稳。
   * ⚠️ 红点**不写 meta**：只有玩家真的点开面板才算「已读」。不点开就没看过，不该算读过
   *   （旧实现是弹完立刻记，玩家秒关窗也算读，正是这套逻辑让「没读到」变成「永远看不到」）。
   * ⚠️ **刻意不依赖存储判断「本会话是否已读」**：seenVersion 写在 localStorage（meta），
   *   而小游戏容器可能「写进去、重载后读不回来」⇒ 每轮启动都判「该版本首次进入」。所以
   *   额外的 `changelogSigned` 是内存态兜底：本会话点开过就一定熄灯，不等存储生效。
   * ⚠️ 红点与解锁叙事/新手引导**互不影响**：那两项仍是启动自动弹（玩家明确要求恢复），
   *   红点是纯视觉角标、不抢焦点、不进 #modal 队列，两者各走各的。 */
  var changelogSigned = false;   // 本会话是否已读（内存态，防存储回读失败导致红点复活）
  function hasUnreadChangelog() {
    if (changelogSigned) return false;
    if (!meta || !SB.CFG || !SB.CFG.VERSION) return false;
    return meta.seenVersion !== SB.CFG.VERSION;
  }
  /* 红点开关：只切 class，样式全在 CSS 里。每次现取 DOM，不缓存引用 ——
   *   bootUi 之前 pump 也可能补跑（页脚节点是静态的，但引用没必要跨模块持有）。 */
  function syncChangelogDot() {
    var btn = document.getElementById('btnChangelog');
    if (!btn || !btn.classList) return;
    btn.classList.toggle('has-new', hasUnreadChangelog());
  }
  /* 玩家真的打开了面板：此刻才算「已读」。 */
  function markChangelogSeen() {
    changelogSigned = true;
    syncChangelogDot();
    if (!meta || !SB.CFG || !SB.CFG.VERSION) return;
    if (meta.seenVersion === SB.CFG.VERSION) return;
    meta.seenVersion = SB.CFG.VERSION;
    SB.state.saveMeta(meta);
  }

  function maybeWorkshopPopup(s) {
    if (!s || s.workshopPopup || !(s.lvl && s.lvl.workshop > 0)) return;
    s.workshopPopup = true;
    markDirty();
    queueStory({
      kind: 'workshop', icon: '⚒', title: '工坊页解锁',
      lines: [
        '砧、锤、绳索与熟稔运用的匠人。',
        '如果一件工具能替我们重复昨天的动作，是不是也能用来做新的创造？'
      ],
      unlockTitle: '工艺制作已开放',
      unlockCopy: '现在可以制造工艺品、购买职业工具，并安装永久升级。',
      ok: '进入工坊',
      onOk: function () { if (S === s) setTab('workshop'); }
    });
  }

  function maybeWonderPopup(s) {
    if (!s || s.wonderPopup || !(s.techs && s.techs.masonry)) return;
    s.wonderPopup = true;
    markDirty();
    queueStory({
      kind: 'wonder', icon: '✦', title: '奇观页解锁',
      lines: [
        '十余名石工师把蓝图摊在石台上，最终成品的线条一路越过了整座巢穴。'
      ],
      unlockTitle: '奇观蓝图已揭晓',
      unlockCopy: '现在可以查看并建造独特奇观；建成后将永久留存并提供增益。',
      ok: '进入奇观页',
      onOk: function () { if (S === s) setTab('wonder'); }
    });
  }

  /* 星图页开门叙事（2026-10-24 用户补：此前星图虽拆出页签 + 门，却无解锁弹窗）。
   * 门 = syncTabLocks 里 star-map 的同一判据（壳已破、壳归 0）；一次性旗标存 run，
   * 离线/读档靠 maybeTabUnlockPopups 的兜底补播。 */
  function maybeStarMapPopup(s) {
    if (!s || s.starMapPopup) return;
    if (!((s.shellOpened || s.breakSettled) && s.shell <= 0)) return;
    s.starMapPopup = true;
    markDirty();
    queueStory({
      kind: 'star-map', icon: '✦', title: '星图页解锁',
      lines: [
        '自鲛人首次抬头望向头顶的天壳，已经过去了不知多少岁月。',
        '但在今天，他们首次望见了冰层后闪熠的群星。'
      ],
      unlockTitle: '星图系统已开放',
      unlockCopy: '现在可以查看欧罗巴、土星，以及本周目已经发射的卫星和空间站。',
      ok: '进入星图页',
      onOk: function () { if (S === s) setTab('star-map'); }
    });
  }

  /* 公司页开门叙事（2026-10-24 用户补：maybeCompanyFound 只管成立公司、从不弹窗）。
   * 门 = 拥有《宏观经济学》（与 syncTabLocks / companyReqMet 同源）。 */
  function maybeCompanyPopup(s) {
    if (!s || s.companyPopup) return;
    if (!(s.civics && s.civics.macroeconomics)) return;
    s.companyPopup = true;
    markDirty();
    queueStory({
      kind: 'company', icon: '🏢', title: '公司页解锁',
      lines: [
        '我们吃生物合成的鱼卵，吃在实验室里生长的海藻，该死，连光合作用都被注册了！'
      ],
      unlockTitle: '公司系统已开放',
      unlockCopy: '系统自动成立藻食与珊瑚两家公司，随成立时间成长，提供对应资源产出加成。',
      ok: '进入公司页',
      onOk: function () { if (S === s) setTab('company'); }
    });
  }

  /* 外交页开门叙事（2026-11-11 用户补：此前外交虽拆出页签 + 门，却无解锁弹窗）。
   * 门 = syncTabLocks / render-pane-war 同源的双门：《导航》或《军事训练》。
   * 台词由用户当次给定，只作单一一段（storyPanel 按 lines 索引取 line_N，
   * wonder / company 也是单行先例）；一次性旗标存 run，离线/读档靠
   * maybeTabUnlockPopups 兜底补播。老档补播口径见 state-migrate.js。 */
  function maybeDiplomacyPopup(s) {
    if (!s || s.diplomacyPopup) return;
    if (!((s.techs && s.techs.navigation) || (s.civics && s.civics.military_training))) return;
    s.diplomacyPopup = true;
    markDirty();
    queueStory({
      kind: 'diplomacy', icon: '⚔️', title: '外交页解锁',
      lines: [
        '军事上得不到的，也休想在谈判桌上得到。'
      ],
      unlockTitle: '七阶敌国战役已开放',
      unlockCopy: '现在可以劫掠、入侵、发动全面战争；逐阶吞并七个敌国，每吞并一国，本局全局产出都会永久提升。',
      ok: '进入外交页',
      onOk: function () { if (S === s) setTab('diplomacy'); }
    });
  }

  /* ERA11/12：研究《掀起帘幕》后，每局只抽定一种终末危机。
   * 危机类型与弹窗已读状态写进本局存档；读档只补播未读序幕，不重新抽签。 */
  function maybeCrisisPopup(s) {
    if (!s || !(s.techs && s.techs.beyond_veil) || !SB.war || !SB.war.startCrisis) return;
    var crisis = SB.war.startCrisis(s);
    if (!crisis || crisis.storySeen) return;
    crisis.storySeen = true;
    markDirty();
    var title = gameText('ui.crisis.name.' + crisis.id);
    var shared = gameText('ui.crisis.story.shared');
    var branchKey = 'ui.crisis.story.' + crisis.id;
    var branchParams = crisis.id === 'machine' ? { variable: 'all_prod' } : null;
    var branch = gameText(branchKey, branchParams);
    queueStory({
      kind: 'crisis',
      crisisId: crisis.id,
      icon: '⚠',
      kicker: gameText('ui.crisis.story.kicker'),
      title: title,
      lines: (shared + '\n' + branch).split(/\r?\n/).filter(function (line) { return !!line; }),
      unlockTitle: gameText('ui.crisis.story.system_title'),
      unlockCopy: gameText('ui.crisis.story.system_description'),
      ok: gameText('ui.crisis.story.enter'),
      onOk: function () { if (S === s) setTab('diplomacy'); }
    });
  }

  function maybeTabUnlockPopups(s) {
    maybeCivicPopup(s);
    maybeFaithPopup(s);
    maybeWorkshopPopup(s);
    maybeWonderPopup(s);
    maybeStarMapPopup(s);
    maybeCompanyPopup(s);
    maybeDiplomacyPopup(s);
    maybeCrisisPopup(s);
  }

  /* 宗教弹窗（用户 2026-09-29）：建立宗教（神学完成）那一刻播一次叙事弹窗，
   * 并永久解锁「轮回」系统。写法刻意镜像 maybeSciencePopup——挂在泵上、记账先于弹窗、
   * 一次性置脏、离线/读档都靠同样的兜底补播。
   * 【触发点 = 玩家写入宗教名】「建立宗教」= 玩家在命名框敲下第一个名字的那一刻，
   *   而不是神学完成——神学只是点亮命名框的前置。把弹窗挂在对 `s.religionName`
   *   非空的判据上，并在 input.js 的命名框 change 里即时调用，覆盖在线；
   *   泵与读档兜底则保证程序化写入 / 老档也能补播。
   * 【记账先于弹窗】同科技弹窗同理：置位放回调之前，避免同一帧第二次泵又弹一遍。
   * 【永久解锁】religionSeen 写进 meta（跨周目），之后每周目重新命名也不会再弹。 */
  function maybeReligionPopup(s) {
    if (!s || !(s.religionName && s.religionName.trim())) return;
    if (meta.religionSeen) return;
    meta.religionSeen = true;
    /* 2026-10-24 成就「立教」（docs/ACHV_DESIGN_v0.3.md §四·6）：与 religionSeen 首真同点位，
     * 与「最快立教」榜同一判据。记账先于弹窗（同本条注上方纪律）。 */
    if (SB.achv) SB.achv.unlockOnce('religion', meta);
    SB.state.saveMeta(meta);
    markDirty();
    queueStory({
      kind: 'prestige', title: '轮回系统解锁',
      lines: [
        '鲛人的诵经声伴随深海的浪潮传遍王国的角落，',
        '祭司们说周期性的暖流与浪潮象征着文明的轮回……',
        '从此，每一次终结这一局都将开启一段新的轮回——轮回点可在轮回商店换取永恒的增益。'
      ],
      ok: '了解'
    });
    /* 「最快立教」榜（平台榜名「最快建立文明」）：religionSeen 首次置真即快照当前墙钟。
     * ⚠️ 只提交一次 —— religionSeen 是跨周目永久字段，第二次进来直接 return，
     *   所以天然只报「历史最早那一局」，与 calcType='best' 的意图一致。
     * ⚠️ 榜 ID 未回填时submitRun 内部会跳过，线上不产生任何请求。 */
    submitRankFirstFaith(s);
  }

  /* ---- 排行榜提交（2026-10-07）----
   * 全部走 SB.rank 的空值兜底：榜 ID 未回填 ⇒ 内部跳过，不请求、不报错、不显示入口。
   * ⚠️ 提分口径集中在 submitRankOnBreak 一处，改榜单口径只改那里。 */

  /* 建立宗教那一刻：报 firstFaith（墙钟秒，整数）。 */
  function submitRankFirstFaith(s) {
    if (!SB.rank) return;
    SB.rank.submitRun([{ key: 'firstFaith', value: s && s.wallT }]);
  }

  /* 命名政体（ERA6 · 神恩与威权 / 层级理论 / 权责对等）：采用这三个新政体之一且尚未起名时，
   *   弹窗让玩家给政体起名（显示名 = 玩家名 + 后缀：圣座国 / 联盟 / 同盟；城堡随之更名）。
   * ⚠️ 无 DOM 环境（e2e 沙箱）直接 return —— 不写 govName、不报错，命名是纯 UI 行为。
   * ⚠️ 复用 #modal / #modalBox 遮罩 + data-modal-close 关闭通道（与排行榜选择面板同款）。 */
  var pendingGovName = null;
  function maybeGovNamingPopup(s, govId) {
    if (!s || (s.govName && s.govName.trim())) return;
    if (typeof document === 'undefined') return;          // e2e / 无 DOM 跳过
    var modal = document.getElementById('modal');
    var box = document.getElementById('modalBox');
    if (!modal || !box) return;
    pendingGovName = { s: s, gov: govId };
    var suf = (SB.civic && SB.civic.govTitleSuffix) ? SB.civic.govTitleSuffix(govId) : '';
    box.innerHTML =
      '<div class="modal-hd"><b>' + gameHtml(gameText('game.government.naming.title', {
        governmentTitle: suf
      }, '命名你的' + suf)) + '</b>' +
        '<button type="button" class="modal-x" data-modal-close="1" aria-label="' + gameHtml(gameText('ui.action.close', null, '关闭')) + '">×</button></div>' +
      '<div class="modal-bd"><p>' + gameHtml(gameText('game.government.naming.prompt', {
        governmentTitle: suf, maxCharacters: 16
      }, '为你的' + suf + '起一个名字（最多 16 字）：')) + '</p>' +
        '<input id="govNameInput" type="text" maxlength="16" placeholder="' + gameHtml(gameText('game.government.naming.placeholder', null, '如：深渊')) + '" autocomplete="off" />' +
        '<div class="chg-foot"><button type="button" class="btn" id="govNameOk">' + gameHtml(gameText('game.government.naming.confirm', null, '确定')) + '</button></div></div>';
    var ok = document.getElementById('govNameOk');
    if (ok) ok.onclick = confirmGovName;
    if (SB.ui.render.resetModalChrome) SB.ui.render.resetModalChrome();
    modal.classList.remove('hidden');
    if (document.body) document.body.classList.add('modal-open');   // body.modal-open 复用 tab 禁用规则
    var inp = document.getElementById('govNameInput');
    if (inp) inp.focus();
  }
  function confirmGovName() {
    var t = pendingGovName; pendingGovName = null;
    if (!t) return;
    var inp = document.getElementById('govNameInput');
    var nm = inp ? (inp.value || '').trim() : '';
    if (!nm) {
      var suf = (SB.civic && SB.civic.govTitleSuffix) ? SB.civic.govTitleSuffix(t.gov) : '';
      nm = gameText('game.government.default_name', { governmentTitleSuffix: suf }, '无名' + (suf || '之国'));
    }
    t.s.govName = nm.slice(0, 16);
    markDirty();
    var modal = document.getElementById('modal');
    if (modal) { modal.classList.add('hidden'); if (document.body) document.body.classList.remove('modal-open'); }
  }

  /* 公司系统（ERA4 市政《宏观经济学》解锁，2026-10-31 母门前移）：宏观经济学完成那一刻自动成立藻食/珊瑚两家公司。
   * 其余行业按各自 req 逐家成立（钢铁挂 ERA4《工坊学校》市政 / 仓储挂 ERA5《城市化》市政 /
   * 科研挂 ERA6《化学》/ 工艺挂 ERA6《热力锻锤》/ θ金属挂 ERA8《生物材料》）。
   * 行业池与名字池在 src/companies.js（独立数据层，日后加行业只改那一处）。
   * ⚠️ 2026-10-13 改「单独关闭」：逐家公司独立判定 —— 每家只在「未成立且未被玩家解散」时自动成立，
   *   玩家已解散的那家（companyState[res].closed=true）绝不自动复建，必须手动「重建」。
   * 触发点 = 检测到 s.civics.macroeconomics 为真；泵每 TECH_PUMP 秒扫一次，逐家补成立。
   * 离线补算不跑本系统（与自动升级/自动制作同一道「只在线」闸门），但读档后下一趟泵会补成立。 */
  function maybeCompanyFound(s) {
    if (!s) return;
    if (!(s.civics && s.civics.macroeconomics)) return;
    if (!SB.COMPANIES) return;
    if (!s.companyNames) s.companyNames = {};
    var any = false;
    for (var i = 0; i < SB.COMPANIES.length; i++) {
      var c = SB.COMPANIES[i];
      /* 逐家前置（科技/市政）：公司本身需《宏观经济学》(ERA4·L3) 已解锁；req 只需不早于母门。
       * 前置未满足 ⇒ 不自动成立（等玩家研究到该科技/市政，下趟泵再补成立）。 */
      if (SB.companyReqMet && !SB.companyReqMet(s, c)) continue;
      var st = SB.companyState ? SB.companyState(s, c.res) : null;
      if (!st) continue;
      if (st.closed) continue;                // 玩家已解散 ⇒ 不自动复建，等手动「重建」
      if (st.epoch && st.epoch > 0) continue; // 已成立，跳过
      st.epoch = s.t || 0;
      if (!s.companyNames[c.res]) s.companyNames[c.res] = SB.pickCompanyName(c.res);
      any = true;
    }
    if (any) markDirty();
  }

  /* ---- 定期上报（2026-10-11 用户拍板「过一段时间就自动报一次」）----
   * 只报 3 个数值榜：dev / wonder / cycle。它们是「当前快照」，平台 calcType='best'
   * 保留历史最高分 ⇒ 周期重报只会往上走，不会污染。
   * ⛔ 时间榜（fastest / firstFaith）绝不走这条路：重复提交会用更慢的时间覆盖
   *   历史最佳，而平台对 asc+best 的合并语义不可证——冒这个险不值。
   *   它们保持里程碑触发（立教 / 破壳），口径不变。
   * 节流双闸：① RANK_PERIOD 墙钟 5 分钟（主循环只在活跃时跑 ⇒ 后台标签页天然不报）；
   *           ② 值比上次实发的高才发（三个口径都单调不减），零变化不发请求。
   * rankLast 与破壳上报共用：submitRankOnBreak 发出的值也记进来，避免结算后重复发。
   * 口径：dev/wonder 与破壳完全一致（breakReport 复算 / countWonders）；
   *   cycle 用 m.cycle（= 合格轮回次数，2026-11-06 起与破壳上报同口径：doBreak 先 +1 再上报，
   *   所以这条定期上报不再需要 +1，也不会被「重开本周目」推高）。 */
  var RANK_PERIOD = 5 * 60 * 1000;   // 5 分钟墙钟
  var rankLast = {};                 // key -> 上次实发的整数值（floor 后，与 toScore 同规）

  function submitRankPeriodic() {
    if (!S || !SB.rank || !(SB.rank.available && SB.rank.available())) return;
    var r = (SB.prestige && SB.prestige.breakReport) ? SB.prestige.breakReport(S) : null;
    var m = SB.game.meta ? SB.game.meta() : {};
    var entries = [];
    var dev = r ? Math.floor(r.developmentScore || 0) : 0;
    if (dev > (rankLast.dev || 0)) entries.push({ key: 'dev', value: dev });
    var w = countWonders(S);
    if (w > (rankLast.wonder || 0)) entries.push({ key: 'wonder', value: w });
    var c = m.cycle || 0;
    if (c > (rankLast.cycle || 0)) entries.push({ key: 'cycle', value: c });
    /* 最多轮回点：累计获得量单独记账，兑换往返不会重复计入 ⇒ calcType:best 取历史最大。
     * 入口 4→5 项仍 ≤ submitScores 单次 5 条上限（破壳上报走另一条 5 条专用路径）。 */
    var td = Math.floor(m.tideEarnedTotal || 0);
    if (td > (rankLast.tide || 0)) entries.push({ key: 'tide', value: td });
    var star = Math.floor((m.stardustEarned || 0));
    if (star > (rankLast.star || 0)) entries.push({ key: 'star', value: star });
    if (!entries.length) return;
    for (var i = 0; i < entries.length; i++) rankLast[entries[i].key] = entries[i].value;
    SB.rank.submitRun(entries, function (done, sent) {
      if (root.console && sent > 0) root.console.log('[rank] 定期上报：算得出 ' + done + ' 项，实发 ' + sent + ' 条');
    });
  }

  /* 破壳结算那一刻：一次性提交（fastest/wonder/cycle/star/tide 共 5 项，正好卡在 submitScores 的 5 条上限）。
   * ⛔ 通关口径（用户 2026-10-07 拍板）：**只认「凿穿 + 已建神学」**。
   *   依据 prestige.qualified(s) = !!s.civics.theology —— 壳凿穿但没建神学的局
   *   r.locked=true、轮回点归 0，那种局不该出现在「最快通关」榜首。
   *⚠️ 用 wallT 而非 s.t：s.t 是逻辑秒、吃倍速，广告 2× 会让时间腰斩。
   *⚠️ dev（综合发展分）从本路径移除、改走 submitRankPeriodic（同样单调不减、5 分钟节流），
   *   把第 5 个配额让给 tide（最多轮回点），使破壳即时上榜。 */
  function submitRankOnBreak(s, report) {
    if (!SB.rank || !report) return;
    var m = SB.game.meta ? SB.game.meta() : {};
    /* 2026-10-27：这条注释一直写「只认『凿穿 + 已建神学』」，但判据此前只做了「已建神学」。
     * 于是「研究完神学就提前轮回」（六态里的合法路径，壳可能还剩几十万）也会提交 fastest，
     * 「最快通关」榜能被几分钟一局的提前轮回刷掉。report.wasOpened 由 prestige.doBreak
     * 在改状态**之前**快照（= 当时 shell<=0），正常破壳恒真、提前轮回恒假。 */
    var valid = !report.locked && report.wasOpened === true;
    var entries = [];
    if (valid) {
      entries.push({ key: 'fastest', value: s.wallT });
    }
    /* 这三个不依赖「有效通关」：建成即算，锁不锁都有意义。 */
    entries.push({ key: 'wonder', value: countWonders(s) });
    /* 2026-11-06：cycle 的 +1 已挪进 prestige.doBreak（过资格门那一刻），这里直接报现值。
     * 旧写法 `(m.cycle||0)+1` 依赖「startRun 时才涨」，收紧后若再 +1 会让本榜单虚高 1。
     * ⚠️ 不合格局也会走到这里（r.locked 分支），此时 cycle 未涨、报的是旧值 ⇒ best 榜不动。 */
    entries.push({ key: 'cycle', value: (m.cycle || 0) });
    entries.push({ key: 'star', value: Math.floor((m.stardustEarned || 0)) });   // 最多星屑：累计获得量（与「最多轮回点」用 tideEarnedTotal 同口径）；calcType:best 自动取历史最大
    /* 最多轮回点：累计获得量单独记账，兑出再兑回不改变总获得数。占满第 5 条配额。 */
    entries.push({ key: 'tide', value: Math.floor(m.tideEarnedTotal || 0) });
    /* 记入定期上报的去重表：破壳刚发过的高值，5 分钟后的定期拍就不会重发同值。 */
    for (var i = 0; i < entries.length; i++) rankLast[entries[i].key] = Math.floor(entries[i].value);
    SB.rank.submitRun(entries, function (done, sent) {
      if (root.console && sent > 0) {
        root.console.log('[rank] 破壳提交：算得出' + done + ' 项，实发 ' + sent + ' 条');
      }
    });
  }

  function countWonders(s) {
    var n = 0;
    if (s && s.wonders) for (var k in s.wonders) if (s.wonders[k]) n++;
    return n;
  }

  // ---- 主循环（墙钟驱动）----
  var last = 0;
  var STEP = 0.1;                   // 逻辑步长（秒）。与渲染解耦，保证数值与帧率无关
  var FAST_SPEED_THRESHOLD = 10;    // 高倍速改走既有离线分段积分器，避免每 0.1 秒重算整套经济
  var OFFLINE_STEP = (SB.CFG && SB.CFG.OFFLINE_STEP != null) ? SB.CFG.OFFLINE_STEP : 2;  // 单一来源：只读 src/config.js 的 CFG.OFFLINE_STEP，避免两套常量漂移
  /* 补算专用步长（2026-11-17，见 CFG.OFFLINE_CATCHUP_STEP 的注释）：
   * 只给 drainCatchUp 用；在线 30× 快进仍走 OFFLINE_STEP，手感不变。
   * 兜底值与 config 一字不差（e2e 沙箱可能未注入全 CFG）。 */
  var CATCHUP_STEP = (SB.CFG && SB.CFG.OFFLINE_CATCHUP_STEP != null) ? SB.CFG.OFFLINE_CATCHUP_STEP : 8;
  /* 2026-10-24 分级离线（用户拍板）：离开多久以内算「短暂」⇒ 静默补算（不弹闸门 / 结算）。
   * 单一来源同 OFFLINE_STEP：只读 src/config.js 的 CFG.OFFLINE_SETTLE_MIN；
   * e2e 沙箱里 SB.CFG 可能未注入全，兜底 1800 与 config 保持一字不差。 */
  var OFFLINE_SETTLE_MIN = (SB.CFG && SB.CFG.OFFLINE_SETTLE_MIN != null) ? SB.CFG.OFFLINE_SETTLE_MIN : 1800;
  /* 时间真值有两个：
   *   ① 墙钟（Date.now）→ 用来判断「玩家离开过多久」，补算离线收益；
   *   ② 帧钟（performance.now）→ 用来决定这一帧推进多少逻辑时间。
   * 以前只跑「回调次数 × 固定步长」，后台标签页里浏览器把定时器节流到 1 次/秒
   * （Chrome 满 5 分钟进一步降到约 1 次/分），时间就跟着被稀释甚至冻住。 */
  var MAX_STEP = 5;                 // 单次回调最多推进 5 秒逻辑时间，防止切回前台一次算爆
  var CATCHUP_BUDGET = 225;         // 离线补算每帧的毫秒预算（占空比 = 225 ÷ 主循环间隔250ms = 90%，与旧 100ms/90 同比例，补算墙钟耗时不变）
  /* ⚠️ 2026-10-13 50→90（用户拍板「ab一起做」的 A 项）：补算期间整个界面被离线闸门
   *   modal 锁死、无需交互响应，50 当年是保守占位（见 planCatchUp 注的历史：8 时曾 12.5×）。
   *   90 ⇒ 墙钟 ≈ 纯算量 ÷ 0.9，8h 满档桌面从 ~45s 压到 ~25s（叠加 tech.mul 记忆化后更低）。
   * ⚠️ 2026-10-20 B 项省电：主循环 100ms→250ms，CATCHUP_BUDGET 同比例 90→225 保住 90% 占空比。 */
  var PANE_REFRESH = 2000;          // 面板（整块重画那种）的刷新周期，毫秒 **墙钟**
  var TICK_MS = 250;                // 主循环间隔（2026-10-20 B 项省电：10Hz→4Hz）。模拟靠 loop.acc 墙钟累加器驱动，降频不影响推进速度。

  function refreshLoopUi(now) {
    var paneDue = now - (loop._lastPane || 0) >= PANE_REFRESH;
    if (document.hidden) {
      // 后台音乐继续切曲。可见性恢复时再按最新状态画一次。
      if (paneDue) {
        loop._lastPane = now;
        if (SB.audio && SB.audio.sync) SB.audio.sync();
      }
      return;
    }
    // 等手势结束再替换面板，避免按钮在按下与松开之间消失。
    if (!dirty && paneDue && !(SB.ui.isPanePointerInteracting && SB.ui.isPanePointerInteracting())) {
      loop._lastPane = now;
      dirty = true;
    }
    if (!dirty && uiIdle && now - (loop._lastUiPaint || 0) < 1000) return;
    loop._lastUiPaint = now;
    if (dirty) renderAll(); else SB.ui.render.renderTick();
  }

  function loop() {
    var now = (root.performance && performance.now) ? performance.now() : Date.now();
    var wall = Date.now();
    var batchStart = now, batchTicks = 0, batchFastTicks = 0;
    var batchGameStart = S && S.t;
    if (!last) last = now;

    /* 浏览器会把后台标签页的 interval 降到每分钟一次。AI 正在运行时，这段间隔
     * 仍应按当前游戏倍速结算；否则页面一隐藏就被误当成普通离线，回到 1×并弹出
     * 离线结算遮罩。只认浏览器内 AI 的运行状态，不改变暂停 AI 时的离线规则。 */
    var aiRunning = !!(SB.aiPlayer && SB.aiPlayer.isRunning && SB.aiPlayer.isRunning());
    var hiddenAI = !!(document && document.hidden && aiRunning);
    var resumedHiddenAI = !!(!document.hidden && loop._lastAiHidden && aiRunning);
    var acceleratedBackgroundAI = hiddenAI || resumedHiddenAI;
    loop._lastAiHidden = hiddenAI;

    /* 离开过的间隙：后台期间定时器基本不跑，这里在下次回调时才算得出来，
     * 于是「离线补算」和「切回前台补算」是同一条路径。 */
    /* ⚠️ 2026-11-03（玩家报「挑战中破壳后游戏卡着不动」）：这里原带 `!S.broken`。
     *   破壳后 ERA10 是正文内容（发射场 → 戴森球 → 星图），离开一段同样要给离线收益；
     *   带 broken 门等于「破壳后切后台 = 白挂」。真正的暂停由各模块自判（削壳/钻机/星空槽）。
     *   同批拆掉的还有：主循环 while(1131)、广告时间银行、UI 刷新、自动存档、退出 flush。 */
    if (loop.job && document && document.hidden && !loop._catchupHiddenAt)
      loop._catchupHiddenAt = loop._lastWall || wall;
    if (S) {
      var gap = loop._lastWall ? Math.max(0, (wall - loop._lastWall) / 1000) : 0;
      /* 2026-10-24 分级离线：gap ≥ OFFLINE_MIN 都要补算（挂机收益一分不少），
       * 但 gap < OFFLINE_SETTLE_MIN（30min，用户拍板）时静默补算——
       * 回个消息、切窗几分钟不该被「离线结算三连」糊脸。 */
      if (!loop.job && !acceleratedBackgroundAI
          && (S.offlineCatchup || gap >= SB.CFG.OFFLINE_MIN)) {
        planCatchUp(S, gap, gap < OFFLINE_SETTLE_MIN);
      } else if (loop.job && !acceleratedBackgroundAI && !loop._catchupHiddenAt
          && gap >= SB.CFG.OFFLINE_MIN) {
        /* 可见页被系统挂起时补入暂停间隙；普通 250ms 主循环间隔不会被重复记入队列。 */
        extendCatchUpJob(loop.job, gap);
      }
    }
    if (loop.job && !(document && document.hidden)) drainCatchUp(CATCHUP_BUDGET);
    loop._lastWall = wall;

    /* 排行榜墙钟计时（wallT）：**真实流逝秒**，不吃游戏倍速。
     * ⚠️ 为什么不能用上面的 elapsed：它被 MAX_STEP 截断（单帧最多 5 秒），
     *   拿它累加会在卡顿/切后台时少算时间。
     * ⚠️ 为什么不用 s.t：那是逻辑秒，吃倍速（广告 2× 等），拿它当「最快通关」
     *   等于奖励氪金与挂机。
     * ⚠️ 离线也照涨（游戏本就支持离线补算）；要「有效游玩时长」得再扣离线段，那是另一口径。
     * ⚠️ 补算期间（loop.job）同样要涨 —— 墙钟确实在走，且 offlineCap 已封顶。 */
    /* 排行榜墙钟计时：破壳后照走（同一批拆门：破壳不是本局终点）。 */
    if (S && loop._wtPrev) {
      var wtGap = (wall - loop._wtPrev) / 1000;
      /* 上限守卫：单次差值超过 1 天基本是机器被挂起/系统休眠了，那段时间不该算成绩。
       * ⚠️ 门槛用字面量 86400而不是 SB.CFG.OFFLINE_MIN —— 后者语义是
       *   「间隙多久才算离线补算」（60秒），拿来当墙钟累加上限是两个不同的东西。
       *   （e2e沙箱里 SB.CFG 可能未注入全，别在首帧热路径上依赖它做除零/比较。） */
      if (wtGap > 0 && wtGap < 86400) S.wallT += wtGap;
    }
    loop._wtPrev = wall;

    /* 定期排行榜上报（见 submitRankPeriodic 注释）：启动后 ~60s 先发一次
     * （_rankWall 预回拨 PERIOD−60s），老玩家的历史轮回数/发展分尽快上榜；
     * 之后每 5 分钟墙钟一拍。离线补算期间（loop.job）跳过——补算完的下一拍马上会报。 */
    if (S && !loop.job) {
      if (!loop._rankWall) loop._rankWall = wall - RANK_PERIOD + 60000;
      if (wall - loop._rankWall >= RANK_PERIOD) { loop._rankWall = wall; submitRankPeriodic(); }
    }

    var rawElapsed = Math.max(0, (now - last) / 1000);
    var elapsed = Math.min(acceleratedBackgroundAI ? SB.CFG.OFFLINE_MIN : MAX_STEP, rawElapsed);
    last = now;
    /* ══ 2026-11-17 补算期总闸门（玩家报「离线 8h 回来补算 10 分钟、进度十几秒才涨 1%、
     *    最后 80% 卡没了」）══
     * 【为什么需要】补算不是独立循环，它挂在主循环里：每 250ms 只拿前 CATCHUP_BUDGET(225ms)
     *   算数，剩下的 renderAll / renderTick / tickStar / 点击事件 / 新手引导 / 挑战判定
     *   全排在它**后面**同一轮里。于是真实周期 = 225 + X ms，补算的占空比被 X 稀释成
     *   225/(225+X)。而这段时间整个界面被离线闸门 modal 盖死，玩家根本看不见重建结果
     *   ⇒ 这些工作是纯浪费，只会把补算的墙钟拖长。
     * 【闸门盖着就该什么都不画】补算期间直接 return，算完那一帧自然回落到完整流程
     *   （那时 loop.job 已由 finishCatchUp 清掉），全量重建也就自动补上了。
     * ⚠️ 保留三件事，缺一个就出问题：
     *   ① loop.acc 归零 —— 补算期流逝的墙钟已在 drainCatchUp 里按真实秒算过，
     *      不能再攒进 acc 等补算结束按实时推第二遍（原实现会攒到 backlogCap=60 秒，
     *      补算一结束就一口气多推 60 秒，是既有的重复计时）。
     *   ② loop._lastPane **不更新** —— 于是补算结束的第一个 now - _lastPane 必然 ≥
     *      PANE_REFRESH，PANE_REFRESH 那条分支会自动置脏并触发那一次「补做全量」，
     *      不需要另写调用点（少一处就少一处漂移）。
     *   ③ 存档不能停 —— 它是「补算中途被杀、重启还能续算」的唯一保障：snapshot 里的 _ts
     *      与已推进进度是同一次落盘，重启后 gap 从 _ts 起算。频率 5s→30s：
     *      8h 补算只落 4 次左右，被杀最多丢 30 秒，换回来的主线程时间更值。 */
    if (loop.job) {
      loop.acc = 0;
      if (now - (loop._lastSave || 0) > 30000) {
        loop._lastSave = now;
        SB.state.saveRun(snapshot(S));
      }
      return;
    }
    /* 广告时间银行按**真实墙钟**流逝（不看倍速）：开着开关且还有余额时，这一帧扣掉 elapsed 毫秒。
     * 扣到 0 的那一帧置脏一次，让顶栏立刻从「2× 生效」翻成「无加速」。开关关着时冻结余额 = 囤着不用。 */
    /* 广告时间银行按**真实墙钟**流逝（不看倍速）：开着开关且还有余额时，这一帧扣掉 elapsed 毫秒。
     * 扣到 0 的那一帧置脏一次，让顶栏立刻从「2× 生效」翻成「无加速」。开关关着时冻结余额 = 囤着不用。
     * ⚠️ 只在**在线**扣：离线补算期间（loop.job=true）由 drainCatchUp 按真实离线秒统一扣减（且吃 2×），
     *    这里加 !loop.job 守卫，避免离线时既被 nibble 又不给 2× 进度的双重错账。 */
    if (!loop.job && S && S.ad && S.ad.on && S.ad.ms > 0) {
      var adWas = S.ad.ms > 0;
      S.ad.ms = Math.max(0, S.ad.ms - elapsed * 1000);
      if (adWas && S.ad.ms === 0) dirty = true;
    }
    var frameGameSeconds = elapsed * speed * adMul();
    var backlogCap = acceleratedBackgroundAI
      ? Math.max(SB.CFG.OFFLINE_MIN, frameGameSeconds)
      : Math.max(MAX_STEP, SB.CFG.OFFLINE_MIN);
    loop.acc = Math.min((loop.acc || 0) + frameGameSeconds, backlogCap);
    var fastOnline = speed >= FAST_SPEED_THRESHOLD && SB.offline && SB.offline.integrateFoodPop;
    var fastClock = fastOnline ? { tp: loop._tp || 0 } : null;
    /* 补算进行中时暂停实时推进：这段墙钟时间已经在补算里算过了，
     * 再叠加实时 tick 就是重复计时。 */
    /* ⚠️ 2026-11-03：这里原本是 `while (… && S && !S.broken)`。
     *   Ver1.0.13 只删了 economy-tick.js 首行的 `if (s.broken) return;`，门却留在这里 ——
     *   tick 压根不被调用，删早退等于零效果，破壳后依旧全停（玩家报的就是这个）。
     *   破壳后该停的东西各自判：削壳 shell.tickShell、钻机 economy.hydroAlloc、
     *   挑战限制 challenges.active()。本局唯一终点 = 玩家主动轮回（askResetRun）。 */
    while (!loop.job && loop.acc >= STEP && S) {
      var onlineDt = STEP;
      if (fastOnline) {
        /* 30× 在线要求约 300 个完整 economy.tick/秒；浏览器主线程追不上时，
         * loop.acc 会顶到 60 秒上限并丢掉新增时间。复用离线已在用的事件分段：
         * 每段至多 OFFLINE_STEP，且在季节、生育、饥荒、保温阈值和 2 秒自动化泵处切开；
         * 经济资源仍走同一个 tick，食物/人口走与 0.1 秒参考路径对齐的积分器。
         * 这只在高倍速启用；1×至 9×仍保留逐 0.1 秒精确路径。 */
        onlineDt = offlineStep(S, fastClock, loop.acc);
        var onlineT0 = S.t;
        SB.economy.tick(S, onlineDt, emit, { skipFoodPop: true, skipHappy: true });
        /* 破壳后人口/食物照常推进（同一批拆门）：挑战成绩已由破壳快照定格，
         *   破壳后的人口变化不会再改写判定，所以这里没有理由冻结。 */
        SB.offline.integrateFoodPop(S, onlineDt, { t0: onlineT0 }, emit);
        batchFastTicks++;
      } else {
        SB.economy.tick(S, onlineDt, emit);   // 天壳推进在 tick 内完成（基础削壳 + 祭坛削壳）
      }
      batchTicks++;
      /* ERA4（2026-10-01）：换季发放资源。标记在 tick 内由 economy.seasonTurn 置位，
       * 这里在 tick 返回后、状态已自洽处发放——避免在 tick 内 call rates() 触发原生段错误。 */
      if (S._seasonGrantPending) { SB.economy.seasonGrant(S); S._seasonGrantPending = false; }
      loop.acc -= onlineDt;
      if (fastOnline) fastClock.tp += onlineDt;
      else loop._tp = (loop._tp || 0) + onlineDt;
      var pumpDue = fastOnline ? fastClock.tp >= TECH_PUMP - 1e-9 : loop._tp >= TECH_PUMP;
      if (pumpDue) {
        if (fastOnline) fastClock.tp = Math.max(0, fastClock.tp - TECH_PUMP);
        else loop._tp = 0;
        pumpTech(S, emit); pumpCivic(S, emit);
        /* 轮回商店自动研究：沿用两类节点的标准门禁；只在在线逻辑泵运行，离线不替玩家投入科技/市政点。 */
        if (SB.autoResearch && SB.autoResearch.tick) SB.autoResearch.tick(S, meta, emit);
        maybeReligionPopup(S); maybeCompanyFound(S); maybeTabUnlockPopups(S);
        /* 区域建筑自动建造/升级：只挂在线泵——离线补算（line ~363）
         * 不调它，离线只结算产出、不替玩家花资源（与离线闸门同一精神）。 */
        if (SB.habitat && SB.habitat.autoTick) SB.habitat.autoTick(S, emit);
        /* 工坊自动制作槽（2026-10-07）：与生息区自动升级同一拍、同一道「只在线」闸门 ——
         * 离线补算不替玩家把原料转成制品（离线只结算产出）。语义见 workshop.autoTick。 */
        if (SB.workshop && SB.workshop.autoTick) SB.workshop.autoTick(S, emit);
      }
    }
    if (fastOnline) loop._tp = fastClock.tp;
    loop._lastBatchTicks = batchTicks;
    loop._lastBatchFastTicks = batchFastTicks;
    loop._lastBatchMs = Math.max(0, ((root.performance && performance.now) ? performance.now() : Date.now()) - batchStart);
    loop._lastBatchSimSeconds = S && typeof batchGameStart === 'number' ? Math.max(0, S.t - batchGameStart) : 0;

    /* 星空槽推进（2026-10-13 镜像破壳：破壳后由文明推力被动累积到 STAR_CAP）。
     * ⚠️ 不能放 economy.tick 里 —— tick 里没有这条路径（削壳在第 8 步，星空槽与它无关）。
     *   故挂在这里：只要 S 存在就按真实帧时推进；tickStar 内部自己判「没破壳不累积」。
     *   离线补算走 drainCatchUp（同语义、按真实离线秒推进）。
     * ⚠️ 2026-11-03：删掉了「未结算时冻结星空槽」的外层闸。破壳不再需要玩家做选择，
     *   而那个闸会让「破壳后一直不结算」的局永远攒不到星空 —— 现在破壳即开始累积。 */
    if (S) SB.shell.tickStar(S, elapsed * speed * adMul(), emit);

    /* ⚠️ 2026-11-03：这块原先是 `if (S && !S.broken) { … }`，把**UI 刷新**也一起关掉了 ——
     *   破壳后界面连顶栏、资源数字都不再重绘，玩家看到的就是「游戏卡死」（玩家反馈原话）。
     *   现在只把「壳面相关」的跑动留在 !broken 里，UI 与自动点击无条件跑。 */
    if (S && !S.broken) {
      /* 点击时间事件（天壳震动等）：只在线推进——离线补算 drainCatchUp 不跑本系统。
       * 用墙钟节流（events.update 内部），不随倍速放大。事件模块自带独立 RNG，不碰 SB.rng。
       * 破壳后没有壳面可震，omen 事件也属于破壳前期内容，故保留 !S.broken。 */
      if (SB.events) SB.events.update(S, emit);
      /* 自动拾取点击事件（轮回商店 autoEvent）：只在线（!loop.job）。出现即领，玩家无需点 #omen 横幅。 */
      if (!loop.job && SB.autoplay) SB.autoplay.autoEventClaim(S, emit);
      /* 新手引导走查：每帧（或每 2 秒 pane 刷新）评估推进条件并重定位高亮。
       * 无 DOM / 未激活时内部早退，不影响正常循环与 e2e。破壳后引导早已走完，留在本门内。 */
      if (!document.hidden && SB.onboarding && SB.onboarding.tick) SB.onboarding.tick(S);
    }
    if (S) {
      refreshLoopUi(now);
      /* 自动采集点击（轮回商店 autoClick，N 次/真实秒）：只在线（!loop.job），用帧钟 elapsed 累计，
       * 不随倍速放大——倍速只加快世界、不加快自动点击节奏。
       * 破壳后照跑：这是玩家花钱买的常驻能力，破壳不退还、也不该停。 */
      if (!loop.job && SB.autoplay && SB.autoplay.autoClick) SB.autoplay.autoClick(S, elapsed, emit);
    }
    if (S && SB.challenges && SB.challenges.evaluate) SB.challenges.evaluate(S, meta);
    if (S) flushChallengePopup();
    /* 存档节流：localStorage 写入较贵，5 秒一次足够。
     * ⚠️ 2026-11-03：原先带 `!S.broken`。破壳后 s.broken 会一直为真到换局（stay() 已删），
     *   这条门会让破壳后的整个 ERA10 进度**永不落盘**，而手动存档那边还会报「存档保护」。
     *   破壳只是里程碑，不是异常态 ⇒ 破壳后照常自动存档。 */
    if (S && now - (loop._lastSave || 0) > 5000) {
      loop._lastSave = now;
      SB.state.saveRun(snapshot(S));
    }
  }

  function offlineCap(s) {
    var step = SB.CFG.OFFLINE_PERK_STEP || 0;
    var lv = (s && s.perk && s.perk.offline) || 0;
    return SB.CFG.OFFLINE_CAP * (1 + step * lv);
  }
  function gameText(key, params, fallback) {
    var value = SB.i18n && SB.i18n.t ? SB.i18n.t(key, params) : '';
    if (value) return value;
    return String(fallback == null ? '' : fallback).replace(/\{([^{}]+)\}/g, function (match, name) {
      return params && params[name] !== undefined && params[name] !== null ? String(params[name]) : match;
    });
  }
  /* 2026-11-25：读档/导入迁移卸下安那其禁装卡后的玩家可见说明。
   * 临时字段由 state.migrateRun 包装器挂上，所有入口统一在这里消费并删除，
   * 避免它跟着 JSON.stringify 落进存档（下一轮读档的白名单也会过滤它）。 */
  function reportUnseatedChallengeCards(run) {
    if (!run || !run._unseatedChallengeCards || !run._unseatedChallengeCards.length) return false;
    var names = run._unseatedChallengeCards.map(function (id) {
      var def = null, list = SB.POLICIES || [];
      for (var i = 0; i < list.length; i++) if (list[i].id === id) { def = list[i]; break; }
      return (def && SB.civic && SB.civic.policyName)
        ? SB.civic.policyName(def) : ((def && def.name) || id);
    });
    var sep = (SB.i18n && SB.i18n.getLocale && SB.i18n.getLocale() === 'en-US') ? ', ' : '、';
    log(gameText('game.save.challenge_cards_unseated.log', { cardNames: names.join(sep) },
      '安那其挑战禁用的卡已从政策槽卸下：' + names.join(sep) + '。卡仍在卡池中，可重新装备。'));
    delete run._unseatedChallengeCards;
    return true;
  }
  function gameError(key, params, fallback) {
    var error = new Error(gameText(key, params, fallback));
    error.playerTextLocalized = true;
    return error;
  }
  function gameHtml(value) {
    return String(value == null ? '' : value).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function fmtDur(sec) {
    var h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60);
    var seconds = Math.floor(sec % 60);
    var key = h > 0 ? 'game.duration.hours_minutes' : 'game.duration.minutes_seconds';
    var params = h > 0 ? { hours: h, minutes: m } : { minutes: m, seconds: seconds };
    var fallback = h > 0 ? h + ' 小时 ' + m + ' 分' : m + ' 分 ' + seconds + ' 秒';
    return gameText(key, params, fallback);
  }
  function RESS_KEYS() { return SB.RESS ? Object.keys(SB.RESS) : []; }

  /* 离线补算：稳定区间按事件边界批量调用经济 tick，
   * 季节、科技/市政泵、生育、饥饿死亡和食物耗尽处切开；最大步长与泵周期同为 2 秒。
   * 8 小时无暖石低库存段时，tick 调用从 288000 次降至约 14400 次（约 20×）；
   * 结果允许小幅近似误差，随机冻伤也按子步累计概率处理。
   * 仍拆成「计划 → 每帧只花 CATCHUP_BUDGET 毫秒 → 做完发一条播报」。
   * 墙钟耗时 = 纯算量 ÷ 占空比，占空比 = CATCHUP_BUDGET ÷ 主循环间隔(250ms)。
   *   CATCHUP_BUDGET=90 ⇒ 占空比约 90% ⇒ 纯算量摊到约 1.11 倍墙钟。
   * 配合 economy.tick 内聚合缓存（globalMul/gatherMul 等每 tick 只算一次）+
   * tech.mul 按 techVer 记忆化（2026-10-13，省掉每 tick 12 次全表重扫），
   * 当前调用量及与 0.1 秒基准的差异由 sim/offline-fastforward.mjs 对照。 */
  function cloneOfflineTable(source) {
    var copy = {}, key;
    for (key in source) copy[key] = source[key];
    return copy;
  }
  function captureCatchUp(j) {
    return {
      version: 1,
      left: j.left, total: j.total, secs: j.secs, cap: j.cap,
      uncountedSecs: j.uncountedSecs, before: cloneOfflineTable(j.before),
      bPop: j.bPop, bShell: j.bShell, bFam: j.bFam, bFrost: j.bFrost,
      bBroke: !!j.bBroke, brokeDuring: !!j.brokeDuring,
      adActive: !!j.adActive, silent: !!j.silent, tp: j.tp || 0
    };
  }
  function extendCatchUpJob(j, gap) {
    gap = Math.max(0, Number(gap) || 0);
    if (!j || gap <= 0) return 0;
    j.cap = Math.max(j.cap, offlineCap(j.s));
    var accepted = Math.min(gap, Math.max(0, j.cap - j.left));
    j.left += accepted;
    j.total += accepted;
    j.secs += accepted;
    j.uncountedSecs += gap - accepted;
    if (j.s.ad && j.s.ad.on && j.s.ad.ms > 0) j.adActive = true;
    if (gap >= OFFLINE_SETTLE_MIN) j.silent = false;
    if (!j.silent) showCatchUpModal(j);
    if (j.total && !j.silent && SB.ui && SB.ui.render && SB.ui.render.setOfflineProgress)
      SB.ui.render.setOfflineProgress((j.total - j.left) / j.total);
    return accepted;
  }
  function showCatchUpModal(j) {
    SB.ui.render.showOfflineModal({
      title: gameText('game.offline.catchup.progress_label', null, '离线进度补算中…'),
      body: '<div class="note">' + gameText('game.offline.catchup.modal_description', null,
        '正在补算你离开期间的进度（食物 / 饿死 / 生育 / 削壳 / 祭坛都包含，长时段按分段方式近似推进）。') + '</div>' +
            '<div class="note" style="margin-top:8px;color:var(--dim)">' + gameText('game.offline.modal.duration_summary', {
              duration: fmtDur(j.secs), capNote: '', boostNote: ''
            }, '离线时长 {duration}') + '</div>' +
            (j.uncountedSecs > 0 ? '<div class="note">' + gameText('game.offline.catchup.cap_notice', {
              capDuration: fmtDur(j.cap), uncountedDuration: fmtDur(j.uncountedSecs)
            }, '补算有上限（{capDuration}），剩余 {uncountedDuration} 不计。') + '</div>' : '') +
            (j.adActive ? '<div class="note is-boost">' + gameText('game.offline.settlement.ad_boost_applied', null,
              '广告双倍加速在离线期间生效，覆盖时段已按 2× 结算。') + '</div>' : ''),
      showProgress: true
    });
    if (j.total && SB.ui.render.setOfflineProgress)
      SB.ui.render.setOfflineProgress((j.total - j.left) / j.total);
  }
  function planCatchUp(s, gap, silent) {
    gap = Math.max(0, Number(gap) || 0);
    var saved = s.offlineCatchup;
    var cap = Math.max(offlineCap(s), saved && saved.cap || 0);
    var adActive = !!(s.ad && s.ad.on && s.ad.ms > 0);
    var secs, accepted, before, key;
    if (saved) {
      var left = Math.min(saved.left, cap);
      accepted = Math.min(gap, Math.max(0, cap - left));
      secs = saved.secs + accepted;
      before = cloneOfflineTable(saved.before);
      loop.job = {
        s: s, left: left + accepted, total: saved.total + accepted, secs: secs, cap: cap,
        adActive: saved.adActive || adActive,
        uncountedSecs: saved.uncountedSecs + Math.max(0, gap - accepted),
        before: before, bPop: saved.bPop, bShell: saved.bShell,
        bFam: saved.bFam, bFrost: saved.bFrost,
        bBroke: saved.bBroke, brokeDuring: saved.brokeDuring,
        silent: saved.silent && gap < OFFLINE_SETTLE_MIN,
        tp: saved.tp || 0
      };
    } else {
      secs = Math.min(gap, cap);   // 真实离线秒（已封顶）
      if (secs <= 0) return;
      before = {};
      for (key in s.res) before[key] = s.res[key];
      loop.job = {
        s: s, left: secs, total: secs, secs: secs, cap: cap, adActive: adActive,
        uncountedSecs: Math.max(0, gap - secs),
        before: before, bPop: s.pop, bShell: s.shell,
        bFam: s.famineDeaths, bFrost: s.frostDeaths,
        /* 2026-11-03：破壳不再是补算终点，改成「记一笔」——
         *   bBroke = 进入补算时是否已经破壳（已经破的老档不该再补播一次破壳动画）
         *   brokeDuring = 本次补算期间是否破了壳（补算结束后据此补播动画与结果面板） */
        bBroke: !!s.broken, brokeDuring: false,
        silent: !!silent, tp: 0
      };
    }
    /* 状态、剩余待算秒数、时间戳必须一次写入；关闭游戏后从这个断点接续。 */
    SB.state.saveRun(snapshot(s));
    /* 2026-10-24 分级离线（用户拍板 30min）：短暂离开走静默补算——不锁界面、不弹闸门。
     * gap < OFFLINE_SETTLE_MIN 时补算量只有几百毫秒（30min 游戏秒封顶，一帧无感），
     * 玩家回来直接接着玩；日志留一行备查，结算报告也不弹（短暂离开不需要汇报）。
     * ⚠️ 破壳 / 戴森这类终局事件照弹（finishCatchUp 的 breakReport 分支不读 silent）——
     *    那是里程碑时刻，不是「离开汇报」。 */
    if (loop.job.silent) {
      log(gameText('game.offline.catchup.started_log', { duration: fmtDur(secs), boostNote: '' }, '离开 {duration}，正在后台补算…{boostNote}'));
      if (loop.job.adActive) log(gameText('game.offline.settlement.ad_boost_applied', null, '广告双倍加速在离线期间生效，覆盖时段已按 2× 结算。'));
      if (loop.job.uncountedSecs > 0) log(gameText('game.offline.catchup.cap_notice', {
        capDuration: fmtDur(cap), uncountedDuration: fmtDur(loop.job.uncountedSecs)
      }, '补算有上限（{capDuration}），剩余 {uncountedDuration} 不计。'));
      return;
    }
    /* 离线闸门：补算期间锁住整个界面（#modal 全屏遮罩挡点击），不给确认按钮，
     * 强制等算完（用户 2026-09-29：「离线回来先算完才能操作」）。 */
    showCatchUpModal(loop.job);
    log(gameText('game.offline.catchup.started_log', { duration: fmtDur(secs), boostNote: '' }, '离开 {duration}，正在后台补算…{boostNote}'));
    if (loop.job.adActive) log(gameText('game.offline.settlement.ad_boost_applied', null, '广告双倍加速在离线期间生效，覆盖时段已按 2× 结算。'));
    if (loop.job.uncountedSecs > 0) log(gameText('game.offline.catchup.cap_notice', {
      capDuration: fmtDur(cap), uncountedDuration: fmtDur(loop.job.uncountedSecs)
    }, '补算有上限（{capDuration}），剩余 {uncountedDuration} 不计。'));
  }
  /* 分段快进：稳定区间最多跨过一个 2 秒泵周期；事件跨越点提前切开。
   * 暖石还会被熔炉等系统消耗。若本块其他暖石净消耗可能让保温库存跨过阈值，
   * 回到在线步长，使工业消耗与保温按同一时间顺序交错结算。 */
  function offlineStep(s, j, gameLeft, maxDt, pumpPeriod) {
    var dt = Math.min(maxDt || OFFLINE_STEP, gameLeft);
    var seasonLeft = SB.economy.seasonLeftTicks(s);
    // tick 在推进 s.t 后换季，所以跨季的最后一个 0.1s tick 用新季倍率。
    // 留出这一步单独结算，避免整块 dt 在边界处提前套用新季节。
    if (seasonLeft > STEP + 1e-9) dt = Math.min(dt, seasonLeft - STEP);
    else if (seasonLeft > 1e-9) dt = Math.min(dt, STEP);
    /* 泵周期由调用方决定：补算传 CATCHUP_PUMP（8），在线快进不传 ⇒ TECH_PUMP（2）。
     * ⚠️ 夹刀值与「扣减 j.tp 时的阈值」必须同一个数，否则要么永远不触发泵、
     *    要么同一秒触发多次 —— 两处都在下方调用点附近，改一处必改另一处。 */
    var pumpLeft = (pumpPeriod || TECH_PUMP) - (j.tp || 0);
    if (pumpLeft > 1e-9) dt = Math.min(dt, pumpLeft);
    if (!SB.economy.isFull(s) && s.res.kelp > SB.CFG.GROW_KEEP) {
      var growLeft = SB.economy.growthDuration(s) - (s._grow || 0);
      if (growLeft > 1e-9) dt = Math.min(dt, growLeft);
    }
    if (s.res.kelp <= 0 && s.pop > 1) {
      var famineLeft = (60 - (s.famine || 0)) * STEP;
      if (famineLeft > 1e-9) dt = Math.min(dt, famineLeft);
    }
    var warmCold = s.warmOn && SB.economy.season(s).mult < 1;
    if (warmCold && s.warmOn && s.res.warmstone > 0) {
      var warmstoneRate = SB.economy.rates(s).warmstone || 0;
      var warmRate = SB.economy.warmRate(s);          // 2026-11-05：动态费率，与 tick 同源
      var reliefRate = SB.economy.warmBurningNow(s) ? warmRate : 0;
      var otherDrain = Math.max(0, -(warmstoneRate + reliefRate));
      var warmBuffer = warmRate * (1 + dt) + otherDrain * dt;
      if (s.res.warmstone <= warmBuffer) dt = Math.min(dt, STEP);
    }
    return dt > 1e-9 ? dt : Math.min(gameLeft, STEP);
  }
  /* 补算收尾容差（真实秒）。⚠️ 这个数不是随手取的：外层 while 用 `> 0`、内层用 `> 1e-9`，
   * 两处门槛之间是一条**陷阱**——残渣落在 (0, 1e-9) 时内层不进（gameLeft 已 < 1e-9）、
   * realDone 不再增长、`j.left = Math.max(0, j.left - 0)` 把残渣原样写回 ⇒ 外层每帧空转烧满预算、
   * `finishCatchUp` 永不执行、离线闸门永远不关（2026-10-30 玩家「打开游戏卡几分钟」的根因）。
   * 残渣量级由 dt 序列决定：以 2 秒块为主时 ≈1e-10（正落陷阱），以 0.1 微步为主时 ≈1e-7。
   * 取 1e-6：比两种量级都高一个数量级，且对应真实时间 1 微秒，对任何结算都无意义。 */
  var CATCHUP_EPS = 1e-6;
  function drainCatchUp(budgetMs) {
    var j = loop.job; if (!j) return;
    if (j.s !== S) { loop.job = null; return; }   // 补算途中重开了周目，作废这一批
    /* ⚠️ 预算基准必须叫 tStart，**绝不能叫 t0**：内层曾写成 `var t0 = j.s.t`，
     * var 在函数作用域内不分块 ⇒ 第一轮内层就把外层 t0 覆盖成游戏逻辑秒（十万量级），
     * `Date.now() - t0` 立刻远超 budgetMs ⇒ 每次调用只做一轮外层迭代、内层一口气算完整段，
     * 225ms 预算形同虚设（晚期局单条长任务 4471ms，界面整段冻结）。 */
    var tStart = Date.now();
    /* 离线补算按「真实秒」记账、按事件块推进：每块最多 OFFLINE_STEP 个游戏秒，
     * 广告银行覆盖时按 2× 换算真实时长，并在余额归零处切段后回落 1×。
     * 旧循环每次只推进 1 个真实秒，导致 1× 时 dt 永远 <=1 秒；现在可跨真实秒批量结算。 */
    while (j.left > CATCHUP_EPS && !j.breakReached && Date.now() - tStart < budgetMs) {
      var mul = adMul();
      /* ⚠️ 2026-11-07 客户「离线结算进度条卡死」：双倍段把银行扣到只剩 1ulp 正残差时
       *   （实测 1e-13 ms 量级），adMul() 仍判 2×，realChunk ≈1e-16 真实秒 ⇒ gameLeft ≤ 1e-9
       *   ⇒ 内层一步不进 ⇒ realDone=0 ⇒ j.left 原样写回 ⇒ 外层每帧空转、闸门永不关、
       *   余额耗尽后的 1× 段整段被吞。CATCHUP_EPS 只夹 j.left、管不到银行，故在此用
       *   与收尾容差同源的真实秒判活：残差对应 1e-16 秒，远小于 1 微秒，夹零不损失任何收益。 */
      if (mul > 1 && j.s.ad.ms / 1000 <= CATCHUP_EPS) { j.s.ad.ms = 0; mul = 1; }
      var realChunk = j.left;
      if (mul > 1) realChunk = Math.min(realChunk, j.s.ad.ms / 1000); // 银行归零处切开
      var gameLeft = realChunk * mul;
      var realDone = 0;
      var inner = 0;
      while (gameLeft > 1e-9 && !j.breakReached) {
        var dt = offlineStep(j.s, j, gameLeft, CATCHUP_STEP, CATCHUP_PUMP);
        var tPrev = j.s.t;                       // 仅用于 integrateFoodPop 的 t0 参数，与预算基准无关
        // 食物/人口积分器在 0.1s 微步内自行推进 happyStep（与食物同栅格重采样），故 tick 侧
        // 同时跳过 food 与 happy（skipFoodPop + skipHappy），避免 happy/奢侈品被双重推进。
        SB.economy.tick(j.s, dt, null, { skipFoodPop: true, skipHappy: true, deferBreakUI: true });   // 其他资源/season/pump/shell 仍走原 tick；food/happy 交给积分器
        SB.offline.integrateFoodPop(j.s, dt, { t0: tPrev }, null);  // 食物/人口 + 幸福度：事件边界闭式积分（替代 tick 内联 food/happy 段）
        if (j.s._seasonGrantPending) { SB.economy.seasonGrant(j.s); j.s._seasonGrantPending = false; }
        if (SB.challenges && SB.challenges.evaluate) SB.challenges.evaluate(j.s, meta);
        j.tp = (j.tp || 0) + dt;
        gameLeft -= dt;
        realDone += dt / mul;
        if (mul > 1) j.s.ad.ms = Math.max(0, j.s.ad.ms - dt / mul * 1000);
        if (j.tp >= CATCHUP_PUMP - 1e-9) { j.tp = Math.max(0, j.tp - CATCHUP_PUMP); pumpTech(j.s, null); pumpCivic(j.s, null); }
        /* ⚠️ 2026-11-03：破壳不再是补算终点。
         *   旧流程里破壳要玩家在「留在本局 / 结算轮回」之间做选择，所以补算必须停在那里等。
         *   现在破壳后本局继续跑 ERA10（发射场 → 戴森球），停在这里等于把破壳之后那段
         *   离线时间整段吞掉。改为只记一笔标记，补算照常跑完。
         * ⚠️ !j.bBroke 是必须的：进补算时就已破壳的老档，不该再补播一次破壳动画。 */
        if (!j.brokeDuring && !j.bBroke && j.s.broken) j.brokeDuring = true;
        /* 星空槽在破壳后独立于 economy.tick 推进；按同一事件块累计，线性速率结果不变。 */
        SB.shell.tickStar(j.s, dt, null);
        /* 预算让出：内层过去不检查时间（只有外层查），一段 8 小时补算会在一帧里算到底。
         * 每 64 步查一次 Date.now()，超预算就带着已完成的 realDone 退出，
         * 余量留给下一帧 —— 界面从「冻 4.5 秒」变成逐帧推进、进度条能走动。
         * ⚠️ 只在这里 break 内层，外面那句 `j.left = Math.max(0, j.left - realDone)` 必须照常执行，
         *    否则这一帧算的那部分会被丢掉（时间白算、还得多算一遍）。 */
        if ((++inner & 63) === 0 && Date.now() - tStart >= budgetMs) break;
      }
      j.left = Math.max(0, j.left - realDone);
      /* 通用护栏（2026-11-07）：本轮没推进出任何有意义的真实秒，说明切段口径把
       * gameLeft 压到 < 1e-9（残差可能来自银行、dt 切分或未来新增的别的时间源）。
       * 强制归零银行 ⇒ 下一轮 adMul() 回落 1×、realChunk = j.left，外层必有进展，
       * 杜绝「每帧 0 tick、离线闸门永不关」的活锁。只在 mul>1 时生效：
       * 玩家关掉开关囤着的余额（ad.on=false）不能在这里被误清。 */
      if (mul > 1 && realDone <= CATCHUP_EPS && !j.breakReached && j.left > CATCHUP_EPS) j.s.ad.ms = 0;
    }
    /* 残渣夹零：不收这一下，进度条会停在 99.99999999% 而不是 100%。 */
    if (j.left <= CATCHUP_EPS) j.left = 0;
    if (j.total && !j.silent) SB.ui.render.setOfflineProgress((j.total - j.left) / j.total);   // 静默补算没有闸门 modal 可报，跳过进度条
    if (j.left <= 0 || j.breakReached) finishCatchUp(j);
  }
  function finishCatchUp(j) {
    loop.job = null;
    j.s.offlineCatchup = null;
    if (SB.war && SB.war.drainInvasionReports) {
      var invasionMessages = SB.war.drainInvasionReports(j.s);
      for (var invasionMessageIndex = 0; invasionMessageIndex < invasionMessages.length; invasionMessageIndex++)
        log(invasionMessages[invasionMessageIndex]);
    }
    /* 先持久化已完成状态并清空断点，再显示结果，避免结算后重载重复发放。 */
    SB.state.saveRun(snapshot(j.s));
    var breakReport = null;
    /* 2026-11-03：只认「本次补算期间破的壳」（j.brokeDuring）。
     * 原判据看的是当前状态（broken && shellOpened && !breakSettled），在新流程下
     * 「破壳后一直不结算」恒为真 ⇒ 每次离线回来都重播一遍破壳动画。 */
    if (j.brokeDuring) {
      /* 上面的完成快照已包含挑战判定与 seal，动画期间被杀也不会重放补算。 */
      renderAll();
      breakReport = SB.prestige.breakReport(j.s);
      if (!SB.prestige.qualified(j.s)) { breakReport.tidePoints = 0; breakReport.locked = true; }
      if (j.s.challengeOutcome) {
        if (j.s.challengeOutcome.failed) breakReport.challengeFailure = j.s.challengeOutcome;
        else breakReport.challengeClear = j.s.challengeOutcome;
      }
    }
    /* 2026-10-24 分级离线：静默补算且无终局事件 ⇒ 不弹结算报告，日志一行交代完事。
     * 有 breakReport（离开期间破壳）时不走这里——破壳动画 + 结果窗照弹，见下。 */
    if (j.silent && !breakReport) { silentCatchUpSummary(j); return; }
    function showSettlement() { showOfflineSettlement(j, breakReport); }
    /* 顺序：破壳动画 → 破壳结果（挑战判定 + 壳外时代）→ 离线结算明细。
     * 破壳结果是里程碑，离线明细是流水账，里程碑先看。 */
    if (breakReport) SB.ui.render.showBreakAnimation(breakReport, function () {
      SB.ui.render.showBreakResult(breakReport, showSettlement);
    });
    else showSettlement();
  }
  /* 静默补算的一句话交代：时长 + 超上限未计入 + 人口 / 饿死 / 冻死异动。
   * 资源明细不进日志——想要明细看面板即可，短暂离开不配一份小作文。
   * 收尾与非静默结算的 onOk 对齐：科研 / 宗教 / 解锁播报与戴森终局在补算期间是挂起状态
   * （drainCatchUp 里 pumpTech/pumpCivic 传 emit=null、dysonPopupPending 只挂旗），
   * 静默模式没有遮罩会盖它们，补算完立即补播，不等下一趟泵自愈。 */
  function silentCatchUpSummary(j) {
    var s = j.s;
    var separator = SB.i18n && SB.i18n.getLocale && SB.i18n.getLocale() === 'en-US' ? ' · ' : '，';
    var params = {
      duration: fmtDur(j.secs),
      uncountedNotice: j.uncountedSecs > 0 ? separator + gameText('game.offline.catchup.cap_notice', {
        capDuration: fmtDur(j.cap), uncountedDuration: fmtDur(j.uncountedSecs)
      }, '补算有上限（{capDuration}），剩余 {uncountedDuration} 不计。') : '',
      populationChange: s.pop !== j.bPop ? separator + gameText('game.offline.population_change', { before: j.bPop, after: s.pop }, '族民 {before}→{after}') : '',
      famineDeaths: s.famineDeaths > j.bFam ? separator + gameText('game.offline.starvation_summary', { count: s.famineDeaths - j.bFam }, '饿死 {count}') : '',
      frostDeaths: s.frostDeaths > j.bFrost ? separator + gameText('game.offline.frost_deaths_summary', { count: s.frostDeaths - j.bFrost }, '冻死 {count}') : ''
    };
    log(gameText('game.offline.silent_summary.log', params, '后台补算完成（离开 {duration}）{uncountedNotice}{populationChange}{famineDeaths}{frostDeaths}。'));
    maybeSciencePopup(s); maybeReligionPopup(s); maybeTabUnlockPopups(s); markDirty(); fireDysonPending(j);
  }
  function fireDysonPending(j) {
    /* 离线补算期间达成的戴森竣工：结算窗关闭后再播胜利窗，避免被共用 #modal 的离线结算覆盖。
     * 见 economy-tick.js dysonDone 块 deferBreakUI 分支（离线只挂 dysonPopupPending，不置 seen）。
     * 破壳与竣工在同一段离线补算里互斥（破壳即终止补算），故不与 breakReport 叠加。 */
    if (!j || !j.s || !j.s.dysonPopupPending) return;
    var s = j.s;
    s.dysonPopupSeen = true;
    s.dysonPopupPending = false;
    var R = (SB.ui && SB.ui.render) ? SB.ui.render : null;
    if (!R) return;
    if (s.civics && s.civics.ascend_void && R.showAscendVoid) R.showAscendVoid(s);
    else if (R.showDysonComplete) R.showDysonComplete(s);
  }
  function flushChallengePopup() {
    var outcome = meta && meta.challengePopupPending;
    /* ⚠️ 2026-11-03：这里原有一条 `(S.broken && S.shellOpened && !S.breakSettled)` 早退，
     *   用来「破壳待结算时不抢 modal」。但破壳后 broken 会一直为真到换局（stay() 已删）
     *   ⇒ goal 型挑战（水体污染 / 流浪泰拉）在破壳后达成时，这条弹窗**永远不弹**。
     *   避免抢 modal 的职责由下面那句「modal 未隐藏就返回」承担，判据只留它。 */
    if (!outcome || !S) return false;
    var modal = root.document && root.document.getElementById ? root.document.getElementById('modal') : null;
    if (modal && !modal.classList.contains('hidden')) return false;
    var shown = SB.ui && SB.ui.render && SB.ui.render.showChallengeComplete
      ? SB.ui.render.showChallengeComplete(outcome) : false;
    if (!shown) return false;
    meta.challengePopupPending = null;
    SB.state.saveMeta(meta);
    return true;
  }
  function showOfflineSettlement(j, breakReport) {
    var lines = [], resourceRows = [], overviewCards = '', incidentRows = '', any = false, rk = RESS_KEYS(), i, k, d;
    function text(key, params, fallback) { return gameText(key, params, fallback); }
    function html(value) {
      return String(value == null ? '' : value).replace(/[&<>\"']/g, function (ch) {
        return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '\"': '&quot;', "'": '&#39;' })[ch];
      });
    }
    for (i = 0; i < rk.length; i++) {
      k = rk[i]; d = j.s.res[k] - j.before[k];
      if (Math.abs(d) >= 0.5) {
        var resourceName = SB.i18n && SB.i18n.resourceName ? SB.i18n.resourceName(k, SB.RESS[k].name) : SB.RESS[k].name;
        var resourceDelta = (d >= 0 ? '+' : '') + d.toFixed(0);
        lines.push(resourceName + ' ' + resourceDelta);
        resourceRows.push('<div class="offline-resource-row ' + (d >= 0 ? 'is-gain' : 'is-loss') + '">' +
          '<span class="offline-resource-mark" aria-hidden="true"></span><span class="offline-resource-name">' + html(resourceName) + '</span>' +
          '<strong>' + resourceDelta + '</strong></div>');
        any = true;
      }
    }
    if (j.s.pop !== j.bPop) {
      var popDelta = j.s.pop - j.bPop;
      lines.push(text('game.offline.population_change', { before: j.bPop, after: j.s.pop }, '族民 {before}→{after}'));
      overviewCards += '<article class="offline-stat-card"><span>' + html(text('resource.population.name', null, '族民')) + '</span><strong>' + j.s.pop + '</strong>' +
        '<small>' + html(text('game.offline.before.label', null, '离线前')) + ': ' + j.bPop + ' <b class="' + (popDelta >= 0 ? 'is-positive' : 'is-negative') + '">' +
        (popDelta >= 0 ? '+' : '') + popDelta + '</b></small></article>';
      any = true;
    }
    if (j.s.shell !== j.bShell) {
      var shellDelta = Math.round(j.s.shell) - Math.round(j.bShell);
      lines.push(text('game.offline.shell_change', { before: Math.round(j.bShell), after: Math.round(j.s.shell) }, '壳厚 {before}→{after}'));
      overviewCards += '<article class="offline-stat-card"><span>' + html(text('game.offline.shell_thickness.label', null, '壳厚')) + '</span><strong>' + Math.round(j.s.shell) + '</strong>' +
        '<small>' + html(text('game.offline.before.label', null, '离线前')) + ': ' + Math.round(j.bShell) + ' <b class="' + (shellDelta <= 0 ? 'is-positive' : 'is-negative') + '">' +
        (shellDelta > 0 ? '+' : '') + shellDelta + '</b></small></article>';
      any = true;
    }
    if (!overviewCards) overviewCards = '<div class="offline-stable-card"><span class="offline-stable-mark">✓</span>' +
      '<div><strong>' + html(text('game.offline.stable.population_shell', null, '人口与壳体保持稳定')) + '</strong><small>' +
      html(text('game.offline.stable.no_visible_change', null, '离线期间没有明显变化')) + '</small></div></div>';
    if (j.s.famineDeaths > j.bFam) {
      var famineDelta = j.s.famineDeaths - j.bFam;
      lines.push(text('game.offline.starvation_summary', { count: famineDelta }, '饿死 {count}'));
      incidentRows += '<span class="offline-incident is-warning">' + html(text('game.offline.incident.starvation', { personCount: famineDelta }, '口粮不足 · {personCount} 人')) + '</span>';
      any = true;
    }
    if (j.s.frostDeaths > j.bFrost) {
      var frostDelta = j.s.frostDeaths - j.bFrost;
      lines.push(text('game.offline.frost_deaths_summary', { count: frostDelta }, '冻死 {count}'));
      incidentRows += '<span class="offline-incident is-cold">' + html(text('game.offline.incident.frost_deaths', { personCount: frostDelta }, '冻死 · {personCount} 人')) + '</span>';
      any = true;
    }
    var noteRows = '';
    if (j.uncountedSecs > 0) noteRows += '<div class="offline-footnote">' + html(text('game.offline.settlement.uncounted_note', {
      uncountedDuration: fmtDur(j.uncountedSecs)
    }, '超出单次离线上限的 {uncountedDuration} 未计入本次结算。')) + '</div>';
    var settledSecs = j.breakReached ? Math.max(0, j.secs - j.left) : j.secs;
    if (j.breakReached && j.left > 0) noteRows += '<div class="offline-footnote">' + html(text('game.offline.settlement.break_remaining_note', {
      remainingDuration: fmtDur(j.left)
    }, '破壳后剩余 {remainingDuration} 未继续补算。')) + '</div>';
    if (j.adActive) noteRows += '<div class="offline-footnote is-boost">' + html(text('game.offline.settlement.ad_boost_applied', null,
      '广告双倍加速在离线期间生效，覆盖时段已按 2× 结算。')) + '</div>';
    var resourceContent = resourceRows.length ? resourceRows.join('') :
      '<div class="offline-empty-state">' + html(text('game.offline.resources.no_change.label', null, '资源几乎没有变化')) + '</div>';
    var summaryText = any ? lines.join(SB.i18n && SB.i18n.getLocale && SB.i18n.getLocale() === 'en-US' ? ', ' : '，')
      : text('game.offline.resources.no_change.log', null, '资源几乎没变（没人干活，或产出被口粮吃光）');
    var summary = '<div class="offline-report">' +
      '<header class="offline-report-hero"><div class="offline-report-emblem" aria-hidden="true"><span>✦</span></div>' +
      '<div class="offline-report-heading"><span class="offline-report-kicker">' + html(text('game.offline.report.kicker', null, 'ABYSSAL LOG · 离线记录')) + '</span>' +
      '<h2>' + html(text('game.offline.report.title', null, '离线结算')) + '</h2><p>' + html(text('game.offline.report.subtitle', null, '你离开期间，文明仍在持续运转')) + '</p></div>' +
      '<div class="offline-duration-card"><span>' + html(text('game.offline.report.duration.heading', null, '离线结算时长')) + '</span><strong>' + html(fmtDur(settledSecs)) + '</strong></div></header>' +
      '<div class="offline-report-scroll"><section class="offline-report-section"><div class="offline-section-heading">' +
      '<div><span class="offline-section-kicker">' + html(text('game.offline.report.world_status.kicker', null, '世界状态')) + '</span><h3>' + html(text('game.offline.report.world_changes.heading', null, '世界变化')) + '</h3></div>' +
      '<span class="offline-report-badge">' + html(text(any ? 'game.offline.report.status.completed' : 'game.offline.report.status.stable', null, any ? '结算完成' : '平稳度过')) + '</span></div>' +
      '<div class="offline-stat-grid">' + overviewCards + '</div>' +
      (incidentRows ? '<div class="offline-incidents">' + incidentRows + '</div>' : '') + '</section>' +
      '<section class="offline-report-section"><div class="offline-section-heading">' +
      '<div><span class="offline-section-kicker">' + html(text('game.offline.report.resource_flow.kicker', null, '资源流动')) + '</span><h3>' + html(text('game.offline.report.resource_changes.heading', null, '资源变化')) + '</h3></div>' +
      '<span class="offline-resource-count">' + html(text('game.offline.report.resource_count', { resourceCount: resourceRows.length }, '{resourceCount} 项')) + '</span></div>' +
      '<div class="offline-resource-list">' + resourceContent + '</div></section>' + noteRows +
      '</div></div>';
    log(text('game.offline.settlement_log', { summary: summaryText }, '离线结算：{summary}。'));
    /* 离线闸门第二阶段：把「补算中」换成结算面板，只有点「继续」才解锁界面
     * （否则玩家边补算边点建造，就会看到材料飞快被灌满）。科研 / 宗教开门弹窗
     * 顺延到关掉本面板之后，否则会被本面板覆盖、玩家看不到。 */
    var modalShown = SB.ui.render.showOfflineModal({
      title: text('game.offline.report.title', null, '离线结算'),
      body: summary,
      summary: true,
      ok: text('game.offline.report.continue.action', null, '继续'),
      onOk: function () {
        /* 2026-11-03：破壳结果已经在这张面板之前播过（finishCatchUp：动画 → 结果窗 → 本面板），
         * 这里不再重复弹结算面板，只补播被离线遮罩盖住的叙事与终局事件。 */
        maybeSciencePopup(j.s); maybeReligionPopup(j.s); maybeTabUnlockPopups(j.s); markDirty(); fireDysonPending(j);
      }
    });
    if (modalShown === false && breakReport) SB.ui.render.showBreakResult(breakReport);
    else if (modalShown === false && j.s.dysonPopupPending) fireDysonPending(j);
  }
  /* 存档字段取舍：`_` 前缀曾被当成「不落盘」的依据，那是错的——
   * `_grow` 是生育计时（进度条读它，刷新后归零就是漏存），
   * `_cutBase` / `_cutMir` 是削壳累计量（漏存会让破壳面板少算刷新前的部分）。
   * 真正需要排除的临时字段请显式写进 TEMP_KEYS；未登记的字段一律落盘
   * （migrateRun 会按 freshRun 的键过滤未知顶层字段，写进去也不会污染下次读取）。 */
  var TEMP_KEYS = ['_ts', '_repairedResources', '_unseatedChallengeCards'];   // 诊断字段只在本次读档提示，不进入存档
  function snapshot(s) {
    var o = {}, k;
    for (k in s) if (TEMP_KEYS.indexOf(k) < 0) o[k] = s[k];
    o.offlineCatchup = loop.job && loop.job.s === s
      ? captureCatchUp(loop.job) : (s.offlineCatchup || null);
    o._ts = Date.now();   // 离线补算的墙钟真值，随存档一起落盘
    return o;
  }

  /* 导入前先完整验证，并在同一个同步事务里保留现有原始存档。 */
  /* 给一份「从外部进来的」存档换成本机的最大序号（2026-10-30）。
   * 【为什么必须有】启动合并三源时按 seq 比新旧（save-storage 的 scanSaveCandidates），
   *   而外部存档带的是**上一台设备 / 上一次会话**的号，本机那份刚把它顶掉的新档
   *   号更大 ⇒ 导完重启又回到新档。换号之后这份在三条通道里都赢。
   * ⚠️ 只在导入 / 接管时调；正常存档的号归 state.saveRun 管，两边都抢会互相打架。 */
  function stampFreshSeq(run) {
    if (!run || typeof run !== 'object') return run;
    try {
      if (SB.store && SB.store.nextNativeRevision) run._saveSeq = SB.store.nextNativeRevision();
    } catch (e) {}
    return run;
  }
  function reloadAfterImportedSave(oldMetaRaw, oldRunRaw) {
    var xhsStorage = root.shellbreakXhsStorage;
    if (!xhsStorage) {
      suppressExitSave = true;
      root.location.reload();
      return true;
    }
    if (!xhsStorage.isAvailable || !xhsStorage.isAvailable())
      throw gameError('save.xhs_storage.unavailable', null, '');

    var keys = [CFG.SAVE_KEY, CFG.RUN_KEY, CFG.SAVE_BACKUP_KEY, CFG.RUN_BACKUP_KEY];
    function restoreCurrentPair() {
      if (!root.localStorage) return false;
      try {
        if (oldMetaRaw === null) root.localStorage.removeItem(CFG.SAVE_KEY);
        else root.localStorage.setItem(CFG.SAVE_KEY, oldMetaRaw);
        if (oldRunRaw === null) root.localStorage.removeItem(CFG.RUN_KEY);
        else root.localStorage.setItem(CFG.RUN_KEY, oldRunRaw);
        return true;
      } catch (e) { return false; }
    }
    function failWithoutReload(key) {
      restoreCurrentPair();
      var rollback;
      try { rollback = xhsStorage.flushAndVerify(keys); } catch (e) { rollback = Promise.resolve(null); }
      return Promise.resolve(rollback).then(function () {
        throw gameError(key, null, '');
      }, function () {
        throw gameError(key, null, '');
      });
    }

    var pending;
    try { pending = xhsStorage.flushAndVerify(keys); }
    catch (e) { return failWithoutReload('save.xhs_storage.write_failed'); }
    return Promise.resolve(pending).then(function (result) {
      if (!result || !result.ok) {
        return failWithoutReload(result && result.unavailable
          ? 'save.xhs_storage.unavailable' : 'save.xhs_storage.write_failed');
      }
      suppressExitSave = true;
      root.location.reload();
      return true;
    }, function () {
      return failWithoutReload('save.xhs_storage.write_failed');
    });
  }
  function installImportedSave(bundle) {
    if (!bundle || bundle.format !== 'shellbreak-save' || bundle.version !== 1 || !bundle.save)
      throw gameError('game.save.import.unsupported_format', null, '存档文件格式或版本不受支持。');
    var incomingMeta = SB.state.normalizeMeta(bundle.save.meta);
    var incomingRunRaw = bundle.save.run;
    if (!incomingRunRaw || typeof incomingRunRaw !== 'object' || Array.isArray(incomingRunRaw)
        || !incomingRunRaw.res || typeof incomingRunRaw.res !== 'object'
        || !incomingRunRaw.lvl || typeof incomingRunRaw.lvl !== 'object'
        || !incomingRunRaw.jobs || typeof incomingRunRaw.jobs !== 'object'
        || typeof incomingRunRaw.shell !== 'number' || !isFinite(incomingRunRaw.shell))
      throw gameError('game.save.import.missing_run_data', null, '周目存档缺少必要数据，未修改本地存档。');
    var oldMeta = meta, incomingRun;
    try { meta = incomingMeta; incomingRun = SB.state.migrateRun(incomingRunRaw); }
    finally { meta = oldMeta; }
    reportUnseatedChallengeCards(incomingRun);
    /* 打新 seq（2026-10-30）：云档里的 `_saveSeq` 是**上一台设备 / 上一次会话**的号，
     *   而本机此刻那份「4 分钟新档」原生槽里的 seq 是后生成的、更大。启动时三源按
     *   seq 比新旧 ⇒ 刚导入的好档会输给刚把它顶掉的那个新档，等于白导。
     *   导入后立刻取一个新号，让这份在所有通道里都赢。 */
    stampFreshSeq(incomingRun);
    var serializedMeta = JSON.stringify(incomingMeta), serializedRun = JSON.stringify(incomingRun);
    if (!root.localStorage) throw gameError('save.import.error.local_storage_unavailable.restore', null,
      '本机存储不可用，未恢复。');
    var oldMetaRaw, oldRunRaw;
    try {
      oldMetaRaw = root.localStorage.getItem(CFG.SAVE_KEY);
      oldRunRaw = root.localStorage.getItem(CFG.RUN_KEY);
    } catch (readError) {
      throw gameError('save.import.error.local_storage_unavailable.restore', null, '本机存储不可用，未恢复。');
    }
    var xhsStorage = root.shellbreakXhsStorage;
    if (xhsStorage && (!xhsStorage.isAvailable || !xhsStorage.isAvailable()))
      throw gameError('save.xhs_storage.unavailable', null, '');
    try {
      /* 必须先备份两份旧值；任一备份失败时不动主存档。 */
      if (oldMetaRaw !== null) root.localStorage.setItem(CFG.SAVE_BACKUP_KEY, oldMetaRaw);
      if (oldRunRaw !== null) root.localStorage.setItem(CFG.RUN_BACKUP_KEY, oldRunRaw);
    } catch (backupError) {
      throw gameError('game.save.import_backup_failed', { error: backupError.message || String(backupError) },
        '无法先备份当前存档，导入已取消：{error}');
    }
    try {
      root.localStorage.setItem(CFG.SAVE_KEY, serializedMeta);
      root.localStorage.setItem(CFG.RUN_KEY, serializedRun);
    } catch (writeError) {
      /* 回滚尽力恢复；原始值仍保存在 backup key，便于手动救援。 */
      try {
        if (oldMetaRaw === null) root.localStorage.removeItem(CFG.SAVE_KEY);
        else root.localStorage.setItem(CFG.SAVE_KEY, oldMetaRaw);
        if (oldRunRaw === null) root.localStorage.removeItem(CFG.RUN_KEY);
        else root.localStorage.setItem(CFG.RUN_KEY, oldRunRaw);
      } catch (rollbackError) {}
      throw gameError('game.save.import_write_failed', { error: writeError.message || String(writeError) },
        '导入写入失败，已尝试恢复当前存档：{error}');
    }
    /* ⚠️⚠️ 2026-10-28 P0：**写完必须读回校验**。
     *   小游戏容器对 localStorage 没有任何持久承诺（官方只对 tapfile://usr 承诺），
     *   可能出现「setItem 不抛错、但读回来不是刚写的」甚至「重载后整块丢失」。
     *   旧代码写完就 location.reload()，于是导入变成「看起来成功 → 重载后进度没变」，
     *   而调用方（尤其云端救援）会一遍遍重试 ⇒ 重载环。
     *   读回不一致就当场中止、把旧值放回去，**绝不 reload**，把真相告诉玩家。 */
    var backMeta = null, backRun = null;
    try {
      backMeta = root.localStorage.getItem(CFG.SAVE_KEY);
      backRun = root.localStorage.getItem(CFG.RUN_KEY);
    } catch (readBackError) { backMeta = null; backRun = null; }
    if (backMeta !== serializedMeta || backRun !== serializedRun) {
      try {
        if (oldMetaRaw === null) root.localStorage.removeItem(CFG.SAVE_KEY);
        else root.localStorage.setItem(CFG.SAVE_KEY, oldMetaRaw);
        if (oldRunRaw === null) root.localStorage.removeItem(CFG.RUN_KEY);
        else root.localStorage.setItem(CFG.RUN_KEY, oldRunRaw);
      } catch (rollbackError2) {}
      throw gameError('game.save.import.local_storage_unreliable', null,
        '本机存储不可靠：写入后读回的内容不一致，导入已中止（原存档未改动）。');
    }
    /* 原生落盘**尽力而为，不再当门槛**（2026-10-30 玩家实测 P0）。
     * 【旧行为为什么必须废】条件里那句「同步写失败就回滚 + throw」在**没有同步文件
     *   接口的设备上恒成立**（`writeNativeSaveSync` 直接 false）⇒「用云端覆盖本地」与
     *   「从存档码导入」100% 中止且回滚，玩家看到的就是「点了没反应 / 覆盖无效」。
     * 【为什么现在敢放行】上面那道 localStorage 写后读回**已经通过**，说明这份数据
     *   确实在本机；再因为「另一条通道不可用」把整单撤销，等于把唯一的救援路堵死。
     * 【落盘顺序】同步文件 → 异步文件（forceNew 取新 seq）+ tap.setStorageSync 镜像。
     *   后两者任一成功，这份档在真机重启后仍然活着（官方只对它们承诺长期保留）。 */
    var nativeOk = false;
    try {
      if (SB.store && SB.store.writeNativeSaveSync)
        nativeOk = !!SB.store.writeNativeSaveSync(serializedMeta, serializedRun);
    } catch (e) { nativeOk = false; }
    if (!nativeOk && SB.store) {
      try {
        if (SB.store.mirrorWrite) {
          SB.store.mirrorWrite(CFG.SAVE_KEY, serializedMeta);
          SB.store.mirrorWrite(CFG.RUN_KEY, serializedRun);
        }
        if (SB.store.writeNativeSave) SB.store.writeNativeSave(serializedMeta, serializedRun, true);
      } catch (e2) {}
      if (SB.store.diagSet) {
        try { SB.store.diagSet({ err: gameText('game.save.import.native_sync_unconfirmed', null,
          '导入已落 localStorage，原生同步落盘未确认（已排队异步 + 键值镜像）') }, true); } catch (e3) {}
      }
    }
    return reloadAfterImportedSave(oldMetaRaw, oldRunRaw);
  }

  /* 就地接管一份外部存档（2026-10-28 P0，云端救援专用）。
   * 【为什么不再走 installImportedSave】那条路的末尾是 `location.reload()`，是**全应用唯一
   *   的自动重载点**。云救援一旦命中就 reload ⇒ 若容器对 localStorage 没有持久承诺
   *   （setItem 不报错、重载后读不回来，正是「退出就没存档」的根因），启动就变成
   *   「本机空 → 拉云端 → 写盘 → 重载 → 还是空 → 再拉云端 → …」的**无限重载环**；
   *   而 `meta.seenVersion`（更新日志已读标记）与救援节流键都存在同一个地方 ⇒ 每圈都判
   *   「该版本首次进入」⇒ 每圈重弹更新日志、每次点击都被重载打断。玩家报的
   *   「会再弹一次更新日志但是又不掉、什么都点不动、重启也一样」正是这个环的外在表现。
   * 【本函数的口径】写盘只是**尽力而为**（成功则下次启动直接 resumed），真正的状态直接
   *   进内存 ⇒「本次会话能不能玩」与「存储持不持久」彻底解耦，环在物理上无法形成。
   * ⚠️ 与 startRun 的区别：**不**动 `meta.runs` / `meta.cycle`（接管已有的局，不是开新局；
   *   2026-11-06 起 startRun 只涨 runs，cycle 由 prestige.doBreak 管），也**不**做
   *   startRun 的「建筑等级并入跨周目账本」—— 这是「接管已有的局」，不是「开新局」。
   * ⚠️ 故意**不**设 `loop._lastWall`：恢复路径不该顺手给玩家补一笔离线结算（可能为负），
   *   等同「刚上线」。`_ts` 一并删掉，避免残留在下次快照里。 */
  function adoptBundle(bundle) {
    if (!bundle || bundle.format !== 'shellbreak-save' || bundle.version !== 1 || !bundle.save) {
      throw new Error('云存档格式或版本不受支持。');
    }
    var rawRun = bundle.save.run;
    if (!rawRun || typeof rawRun !== 'object' || Array.isArray(rawRun)
        || !rawRun.res || typeof rawRun.res !== 'object'
        || !rawRun.lvl || typeof rawRun.lvl !== 'object'
        || !rawRun.jobs || typeof rawRun.jobs !== 'object'
        || typeof rawRun.shell !== 'number' || !isFinite(rawRun.shell))
      throw new Error('云存档缺少必要数据。');
    var inMeta = SB.state.normalizeMeta(bundle.save.meta);
    var oldMeta = meta, inRun;
    try { meta = inMeta; inRun = SB.state.migrateRun(rawRun); }
    finally { meta = oldMeta; }
    reportUnseatedChallengeCards(inRun);
    if (!inRun || typeof inRun !== 'object') throw new Error('云存档迁移失败。');
    delete inRun._ts;
    /* 换本机最大号：云档的 seq 属于来源设备，不换就可能输给刚被顶掉的那份新档
     * （与 installImportedSave 同一判据，见 stampFreshSeq）。 */
    stampFreshSeq(inRun);
    try {
      if (SB.store && SB.store.writeLocal) {
        var mTxt = JSON.stringify(inMeta), rTxt = JSON.stringify(inRun);
        SB.store.writeLocal(CFG.SAVE_KEY, mTxt);
        SB.store.writeLocal(CFG.RUN_KEY, rTxt);
        if (SB.store.mirrorWrite) {
          SB.store.mirrorWrite(CFG.SAVE_KEY, mTxt);
          SB.store.mirrorWrite(CFG.RUN_KEY, rTxt);
        }
        if (SB.store.writeNativeSaveSync && SB.store.writeNativeSaveSync(mTxt, rTxt)) {
          /* 云端接管已经同步落入后台快照。 */
        } else if (SB.store.writeNativeSave) SB.store.writeNativeSave(mTxt, rTxt, true);
      }
    } catch (e) {}
    meta = inMeta;
    resumeRun(inRun);      /* 内部会 renderAll；随后调用方接 bootUi */
    return true;
  }

  function restoreRawSave(raw) {
    if (!raw || typeof raw !== 'object'
        || !(raw.meta === null || typeof raw.meta === 'string')
        || !(raw.run === null || typeof raw.run === 'string')
        || (raw.meta === null && raw.run === null))
      throw gameError('save.import.error.invalid_recovery_bundle', null, '原始救援包格式无效。');
    if (!root.localStorage) throw gameError('save.import.error.local_storage_unavailable.restore', null,
      '本机存储不可用，未恢复。');
    var oldMetaRaw, oldRunRaw;
    try {
      oldMetaRaw = root.localStorage.getItem(CFG.SAVE_KEY);
      oldRunRaw = root.localStorage.getItem(CFG.RUN_KEY);
    } catch (readError) {
      throw gameError('save.import.error.local_storage_unavailable.restore', null, '本机存储不可用，未恢复。');
    }
    var xhsStorage = root.shellbreakXhsStorage;
    if (xhsStorage && (!xhsStorage.isAvailable || !xhsStorage.isAvailable()))
      throw gameError('save.xhs_storage.unavailable', null, '');
    try {
      if (oldMetaRaw !== null) root.localStorage.setItem(CFG.SAVE_BACKUP_KEY, oldMetaRaw);
      if (oldRunRaw !== null) root.localStorage.setItem(CFG.RUN_BACKUP_KEY, oldRunRaw);
    } catch (backupError) {
      throw gameError('game.save.restore_backup_failed', { error: backupError.message || String(backupError) },
        '无法先备份当前原始存档，恢复已取消：{error}');
    }
    try {
      if (raw.meta === null) root.localStorage.removeItem(CFG.SAVE_KEY);
      else root.localStorage.setItem(CFG.SAVE_KEY, raw.meta);
      if (raw.run === null) root.localStorage.removeItem(CFG.RUN_KEY);
      else root.localStorage.setItem(CFG.RUN_KEY, raw.run);
    } catch (writeError) {
      try {
        if (oldMetaRaw === null) root.localStorage.removeItem(CFG.SAVE_KEY);
        else root.localStorage.setItem(CFG.SAVE_KEY, oldMetaRaw);
        if (oldRunRaw === null) root.localStorage.removeItem(CFG.RUN_KEY);
        else root.localStorage.setItem(CFG.RUN_KEY, oldRunRaw);
      } catch (rollbackError) {}
      throw gameError('game.save.restore_write_failed', { error: writeError.message || String(writeError) },
        '恢复原始存档失败，现有数据已另存到本机备份：{error}');
    }
    if (SB.store && SB.store.autoCloudAvailable && SB.store.autoCloudAvailable()) {
      var restoredMeta = SB.store.readLocal(CFG.SAVE_KEY);
      var restoredRun = SB.store.readLocal(CFG.RUN_KEY);
      var validPair = false;
      try {
        var parsedMeta = restoredMeta && JSON.parse(restoredMeta);
        var parsedRun = restoredRun && JSON.parse(restoredRun);
        validPair = !!(parsedMeta && typeof parsedMeta === 'object' && !Array.isArray(parsedMeta)
          && parsedRun && typeof parsedRun === 'object' && !Array.isArray(parsedRun)
          && parsedRun.res && typeof parsedRun.res === 'object'
          && parsedRun.lvl && typeof parsedRun.lvl === 'object'
          && parsedRun.jobs && typeof parsedRun.jobs === 'object'
          && typeof parsedRun.shell === 'number' && isFinite(parsedRun.shell));
      } catch (e) { validPair = false; }
      var autoCloudSaved = false;
      if (validPair && SB.store.writeNativeSaveSync)
        autoCloudSaved = !!SB.store.writeNativeSaveSync(restoredMeta, restoredRun);
      if (!autoCloudSaved && SB.store.removeAutoCloudSave)
        SB.store.removeAutoCloudSave();
    }
    return reloadAfterImportedSave(oldMetaRaw, oldRunRaw);
  }

  /* boot 拆两段（2026-10-27，多后端存档）：decideRun() 只负责「本局从哪来」，
   * bootUi() 负责其余全部。拆开是因为 localStorage 读不到时要去 tap.setStorage /
   * tapfile 异步兜底，而 boot 本身是同步的 —— 只能把「决定」做成可重入的小函数，
   * 异步回来再调一次。⚠️ 别把 bootUi 的内容内联回 decide：那会导致异步回来时
   * 重复绑定 btnBreak.onclick / 重复 setInterval(loop)（双倍 tick）。 */
  function decideRun() {
    var saved = SB.state.loadRun();
    var loadProblems = SB.state.loadProblems();
    if (loadProblems.meta || loadProblems.run) {
      if (SB.saveTransfer && SB.saveTransfer.showLoadProblem) SB.saveTransfer.showLoadProblem(loadProblems);
      return 'blocked';   /* 解析失败时绝不 startRun/saveMeta 覆盖原始数据。 */
    }
    /* ⚠️⚠️ 2026-10-29 P0：**周目在、跨周目不在**时绝不许接着玩。
     *    `loadMeta()` 读不到 meta 键时是**静默**返回 emptyMeta()（不设 metaLoadProblem，
     *    那条只给「解析失败」用）⇒ decideRun 照常 resume ⇒ 下一次 saveMeta 就把一份
     *    空 meta 落盘 ⇒ 轮回点 / 已买强化 / 旧日信仰 / 纪念奇观 / 挑战进度**全部归零**，
     *    而且 `wroteMeta` 一过就无从恢复。
     *    真机复现（修这条之前）：删掉 meta 键后重载，meta 键被写成 1561 字节的空档。
     *    ⇒ 现在挂起在存档面板（那里有「重新检查存档」与两次确认的「开新局」两个出口，
     *      也有导入存档 / 云端下载，不会把人关死）。 */
    if (saved) {
      var metaSrcNow = null;
      try {
        metaSrcNow = SB.store ? SB.store.readLocal(CFG.SAVE_KEY)
          : (root.localStorage && root.localStorage.getItem(CFG.SAVE_KEY));
      } catch (e) { metaSrcNow = null; }
      if (!metaSrcNow) {
        if (SB.store && SB.store.diagSet) {
          try { SB.store.diagSet({ boot: 'meta-missing', bootAt: Date.now() }, true); } catch (e) {}
        }
        if (SB.saveTransfer && SB.saveTransfer.showRecoveryPending)
          SB.saveTransfer.showRecoveryPending(gameText('game.save.cross_run_data_missing.check_again', null,
            '本机找到了周目存档，但跨周目存档（轮回点 / 已买强化 / 旧日遗产）缺失。为避免把这些成绩清零，已暂停载入——请先「重新检查存档」，或从云端恢复 / 导入你导出的存档文件。'));
        return 'blocked';
      }
    }
    if (saved && (!saved.broken || saved.shellOpened || saved.breakSettled) && saved.shell !== undefined) {
      /* 启动时的离线补算：存档里记了墙钟时间戳 _ts（snapshot 写入），
       * 这一次性补完（沿用 economy.tick 同一条路径），随后 _lastWall 对齐到「现在」
       * ——否则接下来每帧都会把这个已被补掉的间隙再补一遍。 */
      /* 把「上次存档的墙钟时刻」直接当作 _lastWall：下一个回调就会算出真实的离线间隙，
       * 于是启动补算与运行期补算共用同一条路径（boot 里不写第二套判定）。 */
      var ts = saved._ts;
      delete saved._ts;
      if (typeof ts === 'number' && ts > 0) loop._lastWall = ts;
      resumeRun(saved);
      return 'resumed';
    }
    if (saved) {
      var invalidRun = {
        message: gameText('game.save.run_incomplete.blocked', null, '本周目状态不完整，未自动创建新周目。'), raw: null
      };
      if (SB.saveTransfer && SB.saveTransfer.showLoadProblem)
        SB.saveTransfer.showLoadProblem({ meta: null, run: invalidRun });
      return 'blocked';
    }
    return 'empty';   /* localStorage 里没有任何档 —— 但先别急着开新档，见 boot */
  }
  function bootTap() {
    var scan = SB.store.scanSaveCandidates(CFG.RUN_KEY, CFG.SAVE_KEY);
    scan.then(function (result) {
      if (result.best) {
        var best = result.best;
        /* ⚠️ 2026-10-29：候选档**可以只有周目、没有跨周目**（`save-storage.js` 的
         *   `parsedPair(meta.raw || null, run.raw || null, ...)` 对 meta 缺失是放行的）。
         *   原先这里写 `best.metaRaw || JSON.stringify(emptyMeta())` —— 那一句会拿**空 meta
         *   覆盖存档键**，把轮回点 / 已买节点 / 旧日信仰 / 纪念奇观 / 挑战进度**全部归零**，
         *   而且 `wroteMeta` 为真后立刻落盘，事后无从恢复。
         *   ⇒ 现在缺 meta 一律**不接管**、不写盘，挂到恢复界面等玩家手动恢复/导入。 */
        if (!best.metaRaw) {
          if (SB.store.diagSet) SB.store.diagSet({ boot: 'meta-missing:' + best.source, bootAt: Date.now() }, true);
          if (SB.saveTransfer && SB.saveTransfer.showRecoveryPending)
          SB.saveTransfer.showRecoveryPending(gameText('game.save.cross_run_data_missing.manage', null,
            '本机找到了周目存档，但跨周目存档（轮回点 / 已买强化 / 旧日遗产）缺失。为避免把这些数据清零，已暂停载入——请在存档管理里从云端恢复或导入备份。'));
          return;
        }
        /* 所有本机落点读完后，才选最新有效快照。只在确认选中后回填浏览器缓存。 */
        var mRaw = best.metaRaw;
        var wroteMeta = SB.store.writeLocal(CFG.SAVE_KEY, mRaw);
        var wroteRun = SB.store.writeLocal(CFG.RUN_KEY, best.runRaw);
        if (wroteMeta && wroteRun && SB.store.readLocal(CFG.RUN_KEY) === best.runRaw
            && SB.store.readLocal(CFG.SAVE_KEY) === mRaw) {
          if (best.source !== 'electronAutoCloud' && SB.store.autoCloudAvailable
              && SB.store.autoCloudAvailable() && SB.store.writeNativeSave)
            SB.store.writeNativeSave(mRaw, best.runRaw);
          meta = SB.state.loadMeta();
          var outcome = decideRun();
          if (outcome === 'resumed') {
            if (SB.store.diagSet) SB.store.diagSet({ boot: 'resumed:' + best.source, bootAt: Date.now() }, true);
            bootUi(); return;
          }
          if (outcome === 'blocked') return;
        }
        try {
          adoptBundle({ format: 'shellbreak-save', version: 1,
            save: { meta: JSON.parse(mRaw), run: JSON.parse(best.runRaw) } });
          if (SB.store.diagSet) SB.store.diagSet({ boot: 'memory:' + best.source, bootAt: Date.now() }, true);
          bootUi(); return;
        } catch (e) {
          if (SB.saveTransfer && SB.saveTransfer.showRecoveryPending)
            SB.saveTransfer.showRecoveryPending(gameText('game.save.local_load_failed', {
              error: e && e.message ? e.message : String(e)
            }, '本机存档存在，但载入失败：{error}'));
          return;
        }
      }
      if (result.status === 'uncertain') {
        if (SB.saveTransfer && SB.saveTransfer.showRecoveryPending)
          SB.saveTransfer.showRecoveryPending(gameText('game.save.local_read.uncertain', null,
            '本机存档读取超时、失败或内容不完整。请重试或从云端手动恢复。'));
        return;
      }
      /* 本机已确认「三处都没有有效档」，剩下唯一可能的数据来源是云端。
       * ⚠️ 这里要分清两种「没有云」：
       *   · 运行时**不提供**云存档能力（cloudAvailable=false）⇒ 云端确定不存在，
       *     开新局不会丢任何东西。若也走「暂停」，纯文件版容器里的真新玩家会永远
       *     停在恢复界面（没有任何一条出口），那是把保护做成了死锁。
       *   · 能力存在但调用失败 / 超时 ⇒ **未知**，一律暂停（见下面 error/timeout 分支）。 */
      if (!SB.saveTransfer || !SB.saveTransfer.restoreFromCloudIfAny
          || !(SB.saveTransfer.cloudAvailable && SB.saveTransfer.cloudAvailable())) {
        openFreshRun(); bootUi(); return;
      }
      SB.saveTransfer.restoreFromCloudIfAny(function (cloud) {
        if (cloud && cloud.status === 'found' && cloud.bundle) {
          try { adoptBundle(cloud.bundle); bootUi(); }
          catch (e) {
            if (SB.saveTransfer && SB.saveTransfer.showRecoveryPending)
              SB.saveTransfer.showRecoveryPending(gameText('game.save.cloud_load_failed', {
                error: e && e.message ? e.message : String(e)
              }, '云存档找到但无法载入：{error}'));
          }
          return;
        }
        /* absent = 云端明确答复「没有存档」；unavailable = 运行时没有这条路。
         * 两者都足以判定「设备上确实没有旧档」，可以安全开新局。 */
        if (cloud && (cloud.status === 'absent' || cloud.status === 'unavailable')) {
          openFreshRun(); bootUi(); return;
        }
        if (SB.saveTransfer && SB.saveTransfer.showRecoveryPending)
          SB.saveTransfer.showRecoveryPending(cloud && cloud.error
            ? gameText('game.save.cloud_load_failed', { error: cloud.error }, '云存档检查失败：{error}')
            : gameText('game.save.recovery.uncertain', null, '存档检查没有得到确定结果。'));
      });
    }).catch(function (e) {
      if (SB.saveTransfer && SB.saveTransfer.showRecoveryPending)
        SB.saveTransfer.showRecoveryPending(gameText('game.save.local_check_failed', {
          error: e && e.message ? e.message : String(e)
        }, '本机存档检查失败：{error}'));
    });
  }
  /* ══ 运行时就绪门（2026-10-30）════════════════════════════════════════
   * 【事故形状】玩家报「更新后第一次打开，存档没了」。根因不在读档逻辑，在**时机**：
   *   `main.js` 在 DOMContentLoaded 里**同步**调 boot，而 TapTap 原生桥注入 `tap`
   *   是异步的，冷启动（刚更新完、要重拉资源）最慢。那一刻三项能力全为假 ⇒
   *   旧代码把这句读成「这台机器没有存档能力」⇒ 走同步分支 ⇒ 本机读不到 ⇒
   *   `rescueGate` 同样全假 ⇒ **startRun() 直接开新档**；而 startRun 末尾立刻
   *   saveRun，5 秒后的自动存档（若此时 tap 已注入）就把新档写进 shellbreak-save-a/b
   *   ⇒ 唯一的好档销毁。而且这一路**不经过尸检副本** —— preserveEmergency 只挂在
   *   finishNew 里，而 finishNew 要求 rescueGate 为真。
   * 【判据】`tap 没来` ≠ `没有存档`。旧代码把这两件事合并成同一个判断，这就是根因。
   *   现在拆三态：
   *     ready = 三项能力任一为真        → 立刻 bootTap()
   *     hint  = tap 对象在 / 容器 UA     → **等**，期间不判定、不落盘
   *     none  = 两者皆无                → 纯网页，走与改造前逐字相同的同步路径
   * ⚠️ hint **只决定「值不值得等」**，绝不可当 ready 用 —— 拿它去读档会读到空，
   *    然后「确认没有旧档」把好档覆盖掉，等于绕回事故原点。
   * ⚠️ 超时（8 秒）的出口是**暂停**，不是开新档。同理：没连上 ≠ 没有。
   * ⚠️ 等待期间必须能逃出去（10-28「卡在更新日志点不动」的教训）：3 秒后出
   *    「跳过等待」，点了走与今天完全相同的路径，且会打开原生槽写保护。 */
  /* ⚠️ 这四个数**每次用到时**才读 CFG，不在加载时定格：回归要注入短超时
   *   （`SB.CFG.BOOT_GATE.WAIT_MS = 150`），定格的话夹具只能干等 8 秒。
   *   顺带也守住「数值只有一个源」——除 CFG 外不该有第二份。 */
  function gateCfg(key, fallback) {
    var g = (SB.CFG && SB.CFG.BOOT_GATE) || {};
    var v = Number(g[key]);
    return (isFinite(v) && v > 0) ? v : fallback;
  }

  function capReady() {
    if (!SB.store || !SB.store.scanSaveCandidates) return false;
    return !!((SB.store.envAvailable && SB.store.envAvailable())
      || (SB.store.fsAvailable && SB.store.fsAvailable())
      || (SB.store.autoCloudAvailable && SB.store.autoCloudAvailable())
      || (SB.saveTransfer && SB.saveTransfer.cloudAvailable && SB.saveTransfer.cloudAvailable()));
  }
  function runtimeHinted() {
    /* 强证据：tap 已挂在全局（哪怕只是个空壳 —— 说明桥正在往里灌方法）。 */
    try { if (root.tap) return true; } catch (e) {}
    /* 弱证据：容器 UA。TapTap 的 webview 会带 TapTap 字样。 */
    try {
      var ua = (root.navigator && root.navigator.userAgent) || '';
      if (/TapTap/i.test(ua)) return true;
    } catch (e) {}
    return false;
  }

  var gateEl = null, gateTimer = null, gateSkipBtn = null, gateStartAt = 0, gateDone = true;
  var xhsStorageGatePassed = false, xhsStorageGateWaiting = false;
  function gateRender(waited) {
    try {
      if (!document || !document.body) return;
      if (!gateEl) {
        gateEl = document.createElement('div');
        gateEl.id = 'bootGate';
        gateEl.setAttribute('role', 'status');
        gateEl.style.cssText = 'position:fixed;inset:0;z-index:100002;display:flex;'
          + 'flex-direction:column;align-items:center;justify-content:center;gap:14px;'
          + 'padding:24px;text-align:center;background:rgba(6,12,20,.94);color:#e8eef6;'
          + 'font:15px/1.6 -apple-system,"PingFang SC","Microsoft YaHei",sans-serif;'
          + 'pointer-events:auto;-webkit-user-select:none;user-select:none;';
        gateEl.innerHTML = '<div id="bootGateMsg">' + gameHtml(gameText('game.boot_gate.connecting', null, '正在连接 TapTap…')) + '</div>'
          + '<div id="bootGateSub" style="font-size:13px;opacity:.66;min-height:1.4em"></div>'
          + '<button type="button" id="bootGateSkip" style="display:none;margin-top:6px;'
          + 'padding:9px 18px;border:1px solid rgba(232,238,246,.34);border-radius:8px;'
          + 'background:transparent;color:#e8eef6;font-size:13px;cursor:pointer;">'
          + gameHtml(gameText('game.boot_gate.skip_wait', null, '跳过等待，直接进入')) + '</button>';
        document.body.appendChild(gateEl);
        gateSkipBtn = gateEl.querySelector('#bootGateSkip');
        if (gateSkipBtn) gateSkipBtn.onclick = function () { gateFinish('skip'); };
      }
      var msg = gateEl.querySelector('#bootGateMsg');
      if (msg) msg.textContent = gameText('game.boot_gate.connecting', null, '正在连接 TapTap…');
      var sub = gateEl.querySelector('#bootGateSub');
      if (sub) sub.textContent = gameText('game.boot_gate.waited', {
        waitSeconds: Math.floor(waited / 1000)
      }, '已等待 {waitSeconds} 秒');
      if (gateSkipBtn) gateSkipBtn.style.display = waited >= gateCfg('SKIP_MS', 3000) ? 'block' : 'none';
    } catch (e) {
      /* 遮罩画不出来也不能拦住启动 —— 等待逻辑与 UI 必须解耦。 */
    }
  }
  function gateClose() {
    if (gateTimer) { try { root.clearTimeout(gateTimer); } catch (e) {} gateTimer = null; }
    try {
      if (gateEl && gateEl.parentNode) gateEl.parentNode.removeChild(gateEl);
    } catch (e) {}
    gateEl = null; gateSkipBtn = null;
  }
  function gateFinish(how) {
    if (gateDone) return;
    gateDone = true;
    gateClose();
    if (SB.store && SB.store.diagSet) {
      try { SB.store.diagSet({ gate: how, gateMs: Date.now() - gateStartAt }, true); } catch (e) {}
    }
    if (how === 'timeout') {
      /* 兜底出口（2026-10-30）：localStorage 里本来就有可读的档 ⇒ 「tap 没连上」
       *   根本不影响续档（decideRun 走的就是它），直接继续。
       *   这一条把「UA 误判成小游戏容器」的代价压到最低：网页版老玩家不会因为
       *   UA 里带 TapTap 就被卡在恢复界面，更不会点了「开新局」把 local 档碾掉。 */
      var lr = null;
      try { lr = SB.store && SB.store.readLocal ? SB.store.readLocal(CFG.RUN_KEY) : null; } catch (e) { lr = null; }
      if (lr) {
        var lo = null;
        try { lo = JSON.parse(lr); } catch (e) { lo = null; }
        if (lo && lo.res && lo.lvl && lo.jobs) {
          if (SB.store && SB.store.diagSet) {
            try { SB.store.diagSet({ gate: 'timeout-local' }, true); } catch (e) {}
          }
          bootStage2(); return;
        }
      }
      /* 唯一的「不确定」出口：绝不开新档（见上方判据）。给玩家的动作是明确的 —— 
       * 退出重开；连续几次都这样就把诊断信息发给我们。 */
      if (SB.saveTransfer && SB.saveTransfer.showRecoveryPending)
        SB.saveTransfer.showRecoveryPending(gameText('game.boot_gate.timeout.recovery_pending', {
          waitSeconds: Math.round(gateCfg('WAIT_MS', 8000) / 1000)
        }, '没能连上 TapTap 运行环境（已等待 {waitSeconds} 秒）。为保护旧档，已暂停开新局——请退出游戏重新打开；如果连续几次都这样，请把存档面板里的诊断信息发给我们。'));
      return;
    }
    bootStage2();
  }
  function waitRuntime() {
    gateDone = false;
    gateStartAt = Date.now();
    gateRender(0);
    function poll() {
      if (gateDone) return;
      var waited = Date.now() - gateStartAt;
      if (capReady()) { gateFinish('ready'); return; }
      if (waited >= gateCfg('WAIT_MS', 8000)) { gateFinish('timeout'); return; }
      gateRender(waited);
      gateTimer = root.setTimeout(poll, gateCfg('POLL_MS', 100));
    }
    poll();
  }

  function boot() {
    /* 小红书的 Storage API 是异步的。先等宿主旧档回填到 localStorage facade，
     * 再决定续档或开新档；否则慢回来的云端本机键会被刚生成的新档压住。 */
    var xhsStorage = root.shellbreakXhsStorage;
    if (!xhsStorageGatePassed && xhsStorage && xhsStorage.ready
        && typeof xhsStorage.ready.then === 'function') {
      if (xhsStorageGateWaiting) return;
      xhsStorageGateWaiting = true;
      Promise.resolve(xhsStorage.ready).then(function () {
        xhsStorageGatePassed = true;
        xhsStorageGateWaiting = false;
        boot();
      }, function () {
        xhsStorageGatePassed = true;
        xhsStorageGateWaiting = false;
        boot();
      });
      return;
    }
    xhsStorageGatePassed = true;
    /* 诊断记录（2026-10-29）：读上一次会话留下的那份，并把「启动次数 +1」记下来。
     * ⚠️ 必须在 decideRun 之前读 —— 它同时是「这台设备玩过」的唯一证据（存档可能被清）。 */
    if (SB.store && SB.store.diagLoad) {
      try { SB.store.diagLoad(); SB.store.diagBump('boots', 1, false); } catch (e) {}
    }
    /* ★★ 2026-10-30：先过就绪门。能力齐了直接走；没齐但看着像小游戏容器 ⇒ 等。 */
    if (!capReady() && runtimeHinted()) { waitRuntime(); return; }
    if (SB.store && SB.store.diagSet) {
      /* ⚠️ 必须 immediate：上一句 diagBump('boots') 刚写过盘，非强制写会被 20 秒节流吃掉
       *   ⇒ 诊断里永远看不到 gate 字段。多写一次约 500 字节，代价可忽略。 */
      try { SB.store.diagSet({ gate: 'direct', gateMs: 0 }, true); } catch (e) {}
    }
    bootStage2();
  }
  function bootStage2() {
    /* 设备级 UI 偏好（2026-11-05）：就绪门之后 tap 已注入，这时才读得到 ②③ 的备份。
     * fire-and-forget：偏好只是「隐藏已完成」这类视图态，晚几帧生效没有数值后果；
     * 命中后 prefGet 立刻返回回填值，下一次 2 秒重画自然跟上。 */
    if (SB.store && SB.store.prefHydrate) {
      try { SB.store.prefHydrate(); } catch (e) {}
    }
    /* ⚠️ 就绪门会把启动推迟到 tap 到位之后才继续，而 main.js 里那句
     *   `SB.saveTransfer.boot()` 是在「能力全假」的那一刻就跑完的 ⇒ 云备份定时器
     *   根本没装上（它内部判 cloudAvailable）。这里补一次；boot 内部有 autoPumpTimer
     *   闸，重复调用安全，不会出现两个 30 秒定时器。 */
    if (SB.saveTransfer && SB.saveTransfer.boot) {
      try { SB.saveTransfer.boot(); } catch (e) {}
    }
    if (capReady()) {
      bootTap(); return;
    }
    var r = decideRun();
    if (SB.store && SB.store.diagSet) {
      try { SB.store.diagSet({ boot: r, bootAt: Date.now() }, false); } catch (e) {}
    }
    if (r === 'blocked') return;
    if (r === 'empty') {
      /* ★★ 2026-10-27 核心修复：**不再立刻开新档**。
       * 原先这里直接 startRun()，而 startRun 末尾立刻 saveRun ⇒ 只要 localStorage
       * 被容器清过一次，那份可能完好躺在 tap.setStorage / tapfile://usr 里的旧档
       * 就被新档永久覆盖，玩家看到的是「退出之后存档没了」。
       * 现在先异步问遍另外两处；确实都没有，才认定这是真·新玩家。
       * ⚠️ 浏览器 / node 沙箱里 envAvailable() 为假 ⇒ 走下面同步分支，行为与改造前一致。 */
      /* ★★ 2026-10-29 P0-1：这道门原先只看 `tap.getStorage`，是个错误。
       *   ② tap.setStorage 确实需要它，但 ③ 用户目录文件只需要 getFileSystemManager，
       *   ④ 云存档只需要 getCloudSaveManager。三者来自不同模块，完全可能出现
       *   「文件系统给了、getStorage 没给」的组合 —— 那种容器里 ③ 备份一直在写、
       *   云备份一直在跑，但启动永远不读，每次都判新玩家并把唯一的好档覆盖掉。
       *   现在门锁改成「任一可用即进」，进不去只有一种情况：三者全无（纯浏览器 / 沙箱）。 */
      var rescueGate = !!(SB.store && SB.state.recoverAsync) && !!(
        (SB.store.envAvailable && SB.store.envAvailable())
        || (SB.store.fsAvailable && SB.store.fsAvailable())
        || (SB.store.autoCloudAvailable && SB.store.autoCloudAvailable())
        || (SB.saveTransfer && SB.saveTransfer.cloudAvailable && SB.saveTransfer.cloudAvailable()));
      if (rescueGate) {
        try { log(gameText('game.save.local_backup.checking', null, '未读到浏览器存档，正在检查本机备份…')); } catch (e) {}
        /* ⚠️⚠️ 2026-10-28 P0：异步恢复必须有**硬超时**，而且超时要**逐段推进**而不是直接放弃。
         *   事故：玩家报「从存档码导入后卡在更新日志，什么都点不动，重启也一样」。
         *   旧写法只靠回调推进 boot：`recoverAsync` 或云端救援任一环**不回调**
         *   （容器 API 静默挂起、返回非预期结构、Promise 永不 settle），boot 就永久停住，
         *   `S` 恒为 null ⇒ 那时候连「关闭弹窗」都点不动（见 input.js 的闸门注释）。
         *   ⚠️ 超时**不能**直接 startRun：那样会把「本机备份挂住但云端有好档」的玩家
         *     直接判成新玩家、用新档把云端覆盖掉。所以分两段：
         *       recoverAsync(8s) → 超时转云端(12s) → 云端也超时才开新档。
         *   任一段成功都立刻 proceeded=true，后面的段不再跑（三条出口严格互斥）。 */
        var proceeded = false;
        var bootTimer = null;
        function stopTimer() { if (bootTimer) { try { root.clearTimeout(bootTimer); } catch (e) {} bootTimer = null; } }
        function arm(ms, fn) {
          stopTimer();
          bootTimer = root.setTimeout(function () { bootTimer = null; if (!proceeded) fn(); }, ms);
        }
        /* 出口 A：三处本机 + 云端都没有 ⇒ 真·新玩家，唯一允许开新档的分支。 */
        function finishNew(why) {
          if (proceeded) return;
          proceeded = true; stopTimer();
          if (why) { try { log(why); } catch (e) {} }
          if (SB.store && SB.store.diagSet) SB.store.diagSet({ boot: 'new', bootAt: Date.now() }, true);
          /* ★★ 2026-10-29 尸检副本：开新档**之前**先把 ②③ 里那份旧档原样抄一份。
           *   过去最痛的不是「没有备份」，而是备份被新档**覆盖**：startRun 末尾立刻
           *   saveRun ⇒ 镜像一写，唯一的好档当场销毁。抄一份之后，即便覆盖照旧发生，
           *   玩家还能在存档面板把原文导出给我们救回来。
           *   ⚠️ 内部 1.5 秒硬超时，绝不让 boot 卡住（10-28「点不动、重启也一样」就是卡死）。
           *   ⚠️ 它读备份**不经过**上面那道门 —— 那道门正是 P0-1 的 bug 所在。 */
          var go = function (pres) {
            if (pres) {
              try { log(gameText('game.save.emergency_copy_saved.log', {
                bytes: pres.bytes, source: pres.source
              }, '已保留一份旧档副本（{bytes} 字节，来源 {source}），可在存档面板导出。')); } catch (e) {}
            }
            openFreshRun();
            bootUi();
          };
          if (SB.store && SB.store.preserveEmergency) {
            SB.store.preserveEmergency(CFG.RUN_KEY, CFG.SAVE_KEY, go);
            return;
          }
          go(null);
        }
        /* 出口 B：拿到了一份可用的档（本机备份恢复 / 云端接管）⇒ 直接进 UI，**不重载**。 */
        function finishResumed(why) {
          if (proceeded) return;
          proceeded = true; stopTimer();
          if (why) { try { log(why); } catch (e) {} }
          if (SB.store && SB.store.diagSet) SB.store.diagSet({ boot: 'resumed', bootAt: Date.now() }, true);
          bootUi();
        }
        function pauseRecovery(why) {
          if (proceeded) return;
          proceeded = true; stopTimer();
          if (SB.saveTransfer && SB.saveTransfer.showRecoveryPending)
            SB.saveTransfer.showRecoveryPending(why || gameText('game.save.recovery.uncertain', null,
              '存档检查没有得到确定结果。'));
        }
        /* 第二段：问一次 TapTap 云存档。
         * ★★ 2026-10-28 第四路 —— 本机三层（localStorage / tap.setStorage / tapfile://usr）
         *   是**同生共死**的：清缓存、换设备、容器重建会让三处一起消失。云端那份自动备份
         *   （每 5 分钟）是唯一跨设备还活着的档。
         * ⚠️⚠️ 2026-10-28 P0 改口径：命中后**不再**调 installImportedSave（它末尾
         *   `location.reload()`）。reload 是重载环的唯一发动机 —— 在「localStorage 写进去
         *   读不回来」的容器里会变成「空→拉云端→写→重载→还是空」的无限环，每圈重弹更新日志。
         *   现在改成 game.adoptBundle 就地接管：写盘尽力而为、状态直接进内存，
         *   本次会话必定能玩，环物理上无法形成。 */
        function toCloud() {
          if (proceeded) return;
          if (SB.saveTransfer && SB.saveTransfer.restoreFromCloudIfAny) {
            try { log(gameText('game.save.cloud_restore.checking', null, '本机备份也没有，正在检查 TapTap 云存档…')); } catch (e) {}
            /* 云端自身有 8 秒内部超时；这里给 12 秒外层兜底（含解码/校验耗时）。 */
            arm(12000, function () { pauseRecovery(gameText('game.save.recovery.uncertain', null, '云端检查超时，请重试。')); });
            SB.saveTransfer.restoreFromCloudIfAny(function (cloud) {
              if (proceeded) return;
              if (cloud && cloud.bundle) {
                try {
                  adoptBundle(cloud.bundle);
                  finishResumed(gameText('game.run.resumed.log', {
                    hours: (S && S.t) ? (S.t / 3600).toFixed(2) : '0',
                    shellThickness: Math.round((S && S.shell) || 0)
                  }, '已恢复上次进度：已游玩 {hours} 小时，壳厚 {shellThickness}。'));
                  return;
                } catch (e) {
                  try { log(gameText('game.save.cloud_load_failed', {
                    error: e && e.message ? e.message : String(e)
                  }, '云存档无法载入：{error}')); } catch (e2) {}
                }
              } else if (cloud && cloud.error) {
                try { log(gameText('game.save.cloud_load_failed', { error: cloud.error }, '云存档恢复失败：{error}')); } catch (e) {}
              }
              pauseRecovery(gameText('game.save.recovery.uncertain', null, '本机或云端没有得到可确认的空档结果，请重试。'));
            });
            return;
          }
          pauseRecovery(gameText('game.save.cloud_restore.unavailable', null, '云存档接口不可用，请稍后重试。'));
        }
        arm(8000, function () { toCloud(); });
        SB.state.recoverAsync(function (hit) {
          if (proceeded) return;
          if (hit) {
            var r2 = decideRun();
            if (r2 === 'blocked') { proceeded = true; stopTimer(); return; }
            if (r2 === 'resumed') {
              /* ⚠️ 必须**重新读一遍 meta**：模块变量 meta 是脚本加载那一刻读的（本文件第 11 行），
               * 那时 localStorage 还是空的（否则根本走不到这个分支）—— 不重载等于把刚恢复的
               * 跨周目进度又丢一次；更不能 saveMeta(旧 meta) 反写回去覆盖掉刚恢复的备份。 */
              try { meta = SB.state.loadMeta(); } catch (e) {}
              finishResumed(gameText('game.run.resumed.log', {
                hours: (S && S.t) ? (S.t / 3600).toFixed(2) : '0',
                shellThickness: Math.round((S && S.shell) || 0)
              }, '已恢复上次进度：已游玩 {hours} 小时，壳厚 {shellThickness}。'));
              return;
            }
          }
          toCloud();
        });
        return;
      }
      /* 走到这里 = 本机三处与云端都没有可用通道（纯浏览器 / 沙箱），同步开新档。
       * ⚠️ 诊断里的启动出口要记 `new` 而不是 decideRun 返回的 `empty` —— `empty` 只代表
       *   「localStorage 读不到」，而玩家真正经历的是「开了新档」。两者必须分清，否则
       *   遥测里「本机空但逃过了救援」和「真的新玩家」会长得一模一样。 */
      openFreshRun();
      if (SB.store && SB.store.diagSet) {
        try { SB.store.diagSet({ boot: 'new-nogate', bootAt: Date.now() }, true); } catch (e) {}
      }
    }
    bootUi();
  }
  /* 恢复暂停期间的唯一逃生出口（2026-10-29）：由存档面板那颗「确认没有旧档，开新局」
   * 二次确认后调用。**只在一局都没起来时可用** —— S 非空说明已经有一局在跑，
   * 那时「开新局」等于把内存里的进度抹掉，必须走正常的重置/轮回入口（有确认面板）。
   * 与 finishNew 的区别：不写诊断出口、不抄尸检副本 —— 玩家已明确表示「本机与云端都没有」。 */
  function forceFreshBoot() {
    if (S) return false;
    openFreshRun();
    bootUi();
    return true;
  }
  /* ── 开新档统一入口（2026-10-30）────────────────────────────────────
   * 所有「确认没有旧档」的出口都必须走这里，而不是裸调 startRun()。
   * 【它多做的两件事】
   *   ① 记下开档时刻（freshBootAt）—— 晚到补偿的观察窗口从这一刻起算。
   *   ② 如果**此刻 tap 仍未就绪**，打开原生槽写保护：不许 saveRun 把新档写进
   *      shellbreak-save-a/b/hide。这是救回旧档的唯一前提 —— 一旦写进去，
   *      旧档连读都读不到，谈何「让玩家选」。
   * ⚠️ 保护不是永久的：lateRescue 扫完、或超过 LATE_MS，一律 releaseHold()。
   *    忘了放 = 玩家永远没有原生副本（只剩 localStorage 一条命），比不保护更糟。 */
  var freshBootAt = 0;
  function openFreshRun() {
    freshBootAt = Date.now();
    if (!capReady() && SB.store && SB.store.setNativeHold) {
      try { SB.store.setNativeHold(true); } catch (e) {}
      armLateRescue();
    }
    startRun();
  }
  function releaseNativeHold() {
    if (SB.store && SB.store.setNativeHold) { try { SB.store.setNativeHold(false); } catch (e) {} }
    /* 晚到补偿那条路（玩家跳过就绪门 / tap 慢注入）走到这里时 tap 才刚齐，
     * 补一次偏好回填；prefHydrate 幂等，bootStage2 已经命中过就直接返回。 */
    if (SB.store && SB.store.prefHydrate) { try { SB.store.prefHydrate(); } catch (e) {} }
  }
  /* ── D. 晚到补偿（2026-10-30）──────────────────────────────────────
   * 【为什么还要它】就绪门堵住了绝大多数情况，但仍有三条路能在 tap 未就绪时开成新档：
   *   ① 玩家自己点了「跳过等待」或存档面板的「确认没有旧档，开新局」；
   *   ② 就绪门误判成 direct（UA 与 tap 都不符合，但容器其实在慢速注入）；
   *   ③ 未来有人又加了一条开新档的出口却忘了走 openFreshRun。
   *   这三条下如果 tap 随后注入，本机原生槽里可能躺着比当前更好的档。
   * 【判据】比对用「周目 → 时长」，**绝不用 seq**：seq 由墙钟派生（见 save-storage.js
   *   的 nextNativeRevision），新档的 seq 必然更大，拿它比等于永远选我们自己 ——
   *   这正是《小区门卫模拟器》作者踩的那个「时间戳判新旧」的坑。
   * 【选之前不写】与 bootTap 里「缺 meta 不接管」同一条纪律：玩家没确认之前，
   *   一个字节都不落盘，否则捞回来的档会被当前这局二次覆盖。 */
  var lateArmed = false, lateScanned = false, lateBarShown = false;
  function armLateRescue() {
    if (lateArmed) return;
    lateArmed = true;
    var deadline = freshBootAt + gateCfg('LATE_MS', 180000);
    function step() {
      if (!S) { releaseNativeHold(); return; }
      if (Date.now() > deadline) { releaseNativeHold(); return; }
      if (!capReady()) { root.setTimeout(step, 500); return; }
      lateScan();
    }
    root.setTimeout(step, 500);
  }
  function lateScan() {
    if (lateScanned) return;
    lateScanned = true;
    var scan;
    try { scan = SB.store.scanSaveCandidates(CFG.RUN_KEY, CFG.SAVE_KEY); }
    catch (e) { releaseNativeHold(); return; }
    scan.then(function (res) {
      /* ⚠️ 不能只看 res.best：best 是按 seq 排的第一名，而当前这局的 seq 最新
       *   ⇒ best 恒等于「我们自己刚写的这份」，永远判不出「有更早但更完整的档」。
       *   必须把**全部候选**按（局数, 时长）取最大，再跟内存档比。 */
      var pick = null;
      (res && res.candidates ? res.candidates : []).forEach(function (c) {
        if (!c || !c.metaRaw) return;          /* 缺 meta 不许接管，见 bootTap 同款判据 */
        var t = 0;
        try { t = Number(JSON.parse(c.runRaw).t) || 0; } catch (e) { return; }
        /* 2026-11-06：比较维度从 cycle 换成 runs（局数）。cycle 收紧成「合格轮回次数」后，
         * 软重置不再让它 +1 ⇒ 若继续用 cycle 排序，「刚重开的新局」与「重开前那局」会同 cycle，
         * 只能靠时长判新旧 ⇒ 本机会把重开前那局判成「更完整」并弹出恢复条，把玩家拽回去。 */
        var rank = (Number(c.runs) || 0) * 1e9 + t;
        if (!pick || rank > pick.rank) pick = { rank: rank, cand: c, t: t, runs: Number(c.runs) || 0 };
      });
      if (!pick) { releaseNativeHold(); return; }
      var myT = (S && typeof S.t === 'number') ? S.t : 0;
      var myRuns = (meta && meta.runs) || 1;
      /* 「更完整」= 局数更高，或同局数且时长多出 60 秒以上（刚起来那几个 tick 不算）。 */
      var better = pick.runs > myRuns || (pick.runs === myRuns && pick.t > myT + 60);
      if (!better) { releaseNativeHold(); return; }
      offerLateRescue(pick.cand, pick.t, pick.runs);
    }, function () { releaseNativeHold(); });
  }
  function offerLateRescue(hit, hitT, hitCycle) {
    if (lateBarShown) return;
    var bar = null;
    try { bar = document && document.body ? document.createElement('div') : null; } catch (e) { bar = null; }
    if (!bar) { releaseNativeHold(); return; }   /* 画不出条就别把保护卡住 */
    lateBarShown = true;
    var btn = 'padding:7px 14px;border-radius:8px;font-size:13px;cursor:pointer;';
    bar.id = 'lateSaveBar';
    bar.style.cssText = 'position:fixed;left:8px;right:8px;bottom:8px;z-index:100003;'
      + 'display:flex;gap:10px;align-items:center;flex-wrap:wrap;justify-content:center;'
      + 'padding:10px 12px;border-radius:10px;background:rgba(12,22,34,.97);'
      + 'border:1px solid rgba(214,178,94,.55);color:#e8eef6;'
      + 'font:13px/1.5 -apple-system,"PingFang SC","Microsoft YaHei",sans-serif;'
      + 'box-shadow:0 6px 24px rgba(0,0,0,.45);';
    bar.innerHTML = '<span>' + gameHtml(gameText('game.save.late_complete_save_found.prompt', {
      cycle: hitCycle || 1,
      hours: (hitT / 3600).toFixed(2)
    }, '找到一份更完整的存档（第 {cycle} 周目 · 已游玩 {hours} 小时），要载入吗？')) + '</span>'
      + '<button type="button" id="lateSaveUse" style="' + btn
      + 'border:0;background:#d6b25e;color:#10202f;font-weight:600;">'
      + gameHtml(gameText('game.save.late_save.load.action', null, '载入这份')) + '</button>'
      + '<button type="button" id="lateSaveKeep" style="' + btn
      + 'border:1px solid rgba(232,238,246,.34);background:transparent;color:#e8eef6;">'
      + gameHtml(gameText('game.save.late_save.keep_current.action', null, '继续当前')) + '</button>';
    try { document.body.appendChild(bar); } catch (e) { releaseNativeHold(); return; }
    function dismiss(msg) {
      try { if (bar.parentNode) bar.parentNode.removeChild(bar); } catch (e) {}
      releaseNativeHold();
      if (msg) { try { log(msg); } catch (e) {} }
    }
    var keep = document.getElementById('lateSaveKeep');
    if (keep) keep.onclick = function () {
      dismiss(gameText('game.save.late_save.ignored.log', null, '已忽略本机找到的旧档，继续当前这一局。'));
    };
    var use = document.getElementById('lateSaveUse');
    if (use) use.onclick = function () {
      /* 先解保护再接管：adoptBundle 会走 writeNativeSaveSync，保护开着等于白写。 */
      releaseNativeHold();
      try {
        adoptBundle({ format: 'shellbreak-save', version: 1,
          save: { meta: JSON.parse(hit.metaRaw), run: JSON.parse(hit.runRaw) } });
      } catch (e) {
        dismiss(gameText('game.save.late_save_load_failed.log', {
          error: e && e.message ? e.message : String(e)
        }, '旧档载入失败：{error}'));
        return;
      }
      /* ⚠️ 这里**不能**再调 bootUi()：主循环已经在跑，重复调用会二次 setInterval(loop)
       *   ⇒ 双倍 tick（见 boot 拆两段那段注释）。adoptBundle → resumeRun 已经 renderAll，
       *   循环读的是模块级 S，自然接手。 */
      if (SB.store && SB.store.diagSet) {
        try { SB.store.diagSet({ boot: 'late-rescue:' + hit.source, bootAt: Date.now() }, true); } catch (e) {}
      }
      dismiss(gameText('game.save.late_save_loaded.log', null, '已载入本机找到的旧档。'));
    };
  }
  /* boot 的第二段：从「S 已就绪」到「主循环起来」的全部 UI 接线。
   * 只在 decideRun/boot 里各调一次，不重复调用（见上面那条重复 setInterval 的警告）。 */
  function bootUi() {
    /* 2026-10-24 成就系统（docs/ACHV_DESIGN_v0.3.md §六）：boot 宽限补发——老玩家跨周目
     * 账本里已达成、但本地成就账本漏记的条件（religionSeen / memorialWonders /
     * buildingLvlTotal 全表）在这里统一复判补记。只补本地账（成就墙真源），平台侧由
     * unlockOnce 的「ID 未回填不请求」兜底自然跳过，不产生任何线上请求。 */
    if (SB.achv && SB.achv.syncMeta) SB.achv.syncMeta(meta);
    SB.ui.render.initTabs();
    SB.ui.render.initSpeeds();
    /* 设置栏扩展（2026-11-03）：通关演出回看的显隐与按钮接线。
     * 幂等（onclick 直赋、toggle 监听带绑定哨兵），bootUi 重入不会重复挂。 */
    SB.ui.render.bindSettingsExtras();
    /* 2026-11-03：破壳后读档不再弹「结算」面板 —— 破壳不是本局终点，不需要玩家做选择。
     * ⚠️ 原 pendingBreak 分支的判据（broken && shellOpened && !breakSettled）在「破壳后
     *   一直不结算」的新流程下**恒为真**，保留它等于每次启动都把玩家锁在结算面板上。
     * ⚠️ 但「挑战已判定、玩家还没选解除/轮回」是另一回事：他上次是直接关掉了游戏，
     *   那张面板必须补回来。否则限制一直生效、又找不到入口 —— 挑战页要首次轮回后才开，
     *   玩家会被自己的挑战锁死在这一局。 */
    var pendingChallengeUI = !!(S && S.broken && S.shellOpened && !S.breakSettled
      && S.challenge && S.challengeDone && !S.challengeReleased
      && SB.challenges && SB.challenges.byId(S.challenge.id));
    if (pendingChallengeUI) {
      var pendingReport = SB.prestige.breakReport(S);
      if (!SB.prestige.qualified(S)) { pendingReport.tidePoints = 0; pendingReport.locked = true; }
      if (S.challengeOutcome) {
        if (S.challengeOutcome.failed) pendingReport.challengeFailure = S.challengeOutcome;
        else pendingReport.challengeClear = S.challengeOutcome;
      }
      SB.ui.render.showBreakResult(pendingReport);
    } else {
      if (S && S.broken && S.shellOpened && !S.breakSettled) {
        log(gameText('game.run.shell_broken.continue.log', null,
          '天壳已破。发射场、戴森球、星图与星空槽可以继续建设；想结算时点底栏「轮回」。'));
      }
      /* 启动自动弹窗（2026-10-28 恢复原样）：解锁叙事×3 + 新手引导层。
       * ⚠️ 只弹「启动时该弹的那些」，各功能自己的入口（页签、设置里的更新日志按钮）
       *   一律保留。
       * ⚠️ 顺序不能换：解锁叙事先于引导层 —— 引导的步骤文案按「页签已解锁」写。
       * ⚠️ 破壳挑战待选时整组跳过：它们同样抢 #modal，会把自己的面板压掉。 */
      maybeSciencePopup(S);   // 兜底：读档 / 硬重置后若门槛已过，仍然把开门那一刻补播
      maybeReligionPopup(S);  // 兜底：读档 / 硬重置后若神学已过，仍然把宗教弹窗补播
      maybeTabUnlockPopups(S); // 兜底：读档 / 硬重置后补播各系统页签的首次解锁叙事
      if (SB.onboarding && SB.onboarding.start) SB.onboarding.start(S);  // 首局新手引导（门控内部：设置关/已播过则早退）
    }
    /* 更新日志红点（2026-10-28 起取代自动弹窗）：纯视觉角标，不抢焦点、不遮挡、
     * 不参与 #modal 竞争。必须排在叙事/引导之后 —— 它们会开 #modal 并清点页脚状态。 */
    syncChangelogDot();
    var _btnBreak = document.getElementById('btnBreak');
    if (_btnBreak) _btnBreak.onclick = function () {
      var S0 = SB.game.run();
      if (!S0) return;
      /* 飞升虚境：重播终局演出（4 帧序列 → 虚境面板 →「轮回」按钮再走 askResetRun）。
       * 用户 2026-10-27 拍板「飞升虚境也是触发飞升虚境动画，然后结算」——这条链
       * showAscendVoid 内部本来就完整，这里只负责把玩家从主控区重新送进去：
       * 否则他在 dysonDone 那一刻点过「继续游玩」之后，就再也没有入口回看终局。 */
      if (S0.dysonDone && S0.civics && S0.civics.ascend_void && SB.ui.render.showAscendVoid) {
        SB.ui.render.showAscendVoid(S0);
        return;
      }
      /* 已结算但留在本局（breakSettled=true，选过「探索壳外的星空」或刷新过）的局：直接重开结算面板
       * （mNext=开始轮回/重开本周目）。否则 askResetRun→doBreak 会因 breakSettled 提前返回而什么都不做，死局。 */
      if (S0.breakSettled) SB.ui.render.showBreakPanel(SB.prestige.breakReport(S0));
      else askResetRun();
    };
    /* 未破壳时的「轮回 / 重开本周目」出口（2026-10-27 补回 2026-10-21 合并双按钮时丢掉的那一半）。
     * 原底栏 btnReset 是**随时可点**的，合并进 btnBreak 后继承了它的 disabled（壳必须归零），
     * 于是「研究完《神学》但还没凿穿」的局没有任何轮回入口，只剩「清空存档」（连 meta 一起抹）。
     * 这里走同一个 askResetRun：qual（= 本局研究完《神学》）决定发不发轮回点，不写第二份判据。 */
    var _btnCycle = document.getElementById('btnCycle');
    if (_btnCycle) _btnCycle.onclick = function () { askResetRun(); };
    /* 帷幕之后 · 掀幕按钮（学完《掀起帘幕》才由 renderBreakBtn 显示）。 */
    var _btnVeil = document.getElementById('btnVeil');
    if (_btnVeil) _btnVeil.onclick = function () { askVeil(); };
    document.getElementById('btnWipe').onclick = function () {
      SB.ui.render.confirmPanel({
        title: gameText('save.clear.confirm.title', null, '清空存档？'),
        body: '<div class="warnbox">' + gameHtml(gameText('save.clear.confirm.warning', null,
          '这会删掉全部跨周目进度：轮回点、破层层级、已购增益、科技记录，以及当前这局的一切。')) + '</div>' +
              '<div class="note">' + gameHtml(gameText('save.clear.confirm.irreversible', { cycleNumber: 1 },
                '页面会回到第 {cycleNumber} 周目的全新状态。此操作不可撤销。')) + '</div>',
        danger: true,
        requireCheck: gameText('save.clear.confirm.checkbox', null,
          '我明白这会抹掉全部轮回点与破层层级，且无法撤销'),
        ok: gameText('save.clear.confirm.action', null, '清空存档'),
        onOk: function () { SB.game.wipeSave(); }
      });
    };
    var btnAd = document.getElementById('btnAd');
    if (btnAd) btnAd.onclick = function () {
      /* ⚠️ 不可白送：只有 SB.ad.show 判定「看完」才发奖。
       * 原先这里有 `if (!SB.ad) grantAdBoost()` 的兜底，等于没广告也能拿加速，已删。 */
      if (!SB.ad || !SB.ad.available || !SB.ad.available()) {
        log(gameText('game.ad.error.unavailable.log', null, '广告暂不可用。'));
        return;
      }
      SB.ad.show(
        function () { grantAdBoost(); },
        function (why) {
          log(gameText(why === 'unavailable' ? 'game.ad.error.unavailable.log' : 'game.ad.error.incomplete.boost.log', null,
            why === 'unavailable' ? '广告暂不可用。' : '广告未看完，未发放加速。'));
        }
      );
    };
    var btnAdTog = document.getElementById('btnAdToggle');
    if (btnAdTog) btnAdTog.onclick = function () { toggleAdBoost(); };
    var btnAdRebirth = document.getElementById('btnAdRebirth');
    if (btnAdRebirth) btnAdRebirth.onclick = function () {
      if (!SB.ad || !SB.ad.available || !SB.ad.available()) {
        log(gameText('game.ad.error.unavailable.log', null, '广告暂不可用。'));
        return;
      }
      SB.ad.show(
        function () { grantRebirthAd(); },
        function (why) {
          log(gameText(why === 'unavailable' ? 'game.ad.error.unavailable.log' : 'game.ad.error.incomplete.rebirth.log', null,
            why === 'unavailable' ? '广告暂不可用。' : '广告未看完，未发放轮回点。'));
        }
      );
    };
    var btnAdVeil = document.getElementById('btnAdVeil');
    if (btnAdVeil) btnAdVeil.onclick = function () {
      if (!SB.ad || !SB.ad.available || !SB.ad.available()) {
        log(gameText('game.ad.error.unavailable.log', null, '广告暂不可用。'));
        return;
      }
      SB.ad.show(
        function () { grantVeilAd(); },
        function (why) {
          log(gameText(why === 'unavailable' ? 'game.ad.error.unavailable.log' : 'game.ad.error.incomplete.veil.log', null,
            why === 'unavailable' ? '广告暂不可用。' : '广告未看完，未发放飞升点。'));
        }
      );
    };
    var btnRank = document.getElementById('btnRank');
    if (btnRank) btnRank.onclick = function () {
      if (SB.ui && SB.ui.render && SB.ui.render.openRankChooser) SB.ui.render.openRankChooser();
    };
    /* 页脚「更新日志」（2026-10-27 恢复 / 2026-10-28 改为红点驱动）：玩家随时可以回看，
     * 不再是「首入自动弹」。点开的这一刻才记已读并熄红点（见 markChangelogSeen）。 */
    var btnChangelog = document.getElementById('btnChangelog');
    if (btnChangelog) btnChangelog.onclick = function () {
      if (!(SB.ui && SB.ui.render && SB.ui.render.openChangelog)) return;
      SB.ui.render.openChangelog();
      markChangelogSeen();
    };
    /* ⚙ 设置 → 自动点击开关（2026-10-28）：绑定 + 首帧同步。
     * 之后每次 renderAll（2 秒一次 / 任意置脏）都会再同步一次 —— 购买 perks 后
     * 那个 disabled 的 checkbox 就是这么自动解禁的，不需要买家自己去通知 UI。 */
    bindAutoClickSetting();
    syncAutoClickSetting();
    bindChronoActivationSetting();
    syncChronoActivationSetting();
    /* ⚙ 设置 → 三类自动化跨周目记忆开关（2026-11-18）：绑定 + 首帧同步。 */
    bindAutoMemorySetting();
    syncAutoMemorySetting();
    /* ⚙ 设置 → 音乐段（2026-10-31）：绑定 + 首帧同步 + 启动 BGM 引擎。
     * init() 会挂一次性手势监听，首次交互后才真正出声（浏览器自动播放策略）。 */
    bindAudioSetting();
    syncAudioSetting();
    if (SB.audio && SB.audio.init) SB.audio.init();
    /* 关标签页 / 刷新前立刻落盘：有 5 秒节流在，玩家在这一窗口里刷新就会丢最后几秒，
     * 具体丢掉的是生育计时 _grow 这类累加量——进度条看着像「刷新归零」。
     * ⚠️ 2026-11-03：去掉 `!S.broken`。破壳后 broken 长期为真 ⇒ 这一条曾让「破壳后的
     *   ERA10 进度」在切后台 / 关页面时整体丢失（自动存档那条同批拆门）。 */
    function flush() { if (!suppressExitSave && S) SB.state.saveRun(snapshot(S)); }
    function flushAndVerifyXhs() {
      var storage = root.shellbreakXhsStorage;
      if (!storage || !storage.flushAndVerify) return;
      storage.flushAndVerify([CFG.SAVE_KEY, CFG.RUN_KEY]).then(function (result) {
        if (result && result.ok) return;
        if (SB.saveTransfer && SB.saveTransfer.syncPlatformSaveHint)
          SB.saveTransfer.syncPlatformSaveHint(result && result.unavailable
            ? 'save.xhs_storage.unavailable' : 'save.xhs_storage.write_failed');
      }, function () {
        if (SB.saveTransfer && SB.saveTransfer.syncPlatformSaveHint)
          SB.saveTransfer.syncPlatformSaveHint('save.xhs_storage.write_failed');
      });
    }
    function flushOnExit() { flush(); flushAndVerifyXhs(); }
    if (root.addEventListener) root.addEventListener('pagehide', flushOnExit);
    if (root.tap && typeof root.tap.onHide === 'function') root.tap.onHide(function () {
      flushOnExit();
      if (SB.store && SB.store.flushNativeSync && !SB.store.flushNativeSync()) {
        /* 把「卡在哪条通道」一起记下来（2026-10-30）：只写「未确认」等于让我们
         * 下次还得靠猜；`nosync` 一出现就能确定这台设备没有同步文件接口。 */
        var _ss = (SB.store.syncState && SB.store.syncState()) || '?';
        if (SB.store.diagSet) SB.store.diagSet({ err: '后台同步落盘未确认（' + _ss + '）' }, true);
      }
    });
    if (document && document.addEventListener) document.addEventListener('visibilitychange', function () {
      /* A 项省电：切后台/锁屏时给 <html> 打 vis-hidden，CSS 据此暂停所有 infinite 动画
       * （atmosphere-drift / p0-tide 等），GPU 合成线程随之 idle，不再空转发热。 */
      if (document.documentElement) document.documentElement.classList.toggle('vis-hidden', !!document.hidden);
      if (document.hidden) {
        /* 读档后若在首个主循环前就切后台，先恢复已有断点并认领到隐藏时刻。 */
        if (S && !loop.job && S.offlineCatchup) {
          var hiddenAt = Date.now();
          var preHideGap = loop._lastWall ? Math.max(0, (hiddenAt - loop._lastWall) / 1000) : 0;
          planCatchUp(S, preHideGap, preHideGap < OFFLINE_SETTLE_MIN);
          loop._lastWall = hiddenAt;
        }
        if (loop.job && !loop._catchupHiddenAt) loop._catchupHiddenAt = Date.now();
        flushOnExit();
      }
      if (!document.hidden) {
        if (loop.job && loop._catchupHiddenAt) {
          var resumedAt = Date.now();
          extendCatchUpJob(loop.job, Math.max(0, (resumedAt - loop._catchupHiddenAt) / 1000));
          loop._catchupHiddenAt = 0;
          loop._lastWall = resumedAt;
          SB.state.saveRun(snapshot(S));
        } else loop._catchupHiddenAt = 0;
        dirty = true;
        markActive();   /* 回前台重开挂机计时器，否则 idle 永不再触发 */
      }
      syncMotion();
    });
    /* 初始态同步一次（极端情况：页面在 hidden 状态下完成首次渲染）。 */
    if (document.documentElement) document.documentElement.classList.toggle('vis-hidden', !!(document && document.hidden));
    /* 挂机 idle：真实输入事件重置计时器。passive 监听，不拦滚动/触摸。 */
    if (root.addEventListener) {
      var _wakeEvents = ['pointerdown', 'touchstart', 'keydown', 'wheel'];
      for (var _wi = 0; _wi < _wakeEvents.length; _wi++)
        root.addEventListener(_wakeEvents[_wi], markActive, { passive: true });
    }
    markActive();
    if (root.setInterval) root.setInterval(loop, TICK_MS);
    /* 启动时的解锁叙事 / 引导都已完成接线；若存档已研究升维，用终局演出收束启动弹窗。 */
    bootUiReady = true;
    if (S && S.techs && S.techs.ascend_dimension && meta && !meta.ascendDone) {
      var finaleModal = document.getElementById('modal');
      var finaleShow = SB.ui && SB.ui.render && SB.ui.render.showAscensionEnding;
      if (finaleModal && finaleShow) finaleShow(S, true);
    }
  }

  /* ERA10（2026-10-20）：轮回确认流程 —— 顶栏「重置/轮回」钮与戴森球通关弹窗的「立即轮回」钮
   * **共用这一份**（确认面板 + 结算预览 + doBreak 分流），不写第二套。
   * ⚠️ 必须住在模块作用域：下面 SB.game 的导出块在 boot() 之外，函数若留在 boot() 里，
   *    `askReset: askResetRun` 在**脚本加载时**就抛 ReferenceError（2026-10-20 首跑 e2e 撞到，
   *    e2e 报「启动即抛错」，整局回归一条都没跑）。 */
  function askResetRun() {
    var S0 = SB.game.run();
    /* 结算分流（2026-10-05 拍板）：本局研究完《神学》⇒ 走真正轮回结算 doBreak
     * （发点 + 并入旧日遗产账本）；未研究 ⇒ 仅软重置 resetRun，不结算、不发点。
     * 分流判据与 prestige.qualified 同源（本局 civics.theology 真值），不另写第二份。 */
    var qual = SB.game.routeReset(S0) === 'break';
    var rep = qual ? SB.prestige.breakReport(S0) : null;
    var gained = rep ? rep.tidePoints : 0;
    var stardustGained = rep ? rep.stardust : 0;
    /* 旧日遗产入账预览：与 doBreak ②③④⑤ 完全同口径（剩余信仰 / 未入藏奇观 / 完整件数），
     * 只做展示不落账——真正的写入只发生在 onOk 的 doBreak 里，这里不产生第二份真相。 */
    var faithAmt = 0, artN = 0, steleN = 0, newW = 0;
    if (qual && S0) {
      faithAmt = Math.max(0, (S0.res && S0.res.faith) || 0);
      artN = Math.floor(Math.max(0, (S0.res && S0.res.artwork) || 0));
      steleN = Math.floor(Math.max(0, (S0.res && S0.res.tidalRecord) || 0));
      var meta0 = state();
      if (S0.wonders && meta0.memorialWonders)
        for (var wid in S0.wonders)
          if (S0.wonders[wid] && !meta0.memorialWonders[wid]) newW++;
    }
    var resetSummary = gameText('game.reset.run_summary', {
      hours: S0 ? (S0.t / 3600).toFixed(2) : '0',
      peakPopulation: S0 ? S0.peak : 0,
      buildingLevels: S0 ? SB.economy.lvlSum(S0) : 0
    }, '{hours} 小时 · 峰值族民 {peakPopulation} · 建筑 {buildingLevels} 级');
    var resetBody = '<div class="warnbox">' + gameHtml(gameText('game.reset.progress_lost.warning', {
      runSummary: resetSummary
    }, '当前这局的进度会全部作废：{runSummary}。')) + '</div>';
    /* ERA11 逆时屋（2026-11-23 · spec §0 拍板 3 第 4 步）：携带的失能逆时屋未重新激活就轮回 ⇒ 丢失。
     * 只在真轮回（qual）且确有失能未激活单位时提示，纯展示不改账本。 */
    if (qual && S0 && S0.chrono && Number(S0.chrono.disabledCount) > 0) {
      resetBody += '<div class="warnbox">' + gameHtml(gameText('game.reset.chrono.disabled_warning', {},
        '失能逆时屋未激活，本次轮回后不会保留。')) + '</div>';
    }
    if (qual) {
      resetBody += '<div class="note">' + gameText('game.reset.prestige.reward_summary', {
        prestigePointReward: gained.toFixed(2), stardustReward: stardustGained
      }, '本次轮回将结算并发放：<b>{prestigePointReward} 轮回点</b>、<b>{stardustReward} 星屑</b>。') + '</div>' +
        '<div class="note">' + gameText('game.reset.legacy.old_faith', {
          remainingFaith: SB.economy.fmtAmt(faithAmt)
        }, '旧日遗产入账：剩余信仰 <b>{remainingFaith}</b>。') + '<br>' +
        gameText('game.reset.legacy.wonders', {
          newWonderCount: newW, researchBonusPerWonderPercent: 1
        }, '纪念奇观新入藏 <b>{newWonderCount}</b> 座。') + '<br>' +
        gameText('game.reset.legacy.artworks', { artworkCount: artN }, '旧日艺术品 <b>{artworkCount}</b> 件。') + '<br>' +
        gameText('game.reset.legacy.tide_steles', { steleCount: steleN }, '旧日潮纹碑石 <b>{steleCount}</b> 件。') + '</div>' +
        '<div class="note">' + gameText('game.reset.meta_assets_preserved.detailed', { cycleIncrement: 1 },
          '已持有的跨周目资产继续保留。周目计数会 +{cycleIncrement}。') + '</div>';
    } else {
      var theologyName = SB.i18n && SB.i18n.t ? SB.i18n.t('civic.data.theology.name') : '神学';
      resetBody += '<div class="note">' + gameHtml(gameText('game.reset.run_only.warning', {
        technologyName: theologyName
      }, '（未研究《{technologyName}》）此次仅重开本周目：不结算、不发放轮回点、不入账旧日遗产。')) + '</div>' +
        '<div class="note">' + gameText('game.reset.meta_assets_preserved.brief', { cycleIncrement: 1 },
          '已持有的跨周目资产继续保留。周目计数会 +{cycleIncrement}。') + '</div>';
    }
    SB.ui.render.confirmPanel({
      title: gameText(qual ? 'game.reset.prestige.title' : 'game.reset.run_only.title', null,
        qual ? '轮回（结算并发放轮回点）？' : '重开本周目？'),
      body: resetBody,
      ok: gameText(qual ? 'game.reset.prestige.action' : 'game.reset.run_only.action', null,
        qual ? '轮回' : '重开'),
      onOk: function () {
        if (!S0) return;
        /* 已结算但留在本局（breakSettled=true：选过「探索壳外的星空」/ 刷新过 / 戴森竣工窗入口）的局：
         * 结算早在首次破壳时已成并入账，此处若再调 doBreak 会被 breakSettled 提前返回而什么都不做（死局）。
         * 直接走真正的周期切换 nextCycle（clearRun + startRun）。 */
        if (S0.breakSettled) { SB.game.nextCycle(); return; }
        if (qual) SB.prestige.doBreak(S0, emit); else SB.game.resetRun();
      }
    });
  }

  /* 帷幕之后 · 掀幕确认面板（ERA11 spec §6 决策 #10 + 下位稿 §7「重置预览」）。
   * 明写「将得多少飞升点 / 将失去什么 / 开第几条路径」，与结算同源 veilPreview()。 */
  function askVeil() {
    var S0 = SB.game.run();
    if (!SB.prestige || !SB.prestige.veilPreview) return;
    var hasVeilTech = !!(S0 && S0.techs && S0.techs.beyond_veil);
    var veilReady = !!(S0 && SB.prestige.veilReady && SB.prestige.veilReady(SB.game.meta(), S0));
    if (!S0 || (!hasVeilTech && !veilReady)) return;
    var pv = SB.prestige.veilPreview(S0);
    if (!pv) return;
    if (pv.cycleStar < 1000) {
      SB.ui.render.confirmPanel({
        title: '尚不能掀起帘幕',
        body: '<div class="warnbox">本帷幕周期累计星屑 ' + Math.round(pv.cycleStar)
          + ' / 1000，尚未满足《掀起帘幕》的尤里卡。请继续积累星屑。</div>',
        ok: '知道了'
      });
      return;
    }
    /* 本局未结算部分单列一行（2026-11-17）：掀幕发生在局内，这笔收益会被并入飞升点，
     * 但它同时是「将失去的资产」的一部分，不分开写玩家会算不平账。 */
    var pendingLine = pv.pendingActive
      ? '<div class="note">其中本局尚未结算：<b>' + pv.pendingTide.toFixed(2) + ' 轮回点</b> + <b>'
        + Math.round(pv.pendingStar) + ' 星屑</b>（掀幕时一并计入飞升点）。</div>'
      : '';
    var pathName = function (id) {
      var p = (SB.ui.veilHub && SB.ui.veilHub.PATHS ? SB.ui.veilHub.PATHS : []).filter(function (x) { return x.id === id; })[0];
      return p ? gameText('ui.veil.path.name.' + p.id, null, p.name) : id;
    };
    /* 路径选择区（2026-11-18 用户拍板「玩家自己选」）：
     * 有可选 → 原生 radio 单选，默认选中第一项；其余未实装项置灰不可选。
     * 池空（第 2 次起，si 已开）→ 不开新路径、不放单选区，只写一行灰字说明，飞升点照给。*/
    var pickBlock = '';
    var sel = pv.selectable || [];
    if (sel.length) {
      var opts = '';
      for (var i = 0; i < sel.length; i++) {
        opts += '<label style="display:block;padding:8px 10px;margin:6px 0;border:1px solid var(--line);border-radius:8px;cursor:pointer">'
          + '<input type="radio" name="veilPath" value="' + sel[i] + '"' + (i === 0 ? ' checked' : '')
          + ' style="margin-right:8px;vertical-align:middle"><b>' + pathName(sel[i]) + '</b></label>';
      }
      /* 尚未实装的路径也列出来，明确告知玩家「制作中、这次选不了」，避免只给一个选项却不说为什么。 */
      var wipNames = (SB.ui.veilHub && SB.ui.veilHub.PATHS ? SB.ui.veilHub.PATHS : [])
        .filter(function (p) { return p.wip && sel.indexOf(p.id) < 0; })
        .map(function (p) { return pathName(p.id); });
      var wipTip = wipNames.length
        ? '<div class="note" style="color:var(--dim);margin-top:2px">'
          + gameText('ui.veil.hub.wip_paths_note', { pathNames: wipNames.join('、') }, '') + '</div>'
        : '';
      pickBlock = '<div class="note" style="margin-top:10px"><b>选择本次要开启的飞升路径：</b></div>'
        + opts + wipTip;
    } else {
      pickBlock = '<div class="note" style="color:var(--dim);margin-top:10px">'
        + gameText('ui.veil.hub.no_openable_paths_note', null, '') + '</div>';
    }
    var body = '<div class="warnbox">当幕布掀起，本重轮回的一切将归零重来：'
      + '<b>' + pv.cycleTide.toFixed(2) + ' 轮回点</b>、<b>' + Math.round(pv.cycleStar)
      + ' 星屑</b>，以及潮汐之树、星屑商店与四项旧日遗产。本局也从 ERA1 重开。</div>'
      + '<div class="note">' + gameText('ui.veil.confirm.keep_summary') + '</div>'
      + pendingLine
      + '<div class="note">你将获得 <b>' + pv.points.toFixed(2) + ' 飞升点</b>，进入第 <b>' + pv.count
      + '</b> 重帷幕。</div>'
      + '<div class="note">' + gameText('ui.veil.confirm.accumulate_more') + '</div>'
      + '<div class="note">' + gameText('ui.veil.confirm.balance_carryover') + '</div>'
      + pickBlock;
    SB.ui.render.confirmPanel({
      title: '掀起帘幕 · 进入大轮回？',
      body: body, ok: '掀起帘幕', danger: true,
      onOk: function () {
        /* 在 hideModal 之前把选中值读出来 —— confirmPanel 的 okBtn.onclick 先 hideModal()
         * 再调 onOk()；虽然 hideModal 不清空 innerHTML，但显式先读更稳、也便于无 DOM 的桩。 */
        var chosen = null;
        var checked = document.querySelector && document.querySelector('input[name="veilPath"]:checked');
        if (checked && checked.value) chosen = checked.value;
        try {
          var r = SB.prestige.doVeil(S0, emit, chosen);
          /* 掀幕后自动打开帷幕主界面，让玩家立刻看到新解锁的路径（下位稿 §7「掀幕后引导」）。 */
          if (r && SB.ui.veilHub && SB.ui.veilHub.open) SB.ui.veilHub.open();
        } catch (err) {
          SB.ui.render.confirmPanel({ title: '掀幕失败', body: '<div class="warnbox">'
            + String(err && err.message || err) + '</div>', ok: '知道了' });
        }
      }
    });
  }

  SB.game = {
    /* 2026-11-25：导出供回归断言读档提示的一次性消费（与 showHoverInfo 同手法）。 */
    reportUnseatedChallengeCards: reportUnseatedChallengeCards,
    run: run, meta: state, getTab: getTab, setTab: setTab, setSpeed: setSpeed,
    completeAscensionEnding: completeAscensionEnding,
    stardustShopUnlocked: stardustShopUnlocked, unlockStardustShop: unlockStardustShop,
    getSpeed: function () { return speed; },
    runtimeStatus: function () {
      return {
        speed: speed,
        loopAgeMs: last > 0 && root.performance && root.performance.now
          ? Math.max(0, root.performance.now() - last) : null,
        catchupActive: !!loop.job,
        queuedGameSeconds: Number(loop.acc) || 0,
        tickMs: TICK_MS,
        batchTicks: Number(loop._lastBatchTicks) || 0,
        batchFastTicks: Number(loop._lastBatchFastTicks) || 0,
        batchMs: Number(loop._lastBatchMs) || 0,
        batchSimSeconds: Number(loop._lastBatchSimSeconds) || 0,
      };
    },
    adMul: adMul, grantAdBoost: grantAdBoost, toggleAdBoost: toggleAdBoost,
    grantRebirthAd: grantRebirthAd, adRebirthState: adRebirthState,
    grantVeilAd: grantVeilAd, adVeilState: adVeilState, grantHeritageAd: grantHeritageAd, todayKey: todayKey,
    autoMemoryPref: autoMemoryPref, setAutoMemoryPref: setAutoMemoryPref, applyAutoMemory: applyAutoMemory,
    startRun: startRun, nextCycle: nextCycle, recordLaunch: recordLaunch,
    syncSpacecraft: syncSpacecraft,
    resetRun: resetRun, routeReset: routeReset, wipeSave: wipeSave, settleBreak: settleBreak,
    settleAndCycle: settleAndCycle,
    /* ERA10（2026-10-20）：轮回确认流程导出——戴森球通关弹窗的「立即轮回」钮复用
     * （与顶栏「重置/轮回」按钮同一份 confirmPanel + doBreak 逻辑，不写第二套）。 */
    askReset: askResetRun,
    /* 帷幕之后（二层 prestige）入口。askVeil 走完整确认面板；veilHub 打开路径界面。 */
    askVeil: askVeil,
    _veilPreview: function () { return SB.prestige && SB.prestige.veilPreview ? SB.prestige.veilPreview() : null; },
    /* 离线补算核心函数暴露为调试/测试入口（纯接口，逻辑仅在上面定义处）。
     * 供 sim/_probe_offline_ad.mjs 等探针直接驱动离线补算、复用生产路径，
     * 不在任何 UI 调用链上，不影响在线行为。 */
    planCatchUp: planCatchUp, drainCatchUp: drainCatchUp,
    log: log, emit: emit, markDirty: markDirty, pumpTech: pumpTech, pumpCivic: pumpCivic,
    fmtDur: fmtDur,
    maybeReligionPopup: maybeReligionPopup,
    maybeDiplomacyPopup: maybeDiplomacyPopup,   /* 供 e2e 直接钉住双门与一次性旗标 */
    maybeGovNamingPopup: maybeGovNamingPopup, confirmGovName: confirmGovName,
    render: render, renderAll: renderAll, boot: boot, snapshot: snapshot,
    installImportedSave: installImportedSave, restoreRawSave: restoreRawSave,
    /* 2026-10-28 P0：云端救援的就地接管入口（不 reload）。导出供 e2e 直接钉住
     * 「接管后 S/meta 正确、且没有触发 reload」。 */
    adoptBundle: adoptBundle,
    /* 2026-10-29：恢复暂停界面的「确认没有旧档，开新局」出口（面板二次确认后调用）。 */
    forceFreshBoot: forceFreshBoot,
    showBreakPanel: function (r) { SB.ui.render.showBreakPanel(r); },
    showBreakAnimation: function (r, afterAnimation) { SB.ui.render.showBreakAnimation(r, afterAnimation); },
    /* 2026-11-03：破壳结果面板（挑战判定 + 壳外时代），与「轮回结算」是两张不同的面板。 */
    showBreakResult: function (r, after) { SB.ui.render.showBreakResult(r, after); },
    submitRankOnBreak: submitRankOnBreak,
    submitRankPeriodic: submitRankPeriodic
  };
})(typeof window !== 'undefined' ? window : globalThis);
