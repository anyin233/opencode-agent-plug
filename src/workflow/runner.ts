import { relative } from "path"
import {
  bootstrapSameWorkspace,
  expectedPackageRoot,
  expectedWorktreeRoot,
  validatePackageCommand,
  type PackageCommand,
  type ServerConfig,
} from "./bootstrap"
import {
  approveRun,
  createRunState,
  pauseRun,
  reportWorkflowStatus,
  restartPhase,
  resumeRun,
  stopRun,
  transitionPhase,
  type PhaseName,
  type RunState,
  type TransitionReason,
  type WorkflowStatus,
} from "./state"
import { planSliceWaves, type SliceManifest, type SlicePlan, type SliceWave } from "./slices"
import {
  auditChangedFiles,
  createWorkspaceSnapshot,
  detectReviewMutation,
  enterRepairGate,
  recoverCancellation,
  requestLeaseEscalation,
  type CancellationRecoveryResult,
  type LeaseEscalation,
  type RepairGateState,
  type ReviewMutationResult,
  type WorkspaceAuditRequest,
  type WorkspaceAuditResult,
  type WorkspaceSnapshot,
  type WorkspaceSnapshotInput,
} from "./workspace-audit"
import type {
  OpenCodeAdapter,
  OpenCodeAgent,
  OpenCodeCancelResult,
  OpenCodeProtocol,
  OpenCodeSession,
  OpenCodeStartSessionInput,
  OpenCodeWaitResult,
} from "./opencode-adapter"

export interface WorkflowRunnerCaps {
  maxParallelSessions: number
  maxPromptBytes: number
  maxChangedFilesPerSlice: number
}

export interface Task0RedEvidence {
  testId: string
  command: string
  status: "red"
  expectedFailure: string
  protectedFiles: string[]
  fileHashes: Record<string, string>
}

export interface WorkflowSlice extends SliceManifest {
  agentProfile: string
  prompt: string
}

export interface WorkflowRunnerOptions {
  worktreeRoot: string
  packageRoot: string
  repositoryRoot: string
  runtimeStateDir: string
  adapter: OpenCodeAdapter
}

export interface WorkflowCreateRequest {
  runId: string
  idempotencyKey: string
  worktreeRoot: string
  packageRoot: string
  repositoryRoot: string
  runtimeStateDir: string
  caps: WorkflowRunnerCaps
  packageCommands: PackageCommand[]
  task0RedEvidence: Task0RedEvidence[]
  protectedRedTests: string[]
  baseline: WorkspaceSnapshot
  slices: WorkflowSlice[]
}

export interface WorkflowBootstrapSameWorkspaceRequest {
  runId: string
  idempotencyKey: string
  worktreeRoot: string
  packageRoot: string
  repositoryRoot: string
  runtimeStateDir: string
  dirtyFiles: string[]
  approvedDirtyFiles: string[]
  packageCommands: PackageCommand[]
  server?: ServerConfig
}

export interface WorkflowRunMutationRequest {
  runId: string
  idempotencyKey: string
}

export interface WorkflowStatusRequest {
  runId: string
}

export interface WorkflowRestartPhaseRequest extends WorkflowRunMutationRequest {
  phase: PhaseName
}

export interface WorkflowCancelSessionRequest {
  runId: string
  sessionId: string
  sliceId: string
  reason: string
}

export interface WorkflowSessionResultRequest {
  runId: string
  sessionId: string
  timeoutMs?: number
}

export interface WorkflowRepairGateRequest {
  runId: string
  reason: string
  blockingFiles: string[]
}

export type WorkflowCreateFailureCheck =
  | "worktreeRoot"
  | "packageRoot"
  | "runtimeStateDir"
  | "packageCommand"
  | "task0RedEvidence"
  | "sliceManifest"

export type WorkflowLaunchFailureCheck =
  | "approval_required"
  | "run_paused"
  | "run_stopped"
  | "manual_intervention_required"
  | "invalid_phase_transition"
  | "phase_not_restartable"
  | "sliceManifest"
  | "prompt_too_large"
  | "run_not_found"

export type WorkflowMutationFailureCheck = TransitionReason | "run_not_found"

export interface WorkflowRunSession {
  sessionId: string
  sliceId: string
  agent: string
  protocol: OpenCodeProtocol
  acceptanceCommands: string[]
  status: "running" | "completed" | "cancelled"
  changedFiles: string[]
}

