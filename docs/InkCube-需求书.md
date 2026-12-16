# InkCube 需求书

> **版本**：v1.0 ｜ **日期**：2026-11-27 ｜ **状态**：基线（Baseline）
> **定位**：本册是**可验收的需求基线**——回答"必须做出什么、做到什么程度算完成、按什么顺序做"。
> **配套文档**：体验与界面见《InkCube-设计书》；系统边界、进程、服务契约、数据层见《InkCube-架构书》；规范化判定（门控 PG-01…PG-15、15 维评分、67 条机检码、错误码、编码与插件规范）见《InkCube-规则书》。
> **效力顺序**：冲突时 **《规则书》>《架构书》>《设计书》**；本册不重定义规范细节，只引用并断言"可验收"。

---

## 0. 阅读指南

### 0.1 规范性关键词

| 关键词 | 含义 | 违反后果 |
| --- | --- | --- |
| **必须**（MUST） | 不可协商，缺失即视为该需求未交付 | 验收失败，不得合入里程碑 |
| **应当**（SHOULD） | 默认执行；偏离必须在 ADR 或 `docs/deviations.md` 记录理由 | 评审需书面说明 |
| **可以**（MAY） | 可选增强 | 不影响验收 |

### 0.2 编号规则

| 前缀 | 含义 | 示例 |
| --- | --- | --- |
| `US-<域>-nn` | 用户故事 | `US-PIPE-03` |
| `FR-<域>-nn` | 功能需求 | `FR-GATE-02` |
| `NFR-<类>-nn` | 非功能需求 | `NFR-PERF-04` |
| `AC-<域>-nn` | 验收标准（Given/When/Then） | 挂在 FR 段末，如 `AC-PIPE-01` |
| `RISK-nn` | 风险 | `RISK-05` |
| `OQ-nn` | 开放问题（Open Question） | `OQ-02` |

域代码（**13 个**，与 §3 各节一一对应）：`PRJ` 项目、`ONB` 开书、`PIPE` 流水线、`GATE` 门控与评分、`MS` 稿件台、`WB` 设定集与账本、`QA` 质量台、`TR` 轨迹台、`PLG` 插件、`AGT` 多智能体与夜航、`IO` 导入导出、`SET` 设置、`SRH` 检索与上下文。

> 可观测性不单设 `OBS` 域，其需求由 `TR` 轨迹台（FR-TR-01..06）与 NFR-UX / NFR-MAINT 承载。

### 0.3 优先级（MoSCoW）

| 级别 | 含义 | 排期 |
| --- | --- | --- |
| **M**（Must） | v1.0 不可缺，缺失即不可发布 | M0–M3 |
| **S**（Should） | 重要但可延一个版本 | M3–M4 |
| **C**（Could） | 有则更好 | M4+ |
| **W**（Won't now） | 明确不做，写入非目标以免反复讨论 | — |

---

## 1. 产品目标与成功度量

### 1.1 问题陈述（需求侧）

长篇 AI 写作失败的主因不是"模型不会写"，而是：**状态漂移、质量不可裁决、过程不可追溯、成本不可控**。InkCube 以"确定性引擎 + 可插拔能力"承载这四件事，让作者以"编辑部"方式指挥 8 个智能体产出可归档的章节。

### 1.2 目标（Goals）

| 编号 | 目标 | 度量（v1.0 发布门槛） |
| --- | --- | --- |
| G1 | 单章可在 UI 内闭环 | P0–P9 全流程零命令行完成率 100% |
| G2 | 质量可裁决 | 门控一次展示**全部**阻塞项；评分含 5 维机检（29/150 分）不依赖模型自评 |
| G3 | 过程可追溯 | 任一模型请求可由轨迹重建（不变量 `rebuild(request) == request` 测试通过） |
| G4 | 数据不丢不坏 | 崩溃注入 100% 不产生半归档；`partial` 100% 可回滚 |
| G5 | 一切皆插件 | 新增题材/门控/导出/视图**不改内核源码**，安装后不重启生效 |
| G6 | 成本可控 | 单章成本可预估（±20%），夜航预算耗尽即刻挂起 |
| G7 | 上手快 | 新用户从安装到"第一章归档"首成功 ≤ 15 分钟（含密钥配置） |

### 1.3 非目标（Non-Goals，Won't now）

| 编号 | 不做的内容 | 理由 |
| --- | --- | --- |
| NG1 | 云同步 / 多端实时协作 | 隐私与合规、复杂度（ADR-09） |
| NG2 | 内置模型权重与本地推理引擎 | 走 provider 插件（Ollama 等由社区提供） |
| NG3 | 自动投稿、代发布到平台 | 平台风控与账号安全；只导出合规包 |
| NG4 | 全自动长跑无人值守 | 保留 5 个人工闸门（G-A…G-E），不做"一键写完一本书" |
| NG5 | 移动端布局 | 桌面应用，1024 以下仅提示 |
| NG6 | 遥测与用户行为上报 | 零遥测 |

### 1.4 关键指标（发布后 90 天观察）

- 首章归档转化率（安装 → 首章 `committed`）≥ 45%。
- 门控误杀率（作者点击"这是误判"的比例）≤ 8%。
- 夜航单夜完成章数中位数 ≥ 3 章，阻断率 < 25%。
- 插件市场第三方可用插件 ≥ 3 个。

---

## 2. 用户与用户故事

### 2.1 角色（与设计书 U1–U6 一致）

| 角色 | 特征 | 核心诉求 |
| --- | --- | --- |
| U1 连载作者·林 | 日更 4–6k，60 万字以上，番茄/起点签约 | 稳定产出、不崩设定、单章不超预算 |
| U2 长篇作者·周 | 精修派，150 万字严肃向，重文笔与设定 | 可读 diff、可回滚、可锁死设定 |
| U3 工作室主编·陈 | 管多本书与写手，同时看多本 | 批量质量视图、可导出审稿报告 |
| U4 插件开发者·林深 | 技术型玩家，写规则包/工具 | 低门槛扩展、契约稳定、可调试 |
| U5 新手 | 不知从何下手 | 5 步开书、示例项目、默认即合理 |
| U6 AI 智能体（非人类） | 通过工具契约操作，无 UI | 窄输入、确定性回执、明确下一步 |

### 2.2 用户故事（节选，覆盖全部 FR 域）

| 编号 | 故事 | 关联 FR |
| --- | --- | --- |
| US-PRJ-01 | 作为作者，我想一本书一个本地目录，能 git、能手改、能整包带走 | FR-PRJ-01..05 |
| US-ONB-01 | 作为新手，我想 6 分钟内开出一本可写的书 | FR-ONB-01..06 |
| US-PIPE-01 | 作为作者，我想点"生成这一章"就自动跑完 P0–P9 并告诉我卡在哪 | FR-PIPE-01..08 |
| US-GATE-01 | 作为作者，我想一次看到所有阻塞项，而不是改一个再冒一个 | FR-GATE-01..04 |
| US-MS-01 | 作为精修派，我想看到 AI 每一处改动的红绿对比并逐段接受 | FR-MS-04..07 |
| US-WB-01 | 作为作者，我想锁定"主角左眼有疤"，之后任何章节都不能漂移 | FR-WB-03..06 |
| US-QA-01 | 作为编辑，我想一眼看出 20 章里哪 3 章拖后腿 | FR-QA-01..04 |
| US-TR-01 | 作为技术玩家，我想看模型到底收到了什么，并复现一次失败 | FR-TR-01..05 |
| US-PLG-01 | 作为技术玩家，我想装一个"历史考据门控"插件，不重启就生效 | FR-PLG-01..08 |
| US-AGT-01 | 作为作者，我想设"今晚跑 5 章、最多 8 元"，然后去睡觉 | FR-AGT-04..09 |
| US-IO-01 | 作为作者，我想把已有 30 万字 txt 导进来继续写 | FR-IO-01..05 |
| US-SET-01 | 作为作者，我想换模型/改预算/导出全部数据 | FR-SET-01..08 |

