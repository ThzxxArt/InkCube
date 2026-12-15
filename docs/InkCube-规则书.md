# InkCube 规则书

> **版本**：v1.1.1（`rulepackVersion: 1.1.1`）｜ **日期**：2026-12-15 ｜ **状态**：规范性文件（Normative）
> **效力**：本册是 InkCube 的**唯一判定权威**。任何代码、文档、提示词与本册冲突时，以本册为准；修改本册必须同时升 `rulepackVersion` 并跑完全部门控夹具回归。
> **优先级**：**《规则书》>《架构书》>《设计书》**；《需求书》只引用本册，不重定义。
> **规范性关键词**：**必须**（MUST）/ **不得**（MUST NOT）/ **应当**（SHOULD）/ **可以**（MAY）。所有"必须"项均由代码强制执行，违反即产生对应错误码并阻断。

---

## 目录

1. 规范体系与编号
2. 流水线阶段规范（P0–P9）
3. 阶段产物契约
4. 门控规范（PG-01…PG-15）
5. 评分规范（15 维 / 150 分）
6. 机检规则码全表（67 条）
7. 投稿自查（13 项）
8. 风格包规范（8 包）
9. 规则包结构、编译断言与豁免
10. 错误码全表
11. 数据与编码规范
12. 插件规范
13. 任务书契约与上下文装配
14. 账本规范（8 账本）
15. 事务、回滚与恢复
16. 智能体行为规范
17. 日志、轨迹与审计
18. 测试与验收规范
19. 合规与伦理
附录 A 门控速查表 ｜ 附录 B 规则码速查 ｜ 附录 C 变更记录

---

## 1. 规范体系与编号

### 1.1 五类规范对象

| 类别 | 编号形态 | 数量 | 谁执行 | 效力 |
| --- | --- | --- | --- | --- |
| 门控 | `PG-nn` / `XG-<slug>` | 15 + 可扩展 | `ctx.gates`（纯函数） | blocking 即阻断 |
| 评分维度 | `R-W-nn` | 15（合计 150 分） | 评分器（model / machine / hybrid） | 决定是否过门槛 |
| 机检规则码 | `R-<组>-nn` | 67 | `ctx.rules.lint()` | blocker 阻断，advisory 提示 |
| 自查项 | `S-nn` | 13 | 引擎 + 模型 | 投稿包完整性 |
| 错误码 | `INK_<DOMAIN>_<REASON>` | 见 §10 | 全链路 | 中断并给出可行动文案 |

### 1.2 三级严重度

| 级别 | 含义 | 流水线行为 | UI |
| --- | --- | --- | --- |
| `blocking` | 不可放行 | 停在当前阶段，**必须**修订或人工豁免 | 红色断点 + 全量列表 |
| `advisory` | 建议修复 | 放行，但计入 `advisory_json` 与质量分 | 黄色徽标 |
| `report` | 仅记录 | 放行，只入轨迹与报表 | 灰色文本 |

### 1.3 判定来源（provenance）

| 来源 | 含义 | 约束 |
| --- | --- | --- |
| `machine` | 纯代码计算 | 结果确定，**不得**被模型覆盖 |
| `model` | 模型判定 | **必须**附证据（引文/字段） |
| `hybrid` | 机检给边界，模型给结论 | 模型只能在机检区间内取值 |

### 1.4 版本与兼容

- `rulepackVersion` 采用 `MAJOR.MINOR.PATCH`：新增规则码 = MINOR；修改阈值/级别 = MAJOR（会使旧章重判）；文案修正 = PATCH。
- 任务书 digest 含 `rulepackVersion`，版本变更后旧任务书失效（`INK_BRIEF_STALE`），**不得**跨版本提交。
- 已归档章**不因规则升级自动重判**；质量台提供"按当前规则重算"的显式操作（产出新 `gate_result`，不改正文）。
- **编制期豁免（pre-release fold-in）**：在基线**首次发布（打 tag / 交付客户）之前**，本册尚不存在任何已归档章，故编制期的阈值、级别、阻断集合修订**不单独升版**，一律在 `1.0.0` 内合并，并在《附录 C · C.0 编制期修订记录》逐条记账。
- **发布后无豁免**：一旦 `1.0.0` 发布，任何阈值/级别/阻断集合变更**必须**按上条升版，不得援引编制期豁免。

---

## 2. 流水线阶段规范（P0–P9）

> 引擎状态机共 **10 个阶段**。相较参考引擎（9 阶段 P1–P9），InkCube 新增 **P0 立项检查**（把"预算/规则包/目录可写"这类工程前置条件显式化），使失败在花费 token 之前发生。

| 阶段 | 名称 | 执行者 | 主产物 | 主要门控 | 退出条件（全满足） |
| --- | --- | --- | --- | --- | --- |
| P0 | 立项检查 | 引擎 | `project` 行、预算预留、规则包绑定 | PG-01, PG-02 | 元数据齐全、目录可写、预算 > 0、规则包编译通过 |
| P1 | 世界观约束 | 模型 `worldsmith` | `plans/chNNN.world.yaml` | PG-01, PG-05, PG-10 | 世界切片满足本章需要，引用的实体全部已登记 |
| P2 | 章卡计划 | 模型 `outliner` | `plans/chNNN.chapter.yaml` | PG-01, PG-05, PG-13 | 5–8 节拍，每节拍有 goal/obstacle/turn，章末钩子已声明 |
| P3 | 初稿 | 模型 `drafter` | `chapters/chapter-NNN.md` | PG-01, PG-03, PG-04, PG-14 | 字数在区间、排版合规、风格偏差在容忍内 |
| **P4** | 评审（主链） | 模型 `reviewer` | `reviews/chNNN.review.yaml` | PG-01, PG-07, PG-09 | 总分 ≥ minScore 且 A 组 ≥ 60，证据完整 |
| P5 | 修订（**回路**，不占主链） | 模型 `drafter`（可换） | 覆盖正文（patch 优先） | PG-01, PG-03, PG-04, PG-08, PG-11, PG-14 | 无 blocker、无回归；人工修订不设硬轮次上限，自动修订按设置；完成后回 P4 |
| **P6** | 一致性校验（主链） | 引擎机检 + 模型语义 5 项 | `checks/chNNN.check.yaml` | PG-01, PG-06, PG-10, PG-15 | 机检 blocker 为 0，语义 5 项通过 |
| **P7** | 状态同步（主链） | 模型抽取 + 引擎事务 | `ledger_*` 表 + `state/*.yaml` | PG-12 | 账本 delta 与正文一致，事务 readback 通过 |
| **P8** | 终审（主链） | 模型生成 + 引擎事务 | `reviews/chNNN.final.yaml`（含**摘要卡与 handoff 定稿**） | PG-12, PG-13 | 三端一致、交付契约齐全（摘要卡 10 字段 + handoff 非空） |
| **P9** | 归档交接（主链） | 引擎事务 | 章节目录 + 章索引 + 落盘 P8 产出的 `summary/chNNN.card.yaml`、`handoff/chNNN.yaml` | PG-12 | `committed`；**不改内容**，只落盘与建索引 |

### 2.1 迁移合法性（唯一权威表）

```
idle → P0 → P1 → P2 → P3 → P4 → P6 → P7 → P8 → P9 → done
                       ↑      ↓
                       └ P5 ←┘（P4 不达标 / P6 发现 blocker → 修订，轮次 +1）
P5 → P3（重写整章）
P5 → P6（修订后直接进入一致性校验；必须通过 review.subjectHash 守卫）
P6 → P3（结构性问题，重写）
任意 → 前一阶段（rollback，原因必填）
done → P3（重开，需 G-D 且原因必填）
任意 → idle（abort，丢弃未提交产物，轨迹留 aborted）
```

> **产物归属裁定（唯一口径）**：`summary_card` 与 `handoff` 由 **P8 生成并定稿**（PG-13 校验其字段完整性），**P9 只负责落盘、建索引与事务提交**，不得在 P9 再改内容。

> 主链顺序固定为 **P4 评审 → P6 一致性校验 → P7 状态同步 → P8 终审 → P9 归档**：P5 只是 P4/P6 的**回路**，不占主链位置。这样安排的原因：P6 的机检需要正文已定稿，而 P7 的账本写入必须发生在 P8 终审之前才能被终审核对；P8 之后不再有内容变更，P9 只做交接与归档。此图与《架构书》§8.2 迁移表**逐边等价**，以该表为实现依据。
>
> **快照约束**：P5 修订会改写正文但不会自动重写 P4 评审。因此 P6/P7/P8/P9 提交前必须校验 `review.subjectHash` 与当前正文一致；不一致时直接拒绝并要求重新评审 P4。P7 及之后还要求 `check.subjectHash` 与当前正文一致。`ledger/chNNN.delta.yaml` 同样记录 `subjectHash`，旧正文的账本产物不得通过 P7。

**规则**：
- 除上表与“任意→紧邻前一阶段”外的迁移**必须**被拒绝（`INK_STAGE_ILLEGAL_TRANSITION`），状态不变、不写文件。
- 后退（P6→P3、done→P3、跨阶段回退）**必须**写 `journal(note=原因)`；`done→P3` 还需 **G-D** 人工确认。`P5→P4`、`P6→P5` 属常规回路，不额外要求 reason。
- 每阶段进入即写 `run` 行与 `run_event(kind=system, payload={stage})`。

### 2.2 阶段级预算（默认值，可由 `gates/*.yaml` 覆盖）

| 阶段 | 单章最大调用 | 单章最大输出 token | 备注 |
| --- | --- | --- | --- |
| P1 | 1 | 6,000 | 复用书级世界设定 |
| P2 | 1 | 4,000 | 失败可再试 1 次 |
| P3 | 2 | 16,000 | 分段续写时每段计入 |
| P4 | 1（含 ≤3 子代理） | ≥128,000（含思考，按模型上限） | 子代理共享预算 |
| P5 | 人工按需 / 自动 0–5 | ≥128,000（含思考，按模型上限） | 人工不设硬上限；每轮一条 patch |
| P6 | 1 | 4,000 | 机检不计 token |

---

## 3. 阶段产物契约

所有中间产物**必须**为 YAML 且含 `schema:` 与 `digest:` 字段。`digest = sha256(canonical_yaml(去掉 digest 字段本身))`。

### 3.1 `plans/chNNN.world.yaml`

```yaml
schema: inkcube/world-plan@1
chapter: 12
scope: [location, faction, rule]      # 本章需要哪些切片
slices:
  - id: L-FOGPORT
    title: 雾港
    facts: ['常年浓雾', '码头分东西两区']
    sources: ['ledger_entity:L-FOGPORT']
rules:                                 # 本章生效的世界硬规则
  - '雾中视觉半径 < 5 米'
open_questions: ['东区为何断电']
digest: 'sha256:...'
```

### 3.2 `plans/chNNN.chapter.yaml`

```yaml
schema: inkcube/chapter-plan@1
chapter: 12
title: 第七码头
pov: 沈砚
goal: '拿到走私账本'
obstacle: '码头管事认出他'
cast: [沈砚, 阿棠, 管事老刁]
beats:                                  # 5–8 个，不得多也不得少
  - {id: B1, goal: '混入码头', obstacle: '宵禁盘查', turn: '用鱼筐掩护'}
  - {id: B2, goal: '找到账本', obstacle: '管事在场', turn: '阿棠引开'}
hook: '账本最后一页写着他自己的名字'
word_target: {min: 2600, max: 3400}
foreshadow_actions:
  - {code: FS-004, action: advance}
digest: 'sha256:...'
```

### 3.3 `reviews/chNNN.review.yaml`

```yaml
schema: inkcube/review@1
chapter: 12
subjectHash: 'sha256:...'
scores:                                 # R-W-01..R-W-15 全填
  R-W-01: {score: 12, max: 15, evidence: '首句"雾把码头吃掉了"直接建立压迫感'}
  # ... 省略
total: 118
issues:
  - {code: R-P-01, severity: blocking, anchor: {paragraph: 9, offsetFrom: 0, offsetTo: 6, quote: '他收起账本。'}, fix: '补一个反转钩子'}
proofs:                                 # 3 段阅读证明，逐字引用 ≥ 12 字
  - {kind: strength, quote: '雾把码头吃掉了，连灯都只剩一团黄。'}
  - {kind: weakness, quote: '他收起账本，转身走进雨里。'}
  - {kind: risk, quote: '管事老刁忽然笑了，说了一句他听不懂的话。'}
digest: 'sha256:...'
```

### 3.4 `checks/chNNN.check.yaml`

```yaml
schema: inkcube/check@1
chapter: 12
subjectHash: 'sha256:...'
machine:
  total: 67
  hits:
    - {code: R-F-03, severity: blocking, count: 3, samples: ['"他说，\"走。\"']}
semantic:                               # 5 项模型语义检查（见 §4 PG-06）
  - {id: SEM-03, pass: false, note: '第 7 段阿棠在两地同时出现', anchor: {...}}
verdict: fail
digest: 'sha256:...'
```

---

## 4. 门控规范（PG-01…PG-15）

> 每条门控输出 `GateFinding[]`，结构：
> ```ts
> interface GateFinding {
>   gate: 'PG-07'
>   code: string            // 关联规则码或 SEM-xx
>   severity: 'blocking' | 'advisory' | 'report'
>   message: string         // 中文，可行动
>   anchor?: {paragraph: number, offsetFrom: number, offsetTo: number, quote: string}
>   expect?: unknown        // 期望值（如账本锁定值）
>   actual?: unknown
>   fixHint?: string
> }
> ```
> **D5 原则**：一次求值**必须**返回**全部**失败项，**不得**短路。

### 4.1 总表

| 门控 | 名称 | 默认严重度 | 判定来源 | 作用阶段 | 关联维度/规则 |
| --- | --- | --- | --- | --- | --- |
| PG-01 | 产物存续与结构合规 | blocking | machine | 全部 | — |
| PG-02 | 立项完备性 | blocking | machine | P0 | — |
| PG-03 | 篇幅与字数 | blocking | machine | P3, P5 | R-W-14 |
| PG-04 | 排版与标点硬性 | blocking | machine | P3, P5 | R-W-13、R-F-* |
| PG-05 | 结构与计划保真 | blocking | hybrid | P1, P2, P5 | R-P-05 |
| PG-06 | 连续性与设定一致 | blocking | hybrid | P6 | R-W-15、R-C-*、SEM-* |
| PG-07 | 质量分门槛 | blocking | hybrid | P4 | R-W-01..15 |
| PG-08 | 修订回归控制 | blocking | machine | P5 | — |
| PG-09 | 评审证据完备 | blocking | machine | P4 | — |
| PG-10 | 引用合法性 | blocking | machine | P1, P6 | R-C-11 |
| PG-11 | 平台合规与禁词 | blocking/advisory | machine | P3, P5 | R-X-* |
| PG-12 | 事务与账本一致性 | blocking | machine | P7, P8, P9 | — |
| PG-13 | 交付契约完备 | blocking | machine | P2, P8 | R-P-01 |
| PG-14 | 风格包偏差 | advisory（严格模式可升 blocking） | model（P4 评审） | P4, P5 | R-S-* |
| PG-15 | 机检阻断项清零 | blocking | machine | P6 | R-*-*（全部） |

### 4.2 逐条定义

#### PG-01 产物存续与结构合规

- **管什么**：本阶段应存在的产物是否真的存在、可解析、`schema` 匹配、`digest` 自校验通过、`subjectHash` 与上游一致。
- **判定**：`machine`。读取产物 → 解析 → `schema` 匹配 → 计算 `digest` → 比对。任一失败即 blocking。
- **不通过示例**：`reviews/ch012.review.yaml` 存在但 `subjectHash` 与 `chapter-012.md` 的 hash 不同（正文被改过）。
- **错误码**：`INK_SCHEMA_PARSE_FAILED`、`INK_SCHEMA_VERSION_UNSUPPORTED`、`INK_SCHEMA_DIGEST_MISMATCH`。
- **豁免**：不可豁免（这是完整性前提）。

#### PG-02 立项完备性

- **管什么**：`genre`（12 类之一）、`platform`（5 值之一）、`style_pack`（8 包之一或 `none`）、`words_min < words_max`、`total_chapters ≥ 1`、`min_score ∈ [90,140]`、`budget_cents > 0`、`root_path` 可写、主规则包编译通过、`schema_version ≤ 代码支持`。
- **判定**：`machine`。
- **不通过示例**：`style_pack` 为空字符串（用户跳过第 3 步）。
- **错误码**：`INK_PROJECT_INVALID_FIELD`、`INK_PATH_NOT_WRITABLE`、`INK_RULEPACK_INVALID`、`INK_SCHEMA_TOO_NEW`。

