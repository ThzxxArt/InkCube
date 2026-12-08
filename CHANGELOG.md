# 变更记录

本项目遵循 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/) 与 [Semantic Versioning](https://semver.org/lang/zh-CN/)。

## [Unreleased]

（暂无）

## [0.1.17] - 2026-12-08

### Added

- **规则包详细说明层**：67 条机检码全部补齐 `requirement` 与 `check`，不再只有 code/标题；新增 `RULE_GUIDANCE` 作为模型可执行的规则说明。
- **叙事规则层**：新增 N-01…N-36，覆盖脚本无法可靠判定的开篇、角色知识边界、预叙/上帝视角、元叙述、结论先行、对话声音/潜台词、无功能描写、水字数、插叙上限、爽点密度、章尾钩子、伏笔碎嘴、透支悬念、信息增量、首次描写锁定、场景人口/位置、角色语言与世界观规则、情感/关系渐进、平台适配、反文青病、战斗场景、日常过渡章、对话格式、破折号预算等。
- **规则消费矩阵**：`RULE_CONSUMERS` 声明每条机检码的消费方，`NARRATIVE_RULES[].consumers` 声明每条叙事规则的消费方；测试拒绝任何无消费方规则。评审官消费全量机检码，执笔消费正文相关规则，连续性/归档/章卡/世界观/总编各取职责子集。
- **角色上下文装配器**：新增 `buildRoleRequest(role, input)`，统一产出 system / prompt / context_meta；system 为稳定前缀，user 为可变数据。
- **跨章上下文**：执笔、评审、连续性现在拿到近 5 章摘要、上一章/上上章完整正文、handoff、未闭合线索、8 类账本与蓝图人物/势力/世界规则切片；归档角色拿到当前正文、章卡、摘要/交接、账本、世界规则与蓝图切片。
- **修订原稿**：P5/夜航二次尝试必须携带当前章正文；P4 评审在调用模型前先计算机检分，把机检结果作为只读事实块交给评审官。
- **修订轮次分离**：人工 P5 修订与自动修订分别计数；稿件台显示“人工修订 N 轮 · 自动修订 M 轮”；`chapter.revisionStats` 返回 `{manual, auto, total}`。
- **轨迹可见性**：`context_meta.v2` 新增 `role_rules` 系统块；每个角色的 system 与 user 块都可在轨迹台查看，不再只有执笔有完整装配信息。

### Changed

- **system / user 分层**：角色身份、详细规则、评分口径、输出契约、风格目标进 system；章卡、前文、摘要、账本、当前正文、问题清单进 user。规则不再全部堆在 user prompt。
- **上下文按角色裁剪**：不再所有角色只看当前章；关键块标记 required，超预算也不丢弃，只在 `context_meta` 记录 `overBudget`。
- **摘要交接**：handoff.notes 必须写清角色知识边界（谁知道什么/谁还不知道什么）与下一章必须承接的动作、地点。
- **人工修订解耦**：移除人工 P5 修订的 3 轮硬上限；PG-08 只保留分数回归与新增 blocker 检查，自动修订轮数继续由设置 0–5 控制。
- **规则来源对齐**：语义检查 SEM-01…05 统一为规则书 PG-06 定义；评审/连续性使用详细规则而非标题。
- **装配预算**：system 前缀与 user 块共享预算，`context_meta.budget.used` 计入 system token；稳定前缀有利于 KV Cache 复用。

### Fixed

- 规则包只有机检码/标题、模型不知道详细判定口径的问题。
- 评审、连续性、账本、摘要只看到当前章、无法保证跨章连续性的问题。
- 夜航二次修订不带当前章正文、模型凭空重写的问题。
- 执笔上下文只给上一章末尾 800 字、看不到上上章与近 5 章前因后果的问题。
- 规则没有消费方、无法审计“这条规则谁在用”的问题。
- system 只有一句身份、稳定规则被长 user 消息稀释的问题。
- 人工修订被写死 3 轮、稿件台把人工/自动修订混成一个“修订 N/3”的问题。

### Tests

- 新增规则说明/消费矩阵测试：67 条机检码与 36 条叙事规则全部有详细说明；每条机检码含 `engine` 消费方；每条叙事规则至少一个模型角色消费方。
- 新增角色上下文测试：system/user 分层、执笔/评审/连续性/归档块裁剪、前两章正文/摘要/账本/机检进入请求。
- 新增夜航第二章与人工 P4/P5 集成测试：前章正文、摘要、handoff、当前草稿、修订指令真实进入 prompt。
- 测试基线：**570 个 Vitest / 72 文件**；覆盖率语句 95.99% / 分支 89.55% / 函数 97.63% / 行 97.12%；Chromium E2E 68 个；真实 Electron 4 个。
- 真实 `deepseek-flash` 回归：P2/P3/P4/P6 实际调用成功；轨迹确认 system 含详细规则、user 含章卡/世界/账本/当前正文/机检，`role_rules` 与 user 块分列；真实章节评分与门控结果按模型输出如实记录，不以“通过”掩盖质量不足。

## [0.1.16] - 2026-12-08

### Added

- **指挥台后台运行条**：显示当前项目的章节生成 / 阶段 / 蓝图 / 夜航任务、阶段、消息与开始时间；可跟随到运行章或直接中止，避免只看到本地蓝图状态。
- **指挥台评分图增强**：最近 10 章柱状图增加评分门槛线、章号与分数标签，柱子可点击进入稿件台，并提供质量台入口；蓝图按钮按是否存在显示“生成 / 重生成”。
- **稿件台字数目标条**：显示目标区间、当前进度与“低于 / 在区间内 / 超出”状态，顶部与页脚同步提示。
- **稿件台章节导航**：新增上一章 / 下一章按钮；章卡缺失时仍保留当前章与下一章选项。
- **专注写作模式**：隐藏左右栏并收起全景抽屉，退出时恢复原抽屉状态。
- **单章流水线跟随与续写**：其他章节运行中显示“跟随运行章”；归档或 P8 定稿后自动切到下一章，并提供显式“下一章”按钮。

### Changed

- **切章先落盘**：有未保存修改时，切换章节前先保存；保存失败则取消切换并提示。
- **离开路由保护**：稿件台正文未保存时阻止离开并先尝试保存；保存失败或运行中不可编辑时明确提示。
- **保存反馈**：`Ctrl+S` 立即保存并给出成功 / 失败反馈；版本列表与 diff 读取失败不再把已落盘的草稿误报为保存失败。
- **运行态只读提示**：按章节生成、阶段任务、蓝图、夜航分别说明只读范围；其他章节运行期间本章仍可编辑保存。
- **操作互斥**：项目运行中禁用蓝图保存 / 重生成、快照、重开、豁免、修订接受与拒绝等写操作。
- **一次性评审参数**：`?review=1` 触发一次评审后从 URL 移除，刷新不会重复调用模型。
- **流水线操作锁**：项目运行中或归档抽查待处理时统一禁用阶段按钮；切换章节时清空上一章的备注与理由。

### Fixed

- 切换章节时丢失未保存草稿、或在保存失败后仍然跳章的问题。
- 流程运行中仍可编辑正文并触发保存失败的问题。
- 指挥台只显示本地蓝图状态、看不到主进程真实运行任务的问题。
- 归档后流水线仍停留在已归档章、需要手动找下一章的问题。
- 评分图缺少门槛线、章号与分数，无法判断章节是否达标的问题。
- 章卡表缺少当前章时，章节下拉无法回到当前章的问题。
- 刷新带 `?review=1` 的页面会反复发起评审的问题。

### Tests

- 新增 E2E：指挥台后台运行条与跟随、评分图门槛与跳章、稿件台保存 / 切章 / 专注模式、归档后自动切章。
- E2E fixture 支持设置流水线阶段、持久化草稿保存结果。
- 更新指挥台与稿件台视觉基线。
- 测试基线：**555 个 Vitest / 70 文件**；**68 个 Chromium E2E**（55 交互 + 13 视觉）；真实 Electron 4 个（22 张页面基线）；覆盖率语句 95.89% / 分支 89.25% / 函数 97.40% / 行 97.00%。

## [0.1.15] - 2026-12-08

### Added

- **轨迹模型调用检查器**：请求 / 响应 / 上下文 / 事件流 / 原始 JSON 五页签；完整 system/user 消息、模型参数、purpose、推理、usage、错误、requestHash、responseHash。
- **Run 聚合**：`TraceRunSummary` 增加 projectId、durationMs、tokensIn/Out、cacheHit、cost；列表与顶部聚合展示耗时、token、成本与成功/失败。
- **trace.detail 契约**：`TraceRunDetail` 一次返回 run 摘要、请求快照、响应快照和事件流。
- **筛选与类型**：状态、模型/全部/引擎、Agent、章节、关键词；Run 标记模型 / 门控 / 归档，默认优先模型调用。
- **上下文可视化**：context_meta.v2 预算条、included/dropped/truncated、源文件回源。
- **复制与报告**：请求/响应/事件/run JSON 可复制；Markdown 报告包含完整输入、输出、usage 与错误。

### Changed

- **记录增强**：模型调用写入 purpose、finishReason、usage（reasoning/cached）与 cache hit tokens；中止调用标记 `aborted` + `INK_RUN_CANCELLED`。
- **默认选中**：轨迹台优先选中模型 run，不再默认落在最新的 P9 事务 run。
- **示例轨迹**：内置示例项目与 Electron seed 补上 context_meta、usage、推理与 finishReason。

### Fixed

- 轨迹台看不到模型真实输入/输出、只能手工拼事件 JSON 的问题。
- run 列表缺少 token、成本、耗时与运行类型的问题。
- 历史 run 没有请求时详情空白、默认页签错误的问题。
- 错误 run 没有可读错误摘要的问题。
- 中止 run 与普通失败混淆的问题。

### Tests

- 新增 `TraceService.detail` 请求/响应/usage/context/hash 测试。
- 新增 E2E：轨迹请求/响应/上下文/事件/原始 JSON、状态与关键词筛选。
- 真实 Electron trace 页面新增请求、响应、context_meta 断言。
- 真实 `deepseek-flash` P3 轨迹核对：1968 输入 / 5599 输出 token、5812 字推理、9 个上下文块。
- 测试基线：**555 个 Vitest / 70 文件**；**64 个 Chromium E2E**（51 交互 + 13 视觉）；真实 Electron 4 个（22 张页面基线）；覆盖率语句 95.89% / 分支 89.25% / 函数 97.40% / 行 97.00%。

## [0.1.14] - 2026-12-08

### Added

- **运行任务快照**：主进程通过 `runtime.snapshot` 暴露当前项目任务（取消键、类型、章节、开始时间）；渲染进程启动/重载后恢复顶栏运行条、书架与切换器标记。
- **后台任务区**：项目切换器列出所有运行中的项目任务，可直接中止；夜航面板可识别本项目/其他项目的后台夜航。
- **跨章节草稿保存**：单章生成/阶段任务只锁本章，其他章节仍可保存草稿；夜航/蓝图仍锁全书。

### Changed

- **运行状态判定**：`sync.isBusy` 合并主进程快照与 pipeline 事件；稿件台、阶段按钮、自动保存与 P3/P5 落盘统一使用。
- **稿件台只读边界**：按当前任务章节判断编辑器只读，不再整本书一律只读。
- **渲染层发送隔离**：模型活动、数据变更、流水线进度与夜航进度统一走安全发送，窗口销毁或发送失败不会反向中断落盘。
- **项目切换器任务取消**：中止按钮直接使用快照里的操作键，重载后仍可用。

### Fixed

- 修复 `pipelineSubmit` 校验失败时可能误释放已有阶段锁。
- 修复窗口重载后看不到后台章节生成/夜航、无法取消的问题。
- 修复单章生成时其他章节自动保存被项目锁误拒绝。
- 修复夜航面板在重载后允许再次点击开始、但主进程拒绝的问题。
- 修复稿件台在后台任务期间仍允许编辑并触发保存失败的问题。

### Tests

- 新增运行锁元数据、跨章节草稿判定、IPC 快照参数校验。
- 新增 E2E：重载恢复章节任务、恢复夜航任务、任务区中止、1024 宽度不溢出（沿用）。
- 真实 DeepSeek `deepseek-flash` 回归：目录 / 非流式 / 流式连通；单项目真实 P0–P9 归档 110.5 分；双项目并行归档 114.5 / 117.5 分，最大并发 2；P3 阶段取消后锁释放且草稿可保存。
- 测试基线：**552 个 Vitest / 70 文件**；**62 个 Chromium E2E**（49 交互 + 13 视觉）；真实 Electron 4 个（22 张页面基线）；覆盖率语句 95.82% / 分支 89.05% / 函数 97.37% / 行 96.96%。

## [0.1.13] - 2026-12-08

### Added

- **顶栏项目切换器**：任意项目页可直接切换；显示当前项目、题材/平台、后台运行数量；支持搜索、置顶/运行/当前标记；快捷键 `Ctrl+Shift+P`。
- **命令面板项目切换**：命令面板列出全部项目，可直接跳到目标项目指挥台。
- **书架置顶与最近打开**：星标置顶、最近打开排序、最近打开徽标、后台运行徽标；置顶与最近记录按安装实例持久化，项目删除后自动清理。
- **项目摘要增强**：`ProjectSummary` 增加可选 `author`、`tags`、`health`；书架可显示作者、标签与按项目门槛计算的真实健康度。
- **跨项目日预算**：每日预算按全部登记项目当天 `cost_ledger` 合计，并在每次模型调用前复核。
- **后台夜航跨项目提示**：标题栏显示夜航所属项目；切换项目后夜航面板可回到运行项目或中止后台任务。

### Changed

- **项目级写锁**：章节生成、人工阶段、蓝图与夜航从全局互斥改为按 `projectId` 互斥；A 书运行时 B 书仍可保存、生成与夜航。插件安装/导出全部仍要求全局无运行任务。
- **项目切换页面隔离**：指挥台、章卡表、设定集、质量台、轨迹台、稿件台监听项目变化并重载；稿件台切书前把未保存草稿写回原项目。
- **数据刷新按项目过滤**：`useDataRefresh` 使用项目级版本号，后台项目事件不再触发当前项目反复重取。
- **严格 activeProject**：不再回退到列表第一本；项目详情请求带令牌，避免快速切换时旧响应覆盖新项目。
- **夜间运行状态**：记录夜航所属项目，避免切书后中止错项目。

### Fixed

- 删除活动项目后 `activeId` 与 localStorage 不一致。
- 项目列表重复路径、同路径删除后重建时旧 `projectId` 误命中新库。
- 书架筛选无结果时误显示“书架还是空的”。
- 切换项目后稿件台、质量台、轨迹台等页面可能残留上一项目数据。
- 项目切换期间详情/质量/轨迹请求乱序覆盖。

### Tests

- 新增项目锁互斥/并行测试、跨项目日成本聚合、书架去重、同路径重建旧 ID 失效测试。
- 新增 E2E：稿件台切书刷新正文、指挥台保留区块、命令面板切项目、置顶/最近打开、筛选空态、后台运行标识、1024 宽度布局。
- 真实 Electron 新增第二本书创建 → 切换器进入 → 切回 → 删除。
- 测试基线：**551 个 Vitest / 70 文件**；**60 个 Chromium E2E**（47 交互 + 13 视觉）；真实 Electron 4 个（22 张页面基线）；覆盖率语句 95.82% / 分支 89.05% / 函数 97.37% / 行 96.96%。

## [0.1.12] - 2026-12-07

### Added

- **开书创作档案**：新增作者笔名、作品标签、目标读者、更新节奏、一句话 premise、核心卖点、主线目标、对标作品、创作禁忌、叙事视角、补充说明；写入 `project.meta_json` 并随项目复制。
- **项目详情创作档案**：设置页“项目与预算”新增创作档案面板，可回读作者、标签、受众、POV、主线、对标、禁忌、补充说明。
- **蓝图输入增强**：创作档案参与蓝图提示的目标读者、叙事视角、标签、对标作品、创作禁忌与补充说明；指挥台重生成蓝图自动复用。
- **数据库迁移 v2**：新增 `0002_project_meta.sql`，`project` 表增加 `meta_json`；旧库自动升级，旧项目行默认空档案。

### Changed

- **开书向导布局**：从 720px 单列限制改为整宽双栏工作台；左侧分区表单，右侧实时项目预览，适配主舞台并保留页面边距。
- **步骤重排**：基础信息 → 故事定位 → 文风层（G-A）→ 蓝图偏好 → 预算与确认；上一步/下一步移到页头常驻。
- **字段布局**：书名/作者/题材/平台/受众/节奏双列，标签与目录整行；故事定位与蓝图偏好使用双列网格。

### Tests

- 新增项目创作档案落库、去重、字段收敛、详情回读与复制继承测试。
- 新增数据库 v2 迁移测试：`user_version=2`、`meta_json` 列存在。
- 新增蓝图提示测试：目标读者、POV、标签、对标、禁忌、补充说明进入提示。
- 新增 E2E：开书面板铺满主舞台、双栏布局、作者/前提实时预览。
- 测试基线：**548 个 Vitest / 69 文件**；**53 个 Chromium E2E**（41 交互 + 12 视觉）；真实 Electron 4 个（22 张页面基线）；覆盖率语句 95.89% / 分支 89.09% / 函数 97.36% / 行 96.96%。

## [0.1.11] - 2026-12-07

### Changed

- **插件页面统一入口**：侧边栏不再把每个 `stage.views` 贡献点渲染为独立菜单，改为固定「插件视图」入口；插件页内保留“已注册视图”导航，所有插件页面从这里进入。
- **插件页空态**：当前项目没有可用插件视图时显示专用空态，而不是误报“视图已下线”。
- **入口高亮**：任意插件页面（含 `/p/:projectId/plugin/:pluginId/:viewId` 旧深链）都会点亮固定「插件视图」菜单。
- **命令面板**：新增“打开插件视图”，与侧边栏入口一致。

### Removed

- **侧边栏插件菜单**：不再渲染 `stage.views` 动态一级入口，也不再渲染 `sidebar.sections` 插槽。插件页面统一走 `stage.views` + 固定「插件视图」。
- 插件清单格式与权限模型不变；已有 `stage.views` 插件无需修改。

### Tests

- 更新侧边栏/插件视图测试：固定入口、页内导航切换、插件禁用后的下线态、风格切换后的页内导航同步。
- 测试基线：**545 个 Vitest / 69 文件**；**52 个 Chromium E2E**（40 交互 + 12 视觉）；真实 Electron 4 个（22 张页面基线）；覆盖率语句 95.97% / 分支 89.10% / 函数 97.43% / 行 97.03%。

## [0.1.10] - 2026-12-07

### Changed

- **模型设置四区重构**：连接与认证、角色与模型、请求与容错、模型目录；Provider 预设、认证头、请求策略、角色上限与能力覆盖各自分区。
- **认证与请求扩展**：`auth` 支持 Bearer / api-key / x-api-key / none / custom；`headers` 支持自定义请求头；本地 Ollama / LM Studio / vLLM 可无 Key 使用；新增 `request` 超时与重试策略。
- **请求韧性层**：Provider 统一执行连接/响应头超时、指数退避、429 Retry-After 与瞬时错误重试；流式正文不因请求超时被截断。
- **测试连接不保存**：`llm.test(request?)` / `llm.probe(request?)` 接受当前草稿配置与临时 Key，测试不写设置；返回目录、非流式、流式三段耗时。
- **模型能力覆盖**：`LlmModelOverride` 可补全任意模型的上下文、输出、思考、工具、JSON、推理强度与价格；优先于实时目录/本地模型表。
- **无认证端点**：`auth.scheme = none` 时无需 API Key，`llm.status.configured` 为 true；夜航与开书向导使用模型配置状态而不是密钥状态。

### Fixed

- **模型请求永久悬挂**：此前 Provider fetch 没有超时与重试；网络抖动、429、5xx 会直接让生成停住。现在按策略重试并给出明确错误。
- **测试连接副作用**：旧“测试连接/刷新目录”会先保存全部设置（包括项目预算与外观）；现在只测试当前草稿，不落盘。
- **网关认证不兼容**：Azure `api-key`、自建 `x-api-key`、无认证本地端点此前无法配置；现在通过认证方式 + 头名/前缀覆盖。
- **模型能力不可补全**：目录缺少元数据的本地/自定义模型此前只能使用 64K/8K 保守默认；现在可在设置页覆盖。
- **测试结果不可诊断**：连接失败只显示一条错误；现在区分目录、非流式与流式阶段及耗时。

### Tests

- 新增 Provider 韧性测试：5xx 重试、401 不重试、429 Retry-After、超时、网络错误、外部中止、响应体取消失败、自定义认证与无认证。
- 新增 LLM 配置测试：认证/请求头/请求策略/模型覆盖 round-trip、非法头与重复覆盖拒绝、模型覆盖合并、无 Key 配置判定。
- 新增 Chromium E2E：模型设置四区、预设卡片、测试连接三段结果、本地无认证预设、能力覆盖弹窗。
- 测试基线：**545 个 Vitest / 69 文件**；**51 个 Chromium E2E**（39 交互 + 12 视觉）；真实 Electron 4 个（22 张页面基线）；覆盖率语句 95.97% / 分支 89.10% / 函数 97.43% / 行 97.03%。

## [0.1.9] - 2026-12-07

### Changed

- **阶段产物绑定正文快照**：P6/P7/P8/P9 提交前校验 `review.subjectHash` 与当前正文；P5 修订后旧 P4 评审不能继续推进，错误直接要求重新评审 P4。
- **P7 账本 delta 绑定正文**：`ledger/chNNN.delta.yaml` 写入 `subjectHash`，`gateArtifacts` 使用 delta 自身 hash；旧正文的账本产物无法通过 P7。
- **幂等提交绑定正文 hash**：`submitStage` 的 `idemKey` caller 加入正文 hash；正文变化后重放同一 key 不会返回旧门控回执。
- **取消状态独立**：新增 `cancelled` 阶段状态，协作式中止与强制中止不再误报 `passed` / `failed`，并继续触发页面失效刷新。
- **阶段事件全量失效**：P2/P6/P7 也触发数据刷新；pipeline scope 扩展到正文、大纲、世界书、成本与轨迹，夜航中页面实时更新。
- **插件崩溃实时上报**：`InkKernel` / `PluginLoader` / `SandboxRuntime` 新增 `onPluginStatus`；崩溃或致命错误会更新插件台状态、写入 `crash` 审计并广播刷新。
- **沙箱权限 RPC 超时**：权限请求 15 秒超时；插件卸载时拒绝所有挂起请求，避免工具调用永久悬挂。
- **插件包边界**：市场 `localPath` 必须位于允许根目录内；插件包解压后总大小限制 200MB。

### Fixed

- **P5 无改动仍消耗轮次**：逐段接受后正文未变化时，不写 revision、不增加修订轮次、不推进 P5。
- **沙箱 stdout 背压**：持续消费子进程 stdout，插件大量日志不再填满管道导致沙箱卡死。
- **风格切换主题残留**：项目风格变化后重新应用主题令牌，不再保留上一个项目的颜色。
- **风格直达页误报下线**：直达非当前风格页时渲染真实视图并提示“当前项目风格不匹配”，不再显示“视图已下线”。

### Tests

- 新增阶段测试：P5 修订后旧评审拒绝进入 P6/P7、P7 旧 delta 被拒、无改动修订不消耗轮次、幂等提交绑定正文 hash。
- 新增沙箱测试：stdout 背压不卡死、权限 RPC 超时/卸载拒绝、崩溃状态回调。
- 新增 Chromium E2E：直达非当前风格页的不匹配提示、切换风格后的主题/侧边栏/目标区间同步、取消事件按“已中止”展示。
- 测试基线：**530 个 Vitest / 68 文件**；**50 个 Chromium E2E**（38 交互 + 12 视觉）；真实 Electron 4 个（22 张页面基线）；覆盖率语句 95.94% / 分支 89.07% / 函数 97.41% / 行 97.00%。

## [0.1.8] - 2026-12-07

### Changed

- **8 个风格包全部成为内置插件**：新增热血玄幻、甜宠言情、古风雅致、都市现实、硬科幻、武侠古典、轻喜日常 7 个插件；每个插件都注册自己的质量列、逐章风格页与主题令牌，冷硬悬疑插件同步精简为只声明 `stylePack`。
- **风格包单一真相源**：新增 `WorkspaceService.styleProfile()` / `styleTargets()`，运行时从 `resources/styles/<id>.yaml` 读取目标区间；新增 `style.profile` IPC 与渲染 API；`STYLE_TARGETS` 仅作为无资源场景回退。
- **风格插件互斥展示**：`contributionAppliesToStyle()` 统一过滤侧边栏、质量列与主题令牌；只有当前项目 `stylePack` 对应的风格插件可见，直接打开其它风格页会提示不匹配。
- **风格页数据来源**：`StyleProfileView` 从运行时画像读取 6 项目标与容差，不再由插件复制指标。
- **内置插件目录**：正式内置插件从 3 个增至 10 个（2 个核心 + 8 个风格包），`resources/plugin-registry.json` 同步 10 条。

### Fixed

- **稿件台实时正文回归**：流程运行中 `useDataRefresh` 不再因 `generating` / `sync.isBusy` 直接跳过；P3 初稿、P5 修订落盘后会立即刷新当前章正文，不再等流程结束或阻断。
- **P5 广播缺失**：主进程阶段完成广播补齐 `P5`，修订文本可实时到达稿件台。
- **风格目标漂移**：运行时 YAML、核心检测回退、插件 UI 不再各维护一份指标；修改 `resources/styles/*.yaml` 会影响实际 PG-14/R-S 判定。
- **风格插件主题串色**：8 个风格主题按项目 `stylePack` 只应用一个，不再由最后注册的插件覆盖全局。

### Tests

- 新增 `tests/engine/style-profile.spec.ts`：8 个 YAML 画像加载、R-S 映射、运行时目标覆盖回退值。
- 新增 `tests/renderer/plugins.spec.ts`：风格包贡献点按项目风格互斥。
- 新增内置插件测试：8 个风格插件都注册质量列、风格页与主题，容差来自清单。
- 新增 Chromium E2E：8 个风格插件卡片、当前风格页侧边栏、P3 落盘后稿件台实时正文。
- 测试基线：**524 个 Vitest / 68 文件**；**47 个 Chromium E2E**（35 交互 + 12 视觉）；真实 Electron 4 个（22 张页面基线）；覆盖率语句 96.04% / 分支 89.16% / 函数 97.48% / 行 97.12%。

## [0.1.7] - 2026-12-07

### Fixed

- **插件写权限绕过**：`fs.write` 不再只检查字符串前缀。`$project/**`、`**/*`、`foo/chapters/**`、`{chapters,ledger}/**` 等能匹配正文/账本目录的 glob 现在都会被拒绝；`$project/outline/**` 等正常范围保持可用。
- **幂等键串项目**：`submitStage` 的 `idemKey` 缓存现在校验 caller 是否为 `pipeline.submit:<projectId>:<stage>:<chapterNo>`；不同项目、阶段或章号使用同一个键时不会复用旧门控回执。
- **自动保存重复 revision**：正文内容与磁盘文件完全相同时，`saveDraft` 直接返回，不再重复写文件、追加 `revision`，也不会把已进入 P4+ 的章节无故退回 P3。
- **沙箱早退等待**：插件在 `ready` 前以退出码 0 结束此前会空等启动超时；现在任何退出码都立即标记 failed。
- **示例权限**：两个导出器示例从 `$project/**` 写权限收敛为 `$project/exports/**`，与新写保护规则一致。

### Tests

- 新增权限测试：宽泛写 glob、路径段变体、导出目录与插件目录的正反例。
- 新增流水线测试：相同正文重复保存不追加 revision、不回退阶段；`idemKey` caller 包含项目 ID。
- 新增沙箱测试：`ready` 前 `process.exit(0)` 在 2 秒内失败。
- 测试基线：**520 个 Vitest / 66 文件**；**45 个 Chromium E2E**（33 交互 + 12 视觉）；真实 Electron 4 个（22 张页面基线）；覆盖率语句 96.06% / 分支 89.18% / 函数 97.47% / 行 97.14%。

## [0.1.6] - 2026-12-07

### Fixed

- **插件沙箱崩溃残留**：沙箱退出或发送 `fatal` 时，立即移除该插件注册的工具、门控、Agent、阶段与 UI 贡献点，并拒绝所有挂起调用；不再留下指向死进程的幽灵工具，也不用等 5 秒调用超时。
- **贡献点注册竞态**：沙箱子进程在 `ready` 后、贡献点注册前退出时，宿主拒绝注册并回收运行时，避免注册到已死进程。
- **插件门控损坏数据**：`externalGates` 的 `rules` 非数组、规则为空、`platforms` / `flags` 类型错误时只产生 `INK_RULEPACK_INVALID` advisory，不再让整次门控求值抛异常，避免第三方插件数据拖垮主链。
- **阶段写入竞态**：蓝图生成纳入统一“章节操作空闲”检查；章节阶段运行期间禁止自动保存草稿，避免自动保存与评审/修订/归档读取的正文快照互相覆盖。
- **归档完整性**：归档前重新计算磁盘正文 hash，并与数据库索引、评审 `subjectHash` 双重比对；外部手改正文但未保存/重评时拒绝归档，不再依赖旧索引 hash。
- **草稿半写**：正文章节保存改为临时文件 + rename；自动保存崩溃不会留下半章文件。
- **恢复失败不可见**：`recoverAll` 恢复异常会把 `state/recovery.json` 落盘，UI 可展示人工复核横幅，而不是只写启动日志。
- **沙箱卸载延迟**：子进程已退出或已断开时，`dispose()` 不再空等 5 秒退出事件；崩溃插件重载/禁用更快。

### Tests

- 新增沙箱测试：运行中崩溃后贡献点清零、旧工具调用立即拒绝、注册前退出保护；`fatal` 消息拒绝挂起调用；未授权 UI / stderr 不阻塞启动。
- 新增插件门控损坏数据形状测试；归档前外部改动正文被拒绝；恢复失败落盘断言。
- 测试基线：**518 个 Vitest / 66 文件**；**45 个 Chromium E2E**（33 交互 + 12 视觉）；真实 Electron 4 个（22 张页面基线）；覆盖率语句 96.05% / 分支 89.15% / 函数 97.47% / 行 97.13%。

## [0.1.5] - 2026-12-07

### Changed

- **网文门控包 0.2.0**：按 `plugin.yaml` 的 `config.defaults.platforms` 生成平台作用域，支持 `extraWords` 安全转义追加；门控规则新增 `platforms` 过滤，非目标平台自动跳过；质量列与一级视图展示平台范围、配置来源与额外词数；平台合规页从只看 R-X-01 扩展为 R-X-01..09，并列出逐码命中数。
- **连续性审计 0.2.0**：新增 `stage.views` 连续性仪表盘，按章展示 R-C-01..12、SEM-01..05 与 PG-06 命中、锁定设定清单、活跃/逾期伏笔；Agent 预算由插件清单 `maxCallsPerChapter` / `maxTokensPerChapter` / `temperature` 驱动，不再写死。
- **冷硬悬疑风格包 0.2.0**：新增质量台“风格偏差”列与 `stage.views` 风格仪表盘，展示 R-S-01..08 逐章偏差、6 项目标区间、风格包 ID 与容差；主题令牌保持不变。
- **内置插件版本**：三个内置插件统一升至 `0.2.0`，`resources/plugin-registry.json` 同步；`package.json` 与 `plugin.yaml` 版本由 `check:contract` 强制一致。
- **插件清单配置真正生效**：主进程装载沙箱插件时传入 `manifest.config.defaults`；此前内置插件的 `config` 只存在于 YAML，沙箱永远拿到 `undefined`。
- **权限最小化**：移除网文包未使用的 `fs.read`、连续性审计未使用的 `db.read`、风格包未使用的 `fs.read`；安装时不再触发无意义授权。
- **类型与契约**：`tsconfig.json` 纳入 `plugins/**/*.ts`，内置插件源码进入类型检查；`check:contract` 增加版本一致性校验。

### Fixed

- **平台门控误作用**：插件声明式门控新增 `platforms` 作用域；未声明时保持全平台，声明后只在匹配项目平台求值。
- **内置插件“只注册不工作”**：连续性审计与风格包此前只有静态质量列/页签，现在有真实逐章数据页；网文包的平台范围与额外词表也不再是死配置。
- **插件配置死字段**：移除网文包与连续性审计中与实际逻辑不一致的旧默认值（`minScore/stylePack/strict`、`everyNChapters/strictCross`），改为当前实现真正消费的字段。

### Tests

- 新增 `tests/plugins/builtins.spec.ts`：验证网文包平台作用域/词表转义/配置来源、连续性 Agent 预算、风格包目标区间与容差。
- 新增插件门控平台作用域单测与 ReDoS 防护回归。
- 新增 Chromium E2E：连续性审计页、风格页；平台合规页增加平台范围与配置来源断言；插件详情权限收敛为 UI 插槽。
- Electron 页面基线增至 **22 张**，新增连续性审计页与风格页截图；禁用网文包时断言其它内置插件贡献点仍保留。
- 测试基线：**514 个 Vitest / 66 文件**；**45 个 Chromium E2E**（33 交互 + 12 视觉）；真实 Electron 4 个；覆盖率语句 96.14% / 分支 89.22% / 函数 97.38% / 行 97.18%。

## [0.1.4] - 2026-12-07

### Changed

- **插件台升级为生态工作台**：新增健康摘要（运行中 / 装载失败 / 已禁用 / 同名副本 / 市场更新）、已安装搜索与来源筛选、市场搜索与分类筛选、“仅看可安装 / 可更新”、刷新市场、更新按钮与校验状态。
- **权限与贡献点可读化**：插件详情从原始 JSON 升级为作者 / 许可证 / 分类 / 宿主版本 / 校验状态 / 权限中文解释 / 贡献点清单；原始 JSON 保留在折叠区。
- **插件市场元数据**：市场索引支持 `category`、`tags`、`homepage`、`repository`、`changelog`、`featured`、`downloads`、`publishedAt`；内置目录补齐三类插件说明。
- **插件清单元数据**：`plugin.yaml` 新增可选 `description` / `category` / `tags` / `homepage` / `repository`，用于插件台展示；不改变既有必填字段与权限模型。
- **版本**：`0.1.4` 补丁版本，聚焦插件核心与生态运营；数据 schema、规则包版本与项目格式未变化。

### Fixed

- **升级后仍执行旧版本**：同一 id 的插件升级安装后，运行时现在会检测版本变化并卸载重载；同版本重装也会强制重载，不再需要重启应用。
- **同名覆盖不回退**：agent / stage 贡献点改为覆盖栈；覆盖者被禁用或卸载后，自动回退到前一个仍存活的贡献点，而不是直接删除整个条目。
- **多版本目录选错**：同一插件存在多个 `id@version` 目录时，插件台与运行时按 semver 选最高版本；安装成功后清理旧版本目录，避免降级误选。
- **安装非原子**：安装改为先复制到 `.staging` 并再次校验 checksum，再原子 rename 到目标目录；同版本覆盖时旧目录先备份，失败自动恢复；启动时清理 staging 并恢复中断安装的备份。
- **市场安装后 SDK 无法执行**：安装到用户目录的插件会把 TypeScript 版 SDK 复制进 `node_modules`，Node 24 类型剥离拒绝执行；SDK 现在提供纯 JS 运行时入口，`exports` 对运行时指向 JS、对类型检查指向 TS，真实市场安装后插件可 `active` 装载。
- **市场索引卡死**：市场索引请求增加 5 秒超时，超时后回退内置官方目录；插件包下载增加 30 秒超时与 50MB 上限。
- **插件门控 ReDoS**：插件声明式门控拒绝超过 500 字符或包含嵌套量词 / 交替组量词的正则，发现时以 `INK_RULEPACK_INVALID` advisory 跳过，避免第三方规则冻结主进程。
- **旧视图链接串页**：插件页 `viewId` 必须精确匹配；插件被禁用、视图未注册或链接拼错时显示“视图已下线”，不再回退到第一个 `stage.views` 页面。
- **生命周期审计语义**：运行时装载失败记录为 `load-failed`，新增 `reload` 动作；插件台可对失败插件直接重载，无需重启应用。

### Tests

- 新增 Chromium E2E：插件市场搜索/分类/更新、插件详情权限解释、插件重载日志、旧视图链接下线态。
- Electron 工作流新增 `plugins.reload` 断言：重载后插件仍 `active`，`stage.views` 贡献点恢复。
- 新增单测：版本比较、覆盖栈回退、市场元数据与超时、清单元数据、插件门控 ReDoS 防护、`plugins.reload` IPC 校验。
- 重新生成 Chromium 与 Electron 截图基线，覆盖插件台、插件详情与侧栏版本号变化。
- 测试基线：**510 个 Vitest / 65 文件**；**43 个 Chromium E2E**（31 交互 + 12 视觉）；真实 Electron 4 个；覆盖率语句 96.14% / 分支 89.21% / 函数 97.38% / 行 97.18%。

## [0.1.3] - 2026-12-07

### Fixed

- **插件禁用后入口残留**：插件启停事件现在会强制刷新贡献点；如果此时已有旧请求在飞，会等旧请求结束后再拉一次，避免复用“禁用前”的侧边栏快照。
- **插件页面下线兜底**：插件被禁用、卸载或未装载时，`stage.views` 一级页面显示“视图已下线”，明确说明入口已移除，并提供“返回指挥台 / 打开插件台”；不再渲染半空的插件视图。
- **渲染侧竞态**：`pluginStore.refresh()` 增加 `force` 与排队刷新，插件台启停、`ink:plugins:*` 数据广播、侧边栏贡献点刷新不再互相吞掉。

### Tests

- 新增 Chromium E2E：禁用插件后侧边栏入口消失、直达旧链接显示“视图已下线”。
- Electron 工作流新增断言：插件禁用时 `quality.column` 与 `stage.views` 贡献点均为 0，重新启用后恢复。
- 测试基线：505 个 Vitest / 65 文件；39 个 Chromium E2E（27 交互 + 12 视觉）；真实 Electron 4 个；覆盖率语句 96.10% / 分支 89.27% / 函数 97.09% / 行 97.11%。

## [0.1.2] - 2026-12-07

### Changed

- **设置页布局重做**：从密集的自适应卡片墙改为“左侧分区导航 + 右侧分区内容”。新增模型与密钥、项目与预算、外观与扩展、数据与诊断四个分区；模型面板改为双列字段布局，上下文/输出上限、思考与模型能力表占满整行，设置项不再被挤成高低不一的窄卡片。
- **平台合规视图升级**：原先只展示插件声明键值的占位页，改为真实逐章仪表盘。展示最近 60 章的 `XG-webnovel-platform` 检查结果、命中章节/条数、R-X-01 平台禁词、章节状态与评分，并提供“打开稿件台”入口；同时说明它与质量台“平台合规”列、投稿包 SC-07 的区别。
- **菜单命名**：插件贡献的一级视图从“平台合规视图”改为“平台合规”，描述明确为网文平台禁词与 P3/P5 适用范围。

### Fixed

- 修复设置页模型面板在宽屏下只占一列、多个短面板被拉出大量空白的问题。
- 修复设置页在 1024 / 1440 / 1920 下缺少统一分区导航、长页面难以定位的问题。
- 修复平台合规页只显示 `gate/appliesTo/severity` 原始键值、无法看到真实章节命中与处理入口的问题。

### Tests

- 新增设置页分区导航 E2E、平台合规视图逐章结果 E2E；Chromium E2E 从 36 增至 38。
- 重新生成设置页 Chromium 与 Electron 截图基线。
- 测试基线：505 个 Vitest / 65 文件；38 个 Chromium E2E；真实 Electron 4 个；覆盖率语句 96.10% / 分支 89.27% / 函数 97.09% / 行 97.11%。

## [0.1.1] - 2026-12-07

### Changed

- **正文零 Markdown 标签**：章节正文不再允许出现 Markdown 标记；生成、修订与导入统一经过 `sanitizeGeneratedMarkdown`，标题、强调、列表、引用、代码、链接、图片、表格、HTML 与分割线全部降级为纯文本，仅保留系统生成的单行章节标题 `# 第N章 标题`。
- **转场统一为 `……`**：Markdown 分割线 `***` / `---` / `___` / `* * *` 在清洗时转成单独一行 `……`；提示词要求模型只用 `……` 转场；PG-03 与 R-P-02 识别 `……`，旧稿分割线仍可识别但会被 R-F-01 标记为 Markdown 残留。
- **导入稿清洗**：`importChapters` 对导入正文执行同一套清洗，旧 Markdown 稿导入后不会把 `**`、`***`、`##`、列表、引用、链接、表格等带进新项目。
- **R-F-01 扩展**：机检从强调/列表/代码围栏扩展到标题、引用、有序列表、链接、图片、表格与 `***`/`---`/`___` 分割线；系统章节标题行不误报。
- **版本**：`0.1.1` 补丁版本，聚焦正文格式纪律，不改变数据 schema 与规则包版本。
- **测试基线**：505 个 Vitest / 65 文件；36 个 Chromium E2E；真实 Electron 4 个；覆盖率语句 96.10% / 分支 89.27% / 函数 97.09% / 行 97.11%。

### Fixed

- 修复模型把 Markdown 分割线当转场导致正文残留 Markdown 的问题。
- 修复导入既有 Markdown 稿时正文标签未清洗的问题。
- 修复 `v0.1.0` Release 说明中的 Linux 资产名笔误（`x86_64.AppImage` / `amd64.deb`）。

## [0.1.0] - 2026-12-07

### Changed

- 版本基线保持 **0.1.0**；本版为第一个正式发行版，tag、GitHub Release 与三平台安装包由 CI 统一发布。

### Fixed

- **实时数据总线**：新增 `ink:data:changed` 广播与渲染层 scope 失效刷新，修复“正在写第 7 章，侧栏/指挥台/质量台分别显示 4/5/6 章”的跨页面快照不一致；书架、项目详情、质量行、章卡、设定集、成本、轨迹、检查点、插件与设置统一在写操作后刷新，阶段运行中 5 秒兜底轮询。
- **P0–P9 实时阶段反馈**：新增 `ink:pipeline:progress` 结构化事件（阶段、`running/passed/failed`、自动修订尝试序号），驱动顶部全局状态条、单章流水线灯带、页脚阶段轨与稿件台活动面板；补齐 `P5 → P6`、`P5 → P3` 迁移，修订后可正常进入 P6。
- **运行中章节优先**：底部栏/门控灯带不再取当前路由的旧章，而是优先取正在生成的章节；稿件台在当前章归档、下一章开写时自动跟随，存在未保存正文时不强制跳转。
- **自动修订轮数可配**：新增 `autoReviseRounds`（0–5），整章生成与夜航按“轮数 + 1 次尝试”执行；人工 P5 修订仍保留 3 轮硬上限。新增夜航轮数单测。
- **可选无人值守**：新增 `unattendedMode`，开启后自动通过 G-B 蓝图确认与 G-C 归档抽查；默认关闭，闸门失败仍会停止，不会无限重试。
- **全局写锁**：整章生成、人工阶段、夜航、蓝图运行期间，所有写 IPC 统一锁定并返回 `INK_PIPE_ALREADY_RUNNING`；稿件台正文只读、阶段按钮禁用，标准操作区置灰，只放行中止按钮。人工阶段模型调用接入流式活动事件，不再显示“正文 0 字 / 思考 0 字”。
- **机检误报修复**：场景分隔同时接受 `***` 与 Markdown `---`；已销毁物品被“没有/不见/已销毁”等否定句提及时不再触发 R-C-07 复活误报。
- **摘要卡结构容错**：真实模型偶发把 `handoff` 嵌进 `summary`，导致 P8 明明生成了完整摘要却被判“缺 summary/handoff”；解析器现在只在结构可安全还原时把嵌套 `handoff` 提升到顶层，并在摘要提示词中明确 `handoff` 必须与 `summary` 同级，不补造任何缺失字段。
- **夜航门控修复回路**：PG-03 场景分隔同时接受 `***`、`---`、`___` 与 `* * *`；自动修订上下文现在注入上一轮确定性门控阻断（如“场景数不足 2”），不再只带评审 issue；夜航暂停会写明章号、分数与阻断数，不再显示 `unknown`；夜航跨章预算改为整夜上限，第 2 章不再被第 1 章已花成本挤爆，预占失败也会留下可读原因。
- **INV-TX 追溯语义**：八类账本聚合文件与 `state/ledger.yaml` 会被后续章节合法更新，归档追溯不再把当前文件 hash 与历史 manifest 直接比较；章节正文、章卡、评审、机检、摘要、交接与账本 delta 等不可变产物仍逐文件校验，事务 staging/readback 阶段保持逐文件校验。
- **渲染层事件健壮性**：模型活动、数据变更与阶段进度监听增加空值保护；夜航期间稿件台不再调用 `outline.plan` 写通道，避免被全局写锁拒绝后产生空 pageerror。
- **质量台评分趋势重做**：纵轴改为围绕真实分数动态取值，不再把 110–125 分挤在 0–150 坐标顶部；新增纵轴刻度、章节横轴、实际门槛虚线及标签、图例、图注与数据点悬停提示；趋势面板改为全宽。
- **协作式中止**：单章生成第一次点中止只登记请求，当前 P 阶段完成并落盘后在阶段边界停止；再次点击才强制中止。全局状态条与稿件台都提供中止入口；P9 归档开始后允许完成，避免半归档。
- **价格统一人民币**：模型价格、设置页与成本栏统一为人民币元/百万 tokens；DeepSeek 采用官方 2026-12 高峰价（flash 入 2 / 出 8 / 命中 0.04，v4-pro 入 9 / 出 27 / 命中 0.30，闲时减半），Provider 目录美元价按 1 USD = 7.2 CNY 折算；成本计算现在会使用缓存命中 token 与命中价。
- **插件包收敛**：应用只打包并加载 `plugins/` 下 3 个正式内置插件；20 个开发示例与 3 个市场示例移出运行/打包路径（市场示例移至 `examples/market-plugins/`），避免插件台被示例插件淹没。
- **动态输出预算与推理预算修复**：`computeModelBudget` 按阶段与产物规模计算可见输出（正文按目标字数、章卡按章数、评审/语义/摘要按正文长度、账本按实体数），并按 `reasoning_effort` 给推理地板（max=48K、xhigh=20K、high/default=12K、low=6K、minimal=4K）；总预算受模型 393,216 与 Agent 硬上限双重约束。修复 thinking=max 把 4,000/6,000 token 全部耗在推理上导致正文为空的阻断；Drafter/Outliner/Reviewer/Continuity/Showrunner/Worldsmith 硬上限同步放大，插件 `ink-agent-continuity` 不再用旧的 6,000 覆盖内置 48,000。
- **成本守卫后置**：模型调用前不再用 `max_tokens` 的保守预估值提前拦截，只在项目/操作预算**实际花超**或 Agent 本章 token 硬上限已用尽时阻断；真实流程优先，成本只做兜底。Agent YAML 的 `budget.maxTokensPerChapter` 现在由主链按实际 `tokens_out` 执行。
- **P5/P6 修订闭环**：修订任务书补齐标题、字数、`***` 场景分隔、段落上限、章卡钩子/节拍、锁定事实，并把 P6 语义失败项（含原文引文）带入下一轮修订；新增语义修复回归，第 3 章从 P6 阻断修复到 P8 定稿归档。
- **连续性误报修复**：R-C-03 只对 30 字以内、无句读的具体 locked 事实做逐字核对；长身份反转/设定说明交给语义校验，避免真实蓝图生成后 P6 永久假阳性。
- **全模块系统测试补全**：真实 `deepseek-v4-pro`（1M / 384K、stream、thinking、effort=max）全新项目完成蓝图 → 6 章卡 → 3 章归档（自动 / 夜航 / 人工含语义修复）；163 项断言覆盖 6 种导出、导入、bundle 恢复、回滚重归档、插件安装切换卸载、轨迹回放、10 个 UI 页面；44 次真实模型调用、118,454 输入 + 409,071 输出 tokens、成本 201 分、0 失败 run；渲染器控制台 0 错误。
- **项目复制与阶段 API**：复制项目现在同时复制 `plans/` 并重建章卡索引，副本不再丢失章卡；`pipeline.rollback` 返回新阶段与更新时间，和 `transition` 保持一致；新增 `INKCUBE_AUTOMATION=1` 自动化确认框，系统测试可真实走完插件权限/卸载。
- **真实 DeepSeek 项目链路修复**：真实 Key 下 2 章从开书蓝图 → P1 世界规则 → P3 初稿 → P4 评审 → P6 语义 → P7 账本 → P8 摘要 → P9 归档全流程跑通，16 个 run 的 `INV-TRACE` / `INV-SEQ` / `INV-TX` 全部通过，bundle 还原与 CLI 导出通过。
- **生成质量修复**：章卡目标字数改为跟随项目设置，初稿输出预算按目标字数收紧；提示词补齐硬字数、段落、场景、Markdown/标点/乱码约束；正文清理覆盖代码围栏、强调符、二级标题、列表、行尾双空格分段、`...`/`--` 与零宽字符。
- **机检与评分修复**：机检接入章卡、账本与上一章上下文，修复钩子/目标/节拍误报；机检维度 0 分不再被当作未评；PG-15 与跨阶段门控报告去重；评审阅读证明不可定位时用正文原段接地，issue 锚点不可定位时丢弃锚点而不是阻断整章。
- **连续性与账本修复**：R-C-05 只在精确时间且同章同人异地点时阻断，R-C-06 只比较可解析的数字/ISO 时间；第一人称主导章节不再误判 R-L-11 视角跳变；冲突词表补齐“不能/不敢/禁止”等常见阻力表达；伏笔状态回退按当前状态幂等处理，避免模型增量抽取把 `advanced` 写回 `planted`；世界规则不再把整段 detail 自动写成 `locked`。
- **模型输出健壮性**：新增 JSON 收尾解析，容忍尾逗号、截断数组/对象与未闭合字符串，避免单次模型输出格式抖动中止整条链路；语义检查失败引文无法定位时保留结论并丢弃不可核验证据，不再直接崩溃。
- **真实主链 projectId 解析修复**：成本守卫、轨迹写入与账本读取现在同时接受项目根目录和 `projectId`，修复真实模型第一次调用就把 UUID 当成目录并抛 `INK_PROJECT_NOT_FOUND` 的阻断问题；新增 Electron 本地兼容模型 P0–P9 生成归档回归。
- **阶段与门控快照一致性**：正文保存会清空旧评分/阻断并把阶段退回 P3；整章生成在每个阶段写入 `pipeline_state` 与 `gate_result`；归档事务统一标记 `done`，质量台/稿件台/阶段轨不再各自显示不同状态。
- **亮色主题与字号修复**：Naive UI 主题令牌跟随亮/暗模式与字号实时重建；正文基准字号接入 `--ink-font-scale`；系统 `prefers-reduced-motion` 始终生效；主题色 meta 同步切换。
- **导入与上下文修复**：导入稿的「第一章 / 第1章 / 楔子 / 番外」统一规范为机检认可的章节标题；摘要卡超预算裁剪兼容 `jsonBlock` 代码围栏，真实链路不再静默跳过字段裁剪。
- **长章与账本修复**：长文本 diff 自动退化到段落级，避免 5 万字章节阻塞渲染；八类账本写入 `ledger/*.yaml` 与 `state/ledger.yaml` 镜像；时间线增量按章/时间/摘要幂等，账本条目更新记录实际章节。
- **页面链路补全**：深链进入项目页前先加载书架并选中项目；命令面板支持方向键/回车；插件安装取消不再误报成功；示例插件在非开发模式明确禁用；生产模型调用会使用内置 Agent YAML 与插件注册同名的温度/输出上限；稿件台切换章节前先落盘上一章，避免 800ms 防抖保存串章。
- **插件沙箱环境收敛**：子进程只继承运行必需的环境变量，不再把宿主 `process.env` 中的 API Key / 代理凭据整体暴露给第三方插件。
- **弹框布局修复**：所有 `NModal` 卡片增加统一的上下安全边距与视口内最大高度；超高内容改为卡片内容区内部滚动，修复平台投稿包、蓝图编辑等弹框顶底贴边、内容被裁切的问题；Electron 页面测试新增弹框安全边距断言。

### Added

- **品牌与文档**：重写 README，加入 SVG 横幅、徽章、8 个能力图标与 6 张真实 Electron 界面截图；生成「墨方 / InkCube」应用图标（矢量源 + PNG/ICO/ICNS），接入 electron-builder、BrowserWindow、Linux 桌面入口与渲染进程 favicon。
- **真实工作台全链路补全**：书架排序/筛选/复制项目/删除回收区/示例项目《雾港档案》/真实 `createdAt` 与状态；项目详情、项目预算/门槛/字数设置；同一项目锁陈旧恢复；启动扫描 journal 并对 `partial` 写 `state/recovery.json` 与 UI 复核横幅。
- **真实导入 / 导出 / 投稿包入口**：书架选择 `.txt/.md` 预览章节边界并可新建或导入现有项目；Markdown / TXT / DOCX / EPUB 3 / `.inkproject` / 13 项投稿包全部可从 UI 真实导出；导出写入项目 `exports/` 并可打开所在目录。
- **真实稿件台**：标题/章卡 beats/目标字数/章节状态读取真实数据；issue 来自最新 `gate_result` 或 `review.yaml`，带锚点定位、豁免理由与机检/自评信息；历史 revision 可查看、载入或恢复；归档章后端强制只读，重开走 G-D 原因；拒绝 P5 建议写入审计理由；修订 3 轮硬闸；自动保存尊重设置。
- **真实门控与评分**：机检 5 维覆盖模型自评并写 `machine_score`；PG-08 读取真实修订轮次/前次分数；门控按规则书绑定阶段；单条豁免写 `state/exemptions.yaml`；`idemKey` 10 分钟过期；G-A 风格确认落 `state/style-gate.yaml`；G-B/G-C 硬闸保持。
- **真实轨迹**：每次模型调用写 `run` + `system/user/assistant/error`；阶段提交写 `gate`、归档写 `tx`；回放/分叉真实重发模型请求并生成新 runId；轨迹台可校验 INV-TRACE / INV-SEQ、查看完整 payload、导出 run 报告与诊断包。
- **八类账本 UI**：设定集展示实体、伏笔、时间线、势力、能力、物品、称谓、禁忌；实体可编辑，账本对账可逐章扫描。
- **真实质量台**：15 维雷达、最近 20 章趋势、全书均分、排序/筛选、自评/机检列、自评背离与“过线仍有阻断”异常章、当前章 issue、审稿报告与 13 项投稿包。
- **真实设置**：Provider/Key/预算/门槛/G-C/主题/字号/减少动效/语言/插件源/开发模式/备份保留份数持久化到 `settings.json`；切换开发模式重启插件运行时。
- **夜航修正**：从下一未完成章开始；项目剩余预算硬闸；自动修订最多 3 次；归档后同步 `pipeline_state=done`。
- **IPC 与打包**：全部 IPC 通道在主进程用 zod 校验（`INK_IPC_INVALID` / `INK_IPC_FORBIDDEN_CHANNEL`）；迁移目录支持 env / 打包 `resources/migrations`；electron-builder 补打包 `migrations/`。
- **上下文装配 v2**：`assembleContext` 按 brief → 章卡 → 上一章摘要/交接 → 世界规则 → 账本切片 → 原文引用装配，整块裁剪并写 `context_meta.v2`；轨迹台展示 included/dropped 块与回源文件；生成初稿时真实注入上一章摘要与账本，不再只看章卡。
- **G-B 蓝图就地编辑**：新增蓝图 detail/save IPC；指挥台可编辑人物、世界规则、卷结构、伏笔与 logline，保存后 digest 更新并重新等待确认；“保留修改重生成”会把已改条目作为不可改写约束交给模型，并合并新增条目。
- **账本人工纠正**：伏笔状态机强制 planted → advanced → paid，未回收可 abandoned，paid 必须填回收章；八类账本均可补录/纠正，写 `state/ledger-audit.jsonl` 与 `revision(kind=patch)`，稿件台历史版本不混入账本 patch。
- **模型能力与预算守卫**：设置页展示模型上下文/输出/工具/JSON/thinking/价格并支持真实 `/models` 探测；新增单章、每日、夜航预算上限与 `pause/warn` 策略；模型调用按实际已花预算与本章 Agent 实际 `tokens_out` 硬上限阻断，不再用 `max_tokens` 保守预估提前打断流程；打包携带 `config/` 模型价格表。
- **模型目录动态化**：四类 Provider 的可用模型统一来自实时 `GET /models`；OpenCode Go 解析 `limit`/`cost`/`reasoning.effort`，DeepSeek 解析 `context_window`/`max_output_tokens`/`effort.supported_levels`，Anthropic 解析 `max_input_tokens`/`max_tokens`/`capabilities.effort`/`thinking` 并自动翻页；目录缺字段才回退 `models.yaml`，本地配置只作为上下文/输出上限。设置页模型 ID 支持从目录联想，reasoning effort 选项按当前模型能力收窄，请求前再次裁剪。
- **DeepSeek 官方真实链路**：用真实 Key 验证 `deepseek-flash` / `deepseek-v4-pro` 的 OpenAI Chat、OpenAI Responses、Anthropic Messages 流式/非流式、思考开关与 low/high/max effort；真实目录为 1,048,576 上下文 / 393,216 输出。修复 OpenAI Chat 连 DeepSeek 时 `max_completion_tokens` 被忽略（可选 `max_tokens`）、Anthropic Base `/anthropic` 下模型目录 404（自动回退根 `/models`），并映射 Anthropic `output_tokens_details.thinking_tokens`。
- **第三方兼容与上限配置**：模型目录默认请求 `{baseUrl}/models`，404/405 时逐级去掉 `/v1`、`/anthropic`、`/openai` 等后缀回退父路径与根目录；设置页可显式填写模型目录 URL。OpenAI Chat 输出上限字段可选 `auto`/`max_tokens`/`max_completion_tokens`。执笔/评审模型可分别覆盖上下文与最大输出，覆盖值应用到 `assembleContext`、`max_tokens`/`max_output_tokens`、测试连接与轨迹回放，保存前校验 `maxOutput ≤ context`。
- **导出与视觉**：Markdown/DOCX 可选目录；Naive UI 全局中文 locale；真实 Electron 新增蓝图编辑、伏笔状态、账本纠正、模型能力表 4 张截图。
- **统一桌面布局规范**：改用与组件库兼容的 `@unocss/reset/tailwind-compat.css`，移除按钮背景覆盖补丁；主舞台统一使用 `--ink-layout-gutter`（24/20/16px）与 `scrollbar-gutter: stable both-edges`，页面不再各写 `max-width`；所有 `auto-fill` 栅格使用 `minmax(min(100%, Npx), 1fr)`；底栏固定 92px 并支持 1080/900 两档堆叠；路由切换自动回顶。Electron 主链路在 1024 / 1440 / 1920 三种宽度逐页断言文档、主舞台、页面、底栏无横向/纵向溢出，且左右至少 16px、底栏至少 8px 安全边距。
- **链路真实性整改**：修复 `pipelineArchive` IPC 校验把第 2 个 `chapterNo` 判为非法导致指挥台“归档并结束”不可用；归档/恢复事务补齐章节、`archive_digest`、`revision` 与 `pipeline_state=done`；文件 readback 移到 DB 提交前，DB readback 放入同一事务；备份覆盖 `summary/handoff/reviews/ledger/plans/checks` 等全部受影响目录，partial 回滚后清理 staging。
- **全流程生成补全**：单章生成与夜航在桌面端开启 P6 语义 5 项、P7 模型抽取账本 delta、P8 定稿摘要/交接并写 `reviews/chNNN.final.yaml`；P3/P4 或 P6 未通过时不再继续写账本；插件声明式 `XG-*` 门控进入真实求值。
- **项目包恢复 / 密钥 / 导入**：书架新增 `.inkproject` 恢复入口，恢复后自动注册书架；设置页与夜航面板共用当前 Provider 密钥引用，清除 Key 同时删除新旧引用；导入既有稿到已有项目时追加到最后一章之后，不再覆盖旧稿。
- **编辑与长任务**：章节/夜航/蓝图支持真实中止；离开稿件台前立即 flush 自动保存；URL 中的项目 ID 会同步到当前项目，避免直接打开深链时显示错误项目；章卡表可编辑完整字数区间；命令面板新增命令、章节与实体跳转。
- **插件 UI 插槽全量落地**：16 个白名单插槽全部接入渲染路径（标题栏、侧栏、主舞台插件页、抽屉卡片/页签、底槽、设置、书架角标、指挥台卡片、稿件台右栏/编辑器、质量列、轨迹详情、主题令牌）；新增声明式贡献点 `description/kind/data`；官方插件真实注册平台合规列与视图、连续性审计页签、冷硬悬疑主题令牌；插件清单 `kind` 与 UI 槽权限在沙箱侧强制校验；插件台展示工具/智能体/门控/阶段注册表与同名覆盖关系；启停插件后渲染侧立即刷新贡献点。
- **引擎真实性加固**：`INV-TX` 现在会读取 committed journal manifest 并逐文件校验磁盘 hash；归档事务把 P7 delta、P8 摘要/终稿、review/check/plan 一并 staging/backup/readback；崩溃回滚同步把 `pipeline_state` 复位到 P3；归档保留按 mtime 修剪；P1 世界规则使用独立产物门控；PG-02 校验题材/平台/风格枚举；P6 语义项强制 SEM-01..05 唯一；P8/P9 归档前复核 P4 质量门槛；`style-gate.yaml` 的 strict 真正驱动 PG-14 升 blocking；P7 生成稿记录 modelScores 供自评/机检背离检测。
- **数据安全与设置**：新建项目拒绝非空目录；数据库 `user_version` 高于代码时拒绝打开；目标章数不得低于已有最大章号；新增“校验并压缩数据库”IPC 与 UI；每日首次启动自动 `VACUUM INTO` 备份（按项目 ID 区分、保留 7 份）；全部数据导出包含插件状态/授权/审计。
- **导入与交互补全**：Markdown `# 第N章` 标题可切分，导入字数改用统一 `countChars`；放弃伏笔强制 ≥10 字理由；开书向导新增 8 个灵感骰子与风格严格模式；书籍导入可选题材/平台/风格包；夜航按目标章数截断并回传异常原因；全局快捷键补齐提交/评审/夜航；轨迹台支持从被裁剪块回源到正文/设定/章卡。
- **系统测试补全**：新增 9 个 headless CLI 全命令链路测试（version / rules / schema / count / lint / 四种导出 / import 预览与追加落盘 / report / bundle / restore / submission / 失败路径 / 非法用法）；新增 IPC 通道完整性契约检查；新增真实 Electron 端到端测试（开书向导、编辑器自动保存、IPC 工作流、插件启停、备份 / 诊断 / 全量导出、恢复 / 删除、单实例锁）。修复 `.inkproject` 还原沿用旧项目 ID 导致同一书架 ID 冲突、按 ID 操作误命中或误删原项目的问题；还原时同步换发所有表的 `project_id` 并校验外键。
- **测试基线**：503 个 Vitest / 65 文件；36 个 Chromium E2E（24 交互 + 12 视觉）；真实 Electron 4 个测试（20 张 1280×900 页面基线 + IPC 主链路 + 本地兼容模型 P0–P9 生成归档 + 3 种宽度 × 10 页布局断言 + 开书/编辑/恢复全流程）；覆盖率语句 96.16% / 分支 89.37% / 函数 97.08% / 行 97.18%。
- **Provider 接口补齐**：四类 Provider 全部支持 SSE 流式与非流式聚合；DeepSeek Chat/Responses 区分 `thinking.type`、`reasoning_effort`、`reasoning.effort` 与 `max_tokens`/`max_output_tokens`；OpenAI Chat/Responses 分别使用 `reasoning_effort`/`reasoning.effort` 与 `max_completion_tokens`；Anthropic 支持 adaptive / manual budget thinking、`output_config.effort` 与 `thinking_delta`；OpenCode 三种 family 透传对应字段。流式解析覆盖 OpenAI Chat、OpenAI Responses 语义事件、Anthropic Messages SSE 与 `[DONE]`/错误帧/usage 聚合；推理内容写入轨迹 assistant 事件。设置页新增流式开关、思考模式、reasoning effort、Anthropic thinking budget/display；“测试连接”会真实发送最小非流式与流式补全。DeepSeek 默认模型更新为 `deepseek-flash` / `deepseek-v4-pro`。真实 Agnes 网关实测矩阵见 `docs/provider-compatibility.md`。
- **测试基线（历史）**：基线从 410 个 Vitest / 26 个 Chromium E2E 增长到本轮 422 / 27；历史覆盖率记录见上方最新一条。

- **M2 工作台数据层**：`WorkspaceService` 书架/打开/章节读写/质量/归档/轨迹；主进程 IPC 全部接真实 SQLite 与文件；章卡表读写 `plans/`，设定集读写 `ledger_entity`（实体只增不删）。
- **流水线提交**：`pipelineSubmit` 接真实章节号、项目字数/质量阈值、评审产物与摘要/交接；`idemKey` 去重，`gate_result` + `pipeline_state` 落库，P4 提交不再硬编码第 1 章。
- **阶段迁移**：`transitionStage` 校验合法边、回滚/重开必填 reason，同步 `pipeline_state` 与章节状态。
- **归档硬闸**：`archiveChapter` 必须通过 P9 门控；空章、缺摘要/交接、低分一律拒绝写 `done`。
- **E2E / 视觉回归**：Playwright 1.65.2 + Chromium，静态服务真实构建产物，注入 IPC mock；26 个 E2E（14 交互 + 12 视觉，覆盖书架导入、投稿包、历史版本/豁免、命令面板、保存、生成、P5–P8、对账、插件日志、蓝图编辑、伏笔状态机与账本纠错等），11 张截图基线；CI 独立 Visual job 上传截图与 trace。
- **真实 Electron 全页面链路**：真实 SQLite 种子项目 + 真实 IPC；覆盖书架/指挥台/稿件台/章卡/设定/质量/轨迹/插件/设置/开书 10 个页面 + 命令面板 + 世界对账 + 插件详情 + 历史版本 + 投稿包 + 蓝图编辑 + 伏笔状态 + 账本纠正 + 模型能力表共 20 张真实窗口截图基线；另断言项目列表、章节、revision、快照、实体、对账、伏笔、章卡、质量、轨迹、pipeline brief/submit、check、checkpoint、插件运行时、导入、复制/删除项目、导出、蓝图保存、账本纠正、模型能力与检索等真实调用。
- **P0–P2 生成链**：`BlueprintPipeline` 一次生成全书蓝图、人物/势力/世界规则与连续章卡；落盘 `outline/blueprint.yaml`、`plans/`、`ledger_entity`，章节推进 P2；指挥台可触发。
- **单章生成**：稿件台“生成这一章”复用已有章卡，执行 P3–P9（初稿/评审/摘要/门控/归档），支持一次自动修订；真实模型调用并回写 review/state。
- **P5/P6/P7/P8 人工阶段**：按 review issues 修订、P6 一致性校验、模型抽取账本 delta 并事务写入实体/物品/伏笔/时间线/势力/能力/称谓，按键落 `ledger/chNNN.delta.yaml`；P8 生成摘要卡与交接并跑 P9 门控归档。
- **P5 建议模式**：修订先返回建议，按 Markdown 段落做 LCS diff，逐段勾选接受或全部拒绝；接受后一次写入草稿并推进 P5，拒绝不改正文。
- **G-C 归档抽查**：项目级 `checkpoint-settings.yaml` 配置开关与间隔（默认每 10 章）；归档后自动挂起，指挥台可查看该章摘要卡、交接、账本计数与最近门控，再带备注一键通过；未通过前禁止提交门控、迁移、归档与继续夜航。
- **锁定字段与自动保存**：`locked_json` 按眼睛 / 年龄 / 身份归类后参与 R-C-03；正文自动保存为 800ms 防抖、失焦立即保存、连续输入最长 2s 落盘。
- **P4 独立评审**：稿件台可单独对当前稿调用评审模型，写 `reviews/chNNN.review.yaml` 并跑 P4 门控，不必整章重生成。
- **P1 世界规则与 P6 语义校验**：P1 生成 `plans/chNNN.world.yaml`；P6 可对正文做 5 项语义连续性检查，注入八类账本快照，写 `checks/chNNN.check.yaml`；SEM-01..05 必须唯一，失败项引文必须能在正文定位，失败项以 `SEM-*` 阻断 PG-06。
- **任务书 digest 与 G-A/G-B**：提交阶段门控必须携带当前 `briefTemplate + rulepackVersion + stylePack + projectSeed` 的 digest，不匹配返回 `INK_BRIEF_STALE`；开书第 3 步必须确认并锁定风格包（G-A），蓝图生成后必须接受后才允许 P1/P2 提交（G-B）。
- **revision 命名快照**：稿件台版本下拉读取不可变 `revision` 历史，任意版本可另存到 `snapshots/`，快照不参与门控。
- **P0–P9 人工编排板**：指挥台按章读取 `pipeline_state`，显示动态阶段轨、阻断数与评分；支持逐阶段提交门控、合法迁移、跨阶段回退（必填原因）和 P9 归档，归档后状态落 `done`。
- **账本对账与冲突检测**：`submitStage` 注入八类账本快照，P6 起真实触发 R-C-01..12；设定集可逐章扫描连续性冲突，并在实体卡显示“冲突 ×N”。
- **稿件台实体联动**：按本章正文匹配账本实体名称与别称，在右侧栏显示“本章涉及实体”。
- **指挥台伏笔看板**：读取 `ledger_foreshadow`，实时统计未回收伏笔与逾期数量。
- **插件生态 M4+**：本地 / 市场安装改为 G-E 逐项权限授权，权限升级重新询问；支持卸载已安装插件、生命周期日志（安装/启停/卸载/拒绝）、来源与同名覆盖提示；插件台“权限详情 / 查看日志”接真实数据。
- **插件运行时**：主进程通过 Cordis 沙箱装载启用插件，注册 gate/agent/tool/stage/ui 贡献点；`--unsafe-dev` / `INKCUBE_UNSAFE_DEV=1` 加载示例插件并监听目录热重载；安装包携带 `plugins/`、`examples/plugins/`、SDK 与 `runner.js`（asar.unpacked）。
- **多 Provider**：新增 OpenAI-compatible（Chat Completions / Responses）、Anthropic-compatible（Messages API 2026-10-21，默认不发 temperature）、OpenCode Inference（OpenAI / Responses / Anthropic 三种接口族，自动携带 `x-opencode-session` 稳定会话头）；设置页可配 Base URL、模型、Key 并测试连接。
- **市场扩充**：官方市场新增 3 个社区插件（视角守卫、对话节奏、势力关系提醒），市场索引共 6 条可直接安装。
- **E2E 扩展**：25 个 Playwright 测试，新增蓝图生成、单章生成、P5/P6/P7/P8 阶段按钮、P4→P6 人工推进、账本对账、插件详情/日志、书架导入预览、投稿包与历史版本交互。
- **轨迹报告**：`trace.report` 导出 run 元数据 + 完整事件表，轨迹台可下载 Markdown。
- **Electron 冒烟**：Playwright `_electron` 启动真实主进程/preload/窗口，校验 `window.ink.app.info()` 并输出真实窗口截图；CI 独立 Linux job 重建 native ABI 后运行。
- **修复打包运行**：主进程改为把 `@inkcube/*` workspace 包打进 bundle，preload 改为 sandbox 兼容的 CJS `.cjs`；真实 Electron 冒烟验证 `window.ink` 桥可用。
- **修复原生 SQLite 打包**：`better-sqlite3` 改为 Electron 外置依赖，构建 bundle 不再内联原生模块；`.node` 与 `runner.js` 从 asar 解包，真实页面测试验证安装后能读取项目库。
- **真实窗口截图**：Electron 冒烟用 `webContents.capturePage()` 输出截图；CI 安装中文字体，侧栏版本号改为读取 `app.info()`，不再写死。
- **安装包冒烟**：`electron-builder --dir` 产出 `linux-unpacked`，CI 直接启动打包产物并输出 `packaged-smoke.png`，验证 asar、依赖与 native 模块。
- **AppImage / deb 安装级 E2E**：CI 构建 AppImage 与 deb；启动 AppImage，安装 deb 后启动已安装应用、截图，再卸载并确认包已移除。
- **macOS / Windows 安装级 E2E**：CI 构建 DMG 与 NSIS；挂载 DMG 复制 `.app` 到 `/Applications` 后启动、截图、移除；静默安装 NSIS 后启动已安装程序、截图，再静默卸载并确认可执行文件已删。
- **稿件台**：Tiptap 3 + `@tiptap/markdown` Markdown 存储、800ms 防抖自动保存、字符级 diff（红删绿增）。
- **开书向导**：目录选择、真实 `project.create`、8 个根条目落盘。
- **质量台 / 轨迹台**：真实章节质量行、`reviews/chNNN.review.yaml` 15 维雷达、run 列表、事件流、回放/分叉。
- **插件台**：读取 20 个示例插件清单；启用/禁用状态真实切换。
- **门控灯带**：提交评审后按 GateReport 实时更新 15 条门控状态。
- **设置页**：模型/预算/自动保存/夜航开关 localStorage 持久化。
- **稿件锚点**：issue 引文实时解析，正文变更后显示“锚点失效”。
- **M3 核心**：`CostService` reserve/settle + cost_ledger 预算硬闸；Agent 工具调用循环、`allowedTools` 白名单、参数 schema 校验、缺失/异常回灌、子代理 dispatch；`NightRunService` 章数/预算/质量下限/自动修订/异常暂停。
- **导出与 CLI**：Markdown / TXT / DOCX / EPUB 3（含 nav、NCX、spine、XML 转义）；`inkcube export <项目目录>` 读取 SQLite + `chapters/*.md` 真实导出；章节标题自动去重。
- **M3 夜航闭环**：`NightChapterPipeline` 章卡 → 初稿 → 评审 → 摘要/交接 → P9 门控 → 归档；不通过不归档；`NightRunService` 章数/预算/质量下限/自动修订/异常挂起；夜航控制台、进度、日报；日报写入 `state/nightrun-*.json`；DeepSeek 密钥写入系统钥匙串。
- **M4 数据管理**：项目级 `VACUUM INTO` 备份（保留 5 份）；`.inkproject` 整项目打包/原子还原（文件 + DB 快照 + manifest）；全部数据 zip；诊断包（版本/插件/完整性/事件元数据，脱敏无正文）；CLI `bundle` / `restore`。
- **M4 投稿包**：13 项 SC-01..13 自查（machine 硬门槛 + 加权 19 分 / 通过线 16），平台章节命名、简介、标签、更新节奏、AI 声明、自查 Markdown；CLI `inkcube submission`。
- **M4 插件安装**：本地目录 / `.inkpkg` zip、入口 checksum 校验、敏感权限确认、安装目录隔离；启用状态持久化到 `plugins.json`。
- **M4 插件市场**：`plugins.inkcube.app/index/v1.json` 索引（`INKCUBE_PLUGIN_REGISTRY` 可换源），JSON 校验、tar/zip checksum、远端下载安装；索引不可达时回退内置官方目录，插件台可直接安装。
- **M4 既有稿导入**：`.txt/.md` 按“第N章 / 楔子 / 序章 / 尾声 / 后记 / 番外”切分预览；`--commit` 落盘为 P3，`revision.actor = human:import`，写 `state/import.json` 与 `ledger/import-pending.yaml` 待复核。
- **M4 统一检索**：正文 / 设定 / 账本 / 摘要跨目录检索，中文 bigram 近似、片段高亮、来源与路径；Ctrl+K 命令面板实时搜索并跳转章节。
- **QA-04 审稿报告**：逐章得分 / A-B-C / 阻断项、未解决 issue、伏笔逾期、结论；`inkcube report` 与质量台“导出审稿报告”。

## [0.3.0] - 2026-12-03

### Added

- **67 条机检码检测器**：R-F / R-L / R-P / R-C / R-X / R-S 全组实现，逐码夹具 67 条。
- **15 条门控求值器**：PG-01…PG-15，D5 一次返回全部失败项；**15 × 4 = 60 条门控夹具**。
- **15 维评分**：5 个机检维度 R-W-08/10/13/14/15 完整算法，与模型分合成总分/A/B/C。
- **七步归档事务**：staging → validate → backup → pending(journal.jsonl fsync) → rename+DB → readback → committed；`archive_digest` 幂等；complete/untouched/partial 崩溃恢复。
- **轨迹服务**：append-only `run_event`、INV-TRACE 请求重建、INV-SEQ 序列校验、replay/fork。
- **工具链统一**：TypeScript 6.0.3，移除 TS6 兼容-wrapper 与 `@typescript/typescript6`。
- **数据层**：新增 `plugin_audit`、`archive_digest`，共 **26 张表 / 5 个显式索引**。

## [0.2.0] - 2026-12-03

### Added

- **M0 插件内核**：`plugin.yaml` 全字段校验、10 种 kind、semver engines、权限编译、路径/网络/DB/密钥守卫、`plugin_audit` 审计、`inkcube.yml` + patch + profiles 配置层、Cordis 生命周期。
- **独立沙箱进程**：`child_process` 沙箱、权限 RPC、工具调用代理、崩溃隔离、5s 卸载超时、连续 3 次失败禁用。
- **20 个示例插件**：覆盖 10 个 kind，20 × 3 轮装卸零残留。
- **项目服务**：FR-PRJ-01/02 创建 8 个根条目、SQLite 落库、单实例锁。
- **模型与密钥**：`models.yaml` 能力表/角色映射、`SecretService`、`EncryptedFileKeychain` + Electron safeStorage 加密落盘。
- **质量门**：覆盖率 85% per-file；CI 增加 Linux/macOS/Windows 测试矩阵、三平台构建、覆盖率门禁与报告上传。

### Planned

- M1：10 阶段状态机、15 门控、15 维评分、七步归档事务、轨迹不变量。
- M2：五区工作台完整交互、稿件台锚点与 diff、质量台、轨迹台。
- M3：8 角色 Agent Runtime、子代理、夜航、预算守卫。
- M4：插件市场、官方插件 10 个、EPUB/DOCX 导出。

## [0.1.0-alpha] - 2026-12-03

### Added

- 四册规范基线（需求 / 设计 / 架构 / 规则）与跨册一致性修正（C.0 R18–R24）。
- pnpm monorepo 骨架：`apps/desktop`、`apps/cli`、12 个 `packages/*`、`plugins/*`、`resources/*`、`migrations/*`、`tests/*`。
- 领域纯函数：`countChars`、10 阶段迁移表、15 维 150 分评分算术。
- 规则层：67 条机检码注册表（29 blocking / 38 advisory）、基础 lint 与门控报告结构。
- 数据层：24 张表 + 4 个显式索引的 SQLite 迁移与内存库校验。
- 桌面壳：Electron 主进程 / preload 白名单 / Vue 3 五区工作台 / 10 条路由 / 门控灯带。
- 插件 SDK、3 个官方示例插件、8 个 agent YAML、8 个风格包、10 份阶段任务书。
- 工程化：ESLint、Prettier、Vitest、TypeScript 三端类型检查、文档/迁移/契约/规模检查脚本、GitHub Actions CI、MIT 许可证。

### Notes

- SQLite 驱动使用 `better-sqlite3@13.2.0`；Electron 运行时需先执行 `pnpm rebuild:electron` 重建原生 ABI（单测/CI 使用 Node ABI）。
- `pnpm dev` 需要 Electron 二进制；CI 使用 `--ignore-scripts` 时只做类型检查与单测。

[Unreleased]: https://github.com/ThzxxArt/InkCube/compare/v0.1.15...HEAD
[0.1.15]: https://github.com/ThzxxArt/InkCube/releases/tag/v0.1.15
[0.1.14]: https://github.com/ThzxxArt/InkCube/releases/tag/v0.1.14
[0.1.13]: https://github.com/ThzxxArt/InkCube/releases/tag/v0.1.13
[0.1.12]: https://github.com/ThzxxArt/InkCube/releases/tag/v0.1.12
[0.1.11]: https://github.com/ThzxxArt/InkCube/releases/tag/v0.1.11
[0.1.10]: https://github.com/ThzxxArt/InkCube/releases/tag/v0.1.10
[0.1.9]: https://github.com/ThzxxArt/InkCube/releases/tag/v0.1.9
[0.1.8]: https://github.com/ThzxxArt/InkCube/releases/tag/v0.1.8
[0.1.7]: https://github.com/ThzxxArt/InkCube/releases/tag/v0.1.7
[0.1.6]: https://github.com/ThzxxArt/InkCube/releases/tag/v0.1.6
[0.1.5]: https://github.com/ThzxxArt/InkCube/releases/tag/v0.1.5
[0.1.4]: https://github.com/ThzxxArt/InkCube/releases/tag/v0.1.4
[0.1.3]: https://github.com/ThzxxArt/InkCube/releases/tag/v0.1.3
[0.1.2]: https://github.com/ThzxxArt/InkCube/releases/tag/v0.1.2
[0.1.1]: https://github.com/ThzxxArt/InkCube/releases/tag/v0.1.1
[0.1.0]: https://github.com/ThzxxArt/InkCube/releases/tag/v0.1.0
[0.1.0-alpha]: https://github.com/ThzxxArt/InkCube/commits/main

