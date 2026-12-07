# ADR-0005：插件安装、升级与贡献点回退

- **状态**：已接受
- **日期**：2026-12-07
- **决策者**：ThzxxArt / InkCube maintainers

## 背景

v0.1.4 之前在真实安装链路中发现三个问题：

1. 市场安装同 id 新版本后，`syncPluginRuntime()` 只检查 id 是否已装载，不比较版本，运行时继续执行旧代码。
2. 插件安装先 `rmSync(target)` 再 `cpSync(source, target)`，复制失败会把已安装版本删掉；同 id 多个 `id@version` 目录时按目录名排序，可能选中旧版本。
3. `agent` / `stage` 贡献点用单槽覆盖，后加载插件卸载时直接删除整个条目，被覆盖的旧贡献点不会恢复。
4. 安装器把 TypeScript 版 SDK 复制到 `node_modules/@inkcube/sdk`；Node 24 的类型剥离拒绝执行 `node_modules` 下的 `.ts`，真实市场安装后插件必失败。

## 决策

1. **原子安装**：先复制到 `plugins/.staging/<uuid>` 并复核 checksum；同版本旧目录 rename 到 `.backup/<uuid>`；staging 原子 rename 到 `id@version`。失败恢复备份；启动时清理 staging，并恢复“旧版本已移入 backup、新版本尚未 rename”的中断安装窗口。
2. **版本优先**：同 id 多目录按 semver 选最高版本；安装成功后清理旧版本目录；`syncPluginRuntime()` 比较运行时版本与磁盘版本，不同则卸载重载；同版本重装也先卸载再装载。
3. **覆盖栈**：`agent` / `stage` 维护 `entries` 栈与 `history`。覆盖者卸载只移除自己那一层，前一个仍存活的贡献点自动恢复；`details()` 只把当前贡献点之前的 owner 计为覆盖关系。
4. **SDK 运行时双入口**：`packages/sdk/index.js` 提供纯 JS 的 `define*` 实现；`package.json` 的 `exports.types` 指向 `src/index.ts`，运行时 `import` / `default` 指向 `index.js`。复制到用户目录后不再依赖 Node 类型剥离。

## 备选方案

1. 安装时只覆盖目标目录、不做 staging：实现简单，但复制失败会破坏已安装版本，否决。
2. 让 Node 允许 `node_modules` 下类型剥离：需要改宿主运行时参数，影响所有依赖，否决。
3. 把 SDK 编译成 dist 后再复制：需要把 SDK 构建纳入每次桌面构建与测试链路，成本更高；当前 SDK 运行时只有 6 个 identity 函数，独立 JS 入口更小，否决编译方案。
4. 覆盖关系保留“最后写入者”单槽：无法恢复旧贡献点，否决。

## 后果

- 好处：插件升级立即生效；安装失败不丢旧版本；覆盖者禁用后功能回退可预测；真实市场安装可 `active` 装载。
- 代价：安装目录多出 `.staging` / `.backup` 生命周期管理；同一 id 的旧版本不再保留（需要回滚时重新安装旧包）。
- 约束：插件运行时只应依赖 SDK 的 `define*` 与类型；若未来 SDK 增加非 identity 的运行时 API，必须同步维护 `index.js` 与 `src/index.ts`，并由契约测试覆盖。

## 回滚方案

删除 `.staging` / `.backup` 逻辑与版本比较，恢复单目录覆盖；将 `agent` / `stage` 恢复单槽注册；把 `packages/sdk/package.json` 的 `main` / `exports` 指回 `src/index.ts`。回滚后必须重跑真实市场安装、同版本重装、覆盖插件启停与 20 个示例插件装卸测试。