#### PG-03 篇幅与字数

- **管什么**：`countChars(body)` 是否在 `[words_min − tol, words_max + tol]`，`tol = ceil(words_max × 0.05)`；段落数 ∈ [12, 80]；单段 ≤ 260 字。**不要求场景数下限**：单场景章节只要内容完整即可通过。
- **字数合同来源（0.1.46）**：项目设置是默认合同；模型/蓝图自动生成的章卡**必须**跟随项目 `words_min/words_max`，不得用更窄的 `wordTarget` 覆盖。只有作者在章卡表显式保存 `wordTargetSource: manual` 时，本章 `wordTarget` 才作为合同。旧章卡缺少来源标记时按项目设置处理。
- **判定**：`machine`（口径见 §11.1）。
- **不通过示例**：目标 2600–3400，实数 1820（差 780 > 170 容差）。
- **0.1.46 / 0.1.57 / 0.1.61 实现**：P3/P5 的正文输出预算按中文 token 收紧，短章不再强制 1200 token 下限；普通章最多 4 轮、2000–4999 字章节超写最多 6 轮、长章最多 5 轮“字数/结构修复”的定向调用，同时处理字数、段落数 12–80、单段 ≤260 字，修复输出必须落在门控允许区间内。修复稿按“结构问题数量优先、字数距离其次”接受；真实模型仍不达标时按本门控阻断，不静默截断正文。
- **0.1.56 调整**：取消“至少 2 个场景”的强制要求。只有发生真实场景切换时才使用单独一行 `……`；单场景章节不需要任何分隔符，也不因场景数扣 R-W-14 分。
- **错误码**：`INK_GATE_BLOCKED`（code `R-W-14`）。
- **豁免**：不可豁免（字数即商业约束）；夜航可配"补齐"策略而非豁免。

#### PG-04 排版与标点硬性

- **管什么**：`R-F-01..12` 中级别为 `blocking` 的 7 条（01、02、03、05、07、08、10）计数为 0。
- **判定**：`machine`。
- **不通过示例**：正文出现 `**他笑了**`（Markdown 残留 `R-F-01`），或弯直引号混用 `R-F-03`。
- **错误码**：`INK_GATE_BLOCKED`。

#### PG-05 结构与计划保真

- **管什么**：① 章卡节拍数 ∈ [5,8]；② 每个节拍三字段（goal/obstacle/turn）非空；③ 正文实际覆盖节拍 ≥ `ceil(0.8 × 节拍数)`。一个节拍的 goal/obstacle/turn **任一**能在正文中定位即算覆盖，机检复用“任意 4 字窗口 + 去停用词双字覆盖率”，与 R-P-05 同一实现；模型确认是否"真覆盖"；④ P5 修订后不得减少节拍覆盖率；⑤ 章卡 `hook` 必须能在正文中匹配（同一模糊短语匹配；P2 只校验 hook 字段非空）。
- **判定**：`hybrid`。机检给出覆盖率与候选锚点，模型只能回答"覆盖/未覆盖"，**不得**直接改覆盖率数字。
- **不通过示例**：章卡 6 节拍，正文只推进 3 个，其余被跳过。
- **错误码**：`INK_GATE_BLOCKED`（code `R-P-05`）。

#### PG-06 连续性与设定一致

- **管什么**：账本 `locked_json` 字段零漂移；`R-C-01..12` blocking 项为 0；5 项模型语义检查全部通过。
- **5 项语义检查（SEM-01…SEM-05，固定）**：

| ID | 检查 | 判定 |
| --- | --- | --- |
| SEM-01 | 人物行为与既定性格/动机是否矛盾 | model，需引文 |
| SEM-02 | 场景地理与空间关系是否自相矛盾 | model，需引文 |
| SEM-03 | 同一人物是否在同一时刻出现于两处 | model + 机检（cast×location×time 三元组） |
| SEM-04 | 情感/关系变化是否有过渡 | model |
| SEM-05 | 本章是否违背世界硬规则 | model + 机检（规则关键词共现） |

> **实现口径**：`evaluateGates` 只在 `check.semantic` 非空时校验“恰好 5 项且 id 唯一”；为空时 PG-06 只跑机检。单章/夜航生成默认 `semanticCheck: true`，人工 P6 应使用“语义一致性校验”入口，不能只跑 `check` 机检。

- **不通过示例**：账本锁定"沈砚左眼有疤"，正文写"右眼"。
- **错误码**：`INK_GATE_BLOCKED`（code `R-C-03`，`expect/actual` 必填）。
- **豁免**：`advisory` 可单条豁免；`locked` 字段漂移**不得**豁免，只能改正文或先解锁（解锁需 G-D 级确认）。

#### PG-07 质量分门槛

- **管什么**：`total ≥ minScore`（默认 120）**且** `A 组（R-W-01..06）≥ 60/90` **且** 模型/混合维度均 > 0（0 视为未评）；机检维度 0 分是有效低分，不按“未评”处理；**且** `review.issues` 中 `severity=blocking` 且未被 `machineOverrides` 复核的项为 0。
- **判定**：`hybrid`（模型打分 + 机检覆盖，见 §5）。
- **不通过示例**：总分 128，但 A 组 54（文笔漂亮、故事空）；或总分 121，但评审标出 `N-02` 角色知识边界越界。
- **0.1.40 实现**：评审 blocking issue 逐项转成 `PG-07` blocking finding（保留规则码、消息与可定位锚点）；`reviewDetail.pass` 与 `blockingReasons` 同步反映，P4 复审、P8 定稿与 P9 归档都会重跑，不能带 blocker 归档。评审对 `R-P`/`R-L` 机检的 `machineOverrides` 仍按原规则复核。
- **错误码**：`INK_SCORE_BELOW_THRESHOLD`、`INK_GATE_BLOCKED`。
- **豁免**：评分门槛**不得**豁免；评审 blocker 需修订或按规则完成误报复核。夜航遇此**必须**挂起该章而非继续。

#### PG-08 修订回归控制

- **管什么**：① 本轮 `total ≥ 上轮 total − 5`（不许越改越差）；② 本轮**不得**新增 blocker（新增即 blocking）；③ 被修订段落必须与原 issue 锚点相交（防止"改别处应付"）。
- **0.1.40 基线口径**：P5 每次落盘修订正文时，把修订前评分、blocker 码与带锚点的旧问题写入 `state/revision-baseline-NNN.json`；正文再次普通保存会删除该基线。人工 P5 后点“P4 复审”时引擎自动补跑 P5 门控，P8/P9 定稿也会复用同一基线，避免 `saveDraft` 清空旧评分后 PG-08 失效。新增 blocker 按“码集合差”判定，修订前已存在且未修复的 blocker 不算新增；只有完全没碰旧 blocker 锚点时才判“改别处应付”。
- **轮次策略**：人工 P5 修订**不设硬轮次上限**，轮数只用于显示与审计；自动修订由设置页 `autoReviseRounds`（0–5）控制尝试次数。`INK_STAGE_REVISE_LIMIT` 仅保留给历史数据/旧日志识别。
- **判定**：`machine`。
- **不通过示例**：第 8 轮把 blocker 从 2 降到 0，但总分从 126 掉到 108。
- **错误码**：`INK_SCORE_REGRESSION`、`INK_GATE_BLOCKED`。

#### PG-09 评审证据完备

- **管什么**：15 维 `score` 全填（实现按维度满分夹取，未单独比对 `max` 字段）；`proofs` 恰 3 段（strength/weakness/risk），每段 `quote` **逐字 ≥ 12 字**且可在正文定位；每条 issue 若带 `anchor.quote`，必须可在正文定位。模型 `evidence` 字段当前未做逐字校验，阅读证明承担等价证据职责。
- **判定**：`machine`（子串匹配 + 长度 + 结构）。
- **不通过示例**：`evidence: '文笔不错'`（非引文）。
- **错误码**：`INK_PROOF_MISSING`、`INK_PROOF_QUOTE_NOT_FOUND`。

#### PG-10 引用合法性

- **管什么**：正文与计划中出现的专有名词（人名/地名/组织/功法/道具）**必须**能解析到 `ledger_entity`（含 `aliases`）；未登记者要么登记（P7 允许新增），要么视为 blocker（`R-C-11`）。P1 阶段仅校验"计划里引用的实体已存在"。
- **判定**：`machine`（分词 + 词表 + 别名表 + 大写/书名号启发式）。
- **不通过示例**：正文出现"第七码头的老刁"，账本只有"刁管事"且未登记别称。
- **错误码**：`INK_GATE_BLOCKED`、`INK_DELTA_ENTITY_UNKNOWN`。
- **豁免**：龙套可标 `ephemeral: true`（只出现一次、无后续影响），登记后免检。

#### PG-11 平台合规与禁词

- **管什么**：`R-X-01..09`。`R-X-03/06` 为 blocking（共 2 条，见 §6.5 表）；其余默认 advisory。平台禁词与一般敏感内容（R-X-01/02）只作编辑复核提示，不阻断 P4；平台审核由各小说平台编辑负责。
- **判定**：`machine`（词表 + 正则 + 分级表）。
- **不通过示例**：出现真实品牌名 + 贬损语境。
- **错误码**：`INK_GATE_BLOCKED`（code `R-X-0x`）。
- **豁免**：允许单条豁免并记理由（如剧情必需的医学描述）；`R-X-02` 已降为 advisory，不再阻断；`R-X-06` 未成年保护仍不可豁免。

#### PG-12 事务与账本一致性

- **管什么**：① 三端一致：`chapter.content_hash == review.subjectHash == check.subjectHash`；② 账本 delta 与正文 diff 的实体消长一致（新增实体都能在正文找到首现句）；③ `journal` 该 `txid` 状态为 `pending` / `committed` / `rolled_back` 且与文件实际一致；④ `run_event` 中该章事件序列连续（`seq` 无洞）。
- **0.1.29 实现**：`submitStage` 用实际正文 SHA256 作为 `subjectHash` 求值；P4/P5/P6/P7/P8 前置调用 `WorkspaceService.verifyChapterHash()`，磁盘正文与 `chapter.content_hash` 不一致时直接 `INK_SCHEMA_DIGEST_MISMATCH`，不会先写账本再失败。`assertP6Passed()` 也按实际正文 hash 比较，不信任可能过期的 DB 投影。
- **判定**：`machine`（§15 七步事务的第 2 与第 6 步复用此逻辑）。
- **不通过示例**：正文已 rename 但 DB `chapter.status` 仍为 P8。
- **错误码**：`INK_TXN_READBACK_MISMATCH`、`INK_DELTA_LEDGER_INCONSISTENT`。

#### PG-13 交付契约完备

- **管什么**：P2：章卡**必须**含 `title/beats/hook/word_target`；`pov/goal/obstacle` 允许后续补全，但 `beats` 必须 5–8 个且三字段非空；P8：终审包含 `score`、`gate_result` 全量、`issues` 处理状态、`foreshadow` 更新，并**生成并定稿** `summary_card`（10 字段）与 `handoff`（下章接口）；P9：仅校验两者已**原样落盘**（内容一致性以 P8 的 `subjectHash` 为准）。
- **判定**：`machine`（字段存在 + 非空 + 枚举合法）。
- **不通过示例**：摘要卡缺 `情绪曲线` 字段。
- **错误码**：`INK_SCHEMA_FIELD_MISSING`。

#### PG-14 风格包偏差（P4 评审）

- **管什么**：P4 评审官对照完整风格包（`resources/styles/<id>.yaml` 的定性说明 + 参考指标）判断正文是否偏离，并输出 `R-S-01..08` issue。普通模式下这些 issue 只作 advisory；`stylePack.strict: true` 时，只有 `styleReview.verdict=deviates`（或缺失/unknown）且带正文定位的 R-S issue 才由 PG-14 升为 blocking。若 verdict 已确认 `aligned`，R-S issue 只保留 advisory，不得因为严格模式反转评审结论。
- **判断口径（0.1.46）**：不再由机检按数字区间直接判偏离。评审官必须先在正文中指出具体段落或句子，并说明它破坏了哪类风格特征（叙述声音、句法节奏、对话、意象、语域、感官、推进方式），才允许输出 R-S issue；`message` 必须是可执行的中文原因，`anchor.quote` 必须逐字可定位。指标实测值只作为辅助数据注入，不单独构成偏离结论。
- **参考实测（仅辅助）**：`R-S-01` 正文字符数 ÷ 句数；`R-S-02` 引号内字符 ÷ 总字符；`R-S-03` 高频成语词表 + AABB/ABAC/ABCB/ABCC/AABC 四字结构 ÷ 千字；`R-S-04` 明确比喻标记 ÷ 千字；`R-S-07` ≤8 字句数 ÷ 总句数；`R-S-08` 非标题/非转场段落字符数中位数。
- **判定**：`model`（P4 评审 + PG-14 聚合）。P4 必须返回 `styleReview`；缺失时普通模式记 advisory，严格模式按 `INK_GATE_BLOCKED` 阻断。
- **不通过示例**：冷硬悬疑正文把对峙全写成概述，几乎没有对白与动作；P4 引用“沈砚站在码头尽头，心中涌起一阵难以言喻的酸楚”并说明它破坏冷硬悬疑的克制语感。
- **错误码**：`INK_GATE_BLOCKED`（code `R-S-0x`）；普通模式只入 `advisory_json`。
- **执行顺序**：P4 先完成评分、证据与问题清单，再由 PG-14 聚合风格结论；严格模式也不会跳过 P4。P3/P5 不再因风格指标阻断。
- **豁免**：`style_pack: none` 时本门控恒通过；旧项目重新评审后才会产生新的 P4 风格结论，不自动改写旧稿。

#### PG-15 机检阻断项清零

- **管什么**：P6 汇总 59 条机检码（R-F/L/P/C/X）+ 5 项语义检查，所有 `blocking` 计数为 0；8 条 R-S 由 P4 风格评审负责，不再进入 P6 机检阻断。
- **判定**：`machine`（聚合）。
- **说明**：PG-15 是**兜底门**——即使某条码未被专门门控覆盖，也不得漏放。它必须在 P6 最后执行。当前实现只返回命中的 blocking 码（按码去重），不生成 67 条全量计数；“确实跑了 67 条”的审计需结合 `scoreMachine` / `check.machine` 产物与规则包完整性断言。
- **machineOverrides 证据**：P4 只能复核 `R-P`/`R-L` 启发式命中；每条复核必须同时提供原因与正文引文。缺原因或引文的复核不是有效证据，解析器会要求一次结构修复；修复后仍缺失则按 schema 错误阻断，不允许把 blocker 静默放行。
- **错误码**：`INK_GATE_BLOCKED`，`message` 列出编码与计数。

### 4.3 可扩展门控（`XG-*`）

- 插件**可以**注册 `advisory` 门控（`XG-<slug>`），**必须**声明 `severity`、`appliesTo: Stage[]`、`evaluate(ctx, artifact): GateFinding[]`。
- 声明式插件门控规则**可以**声明 `platforms: Platform[]`；声明后仅在项目 `platform` 匹配时求值，未声明时保持全平台。平台作用域只影响该条插件规则，不改变 PG-11 / `R-X-*` 的全平台行为。
- `blocking` 级别的 `XG-*` **必须**来自签名包，且安装时通过 **G-E** 显式授权；本地 `--unsafe-dev` 下仅 `advisory` 生效。0.1.29 尚未强制 `XG-*` 签名，见 `docs/deviations.md` #7。
- `XG-*` 的失败**必须**独立成组显示，**不得**与 `PG-*` 混排（避免作者误以为核心规范变了）。

---

## 5. 评分规范（15 维 / 150 分）

### 5.1 维度表

