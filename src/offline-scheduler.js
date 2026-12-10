/* 天壳 / SHELLBREAK — 离线解耦结算架构（阶段一骨架 + 阶段二 food/pop 半解耦实现）
 *
 * 位置：本文件定义【统一离线调度器】与【子系统】契约，并落地「食物 / 人口」积分器。
 *      阶段二只接线 food/pop（先补差分测试，再接入 drainCatchUp）；其余子系统（res-*、
 *      season、pump、adBank、shell、happiness）暂不动，阶段三~五迁移。
 *
 * 设计来源：用户 2026-10-14 架构任务（10 条架构目标 + 6 阶段迁移顺序 + 验收要求）。
 * 关键纪律：
 *   - 每个状态字段只有一个结算所有者；其他系统只能“读”或“通过接口请求增减”。
 *   - 区间内速率恒定（区间开始冻结快照），dt 只乘一次（rate × dt）。
 *   - 库存归零 / 仓储上限 / 原料耗尽 / 人口阈值等事件必须精确切段或闭式积分。
 *   - 冻伤用与 dt 对应的累计概率 + 固定随机种子（SB.rng）；概率掷骰锚定在全局 0.1s 栅格上，
 *     使结果**不随内部子步长数量任意变化**（架构目标 8）。
 *   - UI 面板(rates)、在线(loop)、离线(调度器) 共用同一批 SB.economyInternals 公式，禁止离线专用近似。
 *
 * 2026-10-14 阶段一骨架修正（对照用户三点要求）：
 *   ① Scheduler.step：先把 s.t 推进到边界时间，再调用对应系统的 onBoundary；
 *      所有边界处理都按“边界时刻”读取状态。
 *   ② snapshot 必须是真正冻结的快照：只复制需要的标量 / 字段，绝不把 s.jobs 等可变对象
 *      直接引用进快照（否则区间中途 s.jobs 被改会污染冻结语义）。
 *   ③ 最大步长单一来源：OFFLINE_STEP 只在 SB.CFG.OFFLINE_STEP 定义一处，game.js 的局部
 *      变量改为读取它，调度器也只读它，避免两套常量漂移。
 */
