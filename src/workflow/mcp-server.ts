import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js"
import { z } from "zod"
import { expectedPackageRoot, expectedWorktreeRoot } from "./bootstrap"
import { approvedWorkflowMcpToolNames, workflowMcpToolContracts, type WorkflowMcpToolContract, type WorkflowMcpToolName } from "./mcp-contract"
import { createWorkflowRunner } from "./runner"
import type {
  WorkflowBootstrapSameWorkspaceRequest,
  WorkflowBootstrapSameWorkspaceResult,
  WorkflowCancelSessionRequest,
  WorkflowCancelSessionResult,
  WorkflowCreateRequest,
  WorkflowCreateResult,
  WorkflowMutationResult,
  WorkflowRepairGateRequest,
  WorkflowRestartPhaseRequest,
  WorkflowRunStatus,
  WorkflowRunMutationRequest,
  WorkflowRunner,
  WorkflowSessionResult,
  WorkflowSessionResultRequest,
  WorkflowStatusRequest,
} from "./runner"
import { createOpenCodeAdapter, type OpenCodeAgent, type OpenCodeRequest, type OpenCodeResponse, type OpenCodeSession, type OpenCodeStartSessionInput, type OpenCodeTransport } from "./opencode-adapter"
import type {
  LeaseEscalation,
  LeaseEscalationResult,
  RepairGateState,
  ReviewMutationResult,
  WorkspaceAuditRequest,
  WorkspaceAuditResult,
  WorkspaceSnapshot,
  WorkspaceSnapshotInput,
} from "./workspace-audit"

export interface WorkflowMcpServerOptions {
  runner: WorkflowRunner
}

export interface WorkflowMcpServer {
  boundary: "workflow-package-local"
  listTools(): WorkflowMcpToolContract[]
  callTool<Name extends WorkflowMcpToolName>(name: Name, input?: unknown): Promise<WorkflowMcpToolResultFor<Name>>
}

export type WorkflowMcpToolResultFor<Name extends WorkflowMcpToolName> = Name extends "opencode.agents.discover"
  ? OpenCodeAgent[]
  : Name extends "workflow.bootstrapSameWorkspace"
    ? WorkflowBootstrapSameWorkspaceResult
    : Name extends "workflow.create"
      ? WorkflowCreateResult
      : Name extends "workflow.approve" | "workflow.pause" | "workflow.resume" | "workflow.stop" | "workflow.restartPhase"
        ? WorkflowMutationResult
        : Name extends "workflow.status" | "workflow.report"
          ? WorkflowRunStatus
          : Name extends "opencode.session.start"
            ? OpenCodeSession
            : Name extends "opencode.session.result"
              ? WorkflowSessionResult
              : Name extends "opencode.session.cancel"
                ? WorkflowCancelSessionResult
                : Name extends "workspace.snapshot.create"
                  ? WorkspaceSnapshot
                  : Name extends "workspace.ownership.audit"
                    ? WorkspaceAuditResult
                    : Name extends "workspace.lease.escalate"
                      ? LeaseEscalationResult
                      : Name extends "workspace.repairGate"
                        ? RepairGateState
                        : Name extends "reviews.runReadOnly"
                          ? ReviewMutationResult
                          : { ok: true; evidence: unknown }

type WorkflowMcpToolResult = WorkflowMcpToolResultFor<WorkflowMcpToolName>

const workflowSdkInputSchema = {
  runId: z.string().optional(),
  idempotencyKey: z.string().optional(),
  worktreeRoot: z.string().optional(),
  packageRoot: z.string().optional(),
  repositoryRoot: z.string().optional(),
  runtimeStateDir: z.string().optional(),
  dirtyFiles: z.array(z.string()).optional(),
  approvedDirtyFiles: z.array(z.string()).optional(),
  packageCommands: z.array(z.unknown()).optional(),
  server: z.unknown().optional(),
  caps: z.unknown().optional(),
  task0RedEvidence: z.array(z.unknown()).optional(),
  protectedRedTests: z.array(z.string()).optional(),
  baseline: z.unknown().optional(),
  slices: z.array(z.unknown()).optional(),
  phase: z.string().optional(),
  profilePreferences: z.array(z.string()).optional(),
  id: z.string().optional(),
  location: z.unknown().optional(),
  model: z.unknown().optional(),
  sessionId: z.string().optional(),
  sliceId: z.string().optional(),
  reason: z.string().optional(),
  timeoutMs: z.number().optional(),
  files: z.unknown().optional(),
  changedFiles: z.array(z.string()).optional(),
  blockingFiles: z.array(z.string()).optional(),
}

