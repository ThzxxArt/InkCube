# InkCube 架构书（Architecture Book）

| 项 | 内容 |
| --- | --- |
| 文档版本 | v1.0.0（架构基线） |
| 状态 | 可评审 |
| 读者 | 架构师、Agent 工程、前端、Electron 工程、插件开发者、SRE/发布 |
| 上游 | 《InkCube-设计书》v1.0.0 |
| 下游 | 《InkCube-需求书》《InkCube-规则书》 |
| 版本核对日 | 2026-12-13（0.1.55 锁文件复核） |
| 架构范式 | **Agent = Model + Harness**；**Everything is a plugin**（Cordis 4 内核）；**Deterministic engine around a stochastic writer** |

---

## 1. 架构目标与约束

### 1.1 质量属性（按优先级）

| # | 属性 | 目标 | 度量 |
| --- | --- | --- | --- |
| A1 | 可扩展性 | 新增一种能力不需要改内核源码 | 100% 能力经插件贡献；内核零业务 import |
| A2 | 可判定性 | 门控与账本行为完全确定、可单测 | `packages/**/src` per-file 覆盖率 ≥ 85% |
| A3 | 可追溯性 | 每次模型请求可由日志重建 | 不变量测试：`rebuild(request) == request` |
| A4 | 数据安全 | 崩溃 / 断电不产生半归档 | 事务注入崩溃测试（fault injection）100% 通过 |
| A5 | 性能 | 600 章项目 `status` p95 ≤ 20ms；冷启动 ≤ 1.5s | 基准脚本 `check:scale` |
| A6 | 成本可控 | 每本书 / 每日 / 单章硬预算 | 预算守卫拒绝超额调用 |
| A7 | 可测试性 | 无 UI 也能跑完整流水线 | headless 集成测试全流程归档 |
| A8 | 可演进 | 数据与插件契约有版本与迁移路径 | `schema_version` / `apiVersion` 校验 |

### 1.2 硬约束

1. 桌面单机、本地优先；**不做**账号/云同步/多人协作（v1）。
2. 正文（`chapters/*.md`）为唯一真相；DB 与 YAML 账本为影子层。
3. 目标是一切能力可在 YAML 配置层替换；当前核心 Provider/Store 与 P0–P9 主链仍由宿主内置（见 `docs/deviations.md` #4、#6）。
4. 渲染进程不直接访问文件系统、数据库、密钥；一切经类型化 IPC。
5. 插件可执行任意 Node 代码 → 必须有权限声明 + 隔离进程 + 审计。
6. Node.js ≥ 24.9（与 Electron 45 主进程运行时对齐），pnpm ≥ 11，ESM-only 优先。

---

## 2. 技术选型与版本矩阵（0.1.55 锁文件）

> 下表只列 **0.1.55 的主要直接依赖**；未在源码中使用的历史选型已移除。完整版本以根 `package.json`、各包 `package.json` 与 `pnpm-lock.yaml` 为准。`@iconify/vue`、`@vueuse/core` 仍安装在桌面依赖中，但当前源码未引用。

| 层 | 依赖 | 版本 | 选型理由 |
| --- | --- | --- | --- |
| 语言 | `typescript` | **6.0.3** | 成熟 JS API，与 `vue-tsc` / `typescript-eslint` 同版本；`verbatimModuleSyntax` + `strict` |
| 运行时 | Node.js | **≥ 24.9** | Electron 45 主进程运行时；CI 固定 24.9.0 |
| 包管理 | pnpm | **11.28.5**（`engines.pnpm ≥ 11`） | workspace、精确锁版本、CI `--frozen-lockfile` |
| 桌面壳 | `electron` | **45.5.0** | 主进程 + 渲染进程 + 原生模块 |
| 构建 | `electron-vite` | **6.0.0** | main/preload/renderer 三端统一 Vite 构建 |
| 构建 | `vite` | **8.4.0** | 渲染层 HMR 与打包 |
| 打包 | `electron-builder` | **26.18.0** | 三平台产物、NSIS / DMG / AppImage + deb |
| 更新 | `electron-updater` | **6.8.11** | GitHub Releases 自动更新已接线；Windows NSIS / Linux AppImage 支持，macOS 暂缓（见 §15、`docs/deviations.md` #8） |
| 壳工具 | `@electron-toolkit/preload` / `utils` | **3.0.2** / **4.0.0** | preload 桥与平台判断 |
| 视图 | `vue` | **3.5.46** | Composition API + `<script setup>` |
| 路由 | `vue-router` | **5.5.3** | 固定路由与插件视图深链 |
| 状态 | `pinia` | **4.1.0** | 模块化 store |
| 组件库 | `naive-ui` | **2.45.3** | TS-first、`themeOverrides` 配置式主题、暗色最完整 |
| 原子样式 | `unocss` | **66.13.0** | 布局/间距层，避免覆盖组件内部样式 |
| 图表 | `echarts` | **6.1.0** | 15 维雷达与质量趋势 |
| 编辑器 | `@tiptap/vue-3` + `starter-kit` + `markdown` | **3.35.0** | ProseMirror 内核，Markdown 存储与批注锚点 |
| 插件内核 | `@deepseek-ai/cordis` | **4.1.0** | Context / inject / effect / 类型化事件 |
| 插件装载 | `@deepseek-ai/cordis-plugin-loader` | **1.1.0** | Cordis 4.1 兼容装载器 |
| YAML | `yaml` | **2.9.1** | 保留注释、错误定位精确 |
| SQLite 驱动 | `better-sqlite3` | **13.2.0** | 同步 API 适合主进程事务；WAL |
| 校验 | `zod` | **4.6.7** | IPC / 配置 / 插件清单 schema |
| 日志 | `pino` | **10.4.0** | 结构化日志；当前输出到 stdout（见 §13.3） |
| 通配匹配 | `picomatch` | **4.0.7** | 插件路径权限 glob |
| 语义版本 | `semver` | **7.8.6** | 插件 `engines` / 版本比较 |
| 压缩 | `jszip` **3.10.2** / `unzipper` **0.12.5** | — | `.inkproject` 打包 / 流式恢复、插件包解压 |
| 文档导出 | `docx` | **9.16.2** | DOCX 导出 |
| i18n | `vue-i18n` | **11.4.24** | 中文优先、预留 en-US |
| 测试 | `vitest` **5.1.2** / `@vitest/coverage-v8` **5.1.2** / `playwright` **1.65.2** | — | 单测 / 覆盖率 / Chromium E2E + Electron |
| 质量 | `eslint` **10.15.0** / `typescript-eslint` **8.74.0** / `prettier` **3.10.1** / `vue-tsc` **3.3.14** | — | flat config + 三端类型检查 |
| 构建插件 | `@vitejs/plugin-vue` **6.1.1** / `tsx` **4.23.15** / `@unocss/reset` **66.13.0** | — | Vue SFC / TS 脚本 / 样式重置 |

### 2.1 版本纪律（必须写进 CI）

- 所有依赖 **精确锁定**（`save-exact=true`），`pnpm-lock.yaml` 入库，CI 用 `--frozen-lockfile`。
- 主版本升级必须走 ADR（架构决策记录），并在 `docs/adr/` 留下迁移与回滚方案。
- Cordis 上游自述"API 未稳定"→ **只用 `@deepseek-ai/cordis@4.1.x`** 这一 vendor 线，且锁到 patch；升级前跑 `pnpm check:contract` 与 `pnpm check:plugins`。
- `cordis`（上游 4.0.0-rc.x）仅作参考，不作为运行时依赖（避免双实现）。

### 2.2 DeepSeek 接入口径（重要：版本差异必须可配置）

- 协议：OpenAI Chat `POST https://api.deepseek.com/chat/completions`、OpenAI Responses `POST https://api.deepseek.com/responses`、Anthropic Messages `POST https://api.deepseek.com/anthropic/v1/messages`。前两者由 `DeepSeek` Provider 承载；Anthropic Messages 由 `Anthropic 兼容` Provider 指向 `/anthropic` 承载。
- 能力：JSON Output、Function Calling、对话前缀续写（Beta）、FIM（Beta）、`reasoning_content`、流式 SSE。API **无状态**，多轮必须自带历史；DeepSeek 默认开启 thinking，Chat 用 `thinking.type` + `reasoning_effort`，Responses 用 `reasoning.effort`，Anthropic 用 `thinking` + `output_config.effort`。
- 模型 ID：**不硬编码为唯一实现**；`llm-config` 的 `deepseek-flash` / `deepseek-v4-pro` 只是默认值，设置页与 `models.yaml` 可覆盖（旧的 `deepseek-chat` / `deepseek-reasoner` 别名已进入退役流程）。因此：
  - `config/models.yaml` 声明"能力表"（context、maxOutput、supportsTools、supportsJson、supportsThinking、`price.inputPerMTok` / `outputPerMTok` / `cacheHitPerMTok`）；
  - 设置页“刷新模型目录 / 测试连接”会做 `GET /models`（若可用）+ 一次极短补全探测，写入 `<userData>/model-capabilities.json`；
  - 启动只读取已保存快照与本地 `models.yaml`，不会自动发起探测；任务书与预算按快照/配置裁剪。
- 温度默认值按任务类型（创作 0.8–1.0 / 结构化提取 0.0–0.3 / 数据分析 1.0），以 `agents/*.yaml` 显式声明。0.1.41 真实 DeepSeek 回归发现：关闭思考时使用 1.4 会让 `deepseek-flash` 在长文尾部退化成乱码并超写，因此执笔温度固定为 **1.0**；需要更高随机性时必须在真实模型上重新验证。
- KV Cache 友好：任务书采用**稳定前缀 + 可变后缀**（system → 书级蓝图 → 风格包 → 卷纲 → 近 5 章摘要 → 本章任务），前缀按 hash 复用，命中率进成本账本。

---

## 3. 进程与运行时拓扑（0.1.55 实现）

```
┌──────────────────────────────────────────────────────────────────────────────────┐
│ Electron Main Process（Node 24，requestSingleInstanceLock）                       │
│  · 生命周期 / 窗口 / 快捷键 / 单实例聚焦 / 托盘常驻 / 自动更新            │
│  · 密钥库（safeStorage → OS keychain；不可用时内存回退）                          │
│  · WorkspaceService / PipelineEngine / Gates / Ledger / Cost / Trace             │
│  · SQLite 连接（better-sqlite3，单写者，WAL）                                      │
│  · IPC 路由（ipcMain.handle + zod 入参校验 + 项目级写锁）                          │
│  · Cordis Context + PluginLoader（宿主侧）+ PermissionBroker                     │
└───────────────┬──────────────────────────────────────────┬───────────────────────┘
                │ ipcRenderer.invoke / webContents.send      │ child_process.fork IPC
┌───────────────▼───────────────────────────────┐  ┌───────▼────────────────────────┐
│ Renderer（Chromium，sandbox/contextIsolation）  │  │ 插件沙箱（每个插件一个 Node 子进程）│
│  · Vue 3 + Naive UI，五区骨架 + 路由             │  │  · SandboxContext（SDK 贡献点）  │
│  · 只经 window.ink 白名单 API                    │  │  · ctx.fs/net/secrets 回主进程  │
│  · 不执行第三方 UI 组件代码                      │  │  · 崩溃只回收该插件贡献点        │
└───────────────────────────────────────────────┘  └────────────────────────────────┘
```

> **与早期设计的差异**：0.1.30 没有独立 Agent Host `utilityProcess`，Engine 与 Cordis 宿主都在主进程；第三方/内置插件统一由 `child_process.fork` 装载。插件崩溃可隔离，但主进程崩溃会终止应用。该差异已登记在 `docs/deviations.md`。

### 3.1 为什么当前采用「主进程 Engine + 子进程插件」

| 方案 | 结论 | 理由 |
| --- | --- | --- |
| 全部在主进程（含插件） | 否 | 单插件崩溃会拖垮应用；插件依赖可能污染主进程 |
| 全部在 renderer | 否 | 需要 Node（SQLite/fs/子进程），破坏 Electron 安全模型 |
| **主进程 Engine + 每插件一个 `child_process.fork`** | **当前采用** | 插件崩溃隔离；权限代理集中；实现与调试成本低 |
| 独立 Agent Host `utilityProcess` | 规划中 | 可进一步隔离 Engine 与模型调用，但需要跨进程服务契约与状态恢复 |

### 3.2 通道设计（当前实现）

| 通道 | 方向 | 内容 | 语义 |
| --- | --- | --- | --- |
| IPC invoke | renderer → main | `window.ink.*` 白名单方法 | 请求/响应；写操作经项目级锁与 zod 校验 |
| Plugin tool invoke | renderer → main → plugin child | `plugins.invokeTool({ name, args, projectId?, chapterNo? })` | 只允许随包内置插件或官方仓库升级版工具；主进程 zod 校验 + `validate`，结果归一化为 `PluginToolResponse`；不自动读取正文 |
| IPC event | main → renderer | `ink:model:activity`、`ink:pipeline:progress`、`ink:data:changed`、章节/蓝图/夜航进度 | 单向广播；渲染层按 scope/项目失效刷新 |
| Plugin IPC | main ⇄ plugin child | `init` / `invoke` / `permission` / `dispose` / `ready` / `invoked` / `log` / `fatal` | `child_process.fork` 消息；子进程 → 宿主消息先过 zod schema 与贡献点数量上限；工具调用默认 5s 超时，权限请求 15s 超时 |
| Trace 事件 | main → SQLite → renderer | `run_event`（append-only） | 渲染层通过 `ink:trace:*` 拉取；支持 `since` 增量 |

**背压**：模型流式文本按事件批量推送；任务进度事件只保留结构化阶段状态；渲染层用 5s/20s 兜底轮询，不依赖消息零丢失。原生 `MessagePort`/Agent Host 通道属于规划项，当前未使用。

**0.1.29 沙箱加固**：`sandbox/protocol.ts` 对子进程消息做全量 schema 校验，工具/Agent/门控/阶段/UI 贡献点分别限制 200/100/200/100/500 条；`SandboxContext` 与宿主都要求 `kind` 声明匹配，UI 插槽只接受 `ui/theme` 插件；工具返回值先归一化为 `ToolResult`。`fatal`、子进程 `error`、非法 IPC 会立即回收贡献点、拒绝挂起调用并 kill 子进程；`PluginLoader.unload()` 在 dispose 超时后按 `pluginId` 兜底清理注册表。`ctx.net.fetchText` 默认 15s 超时、单次响应 4MB 上限。

---

## 4. Cordis 内核与四层分层

```
L0 Kernel     Cordis：Context / Service / inject / effect / events / fiber 生命周期
L1 Seam       可替换接缝（三件套）：Service 定义 · Provider 实现 · Consumer 工具/视图
L2 Capability 领域能力插件：pipeline / gates / rules / ledger / agents / export / search
L3 Product    组合：profiles（作者模式 / 夜航模式 / 调试模式）+ 主题 + 预设
```

### 4.1 插件形态（Cordis 支持三种，InkCube 全部允许）

```ts
// 1) 函数式（最常用）
import type { Context } from '@deepseek-ai/cordis'
export const name = 'ink-plugin-timer'
export const inject = ['timer']
export function apply(ctx: Context) { /* 注册贡献 */ }

// 2) 对象式（需要 config schema 与元信息）
export default {
  name: 'ink-rulepack-zh',
  inject: ['rules'],
  Config: RulepackConfig,           // Standard Schema（zod 4 可直接用）
  apply(ctx, config) { /* ... */ },
}

// 3) 类式（对外提供 Service）
export class LedgerService extends Service {
  static inject = ['store']
  constructor(ctx: Context) { super(ctx, 'ledger') }
  // ...
}
```

### 4.2 五条不可违反的插件纪律

1. **所有注册都是 effect**：`ctx.effect()` / `ctx.on()` / `ctx.plugin()` / Service 注册；卸载即回滚，禁止裸 `setInterval` / 裸监听 / 全局单例。
2. **不 import 具体实现，只 inject 服务名**（`ctx.llm`、`ctx.store`），保持 Provider 可换。
3. **配置即契约**：目标是用 Standard Schema 声明 `Config` 并拒绝非法配置；当前桌面只校验清单与设置文件，插件 `config.schema` 文件尚未执行，插件默认值直接传入 `SandboxContext`。
4. **写路径唯一**：任何插件不得直接写 `chapters/`、`ledger_*` 表；桌面写路径统一由 `WorkspaceService` 承担，插件只能使用受控上下文 API（`ctx.pipeline` 为面向 Agent Host 的目标契约）。
5. **无外网默认**：`net` 权限必须显式声明；未声明时 `fetch` 被代理层拒绝（`INK_PERMISSION_DENIED`）。

