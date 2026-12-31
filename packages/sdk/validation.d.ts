export function validatePluginDefinition(definition: unknown): void
export function assertPluginDefinitionMatchesManifest(
  definition: unknown,
  manifest: { id: string; name: string; version: string },
): void
export function validateToolDefinition(tool: unknown): void
export function validateAgentDefinition(agent: unknown): void
export function validateGateDefinition(gate: unknown): void
export function validateStageDefinition(stage: unknown): void
export function validateUiContribution(contribution: unknown): void
export function toolArgsPass(
  tool: { validate?: (args: unknown) => unknown },
  args: unknown,
): boolean