---

## 3. 功能需求

> 每条 FR 给：需求描述（必须/应当）、优先级、追溯（架构章节、规则书条目）。验收标准（AC）为 **GWT 用例**，挂在**关键 FR 段末**（当前共 **14 条**，覆盖 9 个域），其余 FR 由追溯矩阵（§9）与门控夹具（规则书 §18.1）保证可验收。
> **全局约束**：正文与账本写入必须走受控写入口（桌面实现为 `WorkspaceService`，插件侧保留 `ctx.pipeline` 契约）；所有写必须幂等（`idemKey`）；所有判定必须可在 headless 下复现。详见《架构书》§6.3、§8。

### 3.1 项目管理（PRJ）

| 编号 | 需求 | 优先级 | 追溯 |
| --- | --- | --- | --- |
| FR-PRJ-01 | 用户**必须**能新建项目：指定书名、题材（12 类之一）、平台（fanqie/qidian/qimao/jinjiang/none）、目标章数、单章字数区间、预算、项目目录 | M | §9.2 `project` |
| FR-PRJ-02 | 项目**必须**是"目录即项目"：`chapters/`、`outline/`、`materials/`、`ledger/`、`state/`、`.staging/`、`backups/`、`journal.jsonl`、`inkcube.db` 同处一根目录；`root_path` 唯一 | M | §9.1、§9.2 |
| FR-PRJ-03 | 书架**必须**支持列出/排序（最近活动/质量/进度/创建时间）/筛选（题材、状态） | M | §7.1 设计书 |
| FR-PRJ-04 | 删除项目**必须**二次确认（输入书名）并移入应用数据目录的回收区（`backups/deleted-<ts>-<id>/`），**不得**直接销毁 | M | §8.3 备份策略 |
| FR-PRJ-05 | 用户**应当**能"复制项目"作为新书起点（复制 `outline/`、`plans/`、`ledger/` 与账本表，不复制 `chapters/`） | S | §9.1 |
| FR-PRJ-06 | 应用**必须**内置示例项目《雾港档案》（3 章已归档 + 完整设定集），供离线体验 | M | §7.1 空态 |
| FR-PRJ-07 | 顶栏**必须**提供项目切换器：任意项目页可直接切换，保留当前区块（稿件台按新书下一章）；切换后页面不得显示上一项目的数据，未保存草稿先写回原项目 | M | §7.1 设计书、ADR-0013 |
| FR-PRJ-08 | 多项目并行时写锁**必须**按项目隔离；同一项目内生成/阶段/夜航/蓝图互斥，不同项目可并行；每日预算按全部项目当日成本合计，后台运行状态在书架与切换器可见 | M | §6.3、ADR-0013 |
| FR-PRJ-09 | 应用**必须**能查询主进程当前运行的项目任务；渲染进程重载或切换项目后恢复运行状态与中止入口；单章生成/阶段任务运行期间允许保存其他章节草稿，夜航/蓝图仍锁全书 | M | §6.3、ADR-0014 |

**AC-PRJ-01**：Given 空书架，When 新建项目并填完 6 个字段，Then 根目录出现 9 个条目（含 `journal.jsonl` 与 `materials/`），`project` 表落 1 行，`schema_version=1`；重复同路径创建返回 `INK_PROJECT_EXISTS` 且不写入任何文件。
**AC-PRJ-02**：Given 已有项目，When 另一实例同时打开同一 `root_path`，Then 第二实例进入只读模式并提示"项目已被占用"（`INK_LOCK_HELD`），**不得**双写。当前桌面实现改用 Electron 单实例锁聚焦已运行窗口，见 `docs/deviations.md` #1。
**AC-PRJ-03**：Given 书架有 A/B 两本书且 A 正在生成，When 从 B 的顶栏切换器选择 A，Then URL、顶栏与页面数据都只属于 A；B 的未保存草稿先写回 B，B 的写操作不被 A 的运行锁阻塞。
**AC-PRJ-04**：Given A 书正在生成，When 渲染进程重载，Then 顶栏、书架与项目切换器从主进程快照恢复 A 的运行任务并可中止；B 书保持空闲；取消后运行锁释放，草稿保存恢复。

### 3.2 开书向导（ONB）

| 编号 | 需求 | 优先级 | 追溯 |
| --- | --- | --- | --- |
| FR-ONB-01 | 向导**必须**为 5 步：基础信息（题材/平台/作者/受众/更新节奏/标签/目录）→ 故事定位（premise/卖点/主线/对标/禁忌）→ 风格包（含 `none`，**不得**允许"稍后再选"）与 POV → 蓝图偏好（章卡数/卷数/节奏/补充说明）→ 预算与确认（每章字数、总章数、预算、**P4 评分门槛 90–140**） | M | §6.1 设计书 |
| FR-ONB-02 | 第 3 步**必须**写入 `style_pack`（含布尔 `strict`，`strict=true` 时 P4 已确认的 `R-S-*` 偏离由 PG-14 升 blocking），作为 P4 风格评审与 PG-14 的依据；未选不得进入下一步；确认后**必须**停在 **G-A** 一次性确认（可改可退，确认即锁定） | M | 规则书 §8、§4 PG-14 |
| FR-ONB-03 | 向导**必须**产出蓝图（`outline/blueprint.yaml`：卷结构、主线、主要人物 ≤12、核心设定 ≤20、前 10 章章卡骨架） | M | §6.1 |
| FR-ONB-04 | 蓝图生成后**必须**停在人工闸门 **G-B**：接受 / 就地改 / 重生成；`preserveEdits` 当前保留用户已改的蓝图条目，但同章章卡会被重新生成覆盖 | M | §6.4 |
| FR-ONB-05 | 向导**应当**支持"从既有稿件导入开书"（见 FR-IO-01），并允许在第 4 步上传一个或多个完整大纲/设定文件（txt / md / json / yaml / docx）；素材原文**必须**完整进入蓝图 P1 与章卡 P2 提示词，落盘到项目 `materials/` 并带 manifest 摘要 | S | §6.1、架构书 §13.2 |
| FR-ONB-06 | 第 1–2 步的创作档案**必须**写入项目 `meta_json` 并在项目详情回读；premise / 卖点 / 主线 / 对标 / 禁忌 / POV / 标签 / 补充说明**必须**作为蓝图生成输入 | M | §6.1、§9.2 架构书 |

**AC-ONB-01**：Given 第 2 步已完成，When 用户在第 3 步点"下一步"而未选风格包，Then 下一步按钮禁用并显示理由文案，`style_pack` 不被写入默认值。
**AC-ONB-02**：Given 用户在第 4 步上传 1–20 份大纲/设定文件，When 创建项目并生成蓝图，Then 文件原文写入项目 `materials/` 且 manifest 记录 `chars`/`tokens`/`digest`，P1 showrunner 与 P2 outliner 的 user 消息都包含每份素材全文；若素材超出当前模型上下文，必须在调用模型前返回 `INK_LLM_CONTEXT_OVERFLOW` 并指出素材字数，不得静默截断或丢弃文件。

### 3.3 流水线执行（PIPE）