### 4.3 配置层：profile + bundle + patch

`packages/kernel/src/config.ts` 提供 `inkcube.yml` + `inkcube.patch.yml` + `profiles/` 的 YAML 配置加载与整行覆盖能力；`loadConfigDirectory()` 目前由内核测试/嵌入式宿主使用，**桌面 0.1.55 启动尚未加载这套组合根**。桌面实际持久化位置是 Electron `app.getPath('userData')`：

```
<userData>/
├─ settings.json             # 应用设置（主题/预算/自动修订/无人值守等）
├─ llm.json                  # 当前 Provider、模型、认证、请求策略与覆盖
├─ model-capabilities.json   # 实时模型目录快照（含 .bak）
├─ shelf.json                # 书架项目根路径索引（含 .bak）
├─ secrets.json              # safeStorage 加密后的密钥文件
├─ plugins/                  # 用户安装插件（id@version）
├─ plugins.json              # 禁用插件集合
├─ plugin-approvals.json     # G-E 权限授权记录
├─ plugin-audit.jsonl        # 生命周期审计（1MB 轮转）
├─ logs/inkcube.log          # 主进程运行日志（JSONL，2MB × 3 轮转）
├─ config/models.yaml        # 可选：用户模型能力表
└─ exports/ diagnostics/     # 导出与诊断包
```

> 因此文档中 `~/.inkcube/config/` 的旧路径是历史示例；实际请以设置页“打开数据目录”或 `app.getPath('userData')` 为准。

`inkcube.yml`（组合根，YAML 驱动装载）：

```yaml
# 每个条目 = 一行配置；id 用于 patch 定位；config 由插件自己的 Config schema 校验
- id: kernel-loader
  name: '@deepseek-ai/cordis-plugin-loader'
  config:
    baseDir: ./

- id: store-sqlite
  name: 'ink-store-sqlite'
  config:
    file: '<userData>/inkcube.db'
    journalMode: wal
    busyTimeoutMs: 5000

- id: llm-deepseek
  name: 'ink-llm-deepseek'
  config:
    provider: deepseek
    baseUrl: 'https://api.deepseek.com'
    # 角色→模型映射只是「默认建议值」，真实取值以 models.yaml 能力表 + 首次探测为准（ADR-10）。
    # 下方 ID 仅作示例：当前官方为 deepseek-flash / deepseek-v4-pro，厂商改名或退役时改这里即可，代码不含字面量。
    models:
      drafter: ${capability.lowLatency}     # 例：deepseek-flash
      reviewer: ${capability.highQuality}   # 例：deepseek-v4-pro
      archivist: ${capability.lowLatency}
    keyRef: 'keychain://inkcube/deepseek'

- id: pipeline-core
  name: 'ink-pipeline'
  config:
    stages: [P0, P1, P2, P3, P4, P5, P6, P7, P8, P9]
    autoReviseRounds: 3       # 自动修订 0–5；人工 P5 不设硬上限

- id: gatepack-webnovel
  name: 'ink-gatepack-webnovel'
  config:
    minScore: 120              # 合法区间 [90, 140]
    stylePack:
      id: cold-suspense        # 8 包之一或 none（规则书 §8）
      strict: false            # true 时 P4 已确认的 R-S 偏离由 PG-14 升 blocking（规则书 §4 PG-14）

# 可选能力：默认关闭，装了就生效
- id: agent-continuity-auditor
  name: 'ink-agent-continuity'
  disabled: false
  config:
    everyNChapters: 1
    strictCross: true
```

`inkcube.patch.yml`（用户层，按 id 覆盖整行 config，**替换而非深合并**）：

```yaml
- id: gatepack-webnovel
  config:
    minScore: 128          # 想保留其它默认值就省略其它键
- id: llm-deepseek
  config:
    models: { drafter: deepseek-v4-pro }   # 注意：此行会整体替换 models
```

> 设计取舍：patch 采用"整行替换 + schema 校验 + 启动期 dump 对比"，比深合并更可预测；UI 的"设置"页写 patch 时会显示"新旧两行"差异，避免静默丢失。

---

## 5. 插件体系

### 5.1 插件类型（8 类贡献点 / 10 个 `kind` 取值，全部一等公民）

> 下表最后一行把 `ui`、`exporter`、`theme` 合并为 1 个贡献点类别，因此对外表述为 **8 类**；而 `plugin.yaml` 的 `kind` 枚举是 10 个独立取值（规则书 §12.1）。二者不是矛盾，是**分类粒度不同**。
>
> **0.1.55 实现边界**：SDK 的 `PluginContext` 提供 `fs`（`readFile` / `writeFile` / `exists` / `readJson` / `writeJson`）/ `net`（`fetchText` / `fetchJson`，支持方法/请求头/请求体/密钥代填）/ `secrets`（句柄与 `has`）/ `effect` / `log` / `warn` / `error` / `invokeTool` 与 `registerTool` / `registerAgent` / `registerGate` / `registerStage` / `registerUi`；`define*` 在模块加载时执行运行时校验，入口 `definePlugin` 的 id/name/version 必须与清单一致；`provider:llm` / `provider:store` 的运行时注册 API 尚未实现，桌面仍以宿主内置 Provider 为核心（见 `docs/deviations.md` #4）。0.1.51 新增渲染进程 → 主进程 → 插件的 `plugins.invokeTool` 工具桥，只对随包内置插件与官方仓库升级版开放；第三方插件仍只能通过 `ctx.invokeTool` 或 Agent 工具循环调用。0.1.52 的「修订罗盘」通过同一工具桥运行 `revision.impact`，不新增 IPC 或权限；0.1.53 修正官方插件市场升级后的可信归属判断。

| 类型 | 贡献点 | 示例 | 可禁用 |
| --- | --- | --- | --- |
| `provider:llm` | `ctx.llm.register(adapter)` | DeepSeek / 本地 Ollama / 兼容代理 | 是（需至少 1 个） |
| `provider:store` | `ctx.store` | SQLite / 内存（测试）/ 只读副本 | 是（需 1 个） |
| `tool` | `ctx.registerTool(tool)` | `chapter.write`、`search.grep`、`web.research` | 是 |
| `agent` | `ctx.registerAgent(agent)` | 策划 / 世界观 / 执笔 / 评审 / 连续性 / 总编 | 是 |
| `stage` | `ctx.registerStage(stage)` | 自定义 P2.5"历史考据" | 是 |
| `gate` | `ctx.registerGate(gate)` | 违规词、平台政策、历史考据 | advisory 可加；blocking 目标上需签名包，当前未强制 |
| `rulepack` | `ctx.rules.load(pack)` | 中文标点、去 AI 味、平台规则 | 是 |
| `ui` / `exporter` / `theme` | `ctx.registerUi(slot, contribution)` / `ctx.export.register` | 章节卡视图、EPUB、纸墨主题 | 是 |

### 5.2 插件清单（`plugin.yaml`，权威元数据）

```yaml
apiVersion: inkcube/v1
id: ink-plugin-historical-gate
name: 历史考据门控
version: 1.4.2
kind: [gate, rulepack]
author: { name: 林深, url: 'https://github.com/example' }
license: MIT
repository: 'https://github.com/example/inkcube-plugin-historical-gate'
engines: { inkcube: '>=1.0.0 <2.0.0', node: '>=24.9.0' }
entry:
  host: ./dist/host.mjs        # 插件宿主侧（Node 子进程）
  ui: ./dist/ui.mjs            # 渲染侧（可选，ESM，无 Node）
permissions:
  fs: { read: ['$project/outline/**'], write: [] }
  net: []
  db: { read: ['chapters', 'ledger_entity'], write: ['plugin_state'] }
  llm: { budget: { maxCallsPerChapter: 1 } }
  ui: { slots: ['drawer.cards'] }
config:
  schema: ./schema.json        # JSON Schema，与 zod 等价
  defaults: { dynasty: ming, strict: false }
trust:
  signature: 'ed25519:...'     # 可选；与 publicKey 成对时验签并钉住 keyId
  checksum: 'sha256:...'
```

> 示例里的 `$project` 在 0.1.50 桌面会解析到 `userData`，不是当前书目录；按书作用域尚未实现（`docs/deviations.md` #7）。

### 5.3 生命周期与故障策略

| 阶段 | 行为 | 失败处理 |
| --- | --- | --- |
| resolve | 解析入口、校验 `engines`、入口/包 checksum 与可选 ed25519 签名 | 拒绝安装并给出 `INK_PLUGIN_INCOMPATIBLE` / `INK_PLUGIN_SIGNATURE_INVALID` |
| validate | manifest 结构与权限清单合法性；入口 `define*` 运行时校验与 `definePlugin` 身份一致性；`config.schema` 文件当前不执行 | 拒绝启动，列出字段路径 / 不一致项 |
| load | 在沙箱子进程创建 `SandboxContext`，注册宿主代理 | 崩溃/启动超时则标记 `failed`，其余插件继续 |
| active | 贡献点生效 | 抛错或子进程退出 → 回收该插件全部贡献点 |
| reload | 手动重载 / 开发模式文件监听 | 局部重载；连续 3 次失败降级为"禁用并告警" |
| unload | 发送 `dispose`，逆序执行 disposer；runtime 超时/失败时按 `pluginId` 兜底清理注册表 | 超时 5s 强杀子进程并清理插件行与 UI 贡献点 |

**当前监护边界**：0.1.50 没有心跳/内存/CPU watchdog，也不会自动重启崩溃插件。插件退出后标记 `failed`、立即回收贡献点并拒绝挂起调用；需要用户在插件台手动重载（ADR-0006）。

### 5.4 插件市场（Registry）

- **默认来源（0.1.34+）**：GitHub topic `inkcube-plugin`。
  - 设置页 `pluginRegistryUrl` 默认 `github-topic:inkcube-plugin`，或等价粘贴 `https://github.com/topics/inkcube-plugin`；
  - 环境变量 `INKCUBE_PLUGIN_REGISTRY` 优先于设置页；
  - 可选 `INKCUBE_GITHUB_TOKEN` 提高 GitHub Search API 额度；
  - `off` 关闭在线市场，只显示随包内置官方目录。
- **发现协议**：
  1. `GET https://api.github.com/search/repositories?q=topic:inkcube-plugin&sort=updated&order=desc`；
  2. 过滤 private / fork / archived / disabled 仓库；
  3. 读取每个仓库 `releases/latest/download/inkplugin.json`；
  4. 元数据 `repository` 必须与发现仓库一致，否则跳过；
  5. 插件包固定为同仓库 Release 的 `<id>-<version>.inkpkg`。
- **`inkplugin.json`**：`schema=inkcube/plugin-release@1`，包含 `id / name / version / description / author / kinds / permissions / license / engines / category / tags / homepage / repository / changelog / checksum / publishedAt`。`checksum` 是整个 `.inkpkg` 的 SHA256。
- **安装** = 下载 `.inkpkg`（HTTPS、30s 超时、≤50MB）→ 校验 Release 归档 SHA256 → 解包到 `<userData>/plugins/<id>@<version>` → 校验包内清单 `id/version/repository` 与市场条目一致 → 校验入口/包摘要/可选签名 → G-E 权限确认 → 原子替换并触发生效。
- **市场缓存**：内存 60 秒；手动「刷新市场」绕过缓存。GitHub 不可达、限额、索引损坏或 topic 暂无有效插件时回退随包 `resources/plugin-registry.json`，不阻断插件台。
- **自定义索引**：仍支持 `https://…/index.json`（`inkcube/registry@1`）与离线 `.inkpkg` 导入；旧 `https://plugins.inkcube.app/index/v1.json` 是占位域名，0.1.34 起自动迁移到 GitHub topic。
- **升级与卸载**：同 id semver 更高才显示更新；市场条目声明 `repository` 时，必须与已安装清单一致，防止跨仓库同名 id 抢占升级（GitHub 条目的仓库由发现仓库强制提供）；同一 id 只保留当前版本目录；卸载删除安装目录、权限审批与清单摘要记录。
- **供应链校验**：0.1.33 起校验入口 checksum、可选 `packageChecksum` 与 ed25519 清单签名；安装成功记录 `plugin.yaml` 字节摘要与签名 keyId，启动时复核权限 key、摘要与 keyId，任何变化都会拒绝装载并要求重新安装。官方 owner（`ThzxxArt`）在 GitHub 市场标记为“官方验证”，其余为“社区插件”；未签名插件仍受摘要与人工审批保护，完整发布者公钥信任库/强制签名见 `docs/deviations.md` #9。
- **边界**：GitHub 账号被攻陷可替换 Release 资产与元数据；市场元数据权限只用于展示，实际授权以包内 `plugin.yaml` 为准；插件宿主仍是子进程，不是 OS 级沙箱。

---

## 6. 服务契约（Key Services）

> 约定：所有服务通过 `declare module '@deepseek-ai/cordis' { interface Context { ... } }` 做类型合并；所有方法失败抛 `InkError`（含 `code` / `message` / `hint` / `details`）。

### 6.1 `ctx.llm` — 模型接缝

```ts
interface LlmService {
  register(adapter: ModelAdapter): Disposable
  list(): ModelCapability[]
  probe(modelId: string): Promise<ModelCapability>
  complete(req: LlmRequest, signal?: AbortSignal): Promise<LlmResponse>
  stream(req: LlmRequest, signal?: AbortSignal): AsyncIterable<LlmChunk>
}

interface LlmRequest {
  agentId: string
  modelRole: 'drafter' | 'reviewer' | 'archivist' | 'planner' | string
  messages: ChatMessage[]          // system 前缀稳定，便于 KV cache 命中
  cacheKey?: string                 // 项目 + 角色；跨章稳定，不包含章号/正文
  jsonMode?: boolean                // 结构化阶段启用 response_format
  responseSchema?: JsonSchema       // 结构化输出；不满足则重试（≤2）
  tools?: ToolSpec[]
  temperature?: number
  maxOutputTokens?: number
  budget?: { maxCalls?: number; maxTokens?: number }
  traceId: string
}

interface LlmChunk { type: 'text' | 'reasoning' | 'tool_call' | 'usage' | 'done'; ... }
```

**不变量**：未携带 `tools` 时 `reasoning_content` 只进轨迹、不回灌 messages；携带 `tools` 时必须完整回灌，否则 DeepSeek 会返回 400。每次调用前 `ctx.cost.reserve(estimate)`，结束后 `settle(actual)`。

**Transport 语义（0.1.50）**：`stream` 是显式契约。`stream:false` 时即使调用方提供 `onDelta`（界面进度）也必须走非流式；Provider 在响应完成后回放一次聚合 reasoning/text 增量。只有 `stream:true`，或 `stream` 缺省且提供 `onDelta` 的旧调用，才使用 SSE。该修复避免“设置非流式、实际偷偷流式”导致轨迹、成本与真实请求不一致。

**缓存与结构化输出（0.1.56）**：OpenAI 兼容请求携带 `prompt_cache_key`（`inkcube:<projectId>:<role>`），Anthropic 对稳定 system 块显式标记 `cache_control: ephemeral`；DeepSeek 使用其自动上下文缓存，不发送 OpenAI 专用字段。结构化阶段（蓝图、章卡、评审、语义、账本、摘要）携带 `response_format: {type:'json_object'}`（Responses API 为 `text.format`），正文生成与修订不启用。结构化修复调用显式关闭思考，只补字段/改类型，不再为修 JSON 跑长推理。

**长章与截断稳定性（0.1.57）**：Provider 的 `finishReason=length/max_tokens/max_output_tokens` 会随模型响应回传引擎；正文结尾是半句时先补完整，补不完整明确失败且不落盘。草稿/修订可见预算按中文 token（约 1.4 字/token + 5% 余量）折算；截断补完整轮允许临时超预算，超写压缩轮允许低于目标预算，普通章字数修复最多 4 轮。`normalizeDraft` 在落盘前做确定性段落归并：只合并相邻、合并后 ≤260 字的短段，标题与 `……` 不参与，160 段长章可无损归并到 80 段。

