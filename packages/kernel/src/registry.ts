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
  overrides: string[]
}

interface SlotOptions {
  override?: boolean
}

/**
 * 贡献点注册表。
 *
 * - tool / gate 必须唯一，避免同名工具或门控产生歧义。
 * - agent / stage 允许后加载插件覆盖同名条目，覆盖关系会保留在 details() 中，
 *   供插件台展示“谁覆盖了谁”（FR-PLG-08 / FR-AGT-03）。
 * - UI 贡献点按 pluginId + slot + id 唯一，禁用插件时必须精确移除自己的条目。
 */
export class ContributionRegistry {
  private readonly tools = new Map<string, RegistrySlot<ToolDefinition>>()
  private readonly agents = new Map<string, RegistrySlot<AgentDefinitionLike>>()
  private readonly gates = new Map<string, RegistrySlot<GateDefinitionLike>>()
  private readonly stages = new Map<string, RegistrySlot<StageDefinitionLike>>()
  readonly ui = new Map<string, { slot: UiSlot; contribution: UiContribution; pluginId: string }>()
  private readonly disposers: Array<() => void> = []

  registerTool(tool: ToolDefinition, pluginId = 'unknown'): () => void {
    return this.registerUnique(this.tools, tool.name, tool, pluginId, `tool ${tool.name}`)
  }

  registerAgent(agent: AgentDefinitionLike, pluginId = 'unknown'): () => void {
    return this.registerUnique(
      this.agents,
      String(agent.id),
      agent,
      pluginId,
      `agent ${String(agent.id)}`,
      { override: true },
    )
  }

  registerGate(gate: GateDefinitionLike, pluginId = 'unknown'): () => void {
    return this.registerUnique(this.gates, gate.id, gate, pluginId, `gate ${gate.id}`)
  }

  registerStage(stage: StageDefinitionLike, pluginId = 'unknown'): () => void {
    return this.registerUnique(this.stages, stage.id, stage, pluginId, `stage ${stage.id}`, {
      override: true,
    })
  }

  registerUi(slot: UiSlot, contribution: UiContribution, pluginId = 'unknown'): () => void {
    const key = `${pluginId}:${slot}:${contribution.id}`
    if (this.ui.has(key)) throw new Error(`UI 贡献点重复：${key}`)
    this.ui.set(key, { slot, contribution, pluginId })
    const disposer = (): void => {
      this.ui.delete(key)
    }
    this.disposers.push(disposer)
    return disposer
  }

  getTool(name: string): ToolDefinition | undefined {
    return this.tools.get(name)?.value
  }

  getAgent(id: string): AgentDefinitionLike | undefined {
    return this.agents.get(id)?.value
  }

  getGate(id: string): GateDefinitionLike | undefined {
    return this.gates.get(id)?.value
  }

  listGates(): GateDefinitionLike[] {
    return [...this.gates.values()].map((entry) => entry.value)
  }

  getStage(id: string): StageDefinitionLike | undefined {
    return this.stages.get(id)?.value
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
        ...(slot.overrides.length ? { overrides: [...slot.overrides] } : {}),
      }))
    return {
      tools: entries(this.tools, (tool) => tool.title),
      agents: entries(this.agents, (agent) => agent.title),
      gates: entries(this.gates, (gate) => gate.title),
      stages: entries(this.stages, (stage) => stage.title),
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

  assertEmpty(): void {
    const snapshot = this.snapshot()
    if (Object.values(snapshot).some((count) => count !== 0)) {
      throw new Error(`贡献点未清空：${JSON.stringify(snapshot)}`)
    }
  }

  disposeAll(): void {
    for (const disposer of [...this.disposers].reverse()) disposer()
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
    options: SlotOptions = {},
  ): () => void {
    const existing = map.get(key)
    if (existing && !options.override) throw new Error(`贡献点重复：${label}`)
    const overrides = existing ? [...new Set([...existing.overrides, existing.pluginId])] : []
    map.set(key, { value, pluginId, overrides })
    const disposer = (): void => {
      const current = map.get(key)
      // 被覆盖的旧插件卸载时不得误删新插件的贡献点。
      if (current?.value !== value || current.pluginId !== pluginId) return
      map.delete(key)
    }
    this.disposers.push(disposer)
    return disposer
  }
}
