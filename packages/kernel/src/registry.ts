import type { UiSlot } from '@inkcube/contract'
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

export class ContributionRegistry {
  private readonly tools = new Map<string, ToolDefinition>()
  private readonly agents = new Map<string, AgentDefinitionLike>()
  private readonly gates = new Map<string, GateDefinitionLike>()
  private readonly stages = new Map<string, StageDefinitionLike>()
  readonly ui = new Map<string, { slot: UiSlot; contribution: UiContribution; pluginId: string }>()
  private readonly disposers: Array<() => void> = []

  registerTool(tool: ToolDefinition): () => void {
    return this.registerUnique(this.tools, tool.name, tool, `tool ${tool.name}`)
  }

  registerAgent(agent: AgentDefinitionLike): () => void {
    return this.registerUnique(this.agents, String(agent.id), agent, `agent ${String(agent.id)}`)
  }

  registerGate(gate: GateDefinitionLike): () => void {
    return this.registerUnique(this.gates, gate.id, gate, `gate ${gate.id}`)
  }

  registerStage(stage: StageDefinitionLike): () => void {
    return this.registerUnique(this.stages, stage.id, stage, `stage ${stage.id}`)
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
    return this.tools.get(name)
  }

  getAgent(id: string): AgentDefinitionLike | undefined {
    return this.agents.get(id)
  }

  getGate(id: string): GateDefinitionLike | undefined {
    return this.gates.get(id)
  }

  listGates(): GateDefinitionLike[] {
    return [...this.gates.values()]
  }

  getStage(id: string): StageDefinitionLike | undefined {
    return this.stages.get(id)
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

  private registerUnique<T>(map: Map<string, T>, key: string, value: T, label: string): () => void {
    if (map.has(key)) throw new Error(`贡献点重复：${label}`)
    map.set(key, value)
    const disposer = (): void => {
      map.delete(key)
    }
    this.disposers.push(disposer)
    return disposer
  }
}
