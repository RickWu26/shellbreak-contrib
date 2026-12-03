/* 天壳 / SHELLBREAK — 科技树数据层（五纪元 / 28 项）
 *
 * ⚠️ 本文件在 2026-09-25 之前是「死文件」：里面那份 44 项五纪元树用的是另一套经济
 * （藻食/壳礁/研究、冰窟/藻食田/礁矿、12 职业），与跑着的游戏完全不重合，
 * 且没有在 index.html 里加载、没有任何模块读它。
 * 现按用户拍板「根据科技树对整个游戏进行改造」整体重写：
 *   —— **数据挂到现有经济上**（7 资源 / 4 职业 / 13 建筑 / 已调好的 8-14h 节奏不动），
 *   —— **科技树成为整局推进的骨架**：尤里卡揭示 → 投科技研究 → 解锁建筑/职业/效果
 *      → 本纪元关键节点全清 → 进入下一纪元 → 显示下一纪元的尤里卡条件 → 循环
 *      → 破壳纪（工业）才解锁破冰祭坛（奇迹装置）。
 *
 * 数据结构
 *   era  —— 所属纪元（1..5）
 *   cost —— 研究所需科技
 *   key  —— 关键节点。本纪元 key 全清 ⇒ 进入下一纪元
 *   free —— 免费项：揭示即掌握，不花科技（防「研究资源自己锁死研究资源」的死锁）
 *   reqs —— 前置科技 id，全部掌握才可在树上选它
 *   cond —— 尤里卡条件。未达成则该节点保持「未知」，不显示在可研究列表里
 *   eff  —— 研究完成后生效。见下方「闭合效果词表」
 *
 * ── 闭合效果词表（改动前先读）──
 * 本文件只承认下面这些键。多一个键就多一处「研究完没反应」的可能，
 * 所以每加一个键，必须同时把 economy.js / shell.js 的算式改到读它（见 SB.tech.mul）。
 *   乘区（默认 1）   gather 采集产出 ｜ food 藻食产出 ｜ sci 科技产出 ｜ craft 加工产出
 *                    fuel 地热产出 ｜ smelt 矿砂→精铁（骨工法已于 2026-09-27 随骨材线删除）
 *                    miracle 祭坛削壳
 *   加区（默认 0）   warm 抗寒上限 ｜ coef 破壳系数 ｜ house 住房（生育速率）
 *                    ｜ kelpCap 藻食上限
 *   特殊             season 季节减产（0..1，越大越不挨冻）
 *   解锁             unlockBuild [建筑 id] ｜ unlockJob [职业 id]
 *
 * 尤里卡条件（cond.t）种类，与 src/tech.js 的判定逐个对应：
 *   default           开局即可见
 *   built  {b,n}      该建筑累计达到 n 级
 *   total  {n}        建筑总级数达到 n
 *   res    {r,n}      某资源存量达到 n
 *   gathered{r,n}     该资源累计产出达到 n
 *   rate   {r,n}      该资源每秒产出达到 n
 *   pop    {n}        人口达到 n
 *   job    {j,n}      某职业人数达到 n
 *   techs  {n}        已掌握科技数达到 n
 *   coef   {n}        破壳系数达到 n
 *   eraTechs{era,n}   某纪元已掌握科技数达到 n
 *
 * ── 依赖深度（改 reqs 之前必读）──
 * reqs 只决定「树上哪些节点能同时点亮」，**不决定研究顺序**：真正卡节奏的是尤里卡条件
 * （cond），而 canStudy 的纪元闸门又把跨纪元的提前研究一并挡掉。所以压深度不会让任何
 * 科技提前到本纪元之前——它买来的是**同层并行度**：
 *   压平前，纪元三是「冶炼 → 烟囱炉 → 机械」三段串着走，玩家没有选择，只有等待；
 *   压平后这三项与精铁术同时可点，同一段时间里第一次出现了方向之争。
 *
 * 2026-09-25 压平（用户拍板「压深度」，把主干直链打散成网状）：
 *   压平前  11 层，最深 shellBreaker = L10，主干一根串到底：
 *             craftT→smelt→ironpeak→keel→ignition→turbine→ballistics→siegeT→shellBreaker
 *   压平后   7 层，最深 shellBreaker = L6
 *             L0×7  L1×4  L2×3  L3×5  L4×6  L5×2  L6×1
 * 手法定式：**给深层节点补一根浅层宽基做旁路**，而不是把原有的深层前置删掉。
 *   例：匠作除「骨工法」之外再挂「凿珊瑚」（开局默认可见），这条线就不必再从骨工法
 *       一路等下去——旁路是加出来的，主干一条没动。
 * ⚠️ 6 层是这棵树的**硬下限**，不是没做到：
 *      shellBreaker ≥ siegeT+1 ≥ ballistics+2 ≥ turbine+3 ≥ ignition+4 ≥ hearthfire+5 = L6
 *   每一段「≥1」都有证据：热泉井由点火术解锁、热泉井是涡轮的尤里卡条件、
 *   地热产出速率是冲击弹道的尤里卡条件、破壳系数 9 是破冰工程学的尤里卡条件。
 *   想最深压到 L5，只能删祭坛链上的某一环（那是在改终局内容），不是改 reqs 能解决的。
 * ⚠️ 改 reqs 的两条自查：
 *   ① 「尤里卡条件与 requiredTech 不能指向同一件东西」——见 smelt / 热泉炉 那条注。
 *   ② 新加的浅层前置，它的 cond 必须**已经能达成**，否则等于给这个节点又加了一把锁；
 *      反过来，若换掉的深层前置本来就会被某条 cond 逼着去研究，那它留在 reqs 里只是
 *      把树画成一条链，不产生任何额外顺序约束（精铁术换父就是这种情形）。
 */