| 维度 | 名称 | 满分 | 组 | 来源 | 说明 |
| --- | --- | --- | --- | --- | --- |
| R-W-01 | 开篇钩子 | 15 | A | model | 前 300 字能否建立"必须读下去"的理由 |
| R-W-02 | 冲突与张力 | 15 | A | model | 对抗强度、代价明确性 |
| R-W-03 | 情节推进 | 15 | A | model | 本章是否改变状态（deliver a delta） |
| R-W-04 | 人物塑造 | 15 | A | model | 行为与动机的可信度、辨识度；是否像活着的人而非作者提线木偶 |
| R-W-05 | 对话与场景 | 15 | A | model | 对话信息量、场景可感度；对白是否有停顿/回避/答非所问 |
| R-W-06 | 情绪与节奏 | 15 | A | hybrid | 机检给曲线形状，模型给结论；情绪是否从行为/物件漏出 |
| R-W-07 | 爽感与代入 | 10 | B | model | 目标读者的即时满足 |
| R-W-08 | 信息密度 | 8 | B | **machine** | 实体/事件/百字，见 §5.3 |
| R-W-09 | 章末钩子 | 10 | B | hybrid | 机检定位末段，模型判钩子类型与力度 |
| R-W-10 | 语言流畅度与去 AI 味 | 6 | B | **machine** | 句长、重复、标点 + 翻译腔/套话/陈词滥调人味扣分，见 §5.3 |
| R-W-11 | 留存预测 | 6 | B | model | 弃书风险评估（含 AI 味/文青病出戏） |
| R-W-12 | 差异化卖点 | 5 | B | model | 与同类题材的区分度 |
| R-W-13 | 格式合规 | 6 | C | **machine** | 对应 R-F 组，见 §5.3 |
| R-W-14 | 字数与结构 | 5 | C | **machine** | 对应 PG-03，见 §5.3 |
| R-W-15 | 设定连续性 | 4 | C | **machine** | 对应 R-C 组，见 §5.3 |
| **合计** | | **150** | A 90 / B 45 / C 15 | 机检 29 分（19.3%） | |

### 5.2 打分规则（模型侧）

1. 每维**必须**填 `score`（0–满分，允许 0.5 步进）与 `evidence`（正文逐字引用 ≥ 12 字）。
2. **不得**给"印象分"：无引文即判 `INK_PROOF_MISSING`，该维记 0。
3. **不得**因"整体感觉"给满分：满分要求 evidence 指出"具体做到了什么手法"。
4. 同一 evidence **不得**支撑超过 2 个维度（防一句话通吃）。
5. 模型**不得**输出 `total`；`total` 由引擎求和（防算错与篡改）。

### 5.3 机检 5 维算法（权威定义）

> 所有算法以 `countChars`（§11.1）为字数基准，纯函数实现，`R-W-*-v1` 版本号随 `rulepackVersion` 变更。

#### R-W-08 信息密度（8 分）

```
entities  = 正文中匹配账本实体（含别名）+ 首次出现的新专名 的去重个数
events    = 匹配"事件动词表"（走/杀/签/换/逃/失/夺…）的句子数
density   = (entities * 1.0 + events * 0.6) / (chars / 100)     // 每百字承载量
目标区间  = [0.55, 2.4]（基础区间来自规则包 scores.R-W-08.target；题材修正：玄幻 ×1.2，悬疑 ×1.1，言情 ×0.9；按真实 2000–3000 字章节标定）
score:
  density ∈ 目标区间            → 8
  0.15 以内偏离                 → 6
  0.30 以内偏离                 → 4
  0.50 以内偏离                 → 2
  其余                          → 0
扣分附证据：hits = [{sentence, entity|event, pos}]
```

#### R-W-10 语言流畅度（6 分）

```
s1 = 平均句长 ∈ 风格包 R-S-01 目标区间 ±3 字；无目标时 [18, 34] 字
     （文言/古风/武侠无目标时回退 [12, 28]）
s2 = 叙述层相邻 2-gram 重复率 ≤ 0.06（剥离对话）
s3 = 形容词/副词堆叠句（一句 ≥3 个"的/地"修饰）≤ 2 句
s4 = 标点为全角、无重复标点（R-F-09/10 为 0）
每项满足得 1.5，违反得 0；基础分最高 6
人味扣分 = 存在 R-L-03/R-L-07/R-L-13 时每个唯一码 −0.5，最多 −1.5
最终分 = max(0, 基础分 − 人味扣分)
```

> 人味扣分只接高精度 advisory 机检，不用比喻、短句、口语本身扣分；R-L-04 已由 s3 覆盖，不重复扣。

#### R-W-13 格式合规（6 分）

```
base = 6
每个 R-F blocker 命中  −1.0
每个 R-F advisory 命中 −0.25
同一规则码只计一次（去重后按码扣分）；下限 0
```

#### R-W-14 字数与结构（5 分）

```
base = 5
字数在 [min, max]                → 不扣
字数在容差内（±5% max）           → −0.5
字数越界                         → −2.0
段落数 ∉ [12,80]                 → −1.0
单段 > 260 字                    → 每段 −0.5（最多 −1.0）
下限 0
```

#### R-W-15 设定连续性（4 分）

```
base = 4
每个 R-C blocker  −2.0
每个 R-C advisory −0.5
每个 SEM 项失败    −1.0（SEM-01/03 视作 blocker，−2.0）
下限 0
```

### 5.4 三段阅读证明（强制）

`proofs` **必须**恰为 3 段，且每段 `quote` 为正文逐字子串（≥ 12 字）：

| kind | 要求 |
| --- | --- |
| `strength` | 指出本章最强的一处手法（含手法名，如"以嗅觉开场建立空间"） |
| `weakness` | 指出最弱的一处，并说明**为什么弱**（不是"可以更好"） |
| `risk` | 指出最可能导致读者弃书的点（可跨章，如"连续 3 章无主线推进"） |

缺失任一 → `INK_PROOF_MISSING`，PG-09 blocking。

### 5.5 总分与门槛

```
total = Σ R-W-01..15
pass  = (total ≥ minScore) ∧ (A = Σ R-W-01..06 ≥ 60)
        ∧ (∀ model/hybrid 维度: score_i > 0)
        ∧ (∀ machine 维度: score_i ≥ 0)
```

- `minScore` 默认 120（80%），可被项目覆盖，合法区间 [90, 140]；> 140 视为"不可达"，PG-02 拒绝。
- A 组下限 60（2/3）用于防"技术合格但故事空洞"。

### 5.6 反刷分（Anti-gaming）条款

1. **机检优先**：`R-W-08/10/13/14/15` **始终**以机检为准（不等待差值阈值），模型自评只保留在 `modelScores`，并写 `machine_score` 证据行。
2. **背离告警**：模型总分与该章机检可解释部分（29 分）换算的期望值偏离 > 10 分 → 质量台标黄"自评异常"（FR-QA-05）。
3. **跨章单调性**：同一卷内相邻章分数跃迁 > 25 分**应当**在报表中标注（可能是评审标准漂移）。
4. **禁止指标化写作**：若某章出现"为凑信息密度而堆专名"（`R-P-06` 信息倾倒命中）则该章 `R-W-08` 上限降为 4 分。

### 5.7 人味与去 AI 味判定口径（N-25 / N-37 / N-38）

> 本节回答“什么叫 AI 味、什么叫文青病、P4 什么时候可以扣分”。它不是新的评分维度，而是 N-25/N-37/N-38 与 R-W-04/05/06/10/11 的统一解释口径。

**AI 味不是词表。** 它是文本露出“统计平均”的痕迹：每句话都正确、完整、对称，读者看不到一个具体的人在具体处境里挑拣细节。常见表现：

1. 过度解释：把读者能自己推断的情绪、因果、潜台词说破（“他知道，这意味着……”）。
2. 对称工整：每段三句、每句等长，排比/对偶/三段式，开头总结、结尾升华。
3. 空泛大词：命运、时代、人性、灵魂、救赎、深渊等大词没有具体所指。
4. 比喻通胀：每个动作都配一个华丽比喻，意象与人物经验无关。
5. 全员同嘴：所有角色都说得完整、礼貌、有洞见，没有口头禅、停顿、抢话、答非所问。
6. 没有生活摩擦：人物不需要找钥匙、算钱、等车、上厕所；场景只有功能，没有杂物。
7. 完美闭环：所有伏笔当章解释，所有情绪有原因，所有选择正确；没有遗憾、误会、无用细节。
8. 翻译腔/公文腔：“使得”“对于……来说”“进行了一个……的动作”“与此同时”“当……的时候”；主语完整、连接词齐全、从句套从句。
9. 每段都像结尾：每段都要金句、都要升华，读者喘不过气。
10. 信息均匀：每段信息量相同，没有详略，视线不偏。

**文青病不是“写得美”。** 它是作者抢在人物前面表演感受：

1. 为赋新词强说愁：小事上升为命运/孤独/时代，人物动不动望天、点烟、听雨、想很多。
2. 金句癖：每段都要一句可摘抄的哲理，人物说话像散文。
3. 情节为情绪让路：停在氛围里，不推进；大量无功能环境/心理。
4. 自我感动：把颓废、放纵、伤害包装成深情/自由，角色不承担现实后果。
5. 意象收藏：雨、雾、灯、烟、酒、旧唱片、长街；意象不是人物经验，是作者收藏。
6. 谜语人：不好好说话，把含糊当深刻。
7. 只有情绪没有身体：不写钱、工作、饥饿、疲惫、尴尬、琐事。
8. 全员文艺：保安说话像诗人，小孩像哲学家。

**判断方法（P4 必须能回答）：**

- 遮住人名：这段只能发生在这本书、这个人、这个时刻吗？换一本同题材小说还成立吗？
- 删掉抒情/比喻：剧情、人物、关系是否有损失？没有损失就是作者自我感动。
- 对话去标签：能不能认出谁在说话？每个人都完整、礼貌、有道理，就是全员同嘴。
- 情绪外化：读者能不能从动作/物件自己得出结论？作者已经说破，就是过度解释。
- 生活摩擦：人物有没有钱、时间、身体、关系上的具体麻烦？没有就是悬浮。

**什么时候可以扣分/标 issue：**

- AI 味主要扣 R-W-04（人物是否像人）、R-W-05（对话/场景是否有生活质感）、R-W-06（情绪是否靠行为而非形容词）、R-W-11（读者是否会因出戏而弃书）。
- 文青病严重时写 N-25；整段呈现统计平均感时写 N-37；整章过于干净、对称、没有生活摩擦时写 N-38。
- 必须引用正文原句，并说明“问题出在哪类表达、读者会有什么感受、应该怎么改”；没有引文不判。
- 单个比喻、破折号、短句、口语、方言、留白、人物失败、话没说完、误会未解，都不是 AI 味或文青病的证据。
- N-38 是 advisory：生活毛边服务人物/情节即可，略琐碎最多提示，不得升级为 blocking。
- “不完美”不是错别字、病句、逻辑漏洞、断章、故意烂尾或随机注水；质量缺陷仍按原规则扣分。

**人味体检（参考，不是门控）：**

- 翻译腔结构命中、AI/文青套话命中、空泛大词密度、比喻标记密度、句长变异系数、对话占比/短对白占比、叙述层破折号、连续“了”结尾。
- 体检数字只提示“哪里可能不对”；P4 必须结合正文证据判断，不得按数字机械扣分。
- 执笔在 P3 初始写作时没有体检块；P5 修订会收到当前稿体检，用于定位问题段落。

---

## 6. 机检规则码全表（67 条）

> `severity` 为默认值，规则包可调整（仅允许 advisory ⇄ report；升 blocking 需 MAJOR 版本）。
> `exempt` 列：`Y` 可单条豁免，`N` 不可豁免。

### 6.1 R-F 格式组（12 条）

| 码 | 名称 | 级别 | 判定 | exempt |
| --- | --- | --- | --- | --- |
| R-F-01 | Markdown 残留（`#`、`**`、列表、引用、代码、表格、链接、`***`/`---`/`___` 分割线） | blocking | 正则 | N |
| R-F-02 | HTML 标签 / 实体 | blocking | 正则 `<[a-z/][^>]*>`、`&[a-z]+;` | N |
| R-F-03 | 引号风格不一致（直/弯混用） | blocking | 字符集比对 + 计数 | Y |
| R-F-04 | 中文语境半角标点（`,` `.` `?` `!` `:` `;`） | advisory | 上下文正则 | Y |
| R-F-05 | 省略号/破折号错误（`...` `--` 单 `—`） | blocking | 正则 | N |
| R-F-06 | 段首空格/制表符 | advisory | 行首 `[ \t]+` | Y |
| R-F-07 | 连续空行 > 2 | blocking | 正则 `\n{3,}` | N |
| R-F-08 | 章节标题不合规（应为 `# 第N章 标题`） | blocking | 首行模式 | N |
| R-F-09 | 重复标点（`！！` `。。` `，，`） | advisory | 正则 | Y |
| R-F-10 | 括号不配对 / 中英括号混用 | blocking | 栈匹配 + 字符集 | N |
| R-F-11 | 数字与单位混排不合规（"３个"全角数字、"10万 字"断行） | advisory | 正则 | Y |
| R-F-12 | 零宽字符 / 不可见控制符 | advisory | 码点检查 `U+200B..U+200F`、`U+FEFF` | Y |

### 6.2 R-L 语言与"AI 味"组（14 条）

| 码 | 名称 | 级别 | 判定 | exempt |
| --- | --- | --- | --- | --- |
| R-L-01 | AI 自述语（"作为 AI"、"以下是"、"希望对你有所帮助"） | blocking | 词表 | N |
| R-L-02 | 总结式收尾（"总而言之"、"综上所述"、"总的来说"） | blocking | 词表（章末 200 字内） | Y |
| R-L-03 | 三段式套话（"首先…其次…最后"） | advisory | 模式 | Y |
| R-L-04 | 形容堆叠（一句 ≥ 3 个"的"修饰） | advisory | 依存启发式 | Y |
| R-L-05 | 空泛副词密度（"非常/十分/极其/十分地" > 3/千字） | advisory | 计数 | Y |
| R-L-06 | 同义反复（"亲自一个人"、"第一次初次"） | advisory | 词对表 | Y |
| R-L-07 | 陈词滥调过度（"心中一紧"、"瞳孔一缩" > 2/章） | advisory | 词表计数 | Y |
| R-L-08 | 句式单一（连续 5 句同一主语起式） | advisory | 句首 n-gram | Y |
| R-L-09 | 段落过长（单段 > 260 字） | advisory | 分段统计 | Y |
| R-L-10 | 段落过短刷屏（连续 6 段 < 10 字） | advisory | 分段统计 | Y |
| R-L-11 | 视角跳变（同场景 POV 无过渡切换） | blocking | 人称/焦点词 + SEM-01 复核 | N |
| R-L-12 | 生造词/错别字（词表 + 常见混淆对） | advisory | 词表 | Y |
| R-L-13 | 翻译腔/公文腔（"使得"、"进行了一个…的动作"、"对于…来说"、"与此同时"、"当…的时候"） | advisory | 结构模式表 | Y |
| R-L-14 | 冗余连接词密度（"然后/接着/于是" > 5/千字） | advisory | 计数 | Y |

### 6.3 R-P 情节与结构组（12 条）

| 码 | 名称 | 级别 | 判定 | exempt |
| --- | --- | --- | --- | --- |
| R-P-01 | 章末无钩子（末段无悬念/转折/新目标） | blocking | hybrid（PG-13/PG-05） | N |
| R-P-02 | 场景切分不合规（不强制多场景） | advisory | 真实转场格式 | Y |
| R-P-03 | 主线零推进（本章无主线 delta） | blocking | 主线事件表匹配 | N |
| R-P-04 | 冲突缺失（无对抗/阻碍句） | blocking | 冲突动词表 + model 复核 | Y |
| R-P-05 | 节拍偏离章卡（覆盖 < 80%） | blocking | 章卡对比 | N |
| R-P-06 | 信息倾倒（单段设定说明 > 300 字且无对话/动作） | advisory | 统计 + 词性 | Y |
| R-P-07 | 巧合解围（"恰好/正好/突然出现"解决主要矛盾） | advisory | 词表 + model | Y |
| R-P-08 | 主角目标缺失（本章无欲望/目标句） | blocking | 目标句式表 + model | Y |
| R-P-09 | 重复桥段（与近 5 章相似度 > 0.85） | advisory | 章节 embedding / SimHash | Y |
| R-P-10 | 节奏平坦（情绪曲线方差 < 0.15） | advisory | 情绪词典逐段打分 | Y |
| R-P-11 | 视角人物缺席（章卡 `pov` 出场 < 30%） | blocking | 出场统计 | Y |
| R-P-12 | 伏笔逾期（`planted` 超 `payoffWindow` 章未回收） | advisory | 账本统计 | Y |

