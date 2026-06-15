export const workflowMcpSourcePath = "src/workflow/mcp-contract.ts" as const

export const approvedWorkflowMcpToolNames = [
  "opencode.agents.discover",
  "workflow.bootstrapSameWorkspace",
  "workflow.create",
  "workflow.approve",
  "workflow.status",
  "workflow.pause",
  "workflow.resume",
  "workflow.stop",
  "workflow.restartPhase",
  "opencode.session.start",
  "opencode.session.result",
  "opencode.session.cancel",
  "workspace.snapshot.create",
  "workspace.ownership.audit",
  "workspace.lease.escalate",
  "workspace.repairGate",
  "reviews.runReadOnly",
  "verification.record",
  "workflow.report",
] as const

export type WorkflowMcpToolName = (typeof approvedWorkflowMcpToolNames)[number]

export interface WorkflowMcpToolContract {
  name: WorkflowMcpToolName
  packagePath: typeof workflowMcpSourcePath
  boundary: "workflow-package-local"
}

export const workflowMcpToolContracts: WorkflowMcpToolContract[] = approvedWorkflowMcpToolNames.map((name) => ({
  name,
  packagePath: workflowMcpSourcePath,
  boundary: "workflow-package-local",
}))

export const workflowMcpWriteOwnership = [workflowMcpSourcePath] as const

export * as WorkflowMcpContract from "./mcp-contract"
