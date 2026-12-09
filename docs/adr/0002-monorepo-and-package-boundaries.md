# ADR-0002：Monorepo 与包边界

- **状态**：已接受
- **日期**：2026-12-03
- **决策者**：ThzxxArt / InkCube maintainers

## 背景

InkCube 需要同时承载 Electron 桌面端、headless CLI、插件 SDK、领域纯函数、规则引擎、SQLite 访问层与 UI 设计系统。架构书 §17 已给出 `apps/` + `packages/` + `plugins/` 的 monorepo 结构。需要明确依赖方向，避免内核被业务实现污染。

## 决策

采用 pnpm workspace：

```text
apps/*        → 可依赖 packages/*，不可被 packages/* 依赖
packages/*    → 依赖方向必须单向：contract ← domain ← rules ← engine ← apps
plugins/*     → 只依赖 @inkcube/sdk 与 @inkcube/contract
resources/*   → 数据与模板，不被 TS 直接 import
```

硬规则：

1. `packages/kernel` 不得 import 任何 `plugins/*` 或 `apps/*`（NFR-MAINT-01）。
2. `packages/domain` 必须是纯函数，不依赖 Electron、文件系统、网络、数据库。
3. 正文与账本写路径唯一：桌面由 `WorkspaceService` 承担，插件侧保留 `ctx.pipeline` 目标契约；其它包不得直接写 `chapters/` 或 `ledger_*`。
4. `packages/contract` 不得依赖任何其它 `@inkcube/*` 包，保持契约零环。
5. 跨包类型只从 `@inkcube/contract` 导出，避免循环类型。

## 备选方案

1. 单包 `src/`：早期快，但插件 SDK 与内核边界会迅速糊掉，否决。
2. 多仓库：发布独立，但本地联调与契约测试成本高，否决。
3. Nx/Turborepo：能力强，但当前规模用 pnpm workspace + 脚本足够，暂不引入。

## 后果

- 好处：边界清晰，CI 可按包裁剪，插件 SDK 可独立发布。
- 代价：需要维护 `tsconfig` paths 与包清单；跨包改动要跑全量类型检查。

## 回滚方案

若包数量成为负担，可合并 `tools`/`export` 等低耦合包到 `engine`，但 `contract` / `domain` / `kernel` / `sdk` 四个边界必须保留。
