/* 天壳 / SHELLBREAK — TapTap / Steamworks 成就适配 + 游戏内成就墙数据层
 *
 * 环境内置全局对象 `tap`（TapTap 运行时自带，无需引入 SDK）。
 * 关键 API：tap.createAchievementManager({ toastEnable }) → 实例；
 *   mgr.registerListener({ onAchievementSuccess, onAchievementFailure })；
 *   mgr.unlockAchievement({ achievementId }) —— 解锁（平台侧幂等，重复调用不报错）。
 *
 * TapTap 成就 ID 由后台创建后回填到 SB.CFG.ACHV；Steam 成就通过 Electron preload
 *   的白名单桥接发送 API Name。两类 ID 不共用，见 assets/achievements/ 的填报清单。
 *
 * ── 与 rank.js / ad.js 同一套边界纪律（2026-10-15）──────────────────────
 *   生产环境**缺少当前平台的 SDK / API Name ⇒ 不调用、绝不"假装成功"**。
 *   降级只发生在 URL 显式带 ?achvtest 时（与 ?ranktest / ?adtest 同一约定）。
 *
 * ── 两层记账（2026-10-24 成就墙实装，设计稿 docs/ACHV_DESIGN_v0.3.md）────
 *   meta.achv        **本地账本**：游戏内成就墙的唯一真源。条件达成即写，
 *                    与平台 ID 是否回填无关（无 tap 的 Web/开发构建也照常记账）。
 *   meta.achievements / meta.achievementsSteam：分别记录 TapTap / Steam 的已确认解锁。
 *                    ⇒ 「ID 未回填不假装成功」纪律原样保留；ID 回填后由
 *                    boot 的 syncMeta 逐个补发（老玩家宽限）。
 *   解锁一律走 unlockOnce(key, meta)：本地记账 + 平台尝试 + 按需落盘，一处收口。
 *
 * ── 解锁时机（判定只在本模块与各钩子落点，不散落第二份口径）────────────────
 *   ① 首次轮回 / 挑战最高档：prestige.doBreak 合格分支 → onBreak（meta 级兜底 sweep 同跑）。
 *   ② 事件型：破壳 shell.js / 双结局+半程 economy-tick.js / 星空满槽 shell.js /
 *             立教 game.js / 双 capstone tech.js·civics.js —— 各自落点调 unlockOnce。
 *   ③ 累计型：bld_* 在 habitat.build 唯一购买漏斗实时判；rebirths/relic 在 doBreak 判；
 *             跨周目账本合并（startRun）与老档 seed（resumeRun）后复判补发。
 */
