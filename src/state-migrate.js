/* 天壳 / SHELLBREAK — 存档迁移。由 state.js 提供 freshRun 默认模板。 */
(function (root) {
  'use strict';
  var SB = root.SB || (root.SB = {});
  var migrations = SB.stateMigrations || (SB.stateMigrations = {});

  /* 存档迁移：旧档缺新键（如 P1 新增的 weir/warmnest/ballast）时，
   * undefined 会顺着 lvlSum / costOf 污染成 NaN——破壳系数、壳厚、建筑成本全灭，
   * 玩家看到的是「NaN / 200000」和一排 NaN 价格。以 freshRun 为底逐键合并，
   * 非有限数（含 JSON 里的 null）一律回默认值，未知顶层字段丢弃。
   * 旧档永远能安全载入，新加字段不再需要玩家清档。 */
  function migrateRun(raw, freshRun, emptyPerks) {
    var base = freshRun(false);
    if (!raw || typeof raw !== 'object') return base;
    var out = {}, k;
    for (k in base) out[k] = base[k];
    for (k in raw) if (k in base) out[k] = raw[k];
    /* 离线补算断点与资源/人口状态在同一存档快照中；只接受结构完整的 v1 队列。
     * 坏断点清空队列但保留游戏进度，不能让一条损坏的可选字段挡住整份存档。 */
    out.offlineCatchup = null;
    var rawCatchup = raw.offlineCatchup;
    if (rawCatchup && typeof rawCatchup === 'object' && !Array.isArray(rawCatchup)
        && rawCatchup.version === 1 && rawCatchup.before && typeof rawCatchup.before === 'object'
        && !Array.isArray(rawCatchup.before)) {
      var queueNums = ['left', 'total', 'secs', 'cap', 'uncountedSecs', 'bPop', 'bShell', 'bFam', 'bFrost', 'tp'];
      var queueValid = true, qn, qv;
      for (qn = 0; qn < queueNums.length; qn++) {
        qv = rawCatchup[queueNums[qn]];
        if (typeof qv !== 'number' || !isFinite(qv)) { queueValid = false; break; }
      }
      if (queueValid && rawCatchup.left > 0 && rawCatchup.cap >= rawCatchup.left
          && rawCatchup.total >= rawCatchup.left && rawCatchup.secs >= rawCatchup.left
          && rawCatchup.uncountedSecs >= 0 && rawCatchup.bPop >= 0 && rawCatchup.bShell >= 0
          && rawCatchup.bFam >= 0 && rawCatchup.bFrost >= 0 && rawCatchup.tp >= 0 && rawCatchup.tp < 8
          && typeof rawCatchup.adActive === 'boolean' && typeof rawCatchup.silent === 'boolean'
          && typeof rawCatchup.bBroke === 'boolean' && typeof rawCatchup.brokeDuring === 'boolean') {
        var queueBefore = {}, queueResKey;
        for (queueResKey in base.res) {
          qv = rawCatchup.before[queueResKey];
          /* 新版本若新增资源，旧断点以该资源的默认值补齐，不丢掉整条待算队列。 */
          if (qv === undefined) qv = base.res[queueResKey];
          if (typeof qv !== 'number' || !isFinite(qv)) { queueValid = false; break; }
          queueBefore[queueResKey] = qv;
        }
        if (queueValid) out.offlineCatchup = {
          version: 1,
          left: rawCatchup.left,
          total: rawCatchup.total,
          secs: rawCatchup.secs,
          cap: rawCatchup.cap,
          uncountedSecs: rawCatchup.uncountedSecs,
          before: queueBefore,
          bPop: rawCatchup.bPop,
          bShell: rawCatchup.bShell,
          bFam: rawCatchup.bFam,
          bFrost: rawCatchup.bFrost,
          bBroke: rawCatchup.bBroke,
          brokeDuring: rawCatchup.brokeDuring,
          adActive: rawCatchup.adActive,
          silent: rawCatchup.silent,
          tp: rawCatchup.tp
        };
      }
    }
    if (raw.challenge && typeof raw.challenge === 'object' && SB.challenges && SB.challenges.byId(raw.challenge.id)) {
      var challengeDef = SB.challenges.byId(raw.challenge.id);
      out.challenge = { id: raw.challenge.id,
        tier: SB.challenges.normalizeTierIndex
          ? SB.challenges.normalizeTierIndex(challengeDef, raw.challenge.tier)
          : Math.max(0, Math.min(challengeDef.tiers.length - 1, raw.challenge.tier | 0)),
        /* 2026-11-02 挑战可重打：replay 标记必须一起带过来。此处的 challenge 是
         * **白名单重建**（不是 for-in 拷贝），漏写就等于读档后「重复挑战」变回普通挑战，
         * 通关会被当成首次通关去写 meta。 */
        replay: raw.challenge.replay === true,
        startedAt: typeof raw.challenge.startedAt === 'number' && isFinite(raw.challenge.startedAt) && raw.challenge.startedAt > 0
          ? raw.challenge.startedAt : 0 };
      if (raw.challenge.id === 'veil_one_way' && typeof raw.challenge.startRebirths === 'number'
          && isFinite(raw.challenge.startRebirths) && raw.challenge.startRebirths >= 0)
        out.challenge.startRebirths = Math.max(0, Math.floor(Number(raw.challenge.startRebirths)));
    } else out.challenge = null;
    /* ERA11 逆时屋数量迁移：旧档的 disabled/reactivated 两个布尔值各代表一座。
     * 携带但尚未激活的仍记作失能；已经重新激活的转入 reactivatedCount。 */
    if (raw.chrono && typeof raw.chrono === 'object' && !Array.isArray(raw.chrono)) {
      var rawDisabledChrono = Number(raw.chrono.disabledCount);
      var rawReactivatedChrono = Number(raw.chrono.reactivatedCount);
      if (isFinite(rawDisabledChrono) || isFinite(rawReactivatedChrono)) {
        out.chrono = {
          disabledCount: isFinite(rawDisabledChrono) ? Math.max(0, Math.floor(rawDisabledChrono)) : 0,
          reactivatedCount: isFinite(rawReactivatedChrono) ? Math.max(0, Math.floor(rawReactivatedChrono)) : 0
        };
      } else {
        out.chrono = {
          disabledCount: raw.chrono.disabled === true && raw.chrono.reactivated !== true ? 1 : 0,
          reactivatedCount: raw.chrono.reactivated === true ? 1 : 0
        };
      }
    }
    /* ⚠️ 2026-11-02：原先写死 `out.challenge.id === 'drift_terra'`，新增 goal 型挑战
     *   （水体污染）后，读档会把 challengeDone 抹成 false ⇒ **本局可以重复领奖**
     *   （重放结算分镜 + 重复写 meta）。判据改成「有挑战 且 该挑战靠 goal 即时结算」——
     *   goal 型挑战的 challengeDone 由 challenges.award 写，非 goal 型由破壳/轮回结算写，
     *   两者都要保留。
     * ⚠️ 2026-11-03：破壳型挑战改成「破壳即判定」，它的 challengeDone 也会在**局内**为真。
     *   再按 goal 过滤一遍，破壳后刷新一次就把 done 抹成 false ⇒ challenges.evaluate 的
     *   补判分支会拿同一份 seal 再判一次（账本能挡住重复发奖，但会重复报榜与重复写日志）。
     *   ⇒ 只要有 challenge 就保留 done；真正的幂等在 resolveRun 的 tier 判据里。 */
    out.challengeDone = !!(raw.challengeDone && out.challenge && SB.challenges
      && SB.challenges.byId(out.challenge.id));
    out.dysonLaunchSitesReady = raw.dysonLaunchSitesReady === true;
    out.challengeOutcome = out.challengeDone && raw.challengeOutcome && typeof raw.challengeOutcome === 'object'
      ? raw.challengeOutcome : null;
    /* 破壳快照（2026-11-03）：破壳瞬间冻下的判据，跨读档必须保留 ——
     * 丢了它，「破壳时没学《神学》、补学之后补判」就只能退回实时值，
     * 等于让玩家在破壳后用操作改写已完成挑战的成绩。 */
    var rawSeal = raw.challengeSeal;
    out.challengeSeal = (rawSeal && typeof rawSeal === 'object'
        && typeof rawSeal.elapsed === 'number' && isFinite(rawSeal.elapsed))
      ? { at: rawSeal.at | 0,
          /* 允许 -1（= 该局没有有效计时，非限时挑战的常态）：不能 Math.max(0, …) 抹成 0，
           * 那会让「无计时」在判定侧被当成「刚出发 0 秒」。 */
          elapsed: rawSeal.elapsed,
          peak: Math.max(0, rawSeal.peak || 0),
          scholar: Math.max(0, rawSeal.scholar | 0),
          scribe: Math.max(0, rawSeal.scribe | 0),
          qualified: rawSeal.qualified === true }
      : null;
    /* 挑战限制解除标记（2026-11-03）：破壳不再自动解除限制，改由玩家在破壳结果面板里选。
     * ⚠️ 老档（无此键）必须默认 true —— 反了就是灾难级事故：读档瞬间深渊重压的 -60% 回来、
     *   小国寡民人口上限掉到 15 触发缓慢离场、忽视科文把已有学者从 20 砍到 5。
     * 判据：有布尔值就信它（新档即使 false 也会被 JSON 序列化保留，不会被当成「缺失」）；
     *   没这个键 ⇒ 「已经破过壳 / 挑战已判完」视作已解除，只有还在挑战途中的老档继续受限。 */
    out.challengeReleased = typeof raw.challengeReleased === 'boolean'
      ? raw.challengeReleased
      : !!(out.challenge && (raw.broken === true || out.challengeDone === true));
    var rawSeasonLengths = Array.isArray(raw.seasonLengths) ? raw.seasonLengths : null;
    out.seasonLengths = rawSeasonLengths && rawSeasonLengths.length === (SB.SEASONS || []).length &&
      rawSeasonLengths.every(function (n) { return typeof n === 'number' && isFinite(n) && n > 0; })
      ? rawSeasonLengths.slice() : (SB.SEASONS || []).map(function (season) { return season.ticks || SB.CFG.SEASON_TICKS || 600; });
    out.seasonRewardAtStart = raw.seasonRewardAtStart === true;
    out.seasonLengthsVersion = raw.seasonLengthsVersion === 1 && !!rawSeasonLengths ? 1 : 0;
    var repairedResources = [];
    function fixTable(obj, ref, repairKeys) {
      var o = {}, key;
      for (key in ref) {
        var v = obj ? obj[key] : undefined;
        if (repairKeys && obj && Object.prototype.hasOwnProperty.call(obj, key)
            && !(typeof v === 'number' && isFinite(v))) repairKeys.push(key);
        o[key] = (typeof v === 'number' && isFinite(v)) ? v : ref[key];
      }
      return o;
    }
    out.res = fixTable(raw.res, base.res, repairedResources);
    out.res.coreCharge = Math.max(0, Math.min(50000000, out.res.coreCharge || 0));
    /* 水体污染（2026-11-02）：老档没有这三个键 ⇒ 直接落 base 的 0；有值但不是有限数
     * （旧存档被外部改过 / JSON null）也一律回 0 —— pollution 会进面板与死亡几率，
     * NaN 会一路污染阶段判定（`NaN >= 1000` 恒 false，看起来像「污染系统坏了」）。 */
    function fixNonNeg(v) { return (typeof v === 'number' && isFinite(v) && v > 0) ? v : 0; }
    out.pollution = fixNonNeg(raw.pollution);
    out.pollutionGross = fixNonNeg(raw.pollutionGross);
    out.pollutionDeaths = Math.floor(fixNonNeg(raw.pollutionDeaths));
    /* 旧档破壳后可能已经点过「留在这一局」（broken 被复位）。壳厚为 0
     * 表示本周目已经破壳；补上一次性结算标记，避免读档后重复发轮回奖励。 */
    out.shellOpened = raw.shellOpened === true || (typeof raw.shell === 'number' && raw.shell <= 0);
    /* 旧版壳厚归零时已自动发放结算，因此旧存档归零状态视为已结算；新版本会显式保存 shellOpened。 */
    out.breakSettled = raw.breakSettled === true || (!Object.prototype.hasOwnProperty.call(raw, 'shellOpened') && typeof raw.shell === 'number' && raw.shell <= 0);
    var rawCraft = Array.isArray(raw.spacecraft) ? raw.spacecraft : [];
    out.spacecraft = [];
    var knownBodies = { europa: true, saturn: true };
    if (SB.STAR_MAP_BODIES) for (var bi = 0; bi < SB.STAR_MAP_BODIES.length; bi++)
      knownBodies[SB.STAR_MAP_BODIES[bi].id] = true;
    for (var sci = 0; sci < rawCraft.length && out.spacecraft.length < 200; sci++) {
      var craft = rawCraft[sci];
      if (!craft || typeof craft !== 'object') continue;
      if (craft.type !== 'satellite' && craft.type !== 'station') continue;
      if (!Object.prototype.hasOwnProperty.call(knownBodies, craft.body)) continue;
      if (typeof craft.id !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(craft.id)) continue;
      var normalizedCraft = { id: craft.id, type: craft.type, body: craft.body,
        name: typeof craft.name === 'string' ? craft.name.slice(0, 50) : '',
        launchedAt: typeof craft.launchedAt === 'number' && isFinite(craft.launchedAt) ? craft.launchedAt : 0 };
      if (Object.prototype.hasOwnProperty.call(craft, 'generatedName'))
        normalizedCraft.generatedName = craft.generatedName === true;
      out.spacecraft.push(normalizedCraft);
    }
    /* 这是一次性诊断信息，不参与游戏数据，也不落盘。
     * JSON.stringify(NaN) 会把 NaN 写成 null；读档保护只能把它回落到默认值 0，
     * 但玩家需要知道这是旧档损坏的结果，而不是资源产出逻辑主动清零。 */
    Object.defineProperty(out, '_repairedResources', {
      value: repairedResources,
      enumerable: false,
      configurable: true
    });
    out.lvl = fixTable(raw.lvl, base.lvl);
    /* 水体污染（2026-11-02）：奇观 costBuild 会扣轨道卫星等级 ⇒ 任何来源的负数/非数
     * 等级都要夹回 0。负等级会让 starRate 反向、costOf 算出负成本、lvlSum 类市政鼓舞缩水。
     * ⚠️ 必须放在 fixTable(raw.lvl) **之后**（那一步会重建 out.lvl）。 */
    for (var _lvKey in out.lvl) {
      var _lvVal = out.lvl[_lvKey];
      if (!(typeof _lvVal === 'number' && isFinite(_lvVal)) || _lvVal < 0) out.lvl[_lvKey] = 0;
    }
    out.terraVatStop = Math.max(0, Math.min(out.lvl.terra_vat || 0, Math.floor(Number(raw.terraVatStop) || 0)));
    /* 发射场各自保存帆/节点周期余数。旧版只有共用的 sunSailProc / dysonProc，
     * 将这份余数迁到首个已建发射场，避免升级后丢失已有进度或复制出多份进度。 */
    var _launchIds = [], _launchDefs = SB.BUILDINGS || [];
    for (var _li = 0; _li < _launchDefs.length; _li++)
      if (_launchDefs[_li].launchpad) _launchIds.push(_launchDefs[_li].id);
    if (!_launchIds.length) _launchIds = ['europa_launch', 'terra_launch', 'enceladus_launch'];
    var _legacyLaunchTarget = '';
    for (var _lt = 0; _lt < _launchIds.length; _lt++) {
      if ((out.lvl && out.lvl[_launchIds[_lt]]) > 0) { _legacyLaunchTarget = _launchIds[_lt]; break; }
    }
    if (!_legacyLaunchTarget) _legacyLaunchTarget = _launchIds[0] || '';
    var _rawLaunchProcs = raw.launchProcs && typeof raw.launchProcs === 'object' && !Array.isArray(raw.launchProcs)
      ? raw.launchProcs : null;
    out.launchProcs = {};
    for (var _li2 = 0; _li2 < _launchIds.length; _li2++) {
      var _launchId = _launchIds[_li2], _rawLaunchProc = _rawLaunchProcs && _rawLaunchProcs[_launchId];
      var _sailProc = _rawLaunchProc && typeof _rawLaunchProc.sail === 'number'
        && isFinite(_rawLaunchProc.sail) && _rawLaunchProc.sail >= 0
        ? _rawLaunchProc.sail
        : (!_rawLaunchProcs && _launchId === _legacyLaunchTarget
          && typeof raw.sunSailProc === 'number' && isFinite(raw.sunSailProc) ? Math.max(0, raw.sunSailProc) : 0);
      var _nodeProc = _rawLaunchProc && typeof _rawLaunchProc.node === 'number'
        && isFinite(_rawLaunchProc.node) && _rawLaunchProc.node >= 0
        ? _rawLaunchProc.node
        : (!_rawLaunchProcs && _launchId === _legacyLaunchTarget
          && typeof raw.dysonProc === 'number' && isFinite(raw.dysonProc) ? Math.max(0, raw.dysonProc) : 0);
      out.launchProcs[_launchId] = { sail: _sailProc, node: _nodeProc };
    }
    /* 发射场按场启停：老档缺少此字段时默认全开；非法值按各场等级夹回范围。 */
    var _rawLaunchStops = raw.launchStops && typeof raw.launchStops === 'object' && !Array.isArray(raw.launchStops)
      ? raw.launchStops : {};
    out.launchStops = {};
    for (var _lsi = 0; _lsi < _launchIds.length; _lsi++) {
      var _stopId = _launchIds[_lsi], _stopValue = _rawLaunchStops[_stopId];
      var _stopTotal = Math.max(0, Math.floor(out.lvl[_stopId] || 0));
      if (typeof _stopValue !== 'number' || !isFinite(_stopValue)) _stopValue = 0;
      out.launchStops[_stopId] = Math.max(0, Math.min(_stopTotal, Math.floor(_stopValue)));
    }
    /* 砂矿坑启停（2026-10-21）：保存停用数，与巢穴页其它可开关建筑一致。
     * 将上一版工坊控件保存的 autoDrillCount（运行数）换算为停用数，保留玩家已调好的数量；
     * 没有这个新字段/旧运行数时默认全开，因为旧 autoDrillOn 只控制自动化加成，不代表矿坑停产。 */
    var _pitTotal = Math.max(0, Math.floor(out.lvl.siltpit || 0));
    if (!(typeof raw.siltpitStop === 'number' && isFinite(raw.siltpitStop))) {
      var _oldActive = (raw.upgrades && raw.upgrades.upg_autodrill
        && typeof raw.autoDrillCount === 'number' && isFinite(raw.autoDrillCount))
        ? Math.max(0, Math.min(_pitTotal, Math.floor(raw.autoDrillCount))) : _pitTotal;
      out.siltpitStop = _pitTotal - _oldActive;
    }
    out.siltpitStop = Math.max(0, Math.min(_pitTotal, Math.floor(out.siltpitStop || 0)));
    /* 2026-10-26：未研究《自动化钻探》时巢穴面板不渲染砂矿坑开关（render-pane-village.js
     *   同判据）。旧 UI 允许无升级也停用；开关隐藏后这批存档会「被停产却无法恢复」——
     *   基础矿脉加成持续被扣、玩家既看不到入口也解不开。故无升级一律清零。 */
    if (!(out.upgrades && out.upgrades.upg_autodrill)) out.siltpitStop = 0;
    /* 工坊启停：新字段保存停用数。旧版工业机器人全局开关为 false 时迁成工坊全停，
     * 保持停机且不突然增加热液能消耗；旧版开启或尚无该开关时按正常建筑缺省全开。 */
    var _workshopTotal = Math.max(0, Math.floor(out.lvl.workshop || 0));
    if (!(typeof raw.workshopStop === 'number' && isFinite(raw.workshopStop))) {
      out.workshopStop = (raw.upgrades && raw.upgrades.upg_indrobot && raw.indRobotOn === false)
        ? _workshopTotal : 0;
    }
    out.workshopStop = Math.max(0, Math.min(_workshopTotal, Math.floor(out.workshopStop || 0)));
    /* 2026-10-26：未研究《工业机器人》时巢穴面板不渲染工坊开关（同砂矿坑口径）。
     *   旧 UI 下已停用的工坊数量清零，避免开关消失后工艺效率被永久扣减且无法恢复。 */
    if (!(out.upgrades && out.upgrades.upg_indrobot)) out.workshopStop = 0;
    /* 热泉炉「开几座」迁移（2026-09-30）：旧档只有布尔 `furnaceOn`（见 freshRun 那条注）。
     *   false ⇒ 全部停（停用数 = 当前等级）；true / 缺键 ⇒ 全开（0）。
     *   再夹到 [0, lv]：存了一个比等级还大的停用数时，运行座数会算成负数。
     *   ⚠️ 必须在 fixTable(raw.lvl) 之后——判据要用到迁移后的等级。 */
    if (raw.furnaceOn === false) out.furnaceStop = out.lvl.furnace || 0;
    if (!(typeof out.furnaceStop === 'number' && isFinite(out.furnaceStop))) out.furnaceStop = 0;
    out.furnaceStop = Math.max(0, Math.min(Math.floor(out.furnaceStop), out.lvl.furnace || 0));
    /* 热液汽轮机「开几座」迁移（2026-10-07）：与 furnaceStop 同口径——无旧档布尔，仅夹到 [0, lv]
     *   防存档里写入非法的超大停用数（运行座数会算成负数）。必须在 fixTable(raw.lvl) 之后。 */
    if (!(typeof out.turbineStop === 'number' && isFinite(out.turbineStop))) out.turbineStop = 0;
    out.turbineStop = Math.max(0, Math.min(Math.floor(out.turbineStop), out.lvl.hydroturbine || 0));
    /* 热液工坊「开几座」迁移（2026-10-07）：与 turbineStop 同口径——无旧档布尔，仅夹到 [0, lv]。 */
    if (!(typeof out.hydroshopStop === 'number' && isFinite(out.hydroshopStop))) out.hydroshopStop = 0;
    out.hydroshopStop = Math.max(0, Math.min(Math.floor(out.hydroshopStop), out.lvl.hydroshop || 0));
    /* ERA8：生物材料研究所启停数；老档缺省全开，非法 / 超等级值夹回有效区间。 */
    if (!(typeof out.biomatlabStop === 'number' && isFinite(out.biomatlabStop))) out.biomatlabStop = 0;
    out.biomatlabStop = Math.max(0, Math.min(Math.floor(out.biomatlabStop), out.lvl.biomatlab || 0));
    /* ERA8 B7：机器人分配池。老档（本字段加入前就建了 robotbay 的本局 / 读旧档）缺省 {}；
     * 否则 render-pane-folk 读 s.robotJobs[id] 会抛「Cannot read properties of undefined」⇒
     * 整页 renderAll 崩掉、族民页所有点击（人类＋/机器人＋/×N 步长）看起来全死。
     * 与 render-pane-folk 的 `var rjobs = s.robotJobs || {}` 读侧兜底同源：迁移补种子 + 渲染兜底双闸。 */
    if (!out.robotJobs || typeof out.robotJobs !== 'object') out.robotJobs = {};
    /* ⚠️ 城堡「真升级」老档迁移（2026-10-06）。
     *   背景：`castle` 建筑是 2026-09-30 起的误读实装（把「由议事厅升级而来」做成
     *   need:'hall' 前置 + 一座**独立**建筑），已于本轮从 BUILDINGS 删除。删掉之后
     *   `fixTable(raw.lvl, base.lvl)` 会**静默丢掉**存档里的 `lvl.castle`
     *   ——玩家在那座误造建筑上花掉的石头/珊瑚买来的等级会凭空消失。
     *   所以这里先把它并回 `lvl.hall`（城堡本就是议事厅的升级形态，等级理应归它）。
     *   ⚠️ 幂等：读一次之后存档里 castle=0，重复读档不会二次相加。 */
    var _legacyCastle = (raw.lvl && typeof raw.lvl.castle === 'number' && isFinite(raw.lvl.castle))
      ? Math.max(0, Math.floor(raw.lvl.castle)) : 0;
    if (_legacyCastle > 0) {
      out.lvl.hall = (out.lvl.hall || 0) + _legacyCastle;
      out.lvl.castle = 0;
    }
    out.jobs = fixTable(raw.jobs, base.jobs);
    var rawWar = raw.war && typeof raw.war === 'object' ? raw.war : {};
    out.war = Object.assign({}, base.war, rawWar);
    /* 传承（2026-11-11）：上面的 Object.assign 会把 rawWar.heritage 原样带出、零校验。
     * 脏档可注入任意 policy id / 任意 stage ⇒ 逐条按 68 张池白名单过滤 + clamp + 去重。 */
    var _rawH = rawWar.heritage && typeof rawWar.heritage === 'object' ? rawWar.heritage : {};
    var _hOK = !!(SB.heritage && typeof SB.heritage.isPoolCard === 'function'
      && typeof SB.heritage.policyById === 'function');
    var _validId = function (id) {
      if (typeof id !== 'string') return false;
      if (!_hOK) return true; /* 模块未加载时降级为只做结构校验，不因缺模块丢档 */
      var _p = SB.heritage.policyById(id);
      /* 天灾金卡（stage Ⅷ）来自 ERA9–11 窗，不在吞并池白名单里 ⇒ 两条都认。 */
      return !!( _p && (SB.heritage.isPoolCard(_p)
        || (SB.heritage.isCrisisPoolCard && SB.heritage.isCrisisPoolCard(_p))));
    };
    var _hOwned = [], _hSeen = {};
    if (Array.isArray(_rawH.owned)) {
      for (var _hi = 0; _hi < _rawH.owned.length; _hi++) {
        var _hr = _rawH.owned[_hi], _hid = typeof _hr === 'string' ? _hr : (_hr && _hr.id);
        if (!_validId(_hid) || _hSeen[_hid]) continue;
        _hSeen[_hid] = true;
        var _hst = _hr && typeof _hr.stage === 'number' && isFinite(_hr.stage)
          ? Math.max(1, Math.min(8, Math.floor(_hr.stage))) : Math.min(8, _hi + 1);
        var _hrec = { id: _hid, stage: _hst };
        if (_hr && _hr.gold === true) _hrec.gold = true;
        _hOwned.push(_hrec);
      }
    }
    var _hPending = [];
    if (Array.isArray(_rawH.pending)) {
      for (var _hj = 0; _hj < _rawH.pending.length; _hj++) {
        var _hd = _rawH.pending[_hj];
        if (!_hd || !Array.isArray(_hd.options)) continue;
        var _hOpts = [], _hOptSeen = {};
        for (var _hk = 0; _hk < _hd.options.length; _hk++) {
          var _oid = _hd.options[_hk];
          if (!_validId(_oid) || _hOptSeen[_oid] || _hSeen[_oid]) continue;
          _hOptSeen[_oid] = true; _hOpts.push(_oid);
        }
        if (!_hOpts.length) continue;
        var _hdst = typeof _hd.stage === 'number' && isFinite(_hd.stage)
          ? Math.max(1, Math.min(8, Math.floor(_hd.stage))) : Math.min(8, _hPending.length + 1);
        var _hpend = { stage: _hdst, options: _hOpts };
        if (_hd.gold === true) _hpend.gold = true;
        _hPending.push(_hpend);
        for (var _hq = 0; _hq < _hOpts.length; _hq++) _hSeen[_hOpts[_hq]] = true;
      }
    }
    out.war.heritage = { owned: _hOwned, pending: _hPending };
    out.war.power = typeof rawWar.power === 'number' && isFinite(rawWar.power)
      ? Math.max(0, rawWar.power) : base.war.power;
    out.war.popCap = typeof rawWar.popCap === 'number' && isFinite(rawWar.popCap)
      ? Math.max(0, rawWar.popCap) : base.war.popCap;
    out.war.campaignStage = typeof rawWar.campaignStage === 'number' && isFinite(rawWar.campaignStage)
      ? Math.max(0, Math.min(7, Math.floor(rawWar.campaignStage))) : base.war.campaignStage;
    out.war.tradeRouteLevel = typeof rawWar.tradeRouteLevel === 'number' && isFinite(rawWar.tradeRouteLevel)
      ? Math.max(0, Math.min(3, Math.floor(rawWar.tradeRouteLevel))) : base.war.tradeRouteLevel;
    out.war.invasionThreat = typeof rawWar.invasionThreat === 'number' && isFinite(rawWar.invasionThreat)
      ? Math.max(0, Math.min(1800, rawWar.invasionThreat)) : base.war.invasionThreat;
    out.war.invasionCooldown = typeof rawWar.invasionCooldown === 'number' && isFinite(rawWar.invasionCooldown)
      ? Math.max(0, Math.min(1800, rawWar.invasionCooldown)) : base.war.invasionCooldown;
    out.war.invasionWarning = typeof rawWar.invasionWarning === 'number' && isFinite(rawWar.invasionWarning)
      ? Math.max(0, Math.min(300, rawWar.invasionWarning)) : base.war.invasionWarning;
    out.war.invasionWarningPending = rawWar.invasionWarningPending === true;
    out.war.offlineInvasionResolved = rawWar.offlineInvasionResolved === true;
    out.war.invasionReports = [];
    if (Array.isArray(rawWar.invasionReports)) for (var reportIndex = 0; reportIndex < Math.min(rawWar.invasionReports.length, 1); reportIndex++) {
      var rawReport = rawWar.invasionReports[reportIndex];
      if (!rawReport || (rawReport.type !== 'repelled' && rawReport.type !== 'success')) continue;
      var report = {
        type: rawReport.type,
        enemyNameKey: typeof rawReport.enemyNameKey === 'string' ? rawReport.enemyNameKey : '',
        enemySuccessPercent: typeof rawReport.enemySuccessPercent === 'number' && isFinite(rawReport.enemySuccessPercent)
          ? Math.max(0, Math.min(80, rawReport.enemySuccessPercent)) : 0
      };
      report.crisis = rawReport.crisis === true;
      if (report.type === 'repelled') {
        report.scaleLoss = typeof rawReport.scaleLoss === 'number' && isFinite(rawReport.scaleLoss)
          ? Math.max(0, rawReport.scaleLoss) : 0;
      } else {
        report.scaleLoss = typeof rawReport.scaleLoss === 'number' && isFinite(rawReport.scaleLoss)
          ? Math.max(0, rawReport.scaleLoss) : 0;
        var rawPenalty = rawReport.penalty && typeof rawReport.penalty === 'object' ? rawReport.penalty : {};
        if (rawPenalty.kind === 'material') report.penalty = {
          kind: 'material', resourceId: typeof rawPenalty.resourceId === 'string' ? rawPenalty.resourceId : '',
          amount: typeof rawPenalty.amount === 'number' && isFinite(rawPenalty.amount) ? Math.max(0, rawPenalty.amount) : 0
        };
        else if (rawPenalty.kind === 'population') report.penalty = {
          kind: 'population', amount: typeof rawPenalty.amount === 'number' && isFinite(rawPenalty.amount)
            ? Math.max(0, Math.floor(rawPenalty.amount)) : 0
        };
        else if (rawPenalty.kind === 'building') report.penalty = {
          kind: 'building', buildingId: typeof rawPenalty.buildingId === 'string' ? rawPenalty.buildingId : ''
        };
        else report.penalty = { kind: 'none' };
      }
      out.war.invasionReports.push(report);
    }
    out.war.enemies = {};
    var rawEnemies = rawWar.enemies && typeof rawWar.enemies === 'object' && !Array.isArray(rawWar.enemies) ? rawWar.enemies : {};
    for (var enemyId in rawEnemies) if (Object.prototype.hasOwnProperty.call(rawEnemies, enemyId)) {
      var rawEnemy = rawEnemies[enemyId];
      if (!rawEnemy || typeof rawEnemy !== 'object') continue;
      var enemyBaseScale = typeof rawEnemy.baseScale === 'number' && isFinite(rawEnemy.baseScale) ? Math.max(0, rawEnemy.baseScale) : 0;
      if (!(enemyBaseScale > 0)) continue;
      var faithReduction = typeof rawEnemy.faithReduction === 'number' && isFinite(rawEnemy.faithReduction)
        ? Math.max(0, Math.min(0.30, rawEnemy.faithReduction)) : 0;
      var cultureReduction = typeof rawEnemy.cultureReduction === 'number' && isFinite(rawEnemy.cultureReduction)
        ? Math.max(0, Math.min(0.30, rawEnemy.cultureReduction)) : 0;
      var enemyMaxScale = enemyBaseScale * Math.max(0.40, 1 - faithReduction - cultureReduction);
      var rawPopCapPool = typeof rawEnemy.popCapPool === 'number' && isFinite(rawEnemy.popCapPool) ? Math.max(0, rawEnemy.popCapPool) : 0;
      var rawPopCapClaimed = typeof rawEnemy.popCapClaimed === 'number' && isFinite(rawEnemy.popCapClaimed) ? Math.max(0, rawEnemy.popCapClaimed) : 0;
      out.war.enemies[enemyId] = {
        id: typeof rawEnemy.id === 'string' ? rawEnemy.id : enemyId,
        nameKey: typeof rawEnemy.nameKey === 'string' ? rawEnemy.nameKey : 'enemy.' + enemyId + '.name',
        stage: typeof rawEnemy.stage === 'number' && isFinite(rawEnemy.stage) ? Math.max(1, Math.min(7, Math.floor(rawEnemy.stage))) : 1,
        baseScale: enemyBaseScale,
        currentScale: typeof rawEnemy.currentScale === 'number' && isFinite(rawEnemy.currentScale)
          ? Math.max(0, Math.min(enemyMaxScale, rawEnemy.currentScale)) : enemyMaxScale,
        faithReduction: faithReduction,
        cultureReduction: cultureReduction,
        faithActions: typeof rawEnemy.faithActions === 'number' && isFinite(rawEnemy.faithActions) ? Math.max(0, Math.floor(rawEnemy.faithActions)) : 0,
        cultureActions: typeof rawEnemy.cultureActions === 'number' && isFinite(rawEnemy.cultureActions) ? Math.max(0, Math.floor(rawEnemy.cultureActions)) : 0,
        popCapPool: rawPopCapPool,
        popCapClaimed: Math.min(rawPopCapPool, rawPopCapClaimed),
        status: rawEnemy.status === 'annexed' ? 'annexed' : 'active'
      };
    }
    /* 市政台账加固。⚠️ 这里**不能**用上面的 fixTable：那是按 `ref` 的键遍历的，
     *    而 base.civics 是空表 `{}` ⇒ 遍历出空对象 ⇒ **所有已完成的市政被清空**，
     *    症状是「刷新之后市政树重置了，政体却还在」（政体/政策卡是标量、走的是
     *    上面 173-174 行的直接拷贝，只有这张表整张没了）。2026-09-27 实证复现。
     *   ⇒ 正确做法 = 按**数据定义**（SB.CIVICS）逐个 id 取，缺的补 false。
     *   ⚠️ 顺带兜住「存档里有、数据里已删」的 id：它照原样留下，而不是被静默丢弃
     *    ——那种 id 只影响一次读档，丢掉它换不回任何好处，反而让「存档凭空少东西」。 */
    out.civics = {};
    var rawCivics = (raw.civics && typeof raw.civics === 'object') ? raw.civics : {};
    if (SB.CIVICS && typeof SB.CIVICS.forEach === 'function') {
      /* ⚠️ 值统一归一成布尔：`!!`（且只认**真值**）。
       *    早期 civics.research 写的是 `1`，而这里是 `true` —— 同一个存档里两种值都可能
       *    存在（`if (s.civics[id])` 都算已完，但 `=== 1` / `=== true` 这种逐个比对就会
       *    一半错一半对）。归一之后读回的值域只有一种，别处不必猜。 */
      SB.CIVICS.forEach(function (c) { out.civics[c.id] = !!rawCivics[c.id]; });
    } else {
      out.civics = Object.assign({}, rawCivics);
    }
    for (k in rawCivics) if (!(k in out.civics)) out.civics[k] = !!rawCivics[k];
    /* 政体采用台账：旧档将当前政体视为已采用，避免切走后重复享受免费；
     * 其它政体仍可各自享受首次采用免费。 */
    out.govAdopted = {};
    var rawGovAdopted = (raw.govAdopted && typeof raw.govAdopted === 'object') ? raw.govAdopted : {};
    var _GL = SB.GOVS || [];
    for (var _gi = 0; _gi < _GL.length; _gi++) {
      var _gid = _GL[_gi].id;
      out.govAdopted[_gid] = !!rawGovAdopted[_gid];
    }
    if (out.gov && out.govAdopted[out.gov] !== undefined) out.govAdopted[out.gov] = true;
    /* 奇观买断表加固，口径与上面 civics 那条同源：
     *   ⚠️ 不能用 fixTable(raw.wonders, base.wonders) —— base.wonders 是空表 `{}`，
     *      按 ref 遍历会得出空对象，**所有已建成的奇观被清空**。
     *   按数据定义 SB.WONDERS 逐个 id 取，缺的补 false；存档里多出来的（数据已删的）原样保留。 */
    out.wonders = {};
    var rawWonders = (raw.wonders && typeof raw.wonders === 'object') ? raw.wonders : {};
    var _WL = (SB.WONDERS && SB.WONDERS.length) || [];
    for (var _wi = 0; _wi < _WL; _wi++) out.wonders[SB.WONDERS[_wi].id] = !!rawWonders[SB.WONDERS[_wi].id];
    for (k in rawWonders) if (!(k in out.wonders)) out.wonders[k] = !!rawWonders[k];
    /* 工艺升级项买断表（2026-09-28），与上面 wonders 同口径：
     *   ⚠️ 老档根本没有这个键 —— 但这里不必按 SB.UPGRADES 逐个 id 取（upgrades 只装
     *      「已装」而不表达顺序，且按数据定义逐个取也 OK）：上面那段 `for (k in base)` 的
     *      拷贝已经把 freshRun 的 `{}` 带了过来，缺键的存档落在这里 ⇒ 按没装处理。
     *      需要防御的是另一头：存档里若带了**非对象**的值（旧版本或手工改档），
     *      `s.upgrades[id]` 会读出字符串/数字 ⇒ capOf 里 `matCap * capMul` 变 NaN
     *      ⇒ 整条资源线容量 NaN ⇒ 玩家什么都攒不了。所以非对象一律退回空表。 */
    out.upgrades = (raw.upgrades && typeof raw.upgrades === 'object')
      ? Object.assign({}, raw.upgrades) : (out.upgrades || {});
    /* 工坊自动制作槽：数组逐槽，元素是 null 或 `{id, pct}` / `{id, batch}`。
     *   老档没有这个键 ⇒ freshRun 的 `[]` 已由上面 `for (k in base)` 带过来，不必补默认值；
     *   要防的是另一头：存档里塞了**非数组**或被手改成怪值 ⇒ workshop.autoTick 读到无效档位，
     *   不报错、只是那个槽永远不造（又一条静默断链）。
     *   ⇒ 非数组一律退回空表；元素逐个校验：id 必须是 CRAFTS 里真有的配方、
     *     pct 必须是配置中的比例档位；batch 必须是正安全整数，否则该槽作废。 */
    out.autoSlots = [];
    var _rawSlots = Array.isArray(raw.autoSlots) ? raw.autoSlots : null;
    if (_rawSlots) {
      var _CL = SB.CRAFTS || [], _PL = (SB.CFG && SB.CFG.AUTO && SB.CFG.AUTO.PCTS) || [0.25, 0.5, 0.75, 1];
      var _BMAX = (SB.CFG && SB.CFG.AUTO && SB.CFG.AUTO.BATCH_MAX) || 9007199254740991;
      for (var _ai = 0; _ai < _rawSlots.length; _ai++) {
        var _sl = _rawSlots[_ai];
        if (!_sl || typeof _sl !== 'object') continue;
        var _hit = false, _pi;
        for (_pi = 0; _pi < _CL.length; _pi++) if (_CL[_pi].id === _sl.id) _hit = true;
        if (!_hit) continue;
        var _pOk = false;
        for (_pi = 0; _pi < _PL.length; _pi++) if (_PL[_pi] === _sl.pct) _pOk = true;
        var _bOk = isFinite(_sl.batch) && Math.floor(_sl.batch) === _sl.batch && _sl.batch >= 1 && _sl.batch <= _BMAX;
        if (!_pOk && !_bOk) continue;
        var _cleanSlot = { id: _sl.id };
        if (_pOk) _cleanSlot.pct = _sl.pct;   // 旧档 pct 槽仍兼容；含无上限原料的旧档改按默认批次运行
        if (_bOk) _cleanSlot.batch = _sl.batch;
        out.autoSlots.push(_cleanSlot);
      }
    }
    out.perk = Object.assign(emptyPerks(), (raw.perk && typeof raw.perk === 'object') ? raw.perk : {});
    /* 老档科技名 → 新树 id。2026-09-25 之前只有 8 项平铺科技（calendar/heat/bonework/
     * smelt/pick/ignition/dive/siegeT），不做映射的话玩家研究过的科技会凭空消失、
     * 破壳系数凭空掉一截，看起来像「存档坏了」。映射完再按新树过滤一遍：
     * 指向新树里不存在的 id 直接丢弃，不把垃圾带进运行状态。 */
    out.techs = {};
    var rawTechs = (raw.techs && typeof raw.techs === 'object') ? raw.techs : {};
    var legacy = SB.LEGACY_MAP || {};
    // 预建「当前仍存活的科技 id」集合，用于下文绕过 legacy 映射：
    // 否则会出现 siegeT（攻城学，现纪元三存活 id）被 legacy 误迁成 skydrill（天穹钻机），
    // 读档后攻城学变回未研究、红点重亮、玩家重复研究（客户反馈 2026-11-12）。
    var _curTechIds = {};
    if (SB.TECHS) for (var _cti = 0; _cti < SB.TECHS.length; _cti++) _curTechIds[SB.TECHS[_cti].id] = true;
    for (k in rawTechs) {
      if (!rawTechs[k]) continue;
      // 当前存活 id 不被 legacy 迁走；只有真正已删除的旧 id 才走映射。
      var nid = _curTechIds[k] ? k : (legacy[k] || k);
      var hit = false, _tdef = null;
      if (SB.TECHS) {
        for (var ti = 0; ti < SB.TECHS.length; ti++)
          if (SB.TECHS[ti].id === nid) { hit = true; _tdef = SB.TECHS[ti]; break; }
        if (!hit) continue;
      }
      /* ⚠️ legacy 映射不得折算成带严格门禁的节点（2026-11-14 修「天穹钻机凭空已掌握」）。
       * 这条路径只写 `techs[nid] = true`，**不经过 canStudy** ⇒ 只要目标带 reqs 或尤里卡
       * 条件，就等于一次绕过纪元 / 尤里卡 / 前置 / 成本四道门白送一个关键节点。
       * 旧 id 没有等价物就该按丢弃处理（同 ignition / heat / pick 口径，见 techs.js 注释）。
       * 当前存活 id（_curTechIds 直过）不受影响，守卫只管真正走 legacy 的那一条路。 */
      if (!_curTechIds[k] && legacy[k] && _tdef &&
          ((_tdef.reqs && _tdef.reqs.length) ||
           (_tdef.cond && _tdef.cond.t && _tdef.cond.t !== 'default' && _tdef.cond.t !== 'always'))) continue;
      out.techs[nid] = true;
    }
    var rawCrisis = raw.crisis && typeof raw.crisis === 'object' && !Array.isArray(raw.crisis) ? raw.crisis : null;
    var crisisIds = { horde: true, machine: true, voidwalker: true };
    var crisisBaseScale = SB.war && Number(SB.war.CRISIS_BASE_SCALE) > 0
      ? Number(SB.war.CRISIS_BASE_SCALE) : 234375000;
    if (rawCrisis && crisisIds[rawCrisis.id] && out.techs.beyond_veil) {
      var crisisDefeated = rawCrisis.defeated === true;
      var crisisScale = typeof rawCrisis.currentScale === 'number' && isFinite(rawCrisis.currentScale)
        ? Math.max(0, Math.min(crisisBaseScale, rawCrisis.currentScale)) : crisisBaseScale;
      out.crisis = {
        id: rawCrisis.id,
        currentScale: crisisDefeated ? 0 : crisisScale,
        defeated: crisisDefeated || crisisScale <= 0,
        storySeen: rawCrisis.storySeen === true,
        attackTimerInitialized: rawCrisis.attackTimerInitialized === true,
        /* 老档已击退但没这个字段 ⇒ 视为已发过，不补发（避免旧玩家读档突然多一张金卡）。 */
        rewardGiven: rawCrisis.rewardGiven === true || crisisDefeated || crisisScale <= 0
      };
    } else out.crisis = null;
    out.techLv = {};
    var rawTechLv = raw.techLv && typeof raw.techLv === 'object' && !Array.isArray(raw.techLv) ? raw.techLv : {};
    for (var tlId in out.techs) {
      var techDef = null;
      for (var tli = 0; SB.TECHS && tli < SB.TECHS.length; tli++) if (SB.TECHS[tli].id === tlId) { techDef = SB.TECHS[tli]; break; }
      var maxTechLv = techDef && techDef.maxLevel > 0 ? techDef.maxLevel : 1;
      var savedLv = rawTechLv[tlId];
      out.techLv[tlId] = typeof savedLv === 'number' && isFinite(savedLv)
        ? Math.max(1, Math.min(maxTechLv, Math.floor(savedLv))) : 1;
    }
    out.techVer = (out.techVer | 0) + 1;   // ⚠️ tech.mul 缓存契约（迁移写入 s.techs 后失效旧缓存）
    /* 政策卡槽升维（2026-09-29）：s.card 单值 → s.cards 数组。
     * ⚠️ 老档只有 `card`（单值）⇒ 迁成 `cards: [card]`（装在第 0 号槽）。
     *    新档直接有 `cards` ⇒ 原样保留。两者都没有 ⇒ 空数组。
     *    s.card 保留为第 0 号槽镜像（与 freshRun 默认一致），方便旧代码读。 */
    if (Array.isArray(raw.cards)) out.cards = raw.cards.map(function (x) { return x || null; });
    else if (raw.card) out.cards = [raw.card];
    else out.cards = [];
    /* 迁移旧存档中的退役卡：新卡说明「取代」但旧档可能仍把两张都留在槽里。
     * 保留槽位索引、只把失效卡清空；效果层也会检查 cardOwned 作第二道防线。 */
    var _policies = SB.POLICIES || [], _pi, _pci;
    for (_pi = 0; _pi < out.cards.length; _pi++) {
      if (!out.cards[_pi]) continue;
      /* 2026-11-25 验收 PR#1：安那其挑战禁止的卡若已在槽里，读档时一并卸下。
       * 卡的所有权记在 out.civics，这里只清槽位表，卡还在卡池可重新装备。 */
      if (SB.civic && SB.civic.cardBlockedByChallenge && SB.civic.cardBlockedByChallenge(out, out.cards[_pi])) {
        out.cards[_pi] = null;
        continue;
      }
      for (_pci = 0; _pci < _policies.length; _pci++) {
        var _policy = _policies[_pci];
        if (_policy.id === out.cards[_pi] && _policy.retiredBy && out.civics[_policy.retiredBy]) {
          out.cards[_pi] = null;
          break;
        }
      }
    }
    out.card = out.cards[0] || null;
    /* 宗教名（2026-09-29）：老档没有这个字段 ⇒ 迁成 ''（未命名）。新档原样保留。 */
    out.religionName = (typeof raw.religionName === 'string') ? raw.religionName : '';
    /* 2026-11-20 修（用户反馈·坏档卡死）：坏档装着「轮回之终末」却没起名 —— 显示层是「虚境」，
     *   权威态 s.religionName 仍是 '' ⇒ 《归正会》鼓舞永不激活、市政树卡死，轮回系统也永不解锁，
     *   而改名框已被这张卡锁死，玩家无法自救。卡在即立教：读档时补写锚定名。
     *   ⚠️ 只补「装了这张卡且名字为空」这一种情况；无卡的普通老档仍保持 ''（e2e civics 钉此口径）。
     *   字符串与 civics.js 的 VOID_FAITH_NAME 保持一致（跨文件无共享常量，改一处须两处同改）。 */
    if (!(out.religionName || '').trim() && out.cards.indexOf('card_cycle_terminus') >= 0)
      out.religionName = '虚境';
    /* 聚落名（2026-10-17）：老档没有这个字段 ⇒ 迁成 ''（未起名；ERA6+ 沿用「渊海之国」兜底）。
     * 新档原样保留。本轮回有效，轮回 doBreak 后由 state.js 重置为 ''。 */
    out.habitatName = (typeof raw.habitatName === 'string') ? raw.habitatName : '';
    /* 老档没有「科技面板开门」这个机制，玩家的科技页一直是开着的。
     * 于是这里把**缺字段的老档**记账为「弹窗已播」，不回去播一次结绳叙事——
     * 那句话的语境是「第一次知道有今天和明天」，对玩了几小时的老档是废话。
     * ⚠️ 面板开不开仍然由 tech.panelOpen 派生（读结绳的 cond），这里不存那个状态。
     * ⚠️ 必须与下面 civic/faith/workshop/wonder 四个旗同口径：仅当 raw 里**缺**
     *    这个字段（= 真正的老档）才强制 true；现代存档已经正常持久化过 techPopup，
     *    必须保留它自己的值——否则任何一次读档都会把 techPopup 锁成 true，
     *    新玩家重载后永远看不到科技介绍弹窗（实测症状：本地 developed 档
     *    techPopup=true 且 panelOpen=true 却不弹，根因在此）。 */
    if (!Object.prototype.hasOwnProperty.call(raw, 'techPopup'))
      out.techPopup = true;
    /* 其余页签的叙事弹窗也是新加的：老档若已经跨过对应门槛，就视为已经见过，
     * 不把一段「首次发现」的文案倒灌给已经玩过的存档。新档 / 新代码产生的字段
     * 已经在 base 里存在，只有字段缺失时才走这里的兼容判定。 */
    if (!Object.prototype.hasOwnProperty.call(raw, 'civicPopup'))
      out.civicPopup = !!(raw.lvl && raw.lvl.hall > 0);
    if (!Object.prototype.hasOwnProperty.call(raw, 'faithPopup'))
      out.faithPopup = !!(raw.civics && raw.civics.theology);
    if (!Object.prototype.hasOwnProperty.call(raw, 'workshopPopup'))
      out.workshopPopup = !!(raw.lvl && raw.lvl.workshop > 0);
    if (!Object.prototype.hasOwnProperty.call(raw, 'wonderPopup'))
      out.wonderPopup = !!(raw.techs && raw.techs.masonry);
    /* 外交页（2026-11-11）：战争系统是新上线的，老档即使早已研究《导航》也从没见过
     * 这个页签，故此处**不套用**上面「已跨过门槛 ⇒ 视为已见过」的惯例：缺字段一律
     * 置 false，让已跨门的老档在下次 tick 补播一次开门叙事（产品决策 B）。
     * 未跨过门的存档由 maybeDiplomacyPopup 自身的门挡住，等真正解锁时才播。 */
    if (!Object.prototype.hasOwnProperty.call(raw, 'diplomacyPopup'))
      out.diplomacyPopup = false;

    /* ⚠️ 上限必须跟着 ERAS 走（2026-11-03 修）：原先写死 `Math.min(7, …)`，而现在是 10 个纪元
     *   ⇒ 读一张 era 9 的档，纪元被夹回 7，随后靠 advanceEra 两拍「7→8→9」自己爬回来。
     *   爬得回来是因为旧纪元的 key 早已全清，但这中间会重跑两次 revealEra(8)/(9)，
     *   且凡是「把 s.era 当作已到达之地」的判据（科技门、AI 的 era 过滤）都会短暂看错。 */
    var _eraMax = (SB.ERAS && SB.ERAS.length) ? SB.ERAS.length : 11;
    out.era = (typeof raw.era === 'number' && isFinite(raw.era))
      ? Math.max(1, Math.min(_eraMax, Math.floor(raw.era))) : 1;
    /* ⚠️ 尤里卡一律重来：老档根本没有这个字段，而它记录的是「这些条件当时达成了」。
     * 保留一个空壳会让 UI 声称「已揭示」却没揭示。下一 tick 的 discover() 会
     * 按当前真实状态补上，玩家看到的是同一批条件被重新点亮一次。 */
    out.eureka = {};
    /* 达成台账只做类型收口，**不按 eureka 回填**：老档的 eureka 是被 revealEra 整批
     * 刷真的，拿它当「达成过」正是用户指出的那个 bug（条件 0/60、内容却亮着）。
     * 留空之后由 discover() 按真实条件补记，补不上的就该是「未揭露」。 */
    out.eurekaMet = (raw.eurekaMet && typeof raw.eurekaMet === 'object') ? raw.eurekaMet : {};
    /* 补揭示当前纪元。eureka 被清空重来是刻意的（见上面那段注释），
     * 但清空之后若不让当前纪元的节点转可见，回到纪元三的存档打开面板就是一页问号，
     * 玩家会以为存档把科技吃了。条件已达成的不受影响——下一点滴的 discover() 会照常处理。 */
    if (SB.tech && SB.tech.revealEra) SB.tech.revealEra(out, out.era, true);
    out.got = {};
    for (var gk in base.got) {
      out.got[gk] = (raw.got && typeof raw.got[gk] === 'number' && isFinite(raw.got[gk]))
        ? raw.got[gk] : 0;
    }

    /* seen 只收建筑表里真实存在的 id，且值必须是真值——存档手改也进不了坏状态。 */
    out.seen = {};
    for (var si = 0; si < SB.BUILDINGS.length; si++) {
      var bid = SB.BUILDINGS[si].id;
      if (raw.seen && raw.seen[bid]) out.seen[bid] = 1;
    }
    if (out.chrono && ((out.chrono.disabledCount || 0) + (out.chrono.reactivatedCount || 0) > 0))
      out.seen.chrono_house = 1;
    var nums = ['t', 'wallT', 'shell', 'iceShell', 'baseShell', 'pop', 'peak', 'coldTicks',
      'deaths', 'frostDeaths', 'famineDeaths', 'famine', 'happy'];
    for (var i = 0; i < nums.length; i++) {
      var v2 = out[nums[i]];
      if (typeof v2 !== 'number' || !isFinite(v2)) out[nums[i]] = base[nums[i]];
    }

    /* 人口只能按完整个体计数。旧版「公摊面积」给住房上限 +0.5/级，tick 曾把人口
     * 直接钳到这个小数上限，老档因此可能存有 136.5 这类 pop / peak；升级时向上取整，
     * 再遵守当前住房/挑战上限，避免旧存档继续显示小数或越过硬上限。 */
    out.pop = Math.ceil(Math.max(0, out.pop));
    out.peak = Math.ceil(Math.max(0, out.peak));
    if (SB.economy && SB.economy.popCap) out.pop = Math.min(out.pop, SB.economy.popCap(out));
    out.peak = Math.max(out.peak, out.pop);

    /* 人类职业人数也必须是整数，否则 folk.idle = pop - sum(jobs) 会把旧档中的半个人
     * 显示成「闲置 22.5」。旧版自动分配曾留下小数岗位；先四舍五入各职业，再按最终人口
     * 回收超额岗位。仍从尾部职业往前回收，优先保住采集者等早期关键职业。 */
    var _jids = (SB.JOBS || []).map(function (j) { return j.id; });
    var _ji, _jid, _jv, _jcut, _jsum = 0, _jover;
    for (_ji = 0; _ji < _jids.length; _ji++) {
      _jid = _jids[_ji];
      out.jobs[_jid] = Math.max(0, Math.round(out.jobs[_jid] || 0));
      _jsum += out.jobs[_jid];
    }
    _jover = _jsum - out.pop;
    for (_ji = _jids.length - 1; _ji >= 0 && _jover > 0; _ji--) {
      _jid = _jids[_ji]; _jv = out.jobs[_jid] || 0;
      _jcut = Math.min(_jv, _jover);
      out.jobs[_jid] = _jv - _jcut; _jover -= _jcut;
    }

    /* ⚠️⚠️ 壳厚版本迁移（2026-10-07 用户把 ICE_SHELL 从 100000 拍到 500000 时补上）
     * 【为什么必须在这里补，否则改壳厚等于只对新人生效】
     *   上面那段 nums 循环只校验「是不是数字」，**不重算**。而 `game.resumeRun(saved)`
     *   是**无条件拿存档当本局**的 —— 于是任何改配置前创建的存档，会永远跑在旧厚度上
     *   （实测：CFG 已是 500000，但老档 run() 读出来仍是 iceShell=100000 / shell=25000，
     *   上屏显示「25000 / 100000（25.0%）」，看起来像改动没生效）。
     * 【判据：用存档里的 baseShell 当版本戳】
     *   baseShell 是「这局开始时的总厚」，不随破壳进度变化 ⇒ 它与当前 CFG.ICE_SHELL
     *   不等，就说明这份存档是**另一个厚度版本**留下的。相等则原样放过（幂等，
     *   反复迁移不会把壳越翻越厚）。
     * 【等比重算，不是直接赋值】
     *   直接赋 iceShell = 新值会把「已经凿到 25%」的进度重置成满壳 = 白送进度；
     *   按 shell/iceShell 的比例缩放，玩家看到的剩余百分比不变，只是分母变大。
     *   另有 perk.thin（冰壳永久削弱，线性 −10%/级）：它已经体现在存档的 iceShell 里，
     *   所以按比例缩放天然继承，不重复乘。 */
    var curBase = SB.CFG.ICE_SHELL;
    if (typeof out.baseShell === 'number' && out.baseShell > 0 && out.baseShell !== curBase) {
      var keepRatio = out.iceShell > 0 ? out.shell / out.iceShell : 1;
      if (!(keepRatio >= 0 && keepRatio <= 1)) keepRatio = 1;   // 存档被手改成越界值时按满壳处理
      out.baseShell = curBase;
      out.iceShell = SB.challenges && SB.challenges.shellTarget
        ? SB.challenges.shellTarget(out)
        : Math.round(curBase * Math.max(0.1, 1 - 0.1 * ((out.perk && out.perk.thin) || 0)));
      out.shell = Math.round(out.iceShell * keepRatio);
    }
    /* ⚠️ 薄壳口径纠正（2026-11-01）：perk.thin 由「复利 0.9^thin」改成「线性 1−0.1×thin」。
     * 【为什么上面那段救不到这批老档】上面只在 `baseShell ≠ CFG.ICE_SHELL` 时跑，而这些档案的
     *   baseShell 早就等于 500000 了 ⇒ 本函数对「同厚度版本」的存档只校验不重算，光改公式
     *   对他们一律无效（实测：iceShell 会一直是 405000 = 0.9²，玩家看到 −19%）。
     * 【判据：值指纹，不用新增存档字段】本档 iceShell 恰等于旧复利值、且两式不等
     *   ⇒ 这份存档就是旧口径算出来的。`migrateRun` 走 `if (k in base)` 白名单，
     *   新增字段必须在 freshRun 里加才保留得下来，所以这里刻意不加版本戳。
     * 【幂等】纠正后 iceShell 变成线性值，重跑不再命中；thin=0/1 时两式本来就相等
     *   （1.0 / 0.9），天然跳过。 */
    var _thinLv = (out.perk && out.perk.thin) || 0;
    if (_thinLv > 0) {
      var _challengeShellMul = SB.challenges && SB.challenges.shellMultiplier ? SB.challenges.shellMultiplier(out) : 1;
      var _shellComp = Math.round(curBase * Math.pow(0.9, _thinLv) * _challengeShellMul);
      var _shellLin = SB.challenges && SB.challenges.shellTarget
        ? SB.challenges.shellTarget(out)
        : Math.round(curBase * Math.max(0.1, 1 - 0.1 * _thinLv));
      if (out.iceShell === _shellComp && _shellComp !== _shellLin) {
        var _ratio2 = out.iceShell > 0 ? out.shell / out.iceShell : 1;
        if (!(_ratio2 >= 0 && _ratio2 <= 1)) _ratio2 = 1;
        out.iceShell = _shellLin;
        out.baseShell = curBase;          // 与上面那段同一条不变式：baseShell 必须等于当前厚度版本
        out.shell = Math.round(out.iceShell * _ratio2);
      }
    }
    /* G.E.E.K 运行态（ERA9）：与 res/lvl 不同，它是「我新代码整对象写」的字段，但为前向兼容
     * （将来给 geek 加新旗时，旧档只存了老旗会丢失新旗默认值），做一层按 key 的浅合并而非
     * 整对象覆盖——否则 raw.geek={enceladusDone:true} 会把 geekOn 等默认冲没
     * （开关位丢失 = 玩家重进游戏发现 G.E.E.K 自己停了）。布尔旗严格按布尔收口，数值非负有限。
     * ⚠️ 2026-10-31 起 `costOffset` 已从 base.geek 移除，下面按 `_gb` 的键遍历 ⇒ 旧档该键被**丢弃**。
     *    这是有意的：造价偏移改由 enceladusDone/terraDone 推导（economy.costOf），
     *    继续读存档里的旧值会让「改分档表」对老玩家一律无效（本函数只校验不重算）。 */
    var rawGeek = (raw.geek && typeof raw.geek === 'object') ? raw.geek : {};
    /* 旧档兼容：瑞亚星改造曾用 rheaDone/rheaRun，重命名为恩克拉多斯后做一次键迁移（2026-10-21）。 */
    if (typeof rawGeek.rheaDone === 'boolean') rawGeek.enceladusDone = rawGeek.rheaDone;
    if (typeof rawGeek.rheaRun === 'number' && isFinite(rawGeek.rheaRun) && rawGeek.rheaRun >= 0) rawGeek.enceladusRun = rawGeek.rheaRun;
    var _gb = base.geek || { geekOn: false, enceladusDone: false, terraDone: false, enceladusRun: 0, terraRun: 0 };
    out.geek = {};
    for (var _gk in _gb) {
      if (typeof _gb[_gk] === 'boolean') out.geek[_gk] = (typeof rawGeek[_gk] === 'boolean') ? rawGeek[_gk] : _gb[_gk];
      else out.geek[_gk] = (typeof rawGeek[_gk] === 'number' && isFinite(rawGeek[_gk]) && rawGeek[_gk] >= 0) ? rawGeek[_gk] : _gb[_gk];
    }

    /* ⚠️ 已掌握科技合法性校验（2026-11-14 修「天穹钻机凭空已掌握 / 尤里卡门禁失效」）。
     * 存量脏档：LEGACY_MAP 曾把 pick（以及 2026-11-12 之前的 siegeT）折算成 skydrill，
     * 老档里写死的 `techs.skydrill=true` 会一直保留 —— 当前存活 id 由 _curTechIds 直过，
     * 上面的映射守卫管不到它；metOf 第一档「已掌握即铁证」又让它永远合法。
     * ⇒ 读档末尾反查一遍**静态尤里卡门**：奇观建成即永久持有、存档忠实重建，
     *   「已掌握但 cond 要求的两座奇观没建成」在任何正常路径下都造不出来，零误杀。
     * 只取这一条：rate / res / gathered 等条件依赖运行时 rates()，读档态未必完整，
     *   拿它们反查会把正常存档洗掉；reqs 门由上方映射守卫从源头堵新增，不在这里做
     *   （顺着前置链连锁判断会清掉「门禁加入前就研究过」的合法老档）。
     * free（揭示即掌握）与 challengeOnly（挑战周目临时科技，通关后 s.challenge 已清空）跳过。 */
    if (SB.TECHS && SB.tech && SB.tech.condMet) {
      var _illegal = [];
      for (var _ci = 0; _ci < SB.TECHS.length; _ci++) {
        var _ct = SB.TECHS[_ci];
        if (!out.techs[_ct.id] || _ct.challengeOnly || _ct.free) continue;
        if (_ct.cond && _ct.cond.t === 'wonders' && !SB.tech.condMet(out, _ct.cond)) _illegal.push(_ct.id);
      }
      /* 判定与删除分两遍：判定读的是清洗前的完整 techs 快照，顺序无关、不产生连锁。 */
      for (var _di = 0; _di < _illegal.length; _di++) {
        delete out.techs[_illegal[_di]];
        if (out.techLv) delete out.techLv[_illegal[_di]];
      }
      if (_illegal.length) out.techVer = (out.techVer | 0) + 1;   // ⚠️ tech.mul 缓存契约
    }

    return out;
  }

  migrations.migrateRun = migrateRun;
})(typeof window !== 'undefined' ? window : globalThis);
