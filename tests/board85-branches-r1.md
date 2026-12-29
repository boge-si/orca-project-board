# 事项 85 分支模块 R1 匿名复测

首次组合为 `798ddca67177e7c4555886af8ea561103be42fc0`。仅改分支模块、分支视图和本岗专项。独验桥、旧断言、宿主采集、全局样式和构建入口保持原样。

## 首次组合与 R1 对照

使用本地构建产物、`tests/board85-qa/host.mjs` 的匿名 CLI 及内存存储，调用 `host(data).request('board',{id:'red'})`。同一宿主再设置 `fail.add('git')` 重读。未使用真实账户、项目、插件或网络。

| 核验 | 首次组合 | 本岗 R1 |
| --- | --- | --- |
| A2 未跟踪文件 | `topic/dust` 的 `files[0]` 传出 `SECRET85_FILENAME` | 仍为 1 项改动，分支树不含 `files` 或 `dirtyFiles`。单板、汇总和展开详情均未检出该标记或原始复合路径 |
| D1 相对主干与上游 | 只有相对主干的数字 | `topic/ahead` 相对主干为 3 / 0，相对上游为 0 / 0。`topic/behind` 落后主干 9，`topic/blank` 主干比较不可用时两数均为 `null` |
| D2、D3 的 `occupancyInput()`，全部 Git 读取失败 | `modules.git.ok=false`，整合、清理、核对、待处置分别为 0、0、3、3 | 9 棵树保留，四项处置数均为 `null`。五棵已知作业树仍为 `active`，主干仍保护。另一棵占用未知，活跃总数为 `null`。所有树的占用与失败前一致 |
| D6 缺少 Git 模块 | 已有局部 Git 字段时仍会给出处置数 | 在真实 `collect` 成功的 6 树匿名样本中仅删掉 `modules.git`，保留领先数 1、总数 6 和作业数 1，四项处置数均为 `null`，无整合或清理建议 |

- D3 的五棵树包括仅由独立会话清单证实的一棵，以及有执行、无可信 Bot 的一棵。它们不会被归入待核对。全失败时不追加仓库批读或 GitHub 查询。
- A2 复合路径与登记目录不一致时，分支模块排除该树，显示其余 8 棵，总数未知，不建议整合或清理。仅校正目录后恢复 9 棵，`branchKey` 与单板树、执行者和任务的定位键一致，当前作业受保护。两组的主干、上游和差异未知结果相同。仅含冲突树时本模块额外读取次数为 0。
- B3 将 `botId` 与 `botOwner.botId` 互相冲突的执行及其子级放入无其他执行的工作树，返回 `active`、`current=[]`、`last=null`。改为历史执行后返回 `unknown`，无上次执行者。两组的卡片和详情均无候选姓名或头像。跨 Bot 派发有独立执行证据时仍采用执行方，发起方不会覆盖它。缺归属的已结束执行也不能单独证明空闲。

## 只读命令与字段

以下每行表示一次 `execFile` 调用。P 表示本项目登记根目录，W 表示宿主核定的工作树目录。尖括号表示单个参数内的替换字段。宿主既有两项读取仅在进入 Git 项目时运行，第二项要求工作树非主干且基准分支已知。

```text
git --no-optional-locks -C W status --porcelain=v2 --branch -z --untracked-files=normal
git --no-optional-locks -C W rev-list --left-right --count refs/heads/<base>...HEAD --
```

分支详情最多新增三次本地 Git 读取和一次 GitHub 只读查询。汇总不新增子进程。

```text
git --no-optional-locks -C P for-each-ref --format=%(refname)%00%(objectname)%00%(committerdate:unix)%00%(symref)%00%(subject) refs/heads refs/remotes/origin
git --no-optional-locks -C P worktree list --porcelain
git --no-optional-locks -C P remote get-url origin
gh api graphql --hostname github.com -f query=<固定查询> -f owner=<owner> -f name=<repo>
```