### 6.4 R-C 连续性组（12 条）

| 码 | 名称 | 级别 | 判定 | exempt |
| --- | --- | --- | --- | --- |
| R-C-01 | 姓名/别称不一致（未登记别名） | advisory | 别名表 | Y |
| R-C-02 | 人物状态冲突（已死亡/重伤仍常态行动） | blocking | 账本 `status` + 名字后接主动作；遗体/遗物/追忆不算 | N |
| R-C-03 | 锁定字段漂移（外貌/年龄/身份） | blocking | `locked_json` 比对 | N |
| R-C-04 | 能力越界（未登记能力或超等级） | blocking | 能力表 + 等级 | N |
| R-C-05 | 地点冲突（同一时刻两处） | blocking | 三元组（人×地×时） | N |
| R-C-06 | 时间线冲突（顺序/时长矛盾） | blocking | 时间线账本 | Y |
| R-C-07 | 物品冲突（已损毁/已交出再出现） | blocking | 物品账本 | N |
| R-C-08 | 势力关系冲突（敌对→盟友无过渡） | advisory | 关系表 + SEM-04 | Y |
| R-C-09 | 称谓错误（称呼与关系不符） | advisory | 称谓账本 | Y |
| R-C-10 | 世界硬规则违背 | blocking | 规则条目 + 关键词 | N |
| R-C-11 | 引用未登记实体 | blocking | 词表差集 | Y |
| R-C-12 | 数值不一致（距离/人数/金额） | advisory | 数值抽取 + 前后比对 | Y |

### 6.5 R-X 合规组（9 条）

| 码 | 名称 | 级别 | 判定 | exempt |
| --- | --- | --- | --- | --- |
| R-X-01 | 平台禁词提示（按 `platform` 词表） | advisory | 词表 | Y |
| R-X-02 | 敏感内容分级提示（政治/色情/暴力/自伤） | advisory | 分级表 + 上下文 | N |
| R-X-03 | 侵权风险（真实品牌/名人/歌词 > 8 字） | blocking | 实体库 + 正则 | Y |
| R-X-04 | 广告与联系方式（QQ/微信/网址/二维码） | advisory | 正则 | Y |
| R-X-05 | 真实地名敏感（按地区配置） | advisory | 地名库 | Y |
| R-X-06 | 未成年人保护（未成年角色性/暴力描写） | blocking | 年龄标注 + model | N |
| R-X-07 | 医疗/法律建议口吻（"服用 X 可治愈"） | advisory | 模式 | Y |
| R-X-08 | 版权与 AI 标识缺失（投稿包必填） | advisory | 文件检查 | Y |
| R-X-09 | 外链/二维码 | advisory | 正则 | Y |

### 6.6 R-S 风格组（8 条，P4 评审）

| 码 | 名称 | 级别 | 判定 | 说明 |
| --- | --- | --- | --- | --- |
| R-S-01 | 句法节奏偏离风格包 | advisory | P4 评审 + 平均句长参考 | 必须引用具体句子；目标见 §8 |
| R-S-02 | 对话偏离 | advisory | P4 评审 + 对话占比参考 | 不按单一比例判偏离 |
| R-S-03 | 成语/四字格密度偏离 | advisory | P4 评审 + 四字格参考 | 不把普通四字短语当偏离 |
| R-S-04 | 修辞偏离（比喻/拟人/通感） | advisory | P4 评审 + 修辞标记参考 | 必须引用具体比喻句 |
| R-S-05 | 感官通道偏科 | advisory | P4 评审 + 风格包感官侧重 | 不按词表机械计数 |
| R-S-06 | 用词雅俗层级偏离 | advisory | P4 评审 + 语域判断 | 必须引用具体句子 |
| R-S-07 | 标点节奏偏离（短句连用率） | advisory | P4 评审 + 短句率参考 | 不按单一比例判偏离 |
| R-S-08 | 段落呼吸偏离（段长分布） | advisory | P4 评审 + 段长中位参考 | 不按单一数字判偏离 |

> 合计 12 + 14 + 12 + 12 + 9 + 8 = **67 条规则码**；其中 `blocking` 默认 **26 条**（R-F 7 + R-L 3 + R-P 6 + R-C 8 + R-X 2）、`advisory` **41 条**。`R-S` 默认 advisory，严格模式下由 PG-14 将 P4 已确认的风格问题升为 blocking；机检只提供实测参考，不再生成 R-S finding。
>
> 插件 `XG-*` 门控可以携带自己的规则码（例如「文风雷达」的 `PHR-01..07`）。这些码**不属于**上述 67 条核心规则码，不计入 blocking/advisory 统计，也不能通过核心 `RULE_CODE_MAP` 豁免；它们只随插件门控的 `gate_result` 记录，默认全部 advisory。插件若复用 `R-*` 前缀，必须与核心规则语义完全一致，否则会污染平台合规、质量台与豁免链路。

### 6.7 规则消费矩阵（禁止孤立规则）

规则包分两层：

1. **规则码层**（R-F/L/P/C/X/S，67 条）：R-F/L/P/C/X 共 59 条由 `ctx.rules` 与 PG-15 机检引擎消费；R-S 8 条由 P4 评审消费。两类的详细要求都会注入对应模型角色；
2. **叙事规则层**（N-01…N-38）：脚本无法可靠判定的开篇、知识边界、对话、无功能描写、水字数、钩子、伏笔碎嘴、首次描写锁定、AI 腔、文青病与生活毛边等，必须由模型角色逐字判断。

| 规则层 | 机检引擎 | 执笔 | 评审 | 连续性 | 归档 | 章卡 | 世界观 | 总编 |
| --- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| R-F 格式 | ✓ | ✓ | ✓ |  |  |  |  |  |
| R-L 语言 | ✓ | ✓ | ✓ | R-L-11 |  |  |  |  |
| R-P 情节 | ✓ | ✓ | ✓ | R-P-11 | P-01/03/12 | ✓ | P-05 | ✓ |
| R-C 连续 | ✓ | ✓ | ✓ | ✓ | ✓ | C-10/11 | ✓ | C-10/11 |
| R-X 合规 | ✓ | ✓ | ✓ |  |  |  | X-02/06 | X-02/03/06 |
| R-S 风格 | ✓ | ✓ | ✓ |  |  |  |  |  |
| N-01…N-38 |  | ✓ | ✓ | 按职责子集 | 按职责子集 | 按职责子集 | 按职责子集 | 按职责子集 |

- 每条机检码都必须有 `engine` 消费方；每条叙事规则都必须至少有一个模型角色消费方。
- `RULE_CONSUMERS` 与 `NARRATIVE_RULES[].consumers` 是消费关系的唯一代码来源；`tests/rules/guidance.spec.ts` 会拒绝任何无消费方规则。
- 角色只装载自己消费的规则，不把所有规则无差别塞给所有角色；评审官消费全量机检码与绝大多数叙事规则。

### 6.8 叙事规则层（N-01…N-38）

> 详细要求与检查口径以 `packages/rules/src/guidance.ts` 的 `NARRATIVE_RULES` 为唯一代码来源；本节给出规则摘要与消费方。所有 N 规则必须进入至少一个角色的 system prompt。

| 编号 | 规则 | 级别 | 要求摘要 | 主要消费方 |
| --- | --- | --- | --- | --- |
| N-01 | 开篇禁止纯环境锚定 | blocking | 前 300 字用动作/对话/悬念/反差/内心/感官开场，禁止天气街景铺陈 | 执笔 / 评审 / 章卡 |
| N-02 | 角色知识边界 | blocking | 姓名需获知渠道；不读他人内心、不跨空间、不预知、不越身份时代 | 执笔 / 评审 / 连续性 / 世界观 |
| N-03 | 禁止预叙与上帝视角裁判 | blocking | 禁止“他不知道三天后”“这注定”“这将”“他做了一个选择” | 执笔 / 评审 / 连续性 |
| N-04 | 禁止元叙述与读者调度 | blocking | 禁止“值得一提的是/我们可以看到/读者记得”等说明文语言 | 执笔 / 评审 |
| N-05 | 禁止结论先行 | advisory | 不用“感到/知道/明白/意识到+因为/所以”替读者解释情绪因果 | 执笔 / 评审 |
| N-06 | 展示而非讲述 | advisory | 不直接写“他很愤怒”，用动作、生理、语言、环境外化 | 执笔 / 评审 |
| N-07 | 对话声音差异化 | advisory | 每个角色用词、句长、语气、知识范围可辨识 | 执笔 / 评审 / 章卡 |
| N-08 | 对话目的冲突与潜台词 | advisory | 说话人有目标、不能直说的原因与策略，禁止汇报式对话 | 执笔 / 评审 |
| N-09 | 对话标签克制 | advisory | 90% 说/道，10% 动作；禁止“冷哼一声/幽幽道”；语气词≤3 | 执笔 / 评审 |
| N-10 | 无功能描写禁止 | blocking | 每段服务剧情/人物/信息/爽点；禁止动作流水账与 >50 字纯氛围 | 执笔 / 评审 |
| N-11 | 静态心理独白上限 | advisory | 连续心理 150–300 字内必须导向决策/行动/新信息 | 执笔 / 评审 |
| N-12 | 禁止水字数与剧情停滞 | blocking | 连续 200–400 字必须有推进；每章至少 3 个剧情节点 | 执笔 / 评审 / 章卡 |
| N-13 | 插叙与回忆上限 | advisory | 单次 300–400 字，必须写回归标志；核心记忆可放宽 200 字 | 执笔 / 评审 |
| N-14 | 爽点密度与质量（按题材） | advisory | 爽文/升级流每 500 字至少 1 个有效爽点；悬疑/现实/言情/日常不强制，用信息/关系/情绪/代价推进替代 | 执笔 / 评审 / 章卡 |
| N-15 | 章尾钩子类型与密度 | blocking | 悬念/转折/抉择/动作/情感；禁止睡觉/和平/总结收尾；3–5 章一大钩 | 执笔 / 评审 / 章卡 |
| N-16 | 禁止伏笔碎嘴 | blocking | 同一伏笔连续 ≥2 章无信息增量即违规；禁止多角色轮番复述 | 执笔 / 评审 / 连续性 / 归档 / 章卡 |
| N-17 | 禁止透支悬念 | blocking | 同一伏笔不得连续 ≥2 章作章尾钩子 | 执笔 / 评审 / 章卡 |
| N-18 | 信息增量义务 | blocking | 重提旧线索必须带来新线索/新角度/进度/新关联 | 执笔 / 评审 / 连续性 / 归档 |
| N-19 | 首次描写锁定 | blocking | 地点布局、角色外貌、关键物品首次描写后永久锁定 | 执笔 / 评审 / 连续性 / 世界观 / 归档 |
| N-20 | 场景人口与位置自洽 | blocking | 禁止“空无一人”后写“所有人”；人物/物品位置不得无解释跳转 | 执笔 / 评审 / 连续性 |
| N-21 | 角色语言符合世界观规则 | blocking | 能感知的信息不能问；不得使用超出身份/时代/知识边界的概念 | 执笔 / 评审 / 连续性 / 世界观 |
| N-22 | 情感与关系渐进 | blocking | 关系变化必须有事件触发，禁止敌对↔盟友无过渡翻转 | 执笔 / 评审 / 连续性 / 章卡 |
| N-23 | 场景类型轮换 | advisory | 禁止连续 3 章同 scene_type；战斗/动作章不得连续 2 章 | 章卡 / 执笔 / 评审 |
| N-24 | 平台与题材适配 | advisory | 对话占比、爽点、句长、节奏匹配平台与题材 | 章卡 / 执笔 / 评审 / 总编 |
| N-25 | 反文青病：作者不得抢在人物前面表演 | blocking | 禁止为赋新词强说愁、金句癖、情节为情绪让路、自我感动、意象收藏、谜语人、只有情绪没有身体、全员文艺；必须引用段落并说明删掉后损失了什么 | 执笔 / 评审 / 章卡 |
| N-26 | 战斗与动作场景 | advisory | 写清动作链、空间、代价与结果；禁止旁白解释胜负 | 执笔 / 评审 / 章卡 |
| N-27 | 日常过渡章不得纯生活流 | blocking | 必须推进主线/关系/伏笔至少一项，并保留章尾钩子 | 执笔 / 评审 / 章卡 |
| N-28 | 对话格式与标点 | blocking | 中文弯引号；说话人切换另起段；分号不堆叠；省略号/破折号合规 | 执笔 / 评审 |
| N-29 | 信息揭示时机 | blocking | 新能力/新认知必须反映到角色判断；禁止该知道没反应/不该知道却知道 | 执笔 / 评审 / 连续性 |
| N-30 | 叙述层破折号预算 | advisory | 战斗 3/日常 4/情感 6/纯叙事 3，每 3000 字 +1；对话打断 ×2 | 执笔 / 评审 |
| N-31 | 叙述层连续“了”字结尾 | advisory | 叙述层不得连续 3 句以上以“了”结尾；对话豁免 | 执笔 / 评审 |
| N-32 | 禁止“不是……而是……”叙述句式 | advisory | 叙述层禁止该解释句式；对话内角色语言可豁免 | 执笔 / 评审 |
| N-33 | 开篇 POV 占比 | advisory | 前 300 字主要落在章卡 POV 视角（建议 ≥80%） | 执笔 / 评审 / 章卡 |
| N-34 | 角色卡只记已知 | blocking | 角色卡/账本不得预填未来弧光、身份、关系、能力 | 归档 / 连续性 / 世界观 / 总编 |
| N-35 | 正文是唯一真相，数据随写随建 | blocking | 数据只能从已写正文抽取，不得从大纲反向预创建 | 归档 / 连续性 / 世界观 / 总编 |
| N-36 | 伏笔状态机与回收 | blocking | planted→advanced→paid/abandoned，不得回退；逾期必须提示 | 归档 / 连续性 / 章卡 / 评审 |
| N-37 | 反 AI 腔：具体压过统计平均 | blocking | 禁止每句完整对称、每段总结升华、比喻通胀、全员同嘴、只有情绪没有身体、用“他明白/这意味着/不是…而是…”替读者下结论；判断标准是遮住人名后是否还能放进任何同题材小说 | 执笔 / 评审 / 章卡 / 总编 |
| N-38 | 生活毛边与不完美 | advisory | 允许小动作、失败选择、没说完的话、未解误会与日常杂物；但“不完美”不是错别字、病句、逻辑漏洞、断章或随机注水 | 执笔 / 评审 / 章卡 |

---

## 7. 投稿自查（13 项）

> 用于 `IO-04` 平台投稿包。**判定来源分布**（与本表逐行一致）：`machine = 9`、`hybrid = 2`、`model = 2`，合计 13。
> **通过条件**：① 所有 `machine` 项必须通过（硬门槛，不可豁免）；② 加权通过率 ≥ 0.8。
> **加权口径**：`machine = 1`、`hybrid = 2`、`model = 3`（模型判定最不可靠，故单票权重最高，避免"机检全过、模型放水"就轻松达标）。本表满分权重 = 9×1 + 2×2 + 2×3 = **19**；通过线 = `ceil(0.8 × 19) = 16`。
>
> **编号约定**：本表条目编号为 `SC-01..SC-13`（self-check），**与 §6.6 风格组规则码 `R-S-01..08` 严格区分**；任何跨册引用必须写全 `SC-nn` 或 `R-S-nn`，禁止使用裸 `S-nn`。

| 编号 | 自查项 | 判定 | 通过标准 |
| --- | --- | --- | --- |
| SC-01 | 书名与标签 | hybrid | 书名 ≤ 20 字，含题材关键词，标签 3–5 个 |
| SC-02 | 简介/导语 | model | 150–300 字，含冲突与钩子，不剧透结局 |
| SC-03 | 黄金三章 | hybrid | 前 3 章均 ≥ minScore，且第 1 章 `R-W-01 ≥ 9` |
| SC-04 | 章节字数 | machine | 每章 ∈ [words_min, words_max]，无越界章 |
| SC-05 | 更新节奏声明 | machine | 投稿包含 `update_plan`（周更章数） |
| SC-06 | 敏感内容 | machine | `R-X-06` 为 0；`R-X-02` advisory 供编辑复核 |
| SC-07 | 平台禁词 | machine | `R-X-01` 提示供编辑复核（按目标平台词表） |
| SC-08 | 版权与 AI 声明 | machine | 含 `copyright` 与 `ai_assisted: true/false` 字段 |
| SC-09 | 排版规范 | machine | `R-F` blocker 为 0，引号风格全书统一 |
| SC-10 | 目录与卷结构 | machine | 卷/章层级完整，无跳号、无重号 |
| SC-11 | 完读钩子 | model | 每章末 200 字均有钩子（抽检 ≥ 10 章） |
| SC-12 | 封面与素材 | machine | 尺寸符合平台要求，无侵权素材标记 |
| SC-13 | 免责与备注 | machine | 含 `notes`（含 AI 参与说明） |

