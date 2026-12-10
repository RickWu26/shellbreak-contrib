# Shellbreak Ver1.4.5 性能优化交接

**接手任务**：把已实现的两轮优化与原作者当前分支对齐，在 Windows 和 TapTap 真机验证，再决定合入范围。先导入候选分支，跑通第三节的定向用例。若上游已有相同效果，可直接用这里的用例验收。

| 版本位置 | 用途 |
| --- | --- |
| `6d13d965` | 2026-12-10 工作开始时的上游 `tl38t/shellbreak`，游戏内版本 Ver1.4.5 |
| `987138c` | 第一轮终点。早期离线、资源栏和星图已完成，可用来衡量第二轮的增量收益 |
| `15f0b66` | 第二轮终点，也是下文结果对应的代码。此后的提交仅更新交接文档 |
| `codex/efficiency` | GitHub 上的候选分支，位于 RickWu26/shellbreak-contrib。目标分支为 tl38t/shellbreak 的 master |

## 一、在原作者的 Windows 仓库接手

从已有的 Shellbreak 克隆进入仓库根目录，在 PowerShell 取回 PR 分支并创建独立工作树。

```powershell
git fetch https://github.com/RickWu26/shellbreak-contrib.git refs/heads/codex/efficiency:refs/heads/review/shellbreak-perf-145
git log --oneline --reverse 6d13d965..review/shellbreak-perf-145
git diff --stat 6d13d965..review/shellbreak-perf-145
git worktree add ..\shellbreak-perf-review review/shellbreak-perf-145
Set-Location ..\shellbreak-perf-review
```

如果使用已转交的离线 bundle，将第一条 `git fetch` 换成以下三行，再执行后面的命令。这个快照结束于 `57bb464`，包含同样的 9 个实现提交和第一版交接文档。若 `verify` 提示缺少前置提交，先从上游取回包含 `6d13d965` 的历史。

```powershell
$bundle = Join-Path $env:USERPROFILE 'Downloads\Shellbreak-performance-v1.4.5.bundle'
git bundle verify "$bundle"
git fetch "$bundle" refs/heads/codex/efficiency:refs/heads/review/shellbreak-perf-145
```

独立工作树可以和原作者正在开发的目录并存。若上游已继续开发，先比较上游自基线以来对同一文件的修改，尤其是 `src/game.js`、`src/ui/render.js`、`index.html` 和打包脚本。按下面的提交关系移植，可保留上游的新功能和缓存版本号。

## 二、九个提交分别做了什么

| 提交与模块 | 接手时看哪里、保留什么行为 |
| --- | --- |
| `a36446b` → `7428c61` · 离线结算 | 在 `src/offline-scheduler.js` 看 `foodIdleCandidate`、`integrateFoodPop` 和 `refreshFoodInputs`，在 `src/economy.js` 看 `happyStepInputs`。第一步跳过已证实静止的单人空仓微步，并按字段索引升级效果。第二步只在一个结算区间内复用食物与幸福度输入。人口或死亡计数发生变化时重新取值，同步捕捉同一步先出生再减员。带事件回调时保留逐步读取；冻伤、污染依旧按原顺序抽随机数。复用这两笔时一起带走离线对拍用例。 |
| `4687402` · 资源栏 | `src/ui/render.js` 的 `renderRes` 按资源键复用卡片和数字节点。要保住的操作是手指按住图标，库存此时刷新，松手仍能打开对应资源详情。解锁、重新隐藏、满仓标识、信仰改名也须更新。 |
| `78ad6b5` → `987138c` · 星图 | `src/ui/render-pane-star-map.js` 负责解锁、预热、与子页通信；`src/ui/star-map-frame.html` 绘制。五颗星球共 320 帧，解码像素约 9.31 MiB。新档未解锁时不请求图集。改星球美术时用 `scripts/build_star_map_atlases.py --browser` 指定 Chrome，连同生成的 `src/ui/star-map-atlases.js` 提交。Web、TapTap 都要随包带这个文件，小红书正式版另走单页挂载。对齐分两层：外框铺满星图栏，内层轨道图与下方详情卡两侧对齐；只检查外框会漏掉原反馈的右边线。 |
| `dcac89d` · 挂机和后台 | `src/game.js` 的 `refreshLoopUi` 配合 `src/ui/background.js`。常规 4 Hz，两分钟无操作后主界面周期刷新降至约 1 Hz，隐藏后停绘。手动操作、回前台要能立即看到最新状态；经济推进、自动保存和后台音频仍按各自节奏工作。 |
| `eb878fd` → `15f0b66` · 美术与打包 | 成就和挑战列表改读 192 像素徽章。高清 PNG 留在仓库供平台素材使用，Web/TapTap 打包按运行时引用裁剪。维护入口是 `scripts/build_badge_thumbnails.py` 和 `scripts/build_web_release.mjs`。小红书冒烟包把选定徽章和品牌图嵌入，文件数回到 200；正式包保留可交互星图。 |
| `9e7782b` · 科技长卷 | `src/ui/render-pane-research.js` 在切换纪元时复用滚动容器、卡片和连线。当前纪元高亮、锁定内容、研究点、语言和详情仍需即时更新。改这里优先跑真实浏览器用例，假 DOM 无法验证定位与焦点。 |

