/* 天壳 / SHELLBREAK — 状态层
 * 周目内状态 S 与跨周目状态 meta 分离。
 * 冻结规则：derivatives（派生值）一律在本层计算，其它层不得直接改 S 的结构字段。
 */
(function (root) {
  'use strict';
  var SB = root.SB || (root.SB = {});
  var CFG = SB.CFG;
  var metaLoadProblem = null;
  var runLoadProblem = null;

  function preserveRawSave(key, raw) {
    if (!raw) return;
    var ls = null;
    try { ls = root.localStorage; } catch (e) { return; }
    if (!ls) return;
    var backupKey = key === CFG.SAVE_KEY ? CFG.SAVE_BACKUP_KEY : CFG.RUN_BACKUP_KEY;
    try {
      /* 只创建一次救援副本，之后绝不让一次失败的恢复/导入覆盖那份旧副本。 */
      if (ls.getItem(backupKey) === null) ls.setItem(backupKey, raw);
    } catch (e) { /* quota/权限受限时仍保留原主档 */ }
  }

  function emptyMeta() {
    /* religionSeen：是否建立过宗教（解锁「轮回」系统）。一旦置真，永久保留（跨周目），
     *   因为「以后每周目都是这样」——重置按钮改名轮回、轮回点可获取，都是它的副作用。
     * shopUnlocked：轮回商店（meta 页）的解锁开关，仅在「首次合格轮回」后翻真。
     *   它与 religionSeen 是两件事：建立宗教后已能攒轮回点，但花点要等真正轮回过一次。
     * 旧日遗产账本（方案文档 §跨周目账本）：
     *   oldFaith                 本局剩余信仰并入的跨周目总量（对数档位给全产加成）
     *   memorialWonders          已入藏独特奇观 id 表（每座 +1% 科技/市政获取；观光点=其计数）
     *   oldArtworkEarnedTotal    旧日艺术品累计获得总数（固定市政点/秒，递减曲线）
     *   oldTideStelesEarnedTotal 旧日潮纹碑石累计获得总数（固定科技点/秒，递减曲线） */
    /* cycle / runs 两个计数（2026-11-06 用户拍板拆分，别再合并回去）：
     *   · cycle = **合格轮回次数**——只在 prestige.doBreak 过资格门（已建《神学》）时 +1，
     *     软重置 / 神学前重开 / 未过资格门的结算一律不涨。所有「轮回收益」读它：
     *     潮汐之树 dyn:'loop5'（0.05×cycle）、黑历史蓝图尤里卡（cycle≥15）、
     *     市政鼓舞（3/7/10/15）、艺术品 +10%/cycle、「轮回次数」排行榜。
     *   · runs  = **局数**——startRun 每开一局 +1（软重置也计），只服务于「第几局」显示
     *     与存档新旧比较（lateRescue / 云存档摘要 / 导入冲突）。绝不可用于给收益。
     * 旧口径只有 cycle 且 startRun 无条件 +1 ⇒「重开本周目」零成本涨周目，可无限刷上面的
     * 加成与榜单。⛔ 存量档不回溯：老 cycle 已被软重置推高，保留原值（不再继续涨）。
     * ⚠️ cycle 初值 0 是给「全新档」用的：startRun 首局会把它抬到 1（此时还没轮回过一次）。 */
    /* 帷幕之后（二层 prestige，2026-11-16 实装 · spec docs/ERA11_VEIL_SPEC_v0.1.md）。
     * ⚠️ 未掀幕必须是 null，不是空对象——#4「账本是否存在」判据靠它区分老档（见下位稿 §6.3）。
     * 掀幕后结构：{ count, points, perks, cycleTide, cycleStar, lifetimePoints, paths }。
     *   paths = 三条飞升路径的逐次解锁状态（VEIL_HUB_SPEC §2）：
     *     opened[]（已开启的 si/vo/gn）、organ{}（硅基十部位三级）、
     *     void{}（虚境占位）、gene{}（基因占位）。
     *   三路径共享飞升点池 points，逐次解锁：第 N 次掀幕累计开 N 条（封顶 3）。 */
    var veilDefault = null;

    return { tide: 0, spent: 0, tideEarnedTotal: 0, perks: {}, cycle: 0, runs: 0, layers: 0, techLog: {}, lastRun: null,
      veil: veilDefault,
      /* 未建飞升账本时，用历史累计量的基准划分本次飞升周期；飞升挑战可不发点直接开新周期。 */
      veilCycleTideSeed: 0, veilCycleStarSeed: 0, veilReady: false,
      religionSeen: false, shopUnlocked: false, stardustShopUnlocked: false,
      /* 新手引导「已完整播过」标记（docs/ONBOARDING_DESIGN_v0.1.md）：跨周目永久。
       * 与 religionSeen 同侧——一旦置真，本安装二周目不再弹欢迎层 / 走查脚本。
       * 设置开关（localStorage shellbreak.onboarding）是另一回事：玩家偏好，不进周目存档。 */
      onboardSeen: false,
      autoResearch: { tech: false, civic: false },
      /* 三类自动化「是否记忆上周目」偏好（2026-11-18 用户拍）：默认全开 = 轮回后把状态带进新周目。
       *   upg      → s.autoUpg（区域建筑逐建筑「自动建造/升级」开关，当局字段，startRun 播种）
       *   slots    → s.autoSlots（工坊自动制作槽，当局字段，startRun 播种，按新局 slotCap 截断）
       *   research → m.autoResearch（自动研究开关，本身就在 meta；关 = 轮回时重置为「关」）
       * 与 autoResearch 同属「玩家拨过的机器设置」，住 meta 跨周目永久；缺字段一律按开 ⇒ 老存档零迁移，
       * 行为与改动前不同（这是本次新增能力），但玩家没有可感知的「被重置」。 */
      memAuto: { upg: true, slots: true, research: true },
      /* 天元突破：天穹钻机的钻头倍率档（1 或 2），跨周目保留，默认 1×。
       * 与 autoResearch 同属「玩家拨过的机器设置」，不是周目内状态，故住 meta 不进 freshRun。
       * 没买天赋时 SB.shell.skydrillMul 会把它整档忽略（恒 1×），所以这里存 2 也不生效。 */
      skydrillMul: 1,
      oldFaith: 0, memorialWonders: {}, oldArtworkEarnedTotal: 0, oldTideStelesEarnedTotal: 0,
      challenges: { completed: { cold: false, small: false, science: 0, abyss: 0, speedrun: 0, drift_terra: false,
        waterpollution: false, anarchy: false, good_old_days: false, three_launch_sites: false, eternity_moment: 0, pacifist: false,
        weapon_critique: false, totalwar_doctrine: false, raider: false, conqueror: 0,
        veil_rush: 0, veil_abyss: 0, veil_starve: 0,
        veil_nofaith: false, veil_turmoil: false, veil_cramped: 0, veil_one_way: 0, land_gold: 0 } },
      /* 美好旧日解锁后，首次采用的各政体会永久生成对应被动政策卡。 */
      govPassiveCards: {},
      govEverAdopted: {},
      /* 流浪泰拉旧版只有占位状态，缺版本号的旧档会在 normalizeMeta 中清掉那份假通关。 */
      driftTerraVersion: 1, challengePopupPending: null,
      /* 「看广告 +1 轮回点」每日次数计数（跨周目保留，但按本地日期重置）。
       * date 为本地日期串（YYYY-M-D），与 todayKey() 同源；跨天或旧档无此键 ⇒ 视为重置。
       * count 为当日已看次数，达 AD.REBIRTH_DAILY_MAX（10）即封顶。 */
      adRebirth: { date: '', count: 0 },
      /* 「看广告 +0.1 飞升点」每日次数计数（2026-11-18，与 adRebirth 各自独立）。
       * 同样跨周目保留、按本地日期重置；脏值由 game.adVeilState() 运行时兜底。
       * ⚠️ 飞升点本身存在 meta.veil.points（未掀幕为 null），这里只存「今天看了几次」。 */
      adVeil: { date: '', count: 0 },
      /* 传承重抽次数（2026-12-03）：初始 0，看广告 +3、星屑节点在每次发新榜时 +1，
       * 重抽一次消耗 1。跨普通轮回保留（住 meta），飞升掀幕由 prestige.doAscend 清零。
       * ⚠️ 旧档无此键 ⇒ normalizeMeta 的 Object.assign(emptyMeta(), parsed) 自动补 0。 */
      heritageRerolls: 0,
      /* ERA11/12 跨局权威账本（2026-11-21 · spec docs/ERA11_12_SPEC_v0.1.md §0 状态归属表）。
       * chrono / armada 只由 prestige.doBreak（真轮回）写入；激活逆时屋/建船团只写局内态，
       *    软重置两者都不写。veil.ascendBaseline 是例外，由 ensureAscendBaseline 首次写入。
       *    局内 s.chrono 与 s.armadaNo 全是这里派生的缓存，不参与累加。
       * chrono.carriedCount = 携带中的失能逆时屋数量（不存建筑等级）
       * chrono.activationMode = 激活方式偏好（individual / batch，跨轮回保留）
       * armada.count    = 恒星际船团累计建造数（决定下一座编号）
       * armada.cycleCount = 本次飞升中已完成普通轮回的船团数
       * armada.bonusTenths = 累计暗物质产量加成，单位 0.1%（+10% = 100）
       * veil.ascendBaseline = 首次建成现实透孔仪时的飞升次数快照（见 veil 段，null=未达成） */
      chrono: { carriedCount: 0, activationMode: 'individual' },
      activeAscensionChallenge: null,
      armada: { count: 0, cycleCount: 0, bonusTenths: 0 },
      /* 升维通关记账：玩家完成结局演出后置真，跨普通轮回保留；清空存档时归零。 */
      ascendDone: false,
      /* 更新日志（2026-10-27 恢复）：上次看过弹窗的版本号。空串 / 缺键 = 从未看过 ⇒ 首次进入会弹。
       * 存 meta（跨周目保留），软重置不触发重复弹；清空存档会归零 ⇒ 重装后还会弹一次。
       * ⚠️ 老存档无此键 ⇒ normalizeMeta 的 Object.assign(emptyMeta(), parsed) 补成 ''，
       *   于是装上新版后第一次进入必弹一次，这正是「更新说明」应有的行为。 */
      seenVersion: '',
      /* ERA7（2026-10-17 · spec §7）：星屑跨周目局外资源。只在周目结算时累加（prestige.doBreak），
       *   与轮回点同侧；freshRun 时 seed 进 s.got.stardust 供超古代科技 eureka 读。 */
      stardust: 0, stardustEarned: 0,
      /* 2026-10-24 成就系统（设计稿 docs/ACHV_DESIGN_v0.3.md）四个跨周目键：
       *   achv             本地成就账本——游戏内成就墙唯一真源，条件达成即记，与平台 ID 是否回填无关；
       *   achievements     平台账本——只有 unlock() 真向 tap 发出请求才写（未回填不假装成功，老玩家宽限补发）；
       *   rebirths         合格轮回计数——只在 prestige.doBreak 合格分支 +1（软重置/神学前重置/留在本局都不计）；
       *   buildingLvlTotal 轻车熟路跨周目累计账本（建筑 id → 累计购买等级），startRun 合并本周目 buildingLvlRun 增量。
       * ⚠️ 老档无这些键 ⇒ normalizeMeta 的 Object.assign(emptyMeta(), parsed) 自动补默认值，零迁移代码。 */
      achv: {}, achievements: {}, rebirths: 0, buildingLvlTotal: {},
      starPerks: { starShellPress1: 0, starShellPress2: 0, starShellPress3: 0,
        starFolk1: 0, starFolk2: 0, starFolk3: 0, starInfinite: 0, starModuleHousing: 0, starFoldableStructure: 0,
        starCompanyMaturity1: 0, starCompanyMaturity2: 0, starCompanyMaturity3: 0, starCompanyResearchSynergy: 0,
        starSmelt1: 0, starSmelt2: 0, starSmelt3: 0, starSmelt4: 0, starSmeltResonance: 0, starLaunchSpeed1: 0, starNuclearHydro1: 0, starNuclearHydro2: 0, starNuclearHydro3: 0,
        starSailHydro1: 0, starSailHydro2: 0, starSolarRing1: 0, starSolarRing2: 0, starSolarRing3: 0,
        starRingRocketEngineCraft: 0, starRocketEngineCraft2: 0, starRocketEngineAssembly: 0, starRingThetaFilmCraft: 0, starRingThetaFilmCraft2: 0, starThetaFilmAssembly: 0, starRingStrongPropellantCraft: 0,
        starRocketFuelRefine1: 0, starRocketFuelRefine2: 0, starRocketFuelRefine3: 0, starRocketFuelRefine4: 0, starRocketFuelRefinery: 0,
        starTiplatePress1: 0, starTiplatePress2: 0, starTiplatePress3: 0, starTiplatePress4: 0, starTiplatePressLine: 0,
        starSealbinAssembly1: 0, starSealbinAssembly2: 0, starSealbinAssembly3: 0, starSealbinAssembly4: 0, starSealbinAssemblyLine: 0, starSolarRingResonance: 0,
        starExoskeleton1: 0, starExoskeleton2: 0, starExoskeleton3: 0, starExoskeleton4: 0, starExoskeletonLine: 0,
        starOrbitalBombardment1: 0, starOrbitalBombardment2: 0, starOrbitalBombardment3: 0, starOrbitalBombardment4: 0, starOrbitalBombardmentLine: 0,
        starCloneOffensive1: 0, starCloneOffensive2: 0, starCloneOffensive3: 0, starCloneOffensive4: 0,
        starExplore1: 0, starExplore2: 0, starExplore3: 0, starExploreScholar1: 0, starExploreScholar2: 0,
        starAlienOutput1: 0, starAlienOutput2: 0, starAlienOutput3: 0, starAlienOutput4: 0, starAlienOutputResonance: 0, starTerraform1: 0, starTerraform2: 0,
        earlyAutoBuildCore: 0, earlyAutoBuildFood: 0, earlyAutoBuildWorkshop: 0, earlyAutoBuildTrade: 0,
        earlyAutoBuildAcademy: 0, earlyAutoBuildCivic: 0, earlyAutoBuildFaith: 0, earlyAutoBuildSpace: 0,
        starHeritageReroll: 0 }, starPerksVersion: 0 };
  }
  function emptyPerks() {
    /* 轮回商店增益的运行时累加表。键必须与 config.PERKS 各商品的 apply 键一致；
     * 漏一个键会让 economy 读数 undefined ⇒ 被当成 0（通常无害），但显式列全避免歧义。 */
    return { gather: 0, coef: 0, thin: 0, popcap: 0, housePlan: 0, coldStore: 0, offline: 0,
      matStore: 0, civicArchive: 0, tideProof: 0, wonderBlueprint: 0, shellSurvey: 0,
      /* 天元突破（2026-11-05）：「已解锁 2× 倍率」开关位，不是倍率数值本身。
       * 倍率存 meta.skydrillMul，由 SB.shell.skydrillMul(s) 单点读，别在这里塞数值。 */
      drillOverdrive: 0,
      autoStudy: 0, autoCivic: 0, autoCraft: 0, civicPlan: 0, wonderPlan: 0,
      /* ⚠️ 2026-10-05 新增 8 键（资源线专项 + 建造减耗）。**同文件多处改动必须串行**，
       * 写完必须回盘 grep 终值确认没被后一次覆盖（同判据见 JUDGMENTS §五点十一）。 */
      coralPact: 0, mineTax: 0, algaeCrop: 0, furnaceBoost: 0,
      sacrament: 0, craftQuota: 0, luxuryPact: 0, buildSave: 0,
      /* ⚠️ govRoutine 此前**漏在这个表外**（apply 键存在但 economy 无任何读取点）——
       *  列在这里只是让「它确实是死 perk」有据可查，不改变任何行为。 */
      govRoutine: 0,
      /* 轮回商店「自动点击」系列：autoClick = 每秒自动点击次数（0/1/2/3，三档叠加），
       * autoEvent = 点击事件自动拾取（0/1）。键与 config.PERKS 的 apply 键一致。 */
      autoClick: 0, autoEvent: 0,
      /* 星屑商店运行态加成。星脉等级由 meta.starPerks 派生。 */
      starInfinite: 0, starSmelt: 0, starFolk: 0, starLaunchSpeed: 0, starSailHydro: 0, starTerraform: 0, starExplore: 0,
      starModuleHousing: 0, starFoldableStructure: 0, starCompanyMaturity: 0, starCompanyResearchSynergy: 0,
      starNuclearHydro: 0, starSolarRing: 0, starExploreScholar: 0, starAlienOutput: 0,
      earlyAutoBuildCore: 0, earlyAutoBuildFood: 0, earlyAutoBuildWorkshop: 0, earlyAutoBuildTrade: 0,
      earlyAutoBuildAcademy: 0, earlyAutoBuildCivic: 0, earlyAutoBuildFaith: 0, earlyAutoBuildSpace: 0,
      /* 2026-10-23 潮汐之树（TIDE_TREE）新增运行态键：键名必须与 config.TIDE_TREE 各节点 apply 键一致。
       * recipeCraft 是字典（配方 id → 每级效率加成），其余为数值累加/聚合键。
       * 旧 PERKS 的 retired 键（gather/coef/popcap/coldStore/offline/civicArchive/civicPlan/govRoutine/
       * tideProof/scienceStart/legacyCraft/sacrament/buildSave/mineTax）保留在表里以兼容零散读数，值恒 0。 */
      startPop: 0, minerPact: 0, quarryPact: 0, furnaceEff: 0, hydroshopEff: 0, hydroshopBoost: 0,
      scholarPact: 0, scribePact: 0, workSpeed: 0, coldPenalty: 0, luxDrain: 0, happiness: 0,
      slotCraft: 0, slotEcon: 0, slotSci: 0, craftLoop: 0, furnaceLoop: 0, hydroLoop: 0,
      /* 2026-11-05「万众热忱」：基础自动削壳的独立乘区级数（shell.js autoRate 读）。
       * ⚠️ 不放进 coef：breakCoef 另有暖石费率 / 星空槽 / 尤里卡 / 建造日志四类读者。 */
      shellDrive: 0,
      /* 2026-11-14 军事/文化轮回点节点四条新轴。⚠️ apply 键必须在此列全：
       *    war.js rate/powerParts 读 soldierPact、executeAction 读 warScaleDamage、
       *    actionProbabilities 读 warSuccessOdds、softPowerCost 读 cultureCostCut。
       *    soldierPact 与 economy.js 的 xxPact 同口径（级数，生产侧 ×0.10），
       *    其余三条直接是倍率/百分点，别按级数再乘一次。
       * 2026-11-14 第二批：warPopLoss / warSalvage 由 executeAction 读，
       *    warThreat 由 threatRateOf 读（四处共读），slotMil 由 civics.perkPolicySlots 读。
       *    ⚠️ slotMil 是「之位」类计数键，与 slotCraft/slotEcon/slotSci 同量纲，别当倍率乘。 */
      soldierPact: 0, warScaleDamage: 0, warSuccessOdds: 0, cultureCostCut: 0, cloneMilitaryPowerPerPopulation: 0,
      warPopLoss: 0, warSalvage: 0, warThreat: 0, slotMil: 0,
      /* 帷幕飞升树（VEIL_ASCENSION_SPEC §5.2 潮律组）两条新读点：一层轮回点/星屑结算 +X%。
       * 读点各一处（prestige.js doBreak 结算段），不新造乘区，直接进这条 perk 表。 */
      veilTideYield: 0, veilStarYield: 0,
      recipeCraft: {} };
  }

  /* 从跨周目商店账本（meta.perks）重建本局运行时增益表：每个已购等级的 apply 值 × 等级，
   * 累加到运行时 perk 表；起始资源类（food/coral/scienceStart）折算成开局资源量一并返回。
   * ⚠️ 这是「轮回商店增益每局生效」的唯一落点：freshRun 永远从这里重建 s.perk，
   *   不依赖上一局残留（上一局的 s.perk 本就由这里派生，重算即幂等）。
   *   中途在商店买增益只写 meta.perks（prestige.buyPerk 不碰当前局 s.perk），
   *   故「购买在下一局开局生效」，与方案文档「freshRun 后继续生效」口径一致。 */
  /* 从跨周目商店账本（meta.perks）重建本局运行时增益表。每个已购等级的 apply 值按节点语义折进 perk：
   *   · mode:'max'（如 startPop 三档）→ 取各档 apply 乘积的最高值，不累加；
   *   · dyn:'loop5'（如 craftLoop）→ 键系数 × 5% × 轮回次数 × 等级（每局重算，故读 m.cycle）；
   *   · 常规 → 纯加法（a[k] × 等级）；
   * give 折进 out.give（开局资源 map），recipe 折进 perk.recipeCraft（配方 id → 加成）。
   * ⚠️ 这是「轮回商店增益每局生效」的唯一落点：freshRun 永远从这里重建 s.perk，幂等。 */
  function derivePerksFromMeta() {
    var out = { perk: emptyPerks(), give: {}, applied: false };
    var m = null;
    try { if (SB.game && SB.game.meta) m = SB.game.meta(); } catch (e) { m = null; }
    if (!m) return out;
    out.applied = true;
    var cycle = m.cycle || 0;
    var PL = SB.TIDE_TREE || [], i;
    var starInfiniteBoost = 1 + Math.max(0, Math.floor(Number(m.starPerks && m.starPerks.starInfinite) || 0));
    for (i = 0; i < PL.length; i++) {
      var p = PL[i];
      var lv = (m.perks && m.perks[p.id]) || 0;
      if (!lv) continue;
      var effectScale = p.n === Infinity ? starInfiniteBoost : 1;
      var a = p.apply || {};
      for (var k in a) {
        if (p.mode === 'max') out.perk[k] = Math.max(out.perk[k] || 0, a[k] * lv * effectScale);
        else if (p.dyn === 'loop5') out.perk[k] = (out.perk[k] || 0) + a[k] * 0.05 * cycle * lv * effectScale;
        else out.perk[k] = (out.perk[k] || 0) + a[k] * lv * effectScale;
      }
      if (p.give) { for (var g in p.give) out.give[g] = (out.give[g] || 0) + p.give[g] * lv; }
      if (p.recipe) out.perk.recipeCraft[p.recipe] = (out.perk.recipeCraft[p.recipe] || 0) + (p.rmul || 0.1) * lv * effectScale;
    }
    var SPL = SB.STAR_PERKS || [];
    for (i = 0; i < SPL.length; i++) {
      var sp = SPL[i], slv = (m.starPerks && m.starPerks[sp.id]) || 0;
      if (!slv) continue;
      var sa = sp.apply || {};
      for (var sk in sa) out.perk[sk] = (out.perk[sk] || 0) + sa[sk] * slv;
      if (sp.recipe) out.perk.recipeCraft[sp.recipe] = (out.perk.recipeCraft[sp.recipe] || 0) + (sp.rmul || 0.1) * slv;
    }
    return out;
  }

  /* 读档时把「可由 meta 账本派生的 perk 数值键」整表对齐（2026-11-04 扩写）。
   * 【为什么不再只管 loop5】原 syncLoopPerks 只重算 dyn:'loop5' 的两个键，理由是它们
   *   随周目变化；纯加法键被当成「与周目无关、存档里必然是对的」放过了。但存档里的
   *   s.perk 并不是权威态 —— `migrateRun` 是「只校验不重算」，会拿 `raw.perk` 整表覆盖
   *   运行态（见 state-migrate.js 的 out.perk）。只要存档写下的那一刻 s.perk 落后于
   *   meta.perks（中途在轮回商店买了 autoCraft、跨周目旧档、云存档合并…），读档后
   *   s.perk.autoCraft 就是旧值 ⇒ workshop.slotCap 少算 ⇒ 玩家「买了自动槽却不起效」，
   *   且每刷新一次就复发一次。
   * 【为什么可以整表覆盖】freshRun 的 perk 本来就来自 derivePerksFromMeta()（唯一落点），
   *   那份算式对纯加法 / mode:'max' / loop5 三类键都是 meta 的**纯函数**，不含本局累加，
   *   故与「购买时即时到账」的那份不会重复计账，覆盖是幂等的。
   *   recipeCraft 是字典不是数值键，跳过（它由同一派生式生成，不属本次缺陷范围）。
   * 【落点纪律】必须在**调用方**（game.resumeRun），不能塞进 migrateRun —— 后者按设计
   *   只校验不重算；与「破壳停摆要在调用方拆门」同一条。 */
  function syncDerivedPerks(s, m) {
    if (!s || !s.perk) return false;
    var d = derivePerksFromMeta();
    if (!d.applied) return false;
    void m;                       // 参数只为可读性保留（真正读的是 SB.game.meta()）
    var changed = false, k;
    for (k in d.perk) {
      if (!Object.prototype.hasOwnProperty.call(d.perk, k)) continue;
      var want = d.perk[k];
      if (typeof want !== 'number' || !isFinite(want)) continue;
      if (s.perk[k] !== want) { s.perk[k] = want; changed = true; }
    }
    return changed;
  }

  /* ── 星屑「累计结算发放量」的种子口径（ERA11 #4 口径 A · 2026-11-17 实装）───────
   * s.got.stardust 被三处消费：工坊效率（workshop.js:130，无封顶）、
   * 《继承繁星之人》与《掀起帘幕》的 gathered 尤里卡、AI 策略判断。
   *   · 未掀幕档 → meta.stardustEarned - meta.veilCycleStarSeed：默认种子为 0，旧档仍读历史累计；
   *     飞升挑战未达门槛而先开新周期时，种子会隔离被丢弃周期的历史，避免下局继续继承。
   *   · 已掀幕档 → meta.veil.cycleStar（本帷幕周期累计）：
   *     掀幕就是「删档重来」，历史 300 星屑若继续 seed，新局第一帧就白送尤里卡、
   *     工坊 +300%，且随历史总量越滚越大永不回落。
   * ⚠️ 这是**唯一**读这个口径的入口：freshRun 的 got 初始化与 doBreak 的结算当场
   *    都必须调它，两处各写一份必然分叉（UI 用 A、门禁用 B 是踩过的坑）。
   * ⚠️ 判断「账本是否存在」只能看 meta.veil 是不是对象——normalizeMeta 里 null 即未掀幕。 */
  function starEarnedSeed(meta) {
    if (!meta) return 0;
    if (meta.veil && typeof meta.veil === 'object')
      return Math.max(0, Math.floor(Number(meta.veil.cycleStar) || 0));
    return Math.max(0, Math.floor((Number(meta.stardustEarned) || 0) - (Number(meta.veilCycleStarSeed) || 0)));
  }

  /* 生成一周目。inherit: true 时继承上一周目的增益（轮回点/破层级/已购增益）。
   * 注意：破层级 layers 一期恒为 1（破冰 = 第 1 层），结构上留给二期大气壳。 */
  function freshRun(keepPerks) {
    var prev = SB.S;
    var d = derivePerksFromMeta();
    var perk;
    if (d.applied) {
      perk = d.perk;
    } else if (keepPerks && prev && prev.perk) {
      perk = Object.assign(emptyPerks(), prev.perk);
    } else {
      perk = emptyPerks();
    }
    var thin = perk.thin || 0;
    /* 薄壳之智（perk.thin）＝ 天壳厚度 **线性 −10% / 级**（2026-11-01 用户拍板改线性）。
     * ⚠️ 这里以前是 `Math.pow(0.9, thin)`，把 thin 当级数做复利：thin=2 ⇒ 0.81 = −19%，
     *   而 desc 写的是「−20%」⇒ 500000 上少减 5000 点。同一棵天赋树里 shellSurvey 走的是
     *   线性（`1 + 0.05 × 级`），只有这一条用了复利 —— 属实现与描述分叉，不是四舍五入。
     * 下限 0.1 是结构防护（防将来真给到 10 级以上时壳厚归零/变负），不是标定。
     * ⚠️ 改这里必须同步 `state-migrate.js` 的迁移段，否则老档迁一次又算回复利值。 */
    var iceShell = Math.round(SB.CFG.ICE_SHELL * Math.max(0.1, 1 - 0.1 * thin));
    /* 星屑跨周目局外资源：freshRun 把累计结算发放量 seed 进 got.stardust；余额兑换不改变尤里卡进度。 */
    var _meta = null;
    try { if (SB.game && SB.game.meta) _meta = SB.game.meta(); } catch (e) { _meta = null; }
    var _chronoCarryCount = _meta && _meta.chrono ? Math.max(0, Math.floor(Number(_meta.chrono.carriedCount) || 0)) : 0;
    return {
      t: 0,
      /* wallT = 墙钟秒（真实流逝的时间），排行榜专用。
       * ⚠️ 为什么不直接用 `t`：`t` 是**逻辑秒**（economy.tick 里 `s.t += dt`，
       *   dt = STEP = 0.1），它吃游戏倍速（广告 2×、各种加速）⇒ 拿它当「最快通关」
       *   等于奖励氪金与挂机。wallT 走 performance.now() 差值，**不吃倍速**。
       * ⚠️ 离线也照涨（游戏本就支持离线补算，那段时间确实在推进文明）——
       *   若要做「有效游玩时长」得扣离线段，那是另一个口径，别混用。
       * ⚠️ 提交时必须 Math.floor 成整数（TapTap 的 score 只收integer）。 */
      wallT: 0,
      // 对齐猫国开局：资源全空（猫国 resources.js 全部 value:0），收入靠手动采集起步
      /* ⚠️ res 的键必须覆盖 SB.RESS。漏 stone / warmstone 的后果比 NaN 更难查：
       *   它们不是被 NaN 污染，而是**凭空消失** —— 「石工」的尤里卡条件是
       *   `res stone 100`，读到 undefined 时 `undefined >= 100` 静默为 false，
       *   纪元一的关键节点（历法 + 石工）永远清不掉 ⇒ 纪元闸门把纪元二/三的科技
       *   全挡住 ⇒ 冶炼术学不到 ⇒ 热泉炉建不起来 ⇒ 精铁恒 0 ⇒ 祭坛永远建不成。
       *   整条链断掉的样子是「时长看起来只是慢」，跟设计上那道墙一模一样。 */
      /* ⚠️ 2026-09-27 加 culture（市政点）：键必须覆盖 SB.RESS，理由与 stone/warmstone 那条
       *    注完全同源——漏键不是 NaN，是**凭空消失**：`undefined >= 100` 静默为 false，
       *    「攒够市政点解锁技艺」这条判定永远不成立，而面板上看不出任何异常。 */
      /* ⚠️ 2026-09-27 加 stoneBeam（石梁）：规则与上面 culture 那条注同源——
       *    res 的键必须覆盖 SB.RESS，漏一个键不会报错，只会在制造时静默失败。
       * ⚠️ 石梁**不给它 lvl**：它是工艺制作反复制造出来的，不是建筑等级。
       * ⚠️ 2026-09-28 加 ironBracket（铁制支架）/ rope（绳）：era2 第三层那两张扩容
       *    升级项的**唯一成本**，成批消耗 ⇒ 按石梁同一口径（不给 CAP_BASE、不给 UNIT）。
       *    这里漏它们的后果不是「少一件东西」，而是 **NaN**：`s.res.ironBracket` 是
       *      undefined ⇒ addRes 里 `undefined + 5.25 = NaN` ⇒ `Math.min(Infinity, NaN)`
       *      还是 NaN ⇒ 产物进了资源池却读出来是 NaN，面板显示 `NaN 铁制支架`，
       *      而升级项扣费 `undefined - 50 = NaN` 又把池子整个污染。
       *    与上面 stone/warmstone/culture/stoneBeam 那几条注完全同源，不是新纪律。 */
      /* ⚠️ 2026-09-28 加 luxury（奢侈品）：与 culture / stoneBeam / ironBracket 那条
       *    注同源漏洞键 ⇒ NaN（商人产它、addRes 收它）。它的特别之处是**有产出
       *    没有开销**：tick 里那条 `addRes(s,'luxury',...)` 现在每帧都跑，漏了这一键
       *    会在开局几秒内就把 s.res 整个染成 NaN——比石梁那次更慢、更难发现。 */
      /* ⚠️ 开局馈赠（先人孑遗系 give 节点）从 derivePerksFromMeta 的 give map 注入：
       *   startKelp→kelp / startCoral→coral / startStone→stone / startMetal→silt /
       *   startScience→science / startCivic→culture，各 +200 × 等级。 */
      res: { kelp: d.give.kelp || 0, coral: d.give.coral || 0, stone: d.give.stone || 0, silt: d.give.silt || 0, warmstone: 0, iron: 0, science: d.give.science || 0, fuel: 0, culture: d.give.culture || 0,
        stoneBeam: 0, ironBracket: 0, rope: 0, hardCoral: 0, luxury: 0, faith: 0,
        /* ERA3 热液能系统（2026-09-29）：钢 / 热液能 / 钢制零件。三者均无 CAP_BASE 上限键
         *   ⇒ capOf 自动 Infinity（钢无上限抄猫国）。这里只 seed 初始台账，防止 addRes 漏键染 NaN。
         *   hydro 是每 tick 净流入（汽轮机产 - 工坊耗），单局会有正负波动，但落点恒定记 0。 */
        steel: 0, hydro: 0, steelPart: 0, coreCharge: 0,
        /* ERA4（2026-09-30）：钛 / 脚手架。seed 只防 addRes 漏键染 NaN（与上面那条同族事故）。
         *   ⚠️ 钛 2026-10-07 用户拍板**加了 CAP_BASE.titanium=200**（从工艺区重分类回资源主区），
         *      不再是 Infinity；脚手架仍是工艺制品 ⇒ 无 CAP_BASE 键（capOf 恒 Infinity）。 */
        titanium: 0, scaffold: 0,
        /* ERA4（2026-09-30）：历史哲学解锁的两件工艺制品 artwork / tidalRecord。
         *   与石梁/铁制支架同口径 —— 由工坊配方造出来、成批消耗、无 CAP_BASE 上限键
         *   （capOf 自动 Infinity）。这里只 seed 初始台账，漏键的后果是 addRes 把资源池染成 NaN
         *   （与上面那条同源事故）。got 台账不记工艺制品，故不进 got（见 stoneBeam 那条口径）。 */
        artwork: 0, tidalRecord: 0, resonantDrill: 0,
        /* ERA6（2026-10 实装）：钛金板件 / 星空探索 / 封闭藻仓。seed 只防 addRes 漏键染 NaN
         *   （与上面那条同源事故）。钛金板件与封闭藻仓都是 craft ⇒ 无仓储上限；
         *   starExplore 是进度资源，有专用阶段上限。θ生物金属是普通有限仓储资源（CAP_BASE=200）。 */
        tiplate: 0, starExplore: 0, sealbin: 0,
        /* ERA7（2026-10-17 · spec §2）：燃料/铀/火箭引擎/星屑。铀有 CAP_BASE 键（200）；
         *   火箭燃料与引擎都是 craft，无仓储上限；星屑是跨周目局外资源。
         *   stardust 波次4 起由 meta 存档 seed 进来（freshRun(false) 时保持 0）。 */
        uranium: 0, rocketFuel: 0, rocketEngine: 0, strongProp: 0,
        /* got.stardust 记结算实际发放累计值；商店兑换不增加该尤里卡台账。 */
        stardust: 0, thetaMetal: 0, thinafilm: 0,
        /* ERA11 暗物质：有 CAP_BASE 上限（10），seed 只防 addRes 漏键染 NaN（同族事故）。 */
        darkmatter: 0,
        /* ERA11/12 工艺制品（2026-11-22 补）：冷冻仓 / 相对论引擎，kind:'craft'，
         * 无 CAP_BASE（capOf 恒 Infinity），由 CRAFTS 配方产出、作 ERA11 建筑造价材料。
         * ⚠️ 必须登记在这里，且比「addRes 漏键染 NaN」更凶：saveRun 的坏值校验遍历
         *    SB.RESS **全表**（state.js 坏键循环），模板缺键 ⇒ run.res[key] 恒 undefined
         *    ⇒ 每一次存盘都进 patchBadRes；而本机已有旧档、lastGoodRes 里又没有该键时，
         *    patchBadRes 直接 `return null` ⇒ **整份拒写**（不是只丢这一项）。
         *    后果：这局从此永不落盘，snapshot 的 _ts 冻在最后一份成功存档上，每次刷新
         *    都重放同一段离线结算（2026-11-22 玩家实测：每次刷新稳定弹 8 小时离线，
         *    真实间隙 13h55m 被 OFFLINE_CAP 截断）。诊断里的 `坏键=cryoPod` 就是它。 */
        cryoPod: 0, relativisticEngine: 0 },
      /* lvl 的键必须与 SB.BUILDINGS 的 id 一一对应（quarry 已随「采石场改职业」移除）。
       * ⚠️ 漏一个键 = 一次 NaN 事故：`undefined * 0.12` 经 addRes 的 Math.min
       * 污染资源池，再顺着 lvlSum 污染破壳系数。与「加职业漏加表」「存档缺键」同类。 */
      /* ⚠️ lvl 的键必须与 SB.BUILDINGS 的 id 一一对应（coralhouse 于 2026-09-26 随
       * 「巢筑改判为解锁住房第二档」加入）。缺键 = undefined * number = NaN，
       * 经 addRes 的 Math.min 污染资源池，再顺着 lvlSum 污染破壳系数。 */
      /* ⚠️ hall（议事厅）是 2026-09-26 暗流纪重排新增的建筑。加在这里是因为
       *    economy.costOf 会读统治核心等级（`economy.coreLvl` = lvl.hall）——
       *    缺了这个键，减耗就变成 `undefined * 0.02 = NaN`，再顺着 Math.ceil 把**所有建筑
       *    的成本**变成 NaN，玩家一研究石工就买不起任何东西。与 lvl 表缺键同类的那次 NaN 事故。
       *    ⚠️ 2026-10-06 城堡「真升级」后，城堡是这座建筑的新名字而不是第二个键。 */
      /* ⚠️ hearth（暖壳石）已于 2026-09-26 随骨材线删除，冻伤减免改由暖石供给
     *    （economy.warmCap）。**不要**为了「兼容老档」把它加回来：老档这份 lvl 键读不到
     *    任何东西（warmCap 已不读它），加回来只会让人误以为机制还在建筑上。 */
      /* ⚠️ kelpstore（海藻仓）是 2026-09-26 第三轮新增——藻食容量从压舱仓拆出来
       *   独立成一座（对标猫国 barn）。漏这个键的后果与上面 lvl 缺键那条同源：
       *   `s.lvl.kelpstore * SB.BLD.kelpCap` 成 NaN，经 addRes 的 Math.min 污染藻食池。
       * ⚠️⚠️【这张表还是 migrateRun 里 fixTable 的 ref，不只是"开局全 0"】
       *    fixTable 按 **ref 的键**遍历 ⇒ 表里没有的建筑 id，**读档时会被整条丢掉**。
       *    2026-09-28 实证：建起广场 → 存档 → 刷新，广场等级静默归零（不报错，
       *    症状只有"它没了"）。institute 早就漏了，square 是新漏的。
       *    ⇒ 加建筑必须回来补这一个键；e2e 有一条断言按 SB.BUILDINGS 逐个对，漏了会红。 */
      /* ⚠️⚠️【temple 又是一处漏键】2026-09-28 加神庙时只改了 BUILDINGS，忘了这里 ⇒
       *    e2e「每座建筑都在状态表的 lvl 里」当场红。这个键漏掉不是 NaN，是**读档静默丢**：
       *    fixTable 按 ref 的键遍历 ⇒ 老档里建着的神庙整条被丢掉，等级从 0 开始。
       *    同一批已经漏过三次（square / institute / lighthouse），现在这里补齐，
       *    断言每条钉正反两面（有幽灵键 / 有缺键），下次加建筑前先跑一遍它。 */
      lvl: { kelp: 0, kelpstore: 0, weir: 0, warmnest: 0, ballast: 0, nest: 0, coralhouse: 0, hall: 0, siltpit: 0, workshop: 0, furnace: 0, library: 0, institute: 0, square: 0, temple: 0, lighthouse: 0,
        /* ERA3 热液能系统（2026-09-29）：金属精炼解锁的两座建筑。lvl 漏键 = undefined × 数 = NaN，
         *   经 lvlSum / costOf 污染破壳系数；与「加建筑漏 lvl」同类，必须一一对应。 */
        hydroturbine: 0, hydroshop: 0, civichall: 0,
        /* ERA3 市政扩展（2026-09-30）：王国潮道（贸易区域）。
         * ⚠️ 2026-10-06：**castle 键已删**。城堡不是独立建筑，而是议事厅买下工坊升级
         *   `upg_castle` 之后的新名字（同一座建筑、同一个 `lvl.hall`）——那座误造的建筑
         *   已从 config.BUILDINGS 删除。留着一个没人读也没人写的 `castle: 0`，会让
         *   「lvl 的键与 BUILDINGS 一一对应」这条纪律看起来被破例。
         *   老档里真有的 `lvl.castle` 由 migrateRun 并回 hall（见那里）。 */
        /* ERA4（2026-09-30）：三座新建筑。漏键的后果由上面那条注写清楚了
         *    （costOf 读到 undefined ⇒ 全表造价 NaN），这里必须每座都落地。 */
        canal: 0, observatory: 0, coralfarm: 0, bank: 0,
        /* ERA4（2026-09-30）：商队驿站（探索解锁）/ 博物馆（启蒙运动解锁）。漏键的后果
         *   由上面那条 lvl 注写清楚了（costOf 读到 undefined ⇒ 全表造价 NaN / 读档静默丢），
         *   这里必须每座都落地，断言按 SB.BUILDINGS 逐个对、漏了会红。 */
        caravanserai: 0, museum: 0,
        /* ERA5（2026-10-02）：热锻工厂（industrialize 解锁）/ 学校（pubedu 解锁）。
         *   漏键 = costOf 读到 undefined ⇒ 全表造价 NaN / 读档静默丢（与上面每一条同源）。 */
        hotforge: 0, school: 0,
        /* ERA5（2026-10-02）：歌剧院（sharksong 解锁）/ 廉租社区（urbanization 解锁）。
         *   漏键 = costOf 读到 undefined ⇒ 全表造价 NaN / 读档静默丢（与上面每一条同源）。 */
        theater: 0, tenement: 0,
        /* ERA6（2026-10 实装）：研究实验室（chemistry 解锁）。 */
        researchlab: 0,
        /* ERA7（2026-10-17 · spec §5/§4）：轨道卫星 / 空间站（星海区）/ 核热厂（工坊区）。
         *   漏键 = 读档静默丢 + costOf 读到 undefined ⇒ 全表造价 NaN（与上面每一条同源）。
         *   migrateRun 的 fixTable 以本 seed 为 ref ⇒ 同步覆盖，无需第二处补。 */
        satellite: 0, spacestation: 0, fissionplant: 0,
        /* ERA7（2026-10 实装 · 竞技体育市政解锁）：体育场（civic 区域，ratio 1.5 多实例）。
         * 漏键 = 读档静默丢 + costOf 读到 undefined ⇒ 全表造价 NaN（与上面每一条同源）。 */
        stadium: 0,
        /* ERA8（2026-10-18 · spec §4）：生物材料研究所 / 瑞亚星矿井 / 泰坦星气云采集站。
         *   漏键 = 读档静默丢 + costOf 读到 undefined ⇒ 全表造价 NaN（与上面每一条同源）；
         *   thetaFlow 读 lvl.biomatlab 也依赖本 seed（undefined > 0 恒 false 是侥幸不是保障）。 */
        biomatlab: 0, rheamine: 0, titancloud: 0, robotbay: 0,
        /* ERA9（寻光纪 · 本次实装）：马尔斯工造中心（火星在地制造，space 区）/ 欧罗巴冰面发射场（母星 core 区）。
         * 漏键 = 读档静默丢 + costOf 读到 undefined ⇒ 全表造价 NaN（与上面每一条同源）。
         * europa_launch 虽在母星（core 区），但发射台向星图推进太阳帆（s.sunSails 累加器），
         * 故另需 sunSails / launchProcs 运行态种子（见下方 geek 段旁）。 */
        mars_workshop: 0, europa_launch: 0,
        /* ERA9（2026-10-20 市政《神们自己》解锁建筑）：黑色方碑（2026-10-24 起改为每级信仰产出 ×1.05）。
         * 漏键 = 读档静默丢 + costOf 读到 undefined ⇒ 全表造价 NaN（与上面每一条同源）。 */
        black_monolith: 0,
        /* ERA10（驭星纪 · 2026-10-20）：太阳星环（space 区，近恒星轨道建设解锁）。
         * 漏键 = 读档静默丢 + costOf 读到 undefined ⇒ 全表造价 NaN（与上面每一条同源）。
         * ⚠️ e2e「每座建筑都在状态表的 lvl 里」当场抓到这条漏写——这正是那条断言存在的理由。 */
        solar_ring: 0,
        /* ERA10 市政（2026-10-20 · 用户 ERA10 市政规格）：泰拉/恩克拉多斯星轨道发射场（space 区，公共工程局解锁）
         * + 虚境祭坛（faith 区，虚境探索解锁）。三条漏键都会让读档静默丢等级 / costOf 读 undefined。
         * ⚠️ void_altar 是本作第一座带 maxLvl 的建筑，等级上限由建筑条目上的 maxLvl 决定，
         *    状态表这边只存等级、不存上限（上限改了老档要跟着生效，不能烤进存档）。 */
        terra_launch: 0, enceladus_launch: 0, void_altar: 0, terra_vat: 0, terra_engine: 0,
        /* 水体污染挑战专属（2026-11-02 · docs/challenge-ocean-pollution-design.md v11 §3.1）：
         *   tidemachine / solarstation / enladofarm（洁净热液源）+ grave / hospital / reserve（治理件）。
         *   漏键 = 读档静默丢 + costOf 读到 undefined ⇒ 全表造价 NaN（与上面每一条同源）。
         * ⚠️ 这 6 座在**非挑战周目**永远建不起来（habitat.unlocked 的挑战白名单），
         *   但状态表的键必须一直在 —— fixTable 以本 seed 为 ref，缺键会让
         *   「挑战周目建了墓地 → 回基游戏 → 再进挑战」时等级静默归零。 */
        tidemachine: 0, solarstation: 0, enladofarm: 0, grave: 0, hospital: 0, reserve: 0,
        barracks: 0, fortress: 0, military_academy: 0,
        /* ERA11/12（2026-11-21 · spec §3）：逆时屋（core 区，requiredTech: reverse_time）。
         * 漏键 = 读档静默丢 + costOf 读到 undefined ⇒ 全表造价 NaN（与上面每一条同源）。
         * 2026-11-22 补：加建筑时漏登记这一条，建成升级后存档再读回来等级会被
         * fixTable 以 seed 为底静默抹回 0 —— 正是本段多条注释反复警告的那类事故。 */
        chrono_house: 0 },
      terraVatStop: 0,
      /* 2026-10-24 成就系统（轻车熟路记账）：本周目各建筑已购买等级的增量账本。
       * 写入点唯一 = habitat.build 的 s.lvl[id]++（手动/自动建造/AI bot 全走它）；
       * startRun 时并入 meta.buildingLvlTotal 跨周目累计，故本表**不**跨周目保留。
       * 不逐建筑 seed：读时 `buildingLvlRun[id] || 0`，缺键即 0（与 lvl 表相反——
       * 那是 costOf 会读的消费表，漏键成 NaN；这本是纯累计账，漏键只是没攒过）。 */
      buildingLvlRun: {},
      // 职业全 0（猫国 jobs[] 全部 value:0，开局没人被分配职业），人口靠闲置池分配
      /* 职业表必须与 SB.JOBS 一一对应，少一个键就是一次 NaN 事故：
       * 缺 gather 时 economy 里 `s.jobs.gather * SB.UNIT.kelp` 变成
       * `undefined * 0.5 = NaN`，经 addRes 的 Math.min 污染整个藻食池、
       * 再顺着 lvlSum 污染破壳系数（与存档迁移那次同源）。
       * 今后加职业，这里、migrateRun 的默认表都得同步。 */
      /* 职业表：quarrier（采石工）与 miner（矿工）是 2026-09-26 暗流纪重排新增。
       * 缺键的后果见上面 lvl 那条注——economy 里 `s.jobs.quarrier * SB.UNIT.stone`
       * 会变成 NaN 并顺着 addRes 污染石头池，再经 lvlSum 碰破壳系数。 */
      /* ⚠️ 2026-09-27 加 scribe（书手）：规则与上面 lvl/jobs 那几条注同源——
       *    `s.jobs.scribe * SB.UNIT.culture` 在缺键时成 NaN，顺着 addRes 污染市政点池。
       * ⚠️ 2026-09-28 加 merchant（商人）：**这次漏了，而且漏法比 NaN 更阴**——
       *    economy 那侧全都写了 `(s.jobs.merchant || 0)`，所以没有 NaN 事故；
       *    真正出事的是 UI：`render.js` 的那道守卫是 `s.jobs[j.id] <= 0`，而
       *      `undefined <= 0` 是 **false** ⇒ 守卫以为「这行有人」⇒ 还没解锁的商人
       *      **照样被渲染出来**。玩家看到职业行、点 ＋ 却雇不到人，而没有任何报错。
       *    ⇒ 加职业时这份字面量必须与 res / lvl 一样当场补齐，别等回归红。 */
      /* ⚠️ 2026-10-04：`craft`（匠人）键已随职业删除（用户「根本没有这个职业」）——
       *    职业表必须与 SB.JOBS 一一对应，同步删这一键即可；老档多出的 `jobs.craft`
       *    由 migrateRun 的 fixTable 按 ref 键遍历自动丢弃。 */
      jobs: { gather: 0, coralwright: 0, quarrier: 0, miner: 0, scholar: 0, scribe: 0, merchant: 0, soldier: 0 },
      /* 周目内战争状态：军力储备、战争获得的人口上限、已解锁阶段与敌国进度。 */
      /* ERA11/12 终末危机：每局抽定一种危机，规模与叙事状态随本局存档。 */
      crisis: null,
      war: { power: 0, popCap: 0, campaignStage: 0, tradeRouteLevel: 0, enemies: {},
        invasionThreat: 0, invasionCooldown: 0, invasionWarning: 0, invasionWarningPending: false,
        offlineInvasionResolved: false, invasionReports: [],
        /* 传承（2026-11-11）：本局收录的卡与待选三选一榜。轮回由 freshRun 自动清零。
         * ⚠️ 必须登记在此 —— migrateRun 的读档白名单 `for (k in raw) if (k in base)`
         *    会把未登记字段直接丢掉。 */
        heritage: { owned: [], pending: [] } },
      /* ERA8（2026-10-19 · B7 机器人机制）：机器人分配表，与 jobs 平行但**不进 s.pop**
       *   ⇒ 不影响信仰点（faithRate 直读 s.pop）。键 = 职业 id，值 = 该职业的机器人数量；
       *   仅能担任非书手/学者的岗位（folk.robotJobAllowed）。robotPop = 4 × lvl.robotbay。 */
      robotJobs: {},
      /* seen = 建筑「曾经露过头」的黑名单（habitat.reveal 写入，UI 判可见用）。
       * 没有它，玩家把库存花到 unlockRatio 阈值以下时，刚冒出来的建筑会当场消失。
       * 与 lvl/jobs 同理：新增字段要同时在 freshRun 与 migrateRun 两边补上。 */
      seen: _chronoCarryCount > 0 ? { chrono_house: 1 } : {},
      /* 暖石开关（保温法那道开关）。与玩家显式拨的其他开关同套设计：
       *   ① 它不是存档里推演出来的量，玩家显式拨的；
       *   ② 拨了也未必生效（暖石不够 / 不在惩罚季），所以旁边必须显示「正在烧 / 石不够」。
       * warmBurning 是**每帧重算的瞬时标记**，不进存档（见 economy.tick 第 5 步的清位），
       * 存进去的话读档那一刻 UI 会把它当真。 */
      warmOn: false, warmBurning: false,
      /* 天穹钻机手动启动开关（2026-10-07 用户：「钻机造好之后……增加个启动钻机的按钮」）。
       *   原设计「建成即自动运转」改成了「建成后在自然环境卡里手动启动」——玩家看得见
       *   它吃什么、缺什么再决定开不开。默认 false（旧档无此键 ⇒ falsy = 未启动，语义正好）。
       *   结算在 shell.tickShell block②（闸门读它）；UI 在 ui/render-environment.js 的 renderDrill / input.toggleSkydrill。 */
      skydrillOn: false,
      /* 看广告加速（TapTap 激励视频）：`ms` = 剩余加速时间（墙钟真实毫秒），`on` = 2× 开关。
       * 默认 on=true：看完广告立即生效；玩家可在顶栏拨开关暂停（暂停时 ms 不流逝 = 囤着不用）。
       * ⚠️ 2026-11-06 更正：本条原写「不进离线补算，不替玩家消耗广告时间银行」，与实现相反 ——
       *   game.js 的 drainCatchUp 对覆盖到的真实秒吃 adMul()，并在银行归零处切段扣减
       *   （`realChunk = min(realChunk, ad.ms/1000)` / `ad.ms -= dt/mul*1000`），即**离线也流逝**，
       *   只是那段时间按 2× 结算产出。只有玩家把开关拨到 off，余额才真的冻结。
       * 跨周目：startRun 继承上一局余额（2026-11-06 用户拍板 A 方案），封顶 BOOST_CAP_MIN。 */
      ad: { ms: 0, on: true },
      /* 热泉炉「开几座」（2026-09-30 用户：「这行应该是选择开几个」）。
       *   存的是**停了几座** `furnaceStop`，不是「开了几座」——因为「开几座」的默认值
       *   是 `lvl.furnace`（建成即开），而等级会随建造上涨：存「停用数」让新建的炉子
       *   自动投入运转，玩家只需在要省料（矿砂/暖石）时按下几座。
       *   运行座数 = max(0, lvl.furnace − furnaceStop)，见 economy.ironFlow。
       *   旧档的布尔 furnaceOn 在 migrateRun 里换算（false ⇒ 全停）。 */
      furnaceStop: 0,
      /* 热液汽轮机「开几座」（2026-10-07，与热泉炉 furnaceStop 同口径）：存**停了几座** turbineStop，
       *   默认 0 = 全开。运行座数 = max(0, lvl.hydroturbine − turbineStop)，结算在 economy.hydroAlloc
       *   （热液能供给）与 steelFlow（暖石扣费）两处，面板 rates 与 tick 同源。
       *   玩家要省暖石（汽轮机每台恒烧 5/s）时按下几座；新建的汽轮机自动投入运转。 */
      turbineStop: 0,
      /* 热液工坊「开几座」（2026-10-07，与 furnaceStop / turbineStop 同口径）：存**停了几座** hydroshopStop，
       *   默认 0 = 全开。运行座数 = max(0, lvl.hydroshop − hydroshopStop)，结算在 economy.hydroAlloc（钢的产出随运行座数缩放）。
       *   热液工坊吃的是**流**（热液能，不进库存），停产不省任何可囤资源，唯一意义是把流让给天穹钻机。 */
      hydroshopStop: 0,
      /* ERA8：生物材料研究所「开几座」停用数，默认全开；原料消耗、θ产出和热液需求共用此开关。 */
      biomatlabStop: 0,
      /* ERA7（2026-10-17 · spec §5）：轨道卫星「开几座」（与 furnaceStop / turbineStop 同口径）：
       *   存**停了几座** satelliteStop，默认 0 = 全开。运行座数 = max(0, lvl.satellite − satelliteStop)，
       *   结算在 economy.starRate（星空产出随运行座数缩放）。卫星每级耗 1 热液能/秒（挂 satelliteStop 开关，与空间站同口径）；停产停耗与星空贡献。
       *   旧档无 satelliteStop 键 ⇒ 0（全开），`|| 0` 兜底，无需迁移。 */
      satelliteStop: 0,
      /* ERA7（2026-10-17 · spec §5）：空间站「开几座」（与 satelliteStop 同口径）：
       *   存**停了几座** spacestationStop，默认 0 = 全开。运行座数 = max(0, lvl.spacestation − spacestationStop)，
       *   结算在 economy.starRate（星空产出）与 economy.hydroAlloc（每级耗 2 热液能/秒）两处，
       *   面板 rates 与 tick 同源。旧档无此键 ⇒ 0（全开），`|| 0` 兜底，无需迁移。 */
      spacestationStop: 0,
      /* 冰封期状态（2026-09-27 新增：从「壳≤25% 恒真」改成「寒流季掷骰」）。
       * `frozen` 是**本季是否冰封**，换季那一刻由 economy.seasonTurn 写入；
       * `_seasonIdx` 是换季检测的游标（记住上次是哪一季）。
       * ⚠️ 缺这两个键的后果与其他缺键同类：`frozen` 为 undefined ⇒ 永不挨冻（不至于 NaN），
       *   但 `_seasonIdx` 为 undefined ⇒ 第一次 tick 就会误判成「刚换季」并额外掷一次骰。
       *   老档靠 migrateRun 补（见下）。 */
      frozen: false, _seasonIdx: -1,
      pop: SB.challenges ? SB.challenges.startingPopulation() : SB.CFG.POP_START,
      /* 幸福度（陆地贸易，2026-09-28 落地）。顶层派生状态，不进 res 池——
       * 它不是资源、不进资源台账、不被 capOf 限制。夹 [HAPPY_FLOOR, ∞)。
       * ⚠️ 不是 res 键：renderRes 的资源循环按 SB.RESS 走，happy 单独成行显示。 */
      happy: 0,
      peak: SB.challenges ? SB.challenges.startingPopulation() : SB.CFG.POP_START,
      challenge: null, challengeDone: false, challengeOutcome: null,
      /* 破壳快照（2026-11-03）：破壳型挑战的判据在壳归零那一刻冻住 —— 计时/峰值人口/
       * 学者与书手岗位。破壳后还要玩 ERA10，这些量会继续变，判定必须读快照而不是实时值。
       * ⚠️ 必须登记在 freshRun 里：migrateRun 是白名单重建，漏了这行读档就丢快照。 */
      challengeSeal: null,
      /* 挑战限制是否已由玩家解除（2026-11-03）：破壳不再自动解除限制，改由破壳结果面板的
       * 「解除限制，进入壳外时代」写入 true，一次性、不可逆。
       * ⚠️ 必须登记在 freshRun：migrateRun 是白名单重建，漏了它读档瞬间限制全回来。 */
      challengeReleased: false,
      seasonLengths: [600, 600, 600], seasonRewardAtStart: false, seasonLengthsVersion: 1,
      deaths: 0,
      coldTicks: 0,
      frostDeaths: 0,
      famineDeaths: 0,
      /* ── 水体污染挑战（2026-11-02）─────────────────────────────────────
       * `pollution`      净存量（≥0）。只在 waterpollution 周目累积，其余周目恒 0。
       * `pollutionGross` 累计排放（毛），**纯诊断字段**：面板/调试看「这局一共排了多少」，
       *                  不参与任何判据（原「净/毛比例法评分」随挑战改单档整体作废）。
       * `pollutionDeaths` 因污染死亡人数（只增不减）。市政「公众墓地」的解锁条件读它，
       *                  幸福消耗惩罚也按它与当前墓地配额逐帧重算（见 economy.pollutionBurial）。
       * ⚠️ 三键必须登记在 freshRun —— state-migrate 的读档白名单只保留 base 里已有的键，
       *   不登记 = 刷新即丢 = 污染存量每 5 秒自动存档后被抹回 0。 */
      pollution: 0, pollutionGross: 0, pollutionDeaths: 0,
      shell: iceShell,
      iceShell: iceShell,
      baseShell: SB.CFG.ICE_SHELL,
      perk: perk,
      /* 科技树四件套（2026-09-25 五纪元改造，数据见 src/techs.js，玩法见 src/tech.js）：
       *   techs  —— 已掌握。**结绳不再在这里预置**：它的尤里卡条件是「建成第 5 座深海藻场」，
       *            与「科技面板开门」是同一件事（tech.panelOpen 读的就是它）。开局预置会让
       *            面板在没开门时就已经有一项「已掌握」。
       *   era    —— 当前纪元（1..5）。研究不得越纪元，这是「循环往复」的那道闸门。
       *   eureka —— 尤里卡已揭示。未揭示的科技不进可研究列表，条件也不显示。
       *   got    —— 各资源「累计产出」台账，供 gathered 类尤里卡条件判定。
       * 四个字段都要在 freshRun 与 migrateRun 两边同步，规则与 lvl/jobs/seen 一致。 */
      techs: {}, techLv: {},
      /* 各系统页签首次开门时的叙事弹窗，一次性记账。门本身都是派生的，
       * 这里只记「弹过了」；老档的兼容处理见 migrateRun。 */
      techPopup: false,
      civicPopup: false,
      faithPopup: false,
      workshopPopup: false,
      wonderPopup: false,
      /* 星图/公司页解锁叙事旗（2026-10-24）：⚠️ 必须登记在 freshRun——
       * state-migrate.js 读档白名单只保留 base 里已有的键，不登记 = 刷新即丢 = 弹窗每次重播。 */
      starMapPopup: false,
      companyPopup: false,
      /* 外交页解锁叙事旗（2026-11-11）：同样必须登记在 freshRun，否则读档白名单会丢。 */
      diplomacyPopup: false,
      era: 1,
      eureka: {},
      eurekaMet: {},
      /* ⚠️ luxury 原本不在 got 里——那时奢侈品没有开销渠道、也没有任何条件读它。
       *    2026-09-30 市政《中世纪集市》的鼓舞 = 「累计奢侈品产出 10000」⇒ 补进来：
       *    记的是**产出**（tick 里贸易供给 _S），不是净额（烧掉的 happy 那份不扣）。
       *    faith 同批补：王权神授的鼓舞 = 「累计信仰产出 10000」（addRes 会动态建键，
       *    但 seed 在这里与 res/steel 那批同口径，读档迁移也有据可依）。 */
      got: { kelp: 0, coral: 0, silt: 0, iron: 0, science: 0, fuel: 0, culture: 0, stoneBeam: 0, hardCoral: 0,
        /* ERA3 热液能系统（2026-09-29）：钢 / 热液能 / 钢制零件累计产出台账，与 res 同口径 seed。 */
        steel: 0, hydro: 0, steelPart: 0,
        /* ERA4（2026-09-30）：钛 / 脚手架累计产出台账，与 res 那批同口径 seed。 */
        titanium: 0, scaffold: 0,
        faith: 0, luxury: 0,
        /* ERA6（2026-10 实装）：与 res 那批同口径 seed，防 addRes 漏键染 NaN。 */
        tiplate: 0, starExplore: 0, sealbin: 0,
        /* 星屑尤里卡读累计结算发放量；兑换只改余额，不影响这份台账。
         * ⚠️ 2026-11-17：口径收口到 starEarnedSeed()——掀幕后切本帷幕周期累计（ERA11 #4 口径 A）。 */
        uranium: 0, rocketFuel: 0, rocketEngine: 0, stardust: starEarnedSeed(_meta), thetaMetal: 0, thinafilm: 0,
        /* ERA11 暗物质累计产出台账（单轮回，随 startRun 归零）：《相对论动能武器》尤里卡
         * 「累计生产 50」读这里。与 res 那批同口径 seed，防 addRes 漏键染 NaN。 */
        darkmatter: 0 },
      /* ---- 市政四件套（2026-09-27，数据见 src/civics.js，玩法见同文件头部注释）----
       *   civics —— 已完成（研究过）的市政。
       *   civBoost —— 鼓舞条件**达成过**的台账（与技术树的 eurekaMet 同构：
       *       rate 类条件会回落，但「达成过」不该被撤回）。
       *   civShown —— 首次**揭示**的时机，只用来决定「这一趟要不要播报」。
       *       ⚠️ 它与 civBoost 必须分成两个键，与技术树那条「一个键兼任两件事」的 bug 同源：
       *          合成一个键的话，揭示会被整批刷真，玩家看到「条件写着 0/60、市政却已摊在面前」。
       *   gov  —— 当前采用的政体 id，null = 还没选。
       *   card —— 当前装填的政策卡 id，null = 空槽。
       * ⚠️ 面板要不要开（议事厅有没有建起来）是**派生的**，不存——见 civics.panelOpen。 */
      civics: {},
      civBoost: {},
      civShown: {},
      gov: null,
      govAdopted: {},       // 已采用过的政体 id；每个政体仅首次采用免费
      cards: [],            // 政策卡槽（数组，逐槽；2026-09-29 由 s.card 单值升维）
      card: null,          // 第 0 号槽镜像（旧代码/回归读方便，非事实来源）
      religionName: '',     // 玩家给信仰起的名字（空 = 未命名；神学解锁后可改，无消耗）
      faithEarnedTotal: 0, faithTenets: [], faithTenetDrafts: [],
      habitatName: '',      // 玩家给聚落起的名字（空 = 未起名；ERA6+ 可在巢穴页改名，本轮回有效）
      /* ERA6 市政（2026-10 实装）—— 意识形态门槛 / 政体命名 / 公司系统所需的顶层字段：
       *   lifetimeCulture —— 累计市政点**产出**（不是存量，存量采纳时已被消费）。
       *       意识形态「累计市政产出 ≥ 900000」读它，用 `||0` 兜底（旧档无此键 = 0）。
       *   govName —— 玩家给当前政体起的名字（空 = 未命名；选 3 个新政府之一且空则弹窗起名）。
       *   companyNames —— 已成立公司的固定名（行业 res → 名，写存档不刷新）。空 = 宏观经济学未解锁。
       *       逐家成立时刻 / 关闭态见 companyState（2026-10-13 改「单独关闭」后拆出）。 */
      lifetimeCulture: 0,
      govName: '',
      /* ERA6（2026-10-13 改「单独关闭」）：公司系统逐家状态，键 = 行业 res。
       *   { kelp: {epoch, closed}, coral: {epoch, closed} }
       *   epoch —— 该公司成立时刻（s.t 逻辑秒）。0 = 尚未成立。>0 才判等级 / 奢侈加成。
       *   closed —— 是否已被玩家主动解散（单独关闭）。true = 已解散（不自动复建，需手动「重建」）。
       *   关闭后重新「重建」该公司 ⇒ 重设成立时刻 ⇒ 从乡镇企业（tier 0）重新开始成长。
       * ⚠️ 顶层字段，由 companies.js 的 SB.companyState(s, res) 读写（含旧档迁移）。 */
      companyState: {},
      companyNames: {},
      /* 砂矿坑停用数量；缺省 0 表示新建矿坑都运行，迁移时夹在 [0, siltpit 等级]。 */
      siltpitStop: 0,
      /* 工坊停用数量；缺省 0 表示新建工坊都运行，和砂矿坑一样在巢穴面板调整。 */
      workshopStop: 0,
      /* ERA8（2026-10-18 · spec §4）：**单局 buff 标记表**（run-scoped），如旧日遗产自动制作标记等。
       *   freshRun 全新重建 ⇒ 轮回自然失效；prestige.doBreak 破壳结算时整体清空。 */
      runBuffs: {},
      /* 政策卡槽**人生第一次**装填过没有。
       * ⚠️ 它不能省：换卡收费若按「槽当前空不空」判，「拔下→再装填」就能无限免费换效果。
       *    一次性标记才堵得住。见 civics.cardBlocked 那条注。 */
      cardEver: false,
      /* 免费卸下机会（2026-10-14）：每完成一个市政 +1，可累积、无上限。
       *   卸下政策卡时优先消耗 1 次（见 civics.setCardAt / cardBlocked），消耗完再走市政点收费。
       *   动机：让玩家有节奏地调整政策卡，不被「卸下收费」门槛卡死。
       *   ⚠️ 迁移：旧档无此键 ⇒ migrateRun 里补 0（见 state.migrateRun）。 */
      cardFreeRemoves: 0,
      /* 区域建筑自动建造/升级开关（2026-09-30 起）：
       *   `{ kelp: true, lighthouse: false, ... }`，键 = 建筑 id，真 = 开着自动买级。
       *   可用区域由市政 autoBuildZones 声明；在线泵每 TECH_PUMP 秒扫一遍，买得起就 build 一级。
       *   ⚠️ 刻意**不进离线补算**：离线批量花钱买级会把离线结算从「纯产出回放」变成
       *      「产出 + 消费决策」，与离线闸门（先算完才能操作）的口径冲突。 */
      autoUpg: {},
      /* 工坊自动制作槽：**数组，逐槽**，元素为 null（空槽）或
       *   `{ id: 'craft_stonebeam', pct: 0.25 }`（全部原料有上限：满仓转制比例）/
       *   `{ id: 'craft_scaffold', batch: 80 }`（含无上限原料：库存达到批次数后造这一批）。
       *   ⚠️ 用数组而不是 `{craftId: pct}` 映射：槽是**有位置**的资源（槽数由升级项与
       *     轮回商店决定，"第几槽"本身就是玩家看得到的东西），映射表表达不了「槽位已满」。
       *   ⚠️ 长度**不预填**到上限：槽数是派生的（slotCap 现算），预填会让「买了 perk 之后
       *     数组长度对不上」这类问题变成存档迁移问题。
       *   ⚠️ 与 autoUpg 同口径**不进离线补算**：离线只结算产出、不替玩家把资源转成制品。 */
      autoSlots: [],
      /* 工坊青铜工具（2026-09-27）：`{ tool_sickle: true, ... }`，键是 config.TOOLS 的 id。
       * ⚠️ 工具是**买断一次**的（不是等级、不重复购买），所以存的是布尔表而不是计数。
       *    影响面是 economy.toolMul → farmMul / gatherMul 两条采集乘区。 */
      tools: {},
      /* 奇观（2026-09-27）：`{ wonder_tide_stele: true }`，键是 config.WONDERS 的 id。
       * ⚠️ 与 tools 同理是**买断表**，且同样不重复购买——但两者形态不同：
       *    工具在工坊上半区（买断，改职业产出）；奇观在「奇观」栏（买断，改全局效率与仓储）。
       * ⚠️ 老档靠 migrateRun 补（tools 那条注的 fixTable 口径，这里同样按 ref 遍历兜底）。 */
      wonders: {},
      /* ERA11/12 本局派生态：携带逆时屋逐座记录；激活后数量从 disabledCount 转入 reactivatedCount。
       * 换局按 meta 重建；激活只改局内态，真正轮回时由 prestige.doBreak 决定下轮携带数。
       * armadaNo          本局船团显示编号（十六进制串，仅显示；加成读 meta.armada.bonusTenths） */
      chrono: { disabledCount: _chronoCarryCount, reactivatedCount: 0 },
      armadaNo: '',
      /* 工艺升级项（2026-09-28 · era2 第三层）：`{ upg_ballast_1: true }`，键是 config.UPGRADES 的 id。
       * ⚠️ 与 tools / wonders 同属「买断表」，但**形态又不同**：工具改职业产出、奇观改全局效率，
       *    而这里改的是仓储上限（economy.capOf 里那条唯一的乘法轴）。
       * ⚠️ 值为布尔即可，没有等级 —— 「扩容 I」装一次就是 ×1.5，不重复计价。 */
      upgrades: {},
      famine: 0,
      broken: false,
      shellOpened: false, // 天壳已打开；星图解锁且留在本局后仍可继续推进
      breakSettled: false, // 本周目轮回奖励/遗产已入账
      spacecraft: [],     // 本周目发射的卫星与空间站；新周目重置
      starComplete: false,   // 星空槽满槽（太空时代达成）标记；仅占位结算，无机制奖励（2026-10-13）
      /* 点击时间事件的临时全产 buff（信仰显圣）：墙钟毫秒戳，globalMul 读它判定是否仍在生效。
       * 默认 0（已过期）。不进离线补算的真值、不污染存档迁移（migrateRun 以 freshRun 为底座，自动带出）。
       * 独立 RNG 之外、事件系统唯一需要落进状态表的字段——因为它要改 economy.globalMul 这条产出主轴。 */
      eventAllUntil: 0,
      autoClickAcc: 0,            // 自动点击的帧钟累计预算（真实秒 × 次/秒），见 src/autoplay.js
      /* 自动点击开关（2026-10-28，⚙ 设置 → 自动）。**本局实际行为**，不是浏览器偏好：
       * 它决定本局每帧要不要执行采集，换设备/云存档恢复后行为必须一致。
       * ⚠️ 两层模型（2026-10-28 用户拍「跨周目继承」）：
       *    s.autoClickOn    = 本局行为 —— autoplay.autoClick 只认它；
       *    meta.autoClickOn = 跨周目偏好 —— startRun 播种进新局，玩家拨开关时两边同写。
       *    这里给 true 只是「没有任何来源时的兜底」，正常路径由 game.startRun / resumeRun 覆盖。
       * ⚠️ 判据是 `=== false`（见 autoplay.autoClick）：老存档没有这个字段 ⇒ 视为「开」，
       *    不需要 migrateRun 迁移（迁移只校验不重算，别指望它补默认值）。
       *    meta 侧刻意**不进 emptyMeta**：只有「玩家真的拨过开关」才会出现这个键，
       *    resumeRun 才能靠它区分「从未设置」与「显式设为开」来给老档做一次性认领。 */
      autoClickOn: true,
      /* 背景音乐偏好（2026-10-31，⚙ 设置 → 音乐）：静音开关 + 音量（0~1）。
       * 两层模型照抄 autoClickOn（2026-10-28 用户拍「跨周目继承」）：
       *    s.audioMuted / s.audioVolume = 本局实际行为 —— audio.js 只读这两个；
       *    meta.audioMuted / meta.audioVolume = 跨周目偏好 —— startRun 播种进新局，玩家拨开关时两边同写。
       * ⚠️ 判据同 autoClick：`=== false` 才算静音，缺字段 = 开（音量缺字段 = 默认 1）。
       *    老存档没有这些字段 ⇒ 视为「开 + 满音量」，不需要 migrateRun 迁移（迁移只校验不重算）。
       *    meta 侧刻意**不进 emptyMeta**：只有「玩家真的拨过开关」才会出现这两个键，
       *    resumeRun 才能靠它区分「从未设置」与「显式设过」来给老档做一次性认领。 */
      audioMuted: false,
      audioVolume: 1,
      /* 手动选曲（2026-11-07）：'' / 非法 id = 自动按纪元分池；合法曲目 id = 锁定该曲，
       * 优先级高于跨段换池与池内 shuffle（audio.js 的 sync() 顶部短路）。
       * ⚠️ 必须登记在基础表里，否则 migrateRun 的 `for (k in base)` 白名单会把读档值丢掉
       *    ⇒ 玩家选的曲一读档就失效。meta 侧刻意不进 emptyMeta：只有玩家真的选过才落键，
       *    老存档缺字段 = '' = 自动，零迁移成本。 */
      audioTrack: '',
      _grow: 0,
      /* 超额人口离场累加器（2026-10-31）：pop > popCap 时按整数秒离开 1..n 人。
       * 必须登记在基础表里，否则 migrateRun 的 `for (k in base)` 会把它丢掉 ⇒ 读档后
       * 从 0 重新计时（0.9 秒的进度白丢，无害但不干净）。 */
      _overT: 0,
      _cutBase: 0,   // 累计：基础削壳削掉的点数
      /* 离线补算断点：与游戏状态同一份快照保存，恢复后续算剩余队列。 */
      offlineCatchup: null,
      /* 存档墙钟：game.snapshot() 写入，离线补算据此算「玩家离开了多久」。
       * 必须放在基础表里，否则 migrateRun 会把它当成未知字段丢掉，离线补算永远为 0。
       * 读取当次会手删（game.boot），不进运行状态。 */
      _ts: 0,
      /* 存档序号（2026-10-29）：TapTap 原生快照的提交顺序，云端防倒退以它为主键
       * （`t` 是本周目逻辑秒，轮回后归零 ⇒ 拿它比新旧必错）。
       * ⚠️ 必须登记在这里：migrateRun 是 `for (k in raw) if (k in base)`，不在模板里的
       *    顶层字段**读档时会被丢掉**（与上面 `_ts` 同一条纪律）。
       * 由 state.saveRun 每次写盘时刷新（SB.store.nextNativeRevision）。 */
      _saveSeq: 0,
      /* ERA9（寻光纪 · 本次实装）：星图太阳帆累加器 + G.E.E.K 运行态种子。
       *   sunSails     —— 太阳帆总数（**无限**，无上限）；各发射场独立按周期发射该场等级数量的太阳帆。
       *                   每帆 +0.05 热液能/秒（进 hydroAlloc 供给侧，不进库存）。
       *   geek         —— G.E.E.K 星球重构机运行态：
       *                    geekOn        = 自然环境卡手动启动开关（与 skydrillOn 同纪律）；
       *                    enceladusDone / terraDone = 恩克拉多斯 / 泰拉改造完成旗（减消耗管线**由它俩直接推导**造价偏移）；
       *                    ⚠️ 2026-10-31 起不再存 `costOffset`：偏移量按 `COST_OFFSET_COVERED` 分建筑档位、由上面两个旗推导。
       *                      旧档里的 `costOffset` 键会被 migrateRun 的按-key 遍历自然丢弃（base 已无此键），**属有意**，不要补回来。
       *                    enceladusRun / terraRun = 改造进度秒数（自然环境卡 UI 读它）。
       *   ⚠️ 旧档无这些键 ⇒ 走 migrateRun 的 base 兜底（state-migrate.js 的 geek 深合并），自动带出默认值。 */
      sunSails: 0,
      /* ERA11 探针累加器（2026-11-23 · spec §3.1）：发射场第三模式每成功发射 +1，
       * 随轮回清零（与 sunSails/dysonNodes 同构，startRun 搬运清单不含它）。
       * 每枚持续产 CFG.PROBE_DARK 暗物质/秒；cond `probes{n}` 与《近光速航行》门槛读它。 */
      probes: 0,
      /* 三座发射场的独立周期余数，sail / node / probe 各自保存；等级只决定周期完成时的产出数量。
       * probe 键为 ERA11 第三模式新增，旧档由 launchProcTable 按-key 兜底自动带出 0。 */
      launchProcs: {
        europa_launch: { sail: 0, node: 0, probe: 0 },
        terra_launch: { sail: 0, node: 0, probe: 0 },
        enceladus_launch: { sail: 0, node: 0, probe: 0 }
      },
      /* 三座发射场各自保存停用等级数；默认 0 = 每座场建成的等级全部运行。 */
      launchStops: { europa_launch: 0, terra_launch: 0, enceladus_launch: 0 },
      geek: { geekOn: false, enceladusDone: false, terraDone: false, enceladusRun: 0, terraRun: 0 },
      /* ERA11 恒星锻炉（2026-11-23 · spec §4）：太阳星环改造为暗物质模式的开关。
       * false/缺键 = 原 θ 产出照旧；装了 upg_stellar_forge 且此键 true = 改烧热液+θ 产暗物质。
       * 局内状态，随轮回清零；旧档缺键 ⇒ 视为 false（沿用原 θ 产出，零行为变化）。 */
      solarRingOn: false,
      /* ERA12 现实透孔仪（2026-11-23 · spec §4）：每 30 分钟自动对敌国规模造成 5% 打击的累计计时器（秒）。
       * 局内状态，随轮回清零；旧档缺键按 0 起算。 */
      apertureStrikeAcc: 0,
      /* ERA10（驭星纪 · 2026-10-20 实装）：戴森球子系统状态。
       *   dysonNodes     —— 戴森球节点总数（发射场节点模式每座场每运行满 1 节律，按该场等级发射，无限）。
       *   launchMode     —— 发射场制造模式：'sail'（太阳帆，默认）/ 'node'（戴森球节点）；
       *                     完成《绝热材料》后 UI 才给切换钮（adiabatic 门控在渲染侧）。
       *   dysonDone      —— 戴森球 100% 达成旗（双达标取小口径达 1）；只置一次。
       *   dysonPopupSeen —— 通关弹窗已播旗（弹窗只播一次；继续游玩后不再弹）。
       *   dysonPopupPending —— 离线补算期间达成竣工、待结算窗关闭后再播的挂起旗（见下）。
       * ⚠️ 旧档无这些键 ⇒ 走 migrateRun 的 base 兜底自动带出默认值（与 geek 同机制）。 */
      dysonNodes: 0, launchMode: 'sail',
      dysonDone: false, dysonLaunchSitesReady: false, dysonPopupSeen: false, dysonPopupPending: false,
      /* 建造追踪（2026-10-29）：角落小框跟踪的目标，格式 `kind:id[@lv]`
       * （'bld:workshop@0' / 'wonder:wonder_lighthouse' / 'craft:craft_rope'）。
       * ⚠️ **必须出现在这张表里**：`state-migrate.migrateRun` 是
       *    `for (k in raw) if (k in base)` 的白名单，freshRun 里没有的键会在读档时
       *    被静默丢掉 —— 表现是「每次重启追踪就没了」，且不报任何错（同族坑见 JUDGMENTS 五点）。 */
      track: ''
    };
  }

  // ---- 跨周目持久化 ----
  function normalizeMeta(parsed) {
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('跨周目存档格式无效');
    if (!Object.keys(parsed).length) throw new Error('跨周目存档为空');
    var hasDriftVersion = typeof parsed.driftTerraVersion === 'number' && isFinite(parsed.driftTerraVersion);
    var m = Object.assign(emptyMeta(), parsed);
    if (!m.perks || typeof m.perks !== 'object' || Array.isArray(m.perks)) m.perks = {};
    if (!(typeof m.tideEarnedTotal === 'number' && isFinite(m.tideEarnedTotal)))
      m.tideEarnedTotal = Math.max(0, (Number(m.tide) || 0) + (Number(m.spent) || 0));
    m.tideEarnedTotal = Math.max(0, m.tideEarnedTotal);
    if (!(typeof m.stardust === 'number' && isFinite(m.stardust))) m.stardust = 0;
    m.stardust = Math.max(0, Math.floor(m.stardust));
    if (!(typeof m.stardustEarned === 'number' && isFinite(m.stardustEarned))) m.stardustEarned = m.stardust;
    m.stardustEarned = Math.max(0, Math.floor(m.stardustEarned));
    /* 传承重抽次数脏值兜底（与 stardust 同口径：非数字 / 负数 / 小数都收口，不因坏档染 NaN）。 */
    if (!(typeof m.heritageRerolls === 'number' && isFinite(m.heritageRerolls))) m.heritageRerolls = 0;
    m.heritageRerolls = Math.max(0, Math.floor(m.heritageRerolls));
    var _veilTideSeed = Number(m.veilCycleTideSeed);
    m.veilCycleTideSeed = (isFinite(_veilTideSeed) && _veilTideSeed >= 0) ? _veilTideSeed : 0;
    var _veilStarSeed = Number(m.veilCycleStarSeed);
    m.veilCycleStarSeed = (isFinite(_veilStarSeed) && _veilStarSeed >= 0) ? Math.floor(_veilStarSeed) : 0;
    m.veilReady = m.veilReady === true;
    /* 帷幕之后账本（2026-11-16）：null = 未掀幕老档，对象 = 已掀幕。逐字段收口，
     * 不把 null 换成空对象——#4「账本是否存在」判据靠它区分（下位稿 §6.3）。
     * paths.opened 只认 si/vo/gn 三种合法 id，脏值丢弃；organ/void/gene 为进度字典。 */
    if (m.veil !== null && m.veil !== undefined) {
      if (typeof m.veil !== 'object' || Array.isArray(m.veil)) m.veil = null;
      else {
        var v = m.veil;
        v.count = (typeof v.count === 'number' && isFinite(v.count)) ? Math.max(1, Math.floor(v.count)) : 1;
        v.points = (typeof v.points === 'number' && isFinite(v.points)) ? Math.max(0, v.points) : 0;
        v.spentPoints = (typeof v.spentPoints === 'number' && isFinite(v.spentPoints)) ? Math.max(0, v.spentPoints) : 0;
        v.answerMachinePending = v.answerMachinePending === true;
        v.answerMachineActive = v.answerMachineActive === true;
        v.cycleTide = (typeof v.cycleTide === 'number' && isFinite(v.cycleTide)) ? Math.max(0, v.cycleTide) : 0;
        v.cycleStar = (typeof v.cycleStar === 'number' && isFinite(v.cycleStar)) ? Math.max(0, v.cycleStar) : 0;
        v.lifetimePoints = (typeof v.lifetimePoints === 'number' && isFinite(v.lifetimePoints)) ? Math.max(0, v.lifetimePoints) : 0;
        if (!v.perks || typeof v.perks !== 'object' || Array.isArray(v.perks)) v.perks = {};
        if (!v.paths || typeof v.paths !== 'object' || Array.isArray(v.paths)) v.paths = {};
        if (!Array.isArray(v.paths.opened)) v.paths.opened = [];
        else v.paths.opened = v.paths.opened.filter(function (p) { return p === 'si' || p === 'vo' || p === 'gn'; });
        ['organ', 'void', 'gene'].forEach(function (k) {
          if (!v.paths[k] || typeof v.paths[k] !== 'object' || Array.isArray(v.paths[k])) v.paths[k] = {};
        });
        /* 生命织章等级只进 meta.veil（跨普通轮回保留），按节点白名单逐档收口。 */
        var genePath = v.paths.gene;
        var geneBranches = {
          supreme: ['lore', 'valor', 'agility', 'longevity'],
          pure: ['morph', 'growth', 'fastmat', 'forge']
        };
        Object.keys(genePath).forEach(function (branch) {
          if (!geneBranches[branch]) delete genePath[branch];
        });
        Object.keys(geneBranches).forEach(function (branch) {
          if (!genePath[branch] || typeof genePath[branch] !== 'object' || Array.isArray(genePath[branch]))
            genePath[branch] = {};
          var levels = genePath[branch];
          Object.keys(levels).forEach(function (id) {
            if (geneBranches[branch].indexOf(id) < 0) delete levels[id];
          });
          geneBranches[branch].forEach(function (id) {
            var level = Number(levels[id]);
            levels[id] = isFinite(level) ? Math.max(0, Math.min(3, Math.floor(level))) : 0;
          });
        });
        /* 虚境升华账本属于帷幕 meta：领域等级与煌皇奇观跨普通轮回保留，
         * 逐项收口，避免脏存档把任意数值或奇观键带进效果结算。 */
        var voidPath = v.paths.void;
        if (!voidPath.domains || typeof voidPath.domains !== 'object' || Array.isArray(voidPath.domains)) voidPath.domains = {};
        ['wither', 'warlord', 'pleasure', 'lore', 'emperor'].forEach(function (id) {
          var level = Number(voidPath.domains[id]);
          voidPath.domains[id] = isFinite(level) ? Math.max(0, Math.min(3, Math.floor(level))) : 0;
        });
        if (!voidPath.wonders || typeof voidPath.wonders !== 'object' || Array.isArray(voidPath.wonders)) voidPath.wonders = {};
        ['wonder_void_stamp_fortress', 'wonder_void_candle_hall', 'wonder_void_mars_foundry'].forEach(function (id) {
          if (voidPath.wonders[id] !== true) delete voidPath.wonders[id];
        });
      }
    } else m.veil = null;
    /* ERA11/12 跨局账本清洗（2026-11-21）：脏值一律丢弃/归零，不污染产量结算。
     * veil.ascendBaseline 住在 veil 对象里（未掀幕 veil=null 时无处存，按 null 处理）。 */
    if (!m.chrono || typeof m.chrono !== 'object' || Array.isArray(m.chrono)) m.chrono = {};
    var _carriedChrono = m.chrono.carriedCount;
    if (!isFinite(Number(_carriedChrono)) || Number(_carriedChrono) < 0) {
      var _legacyChrono = m.chrono.carried;
      _carriedChrono = _legacyChrono === true ? 1 : (typeof _legacyChrono === 'number' ? _legacyChrono : 0);
    }
    m.chrono.carriedCount = Math.max(0, Math.floor(Number(_carriedChrono) || 0));
    m.chrono.activationMode = m.chrono.activationMode === 'batch' ? 'batch' : 'individual';
    delete m.chrono.carried;
    var _activeAsc = m.activeAscensionChallenge;
    if (_activeAsc && typeof _activeAsc === 'object' && !Array.isArray(_activeAsc)
        && typeof _activeAsc.id === 'string' && isFinite(Number(_activeAsc.tier))
        && isFinite(Number(_activeAsc.startedAt)) && Number(_activeAsc.startedAt) > 0) {
      var normalizedAscensionChallenge = {
        id: _activeAsc.id,
        tier: Math.max(0, Math.floor(Number(_activeAsc.tier))),
        replay: _activeAsc.replay === true,
        startedAt: Number(_activeAsc.startedAt)
      };
      if (_activeAsc.id === 'veil_one_way' && typeof _activeAsc.startRebirths === 'number'
          && isFinite(_activeAsc.startRebirths) && _activeAsc.startRebirths >= 0)
        normalizedAscensionChallenge.startRebirths = Math.max(0, Math.floor(Number(_activeAsc.startRebirths)));
      m.activeAscensionChallenge = normalizedAscensionChallenge;
    } else m.activeAscensionChallenge = null;
    if (!m.armada || typeof m.armada !== 'object' || Array.isArray(m.armada)) m.armada = { count: 0, cycleCount: 0, bonusTenths: 0 };
    var _ac = Number(m.armada.count);
    m.armada.count = (isFinite(_ac) && _ac >= 0) ? Math.floor(_ac) : 0;
    var _acc = Number(m.armada.cycleCount);
    m.armada.cycleCount = (isFinite(_acc) && _acc >= 0) ? Math.floor(_acc) : 0;
    var _ab = Number(m.armada.bonusTenths);
    m.armada.bonusTenths = (isFinite(_ab) && _ab >= 0) ? _ab : 0;
    m.ascendDone = m.ascendDone === true;
    if (m.veil) {
      /* ⚠️ null/undefined 必须保持 null（= 尚未首次建成透孔仪）；Number(null)=0 会误判成
       *   「飞升 0 次时已建成」，进度差分从 0 起算虽同值，但语义错且将来接判定时会出错。 */
      var _rawBaseline = m.veil.ascendBaseline;
      if (_rawBaseline === null || _rawBaseline === undefined) m.veil.ascendBaseline = null;
      else {
        var _baseline = Number(_rawBaseline);
        m.veil.ascendBaseline = (isFinite(_baseline) && _baseline >= 0) ? Math.floor(_baseline) : null;
      }
    }
    /* 天元突破的倍率档只认 1 / SKYDRILL_OVERDRIVE_MUL，脏档（改档 / 旧版本）一律回落 1×：
     * 否则 meta 里一个任意数会直接乘进钻头消耗与削壳速率，属于无上限数值注入。
     * 倍率数值只在 config.js 定义，这里不写死 2。 */
    var _maxMul = (SB.CFG && Number(SB.CFG.SKYDRILL_OVERDRIVE_MUL)) || 2;
    m.skydrillMul = m.skydrillMul === _maxMul ? _maxMul : 1;
    /* 星屑商店在首座轨道卫星建成时永久解锁，跨周目保留；旧档若已有星屑资产/天赋，视为曾解锁。 */
    m.stardustShopUnlocked = m.stardustShopUnlocked === true || m.stardust > 0 || m.stardustEarned > 0;
    if (!m.starPerks || typeof m.starPerks !== 'object' || Array.isArray(m.starPerks)) m.starPerks = {};
    /* 2026-10-20 迁移：原「先行建造协议」(earlyAutoBuild) 一次性全开，拆成每区独立项（含 space——
     * 商店保留星海区先行建造，techs/civics 不挂星海区自动建造）。老存档已购 earlyAutoBuild ⇒ 转成 8 个区的
     * 对应 starPerk 等级，再删旧键（幂等：删后下次不再触发）。 */
    if (m.starPerks && m.starPerks.earlyAutoBuild) {
      var _eabLv = m.starPerks.earlyAutoBuild;
      var _eabZones = ['core', 'food', 'workshop', 'trade', 'academy', 'civic', 'faith', 'space'];
      for (var _zi = 0; _zi < _eabZones.length; _zi++) {
        var _nk = 'earlyAutoBuild' + _eabZones[_zi].charAt(0).toUpperCase() + _eabZones[_zi].slice(1);
        m.starPerks[_nk] = Math.max(m.starPerks[_nk] || 0, _eabLv);
      }
      delete m.starPerks.earlyAutoBuild;
    }
    /* 2026-10-24 星之至宝树改版：旧阶级映射到新版对应节点；超出新版等级上限的已购阶级退还星屑。 */
    if (!(typeof m.starPerksVersion === 'number' && isFinite(m.starPerksVersion))) m.starPerksVersion = 0;
    if (m.starPerksVersion < 3) {
      var oldStar = m.starPerks || {}, oldCosts = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
      function migrateStarSeries(oldId, newIds) {
        var oldLv = Math.max(0, Math.floor(Number(oldStar[oldId]) || 0));
        if (!oldLv) { delete oldStar[oldId]; return; }
        var newLv = Math.min(oldLv, newIds.length), i;
        for (i = 0; i < newLv; i++) oldStar[newIds[i]] = Math.max(oldStar[newIds[i]] || 0, 1);
        for (i = newIds.length; i < oldLv; i++) m.stardust += oldCosts[i] || 0;
        delete oldStar[oldId];
      }
      migrateStarSeries('starSmelt', ['starSmelt1', 'starSmelt2', 'starSmelt3']);
      migrateStarSeries('starFolk', ['starFolk1', 'starFolk2', 'starFolk3']);
      migrateStarSeries('starExplore', ['starExplore1', 'starExplore2', 'starExplore3']);
      migrateStarSeries('starTerraform', ['starTerraform1', 'starTerraform2']);
      migrateStarSeries('starSailHydro', ['starSailHydro1', 'starSailHydro2']);
      migrateStarSeries('starResearchLab', ['starResearchLab1', 'starResearchLab2', 'starResearchLab3', 'starResearchLab4', 'starResearchLab5', 'starResearchLab6', 'starResearchLab7', 'starResearchLab8', 'starResearchLab9', 'starResearchLab10']);
      var oldLaunchLv = Math.max(0, Math.floor(Number(oldStar.starLaunchSpeed) || 0));
      if (oldLaunchLv) oldStar.starLaunchSpeed1 = Math.max(oldStar.starLaunchSpeed1 || 0, 1);
      for (var launchRefund = 1; launchRefund < oldLaunchLv; launchRefund++) m.stardust += [3, 6, 9][launchRefund] || 0;
      delete oldStar.starLaunchSpeed;
      var oldDysonLv = Math.max(0, Math.min(10, Math.floor(Number(oldStar.starDysonCost) || 0)));
      for (var sdRefund = 1; sdRefund <= oldDysonLv; sdRefund++) m.stardust += sdRefund;
      delete oldStar.starDysonCost;
      m.starPerksVersion = 3;
    }
    /* 2026-10-24 移除科研所增幅节点：返还其历史投入，清理旧版单节点与新版拆分节点。 */
    if (m.starPerksVersion < 4) {
      var retiredStarLabRanks = [
        ['starResearchLab1', 1], ['starResearchLab2', 2], ['starResearchLab3', 3], ['starResearchLab4', 4], ['starResearchLab5', 5],
        ['starResearchLab6', 6], ['starResearchLab7', 7], ['starResearchLab8', 8], ['starResearchLab9', 9], ['starResearchLab10', 10]
      ];
      var retiredStarLabLv = Math.max(0, Math.min(10, Math.floor(Number(m.starPerks.starResearchLab) || 0)));
      for (var sri = 1; sri <= retiredStarLabLv; sri++) m.stardust += sri;
      for (var srj = 0; srj < retiredStarLabRanks.length; srj++) {
        var retiredRank = Math.max(0, Math.min(1, Math.floor(Number(m.starPerks[retiredStarLabRanks[srj][0]]) || 0)));
        if (retiredRank) m.stardust += retiredStarLabRanks[srj][1];
        delete m.starPerks[retiredStarLabRanks[srj][0]];
      }
      delete m.starPerks.starResearchLab;
      m.starPerksVersion = 4;
    }
    var starPerkDefaults = emptyMeta().starPerks;
    for (var starPerkId in starPerkDefaults) {
      var starPerkLevel = m.starPerks[starPerkId];
      if (!(typeof starPerkLevel === 'number' && isFinite(starPerkLevel))) starPerkLevel = 0;
      var starPerkMax = Infinity, starDefs = SB.STAR_PERKS || [];
      for (var spi = 0; spi < starDefs.length; spi++) if (starDefs[spi].id === starPerkId) starPerkMax = starDefs[spi].n || 1;
      m.starPerks[starPerkId] = Math.min(starPerkMax, Math.max(0, Math.floor(starPerkLevel)));
    }
    if (!m.stardustShopUnlocked) {
      for (var starPerkId2 in m.starPerks) if (m.starPerks[starPerkId2] > 0) {
        m.stardustShopUnlocked = true;
        break;
      }
    }
    if (!m.autoResearch || typeof m.autoResearch !== 'object' || Array.isArray(m.autoResearch)) m.autoResearch = {};
    m.autoResearch = { tech: m.autoResearch.tech === true, civic: m.autoResearch.civic === true };
    /* 三类自动化记忆偏好（2026-11-18）：缺字段 / 脏值一律按「开」⇒ 老存档零迁移即获新能力。
     * 只认严格 true 为关（`x !== false`），与 game.js 的 autoMemoryPref 同一口径。 */
    if (!m.memAuto || typeof m.memAuto !== 'object' || Array.isArray(m.memAuto)) m.memAuto = {};
    m.memAuto = {
      upg: m.memAuto.upg !== false,
      slots: m.memAuto.slots !== false,
      research: m.memAuto.research !== false
    };
    if (!m.challenges || typeof m.challenges !== 'object' || Array.isArray(m.challenges)) m.challenges = { completed: {} };
    if (!m.challenges.completed || typeof m.challenges.completed !== 'object' || Array.isArray(m.challenges.completed)) m.challenges.completed = {};
    /* ⚠️ 挑战 id 白名单：**新增挑战必须同时加进这里**，否则读档后 `completed` 里那一项被
     *   抹掉 ⇒ 玩家重启游戏就丢永久奖励（本表是「三处同源」的第三处，另两处 =
     *   challenges.emptyProgress 与 state-migrate 的 challengeDone 判据）。 */
    var challengeIds = { cold: true, small: true, science: true, abyss: true, speedrun: true, drift_terra: true, waterpollution: true,
      anarchy: true, good_old_days: true, three_launch_sites: true, eternity_moment: true, pacifist: true,
      weapon_critique: true, totalwar_doctrine: true, raider: true, conqueror: true,
      veil_rush: true, veil_abyss: true, veil_starve: true,
      veil_nofaith: true, veil_turmoil: true, veil_cramped: true, veil_eternity_moment: true, veil_one_way: true, land_gold: true };
    /* ⚠️ conqueror 是三档挑战，不入 singleTier，completed 走数值夹取（0/1/2/3）。 */
    var singleTierChallenges = { cold: true, small: true, drift_terra: true, waterpollution: true,
      anarchy: true, good_old_days: true, three_launch_sites: true, pacifist: true,
      weapon_critique: true, totalwar_doctrine: true, raider: true,
      veil_nofaith: true, veil_turmoil: true };
    for (var challengeId in challengeIds) {
      var completed = m.challenges.completed[challengeId];
      if (singleTierChallenges[challengeId]) m.challenges.completed[challengeId] = completed === true;
      else if (challengeId === 'land_gold') {
        var landGoldDone = Number(completed);
        m.challenges.completed[challengeId] = isFinite(landGoldDone) ? Math.max(0, Math.floor(landGoldDone)) : 0;
      } else m.challenges.completed[challengeId] = Math.max(0, Math.min(3, completed | 0));
    }
    if (!m.govPassiveCards || typeof m.govPassiveCards !== 'object' || Array.isArray(m.govPassiveCards)) m.govPassiveCards = {};
    if (!m.govEverAdopted || typeof m.govEverAdopted !== 'object' || Array.isArray(m.govEverAdopted)) m.govEverAdopted = {};
    var _govList = SB.GOVS || [];
    for (var _gai = 0; _gai < _govList.length; _gai++) {
      var _gaid = _govList[_gai].id;
      m.govEverAdopted[_gaid] = !!m.govEverAdopted[_gaid];
    }
    if (!hasDriftVersion) {
      /* drift_terra 过去只是可进入的占位挑战；它不能继续让旧档提前拿到三项通关奖励。 */
      m.challenges.completed.drift_terra = false;
      m.driftTerraVersion = 1;
      m.challengePopupPending = null;
    }
    /* 2026-10-24 成就系统四键守卫（docs/ACHV_DESIGN_v0.3.md）：
     * achv = 本地账本（key→true），achievements = 平台账本，两本都只做「是对象」的兜底，
     * 不做值清洗——脏值（非 true）在 unlockOnce 侧按 falsy 处理，改这里反而会把
     * 「平台发了但本地漏记」的脏状态静默抹平。rebirths / buildingLvlTotal 做强清洗。 */
    if (!m.achv || typeof m.achv !== 'object' || Array.isArray(m.achv)) m.achv = {};
    if (!m.achievements || typeof m.achievements !== 'object' || Array.isArray(m.achievements)) m.achievements = {};
    if (!m.achievementsSteam || typeof m.achievementsSteam !== 'object' || Array.isArray(m.achievementsSteam)) m.achievementsSteam = {};
    if (!(typeof m.rebirths === 'number' && isFinite(m.rebirths))) m.rebirths = 0;
    m.rebirths = Math.max(0, Math.floor(m.rebirths));
    /* cycle / runs 强清洗（2026-11-06 拆分后新增）：
     *   · cycle 缺键/非数值 ⇒ 1（全新档 emptyMeta 给 0，startRun 首局抬到 1；这里兜的是
     *     「读到一份既没有 cycle 也没有 runs 的残缺 meta」）。
     *   · runs 缺键 ⇒ 用 cycle 近似（老档只有 cycle 这一个「局数」计数）。⚠️ 老档 cycle 可能
     *     被软重置推高，近似值同样偏高 —— **这是接受的**：runs 只喂显示与存档比较，
     *     不参与任何收益计算，偏高不会给玩家多算一分加成。
     *   · 绝不把 cycle 拉回 runs：那是回溯，用户 2026-11-06 明确否掉（见 emptyMeta 注释）。 */
    if (!(typeof m.cycle === 'number' && isFinite(m.cycle)) || m.cycle < 1) m.cycle = 1;
    m.cycle = Math.floor(m.cycle);
    if (!(typeof m.runs === 'number' && isFinite(m.runs)) || m.runs < 1) m.runs = m.cycle;
    m.runs = Math.floor(m.runs);
    if (!m.buildingLvlTotal || typeof m.buildingLvlTotal !== 'object' || Array.isArray(m.buildingLvlTotal)) m.buildingLvlTotal = {};
    for (var _bltId in m.buildingLvlTotal) {
      var _bltVal = m.buildingLvlTotal[_bltId];
      if (!(typeof _bltVal === 'number' && isFinite(_bltVal)) || _bltVal < 0) delete m.buildingLvlTotal[_bltId];
      else m.buildingLvlTotal[_bltId] = Math.floor(_bltVal);
    }
    /* 旧档没有 religionSeen / shopUnlocked，但已有跨周目进度时保留老玩家解锁。 */
    if (parsed.religionSeen === undefined) {
      var hasProgress = (m.tide > 0) || (m.layers > 0) ||
        (m.cycle > 1) || (m.perks && Object.keys(m.perks).length > 0);
      if (hasProgress) { m.religionSeen = true; m.shopUnlocked = true; }
    }
    return m;
  }
  /* ── 潮汐之树迁移（2026-10-23 引入 · 2026-10-29 修正）────────────────────────
   * 旧 PERKS 账本（meta.perks 旧 id）→ 新 TIDE_TREE 节点等级。映射口径：
   *   · 同键保留：housePlan / autoStudy / autoCivic / autoEvent / autoCraft1-3
   *   · shellSurvey → shellSurvey1/2/3 · wonderBlueprint → wonderBlueprint1/2
   *   · coralPact / algaeCrop / furnaceBoost / craftQuota / luxuryPact / matStore → 链 + 尾
   *   · mineTax → 拆 minerPact + quarryPact（两链都给，等价旧「矿脉税契」同时管三线）
   *   · popcap → startPop1-3 · autoClicker1-3 → autoClick · scienceStart → startScience
   *   · d1/d2/d3 → thinShell
   *   · 退役（丢弃）：g1/g2/g3 / c1/c2 / coldStore / offline / civicArchive / civicPlan /
   *     govRoutine / tideProof / legacyCraft / sacrament / buildSave / food / coral
   * 链映射（旧 +1/级、新各节点 +2 单位、尾 +1/级）：L≥1→节点1，L≥3→节点2，L≥5→节点3，尾=max(0,L-6)。
   *
   * ⚠️⚠️ 2026-10-29 修的是**幂等哨兵撞名**（P0，线上带病 6 天，判据见 docs/JUDGMENTS.md 五点二十九）：
   *   原判据是「perks 里出现任意一个旧 id ⇒ 视为未迁移」，而那 40 个旧 id 里有 **7 个同时是
   *   现行 TIDE_TREE 的节点 id**（autoEvent / housePlan / autoCraft1 / autoCraft2 / autoCraft3 /
   *   autoStudy / autoCivic）。玩家只要买过任一个 ⇒ **每次启动**都判「未迁移」⇒ `meta.perks = nv`
   *   整体重算 ⇒ 所有新体系节点（craftQuota1… / minerPact1… / autoClick…）被静默删除，而
   *   `meta.spent` 一个字都不退 ⇒ 玩家体感是「轮回了点数白花了、买的东西没了」，且**重买会在
   *   下一次启动再被没收一次**（真机复现：7 节点 → 一次重载 → 只剩 autoCraft1）。
   * 三条修正（缺一条都不算修好）：
   *   ① 哨兵只认「迁移后必然消失」的旧 id（= 全量旧 id 减去那 7 个桥接 id）；
   *   ② 显式版本键 `meta.perksVersion`：写过即视为已迁移，此后永不重跑（哨兵只用于兼容老档）；
   *   ③ 迁移时**保留存量等级**：`old` 里凡是「现行 TIDE_TREE 节点」的等级取 max 并入 nv
   *      ⇒ 「再跑一次」天然幂等，买过的新节点不会被吞。
   * ⚠️ 新增桥接 id（旧新同名）时必须同步加进 LEGACY_BRIDGE_IDS，否则 ① 会重新踩雷。 */
  var PERKS_VERSION = 1;
  /* 旧 PERKS 账本 id 全量（含 7 个与现行 TIDE_TREE 重名的桥接 id）。 */
  var LEGACY_PERK_IDS = ['food','coral','g1','g2','g3','c1','c2','d1','d2','d3','popcap','housePlan',
    'coldStore','offline','matStore','autoCraft1','autoCraft2','autoCraft3','legacyCraft',
    'wonderBlueprint','shellSurvey','civicArchive','civicPlan','govRoutine','tideProof',
    'scienceStart','autoStudy','autoCivic','coralPact','mineTax','algaeCrop','furnaceBoost',
    'sacrament','craftQuota','luxuryPact','buildSave','autoClicker1','autoClicker2','autoClicker3','autoEvent'];
  /* ⚠️ 这 7 个 id 迁移后**依然存在**（潮汐之树有同 id 节点）⇒ 绝不能当「未迁移」判据。 */
  var LEGACY_BRIDGE_IDS = { autoEvent: 1, housePlan: 1, autoCraft1: 1, autoCraft2: 1,
    autoCraft3: 1, autoStudy: 1, autoCivic: 1 };
  function migratePerks(meta) {
    if (!meta || !meta.perks || typeof meta.perks !== 'object') return;
    if (Number(meta.perksVersion) >= PERKS_VERSION) return;   // ② 已迁移，永不重跑
    var old = meta.perks;
    /* ① 判据只用「迁移后必然消失」的 id：桥接 id 一个都不许进来。 */
    var needs = false;
    for (var oi = 0; oi < LEGACY_PERK_IDS.length; oi++) {
      var lid = LEGACY_PERK_IDS[oi];
      if (LEGACY_BRIDGE_IDS[lid]) continue;
      if (old[lid] !== undefined) { needs = true; break; }
    }
    var nv = {}, lvOf = function (id) { var v = Number(old[id]); return (isFinite(v) && v > 0) ? v : 0; };
    function chain(n1, n2, n3, tail, levels) {
      if (levels >= 1) nv[n1] = 1;
      if (levels >= 3) nv[n2] = 1;
      if (levels >= 5) nv[n3] = 1;
      var t = levels - 6; if (t > 0) nv[tail] = t;
    }
    if (needs) {
      if (lvOf('housePlan') > 0) nv.housePlan = 1;
      if (lvOf('autoStudy') > 0) nv.autoStudy = 1;
      if (lvOf('autoCivic') > 0) nv.autoCivic = 1;
      if (lvOf('autoEvent') > 0) nv.autoEvent = 1;
      if (lvOf('shellSurvey') >= 1) nv.shellSurvey1 = 1;
      if (lvOf('shellSurvey') >= 2) nv.shellSurvey2 = 1;
      if (lvOf('shellSurvey') >= 3) nv.shellSurvey3 = 1;
      if (lvOf('wonderBlueprint') >= 1) nv.wonderBlueprint1 = 1;
      if (lvOf('wonderBlueprint') >= 3) nv.wonderBlueprint2 = 1;
      chain('coralPact1','coralPact2','coralPact3','coralPactTail', lvOf('coralPact'));
      chain('algaeCrop1','algaeCrop2','algaeCrop3','algaeCropTail', lvOf('algaeCrop'));
      chain('furnaceBoost1','furnaceBoost2','furnaceBoost3','furnaceBoostTail', lvOf('furnaceBoost'));
      chain('craftQuota1','craftQuota2','craftQuota3','craftQuotaTail', lvOf('craftQuota'));
      chain('luxuryPact1','luxuryPact2','luxuryPact3','luxuryPactTail', lvOf('luxuryPact'));
      chain('matStore1','matStore2','matStore3','matStoreTail', lvOf('matStore'));
      chain('minerPact1','minerPact2','minerPact3','minerPactTail', lvOf('mineTax'));
      chain('quarryPact1','quarryPact2','quarryPact3','quarryPactTail', lvOf('mineTax'));
      if (lvOf('popcap') >= 1) nv.startPop1 = 1;
      if (lvOf('popcap') >= 2) nv.startPop2 = 1;
      if (lvOf('popcap') >= 3) nv.startPop3 = 1;
      var ac = (lvOf('autoClicker1') > 0 ? 1 : 0) + (lvOf('autoClicker2') > 0 ? 1 : 0) + (lvOf('autoClicker3') > 0 ? 1 : 0);
      if (ac > 0) nv.autoClick = Math.min(3, ac);
      if (lvOf('scienceStart') > 0) nv.startScience = 1;
      if (lvOf('d1') + lvOf('d2') + lvOf('d3') > 0) nv.thinShell = 1;
      if (lvOf('autoCraft1') > 0) nv.autoCraft1 = 1;
      if (lvOf('autoCraft2') > 0) nv.autoCraft2 = 1;
      if (lvOf('autoCraft3') > 0) nv.autoCraft3 = 1;
      /* 退役项（food/coral/g1/g2/g3/c1/c2/coldStore/offline/civicArchive/civicPlan/govRoutine/
         tideProof/legacyCraft/sacrament/buildSave）直接丢弃，不进 nv。 */
    }
    /* ③ 保留存量等级：只并「现行 TIDE_TREE 节点」的项。
     *    桥接 id（autoCraft1…）+ 新体系 id（autoClick / craftQuota1…）由此保住；
     *    纯旧 id（d1 / popcap / autoClicker1…）与退役项一律丢弃（映射结果已在 nv 里）。 */
    var nodeIds = null;
    if (SB.TIDE_TREE && SB.TIDE_TREE.length) {
      nodeIds = {};
      for (var ti = 0; ti < SB.TIDE_TREE.length; ti++) nodeIds[SB.TIDE_TREE[ti].id] = 1;
    }
    var legacySet = null;
    if (!nodeIds) {   // 兜底（TIDE_TREE 尚未就绪）：凡不属旧账本的键（= 新体系 id）照留
      legacySet = {};
      for (var li = 0; li < LEGACY_PERK_IDS.length; li++) legacySet[LEGACY_PERK_IDS[li]] = 1;
    }
    for (var k in old) {
      if (!Object.prototype.hasOwnProperty.call(old, k)) continue;
      if (nodeIds ? !nodeIds[k] : !!legacySet[k]) continue;
      var lv = Number(old[k]);
      if (!isFinite(lv) || lv <= 0) continue;
      nv[k] = Math.max(Number(nv[k]) || 0, lv);
    }
    meta.perks = nv;
    meta.perksVersion = PERKS_VERSION;   // ② 写完就钉住，下不为例
  }
  function loadMeta() {
    var rawStr = null;
    try {
      rawStr = SB.store ? SB.store.readLocal(CFG.SAVE_KEY)
        : (root.localStorage && root.localStorage.getItem(CFG.SAVE_KEY));
      if (!rawStr) { metaLoadProblem = null; return emptyMeta(); }
      var m = normalizeMeta(JSON.parse(rawStr));
      migratePerks(m);
      metaLoadProblem = null;
      return m;
    } catch (e) {
      preserveRawSave(CFG.SAVE_KEY, rawStr);
      metaLoadProblem = { raw: rawStr, message: e && e.message ? e.message : String(e) };
      return emptyMeta();
    }
  }
  var nativeMetaText = null;
  function saveMeta(meta) {
    try {
      var txt = JSON.stringify(meta);
      nativeMetaText = txt;
      if (SB.store) {
        SB.store.writeLocal(SB.CFG.SAVE_KEY, txt);
        /* 异步镜像到 tap.setStorage / tapfile（不 await，见 save-storage.js 的策略说明）。 */
        SB.store.mirrorWrite(SB.CFG.SAVE_KEY, txt);
      } else if (root.localStorage) root.localStorage.setItem(SB.CFG.SAVE_KEY, txt);
    } catch (e) {}
  }
  /* ERA12 升维基准的唯一幂等入口。
   * 新档在建成现实透孔仪后调用；老档在进度读取时调用并惰性补写。
   * 必须先确认本周目已建透孔仪，不能让早于奇观的飞升次数进入基准。 */
  function ensureAscendBaseline(s, meta) {
    var veil = meta && meta.veil;
    var baseline = veil && veil.ascendBaseline;
    if (!s || !s.wonders || s.wonders.reality_aperture !== true) return baseline == null ? null : baseline;
    if (!veil || typeof veil !== 'object' || Array.isArray(veil)) return null;
    if (veil.ascendBaseline == null) {
      var count = Number(veil.count);
      veil.ascendBaseline = Math.max(0, Math.floor(isFinite(count) ? count : 0));
      saveMeta(meta);
    }
    return veil.ascendBaseline;
  }
  /* 升维进度与科技门禁共用本基准之后的飞升次数。 */
  function ascendProgress(s, meta) {
    var veil = meta && meta.veil;
    var baseline = ensureAscendBaseline(s, meta);
    if (baseline == null || !veil || typeof veil !== 'object') return 0;
    var count = Number(veil.count), base = Number(baseline);
    if (!isFinite(count) || !isFinite(base)) return 0;
    return Math.max(0, Math.min(10, Math.floor(count) - Math.floor(base)));
  }
  /* 迁移算法拆在 state-migrate.js；freshRun / emptyPerks 通过参数注入，避免重复维护默认模板。 */
  function migrateRun(raw) {
    var out = SB.stateMigrations.migrateRun(raw, freshRun, emptyPerks);
    /* 2026-11-25：迁移会把安那其挑战禁装的卡从 s.cards 卸下。记一份临时清单给调用方
     * 写一次性读档提示（玩家否则只看到槽空了，不知道卡没丢）。⚠️ 只记挑战禁装、不记
     * 退役卡；字段不在 freshRun 白名单里，下次读档自动丢弃，消费方仍需 delete 防落盘。 */
    if (out && Array.isArray(out.cards)) {
      var rawCards = (raw && Array.isArray(raw.cards)) ? raw.cards
        : ((raw && raw.card) ? [raw.card] : []);
      var unseated = [], seen = {};
      for (var i = 0; i < rawCards.length; i++) {
        var before = rawCards[i];
        if (!before || out.cards[i] === before || seen[before]) continue;
        if (SB.civic && SB.civic.cardBlockedByChallenge && SB.civic.cardBlockedByChallenge(out, before)) {
          seen[before] = true;
          unseated.push(before);
        }
      }
      if (unseated.length) out._unseatedChallengeCards = unseated;
    }
    return out;
  }
  function loadRun() {
    var raw = null;
    try {
      raw = SB.store ? SB.store.readLocal(CFG.RUN_KEY)
        : (root.localStorage && root.localStorage.getItem(CFG.RUN_KEY));
      if (!raw) { runLoadProblem = null; return null; }
      var parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)
          || !parsed.res || typeof parsed.res !== 'object'
          || !parsed.lvl || typeof parsed.lvl !== 'object'
          || !parsed.jobs || typeof parsed.jobs !== 'object'
          || typeof parsed.shell !== 'number' || !isFinite(parsed.shell))
        throw new Error('本周目存档缺少必要字段');
      var loaded = migrateRun(parsed);
      if (!loaded || typeof loaded !== 'object' || Array.isArray(loaded)) throw new Error('本周目存档迁移结果无效');
      runLoadProblem = null;
      return loaded;
    } catch (e) {
      preserveRawSave(CFG.RUN_KEY, raw);
      runLoadProblem = { raw: raw, message: e && e.message ? e.message : String(e) };
      return null;
    }
  }
  function loadProblems() { return { meta: metaLoadProblem, run: runLoadProblem }; }
  /* 存档写盘健康度（2026-10-27，玩家报「存档没了」）。
   * 原先 saveRun 把「坏值跳过」和「setItem 抛错」全都静默吞掉（`catch (e) {}`）——
   * 玩家玩几小时、刷新后回到几小时前，而界面上没有任何异常可看，只能报「存档没了」。
   * 这里只**记录**，不改变「坏值不许覆盖好档」那条判据（那条是对的，见下面注释）。
   * 消费方：save-transfer 的存档面板（「上次保存：X 前」，失败标红）。
   * ⚠️ 三个计数各自独立：ok = 真写上盘；skip = 有坏值被拦住（这局存档已停更）；
   *    fail = setItem 抛错（配额满 / 隐私模式 / 容器限制）。skip 与 fail 都意味着
   *    「浏览器里的进度比存档新」，玩家一刷新就回退。 */
  var saveHealth = { lastOkAt: 0, lastFailAt: 0, lastSkipAt: 0,
    lastError: '', lastSkipKey: '', okCount: 0, skipCount: 0, failCount: 0,
    /* ⚠️ 为什么不靠时间戳比较判断「当前是否异常」：skip 与 ok 常常落在**同一毫秒**
     *   （节流保存紧接着一次坏值），`lastSkipAt > lastOkAt` 会漏判。
     *   这两个计数在每次**成功写盘**时清零，语义 = 「距上次成功之后又坏了几次」。 */
    skipAfterOk: 0, failAfterOk: 0,
    /* 2026-10-29（P0-3 条件补位）：patchCount = 坏键被「上一次已知好值」补位后**仍然写成**
     *   的次数。与 skipCount 的区别很重要：
     *     skip  = 整份拒写 ⇒ 玩家进度停止增长（回退风险）
     *     patch = 只有那一个资源键的值停在上一份，其余进度照常保存（只是不增长）
     *   两者的 UI 文案必须分开，否则玩家看到「存档失败」会以为全废了。 */
    patchCount: 0, lastPatchKey: '' };
  /* 上次把「成功写盘时刻」持久化到 SAVE_AT_KEY 的时间（2026-10-28），用于 30 秒写盘节流。 */
  var lastSaveAtWrite = 0;
  /* 上一次**成功落盘**时各资源键的值（2026-10-29，P0-3 条件补位）。
   * ⚠️ 只在这里（写盘成功分支）赋值 ⇒ 一定都是有限数，绝不会把 NaN 存进来。
   * ⚠️ 它是「已知好值」的唯一来源；本机没有旧档时不需要它（那时补 0 无害）。 */
  var lastGoodRes = {};
  /* 读回校验（2026-10-29）：每 12 次成功写盘（≈60 秒）把磁盘上的内容读回来比一次。
   * 这是**唯一**能区分「写进去了」与「容器假成功」的手段 —— 也是玩家「退出就没存档」
   * 在代码层面能被证实的唯一方式。 */
  var saveSeq = 0;
  /* P0-2：主通道失败时补写镜像的限速（15 秒）。不限速会在配额满时变成每 5 秒
   * 往 tap.setStorage 推一份 23KB，白烧 IO。 */
  var lastFailMirrorAt = 0;

  function saveStatus() {
    return { lastOkAt: saveHealth.lastOkAt, lastFailAt: saveHealth.lastFailAt,
      lastSkipAt: saveHealth.lastSkipAt, lastError: saveHealth.lastError,
      lastSkipKey: saveHealth.lastSkipKey, okCount: saveHealth.okCount,
      skipCount: saveHealth.skipCount, failCount: saveHealth.failCount,
      skipAfterOk: saveHealth.skipAfterOk, failAfterOk: saveHealth.failAfterOk,
      patchCount: saveHealth.patchCount, lastPatchKey: saveHealth.lastPatchKey };
  }
  /* 诊断记账的薄封装：SB.store 缺失（纯 node 沙箱，未加载 save-storage）时静默跳过。 */
  function diagBump(field, n, immediate) {
    if (SB.store && SB.store.diagBump) SB.store.diagBump(field, n, immediate);
  }
  function diagSet(patch, immediate) {
    if (SB.store && SB.store.diagSet) SB.store.diagSet(patch, immediate);
  }
  function hasLocalRun() {
    try {
      return !!(SB.store ? SB.store.readLocal(CFG.RUN_KEY)
        : (root.localStorage && root.localStorage.getItem(CFG.RUN_KEY)));
    } catch (e) { return true; }   /* 判断不了就按「有旧档」处理，走保守分支 */
  }
  /* P0-3 条件补位（2026-10-29）：坏键用「上一次已知好值」填上，其余字段保持最新。
   * 【为什么不是无条件补 0】那等于悄悄改玩家数值。补 0 只在**本机没有旧档**时允许
   *   （没有东西可毁）；有旧档时若拿不到已知好值，必须原样拒写 —— 「坏值不许覆盖好档」
   *   这条判据不变，见 e2e「坏资源快照不会覆盖 localStorage 中的上一份存档」。
   * 【为什么不是直接放开校验】`JSON.stringify(NaN)` 会写成 `null`，下次迁移层只能当
   *   坏值回落成 0 —— 那才是真改数据。这里写下去的一定是有限数。 */
  function patchBadRes(run, badKeys) {
    var fixed = {}, k, i, touched = false;
    for (k in run) if (Object.prototype.hasOwnProperty.call(run, k)) fixed[k] = run[k];
    fixed.res = {};
    for (k in run.res) if (Object.prototype.hasOwnProperty.call(run.res, k)) fixed.res[k] = run.res[k];
    var old = hasLocalRun();
    for (i = 0; i < badKeys.length; i++) {
      k = badKeys[i];
      if (typeof lastGoodRes[k] === 'number' && isFinite(lastGoodRes[k])) {
        fixed.res[k] = lastGoodRes[k]; touched = true;
      } else if (!old) {
        fixed.res[k] = 0; touched = true;
      } else {
        return null;
      }
    }
    return touched ? fixed : null;
  }
  /* 写后读回（每 12 次成功 ≈ 60 秒一次）：只判「磁盘上是不是比刚写的更旧」。
   * ⚠️ 不做逐字节比较 —— 导入/清档/救援都会合法地改写同一 key，逐字节比会把正常
   *   操作记成故障。真正的故障信号只有两个：读回为空，或读回的游戏时长明显更旧。 */
  function verifyLastWrite(writtenT) {
    if (!SB.store || !SB.store.readLocal) return;
    var back = SB.store.readLocal(CFG.RUN_KEY);
    if (back === null || back === undefined) { diagBump('rbEmpty', 1, true); return; }
    var parsed = null;
    try { parsed = JSON.parse(back); } catch (e) { parsed = null; }
    if (!parsed || typeof parsed.t !== 'number') { diagBump('rbMismatch', 1, true); return; }
    if (typeof writtenT === 'number' && parsed.t < writtenT - 1) { diagBump('rbMismatch', 1, true); return; }
    diagBump('rbOk', 1, false);
  }
  function saveRun(run) {
    try {
      if (!run || !run.res) return false;
      /* 小红书端的同步 localStorage 只是异步 Storage API 的内存门面。
       * 原生存档能力不可用时拒绝记为“已保存”，避免玩家误以为刷新后还能恢复。 */
      var xhsStorage = root.shellbreakXhsStorage;
      if (xhsStorage && (!xhsStorage.isAvailable || !xhsStorage.isAvailable())) {
        saveHealth.lastFailAt = Date.now();
        saveHealth.lastError = 'xhs_storage_unavailable';
        saveHealth.failCount++;
        saveHealth.failAfterOk++;
        diagSet({ err: saveHealth.lastError }, true);
        diagBump('fail', 1, true);
        return false;
      }
      /* 存档是最后一道防线：JSON.stringify(NaN) 会静默写成 null，
       * 下一次刷新时迁移层只能把它当成坏值回落为 0。不要让一帧坏状态覆盖
       * 上一份可用存档；运行态的 addRes 守卫负责修复，之后下一次合法快照再落盘。
       * ⚠️ 2026-10-29：坏值**不再一律整份拒写**（那会让玩家从某一刻起永久停止保存，
       *   而且界面上只有一行很难被发现的小字）。现在的口径是「有条件补位」：
       *   · 该键有「上一次已知好值」⇒ 用它填，其余字段写最新的；
       *   · 本机没有旧档 ⇒ 补 0（无处可毁）；
       *   · 有旧档但拿不到好值 ⇒ 原样拒写（保持 9-26 那条判据不变）。 */
      var key, value, badKeys = [];
      for (key in (SB.RESS || {})) {
        value = run.res[key];
        if (!(typeof value === 'number' && isFinite(value))) badKeys.push(key);
      }
      var payload = run;
      if (badKeys.length) {
        payload = patchBadRes(run, badKeys);
        if (!payload) {
          saveHealth.lastSkipAt = Date.now();
          saveHealth.lastSkipKey = badKeys[0];
          saveHealth.skipCount++;
          saveHealth.skipAfterOk++;
          diagSet({ skipKey: badKeys[0] }, true);
          diagBump('skip', 1, true);
          return false;
        }
        saveHealth.patchCount += badKeys.length;
        saveHealth.lastPatchKey = badKeys[0];
        diagSet({ lastPatchKey: badKeys[0], skipKey: badKeys[0] }, false);
        diagBump('patch', badKeys.length, false);
      }
      if (SB.store && ((SB.store.fsAvailable && SB.store.fsAvailable())
          || (SB.store.autoCloudAvailable && SB.store.autoCloudAvailable()))
          && SB.store.nextNativeRevision) {
        var numbered = {};
        for (key in payload) if (Object.prototype.hasOwnProperty.call(payload, key)) numbered[key] = payload[key];
        numbered._saveSeq = SB.store.nextNativeRevision();
        payload = numbered;
      }
      var txt = JSON.stringify(payload);
      /* TapTap 原生用户目录是主存档落点。meta/run 作为同一份快照排队写入；
       * localStorage 失败也继续写，避免最脆弱通道控制持久化结果。 */
      if (SB.store && SB.store.writeNativeSave) {
        var liveMeta = SB.game && SB.game.meta ? SB.game.meta() : null;
        var metaTxt = liveMeta ? JSON.stringify(liveMeta)
          : (nativeMetaText || SB.store.readLocal(CFG.SAVE_KEY));
        if (metaTxt) SB.store.writeNativeSave(metaTxt, txt);
      }
      /* 同步缓存：网页以此为主；TapTap 的原生完整快照已在上面排队。
       * ⚠️ 2026-10-27：失败不再静默，走下面统一的 fail 记账（原先 catch(e){} 全吞）。 */
      var ok = SB.store ? SB.store.writeLocal(SB.CFG.RUN_KEY, txt)
        : !!(root.localStorage && (root.localStorage.setItem(SB.CFG.RUN_KEY, txt), true));
      if (!ok) {
        saveHealth.lastFailAt = Date.now();
        saveHealth.lastError = (SB.store && SB.store.status && SB.store.status().lastError)
          || '浏览器本地存储不可用';
        saveHealth.failCount++;
        saveHealth.failAfterOk++;
        /* P0-2（2026-10-29）：主通道失败时**仍然补写镜像**。
         * 原先这里直接 return ⇒ ②③ 一次都不写，等于「最不可靠的那条挂了，就把
         * 最可靠的两条也关掉」。限速 15 秒，避免配额满时每 5 秒推一份 23KB。 */
        if (SB.store && SB.store.mirrorWrite && Date.now() - lastFailMirrorAt > 15000) {
          lastFailMirrorAt = Date.now();
          SB.store.mirrorWrite(CFG.RUN_KEY, txt);
        }
        diagSet({ err: String(saveHealth.lastError).slice(0, 120) }, true);
        diagBump('fail', 1, true);
        return false;
      }
      /* 异步镜像到 tap.setStorage + tapfile://usr —— **不 await**，失败只记状态。
       * 这两条才是 TapTap 官方承诺持久的通道（localStorage 在小游戏容器里没有承诺）。 */
      if (SB.store) SB.store.mirrorWrite(CFG.RUN_KEY, txt);
      saveHealth.lastOkAt = Date.now();
      saveHealth.okCount++;
      saveHealth.skipAfterOk = 0;
      saveHealth.failAfterOk = 0;
      /* 记录「上一次已知好值」：只在这里赋值 ⇒ 一定都是有限数。 */
      for (key in (SB.RESS || {})) {
        value = payload.res[key];
        if (typeof value === 'number' && isFinite(value)) lastGoodRes[key] = value;
      }
      diagBump('ok', 1, false);
      /* 写后读回校验（≈每 60 秒一次）：抓「容器假成功」。 */
      saveSeq++;
      if (saveSeq % 12 === 0) verifyLastWrite(typeof payload.t === 'number' ? payload.t : null);
      /* 持久化「上次成功写盘时刻」（2026-10-28）：存档管理面板要用它摆
       * 「本地 xx 前保存 vs 云端 xx 前备份」让玩家自己选哪份。
       * ⚠️ 必须节流：saveRun 是每 5 秒的热路径，每次都多写一个 key 等于把写盘成本翻倍。
       *    30 秒粒度对「几分钟前」这种展示完全够用。 */
      if (saveHealth.lastOkAt - lastSaveAtWrite > 30000) {
        lastSaveAtWrite = saveHealth.lastOkAt;
        try {
          if (root.localStorage) root.localStorage.setItem(SB.CFG.SAVE_AT_KEY, String(saveHealth.lastOkAt));
        } catch (e) {}
      }
      return true;
    } catch (e) {
      saveHealth.lastFailAt = Date.now();
      saveHealth.lastError = (e && (e.name || e.code) ? String(e.name || e.code) + ': ' : '')
        + (e && e.message ? e.message : String(e));
      saveHealth.failCount++;
      saveHealth.failAfterOk++;
      diagSet({ err: String(saveHealth.lastError).slice(0, 120) }, true);
      diagBump('fail', 1, true);
      return false;
    }
  }
  function clearRun() {
    if (SB.store) {
      SB.store.removeLocal(SB.CFG.RUN_KEY);
      /* ⚠️ 必须同时清 ②③（tap.setStorage / tapfile）：只清 localStorage 的话，
       * 玩家点「清空存档」后下次启动会从备份把旧档读回来 —— 清档形同虚设。 */
      SB.store.mirrorRemove(SB.CFG.RUN_KEY);
    } else {
      try { root.localStorage && root.localStorage.removeItem(SB.CFG.RUN_KEY); } catch (e) {}
    }
  }
  /* 清跨周目档（meta）：与 clearRun 同理，三处一起清。 */
  function clearMeta() {
    if (SB.store) {
      SB.store.removeLocal(CFG.SAVE_KEY);
      SB.store.mirrorRemove(CFG.SAVE_KEY);
      if (SB.store.removeAutoCloudSave) SB.store.removeAutoCloudSave();
    } else {
      try { root.localStorage && root.localStorage.removeItem(CFG.SAVE_KEY); } catch (e) {}
    }
  }
  /* 异步兜底恢复（2026-10-27）：localStorage 读不到时，去 tap.setStorage / tapfile 找备份。
   * 找到就把原文**回填 localStorage**（下次启动回到快路径），然后回调告知来源。
   * ⚠️ 找不回来自成一份也不删备份 —— 由 game.boot 决定「等玩家确认」还是「开新档」；
   *    这里只负责搬运，不做「要不要开新档」的判断。
   * ⚠️ 浏览器 / node 沙箱里 envAvailable() 为假 ⇒ readBackupAsync 立刻回 null，
   *    回调同步路径不受影响（boot 会照旧 startRun）。 */
  function recoverAsync(cb) {
    if (!SB.store || !SB.store.readBackupAsync) { cb(null); return; }
    var jobs = [];
    jobs.push(SB.store.readBackupAsync(CFG.RUN_KEY).then(function (hit) {
      if (hit && hit.raw) { SB.store.writeLocal(CFG.RUN_KEY, hit.raw); return 'run:' + hit.source; }
      return null;
    }).catch(function () { return null; }));
    jobs.push(SB.store.readBackupAsync(CFG.SAVE_KEY).then(function (hit) {
      if (hit && hit.raw) { SB.store.writeLocal(CFG.SAVE_KEY, hit.raw); return 'meta:' + hit.source; }
      return null;
    }).catch(function () { return null; }));
    Promise.all(jobs).then(function (r) {
      var got = [];
      for (var i = 0; i < r.length; i++) if (r[i]) got.push(r[i]);
      cb(got.length ? got.join(',') : null);
    }, function () { cb(null); });
  }

  SB.state = {
    emptyMeta: emptyMeta,
    emptyPerks: emptyPerks,
    freshRun: freshRun,
    /* ERA11 #4 口径 A 的唯一入口：星屑「累计结算发放量」种子（未掀幕=历史累计，
     * 掀幕后=本帷幕周期）。prestige.doBreak 的结算当场也调它，别各写一份。 */
    starEarnedSeed: starEarnedSeed,
    /* 2026-11-02 起：读档时把可由 meta 派生的 perk 数值键按当前账本重算（幂等）。
     * 2026-11-04 扩到全部纯加法键（含 autoCraft），修「买的自动槽读档后不起效」。 */
    syncDerivedPerks: syncDerivedPerks,
    syncLoopPerks: syncDerivedPerks,   // 兼容旧调用名（行为已扩到全部派生键）
    migrateRun: migrateRun,
    loadMeta: loadMeta,
    normalizeMeta: normalizeMeta,
    saveMeta: saveMeta,
    ensureAscendBaseline: ensureAscendBaseline,
    ascendProgress: ascendProgress,
    loadRun: loadRun,
    loadProblems: loadProblems,
    saveRun: saveRun,
    /* 存档健康度读数（2026-10-27）：{ lastOkAt, lastFailAt, lastSkipAt, lastError,
     *   lastSkipKey, okCount, skipCount, failCount }。只读快照，UI 用它显状态。 */
    saveStatus: saveStatus,
    clearRun: clearRun,
    /* 2026-10-27 多后端存档：clearMeta 三处一起清；recoverAsync 从 tap.setStorage /
     * tapfile 兜底取回并回填 localStorage（boot 用它决定「要不要开新档」）。 */
    clearMeta: clearMeta,
    recoverAsync: recoverAsync
  };
})(typeof window !== 'undefined' ? window : globalThis);
