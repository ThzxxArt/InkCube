# 数据库迁移

- 文件命名：`NNNN_description.sql`，四位递增；当前基线 `0001_init.sql` + `0002_project_meta.sql`。
- 执行方式：`PRAGMA user_version` + 顺序执行；每个文件在单一事务内完成，失败整事务回滚。
- 迁移只允许 **forward-only**；如需回滚，另附 `NNNN_description.down.sql` 并在 ADR 说明。
- `schema_version` 高于代码支持时，拒绝启动（`INK_SCHEMA_TOO_NEW`），绝不静默降级写。
- 每次迁移必须更新 `docs/InkCube-架构书.md` §9.2 与 `docs/InkCube-规则书.md` §15。
- 本地校验：

```bash
pnpm check:schema
```

该脚本会在内存 SQLite 中执行全部迁移，并断言 **24 张表 / 4 个显式索引 / 8 张账本表**。
