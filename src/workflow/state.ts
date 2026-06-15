import { mkdirSync, renameSync, writeFileSync } from "fs"
import { join, relative } from "path"

export type PhaseName = "created" | "bootstrap" | "implementation" | "integration" | "review" | "final_report" | "manual_intervention_required"

export type TransitionReason =
  | "approval_required"
  | "invalid_phase_transition"
  | "run_paused"
  | "run_stopped"
  | "manual_intervention_required"
  | "phase_not_restartable"

export interface RunSpec {
  runId: string
  worktreeRoot: string
  packageRoot: string
  runtimeStateDir: string
}

export interface PhaseState {
  name: PhaseName
  pending?: {
    phase: PhaseName
    idempotencyKey: string
  }
}

export interface WorkflowStatus {
  runId: string
  currentPhase: PhaseName
  requiresApproval: boolean
  paused: boolean
  stopped: boolean
  readyForReport: boolean
  manualInterventionRequired: boolean
  blockedReasons: string[]
}

export interface RunState {
  spec: RunSpec
  runId: string
  phase: PhaseState
  approved: boolean
  paused: boolean
  stopped: boolean
  idempotencyKeys: string[]
  transitionLog: Array<{
    phase: PhaseName
    idempotencyKey: string
  }>
  status: WorkflowStatus
}

export type StateMutationResult =
  | { ok: true; state: RunState; idempotent: boolean }
  | { ok: false; state: RunState; reason: TransitionReason }

export type LockStore = Map<string, string>

export type LockAcquireResult = { ok: true } | { ok: false; owner: string; reason: "run_locked" }

export type LockReleaseResult = { ok: true } | { ok: false; reason: "lock_owner_mismatch" | "lock_missing" }

export interface PersistedRunState {
  path: string
  temporaryPath: string
}

export interface PersistenceOptions {
  runtimeStateDir: string
  repositoryRoot: string
}

const phaseOrder: PhaseName[] = ["created", "bootstrap", "implementation", "integration", "review", "final_report"]

export function createRunState(spec: RunSpec): RunState {
  return withStatus({
    spec,
    runId: spec.runId,
    phase: { name: "created" },
    approved: false,
    paused: false,
    stopped: false,
    idempotencyKeys: [],
    transitionLog: [],
    status: emptyStatus(spec.runId, "created"),
  })
}

export function approveRun(state: RunState, input: { idempotencyKey: string }): StateMutationResult {
  if (state.idempotencyKeys.includes(input.idempotencyKey)) return { ok: true, state, idempotent: true }

  return {
    ok: true,
    state: withStatus({
      ...state,
      approved: true,
      idempotencyKeys: [...state.idempotencyKeys, input.idempotencyKey],
    }),
    idempotent: false,
  }
}

export function transitionPhase(state: RunState, input: { phase: PhaseName; idempotencyKey: string }): StateMutationResult {
  if (state.idempotencyKeys.includes(input.idempotencyKey)) return { ok: true, state, idempotent: true }
  if (!state.approved) return { ok: false, state, reason: "approval_required" }
  if (state.phase.name === "manual_intervention_required") return { ok: false, state, reason: "manual_intervention_required" }
  if (state.paused) return { ok: false, state, reason: "run_paused" }
  if (state.stopped) return { ok: false, state, reason: "run_stopped" }
  if (nextPhase(state.phase.name) !== input.phase) return { ok: false, state, reason: "invalid_phase_transition" }

  return {
    ok: true,
    state: withTransition(state, input.phase, input.idempotencyKey),
    idempotent: false,
  }
}

export function beginPhaseTransition(state: RunState, input: { phase: PhaseName; idempotencyKey: string }): RunState {
  return withStatus({
    ...state,
    phase: {
      ...state.phase,
      pending: {
        phase: input.phase,
        idempotencyKey: input.idempotencyKey,
      },
    },
  })
}

export function recoverRunState(state: RunState): RunState {
  if (!state.phase.pending) return withStatus(state)

  return withStatus({
    ...state,
    phase: { name: "manual_intervention_required" },
    stopped: true,
    status: {
      ...state.status,
      manualInterventionRequired: true,
      blockedReasons: [`partially applied transition: ${state.phase.pending.phase}`],
    },
  })
}

export function pauseRun(state: RunState, input: { idempotencyKey: string }): StateMutationResult {
  if (state.idempotencyKeys.includes(input.idempotencyKey)) return { ok: true, state, idempotent: true }

  return {
    ok: true,
    state: withStatus({
      ...state,
      paused: true,
      idempotencyKeys: [...state.idempotencyKeys, input.idempotencyKey],
    }),
    idempotent: false,
  }
}