export function createWorkflowMcpServer(options: WorkflowMcpServerOptions): WorkflowMcpServer {
  return {
    boundary: "workflow-package-local",
    listTools: () => workflowMcpToolContracts,
    callTool: (name, input) => callWorkflowTool(options.runner, name, input),
  }
}

export function createWorkflowSdkMcpServer(runner = createDefaultWorkflowRunner()): McpServer {
  const server = new McpServer({ name: "opencode-workflow", version: "1.0.0" })
  for (const tool of workflowMcpToolContracts) {
    server.registerTool(
      tool.name,
      {
        description: `Package-local OpenCode workflow tool: ${tool.name}`,
        inputSchema: workflowSdkInputSchema,
      },
      async (input) => ({
        content: [
          {
            type: "text",
            text: JSON.stringify(await callWorkflowToolUnchecked(runner, tool.name, input)),
          },
        ],
      }),
    )
  }

  return server
}

export async function runWorkflowMcpStdio(runner = createDefaultWorkflowRunner()): Promise<void> {
  await createWorkflowSdkMcpServer(runner).connect(new StdioServerTransport())
}

function createDefaultWorkflowRunner(): WorkflowRunner {
  return createWorkflowRunner({
    worktreeRoot: expectedWorktreeRoot,
    packageRoot: expectedPackageRoot,
    repositoryRoot: expectedWorktreeRoot,
    runtimeStateDir: process.env.OPENCODE_WORKFLOW_STATE_DIR ?? "/tmp/opencode-workflow",
    adapter: createOpenCodeAdapter({ transport: createFetchTransport(process.env.OPENCODE_WORKFLOW_BASE_URL ?? "http://127.0.0.1:4096") }),
  })
}

function createFetchTransport(baseUrl: string): OpenCodeTransport {
  return {
    request: async (request) => {
      const response = await fetch(requestUrl(baseUrl, request), requestInit(request))
      return responseBody(response)
    },
  }
}

function requestUrl(baseUrl: string, request: OpenCodeRequest): URL {
  const url = new URL(request.path, baseUrl)
  for (const [key, value] of Object.entries(request.query ?? {})) {
    if (value !== undefined) url.searchParams.set(key, String(value))
  }
  return url
}

function requestInit(request: OpenCodeRequest): RequestInit {
  return {
    method: request.method,
    headers: request.body === undefined ? undefined : { "content-type": "application/json" },
    body: request.body === undefined ? undefined : JSON.stringify(request.body),
  }
}

async function responseBody(response: Response): Promise<OpenCodeResponse> {
  const text = await response.text()
  return { status: response.status, body: text.length === 0 ? undefined : JSON.parse(text) }
}

if (import.meta.main) await runWorkflowMcpStdio()

async function callWorkflowTool<Name extends WorkflowMcpToolName>(
  runner: WorkflowRunner,
  name: Name,
  input: unknown,
): Promise<WorkflowMcpToolResultFor<Name>> {
  return callWorkflowToolUnchecked(runner, name, input) as Promise<WorkflowMcpToolResultFor<Name>>
}

