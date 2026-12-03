# ADR-0004：统一 TypeScript 6.0.3

- **状态**：已接受
- **日期**：2026-12-03
- **决策者**：ThzxxArt / InkCube maintainers
- **取代**：ADR-0003

## 背景

ADR-0003 采用「TS 7 编译源码 + TS 6 只做 vue-tsc / ESLint」的双编译器策略。实际运行结果是：

- `vue-tsc@3.3.14` 依赖 TypeScript 的 JS API，而 TypeScript 7 是原生编译器，不再导出 `typescript/lib/tsc`；
- `typescript-eslint@8.74.0` 在模块加载时硬拒绝 TS 7；
- 双编译器导致 `typecheck:web` / `lint` 需要 wrapper，CI 与本地行为多一层偏差。

这违反「工具链统一」的工程要求。

## 决策

全项目统一到 **TypeScript 6.0.3**：

1. `package.json` 的 `typescript` 固定为 `6.0.3`。
2. 删除 `@typescript/typescript6`、`scripts/vue-tsc.mjs`、`scripts/alias-typescript6.cjs`、`scripts/lint.mjs`。
3. `typecheck:web` 直接使用 `vue-tsc`；`lint` 直接使用 `eslint`。
4. 架构书 §2、设计书技术栈、C.0 R26 同步为 TypeScript 6.0.3。
5. ADR-0003 标记为被本 ADR 取代，保留历史。

## 备选方案

1. 保持 TS 7 + TS 6 兼容层：工具链不统一，CI 复杂，否决。
2. 放弃 Vue SFC 类型检查：不可接受，否决。
3. 等待 vue-tsc/typescript-eslint 支持 TS 7：无法在 M0/M1 交付前满足，否决。

## 后果

- 好处：单一编译器、单一配置、CI 与本地一致；`vue-tsc` 与 ESLint 都能直接工作。
- 代价：失去 TypeScript 7 原生编译性能；待工具链支持 TS 7 后可按新 ADR 升级。
- 约束：所有 `tsconfig` 选项必须兼容 TypeScript 6；禁止再引入第二份 TypeScript。

## 回滚方案

当 `vue-tsc` 与 `typescript-eslint` 均支持 TypeScript 7 时，新增 ADR 将 `typescript` 升回 7.x，删除 TS6 相关说明，并重跑三端类型检查、覆盖率与 CI 矩阵。回滚必须保持工具链单一。
