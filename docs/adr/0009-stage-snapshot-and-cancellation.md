# ADR-0009：阶段快照、幂等键与取消语义

- **状态**：已接受
- **日期**：2026-12-07
- **决策者**：ThzxxArt / InkCube maintainers

## 背景

v0.1.8 之后仍有四条链路缺口：

1. P5 修订只推进阶段，不重写 P4 评审。旧评审可以带着新正文进入 P6，P7 先写账本再被 PG-12 阻断。
2. P7 的 `ledger/chNNN.delta.yaml` 不记录正文 hash，`gateArtifacts()` 默认用当前 hash，旧 delta 也能通过 P7。
3. `submitStage` 的 `idemKey` caller 只有项目/阶段/章号，正文变化后重放同一 key 会返回旧报告。
4. 取消流程在桌面端把协作式中止报成 `passed`、强制中止报成 `failed`，UI 无法区分“完成”与“中止”。

## 决策

1. **阶段提交绑定正文快照**：`submitStage` 在 P6/P7/P8/P9 提交前校验 P4 评审存在、达到质量门槛，且 `review.subjectHash === sha256(text)`；P7 及之后同时校验 `check.subjectHash`。`ChapterStageService.assertCanEnterP6` 使用同一规则，避免先花模型调用再失败。
2. **账本 delta 自带 subjectHash**：`applyLedgerDelta` 接受可选 `subjectHash`，写入 delta YAML；`gateArtifacts()` 读取 delta 自带 hash 作为产物 hash。P7 的 PG-01 因此能拒绝旧正文的账本产物。
3. **幂等键包含正文 hash**：`idemKey` caller 改为 `pipeline.submit:<projectId>:<stage>:<chapterNo>:<subjectHash>`；正文变化后旧缓存不再命中。
4. **取消是独立终态**：`PipelineProgressStatus` 增加 `cancelled`；协作式中止、强制中止、蓝图中止都上报 `cancelled`，并继续触发页面失效刷新。
5. **无改动修订是 no-op**：P5 接受后正文与当前正文完全相同时，不写 revision、不增加修订轮次、不推进阶段。

## 备选方案

1. **只改桌面 UI，不改引擎**：旧评审仍能进入 P6/P7，账本会先写后失败；否决。
2. **P5 后强制跳回 P4**：会改变既有迁移图与 UI 流程；当前选择保留 P5→P6 迁移，但用 subjectHash 守卫拒绝旧评审；若后续需要更强约束，可再移除该迁移。
3. **幂等键只加时间戳**：无法区分正文是否变化；否决。
4. **取消复用 `failed`**：调用方无法区分“可重试失败”与“用户主动中止”；否决。

## 后果

- 好处：P6/P7 之前的快照不一致会在花费模型调用前暴露；旧账本、旧幂等回执、旧评审都不能穿透；取消状态对 UI/自动化可区分。
- 代价：旧项目若存在 `subjectHash` 不一致的 review/check，需要重新评审/检查；没有 hash 的旧产物保持兼容。
- 约束：新增阶段产物若与正文相关，必须把 `subjectHash` 写入产物并在 `gateArtifacts()` 中使用；不得默认信任当前正文 hash。
- 测试：`tests/engine/chapter-stages.spec.ts` 覆盖旧评审、旧 delta、幂等 hash 与无改动修订；`tests/kernel/sandbox*.spec.ts` 覆盖插件崩溃/权限 RPC；E2E 覆盖 `cancelled` 展示与风格页不匹配。

## 回滚方案

移除 P6+ 的 review/check hash 守卫；`applyLedgerDelta` 不再写 `subjectHash`，`gateArtifacts()` 恢复使用当前 hash；`idemKey` caller 去掉 hash；删除 `cancelled` 状态并把取消映射回 `failed`。回滚后必须重跑阶段、账本、幂等与取消相关测试。