async function callWorkflowToolUnchecked(runner: WorkflowRunner, name: WorkflowMcpToolName, input: unknown): Promise<WorkflowMcpToolResult> {
  if (!approvedWorkflowMcpToolNames.includes(name)) throw new Error(`workflow MCP tool is not approved: ${name}`)
  assertWorkflowMcpInput(name, input)

  switch (name) {
    case "opencode.agents.discover":
      return runner.discoverAgents()
    case "workflow.bootstrapSameWorkspace":
      return runner.bootstrapSameWorkspace(input as WorkflowBootstrapSameWorkspaceRequest)
    case "workflow.create":
      return runner.create(input as WorkflowCreateRequest)
    case "workflow.approve":
      return runner.approve(input as WorkflowRunMutationRequest)
    case "workflow.status":
      return runner.status(input as WorkflowStatusRequest)
    case "workflow.pause":
      return runner.pause(input as WorkflowRunMutationRequest)
    case "workflow.resume":
      return runner.resume(input as WorkflowRunMutationRequest)
    case "workflow.stop":
      return runner.stop(input as WorkflowRunMutationRequest)
    case "workflow.restartPhase":
      return runner.restartPhase(input as WorkflowRestartPhaseRequest)
    case "opencode.session.start":
      return runner.startSession(input as OpenCodeStartSessionInput)
    case "opencode.session.result":
      return runner.sessionResult(input as WorkflowSessionResultRequest)
    case "opencode.session.cancel":
      return runner.cancelSession(input as WorkflowCancelSessionRequest)
    case "workspace.snapshot.create":
      return runner.createWorkspaceSnapshot(input as WorkspaceSnapshotInput)
    case "workspace.ownership.audit":
      return runner.auditOwnership(input as WorkspaceAuditRequest)
    case "workspace.lease.escalate":
      return runner.requestLeaseEscalation(input as LeaseEscalation)
    case "workspace.repairGate":
      return runner.enterRepairGate(input as WorkflowRepairGateRequest)
    case "reviews.runReadOnly":
      return runner.runReadOnlyReview(input as Parameters<WorkflowRunner["runReadOnlyReview"]>[0])
    case "verification.record":
      return runner.recordVerification(input)
    case "workflow.report":
      return runner.report(input as WorkflowStatusRequest)
  }
}

function assertWorkflowMcpInput(name: WorkflowMcpToolName, input: unknown): void {
  if (name === "opencode.agents.discover") return
  if (name === "verification.record") return
  if (!isRecord(input)) throw new Error(`invalid workflow MCP input for ${name}`)
  if (toolsWithRunId.has(name) && !isString(input.runId)) throw new Error(`invalid workflow MCP input for ${name}: runId is required`)
  if (toolsWithIdempotencyKey.has(name) && !isString(input.idempotencyKey)) {
    throw new Error(`invalid workflow MCP input for ${name}: idempotencyKey is required`)
  }
  if (name === "workflow.bootstrapSameWorkspace") assertBootstrapInput(name, input)
  if (name === "workflow.create") assertCreateInput(name, input)
  if (name === "workflow.restartPhase" && !isString(input.phase)) throw new Error(`invalid workflow MCP input for ${name}: phase is required`)
  if (name === "opencode.session.start") assertSessionStartInput(name, input)
  if (name === "opencode.session.result" && !isString(input.sessionId)) {
    throw new Error(`invalid workflow MCP input for ${name}: sessionId is required`)
  }
  if (name === "opencode.session.cancel" && (!isString(input.sessionId) || !isString(input.sliceId) || !isString(input.reason))) {
    throw new Error(`invalid workflow MCP input for ${name}: sessionId, sliceId, and reason are required`)
  }
  if (name === "workspace.snapshot.create") assertWorkspaceSnapshotCreateInput(name, input)
  if (name === "workspace.ownership.audit") assertWorkspaceOwnershipAuditInput(name, input)
  if (name === "workspace.lease.escalate") assertWorkspaceLeaseEscalationInput(name, input)
  if (name === "workspace.repairGate") assertWorkspaceRepairGateInput(name, input)
  if (name === "reviews.runReadOnly") assertReadOnlyReviewInput(name, input)
}

