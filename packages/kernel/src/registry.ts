import type { PluginRegistryDetails, UiSlot } from '@inkcube/contract'
import type {
  AgentDefinitionLike,
  GateDefinitionLike,
  StageDefinitionLike,
  ToolDefinition,
  UiContribution,
} from '@inkcube/sdk'

export interface ContributionSnapshot {
  tools: number
  agents: number
  gates: number
  stages: number
  ui: number
}

interface RegistrySlot<T> {
  value: T
  pluginId: string
}

interface OverrideEntry<T> {
  value: T
  pluginId: string
}

interface OverrideSlot<T> {
  entries: OverrideEntry<T>[]
  history: string[]
}

interface RegisteredDisposer {
  pluginId: string
  dispose: () => void
}

/**
 * 贡献点注册表。
 *
 * - tool / gate 必须唯一，避免同名工具或门控产生歧义。
 * - agent / stage 允许后加载插件覆盖同名条目；覆盖采用栈结构，覆盖者卸载后
 *   自动回退到前一个仍存活的贡献点，而不是直接删除整个条目。
 * - UI 贡献点按 pluginId + slot + id 唯一，禁用插件时必须精确移除自己的条目。
 */
export class ContributionRegistry {
  private readonly tools = new Map<string, RegistrySlot<ToolDefinition>>()
  private readonly agents = new Map<string, OverrideSlot<AgentDefinitionLike>>()
  private readonly gates = new Map<string, RegistrySlot<GateDefinitionLike>>()
  private readonly stages = new Map<string, OverrideSlot<StageDefinitionLike>>()
  readonly ui = new Map<string, { slot: UiSlot; contribution: UiContribution; pluginId: string }>()
  private readonly disposers: RegisteredDisposer[] = []

  registerTool(tool: ToolDefinition, pluginId = 'unknown'): () => void {
    return this.registerUnique(this.tools, tool.name, tool, pluginId, `tool ${tool.name}`)
  }

  registerAgent(agent: AgentDefinitionLike, pluginId = 'unknown'): () => void {
    return this.registerOverride(this.agents, String(agent.id), agent, pluginId)
  }

  registerGate(gate: GateDefinitionLike, pluginId = 'unknown'): () => void {
    return this.registerUnique(this.gates, gate.id, gate, pluginId, `gate ${gate.id}`)
  }

  registerStage(stage: StageDefinitionLike, pluginId = 'unknown'): () => void {
    return this.registerOverride(this.stages, stage.id, stage, pluginId)
  }

  registerUi(slot: UiSlot, contribution: UiContribution, pluginId = 'unknown'): () => void {
    const key = `${pluginId}:${slot}:${contribution.id}`
    if (this.ui.has(key)) throw new Error(`UI 贡献点重复：${key}`)
    this.ui.set(key, { slot, contribution, pluginId })
    const disposer = (): void => {
      this.forgetDisposer(disposer)
      const current = this.ui.get(key)
      // 旧闭包可能在同 key 重新注册后才被调用；只删除自己那一份。
      if (current?.contribution !== contribution || current.pluginId !== pluginId) return
      this.ui.delete(key)
    }
    this.disposers.push({ pluginId, dispose: disposer })
    return disposer
  }

  getTool(name: string): ToolDefinition | undefined {
    return this.tools.get(name)?.value
  }

  /** 工具归属插件；渲染进程 IPC 只允许调用随包内置插件的工具。 */
  getToolOwner(name: string): string | undefined {
    return this.tools.get(name)?.pluginId
  }

  getAgent(id: string): AgentDefinitionLike | undefined {
    return this.agents.get(id)?.entries.at(-1)?.value
  }

  getGate(id: string): GateDefinitionLike | undefined {
    return this.gates.get(id)?.value
  }

  listGates(): GateDefinitionLike[] {
    return [...this.gates.values()].map((entry) => entry.value)
  }

  getStage(id: string): StageDefinitionLike | undefined {
    return this.stages.get(id)?.entries.at(-1)?.value
  }

  listUi(slot?: UiSlot): UiContribution[] {
    return [...this.ui.values()]
      .filter((entry) => slot === undefined || entry.slot === slot)
      .map((entry) => entry.contribution)
  }

  listUiDetailed(slot?: UiSlot): Array<{
    pluginId: string
    slot: UiSlot
    contribution: UiContribution
  }> {
    return [...this.ui.values()]
      .filter((entry) => slot === undefined || entry.slot === slot)
      .map((entry) => ({
        pluginId: entry.pluginId,
        slot: entry.slot,
        contribution: entry.contribution,
      }))
  }