- 前三项分别读取本机分支与跟踪引用、检出目录及锁定状态、origin 地址。首次组合三项在 P 后均有 `-c core.quotePath=false`。Git 2.31.1.windows.1 隔离仓库中，中文加空格目录在默认值、true、false 三组的工作树清单逐字一致。R1 最终三项均不含 `-c`。
- 仅对可识别的 github.com origin 查询，项目已有远端标识时还须与其一致。使用模块内固定 GraphQL query，变量只有仓库所有者和仓库名。含 `query=` 的单个参数为 838 个 UTF-8 字节，SHA-256 为 `206befe6e671d19b21d0f4d8e19fbcd5cb1bc79d80e2010a4d84176048e16965`。没有 mutation、凭证参数、路径、聊天、PR 正文或用户资料请求。
- 新增进程使用参数数组，禁用交互、可选锁与按需拉取，超时 4500 毫秒，缓冲上限 4 MiB。测试中 GitHub 响应均来自注入的匿名传输，不运行实际 gh。拒绝、超限及命令原文不透传。

按 `board.trees[].id` 关联 `board.branches.trees[].id`，不可依赖数组下标。定位键由 `branchKey(project.id, tree.id)` 生成。每项 `branchSummary` 与单板的 `branches.summary` 仅含六个数字或 `null`。

| 采集层 | 公开分支树 |
| --- | --- |
| `tree.git.changes` | `changes`，只保留状态条目数 |
| `tree.git.localAhead / localBehind` | `ahead / behind`，基准不符或比较失败时均为 `null` |
| `tree.git.ahead / behind` | `upstreamAhead / upstreamBehind`，无证据为 `null` |
| `tree.git.head` | `commit.sha` 的前 9 位，引用一致才补时间及经筛选的提交摘要 |
| 原始工作树路径、会话键、上游名、`dirtyFiles` | 不下发。显示短目录名和核实过的占用者，保留宿主本地采集结果 |

## 离线、拒绝与真实零值

六树匿名样例通过实际 `readBranches` 和注入的 Git、GitHub 传输核验。表中四项顺序为整合、清理、核对、待处置。

| 条件 | 四项结果 | 观察 |
| --- | --- | --- |
| 本地完整，GitHub 离线或无 origin | `null / null / 4 / null` | 保留本地领先 1、落后 2、未提交 2 和本机跟踪状态，开放 PR 数未知 |
| 数据完整，无 PR | `0 / 0 / 4 / 4` | 开放 PR 为 0，仍展示已核实的推送状态 |
| 数据完整，检查未跑 | `0 / 0 / 4 / 4` | 检查为未知，不能推断通过 |
| 分支、开放或历史 PR 清单截断 | `null / null / 4 / null` | 保留已知信息，不显示远端可合入 |
| 完整正例 | `1 / 1 / 2 / 4` | 主干和活跃树仍受保护 |
| 全部 Git 状态缺失 | `null / null / null / null` | 6 棵树、1 棵活跃，新增调用 0 次 |

分别注入 Git 输出超限、清单与 origin 读取被拒、GitHub 被拒及异常返回。每组均保留可信本地事实且不建议整合或清理。查询上限为 100 个分支、开放及历史 PR 各 50 条、每项检查 50 条，超过范围不能证明结果完整。

## 验证记录

- `npm run check`、`npm run build`、`git diff --check` 通过。
- `node --test tests/board85-branches.test.mjs tests/board85-team.test.mjs tests/board85-panel.test.mjs` 通过 39/39，其中分支专项 16 项。真实本地 Git 仅在隔离样例中建立，验证中文路径、工作树、分叉和未提交项。500 树内存样例本次汇总 0.87 毫秒，详情 5.21 毫秒，新增调用分别为 0 和 4 次，不代表真实网络耗时。
- `npm test` 通过 32/32，`npm run test:mcp` 通过 12/12。
- `node tests/board85-branches-browser.mjs dist/board85-branches-r1/browser` 使用已配置的 Chrome 和 Playwright Core 离线运行。浅深色各验证 320、390、420、1080、1440 五档宽度，最低对比度分别为 5.914 和 6.137，无越界、页面异常或网络请求。

本岗复测不代替整体验收。首次组合的桥仍拒绝 `for-each-ref` 和 `worktree`，D1 仍读取旧树字段。首次组合宿主在分支过滤前读冲突树、冲突执行的原始归属仍可能出现在宿主投影，这些入口由团队岗处理。独验岗在最终组合中核对桥、入口和完整契约。未验证真实账户、线上 GitHub 或实际加载的插件。