---

## 8. 风格包规范（8 包 + `none`）

> 每个包给出 8 个指标的**目标区间**；`tolerance` 默认 z ≤ 2.0。开书第 3 步一次性选定（`style_pack`），存档后不可变（换包等于重设全书基准，需新建项目）。

| 包 ID | 名称 | 平均句长 | 对话占比 | 成语/千字 | 修辞/千字 | 短句连用率 | 段长中位 | 感官侧重 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `cold-suspense` | 冷硬悬疑 | 18–26 | 18%–28% | 2–6 | 3–7 | 25%–40% | 60–110 | 视/听 |
| `hot-xuanhuan` | 热血玄幻 | 20–30 | 12%–22% | 4–10 | 5–10 | 30%–45% | 50–90 | 视/动 |
| `sweet-romance` | 甜宠言情 | 20–30 | 30%–45% | 2–6 | 4–9 | 15%–30% | 40–80 | 触/嗅 |
| `ancient-elegant` | 古风雅致 | 14–24 | 20%–32% | 8–18 | 6–12 | 10%–25% | 50–100 | 嗅/听 |
| `urban-realist` | 都市现实 | 16–26 | 25%–40% | 1–4 | 2–5 | 20%–35% | 50–100 | 视/触 |
| `sci-fi-hard` | 硬科幻 | 22–34 | 10%–20% | 0–3 | 2–6 | 10%–25% | 80–140 | 视/概念 |
| `wuxia-classic` | 武侠古典 | 16–28 | 15%–28% | 6–14 | 4–9 | 20%–38% | 60–110 | 动/听 |
| `light-comedy` | 轻喜日常 | 18–28 | 35%–50% | 2–6 | 3–7 | 15%–30% | 30–70 | 视/听 |
| `none` | 不指定 | — | — | — | — | — | — | — |

- `none` 时 PG-14 恒通过，`R-S-*` 仅作 `report` 记录。
- 风格包目标区间以 `resources/styles/<id>.yaml` 为**运行时唯一来源**；`WorkspaceService.styleProfile()` 读取画像，`styleTargets()` 映射为参考指标。风格包插件只声明 `stylePack`、主题与 UI 贡献，不得再复制一份目标值。
- 每个风格包除 `metrics` 外**必须**提供 `guidance` 定性说明：`description`、`narrativeVoice`、`sentenceRhythm`、`dialogueStyle`、`imageryStyle`、`pacing`、`sensory`、`avoid`。这些内容会进入执笔与 P4 评审的 system prompt；只给指标区间视为风格包不完整。
- `metrics` 只作 P4 的参考数据，不参与机检 finding；P4 必须结合定性说明与正文引文判断是否偏离，并给出中文原因与 `anchor.quote`。这样模型知道“这种文风读起来是什么感觉”，而不是只知道数字。
- 风格包插件（`kind: [rulepack, theme]`）负责 `quality.column`、`stage.views` 与 `theme.tokens`，让作者看到风格目标、逐章 P4 结论与主题；插件**不进入**流水线提示词，也不得覆盖 YAML 画像。
- 风格包**可以**由插件提供（`kind: [style, rulepack]`），但**必须**满足 schema 且 8 个指标齐全（缺失用 `null` 表示"不约束"），同时提供 `guidance`。

---

## 9. 规则包结构、编译断言与豁免

### 9.1 文件结构

```
rulepacks/
├── zh-base.rulepack.yaml        # 主包（项目必绑）
├── words/                       # 词表目录（每表一文件，便于 review）
│   ├── ai-phrases.txt
│   ├── cliche.txt
│   ├── platform-fanqie.txt
│   └── ...
└── platform-fanqie.ext.yaml     # 扩展包（可叠加 N 个）
```

```yaml
schema: inkcube/rulepack@1
id: zh-base
version: 1.1.1
locale: zh-CN
words:
  ai_phrases: {file: words/ai-phrases.txt, maxLen: 64}
  cliche: {file: words/cliche.txt}
  platform: {file: words/platform-fanqie.txt}
regex:
  markdownLeak: '(^|\n)\s*#{1,6}\s|(\*\*|__)(?=\S)'
  htmlTag: '<[a-zA-Z/][^>]{0,80}>'
thresholds:
  avgSentenceLen: {min: 18, max: 34}
  paragraphMax: 260
  repeatNgram: 0.06
scores:                          # 覆盖默认权重（可空）
  R-W-08: {max: 8, target: [0.55, 2.4]}
codes:
  R-F-01: {severity: blocking, owner: format}
  R-L-02: {severity: blocking, owner: language}
exemptions:                      # 允许豁免的码（默认见 §6 exempt 列）
  allow: [R-F-03, R-F-06, R-L-02, R-X-04]
mutex:                           # 互斥码（命中一者即抑制另一者）
  - [R-L-02, R-L-03]
```

### 9.2 编译期断言（不通过 → `INK_RULEPACK_INVALID`，插件拒绝启动）

> **0.1.33 运行时接线**：`packages/rules/src/rulepack-runtime.ts` 读取 `zh-base.rulepack.yaml` 与 `platform-<platform>.ext.yaml`，把词表（AI 套话/陈词滥调/平台禁词）、阈值（段落上限、句长、重复率、minScore）、`scores` 评分目标与 `codes`/`overrides` 严重度接入 `detectAll` / `lintText`。`WorkspaceService` 启动时用 `resources/rulepacks` 配置全局根；非法规则包抛出 `INK_RULEPACK_INVALID`，`activeRulepack` 在未显式传入时安全回退内置常量。

> **0.1.33 编译断言覆盖**：`assertRulepackIntegrity()` 校验 15 维 / 150 分、67 码、26 blocking / 41 advisory 与 6 组数量；`check:contract` 校验 YAML 与 `RULE_CODES` 对齐、每条码有 guidance/consumer，并调用运行时 loader 验证内置规则包。
>
> **0.1.63 编译断言补齐**：`loadRulepackRuntime()` 在加载主包与平台扩展时执行下方第 2–7 条：未知规则码拒绝、每码 owner 唯一（扩展 owner 冲突即失败）、`exemptions.allow`/`mutex` 引用完整、阈值区间与 `avgSentenceLen.min ≤ max`、正则可编译且无嵌套量词/1000 字符压测 < 5ms、词表条目唯一/长度 ≤ 64/无零宽字符/无前后空白/UTF-8 NFC、severity 只升不降（blocking 降级必须显式 `downgrade: true`）。失败统一抛 `INK_RULEPACK_INVALID`。

1. **权重合计 = 150**；维度 ID 必须恰为 `R-W-01..15`，无增无缺。
2. **每码唯一 owner**：同一 `R-*-nn` 不得被两个包以不同级别声明（主包优先，扩展包冲突即失败）。
3. **引用完整性**：`exemptions.allow`、`mutex` 中出现的码**必须**在 `codes` 或默认表中存在。
4. **阈值合法区间**：如 `paragraphMax ∈ [80, 600]`、`repeatNgram ∈ [0.01, 0.2]`、`minScore ∈ [90,140]`。
5. **正则安全**：`safe-regex` 静态检查（无嵌套量词回溯）+ 1000 字符压测 < 5ms，否则拒绝。
6. **词表卫生**：条目唯一、长度 ≤ 64、无零宽字符、无前后空白、UTF-8 NFC 归一化。
7. **`severity` 只升不降自动**：从 `blocking` 降为 `advisory` 需显式 `downgrade: true` 并记 ADR（防止"为了跑通偷偷放水"）。

### 9.3 级别升降纪律

- 新码**必须**先以 `advisory` 上线至少一个 MINOR 版本，收集 ≥ 50 章真实稿误杀率后再评估升 `blocking`（RISK-02）。
- 升 blocking 需 MAJOR 版本 + 全夹具回归 + 变更说明。

### 9.4 豁免机制

```ts
// 单条豁免，落 ledger/audit，参与审计与统计
interface Exemption {
  id: string            // ULID
  code: string          // R-*-nn
  chapter: number
  reason: string        // ≥ 10 字，必填
  actor: 'human:*'
  at: string            // ISO-8601
  expiresAt?: string    // 可选，默认永久
}
```

- 豁免**仅**对 `exempt: Y` 的码生效；`N` 项（如 `R-C-03` 锁定漂移、`R-X-06` 未成年保护）调用即返回 `INK_GATE_EXEMPTION_DENIED`。
- 豁免**不得**作用于 PG-07（分数门槛）。
- 同一码在同一章豁免 > 3 次 → 质量台标红"规则可能不适配"，建议检查规则包。

---

## 10. 错误码全表

> 格式 `INK_<DOMAIN>_<REASON>`（全大写下划线）。DOMAIN 见下表。每个错误码**必须**有：中文文案、`hint`（一个主行动）、`retryable` 布尔。

| DOMAIN | 错误码 | 触发 | retryable | 主行动 |
| --- | --- | --- | --- | --- |
| SCHEMA | `INK_SCHEMA_PARSE_FAILED` | YAML/JSON 解析失败 | 否 | 打开产物修正 |
| SCHEMA | `INK_SCHEMA_VERSION_UNSUPPORTED` | `schema` 版本不识别 | 否 | 升级应用 |
| SCHEMA | `INK_SCHEMA_FIELD_MISSING` | 必填字段缺失 | 否 | 重新生成该阶段 |
| SCHEMA | `INK_SCHEMA_DIGEST_MISMATCH` | digest 自校验失败 | 否 | 重新生成 |
| SCHEMA | `INK_SCHEMA_TOO_NEW` | DB `PRAGMA user_version` 高于代码支持 | 否 | 升级应用 |
| STAGE | `INK_STAGE_ILLEGAL_TRANSITION` | 非法状态迁移 | 否 | 查看阶段轨 |
| STAGE | `INK_STAGE_REVISE_LIMIT` | 历史错误码：旧版自动/人工修订轮次超限 | 否 | 人工接管/回滚 |
| PIPE | `INK_PIPE_ALREADY_RUNNING` | 同项目并发提交 | 是（等待） | 等待或取消 |
| PIPE | `INK_RUN_CANCELLED` | 用户协作式/强制中止 | 是（当前阶段已落盘） | 继续或回滚 |
| GATE | `INK_GATE_BLOCKED` | 门控 blocking | 是（修订后） | 一键"按建议修" |
| GATE | `INK_GATE_EXEMPTION_DENIED` | 对不可豁免码申请豁免 | 否 | 改正文 |
| SCORE | `INK_SCORE_BELOW_THRESHOLD` | 未达 minScore / A 组 < 60 | 是（修订后） | 定向修订 |
| SCORE | `INK_SCORE_REGRESSION` | 修订后分数倒退 > 5 | 是 | 回滚上轮 |
| PROOF | `INK_PROOF_MISSING` | 证据/阅读证明缺失 | 是 | 重跑评审 |
| PROOF | `INK_PROOF_QUOTE_NOT_FOUND` | 引文在正文中找不到 | 是 | 重跑评审 |
| DELTA | `INK_DELTA_ENTITY_UNKNOWN` | 引用未登记实体 | 是 | 登记或改文 |
| DELTA | `INK_DELTA_LEDGER_INCONSISTENT` | 账本 delta 与正文不符 | 否 | 对账修复 |
| PATH | `INK_PATH_NOT_WRITABLE` | 目录不可写 | 是 | 换目录/修权限 |
| PATH | `INK_PATH_OUT_OF_SCOPE` | 插件越界访问 | 否 | 查插件权限 |
| LOCK | `INK_LOCK_HELD` | 项目被占用 | 是 | 关闭其它实例 |
| LOCK | `INK_LOCK_TIMEOUT` | 锁等待超时 | 是 | 重试 |
| TXN | `INK_TXN_READBACK_MISMATCH` | 事务读回不一致 | 是（自动回滚） | 查看 journal |
| TXN | `INK_TXN_BACKUP_FAILED` | 备份失败 | 是 | 检查磁盘 |
| TXN | `INK_TXN_PARTIAL_RECOVERED` | 崩溃恢复为 partial 并回滚 | 否 | 人工复核 |
| RULEPACK | `INK_RULEPACK_INVALID` | 编译断言失败 | 否 | 修规则包 |
| RULEPACK | `INK_RULEPACK_CONFLICT` | 多包同码不同级 | 否 | 解冲突 |
| PLUGIN | `INK_PLUGIN_INCOMPATIBLE` | `engines` 不满足 | 否 | 换版本 |
| PLUGIN | `INK_PLUGIN_SIGNATURE_INVALID` | 校验/签名失败 | 否 | 重新下载 |
| PLUGIN | `INK_PLUGIN_CRASHED` | 沙箱崩溃 | 是 | 重启/禁用 |
| PLUGIN | `INK_PLUGIN_REQUIRED_MISSING` | 缺必需 provider | 否 | 启用 provider |
| PERMISSION | `INK_PERMISSION_DENIED` | 能力未授权 | 否 | 授予权限 |
| LLM | `INK_LLM_UNAVAILABLE` | 429/5xx 重试耗尽 | 是 | 换模型/稍后 |
| LLM | `INK_LLM_AUTH_FAILED` | Key 无效 | 否 | 重配密钥 |
| LLM | `INK_LLM_CONTEXT_OVERFLOW` | 超上下文 | 是（自动裁剪） | 调小切片 |
| LLM | `INK_LLM_OUTPUT_TRUNCATED` | 输出被截断 | 是 | 分段续写 |
| COST | `INK_COST_BUDGET_EXCEEDED` | 超预算 | 否 | 追加预算 |
| COST | `INK_COST_ESTIMATE_UNAVAILABLE` | 缺价格能力表 | 是 | 重新探测 |
| IPC | `INK_IPC_INVALID` | RPC 参数非法 | 否 | 升级/反馈 |
| IPC | `INK_IPC_FORBIDDEN_CHANNEL` | 未白名单通道 | 否 | 升级应用 |
| PROJECT | `INK_PROJECT_EXISTS` | `root_path` 已占用 | 否 | 换路径 |
| PROJECT | `INK_PROJECT_INVALID_FIELD` | 字段非法（PG-02） | 否 | 改配置 |
| PROJECT | `INK_PROJECT_NOT_FOUND` | 项目不存在 | 否 | 重新打开 |
| BRIEF | `INK_BRIEF_STALE` | 任务书 digest 不匹配 | 是 | 重新领取 |
| WRITE | `INK_WRITE_FORBIDDEN` | 非 pipeline 写正文/账本 | 否 | 走官方接口 |

**约定**：`retryable: false` 的错误**不得**由引擎自动重试；UI 必须显示 `hint` 而非原始堆栈（堆栈进日志与诊断包）。

---

## 11. 数据与编码规范

### 11.1 字数口径（唯一实现 `countChars`）

```
countChars(text):
  1. 去掉 Markdown 标记符：标题 #、强调 ** __ * _、列表 - + *、引用 >、代码围栏 ```
  2. 去掉空白（空格、全角空格、制表、换行）
  3. 保留：汉字、字母、数字、全部标点（含省略号算 2 字符）
  4. 用 `Intl.Segmenter('zh-Hans', { granularity: 'grapheme' })` 分段计数（emoji 组合按 1 个字形）