### 6.2 `ctx.tools` — 工具注册表

```ts
interface ToolRegistry {
  register(tool: InkTool): Disposable
  get(name: string): InkTool | undefined
  listFor(agentId: string): ToolSpec[]     // 按 agent 的 allowedTools 过滤
  invoke(name: string, args: unknown, opts: InvokeOpts): Promise<ToolResult>
}

interface InkTool<I = unknown, O = unknown> {
  name: string                              // 'chapter.write' 命名空间.动词
  title: string                             // 中文标题
  description: string                       // 给模型看的说明（≤200 字）
  input: StandardSchema<I>
  output: StandardSchema<O>
  scopes: ToolScope[]                       // ['pipeline:write'] 等
  idempotent?: boolean
  handler(args: I, ctx: ToolCtx): Promise<ToolResult<O>>
}

interface ToolResult<O> {
  ok: boolean
  value?: O
  render?: string            // 给模型读的紧凑文本（≤8KB）
  error?: { code: InkErrorCode; message: string; hint: string }
  meta?: { truncated?: boolean; total?: number; fetchHint?: string }
}
```

### 6.3 `ctx.pipeline` — 单一写入口

```ts
interface PipelineService {
  status(projectId: string): Promise<PipelineStatus>
  brief(projectId: string, stage: Stage): Promise<Brief>            // 签发任务书 + digest
  submit(projectId: string, stage: Stage, payload: unknown): Promise<GateReport>
  revise(projectId: string, chapterNo: number, patch: ReviseInput): Promise<Revision>
  archive(projectId: string, chapterNo: number, delta: StateDelta): Promise<ArchiveReceipt>
  rollback(projectId: string, to: Stage, reason: string): Promise<void>
  reopen(projectId: string, chapterNo: number, reason: string): Promise<void>
}
```

**唯一写入口的实现映射**：桌面 0.1.31 由 `WorkspaceService` 承担 `ctx.pipeline` 的写路径（`saveDraft` / `archive` / `applyLedgerDelta` / `transitionStage` 等），主进程 IPC 只调用该服务；插件侧没有直接写 `chapters/`、`ledger_*` 的 API，`fs.write` 权限编译会拒绝能匹配这些路径的 glob（ADR-0007）。`ctx.store` / `ctx.pipeline` 是面向未来 Agent Host 的服务名，当前 Cordis 宿主尚未把全部 Engine 服务注册成 `ctx.*`。

**桌面主进程写锁**：IPC 边界按 `projectId` 维护项目级操作锁；同一项目的生成、人工阶段、蓝图与夜航互斥，不同项目可并行；项目导出/投稿包同样受项目级写锁保护，避免与生成写入竞态。插件安装、导出全部等全局写操作仍要求无运行任务。每日预算按全部项目当日 `cost_ledger` 合计，并在每次模型调用前复核；轨迹回放/分叉在调用前同样检查项目、单章与全局日预算并做 in-flight 预占；详见 ADR-0013。

**运行任务快照**：主进程锁同时保存取消键、章节号与开始时间，通过 `ink:runtime:snapshot` 暴露当前任务。渲染进程在启动、重载与运行时事件后拉取快照，恢复顶栏运行条、书架/切换器运行标记、夜航面板与稿件台写锁状态；取消仍走 `ink:run:cancel` 的操作键。详见 ADR-0014。

### 6.4 `ctx.gates` — 门控求值

```ts
interface GateService {
  add(gate: GateDef): Disposable
  evaluate(projectId: string, stage: Stage, artifact: Artifact): Promise<GateReport>
}
interface GateDef {
  id: `PG-${string}` | `XG-${string}`
  title: string
  severity: 'blocking' | 'advisory'
  order: number
  when?: (stage: Stage) => boolean
  run(input: GateInput): Promise<GateFinding[]>
}
interface GateReport {
  pass: boolean
  blocking: GateFinding[]     // 收集全部，不短路
  advisory: GateFinding[]
  evaluatedAt: string
  rulepackVersion: string
}
```

### 6.5 其余服务一览

| 服务 | 职责 | 关键方法 |
| --- | --- | --- |
| `ctx.agents` | 智能体定义与调度 | `define` / `dispatch` / `cancel` / `listRunning` |
| `ctx.rules` | 规则包装载与机检 | `load` / `lint(text, scope)` / `codes()` |
| `ctx.ledger` | 8 类账本读写（影子层） | `applyDelta` / `read` / `reconcile` |
| `ctx.store` | SQLite 访问（类型化） | `tx` / `query` / `migrate` |
| `ctx.workspace` | 项目文件（scoped fs） | `read` / `writeAtomic` / `list` / `watch` |
| `ctx.search` | 跨正文/设定/账本检索 | `query(text, scope, opts)` |
| `ctx.cost` | 预算守卫与成本账本 | `reserve` / `settle` / `usage` |
| `ctx.trace` | 追加式轨迹 | `append` / `since` / `replay` / `fork` |
| `ctx.secrets` | 密钥引用（不落明文） | `get(ref)` / `set(ref, value)` |
| `ctx.export` | 导出器接缝 | `register` / `run(format, opts)` |
| `ctx.ui` | 声明式 UI 贡献点 | `registerUi(slot, contribution)`；渲染侧不执行第三方组件 |
| `ctx.bus` | 领域事件（类型化） | `emit` / `on` / `waterfall` |

### 6.6 角色上下文装配（Role Context）

v0.1.17 起，模型请求不再由各调用点临时拼字符串，而是统一经过 `packages/engine/src/role-context.ts`：

```ts
buildRoleRequest(role, input, options) => {
  system,      // 稳定前缀：角色、详细规则、评分口径、输出契约、风格目标
  prompt,      // 可变后缀：章卡、前文、摘要、账本、当前正文、问题清单
  contextMeta  // context_meta.v2；system 作为 role_rules 块计入预算
}
```

**稳定前缀（system）**：

- 角色身份、职责与上下文使用纪律；
- 该角色消费的全部规则码详细要求（不是标题）；R-S 的详细要求会同时进入执笔与 P4 评审；
- 该角色消费的 N-01…N-38 叙事规则（开篇、知识边界、对话、水字数、钩子、伏笔碎嘴、首次描写锁定、反 AI 腔、反文青病、生活毛边等）；
- 15 维评分口径与证据要求（评审/执笔）；
- SEM-01…SEM-05 详细判定（连续性）；
- 摘要 10 字段、handoff、账本 delta、章卡、世界切片、蓝图输出契约；
- 项目风格包的完整画像：`guidance` 定性说明（叙述声音、句法、对话、意象、节奏、感官、禁忌）与 R-S 参考指标。执笔按它写，P4 按它评；指标不是机检门禁。

**可变后缀（user）**：

- 本章任务书与章卡；
- 蓝图人物/势力/世界规则切片；
- 世界切片、近 5 章摘要、上一章/上上章完整正文；
- 未闭合线索与 handoff（角色知识边界、下一章必须承接的事实）；
- 8 类账本快照（锁定字段、状态、物品、伏笔、时间线、势力、能力、称谓、禁忌）；
- 当前正文、机检结果、评审/语义/门控问题；
- 修订模式下的当前草稿与修订指令。

**装配纪律**：

- 关键块（当前正文、前两章正文、上一章摘要、账本、章卡、世界切片）标记 `required`，超预算也不丢弃，只在 `context_meta` 标记 `overBudget`；
- 角色只装载自己消费的规则；评审官消费全量规则码，执笔消费正文相关规则，连续性/归档/章卡/世界观/总编各取职责子集；
- 每条规则必须有消费方：R-F/L/P/C/X 机检码必须含 `engine`，R-S 必须含 `reviewer`（引擎仍计算参考实测值），叙事规则必须至少含一个模型角色；测试拒绝孤立规则；
- `context_meta.v2` 同时记录 `role_rules`（system）与 user 块，轨迹台可直接看到每个角色实际拿到了什么；
- 修订（P5）必须携带当前章正文，不允许只带 issue 让模型凭空重写；
- 定点去 AI 味精修使用独立 `humanizer` system 前缀（消费执笔规则子集与 N-03/05/06/07/08/09/10/25/28/30/31/32/37/38），上下文包含 `human_texture_audit`、`current_text`、章卡、世界切片、账本与前章正文；`RoleContextInput.currentText` 不再只在修订模式出现，但 system 仍与章节解耦，保证跨章缓存前缀稳定；
- P4 评审在调用模型前先计算机检分，作为只读事实块交给评审官。

### 6.7 Headless CLI（0.1.50）

`apps/cli` 复用与桌面相同的 `WorkspaceService`、`NightChapterPipeline`、门控、成本与轨迹，不另写一套“简化生成”逻辑：

```bash
inkcube init ./book --title 雾港档案 --genre 悬疑 --style cold-suspense
inkcube generate ./book --provider deepseek --model deepseek-flash \
  --stream --thinking on --effort max --chapters 3 --max-revise-rounds 3
```

- `init`：创建项目目录、SQLite、规则包绑定，并写入 G-A 风格确认；`--strict` 透传 PG-14。
- `generate`：默认从第一个未完成章开始，`--chapters N` 连续生成；`--max-revise-rounds 0–5` 控制自动修订；`--stream` 切换 SSE；`--thinking auto|off|on|adaptive` 与 `--effort` 控制推理。
- Provider：`deepseek`（Chat/Responses）、`openai`（Chat/Responses）、`anthropic`（Messages）、`opencode`（OpenAI Chat / OpenAI Responses / Anthropic Messages，自动携带 `x-opencode-session`）；Base URL、认证方式、上下文与最大输出可显式覆盖，默认 DeepSeek 为 1,048,576 / 393,216。
- 安全：CLI **不接受** `--api-key` 明文，只从 `INKCUBE_LLM_API_KEY`、`DEEPSEEK_API_KEY`（仅 DeepSeek provider）、`OPENCODE_API_KEY`（仅 OpenCode provider）或 `--api-key-env` 指定的环境变量读取；不写入项目、`llm.json`、轨迹或输出。
- 成本与审计：每次模型调用写 `run` / `run_event` / `cost_ledger`；预算耗尽、G-B/G-C 未确认与门控失败都按桌面同语义停止，不降级归档。
- 退出码：全部请求章归档为 `0`；挂起/跳过/门控失败为 `1`，JSON 输出含每章分数、字数、成本、阻断码与 `stopReason` 可行动原因。
- `polish`（0.1.64，0.1.65 深度加固）：复用同一 Provider/轨迹/成本链路，调用 `ChapterStageService.suggestHumanPolish()` 输出最多 12 条逐字修改对与修改前后体检摘要；支持 `--budget`，缺省项目剩余预算，经 `CostService` 预占项目/运行/全局预算并在 `finally` 结算或释放。`--apply` 时重新校验定位并走 `applyHumanPolish()` 写入 revision、推进 P5；失效/重叠/改标题、删除唯一数字/编号或账本专名、引入 Markdown/HTML/零宽字符、与相邻原文重复的条目进入 `rejected`，不改正文。

---

## 7. 多智能体运行时

### 7.1 角色定义（`agents/*.yaml`，一等公民配置）

```yaml
- id: drafter
  title: 执笔
  modelRole: drafter
  brief: briefs/P3.yaml
  allowedTools: ['ledger.read', 'worldbook.read', 'summary.read', 'chapter.write']
  temperature: 1.0
  maxOutputTokens: 256000
  budget: { maxCallsPerChapter: 10, maxTokensPerChapter: 1500000 }
  outputSchema: schemas/agent.json
  onFailure: retry(2, exponential)

- id: reviewer
  title: 评审官
  modelRole: reviewer
  brief: briefs/P4.yaml
  allowedTools: ['chapter.read', 'rules.lint', 'machine.score']
  temperature: 0.2
  maxOutputTokens: 256000
  budget: { maxCallsPerChapter: 10, maxTokensPerChapter: 1000000 }
  outputSchema: schemas/agent.json     # 15 维 + issues + 3 段阅读证明
```

默认 8 个内置角色：`planner`（策划/蓝图）、`worldsmith`（世界观）、`caster`（人物）、`outliner`（章卡）、`drafter`（执笔）、`reviewer`（评审）、`continuity`（连续性审计）、`showrunner`（总编/终审）。均可被同名插件覆盖（后加载者生效，且在插件台可见"谁覆盖了谁"）。

> `maxOutputTokens` 是 Agent 的**硬上限**，不是每次请求的目标值。主进程按阶段与产物规模计算可见输出预算（正文按目标字数、章卡按章数、评审/语义/摘要按正文长度、账本按实体数），再按 `reasoning_effort` 追加推理预算；总 `max_tokens` 同时受模型输出上限与 Agent 硬上限约束。推理模型的 reasoning tokens 与正文共享 `max_tokens`，因此不能用“正文预算”直接当总预算；成本守卫只在实际花超后阻断，避免保守预估打断真实流程。
>
> **0.1.50 边界修正**：正文预算下限不再是固定 600 token，而是 `min(600, max(120, ceil(wordTargetMax × 0.9)))`，避免 300–500 字微章被预算推着超写；P3 字数/结构修复在目标上限 ≥5000 字时允许最多 5 轮，每轮仍必须减少结构问题或缩小学数距离才接受。提示词同时要求常态段落 2–4 句、开篇 300 字内给出目标句，并核对日期/时间/人数/编号/金额。

### 7.2 循环（Agent Loop，可实现 PTC 风格）

```
loop:
  1. 组装上下文（task brief + 记忆切片 + 工具清单），按 token 预算裁剪
  2. 调用 llm.stream
  3. 若有 tool_call：校验 schema → 权限校验 → 执行 → 结果回灌（紧凑 render）
  4. 若期望结构化产物：校验 outputSchema，失败 → 携带错误再试（≤2 次）
  5. 终止条件：产出满足 stage 契约 / 达到 maxSteps(默认 12) / 预算耗尽 / 用户中止
  6. 落库：messages、tool_call、usage、产物 hash → run_event
```

- **并发**：桌面以 `ProjectOperationLocks` 按 `projectId` 互斥章节/阶段/蓝图/夜航；不同项目可并行。跨项目并行上限与 `min(4, cores/2)` 仍是目标，当前没有全局并发队列。
- **子代理**：`packages/agent` 的 `AgentRuntime.dispatch()` 已实现并单测；桌面 0.1.31 的流水线按阶段直接调用模型，**尚未**走 AgentRuntime 的 tool-call/子代理循环。
- **前缀稳定**：system prompt 与章节号、章卡标题、字数目标解耦，同一本书跨章逐字一致；书级蓝图块排在本章 task 之前，尽量延长可缓存前缀。命中量写入 `cost_ledger.cache_hit_tokens`，`costSummary` 与 QA 矩阵会输出缓存命中率。结构化修复复用同一 system，并关闭思考以降低修复成本。

### 7.3 失败与重试矩阵

| 失败 | 判定 | 处理 |
| --- | --- | --- |
| 429 / 5xx | HTTP | 默认重试 2 次（800ms 起指数退避，上限 15s；尊重 `Retry-After`），仍失败则 `INK_LLM_UNAVAILABLE` |
| 输出非 JSON / schema 不符 | schema 校验 | 携带校验错误与上一次输出做 **1 次定向修复**（只补字段/类型，不伪造证据）；再失败进 P5 人工修订或返回 `INK_SCHEMA_PARSE_FAILED` |
| 非流式长推理 | 正文空闲 | 非流式按请求总超时（默认 45 分钟，可用设置/CLI 调整）；只有 SSE 使用 2 分钟正文空闲超时，避免 `effort=max` 在响应头返回后被误杀 |
| 正文被 max_tokens 截断 | finishReason | 结尾半句先补完整；连续截断抛 `INK_LLM_OUTPUT_TRUNCATED`，不保存半章，不进入 P4 |
| 工具参数非法 | input schema | 回灌错误给模型（不计入重试上限，但计入 maxSteps） |
| 门控阻塞 | gate report | 不重试生成，转 P5 定向修订（只修 blocker 涉及段落） |
| 预算超限 | cost guard | 立刻中止，状态保持一致性，返回可续跑断点 |
| 用户中止 | AbortSignal | 丢弃未提交产物，轨迹留 `aborted` 事件 |

---

## 8. 状态机与事务

### 8.1 阶段定义