export function resumeRun(state: RunState, input: { idempotencyKey: string }): StateMutationResult {
  if (state.idempotencyKeys.includes(input.idempotencyKey)) return { ok: true, state, idempotent: true }
  if (state.phase.name === "manual_intervention_required") return { ok: false, state, reason: "manual_intervention_required" }

  return {
    ok: true,
    state: withStatus({
      ...state,
      paused: false,
      idempotencyKeys: [...state.idempotencyKeys, input.idempotencyKey],
    }),
    idempotent: false,
  }
}

export function stopRun(state: RunState, input: { idempotencyKey: string }): StateMutationResult {
  if (state.idempotencyKeys.includes(input.idempotencyKey)) return { ok: true, state, idempotent: true }

  return {
    ok: true,
    state: withStatus({
      ...state,
      stopped: true,
      idempotencyKeys: [...state.idempotencyKeys, input.idempotencyKey],
    }),
    idempotent: false,
  }
}

export function restartPhase(state: RunState, input: { phase: PhaseName; idempotencyKey: string }): StateMutationResult {
  if (state.idempotencyKeys.includes(input.idempotencyKey)) return { ok: true, state, idempotent: true }
  if (input.phase === "created" || input.phase === "manual_intervention_required") {
    return { ok: false, state, reason: "phase_not_restartable" }
  }

  return {
    ok: true,
    state: withStatus({
      ...state,
      phase: { name: input.phase },
      paused: false,
      stopped: false,
      idempotencyKeys: [...state.idempotencyKeys, input.idempotencyKey],
      transitionLog: [...state.transitionLog, { phase: input.phase, idempotencyKey: input.idempotencyKey }],
    }),
    idempotent: false,
  }
}

export function reportWorkflowStatus(state: RunState): WorkflowStatus {
  return state.status
}

export function persistRunStateAtomically(state: RunState, options: PersistenceOptions): PersistedRunState {
  if (!isOutsideRepository(options.runtimeStateDir, options.repositoryRoot)) {
    throw new Error("runtime state must be outside repository workspace")
  }

  mkdirSync(options.runtimeStateDir, { recursive: true })
  const finalPath = join(options.runtimeStateDir, `${state.runId}.json`)
  const temporaryPath = `${finalPath}.tmp`
  writeFileSync(temporaryPath, JSON.stringify(state, null, 2))
  renameSync(temporaryPath, finalPath)
  return {
    path: finalPath,
    temporaryPath,
  }
}

export function createRunLockStore(): LockStore {
  return new Map()
}

export function acquireRunLock(store: LockStore, runId: string, owner: string): LockAcquireResult {
  const currentOwner = store.get(runId)
  if (currentOwner && currentOwner !== owner) return { ok: false, owner: currentOwner, reason: "run_locked" }

  store.set(runId, owner)
  return { ok: true }
}

export function releaseRunLock(store: LockStore, runId: string, owner: string): LockReleaseResult {
  const currentOwner = store.get(runId)
  if (!currentOwner) return { ok: false, reason: "lock_missing" }
  if (currentOwner !== owner) return { ok: false, reason: "lock_owner_mismatch" }

  store.delete(runId)
  return { ok: true }
}

function withTransition(state: RunState, phase: PhaseName, idempotencyKey: string): RunState {
  return withStatus({
    ...state,
    phase: { name: phase },
    idempotencyKeys: [...state.idempotencyKeys, idempotencyKey],
    transitionLog: [...state.transitionLog, { phase, idempotencyKey }],
  })
}

function withStatus(state: RunState): RunState {
  const partialReason = state.status.blockedReasons.find((reason) => reason.startsWith("partially applied transition:"))
  return {
    ...state,
    status: {
      runId: state.runId,
      currentPhase: state.phase.name,
      requiresApproval: !state.approved,
      paused: state.paused,
      stopped: state.stopped,
      readyForReport: state.phase.name === "final_report" && !state.paused && !state.stopped,
      manualInterventionRequired: state.phase.name === "manual_intervention_required",
      blockedReasons: [
        ...(!state.approved ? ["approval required"] : []),
        ...(state.paused ? ["run paused"] : []),
        ...(state.stopped ? ["run stopped"] : []),
        ...(state.phase.name === "manual_intervention_required" ? [partialReason ?? "manual intervention required"] : []),
      ],
    },
  }
}

function emptyStatus(runId: string, phase: PhaseName): WorkflowStatus {
  return {
    runId,
    currentPhase: phase,
    requiresApproval: true,
    paused: false,
    stopped: false,
    readyForReport: false,
    manualInterventionRequired: false,
    blockedReasons: ["approval required"],
  }
}

function nextPhase(phase: PhaseName): PhaseName | undefined {
  return phaseOrder[phaseOrder.indexOf(phase) + 1]
}

function isOutsideRepository(targetPath: string, repositoryRoot: string): boolean {
  return relative(repositoryRoot, targetPath).startsWith("..")
}

export * as WorkflowState from "./state"
