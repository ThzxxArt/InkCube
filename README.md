# InkCube · 墨方

> 一个「一切皆插件」的 AI 多智能体长篇小说创作桌面应用：**模型负责写，引擎负责裁决、记账和兜底，作者负责拍板。**

[![License: MIT](https://img.shields.io/badge/License-MIT-C8A15A.svg)](./LICENSE)
[![Node](https://img.shields.io/badge/node-%E2%89%A524.9-4FAE7A.svg)](https://nodejs.org/)
[![pnpm](https://img.shields.io/badge/pnpm-%E2%89%A511-5B8CFF.svg)](https://pnpm.io/)
[![Status](https://img.shields.io/badge/status-engineering%20scaffold-D9A23B.svg)](./docs/InkCube-需求书.md)

InkCube 不是「一键出书机」，而是一个**确定性的创作工作台**：把状态机、门控、账本、事务从提示词搬进代码，让长篇写作的「状态漂移、质量不可裁决、过程不可追溯、成本不可控」四个问题有工程解。

- **确定性优先**：能用代码判定的，绝不让模型「记得」。
- **一切皆插件**：模型、工具、智能体、阶段、门控、规则包、导出器、面板、主题都可装卸。
- **作者主权**：AI 可以跑一夜，但每个关键跃迁都留人工闸门，任何一步可回退。
- **本地优先**：项目就是一个目录，可 git、可手改、可整包带走；零遥测。

## 当前状态

| 项 | 状态 |
| --- | --- |
| 文档基线 | **v1.0.0**（需求 / 设计 / 架构 / 规则四册，2026-12-03 修订） |
| 工程版本 | **0.1.0**（版本基线；M2 工作台 + M3 多智能体核心开发中） |
| 可运行内容 | Electron + Vue 工作台、Cordis 插件内核、权限/审计、子进程沙箱、20 个示例插件 + 6 个官方插件、真实书架/项目/章节 IPC、Tiptap Markdown 编辑器 + diff、质量台、轨迹台、开书向导、P0–P2 蓝图/实体/章卡生成、G-B 蓝图就地编辑 / 保留修改重生成、单章生成（复用章卡 → P3–P9）、P0–P9 人工编排板（动态阶段 / 门控 / 迁移 / 回退 / 归档）、任务书 digest 校验、G-A 风格确认 / G-B 蓝图确认 / G-C 每 N 章归档抽查（摘要、交接、账本与门控详情）、P1 世界规则、P4 独立评审、P5 修订建议（逐段接受 / 拒绝）、revision 命名快照 / P6 机检 + 语义校验 / P7 七类账本同步 / P8 摘要定稿、账本对账与连续性冲突标记、稿件台本章涉及实体、指挥台潜伏笔与逾期提示、章卡表 / 设定集真实数据与编辑、伏笔状态机与八类账本人工纠正 + `ledger-audit.jsonl` / `revision(kind=patch)` 审计、真实 P4 提交 / idempotent / pipeline_state / 阶段迁移 / P9 归档硬闸、67 条机检码、15 门控、15 维评分、七步归档 + 崩溃恢复、Markdown / TXT / DOCX / EPUB 3 导出（可选目录）、headless CLI、夜航单章流水线、项目备份 / `.inkproject` 打包还原 / 诊断包、平台投稿包、本地与市场插件安装 / 卸载 / G-E 逐项权限授权 / 生命周期日志 / 同名覆盖提示 / 沙箱运行时与开发模式热重载、既有稿切分导入、Ctrl+K 统一检索、审稿报告 / run 报告、Agent 工具白名单与参数校验、项目复制 / 删除回收 / 示例项目、导入导出与投稿包 UI、八类账本展示、真实模型调用轨迹 / 回放 / 分叉、四类 Provider 流式与非流式 / 思考与非思考 / reasoning effort、模型能力表 / 价格探测 / 日/章/夜航预算硬闸、`context_meta.v2` 上下文按块裁剪、IPC zod 参数校验、`.inkproject` UI 恢复、插件声明式 `XG-*` 门控、章节/夜航/蓝图真实中止、门控产物真实存在性与归档崩溃补偿 |
| 测试门槛 | **85% per-file** + Chromium 11 张基线 + 真实 Electron 20 张 1280×900 页面基线，当前语句 96.02% / 分支 88.84% |
| 插件 UI | 16 个插槽全部有渲染路径；官方插件已注册 `stage.views` / `quality.column` / `manuscript.right.tab` / `theme.tokens`，渲染侧只执行声明式元数据，不执行第三方组件代码 |
| 已登记偏离 | 单实例锁、声明式 UI 插件、固定 P0–P9 阶段器，见 [docs/deviations.md](./docs/deviations.md) |
| 尚未实现 | 插件 HMR 的内存状态保持（DB 状态仍会保留）、更多第三方市场内容 |

> 重要：**《规则书》是唯一判定权威**。代码、文档、提示词与规则书冲突时，以规则书为准。四册效力顺序：**规则书 > 架构书 > 设计书**。

## 模型接入

设置页支持四种 Provider：

- **DeepSeek**：默认 `https://api.deepseek.com`，支持 OpenAI Chat / OpenAI Responses；Anthropic Messages 使用 `https://api.deepseek.com/anthropic` 作为 Anthropic 兼容 Base URL。`deepseek-flash` / `deepseek-v4-pro` 已于 2026-12-05 用真实 Key 实测三套接口的流式/非流式、思考开关与 low/high/max effort；OpenAI Chat 连 DeepSeek 时可在设置页把输出上限字段改为 `max_tokens`，Anthropic Base 的模型目录会从 `/anthropic/models` 自动回退根 `/models`。
- **OpenAI 兼容**：Chat Completions 或 Responses，自定义 Base URL
- **Anthropic 兼容**：Messages API，默认 `anthropic-version: 2026-10-21`，新模型默认不发送 temperature
- **OpenCode Go**：OpenAI Chat / OpenAI Responses / Anthropic Messages 三种接口族；默认 `https://opencode.ai/inference/go/openai/v1`，Anthropic 族使用 `/inference/go/anthropic/v1`；自动为每个 provider 实例生成并发送 `x-opencode-session` 稳定会话头，避免 `MissingSessionID`。默认模型 `deepseek-v4.1-flash` / `mimo-v2.6-pro`，上下文 1M、输出上限 128K。

可配置 Base URL、模型目录 URL、模型 ID、API Key，并使用“测试连接”读取 `/models` 并各发一次最小非流式/流式补全验证。密钥只写系统钥匙串。设置页还可开关 SSE 流式、选择思考模式和推理强度；模型清单来自各 Provider 的实时 `/models`，OpenCode Go / DeepSeek / Anthropic 会解析目录里的上下文、输出上限与 effort 档位，Anthropic 自动翻页；第三方 Anthropic/OpenAI 兼容网关在 `/models` 404 时会自动回退到父路径/根目录，也可显式填写模型目录 URL。执笔/评审模型可分别覆盖上下文长度与最大输出 token，覆盖值用于任务书装配、请求上限与轨迹回放。目录未返回的能力才回退本地模型表。不同模型支持的 effort 值不同，界面会按当前模型能力收窄选项，并明确提示 `none/minimal` 或 `thinking.disabled` 可能被特定模型拒绝。

## 快速开始

环境要求：**Node.js ≥ 24.9**、**pnpm ≥ 11**。

```bash
pnpm install
pnpm rebuild:electron   # 首次运行 Electron 前重建 better-sqlite3 原生 ABI
pnpm dev                # 启动 Electron + Vue 工作台
pnpm test               # 领域 / 规则 / 迁移测试
pnpm typecheck          # Node + 主进程 + 渲染进程三端类型检查
pnpm check:docs         # 校验四册文档的计数与交叉引用
pnpm check:schema       # 在内存 SQLite 中执行迁移并校验 26 表 / 5 索引
```

常用脚本：

| 命令 | 说明 |
| --- | --- |
| `pnpm dev` | Electron 开发模式（主进程 + preload + renderer HMR） |
| `pnpm build` | 构建桌面应用 |
| `pnpm package` | electron-builder 打包（需先构建） |
| `pnpm rebuild:electron` | 重建 better-sqlite3 的 Electron ABI |
| `pnpm test` | Vitest 单测 / 集成测试 |
| `pnpm test:e2e` | Playwright E2E + 视觉回归（27 个测试 / 11 张基线） |
| `pnpm test:e2e:update` | 更新视觉基线（需 WenQuanYi Zen Hei 字体） |
| `pnpm test:electron` | 3 个真实 Electron 测试：启动冒烟 + 10 页面 / 命令面板 / 功能弹窗共 20 张 1280×900 截图基线 + 1024/1440/1920 逐页布局边界断言 + IPC 主链路 + 开书向导/自动保存/单实例/恢复删除全流程 |
| `pnpm package` | electron-builder 打包；CI 启动 `linux-unpacked`、AppImage、deb、DMG 与 NSIS 做安装级冒烟 |
| `pnpm coverage` | 覆盖率报告 |
| `pnpm lint` / `pnpm format:check` | 代码规范 |
| `pnpm cli --help` | headless CLI（lint / count / schema / export） |
| `pnpm cli export <项目目录> --out book.epub` | 批量导出 Markdown / TXT / DOCX / EPUB 3 |
| `pnpm check:contract` | 插件清单 / 资源契约校验 |
| `pnpm check:scale` | 600 章夹具性能基准入口 |

## 目录结构

```text
inkcube/
├─ apps/
│  ├─ desktop/                 # Electron 主进程 + preload + Vue 渲染进程
│  └─ cli/                     # headless CLI（CI / 夜航 / 批量导出）
├─ packages/
│  ├─ contract/                # 共享类型、错误码、IPC 契约
│  ├─ domain/                  # 纯领域：字数、状态机、评分算术
│  ├─ rules/                   # 67 条机检码、lint、门控求值
│  ├─ store/                   # SQLite 迁移、事务、journal
│  ├─ engine/                  # Pipeline / Gate / Ledger / Cost 服务
│  ├─ agent/                   # Agent Runtime、上下文预算、子代理
│  ├─ kernel/                  # Cordis 引导、插件装载、配置层
│  ├─ providers/               # DeepSeek / OpenAI / Anthropic / OpenCode 兼容 provider
│  ├─ tools/                   # 内置工具适配器
│  ├─ export/                  # Markdown / TXT / EPUB / DOCX 导出
│  ├─ ui/                      # 设计令牌与 Naive UI 主题
│  └─ sdk/                     # 插件 SDK
├─ plugins/                    # 官方示例插件
├─ resources/                  # briefs / rulepacks / styles / agents
├─ migrations/                 # SQLite DDL
├─ tests/                      # unit / integration / fixtures
├─ scripts/                    # docs / schema / contract / scale 检查
├─ config/                     # 用户配置示例（profile / patch / models）
└─ docs/                       # 四册规范 + ADR + 索引
```

## 文档

| 文档 | 回答什么问题 |
| --- | --- |
| [需求书](./docs/InkCube-需求书.md) | 做什么、做到什么程度算完成（96 条 FR / 41 条 NFR / 11 条 AC） |
| [设计书](./docs/InkCube-设计书.md) | 给谁用、长什么样、怎么用（五区骨架 / 10 条路由 / 视觉系统） |
| [架构书](./docs/InkCube-架构书.md) | 系统边界、进程、服务契约、数据层、安全模型（10 条 ADR） |
| [规则书](./docs/InkCube-规则书.md) | 唯一判定权威（15 门控 / 15 维 150 分 / 67 机检码 / 43 错误码） |
| [Provider 实测矩阵](./docs/provider-compatibility.md) | OpenAI Chat/Responses、Anthropic Messages、DeepSeek 与 OpenCode 的真实流式 / 思考 / effort 差异 |

从 [docs/README.md](./docs/README.md) 进入文档导航；架构决策记录见 [docs/adr](./docs/adr/)。

## 路线图

| 里程碑 | 范围 | 出口标准 |
| --- | --- | --- |
| **M0 内核**（4 周） | Cordis 引导、配置层、SQLite、插件装载、权限 | 20 个示例插件装卸零残留 |
| **M1 引擎**（6 周） | 状态机、15 门控、规则包、评分、七步归档、轨迹 | headless 全流程归档 + 崩溃恢复 |
| **M2 工作台**（6 周） | 五区 UI、稿件台、质量台、轨迹台、开书向导 | 设计验收 10 项全绿 |
| **M3 多智能体**（4 周） | 8 角色、子代理、夜航、预算 | 夜航连跑 10 章，阻断率 < 25% |
| **M4 生态**（持续） | 插件市场、官方插件、文档与示例 | 第三方插件 ≥ 3 个可用 |

## 参与贡献

见 [CONTRIBUTING.md](./CONTRIBUTING.md)。提交前请至少跑：

```bash
pnpm lint && pnpm typecheck && pnpm test && pnpm check:docs
```

安全问题请按 [SECURITY.md](./SECURITY.md) 私下报告，不要在公开 issue 中贴密钥或正文。

## 许可

[MIT](./LICENSE) © 2026 ThzxxArt