| 编号 | 需求 | 优先级 | 追溯 |
| --- | --- | --- | --- |
| FR-PIPE-01 | 引擎**必须**实现 10 个阶段 P0–P9，阶段名与产物严格按《架构书》§8.1 表 | M | §8.1 |
| FR-PIPE-02 | 状态迁移**必须**只允许《架构书》§8.2 列出的边；非法迁移返回 `INK_STAGE_ILLEGAL_TRANSITION` 且状态不变 | M | §8.2 |
| FR-PIPE-03 | 每次提交**必须**携带 `idemKey`，重复提交返回首次结果并标 `idempotent: true`（去重表保留 10 分钟）；caller **必须**绑定 `projectId + stage + chapterNo + subjectHash`，同一 key 跨章/跨阶段复用时更新 caller | M | §8.4、§11.1 |
| FR-PIPE-04 | 归档**必须**走七步事务（staging→validate→backup→pending→rename→readback→committed）；任一步失败**必须**回滚到 `pending` 前状态；每 N 章（默认 10）归档后**必须**停在 **G-C** 等待人工"一键通过"或"抽查"（设置中可关闭 G-C） | M | 架构书 §8.3、设计书 §6.4 |
| FR-PIPE-05 | 应用启动**必须**扫描 journal：`pending` 无 `committed` 者分类 `complete`/`untouched`/`partial`；`partial` **必须**用备份回滚并标 `needsHumanReview` | M | §8.3 |
| FR-PIPE-06 | 预算耗尽**必须**立即挂起并保存可续跑断点，**不得**降级质量继续生成 | M | §7.3 |
| FR-PIPE-07 | 人工 P5 修订**不设硬轮次上限**，轮数只用于显示/审计；自动修订轮次由 `autoReviseRounds`（0–5）控制，超限停止自动重试并保留草稿；自动修订**必须**复用首次生成的章卡，不得每轮重生成 P2；P5 **必须**记录修订前评分、blocker 码与锚点基线，并保留分数回归、新增 blocker 与“未触及原问题段落”检查；自动修订连续两轮阻断码相同且分数未提升时**必须**停止空转 | M | §8.4 |
| FR-PIPE-08 | 已归档章**必须**只读；要修改必须先"重开"（回 P3）并走 **G-D**（原因必填，写 journal） | M | §7.3 设计书 |
| FR-PIPE-09 | 任务书提交时**必须**校验 digest（`briefTemplate + rulepackVersion + stylePack + projectSeed`），不匹配返回 `INK_BRIEF_STALE` 并禁止提交 | M | §8.4 |
| FR-PIPE-10 | 引擎**必须**提供 headless 模式（无 UI）跑完整 P0–P9，供 CI、批量脚本与真实模型回归使用；CLI `inkcube init` 负责建项目与 G-A，`inkcube generate` 复用 `NightChapterPipeline`，支持单章/多章、流式/非流式、思考开关与推理强度；`inkcube polish` 提供定点去 AI 味精修（逐字修改对，`--apply` 落盘）；桌面指挥台**应当**能直接续写下一章，并在归档后把下一章推进到驾驶舱；蓝图流水线完成 P2 章卡前**不得**显示 G-B 接受按钮；被 `max_tokens` 截断且结尾是半句的正文**不得**落盘或进入 P4，长章超过 80 段时**必须**先做不删字的确定性段落归并 | M | §16、架构书 §6.7、设计书 §7.2 |

**AC-PIPE-01**：Given 一章处于 P4 且 PG-07 得分 108，When 引擎尝试归档，Then 拒绝并返回 `INK_GATE_BLOCKED`，`chapter.status` 保持 P4。
**AC-PIPE-02**：Given 归档事务已到第 5 步（rename 后 DB 未 commit）时进程被 `SIGKILL`，When 重启，Then journal 识别为 `partial`，文件与 DB 恢复到事务前状态，`chapter.status` 不为 `done`，且 UI 显示 `needsHumanReview` 横幅。

### 3.4 门控与评分（GATE）

| 编号 | 需求 | 优先级 | 追溯 |
| --- | --- | --- | --- |
| FR-GATE-01 | 系统**必须**实现 15 条核心门控 PG-01…PG-15，语义、severity 与判定来源严格按《规则书》§4，**不得**在代码中另行解释；规则包词表/阈值/严重度覆盖**必须**在运行时生效 | M | 规则书 §4、§9 |
| FR-GATE-02 | 门控求值**必须**为纯函数式（输入：产物 + 规则包版本 + 阈值；输出：`GateReport`），同输入必同输出，覆盖率 ≥ 90% | M | §6.4、A2 |
| FR-GATE-03 | 一次求值**必须**收集**全部**失败项（不在首个错误处短路），并按 `blocking`/`advisory` 分组返回 | M | D5 原则 |
| FR-GATE-04 | 门控结果**必须**落 `gate_result` 表（含 `rulepack_version`），并提供"求值快照"供轨迹台查看 | M | §9.2 |
| FR-GATE-05 | 用户**应当**能对 `advisory` 项做单条豁免（`exemptions`），豁免必须写理由并计入审计 | S | 规则书 §9.4 |
| FR-GATE-06 | 系统**必须**实现 15 维 / 150 分评分，其中 5 维（`R-W-08/10/13/14/15`，共 29 分）**必须**由机器计算，模型自评不得覆盖机检结论 | M | 规则书 §5 |
| FR-GATE-07 | 评分门槛 `minScore` 默认 120，可由项目覆盖；门槛判定**必须**同时检查"总分 ≥ 门槛"、"A 组 ≥ 60/90"与"评审 issues 中未被 machineOverrides 复核的 blocking 项为 0" | M | 规则书 §5.5、§4 PG-07 |
| FR-GATE-08 | 评审输出**必须**含 3 段"阅读证明"（逐字引用原文 ≥ 12 字），缺失判 `INK_PROOF_MISSING` | M | 规则书 §5.4 |
| FR-GATE-09 | 插件**可以**注册 `advisory` 门控；`blocking` 门控**必须**来自签名包（本地开发需 `--unsafe-dev`）。当前实现尚未强制签名校验，见 `docs/deviations.md` #7 | M | §5.1 |
| FR-GATE-10 | 门控灯带**必须**展示 15 条门控的实时状态与计数，点击定位到首个阻塞项 | M | §7.2 设计书 |

**AC-GATE-01**：Given 正文命中 3 条 blocker 与 2 条 advisory，When P6 求值，Then 报告含 5 项，`pass=false`，`blocking` 数组长度 3，且所有项带 `anchor`（段落、偏移、引文）。
**AC-GATE-02**：Given 模型给出 `R-W-13 格式合规 = 6`（满分），When 机检发现引号混用 3 处，Then 最终记分以机检为准（≤ 3 分），并在 `machine_score` 表留 3 条 hit 证据。

### 3.5 稿件台（MS）

