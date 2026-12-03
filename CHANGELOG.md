# 变更记录

本项目遵循 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/) 与 [Semantic Versioning](https://semver.org/lang/zh-CN/)。

## [Unreleased]

### Planned

- M0：Cordis 4 引导、YAML 配置层、插件装载与权限仲裁、20 个示例插件契约测试。
- M1：10 阶段状态机、15 门控、15 维评分、七步归档事务、轨迹不变量。
- M2：五区工作台完整交互、稿件台锚点与 diff、质量台、轨迹台。
- M3：8 角色 Agent Runtime、子代理、夜航、预算守卫。
- M4：插件市场、官方插件 10 个、EPUB/DOCX 导出。

## [0.1.0] - 2026-12-03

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

[Unreleased]: https://github.com/ThzxxArt/InkCube/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/ThzxxArt/InkCube/releases/tag/v0.1.0
