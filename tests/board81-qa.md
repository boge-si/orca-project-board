# 事项 81 · 独立验收基线

**v0.4.0 的既有离线回归均通过。新增检查发现键盘焦点和滚动位置丢失。v0.5.0 尚未验收。** 本机从 `384691eac3c4778df17e690eccff45ea29562d69` 独立构建。检查时 `main` 与 `boge-net/board-81-qa` 的起点一致。只增加 `tests/board81-qa*`，没有调整产品、打包配置或历史断言。固定的集成提交交给本岗后需重新构建再验。

## 先处理哪些问题

| 优先级 | 0.4.0 首轮观察 | 候选判定 |
|---|---|---|
| P0 数据隔离与隐私 | 普通板双项目、旧分组、关联撤销、读取失败和 MCP 边界通过。没有 `portfolio`、`board-data.js` 或 `board-report.js` | 任何串项目、迟到污染、漏计重计、失败冒充完整、可从汇总写入、权限扩大或敏感信息泄露均须阻断 |
| P0 汇总与报表 | 新接口 10 项、浏览器新增流程 8 条在缺少入口或模块处失败。其后的业务断言未执行 | 逐项跑完，含 UTF-8 大包、重试、报表范围和剪贴板。不得把未运行的断言记成通过 |
| P1 导航与交互 | 32 组 Enter 激活主导航后焦点落到 BODY。切回层级仍选中同一会话，但 32 组滚动偏移均未恢复。420 和 1180 未发现全屏入口 | 主导航键盘焦点可见，三视图切回保持选中和滚动，全屏 Esc 退出并回焦。旧版展开明细不能代替全屏 |
| P1 响应式 | 320、420、520、521 使用底导。959、960、1180、1440 使用左侧栏。旧 CSS 在 941 开始切换 | 已校准为底导、顶部两行、顶部单行三档。旧版 32 组中位置有 20 组不符。五项均能点到，末尾内容能够滚出遮挡区域 |
| P2 性能 | 同样本的请求数稳定，计时有波动 | 记录中位数、原值和调用差异。任何单项目提前读取全部项目须单独排查。未设未经确认的耗时阈值 |

## 实测证据

- Node v26.5.0，npm 11.17.0，Windows，现有 Playwright Core 1.64.1 和无头 Chrome 159.0.8154.113。`npm run check`、`npm run build`、`npm run build:mcp` 通过，插件目录 13 个文件。核心 32/32，面板 13 组，MCP 12/12，59、71、79 历史测试合计 59/59。
- 用本次生成的模拟预览跑 `board79-browser` 5/5、`board79-acceptance` 6/6。群关联 5→6→6 个 Bot，解绑后 207、209 保留，208 移除。验收和撤回 3/5→4/5→3/5，派发完成率一直 4/5。头像独立比对 3 组各 16 条，已结束、缺证据、冲突 3 组各 17 条，列表、详情和刷新前后均匹配预期，包括通用图标对照。已结束组观察到 17 条记录、0 运行、0 父子连线。
- 新的 `board81-qa-contract.mjs` 实跑 15 项，5 通过、10 失败。新增普通板对照在内存关联和撤销单项前后保持 5 个任务、6 次派发，另一同名项目和 MCP 无该项。每项目 1,400 条中文事项的普通板分页读取完整。该项未经过宿主消息传输。
- `board81-qa-browser.mjs` 的 11 条流程中，普通板迟到、失败缓存重试、头像和跨日时间线 3 条通过。另 8 条缺入口，见[机器摘要](board81-qa-baseline.json)。独立屏幕检查为 8 个宽度 × 浅深两种主题 × 100% 和 200% 根字号，共 32 组。320 高 520，420 至 959 高 844，960 及以上高 960。检查五项导航、三视图、21 条会话、样例中的 2 条父子连线、可见焦点框、命中位置和指定容器横向溢出。页末最小间距 12 CSS px。进入关系图后 Tab 连续走 6 个按钮通过。主导航激活后的焦点和跨视图滚动仍失败。例如 1180 浅色 100% 层级滚动从 1057 回到 0。
- 现场复现可在匿名长列表选中 `archive-7`，从层级依次用方向右、End、Home 切关系图、卡片、层级。脚本用 `focus({preventScroll:true})` 把键盘交给视图切换按钮，再比较原滚动容器偏移，容差 2 CSS px。初测曾把底边齐平的左栏算作底栏，已改为同时检查横纵位置，复跑并核对截图。以 `matrix-audit` 为准。