  details(): PluginRegistryDetails {
    const entries = <T>(map: Map<string, RegistrySlot<T>>, title: (value: T) => string) =>
      [...map.entries()].map(([id, slot]) => ({
        id,
        title: title(slot.value),
        pluginId: slot.pluginId,
      }))
    const overrideEntries = <T>(map: Map<string, OverrideSlot<T>>, title: (value: T) => string) =>
      [...map.entries()].map(([id, slot]) => {
        const active = slot.entries.at(-1)
        const activeIndex = active ? slot.history.indexOf(active.pluginId) : -1
        // 历史 owner 记录“曾经覆盖过”的关系；entry 栈记录“当前仍在栈里的前一层”。
        // 两者合并后排除当前活跃 owner，既能在覆盖者卸载后保留历史，也能处理
        // 同一插件重新注册到另一个覆盖者之上的情况。
        const layered: string[] = []
        for (const entry of slot.entries.slice(0, -1)) {
          if (entry.pluginId !== active?.pluginId) layered.push(entry.pluginId)
        }
        const historical = activeIndex > 0 ? slot.history.slice(0, activeIndex) : []
        const overrides = [...new Set([...layered, ...historical])].filter(
          (pluginId) => pluginId !== active?.pluginId,
        )
        return {
          id,
          title: active ? title(active.value) : '',
          pluginId: active?.pluginId ?? 'unknown',
          ...(overrides.length ? { overrides } : {}),
        }
      })
    return {
      tools: entries(this.tools, (tool) => tool.title),
      agents: overrideEntries(this.agents, (agent) => agent.title),
      gates: entries(this.gates, (gate) => gate.title),
      stages: overrideEntries(this.stages, (stage) => stage.title),
    }
  }

  snapshot(): ContributionSnapshot {
    return {
      tools: this.tools.size,
      agents: this.agents.size,
      gates: this.gates.size,
      stages: this.stages.size,
      ui: this.ui.size,
    }
  }

  /** 仅用于生命周期测试：手动 dispose 后不应继续在数组中保留闭包。 */
  disposerCount(): number {
    return this.disposers.length
  }

  assertEmpty(): void {
    const snapshot = this.snapshot()
    if (Object.values(snapshot).some((count) => count !== 0)) {
      throw new Error(`贡献点未清空：${JSON.stringify(snapshot)}`)
    }
  }

  /**
   * 只回收某个插件的贡献点。
   *
   * 插件卸载超时或子进程崩溃时，`runtime.dispose()` 可能无法跑完；调用方
   * 必须能按 pluginId 兜底清理，避免插件已从列表消失但工具/门控仍可被调用。
   */
  disposePlugin(pluginId: string): void {
    for (const entry of [...this.disposers].reverse()) {
      if (entry.pluginId !== pluginId) continue
      entry.dispose()
    }
  }

  disposeAll(): void {
    for (const entry of [...this.disposers].reverse()) entry.dispose()
    this.disposers.length = 0
    this.tools.clear()
    this.agents.clear()
    this.gates.clear()
    this.stages.clear()
    this.ui.clear()
  }

  private registerUnique<T>(
    map: Map<string, RegistrySlot<T>>,
    key: string,
    value: T,
    pluginId: string,
    label: string,
  ): () => void {
    if (map.has(key)) throw new Error(`贡献点重复：${label}`)
    map.set(key, { value, pluginId })
    const disposer = (): void => {
      this.forgetDisposer(disposer)
      const current = map.get(key)
      if (current?.value !== value || current.pluginId !== pluginId) return
      map.delete(key)
    }
    this.disposers.push({ pluginId, dispose: disposer })
    return disposer
  }

  private forgetDisposer(disposer: () => void): void {
    const index = this.disposers.findIndex((entry) => entry.dispose === disposer)
    if (index >= 0) this.disposers.splice(index, 1)
  }

  private registerOverride<T>(
    map: Map<string, OverrideSlot<T>>,
    key: string,
    value: T,
    pluginId: string,
  ): () => void {
    const slot = map.get(key) ?? { entries: [], history: [] }
    slot.entries.push({ value, pluginId })
    slot.history = [...new Set([...slot.history, pluginId])]
    map.set(key, slot)
    const disposer = (): void => {
      this.forgetDisposer(disposer)
      const current = map.get(key)
      if (!current) return
      const index = current.entries.findIndex(
        (entry) => entry.value === value && entry.pluginId === pluginId,
      )
      if (index < 0) return
      current.entries.splice(index, 1)
      if (current.entries.length === 0) map.delete(key)
    }
    this.disposers.push({ pluginId, dispose: disposer })
    return disposer
  }
}