如果分模块移植，保留每个功能提交里配套的 `index.html` 脚本版本、测试和打包文件。合并冲突时从目标分支现有版本号递增，使渠道旧缓存能取到新脚本。

## 三、先跑正确性，再跑实际产物

在候选工作树根目录运行。Node 定向测试读取仓库源码，Web 和 TapTap 构建还需要项目依赖。Python 命令按 Windows 的 `py` 启动器写，装有独立解释器的机器可换成 `python`。

```powershell
node sim/e2e.mjs --offline-only
node sim/e2e.mjs --perf-only
node sim/e2e.mjs --star-map-only
node sim/e2e.mjs --pollution-only
node sim/e2e.mjs
```

交付时依次为 **32/32、15/15、17/17、60/62**。污染专项的两条文案断言在第一轮基线同样失败。全量套件候选连续两次 **2100/2195**，上游 **2077/2173**。按断言名称比对，候选剩余的 95 个失败均能在上游找到。若接手时失败数变化，要比较具体断言；同样的数量也可能掩盖一增一减。离线对拍涵盖仓储上限、暖石耗尽、饥荒退岗、同一步出生与污染减员、墙钟增益过期。用自己的存档做对照时固定起始存档、随机序列和墙钟，破壳记录会写当前时间。

**打包。** 项目锁定的包管理器版本见 `package.json` 的 `packageManager`。在根目录执行：

```powershell
pnpm install --frozen-lockfile
pnpm run build:web
$tapZip = Join-Path $env:TEMP 'Shellbreak-perf-review.zip'
py -3 _repack.py --out "$tapZip"
$tapDir = Join-Path $env:TEMP ('shellbreak-perf-' + [guid]::NewGuid().ToString('N'))
Expand-Archive -LiteralPath "$tapZip" -DestinationPath "$tapDir"
```

Web 入口是 `dist/web/index.html`。TapTap ZIP 应只有一层 `shellbreak` 目录，入口在其下。交付时 Web 和实际解压的 TapTap 包都通过了资源点击与星图对齐检查。小红书若也需重打，安装 Pillow 后依次运行 `scripts/build_xhs_assets.py`、`scripts/stage_xhs_build.py`，然后分别运行 `scripts/build_xhs_release_package.py` 和 `scripts/build_xhs_smoke_package.py`。四个脚本都用同一个 Python 3.10+ 解释器。

**浏览器验证。** 在一个 PowerShell 窗口从仓库根目录运行 `py -3 -m http.server 8765 --bind 127.0.0.1`。在另一个窗口从同一根目录执行下列命令，Chrome 路径按本机安装位置调整。独立配置目录使测试不会读写日常浏览器的游戏存档。