## 1e0da84 后的三档校准

首版把 521–959 误判为底导，漏掉 521 的浅深色及两种字号共 4 组失败。保留 `board81-qa-baseline.json` 原始 `nav-side` 16 组和 `dist/board81-qa-base/matrix-audit/` 全部证据。校准后在 `dist/board81-qa-calibration/screen1/results.json` 另存 `nav-layout` 20 组失败，位置以此轮为准，性能仍用下表原值。

| 面板实际可用 CSS 宽度 | 正常字号应看到 | 旧版边界实测 |
|---|---|---|
| ≤520 | 项目和操作在顶部，五个导航按钮同排贴底 | 520 通过 |
| 521–959 | 上行项目和操作，下行五导航，均在正文上方 | 521 仍为底导，959 为左栏，均失败 |
| ≥960 | 项目、操作、五导航在顶部同一行 | 960、1180、1440 仍是左栏，均失败 |

`board81-qa-navigation.mjs` 读取面板文档的 `clientWidth`，用各控件的实际矩形判行。按钮中心必须在同一排的共同高度范围内，操作不能和导航重叠。每个按钮检查中心和边缘共五个命中点，逐行检查导航文字是否截断或被挡。200% 根字号时仅允许宽屏单行改为顶部两行，仍要求上行项目和操作、下行完整五导航。原矩阵保留键盘激活、焦点和页末间距检查。

在同一页面按 520→521→959→960→959→521→520 来回切宽，字号 100%→200%→100%，浅深色各 21 次。旧版两套各 15 次布局不符，210 次点击均能激活对应导航。`board81-qa-navigation.test.mjs` 在 1440 宽外窗内独立调节模拟面板宽度，正例和 15 个反例均符合预期，含 521 错底导、959 提前合行、960 错分行、遮挡、缺项和截字。这些自检验证测量逻辑，固定候选尚未复建。

跨项目同号用例让甲、乙两个不同运行、不同工作区的任务使用同一编号，同时更新对应派发、里程碑、分组和提醒引用。全局仍为 5/7。分别在项目内重复一条完成和阻塞记录，仍须为甲 4/5、乙 1/2、全局 5/7。0.4.0 缺少 `BoardData`，这些汇总断言须在候选上实测。

## 性能口径

| 1180 × 960 浅色，首选甲 | 首屏 | 手动刷新 |
|---|---:|---:|
| 最终一轮 7 次中位数 | 162 ms | 32 ms |
| 同轮范围 | 145–176 ms | 27–44 ms |
| 面板请求 | 4 | 4 |
| 底层模拟 CLI / Git / 宿主 / worker 存储 | 14 / 1 / 3 / 4 | 14 / 1 / 3 / 4 |

每轮预热 1 次后新建 7 个浏览器上下文，各加载一次再点刷新。首屏从页面导航时间原点计，刷新从触发按钮计，均等到桥接请求结束、字体就绪、图片解码与动画帧。面板请求含项目列表 1、单板 1、头像 2、汇总 0。各层分开计，存储只统计 worker 的 3 次 get 和 1 次 keys。两次较早同输入复测的中位数为 243/36 和 179/35 ms。耗时包含浏览器和测试桥接开销，不含真实 Orca 命令、磁盘、历史读取和头像传输成本。旧版没有全部项目请求，该路径的基线记为未提供。

## 固定候选复验

只在分配的隔离工作树运行。先核对固定 SHA、干净的源文件、现有依赖、`PLAYWRIGHT_CORE` 和 `CHROME_BIN`。使用新的输出目录保留历史证据。下面假定候选仍使用本仓库的独立模拟预览生成器。若入口改变，改传集成包实际生成的纯模拟 HTML，并注明版本。不要传含真实快照的页面。