| 编号 | 需求 | 优先级 | 追溯 |
| --- | --- | --- | --- |
| FR-MS-01 | 编辑器**必须**为三段式：左（章卡/节拍）· 中（正文）· 右（批注/问题/引用）；窄屏或专注写作模式可折叠左右栏 | M | §7.3 设计书 |
| FR-MS-02 | 编辑器**必须**可被插件替换（`ctx.ui.register('editor.provider')`），默认 Tiptap 3，存储格式为 Markdown；当前只提供纯文本回退，见 `docs/deviations.md` #2 | M | §11.2 |
| FR-MS-03 | 顶部条**必须**显示引擎口径字数、目标区间与进度、章节状态、版本下拉、"与上次归档对比"、保存状态与上一章/下一章导航；操作栏**应当**区分主操作（生成 / 提交门控 / 保存）与次级操作（版本 / 快照 / diff / 专注），并在生成按钮旁显示目标字数、评分门槛与自动修订轮数；切章/切项目后旧评审、修订、版本、快照与生成结果**不得**写回新章，旧弹窗**必须**关闭 | M | §7.3 |
| FR-MS-04 | 每条 issue **必须**带锚点 `{paragraph, offsetFrom, offsetTo, quote}`；正文变更导致失配时**必须**显示"锚点失效"，**不得**静默移动 | M | §7.3 |
| FR-MS-05 | AI 修订**必须**以建议模式呈现（红删绿增），支持逐段接受/拒绝；拒绝**必须**记录理由；“去 AI 味”定点精修**必须**以逐字修改对呈现（问题类别、理由、修改前后文本），支持逐条勾选/取消，失效定位**不得**写入正文，应用后必须写 `revision` 并推进 P5 | M | §7.3 |
| FR-MS-06 | 保存**必须**写 `revision`（不可变历史），并记录 `actor`（`agent:*` / `human:*` / `engine`） | M | §9.2 |
| FR-MS-07 | 用户**应当**能对任意 revision 做"另存为快照"并命名，快照不参与门控 | S | §9.2 |
| FR-MS-08 | 编辑**必须**支持自动保存（800ms 防抖、失焦立即保存，连续输入时最长 2s 必落盘一次）、`Ctrl+S` 立即保存、未保存标记与保存状态三态；离开页面/切换章节前**必须**先落盘，失败时阻止离开；保存响应**不得**回滚保存期间的新输入 | M | §9 交互 |

**AC-MS-01**：Given 一条 issue 指向第 4 段第 12–18 字，When 用户在第 2 段前插入 100 字，Then 该 issue 显示"锚点失效（正文已变更）"并提供"重新定位"，**不得**错误高亮第 4 段新位置。

### 3.6 设定集与账本（WB）

| 编号 | 需求 | 优先级 | 追溯 |
| --- | --- | --- | --- |
| FR-WB-01 | 系统**必须**维护 8 类账本：实体（人物/地点/势力/道具/规则）、伏笔、时间线、势力关系、能力体系、物品、称谓、禁忌；存于 `ledger_*` 表 + `state/*.yaml` 镜像 | M | §9.2 |
| FR-WB-02 | 设定集**必须**支持按名称/别称/标签检索，并在稿件台右侧显示"本章涉及实体"卡片 | M | §7.4 |
| FR-WB-03 | 用户**必须**能"锁定"实体字段（`locked_json`），锁定字段在后续章节漂移即触发 PG-06 blocker | M | 规则书 §4 |
| FR-WB-04 | 引擎**必须**在 P7 依据正文 delta 自动更新账本；实体**只增不删**（退场改 `status`） | M | §8.1 |
| FR-WB-05 | 用户**应当**能在 UI 内手工纠正账本条目，纠正写 `revision(kind=patch)` 并留审计 | S | §9.2 |
| FR-WB-06 | 伏笔**必须**有状态机 `planted → advanced → paid`（或 `abandoned` 需理由），逾期未回收在指挥台"活跃线索"置顶 | M | §9.2 |
| FR-WB-07 | 账本**必须**支持"对账"（`ctx.ledger.reconcile`）：差异报告以结构化类型列出正文提到但账本缺失的实体（`missing_in_ledger`）、账本登记但正文缺失的实体（`missing_in_text`）与锁定字段漂移（`locked_drift`），只报告不自动修复 | M | §6.5 |

**AC-WB-01**：Given 实体"沈砚"的 `eye` 字段被锁定为"左眼有疤"，When P3 生成"沈砚右眼有一道疤"，Then PG-06 报 blocker `R-C-03`，附原文引文与账本值对比。

### 3.7 质量台（QA）

| 编号 | 需求 | 优先级 | 追溯 |
| --- | --- | --- | --- |
| FR-QA-01 | 质量台**必须**以表格展示全书章节：章号、标题、状态、字数、总分、A/B/C 组得分、自评/机检、阻断项数、人工/自动修订轮次与本章真实成本；表格支持按成本与修订轮次排序 | M | §7.5 |
| FR-QA-02 | **必须**支持按章号/字数/总分/阻断项排序，并高亮"低于门槛"章 | M | §7.5 |
| FR-QA-03 | **必须**提供 15 维雷达图（单章）与全书均值趋势（最近 20 章） | M | §7.5 |
| FR-QA-04 | **应当**支持导出"审稿报告"（当前为 Markdown：逐章得分 + 未解决 issue + 伏笔逾期清单；PDF 尚未实现） | S | §6.5 `ctx.export` |
| FR-QA-05 | **必须**标出"分数高但机检扣分多"的异常章（模型自评与机检背离 > 10 分），供人工复核 | M | 规则书 §5.6 |

### 3.8 轨迹台（TR）

| 编号 | 需求 | 优先级 | 追溯 |
| --- | --- | --- | --- |
| FR-TR-01 | 系统**必须**把每次运行追加写 `run` + `run_event`（append-only，**不得** UPDATE/DELETE） | M | §9.2 |
| FR-TR-02 | 轨迹**必须**能展示单次 run 的完整时间线：system/user/assistant/reasoning/tool/inject/gate/tx/error | M | §7.6 |
| FR-TR-03 | 详情面板**必须**显示完整请求 payload（消息、模型/purpose、temperature、maxOutputTokens、stream、裁剪前后 token、`context_meta`）、响应（文本/推理/错误）、usage、成本、耗时、工具参数、门控快照 | M | §13.2 |
| FR-TR-04 | **必须**支持"回放"（同模型重跑）与"分叉"（换模型重跑，产出新 runId，不改历史）；回放/分叉同样受项目、单章与每日预算硬闸约束 | M | §13.2 |
| FR-TR-05 | **必须**支持导出诊断包（脱敏：去掉密钥与绝对路径，保留 hash），供 issue 提交 | M | §13.3 |
| FR-TR-06 | 不变量测试**必须**存在：由 `run_event` 重建的请求 `==` 原始请求（字段级） | M | §13.1 |

**AC-TR-01**：Given 一次完成的模型调用 run，When 打开轨迹台，Then 可见模型、purpose、temperature、maxOutputTokens、stream、完整 system/user 消息、assistant 文本/推理、usage token、成本、耗时、requestHash 与 context_meta；可切换事件流与原始 JSON。

### 3.9 插件体系（PLG）