| 阶段 | 名称 | 执行者 | 产物（文件 + DB） | 主要门控 |
| --- | --- | --- | --- | --- |
| P0 | 立项检查 | 引擎 | `project` 行、预算、规则包绑定 | PG-01, PG-02 |
| P1 | 世界观约束 | 模型 | `plans/chNNN.world.yaml` | PG-01,05,10 |
| P2 | 章卡计划 | 模型 | `plans/chNNN.chapter.yaml`（5–8 节拍） | PG-01,05,13 |
| P3 | 初稿 | 模型 | `chapters/chapter-NNN.md` | PG-01,03,04,14 |
| P4 | 评审 | 模型 | `reviews/chNNN.review.yaml`（15 维 + issues + 证明） | PG-01,07,09 |
| P5 | 修订 | 模型 | 覆盖正文（patch 优先） | PG-01,03,04,08,11,14 |
| P6 | 一致性校验 | 引擎机检 + 模型语义 5 项 | `checks/chNNN.check.yaml` | PG-01,06,10,15 |
| P7 | 状态同步 | 模型抽取 + 引擎事务 | `ledger_*` 表 + `state/*.yaml` 镜像 | PG-12 |
| P8 | 终审 | 模型生成 + 引擎事务 | `reviews/chNNN.final.yaml`（三端一致性报告 + **定稿**摘要卡与 handoff） | PG-12,13 |
| P9 | 归档交接 | 引擎事务 | 章节索引 + **落盘** `summary/chNNN.card.yaml`、`handoff/chNNN.yaml`（内容由 P8 定稿，P9 不改） | PG-12 |

> 自动单章生成/夜航中，P1 世界切片通常由蓝图、账本与风格目标**确定性组装**（不再额外调用 worldsmith）；人工 P1 阶段才调用模型生成 `plans/chNNN.world.yaml`。两条路径都写同一产物并过同一门控。

### 8.2 迁移表（只允许列出的边）

| From | To | 触发 |
| --- | --- | --- |
| `idle` | P0 | `pipeline.start(projectId, chapterNo)` |
| P0 | P1 | P0 门控通过 |
| P1 | P2 | 世界观产物 + PG 通过 |
| P2 | P3 | 章卡产物 + PG 通过 |
| P3 | P4 | 初稿落库 |
| P4 | P5 | PG-07 未通过（`score < minScore` 或 A 组 < 60）或存在评审 blocker；0.1.40 起评审 `severity=blocking` 会逐项转成 PG-07 blocking finding |
| P4 | P6 | PG-01 / PG-07 / PG-09 全部通过（**不得**带未通过的门控进入 P6） |
| P5 | P3 | 修订后判定需要重写整章；必填 `reason` |
| P5 | P4 | 修订后重新评审（轮次 +1）；0.1.67 起 P5 修订后的推荐/默认路径，正文变化后必须先重新评审 P4 |
| P5 | P6 | 仅当 `review.subjectHash` 与当前正文一致、评审分数/阻断达标且 P4/P5 门控（含 PG-08 回归门控与严格风格）均已通过时合法；缺失 `subjectHash` 或旧快照一律拒绝，P5 修订后应先重新评审 P4（0.1.67 引擎强制） |
| P6 | P5 | 校验发现 blocker（定向修订） |
| P6 | P7 | 校验通过（PG-06 / PG-10 / PG-15 全绿，含完整 scope），且 P4/P5 评审门控仍对应当前正文；`check.subjectHash` 必须匹配当前正文、`verdict=pass`、无失败语义项与 blocking 命中 |
| P6 | P3 | 校验判定为**结构性**问题（需重写而非修订）；必填 `reason` 写 journal |
| P7 | P8 | 状态同步事务提交成功（PG-12 通过）；`ledger/chNNN.delta.yaml` 绑定当前正文且 P7 门控通过，同时复核 P4/P5 与 P6 前置 |
| P8 | P9 | 终审通过（PG-12 / PG-13 全绿）；`reviews/chNNN.final.yaml` 绑定当前正文且 P8 门控通过，同时复核 P4/P5、P6、P7 前置 |
| P9 | `done` | 归档事务 committed |
| 任意 | 前一阶段 | `rollback(to)` + 必填 `reason`；`P5→P4`、`P6→P5` 属常规回路，不额外要求 reason |
| 任意 | `idle` | `abort()`：丢弃未提交产物（清理 `.staging`），journal 记 `aborted`，**不得**删除已归档章 |
| `done` | P3 | `reopen`（必填 reason + 备份；走 **G-D**；后续章已归档时**必须**提示摘要/账本可能失效） |

非法迁移 → `INK_STAGE_ILLEGAL_TRANSITION`，回执含"当前可去的阶段"。实现以 `packages/domain/src/index.ts` 的 `isLegalTransition()` 为唯一代码来源：除上表显式边外，任意阶段可回退到**紧邻前一阶段**；`idle→P0`、`done→P3`、`→idle` 单独处理。

### 8.3 归档事务（七步，跨文件 + DB）

```
1. staging     : 在 .staging/<txid>/ 写入将要落地的全部文件（正文、账本镜像、摘要卡、handoff）
2. validate    : 三端一致性（正文 hash == review.subjectHash == check.subjectHash）
                 + 账本引用完整性 + delta 与正文 diff 的实体消长核对
3. backup      : 复制 chapters/、state/ 以及本次 manifest 涉及的其他目录到 backups/<txid>/ + manifest.json
4. pending     : journal.jsonl 写 `tx.pending{txid, files[], dbOps[]}`（fsync）
5. rename      : 原子替换文件；随即逐文件 readback（size + sha256）
5b. db-commit  : 文件 readback 通过后，DB 事务 begin → 写 ledger_*/chapter/revision → 事务内 DB readback → commit
6. readback    : 文件在 DB 提交前校验；DB 在事务内回读 `chapter.status='done'` 与 `content_hash`
7. committed   : journal.jsonl 写 `tx.committed{txid, durations}`；清理 staging；按 retention 修剪备份
```

崩溃恢复：启动时扫描 journal，`pending` 且无 `committed` → 分类为 `complete`（文件已全新）/ `untouched`（未动）/ `partial`（部分落地）→ `complete` 补写 committed；`partial` 用备份回滚并标 `needsHumanReview`。

整包边界（0.1.62）：`.inkproject` 打包发布文件与 DB 快照，排除 `backups/`、`.staging/`、`exports/`、`journal.jsonl`；用户显式保存的 `snapshots/` 随包保留。`transitionStage` 与 `PipelineEngine.transition` 不得直接迁移到 `done`，归档必须经过上述事务。

### 8.4 轮次与幂等

- 人工 P5 修订**不设硬轮次上限**；自动修订由 `autoReviseRounds`（0–5）控制尝试次数，超限停止自动重试并保留草稿。PG-08 保留分数回归、新增 blocker 与修订锚点检查。
- **阶段推进统一守卫（0.1.67）**：`WorkspaceService.assertReviewFreshAndPassing()` 统一要求 P4 评审存在、`subjectHash` 非空且与 `verifyChapterHash()` 得出的当前正文 hash 完全一致、`review.pass` 为真、最新 P4 门控通过；若存在与当前正文绑定的修订基线，还要求最新 P5 回归门控未失败（按 `gate_result` 插入顺序判断，人工复审合并进 P4 门控后可覆盖旧的 P5 失败）。`assertP7Passed()` 校验 delta 文件绑定当前正文且 P7 门控通过；`assertP8Finalized()` 校验 final 文件绑定当前正文且 P8 门控通过。`transitionStage()` 在任意前进迁移到 P6/P7/P8/P9 时强制走同一守卫链；`submitStage(P6+)`、`check/semanticCheck`、`syncLedger`、`finalize` 与 `archiveChapter` 复用同一逻辑，缺失 `subjectHash` 的旧评审不再能绕过快照守卫，错误文案明确提示“重新评审 P4 / 完成 P6 校验 / 完成 P7 同步 / 完成 P8 定稿”。
- **账本 delta 解析期校验（0.1.67）**：新增共享模块 `packages/engine/src/ledger-delta.ts`（`parseLedgerDeltaPayload` / `validateLedgerDeltaOperations` / `normalizeLedgerItemState`），在模型返回解析阶段即校验七类 op 的必填字段、枚举与对象形状；`timeline.add` 必须有非空 `storyTime`（兼容 `story_time` 别名）与 `summary`，`item.upsert.state` 统一归一化 holding/destroyed/transferred/missing 及常见别名，未知 op 拒绝。夜航自动生成与人工 `syncLedger` 都通过 `parseWithRepair()` 调用该解析器，缺字段时携带明确错误做一次结构修复；二次仍失败直接拒绝，不写账本、不落 delta、不推进阶段。账本整理员 system 契约同步列出七类 op 必填字段与 `timeline.add` 输出示例。
- **伏笔到期/逾期统一与上下文焦点（0.1.69）**：新增 `packages/domain/src/foreshadow.ts`（`foreshadowDueChapter` / `isActiveForeshadowState` / `isForeshadowDueOnChapter` / `isForeshadowOverdue` / `collectForeshadowFocus` / `missingForeshadowSummaryCodes`）；`plannedPayoff` 为绝对计划回收章，缺省按埋设章 + 30 章窗口，`planted/advanced` 未回收且到期章 < 当前章为逾期。机检 `R-P-12`（advisory）与指挥台、App 活跃线索、连续性审计、审稿报告复用同一 helper，修复此前仅检查 `planted` 且用相对窗口导致的口径不一致。`role-context.ts` 对 outliner / drafter / reviewer / continuity / archivist（ledger 与 summary 两种模式）注入 required 的 `foreshadow_focus` 上下文块，显式列出“本章到期 / 已逾期未回收 / 本章已回收”清单与角色动作要求；各角色 system 提示词同步。P8 摘要生成在 `chapter-stages.finalize` 与 `nightrun-pipeline` 的解析期校验 `missingForeshadowSummaryCodes`：到期/逾期/本章已回收的 FS 编号必须出现在 `summary.伏笔动作` 或 handoff 中，缺失触发 `parseWithRepair` 一次定向修复；PG-13 在 P8/P9 再次校验并阻断，防止漏记。`ledgerSnapshot` 增加 `paidChapter` 供摘要焦点识别“本章已回收”。
- **修订基线（0.1.40）**：P5 每次落盘修订正文时写入 `state/revision-baseline-NNN.json`，保存修订前评分、blocker 码与带锚点的旧问题；任何普通正文保存都会使基线失效。人工 P5 后点“P4 复审”时自动补跑 P5 门控，P8/P9 定稿复用同一基线；因此 `saveDraft` 清空 `pipeline_state.score` 后仍能判定“倒退 > 5 分”。新增 blocker 按码集合差判定，只有完全不碰旧 blocker 锚点时才判“改别处应付”。自动修订在阻断码连续两轮相同且分数未提升时停止空转。
- **P4 评审 blocker（0.1.40）**：评审 `issues` 中 `severity=blocking` 的项会转成 PG-07 blocking finding，保留规则码、消息与锚点；P4 复审、P8 定稿与 P9 归档都会重跑，不能带未解决 blocker 归档。仅 `R-P`/`R-L` 机检误报可经 `machineOverrides` 复核。
- **章卡稳定（0.1.40）**：自动修订优先复用已有 `plans/chNNN.chapter.yaml`，不再每轮重生成 P2；否则节拍、钩子与字数目标持续漂移，PG-05/PG-08 无法收敛，也会重复消耗 P2 调用。
- **批量章卡（0.1.46）**：蓝图 P2 的 outliner system 契约按批量模式输出 `{"plans":[...]}`；解析器只采纳字段完整且章号在预期范围内的章卡，少给/坏 JSON 只补缺失章，批量 3 次仍缺时逐章单章兜底。批量 token 预算为 `2,400 + 1,200 × 缺失章数`。
- **风格门控顺序（0.1.46）**：PG-14 的 blocking 风格偏差仍参与严格模式，但不再在 P4 前短路；P3/P5 的硬阻断只短路字数、排版、结构等非风格问题。P5 修订携带当前实测值与章卡边界，PG-05 覆盖判定与 R-P-05 一致（目标/阻力/转折任一可定位即覆盖）。
- **阶段区分（0.1.46）**：自动修订正文调用使用 `purpose: 'revise'`，P5 门控写自己的 `pipelineStage`；P5 修订只评估 P5 + P4，不再重复评估 P3。轨迹台据此区分 P3 初稿与 P5 修订。
- **生成快照（0.1.46）**：主进程保留 `chapterGenerationStates`（project + chapter 为键），提供只读 `chapter.generation` IPC；渲染层重新挂载时回读 attempts/progress/log/stopReason，自动修订面板不再因路由切换丢失。
- **结构化输出修复（0.1.47）**：蓝图 P1/P2、单章 P2、P4、P6、P7、P8 的 JSON 解析失败时，统一由 `parseWithRepair()` 携带校验错误与上一次输出做一次定向修复；修复不改变门控、不补造证据，第二次仍失败立即阻断。P4 的 `machineOverrides` 必须同时带原因与正文引文，缺证据会触发修复而不是静默放行。
- **规则包版本单一来源（0.1.47，0.1.56 升至 1.0.5，0.1.59 升至 1.1.0，0.1.61 升至 1.1.1）**：`RULEPACK_VERSION` 与 `resources/rulepacks/zh-base.rulepack.yaml` 统一为 `1.1.1`；`scores.R-W-08.target` 由规则包运行时读取，作为 R-W-08 的基础区间再按题材修正。`lintText` 与 `detectAll` 统一消费规则包 `codes/overrides` 的严重度覆盖。`packages/rules/src/human-texture.ts` 提供翻译腔/AI 套话/空泛大词/弱化副词/上帝视角/三连排比/句长与段落节奏/对白毛边的人味体检，供 P3/P4/P5 与 humanizer 参考，不替代门控。
- **定点去 AI 味精修（0.1.64，0.1.65 深度加固）**：新增 `packages/engine/src/human-polish.ts`（`parseHumanPolishPayload` / `validateHumanPolishEdits` / `applyHumanPolishEdits` / `summarizeHumanTextureAudit`）与 `ChapterStageService.suggestHumanPolish()` / `applyHumanPolish()`；模型 purpose `polish` 映射 P5、drafter agent、JSON 输出与独立 `humanizer` 缓存角色；新增 IPC `chapterHumanPolish` / `chapterApplyHumanPolish`（zod 限制最多 50 条、前后文本 ≤4000 字、类别枚举）、CLI `inkcube polish`（支持 `--budget`，项目余额/运行预算预占并在 finally 释放）与 `pnpm check:polish` 真实探针（5 配置：流式/非流式 × 思考开/关 × low/high/max）。修改对校验唯一逐字定位（含重叠匹配检测）、不重叠、不改/不增标题、不引入 Markdown/HTML/零宽字符、不得删除唯一数字/编号或账本实体/别称/物品/章卡 POV/hook 专名、不得与相邻原文重复、≤12 条；摘要覆盖弱化副词/上帝视角/三连排比/短句连续/段落节奏字段；应用后走既有 `applyRevision` 写 revision 并推进 P5，不自动归档。IPC 主链由 `tests/electron/live-model.spec.ts` 本地兼容模型回归覆盖。
- **长推理与计费（0.1.47）**：非流式响应不再套用 SSE 的 2 分钟正文空闲超时，改用请求总超时；Anthropic 兼容流式响应在 `message_start` 返回全 0 usage 时，会从 `message_delta` 合并 `input_tokens`/缓存 token，避免成本与预算长期低估。
- **版本元数据与请求默认值（0.1.50）**：`AppInfo` 由主进程返回 `RULEPACK_VERSION` 与 store 的 `SCHEMA_VERSION`，侧栏、设置页与诊断包不再写死规则包/schema 版本；请求默认超时、目录超时、重试次数与退避统一由 `@inkcube/contract` 常量提供，桌面设置、CLI、Provider 与文档共享同一组值。
- 归档幂等：`archive_digest(projectId, chapterNo, contentHash)` 唯一索引；重复归档返回同一 `txid` 与 `idempotent: true`。同正文重评/补评时，幂等分支仍更新 `chapter.title` / `chapter.score`，不新增 revision，也不换 `txid`。
- 夜航单章在模型调用前检查 G-C 归档抽查与 G-B 蓝图确认；未确认时直接抛 `INK_GATE_BLOCKED`，不产生模型成本。
- **夜航人工闸门与挂起原因（0.1.70）**：`NightRunReport`/`HeadlessGenerateReport` 增加可选 `pauseReason`（`checkpoint` / `blueprint` / `quality` / `budget` / `cancelled` / `external` / `error`）；`NightRunService` 对 `INK_GATE_BLOCKED`（G-C/G-B）、`INK_COST_BUDGET_EXCEEDED`、`INK_RUN_CANCELLED` 与 `AbortError` 一律立即挂起，即使 `onError=skip` 也不得跳过剩余章节空转。夜航遇 G-C 归档后挂起并保留已完成章；控制台复用 `CheckpointSampleModal` 显示待确认章节与剩余章数，人工通过 G-C 后可由 `nextChapterNo()` 从下一未完成章继续剩余请求章数。IPC `NightRunReport` 仅新增可选字段，无数据库迁移。
- **归档抽查交接展示与细节修复（0.1.70）**：`CheckpointSampleModal` 统一指挥台、单章流水线与夜航控制台的 G-C 抽查弹框；摘要卡字段化展示（数组列表、嵌套对象 2 空格缩进 JSON），交接卡提供字段化内容与格式化 JSON（可滚动/复制）。`missingForeshadowSummaryCodes` 对 FS 编号做独立 token 边界匹配并兼容数组/对象形态的“伏笔动作”；P7 `foreshadow.upsert` 编号统一大写；审稿报告结论纳入逾期伏笔提示。
- **持久化与流水线审查加固（0.1.71）**：`WorkspaceService.transitionStage` 回退/重开时清空旧 `score`、`gate_result` 与 `machine_score`；`copyProject` 保留 `minScore`；`importChapters` 忽略蓝图预建的空白规划章；`applyLedgerDelta`/`saveForeshadow` 按 `UPPER(code)` 命中已有伏笔并归一编号；`archive` 幂等仅在章节 `done` 且全部归档文件一致时短路，否则走完整事务并 upsert digest；`createSubmissionPackage` 的 SC-03 取投稿包前三章；`readProjectExport` 跳过空正文；夜航跳过中间已归档章并在结算后复核预算。无数据库迁移。
- **流水线与事务一致性加固（0.1.72）**：`restoreRevision` 同步清理修订基线与修订轮次；`transitionStage` 在同一事务删除旧门控/机检投影，P4 复审清理旧 P5 门控；`archive` 备份走原子 staging、回滚仅使用完整备份，untouched 恢复同步回退章节/流水线/门控/机检且拒绝 `files` 覆盖正文；蓝图 P2 全部成功后才落盘；素材全量替换先校验后原子 staging 换位，DOCX 绕过流式解压限长（32M 字符 / 128M 字节）；bundle 解压校验清单/条目/总量，Zip 读取带上限；GitHub 市场响应流式字节上限；夜航 `maxChapter` 上限、异常/质量跳过分支补 `shouldPause` 与预算检查，陈旧 delta 按当前 `subjectHash` 重写；`ChapterStageService` 在模型调用前拒绝已归档章与非法阶段；`trace` 请求事件按 `kind=request` 定位并保留空内容重建；`scoreMachine` 的 R-W-10 分子排除标题；插件诊断 `lastError`/`permissions` 全路径脱敏；不可信素材标题转义支持缩进/Tab；去 AI 味受保护专名做边界相交校验；JSON 解析支持多起点对象、尾逗号与孤立反斜杠；EPUB 过滤 XML 非法控制字符并统一 OPF/NCX `bookId`。
- **规则与锚点口径修正（0.1.72）**：`R-C-11` 排除旁白“他低声说道”并支持四字姓名识别说话人；`R-C-07` 改为分句局部否定判定并去掉裸 `无/没/空`；`R-C-03` 仅属性/状态断言判相反眼漂移；`R-C-04` 等级单位与邻近绑定；`R-F-07` 识别 CRLF 连续空行；`R-L-11` 场景分隔重置且要求多个第三人称主语；`R-P-10` 情绪强度归一化方差；`R-P-11` 跳过视角描述词并按姓名/别称/第三人称代词句占比校验；`style-metrics`/`human-texture` 排除场景分隔符；`rulepack-runtime` 校验并合并 `exemptions`/`mutex`；锚点段落 diff 保留 CRLF/尾随空格且支持部分接受；规则包与 `lintText` 共享 `AI_PHRASES`/`SUMMARY_PHRASES`，CLI `lint` 初始化规则包，AI/总结短语扩展同步。
- **Provider 与流式解析（0.1.72）**：SSE 解析支持混合 CRLF/LF/CR 与跨 chunk 正确分帧；OpenAI Responses 累积多个 `output_text.done`/`reasoning done`；Provider 非 2xx 与权限 Broker 失败读取路径主动取消响应体。
- **流水线与持久化一致性加固（0.1.73）**：人工阶段入口 `suggest/review/worldPlan/semantic/finalize/syncLedger/check/humanPolish` 在模型调用前统一做 G-C/G-B 预检，蓝图生成前检查 G-C；`ChapterStageService` 构造支持 `contextTokens`，`scoreMachine` 补齐 `platform`/`genre`/`stylePack`/`styleTargets`；`submitStage` 拒绝已归档章与非法回退；P4 评审只在 P4 阶段重算机检并保存 review；`clearRevisionRounds` 同步删除 `.bak`，手工 `saveDraft` 清空轮次而 `revise` 保留累计，`restore`/`transition` 同步清理；`qualityReport` 逾期按 `nextChapterNo`；`archive` 恢复路径 upsert `archive_digest`；`nightrun` 循环入口与跳过 done 分支补 `shouldPause`/预算检查；`import` 标题截断 200、最多 2000 章、单章 5M 字符上限；`estimateTokens` 对 CJK 标点/全角符号按保守 token 计；store 迁移要求 v1..`SCHEMA_VERSION` 文件齐全且最终 `user_version` 达标；`anchor` 跨段重复引文按段距与原偏移就近重定位；`model-json` 空 `handoff` 进入结构化修复；`trace` 请求快照统一 canonical 序列化 hash。
- **规则、评分与领域口径细化（0.1.73）**：`R-C-11` 动作+说道说话人识别；`R-C-03` 相反眼直接属性绑定与年龄连接词扩展；`R-C-04` 同名能力按 owner 绑定；`R-C-06` 夜间跨午夜不误报倒退；`R-C-10` 禁忌关键词触发并抑制规则复述；`R-X-03` 排除水果苹果并补品牌上下文/名人列表；`R-X-06` 同句共现并排除保护法语境；`R-F-02` 补数字/十六进制实体；`R-F-10` 补书名号/尖括号/引号括号与中英括号混用；`R-F-12` 扩展不可见控制符；`R-L-12` 移除“做作”并加混淆对模式；标题后无空行时首段在规则/风格/人味统计中不再丢失；共享修辞标记排除“好像/画像/偶像”；`lintText` 共享括号/段落/扩展 HTML/控制符检查；规则包空词表显式禁用、扩展词表追加合并去重与 `wordLists` 标记、空词表不回退、`hasUnsafeRegexPattern` 覆盖嵌套量词/花括号量词/反向引用；`exemptions.allow` 与 `codes.exempt` 统一消费；PG-03 长段使用规则包 `paragraphMax`，PG-07 回退 `runtime.thresholds.minScore`；`countParagraphs` 剥离标题行，`scoreMachine` 消费规则包 `avgSentenceLen`/`repeatNgram`/`paragraphMax`。规则包仍为 `1.1.1`，67 码（26 blocking / 41 advisory）、15 门控、15 维 150 分不变。
- **Provider、Agent、SDK、导出与桌面边界（0.1.73）**：流式缺少结束标记且已有正文时抛 `INK_LLM_UNAVAILABLE`；2xx 非 JSON 响应包装为 `InkError`；`400/413/422` 上下文超限映射 `INK_LLM_CONTEXT_OVERFLOW`、`401/403` 映射 `INK_LLM_AUTH_FAILED`；流式请求收到非 SSE JSON 时回退解析；Anthropic 目录翻页保留原始查询并更新 `after_id`；目录缺缓存价回退本地价格、`effort.supported=false` 不推断支持思考、`mergeModelCatalog` 字段级补缓存价；SDK 运行时入口公开导出 `toolArgsPass`；`AgentRuntime` 执行 `maxCallsPerChapter` 上限、共享预算取 `min(shared, agent.maxTokens)`、dispatch 失败中止兄弟并发、保留业务 `InkError` 并将非 InkError 映射为 `INK_PLUGIN_CRASHED`；EPUB `dcterms:modified` 去除毫秒。桌面主进程在打包态移除 cwd 配置/插件候选并优先资源目录；插件压缩包校验声明大小并逐条流式累计 200MB 上限；`createKernel` 传入真实 secrets；项目创建/复制/示例/恢复拒绝落入插件安装目录；插件下载 `redirect: 'manual'` 最多 3 跳且逐跳校验 HTTPS/本地来源；插件安装串行队列、权限确认移到 staging 校验之后且失败恢复旧 approvals；关闭插件运行时异步等待 dispose（8s 兜底），`before-quit` 阻止一次并清理后再退出，devMode 切换等待旧内核关闭；轨迹回放超预算检查移到成功记账之前；`PathGuard.resolve` 对真实祖先/目标路径再次执行 glob 权限校验；`llmSave` 连续持久化让 `.bak` 同步当前 Key 并清理跨 Provider 旧 Key；CLI import 做正则安全校验与 20MB 大小限制。
- 任务书 digest：`sha256(briefTemplate + rulepackVersion + stylePack + projectSeed)`；提交时校验，不匹配 → `INK_BRIEF_STALE`。