function assertBootstrapInput(name: WorkflowMcpToolName, input: Record<string, unknown>): void {
  if (!isString(input.worktreeRoot) || !isString(input.packageRoot) || !isString(input.repositoryRoot) || !isString(input.runtimeStateDir)) {
    throw new Error(`invalid workflow MCP input for ${name}: workspace paths are required`)
  }
  if (!isStringArray(input.dirtyFiles) || !isStringArray(input.approvedDirtyFiles)) {
    throw new Error(`invalid workflow MCP input for ${name}: dirty file arrays are required`)
  }
  if (!isPackageCommandArray(input.packageCommands)) throw new Error(`invalid workflow MCP input for ${name}: packageCommands are required`)
  if (input.server !== undefined && !isServerConfig(input.server)) throw new Error(`invalid workflow MCP input for ${name}: server is invalid`)
}

function assertCreateInput(name: WorkflowMcpToolName, input: Record<string, unknown>): void {
  if (!isString(input.worktreeRoot) || !isString(input.packageRoot) || !isString(input.repositoryRoot) || !isString(input.runtimeStateDir)) {
    throw new Error(`invalid workflow MCP input for ${name}: workspace paths are required`)
  }
  if (!isCaps(input.caps)) throw new Error(`invalid workflow MCP input for ${name}: caps are required`)
  if (!isPackageCommandArray(input.packageCommands)) throw new Error(`invalid workflow MCP input for ${name}: packageCommands are required`)
  if (!Array.isArray(input.task0RedEvidence)) throw new Error(`invalid workflow MCP input for ${name}: task0RedEvidence is required`)
  if (!isStringArray(input.protectedRedTests)) throw new Error(`invalid workflow MCP input for ${name}: protectedRedTests are required`)
  if (!isRecord(input.baseline)) throw new Error(`invalid workflow MCP input for ${name}: baseline is required`)
  if (!Array.isArray(input.slices)) throw new Error(`invalid workflow MCP input for ${name}: slices are required`)
}

function assertSessionStartInput(name: WorkflowMcpToolName, input: Record<string, unknown>): void {
  if (!isStringArray(input.profilePreferences)) throw new Error(`invalid workflow MCP input for ${name}: profilePreferences is required`)
  if (input.location !== undefined && !isSessionLocation(input.location)) {
    throw new Error(`invalid workflow MCP input for ${name}: location is invalid`)
  }
}

/**
 * Validates the snapshot creation payload before it reaches snapshot hashing.
 * @param name MCP tool name used in the validation error
 * @param input parsed MCP input object
 */
function assertWorkspaceSnapshotCreateInput(name: WorkflowMcpToolName, input: Record<string, unknown>): void {
  if (!isTextRecord(input.files)) throw new Error(`invalid workflow MCP input for ${name}: files are required`)
}

/**
 * Validates ownership audit inputs before comparing workspace snapshots.
 * @param name MCP tool name used in the validation error
 * @param input parsed MCP input object
 */
function assertWorkspaceOwnershipAuditInput(name: WorkflowMcpToolName, input: Record<string, unknown>): void {
  if (!isWorkspaceSnapshot(input.baseline) || !isWorkspaceSnapshot(input.current)) {
    throw new Error(`invalid workflow MCP input for ${name}: baseline and current snapshots are required`)
  }
  if (!isSliceOwnershipArray(input.ownership)) throw new Error(`invalid workflow MCP input for ${name}: ownership is required`)
  if (input.generatedFiles !== undefined && !isStringArray(input.generatedFiles)) {
    throw new Error(`invalid workflow MCP input for ${name}: generatedFiles is invalid`)
  }
}

/**
 * Validates lease escalation inputs before normalizing requested paths.
 * @param name MCP tool name used in the validation error
 * @param input parsed MCP input object
 */
function assertWorkspaceLeaseEscalationInput(name: WorkflowMcpToolName, input: Record<string, unknown>): void {
  if (!isString(input.sessionId) || !isString(input.sliceId) || !isStringArray(input.requestedFiles) || !isString(input.reason)) {
    throw new Error(`invalid workflow MCP input for ${name}: sessionId, sliceId, requestedFiles, and reason are required`)
  }
}

/**
 * Validates repair gate details beyond the generic runId requirement.
 * @param name MCP tool name used in the validation error
 * @param input parsed MCP input object
 */