export interface WorkflowRunStatus extends WorkflowStatus {
  slices: WorkflowSlice[]
  sessions: WorkflowRunSession[]
  changedFiles: string[]
  progress: {
    totalSlices: number
    runningSlices: number
    completedSlices: number
  }
}

export interface WorkflowCreateResult {
  ok: boolean
  runId?: string
  caps?: WorkflowRunnerCaps
  failedCheck?: WorkflowCreateFailureCheck
  status: WorkflowStatus
  plan: SlicePlan
  sessionsStarted: 0
}

export type WorkflowBootstrapSameWorkspaceResult =
  | {
      ok: true
      state: RunState
      status: WorkflowStatus
      sessionsStarted: 0
    }
  | {
      ok: false
      failedCheck: string
      status: WorkflowStatus
      sessionsStarted: 0
    }

export interface WorkflowLaunchResult {
  ok: boolean
  failedCheck?: WorkflowLaunchFailureCheck
  status: WorkflowRunStatus | WorkflowStatus
  sessionsStarted: number
  sessions: WorkflowRunSession[]
  deferredSliceIds: string[]
}

export type WorkflowMutationResult =
  | { ok: true; runId: string; status: WorkflowRunStatus }
  | { ok: false; failedCheck: WorkflowMutationFailureCheck; status: WorkflowStatus; sessionsStarted: 0 }

export interface WorkflowCancelSessionResult extends OpenCodeCancelResult {
  ok: true
  auditRequired: true
  repairGateRequired: true
  audit: CancellationRecoveryResult
  status: WorkflowStatus
}

export interface WorkflowSessionResult {
  ok: true
  sessionId: string
  result: OpenCodeWaitResult
  status: WorkflowRunStatus
}

export interface WorkflowRunner {
  bootstrapSameWorkspace(request: WorkflowBootstrapSameWorkspaceRequest): Promise<WorkflowBootstrapSameWorkspaceResult>
  create(request: WorkflowCreateRequest): Promise<WorkflowCreateResult>
  approve(request: WorkflowRunMutationRequest): Promise<WorkflowMutationResult>
  status(request: WorkflowStatusRequest): Promise<WorkflowRunStatus>
  pause(request: WorkflowRunMutationRequest): Promise<WorkflowMutationResult>
  resume(request: WorkflowRunMutationRequest): Promise<WorkflowMutationResult>
  stop(request: WorkflowRunMutationRequest): Promise<WorkflowMutationResult>
  restartPhase(request: WorkflowRestartPhaseRequest): Promise<WorkflowMutationResult>
  launchNextSliceWave(request: WorkflowRunMutationRequest): Promise<WorkflowLaunchResult>
  discoverAgents(): Promise<OpenCodeAgent[]>
  startSession(request: OpenCodeStartSessionInput): Promise<OpenCodeSession>
  sessionResult(request: WorkflowSessionResultRequest): Promise<WorkflowSessionResult>
  cancelSession(request: WorkflowCancelSessionRequest): Promise<WorkflowCancelSessionResult>
  createWorkspaceSnapshot(request: WorkspaceSnapshotInput): WorkspaceSnapshot
  auditOwnership(request: WorkspaceAuditRequest): WorkspaceAuditResult
  requestLeaseEscalation(request: LeaseEscalation): ReturnType<typeof requestLeaseEscalation>
  enterRepairGate(request: WorkflowRepairGateRequest): RepairGateState
  runReadOnlyReview(request: Parameters<typeof detectReviewMutation>[0]): ReviewMutationResult
  recordVerification(request: unknown): { ok: true; evidence: unknown }
  report(request: WorkflowStatusRequest): Promise<WorkflowRunStatus>
}

interface WorkflowRunRecord {
  state: RunState
  caps: WorkflowRunnerCaps
  packageCommands: PackageCommand[]
  task0RedEvidence: Task0RedEvidence[]
  protectedRedTests: string[]
  baseline: WorkspaceSnapshot
  slices: WorkflowSlice[]
  plan: SlicePlan
  sessions: WorkflowRunSession[]
  launchedSliceIds: string[]
  changedFiles: string[]
}

interface WorkflowRunnerContext extends WorkflowRunnerOptions {
  runs: Map<string, WorkflowRunRecord>
  launchLocks: Map<string, Promise<void>>
}

const textEncoder = new TextEncoder()