### 8.5 正文 hash 完整性

- `WorkspaceService.verifyChapterHash()` 在 P4 评审、P5 修订、P6 检查、P7 账本同步、P8 定稿前重新计算磁盘正文 SHA256，并与 `chapter.content_hash` 比较；不一致直接抛 `INK_SCHEMA_DIGEST_MISMATCH`。
- `assertReviewFreshAndPassing()` 拒绝缺少 `subjectHash` 的评审，并校验当前正文 hash、评审通过与 P4/P5 门控；`assertP6Passed()` 比较实际正文 hash，不信任可能过期的 DB 投影；`assertP7Passed()` 校验 delta 文件与 P7 门控；`assertP8Finalized()` 校验 final 文件与 P8 门控；P9 归档仍会再次校验磁盘与索引。
- 正文变化时 `saveDraft` / `restoreRevision` 同步删除 `gate_result` 与 `machine_score`，并失效 summary / handoff / final；摘要/交接写入时绑定真实正文 hash。
- `idem_key` 的 caller 绑定 `projectId + stage + chapterNo + subjectHash`；同一 key 被不同章节/阶段复用时，冲突更新同步刷新 `caller`，避免把后续重放误判为 stale。

---

## 9. 数据层

### 9.1 双存储策略

| 层 | 载体 | 角色 | 写入者 |
| --- | --- | --- | --- |
| 真相层 | `chapters/chapter-NNN.md`、`outline/*.yaml`、`materials/manifest.json`（作者素材原文与摘要） | 人类可读、可 git、可外部编辑 | `WorkspaceService` 写路径 / 归档事务 |
| 索引层 | SQLite（`inkcube.db`） | 查询、聚合、并发、UI 数据源 | `WorkspaceService` / store 迁移 |
| 影子层 | `state/*.yaml` 镜像 | 便于外部工具与 diff 审阅 | 归档事务同步写出（非必需） |
| 轨迹层 | `run_event`（append-only） | 审计、回放、成本 | trace 服务（仅 insert） |

> 为什么不是"纯 YAML"（参考引擎做法）或"纯 DB"：纯 YAML 在 600 章时 `status` 需要扫描 1MB+ 文本（参考引擎自己披露过 p95 1.7s 的问题），纯 DB 则让作者失去可 git、可手改、可迁移的文本资产。**文件为真相 + DB 为索引**是长篇场景的最优折中。

开书素材固定为 `materials/manifest.json` + `materials/mat-NNN-<stem>.txt`：manifest 使用 `inkcube/materials@1`，记录 `id/name/kind/format/chars/tokens/digest/importedAt/preview/file`；正文保存归一化纯文本（docx 解包后同样落文本，不保存二进制）。`loadProjectMaterials()` 会校验 manifest 路径必须位于 `materials/`、文件摘要与清单一致，并按实际文本重算 `chars/tokens`；任一不一致返回 `INK_SCHEMA_DIGEST_MISMATCH`/`INK_PATH_OUT_OF_SCOPE`，不会把可疑内容注入提示词。

### 9.2 核心表（节选 DDL，完整版见 `migrations/0001_init.sql` + `0002_project_meta.sql`）