```powershell
$chrome = Join-Path $env:ProgramFiles 'Google\Chrome\Application\chrome.exe'
$testProfile = Join-Path $env:TEMP ('shellbreak-chrome-' + [guid]::NewGuid().ToString('N'))
$env:CDP_PORT = '9333'
& $chrome "--user-data-dir=$testProfile" "--remote-debugging-port=9333" '--no-first-run' 'about:blank'
$site = 'http://127.0.0.1:8765'
node sim/resource-grid-browser.mjs "$site/dist/web/index.html"
node sim/star-map-layout-browser.mjs "$site/dist/web/src/ui/star-map-frame.html"
node sim/research-pane-browser.mjs "$site/index.html"
```

资源用例验证“按下 → 刷新 → 松手”，星图用例在两套视图、五种宽度下分别量外框和图卡左右坐标，容差 1 CSS 像素。科技用例需要源码入口所带的多语资源。复测 TapTap 时，可在另一窗口从解压出的 `shellbreak` 目录启动第二个 HTTP 服务，用它的 `index.html` 和 `src/ui/star-map-frame.html` 重跑前两个用例。

## 四、对比数据及其适用范围

下表来自 Apple M1 上的 Chrome 159。手机用 390 像素宽视口模拟。科技树另外施加 4 倍 CPU 降速。测试终点写在首列，以便 Windows 和 Android 分别建立自己的基线。

| 场景与终点 | 对照 → 候选 | 参照范围 |
| --- | --- | --- |
| 新档离开 8 小时，从打开到能点资源详情 | 3.73 秒 → 0.72 秒 | 上游 → 第一轮，三次中位数 |
| 水污染档离开 8 小时，从进度窗到结算报告 | 3.31 秒 → 0.94 秒 | 第一轮 → 第二轮，单次端到端对照 |
| 8 小时纯计算，第七纪普通／水污染／重污染 | 647 → 534 ms／3094 → 699 ms／3084 → 659 ms | 第一轮 → 第二轮，交替三轮中位数。单人空仓 186 → 188 ms |
| 解锁后立即点星图，到泰坦已绘出且能选中 | 1.98 秒 → 0.24 秒 | 上游 → 第一轮；已在别页停留 650 ms 时为 1.32 秒 → 0.074 秒 |
| 第十一纪科技树，手机首次打开／切纪元 | 184 → 130 ms／72 → 23 ms | 第一轮 → 第二轮，四次中位数 |
| 成就墙同样的 40 张图全部解码 | 295 → 120 ms，30.09 → 1.18 MB | 第一轮 → 第二轮，三次中位数 |
| 已挂机后的 12 秒／模拟切后台后的 12 秒 | 主界面刷新 48 → 12 次／48 → 0 次 | 第一轮 → 第二轮，均有时间推进和自动存档 |
| 完整发行 ZIP | TapTap 139.38 → 109.43 MiB；小红书正式 10.38 → 9.28 MiB | TapTap 对照第一轮，小红书对照上游。小红书正式 172 个文件、冒烟 200 个 |

## 五、原作者接下来最值得做的三件事

1. **用 TapTap 真机复核等待与恢复。** 选一个新档和一个有污染或冰封的中后期档。每个版本从同一存档副本开始，分别记启动到可操作、进度窗到报告的时间。结算中切后台再返回，核对人口、库存、游戏时间和广告余额。模拟挂机后再前台操作，确认资源能动、工坊能点。整机耗电和发热要用同亮度、刷新率和起始温度测，当前数据只量了刷新次数。
2. **用 Windows Steam/Electron 走一遍实际窗口。** 进第一期和第二期星图、点击天体、调整窗口和游戏缩放，再最小化并恢复。兼看任务管理器的 CPU/GPU、音乐、恢复后的存档。尤其在 125% 和 150% 系统缩放下检查轨道图和详情卡的右边线。此次交付验证到 Chrome 和渠道包内页面，Steam 宿主行为与 TapTap SDK 仍属真机验收范围。
3. **若真机离线仍慢，先剖析科技解锁条件。** 第二轮第七纪普通档的一次采样中，科研条件读取产率约占 171 ms，食物积分约 55 ms。下一轮在同一存档记录条件检查次数、耗时和真正发生的解锁，再判断是否值得减少重复计算。用相同的终态和随机序列对拍守住玩法结果。
