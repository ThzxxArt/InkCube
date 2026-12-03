# ADR-0003：TypeScript 7 与 vue-tsc 的双编译器策略

- **状态**：**已废弃**（被 [ADR-0004](./0004-unified-typescript-6.md) 取代）
- **日期**：2026-12-03
- **决策者**：ThzxxArt / InkCube maintainers

## 背景

架构书 §2 锁定 **TypeScript 7.0.2**。TypeScript 7 是原生编译器实现，`package.json` 只导出 `lib/version.cjs` 与若干 `unstable/*` API，**不再导出 `typescript/lib/tsc`**。

当前 `vue-tsc@3.3.14` 通过 `require.resolve('typescript/lib/tsc')` 加载 tsc，因此直接运行会报：

```text
ERR_PACKAGE_PATH_NOT_EXPORTED: Package subpath './lib/tsc' is not defined
```

同时 `typescript-eslint@8.74.0` 的 peer 范围仍是 `>=4.8.4 <6.1.0`。

## 决策

采用**双编译器**：

1. Node / 领域 / CLI / 主进程：使用 **TypeScript 7.0.2** 的 `tsc --noEmit`。
2. Vue SFC：使用 `vue-tsc@3.3.14`，但通过 `scripts/vue-tsc.mjs` 显式指向 `@typescript/typescript6`（其内部 `@typescript/old` 为 TypeScript 6.0.3）的 `lib/tsc.js`。
3. ESLint：`typescript-eslint@8.74.0` 在模块加载时硬拒绝 TS 7；通过 `scripts/alias-typescript6.cjs` 仅在 **lint 进程**内把 `require('typescript')` 解析到 TS 6，项目源码仍由 TS 7 的 `tsc` 做类型检查。
4. 一旦 `vue-tsc` 与 `typescript-eslint` 支持 TS 7，删除 `@typescript/typescript6` 与两个 wrapper，统一回 TS 7。

## 备选方案

1. 全量降级 TypeScript 6：与架构书版本矩阵冲突，且失去 TS 7 的原生性能，否决。
2. 放弃 Vue SFC 类型检查：不可接受，否决。
3. 用 `@vue/compiler-sfc` 自制检查：维护成本高，否决。

## 后果

- 好处：代码仍按 TS 7 编译；Vue 模板/脚本仍能获得完整类型检查；CI 可复现。
- 代价：多一个 devDependency 与两个 wrapper；两个 TS 版本的语义差异需要用 CI 覆盖。
- 约束：`scripts/vue-tsc.mjs` 与 `scripts/alias-typescript6.cjs` 不得被业务代码引用；它们只服务于 `typecheck:web` 与 `lint`。

## 回滚方案

删除 `@typescript/typescript6`、`scripts/vue-tsc.mjs`，把 `typecheck:web` 改回 `vue-tsc`，并升级到支持 TS 7 的 `vue-tsc` 版本。此变更需同步 ADR 与 `package.json`。