| 编号 | 需求 | 优先级 | 追溯 |
| --- | --- | --- | --- |
| FR-PLG-01 | 系统**必须**支持 8 类贡献点插件：`provider:llm`、`provider:store`、`tool`、`agent`、`stage`、`gate`、`rulepack`、`ui/exporter/theme`；`plugin.yaml` 的 `kind` 枚举为 10 个独立取值（`ui`/`exporter`/`theme` 分列，合并计为 1 类） | M | 架构书 §5.1、规则书 §12.1 |
| FR-PLG-02 | 插件**必须**由 `plugin.yaml` 声明；`apiVersion/id/name/version/kind/engines/entry` 缺失即拒绝加载，`permissions/config/trust` 可缺省并按空值归一化；入口 `definePlugin` 的 `id/name/version` **必须**与清单一致 | M | §5.2 |
| FR-PLG-03 | 插件**必须**在独立沙箱进程装载，崩溃**不得**影响主进程与其它插件（标 `failed` 并继续）；子进程 → 宿主消息**必须**经 schema 校验，贡献点数量受上限约束，非法工具结果归一化为 `INK_PLUGIN_CRASHED`；SDK `define*` **必须**做运行时校验，`ctx.manifest/permissions` **必须**冻结，工具 `validate` 失败返回 `INK_SCHEMA_FIELD_MISSING`；`net` 方法/头/体受限，`secretRef` 由宿主代填且不返回明文 | M | §5.3 |
| FR-PLG-04 | 插件**必须**支持热重载：连续 3 次失败降级为"禁用并告警" | M | §5.3 |
| FR-PLG-05 | 插件安装**必须**校验 `checksum`、包摘要与 `plugin.yaml` 字节摘要；包内清单 `id` / `version` / `repository` **必须**与市场条目一致；可选 ed25519 清单签名**必须**验签并钉住 keyId；校验失败 `INK_PLUGIN_SIGNATURE_INVALID` | M | §5.3 |
| FR-PLG-06 | 含 `net` / `fs.write` 权限的插件安装时**必须**触发 **G-E** 逐项授权；权限升级需重新授权 | M | 设计书 §6.4、规则书 §12.2 |
| FR-PLG-07 | 禁用插件后 UI 贡献点**必须**完全消失且不报错；卸载**必须**逆序执行 disposer，5s 超时强杀；runtime dispose 超时/失败时按 `pluginId` 兜底清理注册表 | M | §5.3 |
| FR-PLG-08 | 插件台**必须**显示：来源、版本、权限摘要、状态、最近错误、"谁覆盖了谁"（同名 agent/stage 覆盖关系） | M | §7.7 |
| FR-PLG-09 | 系统**必须**提供"开发模式"：本地目录直接装载（`--unsafe-dev`）、HMR、控制台日志回传 | S | §5.3 |
| FR-PLG-10 | 系统**应当**支持从 GitHub topic `inkcube-plugin` 发现并安装插件（latest Release 的 `inkplugin.json` + `<id>-<version>.inkpkg`），可换自定义 JSON 索引或设 `off` 关闭在线市场，并支持离线 `.inkpkg` 安装 | S | §5.4 |
| FR-PLG-11 | 至少 1 个 `provider:llm` 与 1 个 `provider:store` **必须**处于启用态，否则拒绝启动（`INK_PLUGIN_REQUIRED_MISSING`）；当前桌面以宿主内置 Provider 满足该语义，见 `docs/deviations.md` #4 | M | §5.1 |

**AC-PLG-01**：Given 20 个示例插件全部装卸 3 轮，When 卸载完成，Then 注册表条目为 0、UI 插槽为空、进程退出、无残留定时器/文件句柄（内存与句柄快照对比为零增长）。

### 3.10 多智能体与夜航（AGT）

| 编号 | 需求 | 优先级 | 追溯 |
| --- | --- | --- | --- |
| FR-AGT-01 | 系统**必须**内置 8 个角色：planner / worldsmith / caster / outliner / drafter / reviewer / continuity / showrunner，定义于 `agents/*.yaml` | M | §7.1 |
| FR-AGT-02 | 每个角色**必须**声明 `allowedTools`（最小权限）、`temperature`、`maxOutputTokens`、`budget`、`outputSchema`、`onFailure` | M | §7.1 |
| FR-AGT-03 | 角色**必须**可被同名插件覆盖，覆盖关系在插件台可见 | M | §7.1 |
| FR-AGT-04 | 系统**必须**支持子代理（`dispatch`）：共享 `traceId`、独立 `runId`，结果聚合后由主代理裁决；`packages/agent` 已提供 `dispatch()`，桌面流水线尚未启用 | M | §7.2 |
| FR-AGT-05 | Agent Loop **必须**有终止条件：产物满足契约 / `maxSteps`（默认 12）/ 预算耗尽 / 用户中止 | M | §7.2 |
| FR-AGT-06 | 工具调用**必须**先过 schema 校验与权限校验；参数非法回灌错误但不计入重试上限 | M | §7.3 |
| FR-AGT-07 | 夜航**必须**支持参数：章数上限（面板默认 5，来自 `DEFAULT_NIGHT_RUN_CHAPTERS`）、预算上限（默认 8 元，来自 `DEFAULT_NIGHT_RUN_BUDGET_CENTS`）、质量下限（默认 120）、是否自动修订、异常策略（挂起/跳过） | M | §6.3 设计书 |
| FR-AGT-08 | 夜航**不得**跳过门控；PG-07 分数未达标或仍有未解决评审 blocker **不得**自动归档；预算耗尽**必须**挂起而非降级；G-B/G-C 未确认时**必须**在模型调用前停止 | M | §6.3 |
| FR-AGT-09 | 夜航结束**必须**产出日报（每章得分/字数/被拒次数/花费），未达标章标黄待人工 | M | §6.3 |
| FR-AGT-10 | 同项目 pipeline **必须**互斥（桌面实现为 `ProjectOperationLocks`）；跨项目并发上限 `min(4, cores/2)` 为规划目标，当前未设全局并发队列 | M | §7.2 |

### 3.11 导入导出（IO）

| 编号 | 需求 | 优先级 | 追溯 |
| --- | --- | --- | --- |
| FR-IO-01 | **必须**支持导入 `.txt`/`.md` 既有稿：按章标题正则切分（规则可配），生成 `chapters/` 并写 `ledger/import-pending.yaml` 标 `needsReview`；模型辅助账本抽取当前尚未自动执行 | M | §6.1 |
| FR-IO-02 | **必须**支持导出 Markdown 与纯文本（按卷/章合并，可选目录）；蓝图/章卡阶段预建但尚未写入正文的占位章**不得**导出为空章 | M | §6.5 |
| FR-IO-03 | **应当**支持导出 DOCX 与 EPUB 3 | S | §6.5 |
| FR-IO-04 | **应当**支持导出"平台投稿包"：按平台规则的章节切分、字数、命名、简介、标签、13 项自查报告；投稿包只包含已写章节，连续章号按卷内递增校验 | S | 规则书 §7 |
| FR-IO-05 | **必须**支持整项目打包（`.inkproject` = zip：文件 + db 快照 + manifest）与还原 | M | §9.1 |

**AC-IO-01**：Given 一份 30 万字 txt（含"第一章/第1章/楔子"混排），When 导入，Then 切分结果以预览表呈现，用户可修正边界后才落盘；落盘后每章 `status=P3`，`revision(kind=draft, actor=human:import)`。

### 3.12 设置（SET）

| 编号 | 需求 | 优先级 | 追溯 |
| --- | --- | --- | --- |
| FR-SET-01 | **必须**提供模型设置：`models.yaml` 能力表、角色→模型映射、探测结果（上下文/输出上限/是否支持 tools/json/thinking/价格） | M | §2.2、ADR-10 |
| FR-SET-02 | **必须**提供 API Key 管理：密钥存系统钥匙串/加密文件，UI 只显示后 4 位；**不得**落明文到项目目录或日志 | M | §12.3 |
| FR-SET-03 | **必须**提供预算设置：项目预算、单章上限、夜航上限、日上限；超限行为可配（挂起/提醒） | M | §6.5 `ctx.cost` |
| FR-SET-04 | **必须**提供主题设置（亮/暗/跟随系统、字号 90%–140%、减少动效），并尊重 `prefers-reduced-motion`；亮色次级文本与状态色在 `bg-0`/`bg-2` 上对比度 ≥ 4.5:1 | M | §8 设计书 |
| FR-SET-05 | **必须**提供语言设置（v1 中文，`en-US` 骨架），错误码与规则码不翻译 | M | §11 设计书 |
| FR-SET-06 | **必须**提供数据管理：备份位置、保留份数、立即备份、打开数据目录、导出全部数据（zip） | M | §9.3 |
| FR-SET-07 | **必须**提供插件源设置（默认 GitHub topic `inkcube-plugin`，可换自定义 JSON 索引或关闭）与"开发者模式"开关 | S | §5.4 |
| FR-SET-08 | **必须**提供诊断：版本信息、迁移版本、日志级别、生成诊断包、手动检查更新、自动检查更新开关与官方发布页入口；关闭窗口默认隐藏到托盘；运行日志**必须**落盘到数据目录 `logs/` 并轮转，诊断包附带最近日志且脱敏 | M | §13.3 |