(function (root) {
  'use strict';
  var SB = root.SB || (root.SB = {});
  var CFG = SB.CFG || {};
  var mgr = null;
  var inited = false;
  var derivedCache = null;

  /* 31 条静态成就定义（19 项挑战专属 + 12 项轮回/文明里程碑）。
   * 键必须与 SB.CFG.ACHV 一致（改键名两处同改）。
   * name / desc 是旧条目的回退文案，游戏内当前展示文案来自 i18n 语义键。
   * icon 为游戏内成就墙用图；12 条文明里程碑有专属图标，挑战成就复用挑战徽章。
   *   后续新定义若没有 icon，成就墙才会显示徽记占位（render-pane-challenges.js）。 */
  var DEFS_BASE = [
    { key: 'cold',         challengeAchievement: true, steamApiName: 'SHELLBREAK_COLD', name: '寒流禁火', icon: 'assets/achievements/achv-cold-badge.webp',
      desc: '在「寒流禁火」的限制下完成一次轮回。' },
    { key: 'small',        challengeAchievement: true, steamApiName: 'SHELLBREAK_SMALL', name: '小国寡民', icon: 'assets/achievements/achv-small-badge.webp',
      desc: '在「小国寡民」的限制下完成一次轮回。' },
    { key: 'science',      challengeAchievement: true, steamApiName: 'SHELLBREAK_SCIENCE', name: '忽视科文', icon: 'assets/achievements/achv-science-badge.webp',
      desc: '三档全通——把学者与抄写员的人数一路压到最低。' },
    { key: 'abyss',        challengeAchievement: true, steamApiName: 'SHELLBREAK_ABYSS', name: '深渊重压', icon: 'assets/achievements/achv-abyss-badge.webp',
      desc: '三档全通——在全产出大幅削减下走完整局。' },
    { key: 'firstRebirth', steamApiName: 'SHELLBREAK_FIRST_REBIRTH', name: '首次轮回', icon: 'assets/achievements/achv-first-rebirth-badge.webp',
      desc: '第一次完成真正的轮回结算——推倒重来，是深渊文明的成人礼。' },
    { key: 'shellBreak',   steamApiName: 'SHELLBREAK_SHELL_BREAK', name: '首次破壳', icon: 'assets/achievements/achv-shell-break-badge.webp',
      desc: '第一次真正凿穿天壳。冰层崩塌的那一刻，深海之上第一次照进星光。' },
    { key: 'dysonEnd',     steamApiName: 'SHELLBREAK_DYSON_END', name: '控星之人', icon: 'assets/achievements/achv-dyson-end-badge.webp',
      desc: '建成完整的戴森球，把整颗恒星纳入掌心——在未飞升虚境的那条路上，这就是文明的顶点。' },
    { key: 'voidEnd',      steamApiName: 'SHELLBREAK_VOID_END', name: '虚境飞升', icon: 'assets/achievements/achv-void-end-badge.webp',
      desc: '掌握《飞升虚境》之后竣工戴森球——文明没有停步星海，而是跃入了虚境之中。' },
    { key: 'speedrun',     challengeAchievement: true, steamApiName: 'SHELLBREAK_SPEEDRUN', name: '逐光竞速', icon: 'assets/achievements/achv-speedrun-badge.webp',
      desc: '在「逐光竞速」挑战的 4 小时档内凿穿天壳——与时间赛跑，并且跑赢。' },
    { key: 'driftTerra',   challengeAchievement: true, steamApiName: 'SHELLBREAK_DRIFT_TERRA', name: '流浪泰拉', icon: 'assets/achievements/achv-drift-terra-badge.webp',
      desc: '建成 50 座行星发动机，并把星核炉芯池灌满 50M 热液能。' },
    /* 2026-11-03 补登记：水体污染 2026-11-02 实装时只做了挑战定义，**漏了成就条目**
     *   （achv.js 无定义 + CFG.ACHV 无键 + waterpollution 定义无 onComplete）⇒
     *   通关能发奖励、能写 meta.challenges.completed，但成就墙与平台都不会亮。
     * icon 复用挑战徽章（64×64 SVG，img 自动缩放），暂不另做 PNG。 */
    { key: 'pollutionClear', challengeAchievement: true, steamApiName: 'SHELLBREAK_POLLUTION_CLEAR', name: '海渊澄明', icon: 'assets/challenges/challenge-waterpollution-illustrated.webp',
      desc: '在「水体污染」挑战里让戴森球竣工——带着最脏的海，走到了群星之间。' },
    /* 新增的挑战专属成就，文案由 i18n 词条提供；图标复用对应挑战徽章。 */
    { key: 'challengeDysonRush', challengeAchievement: true, steamApiName: 'SHELLBREAK_CHALLENGE_DYSON_RUSH', icon: 'assets/challenges/challenge-speedrun.svg' },
    { key: 'challengeAnarchy', challengeAchievement: true, steamApiName: 'SHELLBREAK_CHALLENGE_ANARCHY', icon: 'assets/challenges/challenge-anarchy-badge.webp' },
    { key: 'challengeGoodOldDays', challengeAchievement: true, steamApiName: 'SHELLBREAK_CHALLENGE_GOOD_OLD_DAYS', icon: 'assets/challenges/challenge-good-old-days-badge.webp' },
    { key: 'challengeThreeLaunchSites', challengeAchievement: true, steamApiName: 'SHELLBREAK_CHALLENGE_THREE_LAUNCH_SITES', icon: 'assets/challenges/challenge-three-launch-sites-badge.webp' },
    { key: 'challengeEternityMoment', challengeAchievement: true, steamApiName: 'SHELLBREAK_CHALLENGE_ETERNITY_MOMENT', icon: 'assets/challenges/challenge-eternity-moment-badge.webp' },
    { key: 'challengePacifist', challengeAchievement: true, steamApiName: 'SHELLBREAK_CHALLENGE_PACIFIST', icon: 'assets/challenges/challenge-pacifist-illustrated.webp' },
    { key: 'challengeWeaponCritique', challengeAchievement: true, steamApiName: 'SHELLBREAK_CHALLENGE_WEAPON_CRITIQUE', icon: 'assets/challenges/challenge-weapon-critique-illustrated.webp' },
    { key: 'challengeTotalWarDoctrine', challengeAchievement: true, steamApiName: 'SHELLBREAK_CHALLENGE_TOTALWAR_DOCTRINE', icon: 'assets/challenges/challenge-totalwar-doctrine-illustrated.webp' },
    { key: 'challengeRaider', challengeAchievement: true, steamApiName: 'SHELLBREAK_CHALLENGE_RAIDER', icon: 'assets/challenges/challenge-raider-illustrated.webp' },
    { key: 'challengeConqueror', challengeAchievement: true, steamApiName: 'SHELLBREAK_CHALLENGE_CONQUEROR', icon: 'assets/challenges/challenge-conqueror-illustrated.webp' },
    /* 飞升挑战系列（2026-11-20）：三项本地成就，文案由 i18n 词条提供，图标复用挑战徽章。
     * ⚠️ 平台 ID 暂不建：config.ACHV 不加映射键 ⇒ TapTap 侧 idOf 返回 ''、不请求平台解锁；
     *   本地账本 meta.achv[key] 照常记（成就墙真源与 ID 无关）。Steam 侧有 steamApiName 可解锁。 */
    { key: 'challengeVeilRush', challengeAchievement: true, steamApiName: 'SHELLBREAK_CHALLENGE_VEIL_RUSH', name: '飞升竞速', icon: 'assets/challenges/challenge-veil-sprint-illustrated-badge.webp',
      desc: '在 8 小时档内研成《掀起帘幕》——以最快速度抵达帷幕之后。' },
    { key: 'challengeVeilAbyss', challengeAchievement: true, steamApiName: 'SHELLBREAK_CHALLENGE_VEIL_ABYSS', name: '飞升苦旅', icon: 'assets/challenges/challenge-veil-abyss-illustrated-badge.webp',
      desc: '在全产出削减 60% 的重压下研成《掀起帘幕》——负重抵达群星。' },
    { key: 'challengeVeilStarve', challengeAchievement: true, steamApiName: 'SHELLBREAK_CHALLENGE_VEIL_STARVE', name: '宇宙空洞', icon: 'assets/challenges/challenge-veil-starve-illustrated-badge.webp',
      desc: '在星屑结算收益削减 60% 的虚空中研成《掀起帘幕》——于枯竭处掀幕。' },
    /* 飞升挑战第二批（2026-11-20）：无神论 / 动荡年代 / 繁盛市场今在此。
     * ⚠️ 平台 ID 不建（同上）：不写 CFG.ACHV 映射，本地账本照常记。图标待出图替换。 */
    { key: 'challengeVeilNoFaith', challengeAchievement: true, steamApiName: 'SHELLBREAK_CHALLENGE_VEIL_NOFAITH', name: '无神论', icon: 'assets/challenges/challenge-veil-nofaith-illustrated-badge.webp',
      desc: '不装备任何信条、弃绝一切信仰全产加成，以无神之身研成《掀起帘幕》。' },
    { key: 'challengeVeilTurmoil', challengeAchievement: true, steamApiName: 'SHELLBREAK_CHALLENGE_VEIL_TURMOIL', name: '动荡年代', icon: 'assets/challenges/challenge-veil-turmoil-illustrated-badge.webp',
      desc: '幸福度恒为动荡最低档，仍要在最深的不安中研成《掀起帘幕》。' },
    { key: 'challengeVeilCramped', challengeAchievement: true, steamApiName: 'SHELLBREAK_CHALLENGE_VEIL_CRAMPED', name: '繁盛市场今在此', icon: 'assets/challenges/challenge-veil-cramped-illustrated-badge.webp',
      desc: '在所有仓储上限被压缩 70% 的逼仄仓廪里研成《掀起帘幕》——螺蛳壳里做道场。' },
    { key: 'challengeVeilTemporalPincer', challengeAchievement: true, steamApiName: 'SHELLBREAK_CHALLENGE_VEIL_TEMPORAL_PINCER', name: '时间钳形攻势', icon: 'assets/challenges/challenge-veil-temporal-pincer.webp',
      desc: '从 10 座失能逆时屋开局，并在所有人口建筑建造消耗 +600% 时掀起帘幕。' },
    { key: 'challengeVeilEternityMoment', challengeAchievement: true, steamApiName: 'SHELLBREAK_CHALLENGE_VEIL_ETERNITY_MOMENT', icon: 'assets/challenges/challenge-veil-eternity-moment.webp' },
    { key: 'challengeVeilOneWay', challengeAchievement: true, steamApiName: 'SHELLBREAK_CHALLENGE_VEIL_ONE_WAY', icon: 'assets/challenges/challenge-veil-one-way.webp' },
    { key: 'challengeLandGold', challengeAchievement: true, steamApiName: 'SHELLBREAK_CHALLENGE_LAND_GOLD', icon: 'assets/challenges/challenge-land-gold.webp' },
    { key: 'starComplete', steamApiName: 'SHELLBREAK_STAR_COMPLETE', name: '太空时代', icon: 'assets/achievements/achv-star-complete-badge.webp',
      desc: '破壳之后把星空槽完全填满——深海的族民，终于把目光投向了整片星海。' },
    { key: 'religion',     steamApiName: 'SHELLBREAK_RELIGION', name: '立教', icon: 'assets/achievements/achv-religion-badge.webp',
      desc: '第一次为你的文明命名——从这一刻起，轮回之门为之开启。' },
    { key: 'rebirth10',    steamApiName: 'SHELLBREAK_REBIRTH_10', name: '十次轮回', icon: 'assets/achievements/achv-rebirth-10-badge.webp',
      desc: '完成十次真正的轮回结算——每一次推倒重来，都比上一次走得更远。' },
    { key: 'relic10',      steamApiName: 'SHELLBREAK_RELIC_10', name: '旧日遗珍', icon: 'assets/achievements/achv-relic-10-badge.webp',
      desc: '让十座独特奇观跨周目入藏纪念馆——旧日的辉煌，没有被遗忘。' },
    { key: 'relic25',      steamApiName: 'SHELLBREAK_RELIC_25', name: '遗珍全集', icon: 'assets/achievements/achv-relic-25-badge.webp',
      desc: '二十五座独特奇观全部入藏——整部文明史，都收进了这座纪念馆。' },
    { key: 'techAll',      steamApiName: 'SHELLBREAK_TECH_ALL', name: '科技大成', icon: 'assets/achievements/achv-tech-all-badge.webp',
      desc: '在同一个周目内掌握全部 83 项科技——从结绳记事到大统一方程，一条路走到头。' },
    { key: 'civicAll',     steamApiName: 'SHELLBREAK_CIVIC_ALL', name: '市政大成', icon: 'assets/achievements/achv-civic-all-badge.webp',
      desc: '在同一个周目内完成全部 69 项市政——从法典到神们自己，一个都不落下。' },
    { key: 'halfDyson',    steamApiName: 'SHELLBREAK_HALF_DYSON', name: '半程星环', icon: 'assets/achievements/achv-half-dyson-badge.webp',
      desc: '戴森球进度达到 50%——半个恒星已经属于你，剩下的只是时间问题。' }
  ];

  /* 56 条「<建筑名>：轻车熟路」从 SB.BUILDINGS 自动派生——新增建筑自动获得成就槽位，
   * ID 未回填则自动跳过（idOf 防线），不必改本文件。
   * ⚠️ config-buildings.js 先于本文件加载（index.html 顺序控制），SB.BUILDINGS 在此可用；
   *    派生结果缓存，_reset 时清（测试重建用）。Steam API Name 单独登记，避免依赖运行时拼接。
   * ⚠️ `desc` 里那句「达成后每个轮回首次建造免材料」不是装饰（2026-10-28 用户要求
   *    「在成就页面说明」）：它是**唯一会把这条福利讲给玩家听的地方**——首建免费在游戏里
   *    只表现为按钮变成「免费」，不解释成因，玩家会当成显示 bug。改福利口径时两处一起改
   *    （判据在 SB.habitat.freeFirstBuild）。 */
  var STEAM_BUILDING_API_NAMES = {
    kelp: 'SHELLBREAK_BLD_KELP', nest: 'SHELLBREAK_BLD_NEST', coralhouse: 'SHELLBREAK_BLD_CORALHOUSE',
    siltpit: 'SHELLBREAK_BLD_SILTPIT', hall: 'SHELLBREAK_BLD_HALL', weir: 'SHELLBREAK_BLD_WEIR',
    warmnest: 'SHELLBREAK_BLD_WARMNEST', kelpstore: 'SHELLBREAK_BLD_KELPSTORE', ballast: 'SHELLBREAK_BLD_BALLAST',
    lighthouse: 'SHELLBREAK_BLD_LIGHTHOUSE', workshop: 'SHELLBREAK_BLD_WORKSHOP', furnace: 'SHELLBREAK_BLD_FURNACE',
    barracks: 'SHELLBREAK_BLD_BARRACKS', library: 'SHELLBREAK_BLD_LIBRARY', institute: 'SHELLBREAK_BLD_INSTITUTE',
    square: 'SHELLBREAK_BLD_SQUARE', temple: 'SHELLBREAK_BLD_TEMPLE', hydroturbine: 'SHELLBREAK_BLD_HYDROTURBINE',
    hydroshop: 'SHELLBREAK_BLD_HYDROSHOP', canal: 'SHELLBREAK_BLD_CANAL', civichall: 'SHELLBREAK_BLD_CIVICHALL',
    fortress: 'SHELLBREAK_BLD_FORTRESS', observatory: 'SHELLBREAK_BLD_OBSERVATORY', coralfarm: 'SHELLBREAK_BLD_CORALFARM',
    bank: 'SHELLBREAK_BLD_BANK', caravanserai: 'SHELLBREAK_BLD_CARAVANSERAI', museum: 'SHELLBREAK_BLD_MUSEUM',
    black_monolith: 'SHELLBREAK_BLD_BLACK_MONOLITH', hotforge: 'SHELLBREAK_BLD_HOTFORGE', school: 'SHELLBREAK_BLD_SCHOOL',
    military_academy: 'SHELLBREAK_BLD_MILITARY_ACADEMY', theater: 'SHELLBREAK_BLD_THEATER', tenement: 'SHELLBREAK_BLD_TENEMENT',
    researchlab: 'SHELLBREAK_BLD_RESEARCHLAB', satellite: 'SHELLBREAK_BLD_SATELLITE', spacestation: 'SHELLBREAK_BLD_SPACESTATION',
    fissionplant: 'SHELLBREAK_BLD_FISSIONPLANT', stadium: 'SHELLBREAK_BLD_STADIUM', biomatlab: 'SHELLBREAK_BLD_BIOMATLAB',
    rheamine: 'SHELLBREAK_BLD_RHEAMINE', titancloud: 'SHELLBREAK_BLD_TITANCLOUD', robotbay: 'SHELLBREAK_BLD_ROBOTBAY',
    mars_workshop: 'SHELLBREAK_BLD_MARS_WORKSHOP', europa_launch: 'SHELLBREAK_BLD_EUROPA_LAUNCH', solar_ring: 'SHELLBREAK_BLD_SOLAR_RING',
    terra_launch: 'SHELLBREAK_BLD_TERRA_LAUNCH', enceladus_launch: 'SHELLBREAK_BLD_ENCELADUS_LAUNCH', void_altar: 'SHELLBREAK_BLD_VOID_ALTAR',
    terra_vat: 'SHELLBREAK_BLD_TERRA_VAT', terra_engine: 'SHELLBREAK_BLD_TERRA_ENGINE', tidemachine: 'SHELLBREAK_BLD_TIDEMACHINE',
    solarstation: 'SHELLBREAK_BLD_SOLARSTATION', enladofarm: 'SHELLBREAK_BLD_ENLADOFARM', grave: 'SHELLBREAK_BLD_GRAVE',
    hospital: 'SHELLBREAK_BLD_HOSPITAL', reserve: 'SHELLBREAK_BLD_RESERVE'
  };

  function allDefs() {
    if (derivedCache) return derivedCache;
    var out = DEFS_BASE.slice();
    var B = SB.BUILDINGS || [];
    for (var i = 0; i < B.length; i++) {
      out.push({ key: 'bld_' + B[i].id, steamApiName: STEAM_BUILDING_API_NAMES[B[i].id] || '',
        name: B[i].name + '：轻车熟路', bld: B[i].id, bldName: B[i].name,
        zone: B[i].zone, icon: B[i].icon,
        desc: '把' + B[i].name + '的等级累计建到 100 级（跨周目合计）。达成后，每个轮回首次建造这座建筑不花材料。' });
    }
    derivedCache = out;
    return out;
  }
  function defOf(key) {
    var d = allDefs();
    for (var i = 0; i < d.length; i++) if (d[i].key === key) return d[i];
    return null;
  }

  function achvCfg() { return (CFG && CFG.ACHV) || {}; }

  /* dev 兜底开关：只有 URL 显式带裸 flag `achvtest` 才为真（取最严一侧）。 */
  function devMode() {
    try { return !!(root.location && /[?&]achvtest\b(?!=)/.test(root.location.search)); }
    catch (e) { return false; }
  }
  function haveTap() {
    var t = root.tap;
    return !!(t && typeof t.createAchievementManager === 'function');
  }

  /* ID 合法性：必须是非空字符串且不等于 '0'（与 rank.idOf 同一条防线）。
   * 占位值（'' / '0' / 对象 / 数字）一律视为「未回填」⇒ 跳过解锁。 */
  function idOf(key) {
    var v = achvCfg()[key];
    if (typeof v !== 'string' || !v || v === '0') return '';
    return v;
  }
  function platformLedger(meta) {
    var field = root.shellbreakPlatform && root.shellbreakPlatform.runtime === 'electron'
      ? 'achievementsSteam' : 'achievements';
    if (!meta[field] || typeof meta[field] !== 'object' || Array.isArray(meta[field])) meta[field] = {};
    return meta[field];
  }
  function readyKeys() {
    var out = [], d = allDefs();
    var steam = root.shellbreakPlatform && root.shellbreakPlatform.runtime === 'electron';
    for (var i = 0; i < d.length; i++) if (steam ? !!d[i].steamApiName : !!idOf(d[i].key)) out.push(d[i].key);
    return out;
  }
  function missingKeys() {
    var out = [], d = allDefs();
    var steam = root.shellbreakPlatform && root.shellbreakPlatform.runtime === 'electron';
    for (var i = 0; i < d.length; i++) if (!(steam ? d[i].steamApiName : idOf(d[i].key))) out.push(d[i].key);
    return out;
  }

  function getMgr() {
    if (!haveTap()) return null;
    if (!mgr) {
      try {
        mgr = root.tap.createAchievementManager({ toastEnable: true });
        if (mgr && typeof mgr.registerListener === 'function') {
          mgr.registerListener({
            onAchievementSuccess: function (res) { if (root.console) root.console.log('[achv] 解锁成功', res); },
            onAchievementFailure: function (code, msg) { if (root.console) root.console.warn('[achv] 解锁失败', code, msg); }
          });
        }
      } catch (e) { return null; }
    }
    return mgr;
  }

  function init() {
    if (inited) return;
    inited = true;
    if (root.console && devMode()) {
      var m = missingKeys();
      if (m.length) root.console.warn('[achv] 未回填成就ID（这些会被跳过）:', m.join(', '));
      else root.console.log('[achv] 已回填成就:', readyKeys().join(', '));
    }
  }

  /* 控件/上报是否可用：dev 恒真；生产环境需可用的平台适配器与成就定义。 */
  function available() {
    if (devMode()) return true;
    if (root.shellbreakPlatform && root.shellbreakPlatform.runtime === 'electron')
      return typeof root.shellbreakPlatform.unlockSteamAchievement === 'function';
    return !!(haveTap() && readyKeys().length > 0);
  }

  /* 解锁单条成就（只发当前平台，不碰本地账本）。
   * 返回 true = 本次真的发出（或 dev 模拟发出）；false = 未回填 / 无 SDK / 异常 ⇒ 调用方可重试。 */
  function unlock(key) {
    var platform = root.shellbreakPlatform;
    if (platform && platform.runtime === 'electron') {
      var def = defOf(key);
      if (!def || !def.steamApiName || typeof platform.unlockSteamAchievement !== 'function') return false;
      if (devMode()) { if (root.console) root.console.log('[achv] (?achvtest) 模拟 Steam 解锁', key, def.steamApiName); return true; }
      try {
        var result = platform.unlockSteamAchievement(def.steamApiName);
        if (result && result.ok) return true;
        if (root.console) root.console.warn('[achv] Steam 解锁未确认', key, result && result.code);
        return false;
      } catch (e) { if (root.console) root.console.warn('[achv] Steam 解锁异常', key, e); return false; }
    }
    var id = idOf(key);
    if (!id) return false;
    if (devMode()) { if (root.console) root.console.log('[achv] (?achvtest) 模拟解锁', key, id); return true; }
    var m = getMgr();
    if (!m || typeof m.unlockAchievement !== 'function') return false;
    try {
      m.unlockAchievement({ achievementId: id });
      if (root.console) root.console.log('[achv] 请求解锁', key);
      return true;
    } catch (e) { if (root.console) root.console.warn('[achv] 解锁异常', key, e); return false; }
  }

  function saveMeta(meta) {
    if (meta && SB.state && SB.state.saveMeta) SB.state.saveMeta(meta);
  }

  /* 解锁单条成就并记本地账（全库统一入口）。
   * ① meta.achv[key] = true（本地账本，成就墙真源；条件达成即记，与 ID 无关）；
   * ② 若平台尚未发过且 unlock() 真发出 ⇒ 写入对应平台账本；
   * ③ 任一发生变化才 saveMeta（无 ID 时后续重复调用零写盘）。
   * 返回 true = 本次是首次记本地账（调用方可据此弹提示/计数）。 */
  function unlockOnce(key, meta) {
    if (!key || !meta) return false;
    var local = meta.achv || (meta.achv = {});
    var fresh = !local[key];
    if (fresh) local[key] = true;
    var fired = platformLedger(meta);
    var platformNew = false;
    if (!fired[key] && unlock(key)) { fired[key] = true; platformNew = true; }
    if (fresh || platformNew) saveMeta(meta);
    return fresh;
  }

  /* boot 同步（game.js boot 唯一调用点）：
   * ① 老档迁移——平台账本里已有的（ID 回填前挣的）⇒ 本地账本补记，成就墙不空白；
   * ② 宽限补发——本地已挣但平台没发的（当时无 ID/无 SDK）⇒ 逐个再试；
   * ③ meta 级兜底清扫（religionSeen / rebirths / memorialWonders）。 */
  function syncMeta(meta) {
    if (!meta) return;
    var local = meta.achv || (meta.achv = {});
    var fired = platformLedger(meta);
    var migrated = false;
    var oldTapTap = meta.achievements || {};
    for (var k in oldTapTap) if (!local[k]) { local[k] = true; migrated = true; }
    if (fired !== oldTapTap) {
      for (var k2 in fired) if (!local[k2]) { local[k2] = true; migrated = true; }
    }
    if (migrated) saveMeta(meta);
    syncAllBuildingProgress(meta, SB.game && SB.game.run ? SB.game.run() : null);
    var retried = false;
    for (var k3 in local) {
      if (fired[k3]) continue;
      if (unlock(k3)) { fired[k3] = true; retried = true; }
    }
    if (retried) saveMeta(meta);
    sweepMeta(meta);
  }

  /* meta 级累计条件的兜底复判（doBreak / boot 都过一遍，防任何单点漏账）。
   * ⚠️ 只读 meta 的量：religionSeen / rebirths / memorialWonders / buildingLvlTotal。
   *    本周目 buildingLvlRun 的增量不在此列——它由 habitat.build 实时判 +
   *    startRun 合并后 recheckBuildings 覆盖（doBreak 发生在 startRun 之前）。 */
  function sweepMeta(meta) {
    if (!meta) return;
    if (meta.religionSeen) unlockOnce('religion', meta);
    if ((meta.rebirths || 0) >= 10) unlockOnce('rebirth10', meta);
    var rw = meta.memorialWonders ? Object.keys(meta.memorialWonders).length : 0;
    if (rw >= 10) unlockOnce('relic10', meta);
    if (rw >= 25) unlockOnce('relic25', meta);
    sweepChallengeAchievements(meta);
    recheckBuildings(meta);
  }

  /* 已完成挑战的旧存档也补上专属成就；多档挑战只认最高档完成。 */
  function sweepChallengeAchievements(meta) {
    var C = SB.challenges;
    if (!meta || !C || !C.list || !C.tierDone) return;
    var defs = C.list();
    for (var i = 0; i < defs.length; i++) {
      var d = defs[i];
      if (d.achievementKey && (d.infiniteTiers ? C.tierDone(d.id, meta) > 0 : C.tierDone(d.id, meta) >= d.tiers.length))
        unlockOnce(d.achievementKey, meta);
    }
  }

  /* 跨周目账本里累计 ≥100 的建筑逐个补发（startRun 合并后 / resumeRun seed 后调用）。
   * 只对未记过账的调 unlockOnce——已记账的零写盘。 */
  function recheckBuildings(meta) {
    if (!meta || !SB.BUILDINGS) return;
    var t = meta.buildingLvlTotal || {};
    for (var i = 0; i < SB.BUILDINGS.length; i++) {
      var id = SB.BUILDINGS[i].id;
      if ((t[id] || 0) >= 100) unlockOnce('bld_' + id, meta);
    }
  }

  /* 单周目 capstone 复判（tech.js study / civics.js research 完成时调用，habitat 兜底
     * 路径同调）：数当前周目已掌握项 vs 全表长度，满了才解锁。判定收在本模块，
     * 钩子落点只转发——不散落第二份口径。
     * ⚠️ 跨周目硬门（尤里卡/鼓舞条件读 cycle/星屑/oldFaith，tech.js canStudy 与
     *   civics.js 揭示门会永久拒绝未达标者）⇒ 纯新档一局全清不可能，第 15 周目起
     *   才可达（设计稿 §五·2）。语义成立，阈值不改。 */
  function checkTechAll(s, meta) {
    if (!s || !meta || !SB.TECHS || !SB.TECHS.length) return false;
    var n = 0, T = SB.TECHS;
    var eligible = 0;
    for (var i = 0; i < T.length; i++) {
      if (T[i].challengeOnly) continue;
      eligible++;
      if (s.techs && s.techs[T[i].id]) n++;
    }
    if (eligible > 0 && n >= eligible) return unlockOnce('techAll', meta);
    return false;
  }
  function checkCivicAll(s, meta) {
    if (!s || !meta || !SB.CIVICS || !SB.CIVICS.length) return false;
    var n = 0, C = SB.CIVICS;
    for (var i = 0; i < C.length; i++) if (s.civics && s.civics[C[i].id]) n++;
    if (n >= C.length) return unlockOnce('civicAll', meta);
    return false;
  }

  /* 成就墙进度读数（纯函数，不改状态）：
   * bld_*   ⇒ 跨周目累计等级（meta.buildingLvlTotal + 本周目 buildingLvlRun）/ 100
   * rebirth10 ⇒ meta.rebirths / 10；relic10|relic25 ⇒ 入藏奇观数 / 10|25
   * 其余（事件型/挑战型）无进度 ⇒ null。 */
  function progressOf(key, meta, run) {
    if (key && key.indexOf('bld_') === 0) {
      var id = key.slice(4);
      var cur = ((meta && meta.buildingLvlTotal && meta.buildingLvlTotal[id]) || 0)
        + ((run && run.buildingLvlRun && run.buildingLvlRun[id]) || 0);
      return { cur: cur, max: 100, label: achvText('achievement.building.progress', { current: cur }, '跨周目累计 ' + cur + ' / 100 级') };
    }
    if (key === 'rebirth10') {
      var rb = (meta && meta.rebirths) || 0;
      return { cur: rb, max: 10, label: achvText('achievement.prestige.progress', { current: rb }, '合格轮回 ' + rb + ' / 10 次') };
    }
    if (key === 'relic10' || key === 'relic25') {
      var rw2 = (meta && meta.memorialWonders) ? Object.keys(meta.memorialWonders).length : 0;
      var mx = key === 'relic10' ? 10 : 25;
      return { cur: rw2, max: mx, label: achvText('achievement.wonders.progress', { current: rw2, total: mx }, '入藏奇观 ' + rw2 + ' / ' + mx + ' 座') };
    }
    return null;
  }
  function syncBuildingProgress(id, total) {
    var platform = root.shellbreakPlatform;
    if (!platform || platform.runtime !== 'electron'
        || typeof platform.syncSteamBuildingProgress !== 'function') return false;
    var def = defOf('bld_' + id);
    if (!def || !def.steamApiName || devMode()) return false;
    var value = Number(total);
    if (!isFinite(value)) return false;
    value = Math.max(0, Math.min(100, Math.floor(value)));
    try {
      platform.syncSteamBuildingProgress(def.steamApiName, value);
      return true;
    } catch (e) {
      if (root.console) root.console.warn('[achv] Steam 建筑进度同步异常', id, e);
      return false;
    }
  }
  function syncAllBuildingProgress(meta, run) {
    if (!meta) return;
    var defs = allDefs();
    for (var i = 0; i < defs.length; i++) {
      var d = defs[i];
      if (!d || !d.bld || !d.steamApiName) continue;
      var progress = progressOf(d.key, meta, run);
      if (progress) syncBuildingProgress(d.bld, progress.cur);
    }
  }
  function platformSynced(key, meta) {
    var field = root.shellbreakPlatform && root.shellbreakPlatform.runtime === 'electron'
      ? 'achievementsSteam' : 'achievements';
    return !!(meta && meta[field] && meta[field][key]);
  }
  function achvText(key, params, fallback) {
    var value = SB.i18n && SB.i18n.t ? SB.i18n.t(key, params || {}) : '';
    return value || fallback || '';
  }

  /* 破壳结算钩子：由 prestige.doBreak 在「合格轮回」分支调用。
   * ⛔ 平台账本只在 unlock 真的发出时才写（见 unlockOnce）——「ID 尚未回填」不会把
   *   已解锁状态错记成已完成，玩家回填 ID 后的下一次破壳/boot 仍能补发（对老玩家宽限）。 */
  function onBreak(report, meta) {
    if (!meta) return;
    unlockOnce('firstRebirth', meta);
    var clr = report && report.challengeClear;
    if (clr && SB.challenges) {
      var d = SB.challenges.byId(clr.id);
      if (d && (d.infiniteTiers ? clr.tier === 0 : clr.tier === d.tiers.length - 1))
        unlockOnce(d.achievementKey || clr.id, meta);
    }
    sweepMeta(meta);
  }

  SB.achv = {
    init: init, unlock: unlock, unlockOnce: unlockOnce, onBreak: onBreak,
    syncMeta: syncMeta, sweepMeta: sweepMeta, recheckBuildings: recheckBuildings,
    checkTechAll: checkTechAll, checkCivicAll: checkCivicAll,
    syncBuildingProgress: syncBuildingProgress,
    available: available, readyKeys: readyKeys, missingKeys: missingKeys, devMode: devMode,
    allDefs: allDefs, defOf: defOf, progressOf: progressOf,
    platformSynced: platformSynced,
    _reset: function () { mgr = null; inited = false; derivedCache = null; }
  };
})(typeof window !== 'undefined' ? window : globalThis);