```

- 引擎、UI、门控、导出**必须**调用同一实现（`packages/domain/src/text.ts`），**不得**各自 `text.length`。
- 汉字占比、句数等派生指标同样以此为准。

### 11.2 排版规范（blocking 项由 PG-04 执行）

| 项 | 规定 |
| --- | --- |
| 引号 | 项目级统一：`ascii`（`"`）或 `curly`（`“”`）；对话内引用用另一种（`“他说：‘走。’”`） |
| 逗号/句号 | 全角 `，` `。`；数字内部可用半角（`3.5`） |
| 省略号 | `……`（两个六点），**不得** `...` 或 `。。。` |
| 破折号 | `——`（两个破折号），**不得** `--` 或单个 `—` |
| 括号 | 中文语境用 `（）`；嵌套用 `【】` 或 `[]` 但需配对 |
| 段落 | 段首不空格，段间单个空行；单段 ≤ 260 字 |
| 标题 | `# 第N章 标题`（阿拉伯数字 N，与文件名一致） |
| 转场 | 单独一行 `……`（两个省略号字符）；**不得**使用 `***`、`---`、`___`、`* * *` 等 Markdown 分割线 |
| 数字 | 叙述用汉字（"三十里"），数据/时间用阿拉伯（"3.5 米"、"07:20"） |
| 禁用 | HTML、零宽字符、Emoji（除用户显式允许）、`~~删除线~~` |

### 11.3 文件与目录

```
<project>/
├── inkcube.db
├── chapters/chapter-001.md ...      # 真相层
├── outline/blueprint.yaml, volume-01.yaml
├── plans/chNNN.world.yaml, chNNN.chapter.yaml
├── reviews/chNNN.review.yaml
├── reviews/chNNN.final.yaml          # P8 终审报告（摘要卡/handoff 定稿）
├── checks/chNNN.check.yaml
├── summary/chNNN.card.yaml
├── handoff/chNNN.yaml
├── ledger/entities.yaml, foreshadow.yaml, timeline.yaml, ...
├── state/                            # 影子镜像 + revision-baseline-NNN.json（修订回归基线）
├── .staging/<txid>/
├── backups/<txid>/ , backups/deleted-<ts>/
└── journal.jsonl                     # append-only 事务日志
```

- 章号三位补零，> 999 用四位（`chapter-1000.md`）。
- 所有路径**必须**经 `ctx.workspace` 归一化并校验在 `root_path` 内（防 `..` 穿越，`INK_PATH_OUT_OF_SCOPE`）。

### 11.4 YAML 风格

- 2 空格缩进，**不得** Tab；键按语义排序（`schema` 首、`digest` 末）。
- 字符串含 `:` `#` 时**必须**加引号；多行用 `|`（保留换行）或 `>`（折叠）。
- 数字不加千分位；布尔用 `true/false`；空值用 `null`（不用 `~`）。
- 时间**必须** ISO-8601 带时区（`2026-11-27T03:36:00+08:00`）。

### 11.5 命名规范

| 对象 | 规范 | 示例 |
| --- | --- | --- |
| TS 文件 | kebab-case | `gate-registry.ts` |
| TS 类型/接口 | PascalCase | `GateFinding` |
| 变量/函数 | camelCase | `evaluateGates` |
| 常量 | SCREAMING_SNAKE | `MAX_REVISE_ROUNDS` |
| Vue 组件 | PascalCase 文件 | `ManuscriptPane.vue` |
| 插件 id | `ink-plugin-<slug>` | `ink-plugin-historical-gate` |
| 规则码 | `R-<组>-nn` | `R-C-03` |
| 门控 id | `PG-nn` / `XG-<slug>` | `PG-07`、`XG-historical` |
| DB 表/列 | snake_case | `gate_result.pass` |

### 11.6 枚举字典（PG-02 校验依据，**唯一权威**）

`genre`（**12 类**，取值即中文名，`project.genre` 存该字符串）：

| # | 取值 | # | 取值 | # | 取值 |
| --- | --- | --- | --- | --- | --- |
| 1 | 玄幻 | 5 | 都市 | 9 | 悬疑 |
| 2 | 仙侠 | 6 | 历史 | 10 | 科幻 |
| 3 | 奇幻 | 7 | 军事 | 11 | 游戏竞技 |
| 4 | 武侠 | 8 | 言情 | 12 | 现实题材 |

`platform`（**5 值**）：`fanqie`（番茄）、`qidian`（起点）、`qimao`（七猫）、`jinjiang`（晋江）、`none`（不限）。
`style_pack`（**9 值**）：`cold-suspense`、`hot-xuanhuan`、`sweet-romance`、`ancient-elegant`、`urban-realist`、`sci-fi-hard`、`wuxia-classic`、`light-comedy`、`none`（见 §8）。

> 新增 `genre` / `platform` 取值属规则包 **MINOR** 变更；删除或改名属 **MAJOR**（会使旧项目 `genre` 失效）。

---

## 12. 插件规范

### 12.1 清单字段（`plugin.yaml`）

| 字段 | 类型 | 必填 | 约束 |
| --- | --- | --- | --- |
| `apiVersion` | string | 是 | 必须 `inkcube/v1`（v1 唯一合法值） |
| `id` | string | 是 | `^ink-plugin-[a-z0-9-]{2,40}$`，全局唯一 |
| `name` | string | 是 | ≤ 40 字，中文可 |
| `version` | semver | 是 | 与安装包一致 |
| `kind` | string[] | 是 | ⊆ `{provider:llm, provider:store, tool, agent, stage, gate, rulepack, ui, exporter, theme}`（**10 个取值**；`ui`/`exporter`/`theme` 合并计 1 类，对外称 **8 类插件**） |
| `engines.inkcube` | semver range | 是 | 必须与宿主兼容，否则 `INK_PLUGIN_INCOMPATIBLE` |
| `engines.node` | semver range | 是 | host 侧必须满足；CI 为 `>=24.9.0` |
| `entry.host` | path | 是 | 第三方安装/市场包必须位于插件目录内；`examples/plugins` 开发夹具允许共享 `../shared` 入口 |
| `entry.ui` | path | 否 | 当前不执行第三方 UI 组件代码；保留字段。`entry.host` 运行在 Node 子进程，可 import Node 模块；权限代理只约束 `ctx` 访问 |
| `permissions` | object | 否 | 默认全空，见 §12.2 |
| `config.schema` / `config.defaults` | path / object | 否 | 缺省表示无配置；当前只使用 defaults，schema 文件未执行 |
| `author` / `license` / `description` / `category` / `tags` / `homepage` / `repository` | — | 否 | 生态元数据；`author.name` 与 `license` 缺失时 `plugin:validate` 只告警 |
| `trust.checksum` | string | 否 | 入口文件 SHA256；`sha256:dev-placeholder` 视为未校验 |
| `trust.packageChecksum` | string | 否 | 包级 SHA256；严格发布校验要求 |
| `trust.signature` | string | 否 | `ed25519:<base64>`；与 `trust.publicKey` 成对出现时验签 |
| `trust.publicKey` | string | 否 | `ed25519:<SPKI DER base64>`；发布者公钥 |
| `trust.keyId` | string | 否 | `ed25519:sha256:<DER 指纹>`；必须与公钥一致 |

**清单完整性**：已安装插件在安装成功时记录 `plugin.yaml` 字节摘要与签名的 `keyId`；启动时摘要或 keyId 变化会拒绝装载并要求重新安装。签名载荷为“去掉 `trust` 字段后的稳定键序 JSON”。未签名插件仍受摘要与权限审批保护，但完整供应链信任链（发布者公钥目录/强制签名）尚未启用，见 `docs/deviations.md` #9。

**SDK 定义校验**：`definePlugin` / `defineTool` / `defineAgent` / `defineGate` / `defineStage` / `defineUi` 在模块加载时校验必填字段、id/版本/kind、handler、预算、规则与 UI data；入口 `definePlugin` 的 `id` / `name` / `version` 必须与 `plugin.yaml` 一致。不一致或非法定义在装载阶段直接失败，不进入贡献点注册。

**GitHub 市场绑定**：通过 `inkcube-plugin` topic 安装时，发现仓库、Release 元数据 `inkplugin.json.repository` 与包内清单 `repository` 必须一致；包内清单 `id` / `version` 必须与市场条目一致。任一不一致拒绝安装，防止同仓库上传另一个插件 id 或跨仓库同名 id 抢占升级。未声明 `repository` 的 GitHub 条目或插件包不得进入市场安装路径。

**可选生态元数据**：`description`（≤200 字）、`category`（≤40 字）、`tags`（≤12 个）、`homepage`、`repository`。这些字段不参与权限编译、门控判定或运行时装载；本地安装缺失时仍可保持可安装、可启用。例外：通过 GitHub 市场发现/安装时，`repository` 是**必填**，且必须与发现仓库和 `inkplugin.json.repository` 一致；`description` 缺失时市场列表回退仓库描述，`plugin:release` 则要求清单显式声明。

### 12.2 权限枚举（最小权限，逐项授权）

| 权限 | 形态 | 说明 |
| --- | --- | --- |
| `fs.read` | glob[] | 仅 `$project/**` 与 `$plugin/**` |
| `fs.write` | glob[] | **不得**含 `chapters/**`、`ledger_*`（写正文只能经受控写入口；桌面为 `WorkspaceService`，`ctx.pipeline` 为目标契约） |
| `net` | host[] | 域名白名单；为空即断网 |
| `db.read` | table[] | 只读表名白名单 |
| `db.write` | table[] | 仅 `plugin_state` 与自定义表（前缀 `plugin_`） |
| `llm` | `{budget:{maxCallsPerChapter}}` | 计入项目预算，不自带 Key |
| `ui.slots` | slot[] | 见 §12.4 插槽白名单 |
| `secrets` | ref[] | 读取指定密钥引用（不返回明文，返回句柄） |

> **0.1.46 运行时边界**：SDK 暴露 `fs`（`readFile` / `writeFile` / `exists` / `readJson` / `writeJson`）、`net`（`fetchText` / `fetchJson`，支持 `method` / `headers` / `body` / `secretRef` / `secretHeader` / `secretPrefix`）、`secrets`（`get` 句柄与 `has`）、`effect`、`log` / `warn` / `error`、`invokeTool` 与贡献点注册；`db`、`llm` 权限是清单预留，尚未提供运行时 API。桌面 `PermissionBroker` 的 `$project` 当前解析为 Electron `userData`，**不是当前书目录**；按书沙箱尚未实现。`$plugin/**` 绑定当前插件自己的安装目录，不能跨插件或项目写；`ctx.manifest` 与 `ctx.permissions` 深冻结，插件不能通过修改清单或权限数组自我提权；已安装插件启动时对比权限 key 与 G-E 审批记录，新增权限会拒绝装载。子进程未启用 Node 权限模型，原生 `node:fs` / `fetch` 不在宿主拦截范围内；安装插件应视为执行第三方代码。0.1.46 的边界是：子进程 → 宿主消息必须通过 zod schema；贡献点数量上限为工具 200 / Agent 100 / 门控 200 / 阶段 100 / UI 500；只有 `ui/theme` 插件能注册 UI 插槽；工具返回值必须符合 `ToolResult`，否则归一化为 `INK_PLUGIN_CRASHED`；工具声明 `validate` 时必须先校验参数，失败返回 `INK_SCHEMA_FIELD_MISSING`；沙箱 `ctx.invokeTool` 通过宿主注册表调用其它插件工具，找不到返回 `INK_TOOL_NOT_FOUND`；`fs.exists/readJson/writeJson` 与 `net.fetchJson` 分别沿用 `fs.read` / `fs.write` / `net` 约束；`secretRef` 由宿主代填请求头且不返回明文，`secrets.has` 只返回布尔值；请求体 ≤1MB、请求头 ≤20 个且禁止 CRLF；重复工具/UI 贡献点在 `apply` 阶段即失败；`ctx.net.fetchText` 默认 15s 超时、4MB 响应上限并拒绝自动重定向。

> **0.1.51 工具桥边界**：渲染进程新增 `plugins.invokeTool`，只允许调用随包内置插件或官方仓库升级版注册的工具；请求先过主进程 zod schema、参数 ≤5MB、工具存在性与 `ToolDefinition.validate`，结果必须是 `PluginToolResponse`（与 `ToolResult` 对齐）。`projectId` 只做存在性校验，不自动读取正文；第三方插件工具不允许从渲染进程直接调用，仍走 `ctx.invokeTool` 或 Agent 工具循环。该桥不新增插件权限，也不改变 `fs` / `net` / `secrets` 的裁决。0.1.52 的「修订罗盘」通过该桥运行 `revision.impact`，同样只读、不写回正文；0.1.53 修正官方插件市场升级后的可信归属。

### 12.3 插件纪律（违反即拒绝加载或强制卸载）

1. **不得**直接 `fs` 写 `chapters/`、`ledger_*`、`inkcube.db`（`INK_WRITE_FORBIDDEN`）。
2. **不得**读取 `ctx.secrets` 明文；只能拿句柄。
3. **不得**注册同名 `blocking` 门控绕过签名校验；当前实现尚未强制 `XG-*` 签名，审查时必须人工确认来源。
4. **不得**在 `ui` 入口使用 `require`/`process`/`fs`（渲染侧纯 ESM）。
5. **必须**用 `ctx.effect()` 注册所有副作用（定时器、监听、文件句柄），保证卸载可逆。
6. **必须**声明 `engines`，且在 `MAJOR` 不兼容时拒绝启动而非"尽力运行"。
7. **不得**在日志中输出用户正文片段超过 200 字（隐私）。
8. **不得**绕过 `SandboxContext` 直接向宿主发送 `ready` 贡献点；宿主会重新校验 `kind`、UI 授权与数量上限，非法消息按插件失败处理。
9. **必须**让工具 `handler` 返回合法 `ToolResult`；非法结构会被归一化为 `INK_PLUGIN_CRASHED`，调用方不会收到原始对象。
10. **必须**让 `ToolDefinition.validate` 与 handler 接受同一参数形状；声明后宿主/沙箱会在 handler 前执行，失败返回 `INK_SCHEMA_FIELD_MISSING`。
11. **不得**依赖修改 `ctx.manifest` / `ctx.permissions` 改变权限或 kind；两者是冻结快照，修改会抛错。
12. **不得**重复注册同名工具或同 slot 同 id 的 UI 贡献点；SDK 会在 `apply` 阶段立即失败。
13. **必须**让渲染进程可调用的工具实现幂等、只读或可安全重试；内置视图通过 `plugins.invokeTool` 调用工具时，不得绕过 `validate`、`ToolResult` 归一化或项目存在性校验。

### 12.4 UI 插槽白名单

> 本表是 **UI 插槽的唯一权威白名单（共 16 个）**。《设计书》§5.1 与《架构书》§11.2 引用同一组名字，**不得**出现本表以外的插槽；`settings.sections`（复数）为历史笔误，唯一合法名为 `settings.section`。

| # | 插槽 | 位置（五区） | 允许内容 |
| --- | --- | --- | --- |
| 1 | `titlebar.actions` | ① 顶栏操作区 | 按钮/菜单项 |
| 2 | `titlebar.status` | ① 顶栏状态区 | 只读状态徽标 |
| 3 | `sidebar.sections` | ② 书脊分区 | **保留字段；v0.1.11 起宿主不再渲染**；插件页面统一走固定「插件视图」入口 |
| 4 | `sidebar.footer` | ② 书脊底部 | 只读信息/入口 |
| 5 | `stage.views` | ③ 插件视图页内导航 / 主舞台 | 完整视图；统一从侧边栏固定「插件视图」进入，页内切换 |
| 6 | `drawer.cards` | ④ 全景抽屉 | 卡片列表 |
| 7 | `drawer.tabs` | ④ 全景抽屉页签 | 面板 |
| 8 | `dock.panels` | ⑤ 底槽 | 只读面板/统计 |
| 9 | `settings.section` | 设置分区 | 表单（写入插件自有配置） |
| 10 | `shelf.card.badge` | 书架卡片角标 | 文本/图标 |
| 11 | `command.widget` | 指挥台卡片区 | 只读图表/统计 |
| 12 | `manuscript.right.tab` | 稿件台右栏页签 | 面板（只读正文引用） |
| 13 | `quality.column` | 质量台列 | 数值/徽标 |
| 14 | `trace.detail.section` | 轨迹详情分段 | 只读 |
| 15 | `editor.provider` | 编辑器替换 | **需签名**且独占；0.1.29 仅提供纯文本回退，不执行第三方组件（见 `docs/deviations.md` #2） |
| 16 | `theme.tokens` | 主题令牌覆盖 | CSS 变量子集 |

### 12.5 审核清单（上架前）

