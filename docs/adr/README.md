# ADR 索引

架构决策记录（Architecture Decision Record）用于记录**不可逆或高成本**的决策。格式见 [0001](./0001-record-architecture-decisions.md)。

| ADR | 标题 | 状态 | 日期 |
| --- | --- | --- | --- |
| [0001](./0001-record-architecture-decisions.md) | 采用 ADR 记录架构决策 | 已接受 | 2026-12-03 |
| [0002](./0002-monorepo-and-package-boundaries.md) | Monorepo 与包边界 | 已接受 | 2026-12-03 |
| [0003](./0003-typescript7-and-vue-tsc.md) | TypeScript 7 与 vue-tsc 的双编译器策略 | 被 ADR-0004 取代 | 2026-12-03 |
| [0004](./0004-unified-typescript-6.md) | 统一 TypeScript 6.0.3 | 已接受 | 2026-12-03 |
| [0005](./0005-plugin-install-and-override.md) | 插件安装、升级与贡献点回退 | 已接受 | 2026-12-07 |
| [0006](./0006-plugin-crash-and-write-isolation.md) | 插件崩溃清理与流程写隔离 | 已接受 | 2026-12-07 |
| [0007](./0007-idempotency-and-write-guard.md) | 插件写保护、幂等键作用域与保存去重 | 已接受 | 2026-12-07 |
| [0008](./0008-style-pack-single-source.md) | 风格包单一真相源与插件互斥展示 | 已接受 | 2026-12-07 |
| [0009](./0009-stage-snapshot-and-cancellation.md) | 阶段快照、幂等键与取消语义 | 已接受 | 2026-12-07 |
| [0010](./0010-model-config-and-resilience.md) | 模型配置的扩展边界与请求韧性 | 已接受 | 2026-12-07 |
| [0011](./0011-plugin-view-entry.md) | 插件页面统一入口 | 已接受 | 2026-12-07 |
| [0012](./0012-project-meta-and-onboarding.md) | 开书创作档案与整宽双栏向导 | 已接受 | 2026-12-07 |
| [0013](./0013-multi-project-switching.md) | 多项目切换与项目级写锁 | 已接受 | 2026-12-08 |
| [0014](./0014-runtime-snapshot.md) | 运行任务快照与流水线写锁边界 | 已接受 | 2026-12-08 |
| [0015](./0015-trace-detail-inspector.md) | 轨迹台模型调用检查器 | 已接受 | 2026-12-08 |
| [0016](./0016-role-context-assembly.md) | 角色上下文装配与规则分层 | 已接受 | 2026-12-08 |

> 架构书 §18 的 ADR-01…ADR-10 是产品级既有决策；本目录记录工程落地过程中新增的决策。两者编号独立，引用时请写明来源。
