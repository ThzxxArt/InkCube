# 贡献指南

感谢参与 InkCube。这个项目的第一原则是：**规范先行，确定性优先**。在写代码之前，请先确认改动落在哪一册文档的约束内。

## 1. 开始之前

```bash
node -v      # >= 24.9
pnpm -v      # >= 11
pnpm install
pnpm test && pnpm typecheck
```

## 2. 文档是规范源

- 判定语义、阈值、错误码：以 `docs/InkCube-规则书.md` 为**唯一权威**。
- 系统边界、服务契约、数据层：以 `docs/InkCube-架构书.md` 为准。
- 体验与界面：以 `docs/InkCube-设计书.md` 为准。
- 可验收需求：以 `docs/InkCube-需求书.md` 为准。
- 冲突时效力顺序：**规则书 > 架构书 > 设计书**；需求书只引用，不重定义。

修改规则书（阈值、级别、阻断集合）必须同步升 `rulepackVersion` 并跑全部门控夹具；发布前可按规则书 §1.4「编制期豁免」记入 C.0。

## 3. 分支与提交

- 从 `main` 拉分支：`feat/<topic>`、`fix/<topic>`、`docs/<topic>`、`chore/<topic>`。
- 提交信息使用 Conventional Commits：
  - `feat(engine): add seven-step archive journal`
  - `fix(rules): correct R-F-03 blocking count`
  - `docs(arch): clarify journal dual representation`
- 一个 PR 只做一件事；涉及架构或数据变更时，必须附 ADR（`docs/adr/NNNN-*.md`）。

## 4. 代码约定

- TypeScript `strict: true`，禁止 `any`；类型导入使用 `import type`。
- 领域层（`packages/domain`）必须是纯函数，不依赖 Electron / 文件系统 / 网络。
- 写正文与账本：桌面端统一经 `WorkspaceService`，插件端保留 `ctx.pipeline` 契约；其它路径直接写会被 `INK_WRITE_FORBIDDEN` 拒绝。
- 所有注册必须是可逆 effect；插件卸载后不得残留定时器、监听或文件句柄。
- 错误必须带 `INK_*` 错误码、中文文案与一个可执行 `hint`。
- UI 文案走 `vue-i18n` key，不硬编码中文；颜色走 `--ink-*` 令牌，不硬编码色值。

## 5. 测试要求

每个 PR 至少包含：

- 正常路径 1 条；
- 边界 1 条；
- 失败路径 1 条；
- 涉及判定（门控 / 评分 / 机检）的，必须有夹具与期望输出快照。

禁止 `--passWithNoTests`、`expect(true).toBe(true)`、用截图代替行为断言。

提交前：

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm check:docs
pnpm check:schema
```

## 6. 插件贡献

- 插件清单必须是 `plugin.yaml`，字段见规则书 §12.1。
- 入口 `definePlugin` 的 `id/name/version` 必须与清单一致；`defineTool/Agent/Gate/Stage/Ui` 必须通过 SDK 运行时校验。
- 权限取最小集；`net` / `fs.write` 必须在 README 写明理由。
- 上架前跑 `pnpm check:contract` / `pnpm plugin:validate <dir> --strict`，并确保装卸 3 轮零残留。
- 插件 id 规范：`ink-plugin-<slug>`。
- GitHub 市场发布：仓库添加 topic `inkcube-plugin`，用 `pnpm plugin:release` 生成 Release 资产；完整流程见 [docs/plugin-publishing.md](./docs/plugin-publishing.md)。

## 7. PR 检查清单

- [ ] 改动对应到具体 FR / PG / ADR；
- [ ] 新增/修改的规则码、阈值、错误码已同步文档；
- [ ] 测试覆盖正常 / 边界 / 失败；
- [ ] `pnpm lint && pnpm typecheck && pnpm test && pnpm check:docs` 全绿；
- [ ] 没有提交密钥、正文样本或绝对路径；
- [ ] 破坏性变更已写迁移与回滚说明。