### 3.13 检索与上下文装配（SRH）

| 编号 | 需求 | 优先级 | 追溯 |
| --- | --- | --- | --- |
| FR-SRH-01 | 系统**必须**提供跨正文/设定/账本的统一检索（`ctx.search.query`），支持中文分词与模糊匹配 | M | §6.5 |
| FR-SRH-02 | 角色上下文**必须**按角色装配：稳定规则/评分口径/输出契约/风格目标进 system，章卡/前文/摘要/账本/当前正文/问题清单进 user；执笔、评审、连续性**必须**拿到上一章与上上章完整正文、近 5 章摘要、handoff、账本与当前章数据；关键块 required，不得为省 token 静默丢弃 | M | §6.5 设计书、§6.6 架构书 |
| FR-SRH-03 | 裁剪结果**必须**产出 `context_meta.v2`：记录 `role_rules`（system）与 user 块，说明"少了什么、去哪取"（可点击跳转） | M | 规则书 §13 |
| FR-SRH-04 | 每章归档**必须**产出**一张**摘要卡（10 字段：主线推进/场景/cast/道具变动/时间跨度/伏笔动作/情绪曲线/钩子/风险/下章接口），由 P8 定稿、P9 落盘；handoff 必须写清角色知识边界与下一章必须承接的事实 | M | 规则书 §4 PG-13 |
| FR-SRH-05 | 装配结果**必须**进轨迹台，"每个角色到底看到了什么"可查；每条规则必须有消费方，禁止孤立规则 | M | §13.1、规则书 §6.7 |

---

## 4. 非功能需求（NFR）

### 4.1 性能（PERF）

| 编号 | 需求 | 指标 | 验证 |
| --- | --- | --- | --- |
| NFR-PERF-01 | 冷启动到书架可交互 | ≤ 1.5s（中端机；不含模型探测） | 启动打点 + CI 基准 |
| NFR-PERF-02 | 打开 600 章项目并渲染质量表 | ≤ 400ms | 600 章夹具 |
| NFR-PERF-03 | 章节状态查询 p95 | ≤ 20ms | SQLite 索引 + 压测脚本 |
| NFR-PERF-04 | 门控求值（单章，含 67 条机检） | p95 ≤ 50ms | 微基准 |
| NFR-PERF-05 | 稿件台输入延迟（5 万字章） | ≤ 16ms/键（60fps 不掉帧） | 手工 + 性能面板 |
| NFR-PERF-06 | 归档事务（含 readback） | ≤ 800ms（不含模型时间） | 事务基准 |
| NFR-PERF-07 | 轨迹查询（10 万事件） | ≤ 300ms（分页 200 条） | 索引 `ix_event_run` |
| NFR-PERF-08 | 内存常驻（空载） | ≤ 380MB（Main+Host+Renderer 合计） | 计时采样 |

> 参考基准：对照引擎在 600 章夹具上 `status` p95 曾达 1.7s，InkCube 以"文件为真相 + SQLite 索引"必须做到 ≤ 20ms（架构书 §9.1）。

### 4.2 可靠性（REL）

| 编号 | 需求 | 指标 |
| --- | --- | --- |
| NFR-REL-01 | 崩溃/断电不产生半归档 | 故障注入 200 次，`partial` 100% 可回滚，0 数据丢失 |
| NFR-REL-02 | 事务幂等 | 重复归档返回同 `txid`，文件 hash 不变 |
| NFR-REL-03 | 插件崩溃隔离 | 单插件崩溃 100% 不影响主流程 |
| NFR-REL-04 | 长跑稳定 | 夜航连跑 10 章无内存泄漏（RSS 增长 < 10%） |
| NFR-REL-05 | 模型不可用降级 | 429/5xx 退避 3 次后挂起并保留断点，**不得**丢产物 |

### 4.3 数据与安全（SEC/DATA）

| 编号 | 需求 | 说明 |
| --- | --- | --- |
| NFR-SEC-01 | 渲染进程必须 `contextIsolation:true`、`sandbox:true`、`nodeIntegration:false`，preload 只暴露 `window.ink` | 架构书 §11.1 |
| NFR-SEC-02 | 所有 IPC 参数在主进程入口用 zod 校验，非法 `INK_IPC_INVALID` | §11.1 |
| NFR-SEC-03 | 插件经 `ctx` 默认无网络、无任意 fs；`fs` 仅白名单 glob（当前 `$project` 解析为 userData，见 deviations #7）；`net` 默认 15s 超时与单次 4MB 响应上限 | §12.2 |
| NFR-SEC-04 | 密钥不落明文：不进日志、不进轨迹 payload、不进导出包 | §12.3 |
| NFR-SEC-05 | 提示注入防护：外部素材（导入文本、插件资料、工具结果）标记为 `untrusted` 并加边界标记，不得改变系统指令与门控阈值 | 规则书 §16 |
| NFR-DATA-01 | 数据可迁移：`.inkproject` 含 `schema_version`，跨版本升级必须提供迁移路径 | §9.3 |
| NFR-DATA-02 | 降级写禁止：`schema_version` 高于代码 → `INK_SCHEMA_TOO_NEW` 拒绝启动 | §9.3 |
| NFR-DATA-03 | 备份：每日 `VACUUM INTO`，保留 7 份；项目级保留 5 份（可配） | §9.3 |
| NFR-DATA-04 | 隐私：零遥测；除用户配置的模型端点、可关闭的插件市场发现（GitHub Search API / Release 资产）与版本更新检查外**不得**发起任何外部请求 | ADR-09 |

### 4.4 可维护性与可测试性（MAINT）

| 编号 | 需求 | 指标 |
| --- | --- | --- |
| NFR-MAINT-01 | 内核零业务 import：`packages/kernel` 不得 import 任何 `plugins/*`（官方插件包） | CI 依赖图断言 |
| NFR-MAINT-02 | `packages/**/src` 每文件语句 / 分支 / 函数 / 行覆盖率 ≥ 85% | `vitest.config.ts` 的 `perFile: true` 门禁 |
| NFR-MAINT-03 | 每条门控至少 4 个夹具：通过 / blocking / 边界各 ≥ 1，第 4 条为 advisory 例（**仅** PG-11、PG-14 有此分支）或第二边界例；合计 60（口径见规则书 §18.1） | 夹具完整性脚本 |
| NFR-MAINT-04 | 类型严格：`strict: true`、无 `any`（例外需 `// eslint-disable` 且计数不增长） | `vue-tsc --noEmit` |
| NFR-MAINT-05 | 反假绿：禁止 `--passWithNoTests`；测试数为 0 视为失败 | CI 脚本 |
| NFR-MAINT-06 | ADR 覆盖所有不可逆决策，变更需追加 ADR | 评审清单 |

### 4.5 可用性与可访问性（UX/A11Y）

