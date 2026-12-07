# ADR-0008：风格包单一真相源与插件互斥展示

- **状态**：已接受
- **日期**：2026-12-07
- **决策者**：ThzxxArt / InkCube maintainers

## 背景

v0.1.8 前，8 个风格包存在三份数据：

1. `resources/styles/*.yaml`：完整指标与容差；
2. `packages/rules/src/detectors.ts` 的 `STYLE_TARGETS`：实际 R-S 判定；
3. 风格插件 UI 数据：又一份目标区间。

同时只有冷硬悬疑有插件，其余 7 个风格包没有页面/主题；所有风格插件如果同时注册主题，会由最后加载者覆盖全局令牌。

## 决策

1. **运行时单一来源**：`WorkspaceService.styleProfile()` 读取 `resources/styles/<id>.yaml`，`styleTargets()` 映射为 R-S-01/02/03/04/07/08；`GateContext.styleTargets` 传入 `detectStyle`。`STYLE_TARGETS` 仅作为无资源场景的回退。
2. **每个风格包一个内置插件**：插件只注册 `quality.column`、`stage.views`、`theme.tokens`，`data.stylePack` 标记归属；目标区间由 `style.profile` IPC 读取，不在插件里复制。
3. **按项目风格互斥**：`contributionAppliesToStyle()` 统一过滤侧边栏、质量列、主题令牌；只有当前项目 `stylePack` 对应的插件贡献点可见，非风格贡献点不受影响。
4. **风格页运行时画像**：`StyleProfileView` 通过 `style.profile` 读取目标与容差；直接打开不匹配的风格页显示提示，不应用其主题。

## 备选方案

1. 继续维护三份数据：改 YAML 不生效，必定再次漂移；否决。
2. 让 8 个风格插件的质量列/主题同时显示：8 个重复列与最后写入覆盖主题，UI 不可用；否决。
3. 只做一个通用风格插件，用项目字段动态切换：无法为每个风格包提供独立主题与插件清单；与“每个风格包一个内置插件”的要求不符；否决。

## 后果

- 好处：改 YAML 会真实影响 PG-14/R-S；插件页不再复制指标；主题/页面/列不会串风格。
- 代价：8 个风格插件默认全部装载但只有当前风格的贡献点可见；插件台会显示 10 个内置插件。
- 约束：新增风格包必须同时提供 YAML 与一个风格插件；插件不得再写第二份指标表；`style.profile` 是 UI 读取画像的唯一入口。

## 回滚方案

删除 `styleProfile/styleTargets` 与 `style.profile` IPC，恢复 `STYLE_TARGETS` 直接判定；移除风格插件互斥过滤；把 7 个新风格插件移出 `plugins/`。回滚后必须重跑 8 风格画像、PG-14、风格页与主题切换测试。