```sql
PRAGMA journal_mode=WAL;
PRAGMA foreign_keys=ON;
PRAGMA synchronous=NORMAL;

CREATE TABLE project (
  id            TEXT PRIMARY KEY,
  title         TEXT NOT NULL,
  genre         TEXT NOT NULL,              -- 12 类之一
  platform      TEXT NOT NULL,              -- fanqie|qidian|qimao|jinjiang|none
  style_pack    TEXT NOT NULL,              -- 开书一次性
  quotes        TEXT NOT NULL DEFAULT 'ascii',
  words_min     INTEGER NOT NULL,
  words_max     INTEGER NOT NULL,
  total_chapters INTEGER NOT NULL,
  min_score     INTEGER NOT NULL DEFAULT 120,
  budget_cents  INTEGER NOT NULL DEFAULT 3000,
  root_path     TEXT NOT NULL UNIQUE,
  created_at    TEXT NOT NULL,
  schema_version INTEGER NOT NULL DEFAULT 1,
  meta_json     TEXT NOT NULL DEFAULT '{}'  -- v2：作者/标签/故事定位/蓝图偏好
);

CREATE TABLE chapter (
  project_id  TEXT NOT NULL REFERENCES project(id) ON DELETE CASCADE,
  no          INTEGER NOT NULL,
  title       TEXT NOT NULL,
  status      TEXT NOT NULL,               -- idle|P0..P9|done
  word_count  INTEGER NOT NULL DEFAULT 0,
  score       INTEGER,
  content_hash TEXT,
  archived_at TEXT,
  PRIMARY KEY (project_id, no)
);

CREATE TABLE revision (                -- 每次正文写入的历史（不可变）
  id          TEXT PRIMARY KEY,
  project_id  TEXT NOT NULL,
  chapter_no  INTEGER NOT NULL,
  kind        TEXT NOT NULL,           -- draft|revise|patch|reopen|rollback
  content     TEXT NOT NULL,
  content_hash TEXT NOT NULL,
  parent_hash TEXT,
  created_at  TEXT NOT NULL,
  actor       TEXT NOT NULL            -- agent:reviewer|human:me|engine
);

CREATE TABLE gate_result (
  id          TEXT PRIMARY KEY,
  project_id  TEXT NOT NULL,
  chapter_no  INTEGER NOT NULL,
  stage       TEXT NOT NULL,
  rulepack_version TEXT NOT NULL,
  pass        INTEGER NOT NULL,
  blocking_json TEXT NOT NULL,         -- GateFinding[]
  advisory_json TEXT NOT NULL,
  evaluated_at TEXT NOT NULL
);

CREATE TABLE ledger_entity (          -- 人物/地点/势力/设定规则
  id TEXT PRIMARY KEY, project_id TEXT NOT NULL,
  kind TEXT NOT NULL, name TEXT NOT NULL,
  aliases_json TEXT, fields_json TEXT NOT NULL,
  locked_json TEXT,                   -- 锁定细节（不可漂移）
  first_chapter INTEGER, status TEXT,
  version INTEGER NOT NULL DEFAULT 1
);
CREATE UNIQUE INDEX ux_entity ON ledger_entity(project_id, kind, name);

CREATE TABLE ledger_foreshadow (
  id TEXT PRIMARY KEY, project_id TEXT NOT NULL,
  code TEXT NOT NULL,                 -- FS-001
  title TEXT NOT NULL, planted_chapter INTEGER NOT NULL,
  planned_payoff INTEGER, paid_chapter INTEGER,
  state TEXT NOT NULL,                -- planted|advanced|paid|abandoned
  weight INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE ledger_timeline (
  id TEXT PRIMARY KEY, project_id TEXT NOT NULL,
  seq INTEGER NOT NULL, story_time TEXT NOT NULL,   -- 故事内时间（可排序字符串）
  chapter_no INTEGER NOT NULL, summary TEXT NOT NULL,
  location TEXT, cast_json TEXT
);

CREATE TABLE run (
  id TEXT PRIMARY KEY, project_id TEXT, chapter_no INTEGER,
  agent_id TEXT NOT NULL, stage TEXT,
  model TEXT NOT NULL, status TEXT NOT NULL,        -- running|ok|failed|aborted
  started_at TEXT NOT NULL, ended_at TEXT,
  tokens_in INTEGER, tokens_out INTEGER, cache_hit_tokens INTEGER,
  cost_cents INTEGER, trace_id TEXT NOT NULL
);

CREATE TABLE run_event (              -- append-only，绝不 UPDATE/DELETE
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id TEXT NOT NULL REFERENCES run(id) ON DELETE CASCADE,
  trace_id TEXT NOT NULL,
  at TEXT NOT NULL,
  kind TEXT NOT NULL,                 -- system|user|assistant|reasoning|tool|inject|gate|tx|error
  payload_json TEXT NOT NULL,
  payload_bytes INTEGER NOT NULL
);
CREATE INDEX ix_event_run ON run_event(run_id, seq);

CREATE TABLE artifact (
  id TEXT PRIMARY KEY, project_id TEXT NOT NULL, chapter_no INTEGER,
  kind TEXT NOT NULL,                 -- plan_world|plan_chapter|draft|review|check|final|summary|handoff
  path TEXT, content_hash TEXT NOT NULL,
  json TEXT, created_at TEXT NOT NULL
);

CREATE TABLE journal (                -- 事务审计投影（真相见 journal.jsonl）
  txid TEXT PRIMARY KEY, project_id TEXT NOT NULL,
  kind TEXT NOT NULL, state TEXT NOT NULL,   -- pending|committed|rolled_back
  manifest_json TEXT NOT NULL, at TEXT NOT NULL, note TEXT
);

CREATE TABLE plugin (
  id TEXT NOT NULL, version TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1, kind_json TEXT,
  permissions_json TEXT, installed_at TEXT, source TEXT,
  status TEXT NOT NULL DEFAULT 'active',  -- active|disabled|failed
  last_error TEXT, PRIMARY KEY (id, version)
);

CREATE TABLE plugin_audit (            -- 跨权限调用审计（保留 30 天）
  id TEXT PRIMARY KEY, plugin_id TEXT NOT NULL,
  scope TEXT NOT NULL, target TEXT,
  result TEXT NOT NULL,                 -- allowed|denied|error
  at TEXT NOT NULL
);
CREATE INDEX ix_audit_plugin_at ON plugin_audit(plugin_id, at);

CREATE TABLE cost_ledger (
  id TEXT PRIMARY KEY, project_id TEXT, day TEXT NOT NULL,
  agent_id TEXT, model TEXT,
  tokens_in INTEGER NOT NULL, tokens_out INTEGER NOT NULL,
  cache_hit_tokens INTEGER NOT NULL, cost_cents INTEGER NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE model_capability (        -- 保留表；当前探测结果写 userData/model-capabilities.json
  model_id TEXT PRIMARY KEY, context_len INTEGER, max_output INTEGER,
  supports_tools INTEGER, supports_json INTEGER, supports_thinking INTEGER,
  price_in_cents_per_mtok INTEGER, price_out_cents_per_mtok INTEGER,
  probed_at TEXT NOT NULL
);

CREATE TABLE machine_score (           -- 机检覆盖模型自评的证据
  id TEXT PRIMARY KEY, project_id TEXT NOT NULL, chapter_no INTEGER NOT NULL,
  dimension TEXT NOT NULL,             -- R-W-01..15（机检 08/10/13/14/15）
  max INTEGER NOT NULL, deduction INTEGER NOT NULL, effective INTEGER NOT NULL,
  hits_json TEXT NOT NULL
);

-- 以下 5 张账本表与《规则书》§14 的 8 账本一一对应（此处只节选关键列，其余同 ledger_entity 的项目/章节/evidence 前缀）
CREATE TABLE ledger_faction (          -- 账本 4 势力关系
  id TEXT PRIMARY KEY, project_id TEXT NOT NULL, chapter_no INTEGER NOT NULL,
  a TEXT NOT NULL, b TEXT NOT NULL, relation TEXT NOT NULL, since INTEGER NOT NULL,
  evidence TEXT
);
CREATE TABLE ledger_power (            -- 账本 5 能力体系
  id TEXT PRIMARY KEY, project_id TEXT NOT NULL, chapter_no INTEGER NOT NULL,
  owner TEXT NOT NULL, name TEXT NOT NULL, level TEXT, cost TEXT, limits TEXT,
  evidence TEXT
);
CREATE TABLE ledger_item (             -- 账本 6 物品
  id TEXT PRIMARY KEY, project_id TEXT NOT NULL, chapter_no INTEGER NOT NULL,
  name TEXT NOT NULL, owner TEXT, state TEXT NOT NULL,   -- holding | destroyed | transferred | missing
  evidence TEXT
);
CREATE TABLE ledger_address (          -- 账本 7 称谓
  id TEXT PRIMARY KEY, project_id TEXT NOT NULL, chapter_no INTEGER NOT NULL,
  from_entity TEXT NOT NULL, to_entity TEXT NOT NULL, term TEXT NOT NULL, context TEXT,
  evidence TEXT
);
CREATE TABLE ledger_taboo (            -- 账本 8 禁忌（人工/P1 维护，非 P7 生成）
  id TEXT PRIMARY KEY, project_id TEXT NOT NULL, scope TEXT NOT NULL,
  rule TEXT NOT NULL, penalty TEXT
);

CREATE TABLE plugin_state (            -- 插件自有 KV（权限 db.write 的唯一合法目标表）
  plugin_id TEXT NOT NULL, project_id TEXT, key TEXT NOT NULL, value_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL, PRIMARY KEY (plugin_id, project_id, key)
);
CREATE TABLE ui_registry (             -- UI 贡献点注册表（§11.2）
  id TEXT PRIMARY KEY, plugin_id TEXT NOT NULL, slot TEXT NOT NULL,
  payload_json TEXT NOT NULL, enabled INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE idem_key (                -- IPC/提交去重（保留 10 分钟，§11.1、FR-PIPE-03）
  key TEXT PRIMARY KEY, caller TEXT NOT NULL, result_json TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX ix_idem_created ON idem_key(created_at);

CREATE TABLE pipeline_state (          -- `status` 物化投影（NFR-PERF-03：p95 ≤ 20ms，不扫正文）
  project_id TEXT NOT NULL, chapter_no INTEGER NOT NULL,
  stage TEXT NOT NULL, score INTEGER, blocking_count INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL, PRIMARY KEY (project_id, chapter_no)
);
CREATE INDEX ix_pstate_stage ON pipeline_state(project_id, stage);

CREATE TABLE archive_digest (          -- 归档幂等（§8.4）
  project_id TEXT NOT NULL, chapter_no INTEGER NOT NULL,
  content_hash TEXT NOT NULL, txid TEXT NOT NULL, created_at TEXT NOT NULL,
  PRIMARY KEY (project_id, chapter_no, content_hash)
);
```

> **表集合闭合（26 张）**：上列 DDL 既覆盖《规则书》§14 的全部 **8 张账本表**（`ledger_entity` / `_foreshadow` / `_timeline` / `_faction` / `_power` / `_item` / `_address` / `_taboo`），也补全了正文引用但原先遗漏 DDL 的 6 张运行表（`plugin_state` / `ui_registry` / `idem_key` / `pipeline_state` / `plugin_audit` / `archive_digest`）。校验方式：`pnpm check:schema` 在 SQLite 内存库执行全部迁移，断言 **26 张表 + 5 个显式索引**（`ux_entity`、`ix_event_run`、`ix_idem_created`、`ix_pstate_stage`、`ix_audit_plugin_at`）与 8 张账本表。与 §14 表逐名对应；`ledger_taboo` 由**人工/P1** 维护，其余 7 张由 **P7** 写入。
>
> **迁移拆分**：实际 DDL 在 `migrations/0001_init.sql` 与 `0002_project_meta.sql` 两个文件中；`project.meta_json` 由 0002 追加。全局 schema 版本由 SQLite `PRAGMA user_version` 表示（当前 **2**）；`project.schema_version` 是单项目数据版本（新建项目写 1），两者不要混用。
>
> **保留表**：`plugin`、`plugin_audit`、`plugin_state`、`ui_registry`、`model_capability` 在 0.1.31 只建表，尚未被运行时写入。插件启停/授权走 `<userData>/plugins.json` / `plugin-approvals.json`，生命周期审计走 `plugin-audit.jsonl`，UI 贡献点走内存 `ContributionRegistry`，模型能力快照走 `model-capabilities.json`。

> **journal 双载体**：`journal.jsonl` 是崩溃恢复的 fsync 顺序日志（append-only 事务真相）；`journal` 表是其事务审计投影（查询/报表用，可从文件重建）。启动恢复以文件为准；恢复完成后与表对账，不一致时以文件为准并追加 `error` 审计事件。

### 9.3 迁移与版本

- `PRAGMA user_version` + `migrations/NNNN_*.sql` 顺序执行，失败即整事务回滚；DDL 与 `user_version` 同事务。
- `user_version` 大于代码支持 → 拒绝启动并提示升级应用（`INK_SCHEMA_TOO_NEW`），**绝不静默降级写**。
- 当前迁移只有 forward-only 的 `0001` / `0002`，没有 `down.sql`；回滚依赖项目备份与 `.inkproject`，CI 只做 up 迁移与 schema 断言。
- 备份：启动时 `backupIfDue` 用 `VACUUM INTO <backupDirectory 或项目根/backups>/inkcube-<timestamp>-<project>-<random>.db`，每个项目每天最多一次，保留 **max(7, backupRetention)**；设置页手动备份按 `backupRetention`（默认 5）。共享备份目录按项目 label 只轮转本项目。

---

## 10. YAML 配置层总览（YAML 是 InkCube 的一等公民）

| 文件 | 用途 | 校验 | 覆盖顺序 |
| --- | --- | --- | --- |
| `settings.json` / `llm.json` | 桌面实际设置与模型配置 | 主进程归一化 + zod | 设置页读写，`.bak` 回退 |
| `model-capabilities.json` | 实时模型目录快照 | JSON + provider/baseUrl/auth 指纹 | 探测写入，旧快照拒绝复用 |
| `config/models.yaml` | 模型能力与角色映射（可选） | `packages/kernel/src/models.ts` schema | 用户可覆盖示例值 |
| `inkcube.yml` / `inkcube.patch.yml` / `profiles/*.yml` | 内核 YAML 组合根与 profile | `packages/kernel/src/config.ts` zod schema | 仅内核测试/嵌入宿主使用；桌面启动未加载 |
| `plugin.yaml` | 插件清单 | `packages/kernel/src/manifest.ts` zod schema | — |
| `agents/*.yaml` | 8 个智能体定义 | `schemas/agent.json` 契约 + 运行时字段校验 | 同名插件可覆盖 |
| `briefs/P*.yaml` | 阶段任务书模板 | `schemas/brief.json` + `check:contract` | 可被项目/插件覆盖（当前未实现 briefsOverrides） |
| `rulepacks/*.yaml` | 规则包（词表/阈值/正则/豁免） | 运行时 loader + 完整性断言 + `check:contract` | 主包 + 平台扩展在 `detectAll`/`lintText` 生效 |
| `styles/*.yaml` | 风格包（定性文风说明 + 参考指标） | `schemas/style.json` | 项目一次性选择 |
| `pipelines/*.yaml` / `gates/*.yaml` | 阶段/门控编排 | 规划中 | 当前未实现，P0–P9 与 PG-01…15 固定在代码中 |

**规则包编译期断言**（规范共 7 条，完整定义见《规则书》§9.2；不通过拒绝加载并返回 `INK_RULEPACK_INVALID`）。**0.1.33 实现覆盖 / 0.1.56 扩展 / 0.1.63 补齐**：15 维 / 150 分、67 码、26 blocking / 41 advisory、6 组数量；`check:contract` 额外校验 YAML 与 `RULE_CODES` 对齐、每条码有 guidance/consumer、owner/exempt、`scores.R-W-08` 目标、规则包版本，以及 8 个风格包的 schema/id/指标/guidance 完整性，并实际调用运行时 loader 验证内置规则包；运行时 loader 校验 `extends`、词表长度/零宽字符/前后空白/NFC/重复、阈值区间与 `avgSentenceLen.min ≤ max`、正则编译与安全压测、owner 唯一性、`exemptions`/`mutex` 引用完整性与 severity 只升不降（降级需显式 `downgrade: true`），并把词表、阈值、`scores` 与 `codes` 严重度接入 `detectAll`/`lintText`/`scoreMachine`。运行时断言清单：

1. 15 维权重合计 == 150（`assertRulepackIntegrity`）；
2. 每个规则码只有一个 owner（主包声明 + 扩展冲突拒绝）；
3. `exemptions.allow` / `mutex` 引用的码必须存在且 mutex 不得自引用；
4. 阈值在合法区间；正则必须可编译、无嵌套量词且 1000 字符压测 < 5ms；
5. 词表条目唯一、长度上限 64 字符、无零宽字符、无前后空白且 UTF-8 NFC；
6. severity 只升不降，blocking 降级必须显式 `downgrade: true`。

---

## 11. IPC 与 UI 插件机制

### 11.1 类型化 RPC（preload 白名单）

`packages/contract/src/index.ts` 的 `InkBridge` 是唯一契约源，main / preload / renderer / CLI / 插件共享。当前桥按域分组：

```text
app · runtime · model · sync · project · style · chapter · quality · outline
blueprint · worldbook · trace · fs · materials · import · export · cost · settings
pipeline · run · events · plugins · nightRun · checkpoint · secrets · llm
data · search
```

- 写方法按需携带 `idemKey`；`pipeline.submit` 的 caller 绑定 `projectId + stage + chapterNo + subjectHash`，去重表保留 10 分钟。
- 参数在**主进程入口处**用 zod 校验（`INK_IPC_INVALID`），renderer 侧校验只用于体验优化。
- preload 只暴露 `window.ink`，不暴露 `ipcRenderer` 本体；`contextIsolation: true`、`sandbox: true`、`nodeIntegration: false`、`webSecurity: true`。
- IPC 通道集中在 `IPC_CHANNELS`；类型化事件包括 `ink:model:activity`、`ink:pipeline:progress`、`ink:data:changed`、`ink:runtime:*` 与章节/蓝图/夜航进度。
- 开书素材（0.1.50）走 `materials.inspect` / `save` / `list` / `discard` 四个通道：渲染进程用 `<input type=file>` 或拖拽把 `Uint8Array` 交给主进程，主进程解析后只在内存缓存正文并返回 `token + 元数据`；项目创建后 `save` 才把归一化文本写入 `materials/`。`save(projectId, files, replace)` 的 `replace=true` 供开书向导全量替换，删除素材后重试不会残留旧文件。
- 插件工具（0.1.51）走 `plugins.invokeTool`：请求 `{ name, args?, projectId?, chapterNo? }`，主进程校验通道参数、工具存在、插件来源为 `builtin` 或官方仓库升级版、参数 ≤5MB、`projectId` 存在与工具 `validate` 后才调用 handler；返回 `PluginToolResponse`。`projectId` 只用于上下文与存在性校验，不自动读取章节正文；工具自己决定是否读取文本或使用 `args`。

### 11.2 UI 贡献点（渲染侧"一切皆插件"）

```ts
// 当前 UI 插件只注册声明式元数据，不执行第三方组件代码
ctx.registerUi('stage.views', {
  id: 'chapter-cards',
  title: '章节卡',
  description: '只读章节卡视图',
  data: { panel: 'chapter-cards' },
})
```