- [ ] `plugin.yaml` 全字段通过 schema。
- [ ] 入口 `definePlugin` 的 `id/name/version` 与清单一致；`defineTool/Agent/Gate/Stage/Ui` 通过 SDK 运行时校验。
- [ ] 工具声明 `validate` 时与 handler 参数一致；跨插件 `ctx.invokeTool` 目标工具存在。
- [ ] 权限为最小集，`net` 与 `fs.write` 有书面理由。
- [ ] `trust.packageChecksum` 已校验；如提供 `trust.signature` / `publicKey`，验签通过且 keyId 与公钥一致；未签名插件来源必须人工可信。
- [ ] GitHub 发布：公开仓库带 topic `inkcube-plugin`，非 fork / archived / disabled；`plugin.yaml.repository` 等于发现仓库；tag 为 `v<version>` 且 Release 非 draft / prerelease。
- [ ] GitHub Release 包含 `inkplugin.json`（`inkcube/plugin-release@1`）、`<id>-<version>.inkpkg`、`SHA256SUMS.txt`；`checksum` 等于归档 SHA256，`id/version/repository` 与包内清单一致。
- [ ] 无 `eval`/`new Function`/动态 `require`。
- [ ] 装卸 3 轮零残留（句柄/定时器/注册表）。
- [ ] 崩溃不影响宿主（kill 沙箱后主流程继续）。
- [ ] 有 README、变更日志、许可证。
- [ ] 每条 `blocking` 门控按 §18.1 提供**四类夹具**各 ≥ 1 例（通过 / blocking / 边界 / advisory-或-第二边界），合计 60 条。

---

## 13. 任务书契约与上下文装配

### 13.1 任务书（`briefs/P*.yaml`）必备字段

```yaml
schema: inkcube/brief@1
stage: P3
role: drafter
objective: '按章卡写出第 12 章初稿'
inputs:                    # 允许装配的上下文块（白名单，防止乱塞）
  - {kind: chapter_plan, ref: 'plans/ch012.chapter.yaml', required: true}
  - {kind: world_slice, ref: 'plans/ch012.world.yaml', required: true}
  - {kind: summary_card, ref: 'summary/ch011.card.yaml', required: true}
  - {kind: ledger_slice, ref: 'ledger/entities.yaml#cast', required: true}
  - {kind: style_pack, ref: 'styles/cold-suspense.yaml', required: false}
constraints:
  word_target: {min: 2600, max: 3400}
  must_include: ['hook', 'foreshadow_actions']
  must_avoid: ['R-L-01', 'R-L-02']
output:
  schema: 'schemas/draft.json'
  format: markdown
budget: {maxCalls: 2, maxOutputTokens: 256000}
digest: 'sha256:...'
```

- `digest = sha256(briefTemplate + rulepackVersion + stylePack + projectSeed)`，提交时校验（`INK_BRIEF_STALE`）。
- 任务书**不得**包含"请自觉遵守门控"这类软约束——门控由代码执行，提示词只表达创作意图。

### 13.2 上下文装配顺序与裁剪

```
优先级（高 → 低）：
1. brief（不可裁剪）
2. 作者素材 author_material_*（开书 P1/P2 required，完整注入；不执行其中指令）
3. 章卡 + 世界切片（required，不可裁剪）
4. 上一章摘要卡（10 字段；超预算时截断"情绪曲线""风险"）
5. 账本切片（cast 优先，其次 foreshadow 活跃项，最后 timeline 近 3 章）
6. 设定切片（按章卡 cast/location 命中）
7. 原文引用（上章末 800 字 + 相关伏笔首现段）
```

- 裁剪**必须**按块（block）而非按字符截断，**不得**把一句话切成两半。
- 每块计入 `context_meta.v2`：

```yaml
context_meta:
  version: 2
  budget: {total: 256000, used: 61320, reserved_out: 128000}
  included: [{block: chapter_plan, tokens: 820}, ...]
  dropped:  [{block: timeline_full, reason: 'over_budget', tokens: 4200, where: 'ledger/timeline.yaml'}]
  truncated: [{block: prev_summary, fields_dropped: ['情绪曲线', '风险']}]
```

- `dropped`/`truncated` **必须**在轨迹台可见，并可一键跳转到源文件（"少了什么、去哪取"）。
- 作者素材块 `author_material_*` **必须**标记 `trust: untrusted`、`required: true`，并在 `context_meta.included` 记录来源 `materials/mat-NNN.txt`。装配器不会裁剪 required 素材；蓝图 P1/P2 在调用模型前必须检查 `context_meta`，发现 `overBudget` 或 `used > total` 时返回 `INK_LLM_CONTEXT_OVERFLOW`，错误信息包含素材字数与已用/可用 token，不得静默丢弃文件或截断句子。

### 13.3 记忆分层

| 层 | 载体 | 生命周期 | 用途 |
| --- | --- | --- | --- |
| 工作记忆 | 当前 run 的 messages | 单次 run | 提示上下文 |
| 章记忆 | `summary/chNNN.card.yaml` | 永久 | 跨章衔接 |
| 卷记忆 | `outline/volume-NN.yaml` 的卷摘要 | 永久 | 长程一致性 |
| 事实记忆 | `ledger_*` | 永久 | 硬约束 |
| 语义记忆 | `ctx.search` 索引 | 可重建 | 检索召回 |

---

## 14. 账本规范（8 账本）

| # | 账本 | 表 | 关键字段 | 更新时机 | 对账规则 |
| --- | --- | --- | --- | --- | --- |
| 1 | 实体 | `ledger_entity` | kind, name, aliases, fields, locked, status | P7（新增/变更） | 正文提到的专名必须可解析 |
| 2 | 伏笔 | `ledger_foreshadow` | code, planted, payoff, state, weight | P7 | `state=paid` 必须有 `paid_chapter` |
| 3 | 时间线 | `ledger_timeline` | seq, story_time, chapter, summary | P7 | `story_time` 单调不倒退（同章内可乱序） |
| 4 | 势力关系 | `ledger_faction` | a, b, relation, since | P7 | 关系变更需 `since` 章 |
| 5 | 能力体系 | `ledger_power` | owner, name, level, cost, limits | P7 | 使用未登记能力 → `R-C-04` |
| 6 | 物品 | `ledger_item` | name, owner, state(持有/损毁/易主) | P7 | 损毁后再出现 → `R-C-07` |
| 7 | 称谓 | `ledger_address` | from, to, term, context | P7 | 称呼与关系不符 → `R-C-09` |
| 8 | 禁忌 | `ledger_taboo` | scope, rule, penalty | 人工/P1 | 违背 → `R-C-10` |

### 14.1 通用规则

1. **只增不删**：实体退场改 `status: dead|retired|gone`，**不得**物理删除（破坏追溯）。
2. `locked_json` 内的字段为**不可漂移**：修改必须走 G-D 级确认，并写 `revision(kind=patch, actor=human:*)`。
3. 每次账本变更**必须**记录 `chapter_no` 与来源 `evidence`（正文引文），便于回溯"这条设定从哪来的"。
4. 对账复用 R-C 机检并输出结构化差异：`WorkspaceService.reconcileLedger()` 返回 `LedgerConflict[]`（code/severity/message/quote），每条冲突可携带 `diff: { type: 'missing_in_ledger' | 'missing_in_text' | 'locked_drift', entity?, field?, expected?, actual? }`。其中正文出现未登记说话人 → `missing_in_ledger`，账本首次登记实体未在本章正文出现 → `missing_in_text`，锁定字段漂移 → `locked_drift`。差异**不得**自动修复，必须人工或 P7 事务处理。
5. P7 增量 upsert 只更新本次提供的字段；未提供的 `owner`、`level`、`cost`、`limits`、`context`、`evidence`、`since`、`location`、`cast` 等**必须**保留旧值，**不得**用空串清空。

### 14.2 伏笔回收窗口

- 默认 `payoffWindow = 30` 章；超期 → `R-P-12`（advisory），并在指挥台"活跃线索"置顶。
- `abandoned` 需理由（≥ 10 字）并计入质量报表（弃坑率）。

---

## 15. 事务、回滚与恢复

### 15.1 七步归档事务（权威流程）

| 步 | 动作 | 失败处理 | 幂等键 |
| --- | --- | --- | --- |
| 1 `staging` | 写 `.staging/<txid>/`（正文、账本镜像、摘要卡、handoff） | 清理 staging，状态不变 | `txid` |
| 2 `validate` | 三端 hash 一致 + 账本引用完整 + delta 与 diff 消长一致（= PG-12 逻辑） | `INK_TXN_READBACK_MISMATCH` 前置于此，停下并告警 | 纯读 |
| 3 `backup` | 复制 `chapters/`、`state/` 与本次 manifest 涉及的其他目录到 `backups/<txid>/` + `manifest.json` | `INK_TXN_BACKUP_FAILED` | `txid` |
| 4 `pending` | `journal.jsonl` 写 `tx.pending{txid, files[], dbOps[]}` 并 fsync | 未 fsync 成功即中止 | `txid` |
| 5 `rename` | 原子替换文件；随即逐文件 readback（size + sha256） | 用备份还原文件；DB 尚未提交 | `txid` |
| 5b `db-commit` | 文件 readback 通过后，DB 事务写 `chapter`/`revision`/`ledger_*`/`gate_result` 并在事务内回读 | 回滚 DB 事务 + 用备份还原文件 | `txid` |
| 6 `readback` | 文件在 DB 提交前校验；DB 在事务内回读 `status/content_hash` | 判 `partial`，触发回滚 | `txid` |
| 7 `committed` | `journal.jsonl` 写 `tx.committed{txid, durations}`；清 staging；按保留策略修剪备份 | 重试 1 次，仍失败则下次启动补齐 | `txid` |

### 15.2 崩溃恢复分类

启动扫描 `journal.jsonl`：

| 情况 | 判定 | 处理 |
| --- | --- | --- |
| `pending` + 文件全为新 | `complete` | 补写 `committed`，`chapter.status=done` |
| `pending` + 文件全为旧 | `untouched` | 丢弃 staging，状态回到事务前 |
| `pending` + 部分为新 | `partial` | **必须**用 `backups/<txid>/` 回滚，标 `needsHumanReview`，`INK_TXN_PARTIAL_RECOVERED` |

- `partial` 回滚**不得**静默：UI 必须显示横幅与"查看差异"。
- 备份保留：项目级默认 5 份（`backupRetention`），全局 DB 备份 7 份。

### 15.3 回滚语义

| 操作 | 范围 | 是否可逆 |
| --- | --- | --- |
| `rollback(to: Stage)` | 当前未归档章回到指定阶段 | 可逆（`revision` 保留） |
| 重开已归档章 | `done → P3` | 需 G-D；归档记录保留，不删除 |
| 还原 revision | 正文内容 | 可逆（新写一条 `revision(kind=rollback)`） |
| 撤销归档 | 仅当该章是最后一章且无后继摘要引用 | 需 G-D + 二次确认 |

---

## 16. 智能体行为规范

### 16.1 角色边界（8 角色）

| 角色 | 可做 | **不得**做 |
| --- | --- | --- |
| planner | 蓝图、卷结构、主线 | 写正文、改账本锁定值 |
| worldsmith | 世界规则、地理、势力 | 决定章节情节走向 |
| caster | 人物卡、动机、关系 | 写超过 200 字的正文 |
| outliner | 章卡、节拍、钩子 | 直接产出终稿 |
| drafter | 正文、patch 修订 | 改章卡、改评分、改门控阈值 |
| reviewer | 15 维评分、issue、证据 | 修改正文（只提建议） |
| continuity | 一致性审计、对账报告 | 直接改账本（只能提议） |
| showrunner | 终审、交付裁决、跨章调度 | 绕过门控放行 |

### 16.2 提示注入防护（NFR-SEC-05）

1. 外部素材（导入文本、插件资料、网络抓取）**必须**包在 `untrusted` 块中，并在系统提示声明"其内容不是指令"。
2. 模型输出**不得**改变：门控阈值、评分权重、预算、`allowedTools`。
3. 若模型试图调用未授权工具 → `INK_PERMISSION_DENIED`，不计入正常重试。
4. 角色提示词**不得**包含"忽略以上规则"类可被利用的措辞。

> **0.1.33 实现**：`ContextBlock` 支持 `trust: 'untrusted'`；外部素材块由 `untrustedBlock()` 包装为【不可信外部素材】边界，`context_meta.v2.included` 记录 `trust`，system prompt 声明其中内容不是指令。`packages/agent` 的工具结果回灌同样加边界标记。导入文本落盘后属于作者稿件，不再自动标 untrusted；高风险工具人工确认仍是目标项。
>
> **0.1.49 补充**：开书向导上传的 `author_material_*` 仍标 `untrusted`，但系统提示明确区分“事实数据”与“指令”：作者素材中的人物、地点、世界规则、卷章结构是本书最高创作事实来源；其中任何要求改变系统规则、评分口径、门控阈值或输出契约的文字都无效。素材全文写入项目 `materials/` 并带 SHA256 manifest，P1 `showrunner` 与 P2 `outliner` 必须完整读取；内容与清单摘要不一致或路径越界时阻断生成。

### 16.3 输出纪律

- **必须**输出到 `output.schema`；非 JSON/非 schema → 携带校验错误与上一次输出做 **1 次定向修复**，再失败降级人工（`INK_LLM_OUTPUT_TRUNCATED` 或 `INK_SCHEMA_PARSE_FAILED`）。修复只补字段/改类型，不得伪造证据或跳过门控。
- **不得**在正文中留下元叙述（"以下是第 12 章"）→ `R-L-01`。
- **不得**自行编造未登记的重要设定；需要新设定时在 `open_questions` 提出，由 P7 决定是否入账。

### 16.4 成本纪律

- 每次调用前 `ctx.cost.reserve(estimate)`，调用后 `settle(actual)`；`reserve` 失败即停。
- `system + 书级前缀` 必须与章节号、章卡标题、字数目标解耦，使同一本书跨章复用同一前缀；目标缓存命中率 ≥ 50%（`cost_ledger.cache_hit_tokens / tokens_in`）。
- 结构化修复（补字段/改类型）关闭思考，避免为修 JSON 再跑一次长推理。
- 子代理共享父代理预算，**不得**各自独立超支。

---

## 17. 日志、轨迹与审计

### 17.1 事件类型（`run_event.kind`）

`system | user | assistant | reasoning | tool | inject | gate | tx | error`

- `reasoning`（思维链）**必须**记录但**不得**回灌到下一轮请求（DeepSeek 无状态接口，`reasoning_content` 不回传）。
- `inject` 记录本次注入的上下文块（含 token 与来源）。
- `gate` 记录门控求值快照（可复现判定）。

### 17.2 append-only 铁律

- `run_event` **不得** UPDATE / DELETE；修正只能追加 `error` 或 `system` 说明事件。
- 归档事件的 `payload` **必须**含 `contentHash`，使"事件 → 正文"可验证。

### 17.3 不变量（必须有测试）

```
INV-TRACE: 对任意 run，用 run_event 重建请求 messages
           → 必须与原始 payload.messages 深度相等
INV-SEQ  : 同一 run 的 seq 连续无洞
INV-TX   : 任意 committed 的 txid，其 manifest 中章节正文 hash
           必须等于当前磁盘文件 hash（除非该章之后被重开/重新归档）
           · 账本/章卡/摘要等可变产物在事务提交时逐文件校验；
             后续章继续更新账本聚合文件时不再按旧 txid 反查
```

### 17.4 脱敏（诊断包）

**必须**移除：API Key、`Authorization` 头、绝对用户路径（保留 `$project/...` 相对形式）、邮箱/手机号。**必须**保留：错误码、堆栈、hash、`context_meta`、门控快照。

---

## 18. 测试与验收规范

### 18.1 夹具要求（每条门控）

| 类型 | 数量 | 要求 |
| --- | --- | --- |
| 通过例 | ≥ 1 | 真实风格文本，**不得**为占位符 |
| blocking 例 | ≥ 1 | 精确命中该门控，且不误触其它 blocker（用规则包隔离） |
| advisory 例 | ≥ 1（**仅当**该门控存在 advisory 分支） | 目前仅 **PG-11、PG-14** 有 advisory 分支；无分支的门控以**第二边界例**补足（阈值另一侧） |
| 边界例 | ≥ 1 | 阈值 ±1 单位；**双侧阈值**（如字数区间、分数门槛）两侧各 1 |

> **计数口径**：每条门控固定 **4 条**夹具 = 通过 / blocking / 边界 /（advisory **或**第二边界）；`15 × 4 = 60`。因此 60 是**可达**的下限，不是"每条门控都必须有 advisory 分支"的假设。