export function createWorkflowRunner(options: WorkflowRunnerOptions): WorkflowRunner {
  const context: WorkflowRunnerContext = { ...options, runs: new Map(), launchLocks: new Map() }

  return {
    bootstrapSameWorkspace: (request) => runnerBootstrapSameWorkspace(context, request),
    create: (request) => runnerCreate(context, request),
    approve: (request) => mutateRun(context, request, approveRun),
    status: (request) => runnerStatus(context, request),
    pause: (request) => mutateRun(context, request, pauseRun),
    resume: (request) => mutateRun(context, request, resumeRun),
    stop: (request) => mutateRun(context, request, stopRun),
    restartPhase: (request) => mutateRun(context, request, (state, input) => restartPhase(state, { ...input, phase: request.phase })),
    launchNextSliceWave: (request) => serializedLaunchNextSliceWave(context, request),
    discoverAgents: () => context.adapter.discoverAgents(),
    startSession: (request) => runnerStartSession(context, request),
    sessionResult: (request) => sessionResult(context, request),
    cancelSession: (request) => cancelSession(context, request),
    createWorkspaceSnapshot,
    auditOwnership: auditChangedFiles,
    requestLeaseEscalation,
    enterRepairGate: (request) => runnerEnterRepairGate(context, request),
    runReadOnlyReview: detectReviewMutation,
    recordVerification: (request) => ({ ok: true, evidence: request }),
    report: (request) => runnerStatus(context, request),
  }
}

async function runnerBootstrapSameWorkspace(
  context: WorkflowRunnerContext,
  request: WorkflowBootstrapSameWorkspaceRequest,
): Promise<WorkflowBootstrapSameWorkspaceResult> {
  const approved = approveRun(
    createRunState({
      runId: request.runId,
      worktreeRoot: request.worktreeRoot,
      packageRoot: request.packageRoot,
      runtimeStateDir: request.runtimeStateDir,
    }),
    { idempotencyKey: `${request.idempotencyKey}:approval` },
  )
  const result = bootstrapSameWorkspace({ ...request, state: approved.state })
  if (!result.ok) return result

  context.runs.set(request.runId, {
    state: result.state,
    caps: { maxParallelSessions: 1, maxPromptBytes: 0, maxChangedFilesPerSlice: 0 },
    packageCommands: request.packageCommands,
    task0RedEvidence: [],
    protectedRedTests: [],
    baseline: createWorkspaceSnapshot({ files: {} }),
    slices: [],
    plan: { ok: true, sessionsStarted: 0, overlappingFiles: [], conflicts: [], waves: [] },
    sessions: [],
    launchedSliceIds: [],
    changedFiles: [],
  })
  return result
}

async function runnerCreate(context: WorkflowRunnerContext, request: WorkflowCreateRequest): Promise<WorkflowCreateResult> {
  const state = createRunState({
    runId: request.runId,
    worktreeRoot: request.worktreeRoot,
    packageRoot: request.packageRoot,
    runtimeStateDir: request.runtimeStateDir,
  })

  if (request.worktreeRoot !== expectedWorktreeRoot || request.worktreeRoot !== context.worktreeRoot) {
    return createFailure("worktreeRoot", state)
  }
  if (request.packageRoot !== expectedPackageRoot || request.packageRoot !== context.packageRoot) return createFailure("packageRoot", state)
  if (!isOutsideRepository(request.runtimeStateDir, request.repositoryRoot)) return createFailure("runtimeStateDir", state)
  if (request.packageCommands.some((command) => !validatePackageCommand(command).ok)) return createFailure("packageCommand", state)
  if (!hasTask0RedEvidence(request.task0RedEvidence, request.protectedRedTests)) {
    return createFailure("task0RedEvidence", state, "Task 0 RED evidence missing")
  }

  const plan = planSliceWaves(request.slices)
  if (!plan.ok) return createFailure("sliceManifest", state, plan.reason, plan)

  context.runs.set(request.runId, {
    state,
    caps: request.caps,
    packageCommands: request.packageCommands,
    task0RedEvidence: request.task0RedEvidence,
    protectedRedTests: request.protectedRedTests,
    baseline: request.baseline,
    slices: request.slices,
    plan,
    sessions: [],
    launchedSliceIds: [],
    changedFiles: [],
  })

  return {
    ok: true,
    runId: request.runId,
    caps: request.caps,
    status: reportWorkflowStatus(state),
    plan,
    sessionsStarted: 0,
  }
}