| 编号 | 需求 |
| --- | --- |
| NFR-UX-01 | 任何长任务必须可见进度 + 可中止 + 可恢复 |
| NFR-UX-02 | 错误必须可行动：错误码 + 中文解释 + 一个主行动（重试/改配置/查看日志） |
| NFR-A11Y-01 | 全功能键盘可达；焦点环 2px `--ink-accent`；不做 `outline:none` |
| NFR-A11Y-02 | 正文对比度 ≥ 7:1（AAA 正文级），控件 ≥ 4.5:1 |
| NFR-A11Y-03 | 阶段轨/门控灯带 `role="list"` + 中文 `aria-label`；流式输出 `aria-live="polite"` |
| NFR-A11Y-04 | `prefers-reduced-motion` 时关闭 shimmer/过渡 |

### 4.6 兼容与可移植（COMPAT）

| 编号 | 需求 |
| --- | --- |
| NFR-COMPAT-01 | Windows 10 1809+ / macOS 13+ / Ubuntu 22.04+（AppImage + deb） |
| NFR-COMPAT-02 | Node ≥ 24.9.0（构建与 Electron 主进程运行时）、Electron 45.x |
| NFR-COMPAT-03 | 窗口最小 1024×700；1280×800 完整布局；支持 100%–200% 缩放与多显示器 |
| NFR-COMPAT-04 | 中文字体回退链完整（思源宋/黑 → 系统），无方块字 |

### 4.7 成本（COST）

| 编号 | 需求 | 指标 |
| --- | --- | --- |
| NFR-COST-01 | 单章成本预估误差 | ≤ ±20%（基于 `model_capability` 价格 + token 预估） |
| NFR-COST-02 | 前缀缓存复用 | system 与书级前缀跨章逐字稳定；同书稳定前缀命中率 ≥ 50%（`cache_hit_tokens / tokens_in`），并提供 `check:cache` 真实探针 |
| NFR-COST-03 | 预算硬闸 | 超限即停，误差 ≤ 1 次调用成本 |
| NFR-COST-04 | 推理成本纪律 | high/max 下禁止复述规则、预写正文与反复自评；结构化修复关闭思考，只补字段/改类型 |

---

## 5. 数据与内容需求

| 编号 | 需求 | 说明 |
| --- | --- | --- |
| DR-01 | 字数口径**必须**唯一：`countChars(text)` 排除空白与 Markdown 标记符，含标点；引擎、UI、门控共用同一实现 | 规则书 §11.1 |
| DR-02 | 引号风格**必须**项目级统一（`ascii` 直引号 / `curly` 弯引号），由 `project.quotes` 决定 | 规则书 §11.2 |
| DR-03 | 章节文件命名**必须** `chapters/chapter-NNN.md`（三位补零），标题写在正文首行 `# ...` | 架构书 §9.1 |
| DR-04 | 中间产物**必须**为 YAML（`plans/`、`reviews/`、`checks/`、`summary/`、`handoff/`），并带 `schema` 版本字段 | §10 |
| DR-05 | 所有时间**必须** ISO-8601 带时区；故事内时间用可排序字符串（`时间线` 表） | §9.2 |
| DR-06 | 中文标点**必须**全角，数字与英文可用半角；破折号 `——`，省略号 `……` | 规则书 §11.2 |
| DR-07 | 章节正文**不得**含 HTML、模板占位符、AI 自述语（"作为 AI"） | 规则书 §6 `R-L` |

---

## 6. 约束与假设

### 6.1 技术约束（硬）

1. 技术栈锁定：**TypeScript + Vue 3 + Electron + Cordis（`@deepseek-ai/cordis`）+ YAML + SQLite**。
2. 依赖必须使用 **0.1.55 `pnpm-lock.yaml` 锁定版本**（版本矩阵见架构书 §2），升版需过契约测试。
3. UI 组件库锁定 **Naive UI 2.45.3**（ADR-06），样式层 **UnoCSS**，不使用 SCSS 主题体系。
4. 模型接缝锁定 **DeepSeek OpenAI 兼容接口**，但模型 ID **不得硬编码**（ADR-10）。
5. 单一写入口：桌面端只有 `WorkspaceService` 可写 `chapters/` 与 `ledger_*`；插件不得直接写（`INK_WRITE_FORBIDDEN`），只能使用受控上下文 API。

### 6.2 假设

| 编号 | 假设 | 若不成立的影响 |
| --- | --- | --- |
| A-01 | 用户拥有可用的 DeepSeek API Key 且有网络 | 首成功流程无法完成，需本地模型插件 |
| A-02 | 单章 2–6k 字，单本 60–200 万字 | 超出后索引与检索需重新评估 |
| A-03 | 用户接受"门控可能误杀，但可单条豁免" | 信任成本上升 |
| A-04 | 模型价格按 token 计价且相对稳定 | 预算预估失准（有 ±20% 容忍） |

### 6.3 依赖的外部事实（不稳定，需可配置）

- DeepSeek 模型 ID、上下文长度、输出上限、价格口径存在版本差异（V3.2 与 V4 并存期）。**需求侧结论**：所有相关数值必须来自 `models.yaml` + 运行时探测，**不得**写死在需求与代码里。

---

## 7. 优先级排期与里程碑映射

| 里程碑 | 周期 | 覆盖的 FR 域（Must） | 出口标准 |
| --- | --- | --- | --- |
| **M0 内核** | 4 周 | PRJ-01..02、PLG-01..04/07/11、SET-01..02 | 20 个示例插件装卸零残留；权限拒绝路径可演示 |
| **M1 引擎** | 6 周 | PIPE-01..09、GATE-01..04/06..08、WB-01/03..04/06..07、SRH-01..04、IO-02/05 | headless 全流程归档 + 崩溃恢复 + 门控夹具 60 条（15 门控 × 4 类）全绿 |
| **M2 工作台** | 6 周 | ONB-01..04、MS-01..06/08、QA-01..03/05、TR-01..03/06、SET-03..06 | 设计验收 10 项全绿；P0–P9 全 UI 闭环 |
| **M3 多智能体** | 4 周 | AGT-01..10、PIPE-10、TR-04、IO-01 | 夜航连跑 10 章，阻断率 < 25% |
| **M4 生态** | 持续 | PLG-05/06/08..10、GATE-05/09、QA-04、IO-03/04、MS-07、TR-05、SET-07..08、WB-05 | 第三方插件 ≥ 3 个可用；市场可安装 |

**Won't（v1）**：NG1–NG6 全部；`stage` 类型插件的可视化编排器（先给 YAML）。

---

## 8. 验收与 DoD

### 8.1 单条 FR 的 DoD

1. 代码合入主分支，`vue-tsc --noEmit` 与 eslint 零错误。
2. 有对应测试（至少：正常路径 1 + 边界 1 + 失败路径 1）；测试数不得为 0 而通过。
3. 涉及判定的（门控/评分/机检）必须有夹具与期望输出快照。
4. 用户可见行为有文案（zh-CN i18n key），错误态有错误码。
5. 若改变架构或数据，追加 ADR 与迁移脚本。

### 8.2 版本 DoD（v1.0 发布门槛）

- [ ] 设计书 §12 的 10 项设计验收全绿。
- [ ] 规则书 §4 的 15 条门控各有 ≥ 4 夹具（通过/blocking/边界/（advisory 或第二边界），规则书 §18.1），合计 60 条，且 `tests/fixtures/` 中正例全部不误杀。
- [ ] 故障注入 200 次零数据丢失；`partial` 全部可回滚。
- [ ] 轨迹不变量测试（`rebuild(request) == request`）通过。
- [ ] 600 章夹具性能达标（NFR-PERF-02/03）。
- [ ] 离线可启动、可编辑、可导出；仅模型调用需网络。
- [ ] 三平台各出安装包并通过冒烟清单（安装/首启动/建项目/跑一章/导出/卸载）。

