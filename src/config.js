/* 天壳 / SHELLBREAK — 配置层
 * 核心参数在此；轮回商品、职业与工坊工具表位于 config-catalog.js；
 * 经济内容表与建筑表分别位于 config-content.js / config-buildings.js。
 * sim/balance.mjs 与 sim/e2e.mjs 通过生产加载清单读取真实源码，不复制第二份数值。
 *
 * 节奏定案（2026-09-24）：首局原始时代 → 破冰重置，目标挂机 8-14 小时。
 * 定这个时长靠的是三条结构，不是三个系数：
 *   S1 削壳必须吃资源/燃料（ miracle 工程），玩家在「保障燃料」上做取舍
 *   S2 资源有仓储上限，超上限的部分浪费，逼玩家消费而非囤积
 *   S3 建筑成本指数 STEP 加陡，人口生长放缓，使「系数」的增长有墙
 */
(function (root) {
  'use strict';

  var CFG = {
    /* ---- 版本号与更新日志（2026-10-27 恢复）----
     * VERSION = 当前构建版本号；CHANGELOG = 最新在前，游戏内「更新日志」面板渲染这张表。
     * ⚠️ 2026-11-06 本地化：items 里存的是 i18n 语义 key，不是中文原文。中文基准与英文译文都在 i18n_text_inventory.xlsx / src/locales/zh-CN.js / electron/locales/en-US.js，
     *   由 render.js 的 openChangelog() 经 SB.i18n.t() 取词。改文案先改登记表再重新生成词库，不要在这里写回中文硬编码。
     * ⚠️ 版本号口径（2026-10-27 用户拍板改动）：对外版本名改为 `Ver1.0.1`，
     *   取代此前 `v0.MAJOR.MINOR`（原约定 2026-10-11 立，2026-10-27 废止）。
     *   对外文案 / TapTap 版本描述 / README 三处必须同口径。
     * ⚠️ 更新日志系统 2026-10-25 曾被整体删除（CFG.CHANGELOG、自动弹窗、页脚按钮与面板、
     *   meta.seenVersion）；2026-10-27 用户要求恢复，四处一并重建。 */
    VERSION: 'Ver1.4.5',
    /* ⚠️ 2026-10-28：Ver1.0.4-test 那三个 TEST_* 开关（静默启动 / 触摸水波纹 / 按下即关）
     *   已按用户拍板**整段摘除**，不再以「置 false」形式留在配置里 —— 留在表里就还有被
     *   误开的风险，也会让 `_repack.py` 的版本名一致性断言失去意义。
     *   对应的三段代码（bootUi 的弹窗包一层、installTouchPing、input.js 的按下即关）
     *   一并删除；更新日志**红点**与「更新日志」按钮入口保留。 */
    /* entering（2026-10-28 语义变更）：meta.seenVersion 与之不等 ⇒ 该版本有未读更新
     *   ⇒ 页脚「更新日志」按钮亮**红点**（不再是自动弹窗，见 game.js hasUnreadChangelog）；
     *   玩家点开面板后才写回 seenVersion 熄灯。
     * 老存档 meta 里没有 seenVersion ⇒ 恢复后第一次进入会亮红点，符合预期。 */
    CHANGELOG: [
      /* Ver1.4.5（2026-12-03）本段对外 4 条，逐条对应：
       * ① 传承三选一新增「重抽」：次数住 meta（跨普通轮回保留、开局 0），看广告 +3 不设上限，
       *    星屑商店 50 星屑节点「重抽印记」在每次发新榜时 +1；掀幕清账。重抽本身不自增。
       *    → changelog.veil.heritage_reroll；
       * ② 终末危机页底部显示传承墙（此前危机分支早退，玩家以为外交给的卡被吞了），
       *    并在击退天灾后按吞并同规则发一榜纪元 9–11 金色传承卡。
       *    → changelog.war.crisis_legacy；
       * ③ 修复建筑「升级」按钮闪烁 / 面板整体上下抖：买得起与买不起翻转时会整块重建
       *    面板，现改为结构恒定 + 原地回填（disabled / 行态 / 缺料条 / 追踪钮四处同步）。
       *    → changelog.fix.building_afford_rebuild；
       * ④ 纪元十一（α）六项深空科技开放研究，ERA12 三项仍锁（预告）。
       *    → changelog.technology.era11_open。
       * ⚠️ 本段 4 条；全数组 key 计数 188+4=192（_repack.py 断言同步）。 */
      { v: 'Ver1.4.5', date: '2026-12-03', items: [
        'changelog.veil.heritage_reroll',
        'changelog.war.crisis_legacy',
        'changelog.fix.building_afford_rebuild',
        'changelog.technology.era11_open'
      ] },
      /* Ver1.4.4（2026-11-30）本段对外 5 条，逐条对应：
       * ① 飞升挑战可以主动结束（此前账本 meta.activeAscensionChallenge 跨周目续接，
       *    连「重开本周目」都会把同一个挑战装回来，只剩「打完」一条路）
       *    → changelog.fix.challenge_abandon；
       * ② 修复系统解锁叙事弹窗被压扁、按钮点到屏幕外（手机端高度上限只按 100dvh 算，
       *    小游戏容器里 dvh 报出远小于屏幕的值时卡片被压到 234px，只看得到上半截）
       *    → changelog.fix.story_modal_squash；
       * ③ 修复传承卡 / 政策卡描述里把加法系数当倍率换算，印出「+-90% / +-50% / +-20%」
       *    → changelog.fix.policy_desc_sign；
       * ④ 轮回商店顶部余额条加轮回点 ⇄ 星屑快捷兑换，不必再翻到星屑商店底部
       *    → changelog.ui.meta_quick_exchange；
       * ⑤ 修复《时间钳形攻势》等挑战档位说明印「本轮全产出 -NaN%」：档位专属字段被
       *    通用产出削减模板当数字读，补专属文案 + 兜底有限值守卫
       *    → changelog.fix.challenge_tier_nan。
       * ⚠️ 本段 5 条；全数组 key 计数 183+5=188（_repack.py 断言同步）。 */
      { v: 'Ver1.4.4', date: '2026-11-30', items: [
        'changelog.fix.challenge_abandon',
        'changelog.fix.story_modal_squash',
        'changelog.fix.policy_desc_sign',
        'changelog.ui.meta_quick_exchange',
        'changelog.fix.challenge_tier_nan'
      ] },
      /* Ver1.4.3（2026-11-29）本段对外 7 条，逐条对应：
       * ① 手机端工坊配方卡上下跳动修复（追踪按钮从按钮组第二行移到配方名右侧）
       *    → changelog.fix.craft_track_jump；
       * ② 星屑商店补顶部吸附余额条（与轮回商店同款，含已点亮节点/累计阶数）
       *    → changelog.ui.stardust_sticky_balance；
       * ③ 离线补算可中断续算（断点随存档落盘，切后台/被回收后接着算）
       *    → changelog.fix.offline_catchup_resume；
       * ④ 飞升挑战入口的解锁说明（从未掀过幕的存档锁定并写明原因）
       *    → changelog.fix.ascension_lock_hint；
       * ⑤ 飞升挑战开局与真正掀幕同口径发奖（枯荣起始轮回点/星屑 + 空洞档位星屑）
       *    → changelog.fix.ascension_start_rewards；
       * ⑥ 《美好旧日》政体被动卡跨飞升保留
       *    → changelog.fix.gov_passive_keep；
       * ⑦ 流畅度：星图页离屏暂停、背景帧逐帧预载、隐藏页签不重绘、音频按需取数据
       *    → changelog.opt.frame_loading。
       * ⑧ 飞升「硅基承续 · 鳞/眼/手 LV3」星屑加成口径修复（工坊区全部建筑合计等级，
       *    不再是单座工坊等级）→ changelog.fix.veil_workshop_stardust。
       * ⚠️ 2026-11-29 用户拍板**不写**的三条（key 已建，按 i18n 规范不删退役 key，
       *    只从本段 items 摘掉；将来要写回只需加回 items）：
       *    英文/繁中残留中文修正 → changelog.fix.i18n_leftover_chinese；
       *    势力地图领域名改书法标签 → changelog.ui.void_map_labels；
       *    异步存储宿主存档导入反馈 → changelog.fix.save_import_async。
       * ⚠️ 同批实装但也没写进对外日志：轮回确认时提示「失能逆时屋本次不保留」
       *    （game.reset.chrono.disabled_warning 已有，未建 changelog key）。
       * ⚠️ 本段 8 条（⑧ 为 11-29 用户反馈后追加）；全数组 key 计数 175+8=183
       *    （_repack.py 断言同步）。 */
      { v: 'Ver1.4.3', date: '2026-11-29', items: [
        'changelog.fix.craft_track_jump',
        'changelog.ui.stardust_sticky_balance',
        'changelog.fix.offline_catchup_resume',
        'changelog.fix.ascension_lock_hint',
        'changelog.fix.ascension_start_rewards',
        'changelog.fix.gov_passive_keep',
        'changelog.opt.frame_loading',
        // —— 2026-11-29 追加：玩家反馈飞升工坊区星屑加成不生效 ——
        'changelog.fix.veil_workshop_stardust'
      ] },
      /* Ver1.4.2（2026-11-25）本段对外 7 条，逐条对应：
       * ① 轮回商店补齐星屑商店同款节点详情气泡（点开看效果/成本/前置，购买移入气泡）
       *    → changelog.fix.tide_perk_detail；
       * ② 设置里一个开关同时管星屑/轮回商店的节点详情弹窗，默认开、关掉完整恢复旧交互
       *    → changelog.ui.perk_detail_toggle；
       * ③ 生命织章全部节点基础数值砍半，双线共鸣规则不变——满和谐(+100%)才回到改前标值
       *    → changelog.balance.gene_half；
       * ④ 2026-11-27 追加（本版未发版，故并入同段而非新开 Ver1.4.3）：第二批四项飞升挑战
       *    （时间钳形攻势 / 新难题 / 一往无前 / 寸土寸金，各带成就章）
       *    → changelog.challenge.veil_four_new；
       * ⑤ 飞升挑战跨普通轮回续接 + 飞升周期账本基准 → changelog.challenge.ascension_persist；
       * ⑥ 市政卡解锁图标 → changelog.ui.civic_unlock_icons；
       * ⑦ 手机端巢穴两态跳动修复 → changelog.fix.village_mobile_jump。
       * ⚠️ 本版**实装但用户拍板不写进对外日志**的三项（词条保留、此处不引用）：
       *    升维终局十一段分镜（含最后一幕 15 秒星空画布动画）→ changelog.finale.ascension_open；
       *    逆时屋按座结算 → changelog.chrono.multi_house；
       *    升维节点 N/10 数字面板 → changelog.ui.unity_progress。
       *    三个 key 仍在三语词库与登记表（SB 编号已分配，按 i18n 规范不删退役 key）。
       * ⚠️ 升维结局文案此前只补了中文，英文/繁中玩家会看到 key 名；本版连同
       *    ui.finale.ascension.* 15 条 + ui.finale.cosmic_congratulations 一并补齐三语（与是否写日志无关）。
       * ⚠️ 本段 7 条；全数组 key 计数 168+7=175（_repack.py 断言同步）。 */
      { v: 'Ver1.4.2', date: '2026-11-25', items: [
        'changelog.fix.tide_perk_detail',
        'changelog.ui.perk_detail_toggle',
        'changelog.balance.gene_half',
        // —— 2026-11-27 追加：第二批飞升挑战与配套系统 ——
        'changelog.challenge.veil_four_new',
        'changelog.challenge.ascension_persist',
        // —— 同批 UI 与修复 ——
        'changelog.ui.civic_unlock_icons',
        'changelog.fix.village_mobile_jump'
      ] },
      /* Ver1.4.1（2026-11-25 热修）：修复 Ver1.4.0 移植 PR#1 工坊改动时漏掉 `slots` 变量定义。
       * 已建成工坊且拥有自动制作槽的玩家读档后，工坊面板会抛出 ReferenceError，
       * 导致主循环计时器未启动、资源/人口不涨、面板停在「读取中」、按钮未接线。
       * 本次按 PR 原实现补齐 `var slots = s.autoSlots || []` 与 `var used = slots.length`，
       * 并把空槽判定放宽为 `cap <= 0 && !slots.length`（有槽即显示，不再被未解锁文案吞掉）。
       * 仅此一处代码改动；VERSION / CHANGELOG / index.html ?v / _repack.py 断言同步。 */
      { v: 'Ver1.4.1', date: '2026-11-25', items: [
        'changelog.fix.auto_slot_reference_error'
      ] },
      /* Ver1.4.0（2026-11-25 建段）：生命织章（基因飞升）正式开放 + 六处玩家可见修正。
       * 此前三条路径中「生命织章」的入口被临时门禁挡住（wip），节点结算、双线共鸣、
       * 三级效果与 Lv3 文案均已实现并接线，但玩家进不去。本次移除 gn 的 wip 门禁，
       * 并补齐八节点图标、双分支识别图标、共鸣太极弹窗与 Lv3 追加句 / 红字文案。
       * ⚠️ 2026-11-25 用户拍板：移除原第 3/4 条（奇观无条件加成、太阳星环 θ 停产），
       *    换入四处已修问题：工坊占槽清单标题、安那其旧档清槽提示、挑战结果本地化、
       *    四座建筑背景文案归位。被移除的两条语义 key 按纪律保留在词库，只从日志摘掉。
       * ⚠️ 2026-11-25 追加第六处修正：公司页等级/进度与真实结算同源 —— 买「快速扩张」
       *    后页面不再滞后一级，产出与仓储上限随晋级正确变化（玩家反馈「升级无效」）。
       * ⚠️ 本段 7 条；全数组 key 计数 164−2+5=167（_repack.py 断言同步）；三语词库已补齐，
       *    i18n_text_inventory.xlsx 登记表仍欠账（上轮批量搬运 + 本轮新增/改写），待补。
       * ⚠️ 本次只做「写日志 + 开放入口」：VERSION / CHANGELOG / index.html ?v / _repack.py 断言
       *    四项一并做；回归与数值标定待用户当次明说才跑；封包与上传等用户当次明说「发版」。 */
      { v: 'Ver1.4.0', date: '2026-11-25', items: [
        'changelog.veil.gene_open',
        'changelog.fix.auto_slot_prereq',
        'changelog.fix.workshop_slot_title',
        'changelog.fix.anarchy_card_unseated',
        'changelog.fix.challenge_result_i18n',
        'changelog.fix.building_flavor_alignment',
        'changelog.fix.company_tier_ui_sync'
      ] },
      /* Ver1.3.2（2026-11-22 建段）：大轮回不清挑战。
       * 用户 11-22 两次拍板定案：先推翻「飞升清普通挑战」，再确认「包括轻车熟路的奖励
       * 一起不清」。根因：meta.challenges.completed 的档位同时是 12+ 处永久奖励的唯一
       * 真源（产出 / 星屑 / 初始人口 / 研究成本等全读 tierDone），清档位 = 连奖励一起撤，
       * 而成就墙的挑战章不撤 ⇒「章在、效果没了」；meta.buildingLvlTotal 同理是「轻车熟路」
       * 累计真源。故掀幕飞升后两者都保留，本局已达成的挑战也照常结算。
       * 同段另收三条同批 bug 修复：星图切页签后台空转发烫（上一版 starmap_60fps
       * 只覆盖「页面隐藏」，漏了游戏内切页签）、灯塔仓储口径、挑战档位惩罚文案。
       * ⚠️ Ver1.3.0 历史段 changelog.veil.ascension 的「清除除成就之外的所有状态」是
       *    已上线日志，按惯例不改；新段首条即为对该口径的明文修正。
       * ⚠️ 本次只做「写日志」：VERSION / CHANGELOG / index.html ?v / _repack.py 断言
       *    四项一并做；封包与上传等用户当次明说「发版」。 */
      { v: 'Ver1.3.2', date: '2026-11-22', items: [
        'changelog.fix.ascension_keep_challenges',
        'changelog.fix.ascension_keep_second_nature',
        // —— 同批 bug 修复 ——
        'changelog.performance.starmap_tab_inactive',
        'changelog.fix.lighthouse_storage_scope',
        'changelog.fix.challenge_tier_rule_text'
      ] },
      /* Ver1.3.1（2026-11-19 建段）：2026-11-20/21 改动合集。
       * 2026-11-21 定稿：图标换新、六项新飞升挑战（第一批三项 + 第二批三项，用户指出不能只写后三项）、
       *   政策卡自动接替、戴森停机、轮回商店折叠、快速跳转改名与两项修复。
       * ⚠️ 按用户 2026-11-21 拍板：当时尚未开放的飞升路线（灵能 / 基因）不写进更新日志，
       *    故删去原 changelog.veil.gene_ascension 条目。生命织章于 2026-11-25 开放后，
       *    当前路径状态改由 changelog.veil.path_status 表达；此段仍保留当时的版本记录。 */
      { v: 'Ver1.3.1', date: '2026-11-19', items: [
        'changelog.art.achievement_icons_batch',
        'changelog.ascension.six_new',
        'changelog.civic.retire_auto_replace',
        'changelog.dyson.auto_stop',
        'changelog.ui.meta_fold_tidebar',
        'changelog.ui.walk_panel_rename',
        'changelog.fix.void_faith_civic',
        'changelog.fix.workshop_auto_slot_text'
      ] },
      /* Ver1.3.0（2026-11-17；2026-11-18 定稿）：「帷幕之后」大轮回落地 —— 掀幕开新周目，
       * 11-18 用户贴回定稿：从 10 条精简为 7 条（删装配台/路径打磨/三级预览/价目/死锁修复，
       * 改写大轮回与两条性能，新增界面美化与飞升路径状态两条）。按用户裁定：ERA11 科技名
       * 用「掀起帘幕」（与 techs.js beyond_veil 真名一致）；飞升路名保留用户原文
       * 「灵能飞升 / 基因飞升」（与游戏内虚境升华/生命织章不同，用户明确保留）。
       * items 按玩家要求分四组：UI → 飞升系统 → 星屑节点 → 性能修复。
       * ⚠️ 本次只做「写日志」：VERSION 已是 Ver1.3.0、index.html ?v= 已 bump；
       *    _repack.py 的版本断言 / 版本清单 / key 条数断言、封包与上传，
       *    一律留到用户当次明说「发版」时统一做。 */
      { v: 'Ver1.3.0', date: '2026-11-17', items: [
        // —— ① UI 更新 ——
        'changelog.veil.tabs',
        'changelog.ui.tree_polish',
        // —— ② 飞升系统 ——
        'changelog.veil.ascension',
        'changelog.veil.path_status',
        // —— ③ 星屑节点 ——
        'changelog.stardust.new_nodes',
        // —— ④ 性能修复（离线读取慢 / 长期卡顿）——
        'changelog.performance.offline_speedup',
        'changelog.performance.long_session_stutter'
      ] },
      /* Ver1.2.4（2026-11-16）：随行资源面板 —— 右下角常驻按钮点开三分区，
       * 一处看全部资源与热液能的当前数量，按用户拍板不显示增减速度。
       * ⚠️ 本次升版四步已做 VERSION / CHANGELOG / index.html ?v；封包与上传等用户当次明说「发版」。 */
      { v: 'Ver1.2.4', date: '2026-11-16', items: [
        'changelog.ui.walk_panel'
      ] },
      /* Ver1.2.3（2026-11-15）：Ver1.2.2 上线之后的 8 条玩家可见改动合集。
       * 排序沿用玩家要求：新增类置段首，其余按「界面 → 修复」分组。
       * ⚠️ 本次只做「写日志」：VERSION 同步升到 Ver1.2.3；index.html ?v bump、
       *    _repack.py 的版本断言 / 版本清单 / 131→139 条 key 断言、封包与上传，
       *    一律留到用户当次明说「发版」时统一做（见 .workbuddy/memory）。 */
      { v: 'Ver1.2.3', date: '2026-11-15', items: [
        // —— 新增 ——
        'changelog.stardust.exchange_batch',
        'changelog.war.tide_tree_military',
        'changelog.ui.workshop_craft_owned',
        // —— 修复 ——
        'changelog.fix.policy_picker_card_style',
        'changelog.fix.skydrill_legacy_migration',
        'changelog.fix.workshop_upgrade_prerequisite',
        'changelog.fix.military_eureka_condition_text',
        'changelog.fix.conqueror_reward_wording'
      ] },
      /* Ver1.2.2（2026-11-13）：1.2.1 之后的战争系统补完、存档修复与挑战奖励；
       * 并补记 2026-11-14 三处玩家直接报障/反馈：离线加载提速、星图页发热、工坊升级项追踪（不另升版）。
       * ⚠️ 补记「批判的武器」：与「武器的批判」同批实装（2026-11-12）却漏写进日志，2026-11-14 补上。
       * 新增挑战类条目置于段首（玩家要求）；两条互为正反的挑战相邻排列。 */
      { v: 'Ver1.2.2', date: '2026-11-13', items: [
        // —— 新增终局挑战 ——
        'changelog.war.challenge_pacifist',
        'changelog.war.challenge_weapon_critique',
        'changelog.war.challenge_totalwar_doctrine',
        'changelog.war.challenge_raider',
        'changelog.war.challenge_conqueror',
        // —— 修复 / 界面 ——
        'changelog.fix.siege_research_repeat_on_reload',
        'changelog.fix.war_loss_population_ratio',
        'changelog.ui.military_power_popup',
        // —— 性能优化（离线补算 / 星图发热）——
        'changelog.performance.offline_food_speedup',
        'changelog.performance.starmap_60fps',
        // —— 工坊 ——
        'changelog.workshop.upgrade_tracking'
      ] },
      /* Ver1.2.1（2026-11-12）：三处玩家直接报障修复 —— 外交页「择取区域」按钮首次关闭/择卡后无反应、
       * 市政面板卷轴闪动、科技面板周期性闪动。升版四步中本次仅做 VERSION / CHANGELOG 两项；
       * index.html ?v= 与 _repack.py 断言待用户授权发布时再做。 */
      { v: 'Ver1.2.1', date: '2026-11-12', items: [
        // —— 修复 ——
        'changelog.fix.heritage_draft_unresponsive',
        'changelog.fix.civic_scroll_flicker',
        'changelog.fix.tech_panel_flicker'
      ] },
      /* Ver1.2.0（2026-11-12）：战争系统整体落地 —— 外交页与七阶敌国战役、三种战争行动与军力系统、
       * 敌国主动入侵、配套军事科技/工坊升级/建筑/奇观、战争与入侵结果提示。升版四步已补齐
       * （VERSION / CHANGELOG / index.html ?v / _repack.py 断言）。 */
      { v: 'Ver1.2.0', date: '2026-11-12', items: [
        // —— 新增：战争系统 ——
        'changelog.war.diplomacy_pane',
        'changelog.war.actions_and_power',
        'changelog.war.enemy_invasion',
        'changelog.war.military_tech_civics',
        'changelog.war.military_buildings_wonders',
        'changelog.war.result_feedback'
      ] },
      /* Ver1.1.1（2026-11-09）：1.1.0 之后的未发布改动合集。两条显示类优化 + 三条真实 bug 修复，
       * 其中「退役市政卡仍在生效」与「挑战竣工分母塌陷」都是玩家直接报过的现象。
       * 升版四步已补齐（VERSION / CHANGELOG / index.html ?v / _repack.py 断言）；2026-11-10 封包。 */
      { v: 'Ver1.1.1', date: '2026-11-09', items: [
        // —— 优化 ——
        'changelog.ui.number_units',
        'changelog.settings.ui_scale',
        // —— 修复 ——
        'changelog.fix.retired_policy_still_active',
        'changelog.fix.challenge_progress_denominator',
        'changelog.fix.pollution_policy_supersede'
      ] },
      /* Ver1.1.0（2026-11-07）：线上从 rc42-v1.0.17 直升。Ver1.0.18 / Ver1.0.19 两个包
       * 只封包、从未上线，故不单独留段；它们与 Ver1.0.17 段里后来补记的 7 条一起收编到本段。
       * Ver1.0.17 段保留线上玩家实际看到过的 3 条，逐字不动。 */
      { v: 'Ver1.1.0', date: '2026-11-07', items: [
        // —— 新增 ——
        'changelog.faith.tenet_system',
        'changelog.talent.stardust_shell_suppression',
        'changelog.talent.prestige_shellbreak_zeal',
        'changelog.talent.drill_overdrive',
        'changelog.challenge.wandering_terra_prerequisite',
        'changelog.ui.track_dock_craft_jump',
        'changelog.art.illustrated_icons',
        // —— 修复 ——
        'changelog.fix.furnace_blank_screen',
        'changelog.fix.ad_boost_carry_over',
        'changelog.fix.cycle_only_on_real_prestige',
        'changelog.fix.save_pick_by_run_count',
        'changelog.fix.wandering_terra_prereq_count',
        'changelog.fix.pollution_building_flavor',
        // —— 优化 ——
        'changelog.ui.help_badge_reposition',
        'changelog.ui.cycle_wording'
      ] },
      { v: 'Ver1.0.17', date: '2026-11-05', items: [
        // —— 修复 ——
        'changelog.fix.geology_threshold_inverted',
        'changelog.fix.hidden_completed_persistence',
        // —— 调整 ——
        'changelog.balance.warmstone_dynamic_rate'
      ] },
      { v: 'Ver1.0.16', date: '2026-11-04', items: [
        // —— 修复 ——
        'changelog.fix.challenge_settlement_no_reward',
        'changelog.fix.auto_workshop_slots',
        'changelog.fix.compound_factory_slot',
        // —— 调整 ——
        'changelog.balance.geology_threshold_25_percent'
      ] },
      { v: 'Ver1.0.15', date: '2026-11-04', items: [
        // —— 新增：四项终局挑战 ——
        'changelog.challenge.anarchy',
        'changelog.challenge.good_old_days',
        'changelog.challenge.three_world_launch_network',
        'changelog.challenge.mastery_eternity_moment',
        'changelog.challenge.endgame_restrictions',
        'changelog.challenge.tiered_prestige_bonus',
        // —— 修复 ——
        'changelog.fix.geek_stuck_post_shellbreak',
        'changelog.fix.geek_idle_energy_drain',
        'changelog.fix.challenge_active_after_shellbreak',
        'changelog.fix.merfolk_hydrothermal_bonus',
        // —— 新增 / 改进 ——
        'changelog.settings.replay_wandering_terra'
      ] },
      { v: 'Ver1.0.14', date: '2026-11-03', items: [
        // —— 修复 ——
        'changelog.fix.post_shellbreak_simulation_stalled',
        'changelog.fix.save_post_shellbreak_progress'
      ] },
      { v: 'Ver1.0.13', date: '2026-11-03', items: [
        // —— 修复 ——
        'changelog.fix.multilevel_tech_load',
        'changelog.fix.water_pollution_completion_label',
        'changelog.fix.water_pollution_active_label',
        'changelog.fix.load_era_rollback',
        // —— 新增 / 改进 ——
        'changelog.shellbreak.post_shellbreak_continuation',
        'changelog.shellbreak.challenge_resolution_choices',
        'changelog.challenge.release_restrictions',
        'changelog.challenge.progress_persists_post_shellbreak',
        'changelog.achievement.clear_waters_of_deep'
      ] },
      { v: 'Ver1.0.12', date: '2026-11-03', items: [
        // —— 修复 ——
        'changelog.fix.happiness_cost_blissful_reign',
        // —— 新增：挑战《水体污染》 ——
        'changelog.challenge.water_pollution',
        'changelog.challenge.water_pollution_content',
        'changelog.challenge.water_pollution_rewards'
      ] },
      { v: 'Ver1.0.11', date: '2026-11-02', items: [
        // —— 修复 ——
        'changelog.fix.sky_drill_post_shellbreak_energy',
        'changelog.fix.university_upgrade_value_refresh',
        'changelog.fix.thin_shell_wisdom_values',
        // —— 新增 / 改进 ——
        'changelog.challenge.replay_highest_tier',
        'changelog.ui.prestige_shop_tab_visible',
        'changelog.ui.clickable_text_links'
      ] },
      { v: 'Ver1.0.10', date: '2026-11-01', items: [
        // —— 修复 ——
        'changelog.fix.prestige_perk_effects',
        // —— 新增 / 改进 ——
        'changelog.ui.auto_study_controls',
        'changelog.audio.new_tracks'
      ] },
      { v: 'Ver1.0.9', date: '2026-10-31', items: [
        // —— 新增：挑战《流浪泰拉》+ 兑换码 ——
        'changelog.challenge.wandering_terra',
        'changelog.challenge.wandering_terra_rules',
        'changelog.challenge.wandering_terra_rewards',
        'changelog.technology.wandering_terra_additions',
        'changelog.wonder.wandering_terra_additions',
        'changelog.building.wandering_terra_additions',
        'changelog.workshop.wandering_terra_upgrades',
        'changelog.achievement.wandering_terra',
        'changelog.settings.redeem_codes',
        // —— 修复 ——
        'changelog.challenge.goal_descriptions'
      ] },
      { v: 'Ver1.0.8', date: '2026-10-30', items: [
        // —— 修复 ——
        'changelog.performance.offline_progress',
        // —— 新增 / 改进 ——
        'changelog.ui.building_tracker',
        'changelog.ui.shellbreak_hint'
      ] },
      { v: 'Ver1.0.7', date: '2026-10-30', items: [
        // —— 修复 ——
        'changelog.fix.taptap_local_save_fallback',
        'changelog.fix.import_save_revision',
        'changelog.fix.background_save',
        'changelog.fix.import_save_code_readback',
        // —— 新增 / 改进 ——
        'changelog.ui.cloud_restore_immediate',
        'changelog.save.diagnostics_api_shape'
      ] },
      { v: 'Ver1.0.6', date: '2026-10-30', items: [
        // —— 修复 ——
        'changelog.fix.taptap_startup_wait',
        'changelog.fix.late_taptap_local_recovery',
        // —— 新增 / 改进 ——
        'changelog.save.diagnostics_startup_wait'
      ] },
      { v: 'Ver1.0.5', date: '2026-10-29', items: [
        // —— 修复 ——
        'changelog.fix.prestige_upgrade_migration',
        'changelog.fix.sky_drill_status_labels',
        'changelog.fix.policy_slot_descriptions',
        // —— 新增 / 改进 ——
        'changelog.save.manual_save',
        'changelog.ui.resource_breakdown',
        'changelog.ui.build_tracker'
      ] },
      { v: 'Ver1.0.4', date: '2026-10-29', items: [
        // —— 修复 ——
        'changelog.fix.auto_recover_saves',
        'changelog.fix.invalid_resource_save_repair',
        'changelog.fix.backup_channels',
        'changelog.fix.readback_verification',
        // —— 新增 / 改进 ——
        'changelog.save.copy_diagnostics',
        'changelog.save.emergency_copy',
        'changelog.save.export_diagnostics'
      ] },
      { v: 'Ver1.0.3', date: '2026-10-28', items: [
        // —— 修复 ——
        'changelog.fix.cloud_startup_timeout',
        'changelog.fix.cloud_restore_reload_loop',
        'changelog.fix.save_import_readback',
        'changelog.fix.modal_tutorial_overlay',
        'changelog.fix.energy_saving_civic',
        // —— 新增 / 改进 ——
        'changelog.ui.changelog_badge',
        'changelog.achievement.second_nature_reward',
        'changelog.ui.silent_autoclick',
        'changelog.settings.autoclick'
      ] },
      { v: 'Ver1.0.2', date: '2026-10-28', items: [
        'changelog.save.cloud_restore_on_start',
        'changelog.save.local_cloud_comparison'
      ] },
      { v: 'Ver1.0.1', date: '2026-10-27', items: [
        'changelog.save.automatic_cloud_backup',
        'changelog.ui.policy_slot_selection',
        'changelog.copy.deep_sea_fish_farm'
      ] }
    ],
    /* ---- 未发布科技名单 ----
     * 2026-12-03 用户拍板：**ERA11 深空六项全部开放研究**（从本名单移除）。
     * ERA12 三项（starfrontier / constant_edit / ascend_dimension）继续锁，等结局内容做完再开。
     * ⚠️ 只挡 canStudy / studyBlocked 两个「研究」口，**不改名字显隐**：
     *    名字仍由 metOf（尤里卡）控制 —— 飞升玩家开了路径后，深空三项的 pathOpened
     *    尤里卡成立，名字照常亮出；era12 三项则点了研究会被挡（status「暂不可研究」+ title 说明）。
     * ⚠️ 开放 era11 后 relativistic_weapon（era11 的 key）可被研成 ⇒ era11 done ⇒
     *    玩家会推进到 era12。era12 零 key ⇒ advanceEra 的 p.era>=E.length 自然停，
     *    抵达即终点；三项仍锁 ⇒ 玩家停在 Ω 纪元看到「后续版本推出」的预告，正是预期。
     * 发布时：清空本数组即可，tech.js 两处判据自动放行，无需改代码。 */
    UNRELEASED_TECHS: ['starfrontier', 'constant_edit', 'ascend_dimension'],
    // ---- ERA9 星海终局常量 ----
    /* SUNSAIL_HYDRO：太阳帆（星图累加器，s.sunSails，无限）每帆每秒供给的热液能（用户 2026-10-19 确认：0.1→0.05）。
     *   进 hydro 供给侧，与核热厂/泰坦气云并联相加（economy.hydroAlloc sunSailSupply）。 */
    SUNSAIL_HYDRO: 0.05,
    /* ERA11/12 深空探针（2026-11-23 实装，spec §3.1 用户拍板）：
     *   PROBE_CYCLE   —— 发射节律 600 秒/枚（10 分钟），不走 launchCycleOf 的矢量控制压减（探针固定节律）。
     *   PROBE_DARK    —— 每枚探针每秒产暗物质（本局内按枚累加、每枚持续产，×dt 写池）。
     *   RING_DARK     —— 恒星锻炉开启后太阳星环每秒产暗物质。
     *   RING_HYDRO / RING_THETA —— 恒星锻炉开启后太阳星环每秒耗热液能 / θ金属（关闭时保留原 θ 产出）。
     * ⚠️ 全部为用户已拍板值，标定权限仍在用户，此处只做落点。 */
    PROBE_CYCLE: 600,
    PROBE_DARK: 0.005,
    RING_DARK: 0.01,
    RING_HYDRO: 100,
    RING_THETA: 200,
    // ---- 天壳 ----
    // 厚度不是随手填的：扫描得出 rational 10.65h / rush 9.80h，都落在 8-14h 带内中部。
    // 它不是「难度」，是「长度」——砍薄只会让玩家更快看到结局。
    // 去建筑等级上限后系数从 34 涨到 73、时长涨了约 40%，故从上轮的 300000 回调到 200000。
    /* 冰封壳总厚度（一期唯一一层）。上下调这里只改变「一局多长」，不改变任何取舍结构——
     * 它是长度旋钮，不是难度旋钮。
     * ⚠️ **2026-10-07 用户拍板：100000 → 500000（5倍）**，为拉长单局体验。
     * ⚠️ **旧注释里的时长推导已全部作废**（300000→200000→100000 那一串扫描结论都是旧经济下的）：
     *   破壳速率 = BREAK_BASE(0.40) × 系数，**与壳厚完全无关**，所以壳厚 ×5 ⇒ 基础段时长 ×5。
     *   实测「真开局」单局 7.79h@100000 ⇒ **5 倍后基础段约 32h**，已远出8-14h 目标窗。
     *   这一点用户已知悉并接受（不是 bug，是长度旋钮的正常后果）。
     * ⚠️ **两处吃绝对值的逻辑会被 5 倍放大，改壳厚时必须一并看**：
     *   ① `SKYDRILL_RATE = 100 点/秒`（天穹钻机终章）：壳越厚，钻机要凿的绝对量越大
     *      ⇒ 终章从「凿穿最后 25%」变成「凿穿最后 125000 点」，且它吃 `SKYDRILL_DRILL(0.1/s)`
     *      共振钻头 + `SKYDRILL_HYDRO(20/s)` 热液能 ⇒ **资源消耗量随壳厚线性放大**，
     *      这是 5 倍壳厚下最可能被卡住的地方（不是壳厚本身，是配套产能）。
     *   ② `FLOOR_AT = 0.25` 是**比例**、不随壳厚变 ⇒ 自动段与钻机段的分界点仍是 25%，逻辑正确。
     * 结论：本次只改这一个数，不动任何配套常数（数值标定权在用户）。 */
    ICE_SHELL: 500000,
    /* ---- 冰封期（2026-09-27 改成随机触发，用户拍板）----
     * 旧形态：`shell/iceShell ≤ 0.25` 就**恒定**进冰封期，且一旦进去就再也出不来
     *   （壳只会更薄）⇒ 冰封期是「后期的一个永久状态」，不是一件会发生的事。
     * 新形态：**每个寒流季开局掷一次骰子**，中则这一整季是冰封期，季末自动解除。
     *   概率 = FREEZE_MAX × (1 − 壳剩余比例)，**线性**、壳见底时封顶 FREEZE_MAX。
     *   ⇒ 满壳开局 p = 0（不会莫名其妙挨冻）；壳剩一半 p ≈ 16.5%；壳见底 p → 33%。
     * ⚠️ 这条改动的连锁结论：**冰封期从此只在寒流季发生**，与季节轴**重合**了。
     *   旧代码里「轴 A 看壳厚、轴 B 看 t、两时段不重合」的那套论证整体作废
     *   （见 economy.warmRelief 上方那段注，已同步改写）。 */
    FREEZE_MAX: 0.33,     // 冰封期触发概率上限（壳见底时）
    COLD_SEASON_MUL: 0.6,  // 冰封期资源产出倍率（base）。⚠️ 轮回商店「寒潮储备」在其上 +0.02/级。
                           //   方案文档 L248 写「基础 0.25 → 0.33」，与现有 0.6 不一致；此处保留
                           //   现有 0.6 以免静默改动全盘平衡，待用户拍板是否改回 0.25。
    FLOOR_AT: 0.25,       // 基础自动削壳停手线：卡在 25% 由天穹钻机（wonder）凿穿最后一段。
                          // 判定必须用 <=，否则会卡在 25% 的死锁
    /* ⚠️ 2026-10-17 用户拍板：ERA7 开发期占位 1e9（避免太空时代结局中途触发 / 放开「星空探索>阈值」类尤里卡），
     *   ERA7 全部做完再回这里标定。必须与 CAP_BASE.starExplore 保持相等（e2e 有断言盯）。 */
    STAR_CAP: 400000,   // 星空槽满槽目标（太空时代终局资源）：破壳后被动累积至此 ⇒ 太空时代达成。2026-10-18 ERA8 实装：从 1e9 开发占位降到 400k（用户拍板暂定值，待标定）。
    /* ERA10（2026-10-20）：发射场制造节律基准（秒）——欧罗巴冰面发射场每「运行满 1 节律」
     * 产出 1 太阳帆或 1 戴森球节点（按等级并行：N 级 = N 份独立计时）。
     * 《空间矢量控制》eff.launchCycle = −2 ⇒ 实际节律 = max(1, 本值 + T.launchCycle)。
     * tick（economy-tick 2f）与 rates（economy-rates 发射场段）必须同读这一处。 */
    LAUNCH_CYCLE: 10,
    /* 星屑炼金双向汇率（2026-11-15 收口：原先 10 / 1 散落在 prestige.js 4 处 + render.js 2 处）。
     * ⚠️ 两个方向不对称，别写反：
     *    正向「轮回点 → 星屑」= 消耗 tidePerStardust(10) 轮回点，得 stardustPerBatch(1) 星屑；
     *    反向「星屑 → 轮回点」= 消耗 stardustPerBatch(1) 星屑，得 tidePerStardust(10) 轮回点。
     *    可成交笔数也因此不同：正向按 floor(tide / 10)，反向按 floor(stardust / 1)。
     * 这里只做「一处定义」，数值一个没改；批量的展示、钳制与扣费都读它。 */
    STARDUST_EXCHANGE: { tidePerStardust: 10, stardustPerBatch: 1 },
    /* ERA10（2026-10-20）：戴森球通关目标——太阳帆 / 戴森球节点各需此数。
     * 进度 = min(帆/DYSON_SAIL_CAP, 节点/DYSON_NODE_CAP)（双达标取小，用户拍 Q4）。 */
    DYSON_SAIL_CAP: 10000,
    DYSON_NODE_CAP: 1000,

  // ---- 广告加速（TapTap 激励视频）----
  // 看一次广告 = 当前所选档位再 ×MUL，持续 BOOST_MIN 分钟（墙钟真实时间，关游戏也在走）。
  // SPACE_ID 每个应用不同，由 MCP `check_ads_status` / `get_ad_integration_guide` 取回。
  // 空串时**不发奖**（控件也隐藏），只有 URL 显式带 ?adtest 才走 dev 直接发放的兜底。
  AD: {
    // 自海渊至群星：深海文明建设（app_id 996563）竖屏激励视频位。
    // 取证：MCP `check_ads_status` 对 996563 返回
    //   ad_config = { status:1, landscape_space_id:"1054323", portrait_space_id:"1054324" }
    // 平台按应用的游戏方向自动匹配，本作 screen_orientation=0（竖屏）⇒ 取竖屏位 1054324。
    SPACE_ID: '1054324',
    BOOST_MIN: 30,           // 每次看完加多少分钟
    BOOST_CAP_MIN: 360,      // 累计上限（6 小时），防一次刷满无限囤
    MUL: 2,                  // 加速倍率（在玩家所选档位上再乘）
    REBIRTH_DAILY_MAX: 10,   // 「看广告 +1 轮回点」每日可看次数上限（本地日期跨天自动重置）
    // 「看广告 +0.1 飞升点」（2026-11-18）：与轮回点广告**各自独立** 10 次。
    // 飞升点存在 meta.veil.points，未掀幕（veil===null）时无账本 ⇒ 按钮隐藏 + grantVeilAd 运行时拒发。
    VEIL_REWARD: 0.1,        // 每次看完发放的飞升点（不取整，与 doVeil 两位小数口径一致）
    VEIL_DAILY_MAX: 10,      // 飞升点广告每日上限（本地日期跨天自动重置，与 adRebirth 互不影响）
    /* 传承重抽广告（2026-12-03）：看完 +3 次重抽，用户拍板**不设每日上限**。
     * 次数本身要重抽才消耗，没有每日计数键，也不写 adHeritage —— 不留未用账本。 */
    HERITAGE_REWARD: 3
  },

  /* ---- 排行榜（2026-10-07）----
   * 榜 ID 由 MCP `create_leaderboard` 在**天壳应用**上创建后回填（现在全是空串）。
   * ⚠️ 建榜必须先有天壳应用，账号「音速工业」下目前只有深空放置 898459 ⇒ 同广告位，
   *    是同一个前置阻塞。
   * ⚠️ `submitScores` 单次上限 5 条 ⇒ 最多 5 个榜。
   *
   * 【时间口径：为什么不直接用 s.t】`s.t` 是**逻辑秒**（economy.js 的 `s.t += dt`，
   *   dt = STEP = 0.1），它**吃游戏倍速** ⇒ 广告 2× 一开榜上时间直接腰斩；
   *   且离线补算走**同一条** economy.tick ⇒ s.t 还**含离线时间**（封顶 offlineCap）。
   *   所以另记 `S.wallT`（墙钟秒，不吃倍速）。离线挂机照算进成绩 —— 游戏本就支持
   *   离线补算，那段时间确实在推进你的文明。
   *
   * 【口径：scoreType / scoreOrder / calcType】来自 MCP `create_leaderboard` 的真实
   *   enum，不是猜的：
   *     scoreType  : 'numeric' | 'time'       （time = 时间榜）
   *     scoreOrder : 'desc'(高→低) | 'asc'(低→高)（asc = 越快越靠前）
   *     calcType   : 'sum' | 'best' | 'latest' （best = 取历史最好一局）
   * ⚠️ `score` 必须是**整数**（平台文档明写 Integer）⇒ 时间榜只能提交整秒。
   * ⚠️ RANK_LB 里的下标是 `submitScores({scores:[...]})` 数组的位置，与 MAP.key 一一对应。 */
  RANK: {
    /* 键名自取，值是榜 ID。任一项为空串 ⇒ 该榜跳过提交（不占5 条配额），
     * 入口按 available() 决定是否显示。
     * ⛔ 必须初始化为**空串**（不是 {} / null / undefined）：rank.js 用 `if (lb[k])` 判
     *   「是否回填」，而 {} 也是 truthy ⇒ 会把未回填的榜当成已回填并发请求，
     *   报出 500001。与广告 SPACE_ID 那次是同构的坑（truthy 占位）。 */
    LB: {
      /* 2026-10-26 于现行发布主体 996563 上重建全部 9 榜，经 MCP create_leaderboard 返回的
         「客户端 ID」回填（旧 963517 的 7 个 ID 已作废——996563 重连后 list 为 0 条）。
         榜参数核对：period 均「不重置」⇔ calc_type:best 语义一致。 */
      fastest: 'wk8s9lkm23g2eihkz8',    // 最快凿穿冰壳   time / asc  / best  (db 12737)
      firstFaith: 'zgq97kctyiqffhcr9p', // 最快立教       time / asc  / best  (db 12738)
      dev: 'riikrs1jp5m6a1nyjy',        // 综合发展分     numeric / desc / best  (db 12739)
      wonder: 'ew5xr8ex1y75ndd9kd',     // 入藏奇观       numeric / desc / best  (db 12740)
      cycle: 'dl64gq9ao80hvnn5j8',      // 轮回次数       numeric / desc / best  (db 12741)
      star: '3o19a9rpfhm8bnbe94',       // 最多星屑       numeric / desc / best  (db 12742)
      tide: 'peq757lhctr3dqzx8j',       // 最多轮回点     numeric / desc / best（累计获得数单独记账，兑换往返不重复计入）(db 12743)
      dyson: 'bvn169c2u30f2xhmqj',      // 最快建立戴森球 time / asc / best  (db 12744)
      void: '6bi4710gm6oswyed0m',        // 最快虚境飞升   time / asc / best  (db 12745)
      /* 2026-10-31 于 996563 新建（db 15061，create_leaderboard 自动发布）：
       * 流浪泰拉达成那一刻的墙钟秒数（50 座行星发动机 + 星核炉芯池灌满 50M）。 */
      drift: 'jqqgofg5g3tvb1uxwz',       // 最快流浪启程   time / asc / best  (db 15061)
      /* 星海竞速（2026-11-07 于 996563 新建，db 17618）：挑战局戴森竣工时的墙钟秒。
       * ⚠️ 不复用 dyson 全局榜 —— 普通局也提交那条，挑战局带额外时限不可能更快，
       *    复用等于永远不上榜。 */
      dysonrush: 'a2bcbiqjfc59e29uel',  // 最快星海竞速   time / asc / best  (db 17618)
      /* 水体污染（2026-11-02 定义 / 2026-11-07 于 996563 新建，db 17617）：
       * 通关瞬间的污染存量，越小越好。空串时 rank.submitRun 用 `if (lb[k])` 自动跳过、
       * 不发请求、不会 500001。 */
      pollution: 'pqfonhv7uvjrdcxl4e'    // 最低污染通关   numeric / asc / best  (db 17617)
    },
    /* 榜 -> 参数表。与 LB 平行维护，键必须对得上。 */
    MAP: {
      fastest:  { title: '最快凿穿冰壳', scoreType: 'time',   scoreOrder: 'asc',  calcType: 'best' },
      firstFaith: { title: '最快立教', scoreType: 'time',   scoreOrder: 'asc',  calcType: 'best' },
      dev:      { title: '综合发展分',   scoreType: 'numeric', scoreOrder: 'desc', calcType: 'best' },
      wonder:   { title: '入藏奇观',scoreType: 'numeric', scoreOrder: 'desc', calcType: 'best' },
      cycle:    { title: '轮回次数',     scoreType: 'numeric', scoreOrder: 'desc', calcType: 'best' },
      star:     { title: '最多星屑',     scoreType: 'numeric', scoreOrder: 'desc', calcType: 'best' },
      tide:     { title: '最多轮回点',   scoreType: 'numeric', scoreOrder: 'desc', calcType: 'best' },
      dyson:    { title: '最快建立戴森球', scoreType: 'time',   scoreOrder: 'asc',  calcType: 'best' },
      void:     { title: '最快虚境飞升', scoreType: 'time',   scoreOrder: 'asc',  calcType: 'best' },
      drift:    { title: '最快流浪启程', scoreType: 'time',   scoreOrder: 'asc',  calcType: 'best' },
      /* 星海竞速：只收录挑战周目的戴森竣工成绩。与 dyson 全局榜同用 s.wallT 这把尺子，
       * 三档时限不同 ⇒ 不按「剩余时间」排（那没法跨档比较）。 */
      dysonrush: { title: '最快星海竞速', scoreType: 'time', scoreOrder: 'asc', calcType: 'best' },
      /* 水体污染：通关瞬间的污染存量（整数、越小越好）。与 dyson/void 的时间榜并列，
       * 但比的是「你把海留得多干净」，所以是 numeric + asc。 */
      pollution: { title: '最低污染通关', scoreType: 'numeric', scoreOrder: 'asc', calcType: 'best' }
    },
    /* Steamworks 按内部 Name 查找榜单；与 TapTap 的 ID 独立维护。
     * 这些 Name 同时列在 docs/STEAM_LEADERBOARD_SETUP.md，平台侧必须逐字创建。 */
    STEAM: {
      fastest: 'shellbreak_fastest_ice_shellbreak',
      firstFaith: 'shellbreak_fastest_faith',
      dev: 'shellbreak_development_score',
      wonder: 'shellbreak_legacy_wonders',
      cycle: 'shellbreak_prestige_count',
      star: 'shellbreak_stardust',
      tide: 'shellbreak_prestige_points',
      dyson: 'shellbreak_fastest_dyson_sphere',
      void: 'shellbreak_fastest_verge_ascension',
      drift: 'shellbreak_fastest_wandering_terra',
      dysonrush: 'shellbreak_fastest_starsea_race',
      pollution: 'shellbreak_lowest_pollution_clear'
    },
    /* 时间榜的显示单位（分数仍是整秒，这里只管 UI 上怎么写）。
     *⛔ 不做「毫秒榜」：score 必须是整数，秒以下精度平台存不了。 */
    SECONDS_PER_DAY: 86400
  },

  /* ---- TapTap 成就（2026-10-15）----
   * ⛔ 与排行榜同一条边界：ID 必须是非空字符串；占位 '0' / '' / 对象都算「未回填」⇒ 跳过解锁。
   *   成就 ID 由 TapTap 后台「游戏服务 → 成就」创建后回填（MCP 无建成就工具，只能后台手建）。
   *   键与 src/achv.js 的 DEFS 一一对应，改键名两处同改。
   *   图标：assets/achievements/achv-*.png（512×512 PNG，后台创建时上传）。 */
  ACHV: {
    cold: 'SHELLBREAK_COLD',                     // 寒流禁火 — 单次挑战通关
    small: 'SHELLBREAK_SMALL',                   // 小国寡民 — 单次挑战通关
    science: 'SHELLBREAK_SCIENCE',               // 忽视科文 — 三档全通
    abyss: 'SHELLBREAK_ABYSS',                   // 深渊重压 — 三档全通
    firstRebirth: 'SHELLBREAK_FIRST_REBIRTH',     // 首次轮回 — 首次合格破壳结算

    /* ---- 2026-10-24 成就扩充（设计稿 docs/ACHV_DESIGN_v0.3.md）：+57 条 ----
     * ⛔ 全部占位 '0'：TapTap 后台建成后逐条回填真 ID（MCP 无建成就工具）。
     *    未回填期间 unlockOnce 只记本地账本（meta.achv，成就墙真源），不发平台请求。
     *    名称/简介来源《assets/achievements/成就文案_v0.1.md》（待评审）；
     *    展示文案在 src/achv.js DEFS_BASE（改键名两处同改）。 */
    /* —— 通用 12 条 —— */
    shellBreak: '0',          // 首次破壳（占位）
    dysonEnd: '0',            // 控星之人（占位）
    voidEnd: '0',             // 虚境飞升（占位）
    speedrun: '0',            // 逐光竞速（占位）
    starComplete: '0',        // 太空时代（占位）
    religion: '0',            // 立教（占位）
    rebirth10: '0',           // 十次轮回（占位）
    relic10: '0',             // 旧日遗珍（占位）
    relic25: '0',             // 遗珍全集（占位）
    techAll: '0',             // 科技大成（占位）
    civicAll: '0',            // 市政大成（占位）
    halfDyson: '0',           // 半程星环（占位）
    driftTerra: '0',          // 流浪泰拉挑战完成
    pollutionClear: '0',      // 水体污染挑战完成（占位）
    /* —— 2026-11-12：其余挑战专属成就；Steam API Name 单独登记，不回填到 TapTap ID —— */
    challengeDysonRush: '0',          // 星海竞速 — 三档全通
    challengeAnarchy: '0',            // 安那其主义 — 挑战完成
    challengeGoodOldDays: '0',        // 美好旧日 — 挑战完成
    challengeThreeLaunchSites: '0',   // 三地发射网 — 挑战完成
    challengeEternityMoment: '0',     // 永恒与须臾 — 三档全通
    challengePacifist: '0',           // 批判的武器 — 挑战完成
    challengeWeaponCritique: '0',     // 武器的批判 — 挑战完成
    challengeTotalWarDoctrine: '0',   // 核战教条 — 挑战完成
    challengeRaider: '0',             // 劫掠成性 — 挑战完成
    challengeConqueror: '0',          // 征服者 — 三档全通
    /* —— 轻车熟路 53 条（bld_* 从 SB.BUILDINGS 派生，键与建筑 id 一一对应）——
     * 口径：该建筑跨周目累计购买等级 ≥100（唯一购买漏斗 habitat.build 的 s.lvl[id]++）。 */
    bld_kelp: '0',            // 深海藻场：轻车熟路
    bld_nest: '0',            // 礁口巢：轻车熟路
    bld_coralhouse: '0',      // 石屋：轻车熟路
    bld_siltpit: '0',         // 砂矿坑：轻车熟路
    bld_hall: '0',            // 议事厅：轻车熟路
    bld_weir: '0',            // 喷口导流堤：轻车熟路
    bld_warmnest: '0',        // 深海鱼牧场：轻车熟路
    bld_kelpstore: '0',       // 海藻仓：轻车熟路
    bld_ballast: '0',         // 压舱仓：轻车熟路
    bld_lighthouse: '0',      // 灯塔：轻车熟路
    bld_workshop: '0',        // 工坊：轻车熟路
    bld_furnace: '0',         // 热泉炉：轻车熟路
    bld_library: '0',         // 潮纹馆：轻车熟路
    bld_institute: '0',       // 研究所：轻车熟路
    bld_square: '0',          // 广场：轻车熟路
    bld_temple: '0',          // 神庙：轻车熟路
    bld_hydroturbine: '0',    // 热液汽轮机：轻车熟路
    bld_hydroshop: '0',       // 热液工坊：轻车熟路
    bld_canal: '0',           // 王国潮道：轻车熟路
    bld_civichall: '0',       // 公民会堂：轻车熟路
    bld_observatory: '0',     // 天壳观测站：轻车熟路
    bld_coralfarm: '0',       // 速生珊瑚林：轻车熟路
    bld_bank: '0',            // 银行：轻车熟路
    bld_caravanserai: '0',    // 商队驿站：轻车熟路
    bld_museum: '0',          // 博物馆：轻车熟路
    bld_black_monolith: '0',  // 黑色方碑：轻车熟路
    bld_hotforge: '0',        // 热锻工厂：轻车熟路
    bld_school: '0',          // 学校：轻车熟路
    bld_theater: '0',         // 歌剧院：轻车熟路
    bld_tenement: '0',        // 廉租社区：轻车熟路
    bld_researchlab: '0',     // 科研所：轻车熟路
    bld_satellite: '0',       // 轨道卫星：轻车熟路
    bld_spacestation: '0',    // 空间站：轻车熟路
    bld_fissionplant: '0',    // 核热厂：轻车熟路
    bld_stadium: '0',         // 体育场：轻车熟路
    bld_biomatlab: '0',       // 生物材料研究所：轻车熟路
    bld_rheamine: '0',        // 瑞亚星矿井：轻车熟路
    bld_titancloud: '0',      // 泰坦星气云采集站：轻车熟路
    bld_robotbay: '0',        // 机器人充能站：轻车熟路
    bld_mars_workshop: '0',   // 马尔斯工造中心：轻车熟路
    bld_europa_launch: '0',   // 欧罗巴冰面发射场：轻车熟路
    bld_solar_ring: '0',      // 太阳星环：轻车熟路
    bld_terra_launch: '0',    // 泰拉星轨道发射场：轻车熟路
    bld_enceladus_launch: '0',// 恩克拉多斯星轨道发射场：轻车熟路
    bld_void_altar: '0',      // 虚境祭坛：轻车熟路
  },

  // ---- 纪元 ----

  /* ---- 市政（2026-09-27 兑现「议事厅开启市政树」那条欠账）----
   * 【两个来源的比例】用户口径「书手为主、议事厅给少量」——所以书手是 UNIT.culture 那条
   *   绝对值线，议事厅这里只给一个**每级**的小系数。
   * ⚠️ **HALL_RATE 是待拍值，不是标定结果**（用户口径只说了「少量」没给数）。
   *   当前 0.05/级/秒 的含义：议事厅 6 级 ≈ 0.3/s ≈ 2 个书手。改这一个数即可，
   *   别去改别处——产出侧的公式只有 economy.cultureRate 一处。 */
  CIVIC: {
    HALL_RATE: 0.05       // 议事厅每级每秒的市政点（⚠️ 待拍）
  },

  // ---- 建筑成本 ----
  // 没有全局统一系数，也没有等级上限：每建筑自带 `ratio`，成本是唯一的刹车。
  // 这条对齐猫国建设者——官方源码里 maxLevel/levelCap/buildMax 全仓库零匹配，
  // 它压住人口的手段是木屋 priceRatio 2.5（"贵"，不是"上限"）。

    // ---- 背景音乐 BGM（2026-10-31 新增 / 2026-11-07 改为按纪元分段）----
    // 单一数据源：曲名 / 作者 / 资源路径 / 播放阶段。设置面板「音乐」段只读取这里，不写死字符串。
    // ⚠️ 2026-11-07 用户拍板：不再按 s.broken 二分「破壳前/后」，改按 s.era 三段分池，
    //    每段两首、池内播完随机换下一首（shuffle，不是每局抽定一首）：
    //      era 1-4  → 01 冰壳之下 / 02 向着天穹
    //      era 5-7  → 03 初见群星 / 04 星间徜徉
    //      era 8-10 → 05 以星为局 / 06 光辉纪元
    //    ERA5 仍是壳内「破壳纪」、ERA6 才是壳外「初生纪」（见 techs.js），所以破壳瞬间
    //    **不单独换曲**，《向着天穹》也会在壳内响 —— 这是有意推翻 docs/BGM_BRIEF_v0.1.md
    //    的「两首 = 破壳前后」叙事设定，别再拿旧 brief 当判据。
    // ⚠️ 05 用专门的 Loop 轨（首尾可接），不用含 13.91s 引子 + 9.48s 尾巴的完整曲；
    //    03/04/06 暂时只有完整曲，loop 接缝由 audio.js 的 0.8s 交叉淡变遮盖。
    // file 走相对路径，与 index.html 的脚本/资源同根；文件名一律 ASCII
    //（中文名 + ~ 在 WebView 相对路径有编码风险）。author 统一「百景乐团」。
    AUDIO: {
      enabled: true,                  // 总开关：false 时连 Audio 元素都不创建（极端低端机可关）
      defaultVolume: 1,               // 默认音量（0~1）；静音由 s.audioMuted / meta.audioMuted 控制
      crossfadeMs: 800,               // 跨段 / 池内换曲 / 手动切换的交叉淡入淡出时长
      /* ⚠️ 手动选曲（2026-11-07 用户拍板）：s.audioTrack / meta.audioTrack 存曲目 id，
       *    空串 / 非法 id = 自动（按纪元分池）；非空且合法 = **锁定该曲**，优先级高于一切自动逻辑：
       *    跨纪元、破壳、轮回、播完轮换全部短路，直到玩家把下拉改回「自动」或改选另一首。
       *    两层模型照抄 audioMuted / audioVolume（本局行为 + 跨周目偏好），freshRun 必须登记。
       * 曲名保留中文基准供未加载词库时兜底；玩家实际看到的曲名、设置标签和阶段名均由 i18n key 提供。 */
      pools: [
        { id: 'under_ice',   label: '纪元 1–4', eras: [1, 2, 3, 4], tracks: ['underIce', 'firmament'] },
        { id: 'first_stars', label: '纪元 5–7', eras: [5, 6, 7],    tracks: ['glance', 'waltz'] },
        { id: 'star_sea',    label: '纪元 8–10', eras: [8, 9, 10],   tracks: ['celestial', 'radiance'] }
      ],
      tracks: {
        underIce:  { id: 'underIce',  name: '冰壳之下', author: '百景乐团', file: 'assets/audio/under_ice_depth_loop_20261030_v9_cq128.m4a' },
        firmament: { id: 'firmament', name: '向着天穹', author: '百景乐团', file: 'assets/audio/toward_the_firmament_loop_20261030_v2_cq128.m4a' },
        glance:    { id: 'glance',    name: '初见群星', author: '百景乐团', file: 'assets/audio/bgm_03_glance_to_the_stars_cq128.m4a' },
        waltz:     { id: 'waltz',     name: '星间徜徉', author: '百景乐团', file: 'assets/audio/bgm_04_waltz_among_the_stars_cq128.m4a' },
        celestial: { id: 'celestial', name: '以星为局', author: '百景乐团', file: 'assets/audio/bgm_05_celestial_game_loop_cq128.m4a' },
        radiance:  { id: 'radiance',  name: '光辉纪元', author: '百景乐团', file: 'assets/audio/bgm_06_age_of_radiance_cq128.m4a' }
      }
    },

    // ---- 破壳系数（玩家的破壳主指标）----
    // 系数 = Σ 各项贡献，破壳速率 = BREAK_BASE × 系数（点/秒）。
    // 每项都有自己的墙：人口受住房卡、级数受成本卡、研究要科技。
    // 系数因此不会无限涨，也不会一开局就满顶。
    COEF: {
      POP: 0.26, POP_POW: 0.62,   // 鱼群规模
      LVL: 0.14, LVL_POW: 0.72,   // 建筑总级数
      TECH: 0.80,                 // 每个已研究科技
      PERK: 0.10,                 // 每层轮回增益
      COLD: 1.35                  // 冰封期系数加成：壳越薄，文明越拼命
    },
    BREAK_BASE: 0.40,             // 点/秒 = BREAK_BASE × 系数
    /* 万众热忱（2026-11-05 用户拍板）：每级给基础自动削壳 +20%，加算（1 + 0.2×级数）。
     * ⚠️ 只乘在 shell.js autoRate 的独立乘区上，不进 breakCoef —— 后者还被暖石费率、
     *    星空槽、coef 型尤里卡与建造日志共用，且带 COLD / 总动员令乘区。 */
    SHELL_DRIVE_STEP: 0.2,
    STAR_BASE: 0.1,               // 星空槽被动累积速率 = STAR_BASE × breakCoef（点/秒）；较原值下调 15 倍
    STAR_UPG_BONUS: 1,            // 每装一级星空观测站升级（upg_starscope）额外 +1/s（保留旧升级语义）

    // ---- 旅行者1号（ERA8 奇观，2026-10-18 · spec §4）----
    // 星空进度两档条件效果的阈值与两档速率（wonder.js voyagerStarRate/voyagerScholarMul 读）。
    // 25% @ STAR_CAP 400k = 100k 星空探索；未满档 +100/秒（追赶），满后 +25/秒（巡航）+ 学者 +10%。
    VOYAGER_PCT: 0.25,
    VOYAGER_STAR_FULL: 100,
    VOYAGER_STAR_AFTER: 25,
    VOYAGER_SCHOLAR: 0.10,

    // ---- 哈'利法宇宙望远镜 / 魔鱼世界VR（ERA8 市政奇观，2026-10-18 · 用户市政表）----
    // 哈利法：星空两档 + 学者 +10%（与旅行者1号独立叠加，wonder.khalifa* 读）。
    // 魔鱼VR：运转持续耗热液能（hydroAlloc vrDraw 读；幸福度 +1 走 effect.happyBonus 既有通道）。
    KHALIFA_PCT: 0.25,
    KHALIFA_STAR_FULL: 100,
    KHALIFA_STAR_AFTER: 25,
    KHALIFA_SCHOLAR: 0.10,
    FISHVR_HYDRO: 5,
    /* ERA10（2026-10-20 · 用户 ERA10 表「引力弹弓」）：朱庇特质量加速站每秒耗热液能。
     * ⚠️ 奇观的运行耗流常量一直住在 CFG（对照 FISHVR_HYDRO:5 / SKYDRILL_HYDRO:20 /
     *    GEEK_HYDRO:40），建筑级耗流才住 UNIT（launchSailHydro / dysonNodeHydro / robotbayHydro）。
     *    本轮曾把这条误写进 SB.UNIT.jupitorHydro 而 wonder.js 读 CFG ⇒ 读不存在的键
     *    恒得 0，奇观建成一滴热液能都不耗（e2e era10-content 已钉住这个读数）。 */
    JUPITOR_HYDRO: 20,

    // ---- 天穹钻机（ERA5 破壳终章，2026-10-02 实装）----
    // 基础自动削壳卡在 FLOOR_AT（25%）；凿穿最后 25% 的终章交给天穹钻机：
    // 2026-10-07 改手动启动（自然环境卡「启动钻机」按钮），吃共振钻头 + 热液能，破壳 100/s。
    SKYDRILL_RATE: 100,         // 每秒削壳点数（不受系数缩放，终章一刀）
    SKYDRILL_DRILL: 0.1,        // 每秒消耗的共振钻头（= 每 tick 0.1×dt；机器总设计待拍板前的占位速率）
    /* 天元突破（2026-11-05 用户拍板 2× / 40 轮回点）：2× 档把【钻头耗率】与【削壳速率】
     * 同倍线性放大 ⇒ 凿完同一段壳的钻头总消耗不变，代价是产能要供得上 0.2/秒。
     * ⚠️ 热液能 SKYDRILL_HYDRO 不随倍率放大（用户只说「投入两倍钻头」）。
     * 档位只允许 1 / 2（校验在 state.normalizeMeta），唯一读数口 = SB.shell.skydrillMul。 */
    SKYDRILL_OVERDRIVE_MUL: 2,
    SKYDRILL_HYDRO: 20,         // 每秒消耗的热液能
    SKYDRILL_CIVIC: 100,        // 破壳完成后（奇观态）：每秒市政点 +100
    SKYDRILL_HAPPY_RUN: 1,      // 运行态：幸福度 −1（机器轰鸣）
    SKYDRILL_HAPPY_WONDER: 1,   // 破壳完成后（奇观态）：幸福度 +1

    // ---- 星球重构机 G.E.E.K（ERA9 · 生态重塑解锁奇观，2026-10-19 实装）----
    // 运行态：每 s 吃热液能流（geekHydro，走 hydroAlloc 取剩流）+ 库存 kelp(藻食)/silt(金属)/stone(石头)/coral(珊瑚)；
    // ⚠️ 资源键对照（2026-10-21 修 bug）：「金属」在 RESS 里的键是 **silt**（config-content.js:41），不是 metal！
    //   旧代码读 s.res.metal（不存在 → 0）⇒ GEEK 永远判金属不足而**永久停摆**；现已改正读 s.res.silt。
    // 缺料/断流暂停、进度保留（enceladusRun/terraRun 累加，绝不回拨开关）。无幸福度副作用（用户拍板）。
    // 恩克拉多斯 1800s → 覆盖建筑造价等级偏移 +3；泰拉 3600s → 叠加 +5（合计 +8，costOf 单一落点）。
    GEEK_HYDRO: 40,             // 每秒消耗的热液能（flow，hydroAlloc 取剩流）
    GEEK_KELP: 1500,            // 每秒消耗的藻食（库存）——2026-10-21 用户拍：1500
    GEEK_METAL: 500,            // 每秒消耗的「金属」，键 = silt（非 metal！）——2026-10-21 用户拍：500
    GEEK_STONE: 500,            // 每秒消耗的石头（库存）——2026-10-21 用户拍：500
    GEEK_CORAL: 500,            // 每秒消耗的珊瑚（库存）——2026-10-21 用户拍：500
    GEEK_ENCELADUS_SECONDS: 1800,    // 恩克拉多斯星改造耗时（游戏内秒，受 10×/离线影响）
    GEEK_TERRA_SECONDS: 3600,   // 泰拉星改造耗时（游戏内秒）

    // ---- 仓储（S2）----
    // 超上限的部分直接浪费。囤积不再是无收益的，玩家必须把产出导向消费。
    /* 【2026-09-26 第三轮：改成猫国形态】上限 = 起步容量 + **专门的仓库建筑**。
     * 旧的「每建筑级给一点全局容量」那一轴（`CAP_PER_LVL`）已整块删除。
     *   ① CAP_BASE[k]       起步容量（0 在这里是**真的 0**，见 economy.capOf 的判空）
     *   ② 海藻仓 kelpstore   藻食上限（对标猫国 barn 管 catnip），era1「种植」解锁
     *   ③ 压舱仓 ballast     其余资源上限（对标猫国 warehouse 管材料），era2 解锁
     *
     * 【为什么删 CAP_PER_LVL · 用户拍板】它让「盖任何一座建筑」都等于盖仓 ——
     * 「储」这个旋钮成了一个全局副产品，玩家没有「我该在哪座建筑上花料」的取舍。
     * 猫国的容量 100% 来自专门的仓库建筑（resources.js:792
     * `var maxValue = game.getEffect(res.name + "Max") || 0;`，一座容量建筑都没有时
     * 上限就是 0）。本作保留 CAP_BASE 当开局底数（自有设计，猫国没有这一项）。
     *
     * 【上一轮留下的教训，别丢】旧 CAP_PER_LVL 全资源共用标量 400 ⇒ 上限一律 18k+，
     * 而各资源产出速率差 8 倍（珊瑚 0.50/s vs 精铁 0.06/s）：珊瑚 1.1 小时填满、
     * 精铁 8.5 小时填不满，上限对慢的资源等于不存在。那时靠「逐资源给系数」压量级；
     * 现在这个量级由**仓库建筑的逐资源给量表**承担（猫国正是这么做的：
     * barn 给 catnip 5000 / wood 200 / minerals 250，量级差本身就是在说重要性）。
     *
     * ⚠️ 藻食只认海藻仓与藻食扩容；其余有上限资源由压舱仓和通用扩容升级增加容量，互不串线。
     * ⚠️ warmstone 的 base 600 是**开局仓储底数**。旧口径「保温法固定烧 1.0/秒 ×
     *    SEASON_TICKS 600 秒 = 一季正好 600」在 2026-11-05 改动态费率后**整段作废**：
     *    现在每秒烧石 = WARM_COEF_RATE × 破壳系数，随文明规模涨，600 不再等于「一季的量」，
     *    也不再与 SEASON_TICKS 强耦合。⚠️ 别按旧公式回头调 CAP_BASE.warmstone。
     *    断火判据改看净额：N(s) = P(s) − r(s) − D(s)，需 K(s) ≥ max(0, −N(s)) × SEASON_TICKS。
     * ⚠️ 表外资源（science）不给键 ⇒ 走 Infinity。科技不吃仓储是设计决定，
     *   capOf 用 `=== undefined` 判表外，所以「明写 0」与「缺键」是两件事。 */
    CAP_BASE: { kelp: 200, coral: 600, stone: 400, silt: 200, warmstone: 600, iron: 200, titanium: 200, thetaMetal: 200, fuel: 300,
      /* 星空探索走通用 matCap 路径；所有 kind:'craft' 工艺资源均不设 CAP_BASE。
       * ERA8（2026-10-18 · spec §0-B4 用户拍暂定）：星空探索上限从 ERA7 的 1e9 占位降回 **400k**
       *   （与下方 CFG.STAR_CAP 一致——两处必须同步，civics e2e 有断言钉；starPct 尤里卡 10% = 4 万可达）。
       *   ⚠️ 历史注：ERA7 开发期曾抬 1e9 防「星空探索>阈值」类尤里卡提前触发；
       *      现 starPct（异星建筑工程 进度>10%）就是设计内的触发点，占位口径作废，结局阈值待标定回填。 */
      starExplore: 400000,
      /* ERA7（2026-10-17 · spec §2 提议值）：铀 200（对齐 iron/silt 档）。
       *   ⚠️ 星屑 stardust 故意不给键 —— 跨周目局外资源，同 science/culture 口径（capOf 恒 Infinity）。 */
      /* ERA11（2026-11-21 · spec §5）：暗物质基础上限 10；压舱仓 +10/级，大灯塔建成后灯塔 +5/级。
       *   ⚠️ storageEra=11（见 config-content.js RESS）⇒ 方碑/物流仓/三条扩容仍失效；
       *      城堡容量 2026-11-22 用户拍板单开 +2/级（castleCapDarkMatter），不受 capEra 3 限制。 */
      uranium: 200, darkmatter: 10 },

    // ---- 族民 ----
    // 对齐猫国开局（js/village.js:3 kittens:0 / jobs 全 0，叙事上是 1 只猫）：
    // 本作开局 1 名族民、职业全 0，唯一起步手段是手动采集（见 paneVillage 的采集按钮）。
    POP_START: 1,
    /* 每人每秒吃的藻食。这里是 **比例对齐** 而不是抄绝对值：
     * 只看 dimensionless 的关系——「一个采集者养几个人」= UNIT.kelp / FOOD_PER。
     * 猫国是 1.0 / 0.85 = 1.176 人（farmer vs catnipPerKitten）。
     * ⚠️ 2026-10-05 用户拍板 1.50 → **2.00**（对标猫国那轮）：本作用 2.50 / 2.00 = **1.25 人**，
     *   基础比值从「宽松 1.42×」收到「宽松 1.06×」，基本贴住猫国的 1.176。
     *   连带效应（有意为之）：藻场 0.45/2.00 = **0.225 人/田**（原 0.30），海藻仓那条线
     *   也跟着变紧 —— 上一轮对标已确认「藻场 宽松 2×、海藻仓 ratio 1.15 vs 猫国 1.75」，
     *   三者同向收紧，比例关系不变，不产生新的量纲断层。
     * ⚠️ 满乘叠乘后（种植 ×1.5 × 三把镰 ×3.6）仍是 2.50×1.5×3.6/2.00 = **6.75 人/农民**，
     *   那部分宽松来自**本作特有的 4 层乘区**（farm 科技 / 三把镰 / weir / globalMul），
     *   猫国 farmer 没有 per-job 工具乘区 ⇒ 属结构性差异，不是这个常数能补的（要动就是改乘区结构）。
     * 原先取 0.06 时一块藻场能养 9 人，食物从头到尾不是约束，开局循环等于不存在；
     * 直接照抄猫国 0.85 又会让口粮相对采集产出贵 14 倍，没人当得起采集者，整局卡死。 */
    FOOD_PER: 2.00,
    /* 信仰基础产出 = 人口 × 此值 / 秒（2026-09-28 用户规格 · 宗教系统落地）。
     * 与 FOOD_PER 同语义（都挂在「每人」上），但方向是产出不是消耗。
     * 用户原话「每个人口基础 0.02/s」。**这是宗教落地的标定起点，不是终值**——
     * 信仰全产加成是另一回事（见 economy.faithAllMul，按存量对数刻度给），这里只管基础进项。
     * ⚠️ 反自指纪律：economy.faithRate 不调 globalMul，故信仰自身产出**不吃**自己的全产加成，
     *    全产加成只作用于珊瑚/石头/金属/暖石/精铁/科技/市政/藻食/地热/奢侈品这些 tick 产出。 */
    FAITH_PER_POP: 0.02,
    /* 幸福度（陆地贸易，2026-09-28 落地）：民生轴，独立于信仰轴（信仰=增益条，幸福=维护条）。
     * 消耗面：每人每秒烧 happyCost(H) 奢侈品，H 越高越贵（恒温器收敛）。
     * 效果面：台阶式全产乘区 happyMul（排除 luxury 自身，防「幸福高→luxury多→幸福更高」自激）。
     * ⚠️ 2026-09-29 用户拍板「开始实装」：以下即为**定案值**，不再是草案
     *    （原「全部为标定草案，终值待用户拍板」作废；再调数值 = 新一轮标定，须用户重拍）。 */
    HAPPY_COST_BASE: 0.005,   // H≤0 时每人每秒保底消耗；锚点 ÷10 对齐 UNIT.luxury=0.05/商人/s
    HAPPY_COST_SLOPE: 0.010,  // H>0 后每人每秒增量：c(H)=0.005+0.010·H（3× 跨度，H=1→0.015）
    HAPPY_FLOOR: -2,          // 硬底（动荡档=[-2,-1)，否则该档永远落空）
    HAPPY_K: 0.02,            // 恒温器系数：dH/dt=K·(supply−demand)，收敛快慢标定用
    /* ── 水体污染挑战（2026-11-02 用户逐条给定数值，`docs/challenge-ocean-pollution-design.md` v11）──
     * ⚠️ 全部数值视为**用户权威值**：再调 = 新一轮标定，须用户重拍。
     * ⚠️ 只在 `s.challenge.id === 'waterpollution'` 的周目里生效；基游戏 pollution 恒 0。
     * 口径速查：
     *   · 存量 `s.pollution`，每 tick += (脏源排放 − 净化) × dt，夹 ≥0；
     *   · 脏源 = 汽轮机 / 高压热机管道 / 气态巨行星轨道工厂 / 核热厂 / 泰坦气云站（五源，k=1 等值）；
     *   · 洁净源（潮汐往复机 / 太阳能基站 / 恩拉多克斯风场 / 太阳帆）产热液但**不进**排放；
     *   · 阶段按**绝对阈值**判，只决定 debuff 强度，不参与评分（挑战是单档）。 */
    POLLUTION: {
      K: 1,                                   // 污染系数：1 热液能/s 脏产出 = 1 污染/s（用户定 1:1）
      /* 五阶段：`at` = 进入该阶段的最低存量。阶段 0 无任何效果。 */
      STAGES: [
        { name: '澄海', at: 0,       happy: 0,  kelpMul: 1.00, coralMul: 1.00, deathP: 0 },
        { name: '浊流', at: 1000,    happy: -1, kelpMul: 0.70, coralMul: 1.00, deathP: 0.0005 },
        { name: '赤潮', at: 40000,   happy: -2, kelpMul: 0.55, coralMul: 0.55, deathP: 0.0010 },
        { name: '死区', at: 160000,  happy: -4, kelpMul: 0.30, coralMul: 0.30, deathP: 0.0050 },
        { name: '腐渊', at: 6400000, happy: -8, kelpMul: 0.05, coralMul: 0.05, deathP: 0.0200 }
      ],
      /* 污染死亡 → 幸福消耗加成（C 定案）：死亡**永久累积**，但按**当前墓地配额**逐帧重算，
       *   配额内的死按 IN_CAP、超出的按 OVER_CAP —— 扩建墓地后超额部分自动降档。 */
      BURIAL: {
        PER_GRAVE: 4,        // 每座墓地 +4 限额
        PER_TEMPLE: 1,       // 政策卡《告解圣事》：每座神庙 +1 限额
        IN_CAP: 0.003,       // 限额内每个污染死亡 → 幸福消耗 +0.3%
        OVER_CAP: 0.03       // 限额外每个污染死亡 → 幸福消耗 +3%
      },
      /* 医院：污染死亡概率 −p_hosp(L)，`p_hosp = 1 − HOSP_BASE^(L/HOSP_MAX_LVL)`。
       * L=15 恰好 = 0.4（顶），全程递减无空转等级（用户拍「15 级到顶」，替代原 1-0.94^L）。 */
      HOSP_BASE: 0.6,
      HOSP_MAX_LVL: 15,
      HOSP_MAX_REDUCE: 0.4,
      /* 减死亡率（政策卡，二者互斥、只取更高的一张）：隔离病患 15% / 疾控防治 30%。 */
      CARD_QUARANTINE: 0.15,
      CARD_DISEASE: 0.30,
      /* 排放乘区（政策卡，二者互斥）：污染治理 −20% / 绿色运动 −40%。
       * 装罐填埋是**独立因子**，只乘汽轮机那一枝（不是全局 rateMul，见 §1.2）。 */
      RATE_MUL_CONTROL: 0.8,
      RATE_MUL_GREEN: 0.6,
      /* 装罐填埋（科技）：汽轮机排放 ×0.5，同时**额外**吃 5 金属/秒（暖石照旧，G 定案）。 */
      CANFILL_TURBINE_MUL: 0.5,
      CANFILL_METAL_PER_LVL: 5,
      /* 净化（每秒从存量里扣，不分源）：保护区 −8/座；保护星球卡 −0.1/鲛人；
       * 最终手段卡 −0.5/异星建筑等级；奇观「星球气候调节卫星网」−15（固定、无等级）。 */
      CLEAN_RESERVE: 8,
      CLEAN_PER_POP: 0.1,
      CLEAN_PER_ALIEN_LVL: 0.5,
      CLEAN_WONDER: 15
    },
    GROW_NEED: 40,                 // 连续盈余多少秒生一个（2026-09-30 用户拍：100 → 40，繁殖太慢）
    GROW_KEEP: 20,                // 藻食余量高于此才开始生育
    /* 人口超过上限后的离场速率（2026-10-31 用户拍：「上限立刻降，人口缓慢降低」）。
     * 口径 = **每秒离开「超额人数 × 本系数」人，至少 1 人**，按整数秒结算（累加器 s._overT）。
     * 为什么不是每 tick 扣：tick 的 dt 有 0.1 / 1 / 离线补算多种，按 tick 扣会让 0.1 步长变成 10 倍速。
     * 为什么留 5%：超额 40 人时 2 人/秒（约 20 秒走完），超额 2 人时 1 人/秒（2 秒），
     *   两端都是「看得见在掉但不瞬间蒸发」；比「一次钳到上限」多给玩家反应时间。 */
    POP_OVER_LEAVE: 0.05,
    /* ---- 住房（2026-09-26：软饱和 → 真硬上限）----
     * ⟨2026-09-25～09-26 曾改成软饱和（每超住 1 人，下一胎耗时 ×(1 + CROWD×超住数)）：
     *   当时的诉求是「满仓却不长人、原因读不出来」，于是把墙换成减速。
     *   实测那个减速没有意义 —— 一座住房都不建（上限 0）41 分钟也能养到 18 人，
     *   比建 1 座礁口巢只慢 7%；而屏幕上同时写着「族民 7（人口上限 2）」，
     *   玩家读到的只能是 bug（用户 2026-09-26 原话：「上限不是 2 吗，怎么会有七个人」）。⟩
     * 现在是硬上限：`pop >= popCap` 即停止生育（economy.isFull / tick 第 6 步），
     * 上限 100% 由住房给（礁口巢 +2、石屋 +4），科技只负责解锁下一档。
     * 于是「堆珊瑚巢就是养人口」从文案变成事实，轮回点门槛（TIDE.POP_GATE）
     * 也重新挂在住房线上。
     * ⚠️ 开局 0 住房 ⇒ 上限 0 ⇒ 那 1 名族民在盖起第一座礁口巢之前不会增加：
     *   这是硬上限的直接后果，不是 bug。珊瑚 5 由手动采集（+0.1/次）
     *   或「凿珊瑚 → 珊瑚匠」拿到。 */
    FREEZE_CHANCE: 0.003,         // 冰封期每秒冻伤概率基数
    /* 暖石正在烧时，冻伤概率被打到多少（结算里是 `1 - warmCap × 2`，所以 0.5 = 归零）。
     * ⚠️ 取值是「满减免」而不是「减一部分」：开关是玩家显式拨的，而暖石供给只有
     *   矿工伴生 0.05/s per 矿工、烧石费率又随破壳系数上涨（见 WARM_COEF_RATE），
     *   「开得起就等于真的安全」比「减 99% 还要继续掉人」读得懂；
     *   真正的约束是石量与费率，不是这条系数。 */
    WARM_FREEZE_CAP: 0.5,
    /* ---- 离线 / 后台补算（2026-09-25 实现）----
     * 主循环此前只按「回调次数 × 固定步长」推进，完全不看真实经过时间，
     * 于是关掉页面、刷新、切到后台标签页都会让时间蒸发。这里引入墙钟真值。
     * ⚠️ 这两个数是**保守占位值**，不是标定结果：离线收益到底该给多少属于经济时长债，
     * 与 BURN / 地热产能 / 时长窗那批一起最后统一算。改动前勿当成既定设计。 */
    OFFLINE_MIN: 60,              // 间隙小于 1 分钟不补算，免得刷新一下就补一大截
    /* 2026-10-24 分级离线（用户拍板 30min）：gap ≥ OFFLINE_MIN 一律补算（挂机收益一秒不丢），
     * 但只有 ≥ 本值才值得弹「离线闸门 + 结算报告」；更短的离开（回消息 / 切窗 / 锁屏一小会儿）
     * 走静默补算——不锁界面、不弹报告，日志留一行。
     * ⚠️ 这是 UX 门槛不是经济常数：不影响任何产出速率与 8-14h 时长窗核算，
     *    别和上面两个「保守占位值」混为一谈。 */
    OFFLINE_SETTLE_MIN: 1800,     // 离开 30 分钟以内算「短暂」，静默补算不弹离线结算
    OFFLINE_CAP: 8 * 3600,        // 单次补算上限 8 小时（超出部分按 0 计）
    OFFLINE_PERK_STEP: 0.25,      // 轮回商店「离潮计时」每级给单次离线上限 +25%（ perk.offline 由商店购买）
    OFFLINE_STEP: 2,              // 离线分段快进最大步长（逻辑秒）。单一来源：game.js / 离线调度器均只读此处，避免两套常量漂移
    /* 补算专用分段步长（2026-11-17）。**为什么必须与 OFFLINE_STEP 分开**：
     *   OFFLINE_STEP 同时被「在线 30× 快进」用（game.js 的 fastOnline 分支每段也要 ≤2 秒，
     *   抬它等于改高倍速的时序与手感），所以不能直接调大。
     *   而离线补算期间没人看屏幕，唯一要求是「离散事件边界必须精确」——那些边界
     *   （季节切换 / kelp 穿零→饥荒 / 生育阈值 / 暖石缓冲耗尽 / 生长期）在 offlineStep 里
     *   各自独立夹刀，与步长上限无关；食物/人口另有 OFFLINE_FOOD_WARM_STEP 的栅格把
     *   饥荒·生育·冻死·污染死亡锚在 0.1s 上 ⇒ 抬这个上限不改变任何离散结算。
     * 实测（tmp/_cdp_stepsize.mjs，真实后期档 1h）：2→8 使步数 4.1× 减少、墙钟 5.1×，
     *   且 1h 终态逐字段一致（pop / famineDeaths / frostDeaths / kelp / t 全等）。
     * ⚠️ **必须与 game.js 的 CATCHUP_PUMP 同步抬升**：只抬步长而泵周期仍是 2 秒，
     *    offlineStep 会立刻把 dt 夹回泵周期，等于一步没省（实测过，两个都要抬才生效）。 */
    OFFLINE_CATCHUP_STEP: 8,
    /* 2026-11-13 离线食物积分提速（安全栅格版，替换已废弃的闭式大步 OFFLINE_FOOD_CHUNK）：
     * 暖期稳定段（cold>=1 + 非挑战 + 非饥荒）合并成至多 WARM_STEP 秒的「宏步」一次推进，
     * 仍调同一个 foodRate / happyStep，只把调用次数从 0.1s 粒度降到 WARM_STEP 粒度。
     * 离散事件（kelp 穿零→饥荒 / 生育阈值 / 季节切换 / 暖石缓冲耗尽）在 foodEventLeft 切回
     * 0.1s 细步前，故饥荒死亡 / 生育 / 冻死 / 污染死亡计数与逐 0.1s 微步逐位一致（硬纪律）。
     * 唯一近似是「happy 漂移对 foodRate 的二阶效应」——落在离线分段近似容差内，不改任何确定性结算。
     * 【2026-11-14 用户拍板 8.0】：把暖期 0.1s 微步数压到 1/80。比默认 1.0 更快，但 happy 阈值跨越的
     * 连续误差更大（实测平衡档 kelp 末值约 -48%、离散死亡 +2）；用户明确接受此近似、越过 20% 容差上限。
     * 宏步资格闸已修为 `evLeft > STEP`（与步长无关），故 ws 越大越纯单调提速、不再有「越大越慢」病态。
     * ⚠️ 这是性能/近似的调参，不是经济标定；标定权在用户。 */
    OFFLINE_FOOD_WARM_STEP: 8.0,

    // ---- 季节 ----
    /* 【2026-10-06 用户拍板：一季 = 10 分钟】SEASON_TICKS 由 6000 改为 **600 逻辑秒**。
     * ⚠️ **单位订正（此处注释原为全仓最误导的一段，已改）**：
     *   常量名叫 TICKS，但 `s.t += dt`（economy.js:1063）、dt = `STEP = 0.1` **逻辑秒**
     *   ⇒ `s.t` 的单位是**逻辑秒、不是 tick 数**。所有 `t / SEASON_TICKS` 的算式
     *   读的都是「逻辑秒」，故本值 = 每季的**逻辑秒数**（真叫 SEASON_SECS 更准，
     *   但改名要动 economy/game/e2e 多处，且本轮有并发写入风险，暂留旧名 + 本注释）。
     *   → 1 潮日 = SEASON_SECS / 100 = **6 逻辑秒**（面板换算 `left/60` 仍是
     *     「距下季剩多少潮日」那个口径，不受本值影响）。
     *   → 现实秒 = 逻辑秒 ÷ 倍速（`loop.acc += elapsed * speed`）：
     *     **1 季 @1× = 600 秒 = 10 分钟**；@20× = 30 秒。1 潮日 @1× = 6 秒。
     * ⚠️ 2026-09-27 删掉浊流季（用户拍板：它与平流季数值完全相同、且全仓无读者，
     *   是个空季）⇒ 四季变三季 ⇒ 寒流季占比从 1/4 升到 **1/3**（减产更频繁、
     *   暖石更吃紧）。这是删它的真正代价，不是「少了一个名字」。 */
    SEASON_TICKS: 600,            // 每季 = 10 分钟（逻辑秒；@20× = 30 秒）

    /* ---- 暖石开关（「保温法」那半未接线的部分，2026-09-26 补上）----
     * 玩家规格：「采矿同时伴生暖石，弄个开关，休眠期消耗暖石抵消产出降低效果」。
     * ⚠️【2026-11-05 用户拍板】烧石费率改成**随文明规模变化**，不再是固定每秒 1.0：
     *    r(s) = WARM_COEF_RATE × SB.shell.breakCoef(s)，唯一落点 = economy.warmRate(s)。
     *    ⚠️ 旧的 `WARM_RATE` 常数已删；任何读点都不许再拿常数当费率，否则又变成
     *       「面板用 A、门禁用 B」的面板撒谎家族。纯查询、无副作用，可在渲染路径调用。
     *    ⚠️ breakCoef 内含冰封期 × COEF.COLD(1.35) 与「总动员令」乘区，且不读 s.broken
     *       ⇒ 费率也会随冰封 / 闲置鲛人 / 破壳后继续增长。这是直接复用该系数的后果；
     *       若要把这两个「非规模」乘区剔出去，须另拍一个规模量，别在这里偷偷改。
     *    ⚠️ 对照 UNIT.warmstone 0.05/人/秒（暖季 4 矿工约 0.2/秒）：费率早期很低、
     *       随文明规模追上来，「雇几个矿工」重新决定这道开关能不能常开。
     *   WARM_RELIEF 开关顶回来多少「季节减产」。寒流季裸奔 0.4375（历法之后），
     *               顶住后回到 0.76，也就是把 −56% 削成 −24%——抵消**大部分**但不是全部：
     *               留一点残余，玩家才有理由继续攒暖石 / 继续研究海潮占卜。
     * ⚠️【2026-09-27 用户拍板：改回「只在寒流季烧」】历史三步：
     *    ① 原本就是季节闸（理由：暖石只顶回减产一个用途）；
     *    ② 2026-09-26 放开成一开就烧——当时冻伤看壳厚（轴 A）、减产看 t（轴 B），
     *       两条轴不重合，开关只烧一季的话冰封期那路一份暖石都吃不到；
     *    ③ 冰封期改成寒流季随机触发后**两条轴重合**，季节闸重新自洽 ⇒ 改回来。
     *    现在的行为：寒流季烧，一份暖石同时办两件事（顶回减产 + 冰封冻伤归零）；
     *    其余季不耗石，平流季囤的暖石不再凭空消失。
     *    ⚠️ 闸的判据是 `mult < 1`（economy.warmBurningNow），不写死季名/季数。 */
    WARM_COEF_RATE: 0.03,         // 每秒烧石 = 0.03 × 破壳系数（2026-11-05 用户拍板）
    WARM_RELIEF: 0.5,             // 开关顶回的季节 relief

    /* ---- 轮回点结算（周目层的唯一收益来源）----
     * 对齐猫国「重置收益 = 人口」——源码 game.js 里只有两行决定你能拿多少：
     *   if (kittens > 35) karmaKittens += ...; if (kittens > 70) paragonPoints = kittens - 70;
     * 所以猫国第一阶段的真正目标不是「打通什么」，而是「养出多少人」。
     * 本作原先按 shellScore（建筑存量占 99.9%）算，三档策略轮回点 15.40/14.82/15.73
     * 几乎无差别，玩家这一局打得好不好在重置时完全感觉不到。改成人口锚定：
     *   ① 门槛：峰值族民 ≤ POP_GATE 不发点（半吊子奖励等于没有奖励，玩家看不出门槛存在）
     *   ② 主指标：门槛以上按 POP_SLOPE 线性积累，斜率足够陡，让「多养 10 个人」
     *      明显优于「多盖 10 级建筑」
     *   ③ 副项：建筑存量只按 B_W 折算，防止「堆建筑」重新取代「养人口」
     */
    TIDE: {
      /* 峰值族民不高于此值，破冰不发轮回点。
       * ⚠️ 这个门槛是跟着人口天花板走的，不是随手定的常数：
       * 食物体系按猫国比例重做后（一块藻场养 0.30 人、一个采集者养 1.67 人），
       * ⟨2026-09-26：住房是**硬上限**（礁口巢 +2 / 石屋 +4，见 CFG 的住房注），
       *   所以 18 人 = 9 座礁口巢，或 5 座石屋（20 人，且要求先掌握石工）。
       *   门槛能不能达到 = 住房成本能不能被材料线撑住，标定那轮要正面核这件事。⟩
       * 门槛若沿用旧时代的 35，正常通关也发 0 点——整套周目收益在实机里不可达。
       * 取 18：留出 4 人余量（冻死一两个不跌破），实测通关约 4 点，
       * 刚好对应轮回商店首档（1~4 点），「一局打得好不好」玩家能直接感觉到。 */
      POP_GATE: 18,
      POP_SLOPE: 36,         // 门槛以上每 1 名族民 36 分（标定：54 人 ≈ 6.5 点 / 100 人 ≈ 11 点 / 200 人 ≈ 20 点）
      POP_ESC: { at: 150, k: 54 },  // 150 人以上斜率再抬到 54——猫国的「全力」段（一期到不了）
      LAYER: 200,            // 每破一层的固定分（旧口径，结算已不读）
      B_W: 0.02,             // 建筑存量的折算权重（旧口径，结算已不读）
      LINEAR_K: 0.04,        // 线性系数：轮回点 = 1 + floor(发展分 × K × 破壳系数)
      CRAFT_W: 4             // 每个已解锁工坊项目（配方/工具/升级）计入发展分的权重
    },

    /* 跨周目遗产（旧日艺术品 / 旧日潮纹碑石）的产出系数。
     *   产出 = RATE_PER_ITEM × H(n)，H = 调和级数，n = meta.oldArtworkEarnedTotal / oldTideStelesEarnedTotal。
     *   ⚠️ 这个数与 UNIT.sci / UNIT.culture 是**同一量纲**（都是「一人每秒」那一档，均为 0.15）
     *   ⇒ 系数 0.15 的语义恰好是「**1 件遗产 = 1 个学者（或 1 个书手）**」，
     *      1.5 即「1 件 = 10 个学者」。以后调这个数，先换算成「等效几个学者」再判断，
     *      否则很容易和 UNIT 那边各自漂移、失去可比性（2026-10-29 才发现两者同源却无人记录）。
     * ⚠️ 2026-10-29 用户拍板 0.15 → **1.5（×10）**，目的明说为「让第二周目开局更快」：
     *      POP_START=1 ⇒ 每次轮回人口归 1，遗产是**开局唯一存在的产出**。
     *      原值时带 5000 件进新周目只有 1.36/s（≈9 个幽灵学者），前期照旧要手动磨一遍；
     *      ×10 后 13.6/s，开局前几分钟被跳过 —— 这是想要的。
     * ⚠️ 遗产是**跨周目、无上限、不消耗**的绝对量：不吃灯塔/幸福/政体/奇观乘区，
     *      只吃挑战乘区。H(n) 增长极慢 ⇒ 后期依然偏钝（10 万件也只等于 121 个学者）。
     *      若哪天要解决「后期钝」，那是改曲线形状的事，**别在这里继续加系数**。
     * ⚠️ 标定状态：1.5 是用户拍板值，未做长局验证；旧值 0.15 曾是硬编码在 prestige.js 里的。 */
    LEGACY: {
      RATE_PER_ITEM: 1.5
    },

    SAVE_KEY: 'shellbreak.meta.v2',
    RUN_KEY: 'shellbreak.run.v2',
    SAVE_BACKUP_KEY: 'shellbreak.meta.backup.v1',
    RUN_BACKUP_KEY: 'shellbreak.run.backup.v1',
    /* 上次成功写盘的时刻（2026-10-28）。存档管理面板要摆「本地 5 分钟前保存 vs 云端 12 分钟前备份」
     * 让玩家自己选，而 saveHealth.lastOkAt 是内存值、重开游戏就归零 ⇒ 必须持久化一份。
     * 写入节流 30 秒（saveRun 每 5 秒一次，不能每次都多写一个 key）。 */
    SAVE_AT_KEY: 'shellbreak.save-at.v1',

    /* ── 运行时就绪门（2026-10-30）─────────────────────────────────────
     * 【为什么需要】`main.js` 在 DOMContentLoaded 里**同步**调 boot，而 TapTap 原生桥
     *   注入 `tap` 是异步的，冷启动（刚更新完）最慢。旧代码把「tap 还没注入」当成
     *   「这台机器没有存档能力」⇒ 走同步分支 ⇒ 本机读不到 ⇒ 直接 startRun 并立刻落盘
     *   ⇒ 5 秒后自动存档把新档写进 shellbreak-save-a/b，唯一的好档销毁。
     *   形状与《小区门卫模拟器》2026-10-24 的公告逐字一致。
     * 【三个数】
     *   WAIT_MS   持续轮询能力位的上限。到点仍不就绪 ⇒ **暂停**（保护性），绝不开新档。
     *   POLL_MS   轮询间隔。100ms 对启动延迟无感，又够快接住注入。
     *   SKIP_MS   「跳过等待」按钮出现时刻。留 3 秒是为了让玩家先看到「正在连接」，
     *             否则手快的会直接点掉，等于回到修之前。
     *   LATE_MS   晚到补偿的观察窗口：开新档后这段时间内 tap 才注入，就重扫本机原生槽。
     * ⚠️ 这四个都是**超时/节奏**，不是游戏数值，不参与标定；但也别随手调大 ——
     *   WAIT_MS 每加 1 秒，真·新玩家的首屏就多等 1 秒。 */
    BOOT_GATE: {
      WAIT_MS: 8000,
      POLL_MS: 100,
      SKIP_MS: 3000,
      LATE_MS: 180000
    },
  };


  /* ⚠️ 旧的 8 项平铺科技已删除（2026-09-25 五纪元改造）。原表在 src/techs.js 里
   * 被替换成挂到现有经济上的 28 项五纪元树，SB.TECHS 由 techs.js 提供。
   * 旧 id 到新 id 的映射在 techs.js 的 LEGACY_MAP，存档迁移会走它。
   * 这里若同时留着旧数组，SB.TECHS 就成了两套树，按 id 查找会拿到错的那一棵。 */

  /* ── 工坊自动制作槽（2026-10-07 用户拍板 · 2026-11-04 改「不设上限」）──────
   * 【来源】① 工坊升级项「自动工坊」`upg_autoshop` **自带 1 个槽**（装了就有）；
   *   ② 轮回商店 `autoCraft1/2/3` 每级 +1；③ ERA6 科技 `hotforge_hammer` +1；
   *   ④ ERA7 科技 `complexf` +1；⑤ ERA7 升级项 `upg_complexf` +1。
   *   ⇒ 槽数 = 各来源之和，**不设硬上限**（2026-11-04 用户拍板）。
   *   实际上限由工坊配方总数天然约束：一个配方最多占一槽（setSlot 拒绝重复 id），
   *   装不出比配方还多的槽，所以不需要在配置里再写一道夹子。
   *   ⚠️ 旧版有 `AUTO.SLOT_MAX = 4` 的夹死：晚期玩家靠 ①③④⑤ 就吃满 4 槽，再买
   *      autoCraft2/3 共 35 轮回点换来 0 个槽（玩家报「买的自动槽不起效」）。该常数已删除，
   *      **别在实现里补回 Math.min 夹子**，也别把「之位」三件数进来。
   *   ⚠️ 2026-11-01：轮回商店的 `slotCraft/slotEcon/slotSci`（「之位」三件）**不是**这里的来源，
   *      它们给的是**政策卡槽**（`civic.slotList`），历史上错接到本表口径上，已摘除。
   * 【阈值语义】每个槽 = 「配方 + 自动方式」：
   *   ① 全部原料有上限：任一原料满仓后，转制可造量的 25/50/75/100%（AUTO.PCTS）；
   *   ② 含任一无上限原料：沿用批次档，库存够造指定数量时制造，额外材料保留。
   *      默认批次数会按有限原料仓库容量夹小，防止混合配方永远等不到。 */
  CFG.AUTO = {
    SLOT_BASE: 1,                       // 自动工坊升级自带的槽数
    PCTS: [0.25, 0.5, 0.75, 1],         // 有上限原料：玩家可选的「满仓后转制多少」档位
    BATCH_DEFAULT: 80,                   // 默认批次上限；含有限原料的配方会再按仓库容量夹小
    BATCH_MAX: 9007199254740991          // 只接受安全整数，避免超出 JS 精确整数范围
  };

  /* ── 兑换码（2026-11-07 起：仅本地礼包码）──────────────────────────────
   * 平台 TDS 通兑码通道已整体下线，当前唯一通道 = `LOCAL_GRANTS`：
   *   命中即本地入账，全程在本机完成、不访问任何外部接口。
   *   ⚠️ 代价：后台已上架的活动「深海补偿1030」（通兑码 / 总 500）作废。
   *
   * ⚠️ CLIENT_ID / ACTIVITY_ID **刻意留空且不许填回**：填回也不会生效
   *   （`src/redeem.js` 的 `platformReady()` 恒 false），留着只是让回归能钉住
   *   「平台通道没有偷偷复活」。要恢复平台通道必须同时改四处，清单见 redeem.js 文件头。
   *
   *   入账必须同时写 tide 与 tideEarnedTotal，否则定损方程失衡会把补偿误判成新缺口。 */
  CFG.REDEEM = {
    CLIENT_ID: '',
    ACTIVITY_ID: '',
    /* 历史补偿档位（TDS 时代每次 120 轮回点）。本地 tide 码不读它、直接读条目的 tide 字段；
     * `SB.redeem.reward()` 仍导出供回归断言用，别删。 */
    REWARD_NUM: 120,

    /* ── 本地礼包码（2026-11-04）：不经过 TapTap 平台，命中即本地入账 ──────────
     * 为什么需要：平台路径要求先在开发者后台建活动、再把活动 ID 填进 ACTIVITY_ID，
     *   临时给单个玩家补一笔奖励时走不通（后台建活动 + 配置 + 库存都要时间）。
     *   这里给一条「改配置就能发」的直通车。
     *
     * 每项字段：
     *   code      明文码（大小写不敏感、忽略空格/连字符，同平台码的归一化规则）
     *   h         或改成 sha1('sb:' + 大写码) —— 只存哈希，**包里看不到明文码**
     *   tide      发放轮回点（走 credit()，会同时写 tideEarnedTotal，别绕开）
     *   stardust  发放星屑（只加余额，不加 stardustEarned，理由见 redeem.js 的 creditStar）
     *   label     成功提示里的名字
     *
     * ⚠️ 明文码 = 全服可领：包是明文 JS，任何人解包就能读到 code。
     *   只有「发给所有人也无所谓」的福利才用明文；只给某一个人的码必须用 h。
     *   生成哈希：`node tmp/_mkcode.mjs <你的码>`
   * ⚠️ 本地码与平台码共用 meta.redeemed 防重表 ⇒ 同一个码每档存档只能领一次，
   *   离线也能领（纯本地入账）。 */
    LOCAL_GRANTS: [
      /* 2026-11-04「星屑礼包」= 星屑 ×50。这里存的是**哈希**，明文码不在包里：
       * 包是明文 JS，写 code 就等于把码印发给所有会解包的人。
       * 明文码由开发者自行保管；要换码就跑 `node tmp/_mkcode.mjs <新码>` 换掉这个 h。
       * 明文写法（仅供本地调试，**发版前必须换回 h**）：
       *   { code: 'YOUR-CODE-HERE', stardust: 50, label: '星屑礼包' } */
      { h: 'fe97c807f70f509ea85b8f3b3a340535951baede', stardust: 50, label: '星屑礼包' },
      /* 2026-11-12 追加三条 100 星屑码（仅开发者私下持有明文，包内只存哈希）。
       * ⚠️ 明文**不许**回写到注释：包是明文 JS，注释一样会被解包读到（2026-11-27 已清）。
       * 明文只在开发者本地保管；换码就跑 `node tmp/_mkcode.mjs <新码>` 把对应 h 换掉即可。 */
      { h: '5e26a421982e561596e1eddd85c0aa5b41af6920', stardust: 100, label: '星屑礼包' },
      { h: '3dbd9f2adb8016eeaabaaeca34a51da00e4f8dab', stardust: 100, label: '星屑礼包' },
      { h: 'f6ff4232fc87ea28e07da661c6ded4878f2a08f4', stardust: 100, label: '星屑礼包' },
      /* 2026-11-15 生成、2026-11-27 入包：十条 100 星屑本地码。
       * 明文只留在开发者本地清单 `tmp/stardust_codes_20261115.txt`，这里只有哈希。
       * ⚠️ 明文**不许**写进任何注释——包是明文 JS，注释一样会被解包读到。 */
      { h: '4aeae645b35563d8b80fc70de5fcea4bd5cfcf2b', stardust: 100, label: '星屑礼包' },
      { h: '566db4c334d4ee8cf3319d7c4610edbd478df86f', stardust: 100, label: '星屑礼包' },
      { h: '5c8eaa6227e9035f97d645a6af98a96d74e38101', stardust: 100, label: '星屑礼包' },
      { h: '6d227aa9f8a17cb1d624dae5f041b3aebe35600c', stardust: 100, label: '星屑礼包' },
      { h: '38d85c095e6dc6ef1162f485c96e4601f5adcfc3', stardust: 100, label: '星屑礼包' },
      { h: 'a35e2667d73505047a93c76ad6162156b5bc8094', stardust: 100, label: '星屑礼包' },
      { h: '288fab3ab18dfa59813e5710b755f115214a0ca8', stardust: 100, label: '星屑礼包' },
      { h: '77f106abf06404980b91692b99abb17f267d0db7', stardust: 100, label: '星屑礼包' },
      { h: 'a487ea5339a8063827aecef0999de289868dfdcf', stardust: 100, label: '星屑礼包' },
      { h: 'b852de13878933427dc9dc873115524ffb7f6af6', stardust: 100, label: '星屑礼包' }
    ]

    /* ⚠️ 这里**故意不设 CHARACTER_ID**：TDS 的 character_id 是「游戏用户 ID」，平台按
     *   (活动, character_id) 记每人兑换次数（错误码 100017 就是「同一用户超次数」）。
     *   写死一个常量 ⇒ 全服被视为同一个人 ⇒ 通兑码只有第一个玩家能领，其余人报 100017。
     *   正确的值由 redeem.js 在**每个存档**里生成一次并持久化（meta.installId）。
     *   别为了「省事」把它加回来。 */
  };

  // 必须复用同一 SB 命名空间：其余模块在加载期就读取 SB.CFG 等，另起一个对象会拿到 undefined
  var NS = (root.SB = root.SB || {});
  NS.CFG = CFG;
  /* NS.TECHS / NS.ERAS 不再在这里赋值——它们由 src/techs.js 提供（加载顺序在 config 之后）。 */

  /* 纯 UI 偏好读取（2026-11-25）：天赋节点（星屑 / 轮回点）详情弹窗开关。
   * ⚠️ 与主题/缩放/引导同类：只存 localStorage，不进存档、不影响任何数值。
   * ⚠️ 默认开（v !== '0'）：老玩家升级后交互不变；关掉则两个商店都回到「点节点一击购买」，
   *    满级 / 等前置 / 积分不足的节点恢复 disabled（与 Ver1.4.0 前完全一致）。
   * ⚠️ 放在 config.js 是因为它加载最早——render.js / input.js / theme.js 都能在加载期读到。
   *    读失败（无 window / 隐私模式禁 localStorage）一律当开，绝不因偏好读不到把商店锁死。 */
  var PERK_POPUP_KEY = 'shellbreak.perkDetailPopups';
  var UI_PREFS = NS.uiPrefs = NS.uiPrefs || {};
  UI_PREFS.perkDetailPopupsEnabled = function () {
    try {
      return root.localStorage && root.localStorage.getItem(PERK_POPUP_KEY) !== '0';
    } catch (e) {
      return true;
    }
  };
  UI_PREFS.PERK_POPUP_KEY = PERK_POPUP_KEY;


  /* ⚠️ 工艺升级表的导出顺序有讲究：workshop.js 读 SB.UPGRADES，而它是在
   *    config.js **之后**才执行的（script 加载顺序），所以这里提前挂好即可。 */
})(typeof window !== 'undefined' ? window : globalThis);
