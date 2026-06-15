import { dirname, relative, resolve } from "path"
import { fileURLToPath } from "url"
import { reportWorkflowStatus, transitionPhase, type RunState, type WorkflowStatus } from "./state"

export const expectedPackageRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..")
export const expectedWorktreeRoot = expectedPackageRoot

export type BootstrapFailureCheck =
  | "approval"
  | "worktreeRoot"
  | "packageRoot"
  | "runtimeStateDir"
  | "dirtyWorkspace"
  | "packageCommand"
  | "serverMode"

export type PackageCommandRejection = "cwd_not_package_root" | "escapes_package_root" | "root_bun_test"

export interface PackageCommand {
  command: string
  cwd: string
}

export type ServerConfig =
  | { mode: "attach"; baseUrl: string }
  | { mode: "start"; command: string; cwd: string }

export interface BootstrapRequest {
  worktreeRoot: string
  packageRoot: string
  repositoryRoot: string
  runtimeStateDir: string
  dirtyFiles: string[]
  approvedDirtyFiles: string[]
  packageCommands: PackageCommand[]
  server?: ServerConfig
  state: RunState
}

export type PackageCommandValidation = { ok: true } | { ok: false; reason: PackageCommandRejection }

export type BootstrapResult =
  | { ok: true; state: RunState; status: WorkflowStatus; sessionsStarted: 0 }
  | { ok: false; failedCheck: BootstrapFailureCheck; status: WorkflowStatus; sessionsStarted: 0 }

export function bootstrapSameWorkspace(request: BootstrapRequest): BootstrapResult {
  if (!request.state.approved) return refusal("approval", request.state)
  if (request.worktreeRoot !== expectedWorktreeRoot) return refusal("worktreeRoot", request.state)
  if (request.packageRoot !== expectedPackageRoot) return refusal("packageRoot", request.state)
  if (!isOutsideRepository(request.runtimeStateDir, request.repositoryRoot)) return refusal("runtimeStateDir", request.state)
  if (request.dirtyFiles.some((file) => !request.approvedDirtyFiles.includes(file))) return refusal("dirtyWorkspace", request.state)
  if (request.packageCommands.some((command) => !validatePackageCommand(command).ok)) return refusal("packageCommand", request.state)
  if (!request.server || !validateServerConfig(request.server)) return refusal("serverMode", request.state)

  const transitioned = transitionPhase(request.state, { phase: "bootstrap", idempotencyKey: `${request.state.runId}:bootstrap` })
  if (!transitioned.ok) return refusal("approval", request.state)

  return {
    ok: true,
    state: transitioned.state,
    status: reportWorkflowStatus(transitioned.state),
    sessionsStarted: 0,
  }
}

export function validatePackageCommand(command: PackageCommand): PackageCommandValidation {
  if (command.cwd !== expectedPackageRoot) return { ok: false, reason: "cwd_not_package_root" }
  if (escapesPackageRoot(command.command)) return { ok: false, reason: "escapes_package_root" }
  if (/^\s*bun\s+test\s*$/.test(command.command)) return { ok: false, reason: "root_bun_test" }

  return { ok: true }
}

/**
 * Rejects shell constructs that can leave the package root without parsing full shell syntax.
 * @param command command line to validate
 * @returns true when the command uses directory-changing or parent-directory constructs
 */
function escapesPackageRoot(command: string): boolean {
  const normalized = command.replaceAll("\\", "/")
  return /(^|\s)cd(\s|$)/.test(normalized) || /(^|[\s"'`=:/])\.\.(?=$|[\s"'`:/])/.test(normalized) || /[;&|]/.test(normalized)
}

function refusal(failedCheck: BootstrapFailureCheck, state: RunState): BootstrapResult {
  return {
    ok: false,
    failedCheck,
    status: reportWorkflowStatus(state),
    sessionsStarted: 0,
  }
}

function validateServerConfig(server: ServerConfig): boolean {
  if (server.mode === "attach") return server.baseUrl.length > 0

  return validatePackageCommand({ command: server.command, cwd: server.cwd }).ok
}

function isOutsideRepository(targetPath: string, repositoryRoot: string): boolean {
  return relative(repositoryRoot, targetPath).startsWith("..")
}

export * as WorkflowBootstrap from "./bootstrap"