- 贡献点注册后由主进程内存 `ContributionRegistry` 经 `PluginUiContribution` 暴露给渲染层（`ui_registry` 表当前只建表未写入）；禁用插件 → 移除贡献点、按项目 `stylePack` 过滤、清理主题令牌，不刷新整页。
- 渲染层不执行插件提供的 ESM/Vue 组件；`editor.provider` 目前只提供纯文本回退（见 `docs/deviations.md` #2）。
- 官方内置插件的 `stage.views` 页面可由宿主组件通过 `plugins.invokeTool` 调用插件工具，例如「文风雷达」读取本章后运行 `prose.radar` 做本地体检、「修订罗盘」读取历史修订与当前正文后运行 `revision.impact` 做只读对比；页面仍由宿主实现，插件无法注入任意组件或样式。
- **第三方 UI 隔离**：当前不执行第三方 UI 组件，也不存在 `inkcube-plugin://` / iframe 运行时；插件只能注册声明式元数据。未来若执行第三方组件，再引入独立源与 `postMessage` 白名单。
- 主题令牌通过 CSS Variables 下发；渲染层只接受 `--ink-*` 键并拒绝 `url()` / `@import` / 块边界。`ink-ui/no-hardcoded-color` 是文档中的目标 lint 规则，当前未实现。

---

## 12. 安全模型

### 12.1 威胁模型

| # | 威胁 | 载体 | 缓解 |
| --- | --- | --- | --- |
| T1 | 恶意插件窃取书稿/密钥 | 第三方插件 | 权限清单 + 子进程 + 密钥不出主进程（`ctx.secrets` 只返回句柄）；原生模块仍可绕过，见 §12.2 |
| T2 | 插件供应链投毒 | GitHub topic / Release / 自定义索引 | 发现仓库与 `inkplugin.json.repository` 绑定；归档 SHA256 + 入口/包 checksum + 清单字节摘要 + 可选 ed25519 验签 + 本地 keyId 钉住；签名载荷仅排除 `signature` 自身，覆盖 `publicKey`/`keyId`/`checksum`/`packageChecksum`；官方 owner 标记需由安装流程验证 `verifiedOfficial`，渲染进程工具桥不信任清单自报 repository；未签名安装包仍依赖人工可信 |
| T3 | Prompt 注入（书稿/网页内容劫持智能体） | 导入文本、`web.research` 结果 | 0.1.33 起 `ContextBlock.trust='untrusted'` 会包装边界标记并写入 `context_meta`，Agent 工具结果同样标记并转义伪造边界/标题标记；导入文本转为正文后仍按作者稿件处理，高风险工具人工确认仍是目标项 |
| T4 | 路径逃逸 | 插件传 `../../` | `PathGuard`：规范化/realpath 后必须落在配置的 `projectRoot` 内（当前为 userData），否则 `INK_PATH_OUT_OF_SCOPE` |
| T5 | 渲染进程被 XSS 提权 | 插件 UI、Markdown 渲染 | `sandbox` / `contextIsolation`、不执行第三方 UI 组件、Markdown 走 sanitize；0.1.30 起生产构建注入 CSP（`script-src 'self' file:`、`connect-src 'self'`、`object-src 'none'`），开发态不注入以保留 HMR |
| T6 | 数据库损坏/半写 | 崩溃、并发 | WAL + 单写者 + 事务 + 七步归档 + journal 恢复 |
| T7 | 成本滥用 | 插件无限调用 | 主进程 `CostService` 硬预算 + 每 agent token 上限 + 夜航独立预算；插件 `llm` 权限当前未提供代理 |
| T8 | 隐私外泄 | 遥测 | 默认 **零遥测**；当前未接入崩溃上报，诊断包需用户手动生成 |

### 12.2 权限模型（能力令牌）

```ts
type Scope =
  | `fs:read:${string}` | 'fs:write'
  | `net:${string}`                                  // 域名白名单
  | `db:read:${string}` | `db:write:${string}`
  | 'llm:invoke' | `llm:budget:${number}`
  | 'pipeline:write' | 'ui:inject' | 'secrets:read'
```

- **命名对应**：`plugin.yaml` 的 `permissions` 用点号键（`fs.read`/`fs.write`/`net`/`db.read`/`db.write`/`llm`/`ui.slots`/`secrets`，权威定义见规则书 §12.2），加载时由装载器编译成上表的冒号式 `Scope` 令牌（`fs:write`、`net:api.deepseek.com` 等）。两套写法是**同一语义的两种表示**：清单侧点号、运行时令牌冒号，转换只发生在装载边界。
- 插件运行时通过**能力代理对象**访问资源：`ctx.fs`（白名单 glob）、`ctx.net.fetchText`（域名白名单）、`ctx.secrets.get`（只返回 `{ref, redacted}` 句柄）。`db` / `llm` 权限已在清单 schema 与权限编译中预留，但 SDK 当前没有暴露对应代理。
- **0.1.50 安全边界**：子进程没有启用 Node `--experimental-permission`，也没有拦截 `import('node:fs')` / 原生 `fetch`；恶意插件仍可绕过 `ctx` 直接访问系统。桌面 `PermissionBroker` 的 `$project` 当前解析为 Electron `userData`，不是当前书目录；按书作用域尚未实现。`$plugin/**` 已绑定到**当前插件自己的安装目录**，不再与 `$project/**` 跨根匹配；`PermissionSet.scopes` 冻结，`ctx.manifest` 与 `ctx.permissions` 也深冻结，插件不能通过修改清单或权限数组自我提权。`ctx.net` 的 `secretRef` 由宿主读取密钥并代填请求头，插件只拿到响应，密钥读取单独审计。已安装插件启动时对比权限 key、清单字节摘要与签名 keyId，任一变化都会拒绝装载。GitHub 市场还会校验发现仓库、`inkplugin.json.repository` 与包内清单一致，跨仓库同名 id 不能接管升级。安装前必须把插件视为可执行代码，只安装可信来源。`trust.signature` 为可选 ed25519 验签，未签名插件仍依赖 Release SHA256、包摘要与本地审批记录。
- **0.1.71 插件与密钥安全加固**：`PathGuard` 在缺少显式 `pluginRoot` 时拒绝 `$plugin` 路径；`fs.write` 拒绝否定 glob 与首段可匹配 `chapters`/`ledger` 的模式；清单签名载荷仅排除 `trust.signature`，将 `checksum`/`packageChecksum`/`publicKey`/`keyId` 纳入签名；渲染进程工具桥只信任内置插件或安装记录 `verifiedOfficial: true` 的官方仓库升级版；加密文件 keychain 支持 `.bak` 回退与原子持久化，坏主文件不会覆盖健康备份；沙箱先构造 `PermissionBroker` 再 fork，`waitForReady` 失败即 kill 子进程，插件重载使用 cache-bust 导入。
- **0.1.71 数据一致性与预算边界**：`NightChapterPipeline` 拒绝已归档章；`NightRunService` 跳过中间已归档章并在结算后复核预算；预算耗尽、取消、人工闸门等整轮硬停止异常不被修复 catch 或 `onError=skip` 吞掉；P6 豁免/复核通过后 `assertP6Passed` 以最新 P6 `gate_result` 为准；`archive` 幂等分支校验章节 `done` 与全部归档文件一致，必要时走完整事务并 upsert digest；项目锁陈旧认领改为原子改名；`AgentRuntime` 响应后复核预算、共享显式预算并转义工具结果边界。
- **0.1.71 沙箱与执行加固**：沙箱宿主先构造 `PermissionBroker` 再 fork，`waitForReady` 失败立即 kill 子进程；日志按 level 分发，init 下发可用密钥列表；插件模块导入支持 cache-bust 与热重载；工具注册表执行 `validate` 并保证旧 disposer 不误删同名新工具。`ctx.fs` 继续做 realpath/glob 双重校验；`ctx.net.fetchText` 默认 15s 超时、4MB 响应上限，并在流式读取阶段累计字节数，且使用 `redirect: 'manual'` 拒绝白名单域名跳转到内网。Provider 非 2xx 响应会先取消 body 再抛错。`fatal` / `error` / 非法 IPC 会 kill 子进程，避免失败插件留下 interval/socket；卸载时即使 runtime dispose 超时，也会按 `pluginId` 回收贡献点。
- **0.1.72 安全边界与校验收紧**：写保护拒绝 `!` 否定/extglob、首段通配/花括号拆段，`PathGuard.resolve` 对真实路径再次封锁 `chapters`/`ledger`；清单入口 containment 按真实路径校验并拒绝符号链接入口/`plugin.yaml`；`EncryptedFileKeychain` 持久化前验证主文件可解密、仅在健康时滚动 `.bak`，`set/delete` 失败回滚与内存一致；沙箱子进程 `SIGKILL` 强杀、runner 强制退出；`tools`/`agent`/kernel runtime/沙箱工具参数校验统一严格 `=== true`（SDK 新增 `toolArgsPass`）；桌面内部导航与 `file:` 兜底页精确比较协议/host/路径，导入路径对不存在目标逐段 realpath 防符号链接逃逸；桌面备份目录允许列表与重启授权、下载流式上限/总超时、回放失败 usage 记账/输入成本预算/取消接线/`maxChapter`、`limitForModel` 应用 `modelOverrides`、`llmSave` 回滚 `.bak`、导入正则防 ReDoS；CLI `lint` 初始化规则包并传递 reviewer 独立价格；`ink-gatepack-webnovel` 附加词按转义长度截断并重新 seal。
- **0.1.73 供应链、插件运行时与密钥备份加固**：打包态移除 `cwd` 的模型配置/内置市场/插件路径/SDK 源码候选，优先 `resourcesPath`；插件归档校验声明大小并按条目流式累计上限（200MB）；`createKernel` 使用真实 `SecretService`；项目创建/复制/示例/恢复拒绝目标落入插件安装目录；插件下载手动处理重定向（最多 3 跳，每跳校验 HTTPS 或本地白名单地址）；插件安装串行化，权限审批移至 staging 校验之后并失败恢复旧 approvals；`closePluginRuntime` 异步等待 dispose（8s 兜底），`before-quit` 阻止一次并清理后再退出，设置页 devMode 切换等待旧内核关闭；轨迹回放超预算检查前移到成功 `traceFinish`/`recordCost` 之前；`PathGuard.resolve` 对真实祖先/目标路径再次执行 glob 权限校验；桌面 `llmSave` 连续持久化两次同时滚动 `.bak`，避免主文件损坏回退时把旧 Provider 密钥发往新端点，并清理跨 Provider 旧 legacy 密钥。
- 权限升级 = 重新授权；降级 = 自动生效。
- 审计：`PermissionBroker` 对 `ctx.fs/net/secrets` 调用记录到注入的 audit sink；桌面当前以 `plugin-audit.jsonl` 记录生命周期事件，未把每条权限调用写入 `plugin_audit` 表。

### 12.3 密钥

- 优先存 `safeStorage`（macOS Keychain / Windows DPAPI / Linux libsecret）；不可用时回退进程内存（不落盘），也支持环境变量注入；DB 只存 `keyRef`。
- 主进程 `ctx.secrets.get(ref)` 只在 `llm` provider 内部可用；插件无法读取明文。
- 日志与轨迹**永不**记录 Authorization 头；导出诊断包前做密钥与路径脱敏扫描。

---

## 13. 可观测性

### 13.1 轨迹不变量（必须有测试）

> **INV-TRACE**：任何一次发往模型的请求，必须能仅从 `run_event` 重建，且重建结果与原始请求逐字段相等（除时间戳与随机 id）。

实现要点：
- `event.kind='inject'` 记录每次上下文注入（brief 片段、摘要、账本切片、工具结果），带 `source` 与 `hash`；
- `event.kind='assistant'` 记录 content 与 `reasoning_content`（分开存）；
- `event.kind='tool'` 记录 name / args / result / 耗时 / 截断标记；
- `event.kind='gate'` 记录 rulepackVersion 与完整 finding 列表（回放时可复算）；
- `event.kind='tx'` 记录 txid 与 manifest 摘要。

### 13.2 回放与分叉

- **回放**：重建 messages → 可选 `modelOverride` → 执行 → 产生新 run。当前 `run` 表没有 `parent_run_id` 列，父子关系未持久化。回放/分叉与普通生成共用项目/单章/每日预算硬闸与 `GlobalCostPool` 预占，调用成功后成本写入 `cost_ledger`。
- **分叉**：从第 N 个事件截断并重放，产生新 run；当前轨迹台按 run 平铺展示，未形成缩进分支树。
- **成本归因**：`run` / `cost_ledger` 可聚合到章、书、日；卷级汇总与“每 1000 字成本”尚未实现。
- **详情契约**：`trace.detail` 返回 `run` 聚合（耗时、token、缓存、成本）、`request`（完整消息、模型/purpose、temperature、maxOutputTokens、stream、context_meta、requestHash）、`response`（文本、推理、finishReason、usage、错误、responseHash）与原始 `events`。轨迹台不得只展示摘要而隐藏真实请求/响应。

### 13.3 日志与诊断包

- 桌面主进程日志写入 `<userData>/logs/inkcube.log`（JSON Lines，单文件 2MB，保留 3 份轮转），级别由 `settings.json` 的 `logLevel` 控制（`debug` / `info` / `warn` / `error`），设置保存后立即生效。
- 日志只记录阶段、插件、更新、IPC 错误码等运行元数据，不记录正文与密钥；启动、恢复、托盘、插件运行时与更新检查都会留下可追溯记录。
- `packages/kernel` 的 pino logger 仍输出到 stdout，供嵌入式宿主/CLI 使用；桌面常驻日志以主进程文件日志为准。
- 诊断包 `inkcube-diagnostic-<ts>.zip`：`diagnostic.json`（版本、插件清单、系统信息、DB `PRAGMA integrity_check`、表行数、最近 500 条事件元数据、日志行数与字节数）与 `logs.txt`（最近 500 行运行日志）。**不含正文/密钥/绝对路径**；日志中的 userData、项目根、API Key 与 Bearer 令牌在打包前脱敏。当前没有配置 dump 与“附加失败章节”勾选，正文片段需用户另行提供。

---

## 14. 性能与容量

> **口径声明**：本表是**设计预算**（实现必须达到或更好）。对外承诺的验收门槛以《需求书》§4.1 `NFR-PERF-01..08` 为**唯一权威**；本表与之逐项对齐，若出现更严的预算值（如归档事务 400ms vs NFR 800ms），按**更严者**实现，但验收以 NFR 为准。

| 指标 | 目标（设计预算） | 对应 NFR | 手段 |
| --- | --- | --- | --- |
| 冷启动到书架可交互 | ≤ 1.5s（中端机，不含模型探测） | NFR-PERF-01 | 主进程懒加载插件；renderer 只加载首屏路由；DB 连接延迟打开 |
| 书架 50 项目 | 首屏渲染 ≤ 300ms | — | 聚合查询 + 索引 |
| 600 章项目 `status` | p95 ≤ 20ms | NFR-PERF-03 | `pipeline_state` 物化投影表 + 覆盖索引，不扫正文 |
| 打开 600 章项目并渲染质量表 | ≤ 400ms | NFR-PERF-02 | 虚拟滚动 + 分页聚合 |
| 章卡表 1000 行 | 滚动 60fps | — | 虚拟滚动 + 行高固定 |
| 门控求值（单章 67 码） | p95 ≤ 50ms | NFR-PERF-04 | 纯函数 + 预编译正则 |
| 单章 P3 生成（3000 字） | ≤ 90s（低延迟档） | — | 流式 + 稳定前缀（cache 命中） |
| 归档事务（含 readback） | ≤ 800ms（更严预算 400ms @600 章） | NFR-PERF-06 | 只写变更集；账本增量 delta |
| run_event 体积 | 600 章 ≈ 120–200MB | — | payload 压缩（zstd）+ 90 天热/冷分层 |
| 内存（空载 / 峰值常驻） | 空载 ≤ 380MB；峰值 ≤ 700MB | NFR-PERF-08 | 事件流不常驻；图表按需加载 |

**容量上限（v1 声明）**：单项目 ≤ 2000 章 / ≤ 2000 万字；单章 ≤ 60000 字；插件 ≤ 200 个为规划目标（当前未做数量上限）；账本实体 ≤ 20000。

---

## 15. 打包、发布与更新