### 8.3 反假绿纪律（验收必查）

| 反模式 | 检查手段 |
| --- | --- |
| 测试全跳过仍绿 | 断言实际执行用例数 ≥ 计划数 |
| 门控只测"通过" | 夹具必须含 blocking / 边界 各 1 例，并含 advisory 例或第二边界例（规则书 §18.1 四类，合计 15×4=60） |
| UI 截图代替行为验证 | 关键路径用 Playwright 断言 DOM 状态与 DB 副作用 |
| 性能"感觉很快" | 基准脚本入库，回归阈值 10% 报警 |

---

## 9. 需求追溯矩阵（节选）

| FR | 架构模块/服务 | 关键测试 | 里程碑 |
| --- | --- | --- | --- |
| FR-ONB-03/05 | `BlueprintPipeline` + `materials/` manifest | `tests/engine/blueprint-materials.spec.ts`、`tests/engine/materials.spec.ts` | M2 |
| FR-PIPE-04/05 | `WorkspaceService` + journal + `ctx.workspace` | `tests/engine/archive.spec.ts` | M1 |
| FR-GATE-01..03 | `ctx.gates` + `ctx.rules` | `tests/gates/gates.spec.ts`（60 夹具 = 15 门控 × 4 类） | M1 |
| FR-GATE-06/07 | `machine_score` + 评分器 | `tests/engine/scoring.spec.ts` | M1 |
| FR-WB-01..07 | `ctx.ledger` + `ledger_*` 表 | `tests/engine/ledger-manual.spec.ts`、`workspace.spec.ts` | M1 |
| FR-SRH-02/03 | `ctx.search` + brief 装配器 | `tests/engine/context.spec.ts`、`role-context.spec.ts` | M1 |
| FR-MS-02..06 | `ctx.ui` 插槽 + Tiptap + `revision` | `tests/e2e/interactions.spec.ts`、`tests/engine/workspace.spec.ts` | M2 |
| FR-TR-01..06 | `ctx.trace` + `run_event` | `tests/engine/trace.spec.ts` | M1/M2 |
| FR-PLG-01..07 | Cordis 装载器 + 沙箱 + 权限 | `tests/kernel/loader.spec.ts`、`tests/kernel/sandbox.spec.ts` | M0 |
| FR-PLG-01/03 | 内置插件工具桥 `plugins.invokeTool` + 文风雷达 | `tests/plugins/prose-radar.spec.ts`、`tests/contract/ipc-validation.spec.ts`、`tests/electron/pages.spec.ts` | M4 |
| FR-PLG-01/03 | 修订罗盘 `revision.impact` + 稿件台入口 | `tests/plugins/revision-compass.spec.ts`、`tests/electron/pages.spec.ts` | M4 |
| FR-AGT-07..09 | `ctx.agents` + `ctx.cost` | `tests/engine/nightrun.spec.ts`、`nightrun-pipeline.spec.ts` | M3 |
| FR-PIPE-10 | `NightChapterPipeline` + CLI `init` / `generate` | `tests/system/cli-generate.spec.ts` | M3 |
| FR-IO-01/05 | `ctx.export` + 打包器 | `tests/engine/import.spec.ts`、`bundle.spec.ts` | M3 |

---

## 10. 风险与开放问题

### 10.1 风险

| 编号 | 风险 | 影响 | 应对 | 关联需求 |
| --- | --- | --- | --- | --- |
| RISK-01 | Cordis 4.x API 漂移 | 插件生态破裂 | vendor 锁定 + 契约测试；适配层按实际 API 差异补充 | FR-PLG-01..04 |
| RISK-02 | 门控误杀 | 作者弃用 | 新码先 `advisory` 一个版本；`exemptions` 单条豁免；真实稿反例集回归 | FR-GATE-05 |
| RISK-03 | 评分主观化（优化指标而非好看） | 产出"应试作文" | 5 维机检 + 3 段阅读证明 + 机检/自评背离告警 | FR-GATE-06/08、FR-QA-05 |
| RISK-04 | 长文成本失控 | 单本超预算 | 前缀缓存 + 摘要卡 + 分级模型（Flash 写 / Pro 审） | NFR-COST-01..03 |
| RISK-05 | 插件权限滥用 | 安全事故 | 最小权限 + 沙箱 + 升级重授权 + 审计 | NFR-SEC-03 |
| RISK-06 | SQLite 单写者争用 | 卡顿 | 单写者队列 + 读连接池 + 同章写合并 | NFR-PERF-06 |
| RISK-07 | 模型口径变化（V3.2/V4 并存） | 预算与裁剪失准 | 能力表 + 探测 + 覆盖（ADR-10） | FR-SET-01 |

### 10.2 开放问题（需在 M1 前定稿）

| 编号 | 问题 | 影响 | 建议 |
| --- | --- | --- | --- |
| OQ-01 | ~~12 题材与 8 风格包的具体清单与目标值~~ **已定稿** | PG-02、规则书 §11.6 | 枚举清单已在《规则书》§11.6 固化为唯一权威（`genre` 12 类 / `platform` 5 值 / `style_pack` 9 值）；**剩余未决仅为各风格的阈值标定值**（需真实稿标定，不阻塞 M0–M2） |
| OQ-02 | 67 条机检码中哪些 advisory 可升 blocker | 误杀率 | 新码先 `advisory`，跑 50 章真实稿后按 §9.3 升级 |
| OQ-03 | 子代理并行度上限（成本 vs 时延） | 夜航时长 | 默认 3，实测后调 |
| OQ-04 | EPUB/DOCX 导出保真度（表格/图片） | 投稿可用性 | v1 仅文本级，图片走占位 |
| OQ-05 | 插件市场签名密钥托管方案 | 供应链安全 | 官方密钥离线冷存 + 双人复核 |

---

## 11. 变更管理

1. 需求变更**必须**提 PR 修改本册并标注 `[CHANGE]` 与理由；影响门控/评分者**必须**同步改《规则书》并升 `rulepackVersion`。
2. 删除需求**必须**保留编号并标 `REMOVED`（不重用编号），避免追溯断链。
3. 每季度复核 `OQ-*`，关闭或转为需求。

---

## 附录 A：FR 索引（速查）

| 域 | 编号区间 | 条数 |
| --- | --- | --- |
| PRJ 项目 | FR-PRJ-01..09 | 9 |
| ONB 开书 | FR-ONB-01..06 | 6 |
| PIPE 流水线 | FR-PIPE-01..10 | 10 |
| GATE 门控评分 | FR-GATE-01..10 | 10 |
| MS 稿件台 | FR-MS-01..08 | 8 |
| WB 设定集账本 | FR-WB-01..07 | 7 |
| QA 质量台 | FR-QA-01..05 | 5 |
| TR 轨迹台 | FR-TR-01..06 | 6 |
| PLG 插件 | FR-PLG-01..11 | 11 |
| AGT 多智能体 | FR-AGT-01..10 | 10 |
| IO 导入导出 | FR-IO-01..05 | 5 |
| SET 设置 | FR-SET-01..08 | 8 |
| SRH 检索装配 | FR-SRH-01..05 | 5 |
| **合计** | | **100** |

其中 **Must 89 条、Should 11 条、Could 0 条**（Could 项统一以 `OQ-*` 形式留在 §10.2，待标定后转正式需求）。