async function mutateRun(
  context: WorkflowRunnerContext,
  request: WorkflowRunMutationRequest,
  mutate: typeof approveRun,
): Promise<WorkflowMutationResult> {
  const run = context.runs.get(request.runId)
  if (!run) return missingRunMutation(request.runId)

  const result = mutate(run.state, { idempotencyKey: request.idempotencyKey })
  if (!result.ok) return { ok: false, failedCheck: result.reason, status: reportWorkflowStatus(result.state), sessionsStarted: 0 }

  run.state = result.state
  return { ok: true, runId: request.runId, status: runStatus(run) }
}

async function runnerStatus(context: WorkflowRunnerContext, request: WorkflowStatusRequest): Promise<WorkflowRunStatus> {
  return runStatus(context.runs.get(request.runId) ?? emptyRun(request.runId, context))
}

async function serializedLaunchNextSliceWave(context: WorkflowRunnerContext, request: WorkflowRunMutationRequest): Promise<WorkflowLaunchResult> {
  const previous = context.launchLocks.get(request.runId) ?? Promise.resolve()
  const current = previous.catch(() => undefined).then(() => launchNextSliceWave(context, request))
  const lock = current.then(() => undefined, () => undefined)
  context.launchLocks.set(request.runId, lock)

  return current.finally(() => {
    if (context.launchLocks.get(request.runId) === lock) context.launchLocks.delete(request.runId)
  })
}

async function launchNextSliceWave(context: WorkflowRunnerContext, request: WorkflowRunMutationRequest): Promise<WorkflowLaunchResult> {
  const run = context.runs.get(request.runId)
  if (!run) {
    return {
      ok: false,
      failedCheck: "run_not_found",
      status: emptyStatus(request.runId),
      sessionsStarted: 0,
      sessions: [],
      deferredSliceIds: [],
    }
  }
  if (!run.state.approved) return launchFailure(run, "approval_required")
  if (run.state.paused) return launchFailure(run, "run_paused")
  if (run.state.stopped) return launchFailure(run, "run_stopped")
  if (!run.plan.ok) return launchFailure(run, "sliceManifest")

  const transitioned = ensureImplementationPhase(run.state, request.idempotencyKey)
  if (!transitioned.ok) return launchFailure(run, transitioned.reason)
  run.state = transitioned.state

  const runningSessions = run.sessions.filter((session) => session.status === "running").length
  const availableSlots = Math.max(0, run.caps.maxParallelSessions - runningSessions)
  const wave = nextLaunchableWave(run)
  if (!wave || availableSlots === 0) return { ok: true, status: runStatus(run), sessionsStarted: 0, sessions: [], deferredSliceIds: [] }

  const pendingSliceIds = wave.sliceIds.filter((sliceId) => !run.launchedSliceIds.includes(sliceId))
  const launchSliceIds = pendingSliceIds.slice(0, availableSlots)
  const launchSlices = launchSliceIds.map((sliceId) => requireSlice(run, sliceId))
  if (launchSlices.some((slice) => textEncoder.encode(slice.prompt).byteLength > run.caps.maxPromptBytes)) {
    return launchFailure(run, "prompt_too_large")
  }

  const launched = await settleSliceLaunches(context, run, launchSlices)
  const sessions = launched.filter((result) => result.ok).map((result) => result.session)
  run.sessions = [...run.sessions, ...sessions]
  run.launchedSliceIds = [...run.launchedSliceIds, ...sessions.map((session) => session.sliceId)]
  const failed = launched.find((result) => !result.ok)
  if (failed) throw failed.error

  return {
    ok: true,
    status: runStatus(run),
    sessionsStarted: sessions.length,
    sessions,
    deferredSliceIds: pendingSliceIds.slice(availableSlots),
  }
}

type SliceLaunchResult = { ok: true; session: WorkflowRunSession } | { ok: false; error: unknown }

async function settleSliceLaunches(
  context: WorkflowRunnerContext,
  run: WorkflowRunRecord,
  slices: WorkflowSlice[],
): Promise<SliceLaunchResult[]> {
  const settled = await Promise.allSettled(slices.map((slice) => startSliceSession(context, run, slice)))
  return settled.map((result) => (result.status === "fulfilled" ? { ok: true, session: result.value } : { ok: false, error: result.reason }))
}