(function (root) {
  'use strict';
  var NS = (root.TB = root.TB || {});
  var SB = (root.SB = root.SB || {});

  /* ── 纪元 ──
   * 五个纪元 = 一整局的推进骨架，与「破壳系数 / 削壳进度」这条主线的关系：
   *   纪元一 暗流 → 摸到珊瑚与骨材
   *   纪元二 冷焰 → 学会保温与加工（匠人）
   *   纪元三 硫泉 → 热泉炉出精铁
   *   纪元四 洋流 → 热泉井出地热
   *   纪元五 破壳 → 祭坛凿穿最后 25%，奇迹装置在此解锁
   * 与人类技术史的顺序刻意相反（火→力→电），见 docs/TECH_TREE_v0.2.md §1.1。 */
  var ERAS = [
    { id: 1, name: '暗流纪', motto: '摸到石头', color: '#6FE3D2', glyph: '一',
      desc: '水下生命的萌芽' },
    { id: 2, name: '冷焰纪', motto: '第一次有光', color: '#7FE9C8', glyph: '二',
      desc: '在冰冷的海渊留下光与热' },
    { id: 3, name: '硫泉纪', motto: '材料革命', color: '#FF7A45', glyph: '三',
      desc: '铸剑为犁，抑或熔犁为剑' },
    { id: 4, name: '洋流纪', motto: '借力', color: '#4FC3F7', glyph: '四',
      desc: '从手摇曲柄开始' },
    { id: 5, name: '破壳纪', motto: '工业化', color: '#F2C14E', glyph: '五',
      desc: '突破天穹，终见群星' },
    { id: 6, name: '初生纪', motto: '出壳', color: '#9B7BFF', glyph: '六',
      desc: '更广阔的世界' },
    /* ERA7（2026-10-17 实装 · spec docs/ERA7_TECHS_SPEC_v0.1.md）：名称/口号/配色为提议值，待用户拍。
     * 关键节点 = 火箭研究（rocket）——研成即推进入本纪元；本纪元终局无 key，靠星空探索/星图线收尾。 */
    { id: 7, name: '繁星纪', motto: '离开摇篮', color: '#FF8ED4', glyph: '七',
      desc: '星间飞行' },
    /* ERA8（2026-10-18 实装 · spec docs/ERA8_TECHS_SPEC_v0.1.md v0.3）。关键节点 = 生物材料（biomat）。
     * 颜色深空蓝紫（与繁星纪粉区分）；glyph 八；口号「星海为家」。 */
    { id: 8, name: '探索纪', motto: '星海为家', color: '#6E5BD6', glyph: '八',
      desc: '自摇篮至新世界' },
    /* ERA9（2026-10-19 实装）：名称/口号/配色为提议值。颜色太阳金，与 era8 深紫、era7 粉拉开。
     * ⚠️ 2026-10-20 ERA10 实装后本纪元**不再是终局**：层顶「星球改造」已改 key:true
     *    （ERA9 原本零 key ⇒ eraProgress.done 恒真，加 ERA10 会令玩家进 ERA9 后瞬跳）。
     *    星球改造本就是绝热材料/强人工智能的前置，拿它当门不挡任何正常路线。 */
    { id: 9, name: '寻光纪', motto: '以光为帆', color: '#FFC857', glyph: '九',
      desc: '捕获更遥远的光' },
    /* ERA10（2026-10-20 实装 · 用户 ERA10 科技表）：名称/口号/配色为提议值，待用户拍。
     * 关键节点 = 星球改造（terraform，ERA9 层顶，见上注）——研成即推进入本纪元。
     * 纪元内部三层无 key：L1 绝热材料/强人工智能/引力弹弓 → L2 近恒星轨道建设/空间矢量控制/
     * 继承繁星之人（孤儿）→ L3 大统一方程；终局靠戴森球进度（双达标取小）收尾。
     * 颜色星环青 #4FD1C9，与 ERA9 金 / ERA8 紫 / ERA7 粉拉开。 */
    { id: 10, name: '驭星纪', motto: '以星为盾', color: '#4FD1C9', glyph: '十',
      desc: '以星为炉' },
    /* ERA11（2026-11-16 用户拍板 · spec docs/ERA11_VEIL_SPEC_v0.1.md §6）：纪元名「α」。
     * 《掀起帘幕》（beyond_veil）原是唯一 key；2026-11-21 加 ERA12 后 key 后移到本纪元
     *   最后一项科技（relativistic_weapon）——beyond_veil 若仍是 key，学完它即 done ⇒
     *   advanceEra 把玩家瞬推到 era12，跳过 era11 六项科技（见 ERA11_12_SPEC §1）。
     * ⚠️ 必须与 ERA10 的 unified_field 同设 key:true，否则停在 ERA10 的存量档在加本项后
     *    会因 keysOf(10) 空 ⇒ done 恒真而瞬跳两级（见 ERA11 spec §7 #1 硬阻塞）。 */
    { id: 11, name: 'α', motto: '帷幕之后', color: '#E8D9FF', glyph: 'Α',
      desc: '以轮回为阶' },
    /* ERA12（Ω，2026-11-21 · spec docs/ERA11_12_SPEC_v0.1.md §1）：名称/口号仍为提议值；配色沿用设计基线。
     * 六项科技（starfrontier → ascend_dimension，layer 26–28）全在掀幕清档后从 era1 重爬至此。
     * ⚠️ era11 的 key 已从 beyond_veil 后移到 era11 最后一项（relativistic_weapon，见 P2）——
     *    否则加本纪元后 E.length=12，学完 beyond_veil 会被 advanceEra 瞬间推到 era12，
     *    跳过 era11 六项科技阶段。era12 本身零 key ⇒ 抵达即终点（p.era>=E.length 自然停）。 */
    { id: 12, name: 'Ω', motto: '边界之外', color: '#A6E7FF', glyph: 'Ω',
      desc: '向帷幕之外' }
  ];

  var TECHS = [
    /* ═════════ 纪元一 · 暗流（12 项 · 四层） ═════════
     * 2026-09-26 用户重排（原 7 项单层 → 现 12 项四层）。四层的形状是刻意的：
     *   层一「记事」   —— 只有一个动作：学会记下昨天
     *   层二「下手」   —— 四个方向同时打开（时间 / 材料 / 食物 / 石头）
     *   层三「加深」   —— 前一层拿到的东西被加工成第二层成果（科技 / 食物 / 更准的周期 / 金属）
     *   层四「成事」   —— 前三层攒够了才谈得上盖东西
     * 这样玩家每往上一层都看得见「我上一个选择带来了什么」，而不是一堆平铺的名词。
     * 成本带 25…600。⚠️ 2026-09-27 用户按猫国形态重新定价后，**层深与价格已不成比例**：
     *   最贵的青铜术 600 落在层四，最便宜的凿珊瑚 25 落在层二 ——「层越深越贵」这条
     *   旧口径已失效（见下面七项各自的定价注）。
     * ⚠️ **layer 是列号（x 轴），不是「第几层」这个order** —— 2026-09-26 用户两次纠正都
     *    指向同一件事：他要的是**文明 6 那种科技树**（节点按行列摆在横卷上、前置之间画
     *    连线、横向滚动看后面的纪元），不是带「第 N 层」小标题的竖排列表。
     *    竖排列表里「层一」和「层二」读起来是上下并列，看不到先后；摆成列之后
     *    「结绳在最左、历法往右一列」才是用户要的形状。
     *    行（y 轴）不由数据定，由 tech.js 的 layout() 分配（同列不许撞行），见那里。 */
    /* ⚠️ 结绳的尤里卡条件**同时就是「科技面板的开门条件」**——这是全树唯一一个不靠玩家
     * 投科技、也不靠玩家自己去点开的节点（docs/TECH_TREE_v0.3.md §2.1）。
     * 顺序是刻意的：建成第 5 座深海藻场 ⇒ 弹叙事窗 ⇒ 科技页翻开 ⇒ 结绳已在树上（已掌握）⇒ 往下铺。
     * 【为什么 cost 还是 0】它不花科技。科技是研究资源，若「学者职业」自己要花科技去换，
     * 整棵树开局死锁。canStudy 对 cost 为 0 的项直接返回 false，所以它由 discover() 的
     * 0 科研点但必须手动点研究（不再揭示即掌握）：面板开门条件就是它的尤里卡条件
     * （建成第 5 座深海藻场），揭示了玩家仍需点一下才掌握、解锁学者职业。
     * 【为什么不是开局 default】面板在开门前根本不显示，cond 写 default 会让
     * 「开门」这件事变成纯 UI 开关，与树上那条 built kelp n=5 说两套话。 */
    { id: 'writing',    name: '结绳',   icon: 'assets/tech-icons/era-1/era1-rope-knots.png', era: 1, cost: 0,   branch: 'know', free: false, key: false, reqs: [], layer: 1,
      cond: { t: 'built', b: 'kelp', n: 5 },
      eff: { unlockJob: ['scholar'] },
      note: '0 科研点但需手动研究：建成第 5 座深海藻场即揭示并开放研究，玩家点一下才掌握、解锁学者。层一开门节点。' },

    /* ── 层二 · 下手 ──
     * 四项同时可点：玩家在同一刻第一次有「往哪边走」的选择。
     * 四个尤里卡条件刻意分属四种不同的「玩家行为」（攒 / 建 / 点 / 没人），
     * 这样不管玩家开局怎么玩都能点亮其中两项，不会卡在「非得先做某件事」。 */
    /* 【科技定价 2026-09-26 二调】era1 ×0.64、era2 ×0.74（era3-5 不动），四舍五入到 5。
     * 依据（用户拍板「科技太慢了，降消耗」）：探针实测 rational 时间线，
     * era1 全程 1-2 学者、没有潮纹馆，每项干等 28-44 分钟（间隙 = 成本 ÷ 0.03，sci 是唯一约束），
     * era1 用 7.6% 的科技点数占了 61% 的科技时间；潮纹馆上线后 era2-5 合计 9725 sci 只花 3.0h。
     * 锚点：era1 每项 1 学者 ≤ 25 分钟 / 2 学者 ≤ 15 分钟（cost ≤ 0.03×1500 ≈ 45-65）。
     * ⚠️ 代价：rational 破冰时长会随之跌破 8h 下限（已在标定债清单，等标定轮重锚窗口）。
     * 【前情】同一天早些时候我为救一次 balance 死锁，把它改成 `free: true`（开局默认可见），
     *   理由写的是「珊瑚匠锁在付费科技后面 ⇒ 开局死锁」。**那个理由本身没错，
     *   解法选错了**：死锁的成因是 sim 的 bot 不会「点手动采集按钮」，
     *   而 config.js 的 GATHER 那条手动口子本来就是留给玩家的破局路径 ——
     *   与其改科技解锁（产品侧设计），不如让 sim 走玩家那条路。
     * 【改回后的开局（用户 2026-09-26 拍板）】珊瑚匠照旧锁在这项科技后面，
     *   于是首座礁口巢的珊瑚 5 只能靠手动点「采珊瑚」攒：手速 1 次/秒约 50 秒、
     *   3 次/秒约 17 秒。这是真实玩家的开局第一步，不是 bug。
     * ⚠️ 配套的两处（少了它们撤回之后会重新死锁，别只改这里）：
     *   ① `sim/balance.mjs` 主循环在珊瑚匠解锁前模拟手动点击入账；
     *   ② `sim/e2e.mjs` 用真实点击路径断言「手动采集珊瑚能建起首座礁口巢」。
     * 「住房是真闸门」照样成立 —— 闸门是容量，不是材料。 */
    { id: 'coralcut',   name: '凿珊瑚', icon: 'assets/tech-icons/era-1/era1-coral-cutting.png', era: 1, cost: 25,  branch: 'live', key: false, reqs: [], layer: 2,
      cond: { t: 'default' },
      eff: { unlockJob: ['coralwright'] },
      note: '珊瑚匠随之开放。首座礁口巢的珊瑚得先靠手动凿——攒够了再解放一个职业。' },

    { id: 'quarry',     name: '采石',   icon: 'assets/tech-icons/era-1/era1-stone-quarrying.png', era: 1, cost: 30,  branch: 'live', key: false, reqs: [], layer: 2,
      cond: { t: 'res', r: 'coral', n: 40 },
      eff: { unlockJob: ['quarrier'] },
      note: '采石工产「石头」。cond 用珊瑚存量而不是时间：玩家攒够了自然会去凿石头，\n      *   这也是石头这条线第一次在树上露面（它后面要养石屋）。' },

    { id: 'plant',      name: '种植',   icon: 'assets/tech-icons/era-1/era1-cultivation.png', era: 1, cost: 30,  branch: 'live', key: false, reqs: [], layer: 2,
      cond: { t: 'res', r: 'kelp', n: 60 },
      eff: { farm: 0.50, unlockBuild: ['kelpstore'] },
      /* ⚠️ 这不是「多一个产藻食的职业」，而是**同一个人换了身份**——
       * 采集者职业在掌握本项之后显示名变成「农民」（folk.jobName），产出 +50%（farm 乘区）。
       * 另开一个 farmer id 会让玩家在两个产同一资源的职业之间无从取舍。
       * cond 用「存量 60」而不是「已经研究别的」：它是层二，不需要前置。
       * ⚠️【2026-09-26 第三轮加 unlockBuild】用户拍板「种植解锁海藻仓，对标粮仓」——
       *   藻食的储存能力从此挂在**生存支**的第一项上（有吃的 ⇒ 才谈得上存得住），
       *   与猫国 barn 由「Pottery/早期科技」带出场的节奏同构。
       *   这条以前挂在储藻术（warmkeep，era2）上，era1 完全没有藻食扩容手段。 */
      note: '采集者 → 农民，藻食产出 +50%，并解锁海藻仓。同一个人换了身份，不是新职业。' },

    { id: 'calendar',   name: '历法',   icon: 'assets/tech-icons/era-1/era1-calendar.png', era: 1, cost: 40,  branch: 'know', key: true,  reqs: [], layer: 2,
      cond: { t: 'gathered', r: 'kelp', n: 200 },
      /* 【2026-09-30 用户拍板：去掉历法的「季节减产收窄」效果】
       * 历法现在**只**是信息型奖励：掌握后 seasonMeta 才返回海底火山周期名与读数
       * （见 economy.seasonMeta / ui/render-environment.js renderEnv），不再动任何产量。
       * 季节减产的收窄改由**海潮占卜（tiddivine.season 0.18）单独提供**，避免两档叠加；
       * 若哪天想让历法也收窄，把下面这行加回来即可：eff: { season: 0.25 }。
       * ⚠️ 历法仍是纪元一关键节点（与石工一起推进纪元），去掉收窄不影响它的 key 地位。
       * 【「看得见」在哪】seasonMeta(s) 在历法掌握后才返回周期名与读数，
       *   未掌握时玩家只看到一句「看不出规律」——信息型奖励（海底 lens 铁律 3）。 */
      effectDesc: '信息奖励：显示海底火山的周期阶段与读数；不影响资源产出。',
      note: '关键节点。' },

    /* ── 层三 · 加深 ── */
    /* 书写 = 原「治学」（scholarT）改名 + 提前，并**接管潮纹馆的解锁**。
     * 用户规格：书写可以建立潮纹馆（对标猫国图书馆），同时学者产出 +25%。
     * 【为什么 id 还是 scholarT 没换】换 id 会污染存档默认表与所有按 id 取的算式，
     *   而这里要换的只是名字与定位；`s.techs.scholarT` 在老档里照常读得到。
     * 【为什么 cond 从「已有学者」改成「已有学者 + 潮纹馆已露头」】
     *   原来的 cond 是 job scholar n=1（研究完结绳就达成了），那几乎等于免费送；
     *   现在它要解锁潮纹馆，得让玩家先真的开始想事情再给工具。 */
    /* ⚠️ 2026-10-05 用户拍板：**书写 400 → 150**（理由同「农民产出过高」那轮 ——
     *    era1 点价整体偏高，书写卡在 400 会让「潮纹馆 + 学者 +25%」这条线太晚才启动）。
     *    era1 合计随之 2875 → **2625**（对猫国同期 14630 = 17.9%）。
     * ⚠️ 2026-09-27 用户全新定价（era1 点价从「按时间反推 2h」掀翻成「按猫国形态给」）：
     *    畜牧 200 / 采矿 200 / 海潮占卜 350 / 书写 150(原400) / 石工 500 / 青铜术 600 / 保温法 500，
     *    合计 2625（不含免费的结绳与层二四项中的凿珊瑚 25 / 采石 30 / 种植 30 / 历法 40，
     *    那四项按用户指示未动）。对照猫国同期累计 14630 点 ⇒ 本作仍是其 17.9%。
     *    ⚠️ 这批数字**推翻**了 09-27 早前那轮「era1 压到 2h」的全部实测结论
     *      （205 / 224 / 230 / 265 / 385 那串档位与 1.65h / 1.75h / 2.84h 那些读数，
     *       来源是已删除的 sim/balance.mjs，**不可复现、已作废，别再引用**）。
     *    ⚠️ 排他的另一条结论仍然有效：era1 的时长不是点价决定的，是
     *      「人口 / 藻场 / 住房」节律在托底 —— 把成本抹成 0 整局反而更慢（48h 凿不穿）。
     *      所以这批涨价**不会**线性拉长 era1，真正的瓶颈仍在那三个 cond。 */
    { id: 'scholarT',   name: '书写',   icon: 'assets/tech-icons/era-1/era1-writing.png', era: 1, cost: 150,  branch: 'know', key: false, reqs: ['writing'], layer: 3,
      cond: { t: 'job', j: 'scholar', n: 1 },
      eff: { sci: 0.25, unlockBuild: ['library'] },
      note: '潮纹馆（原「聆听巢」）的解锁项 + 学者产出 +25%。层三。' },

    { id: 'herd',       name: '畜牧',   icon: 'assets/tech-icons/era-1/era1-herding.png', era: 1, cost: 200,  branch: 'live', key: false, reqs: ['plant'], layer: 3,
      cond: { t: 'built', b: 'kelp', n: 6 },
      eff: { unlockBuild: ['warmnest'] },
      /* 「深海鱼牧场」= 现有 warmnest（保温巢）的深海化改名。
       * 【为什么不是新建筑】猫国 pasture 那一格（省口粮）我们已经有了 warmnest，
       *   用户说的「深海鱼牧场，消耗少量珊瑚 + 藻食」正好就是 warmnest 的成本
       *   （catnip 100 + wood 10 那个配比）。再做一个省口粮建筑 = 两个同效果建筑。
       * 【为什么把解锁从「保温法」移到这里】原 warmnest.requiredTech 是纪元二那项
       *   （现已删除的 insulation），而用户规格里的「保温法」在新结构里是**暖石开关**
       *   （不再解锁建筑），所以省口粮这个建筑必须由畜牧来开，否则会没人解锁。 */
      note: '解锁深海鱼牧场（省口粮）。猫国 pasture 位，本作改名为鱼牧场。' },

    { id: 'tiddivine',  name: '海潮占卜', icon: 'assets/tech-icons/era-1/era1-tide-divination.png', era: 1, cost: 350, branch: 'know', key: false, reqs: ['calendar'], layer: 3,
      cond: { t: 'res', r: 'science', n: 30 },
      eff: { season: 0.18 },
      /* 用户规格：活跃产出 +43%、休眠 −37%。
       * 海潮占卜**单独**把季节减产再收窄 0.18（历法自 2026-09-30 起不再收窄，本项是唯一收窄来源），
       *   寒流季裸倍率 0.25 → 1-(1-0.25)×(1-0.18) = 0.385。
       * ⚠️ ADD 表里 season 是**累加**项（tech.js 的 ADD.season = 1）—— 若日后历法重新加回 season，
       *   两项会叠加 0.25 + 0.18 = 0.43，而不是覆盖。
       *   （见历法上方那段注）—— 现在两项一起真正生效了。
       * 数值不必逐位对齐「43/37」——那两个数描述的是手感（波动更明显、更可预测），
       * 真正要锁的是「比裸季更窄一档」，标定那轮调一个数即可。 */
      note: '比裸季更窄：海底火山的周期波动被读得更死（活跃更旺、休眠更枯），是唯一的季节收窄来源。' },

    { id: 'mining',     name: '采矿',   icon: 'assets/tech-icons/era-1/era1-mining.png', era: 1, cost: 200,  branch: 'live', key: false, reqs: ['quarry'], layer: 3,
      cond: { t: 'res', r: 'stone', n: 30 },
      eff: { unlockJob: ['miner'], unlockBuild: ['siltpit'] },
      /* 矿工产「金属」（silt 这个 **id** 对应的显示名）+ **伴生暖石**；砂矿坑同门解锁，
       * 只给矿工金属产出 +20%/级、自己一克不产（2026-09-26 对齐猫国，见 config 砂矿坑注）。
       * ⚠️ cond 要求石头 30 而不是直接 default：它挂在采石之后，
       *   玩家先摸到石头、再发现石头里还能刨出金属——顺序感来自 cond 而不是 reqs。
       * ⚠️ 建筑侧也挂了 requiredTech:['mining']（双写一致），e2e「建筑解锁来源」守着两边。 */
      note: '解锁矿工与砂矿坑：矿工产金属、伴生暖石（保温法开关的燃料）；砂矿坑把金属产出再提两成。' },

    /* ── 层四 · 成事 ──
     * 三项都要先有前三层的东西才露面，所以这一层是「兑现」而不是「选择」。 */
    { id: 'masonry',    name: '石工',   icon: 'assets/tech-icons/era-1/era1-masonry.png', era: 1, cost: 500, branch: 'survive', key: true, reqs: ['quarry'], layer: 4,
      cond: { t: 'res', r: 'stone', n: 100 },
      /* ⚠️ 2026-09-27 加了 `unlockJob: ['scribe']`：市政页的开门条件（市政点产出口）
       *    与这一项是**同一个科技**——石工 = 「文明成型」那一刻，同时给出住房第二档、
       *    议事厅、书手。这样市政页不会在书手还没解锁时就开着一个空页面。
       *    ⚠️ 书手解锁项只能挂在这一项上：era1 的其它科技要么太早（人口还少、抽人抽不起），
       *       要么已经被别的职业占掉（凿珊瑚→珊瑚匠、采石→采石工、采矿→矿工、书写→学者）。
       *    解锁机制本身走 folk.js 的反查表（eff.unlockJob ⇒ 职业），无需新造。
       * ⚠️ 「开启市政树」那句承诺的兑现口径：议事厅**建筑**由本项解锁（一直如此），
       *    而市政**页面**的开门判据是「议事厅建成 ≥ 1 级」（civics.panelOpen，派生、不存档）。
       *    议价效果（每级降造价、逐级递减）仍在 economy.costOf / hallMulAt，与产市政点是两件事并存。
       *    ⚠️ 2026-10-29 起议价首级是 2.5% 且**逐级等比递减**（不再是「每级 −2%」的线性），
       *       具体数走 economy.hallInfo，别在这里写死。 */
      eff: { unlockBuild: ['coralhouse', 'hall'], unlockJob: ['scribe'] },
      note: '解锁石屋（人口上限 +4）、议事厅与书手。关键节点，本纪元收尾。' },

    { id: 'bronze',     name: '青铜术', icon: 'assets/tech-icons/era-1/era1-bronze-working.png', era: 1, cost: 600, branch: 'live', key: false, reqs: ['mining'], layer: 4,
      cond: { t: 'res', r: 'silt', n: 60 },
      eff: { unlockBuild: ['workshop'] },
      note: '解锁工坊：珊瑚→骨材、矿砂→精铁两条加工线的物理前提。' },

    /* ⚠️ 这里**没有任何 eff.warm**：抗寒上限已经跟着纪元二那项「御寒术」一起删掉了
     *    （用户规格里从来没有过它，是我重排时自己造的）。删干净之后 tech.js 的
     *    `warm` 乘区也没有了生产者，于是 economy.warmCap 只读建筑侧（保温巢/热泉炉的等级）。
     * ⚠️ 不要「顺手加回 eff.warm 让面板好看」——那会让 保温法 与已删的御寒术 效果重复。
     *    保温法这层的全部兑现物就是下面这个暖石开关。
     * ⚠️ id 用的是 `thermal` 而不是沿用 `insulation`：`s.techs` 是存档默认表的键，
     *    migrate 按 id 过滤老档，换 id 等于给「保温法」换了一个存档身份。 */
    { id: 'thermal',    name: '保温法', icon: 'assets/tech-icons/era-1/era1-thermal-insulation.png', era: 1, cost: 500, branch: 'survive', key: false, reqs: ['mining'], layer: 4,
      cond: { t: 'res', r: 'warmstone', n: 20 },
      /* ⚠️ 这里**故意没有 eff**。整个兑现物就是下面那个暖石开关，顶回多少由
       *    SB.CFG.WARM_RELIEF 决定，接线在 economy.warmRelief → foodRate。
       * ⚠️ 别改成 `eff: { season: 0.25 }` —— 理由**不是**「seasonMul 不读 m.season」：
       *    那条路 2026-09-26 已修好（暖石顶回与历法收窄现在是**相加**，见 economy.seasonMul）。
       *    现在的理由是**效果重复**：纪元一已有一项「历法」专门负责收窄季节减产，保温法再给
       *    一份 season，两项叠在同一个乘区里，玩家只读到「又收窄一次」却分不清是谁给的。
       *    保温法的身份就是「开一个开关」。
       * ⟨历史：修好之前，凡是写了 `eff.season` 的科技都只改到 seasonMeta 那个面板读数 ——
       *   生产路径传 0（= 没烧暖石）把 m.season 整个顶掉 ⇒ 面板说收窄 25%、实账一点没变。
       *   当时在这里留了「千万别写 eff.season」的警告，但警告写给了保温法，
       *   真正挂着这个 eff 的历法反倒一直没被覆盖。⟩
       * 【为什么 cond 要暖石 20】暖石只有矿工产、且是伴生（SB.UNIT.warmstone 0.05），
       *   要求存量 20 等于要求玩家真的雇了矿工——这条线的存在感全在这里。 */
      eff: { },
      unlockDesc: '解锁暖石开关：寒流季启用后按文明规模烧暖石（随破壳系数增长），抵消部分季节减产并免除冻伤。' },

    /* ── 以下三项随纪元一重排一起处理 ──
     * reefwork / warmkeep / tidewatch：原纪元一成員，重排后移到纪元二（见下）。 */

    /* ═════════ 纪元二 · 冷焰（4 项 · 90/110/110/150） ═════════
     * 「第一次有光」：照明（生活层面的光）+ 铁器（技术层面的光）。
     * ⚠️ 2026-09-28 重排：这一层原先是 礁石术 / 储藻术 / 保暖术 三项（其中保暖术还是个
     *    空壳：它解锁的 hearth 建筑已于 2026-09-26 删除），用户拍板**全部废弃重做**，
     *    只留下面两项 + 下面靠后的匠作 / 通识。 */
    /* 照明：解锁压舱库。
     * ⚠️ 用户规格原话「不需要尤里卡直接显示」⇒ **故意不写 cond**，不是漏写。
     *    不写 cond 的科技走 default 分支直接露面，与写 `cond:{t:'always'}` 等价但更短。
     * ⚠️ 解锁权双写：这里的 eff.unlockBuild 与 config 里 `ballast.requiredTech` 指向同一项
     *    （同 kelpstore/plant 的老规矩；⚠️ 2026-09-28 礁石平台删除后，本项只解锁压舱仓一座），e2e「建筑解锁来源」守着两边一致。
     * ⚠️ eff.kelpCap 是**加法**量 ⇒ 藻食上限 +200，与其它仓储加成同口径。 */
    /* ⚠️ 2026-09-28 用户拍板：**照明升为纪元二关键节点**（原话：「工程学和照明吧」——
     *    指补回 era2 的 key 节点）。背景：删掉「通识」后 era2 一个 `key:true` 都不剩，
     *    `eraProgress` 的 `done >= keysTotal`（0>=0）恒真 ⇒ 一进 era2、下一次 pump 就
     *    自动跳到 era3，本纪元的内容玩家来不及玩。现在 key = 照明 + 工程学两项，
     *    era2 的推进重新有账可查。 */
    { id: 'lighting',  name: '照明',   icon: 'assets/tech-icons/era-2/era2-lighting.png', era: 2, cost: 800,  branch: 'live', key: true, reqs: [], layer: 1,
      eff: { kelpCap: 200, unlockBuild: ['ballast'] },
      note: 'Civ6: Pottery 位 · 藻食第一次有了「可以存下来」的意思（藻食上限 +200）。' },

    /* 铁器：解锁热泉炉与工坊里的铁质工具三件。
     * ⚠️ 尤里卡条件为什么是「库存金属 60」而不是别的数，两个方向都有硬约束：
     *    · **上限**：cond 判的是**当前库存**，而 CAP_BASE.silt = 200（压舱仓每级 +120）。
     *      N 一旦 > 200，玩家会撞上「攒不到 N → 研究不了铁器 → 也就建不了压舱仓」
     *      这条自锁链；就算 ≤ 200，只要要求「得先建成压舱仓才攒得到」也一样锁死。
     *    · **下限**：矿工 SB.UNIT.silt = 0.09/人/秒 ⇒ 单人攒到 60 约需 11 分钟，
     *      而 era2 整代原本只跑 8 分钟。嫌长**直接调这个 n**，别顺手改 UNIT/上限系数
     *      ——动那些会连累整局时长账（用户拍板的标定纪律：一次只动一个旋钮）。
     * ⚠️ 本项**不给 eff.unlockTool**：铁质工具的解锁权挂在 TOOLS[].need 上，
     *    由 workshop.blocked() 真读（改 blocked 之前它一直是死字段，见 workshop.js）。
     *    「解锁一件工具」这件事本来就属于工坊而不是科技效果表，写在这里会造出一个
     *    没有任何代码去读的死键 —— 与 craftRatio / capOf 少括号那两处是同一类病。 */
    /* ── 纪元二 · 第二层（2026-09-28 用户规格：由「照明」引出）──
     * 【为什么照明会分叉成两条】照明本身不产出、也不解锁职业，它只是把「看得见」
     *   这件事坐实了 ⇒ 下一步自然要问「看得见之后能去哪」（导航）与「看得见之后
     *   能把谁派出去」（马术）。两条共用同一个前置是本层的形状，不是我硬凑的。 */
    /* 导航：灯塔的解锁项。
     * ⚠️ 尤里卡条件「压舱库 3 级」的可达性（逐项核过，不是拍的）：
     *    · 压舱仓由「照明」解锁（本层第一项），玩家研究完照明即可建；
     *    · 首级 120 珊瑚，ratio 1.15 ⇒ 三级累计约 461 珊瑚；
     *    · 珊瑚唯一来源 = 珊瑚匠（SB.UNIT.coral 0.5/人/秒），开局 1 人转珊瑚匠约 15 分钟。
     *    ⇒ 不会自锁（压舱仓不是本项的前置，只是本项的条件）。
     * ⚠️ 不能写成「建成灯塔 x N」：灯塔正是本项解锁的，条件指向的东西在自己身上
     *    —— 与「匠作 / 匠人 ≥ 2」是同一类自指错误（见匠作那段的注）。 */
    { id: 'navigation', name: '导航',  icon: 'assets/tech-icons/era-2/era2-navigation.png', era: 2, cost: 1000, branch: 'live', key: false, reqs: ['lighting'], layer: 2,
      cond: { t: 'built', b: 'ballast', n: 3 },
      eff: { unlockBuild: ['lighthouse'] },
      note: 'Civ6: Sailing 位 · 光落在远处的礁石上，才知道那边有什么。' },

    /* 马术：马具的解锁项（工坊里那件，效果待补）。
     * ⚠️ 本项**不给 eff.unlockTool**：与「铁器」同理 —— 「解锁一件工具」属于工坊，
     *    挂在 TOOLS[].need 上由 workshop.blocked() 真读。写 unlockTool 会造出一个
     *    全仓无人读取的死键（它目前只在注释里出现过一次，没有任何实现）。
     * ⚠️ 尤里卡条件「牧场 8 级」：深海鱼牧场由纪元一「畜牧」解锁，首级 kelp 100 + coral 10，
     *    ratio 1.15 ⇒ 8 级累计约 1373 藻食 + 137 珊瑚。可达，且牧场不是本项的前置。 */
    { id: 'horsemanship', name: '马术', icon: 'assets/tech-icons/era-2/era2-horsemanship.png', era: 2, cost: 1200, branch: 'live', key: false, reqs: ['lighting'], layer: 2,
      cond: { t: 'built', b: 'warmnest', n: 8 },
      eff: {},
      unlockDesc: '解锁工坊工具「马具」；购买后商人奢侈品产出 +50%。' },

    { id: 'ironwork',  name: '铁器',   icon: 'assets/tech-icons/era-2/era2-ironwork.png', era: 2, cost: 800, branch: 'survive', key: false, reqs: [], layer: 1,
      cond: { t: 'res', r: 'silt', n: 60 },
      eff: { smelt: 0.40, unlockBuild: ['furnace', 'barracks'], unlockJob: ['soldier'] },
      note: 'Civ6: Iron Working 位 · 金属第一次不只是存货，是能敲出东西的材料。' },

    /* ⚠️ 「御寒术」（原 id `insulation`，Civ6 Construction 位，解锁保温巢 + 抗寒上限）
     *    已于 2026-09-26 **整项删除** —— 用户规格里从来没有过它，是我重排时自己造的，
     *    而且它和纪元一层四的「保温法」重名、效果（抗寒上限）也完全重复。
     *    删它要连带改两处，漏了就会埋雷：
     *      ① 下面保暖术原来的 reqs 是 insulation —— 留着它这项永远点不亮，
     *         现已改为空 reqs，它自己有 cond「骨材 50」当门槛，跟礁石术/储藻术同级；
     *      ② tech.js 的乘区表与 effectText 名册里的 `warm` 键 —— 保温法那项的抗寒上限
     *         一并撤掉，否则抗寒会变成一串没人读的死键（读的人还会踩到 undefined ⇒ NaN）。
     *    保温巢的解锁已挪到纪元一的畜牧，暖壳石由保暖术解锁。 */

    /* ⚠️ 原「治学」已于纪元一重排时改名「书写」并提到纪元一（它现在是层三，解锁潮纹馆）。
     * ⚠️ 2026-09-28 用户指令：**「通识」这一项已整体删除**（「我没设计过的科技，删掉」，
     *    等都等着重新设计）。它挂着三样东西，一起说明，免得重设时漏：
     *    ① `key: true` —— 它是纪元二的**关键节点之一**，`tech.keysOf` 的分子分母都拿它
     *       当分母；删掉后纪元二少一个关键节点（不会卡住推进，但推进条件里的权重变了）。
     *    ② `eff: { coef: 0.5 }` —— 破壳系数 **+0.5**；这一项没了，破壳系数从此少这 0.5。
     *    ③ 大图书馆的 `need`（见 config.js 奇观表那处注）——已一并清空。
     *    ⇒ 重设时如果还要「知识推动破壳」这条轴，它得换个位置落回来。 */

    /* ⚠️ 2026-09-28 用户指令：**「匠作」这一项已整体删除**（「我没设计过的科技，删掉」，
     *    等都等着重新设计）。⚠️ 它是**整棵树里最贵的一次删除**，因为它同时是三样东西：
     *    ① **匠人职业（`jobs.craft`）的唯一解锁口**：职业解锁只有一条通路——反查各科技的
     *       `eff.unlockJob`（folk.js 的 JOB_TECH 建表）。`eff:{unlockJob:['craft']}` 是
     *       全树里唯一给 craft 的那些 ⇒ 删掉后 `jobs.craft` **恒为 0**（folk 自动派工那步
     *       会把人分到别的职业上）。匠人是地热算式的一项，所以地热也跟着归零。
     *    ② 四项纪元三科技的**唯一前置**：冶炼术 / 烟囱炉 / 机械 / 精铁术原先都写
     *       `reqs:['craftT']` ⇒ 这四项的前置已一并清空成 `reqs: []`（即纪元内立即可研究），
     *       否则它们会变成四个**永远点不动**的科技。重设时把前置填回来即可，字段语义不变。
     *    ③ 纪元二第三层里「生活」那一支的中间节点 ⇒ 现在 `coralcut` 之后那一层是空的。
     *    ⚠️ 这里曾经记着一条**自指尤里卡**的教训（条件写成「匠人 ≥ 2」会让条件要求在它自己
     *       解锁的东西上，于是永假）——那条教训本身没错，但它保护的那一项已经没了，
     *       连同注释一并删除，别照抄。 */

    /* ═══ 纪元二 · 第三层（2026-09-28 用户规格）═══════════════════════
     * 【本层的形状】用户原话：「铁器引出工程学」「导航引出数学」「导航引出构架术」。
     *   所以 reqs 分别挂在 **ironwork / navigation / navigation** 上，不是把三条都
     *   塞给同一项 —— 「谁引出谁」就是这个层级的形状，别为了整齐改成一条链。
     * 【为什么数学与构架术同从「导航」分出】方向定了，接下来自然要问两件不同的事：
     *   「怎么算」（数学，研究所那条线）与「怎么搭」（构架术，绳那条线）。
     * 【三项的尤里卡条件只有两个】工程学与数学用户给了，构架术没给 ⇒ 不写 cond
     *   （default 分支直接露面，与 lighting / ironwork 同口径），不是漏写。 */
    /* ⚠️ id 是 `engineeringT` 而不是 `engineering`：era5 那一项**已经占用了
     *    `engineering`**（工程兵团，cost 805 / coef 1.2）。两项共用同一个 id 时
     *    `s.techs['engineering']` 只有一个键 —— 研究任一项都会把另一项当成已掌握，
     *   而且 byId 只会返回表里靠前的那一条。这类冲突不报错、不 NaN，只是悄悄错。
     *   与 craftT / loreway / siegeT / ironpeak 用的是同一套 `XxxT` 后缀习惯。 */
    /* 【为什么 eff 是空的】解锁物（铁制支架的配方、两道扩容升级项）写在它们自己的
     *   表里（CRAFTS[].need / UPGRADES[].need），由 workshop 的 blocked 真读 ——
     *   与铁质三件工具、马具完全同构。在 eff 里再写一个 `unlockUpgrade` 键会造出
     *   一个全仓无人读取的死键（同 unlockTool 那个教训），而且面板会显示一个
     *   玩家点进去发现没有兑现物的东西。 */
    /* ⚠️ 2026-09-28 用户拍板：**工程学也升为纪元二关键节点**（与照明一起，见上面 lighting
     *    那条注）。两项 key 的位置一头一尾：照明在 layer 1（进门就见），工程学在 layer 3
     *    且吃「热泉炉 3 级」这道尤里卡 ⇒ era2 的推进被钉在「本纪元真的玩过一遍」上，
     *    而不是进门即过。 */
    { id: 'engineeringT', name: '工程学', icon: 'assets/tech-icons/era-2/era2-engineering.png', era: 2, cost: 1500, branch: 'live', key: true,
      reqs: ['ironwork'], layer: 3,
      cond: { t: 'built', b: 'furnace', n: 3 },
      eff: {},
      unlockDesc: '解锁工坊配方「铁制支架」，以及压舱库、藻食库扩容升级。' },

    /* 【尤里卡「拥有 1000 科技点」的可达性，逐项核过】
     *   · 判的是**当前库存**（`t:'res'`），不是累计产出 —— 用户口径「拥有」，
     *     且这样它与纪元四点火术那条 `rate`（产出速率）门槛形成「攒够 / 跑起来」的区分。
     *   ⚠️ science 在 CAP_BASE 里**故意没有键** ⇒ capOf 恒 Infinity ⇒ 无上限可撞，
     *     不存在「攒 1000 却被仓储卡住」的自锁（与 culture 同口径）。
     *   · 代价：按 SB.UNIT.sci = 0.15/人/秒，1 位学者要 111 分钟才攒够 1000；
     *     3 位学者 + 3 级潮纹馆（×1.3）约 28 分钟；8 位学者约 10 分钟。
     *     ⇒ 可达，但**不是顺手就到**的：它要求玩家在攒满之前先把科技点攒着别花。
     *     这个「卡流程」的代价是**标定权**，数字照规格写死在这里，等用户对账。 */
    { id: 'mathematics', name: '数学',   icon: 'assets/tech-icons/era-2/era2-mathematics.png', era: 2, cost: 1800, branch: 'know', key: false,
      reqs: ['navigation'], layer: 3,
      cond: { t: 'res', r: 'science', n: 1000 },
      eff: { unlockBuild: ['institute'] },
      note: 'Civ6: Writing 位 · 有了方向才量得出距离。解锁研究所。' },

    /* 【为什么 eff 只有 craftRatio：+5% 走的是「工艺制作效率」那条轴】
     *   猫国那个数叫 craftRatio（工坊顶部那一行），本作 workshop.craftRatio 的三个来源
     *   是「工坊建筑等级 / 海潮方碑奇观 / 这一项」。⚠️ **别把它当成 T.craft**：
     *   `T.craft`（烟囱炉 +15%、壳铸 +30%）是**精铁加工产出**乘区，作用于热泉炉那条线；
     *   `craftRatio` 是**工艺制作产出**乘区，作用于工坊制造石梁那条线。两个名字都带
     *   「craft」，是本项目最容易误接的一对 —— 接错了不报错，只是研究完工坊没反应。 */
    { id: 'scaffoldT',   name: '构架术', icon: 'assets/tech-icons/era-2/era2-scaffolding.png', era: 2, cost: 1600, branch: 'live', key: false,
      reqs: ['navigation'], layer: 3,
      eff: { craftRatio: 0.15 },
      unlockDesc: '解锁工坊配方「绳」。' },


    /* ═════════ 纪元三 · 硫泉（5 项 · 300/300/390/390/390） ═════════
     * 材料革命：钢与热液能上线。破壳从「能不能活」变成「要凿多久」。 */
    /* ⚠️ 2026-09-29 整表替换：旧 6 项（冶炼术/烟囱炉/机械/精铁术/深潜/壳骨）删除，
     *   改「钢 + 热液能」新线。key = 学徒制 + 金属精炼（见各自行 key:true）。
     *   旧「热泉炉解锁权」那 3 段注已废（热泉炉的解锁权早归铁器，与纪元三无关）。 */
    { id: 'apprentice', name: '学徒制', icon: 'assets/tech-icons/era-3/era3-apprenticeship.png', era: 3, cost: 3000, branch: 'survive', key: true, reqs: [], layer: 1,
      cond: { t: 'tools', ids: ['tool_ironSickle', 'tool_ironAxe', 'tool_ironPick'] },
      eff: {},
      unlockDesc: '解锁砂矿坑升级「鱼骨矿井」；购买后矿工金属产出 +50%、伴生暖石 +400%。' },

    /* 马镫的尤里卡 = 5 名商人（cond 'job'）。与马具(tool_harnes) 是独立乘区：
     *   马具走 toolMul(merchant)、马镫走工坊升级 upg_horseshoe(luxuryMul 0.5)，
     *   economy 商人行两处相乘 ⇒ 合计 +100%。 */
    { id: 'horseshoe',  name: '马镫',   icon: 'assets/tech-icons/era-3/era3-horseshoe.png', era: 3, cost: 4500, branch: 'live', key: false, reqs: [], layer: 1,
      cond: { t: 'job', j: 'merchant', n: 5 },
      eff: {},
      unlockDesc: '解锁工坊升级「马镫」；购买后商人奢侈品产出 +50%，可与工具「马具」叠加。' },

    /* 教育前置 = 学徒制 + 数学。尤里卡 = 三级研究所（built institute n=3）。
     * 大学(工坊升级 upg_university) 与 阿尔巴达(奇观 wonder_albada) 的解锁权各自写在其表。 */
    { id: 'education',  name: '教育',   icon: 'assets/tech-icons/era-3/era3-education.png', era: 3, cost: 8000, branch: 'know', key: false, reqs: ['apprentice', 'mathematics'], layer: 3,
      cond: { t: 'built', b: 'institute', n: 3 },
      eff: {},
      unlockDesc: '解锁研究所升级「大学」（学者科技产出 +60%/级）和奇观「阿尔巴达热液大学」。' },

    /* 金属精炼前置 = 学徒制。尤里卡 = 完成鱼骨矿井（装 upg_fishbonemine，cond 'upgrade'）。
     * 尤里卡查鱼骨矿井、unlockBuild 查汽轮机/工坊——两件不同节点，不互锁。 */
    { id: 'metalrefine', name: '金属精炼', icon: 'assets/tech-icons/era-3/era3-metal-refining.png', era: 3, cost: 6500, branch: 'survive', key: true, reqs: ['apprentice'], layer: 2,
      cond: { t: 'upgrade', id: 'upg_fishbonemine' },
      /* 水体污染挑战的《潮汐往复机》挂在本枝（设计文档 v11 §3.1「科技 金属精炼」）。
       * ⚠️ **必须与 building 的 requiredTech 同枝**：building-shape 的
       *   「建筑侧 requiredTech 与科技侧 unlockBuild 不冲突」断言就是钉这一条
       *   （曾经写错到 industrialize 上 ⇒ 挑战周目里潮汐往复机永远建不出来，
       *    而 building 自己找 metalrefine ⇒ 判定与解锁权分家，这是最隐蔽的一类断链）。 */
      eff: { unlockBuild: ['hydroturbine', 'hydroshop', 'tidemachine'] },
      note: 'Civ6: Metalurgy · 完成鱼骨矿井即掌握。解锁热液汽轮机 / 热液工坊 / 潮汐往复机 / 自动工坊 / 钢制零件。',
      unlockDesc: '解锁工坊配方「钢制零件」。' },

    /* ═══ ERA3 精铁·钢提速（用户 2026-10 设计）：黑烟囱炼铁 ─══
     * 复用「铁器」的 smelt 乘区（乘法叠加，零接线风险）。非 key，不动纪元推进分母。
     * layer 2 ≤ 前置 metalrefine(L2)。 */
    { id: 'blacksmoker', name: '黑烟囱炼铁', icon: 'assets/tech-icons/era-3/era3-blacksmoker.png', era: 3, cost: 7000, branch: 'survive', key: false, reqs: ['metalrefine'], layer: 3,
      cond: { t: 'built', b: 'furnace', n: 3 },
      eff: { smelt: 0.25 },
      note: '黑烟囱（海底热液喷口）的炽热矿浆富含铁硫，经富集提纯后炼铁更出铁。精铁产出 ×1.25（与「铁器」乘法叠加）。' },

    /* 城堡前置 = 工程学（engineeringT，纪元二第三层）。尤里卡 = 启用三槽政体
     * （autocracy/oligarchy/classical_republic，新 cond 'gov'，排除酋邦制 tribe 1 槽）。
     * 城堡(工坊升级 upg_castle) 解锁权写在工坊表。 */
    { id: 'castle',     name: '城堡',   icon: 'assets/tech-icons/era-3/era3-castle.png', era: 3, cost: 10000, branch: 'live', key: false, reqs: ['engineeringT'], layer: 3,
      cond: { t: 'gov', wild: 3 },
      eff: { unlockBuild: ['fortress'] },
      unlockDesc: '解锁议事厅升级「城堡」；购买后降低建筑造价，每级为纪元三及之前有上限资源 +50 容量、市政点 +0.05/秒。' },
    { id: 'siegeT', name: '攻城学', icon: 'assets/tech-icons/era-3/era3-siegecraft.png', era: 3, cost: 7500, branch: 'know', key: false, reqs: ['horseshoe'], layer: 3,
      cond: { t: 'warPower', n: 1000 },
      eff: {},
      unlockDesc: '解锁工坊升级「回旋迸石机」（战争行动对敌国规模损耗 +10%）。' },

    /* ═════════ 纪元四 · 天壳工程（6 项 · 2万~7.5万） ═════════
     * ⚠️ 2026-09-30 用户重设计：旧五项（点火术/涡轮/测壳/洋流/壳铸）**整体删除**，换成下面六项。
     *    key = 天壳观测 + 倒置搭建（首尾各一）—— 纪元推进 = 清 key → 推进，缺一不可。
     * ⚠️ 旧项被别处引用的残留：era5 的 ballistics / engineering 两条 reqs 是 `['turbine']`，
     *    用户拍板「纪元五科技全部重置」 ⇒ 这两条 reqs 悬空（不可达，**不报错**），
     *    与「破冰死锁待重设」同状态处理 —— 不在这里顺手改写，等纪元五整体重做时一起处理。
     * ⚠️【绝对层级是 3/4/5，不是用户表里写的 1/2/3 —— 这不是我改的设计】layer 在 techs.js 里是
     *    **全局列号**（era1 = L1~4、era2 = L1~3、era3 = L1~3、旧 era4 = L2~5），不是「纪元内第几层」。
     *    e2e 那条「没有科技的前置比它自己更深一层」拦的是 **`reqs 那一项的 layer ≤ 自己的 layer`**：
     *    天壳观测的前置是「教育」(era3 L3)、印刷术的前置是「金属精炼」(era3 L2)
     *    ⇒ 本纪元最浅的一项只能是 L3，否则那条断言当场红。用户表里的三行形状原样保留：
     *    天壳观测 + 印刷术同行(L3)、物理/银行业/热力学同行(L4)、倒置搭建独自一行(L5)。 */
    { id: 'shellwatch', name: '天壳观测', icon: 'assets/tech-icons/era-4/era4-shellwatch.png', era: 4, cost: 20000, branch: 'know', key: true,
      reqs: ['education'], layer: 3,
      cond: { t: 'zoneLvl', zone: 'academy', n: 35 },
      eff: { unlockBuild: ['observatory'] },
      note: 'Civ6: Astronomy · 关键节点。学术区铺到 35 级，天壳才第一次能被天天盯着看。' },

    { id: 'printing', name: '印刷术', icon: 'assets/tech-icons/era-4/era4-printing.png', era: 4, cost: 25000, branch: 'know', key: false,
      reqs: ['metalrefine'], layer: 3,
      cond: { t: 'built', b: 'hydroshop', n: 3 },
      eff: { unlockBuild: ['coralfarm'] },
      note: 'Civ6: Printing · 热液工坊三级开版。字能印了，珊瑚也能催了。' },

    { id: 'physics', name: '物理', icon: 'assets/tech-icons/era-4/era4-physics.png', era: 4, cost: 40000, branch: 'know', key: false,
      reqs: ['shellwatch'], layer: 4,
      /* 「完成所有钢铁工具的升级」= 钢镰/钢斧/钢镐三件都买断。与学徒制同一 cond 类型。 */
      cond: { t: 'tools', ids: ['tool_steelSickle', 'tool_steelAxe', 'tool_steelPick'] },
      eff: {},
      unlockDesc: '解锁工坊配方「脚手架」和砂矿坑升级「深层矿井」（矿工开始伴生钛）。' },

    { id: 'banking', name: '银行业', icon: 'assets/tech-icons/era-4/era4-banking.png', era: 4, cost: 40000, branch: 'live', key: false,
      reqs: ['printing'], layer: 4,
      cond: { t: 'zoneLvl', zone: 'trade', n: 35 },
      eff: { unlockBuild: ['bank'] },
      /* ⚠️ 2026-10-06 用户口径「贸易区合计 70 改成 35」—— 但**代码里原本是 100**
       *   （2026-09-30 ERA4 实装时按用户规格表落的「贸易区百级」，note 也写着「百级」）。
       *   本轮按用户的**目标值 35** 执行，note 一并改掉，否则科技树上写着「35 级」以外的
       *   旧数字会与实际门槛矛盾（文案 ≠ 门槛 = 又一个面板撒谎点）。 */
      note: 'Civ6: Banking · 贸易区 35 级，账本才比货值钱。' },

    { id: 'thermo', name: '热力学', icon: 'assets/tech-icons/era-4/era4-thermodynamics.png', era: 4, cost: 50000, branch: 'survive', key: false,
      reqs: ['metalrefine'], layer: 4,
      /* 用户 2026-09-30 澄清：「热液泵」= **热液汽轮机**(hydroturbine)。 */
      cond: { t: 'built', b: 'hydroturbine', n: 5 },
      eff: {},
      unlockDesc: '解锁工坊升级「高压气泵」；购买后热液汽轮机的热液能产出 +50%。' },

    /* ═══ ERA4 精铁·钢提速（用户 2026-10 设计）═══
     * 海流锻钢：钢的产出乘区 steelMul（新键，economy 接线 2 行）。非 key。layer 4 ≤ thermo(L4)。
     * 热泉回流：建筑原料效率 bldEff（新键，economy 接线 furnace+shop 原料×0.6）。
     *   与「海流锻钢」分工 = 效率≠产出：海流锻钢放大钢产能，热泉回流让两栋建筑少耗原料（同产出）。
     *   对热泉炉 = 金属+暖石各×0.6；对热液工坊 = 金属×0.6（热液能是 flow、不是原料，不进本键；其「效率」=steelMul，已另立）。
     *   ⚠️ 2026-10-17：资源名一律按**显示名**写（silt 显示名 = 金属，见 config-content 资源表顶部）；
     *      旧注释与 note 里的「砂矿」是改名前的旧称（砂矿坑仍是建筑名，别混），已订正。
     *   两者均非 key，不动纪元推进分母。layer 4 ≤ physics(L4)/thermo(L4)。 */
    { id: 'hydrocarbur', name: '海流锻钢', icon: 'assets/tech-icons/era-4/era4-hydrocarbur.png', era: 4, cost: 55000, branch: 'survive', key: false, reqs: ['thermo'], layer: 5,
      cond: { t: 'built', b: 'hydroshop', n: 3 },
      eff: { steelMul: 0.30 },
      note: '用洋流的机械力锻打钢坯（海上版锻钢）。钢产出 ×1.30（新乘区 steelMul，与废钢锻造加法叠加）。' },

    { id: 'ventrecir', name: '热泉回流', icon: 'assets/tech-icons/era-4/era4-ventrecir.png', era: 4, cost: 45000, branch: 'survive', key: false, reqs: ['physics'], layer: 5,
      cond: { t: 'built', b: 'furnace', n: 5 },
      eff: { bldEff: -0.4 },
      /* 玩家向显式文案（用户 2026-10-17 反馈「原料消耗 ×0.6」没写清 = 哪栋建筑、哪样原料）：
       *   bldEff 自动生成只会印出「原料消耗 ×0.6」⇒ 写 effectDesc，tech.effectText 入口优先读它
       *   （见 tech.js 那张 LABEL 表上方的注释）。放这里而不是改 LABEL：文案是**逐项**的，
       *   写进通用键名会把「热泉炉/热液工坊」钉死在一个本该通用的键上。
       * 建筑名会被 render-info 的 linkInfoNames 自动挂成可点链接，玩家能跳去看两栋建筑各自的原料表。 */
      effectDesc: '热泉炉（金属+暖石 → 精铁）与热液工坊（金属 → 钢）的原料消耗 ×0.6（−40%）；只省原料，产能不变。',
      note: '更深热泉的循环工艺：热泉炉省金属+暖石、热液工坊省金属，各 ×0.6（−40%）＝同产出只耗六成原料，产能不变。' },

    { id: 'invert', name: '倒置搭建', icon: 'assets/tech-icons/era-4/era4-inverted-construction.png', era: 4, cost: 75000, branch: 'survive', key: true,
      reqs: ['physics'], layer: 5,
      cond: { t: 'pop', n: 50 },
      eff: { scaffoldCostSave: 0.25 },
      effectDesc: '所有建筑、工坊升级与奇观的脚手架需求 −25%；不影响其他材料。',
      unlockDesc: '解锁奇观「天壳切削器」；建成后科技与市政产出各增加相当于天壳观测站等级的百分比。' },
    { id: 'ballistics', name: '弹道学', icon: 'assets/tech-icons/era-4/era4-ballistics.png', era: 4, cost: 40000, branch: 'survive', key: false,
      reqs: ['physics'], layer: 5,
      cond: { t: 'campaignStage', n: 1 },
      eff: {},
      unlockDesc: '解锁工坊升级「金属弹丸」（战争行动对敌国规模损耗 +30%）。' },

    /* ═════════ 纪元五 · 破壳（6 项 · layer 5/5/5/6/6/7） ═════════
     * 工业化。破冰祭坛（奇迹装置）的解锁仍走 config 的 miracle.requiredTech（见下方别处），
     * 本纪元只负责把「破壳纪」的科技线铺到收尾的 key 节点（天穹钻机）。
     * ⚠️ 6 项分两层半：layer 5 = 三项（工业化 / 普及教育 / 渊海地质学），
     *    layer 6 = 两项（高压热机 / 天壳地质学），layer 7 = 关键节点天穹钻机。
     *    推导（e2e 的「前置 layer ≤ 自身 layer」拦着，不能更低）：
     *      era4 最深 invert=L5 ⇒ 本纪元任何项 ≥ L5；
     *      工业化/普及教育/渊海地质学前最深 L4(physics/thermo) ⇒ 自身 L5；
     *      高压热机/天壳地质学前 L5(invert) ⇒ 自身 L6；
     *      天穹钻机前 L5+L6 ⇒ 自身 L7。 */
    /* ⚠️ cost 为**暂定值**（用户表未给成本），量级对齐 era4（shellwatch 2万 → invert 7.5万），
     *    顺延到 8万~15万。最终数值等用户标定轮拍板，不在本轮定死。 */
    { id: 'industrialize', name: '工业化', icon: 'assets/tech-icons/era-5/era5-industrialization.png', era: 5, cost: 80000, branch: 'survive', key: false,
      reqs: ['thermo'], layer: 5,
      /* ⚠️ 2026-10-07 修：原来写 `r:'hydro'`，而 rates().hydro 是**净消耗（取负）** ⇒
       *    这个条件恒不成立（负数永远 ≥ 不了 10），工业化**永不揭示**、热锻工厂永不可达，
       *    且表面只表现为「尤里卡那行显示的是被吃掉的那一截」。
       *    「产出达到 10/s」要的是**总生产** ⇒ 读 rates().hydroSupply（供给侧）。 */
      cond: { t: 'rate', r: 'hydroSupply', n: 10 },
      eff: { unlockBuild: ['hotforge'] },
      note: 'Civ6: Industrialization · 热液能产出达到 10/s。解锁热锻工厂。' },

    /* ── 水体污染挑战专属（2026-11-02 · docs/challenge-ocean-pollution-design.md §3.4）──
     * 【装罐填埋】热液汽轮机额外耗 5 金属/秒/级（steelFlow 里直扣，暖石耗照旧），
     *   换取汽轮机那一枝污染产出 −50%（economy.pollutionSplit 的 canfillMul）。
     *   它是本挑战的**核心取舍**：省污染，但要拿金属去填 —— 金属线本来就吃热液能，
     *   于是「治理」本身也变成一条间接排污的链。
     * ⚠️ `challengeOnly: 'waterpollution'`：只在挑战周目可研究（tech.challengeOnlyOk）。
     *   ⚠️ 别写成 `true`（那等于 drift_terra）。
     * ⚠️ `resCost: { silt: 4000 }`：本作第一个「还要掏库存」的科技，走 tech.js 的
     *   resCostList 四同源通道（门禁/实扣/文案/面板）。 */
    { id: 'canfill', name: '装罐填埋', icon: 'assets/tech-icons/era-5/era5-canfill.png', era: 5, cost: 80000, branch: 'survive', key: false,
      reqs: ['industrialize'], layer: 6, challengeOnly: 'waterpollution',
      resCost: { silt: 4000 },
      eff: {},
      effectDesc: '热液汽轮机每秒额外消耗 5 金属（每级），其污染产出 −50%。',
      note: '把废气封进旧罐子埋回海床：汽轮机额外耗 5 金属/秒/级，该类污染源 −50%。' },

    { id: 'pubedu', name: '普及教育', icon: 'assets/tech-icons/era-5/era5-public-schooling.png', era: 5, cost: 90000, branch: 'know', key: false,
      reqs: ['printing', 'physics'], layer: 5,
      cond: { t: 'rate', r: 'science', n: 100 },
      eff: { unlockBuild: ['school', 'military_academy'] },
      note: 'Civ6: Public Schooling · 科学产出达到 100/s。解锁学校（每名鲛人 +0.1 科技/秒、+0.1 市政/秒，每级）。' },

    { id: 'abyssgeo', name: '渊海地质学', icon: 'assets/tech-icons/era-5/era5-abyssal-geology.png', era: 5, cost: 100000, branch: 'know', key: false,
      reqs: ['physics'], layer: 5,
      cond: { t: 'upgrade', id: 'upg_deepmine' },
      eff: { warmMul: 1.0 },
      effectDesc: '矿工伴生暖石产出 +100%。',
      note: 'Civ6: Seafaring · 完成深层矿井升级。暖石 +100%。' },

    { id: 'highthermo', name: '高压热机', icon: 'assets/tech-icons/era-5/era5-high-pressure-engine.png', era: 5, cost: 110000, branch: 'survive', key: false,
      reqs: ['industrialize'], layer: 6,
      cond: { t: 'upgrade', id: 'upg_hppump' },
      eff: {},
      unlockDesc: '解锁工坊升级「热回收改造」「废钢锻造」和奇观「高压热机管道」；奇观提供热液能 +10/秒。' },

    { id: 'shellgeo', name: '天壳地质学', icon: 'assets/tech-icons/era-5/era5-shell-geology.png', era: 5, cost: 120000, branch: 'know', key: false,
      reqs: ['invert'], layer: 6,
      /* 2026-11-05 纠正：用户要的是「破壳 25% 就能研究科技」，不是 75%。
       * n = **已削掉**的壳比例（brokenRatio = 1 − rOf），0.25 ⇒ 早期即可解锁
       * 「共振钻头」配方与整条天穹钻机科技链。
       * ⚠️ 可达性上限仍是 1 − FLOOR_AT = 0.75（自动段最多削到 brokenRatio 0.75）：
       *    门槛一旦 > 0.75，钻机建成前永远够不到，而钻机的前置又依赖本科技 ⇒ 死锁。
       *    0.25 远低于该上限，无死锁风险。 */
      cond: { t: 'shell', n: 0.25 },
      eff: {},
      unlockDesc: '解锁工坊配方「共振钻头」和工坊升级「倒置工程学」（所有建筑造价 −20%）。' },

    { id: 'skydrill', name: '天穹钻机', icon: 'assets/tech-icons/era-5/era5-sky-drill.png', era: 5, cost: 150000, branch: 'know', key: true,
      reqs: ['abyssgeo', 'shellgeo'], layer: 7,
      cond: { t: 'wonders', ids: ['wonder_shellcutter', 'wonder_presspipe'] },
      eff: {},
      unlockDesc: '解锁奇观「天穹钻机」。' },

    /* ═════════ 纪元六 · 太空（10 项 · layer 8/9/10） ═════════
     * 出壳之后的工业线。layer 全局 8/9/10（skydrill 是 L7，本纪元整体 +7）。
     * 纪律：eff 只用受支持的 unlockBuild；其余解锁（配方/升级/奇观/工艺效果）走各自
     *   `need` 字段 + 直接读 s.techs，不在 eff 里放没有消费者的死键。
     * 成本量级对齐 era5 的 8万~15万，整段抬到 15万~80万（太空线更靠后）。 */
    { id: 'minipump', name: '热液泵小型化', icon: 'assets/tech-icons/era-6/era6-minipump.png', era: 6, cost: 150000, branch: 'live', key: false, reqs: ['skydrill'], layer: 8,
      cond: { t: 'rate', r: 'hydroSupply', n: 50 },
      eff: {},
      /* 解锁工坊配方「钛金板件」及工坊升级「合金仓储」（need:'minipump'）。
       * 猫国口径：纯钛=冶炼产出，钛合金=工坊制造（钛作原料）；本作钛已存在（矿工伴生），
       * 钛金板件是工坊用钛合成的制造料，不是首次引入钛。 */
      unlockDesc: '解锁工坊配方「钛金板件」（50 钛制成 1 个），以及扩容升级「合金仓储」。' },

    { id: 'modpart', name: '可替换部件', icon: 'assets/tech-icons/era-6/era6-modpart.png', era: 6, cost: 150000, branch: 'live', key: false, reqs: ['skydrill'], layer: 8,
      cond: { t: 'built', b: 'hotforge', n: 3 },
      eff: {},
      /* 工坊区自动建造由 s.techs.modpart 解锁（2026-10-17 修复死注释：habitat.TECH_AUTO_ZONES
       *   现在真的接了 modpart:['workshop']——此前全库无科技侧接线，开关从未出现过）；
       *   通用仓储扩容由工坊升级「合金仓储」提供。 */
      unlockDesc: '解锁工坊区自动建造。',
      note: '解锁工坊区自动建造。' },

    { id: 'chemistry', name: '化学', icon: 'assets/tech-icons/era-6/era6-chemistry.png', era: 6, cost: 400000, branch: 'know', key: true, reqs: ['modpart'], layer: 9,
      cond: { t: 'wonders', ids: ['wonder_great_library', 'wonder_albada'] },
      /* 水体污染（2026-11-02）：太阳能基站（+3 热液能/秒、不排污）的解锁权双写在这里，
       * 与 BUILDINGS.solarstation.requiredTech 同源。非挑战周目里那座建筑被
       * challengeOnly 挡着，解锁权写着也不会露出来（不会出现「科技说解锁了、建筑却没有」）。 */
      eff: { unlockBuild: ['researchlab', 'solarstation'] },
      /* 关键节点（科技线高潮）。研究实验室：+10%/级（软30/硬50 递减）科技产出 + 降科研消耗-2%/级。
       * 学者→科学家（读 s.techs.chemistry，folk.jobName 同构于农民改名）。 */
      note: '解锁研究实验室（每级+10%科技产出 软30/硬50 递减 + 科研消耗-2%/级，造价全钛金板件）；完成后学者改称科学家。关键节点。' },

    { id: 'engraving', name: '刻纹腐蚀术', icon: 'assets/tech-icons/era-6/era6-engraving.png', era: 6, cost: 350000, branch: 'know', key: false, reqs: ['chemistry'], layer: 10,
      cond: { t: 'res', r: 'tidalRecord', n: 1000 },
      eff: {},
      /* 潮纹记录制造消耗-20%（读 s.techs.engraving，workshop 成本端乘 0.8）。 */
      effectDesc: '潮纹记录制造消耗 −20%。' },

    { id: 'sealbin', name: '密闭水仓', icon: 'assets/tech-icons/era-6/era6-sealbin.png', era: 6, cost: 300000, branch: 'live', key: false, reqs: ['modpart', 'minipump'], layer: 9,
      cond: { t: 'gathered', r: 'titanium', n: 200 },
      eff: {},
      /* 工艺物品封闭藻仓（craft_sealbin，need:'sealbin'）+ 温水藻场升级（upg_warmalgalfarm，need:'sealbin'）。 */
      unlockDesc: '解锁工坊配方「封闭藻仓」和工坊升级「温水藻场」；购买升级后，每级藻场额外提供 +0.5 科技点/秒，且不受季节影响。' },

    { id: 'refine', name: '精炼', icon: 'assets/tech-icons/era-6/era6-refine.png', era: 6, cost: 300000, branch: 'live', key: false, reqs: ['minipump'], layer: 9,
      cond: { t: 'rate', r: 'warmstone', n: 100 },
      eff: {},
      /* 精铁(ironFlow)/钢(steelFlow/汽轮机) 暖石消耗-30%（读 s.techs.refine，economy 暖石扣减端乘 0.7）。
       * ⚠️ 钛是矿工伴生、不吃暖石，旧「钛合金暖石-30%」是死效果，已删。 */
      effectDesc: '生产精铁和钢时，暖石消耗 −30%。' },

    { id: 'specfuel', name: '特种燃料', icon: 'assets/tech-icons/era-6/era6-specfuel.png', era: 6, cost: 600000, branch: 'live', key: false, reqs: ['refine'], layer: 10,
      cond: { t: 'tech', id: 'refine' },
      eff: {},
      /* 热液汽轮机暖石消耗-30%（读 s.techs.specfuel，hydroAlloc 暖石需求乘 0.7）。
       * ⚠️ 尤里卡「完成精炼研究」= 前置同义（用户拍板不动），属冗余已知。 */
      effectDesc: '热液汽轮机运行时，暖石消耗 −30%。' },

    { id: 'exostruct', name: '壳外建筑', icon: 'assets/tech-icons/era-6/era6-exostruct.png', era: 6, cost: 800000, branch: 'live', key: true, reqs: ['sealbin'], layer: 10,
      cond: { t: 'shell', n: 1 },
      eff: {},
      /* 关键节点（破壳后太空线终点）。星空观测站升级（upg_starscope，need:'exostruct'）：
       * 天壳观测站→星空观测站，科技产出+40%、每 tick +1 星空探索（耗1热液能，可开关）；
       * 深空探测手动按钮（耗热液能换星空探索）。星空探索 = 轻量版星图进度（星图系统晚点立项）。
       * ⚠️ exostruct 只解锁星空探索资源显示（0/s）；实际产出由 upg_starscope 提供（economy.hydroAlloc 读 upgSum('starExplore') 判定）。 */
      unlockDesc: '解锁「星空观测站」升级和深空探测功能；购买升级后科技产出 +40%、每秒增加 1 星空探索，并消耗热液能（可开关）。' },

    { id: 'hotforge_hammer', name: '热力锻锤', icon: 'assets/tech-icons/era-6/era6-hotforge-hammer.png', era: 6, cost: 350000, branch: 'live', key: false, reqs: ['minipump'], layer: 9,
      cond: { t: 'built', b: 'hotforge', n: 5 },
      eff: {},
      /* 新自动工艺槽位（读 s.techs.hotforge_hammer，workshop.slotCap 加 1）。 */
      effectDesc: '自动制作槽位 +1。' },

    { id: 'modtrans', name: '现代化交通', icon: 'assets/tech-icons/era-6/era6-modtrans.png', era: 6, cost: 700000, branch: 'live', key: false, reqs: ['minipump'], layer: 10,
      cond: { t: 'built', b: 'canal', n: 20 },
      eff: {},
      /* 奇观总物流站（wonder_logistics，need:'modtrans'）：王国潮道升级为鲛货两用物流管网，
       * 与市政《城市设计》的全国快速物流通道互锁翻倍（互锁机制属批次3）。 */
      unlockDesc: '解锁奇观「总物流站」；建成后王国潮道每级提供 +1% 工艺效率。若同时建成「全国快速物流通道」，该通道的精铁/钢产能加成翻倍。' },

    /* ═════════ 纪元七 · 观星（9 项 · 全局 layer 11/12/13） ═════════
     * spec：docs/ERA7_TECHS_SPEC_v0.1.md §3（2026-10-17 实装）。
     * cost 锚点 = ERA6 同 within-era layer ×3（§0-5 用户拍板「上一纪元同 layer 的 3 倍左右」）：
     *   L11=450k（ERA6 L8 150k×3）/ L12=1,000k（L9 300-400k×3 取中）/ L13=1,050k~2,400k（L10 350-800k×3）。
     * eff 纪律同 ERA6：只写有消费者的键；解锁配方/升级/奇观走各自 need 字段 + 直接读 s.techs。
     * ⚠️ 《超古代科技》是**叶子科技**（§0-2 用户拍板）：无任何下游 reqs 引用它，缺它照样通关。 */
    { id: 'rocket', name: '火箭研究', icon: 'assets/tech-icons/era-7/era7-rocket.png', era: 7, cost: 450000, branch: 'live', key: true, reqs: ['refine', 'exostruct'], layer: 11,
      cond: { t: 'gathered', r: 'rocketFuel', n: 1000 },
      eff: { unlockBuild: ['satellite'] },
      /* 关键节点（本纪元门）。解锁1：科研区自动建造（habitat.TECH_AUTO_ZONES.rocket → academy）。
       * 解锁2：太空建筑「轨道卫星」（BUILDINGS.satellite requiredTech 双写）。
       * 首座轨道卫星建成 ⇒ 永久解锁星屑商店（跨周目保留）。 */
      unlockDesc: '解锁科研区自动建造与太空建筑「轨道卫星」。' },

    { id: 'autodrill', name: '自动化钻探', icon: 'assets/tech-icons/era-7/era7-autodrill.png', era: 7, cost: 450000, branch: 'live', key: false, reqs: ['exostruct'], layer: 11,
      cond: { t: 'built', b: 'siltpit', n: 20 },
      eff: {},
      /* 解锁1：工坊升级「自动化钻探」（upg_autodrill，need:'autodrill'）：按开启矿井比例增加钛/铀产出，并按矿井数耗热液能。
       * 解锁2：矿工开始伴生采出铀（economy-tick/rates 的 uranium 行门=本科技）。 */
      unlockDesc: '解锁工坊升级「自动化钻探」：按开启矿井比例提高钛、铀产出，每座耗 0.3 热液能/秒；矿工开始伴生采出铀。' },

    { id: 'surface', name: '地表探测', icon: 'assets/tech-icons/era-7/era7-surface.png', era: 7, cost: 1000000, branch: 'know', key: false, reqs: ['rocket'], layer: 12,
      cond: { t: 'built', b: 'satellite', n: 5 },
      eff: {},
      /* 奇观「摇篮」（wonder_cradle，need:'surface'）：矿线全产出 +20%（spec §4——原表「卫星学者+25%/级」
       *   已拆给卫星本体，奇观只背矿井 +20%）。 */
      unlockDesc: '解锁奇观「摇篮」：建成后矿线全产出 +20%。' },

    { id: 'crewed', name: '载人航天', icon: 'assets/tech-icons/era-7/era7-crewed.png', era: 7, cost: 1000000, branch: 'know', key: false, reqs: ['rocket'], layer: 12,
      cond: { t: 'gathered', r: 'starExplore', n: 30000 },
      eff: {},
      /* 解锁1：工艺「火箭引擎」（craft_rocketengine，need:'crewed'，与 RESS.unlock 双写）。
       * 解锁2：工坊升级「可控爆炸工艺」（upg_boomcraft，need:'crewed'）：craftRatio 乘区 ×1.05。 */
      unlockDesc: '解锁工坊配方「火箭引擎」与工坊升级「可控爆炸工艺」（工艺效率 ×1.05）。' },

    { id: 'architect', name: '大型架构', icon: 'assets/tech-icons/era-7/era7-architect.png', era: 7, cost: 1000000, branch: 'live', key: false, reqs: ['exostruct'], layer: 12,
      cond: { t: 'zoneLvl', zone: 'trade', n: 100 },
      eff: {},
      /* 工坊升级「物流仓库」（upg_logiware）：upgradesBuilding='caravanserai' 改造模式（对标城堡），
       *   商队驿站更名「物流仓库」，每级给纪元七及之前解锁的有上限材料 +200 容量。 */
      unlockDesc: '解锁工坊升级「物流仓库」：商队驿站升级后更名，每级给纪元七及之前解锁的有上限材料 +200 容量。' },

    { id: 'ancient', name: '超古代科技', icon: 'assets/tech-icons/era-7/era7-ancient.png', era: 7, cost: 1050000, branch: 'know', key: false, reqs: ['surface'], layer: 13,
      cond: { t: 'gathered', r: 'stardust', n: 5 },
      eff: {},
      /* 叶子科技（无任何下游 reqs 引用，e2e 有断言钉死）。太空建筑建造消耗 −20%：
       *   spaceCostMul（economy.spaceCostMul）读 s.techs.ancient，多源乘法叠加、地板 ×0.30（spec §6）。 */
      effectDesc: '所有太空建筑建造消耗 −20%（多个减免源乘法叠加，合计至多 −70%）。星屑跨周目累计，在周目结算时发放。' },

    { id: 'spacestation', name: '空间站', icon: 'assets/tech-icons/era-7/era7-spacestation.png', era: 7, cost: 2400000, branch: 'know', key: false, reqs: ['crewed'], layer: 13,
      cond: { t: 'gathered', r: 'rocketEngine', n: 10 },
      eff: { unlockBuild: ['spacestation'] },
      /* 太空建筑「空间站」（BUILDINGS.spacestation requiredTech 双写）+ 奇观「至高圣座/太空共同体/国际空间站」
       *   （wonder_skyspire，need:'spacestation'，按 s.gov 三分支改名+效果——波次4）。 */
      unlockDesc: '解锁太空建筑「空间站」与政体专属奇观（名称与加成随政体变化）。' },

    { id: 'fission', name: '核裂变', icon: 'assets/tech-icons/era-7/era7-fission.png', era: 7, cost: 1800000, branch: 'live', key: false, reqs: ['autodrill'], layer: 13,
      cond: { t: 'gathered', r: 'uranium', n: 100 },
      eff: { unlockBuild: ['fissionplant'] },
      /* 建筑「核热厂」（BUILDINGS.fissionplant requiredTech 双写）：每级 +10 热液能/秒（不烧暖石的新热液源）、
       *   基础 −0.35 铀/秒/级（核聚变后×2）、居民奢侈品消耗 +10%/级（§0-3 用户拍板，负面效果）。 */
      unlockDesc: '解锁建筑「核热厂」：每级 +10 热液能/秒，耗铀，且居民奢侈品消耗 +10%（负面）。' },

    { id: 'complexf', name: '复合型工厂', icon: 'assets/tech-icons/era-7/era7-complexf.png', era: 7, cost: 2100000, branch: 'live', key: false, reqs: ['architect'], layer: 13,
      cond: { t: 'upgrade', id: 'upg_logiware' },
      eff: {},
      /* +1 自动工艺槽位（读 s.techs.complexf，workshop.slotCap 与 hotforge_hammer 同款）。 */
      effectDesc: '自动制作槽位 +1。' },

    /* ═════════ 纪元八 · 探星（9 项 · 全局 layer 14/15/16） ═════════
     * spec：docs/ERA8_TECHS_SPEC_v0.1.md v0.3（2026-10-18 用户拍「实装」）。
     * cost 锚点（AI 定待标定）：L14=135万（对齐 spacestation 档）/ L15=300万 / L16=315万、
     *   gascloud 720万（双解锁 capstone：建筑 + 奇观）。
     * ⚠️ laser 尤里卡使用 r:'hydroSupply'：rates().hydro 是
     *    **净消耗**（恒 ≤0，工坊/钻机吃流），'hydro' 永远到不了 100 ⇒ 死条件；
     *    「热液能产出 100/秒」的正确口径是 hydroSupply（rateName 有专名的那条先例）。
     * ⚠️ protoai 本波 eff:{}：其唯一解锁「机器人充能站 robotbay」随 B7 机器人机制延后，
     *    待 robotbay 落地时补 eff.unlockBuild:['robotbay']（挂起+写死理由，绝不改断言迁就）。
     * ⚠️ 新 eff 键 workshopEff / satStar / biomatlabOut / biomatlabEff 已在 tech.js
     *    mul 默认表 + LABEL 双登记（漏登记 = m[k]===undefined 守卫静默忽略）。 */
    { id: 'deepspace', name: '深空力学', icon: 'assets/tech-icons/era-8/era8-deepspace.png', era: 8, cost: 1900000, branch: 'know', key: false, reqs: ['spacestation', 'fission'], layer: 14,
      cond: { t: 'civic', id: 'space_race' },
      eff: {},
      /* 解锁：奇观「旅行者1号」（wonder_voyager，need:'deepspace'）——星空进度两档条件效果，
       *   走 wonder.js voyagerStarRate / voyagerScholarMul 专属出口（spec §4）。 */
      unlockDesc: '解锁奇观「旅行者1号」：星空进度未满 25% 时每秒 +100 星空探索，满 25% 后转为 +25/秒且学者产出 +10%。' },

    { id: 'biomat', name: '生物材料', icon: 'assets/tech-icons/era-8/era8-biomat.png', era: 8, cost: 1900000, branch: 'live', key: true, reqs: ['spacestation'], layer: 14,
      /* 本纪元关键节点：研成即推进探索纪。尤里卡 = 新 cond 类型 cap（藻食**上限** 30000，
       *   tech.js condMet/condShort/condText 三处已登记）。 */
      cond: { t: 'cap', r: 'kelp', n: 30000 },
      eff: { unlockBuild: ['biomatlab'] },
      /* 建筑「生物材料研究所」（BUILDINGS.biomatlab requiredTech 双写）：θ金属产线。
       * 工坊升级「θ工具三件套」（tool_thetaSickle/Axe/Pick，need:'biomat'）。 */
      unlockDesc: '解锁建筑「生物材料研究所」（制造 θ生物金属）与工坊升级「θ生物金属工具三件套」。' },

    { id: 'laser', name: '激光技术', icon: 'assets/tech-icons/era-8/era8-laser.png', era: 8, cost: 4200000, branch: 'know', key: false, reqs: ['biomat'], layer: 15,
      cond: { t: 'rate', r: 'hydroSupply', n: 100 },
      /* 激光技术只解锁工坊升级；购买「激光快速雕版」后，潮纹记录产出 +50%。 */
      eff: {},
      unlockDesc: '解锁工坊升级「激光快速雕版」（潮纹记录制造产出 +50%）。' },

    { id: 'robotics', name: '机器人技术', icon: 'assets/tech-icons/era-8/era8-robotics.png', era: 8, cost: 4200000, branch: 'live', key: false, reqs: ['biomat'], layer: 15,
      cond: { t: 'built', b: 'biomatlab', n: 3 },
      /* 解锁2（用户拍③永久乘区）：人造卫星星空探索 +100%——economy.starRate 卫星项乘 mul().satStar。 */
      eff: { satStar: 1.0 },
      /* 解锁1：工坊升级「工业机器人」（upg_indrobot，效率 ×2、耗热液能、可开关）。 */
      unlockDesc: '解锁工坊升级「工业机器人」（每座运行工坊对应的工艺产出份额 +100%，总加成按运行工坊占比计算；每座运行工坊耗 3 热液能/秒）。人造卫星星空探索 +100%（永久）。' },

    { id: 'xenoconst', name: '异星建筑工程', icon: 'assets/tech-icons/era-8/era8-xenoconst.png', era: 8, cost: 4200000, branch: 'live', key: false, reqs: ['deepspace'], layer: 15,
      /* 尤里卡 = 新 cond 类型 starPct（星空探索进度 ≥10%，读 res.starExplore/STAR_CAP）。 */
      cond: { t: 'starPct', n: 10 },
      eff: { unlockBuild: ['rheamine'] },
      /* 建筑「瑞亚星矿井」（BUILDINGS.rheamine requiredTech 双写）。 */
      unlockDesc: '解锁建筑「瑞亚星矿井」（星海区在地开采）。' },

    { id: 'bigdata', name: '大数据', icon: 'assets/tech-icons/era-8/era8-bigdata.png', era: 8, cost: 4400000, branch: 'know', key: false, reqs: ['robotics'], layer: 16,
      cond: { t: 'civic', id: 'planet_village' },
      eff: {},
      /* 礁栖核心自动建造：habitat.TECH_AUTO_ZONES.bigdata → ['core']（rocket/modpart 同通道复用）。 */
      unlockDesc: '解锁礁栖核心自动建造（建筑页的自动升级开关对该区生效）。' },

    { id: 'gascloud', name: '气云采集', icon: 'assets/tech-icons/era-8/era8-gascloud.png', era: 8, cost: 10000000, branch: 'live', key: false, reqs: ['xenoconst'], layer: 16,
      cond: { t: 'built', b: 'rheamine', n: 3 },
      eff: { unlockBuild: ['titancloud'] },
      /* 建筑「泰坦星气云采集站」（BUILDINGS.titancloud requiredTech 双写）
       * + 奇观「萨图恩巨星气行星轨道采集站」（wonder_saturn，need:'gascloud'）。 */
      unlockDesc: '解锁建筑「泰坦星气云采集站」与奇观「萨图恩巨星气行星轨道采集站」（热液 +30/燃料 +30/星空 +10 每秒）。' },

    { id: 'protoai', name: '初级人工智能', icon: 'assets/tech-icons/era-8/era8-protoai.png', era: 8, cost: 4400000, branch: 'know', key: false, reqs: ['robotics'], layer: 16,
      cond: { t: 'pop', n: 70 },
      /* B7（2026-10-19 实装）：唯一解锁「机器人充能站」落地 ⇒ 补 unlockBuild:['robotbay']。
       * 机器人机制（robotbay 建筑 + folk.js 人口子系统）随本波一并实装。 */
      eff: { unlockBuild: ['robotbay'] },
      unlockDesc: '解锁建筑「机器人充能站」（维持 4 机器人人口/级：仅担任非书手/学者岗位，产出 +20%、不影响信仰点）；解锁工坊升级「全水文军事辅助机械」（战争行动对敌国规模损耗 +70%）。' },

    { id: 'nanotech', name: '纳米技术', icon: 'assets/tech-icons/era-8/era8-nanotech.png', era: 8, cost: 4400000, branch: 'know', key: false, reqs: ['robotics'], layer: 16,
      /* 尤里卡依赖 θ金属产线（thetaRate 进 rates().thetaMetal）——产线随 biomatlab 先落地。 */
      cond: { t: 'rate', r: 'thetaMetal', n: 5 },
      /* 生物材料研究所 产出+10% × 效率+30%（thetaFlow/thetaRate 读 (1+out)×(1+eff)，合 ×1.43）。 */
      eff: { biomatlabOut: 0.10, biomatlabEff: 0.30 },
      /* 工艺「θ金属自适应薄膜」（craft_thinafilm，need:'nanotech'）。 */
      unlockDesc: '解锁工艺「θ金属自适应薄膜」（100θ → 1 钛金板件）。生物材料研究所产出 +10%、效率 +30%。' },

    // ═════════ 纪元九 · 光帆（9 项 · 三层） ═════════
    // 整簇尤里卡门槛 = 纪元八全清（advanceEra 推进入纪元九）；各科技另有下方 cond 单行门。
    { id: 'nuclear_fusion', name: '核聚变', icon: 'assets/tech-icons/era-9/era9-nuclear-fusion.png?v=2', era: 9, cost: 8000000, branch: 'live', key: false, reqs: ['nanotech'], layer: 17,
      /* 尤里卡 = 核热厂 ≥3 级（built 条件，与 era7 核裂变同族）。 */
      cond: { t: 'built', b: 'fissionplant', n: 3 },
      eff: {},
      /* 效果读 s.techs.nuclear_fusion 直接接线（economy 核热厂单体）：铀耗 ×2、热液能产出 ×5。无通用 mul 键。 */
      unlockDesc: '核热厂：铀消耗 ×2、热液能产出 ×5。' },

    { id: 'ecological_restoration', name: '生态重塑', icon: 'assets/tech-icons/era-9/era9-ecological-restoration.png?v=2', era: 9, cost: 9400000, branch: 'live', key: false, reqs: ['gascloud', 'nanotech'], layer: 17,
      /* 尤里卡 = 星空探索进度 >50%（starPct，与异星建筑工程同口径）。 */
      cond: { t: 'starPct', n: 50 },
      eff: {},
      /* 解锁1 = 奇观「星球重构机 G.E.E.K」（wonder_geek.need='ecological_restoration'）。
       * 解锁2 = 完成恩克拉多斯星改造后，人口/速生珊瑚林/矿井/生息区建筑升级消耗回到三级之前。
       * ⚠️ 2026-10-24 校：原文案写「运行态机制随后单独实装」，实际 shell.js 早有 geekOn/enceladusDone/terraDone
       *    （见 shell.js:54/101-113），属**过期文案**——已删该括号，勿再写回。 */
      unlockDesc: '解锁奇观「星球重构机 G.E.E.K」。完成恩克拉多斯星改造后，人口/速生珊瑚林/矿井/生息区建筑升级消耗回到三级之前。' },

    { id: 'interplanetary', name: '行星际航行', icon: 'assets/tech-icons/era-9/era9-interplanetary.png?v=2', era: 9, cost: 10700000, branch: 'know', key: false, reqs: ['nanotech', 'protoai'], layer: 17,
      /* 尤里卡 = 累计产火箭引擎 >500（gathered，与 era7 火箭研究同源）。 */
      cond: { t: 'gathered', r: 'rocketEngine', n: 500 },
      eff: {},
      /* 解锁1 = 工艺制造强工质火箭引擎（craft_strongprop.need='interplanetary' 真读，燃料500+10θ金属→1）。
       * 解锁2 = 所有异星建筑每级 +5% 星空探索速度（economy.starRate 读 s.techs.interplanetary）。 */
      unlockDesc: '工艺制造：强工质火箭引擎（燃料 500 + θ金属 10 → 1）。所有异星建筑每级 +5% 星空探索速度。' },

    { id: 'microwave_heat', name: '超远距微波加热', icon: 'assets/tech-icons/era-9/era9-microwave-heat.png?v=2', era: 9, cost: 13400000, branch: 'live', key: false, reqs: ['interplanetary'], layer: 18,
      /* 尤里卡 = 星空探索进度 >75%（starPct，与生态重塑同口径）。 */
      cond: { t: 'starPct', n: 75 },
      /* 解锁1 = 建筑欧罗巴冰面发射场（BUILDINGS.europa_launch.requiredTech 双写）。 */
      eff: { unlockBuild: ['europa_launch'] },
      /* 解锁2 = 星图太阳帆进度：每 1 太阳帆 +0.05 热液能/秒（economy.hydroAlloc 读 s.sunSails）。 */
      unlockDesc: '建筑：欧罗巴冰面发射场（每座独立按制造周期计时，默认 10s；周期完成时按本场等级同时发射太阳帆。太阳帆模式每级每秒耗 0.5 铀 + 0.3 强工质火箭引擎 + 0.3 θ金属自适应薄膜 + 4 热液能）。星图每 1 太阳帆 +0.05 热液能/秒。' },

    { id: 'alien_eng', name: '大型异星工程', icon: 'assets/tech-icons/era-9/era9-alien-eng.png?v=2', era: 9, cost: 16000000, branch: 'live', key: false, reqs: ['ecological_restoration'], layer: 18,
      /* 尤里卡 = 异星建筑总等级 >20（lvlSum，含 rheamine/titancloud/mars_workshop）。 */
      cond: { t: 'lvlSum', ids: ['rheamine', 'titancloud', 'mars_workshop'], n: 20 },
      /* 解锁 = 建筑马尔斯工造中心（BUILDINGS.mars_workshop.requiredTech 双写）。 */
      /* 水体污染（2026-11-02）：恩拉多克斯阵列风场（+15 热液能/秒、不排污）双写在此，
       * 与 BUILDINGS.enladofarm.requiredTech 同源。 */
      eff: { unlockBuild: ['mars_workshop', 'enladofarm'] },
      unlockDesc: '建筑：马尔斯工造中心（造价 160θ生物金属 + 10 强工质火箭引擎，每级产钛与钛金板件）。' },

    { id: 'blackhistory', name: '黑历史蓝图', icon: 'assets/tech-icons/era-9/era9-blackhistory.png?v=2', era: 9, cost: 14700000, branch: 'know', key: false, reqs: ['interplanetary'], layer: 18,
      /* 尤里卡 = 轮回次数 >15（cycle，与考古学/文明构造同族）。 */
      cond: { t: 'cycle', n: 15 },
      /* 工艺效率 +120%（全局 workshopEff 加法轴；不含激光快速雕版的潮纹记录配方专属 +50%）。 */
      eff: { workshopEff: 1.2 },
      unlockDesc: '工艺效率 +120%（折进工坊工艺制作效率基数）。' },

    { id: 'terraform', name: '星球改造', icon: 'assets/tech-icons/era-9/era9-terraform.png?v=2', era: 9, cost: 18700000, branch: 'live', key: true, reqs: ['alien_eng'], layer: 19,
      /* ⚠️ 2026-10-20 ERA10 实装：key false → **true**。ERA9 原本零 key 节点
       * （eraProgress.done 恒真）⇒ ERAS 加第 10 条后玩家一进 ERA9 就被 advanceEra 瞬跳。
       * terraform 是 ERA9 层顶、且 ERA10 两项 L1（绝热材料/强人工智能）都要它，拿它当门最自然。
       * 尤里卡 = 完成恩克拉多斯星改造（geekEnceladus，新 cond；G.E.E.K 运行态随后单独实装，本轮该条件恒 false）。 */
      cond: { t: 'geekEnceladus' },
      eff: {},
      /* 解锁1 = 可启动泰拉星球改造（需先启动 G.E.E.K）。
       * 解锁2 = 泰拉改造 1h 完成后，人口/速生珊瑚林/矿井/生息区建筑升级消耗回到五级之前（减消耗，替换 Rhea 的 3 级偏移）。
       * ⚠️ 2026-10-24 校：原文案「运行态随后实装」已过期（shell.js:101-113 已实现 terraDone），勿再写回。 */
      unlockDesc: '可启动泰拉星球改造（需先启动星球重构机 G.E.E.K）。泰拉改造 1h 完成后，人口/速生珊瑚林/矿井/生息区建筑升级消耗回到五级之前。' },

    { id: 'interlog', name: '行星际快速物流', icon: 'assets/tech-icons/era-9/era9-interlog.png?v=2', era: 9, cost: 17400000, branch: 'live', key: false, reqs: ['microwave_heat'], layer: 19,
      /* 尤里卡 = 完成星际政治市政（civic，与 era8 星际政治同口径）。 */
      cond: { t: 'civic', id: 'space_politics' },
      /* 异星建筑产出 +20%（alienOutMul 加法；与星际物流网卡 planetOutMul ×1.3 加算）。 */
      eff: { alienOutMul: 0.2 },
      unlockDesc: '异星建筑产出 +20%（与星际物流网卡 ×1.3 加算：总产出倍数 = 1.3 + 0.2 = 1.5）。' },

    { id: 'winter', name: '严冬计划', icon: 'assets/tech-icons/era-9/era9-winter.png?v=2', era: 9, cost: 16000000, branch: 'know', key: false, reqs: ['blackhistory'], layer: 19,
      /* 尤里卡 = 进入流浪泰拉挑战，且 G.E.E.K 已完成泰拉改造。 */
      cond: { t: 'all', of: [{ t: 'challenge', id: 'drift_terra' }, { t: 'geekTerra' }] },
      eff: { unlockBuild: ['terra_vat'] },
      challengeOnly: true,
      unlockDesc: '解锁泰拉地壳密闭水舱巨构（每级 +20 人口上限，消耗 100 热液能/秒）。' },
    { id: 'mwconverge', name: '微波收敛研究', icon: 'assets/tech-icons/era-9/era9-mwconverge.png', era: 9, cost: 13400000, costRatio: 1.5, maxLevel: 5, branch: 'know', key: false, reqs: ['microwave_heat'], layer: 19,
      cond: { t: 'sunSails', n: 1000 }, eff: {},
      effectDesc: '每级使太阳帆热液能产出 +30%，最高 5 级；研究成本每级 ×1.5。',
      unlockDesc: '一张科技卡可研究 5 次，每级使太阳帆热液能产出 +30%。' },
    { id: 'reheavfusion', name: '重核聚变', icon: 'assets/tech-icons/era-10/era10-reheavfusion.png', era: 10, cost: 29800000, branch: 'live', key: false, reqs: ['winter', 'nuclear_fusion'], layer: 20, treeRow: 3,
      cond: { t: 'built', b: 'fissionplant', n: 5 }, eff: {}, challengeOnly: true,
      unlockDesc: '解锁泰拉中央星核炉芯奇观与工坊升级「重核聚变」。' },
    { id: 'supercrit', name: '超临界致密材料', icon: 'assets/tech-icons/era-10/era10-supercrit.png', era: 10, cost: 89300000, branch: 'live', key: false, reqs: ['reheavfusion'], layer: 21, treeRow: 3,
      cond: { t: 'built', b: 'terra_vat', n: 3 }, eff: {}, challengeOnly: true,
      unlockDesc: '解锁大陆板块加固构件奇观与工坊升级「地壳钻井」。' },
    { id: 'drift_tech', name: '流浪泰拉', icon: 'assets/tech-icons/era-10/era10-drift-terra.png?v=2', era: 10, cost: 149000000, branch: 'live', key: false, reqs: ['supercrit'], layer: 22, treeRow: 1,
      cond: { t: 'wonders', ids: ['wonder_terra_core', 'wonder_crustplate'] }, eff: { unlockBuild: ['terra_engine'] }, challengeOnly: true,
      unlockDesc: '解锁破界区建筑「行星发动机」。' },

    // ═════════ 纪元十 · 戴森（7 项 · 三层） ═════════
    // 2026-10-20 用户 ERA10 表实装（授权「实装吧」）。成本阶梯：L1 800/850/900 万、
    // L2 1000/1050/1100 万、L3 1500 万（ERA9 为 300-700 万）。layer 20-22 接 ERA9 的 19。
    { id: 'adiabatic', name: '绝热材料', icon: 'assets/tech-icons/era-10/era10-adiabatic.png?v=2', era: 10, cost: 23800000, branch: 'know', key: false, reqs: ['terraform'], layer: 20,
      /* 尤里卡 = 太阳帆制造超过 50（sunSails，ERA10 新 cond；≥ 口径，与 built/total 一致）。 */
      cond: { t: 'sunSails', n: 50 },
      eff: {},
      /* 解锁1 = 发射场模式切换（太阳帆 / 戴森球节点，s.launchMode；economy-tick 2f 段读，
       *   UI 在欧罗巴冰面发射场建筑行加切换钮）。节点每级每秒耗铀 5 + 3 强工质火箭引擎 + 3 θ金属自适应薄膜
       *   + 30 钛合金板 + 4 热液能。
       * 解锁2 = 戴森球终局面板（星图 pane）：太阳帆 10000 + 戴森球节点 1000，进度双达标取小
       *   （用户拍 Q4），20/40/60/80/100 五档背景图，100% 弹通关窗（可轮回或继续攒）。 */
      unlockDesc: '欧罗巴冰面发射场可切换制造太阳帆（每级每秒耗铀 0.5、强工质火箭引擎 0.3、θ金属自适应薄膜 0.3、热液能 4）或戴森球节点（每级每秒耗铀 5、强工质火箭引擎 3、θ金属自适应薄膜 3、钛合金板 30、热液能 4）。星图开启戴森球终局面板：太阳帆 10000 + 戴森球节点 1000 即通关。' },

    { id: 'strong_ai', name: '强人工智能', icon: 'assets/tech-icons/era-10/era10-strong-ai.png?v=2', era: 10, cost: 25300000, branch: 'know', key: false, reqs: ['terraform'], layer: 20, treeRow: 2,
      /* 尤里卡 = 机器人充能站等级 ≥3（built，现成类型）。
       * ⚠️ 2026-10-30 用户拍板 10 → 3。原值 10 是 ERA10 表格定的，但 10-21 把 robotbay 的
       *   ratio 从 1.15 抬到 3 之后，两条叠加成死门（1→10 级累计 2362 万 tiplate，第 10 级
       *   单级 1574 万；前 6 级只占全程 1.2%），且 cond 是 canStudy 的**硬门槛**不是折扣
       *   （tech.js:747 isRevealed → condMet），玩家到不了就等于这条线整条封死。
       *   3 级口径：累计 10,400 tiplate + 1,300 θ金属，ratio 3 的陡度留给后续等级，
       *   尤里卡只负责「摸到机器人这条线」而不是「榨干它」。 */
      cond: { t: 'built', b: 'robotbay', n: 3 },
      eff: {},
      /* 解锁 = 工坊升级「强人工智能」（UPGRADES.upg_strongai，1000 θ金属）：
       *   机器人产出 ×1.2 → ×1.5（folk.robotMult 读数，替代写死的 ROBOT_MULT=1.2）；
       *   且机器人按**人口口径**产信仰（用户拍 Q3「进人口基项」：economy.faithRate 的
       *   人口基项 +robotPop，升级门控——没买升级前机器人仍不影响信仰）。 */
      unlockDesc: '工坊升级「强人工智能」（消耗 1000 θ金属）：机器人产出 ×1.2 → ×1.5，且机器人按人口数量产出信仰。' },

    { id: 'gravity_sling', name: '引力弹弓', icon: 'assets/tech-icons/era-10/era10-gravity-sling.png?v=2', era: 10, cost: 26800000, branch: 'live', key: false, reqs: ['interlog'], layer: 20,
      /* 尤里卡 = 完成市政「太阳系后勤保障」（civic，ERA9 已实装，现成类型）。 */
      cond: { t: 'civic', id: 'solar_logistics' },
      eff: {},
      /* 解锁 = 奇观「朱庇特质量加速站」（WONDERS.wonder_jupitor_mas.need 双写）：
       *   建造 20 强工质火箭引擎 + 100 θ金属自适应薄膜；运行耗 20 热液能/秒（hydroAlloc，
       *   最低优先级，断流只停耗）；生物材料研究所产出 ×2（wonder.wonderBiomatlabOut
       *   新读数接 economy.thetaOut，与纳米技术的 biomatlabOut 乘区独立相乘）。 */
      unlockDesc: '奇观「朱庇特质量加速站」（消耗 20 强工质火箭引擎 + 100 θ金属自适应薄膜）：每秒耗 20 热液能，生物材料研究所产出 +100%。' },

    { id: 'near_star_orbit', name: '近恒星轨道建设', icon: 'assets/tech-icons/era-10/era10-near-star-orbit.png?v=2', era: 10, cost: 29800000, branch: 'live', key: false, reqs: ['adiabatic'], layer: 21,
      /* 尤里卡 = 戴森球进度 40%（dysonPct，ERA10 新 cond，双达标取小口径）。 */
      cond: { t: 'dysonPct', n: 40 },
      /* 解锁 = 建筑「太阳星环」（BUILDINGS.solar_ring.requiredTech 双写，解锁权两处同写）。 */
      eff: { unlockBuild: ['solar_ring'] },
      unlockDesc: '建筑「太阳星环」（消耗 300 θ金属 + 20 封闭藻仓）：每秒产 0.05 θ金属/级，人口上限 +1/级。' },

    { id: 'vector_ctrl', name: '空间矢量控制', icon: 'assets/tech-icons/era-10/era10-vector-ctrl.png?v=2', era: 10, cost: 31300000, branch: 'know', key: false, reqs: ['adiabatic', 'strong_ai'], layer: 21, treeRow: 2,
      /* 尤里卡 = 戴森球进度 20%（dysonPct，新 cond）。 */
      cond: { t: 'dysonPct', n: 20 },
      /* 效果 = 发射场制造节律 −2s（launchCycle 加法键：tech.mul 默认表/ADD/LABEL 三处已同步）。
       *   节律 = max(1, CFG.LAUNCH_CYCLE(10) + T.launchCycle)，太阳帆与节点同吃。 */
      eff: { launchCycle: -2 },
      unlockDesc: '发射场制造时间减少 2 秒（太阳帆与戴森球节点的产出节律 10 秒 → 8 秒）。' },

    { id: 'heir_of_stars', name: '继承繁星之人', icon: 'assets/tech-icons/era-10/era10-heir-of-stars.png?v=2', era: 10, cost: 32800000, branch: 'know', key: false, reqs: [], layer: 21,
      /* 孤儿节点（用户表前置为空）：ERA10 揭示即可研究，无断链依赖。
       * 尤里卡 = 累计星屑点超过 70（gathered/stardust；freshRun 把 meta.stardustEarned seed 进
       *   s.got.stardust，跨周目累计，现成类型）。 */
      cond: { t: 'gathered', r: 'stardust', n: 70 },
      eff: {},
      /* 解锁1 = 本轮回星屑点 +100%（prestige.doBreak 星屑段 ×2，与先民遗产 +20% 同侧串联）。
       * 解锁2 = 工坊工艺效率 +x%，x = 星屑点累计数（workshop.craftRatio 动态读
       *   s.got.stardust/100——动态值进不了静态 eff 表，必须写读数，这是最易漏接的一类）。 */
      unlockDesc: '本轮回星屑点 +100%；工坊工艺效率 +x%，x 为星屑点累计数（跨周目累积）。' },

    /* ⚠️ 2026-11-16（ERA11 spec §7 #1）：key 从 false 改 true。ERA10 原本零 key，
     * 加入 ERA11 后若仍为 false，keysOf(10) 空 ⇒ eraProgress(10).done 恒真 ⇒ 所有停在
     * ERA10 的存量档下一拍被 advanceEra 瞬跳到 ERA11，戴森没建完也能看见帷幕科技。
     * unified_field 本就是 ERA10 层顶最后科技，拿它当 key 不挡任何正常路线。 */
    { id: 'unified_field', name: '大统一方程', icon: 'assets/tech-icons/era-10/era10-unified-field.png?v=2', era: 10, cost: 44700000, branch: 'know', key: true, reqs: ['near_star_orbit', 'vector_ctrl'], layer: 22, treeRow: 0,
      /* 尤里卡 = 戴森球进度 80%（dysonPct，新 cond）。 */
      cond: { t: 'dysonPct', n: 80 },
      eff: {},
      /* 效果 = 除科技/市政/信仰外的全产加成，量与旧日信仰相同：
       *   unifiedMul = 1 + 0.005×floor(log10(科技点+市政点)+1e-9)，与 prestige.legacy 的
       *   oldFaithAllProductionBonus（0.005×faithTier）逐字同式（已核 prestige.js:62/71）。
       *   ⚠️ 走 globalMulX 逐行接，**不折进 globalMul**——科技/市政产出行确实吃 globalMul，
       *      折进去会误推它们自己（用户表明文排除）。tick 与 rates 必须同式（单位铁律）。 */
      unlockDesc: '按当前科技点 + 市政点给予全产加成（与旧日信仰同式：每高一个数量级 +0.5%），作用于除科技、市政、信仰之外的全部产出。' },

    /* ═════════ 纪元十一 · α · 终极科技《掀起帘幕》（2026-11-16 实装）═════════
     * spec docs/ERA11_VEIL_SPEC_v0.1.md §0 #1a/#7/#8/#9 + §6：
     *   · 成本 447,000,000 = 10 × 44,700,000（大统一方程），基础 cost，实付仍吃科技折扣；
     *   · 尤里卡 = 本帷幕周期累计星屑 ≥ 1000（cond gathered/stardust，复用现成类型，
     *     读 s.got.stardust——#4 口径 A：掀幕后归零、只记本周期）；
     *   · 前置 unified_field 的戴森 80% 尤里卡不动，与本项形成两道独立门槛；
     *   · ⚠️ 2026-11-21 加 ERA12 后 key 已移除，后移到 era11 最后一项 relativistic_weapon；
     *     掀幕按钮仍由 s.techs.beyond_veil 点亮（按钮门与 key 无关）。 */
    { id: 'beyond_veil', name: '掀起帘幕', icon: 'assets/tech-icons/era-10/era10-unified-field.png?v=2', era: 11, cost: 447000000, branch: 'know', reqs: ['unified_field'], layer: 23, treeRow: 0,
      cond: { t: 'gathered', r: 'stardust', n: 1000 },
      eff: {},
      unlockDesc: '学成即可在底栏「掀起帘幕」：结算本帷幕周期的飞升点，清空轮回点与星屑，带着飞升点从 ERA1 重开。' },

    /* ═════════ 纪元十一 · α · 深空科技（2026-11-21 · spec docs/ERA11_12_SPEC_v0.1.md §2）═════════
     * 六项接在《掀起帘幕》之后（layer 24–25）。⚠️ key 从 beyond_veil **后移到最后一项**
     *   relativistic_weapon：加了 ERA12 后若 beyond_veil 仍是 key，学完它即 done ⇒ 瞬推 era12。
     *   成本全部按用户原表原样抄录、仍待标定——标定权在用户，这里不动数。
     *   ⚠️ 2026-12-03 用户拍板开放本纪元研究（CFG.UNRELEASED_TECHS 已移出这六项）：
     *      玩家会真读到这些 unlockDesc，故「（成本 … 待标定）」这类内部标注一律不进玩家文案。 */
    { id: 'deep_space', name: '深空探索', icon: 'assets/tech-icons/era-11/era11-deep-space.png', era: 11, cost: 10000000000, branch: 'know', reqs: ['beyond_veil'], layer: 24, treeRow: 0,
      cond: { t: 'pathOpened' },
      eff: {}, unlockDesc: '解锁发射场模式：深空探针；解锁工艺制造：相对论引擎。' },
    { id: 'omnitemporal_freeze', name: '全相多时态冷冻', icon: 'assets/tech-icons/era-11/era11-omnitemporal-freeze.png', era: 11, cost: 10000000000, branch: 'live', reqs: ['beyond_veil'], layer: 24, treeRow: 1,
      cond: { t: 'pathOpened' },
      eff: {}, unlockDesc: '解锁工坊制造：冷冻仓。' },
    { id: 'stellar_smelting', name: '恒星冶炼', icon: 'assets/tech-icons/era-11/era11-stellar-smelting.png', era: 11, cost: 10000000000, branch: 'live', reqs: ['beyond_veil'], layer: 24, treeRow: 2,
      cond: { t: 'pathOpened' },
      eff: {}, unlockDesc: '解锁工坊升级：恒星锻炉。' },
    { id: 'near_light_speed', name: '近光速航行', icon: 'assets/tech-icons/era-11/era11-near-light-speed.png', era: 11, cost: 100000000000, branch: 'know', reqs: ['deep_space'], layer: 25, treeRow: 0,
      cond: { t: 'probes', n: 4 },
      eff: {}, unlockDesc: '解锁奇观：恒星际移民船团。' },
    { id: 'reverse_time', name: '逆时技术', icon: 'assets/tech-icons/era-11/era11-reverse-time.png', era: 11, cost: 100000000000, branch: 'live', reqs: ['omnitemporal_freeze'], layer: 25, treeRow: 1,
      cond: { t: 'pop', n: 400 },
      eff: {}, unlockDesc: '解锁建筑：逆时屋。' },
    /* ⚠️ era11 的 key 在这里（不在 beyond_veil）——学完本项才推进 era12，六项 era11 科技不会
     *   被 advanceEra 跳过。cond「累计生产暗物质 50」读单轮回 got.darkmatter（用户拍板）。 */
    { id: 'relativistic_weapon', name: '相对论动能武器', icon: 'assets/tech-icons/era-11/era11-relativistic-weapon.png', era: 11, cost: 100000000000, branch: 'live', key: true, reqs: ['stellar_smelting'], layer: 25, treeRow: 2,
      cond: { t: 'gathered', r: 'darkmatter', n: 50 },
      eff: {}, unlockDesc: '解锁工坊升级：朱庇特大炮。' },

    /* ═════════ 纪元十二 · Ω · 边界科技（2026-11-21 · spec §2）═════════
     * 三项接在 era11 六项之后（layer 26–28）。era12 零 key ⇒ 抵达即终点（p.era>=E.length 自然停）。 */
    { id: 'starfrontier', name: '星海边疆', icon: 'assets/tech-icons/era-12/era12-star-frontier.png', era: 12, cost: 1000000000000, branch: 'know',
      reqs: ['near_light_speed', 'reverse_time', 'relativistic_weapon'], layer: 26, treeRow: 0,
      cond: { t: 'cataclysm' },
      eff: {}, unlockDesc: '解锁奇观：现实透孔仪。' },
    { id: 'constant_edit', name: '宇宙常数编辑', icon: 'assets/tech-icons/era-12/era12-constant-edit.png', era: 12, cost: 10000000000000, branch: 'know', reqs: ['starfrontier'], layer: 27, treeRow: 0,
      cond: { t: 'wonders', ids: ['reality_aperture'] },
      eff: {}, unlockDesc: '解锁因果律打击、自然对数常数化、时隙殖民地。' },
    /* 升维：隐藏前置 = 建成透孔仪后飞升 10 次，cond 与进度共用 state.ascendProgress。
     * 原表此条不设 flavor（「之后做结局动图」）；含 kelp_prod 变量名的 flavor 属上一条《宇宙常数编辑》，
     * 已按用户 2026-11-23 拍板走非译文通道 → src/ui/render-content.js 的 TECH_FLAVOR.constant_edit，不建 i18n key。 */
    { id: 'ascend_dimension', name: '升维', icon: 'assets/tech-icons/era-12/era12-ascend-dimension.png', era: 12, cost: 100000000000000, branch: 'know', reqs: ['constant_edit'], layer: 28, treeRow: 0,
      cond: { t: 'ascendReady' },
      eff: {}, unlockDesc: '' }
  ];

  var BRANCHES = [
    { id: 'survive', name: '生存', color: '#D85A30', desc: '采集 · 抗寒 · 住房 · 破壳' },
    { id: 'live',    name: '生计', color: '#5DCAA5', desc: '产出 · 加工 · 仓储' },
    { id: 'know',    name: '求知', color: '#7F77DD', desc: '科技 · 效率 · 解锁' }
  ];

  /* 老档（2026-09-25 单位统一之前那 8 项平铺科技）到新树的映射。
   * 做法：能一一对应的直接改名，不能对应的折算成等价效果对应的那一项
   * ——否则老玩家研究过的科技会凭空消失、破壳系数凭空掉一截。 */
  var LEGACY_MAP = {
    calendar: 'calendar',
    /* ⚠️ 原 `ignition: 'ignition'` 已随 2026-09-30 纪元四整体重设计删除：新纪元四没有等价项
     *    （旧点火术给的是燃料/地热线上的功能，整条地热线还在待重设），⇒ 老档里的 ignition
     *    一律丢弃（与 bonework / hearthfire 同口径），不折算成新树的任何一项。 */
    /* ⚠️ 原表里的 `bonework: 'bonework'` 已随骨工法科技一并删除（2026-09-27）：
     *    老档里若有人研究过它，那项知识在新树里无处落 —— 按丢弃处理，不断链。
     * ⚠️ `heat: 'hearthfire'` 亦已删除（2026-09-28，同纪元二重排）：老档里的 heat 一律
     *    视为没研究过（等价物不存在 ⇒ 折算会凭空造出一个新科技）。 */
    /* ⚠️ 2026-11-14 删除 `dive: 'deepsea', pick: 'skydrill'`（客户反馈「天穹钻机凭空
     *    已掌握、两座奇观与两项前置全没达成」）：
     *    · `deepsea` 根本不在当前科技树里，读档时会被 state-migrate 的
     *      「目标 id 不在新树就丢弃」过滤，本来就是一条死映射；
     *    · `pick`（旧纪元五「工程兵团」）折算成 `skydrill`（天穹钻机）则是实打实闯祸：
     *      skydrill 是 reqs=['abyssgeo','shellgeo'] + cond 建成两座奇观 + 15 万科技点
     *      的关键节点，而读档迁移只写 `techs[nid]=true`、**不跑 canStudy**，
     *      一次绕过纪元 / 尤里卡 / 前置 / 成本四道门；此后 metOf 第一档
     *      「已掌握即铁证」又把这非法状态合法化，全链路没有任何反向纠错。
     *    ⇒ 与 ignition / heat / bonework 同口径：没有等价物的旧 id 一律丢弃，
     *      绝不折算成带严格门禁的新节点。存量脏档由 state-migrate 末尾的
     *      「已掌握科技合法性校验」清掉。 */
    // ⚠️ siegeT 不再进 legacy：它现在是世界树纪元三存活节点「攻城学」。
    //    留在这里会把研究过攻城学的存档误迁走（红点复燃 / 重复研究，客户反馈 2026-11-12）。
    //    当前存活 id 由 state-migrate.js 的 _curTechIds 守卫拦截，不依赖本表。
  };

  NS.ERAS = ERAS;
  NS.TECHS = TECHS;
  NS.BRANCHES = BRANCHES;
  NS.LEGACY_MAP = LEGACY_MAP;

  /* 配置层的既有引用（habitat / render / 两个 sim）都读 SB.TECHS，
   * 这里补上别名，保证加载顺序上 techs.js 晚于 config.js 也不会断。 */
  SB.ERAS = ERAS;
  SB.TECHS = TECHS;
  SB.BRANCHES = BRANCHES;
  SB.LEGACY_MAP = LEGACY_MAP;

  NS.data = { TECHS: TECHS, ERAS: ERAS, BRANCHES: BRANCHES, LEGACY_MAP: LEGACY_MAP };
})(typeof window !== 'undefined' ? window : globalThis);