(function (root) {
  'use strict';
  var SB = root.SB || (root.SB = {});
  // 与 economy-tick.js / economy-rates.js 同源：所有底层速率/阈值函数都从 internals 取，离线不另写。
  var P = SB.economyInternals;
  if (!P) {
    throw new Error('offline-scheduler: SB.economyInternals 未就绪（加载顺序错误）');
  }
  // 与 tick 第 5 步(口粮)同口径： famine 以 0.1s 为单位累计；冻伤 perStepRisk 也乘 0.1。
  var STEP = 0.1;

  function tr(key, params, fallback) {
    var value = SB.i18n && SB.i18n.t ? SB.i18n.t(key, params) : '';
    return value || fallback || '';
  }

  /* =========================================================================
   * 1. 子系统契约（Subsystem Contract）
   * =========================================================================
   * 每个子系统只拥有自己管理的状态字段，不得私自推进全局逻辑时间 s.t。
   * 调度器统一推进 s.t，并在每个边界调用各系统的 onBoundary。
   *
   * 必选方法：
   *   owns()            → string[]   本系统独占写入的状态字段路径。
   *   snapshot(s)       → object     区间开始时的状态快照（真正冻结：只复制标量/字段）。
   *   rate(s, snap)     → object     本稳定区间的每秒净流量（每类输出 单位/秒）。snap 已冻结。
   *   nextBoundary(s)   → number     本系统下一个事件边界的“逻辑秒偏移”(相对当前 s.t，>0)。
   *                                  无边界返回 Infinity。调度器取所有系统的最小值。
   *   advance(s, dt, snap, r) → void 在区间内推进 dt（dt 只乘一次）。只改 owns() 的字段。
   *   onBoundary(s)     → void       到达边界后执行离散状态转换（生育/饥荒/死亡…）。
   * ========================================================================= */

  var Subsystems = {};   // name -> subsystem
  function register(name, sub) {
    if (Subsystems[name]) throw new Error('offline-scheduler: 子系统 ' + name + ' 已注册');
    Subsystems[name] = sub;
  }

  /* =========================================================================
   * 2. 状态所有权登记表（架构目标 10：一字段一所有者）
   * ========================================================================= */
  var OWNERSHIP = {
    'res.kelp':       'food',
    'famine':         'food',
    '_grow':          'food',
    'pop':            'food',
    'peak':           'food',
    'frostDeaths':    'food',
    'famineDeaths':   'food',
    /* 水体污染（2026-11-02）：死亡掷骰住在 foodAdvanceMicro 里（与冻伤同栅格）⇒ 归属 food；
     *   存量 `pollution` 由 economy-tick 的 step 2b-2 一次积分完（标记为 economy-tick，
     *   不是注册子系统，只作文档用 —— 本表不被校验，见文件头「一字段一所有者」）。 */
    'pollutionDeaths': 'food',
    'pollution':       'economy-tick',
    'happy':          'happiness',
    'res.coral':      'res-coral',
    'res.silt':       'res-silt',
    'res.warmstone':  'res-warmstone',
    'res.iron':       'res-iron',
    'res.stone':      'res-stone',
    'res.titanium':   'res-titanium',
    'res.fuel':       'res-fuel',
    'res.rocketFuel': 'res-fuel',
    'res.science':    'res-science',
    'res.culture':    'res-culture',
    'res.faith':      'res-faith',
    'res.luxury':     'res-luxury',
    'res.steel':      'res-steel',
    'res.hydro':      'res-hydro',
    'shell':          'shell',
    't':              'scheduler',
    'ad.ms':          'adBank',
    '_tp':            'pump'
  };

  /* =========================================================================
   * 3. 调度器（架构目标 1）
   * =========================================================================
   * 修正 ①：step 先把 s.t 推进到边界时间，再调用 onBoundary；onBoundary 按边界时刻读状态。
   */
  var Scheduler = {
    /* 计算下一步推进的 dt：取所有系统 nextBoundary 的最小值，且与剩余待补算时间、OFFLINE_STEP 取小。
     * 返回 { dt, boundaries: [系统名...] } —— boundaries 是本次到达边界需触发 onBoundary 的系统。 */
    nextStep: function (s, gameLeft) {
      var dt = Math.min(SB.CFG.OFFLINE_STEP || 2, gameLeft);
      var hit = [];
      for (var name in Subsystems) {
        var b = Subsystems[name].nextBoundary(s);
        if (b < dt - 1e-9) { dt = b; hit = [name]; }
        else if (Math.abs(b - dt) <= 1e-9) hit.push(name);
      }
      if (dt <= 1e-9) dt = Math.min(gameLeft, STEP);
      return { dt: dt, boundaries: hit };
    },
    /* 推进一个 chunk：各系统先按当前（区间开始的）快照 advance(dt)，再统一推进 s.t 到边界，
     * 最后对到达边界的系统 onBoundary（此时 s.t 已是边界时刻，onBoundary 读到的就是边界状态）。 */
    step: function (s, dt, boundaries) {
      var snap = {};
      for (var n in Subsystems) snap[n] = Subsystems[n].snapshot(s);
      for (var n2 in Subsystems) {
        var sub = Subsystems[n2];
        var r = sub.rate(s, snap[n2]);
        if (r) sub.advance(s, dt, snap[n2], r);
      }
      s.t += dt; // 仅调度器推进全局时间 —— 必须在 onBoundary 之前，保证 onBoundary 读到边界时刻状态
      for (var i = 0; i < boundaries.length; i++) Subsystems[boundaries[i]].onBoundary(s);
    }
  };

  /* =========================================================================
   * 4. 食物 / 人口积分器（阶段二实现）
   * =========================================================================
   * 所有者：res.kelp, famine, _grow, pop, peak, famineDeaths, frostDeaths
   * 依赖（仅读，作为速率输入）：
   *   - cold        = isCold(s) ? coldSeasonMul(s) : 1   （换季边界切段，由 offlineStep 负责）
   *   - warm        = warmRelief(s, dt) 返回值（暖石烧穿 → 边界切段，由离线步长负责）
   *   - happy/gm    = globalMul(s)                        （区间冻结）
   *   - jobs.*, techs, civics, s.pop                      （区间冻结：pop 变化只发生在 onBoundary/子步末尾）
   *
   * 与 tick 第 5~7 步逐位对照，在批量 tick 内重放食物/人口的 0.1s 微步：
   *   - kelp 归零后在 0.1s 微步内夹到 0，按固定栅格累计 famine 并触发死亡
   *   - 饥饿死亡：famine 累计达 60（=6s）时 pop-- + folk.reconcile（职业回退）
   *   - 生育：kelp > GROW_KEEP 且未满时 _grow 累计，达当前生育时长时 pop++
   *   - 冻伤：cold<1 时 risk = 1-(1-perStepRisk)^(dt/STEP)，掷骰锚定全局 0.1s 栅格（累计概率，与步长无关）
   *
   * 食物和幸福度通常按 0.1s 栅格重采样，只有状态已稳定且产消皆为零时才跳过剩余微步。
   */
  function civicKelpPerSec(s) {
    var cv = (SB.civic && SB.civic.flow) ? SB.civic.flow(s) : null;
    var k = cv && cv.kelp ? cv.kelp : 0;
    /* ERA10（2026-10-20）：藻食吃大统一方程轴（globalMulX）——与 tick 第 4b 段 cv.kelp * _gmx 同式。
     * 科技/市政/信仰之外的产出一律走 globalMulX，此处藻食不属排除集。 */
    return k > 0 ? k * P.globalMulX(s) : 0;   // 与 tick 第 4b 段 cv.kelp * _gmx 同式
  }

  /* 外层区间结算完其它资源后，微步只推进食物、奢侈品、幸福度、保温和人口。
   * 人口事件可能回退职业，污染死者数量还会改变奢侈品消耗。用事件计数识别同一步生育又减员的情况。 */
  function refreshFoodInputs(s, inputs) {
    if (!inputs || (inputs.pop === s.pop && inputs.famineDeaths === s.famineDeaths &&
        inputs.frostDeaths === s.frostDeaths && inputs.pollutionDeaths === s.pollutionDeaths)) return;
    inputs.pop = s.pop;
    inputs.famineDeaths = s.famineDeaths;
    inputs.frostDeaths = s.frostDeaths;
    inputs.pollutionDeaths = s.pollutionDeaths;
    inputs.consume = P.foodUse(s);
    inputs.happy = P.happyStepInputs(s);
    inputs.kelpRate = null;
  }

  function foodRateForStep(s, cold, relief, inputs) {
    if (!inputs || s.eventAllUntil) return P.foodRate(s, cold, relief);
    // 幸福度乘区按档位生效。产出只在档位、冰封或暖石顶回值变化时重算。
    var happyMul = P.happyMul(s);
    if (inputs.kelpRate === null || inputs.happyMul !== happyMul || inputs.cold !== cold || inputs.relief !== relief) {
      inputs.happyMul = happyMul;
      inputs.cold = cold;
      inputs.relief = relief;
      inputs.kelpRate = P.foodRate(s, cold, relief);
    }
    return inputs.kelpRate;
  }

  /* 单个微步（mdt ≤ STEP=0.1s）推进食物/人口 + 奢侈品 + 幸福度。
   * 顺序与参考 tick 逐位一致：
   *   ① 冻本微步开场 happy（s._happySnap，对应 tick 开头）；
   *   ② happyStep 推进幸福度与奢侈品（与 tick 第 4c 步同）；
   *   ③ 用开场 happy 算 foodRate / 暖石顶回 / 产消（与 tick 第 5 步同）；
   *   ④ 冻伤掷骰一次（与 tick 第 7 步同，锚定 0.1s 栅格）。
   * 在 0.1s 栅格上重采样 happy，才能与「逐 0.1s tick」参考路径逐位一致——
   * 否则在 2s 整块吃「开场 happy」会让 foodRate 系统性偏高（实测 +13.6 kelp/2s）。 */
  function foodAdvanceMicro(s, mdt, at, emit, inputs) {
    var CFG = SB.CFG;
    s._happySnap = s.happy;                       // ① 冻开场 happy（与 tick line 43 同）
    var happyIdle = SB.economy.happyStep && SB.economy.happyStep(s, mdt, inputs && inputs.happy);
    var cold = P.isCold(s) ? P.coldSeasonMul(s) : 1;
    if (cold < 1) s.coldTicks = (s.coldTicks || 0) + mdt;
    var warm = P.warmRelief(s, mdt);              // ③ 暖石顶回（含扣石副作用，与 tick 同）
    s.warmBurning = warm > 0;
    var produce = foodRateForStep(s, cold, warm, inputs);  // 建筑+职业，已含 globalMul（用开场 happy）
    var consume = inputs ? inputs.consume : P.foodUse(s); // s.pop × FOOD_PER × 减免（与 happy 无关）
    P.addRes(s, 'kelp', produce * mdt);           // 与 tick: addRes(s,'kelp', foodRate*dt) 同
    s.res.kelp -= consume * mdt;                  // 与 tick: s.res.kelp -= foodUse*dt 同
    if (s.res.kelp < 0) {
      s.res.kelp = 0;
      s.famine = (s.famine || 0) + (mdt >= STEP - 1e-9 ? 1 : mdt / STEP); // 完整 0.1s 步精确 +1，避免浮点误差拖晚死亡
      if (s.famine >= 60 && s.pop > 1) {
        s.pop--; s.famine = 0; s.famineDeaths++;
        if (SB.folk && SB.folk.reconcile) SB.folk.reconcile(s);
        if (emit) emit(tr('ui.log.famine.death', null, '藻食耗尽，有人饿死了。'), at + mdt);
      }
    } else {
      s.famine = 0;
    }
    // ---- 生育（与 tick 第 6 步同）----
    if (s.res.kelp > CFG.GROW_KEEP && !SB.economy.isFull(s)) {
      s._grow = (s._grow || 0) + mdt;
      var growNeed = SB.economy.growthDuration(s);
      if (s._grow >= growNeed) { s._grow = 0; s.pop++; if (emit) emit(tr('ui.log.population.birth', null, '生育：一名族民降生。'), at + mdt); }
    } else {
      s._grow = 0;
    }
    s.peak = Math.max(s.peak || 0, s.pop);
    // ---- 冻伤（仅冰封期 cold<1；每 0.1s 微步掷一次，与参考 tick 第 7 步逐位一致）----
    if (cold < 1 && s.pop > 1) {
      var perStepRisk = CFG.FREEZE_CHANCE * (1 - P.warmCap(s) * 2) * 0.1
        * (1 - (SB.veilFx && SB.veilFx.geneFreezeCut ? SB.veilFx.geneFreezeCut() : 0));
      var risk = perStepRisk > 0 ? 1 - Math.pow(1 - perStepRisk, mdt / STEP) : 0;
      if (risk > 0 && (SB.rng ? SB.rng() : Math.random()) < risk) {
        s.pop--; s.frostDeaths++;
        if (SB.folk && SB.folk.reconcile) SB.folk.reconcile(s);
        if (emit) emit(tr('ui.log.frostbite.death', null, '冰封期冻死了一名族民。'), at + mdt);
      }
    }
    /* ---- 水体污染死亡（2026-11-02）----------------------------------------
     * 与上面冻伤同一条纪律：**概率事件必须按 0.1s 微步掷**，不能拿整段离线 dt 掷一次
     * （8 小时只掷一次 = 离线期间一个都不死，玩家回来发现「挂机反而安全」）。
     * ⚠️ 调用 economy 的同一个函数（不是这里再写一份）：它对 dt 做 `1−(1−p)^dt` 折算，
     *   所以微步 0.1s 与 at 传不传都不影响口径；两处入口同一个实现才不会漂。
     * ⚠️ 污染**存量**不在这里积分（economy-tick 的 step 2b-2 已经用整段 dt 一次算完）。
     * ⚠️ 非挑战周目首行即 return false，零开销。 */
    if (SB.economy && SB.economy.pollutionRollDeath) SB.economy.pollutionRollDeath(s, mdt, emit, at + mdt);
    return happyIdle && produce === 0 && consume === 0;
  }

  /* 下一个确定性事件边界的逻辑秒偏移（相对当前 s.t，>0）。
   * 不含冻伤（概率性，非确定性边界，由 foodAdvanceMicro 的每微步掷骰处理）。
   * 当前 food/pop 推进在固定微步中处理饥荒与生育阈值，因此这里只供通用调度器查询。 */
  function foodNextBoundary(s) {
    var CFG = SB.CFG;
    var b = Infinity;
    // 不在“kelp 穿零”处切成任意小数步：参考 tick 在固定 0.1s 栅格上
    // 处理饥荒，穿零发生的那个 tick 会完整记 1 个 famine。内层微步负责夹到 0。
    if (s.res.kelp <= 0 && s.pop > 1) {
      var fLeft = (60 - (s.famine || 0)) * STEP;            // 距下次饿死
      if (fLeft > 1e-9) b = Math.min(b, fLeft);
    }
    if (!SB.economy.isFull(s) && s.res.kelp > CFG.GROW_KEEP) {
      var growLeft = (SB.economy ? SB.economy.growthDuration(s) : CFG.GROW_NEED) - (s._grow || 0);
      if (growLeft > 1e-9) b = Math.min(b, growLeft);       // 距下次生育
    }
    return b;
  }

  var food = {
    owns: function () { return ['res.kelp', 'famine', '_grow', 'pop', 'peak', 'famineDeaths', 'frostDeaths']; },
    /* 修正 ②：真正冻结的快照——只复制标量与 jobs 的字段副本，绝不引用 s.jobs 原对象。 */
    snapshot: function (s) {
      var j = s.jobs || {};
      return {
        kelp: s.res.kelp,
        famine: s.famine || 0,
        grow: s._grow || 0,
        pop: s.pop,
        peak: s.peak || 0,
        cold: P.isCold(s) ? P.coldSeasonMul(s) : 1,
        warm: P.warmBurningNow(s) ? (SB.CFG.WARM_RELIEF || 0) : 0,
        gm: P.globalMul(s),
        civicKelp: civicKelpPerSec(s),
        full: SB.economy.isFull(s),
        // 仅复制数值字段，断开与原对象的引用
        jobs: { gather: j.gather || 0, coralwright: j.coralwright || 0, quarrier: j.quarrier || 0,
                miner: j.miner || 0, craft: j.craft || 0, scholar: j.scholar || 0,
                scribe: j.scribe || 0, merchant: j.merchant || 0 }
      };
    },
    rate: function (s, snap) {
      // 返回该稳定区间的每秒净流量（演示用；advance 实际重算 live 状态以保与 tick 逐字等价）。
      // 返回 truthy 对象以确保调度器路径会调用 advance。
      var consume = (snap.pop) * SB.CFG.FOOD_PER; // foodUse 近似（减免在核心走 live 重算）
      return { net: (snap.civicKelp) - consume };
    },
    nextBoundary: function (s) { return foodNextBoundary(s); },
    advance: function (s, dt, snap, r) {
      // 子步推进：用 live 状态重算以获得与 tick 逐字等价的结果（snap 用于冻结语义演示）
      foodAdvanceMicro(s, dt, s.t, null);
    },
    onBoundary: function (s) {
      // 离散转换已在 foodAdvanceMicro 子步末尾处理（饿死/生育/冻死），此处无需额外动作。
    }
  };
  register('food', food);

  /* 距 kelp 净消耗穿零的秒数（仅当 consume > produce 且 kelp > 0 时有意义）。
   * 暖期宏步推进必须切在穿零点之前——否则一整块宏步会把 kelp 推成负、饥荒起点被吞。
   * 暖期（cold>=1）暖石顶回恒为 0，故 produce 用 foodRate(s,1,0) 直接算，不调 warmRelief
   * （warmRelief 带扣石副作用，边界探测里调它会污染暖石存量）。 */
  function kelpZeroLeft(s, inputs) {
    if (s.res.kelp <= 0) return 0;
    var produce = foodRateForStep(s, 1, 0, inputs);
    var consume = inputs ? inputs.consume : P.foodUse(s);
    var net = consume - produce;
    if (net <= 1e-12) return Infinity;                     // 净产出非负：kelp 不会穿零
    return s.res.kelp / net;
  }

  /* 距下一个会改写食物/人口离散状态事件的秒数（>0）。暖期宏步只推进到这个边界之前。
   * 覆盖：kelp 穿零（饥荒起点）、下次饿死、下次生育阈值、kelp 跌穿 GROW_KEEP（生育门控翻转）、
   *       季节切换（frozen 翻转）。
   * 冻伤（概率性）与污染死亡（挑战周目概率性）不在这里——它们只在 cold<1 / challenge 时
   * 发生，而暖期快速通道已用 cold>=1 + !challenge 两道闸排除，故暖期宏步内根本不掷骰。 */
  function foodEventLeft(s, inputs) {
    var CFG = SB.CFG;
    var b = foodNextBoundary(s);          // 饿死（kelp<=0 时）/ 生育阈值
    var kz = kelpZeroLeft(s, inputs);    // kelp 穿零（饥荒起点）
    if (kz < b) b = kz;
    /* kelp 跌穿 GROW_KEEP：生育门控 `kelp > GROW_KEEP` 会翻转（>则累计 _grow，≤则清零）。
     * 宏步用「步首 kelp」判门控，若步内跌穿会因近似而错判 ⇒ 在跌穿点前切回 0.1s 细步。 */
    if (!SB.economy.isFull(s) && s.res.kelp > CFG.GROW_KEEP) {
      var produce = foodRateForStep(s, 1, 0, inputs);
      var consume = inputs ? inputs.consume : P.foodUse(s);
      var net = consume - produce;
      if (net > 1e-12) {
        var dk = (s.res.kelp - CFG.GROW_KEEP) / net;
        if (dk > 1e-9 && dk < b) b = dk;
      }
    }
    if (SB.economy.seasonLeftTicks) {
      var sl = SB.economy.seasonLeftTicks(s);
      if (sl < b) b = sl;                // 季节切换：切换后可能进入冰封期，必须切回细步
    }
    return b;
  }

  /* 暖期稳定段的「粗栅格」推进（cold>=1 + 非挑战 + kelp>0 已由调用方保证）。
   * 不处理任何离散事件（kelp 穿零累计 famine / 冻伤 / 污染死亡）——那些只在 0.1s 细步里发生，
   * 调用方保证宏步内不存在这些事件。本函数只做：
   *   happyStep(dt)（dt 感知，与逐 0.1s 调用逐位等价）+ 单次 foodRate 推进 kelp + 生育阈值累计。
   * 仍走与 foodAdvanceMicro 完全相同的子函数（happyStep / foodRate / foodUse），
   * 只是把 0.1s 微步合并成至多 WARM_STEP 秒的一段，调用次数减少 WARM_STEP/0.1。 */
  function foodAdvanceWarm(s, mdt, at, emit, inputs) {
    var CFG = SB.CFG;
    s._happySnap = s.happy;                                  // 与 foodAdvanceMicro 同语义
    /* 暖期快速通道：用「步中 happy」估算 foodRate，抵消 happy 在宏步内漂移造成的系统性偏差。
     * happyStep 对 dt 线性：先走半步（s.happy 现为步中），按步中 happy 算产出，再走半步到步末，
     * 与单次 happyStep(mdt) 等价（总漂移相同），但 foodRate 取的是时间中点的 happy ≈ 时间均值，
     * 大幅压低「用步末 happy 高估产出」带来的 kelp 累积偏差（从而不级联改写下个周期的离散事件）。 */
    if (SB.economy.happyStep) SB.economy.happyStep(s, mdt * 0.5, inputs && inputs.happy);
    var warm = 0;                                            // 暖期 cold>=1 ⇒ warmBurningNow=false，恒为 0（不调 warmRelief 避免扣石副作用）
    s.warmBurning = false;
    var produce = foodRateForStep(s, 1, warm, inputs);        // 暖期 cold=1，用步中 happy
    if (SB.economy.happyStep) SB.economy.happyStep(s, mdt * 0.5, inputs && inputs.happy); // 推进到步末
    var consume = inputs ? inputs.consume : P.foodUse(s);   // 只依赖 pop（宏步内恒定），与 happy 无关
    P.addRes(s, 'kelp', produce * mdt);
    s.res.kelp -= consume * mdt;
    if (s.res.kelp < 0) s.res.kelp = 0;                     // 兜底；foodEventLeft 已切在穿零前
    s.famine = 0;                                           // 暖期非饥荒入口（kelp>0 保证），宏步内恒为 0
    // ---- 生育（与 tick 第 6 步同；事件边界已切在 _grow 阈值前，故跨阈值也安全）----
    if (!SB.economy.isFull(s) && s.res.kelp > CFG.GROW_KEEP) {
      s._grow = (s._grow || 0) + mdt;
      var growNeed = SB.economy.growthDuration(s);
      if (s._grow >= growNeed) { s._grow = 0; s.pop++; if (emit) emit(tr('ui.log.population.birth', null, '生育：一名族民降生。'), at + mdt); }
    } else if (s.res.kelp <= CFG.GROW_KEEP) {
      s._grow = 0;
    }
    s.peak = Math.max(s.peak || 0, s.pop);
    s.warmBurning = P.warmBurningNow(s);
  }

  /* 零库存、单人、无生育进度时，先照常走一步。只有两种资源的产消都为零、
   * 幸福度保持锁定，才跳过同一外层区间剩余的微步。这里检查微步会写回的字段，
   * 让旧档的残余状态先由原路径正常归位。 */
  function foodIdleCandidate(s) {
    return s.pop === 1 && s.peak >= s.pop && s.famine === 0 && s._grow === 0 &&
      Object.is(s.res.kelp, 0) && Object.is(s.res.luxury, 0) && Object.is(s.happy, 0) &&
      !P.isCold(s) && !s.warmOn && !s.warmBurning && !s.eventAllUntil && SB.CFG.GROW_KEEP >= 0;
  }

  /* =========================================================================
   * 5. 对外 API
   * =========================================================================
   * integrateFoodPop(s, dt, opts, emit):
   *   在不超过 dt 的范围内，推进食物/人口子系统。
   *   - 默认在 0.1s 栅格上重采样 happy 并重放（与「逐 0.1s tick」参考路径逐位一致）。
   *   - 暖期稳定段（cold>=1 + 非挑战 + 非饥荒）走「粗栅格」快速通道：合并成至多
   *     OFFLINE_FOOD_WARM_STEP 秒的宏步一次推进，仍调同一个 foodRate/happyStep，
   *     只减少调用次数；离散事件边界（foodEventLeft）前切回 0.1s 细步，保证
   *     饥荒死亡/生育/冻死/污染死亡计数严格 0.1s 精确。
   *   - 冻伤与污染死亡是概率性的，只在 cold<1 / challenge 时掷骰，恒走 0.1s 细步（锚定全局栅格）。
   *   - 不推进 s.t（由调用方——调度器或 drainCatchUp——统一推进）。
   *   - opts.t0：本段开始的绝对逻辑秒；省略时回退 s.t。
   *   返回实际消费的逻辑秒。
   */
  function integrateFoodPop(s, dt, opts, emit) {
    opts = opts || {};
    P.seasonTurn(s);                 // 确保 s.frozen 反映当前 s.t（与 tick 开头同）
    var at = (typeof opts.t0 === 'number') ? opts.t0 : s.t;
    var remaining = dt, guard = 0;
    var WARM_STEP = (SB.CFG && SB.CFG.OFFLINE_FOOD_WARM_STEP) || 1.0;
    // 复用只限本次调用。带事件回调时逐步读取，单人空仓先走既有的一步确认路径。
    var inputs = !emit && dt > STEP + 1e-9 && (s.challenge || !foodIdleCandidate(s)) ? {} : null;
    while (remaining > 1e-9 && guard++ < 1000000) {
      refreshFoodInputs(s, inputs);
      // 暖期快速通道：cold>=1（无冻伤）+ 非挑战（无污染概率死亡）+ kelp>0（非饥荒，famine 恒 0）。
      // 三条保证宏步内无概率/离散死亡事件，可安全用单次 foodRate 推进整段；
      // 唯一离散事件（kelp 穿零 / 生育阈值 / 季节切换）由 foodEventLeft 切在 0.1s 栅格前。
      var cold = P.isCold(s) ? P.coldSeasonMul(s) : 1;
      var challenge = !!(s.challenge);
      /* 暖期快速通道：cold>=1（无冻伤）+ 非挑战（无污染概率死亡）+ kelp>0（非饥荒，famine 恒 0）。
       * 三条保证宏步内无概率/离散死亡事件，可安全用单次 foodRate 推进整段。
       * 仅当距最近事件边界 evLeft 严格大于 WARM_STEP 才进宏步：保证「事件前整整一个 WARM_STEP
       * 都是 0.1s 细步」，事件（饥荒/生育/季节）由细步精确处理，离散计数逐位等价。
       * 否则（evLeft 小，说明 kelp 正逼近 0 / GROW_KEEP / 季节边界，处于 contested 区）
       * 直接走细步，牺牲速度换精确，避免连续量近似级联改写下个周期的离散事件。 */
      if (cold >= 1 && !challenge && s.res.kelp > 1e-9) {
        var evLeft = foodEventLeft(s, inputs);
        /* 宏步资格只看「是否还在事件边界附近（evLeft>STEP 即可）」，绝不能被 WARM_STEP 卡。
         * 原写法 `evLeft > WARM_STEP` 会导致：当 evLeft 落在 (旧档,新档] 区间时，小步长走宏步、
         * 大步长反被逼回细步 → 步子越大「被迫细步」的带宽越宽 → 细步迭代越多 → foodRate
         * 调用越多（foodEventLeft 每次含 2 次 foodRate）→ 实测 ws=8 比 ws=4 还慢 58%。
         * 改后：WARM_STEP 只限制「单步最大尺寸」，资格与步长无关；adv ≤ evLeft 仍保证
         * 宏步永不跨事件边界，离散计数逐位精确不变。 */
        if (evLeft > STEP + 1e-9) {
          var adv = Math.min(remaining, evLeft, WARM_STEP);
          if (adv > STEP + 1e-9) {
            foodAdvanceWarm(s, adv, at, emit, inputs);
            at += adv; remaining -= adv;
            continue;
          }
        }
      }
      // 细步（现有逻辑）：对齐 0.1s 栅格，推进到本栅格边界或剩余量取小。
      // 不要在生育/饥荒的阈值时刻切断微步：在线 tick 只在每个 0.1s 步末检查这些阈值，
      // 切成任意小数步会改变饥荒累计与随机数序列。
      var gridIndex = Math.floor(at / STEP + 1e-8) + 1;
      var toGrid = gridIndex * STEP - at;
      if (toGrid <= 1e-9) toGrid = STEP;
      var mdt = Math.min(toGrid, remaining);
      // 本区间内 s.t 固定。挑战、冻伤、保温和墙钟增益须由原路径处理。
      var empty = !challenge && remaining > mdt + 1e-9 && foodIdleCandidate(s);
      var noFlow = foodAdvanceMicro(s, mdt, at, emit, inputs);
      if (empty && noFlow) return dt;
      at += mdt;
      remaining -= mdt;
    }
    return dt - remaining;
  }

  SB.offline = {
    Subsystems: Subsystems,
    OWNERSHIP: OWNERSHIP,
    register: register,
    Scheduler: Scheduler,
    integrateFoodPop: integrateFoodPop,
    foodNextBoundary: foodNextBoundary,
    CFG_STEP: STEP
  };
})(typeof window !== 'undefined' ? window : globalThis);
