# ADR-0014：运行任务快照与流水线写锁边界

- **状态**：已接受
- **日期**：2026-12-08
- **决策者**：ThzxxArt / InkCube maintainers

## 背景

v0.1.13 已把 AI 写锁从全局收敛到项目级，但运行状态仍只存在于两个易失位置：

1. 主进程的 `ProjectOperationLocks` 与 `activeOperationControllers`；
2. 渲染进程的 `ink:pipeline:progress` 事件流。

窗口重载、页面重新挂载或长任务静默期会让渲染层丢失“后台还在跑”的事实：

- 顶栏运行条、书架/切换器运行标记消失；
- 夜航面板不知道后台夜航仍在运行，开始按钮可点但主进程会拒绝；
- 稿件台不知道项目写锁仍被占用，自动保存被拒绝后才报错；
- 用户找不到取消入口。

另外，单章生成/阶段任务的锁覆盖整本书，但实际只写本章；同一项目其他章节的草稿保存被误拒绝。

## 决策

1. **主进程运行任务快照**：
   - `ProjectOperationLocks` 保存 `key / kind / label / chapterNo / startedAt`；
   - 新增 `ink:runtime:snapshot`，返回 `RuntimeSnapshot { operations, at }`；
   - 锁开始/结束广播 `ink:runtime:changed`，scope 为 `runtime + pipeline`；
   - 渲染层 `useRuntimeStore` 在 App 启动、`sync.versions.runtime` 变化时刷新。
2. **恢复所有运行入口**：
   - 顶栏运行条在有快照但无阶段事件时显示“任务 · 章节 · 后台运行”，并提供取消；
   - 项目切换器新增“后台任务”区，列出项目、任务、章节，可直接中止；
   - 夜航标题栏与面板以快照为准；重载后可识别本项目/其他项目的后台夜航；
   - `sync.isBusy(projectId)` 合并快照与 pipeline 事件，稿件台、阶段按钮、P3/P5 落盘判断统一使用。
3. **按章节收窄草稿锁**：
   - 新增 `allowsDraftSaveWhileActive(operation, chapterNo)`；
   - 单章生成/阶段任务只拒绝本章 `chapterSaveDraft`，其他章节仍可保存；
   - 夜航（跨章）与蓝图（重建章卡）一律拒绝整书草稿保存；
   - 稿件台按当前任务章节决定编辑器是否只读，而不是整本书一律只读。
4. **流水线发送隔离**：`modelActivity / dataChanged / pipelineProgress / chapterGenerateProgress / blueprintProgress / nightRunProgress` 统一走 `sendToRenderer`，窗口销毁或发送失败只记录日志，不反向中断落盘。
5. **修正提交门锁释放**：`pipelineSubmit` 在解析 chapterNo 后才加锁，并使用 `operationStarted` 标记；校验失败或加锁失败时不会误释放已有阶段锁。

## 备选方案

1. **只在渲染层缓存 pipeline 事件**：重载即丢，无法解决窗口关闭/重开；否决。
2. **把运行任务写入项目数据库**：需要迁移、崩溃清理与多进程锁语义；本版运行状态属于进程内任务，快照足够。
3. **继续整书锁定草稿保存**：实现简单，但单章生成时无法编辑其他章，且切换项目会误报保存失败；否决。
4. **所有任务都可取消**：取消语义需区分阶段边界与强制中止；本版沿用 `run.cancel` 两段式，夜航/蓝图立即 abort。
5. **运行任务快照走主进程推送完整状态**：需要新增事件协议；本版用 `runtime` scope 触发拉取，避免事件乱序。

## 后果

- 好处：重载/切书后后台状态可恢复；取消入口统一；单章任务期间其他章节可继续写作；渲染层发送失败不再破坏流水线。
- 代价：新增 IPC 与 contract 类型；运行任务每次开始/结束多一次广播；稿件台需要同时理解快照与阶段事件。
- 约束：新增长任务必须通过 `beginProjectOperation` 加锁并填写取消键；新增运行标记必须读 `runtime.snapshot`，不得只依赖 pipeline 事件；不得把夜航/蓝图的草稿锁放宽。
- 测试：锁元数据、跨章草稿判定、E2E 重载恢复章节/夜航任务、取消后锁释放、真实 DeepSeek 单章归档与双项目并行归档。

## 回滚方案

移除 `runtimeSnapshot` IPC、`RuntimeStore` 与切换器任务区，恢复仅靠 pipeline 事件的运行标记；`chapterSaveDraft` 恢复整书锁；`pipelineSubmit` 恢复原加锁顺序。无数据库迁移。
