# ADR-0007：插件写保护、幂等键作用域与保存去重

- **状态**：已接受
- **日期**：2026-12-07
- **决策者**：ThzxxArt / InkCube maintainers

## 背景

v0.1.7 的内核/流水线审计发现：

1. `fs.write` 只按字符串前缀拒绝 `chapters/` / `ledger/`，插件声明 `$project/**` 或 `**/*` 即可绕过“正文与账本只能经 `ctx.pipeline`”的约束。
2. `submitStage` 的 `idemKey` 只按 key 查询，不校验项目/阶段/章号，跨项目同键可能返回旧门控回执。
3. 编辑器自动保存即使正文未变化也会写文件、追加 `revision` 并退回 P3，造成数据库膨胀和不必要的阶段回退。

## 决策

1. **写保护双层校验**：`PermissionSet` 编译 `fs.write` 时同时检查路径段与 picomatch 实际匹配；能匹配 `chapters/chapter-001.md` 或 `ledger/entities.yaml` 的 glob 一律拒绝。`$plugin/**` 不在此限制内。
2. **幂等键命名空间**：`idem_key.caller` 使用 `pipeline.submit:<projectId>:<stage>:<chapterNo>`；缓存命中必须 caller 一致且未过期，否则丢弃重新求值。
3. **保存去重**：`saveDraft` 在写入前比较数据库 `content_hash` 与磁盘正文；完全一致直接返回，不写文件、不追加 revision、不改阶段。
4. **沙箱早退**：`ready` 前任意退出码都立即失败，不再只处理非零退出。

## 备选方案

1. 只拒绝以 `chapters/`、`ledger/` 开头的字符串：无法覆盖 `**/*`、`{chapters,ledger}/**`、`foo/chapters/**`，否决。
2. 把所有 `fs.write` 断言为只读：会误伤合法导出目录，否决。
3. 幂等键加项目前缀但保留旧键兼容：旧键无法证明归属，可能继续串项目，否决；旧缓存自然过期。
4. 自动保存总是在写文件前覆盖 revision：会产生大量重复记录，否决。

## 后果

- 好处：插件无法绕过单一写入口；幂等回执不会跨项目；自动保存只对真实修改生效。
- 代价：声明过宽 `fs.write` 的第三方插件会在装载期失败，需要改为最小目录；旧 `idem_key` 缓存不会命中。
- 约束：新增写权限 glob 必须通过 `assertWritablePath`；新增提交入口必须使用带作用域的 idempotency caller。

## 回滚方案

移除 `assertWritablePath` 的 picomatch 检查，恢复前缀判断；把 `idem_key` caller 改回 `pipeline.submit:<stage>:<chapterNo>`；移除 `saveDraft` 的 hash/磁盘内容比较。回滚后必须重跑权限、幂等、自动保存与真实插件安装测试。