async function runnerStartSession(context: WorkflowRunnerContext, request: OpenCodeStartSessionInput): Promise<OpenCodeSession> {
  if (request.location?.directory && request.location.directory !== context.packageRoot) {
    throw new Error(`session location must be the standalone package root: ${request.location.directory}`)
  }

  return context.adapter.startSession({
    ...request,
    location: { ...request.location, directory: context.packageRoot },
  })
}

async function sessionResult(context: WorkflowRunnerContext, request: WorkflowSessionResultRequest): Promise<WorkflowSessionResult> {
  const run = requireRun(context, request.runId)
  const session = requireRunSession(run, request.sessionId)
  const result = await context.adapter.waitForSession({ sessionID: request.sessionId, timeoutMs: request.timeoutMs ?? 0 })
  if (result.passed) session.status = "completed"
  return { ok: true, sessionId: request.sessionId, result, status: runStatus(run) }
}

async function cancelSession(context: WorkflowRunnerContext, request: WorkflowCancelSessionRequest): Promise<WorkflowCancelSessionResult> {
  const run = requireRun(context, request.runId)
  const session = requireRunSession(run, request.sessionId)
  const cancelled = await context.adapter.cancelSession({ sessionID: request.sessionId })
  session.status = "cancelled"

  const changedFiles = capChangedFiles(run, session.changedFiles)
  const audit = recoverCancellation({ sessionId: request.sessionId, sliceId: request.sliceId, changedFiles })
  run.state = manualInterventionState(run.state, request.reason, changedFiles)
  context.runs.set(request.runId, run)

  return {
    ok: true,
    ...cancelled,
    repairGateRequired: true,
    audit,
    status: reportWorkflowStatus(run.state),
  }
}

function runnerEnterRepairGate(context: WorkflowRunnerContext, request: WorkflowRepairGateRequest): RepairGateState {
  const gate = enterRepairGate(request)
  const run = context.runs.get(request.runId)
  if (run) run.state = manualInterventionState(run.state, request.reason, gate.blockingFiles)
  return gate
}

async function startSliceSession(
  context: WorkflowRunnerContext,
  run: WorkflowRunRecord,
  slice: WorkflowSlice,
): Promise<WorkflowRunSession> {
  const session = await context.adapter.startSession({
    profilePreferences: [slice.agentProfile],
    location: { directory: run.state.spec.packageRoot },
  })
  await context.adapter.prompt({ sessionID: session.id, protocol: session.protocol, text: slice.prompt, agent: session.agent })
  return {
    sessionId: session.id,
    sliceId: slice.id,
    agent: session.agent,
    protocol: session.protocol,
    acceptanceCommands: slice.acceptanceCommands,
    status: "running",
    changedFiles: [],
  }
}

function ensureImplementationPhase(state: RunState, idempotencyKey: string): ReturnType<typeof transitionPhase> {
  if (state.phase.name === "implementation") return { ok: true, state, idempotent: true }
  if (state.phase.name === "created") {
    const bootstrapped = transitionPhase(state, { phase: "bootstrap", idempotencyKey: `${idempotencyKey}:bootstrap` })
    if (!bootstrapped.ok) return bootstrapped
    return transitionPhase(bootstrapped.state, { phase: "implementation", idempotencyKey })
  }
  return transitionPhase(state, { phase: "implementation", idempotencyKey })
}

function createFailure(
  failedCheck: WorkflowCreateFailureCheck,
  state: RunState,
  blockedReason?: string,
  plan?: SlicePlan,
): WorkflowCreateResult {
  return {
    ok: false,
    failedCheck,
    status: blockedReason ? statusWithBlockedReason(state, blockedReason) : reportWorkflowStatus(state),
    plan: plan ?? emptyPlan(),
    sessionsStarted: 0,
  }
}

function launchFailure(run: WorkflowRunRecord, failedCheck: WorkflowLaunchFailureCheck): WorkflowLaunchResult {
  return { ok: false, failedCheck, status: runStatus(run), sessionsStarted: 0, sessions: [], deferredSliceIds: [] }
}

function missingRunMutation(runId: string): WorkflowMutationResult {
  return { ok: false, failedCheck: "run_not_found", status: emptyStatus(runId), sessionsStarted: 0 }
}