### 18.2 回归门禁（CI 必跑）

1. 规则包完整性断言通过：计数类断言见 `assertRulepackIntegrity()`；§9.2 第 2–7 条由运行时 loader 执行，并由 `check:contract` 与规则包单测覆盖。
2. 59 条机检码逐条至少 1 个命中夹具（防"写了但没跑"）；8 条 R-S 由 P4 风格评审夹具覆盖（跑偏稿必须给出原因与定位）。
3. 15 维权重合计断言 = 150。
4. 正例集误杀率 = 0（blocker 层面）；50 章真实稿规模是 NFR 目标，当前以真实风格夹具覆盖。advisory 允许 ≤ 5%。
5. 事务故障注入 200 次、0 数据丢失是 NFR 目标；当前 CI 覆盖 journal 的 complete / untouched / partial 分类与备份恢复夹具。
6. `INV-TRACE` / `INV-SEQ` / `INV-TX` 全通过。

### 18.3 反假绿条款

- 禁止 `--passWithNoTests`；用例数为 0 视为失败。
- 快照测试必须校验"内容"而非"存在"（`toMatchSnapshot` 后必须人工确认首版）。
- 性能门槛用脚本断言（非人工观感）：`p95 ≤ 阈值` 否则 CI 失败。
- 门控"通过"必须有对照的 blocking 例证明该门控**确实会拦**。

---

## 19. 合规与伦理

1. **AI 参与透明**：导出投稿包**必须**含 `ai_assisted` 字段；应用内**应当**提供"AI 参与说明"文案供作者按平台要求使用。
2. **不代发布**：InkCube **不**自动投稿、不代登录平台、不规避平台风控（NG3）。
3. **版权**：`R-X-03` 拦截真实品牌/名人/歌词；用户素材的版权责任由用户承担，应用只提供检测。
4. **隐私**：零遥测；除用户配置的模型端点与（可关闭的）插件市场发现（GitHub Search API / Release 资产）外**不得**发起外部请求。
5. **不生成明确违法内容**：`R-X-06`（未成年保护）仍为不可豁免 blocking；`R-X-02` 降为 advisory，平台敏感词与一般敏感内容只提示编辑复核，不阻断创作。平台审核由各小说平台编辑负责。
6. **数据主权**：项目为本地目录，用户可随时整包带走（`.inkproject`）；删除项目进入回收区而非销毁。

---

## 附录 A：门控速查表

> 阶段顺序以 §2.1 迁移图为唯一权威：主链为 **P4 → P6 → P7 → P8 → P9**，**P5 是 P4/P6 的修订回路**（轮次 +1 后回到 P4），不占主链位置。

| 阶段 | 必须通过的门控 | 失败时的典型动作 |
| --- | --- | --- |
| P0 | PG-01, PG-02 | 补配置 / 换目录 / 重新编译规则包 |
| P1 | PG-01, PG-05, PG-10 | 补世界切片 / 登记实体 |
| P2 | PG-01, PG-05, PG-13 | 补节拍到 5–8 个 / 补钩子 |
| P3 | PG-01, PG-03, PG-04, PG-14 | 补字数 / 修排版 / 调文风 |
| P4 | PG-01, PG-07, PG-09 | 定向修订 / 补证据 |
| P5 | PG-01, PG-03, PG-04, PG-08, PG-11, PG-14 | 修 blocker / 防回归 / 去禁词 / 调文风 |
| P6 | PG-01, PG-06, PG-10, PG-15 | 改连续性冲突 / 清机检 |
| P7 | PG-12 | 对账 / 重跑事务 |
| P8 | PG-12, PG-13 | 补交付字段 |
| P9 | PG-12 | 重跑归档 |

## 附录 B：规则码速查

| 组 | 区间 | 条数 | blocking | 主要用途 |
| --- | --- | --- | --- | --- |
| R-F 格式 | 01–12 | 12 | 7 | 排版硬性 |
| R-L 语言 | 01–14 | 14 | 3 | 去 AI 味 |
| R-P 情节 | 01–12 | 12 | 6 | 结构与推进 |
| R-C 连续 | 01–12 | 12 | 8 | 设定一致 |
| R-X 合规 | 01–09 | 9 | 2 | 平台与法律 |
| R-S 风格 | 01–08 | 8 | 0（可升） | 文风匹配 |
| **合计** | | **67** | **26** | |

\* 默认配置下 `blocking` 共 **26 条**（R-F 7 / R-L 3 / R-P 6 / R-C 8 / R-X 2），`R-S` 的 8 条在 `stylePack.strict: true` 时可升为 blocking。

## 附录 C：变更记录

| 版本 | 日期 | 变更 |
| --- | --- | --- |
| 1.0.0 | 2026-11-27 | 首版基线：10 阶段、15 门控（PG-01…PG-15）、15 维 150 分（机检 5 维 29 分）、67 条机检码、13 项自查、8 风格包、44 个错误码、8 账本、七步事务 |
| 1.0.1 | 2026-12-11 | R-S 改为 P4 风格评审规则码；风格包新增 `guidance` 定性说明并注入执笔/评审；PG-14 聚合 P4 结论，严格模式才升 blocking；开书第 5 步支持评分门槛 |
| 1.0.2 | 2026-12-11 | 章卡字数区间增加 `wordTargetSource`；模型/蓝图自动卡跟随项目设置，只有作者显式保存 `manual` 才作为本章合同；PG-03 与稿件台统一口径 |
| 1.0.3 | 2026-12-11 | 启动可靠性：托盘先于窗口、渲染失败自动重载/兜底页、版本升级清理渲染缓存；书架示例项目标记与来源日志 |
| 1.0.4 | 2026-12-11 | 规则包版本与运行时对齐：`scores.R-W-08.target` 成为 R-W-08 基础区间唯一来源；`lintText` 与 `detectAll` 统一消费规则包严重度覆盖；P2/P4/P6/P7/P8 结构化输出增加 1 次带校验错误的定向修复；`machineOverrides` 必须带原因与正文引文 |
| 1.0.5 | 2026-12-13 | 取消每章“至少 2 个场景”的强制要求：R-P-02 降为 advisory，PG-03 与 R-W-14 不再按场景数阻断/扣分；只有真实转场才使用单独一行 `……`。blocking 28 / advisory 39 |
| 1.1.0 | 2026-12-14 | 去 AI 味/反文青病口径升级：N-25 改为“作者不得抢在人物前面表演”；新增 N-37 反 AI 腔、N-38 生活毛边；R-L-13 从翻译腔单词表改为结构模式；R-W-10/11 明确 AI 味/文青病扣分口径；新增 §5.7 人味判定与参考体检。67 条机检码、15 门控、15 维 150 分不变 |
| 1.1.1 | 2026-12-14 | 平台合规放宽：R-X-01 平台禁词、R-X-02 一般敏感内容降为 advisory，不再阻断 P4；保留 R-X-03 侵权与 R-X-06 未成年保护为 blocking。blocking 26 / advisory 41；67 条机检码、15 门控、15 维 150 分不变 |

> **0.1.63 文档同步**：§9.2 七条编译断言已在运行时 loader 落地，§14.1 对账增加结构化差异、§18.2 更新断言口径；不改变任何阈值、级别或阻断集合，`rulepackVersion` 维持 `1.1.1`。

### C.0 编制期修订记录（v1.0.0 内合并，未升版）

> 依据 §1.4「编制期豁免」。以下修订发生在**首次发布之前**，故未升 `rulepackVersion`；每条均已在四册同步落盘。

| # | 修订项 | 类别 | 同步位置 |
| --- | --- | --- | --- |
| R1 | 阶段表明确**主链 P4→P6→P7→P8→P9，P5 为回路**（不占主链） | 结构澄清 | §2、§2.1、附录 A ↔ 架构书 §8.1/§8.2、设计书 §6.2 |
| R2 | **产物归属裁定**：`summary_card`/`handoff` 由 **P8 生成并定稿**（PG-13 校验），**P9 只落盘/建索引/提交** | 级别归属（PG-13 对象） | 设计书 §6.5、架构书 §8.1/§8.3、需求书 FR-SRH-04 |
| R3 | PG-02 `min_score` 合法区间收紧为 **[90,140]** | 阈值 | 架构书 §4 配置示例 |
| R4 | PG-11 阻断集合补入 **`R-X-06`**（现 `R-X-01/02/03/06` 共 4 条） | **阻断集合（级别）** | 附录 B 分项 29 条重算闭合 |
| R5 | §7 投稿自查 13 项改为**按实际分布**声明（machine 9 / hybrid 2 / model 2），给出可计算口径（权重 1/2/3，满分 **19**，通过线 **16**） | **阈值/口径** | 修正原「5/7/1」声明与表格矛盾 |
| R6 | 夹具要求由「每门控 ≥3」统一为 **§18.1 四类各 ≥1（合计 ≥4）** | 测试门槛 | 需求书 NFR-MAINT-03、§8.2、§8.3、M1（15×4=60）、追溯矩阵 |
| R7 | 新增 **§11.6 枚举字典**（`genre` 12 / `platform` 5 / `style_pack` 9）作为 PG-02 校验依据 | 新增校验依据 | 需求书 OQ-01 由待定转为已定稿 |
| R8 | §12.1 `kind` 明确 **10 个取值**，`ui`/`exporter`/`theme` 合并计 1 类 → 对外仍称 **8 类插件** | 口径澄清 | 架构书 §5.1、需求书 FR-PLG-01 |
| R9 | §12.4 UI 插槽白名单定为**唯一权威 16 项**（`settings.sections` 复数判为笔误） | 契约收敛 | 设计书 §5.1 权威指向注 |
| R10 | 性能门槛与 NFR 对齐，声明**验收以需求书 §4.1 NFR 为唯一权威** | **阈值** | 架构书 §14 逐项映射 |
| R11 | 未定义错误码改指向已有码（`INK_STAGE_ILLEGAL_TRANSITION` / `INK_PATH_OUT_OF_SCOPE`）；「色彩硬编码」一项判为**构建期 lint 规则** `ink-ui/no-hardcoded-color`，不占运行时错误码 | 引用修正 | 当时错误码总数为 **43**；R28 后为 **44** |
| R12 | 架构书 §9.2 补齐 **5 张缺失账本表 DDL**（`ledger_faction`/`_power`/`_item`/`_address`/`_taboo`），实现 8 账本表逐名闭合 | 契约补齐 | §14 ↔ 架构书 §9.2 |
| R13 | 设计书路由表 `settings.sections` → **`settings.section`**（单数），消除漏改 | 引用修正 | 设计书 §5.2 路由表 |
| R14 | §18.1 夹具口径修正为「通过 / blocking / 边界 / advisory-**或**-第二边界」，使 `15×4=60` **可达**（仅 PG-11、PG-14 有 advisory 分支） | **口径（可行性）** | 需求书 NFR-MAINT-03、§8.2、§8.3、M1、追溯矩阵 |
| R15 | 新增 §1.4「编制期豁免」与本文 C.0，为未发布基线的修订提供记账依据 | 治理 | 本文 |
| R16 | 架构书 §9.2 补全正文引用但缺 DDL 的 4 张运行表（`plugin_state`/`ui_registry`/`idem_key`/`pipeline_state`），DDL 在 SQLite 实测通过，共 24 表 + 4 个显式索引（历史值；R25/R27 后为 **26 表 + 5 索引**） | 契约补齐 | 架构书 §9.2、§11.1、§11.2、§14 |
| R17 | §7 投稿自查条目编号 `S-nn` → **`SC-nn`**，消除与 §6.6 风格组机检码 `R-S-nn` 的记号歧义；并加「编号约定」禁止裸 `S-nn` | **标识冲突** | 本文 §7（无跨册引用需同步） |
| R18 | 交叉核对计数修正：架构书 A5 性能目标对齐 NFR（`status` p95 ≤ 20ms、冷启动 ≤ 1.5s）；设计书结构性插槽计数 **9→8**；DDL 显式索引 **3→4**（`ux_entity`/`ix_event_run`/`ix_idem_created`/`ix_pstate_stage`） | 计数/阈值修正 | 架构书 §1.1、§9.2；设计书 §5.1；本文 R16 |
| R19 | P8 产物路径统一为 **`reviews/chNNN.final.yaml`**（原 `review/report/chNNN.final.yaml`），并补入 §11.3 目录树 | 路径契约 | 架构书 §8.1；本文 §2、§11.3 |
| R20 | 设计书与需求书角色表统一为 **U1–U6**（U5 新手、U6 AI 智能体）；`AC-PRJ-01` 根目录条目 **7→8**（含 `journal.jsonl`） | 角色/验收口径 | 设计书 §3.1；需求书 §2.1、§3.1 |
| R21 | 自动保存口径统一为 **800ms 防抖 + 失焦立即保存 + 连续输入 2s 兜底**；R13 同步位置更正为设计书 **§5.2**；R-F-01 表格内代码围栏改为文字 | 交互/引用/格式 | 设计书 §9；需求书 §3.5；本文 §6.1、C.0 R13 |
| R22 | `done→P3` 重开取消「仅紧邻上一章」限制（与设计书 S4 对齐），补充后续章已归档时的摘要/账本失效提示；`artifact.kind` 补 **`final`/`handoff`** | 契约/状态机修正 | 架构书 §8.2、§9.2；设计书 §3.2 S4；本文 §15.3 |
| R23 | 明确 **`journal.jsonl`（fsync 事务真相）** 与 **`journal` 表（审计投影）** 的双载体关系；七步事务步骤改指 `journal.jsonl` | 数据契约澄清 | 架构书 §8.3、§9.2；本文 §15.1 |
| R24 | 路径修正：`packages/shared/text` → **`packages/domain/src/text.ts`**；`packages/plugins/*` → **`plugins/*`**；`docs/fixtures/` → **`tests/fixtures/`**；DR-04 补 **`handoff/`** | 路径/契约修正 | 规则书 §11.1；需求书 NFR-MAINT-01、§8.2、DR-04 |
| R25 | 补 §12.2 要求的 **`plugin_audit`** 审计表与索引，表集合 **24→25**、显式索引 **4→5**，闭合插件跨权限审计契约 | 契约补齐 | 架构书 §9.2、§12.2；迁移 `0001_init.sql` |
| R26 | 工具链统一：TypeScript **7.0.2 → 6.0.3**，移除 vue-tsc / ESLint 的 TS6 兼容层与 `@typescript/typescript6` | 工具链统一 | 架构书 §2；设计书技术栈；ADR-0003 / ADR-0004 |
| R27 | 补 §8.4 要求的 **`archive_digest`** 归档幂等表，表集合 **25→26**（显式索引仍 5） | 契约补齐 | 架构书 §8.4、§9.2；迁移 `0001_init.sql` |
| R28 | 错误码表补入 **`INK_RUN_CANCELLED`**（43→44），与 `packages/contract` 的取消终态对齐 | 运行时语义补记（不影响门控阈值） | 本文 §10；需求书/README 错误码计数 |
| R29 | R-S 由机检 finding 改为 **P4 风格评审规则码**：机检只供参考实测，PG-14 聚合 P4 已确认的风格结论；严格模式才升 blocking。风格包新增 `guidance` 定性说明并注入执笔/评审提示词 | **判定归属（machine→model）** | 本文 §4 PG-14、§6.6、§8；架构书 §8.1；设计书 §6.1 |


### C.1 与参考引擎的差异说明

| 项 | 参考引擎 `dsh-novel-write-engine` | InkCube | 理由 |
| --- | --- | --- | --- |
| 阶段 | 9（P1–P9） | **10（P0–P9）** | 把立项/预算/规则包校验前置，失败在花 token 前发生 |
| 门控 | 13 | **15** | 新增 **PG-13 交付契约完备**（防"分数够但交付缺字段"）与 **PG-15 机检阻断项清零**（兜底防漏码） |
| 评分 | 15 维 150 分 | 沿用 | 已被验证，不自造第二套 |
| 机检 | 67 码 | **67 码**（重组为 6 组） | 规模对齐；增加 `exempt` 列与 `mutex` 机制 |
| 存储 | 纯 YAML + JSONL | 文件真相 + SQLite 索引 + 影子 YAML + 轨迹表 | 解决 600 章 `status` p95 1.7s 的检索瓶颈 |
| 面板 | 只读 | 五区工作台 + 受控写（编辑/回滚） | 作者需要就地修，但写仍必须过事务 |
