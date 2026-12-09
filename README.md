<div align="center">
  <img src="./docs/assets/readme-banner.svg" alt="InkCube 墨方 — 小说创作的操作系统" width="100%" />
</div>

<div align="center">

[![CI](https://github.com/ThzxxArt/InkCube/actions/workflows/ci.yml/badge.svg)](https://github.com/ThzxxArt/InkCube/actions/workflows/ci.yml)
[![Tests](https://img.shields.io/badge/tests-670%20passed-4FAE7A?style=for-the-badge&logo=vitest&logoColor=white)](./tests)
[![Coverage](https://img.shields.io/badge/coverage-95.45%25%20stmts-C8A15A?style=for-the-badge&logo=vitest&logoColor=white)](./vitest.config.ts)
[![Version](https://img.shields.io/badge/version-0.1.26-C8A15A?style=for-the-badge&logo=semver&logoColor=white)](./CHANGELOG.md)

[![License](https://img.shields.io/badge/license-MIT-4FAE7A?style=flat-square&logo=opensourceinitiative&logoColor=white)](./LICENSE)
[![Electron](https://img.shields.io/badge/electron-45.5-47848F?style=flat-square&logo=electron&logoColor=white)](https://www.electronjs.org/)
[![Node](https://img.shields.io/badge/node-%E2%89%A524.9-5FA04E?style=flat-square&logo=nodedotjs&logoColor=white)](https://nodejs.org/)
[![pnpm](https://img.shields.io/badge/pnpm-%E2%89%A511-F69220?style=flat-square&logo=pnpm&logoColor=white)](https://pnpm.io/)
[![DeepSeek](https://img.shields.io/badge/DeepSeek-real%20API%20verified-4D6BFE?style=flat-square)](./docs/provider-compatibility.md)
[![PRs](https://img.shields.io/badge/PRs-welcome-C8A15A?style=flat-square&logo=github&logoColor=white)](./CONTRIBUTING.md)

**模型负责写，引擎负责裁决、记账和兜底，作者负责拍板。**

[产品定位](#为什么是-inkcube) · [核心能力](#核心能力) · [界面一览](#界面一览) · [确定性流水线](#确定性流水线) · [架构](#架构) · [快速开始](#快速开始) · [测试与质量](#测试与质量) · [文档导航](#文档导航)

</div>

> **正式发行版 · v0.1.22**：第三方插件生态运营——入口/包级 checksum 双层校验，拒绝 symlink、入口越界与无 SHA256 的远端正文明文安装；市场索引校验 semver/URL/checksum/engines，同 id 取最高版本；官方验证/社区标记、权限风险摘要、批量更新；安装/升级只对新增权限弹一次确认（LLM 预算提升也算新权限），授权与禁用状态原子保存；插件审计日志 1MB 轮转；新增 `plugin:validate / checksum / seal / pack / check:plugins` 开发者发布工具与发布文档。三平台安装包由 CI 原生构建。

---

## 为什么是 InkCube

通用大模型写长篇小说，前 3 章往往惊艳，第 30 章开始崩。崩的方式高度可复现：

| 失败模式 | 表现 | InkCube 的工程解法 |
| --- | --- | --- |
| **状态遗忘** | 上一章丢的剑又出现、地点瞬移、时间倒退 | 八类账本 + 正文唯一真相 + 连续性机检/语义校验 |
| **人设漂移** | 冷峻角色忽然话痨、配角性格互换 | 实体锁定字段 + P6 一致性门控 + 可回滚修订 |
| **伏笔黑洞** | 埋了 40 个坑，回收 6 个 | 伏笔状态机 `planted → advanced → paid` + 逾期提醒 |
| **质量滑坡** | 越写越水，字数越写越短 | 15 维 / 150 分评分 + 5 维机检覆盖模型自评 + 15 门控 |
| **无法追溯** | 改坏了，不知道改了什么、为什么被拒 | append-only 轨迹 + 回放/分叉 + 事务化归档 |
| **成本失控** | 一夜跑 300 次调用，账单惊人 | 单章/每日/夜航预算硬闸 + token/费用实时可见 |

**三条主张：**

1. **确定性优先**：能用代码判定的，绝不让模型“记得”。
2. **一切皆插件**：模型、工具、智能体、阶段、门控、规则包、导出器、面板、主题都可装卸。
3. **作者主权**：AI 可以跑一夜，但关键跃迁保留人工闸门，任何一步可回退。

---

## 核心能力

<table>
  <tr>
    <td align="center" width="25%" valign="top">
      <img src="./docs/assets/icons/determinism.svg" width="34" alt="" /><br />
      <strong>确定性引擎</strong><br />
      <sub>字数、格式、结构、连续性由代码判定；门控一次返回全部阻塞项。</sub>
    </td>
    <td align="center" width="25%" valign="top">
      <img src="./docs/assets/icons/plugin.svg" width="34" alt="" /><br />
      <strong>一切皆插件</strong><br />
      <sub>10 类贡献点、16 个 UI 插槽；应用内置 10 个正式插件（2 个核心 + 8 个风格包），示例插件留在仓库测试目录。</sub>
    </td>
    <td align="center" width="25%" valign="top">
      <img src="./docs/assets/icons/ledger.svg" width="34" alt="" /><br />
      <strong>八类账本</strong><br />
      <sub>实体、物品、伏笔、时间线、势力、能力、称谓、禁忌全部可对账。</sub>
    </td>
    <td align="center" width="25%" valign="top">
      <img src="./docs/assets/icons/gate.svg" width="34" alt="" /><br />
      <strong>15 道门控</strong><br />
      <sub>PG-01…PG-15 + 可扩展 XG；67 条机检码、29 条 blocking 规则。</sub>
    </td>
  </tr>
  <tr>
    <td align="center" width="25%" valign="top">
      <img src="./docs/assets/icons/trace.svg" width="34" alt="" /><br />
      <strong>可追溯轨迹</strong><br />
      <sub>每次模型请求可回放；run 支持分叉、校验 INV-TRACE / INV-SEQ / INV-TX。</sub>
    </td>
    <td align="center" width="25%" valign="top">
      <img src="./docs/assets/icons/cost.svg" width="34" alt="" /><br />
      <strong>成本硬预算</strong><br />
      <sub>单章、每日、夜航预算；超限即停，token 与费用写入成本账本。</sub>
    </td>
    <td align="center" width="25%" valign="top">
      <img src="./docs/assets/icons/local.svg" width="34" alt="" /><br />
      <strong>本地优先</strong><br />
      <sub>项目就是一个目录，可 git、可手改、可整包带走；零遥测。</sub>
    </td>
    <td align="center" width="25%" valign="top">
      <img src="./docs/assets/icons/model.svg" width="34" alt="" /><br />
      <strong>四类 Provider</strong><br />
      <sub>DeepSeek / OpenAI 兼容 / Anthropic 兼容 / OpenCode Go，流式与非流式。</sub>
    </td>
  </tr>
</table>

---

## 实时反馈与数据一致性

长任务最容易伤体验的不是慢，而是“界面看起来卡死、不同页面数字对不上”。InkCube 现在把这件事当成基础设施：

- **单一变更广播**：主进程在每次写操作后广播 `ink:data:changed`，带 `project/chapter/quality/outline/worldbook/cost/trace/pipeline/checkpoint/plugins/settings` 作用域；书架、指挥台、质量台、章卡表、设定集、轨迹台、顶栏成本按作用域防抖刷新，不再依赖“离开页面再回来”。
- **P0–P9 结构化事件**：`ink:pipeline:progress` 逐阶段发送 `running / passed / failed` 与自动修订尝试序号；顶部全局状态条、单章流水线灯带、页脚阶段轨、稿件台活动面板共享同一份事件。
- **运行中章节优先**：底部栏与门控灯带按“正在生成的章节”取状态，而不是当前路由停留的旧章；稿件台在当前章已归档且下一章开写时自动跟随（有未保存修改时不打断）。
- **流式活动面板**：`ink:model:activity` 推送思考/正文字符数、正文尾部预览与已用时长；呼吸灯、扫描进度条和本地计时器保证模型短暂静默时界面仍在动。
- **兜底轮询**：阶段运行中 5 秒兜底刷新，空闲 20 秒；推送是主路径，轮询只做断线保险。
- **自动修订可配**：设置页可调 0–5 轮，总尝试次数 = 轮数 + 1；人工 P5 修订不设硬上限，稿件台分别显示人工/自动修订轮数。
- **可选无人值守**：开启后自动通过 G-B 蓝图确认与 G-C 归档抽查，配合“生成这一章/夜航”即可不逐阶段人工点击；闸门失败仍会停下，不会无限重试。
- **项目级写锁**：整章生成、人工阶段、夜航、蓝图按 `projectId` 互斥，不同项目可并行；A 书后台运行时 B 书仍可保存与生成。单章任务只锁本章，其他章节仍可存草稿；插件安装/导出全部等全局写操作仍要求无运行任务。
- **运行任务快照**：主进程 `runtime.snapshot` 暴露后台章节/阶段/蓝图/夜航；窗口重载、项目切换后顶栏、书架、切换器与夜航面板恢复状态，并可直接中止。
- **项目切换不串书**：顶栏切换器保留当前区块并重载新项目数据；详情、质量、轨迹请求带令牌，旧响应不会覆盖新项目；稿件台切书前先把草稿写回原书。
- **跨项目日预算**：每日预算按全部项目当日 `cost_ledger` 合计，并在每次模型调用前复核。
- **协作式中止**：单章生成第一次点中止只登记请求，当前 P 阶段完成并落盘后在阶段边界停下；再次点击才强制中止。P9 归档一旦开始会完成，避免半归档。

## 界面一览

> 以下截图来自真实 Electron 窗口（1280×900），项目数据为测试种子。

<table>
  <tr>
    <td width="50%">
      <img src="./docs/assets/screenshots/shelf.webp" alt="书架" width="100%" /><br />
      <sub><b>书架</b> · 多项目卡片、置顶/最近打开、运行状态、导入/恢复/复制与健康度</sub>
    </td>
    <td width="50%">
      <img src="./docs/assets/screenshots/command.webp" alt="指挥台" width="100%" /><br />
      <sub><b>指挥台</b> · 下一步、P0–P9 阶段轨、门控灯带与质量趋势</sub>
    </td>
  </tr>
  <tr>
    <td width="50%">
      <img src="./docs/assets/screenshots/manuscript.webp" alt="稿件台" width="100%" /><br />
      <sub><b>稿件台</b> · Tiptap 编辑、批注、diff、版本与 P4–P8 阶段操作</sub>
    </td>
    <td width="50%">
      <img src="./docs/assets/screenshots/quality.webp" alt="质量台" width="100%" /><br />
      <sub><b>质量台</b> · 15 维雷达、评分趋势、issue 清单与投稿包</sub>
    </td>
  </tr>
  <tr>
    <td width="50%">
      <img src="./docs/assets/screenshots/trace.webp" alt="轨迹台" width="100%" /><br />
      <sub><b>轨迹台</b> · 模型调用请求/响应、上下文装配、用量与成本、事件流与回放</sub>
    </td>
    <td width="50%">
      <img src="./docs/assets/screenshots/plugins.webp" alt="插件台" width="100%" /><br />
      <sub><b>插件台</b> · 运行时、贡献点、权限、生命周期日志与市场</sub>
    </td>
  </tr>
</table>

---

## 品牌资产

<p align="center">
  <img src="./docs/assets/branding/inkcube-icon.png" width="96" alt="InkCube 应用图标" />
</p>

应用图标以「墨方 / InkCube」为母题：深墨色立方体、金色顶面与一滴墨，冷蓝边光对应「墨与光」视觉系统。矢量源文件为 `resources/branding/inkcube-icon.svg`，构建产物位于 `apps/desktop/build/`，用于安装包、窗口图标与渲染进程 favicon。

| 使用场景 | 文件 |
| --- | --- |
| Windows 安装包 / 启动器 | `apps/desktop/build/icon.ico` |
| macOS DMG / Dock | `apps/desktop/build/icon.icns` |
| Linux AppImage / deb / 窗口 | `apps/desktop/build/icon.png`、`resources/branding/icon.png` |
| 渲染进程 favicon | `apps/desktop/src/renderer/public/icon.png` |
| README / 品牌展示 | `docs/assets/readme-banner.svg`、`docs/assets/branding/inkcube-icon.png` |

---

## 确定性流水线

InkCube 把“写作”拆成可判定、可回滚的 10 个阶段。P5 是修订回路，不占主链。

```mermaid
flowchart LR
  P0[P0 立项] --> P1[P1 世界观] --> P2[P2 章卡] --> P3[P3 初稿] --> P4[P4 评审]
  P4 -->|过线| P6[P6 一致性] --> P7[P7 账本] --> P8[P8 终审] --> P9[P9 归档] --> DONE[done]
  P4 -->|未过线| P5[P5 修订] --> P4
  P6 -->|结构性问题| P3
  P6 -->|局部问题| P5
```

| 层 | 规模 | 说明 |
| --- | ---: | --- |
| 流水线 | **P0–P9** | 立项、世界观、章卡、初稿、评审、修订、一致性、账本、终审、归档 |
| 人工闸门 | **5 个** | G-A 风格、G-B 蓝图、G-C 归档抽查、G-D 重开、G-E 插件权限 |
| 门控 | **15 条** | PG-01…PG-15；插件可注册 `XG-*` 扩展门控 |
| 机检码 | **67 条** | R-F / R-L / R-P / R-C / R-X / R-S 六组，29 条 blocking |
| 评分 | **15 维 / 150 分** | A 组 90、B 组 45、C 组 15；机检覆盖 5 维 29 分 |
| 账本 | **8 类** | 实体、物品、伏笔、时间线、势力、能力、称谓、禁忌 |
| 数据表 | **26 表 + 5 索引** | SQLite 索引 + 文件真相，WAL 单写者 |
| 归档事务 | **七步** | staging → validate → backup → pending → rename → readback → committed |

**关键设计：**

- **正文是唯一真相**：`chapters/*.md` 为准，SQLite 与 YAML 账本是影子层，不能反向覆盖作者手改。
- **单一写入口**：正文与账本只能经 `PipelineService` 事务写入，其他路径会被 `INK_WRITE_FORBIDDEN` 拒绝。
- **一次返回全部阻塞项**：门控收集所有失败，作者一次改完，不用“修一个、跑一次”。
- **可逆与可回放**：阶段可 rollback，归档有 journal，run 可 replay / fork。
- **反假绿**：机检结果不得被模型覆盖；评分必须有 3 段可定位的阅读证明。

---

## 架构

```mermaid
flowchart TB
  subgraph Desktop[Electron 桌面]
    R[Vue 3 Renderer<br/>五区工作台]
    M[Main Process<br/>窗口 · 密钥 · 文件 · SQLite · IPC]
    A[Agent Host<br/>Cordis Context]
    S[Plugin Sandboxes<br/>utilityProcess]
  end

  R <-->|typed IPC + zod| M
  M <--> A
  A --> E[Engine<br/>Pipeline · Gates · Ledger · Cost]
  A --> RU[Rules<br/>67 条机检码]
  A --> PR[Providers<br/>DeepSeek / OpenAI / Anthropic / OpenCode]
  A --> S
  E --> DB[(SQLite<br/>26 表 / 5 索引)]
  E --> FS[(项目目录<br/>chapters / plans / reviews / ledger)]
```

**进程边界：**

- **Renderer**：`contextIsolation: true`、`sandbox: true`、`nodeIntegration: false`，只经 `window.ink` 白名单通信。
- **Main**：窗口、密钥库、文件代理、SQLite 连接池、类型化 IPC 与权限仲裁。
- **Agent Host**：Cordis 根 Context，承载 `llm / tools / agents / pipeline / rules / ledger / gates / trace`。
- **Plugin Sandbox**：第三方插件在独立 `utilityProcess` 中运行，默认无网络、无任意文件系统。

**Monorepo 分层：**

| 包 | 职责 |
| --- | --- |
| `packages/domain` | 纯领域：字数、阶段状态机、15 维评分算术、文本工具 |
| `packages/rules` | 67 条机检码、检测器、规则包编译与 lint |
| `packages/engine` | Pipeline / Gate / Ledger / Cost / Archive / Trace / Blueprint |
| `packages/store` | SQLite 迁移、事务、WAL、journal 与恢复 |
| `packages/agent` | Agent Runtime、上下文预算、子代理循环 |
| `packages/kernel` | Cordis 引导、插件装载、配置层、沙箱宿主 |
| `packages/providers` | DeepSeek / OpenAI / Anthropic / OpenCode 兼容 Provider |
| `packages/export` | Markdown / TXT / DOCX / EPUB 3 导出 |
| `packages/tools` | 内置工具适配器与参数校验 |
| `packages/ui` | 设计令牌与 Naive UI 主题 |
| `packages/sdk` | 插件 SDK |
| `packages/contract` | 共享类型、IPC 契约、错误码 |

---

## 插件体系

InkCube 的内核只做插件加载与依赖路由，写作能力由插件提供。

| 维度 | 当前实现 |
| --- | --- |
| 插件类型 | `provider:llm`、`provider:store`、`tool`、`agent`、`stage`、`gate`、`rulepack`、`ui`、`exporter`、`theme` |
| UI 插槽 | **16 个**：标题栏、状态栏、侧栏、主舞台、抽屉、底槽、设置、书架角标、稿件右栏、质量列、轨迹详情、编辑器、主题令牌等 |
| 正式内置插件 | **10 个**：连续性审计、网文门控包、8 个风格包（冷硬悬疑 / 热血玄幻 / 甜宠言情 / 古风雅致 / 都市现实 / 硬科幻 / 武侠古典 / 轻喜日常）；随应用打包并默认加载 |
| 示例插件 | **20 个开发示例 + 3 个市场示例**，覆盖 provider / tool / agent / gate / stage / ui / theme / exporter；只在仓库测试/演示目录，不随应用打包、不被应用运行时扫描 |
| 权限模型 | G-E 新增权限一次性确认；`net` / `fs` 最小权限；装卸 3 轮零残留；生命周期审计（1MB 轮转） |
| 生态运营 | 健康摘要、市场搜索/分类/更新/批量更新、semver 版本校验、官方验证/社区标记、权限风险摘要、贡献点清单与一键重载 |
| 包完整性 | 入口 checksum + 包级 `packageChecksum`（覆盖旁路 import），拒绝 symlink / 入口越界 / 远端无 SHA256；原子安装 + 失败恢复 |
| 开发者工具 | `pnpm plugin:validate` / `plugin:checksum` / `plugin:pack` / `check:plugins`；发布清单见 [docs/plugin-publishing.md](./docs/plugin-publishing.md) |
| 内置插件工作台 | 网文门控、连续性审计与 8 个风格包各有页面；统一从侧边栏固定「插件视图」进入，页内保留已注册视图导航；平台作用域、R-X/R-C/R-S 逐章结果、锁定设定与运行时风格目标可见，风格页按项目风格互斥展示 |
| 开书创作档案 | 作者笔名、作品标签、目标读者、更新节奏、一句话 premise、核心卖点、主线目标、对标作品、创作禁忌、叙事视角、补充说明；随项目保存并进入蓝图生成 |
| 多项目工作台 | 顶栏切换器（`Ctrl+Shift+P`）、书架置顶/最近打开、后台运行标识；项目级写锁允许 A 书运行时继续操作 B 书；每日预算按全部项目合计；运行任务快照在重载后恢复并提供中止入口 |
| 轨迹模型调用检查器 | 完整 system/user 输入、模型参数、purpose、上下文装配、assistant 文本/推理、usage/token、成本、耗时、错误与 requestHash/responseHash；支持复制、事件流与原始 JSON |
| 配置层 | `inkcube.yml` + `inkcube.patch.yml` + `profiles/` + `models.yaml`，YAML 一等公民 |

插件清单（`plugin.yaml`）必须声明 `id`、`version`、`kind`、权限与贡献点；清单与资源契约由 `pnpm check:contract` 在 CI 中校验，包校验与发布流程见 [docs/plugin-publishing.md](./docs/plugin-publishing.md)。

---

## 模型接入

| Provider | 接口族 | 说明 |
| --- | --- | --- |
| **DeepSeek** | OpenAI Chat / OpenAI Responses / Anthropic Messages | 默认 `https://api.deepseek.com`；Anthropic 兼容 Base 为 `/anthropic`；真实 Key 已实测三套接口的流式/非流式、思考开关与 low/high/max effort |
| **OpenAI 兼容** | Chat Completions / Responses | 自定义 Base URL；可选 `max_tokens` / `max_completion_tokens` |
| **Anthropic 兼容** | Messages API | 默认 `anthropic-version: 2026-10-21`；支持 adaptive / manual thinking budget |
| **OpenCode Go** | OpenAI Chat / OpenAI Responses / Anthropic Messages | 三种接口族；自动携带 `x-opencode-session` 稳定会话头 |

- 模型清单来自实时 `GET /models`，解析上下文、输出上限、价格与 reasoning effort；缺失能力才回退本地模型表。价格统一为人民币元/百万 tokens：DeepSeek 使用官方高峰价（闲时减半），Provider 目录美元价按 1 USD = 7.2 CNY 折算。
- 执笔/评审模型可分别覆盖上下文长度与最大输出 token；覆盖值用于任务书装配、请求上限与轨迹回放。
- 设置页“测试连接”会真实读取 `/models`，并各发一次最小非流式/流式补全。
- API Key 只写系统钥匙串，不落明文到项目目录、日志、轨迹或导出包。

> DeepSeek 目录实测：1,048,576 上下文 / 393,216 最大输出；`deepseek-flash` / `deepseek-v4-pro` 均可用。真实项目链路验证记录见 [Provider 实测矩阵](./docs/provider-compatibility.md)。

---

## 快速开始

**环境要求：** Node.js ≥ 24.9、pnpm ≥ 11。

```bash
pnpm install
pnpm rebuild:electron   # 首次运行 Electron 前重建 better-sqlite3 原生 ABI
pnpm dev                # 启动 Electron + Vue 工作台
```

首次启动后：

1. 打开 **设置 → 模型**，选择 Provider，填写 Base URL、API Key 与模型 ID。
2. 点击 **测试连接**，确认 `/models` 与流式补全均可用。
3. 回到 **书架 → 新建项目**，走 5 步开书向导。
4. 在 **指挥台** 生成蓝图与章卡，在 **稿件台** 生成/编辑第 1 章。
5. 在 **质量台** 查看 15 维评分与门控，P9 归档后写入 `done`。

### 常用脚本

| 命令 | 说明 |
| --- | --- |
| `pnpm dev` | Electron 开发模式（主进程 + preload + renderer HMR） |
| `pnpm build` | 构建桌面应用 |
| `pnpm package` | electron-builder 打包（Windows NSIS / macOS DMG / Linux AppImage + deb） |
| `pnpm test` | Vitest 单测 / 集成测试（670 个 / 80 文件） |
| `pnpm test:coverage` | 覆盖率门禁（per-file ≥ 85%） |
| `pnpm test:e2e` | Playwright Chromium E2E + 视觉回归（68 个测试） |
| `pnpm test:electron` | 真实 Electron：启动冒烟 + 22 张 1280×900 截图基线 + 布局断言 + IPC 主链路 |
| `pnpm lint` / `pnpm format:check` | ESLint / Prettier |
| `pnpm typecheck` | Node + Electron main + Vue 三端类型检查 |
| `pnpm check:docs` | 校验四册文档计数与交叉引用 |
| `pnpm check:schema` | 内存 SQLite 执行迁移，校验 26 表 / 5 索引 |
| `pnpm check:contract` | 插件清单 / 市场索引 / 资源契约 |
| `pnpm check:plugins` | 正式插件 / 开发示例 / 市场示例包校验 |
| `pnpm plugin:validate` / `plugin:checksum` / `plugin:seal` / `plugin:pack` | 第三方插件校验 / 包摘要 / 写回校验 / `.inkpkg` 打包 |
| `pnpm check:scale` | 600 章夹具性能基准 |
| `pnpm cli --help` | Headless CLI：lint / count / schema / export / import / report / bundle / restore / submission |

### Headless CLI

```bash
pnpm cli lint chapters/chapter-001.md
pnpm cli count chapters/chapter-001.md
pnpm cli export ./my-book -o book.epub
pnpm cli report ./my-book -o report.md
pnpm cli bundle ./my-book -o book.inkproject
pnpm cli restore book.inkproject -o ./restored-book
pnpm cli submission ./my-book -o submission.zip --synopsis synopsis.txt --tags 悬疑,群像,民俗
```

---

## 目录结构

```text
inkcube/
├─ apps/
│  ├─ desktop/                 # Electron 主进程 + preload + Vue 渲染进程
│  └─ cli/                     # headless CLI
├─ packages/
│  ├─ contract/                # 共享类型 / IPC 契约 / 错误码
│  ├─ domain/                  # 纯领域：字数 / 状态机 / 评分算术
│  ├─ rules/                   # 67 条机检码 / lint / 门控求值
│  ├─ store/                   # SQLite 迁移 / 事务 / journal
│  ├─ engine/                  # Pipeline / Gate / Ledger / Cost / Trace
│  ├─ agent/                   # Agent Runtime / 上下文预算 / 子代理
│  ├─ kernel/                  # Cordis 引导 / 插件装载 / 沙箱
│  ├─ providers/               # DeepSeek / OpenAI / Anthropic / OpenCode
│  ├─ tools/                   # 内置工具适配器
│  ├─ export/                  # MD / TXT / DOCX / EPUB 3
│  ├─ ui/                      # 设计令牌 / Naive UI 主题
│  └─ sdk/                     # 插件 SDK
├─ plugins/                    # 10 个正式内置插件（随应用打包）
├─ examples/plugins/           # 20 个开发示例（仅测试/契约）
├─ examples/market-plugins/    # 3 个市场示例（仅演示）
├─ resources/                  # agents / briefs / styles / rulepacks / schemas
├─ migrations/                 # SQLite DDL
├─ tests/                      # unit / integration / e2e / electron
├─ scripts/                    # docs / schema / contract / scale
├─ config/                     # 用户配置示例
├─ docs/                       # 四册规范 + ADR + 实测矩阵
└─ docs/assets/                # README 横幅、图标与界面截图
```

---

## 测试与质量

| 类别 | 当前基线 |
| --- | --- |
| Vitest | **670 个测试 / 80 个文件**，全部通过 |
| 覆盖率 | 语句 **95.45%** / 分支 **89.35%** / 函数 **97.37%** / 行 **96.76%** |
| Chromium E2E | **68 个**（55 交互 + 13 视觉基线） |
| Electron | **4 个**：启动冒烟 + 22 张 1280×900 页面基线 + 1024/1440/1920 布局断言 + IPC 主链路 + 本地兼容模型 P0–P9 生成归档；另有 3 个真实模型 opt-in（单章 / 3 章夜航 / 中断续跑，无 key 跳过） |
| 门控夹具 | 15 门控 × 4 夹具 = **60** |
| 机检码 | **67 条**，blocking **29 条** |
| CI | **15 个 job**：Quality / Test × 3 OS / Coverage / E2E / Electron / 打包与安装冒烟；tag 额外运行 Release job |

**v0.1.26 流式解包与真实 3 章夜航（2026-12-09）：**

- **流式恢复**：`.inkproject` 恢复从 JSZip 整包加载改为 `unzipper.Open.file` 只读中央目录；每个 entry 用流解压并同步计算 SHA256/size，不再把整包读入内存。
- **真实 3 章夜航**：`deepseek-flash` 连续跑完 3 章，得分 **121.5 / 109 / 115.5**，成本 **107 分**、**56 次**模型调用；三章均 done。
- **真实中断续跑**：第 2 章初稿阶段取消后，报告 `completed=1 / paused=true`，第 2 章已花 **4 分**被正确结算；再次启动从未完成章 2 续跑，最终 111 分、`attempts=3`，第 1 章正文不变。
- **依赖**：`@inkcube/engine` 与桌面端直接依赖 `unzipper@0.12.5`；构建时外部化，避免 `@aws-sdk/client-s3` 被误打包。
- **测试**：670 个 Vitest / 80 文件；68 个 Chromium E2E；真实 Electron 4 个 + 3 个真实模型 opt-in（单章 / 3 章夜航 / 中断续跑，无 key 跳过）；覆盖率 95.45% / 89.35% / 97.37% / 96.76%。

**v0.1.25 夜航 2 章连跑与 bundle 流式打包（2026-12-09）：**

- **真实 2 章夜航**：`deepseek-flash` 连续跑完第 1/2 章，两章均 `done`，得分 108 / 116，成本 52 分、38 次模型调用；真实 opt-in 回归 `tests/electron/real-nightrun.spec.ts`。
- **异常中断恢复**：新增确定性 pipeline 回归——第 1 章归档后，第 2 章在 P3 协作式中止；`nextChapterNo` 回到 2，重跑只补第 2 章，不重复第 1 章。
- **bundle 流式打包**：打包改为项目 `.staging` 磁盘 staging + 文件流复制/hash + `JSZip.generateNodeStream` 流式写 zip；不再把整项目文件读进内存。
- **恢复逐文件流式解压**：每个 zip entry 用 `nodeStream` 解压并同步计算 hash/size，再按 manifest 校验；`inkcube.db` 单独校验 `databaseHash`。
- **大项目回归**：121 个文件 + 4MB 二进制 bundle/restore 往返通过；篡改、缺文件、大小不一致、未登记文件仍拒绝。
- **IPC 修复**：`nightRunStart` schema 补上 `maxReviseRounds`，渲染端传入不再被 strip。
- **测试**：670 个 Vitest / 80 文件；68 个 Chromium E2E；真实 Electron 4 个 + 2 个真实模型 opt-in（无 key 跳过）；覆盖率 95.49% / 89.38% / 97.37% / 96.76%。

**v0.1.24 夜航成本对账与 bundle 全量快照（2026-12-09）：**

- **夜航异常成本对账**：`NightRunOptions.costForChapter` 读取该章 `run.cost_cents` 实际累计；成功章取流水结果与实测成本的较大者，异常章按基线差值结算已花成本，并写入 `NightRunReport` 与 `CostService.spentCents`，不再固定记 0。
- **按章成本查询**：`WorkspaceService.chapterCostCents(root, chapterNo)` 汇总该章全部 run（含失败/截断调用），供夜航异常结算复用。
- **bundle 全量文件快照**：打包时一次性捕获所有发布文件 buffer；manifest 记录每个文件 `path/hash/size` 与 `databaseHash`，zip 阶段不再二次读盘。
- **恢复逐文件校验**：恢复时校验每个文件与 SQLite 快照的 SHA256，拒绝被篡改的文件、数据库与未登记的新增文件；旧包没有 `files/databaseHash` 时保持兼容。
- **测试**：665 个 Vitest / 80 文件；68 个 Chromium E2E；真实 Electron 4 个 + 1 个真实模型跳过；覆盖率 95.36% / 89.24% / 97.36% / 96.67%。真实 `deepseek-flash` 114.5 分归档；另一次输出因 23:17 位置冲突被 P6 SEM-03 正确阻断。

**v0.1.23 核心代码审计与缺陷根治（2026-12-09）：**

- **门控完整性**：P7–P9 必须有通过且绑定当前正文的 P6 check；P8/P9 重新评估 P6/P7；无正文引文的 `machineOverrides` 不再放行 R-P/R-L；P2 门控进入夜航链路且不再用空正文判覆盖率。
- **数据一致性**：归档 DB 提交后 journal/清理失败不再回滚正文；恢复区分“未开始”和“rm 后 rename 前崩溃”，从备份恢复旧稿；journal 短写/坏行容错；bundle 逐章校验 DB 快照与正文 hash，不再携带源项目 journal。
- **导出/导入**：缺正文或 hash 不一致的章节导出直接失败，不再静默空章；导入按 `state/import.json` 指纹断点续传，失败重试不重复章。
- **安全边界**：已存 LLM Key 绑定 provider/baseUrl/modelsUrl/auth，切换端点必须重新输入；`import.preview` 只读文件选择器白名单；外链只允许 http(s)/mailto 并拦截顶级导航；Linux `basic_text` 不落盘密钥；`pipeline.submit` 严格校验 payload；CLI 导出文件名 slug 化。
- **计费与运行时**：失败/截断调用也记成本；Anthropic 缓存读写并入 prompt token；`modelOverrides.price` 真正参与计费；全局 in-flight 预占防多项目突破日预算；SSE 响应体空闲超时；沙箱在 `ready` 与激活之间崩溃也会通知宿主；项目锁原子抢占 + token 释放。
- **存储**：书架索引/设置原子写 + 健康 `.bak`；SQLite 迁移 DDL 与 `user_version` 同事务，失败关闭连接；共享备份目录按项目 label 轮转。
- **测试**：658 个 Vitest / 80 文件；68 个 Chromium E2E；真实 Electron 4 个 + 1 个真实模型跳过；覆盖率 95.45% / 89.27% / 97.36% / 96.74%。真实 `deepseek-flash` 回归 109.5 分归档；另一次输出触发 R-C-02 时被 P6/P9 连续性门控正确阻断。

**v0.1.22 第三方插件生态运营（2026-12-08）：**

- **包完整性**：入口 `trust.checksum` + 包级 `trust.packageChecksum`，覆盖旁路 import；安装/装载前双层校验。
- **安装边界**：入口必须位于插件目录内；拒绝绝对路径、`../`、symlink；复制时排除根目录 `.git`/`node_modules`。
- **远端可信安装**：远端市场条目必须有真实 SHA256 与 HTTPS 下载地址；placeholder 只能随包内置；解压限制 50MB/200MB/5000 文件。
- **市场运营**：semver/URL/checksum/engines 校验，同 id 取最高版本；官方验证/社区标记、许可证、兼容范围、权限风险摘要；一键批量更新与已安装卡直接更新。
- **权限运营**：安装/升级只对新增权限弹一次确认；LLM 预算提升视为新权限；授权/禁用状态原子写 + `.bak`；审计日志 1MB 轮转。
- **开发者工具**：`pnpm plugin:validate / plugin:checksum / plugin:seal / plugin:pack / check:plugins`；CI 增加 `check:plugins`；发布文档 `docs/plugin-publishing.md`。
- **测试**：620 个 Vitest / 76 文件；68 个 Chromium E2E；真实 Electron 4 个；覆盖率 95.83% / 89.53% / 97.52% / 97.09%。

**v0.1.21 代码审计与真实 DeepSeek 回归（2026-12-08）：**

- **P3/P5 前置短路**：字数/排版/结构阻断在 P4 前拦住，不再为一篇必然被拒的稿子支付评审、语义和账本调用。
- **长度修复**：初稿或修订稿超出章卡目标时，最多两轮定向压缩/扩写；仍不达标才进入门控，并显示“未进入 P4 评分”。
- **章卡重复标题**：模型在 H1 后重复一行纯文本标题时自动清理，避免 R-F-08/R-P 误报。
- **叙事机检降误报**：R-P-01/03/04/05/08 改为章卡短语任意 4 字窗口 + 双字覆盖率匹配；节拍覆盖 ≥80% 时不再判“主线零推进”。
- **误报复核**：P4 评审可用带理由和正文引文的 `machineOverrides` 复核 R-P/R-L 启发式误报；R-F/R-C/R-X/R-W 硬规则不可覆盖。该结论会进入 P6 门控与人工提交，而不是只写进 review 文件。
- **真实 DeepSeek**：`deepseek-flash` + 流式 + 思考，真实跑通目录/非流式/流式/JSON 评审与 P0–P9 单章归档。
- **设置可靠性**：`llm.json` 与模型能力快照改为原子写 + `.bak`，主文件损坏不再静默回到默认 provider。
- **评分失效**：正文改动后 `chapter.score` 清零，质量台/章卡表不再显示上一版评审分。
- **P8 前置门控**：定稿在调用摘要模型前先跑 P3/P5/P4；失败不会留下与新正文不一致的 summary/final。
- **P7 数值字段兜底**：模型把 `since/weight/plantedChapter` 写成“三年前/高”时收敛为有限整数，不再触发 SQLite `NOT NULL` 原生崩溃。
- **测试**：610 个 Vitest / 75 文件；68 个 Chromium E2E；真实 Electron 4 个；覆盖率 95.86% / 89.48% / 97.50% / 97.08%。

**v0.1.20 稿件台与字数门控修复（2026-12-08）：**

- **稿件台三栏可见**：≤1500 宽度不再把章卡与批注推到首屏外；全局全景改为覆盖层，稿件台始终使用完整主舞台。
- **章卡偶发空白**：`outline.plan` 从写通道改回只读通道，流水线运行中也能读取章卡；YAML 原子写入 + `.bak` 回退，单项刷新失败不再清空整块数据。
- **实体类型着色**：人物/地点/势力/道具/设定规则使用统一色语义，稿件台、全景与设定集一致。
- **P4 评分常驻**：右侧新增评分卡，显示总分、门槛、A 组、模型自评、机检分、问题数、评审时间与“正文已改/评分失效”状态。
- **P4/P5 不再盲循环**：P3/P5 字数阻断与 P4 报告合并为最新门控快照，批注区与下一轮修订都能看到；分数达标但同一组阻断连续出现时自动停止，并列出每轮分数/阻断/停止原因。
- **字数限制一致**：章卡 `wordTarget` 优先于项目缺省区间；PG-03、R-W-14、稿件台与模型提示共用同一目标；R-W-14 按规则书 ±5% 容差扣 0.5，真正越界才扣 2；P8 定稿与 P9 归档会重跑 P3/P5/P4，手动流程也不能绕过字数门槛。
- **测试**：601 个 Vitest / 75 文件；68 个 Chromium E2E；真实 Electron 4 个；覆盖率 95.95% / 89.54% / 97.54% / 97.10%。

**v0.1.19 内核与流水线缺陷修复（2026-12-08）：**

- **人工 P4 机检优先**：评审分数合并机检 5 维，保留 `modelScores` 与 `machine.hits`，不再忽略机检分。
- **人工 P6 保留机检**：`semanticCheck` 写 `check.yaml` 时同时保留 `machine`，不再覆盖 P6 机检命中。
- **自动修订阶段**：夜航 attempt>1 的产物阶段修正为 P5，取消/重载后的状态与事件一致。
- **设置可靠性**：`settings.json` 原子保存 + `.bak` 备份恢复；主文件损坏不再静默重置全部设置；插件市场地址只接受 http(s)。
- **插件内核**：非法 semver range 不再崩溃；theme 插件可注入 UI；注册表 disposer 不再泄漏闭包。
- **模型**：自定义模型未填 context/maxOutput 时默认 1M/384k（maxOutput 不超过上下文一半）。
- **规则包闭环**：`check:contract` 校验 YAML/TS 一致、每条码有详细说明与 engine 消费方、每条叙事规则有消费方。
- **测试**：587 个 Vitest / 74 文件；68 个 Chromium E2E；真实 Electron 4 个；覆盖率 95.98% / 89.55% / 97.65% / 97.11%。

**v0.1.18 长思考流水线稳定性修复（2026-12-08）：**

- **默认预算放大**：思考地板 128k（default/high/medium）、xhigh 128k、max 192k；未知模型兜底 1M 上下文 / 384k 输出。
- **Agent 上限放大**：drafter/reviewer/continuity/outliner 256k，showrunner/worldsmith/planner 192k；单章 token 上限 512k–1.5M。
- **空输出自动恢复**：保持用户 thinking 设置不变，自动提高 max_tokens（首次至少 64k，之后翻倍到模型上限）并改用非流式重试，最多 3 次。
- **轨迹记录**：每次重试记录 finishReason、reasoningChars、下一次输出预算与结果；成功/失败都可追溯。
- **P4 真实回归**：`deepseek-flash`、thinking=auto、stream=true，`maxOutputTokens=133000`，返回 1661 字 JSON，`finishReason=stop`，空输出重试 0 次。
- **测试**：575 个 Vitest / 73 文件；68 个 Chromium E2E；真实 Electron 4 个；覆盖率 96.00% / 89.54% / 97.64% / 97.12%。

**v0.1.17 角色上下文与规则包重构（2026-12-08）：**

- **规则包详细化**：67 条机检码全部补齐 requirement/check；新增 36 条 N 叙事规则，覆盖开篇、知识边界、对话、水字数、钩子、伏笔碎嘴、首次描写锁定等脚本抓不到的规则。
- **禁止孤立规则**：机检码必须含 engine 消费方，叙事规则必须至少一个模型角色消费；评审官消费全量，执笔/连续性/归档/章卡/世界观/总编按职责取子集。
- **system/user 分层**：角色身份、详细规则、评分口径、输出契约、风格目标进 system；章卡、前文、摘要、账本、当前正文、问题清单进 user。
- **跨章上下文**：执笔/评审/连续性拿到近 5 章摘要、上一章/上上章完整正文、handoff、未闭合线索、8 类账本与蓝图人物/势力/世界规则切片。
- **修订与评审**：人工 P5 修订不设硬上限，自动修订按设置 0–5；稿件台分列人工/自动轮数；P5 必须携带当前章正文；P4 评审前先计算机检分，SEM 口径统一为规则书 PG-06。
- **轨迹台**：`context_meta` 新增 `role_rules` 系统块，每个角色的 system/user 装配都可查看。
- **测试**：570 个 Vitest / 72 文件；68 个 Chromium E2E；真实 Electron 4 个；覆盖率 95.99% / 89.55% / 97.63% / 97.12%。

**v0.1.16 指挥台与稿件台体验修复（2026-12-08）：**

- **指挥台后台运行条**：显示章节 / 阶段 / 蓝图 / 夜航任务与消息，可直接跟随运行章或中止；没有运行快照时回退流水线事件。
- **评分图增强**：门槛线、章号与分数标签、点击跳章、质量台入口；蓝图按存在状态显示生成 / 重生成。
- **稿件台切章保护**：上一章/下一章与章节下拉切换前先落盘，失败则取消；离开路由同样保护；`Ctrl+S` 立即保存。
- **写作辅助**：字数目标条与完成状态、未保存标记、章卡缺失时的当前章/下一章兜底、专注写作隐藏左右栏并收起抽屉。
- **流水线续写**：归档或 P8 定稿后自动进入下一章，运行章可跟随，运行中统一禁用阶段写操作。
- **缺陷修复**：切章丢稿、运行中可编辑导致保存失败、指挥台看不到真实任务、归档后停在旧章、刷新重复评审。
- **测试**：555 个 Vitest / 70 文件；68 个 Chromium E2E（55 交互 + 13 视觉）；真实 Electron 4 个（22 张页面基线）；覆盖率 95.89% / 89.25% / 97.40% / 97.00%。

**v0.1.15 轨迹台模型调用检查器（2026-12-08）：**

- **模型调用不再黑箱**：请求页签展示完整 system/user 消息、模型、purpose、temperature、maxOutputTokens、stream、requestHash；响应页签展示文本、推理、finishReason、usage、错误与 responseHash。
- **上下文可视化**：context_meta.v2 预算条、included/dropped/truncated、回源入口；事件流与原始 JSON 均可查看和复制。
- **Run 聚合与筛选**：耗时、输入/输出/缓存 token、成本、状态；按模型/引擎、状态、Agent、章节与关键词筛选，默认优先模型调用。
- **数据契约**：新增 `trace.detail` 与 `TraceRunDetail`；run 摘要补齐 projectId、durationMs、tokens、cacheHit、cost。
- **记录增强**：purpose、finishReason、usage、cache hit 与 aborted 状态写入轨迹；导出报告包含完整输入/输出。
- **测试**：555 个 Vitest / 70 文件；64 个 Chromium E2E；真实 Electron 4 个（22 张页面基线）；覆盖率 95.89% / 89.25% / 97.40% / 97.00%。

**v0.1.14 流水线运行任务恢复（2026-12-08）：**

- **运行任务快照**：主进程 `runtime.snapshot` 暴露后台章节/阶段/蓝图/夜航；窗口重载后顶栏、书架、切换器与夜航面板恢复状态。
- **后台任务区**：项目切换器列出全部运行任务，可直接中止；不再需要先切回对应项目。
- **写锁边界**：单章生成/阶段只锁本章，其他章节仍可保存草稿；夜航/蓝图仍锁全书；修复 `pipelineSubmit` 误释放阶段锁。
- **重载恢复**：章节任务恢复为只读+可中止；夜航恢复为本项目/其他项目提示；任务结束后锁释放、草稿保存恢复。
- **发送隔离**：窗口销毁或发送失败不会中断模型调用与归档落盘。
- **真实 DeepSeek**：`deepseek-flash` 单章归档 110.5 分；双项目并行 114.5 / 117.5 分、最大并发 2；P3 取消后锁释放且草稿可保存。
- **测试**：552 个 Vitest / 70 文件；62 个 Chromium E2E；真实 Electron 4 个（22 张页面基线）；覆盖率 95.82% / 89.05% / 97.37% / 96.96%。

**v0.1.13 多项目工作台（2026-12-08）：**

- **顶栏项目切换器**：任意项目页可直接换书，保留当前区块；显示后台运行数量；支持搜索、置顶/运行/当前标记与 `Ctrl+Shift+P`。
- **书架置顶与最近打开**：星标置顶、最近打开排序与徽标、后台运行徽标；项目摘要显示作者、标签与按项目门槛计算的真实健康度。
- **项目级写锁**：章节生成/人工阶段/蓝图/夜航按项目互斥，不同项目可并行；A 书运行时 B 书仍可保存与生成，插件/导出全部仍全局锁定。
- **切换不串数据**：页面监听项目变化重载，详情/质量/轨迹请求带令牌，稿件台切书前写回未保存草稿；数据刷新按项目版本号过滤。
- **跨项目日预算**：每日预算按全部项目当日成本合计，每次模型调用前复核。
- **缺陷修复**：删除活动项目后 activeId 不一致、重复书架路径、同路径重建旧 ID 误命中、筛选空态误报、夜航切书后中止错项目。
- **测试**：551 个 Vitest / 70 文件；60 个 Chromium E2E；真实 Electron 4 个（22 张页面基线）；覆盖率 95.82% / 89.05% / 97.37% / 96.96%。

**v0.1.12 开书向导与创作档案（2026-12-07）：**

- **整宽双栏开书面板**：向导不再限制 720px，左侧分区表单 + 右侧实时项目预览，按主舞台自适应铺满并保留页面边距。
- **新增创作档案字段**：作者笔名、作品标签、目标读者、更新节奏、一句话 premise、核心卖点、主线目标、对标作品、创作禁忌、叙事视角、补充说明。
- **真正落库**：`project.meta_json` 单列保存创作档案，旧项目默认空档案；项目详情、设置页“创作档案”可直接回读。
- **蓝图输入增强**：创作档案作为蓝图提示的目标读者、视角、标签、对标、禁忌与补充说明；从指挥台重生成也会自动复用。
- **步骤重排**：基础信息 → 故事定位 → 文风层（G-A）→ 蓝图偏好 → 预算与确认；上一步/下一步常驻页头。
- **数据库迁移**：新增 `0002_project_meta.sql`，schema v2；旧库打开自动迁移，保留旧项目行。
- **测试**：548 个 Vitest / 69 文件；53 个 Chromium E2E；真实 Electron 4 个（22 张页面基线）；覆盖率 95.89% / 89.09% / 97.36% / 96.96%。

**v0.1.11 插件页面统一入口（2026-12-07）：**

- **固定「插件视图」菜单**：侧边栏不再把每个 `stage.views` 贡献点铺成一级菜单，统一为一个项目级「插件视图」入口。
- **页内导航保留**：插件页面继续显示“已注册视图”导航；所有提供菜单与页面的插件都从这里点击进入对应页面。
- **不再渲染 `sidebar.sections`**：插件菜单统一走页面入口，侧边栏不再被第三方菜单撑开；已有 `stage.views` 插件无需改清单。
- **空态与下线态**：当前项目没有插件视图时显示专用空态；插件禁用/卸载/视图写错时保留明确的“视图已下线”。
- **入口高亮**：处于任意插件页面（含旧深链）时，固定「插件视图」菜单保持 active；命令面板也新增“打开插件视图”。
- **测试**：545 个 Vitest / 69 文件；52 个 Chromium E2E；真实 Electron 4 个（22 张页面基线）；覆盖率 95.97% / 89.10% / 97.43% / 97.03%。

**v0.1.10 模型配置自由性与调用稳定性（2026-12-07）：**

- **模型设置四区重构**：连接与认证 / 角色与模型 / 请求与容错 / 模型目录；Provider 预设卡片一键套用官方、OpenCode 与本地端点。
- **认证扩展**：支持 Bearer、api-key、x-api-key、无认证与自定义认证头；可附加自定义请求头，兼容 Azure、Ollama、LM Studio、vLLM 与自建网关。
- **请求稳定性**：统一请求超时、指数退避重试与 Retry-After；只重试网络错误、408/409/425/429/5xx，401/403/400/404 立即失败；超时只覆盖连接与响应头。
- **测试连接不再保存**：使用当前草稿配置测试，返回目录 / 非流式 / 流式三段结果与各自耗时，不写 `llm.json`、不改项目设置。
- **模型能力覆盖**：可为任意模型补全上下文、最大输出、思考、工具、JSON、推理强度与价格；优先于实时目录与本地模型表。
- **无认证本地端点**：`auth: none` 时不需要 API Key，`llm.status.configured` 仍为 true；夜航与开书向导不再误判未配置。
- **测试**：545 个 Vitest / 69 文件；51 个 Chromium E2E；真实 Electron 4 个（22 张页面基线）；覆盖率 95.97% / 89.10% / 97.43% / 97.03%。

**v0.1.9 内核、流水线与插件链路加固（2026-12-07）：**

- **P5 修订必须重新评审**：P6/P7/P8/P9 提交前校验 `review.subjectHash` 与当前正文；P5 改稿后旧 P4 评审会直接拒绝，不再带着新正文推进到 P7 才失败。
- **账本 delta 绑定正文**：`ledger/chNNN.delta.yaml` 写入 `subjectHash`，P7 门控使用 delta 自身 hash；旧正文的账本产物不能再通过 P7。
- **幂等提交绑定快照**：`submitStage` 的 `idemKey` 现在包含正文 hash；正文变化后重放同一 key 不会返回旧门控回执。
- **无改动修订不消耗轮次**：逐段接受后正文未变化时，不写 revision、不增加修订轮次、不推进 P5。
- **取消语义修正**：新增 `cancelled` 阶段状态；协作式中止与强制中止不再误报 `passed/failed`，取消后仍触发页面失效刷新。
- **阶段事件全量失效**：P2/P6/P7 也触发数据刷新，且 pipeline scope 扩展到正文、大纲、世界书、成本与轨迹；夜航中页面不再等到整轮结束才更新。
- **插件崩溃实时上报**：沙箱崩溃/致命错误通过 `onPluginStatus` 回传主进程，插件台、侧边栏与审计立即更新；贡献点仍即时清理。
- **沙箱链路加固**：持续消费子进程 stdout，避免大量日志填满管道导致卡死；权限 RPC 增加 15 秒超时，卸载时拒绝所有挂起请求。
- **风格页与主题修复**：切换项目风格后重新应用主题令牌；直达非当前风格页显示明确不匹配，而不是误报“视图已下线”。
- **插件包边界**：市场 `localPath` 限制在允许根目录内；解压后总大小限制 200MB。
- **测试**：530 个 Vitest / 68 文件；50 个 Chromium E2E；真实 Electron 4 个（22 张页面基线）；覆盖率 95.94% / 89.07% / 97.41% / 97.00%。

**v0.1.8 风格包单一真相源与稿件台实时正文（2026-12-07）：**

- **8 个风格包都有内置插件**：冷硬悬疑、热血玄幻、甜宠言情、古风雅致、都市现实、硬科幻、武侠古典、轻喜日常；每个插件都注册质量列、逐章风格页与独立主题令牌。
- **单一真相源**：运行时通过 `resources/styles/*.yaml` 读取目标区间，`STYLE_TARGETS` 只保留为无资源场景的回退；新增 `style.profile` IPC，插件页不再复制指标。
- **按项目风格互斥展示**：侧边栏、质量列、主题令牌只显示与当前项目 `stylePack` 匹配的插件；直接打开其它风格页会提示不匹配。
- **稿件台实时正文修复**：流程运行中的 P3 落盘、P5 修订会触发当前章正文重新读取；不再等流程结束或阻断后才显示。
- **P5 数据广播补齐**：主进程阶段完成广播从 P3/P4/P8/P9 扩展到 P3/P4/P5/P8/P9。
- **测试**：524 个 Vitest / 68 文件；47 个 Chromium E2E；真实 Electron 4 个（22 张页面基线）；覆盖率 96.04% / 89.16% / 97.48% / 97.12%。

**v0.1.7 内核与流水线优化（2026-12-07）：**

- **写权限绕过修复**：插件 `fs.write` 不再能通过 `$project/**`、`**/*`、`foo/chapters/**` 等宽泛 glob 直接写 `chapters/` 与 `ledger/`；权限编译同时做路径段与 picomatch 实际匹配检查。
- **幂等键隔离**：`submitStage` 的 `idemKey` 缓存现在按 `projectId + stage + chapterNo` 校验 caller，避免不同项目/阶段复用同一个键拿到旧门控回执。
- **自动保存去重**：正文未变化时不再重复写文件、追加 `revision` 或把已进入 P4+ 的章节退回 P3；自动保存只对真实变更生效。
- **沙箱早退**：插件在 `ready` 前以任意退出码结束都会立即标记 failed，不再空等 10 秒启动超时。
- **示例权限收敛**：两个导出器示例改为只写 `$project/exports/**`，与新写保护规则一致。
- **测试**：520 个 Vitest / 66 文件；45 个 Chromium E2E；真实 Electron 4 个（22 张页面基线）；覆盖率 96.06% / 89.18% / 97.47% / 97.14%。

**v0.1.6 流程与插件稳定性（2026-12-07）：**

- **插件沙箱崩溃清理**：崩溃/退出时立即移除该插件的工具、门控、Agent、阶段与 UI 贡献点，拒绝所有挂起调用；不会留下指向死进程的幽灵工具或让主链等到 5 秒超时。
- **插件门控抗损坏数据**：`rules` 非数组、规则为空、`platforms` / `flags` 类型错误时只产生 `INK_RULEPACK_INVALID` advisory，不再让整次门控求值抛异常。
- **阶段写入隔离**：蓝图生成纳入统一“章节操作空闲”检查；阶段运行期间禁止自动保存草稿，避免保存与评审/修订/归档使用的正文快照竞态。
- **归档完整性**：归档前重新计算磁盘正文 hash，与数据库索引和评审 `subjectHash` 双重比对；外部手改未重新评审时拒绝归档。
- **草稿原子落盘**：正文自动保存改为临时文件 + rename，崩溃不会留下半章文件。
- **恢复失败可见**：`recoverAll` 恢复异常会写 `state/recovery.json`，UI 可显示人工复核横幅，不再只留在启动日志。
- **测试**：518 个 Vitest / 66 文件；45 个 Chromium E2E；真实 Electron 4 个（22 张页面基线）；覆盖率 96.05% / 89.15% / 97.47% / 97.13%。

**v0.1.5 内置插件包升级（2026-12-07）：**

- **网文门控包 0.2.0**：按清单配置生成平台作用域（番茄/起点/七猫/晋江）与额外词表，R-X-01..09 全码逐章视图，平台范围与配置来源可见；移除未使用的文件/数据库权限。
- **连续性审计 0.2.0**：新增 R-C-01..12 / SEM-01..05 / PG-06 逐章仪表盘、锁定设定清单、活跃伏笔与逾期摘要；Agent 预算改由插件清单驱动。
- **冷硬悬疑风格包 0.2.0**：新增质量台“风格偏差”列、R-S-01..08 逐章视图、6 项目标区间与容差展示；主题令牌保留。
- **核心修复**：插件清单 `config.defaults` 现在真正传入沙箱；三个内置插件移除死权限；内置插件源码纳入 `typecheck`，`check:contract` 校验 `plugin.yaml` 与 `package.json` 版本一致。
- **插件平台作用域**：声明式插件门控支持 `platforms` 字段，非目标平台自动跳过；新增 ReDoS/超长正则拒绝测试。
- 测试基线：**514 个 Vitest / 66 文件**；**45 个 Chromium E2E**（33 交互 + 12 视觉）；真实 Electron 4 个（22 张页面基线）；覆盖率 96.14% / 89.22% / 97.38% / 97.18%。

**v0.1.4 插件核心与生态运营（2026-12-07）：**

- 插件台升级：健康摘要、已安装搜索/来源筛选、市场搜索/分类/仅看可安装、更新提示、校验状态、权限中文解释与贡献点清单。
- 核心修复：升级安装后强制重载新版本；同 id 多版本目录按 semver 选最高版本；安装改为 staging→rename 原子替换并恢复崩溃残留；覆盖同名 agent/stage 的插件卸载后自动回退前一个贡献点。
- 市场安装修复：SDK 提供纯 JS 运行时入口，解决安装到用户目录后 Node 24 拒绝执行 `node_modules` 下 TypeScript 的问题；真实安装 → 重装 → 卸载回退内置插件 11/11 通过。
- 生态安全：市场索引 5 秒超时回退内置目录；插件包下载 30 秒超时与 50MB 上限；插件门控拒绝超长/嵌套量词正则，避免 ReDoS 冻结主进程。
- 插件页签：`viewId` 必须精确匹配，旧链接或拼错视图显示“视图已下线”，不再串到 `views[0]`。
- 新增 `plugins.reload(id)` IPC 与生命周期审计 `reload` / `load-failed`；失败插件无需重启应用即可重载。
- 测试基线：**510 个 Vitest / 65 文件**；**43 个 Chromium E2E**（31 交互 + 12 视觉）；真实 Electron 4 个；覆盖率 96.14% / 89.21% / 97.38% / 97.18%。

**v0.1.3 插件下线一致性（2026-12-07）：**

- 插件禁用后，侧边栏的插件一级入口立即移除；直达旧链接显示“视图已下线”，提供返回指挥台 / 打开插件台；重新启用后入口自动恢复。
- 根因修复：`pluginStore.refresh(true)` 强制排队刷新，避免复用插件启停前的旧贡献点快照。
- Electron 工作流断言插件禁用时 `quality.column` 与 `stage.views` 贡献点为 0，恢复后重新出现。
- 真实项目 UI 检查 **7/7 通过**，控制台错误 **0**；Chromium E2E 39 个；Vitest 505 个；覆盖率 96.10% / 89.27% / 97.09% / 97.11%。

**v0.1.2 设置页与平台合规工作台（2026-12-07）：**

- 设置页改为四分区导航 + 模型面板双列布局；真实 Electron 在 1024 / 1440 / 1920 三种宽度下逐页断言，无横向溢出。
- 平台合规视图从占位键值页升级为逐章仪表盘：统计卡、命中章节、R-X-01、状态/评分与“打开稿件台”入口；页面内解释 P3/P5 检查、质量台平台合规列与投稿包 SC-07 的区别。
- 真实项目 UI 检查 **8/8 通过**：设置页 4 个分区可切换、平台合规页 4 个统计卡 + 2 章逐章表 + 跳转稿件台，渲染器控制台错误 **0**。
- Chromium E2E 增至 **38 个**；Electron 4 个；Vitest 505 个；覆盖率 96.10% / 89.27% / 97.09% / 97.11%。

**v0.1.1 正文零 Markdown 专项回归（2026-12-07）：**

- 模型仍是 `deepseek-flash`（1,048,576 上下文 / 393,216 输出，`stream=true`、`thinking=on`、`reasoning_effort=max`）。
- 新项目《无声校对》2 章归档：**4,147 字**、均分 **118.5**、分数 123 / 114、阻断 **0**；48 个 run 全部 `ok`，控制台错误 **0**。
- 正文逐字扫描 **22/22 项断言通过**：两章正文均无 `#`（系统标题除外）、`**`、`__`、列表、引用、代码、链接、图片、表格、HTML 与 `***` / `---` / `___` 分割线；两章都使用单独一行 `……` 转场。
- 导入旧 Markdown 稿测试通过：`**粗体**`、`***`、`##`、列表、引用、链接、表格全部降级为纯文本，分割线转成 `……`，章节标题保留。
- 全项目 48 次真实模型调用、46,108 输入 + 128,530 输出 tokens、成本 **121 分（¥1.21）**、0 失败 run。

**v0.1.0 真实 DeepSeek 发行回归（2026-12-07）：**

- 模型配置：`deepseek-flash`，**1,048,576** 上下文 / **393,216** 最大输出，`stream=true`、`thinking=on`、`reasoning_effort=max`；真实 `/models` 探测、非流式补全与流式补全全部通过。
- 全新项目《回声档案》完成 6 章 P0–P9 归档：**21,244 字**、均分 **118.33**、最低 **115.5**、阻断 **0**；第 1 章 3,010 字 / 116 分，第 2–6 章 3,366 / 3,470 / 4,522 / 3,796 / 3,080 字。
- 第 1 章走 UI 实况生成：活动面板计时、思考字数、正文流式预览、呼吸灯与 P0–P9 灯带均有截图证据；第 2–4 章走单章全自动（含自动修订与人工定向修复）；第 5–6 章走夜航，夜航期间全局状态条显示“第 6 章 · 写操作锁定”，写 IPC 返回 `INK_PIPE_ALREADY_RUNNING`。
- 全模块验收 **79/79 项断言**：6 章完整性、199 个 run 的 `INV-TRACE` / `INV-SEQ` / `INV-TX`、轨迹回放与报告、6 种导出、导入、bundle 恢复、项目复制、插件安装/切换/卸载、全文检索、事件流、检查点、备份、数据库维护、全量导出、诊断包、10 个 UI 页面、质量趋势图与命令面板。
- 全项目 **199 次真实模型调用**、**256,681** 输入 + **738,884** 输出 tokens、缓存命中 0、成本 **678 分（¥6.78）**、**0 失败 run**、渲染器控制台错误 **0**。
- 30 章旧项目《零号档案室》兼容验收：30 章 / **118,146 字** / 均分 **116.88**，导出、bundle 恢复、导入、插件与轨迹全部通过；历史评审阻断已按“有问题修内容”逐章回滚修复。
- 动态输出预算按阶段与产物规模计算：正文按目标字数、章卡按章数、评审/语义/摘要按正文长度、账本按实体数；推理地板 max=48K、xhigh=20K、high/default=12K、low=6K、minimal=4K；总预算受 393,216 与 Agent 硬上限双重约束。

> 反假绿纪律：禁止 `--passWithNoTests`；门控必须有夹具；评分必须有可定位证据；截图不能替代行为断言。

---

## 文档导航

| 文档 | 回答什么问题 |
| --- | --- |
| [需求书](./docs/InkCube-需求书.md) | 做什么、做到什么程度算完成（100 FR / 41 NFR / 14 AC） |
| [设计书](./docs/InkCube-设计书.md) | 给谁用、长什么样、怎么用（五区骨架 / 10 条路由 / “墨与光”视觉系统） |
| [架构书](./docs/InkCube-架构书.md) | 系统边界、进程、服务契约、数据层、安全模型（10 条 ADR） |
| [规则书](./docs/InkCube-规则书.md) | **唯一判定权威**：15 门控 / 15 维 150 分 / 67 机检码 / 43 错误码 |
| [Provider 实测矩阵](./docs/provider-compatibility.md) | OpenAI Chat/Responses、Anthropic Messages、DeepSeek 与 OpenCode 的真实流式 / 思考 / effort 差异 |
| [文档导航](./docs/README.md) | 四册阅读顺序、效力顺序与关键数字 |
| [ADR](./docs/adr/) | 不可逆架构决策记录 |
| [偏离登记](./docs/deviations.md) | 与规范不一致的行为、理由与回滚方案 |

> 冲突时效力顺序：**规则书 > 架构书 > 设计书**；需求书只引用，不重定义。

---

## 路线图

| 里程碑 | 范围 | 出口标准 |
| --- | --- | --- |
| **M0 内核** | Cordis 引导、配置层、SQLite、插件装载、权限 | 20 个示例插件装卸零残留 |
| **M1 引擎** | 状态机、15 门控、规则包、评分、七步归档、轨迹 | headless 全流程归档 + 崩溃恢复 |
| **M2 工作台** | 五区 UI、稿件台、质量台、轨迹台、开书向导 | 设计验收 10 项全绿 |
| **M3 多智能体** | 8 角色、子代理、夜航、预算 | 夜航连跑 10 章，阻断率 < 25% |
| **M4 生态** | 插件市场、官方插件、文档与示例 | 第三方插件 ≥ 3 个可用 |

当前版本 **0.1.26** 已覆盖 M0–M2 的主要链路，并在真实 DeepSeek 项目上完成端到端验证；M3/M4 持续演进中。

---

## 参与贡献

见 [CONTRIBUTING.md](./CONTRIBUTING.md)。提交前请至少跑：

```bash
pnpm lint && pnpm typecheck && pnpm test && pnpm check:docs
```

- 规则/阈值变更必须同步升 `rulepackVersion` 并跑全部门控夹具。
- 涉及架构或数据变更时，请附 ADR。
- 插件贡献请先跑 `pnpm check:contract`，并确保装卸 3 轮零残留。
- 安全问题请按 [SECURITY.md](./SECURITY.md) 私下报告，不要在公开 issue 中贴密钥或正文。

## 许可

[MIT](./LICENSE) © 2026 ThzxxArt

<div align="center">
  <sub>InkCube · 墨方 — deterministic engine around a stochastic writer.</sub>
</div>