```powershell
git status --short --branch
git rev-parse HEAD
$env:npm_config_offline='true'
$env:TZ='Asia/Shanghai'
if (!$env:PLAYWRIGHT_CORE) { $env:PLAYWRIGHT_CORE=Join-Path $env:APPDATA 'npm\node_modules\openclaw\node_modules\playwright-core' }
if (!$env:CHROME_BIN) { $env:CHROME_BIN=Join-Path $env:ProgramFiles 'Google\Chrome\Application\chrome.exe' }
$out='dist/board81-qa-'+(Get-Date -Format yyyyMMdd-HHmmss)
$env:TMP=$env:TEMP=(New-Item -ItemType Directory -Path "$out/tmp").FullName
npm.cmd run check
npm.cmd test
npm.cmd run test:panel
npm.cmd run test:mcp
node --test tests/board59*.test.mjs tests/board71*.test.mjs tests/board79*.test.mjs
npm.cmd run build
npm.cmd run build:mcp
node scripts/preview71.mjs "$out/preview"
node --test tests/board81-qa-navigation.test.mjs
node --test tests/board81-qa-contract.mjs
node tests/board81-qa-browser.mjs "$out/screen" "$out/preview/index.html"
node tests/board81-qa-compare.mjs "$out/screen/results.json" tests/board81-qa-baseline.json
node tests/board79-browser.cjs "$out/preview/index.html" "$out/browser"
node tests/board79-acceptance.cjs "$out/preview/index.html" "$out/acceptance"
node tests/board79-attribution.cjs "$out/identity" HEAD
node tests/board79-attribution.cjs "$out/ended" --ended HEAD
```

逐条记录退出码。旧版的两条 81 验收命令退出 1，比较命令只负责生成 `summary.json` 和输出差值。它会核对匿名样本指纹、时钟、系统、Node、浏览器和矩阵规模，不能代替验收退出码。`board79-attribution` 只提取旧文件清单，旧浏览器脚本也使用 941 的布局假设。候选若出现缺新脚本或定位差异，保留原失败，按真实构建包单独重验，区分旧脚本不适配与功能回退。

### 用例和验收数字

1. `board81-qa-fixture.mjs` 用真实打包 worker 和 reader，CLI、Git、宿主、头像与存储输入均为自造样例。测试桥拒绝外部请求。甲项目 4/5、6 次派发，乙 1/2、2 次派发，重派只增加派发次数，无派发依据任务剔除。两项目同名，成员同名异 ID，另有一个共用 Bot。全局应为 5/7、3 个 Bot、4 个项目成员关系，运行中主 4、子 2，全部记录主 22、子 4。缩小到甲一主一子结束、乙一主运行，全部主 2、子 1，运行主 1、子 0。必须能按项目和 ID 回溯明细。
2. 单项目不得主动拉 `portfolio`。全部项目走 `BoardData.load(api,{force:false})`，手动刷新 `force:true`。核对省略 Git、用量、共享和候选后没有误报。全部项目查不到写入入口或写入调用。分别下钻两同名项目、看任务详情、返回。读取失败显式标记已知范围，挂起旧响应后切换项目再释放，页面与预览都不能被覆盖。
3. 旧式直接返回和大包分别测。大包每项目 1,400 项中文长标题，逐段用 `Buffer.byteLength(JSON.stringify(reply),'utf8')` 检查 ≤1,048,576 字节，合并后应超过该值。中断第二段，拒绝假成功，强刷重试后逐一检查项目、标题和唯一 ID。检查 2,801 项交付，另在**消费端模拟**一对同源键后应为 2,800。小样例两项目各两条，全局三条，同名同号无可信键仍保留两条。检查普通板、存储、MCP、可见明细、报表和剪贴板无上游 UID 或跨项目键。真实 worker 生成同源键的正例、分段中跨段键的一致性和日志仍需在固定提交按实际协议核验。
4. `BoardReport.build({projects,period,date,now,partial})` 使用上海时间 2027 年 1 月 3 日周日中午，按日 3、昨日 1、跨年周 4。零点前 1 毫秒、零点、完成和验收同日、缺时间、重复键均需核对。`createPreview` 只复制当前预览，拒绝剪贴板时保留可读反馈，换日期、换项目或失效后旧对象拒绝复制。新入口及报表数字的文字定位按接口预设，须以固定版实测做最终定性。

### 本机证据和边界

本基线在 `dist/board81-qa-base/` 留有 `contract-final.log`、`matrix-audit/results.json`、截图、`browser/results.json`、`acceptance/review.json`、`identity/`、`ended/` 和 `preview/index.html`。原始日志和截图仅保留于本工作树，提交中附生成的精简摘要。未执行 `test:live`、安装升级、授权、发布、真机剪贴板、真实宿主限额、用户数据或多窗口共享验收。候选须在总控给出固定提交后单独复建、审查和对比。
