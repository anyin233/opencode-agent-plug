import { approvedWorkflowMcpToolNames } from "./mcp-contract"

export const packageLocalWorkflowBuildPrefixes = ["src/workflow/", "dist/workflow/", "build/workflow/"] as const

export type PackageLocalWorkflowBuildPrefix = (typeof packageLocalWorkflowBuildPrefixes)[number]

export interface WorkflowPluginConfig {
  entrypoint: `${PackageLocalWorkflowBuildPrefix}${string}`
  mcpServer: `${PackageLocalWorkflowBuildPrefix}${string}`
  mcpCommand: readonly string[]
  toolNames: typeof approvedWorkflowMcpToolNames
}

export const workflowPluginConfig: WorkflowPluginConfig = {
  entrypoint: "src/workflow/plugin-contract.ts",
  mcpServer: "src/workflow/mcp-server.ts",
  mcpCommand: ["opencode-workflow-mcp"],
  toolNames: approvedWorkflowMcpToolNames,
}

export const workflowFeatureWriteOwnership = [
  "src/workflow/mcp-contract.ts",
  "src/workflow/plugin-contract.ts",
  "src/workflow/mcp-server.ts",
  "targets/claude-plugin/.claude-plugin/plugin.json",
  "targets/claude-plugin/.mcp.json",
  "targets/claude-plugin/skills/opencode-workflow/SKILL.md",
  "targets/codex-plugin/.codex-plugin/plugin.json",
  "targets/codex-plugin/.mcp.json",
  "targets/codex-plugin/skills/opencode-workflow/SKILL.md",
  "targets/opencode/.opencode/skills/opencode-workflow/SKILL.md",
  "targets/opencode/examples/opencode.jsonc",
] as const

export function isPackageLocalWorkflowBuildPath(path: string): path is `${PackageLocalWorkflowBuildPrefix}${string}` {
  return packageLocalWorkflowBuildPrefixes.some((prefix) => path.startsWith(prefix))
}

export * as WorkflowPluginContract from "./plugin-contract"