function runStatus(run: WorkflowRunRecord): WorkflowRunStatus {
  return {
    ...reportWorkflowStatus(run.state),
    slices: run.slices,
    sessions: run.sessions,
    changedFiles: run.changedFiles,
    progress: {
      totalSlices: run.slices.length,
      runningSlices: run.sessions.filter((session) => session.status === "running").length,
      completedSlices: run.sessions.filter((session) => session.status === "completed").length,
    },
  }
}

function statusWithBlockedReason(state: RunState, reason: string): WorkflowStatus {
  const status = reportWorkflowStatus(state)
  return {
    ...status,
    blockedReasons: status.blockedReasons.includes(reason) ? status.blockedReasons : [...status.blockedReasons, reason],
  }
}

function emptyRun(runId: string, context: WorkflowRunnerContext): WorkflowRunRecord {
  return {
    state: createRunState({ runId, worktreeRoot: context.worktreeRoot, packageRoot: context.packageRoot, runtimeStateDir: context.runtimeStateDir }),
    caps: { maxParallelSessions: 0, maxPromptBytes: 0, maxChangedFilesPerSlice: 0 },
    packageCommands: [],
    task0RedEvidence: [],
    protectedRedTests: [],
    baseline: createWorkspaceSnapshot({ files: {} }),
    slices: [],
    plan: emptyPlan(),
    sessions: [],
    launchedSliceIds: [],
    changedFiles: [],
  }
}

function emptyPlan(): SlicePlan {
  return { ok: true, sessionsStarted: 0, overlappingFiles: [], conflicts: [], waves: [] }
}

function emptyStatus(runId: string): WorkflowStatus {
  return reportWorkflowStatus(
    createRunState({ runId, worktreeRoot: expectedWorktreeRoot, packageRoot: expectedPackageRoot, runtimeStateDir: "/tmp/opencode-workflow" }),
  )
}

function requireSlice(run: WorkflowRunRecord, sliceId: string): WorkflowSlice {
  const slice = run.slices.find((candidate) => candidate.id === sliceId)
  if (slice) return slice

  throw new Error(`slice not found in workflow plan: ${sliceId}`)
}

function requireRun(context: WorkflowRunnerContext, runId: string): WorkflowRunRecord {
  const run = context.runs.get(runId)
  if (run) return run

  throw new Error(`run not found: ${runId}`)
}

function requireRunSession(run: WorkflowRunRecord, sessionId: string): WorkflowRunSession {
  const session = run.sessions.find((candidate) => candidate.sessionId === sessionId)
  if (session) return session

  throw new Error(`session not found: ${sessionId}`)
}

function nextLaunchableWave(run: WorkflowRunRecord): SliceWave | undefined {
  const wave = run.plan.waves.find((candidate) => candidate.sliceIds.some((sliceId) => !run.launchedSliceIds.includes(sliceId)))
  if (!wave || !lowerWavesCompleted(run, wave.index)) return undefined

  return wave
}

function lowerWavesCompleted(run: WorkflowRunRecord, waveIndex: number): boolean {
  return run.plan.waves
    .filter((wave) => wave.index < waveIndex)
    .flatMap((wave) => wave.sliceIds)
    .every((sliceId) => run.sessions.some((session) => session.sliceId === sliceId && session.status === "completed"))
}

function hasTask0RedEvidence(evidence: Task0RedEvidence[], protectedRedTests: string[]): boolean {
  return evidence.some(
    (record) =>
      record.status === "red" &&
      record.expectedFailure.length > 0 &&
      record.command.length > 0 &&
      protectedRedTests.every((file) => record.protectedFiles.includes(file) || record.fileHashes[file] !== undefined),
  )
}

function capChangedFiles(run: WorkflowRunRecord, changedFiles: string[]): string[] {
  return changedFiles.slice(0, run.caps.maxChangedFilesPerSlice)
}

function manualInterventionState(state: RunState, reason: string, blockingFiles: string[]): RunState {
  return {
    ...state,
    phase: { name: "manual_intervention_required" },
    stopped: true,
    status: {
      runId: state.runId,
      currentPhase: "manual_intervention_required",
      requiresApproval: !state.approved,
      paused: state.paused,
      stopped: true,
      readyForReport: false,
      manualInterventionRequired: true,
      blockedReasons: [reason, ...blockingFiles],
    },
  }
}

function isOutsideRepository(targetPath: string, repositoryRoot: string): boolean {
  return relative(repositoryRoot, targetPath).startsWith("..")
}

export * as WorkflowRunner from "./runner"