- `electron-builder`：NSIS（Win）、DMG（mac，当前 CI 为 ad-hoc 签名）、AppImage + deb（Linux）。
- 发布：CI 在 `v*` tag 构建安装包并创建 GitHub Release，附 `SHA256SUMS.txt`、`latest*.yml` 与 blockmap；Windows NSIS 与 Linux AppImage 已接入自动更新，macOS 因签名/双架构元数据暂缓（见 `docs/deviations.md` #8）。
- 自动更新：`electron-updater` 在应用启动 15s 后检查 GitHub Releases（设置页 `autoCheckUpdates` 可关闭，手动检查不受影响）；主进程维护单一 `UpdateState`（`idle/checking/available/not-available/unsupported/downloading/downloaded/scheduled/error`）并通过 `ink:app:update-state-changed` 推送 `{state, open}`，渲染进程 Pinia `update` store 驱动全局应用内“更新中心”弹框与设置页“应用更新”面板，**不再使用原生 `dialog.showMessageBox` 承载更新提示**。检查结果返回当前/最新版本、Release 标题/日期/官方链接、Markdown 正文与资产清单；新增 `ink:app:update-state`（快照）、`ink:app:update-download`（开始下载）、`ink:app:update-install`（`now` / `quit`，IPC zod 白名单）通道。
- 更新元数据：主进程请求 GitHub Releases API（`https://api.github.com/repos/ThzxxArt/InkCube/releases/latest`，6s 超时、768KB 上限、仅官方端点附带 `INKCUBE_GITHUB_TOKEN`）；`parseReleasePayload()` 校验 tag/日期/官方链接并将资产按 Windows/macOS/Linux/元数据分类，draft 与非法结构返回 null；正文优先读取 Markdown `body`，缺失时兼容 `body_html`。API 被限流/不可用时回退 `electron-updater` 的 `UpdateInfo`（版本、发布日期、releaseNotes、files）；`releaseNotes` 可能是 `releases.atom` 的 HTML 正文，`notesFromUpdateInfo()` 保留 HTML 并在 fullChangelog 数组场景拼接 `<h3>` 而不混入 Markdown 标题。`INKCUBE_UPDATE_FEED_URL` 仅允许 HTTPS 或 localhost/127.0.0.1 HTTP 且不带用户凭据，用于测试/镜像，非法值回退官方 API。打包态受支持平台（Windows NSIS / Linux AppImage）经 `autoUpdater.checkForUpdates()` 判断可用性；dev、macOS、deb 等非自动更新环境在手动/托盘检查时仍可读取 Release 说明并返回 `canAutoUpdate: false` 引导手动下载。自动/冒烟/关闭开关（`INKCUBE_DISABLE_AUTO_UPDATE=1`）不联网；发现新版本自动检查仅首次弹窗，手动与托盘始终打开更新中心。
- 更新下载与安装：`autoUpdater.autoDownload=false`，`downloadUpdate` 后以 `download-progress` 写进度（百分比/已传/总量/速度）并更新任务栏进度；`update-downloaded` 进入 `downloaded` 并提示安装；仍有生成/夜航任务时 UI 禁用“立即重启安装”且主进程 `appUpdateInstall` 拒绝 `now`（只允许退出时安装），`quit` 安排退出时安装，`now` 设 `isQuitting` 后 `quitAndInstall()`。下载/检查错误统一进入 `error` 状态并在更新中心展示，可重试或打开发布页。
- Release Notes 双模式安全渲染（0.1.68）：渲染进程 `utils/release-notes.ts` 识别 Markdown 与 GitHub Atom/`electron-updater` 返回的 HTML；Markdown 走原有受控解析，HTML 走 `utils/release-notes-html.ts` 白名单解析器（标题/引用/列表/任务项/表格/代码块/行内格式/链接/图片说明/分隔线，丢弃 script/style/iframe/svg 等内容标签、忽略事件与未知属性、实体解码后统一转义、危险协议拒绝、远端图片仅显示文字）；`UpdateCenterModal` 只渲染该受控 HTML，设置页摘要从 HTML 提取纯文本，点击链接统一经 `app.openReleasePage` 打开发布页，不产生外部导航。
- 托盘 / 设置 / 自动检查：托盘“检查更新…”先显示主窗口再触发 `checkForUpdates('tray')` 并打开更新中心；设置页“应用更新”面板与全局弹框共享 Pinia store，`autoCheckUpdates` 开关随设置保存；原生成/夜航任务锁与安装安全规则保持不变。开发态、冒烟/自动化环境与 `INKCUBE_DISABLE_AUTO_UPDATE=1` 跳过自动联网检查。
- 窗口关闭：主窗口关闭默认隐藏到系统托盘，应用与后台任务继续运行；托盘菜单“退出 InkCube”或 `app.quit()` 才真正结束进程。托盘不可用的环境退回普通关闭。
- 主进程单实例锁 + 版本迁移守卫：打开项目库时按 `PRAGMA user_version` 执行迁移；迁移失败关闭句柄并报错，schema 过新时拒绝打开（`INK_SCHEMA_TOO_NEW`）。迁移 forward-only，回退依赖备份/`.inkproject`。
- 内置插件通过 `extraResources` 将 `plugins/` 复制到安装包 `resources/plugins`，运行时由 `pluginDirectories()` 扫描；安装态用户插件在 `<userData>/plugins`。打包态不再扫描当前工作目录的 `plugins/`；`INKCUBE_DEV_PLUGIN_DIR` 仅在开发模式或 `INKCUBE_UNSAFE_DEV=1` 下生效。
- 插件沙箱 `runner.js` 在独立 Node 子进程运行，读不到 `app.asar`；`asarUnpack` 必须同时解包 `out/main/runner.js` 与 `out/main/chunks/**`。安装包冒烟以 `INKCUBE_SMOKE_REQUIRE_PLUGINS=1` 强制断言 `failed=0` 且至少 1 个插件 active；全量随包插件应全部 active，防止“runner 能启动、共享 chunk 找不到”的假绿。
- 崩溃：当前未接入 `crashReporter` 上传；错误写入 stderr / 冒烟日志，诊断包由用户手动生成。

---

## 16. 测试策略

| 层 | 工具 | 覆盖目标 | 门禁 |
| --- | --- | --- | --- |
| 领域纯函数（字数/评分/规则） | vitest | per-file 语句/分支/函数/行 ≥ 85% | CI 必过 |
| 规则包编译与反例集 | vitest + 真实文本 | 59 条机检码逐条命中、8 条 R-S 由 P4 夹具覆盖、正例零 blocking 误杀 | 新增规则必须附反例 |
| 服务契约 | vitest（内存 store + mock llm） | 每个 Service 方法至少 1 正 2 负 | CI 必过 |
| 流水线全流程（headless） | vitest 集成 | 建项目 → P0…P9 → 归档/导出，零 UI | CI 必过 |
| Headless CLI 生成 | vitest + 本地兼容模型 HTTP | `init` → 非流式/流式 `generate` → 归档、成本、轨迹落库 | CI 必过 |
| Provider 场景矩阵 | 真实 Key + `check:providers` | 3 接口族 × 流式/非流式 × off/low/high/max + 输出上限（OpenCode 128K / DeepSeek 384K） | 发布前手工（付费 Key） |
| P4 风格评审 | 真实 Key + `check:style` | 风格包定性说明进入 prompt；跑偏稿给出中文原因+引文；严格模式 PG-14 阻断；贴合稿零 R-S 问题 | 发布前手工（付费 Key） |
| 崩溃/事务 | journal 恢复夹具 | complete / untouched / partial 分类与备份恢复 | CI 必过（故障注入 200 次为 NFR 目标） |
| 插件契约 | `check:contract` + `check:plugins` | 官方 20 个示例插件全部可装载/卸载无残留 | CI 必过 |
| UI 组件 | Vitest 组件/纯函数测试 + Playwright 视觉快照 | 五区关键组件与交互 | CI |
| E2E | Playwright | 开书→夜航→回滚→装插件→导出 | 发布前 |
| 性能 | `check:scale`（600 章夹具） | §14 指标 ±20% | 发布前 |
| 轨迹不变量 | 属性测试 | INV-TRACE 1000 次随机 run | CI |

**反假绿**纪律：禁止 `expect(true).toBe(true)`；断言必须指向可观测输出；覆盖率不得用 `/* v8 ignore */` 稀释（预算上限 2%）。

---

## 17. 目录结构（Monorepo，pnpm workspace）

```
inkcube/
├─ apps/
│  ├─ desktop/                 # Electron 主进程 + preload + renderer 壳
│  │  ├─ src/main/             # window, ipc, updater, secrets, fs-guard, host-manager
│  │  ├─ src/preload/          # window.ink 白名单桥
│  │  └─ src/renderer/         # Vue 3 应用（五区骨架）
│  └─ cli/                     # headless CLI（CI/夜航/批量导出）
├─ packages/
│  ├─ contract/                # 共享类型、IPC 契约、错误码、规则码常量
│  ├─ kernel/                  # Cordis 引导、配置层（profile/bundle/patch）、插件装载器
│  ├─ domain/                  # 纯领域：字数、评分算术、状态机、迁移表、SimHash
│  ├─ rules/                   # 规则包编译器、注册表、检测流水线
│  ├─ store/                   # SQLite（better-sqlite3）+ 迁移 + 事务 + journal 投影
│  ├─ engine/                  # Workspace / Pipeline / Gate / Ledger / Cost / Trace / Bundle
│  ├─ agent/                   # Agent 契约与可选 AgentRuntime（桌面流水线当前直接调用 engine）
│  ├─ providers/               # DeepSeek / OpenAI 兼容 / Anthropic 兼容 / OpenCode
│  ├─ tools/                   # 内置工具适配器（薄壳，走 engine/service）
│  ├─ export/                  # md / txt / epub / docx / outline / worldbook / proposal
│  ├─ ui/                      # 设计系统（tokens + Naive UI themeOverrides + 基础组件）
│  └─ sdk/                     # 插件 SDK：definePlugin/Tool/Agent/Stage/Gate/UI
├─ plugins/                    # 官方插件（独立包，按市场规则发布）
│  ├─ ink-agent-continuity/    # 连续性审计
│  ├─ ink-gatepack-webnovel/   # 网文门控包
│  ├─ ink-style-cold-suspense/ # 风格包
│  └─ ...
├─ resources/
│  ├─ briefs/                  # P0–P9 任务书（YAML）
│  ├─ rulepacks/               # 内置规则包
│  ├─ styles/                  # 8 个内置风格包
│  └─ agents/                  # 8 个内置角色
├─ migrations/                 # SQL
├─ tests/                      # unit / integration / e2e / fixtures / falsify
└─ docs/                       # 设计书 / 架构书 / 需求书 / 规则书 / ADR
```

---

## 18. 架构决策记录（ADR 摘要）

| ADR | 决策 | 备选 | 理由 | 代价 |
| --- | --- | --- | --- | --- |
| ADR-01 | 用 Cordis 4（`@deepseek-ai/cordis@4.1.x`）做插件内核 | 自研 DI、InversifyJS、TSyringe | effect 可逆、inject 响应式依赖、YAML 装载成熟、DSH 生产验证 | 框架 API 未稳定，需锁版本 |
| ADR-02 | 文件为真相 + SQLite 为索引 | 纯 YAML / 纯 DB | 兼顾可 git 可手改与查询性能 | 双写事务复杂度 |
| ADR-03 | 插件沙箱独立 Node 子进程；Engine 暂驻主进程 | Agent Host utilityProcess / 全部主进程 / renderer | 插件崩溃隔离、权限代理集中、实现成本低 | Engine 崩溃仍会终止应用；后续可迁 Agent Host |
| ADR-04 | 15 维 150 分 + 机检覆盖自评 | 单一总分 / 纯模型自评 | 可核对、可归因、防"自我感觉良好" | 评分体系需持续校准 |
| ADR-05 | 任务书 digest + 一次返回全部阻塞项 | 逐条短路校验 | 减少来回撞墙、可审计 | 需保证 finding 计算廉价 |
| ADR-06 | Naive UI + UnoCSS（不用 Tailwind 生态） | Element Plus / Vuetify / shadcn-vue | TS 体验 + 主题配置式 + 暗色最完整；UnoCSS 更轻 | 复杂表格需自封装少量 |
| ADR-07 | 风格包开书一次性锁定 | 每章可换 | 让"像不像这本书"有唯一标尺 | 选错需重建项目 |
| ADR-08 | UI 插件当前只渲染声明式元数据，不执行第三方组件；iframe/独立源隔离为规划 | 全部直接挂载 | 安全边界清晰、实现可控 | 任意 UI 组件暂不可用；后续需 `inkcube-plugin://` 与 postMessage |
| ADR-09 | 无云同步、零遥测（v1） | 内置同步 | 隐私与合规、降低复杂度 | 多设备需手动导出 |
| ADR-10 | 模型 ID 不硬编码，能力探测 + 配置 | 硬编码常量 | DeepSeek 口径变化快（V3.2/V4 并存期） | 首次在设置页探测会多一次请求 |

> 本表是 10 条**产品级既有决策**；工程落地新增的 16 条决策见 [docs/adr](./adr/)，两套编号独立。

---

## 19. 演进路线

| 里程碑 | 范围 | 出口标准 |
| --- | --- | --- |
| M0 内核（4 周） | Cordis 引导 + 配置层 + SQLite + 插件装载 + 权限 | 20 个示例插件装卸零残留 |
| M1 引擎（6 周） | 状态机 + 15 门控 + 规则包 + 15 维评分 + 事务归档 + 轨迹 | headless 全流程归档 + 崩溃恢复通过 |
| M2 工作台（6 周） | 五区 UI + 稿件台 + 质量台 + 轨迹台 + 开书向导 | 设计验收清单 10 项全绿 |
| M3 多智能体（4 周） | 8 角色 + 子代理 + 夜航 + 预算 | 夜航连跑 10 章，阻断率 < 25% |
| M4 生态（持续） | 插件市场 + 官方插件 12 个 + 文档与示例 | 第三方插件 ≥ 3 个可正常工作 |

---

## 20. 已知风险与对策

| 风险 | 影响 | 对策 |
| --- | --- | --- |
| Cordis 4 API 不稳定 | 升级破坏插件生态 | vendor 锁定 + 契约测试；`compat.ts` 适配层尚未建立，升级时按实际 API 差异补 |
| DeepSeek 模型/价格/上下文口径变化 | 预算与裁剪失准 | 能力表 + 探测 + 配置覆盖；预算按 token 而非次数 |
| 规则误杀（把合法写法判成 blocker） | 作者信任崩塌 | 真实稿反例集回归；新码先 advisory 一个版本再升 blocker；`exemptions` 单条豁免 |
| 评分体系主观 | 优化到指标而非好看 | 15 维含 5 维机检 + 三段阅读证明（逐字引用） |
| 插件权限过宽 | 安全事故 | 最小权限 + 默认沙箱 + 权限升级重授权 + 审计 |
| SQLite 单写者争用 | 并发卡顿 | 单写者队列 + 读连接池 + 写合并（同章写合并为一次事务） |
| 长文本成本 | 单本超预算 | 前缀缓存 + 摘要卡压缩 + 分级模型（Flash 写 / Pro 审） |

---

## 附录 A：错误码命名规范（详见规则书 §10）

`INK_{DOMAIN}_{REASON}`，DOMAIN ∈ `SCHEMA|STAGE|PIPE|GATE|SCORE|PROOF|DELTA|PATH|LOCK|TXN|RULEPACK|PLUGIN|PERMISSION|LLM|COST|IPC|PROJECT|BRIEF|WRITE`（共 19 个，与规则书 §10 全表逐行一致；`schema_version` 过新用 `INK_SCHEMA_TOO_NEW`，属 `SCHEMA` 域）。

## 附录 B：与参考引擎的能力对照

| 能力 | 参考引擎 | InkCube |
| --- | --- | --- |
| 状态机 | 9 阶段 P1–P9 | 10 阶段 P0–P9（新增立项检查与预算） |
| 门控 | 13 条 | 15 条核心 + 可扩展 `XG-*` |
| 评分 | 15 维 / 150 分 | 15 维 / 150 分（沿用 + 机检覆盖） |
| 存储 | 文件 + JSONL | 文件 + SQLite + 影子 YAML + 轨迹表 |
| 多智能体 | 单写者 + 预设 | 8 角色 + 子代理 + 并发调度 |
| UI | 只读侧边栏 | 五区工作台 + UI 插件贡献点 + 可写受控操作 |
| 扩展 | 规则包需重新构建 | 运行期可装载规则包/门控/工具/视图 |
| 分发 | DSH 插件 | 独立桌面应用 + 插件市场 |