function assertWorkspaceRepairGateInput(name: WorkflowMcpToolName, input: Record<string, unknown>): void {
  if (!isString(input.reason) || !isStringArray(input.blockingFiles)) {
    throw new Error(`invalid workflow MCP input for ${name}: reason and blockingFiles are required`)
  }
}

/**
 * Validates read-only review mutation checks before diffing snapshots.
 * @param name MCP tool name used in the validation error
 * @param input parsed MCP input object
 */
function assertReadOnlyReviewInput(name: WorkflowMcpToolName, input: Record<string, unknown>): void {
  if (!isString(input.sessionId) || !isWorkspaceSnapshot(input.before) || !isWorkspaceSnapshot(input.after)) {
    throw new Error(`invalid workflow MCP input for ${name}: sessionId, before, and after are required`)
  }
}

const toolsWithRunId = new Set<WorkflowMcpToolName>([
  "workflow.create",
  "workflow.approve",
  "workflow.status",
  "workflow.pause",
  "workflow.resume",
  "workflow.stop",
  "workflow.restartPhase",
  "opencode.session.result",
  "opencode.session.cancel",
  "workspace.repairGate",
  "workflow.report",
])

const toolsWithIdempotencyKey = new Set<WorkflowMcpToolName>([
  "workflow.create",
  "workflow.approve",
  "workflow.pause",
  "workflow.resume",
  "workflow.stop",
  "workflow.restartPhase",
])

function isRecord(input: unknown): input is Record<string, unknown> {
  return typeof input === "object" && input !== null && !Array.isArray(input)
}

function isString(input: unknown): input is string {
  return typeof input === "string" && input.length > 0
}

function isStringArray(input: unknown): input is string[] {
  return Array.isArray(input) && input.every(isString)
}

function isPackageCommandArray(input: unknown): boolean {
  return Array.isArray(input) && input.every((command) => isRecord(command) && isString(command.command) && isString(command.cwd))
}

/**
 * Checks that object values are strings while allowing empty file contents.
 * @param input value to inspect
 * @returns true when input is a record of string values
 */
function isTextRecord(input: unknown): boolean {
  return isRecord(input) && Object.values(input).every((value) => typeof value === "string")
}

/**
 * Checks the stored workspace snapshot shape used by audit and review tools.
 * @param input value to inspect
 * @returns true when input has a files record of path/hash records
 */
function isWorkspaceSnapshot(input: unknown): boolean {
  return isRecord(input) && isWorkspaceSnapshotFiles(input.files)
}

/**
 * Checks that each snapshot file entry has required path and hash fields.
 * @param input value to inspect
 * @returns true when input is a valid snapshot files record
 */
function isWorkspaceSnapshotFiles(input: unknown): boolean {
  return isRecord(input) && Object.values(input).every((record) => isRecord(record) && isString(record.path) && isString(record.hash))
}

/**
 * Checks that ownership entries declare a session, slice, and owned/generated file lists.
 * @param input value to inspect
 * @returns true when input is an array of ownership records
 */
function isSliceOwnershipArray(input: unknown): boolean {
  return Array.isArray(input) && input.every((owner) => isRecord(owner) && isString(owner.sessionId) && isString(owner.sliceId) && isStringArray(owner.ownedFiles) && isStringArray(owner.generatedFiles))
}

function isCaps(input: unknown): boolean {
  return (
    isRecord(input) &&
    isNumber(input.maxParallelSessions) &&
    isNumber(input.maxPromptBytes) &&
    isNumber(input.maxChangedFilesPerSlice)
  )
}

function isServerConfig(input: unknown): boolean {
  if (!isRecord(input) || !isString(input.mode)) return false
  if (input.mode === "attach") return isString(input.baseUrl)
  return input.mode === "start" && isString(input.command) && isString(input.cwd)
}

function isSessionLocation(input: unknown): boolean {
  return isRecord(input) && (input.directory === undefined || isString(input.directory)) && (input.workspace === undefined || isString(input.workspace))
}

function isNumber(input: unknown): input is number {
  return typeof input === "number" && Number.isFinite(input)
}

export * as WorkflowMcpServer from "./mcp-server"
