<div align="center">
  <img src="./docs/assets/readme-banner.svg" alt="InkCube 墨方 — 小说创作的操作系统" width="100%" />
</div>

<div align="center">

[![CI](https://github.com/ThzxxArt/InkCube/actions/workflows/ci.yml/badge.svg)](https://github.com/ThzxxArt/InkCube/actions/workflows/ci.yml)
[![Tests](https://img.shields.io/badge/tests-803%20passed-4FAE7A?style=for-the-badge&logo=vitest&logoColor=white)](./tests)
[![Coverage](https://img.shields.io/badge/coverage-95.24%25%20stmts-C8A15A?style=for-the-badge&logo=vitest&logoColor=white)](./vitest.config.ts)
[![Version](https://img.shields.io/badge/version-0.1.46-C8A15A?style=for-the-badge&logo=semver&logoColor=white)](./CHANGELOG.md)

[![License](https://img.shields.io/badge/license-MIT-4FAE7A?style=flat-square&logo=opensourceinitiative&logoColor=white)](./LICENSE)
[![Electron](https://img.shields.io/badge/electron-45.5-47848F?style=flat-square&logo=electron&logoColor=white)](https://www.electronjs.org/)
[![Node](https://img.shields.io/badge/node-%E2%89%A524.9-5FA04E?style=flat-square&logo=nodedotjs&logoColor=white)](https://nodejs.org/)
[![pnpm](https://img.shields.io/badge/pnpm-%E2%89%A511-F69220?style=flat-square&logo=pnpm&logoColor=white)](https://pnpm.io/)
[![DeepSeek](https://img.shields.io/badge/DeepSeek-real%20API%20verified-4D6BFE?style=flat-square)](./docs/provider-compatibility.md)
[![PRs](https://img.shields.io/badge/PRs-welcome-C8A15A?style=flat-square&logo=github&logoColor=white)](./CONTRIBUTING.md)

**模型负责写，引擎负责裁决、记账和兜底，作者负责拍板。**

[产品定位](#为什么是-inkcube) · [核心能力](#核心能力) · [界面一览](#界面一览) · [确定性流水线](#确定性流水线) · [架构](#架构) · [快速开始](#快速开始) · [测试与质量](#测试与质量) · [文档导航](#文档导航)

</div>

> **正式发行版 · v0.1.46**：白屏恢复、托盘兜底与书架来源说明——托盘先于窗口创建，渲染失败自动无缓存重载并显示兜底页；版本升级清理旧渲染/GPU 缓存；启动异常弹出错误框而不是留下无窗口无托盘的僵尸进程。书架示例项目增加“示例”标签，启动日志记录项目根路径；安装包不包含任何项目数据。v0.1.45 的字数区间合同、章卡保存与 P5 风格包修复继续保留。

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
      <sub>PG-01…PG-15 + 可扩展 XG；67 条规则码、29 条 blocking 规则；R-S 由 P4 风格评审。</sub>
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

- **单一变更广播**：主进程在每次写操作后广播 `ink:data:changed`，带 `project/chapter/quality/outline/worldbook/cost/trace/pipeline/checkpoint/plugins/settings/runtime` 作用域；书架、指挥台、质量台、章卡表、设定集、轨迹台、顶栏成本按作用域防抖刷新，不再依赖“离开页面再回来”。
- **P0–P9 结构化事件**：`ink:pipeline:progress` 逐阶段发送 `running / passed / failed` 与自动修订尝试序号；顶部全局状态条、单章流水线灯带、页脚阶段轨、稿件台活动面板共享同一份事件。
- **运行中章节优先**：底部栏与门控灯带按“正在生成的章节”取状态，而不是当前路由停留的旧章；稿件台在当前章已归档且下一章开写时自动跟随（有未保存修改时不打断）。
- **流式活动面板**：`ink:model:activity` 推送思考/正文字符数、正文尾部预览与已用时长；呼吸灯、扫描进度条和本地计时器保证模型短暂静默时界面仍在动。
- **兜底轮询**：阶段运行中 5 秒兜底刷新，空闲 20 秒；推送是主路径，轮询只做断线保险。
- **自动修订可配**：设置页可调 0–5 轮，总尝试次数 = 轮数 + 1；人工 P5 修订不设硬上限，稿件台分别显示人工/自动修订轮数。自动修订在阻断码连续两轮相同且分数未提升时停止空转，并复用首次章卡，不每轮重生成 P2。
- **修订回归基线**：P5 落盘时记录修订前评分、blocker 码与问题锚点；人工 P4 复审自动补跑 PG-08，P8/P9 定稿复用同一基线，拦截分数倒退、新增 blocker 与“只改无关段落”。
- **P4 评审 blocker 门控**：评审标出的 `blocking` issue 不再只是批注，会转成 PG-07 阻断 P4/P8/P9；实测中“121 分但 N-02 角色知识边界越界”将无法归档。
- **可选无人值守**：开启后自动通过 G-B 蓝图确认与 G-C 归档抽查，配合“生成这一章/夜航”即可不逐阶段人工点击；闸门失败仍会停下，不会无限重试。
- **项目级写锁**：整章生成、人工阶段、夜航、蓝图按 `projectId` 互斥，不同项目可并行；A 书后台运行时 B 书仍可保存与生成。单章任务只锁本章，其他章节仍可存草稿；插件安装/导出全部等全局写操作仍要求无运行任务。
- **运行任务快照**：主进程 `runtime.snapshot` 暴露后台章节/阶段/蓝图/夜航；窗口重载、项目切换后顶栏、书架、切换器与夜航面板恢复状态，并可直接中止。
- **项目切换不串书**：顶栏切换器保留当前区块并重载新项目数据；详情、质量、轨迹请求带令牌，旧响应不会覆盖新项目；稿件台切书前先把草稿写回原书。
- **跨项目日预算**：每日预算按全部项目当日 `cost_ledger` 合计，并在每次模型调用前复核。
- **协作式中止**：单章生成第一次点中止只登记请求，当前 P 阶段完成并落盘后在阶段边界停下；再次点击才强制中止。P9 归档一旦开始会完成，避免半归档。
- **Headless 生成**：`inkcube generate` 复用同一套 `NightChapterPipeline` 与门控，无 UI 跑 P0–P9；成本、轨迹、账本与归档结果仍写入同一项目，适合 CI、批量脚本与真实模型回归。
- **Provider transport 语义**：显式 `stream:false` 时即使提供进度回调也保持非流式，完成后回放一次聚合增量；只有显式 `stream:true` 或未指定 transport 的旧调用才走 SSE。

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
| 规则码 | **67 条** | R-F / R-L / R-P / R-C / R-X 机检 + R-S 由 P4 风格评审；29 条 blocking |
| 评分 | **15 维 / 150 分** | A 组 90、B 组 45、C 组 15；机检覆盖 5 维 29 分 |
| 账本 | **8 类** | 实体、物品、伏笔、时间线、势力、能力、称谓、禁忌 |
| 数据表 | **26 表 + 5 索引** | SQLite 索引 + 文件真相，WAL 单写者 |
| 归档事务 | **七步** | staging → validate → backup → pending → rename → readback → committed |

**关键设计：**

- **正文是唯一真相**：`chapters/*.md` 为准，SQLite 与 YAML 账本是影子层，不能反向覆盖作者手改。
- **单一写入口**：正文与账本由 `WorkspaceService` / 流水线事务统一写入；插件直接写会被 `INK_WRITE_FORBIDDEN` 拒绝。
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
    A[Engine + Cordis Kernel<br/>（主进程内）]
    S[Plugin Sandboxes<br/>Node child_process]
  end

  R <-->|typed IPC + zod| M
  M --> A
  A --> E[Pipeline · Gates · Ledger · Cost · Trace]
  A --> RU[Rules<br/>67 条规则码]
  A --> PR[Providers<br/>DeepSeek / OpenAI / Anthropic / OpenCode]
  A --> S
  E --> DB[(SQLite<br/>26 表 / 5 索引)]
  E --> FS[(项目目录<br/>chapters / plans / reviews / ledger)]
```

**进程边界：**

- **Renderer**：`contextIsolation: true`、`sandbox: true`、`nodeIntegration: false`，只经 `window.ink` 白名单通信。
- **Main**：窗口、密钥库、文件代理、SQLite 连接池、类型化 IPC 与权限仲裁。
- **Engine + Cordis Kernel**：运行在主进程内，承载 `llm / tools / agents / pipeline / rules / ledger / gates / trace`；当前没有独立 Agent Host 进程。
- **Plugin Sandbox**：插件在独立 Node 子进程（`child_process.fork`）中运行；通过 `ctx.fs` / `ctx.net` / `ctx.secrets` 的访问受权限代理约束。0.1.41 延续 0.1.28 的 IPC schema、贡献点上限、工具结果归一化、网络响应 4MB/15s 限制与卸载兜底清理；0.1.33 起支持可选 ed25519 清单验签与 keyId 钉住，0.1.35 起清单与权限快照深冻结，OS 级权限隔离仍未启用，详见 `docs/deviations.md`。

**Monorepo 分层：**

| 包 | 职责 |
| --- | --- |
| `packages/domain` | 纯领域：字数、阶段状态机、15 维评分算术、文本工具 |
| `packages/rules` | 67 条规则码、检测器、风格实测、规则包编译与 lint |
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
| 示例插件 | **20 个开发示例 + 3 个市场示例**，覆盖 provider / tool / agent / gate / stage / ui / theme / exporter；只在仓库测试/演示目录，不随应用打包、不被应用运行时扫描；市场示例仅作安装/契约夹具，不是发布就绪包 |
| 权限模型 | G-E 新增权限一次性确认；`net` / `fs` 最小权限；装卸 3 轮零残留；生命周期审计（1MB 轮转） |
| 生态运营 | GitHub topic `inkcube-plugin` 发现、市场搜索/分类/更新/批量更新、semver 版本校验、官方验证/社区标记、权限风险摘要、贡献点清单与一键重载 |
| 市场来源 | 默认 GitHub topic + latest Release 资产（`inkplugin.json` / `<id>-<version>.inkpkg` / `SHA256SUMS.txt`）；可换自定义 JSON 索引；`off` 完全关闭在线市场 |
| 包完整性 | 发现仓库、元数据 `repository` 与包内清单三方绑定；入口 checksum + 包级 `packageChecksum`（覆盖旁路 import），拒绝 symlink / 入口越界 / 远端无 SHA256；原子安装 + 失败恢复 |
| SDK 防护 | `define*` 运行时校验、入口 `definePlugin` 身份与清单一致、`ctx.manifest` 深冻结、工具 `validate`、重复工具/UI 早失败、跨插件 `ctx.invokeTool`；`fs.exists/readJson/writeJson`、`net.fetchText/fetchJson` 请求选项与宿主密钥代填、`secrets.has`、泛型配置 |
| 开发者工具 | `pnpm plugin:validate` / `plugin:checksum` / `plugin:seal` / `plugin:sign` / `plugin:release` / `plugin:pack` / `check:plugins`；发布清单见 [docs/plugin-publishing.md](./docs/plugin-publishing.md) |
| 内置插件工作台 | 网文门控、连续性审计与 8 个风格包各有页面；统一从侧边栏固定「插件视图」进入，页内保留已注册视图导航；平台作用域、R-X/R-C/R-S 逐章结果、锁定设定与运行时风格目标可见，风格页按项目风格互斥展示 |
| 开书创作档案 | 作者笔名、作品标签、目标读者、更新节奏、一句话 premise、核心卖点、主线目标、对标作品、创作禁忌、叙事视角、补充说明；随项目保存并进入蓝图生成 |
| 多项目工作台 | 顶栏切换器（`Ctrl+Shift+P`）、书架置顶/最近打开、后台运行标识；项目级写锁允许 A 书运行时继续操作 B 书；每日预算按全部项目合计；运行任务快照在重载后恢复并提供中止入口 |
| 轨迹模型调用检查器 | 完整 system/user 输入、模型参数、purpose、上下文装配、assistant 文本/推理、usage/token、成本、耗时、错误与 requestHash/responseHash；支持复制、事件流与原始 JSON |
| 配置层 | 桌面实际使用 `settings.json` / `llm.json` / `model-capabilities.json`；`inkcube.yml` + `patch` + `profiles` 的内核加载器仍在，桌面启动尚未接入 |
| 应用更新 | Windows NSIS / Linux AppImage 自动更新；启动自动检查可关闭；macOS、deb、源码包与检查/下载失败可一键打开发布页 |

插件清单（`plugin.yaml`）必须声明 `apiVersion`、`id`、`name`、`version`、`kind`、`engines`、`entry`；`permissions` / `config` / `trust` 可缺省并按空值归一化。清单与资源契约由 `pnpm check:contract` 在 CI 中校验，包校验与发布流程见 [docs/plugin-publishing.md](./docs/plugin-publishing.md)。

---

## 模型接入

| Provider | 接口族 | 说明 |
| --- | --- | --- |
| **DeepSeek** | OpenAI Chat / OpenAI Responses；Anthropic Messages 走 Anthropic 兼容 Provider | 默认 `https://api.deepseek.com`；Anthropic 兼容 Base 为 `https://api.deepseek.com/anthropic`；真实 Key 已实测 Chat/Responses 与 Anthropic 兼容网关的流式/非流式、思考开关与 low/high/max effort |
| **OpenAI 兼容** | Chat Completions / Responses | 自定义 Base URL；可选 `max_tokens` / `max_completion_tokens` |
| **Anthropic 兼容** | Messages API | 默认 `anthropic-version: 2026-10-21`；支持 adaptive / manual thinking budget |
| **OpenCode Go** | OpenAI Chat / OpenAI Responses / Anthropic Messages | 三种接口族；自动携带 `x-opencode-session` 稳定会话头 |

- 模型清单来自实时 `GET /models`，解析上下文、输出上限、价格与 reasoning effort；缺失能力才回退本地模型表。价格统一为人民币元/百万 tokens：DeepSeek 使用官方高峰价（闲时减半），Provider 目录美元价按 1 USD = 7.2 CNY 折算。
- 执笔/评审模型可分别覆盖上下文长度与最大输出 token；覆盖值用于任务书装配、请求上限与轨迹回放。
- `stream` 是严格契约：显式非流式不会因为进度回调改走 SSE；非流式完成后回放一次聚合增量。执笔温度固定 1.0，避免 DeepSeek 关闭思考时的高温退化。
- 设置页“测试连接”会真实读取 `/models`，并各发一次最小非流式/流式补全。
- API Key 优先写系统钥匙串（safeStorage）；safeStorage 不可用时回退进程内存、不落盘，也支持 `INKCUBE_LLM_API_KEY` / `DEEPSEEK_API_KEY` 环境变量注入。不落明文到项目目录、日志、轨迹或导出包。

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
| `pnpm test` | Vitest 单测 / 集成测试（803 个 / 91 文件） |
| `pnpm test:coverage` | 覆盖率门禁（per-file ≥ 85%） |
| `pnpm test:e2e` | Playwright Chromium E2E + 视觉回归（85 个测试） |
| `pnpm test:electron` | 真实 Electron：启动冒烟 + 22 张 1280×900 截图基线 + 布局断言 + IPC 主链路 |
| `pnpm lint` / `pnpm format:check` | ESLint / Prettier |
| `pnpm typecheck` | Node + Electron main + Vue 三端类型检查 |
| `pnpm check:docs` | 校验四册文档计数与交叉引用 |
| `pnpm check:release` | 校验根/桌面版本与发布说明一致，tag 与 package version 一致 |
| `pnpm check:schema` | 内存 SQLite 执行迁移，校验 26 表 / 5 索引 |
| `pnpm check:contract` | 插件清单 / 内置市场目录 / 资源契约 |
| `pnpm check:plugins` | 正式插件 / 开发示例 / 市场示例包校验 |
| `pnpm check:providers` | 真实 Provider 场景矩阵：3 接口族 × 流式/非流式 × 思考 off/low/high/max + 输出上限（OpenCode 128K / DeepSeek 384K，需真实 Key，默认不进 CI） |
| `pnpm check:onboarding` | 真实开书回归：P1 蓝图 + P2 批量章卡、8 标签、评分门槛、严格模式（需 OpenCode/InkCube Key，默认不进 CI） |
| `pnpm check:style` | 真实 P4 风格评审回归：风格说明进入 prompt、跑偏稿给中文原因与定位、严格模式 PG-14 阻断（需 OpenCode/InkCube Key，默认不进 CI） |
| `pnpm plugin:validate` / `plugin:checksum` / `plugin:seal` / `plugin:sign` / `plugin:release` / `plugin:pack` | 第三方插件校验 / 包摘要 / 写回校验 / ed25519 清单签名 / 生成 GitHub Release 资产 / `.inkpkg` 打包 |
| `pnpm check:scale` | 600 章夹具性能基准 |
| `pnpm cli --help` | Headless CLI：init / generate / lint / count / schema / export / import / report / bundle / restore / submission |

### Headless CLI

```bash
pnpm cli init ./my-book --title 雾港档案 --genre 悬疑 --style cold-suspense
pnpm cli generate ./my-book --provider deepseek --model deepseek-flash --stream --thinking on --effort max
pnpm cli generate ./my-book --provider opencode --opencode-family openai \
  --model deepseek-v4.1-flash --stream --thinking on --effort max
pnpm cli lint chapters/chapter-001.md
pnpm cli count chapters/chapter-001.md
pnpm cli export ./my-book -o book.epub
pnpm cli report ./my-book -o report.md
pnpm cli bundle ./my-book -o book.inkproject
pnpm cli restore book.inkproject -o ./restored-book
pnpm cli submission ./my-book -o submission.zip --synopsis synopsis.txt --tags 悬疑,群像,民俗
```

`generate` 默认从第一个未完成章开始，支持 `--chapters N` 连续生成、`--max-revise-rounds 0–5` 自动修订、`--stream` 切换 SSE、`--thinking auto|off|on|adaptive` 与 `--effort low|high|max`；Provider 支持 `deepseek` / `openai` / `anthropic` / `opencode`。密钥只从环境变量读取（`DEEPSEEK_API_KEY`、`OPENCODE_API_KEY`、`INKCUBE_LLM_API_KEY` 或 `--api-key-env` 指定变量），不接受命令行明文。真实矩阵：

```bash
DEEPSEEK_API_KEY=... pnpm check:providers
OPENCODE_API_KEY=... INKCUBE_MATRIX_PROVIDER=opencode \
  INKCUBE_MATRIX_MODEL=deepseek-v4.1-flash INKCUBE_MATRIX_MAX_TOKENS=128000 \
  pnpm check:providers
OPENCODE_API_KEY=... pnpm check:onboarding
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
│  ├─ rules/                   # 67 条规则码 / 风格实测 / lint / 门控求值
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
| Vitest | **803 个测试 / 91 个文件**，全部通过 |
| 覆盖率 | 语句 **95.24%** / 分支 **89.09%** / 函数 **97.45%** / 行 **96.52%** |
| Chromium E2E | **85 个**（56 交互 + 14 验收 + 15 视觉基线） |
| Electron | **6 个**：启动冒烟 + 渲染失败兜底页 + 22 张 1280×900 页面基线 + 1024/1440/1920 布局断言 + IPC 主链路 + 本地兼容模型 P0–P9 生成归档 + 非流式 transport 回归；另有 3 个真实模型 opt-in（单章 / 3 章夜航 / 3 章中断续跑，无 key 跳过） |
| 门控夹具 | 15 门控 × 4 夹具 = **60** |
| 规则码 | **67 条**（59 条机检 + 8 条 P4 风格评审），blocking **29 条** |
| CI | **15 个 job**：Quality / Test × 3 OS / Coverage / E2E / Electron / 打包与安装冒烟；tag 额外运行 Release job |

真实模型回归（付费 Key 只在进程环境变量）：

```bash
OPENCODE_API_KEY=... INKCUBE_MATRIX_PROVIDER=opencode pnpm check:providers
OPENCODE_API_KEY=... pnpm check:onboarding
OPENCODE_API_KEY=... INKCUBE_STYLE_THINKING=on INKCUBE_STYLE_EFFORT=max pnpm check:style
DEEPSEEK_API_KEY=... xvfb-run -a pnpm exec playwright test \
  --config playwright.electron.config.ts tests/electron/real-deepseek.spec.ts
# 可选：INKCUBE_STYLE_STREAM=0 / INKCUBE_STYLE_THINKING=off / INKCUBE_STYLE_EFFORT=low|high|max
# DEEPSEEK_TEST_FAMILY=chat|responses|anthropic / _STREAM=0 / _THINKING=off|on|adaptive / _EFFORT=low|high|max
```

**v0.1.46 白屏恢复与书架来源说明（2026-12-11）：**

- **白屏兜底**：托盘先于窗口创建；`did-fail-load` / `render-process-gone` / `#app` 空挂载会自动无缓存重载两次，仍失败显示带日志路径的“界面加载失败”页，不再纯白屏。
- **升级缓存清理**：版本变化时清理 HTTP cache、`GPUCache` 与 `Code Cache`，避免升级后旧缓存导致白屏。
- **托盘不再消失**：品牌图标缺失时回退可执行文件图标；即使渲染失败，右键菜单仍可显示窗口或退出。
- **书架来源**：安装包不含任何项目数据；内置示例项目只在“打开示例项目”时创建到 `<userData>/samples/wugang-archive`，书架显示“示例”标签，启动日志记录项目根路径。
- **R-W-08 校准**：信息密度目标从每百字 2.0–6.0 调整为 0.55–2.4（按题材修正），真实归档稿不再长期 0 分。
- **指挥台门槛线**：评分图纵轴按最近分数与门槛动态缩放，章节高于门槛时门槛线落在柱子下方。
- **测试**：新增 Electron 渲染失败兜底测试；Electron **6 通过 + 3 真实模型 opt-in**。

**v0.1.45 字数区间合同与章卡保存修复（2026-12-11）：**

- **字数区间漂移**：模型/蓝图自动卡曾把 2200–3200 缩成 2600–3000，稿件台与 PG-03 以章卡为准导致与设置页不一致。现在自动卡必须跟随项目设置，只有章卡表显式保存的 `wordTargetSource: manual` 才作为本章合同；旧卡无标记按项目设置处理。
- **章卡保存 IPC 克隆错误**：`{ ...reactiveForm }` 的嵌套 `beats`/`wordTarget` 仍是 Proxy，Electron 报 `An object could not be cloned`。现在保存前显式构造纯对象；书架导入 `chapters` 同样改为纯对象映射。
- **P5 风格包**：P5 修订与 P3 一样收到完整风格包 `guidance`，并追加 R-S-01/02/07/08 实测值与逐项改法；实测值改为“当前 12%”这类带单位中文。
- **测试**：新增模型缩窄区间、旧卡回退、P5 风格提示、章卡保存与导入提交 `structuredClone` 回归。

**v0.1.44 开书门槛、风格包定性与 P4 风格评审（2026-12-11）：**

- **开书可设评分门槛**：第 5 步支持 90–140，默认 120；项目创建即写入 `min_score`，项目详情、质量台、夜航、P8/P9 共用。CLI `init --min-score` 同步。
- **风格包不再只有数字**：8 个风格包新增 `guidance`（叙述声音、句法节奏、对话、意象、节奏、感官、禁忌），完整注入执笔与 P4 评审提示词。
- **R-S 改由 P4 模型评审**：机检只提供实测参考，不再每章按数字区间报偏离；P4 必须给出中文原因和 `anchor.quote` 定位。普通模式 advisory，严格模式由 PG-14 升 blocking。
- **插件全部装载失败修复**：v0.1.43 打包后 `runner.js` 解包但共享 chunk 留在 `app.asar`，10 个内置插件全部 `ERR_MODULE_NOT_FOUND`。现在解包 `out/main/chunks/**`，安装包冒烟强制断言 `active=10 / failed=0`；打包态不再从当前目录误装 `plugins/`。
- **真实模型发现并修复**：P4 `effort=max` 输出预算不足、越界评分导致整章失败、P7 拒绝 `missing` 物品状态、P4 漏返回 `styleReview`。
- **真实 OpenCode Go**：Provider 矩阵 27/27；开书 `minScore=133` 3 张章卡 / 32 实体 / 8 标签；P0–P9 覆盖 `max` 120.5 分、`low` 112.5 分、非流式 off 112 分、古风严格 high 112.5 分与热血玄幻 high 118.5 分归档；非严格热血玄幻 P4 判定风格偏离但仍按 advisory 归档。

**v0.1.43 页面竞态、账本纠错与测试加固（2026-12-11）：**

- **命令面板检索竞态**：旧查询晚到不再覆盖新结果；清空输入或切项目会使在途检索失效。
- **跨项目慢请求**：应用壳层、指挥台、章卡表、设定集、设置页统一校验项目 + 章节 + token，旧项目响应直接丢弃。
- **账本纠错**：带 `id` 更新不存在的条目不写审计、不提示成功，明确返回 `INK_PROJECT_NOT_FOUND`。
- **R-C-02 收窄**：只把“已故角色名字 + 主动作”判为状态冲突，遗体/遗物/追忆交给 P6 语义复核；真实稿件修复后 110.5 分归档。
- **OpenCode 矩阵**：默认 `deepseek-v4.1-flash` / 128K 输出探测；DeepSeek 保持 384K。
- **真实开书标签**：补齐第 8 个标签，回归脚本与文档一致。
- **Chromium E2E 85 个**：新增 14 个验收测试，覆盖书架、设置、章卡、设定集、质量、轨迹、稿件台 P5–P8、夜航、插件市场与开书向导。
- **真实 P0–P9**：`flow-max` 124.5 分 / 1948 字 / 56 分钱归档；`flow-nonstream` 115.5 分 / 1454 字 / 10 分钱归档；`flow-interrupt` SIGINT 中断后续跑 120 分 / 1306 字 / 12 分钱归档；严格模式 max 120 分被 R-S-02/07/08 阻断并保留草稿。

**v0.1.42 开书流程与严格模式稳定性（2026-12-10）：**

- **P2 批量章卡**：system 输出契约按批量模式切换为 `{"plans":[...]}`；解析器接受少给、多给、数组根与单章对象，只补缺失章；批量 3 次仍缺时逐章单章兜底。真实 P1→P2 以 3 张章卡、8 个标签、严格模式一次通过。
- **风格口径**：`R-S-03` 真实统计高频成语 + AABB/ABAC/ABCB/ABCC/AABC 四字结构；`R-S-08` 使用真实中位段长；P5 修订收到当前各项实测值与逐项改法。
- **严格模式不跳过 P4**：风格阻断仍会在评审后阻断归档，但用户先看到 P4 分数与 issue；P3/P5 分别写入自己的门控与轨迹阶段，不再全部显示 P3。
- **字数/结构修复**：段落数 12–80、单段 ≤260 字、至少 2 个场景纳入 P3 修复；修复稿按“结构优先、字数其次”接受，避免 3000 字被拆成 100 段后永远进不了 P4。
- **开书 UI**：作品标签预览与书架显示全部标签（上限 12），弹框操作区增加分隔与间距，插件面板无贡献点时隐藏，有贡献点时可直接进入插件视图。
- **自动修订记录**：由主进程保留本章最近一次生成快照，轨迹台→稿件台切页后仍能恢复尝试记录与日志。
- **OpenCode Go CLI**：新增 `--provider opencode --opencode-family openai|openai-responses|anthropic`；真实矩阵 `deepseek-v4.1-flash` 27/27 通过（1M 上下文 / 128K 输出 / 流式与非流式 / 思考 off/low/high/max）。
- **真实归档**：OpenCode Go 第 3 章 `stream/on/low` 关闭严格模式后 **116.5 分 / 2759 字 / 1 次尝试 / 52 分钱** 完成 P0–P9 归档；严格模式版本同样给出 111 分与 R-S-01/R-S-08 阻断，保留草稿。

**v0.1.41 Headless 生成与 Provider 全场景（2026-12-10）：**

- **Headless CLI**：`inkcube init` 创建项目并确认 G-A；`inkcube generate` 无 UI 跑 P0–P9，支持单章/多章、自动修订、流式/非流式、思考 auto/off/on/adaptive、low/high/max effort 与 DeepSeek/OpenAI/Anthropic 接口族。
- **非流式语义修复**：显式 `stream:false` 时即使提供进度回调也保持非流式；完成后回放一次聚合正文增量，不再“设置非流式、实际偷偷走 SSE”。
- **执笔温度**：真实 DeepSeek 关闭思考时 1.4 会退化成尾部乱码并超写；执笔温度降到 1.0，同一请求恢复连贯。
- **短章预算**：正文/修订预算不再强制 1200 token 下限，长度修复最多 3 轮，并要求不得超过门控上限。
- **真实矩阵**：3 接口族 × 流式/非流式 × 思考 off/low/high/max + 384K 输出上限共 27 个场景全部通过；真实 P0–P9 在 Chat 流式 max、Chat 非流式 high、Responses 流式 max、Anthropic Messages 流式 max 下完成归档。

> 反假绿纪律：禁止 `--passWithNoTests`；门控必须有夹具；评分必须有可定位证据；截图不能替代行为断言。

---

## 文档导航

| 文档 | 回答什么问题 |
| --- | --- |
| [需求书](./docs/InkCube-需求书.md) | 做什么、做到什么程度算完成（100 FR / 41 NFR / 14 AC） |
| [设计书](./docs/InkCube-设计书.md) | 给谁用、长什么样、怎么用（五区骨架 / 10 个主界面路由 + 插件视图深链 / “墨与光”视觉系统） |
| [架构书](./docs/InkCube-架构书.md) | 系统边界、进程、服务契约、数据层、安全模型（10 条产品级 ADR；另有 16 条工程 ADR） |
| [规则书](./docs/InkCube-规则书.md) | **唯一判定权威**：15 门控 / 15 维 150 分 / 67 规则码 / 44 错误码 |
| [Provider 实测矩阵](./docs/provider-compatibility.md) | OpenAI Chat/Responses、Anthropic Messages、DeepSeek 与 OpenCode 的真实流式 / 思考 / effort 差异 |
| [插件发布手册](./docs/plugin-publishing.md) | 第三方插件开发、签名、打包、GitHub topic/Release 发布、安装升级卸载与排障 |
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

当前版本 **0.1.46** 已覆盖 M0–M2 的主要链路，并补齐 M3 的 headless P0–P9 生成入口；真实 DeepSeek / OpenCode Go 项目完成端到端、开书与 P4 风格评审链路验证；M3/M4 持续演进中。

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
