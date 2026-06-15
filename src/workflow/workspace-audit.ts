import { createHash } from "crypto"

export interface WorkspaceSnapshotRecord {
  path: string
  hash: string
}

export interface WorkspaceSnapshot {
  files: Record<string, WorkspaceSnapshotRecord>
}

export interface WorkspaceSnapshotInput {
  files: Record<string, string>
}

export interface SliceOwnership {
  sessionId: string
  sliceId: string
  ownedFiles: string[]
  generatedFiles: string[]
}

export type WorkspaceAuditViolationKind = "ambiguous_attribution" | "generated_file_without_owner" | "unowned_write"

export interface WorkspaceAuditViolation {
  kind: WorkspaceAuditViolationKind
  file: string
  sessionIds: string[]
  message: string
}

export type DirtyBaselineResult =
  | { ok: true; unapprovedFiles: []; sessionsStarted: 0 }
  | { ok: false; failedCheck: "dirtyWorkspace"; unapprovedFiles: string[]; sessionsStarted: 0 }

export interface WorkspaceAuditRequest {
  baseline: WorkspaceSnapshot
  current: WorkspaceSnapshot
  ownership: SliceOwnership[]
  generatedFiles?: string[]
}

export interface WorkspaceAuditResult {
  ok: boolean
  changedFiles: string[]
  allowedFiles: string[]
  violations: WorkspaceAuditViolation[]
  repairGateRequired: boolean
}

export type PatchArtifactResult =
  | { ok: true; snapshot: WorkspaceSnapshot; changedFiles: string[]; repairGateRequired: false }
  | { ok: false; snapshot: WorkspaceSnapshot; rejectedFiles: string[]; repairGateRequired: true }

export interface ReviewMutationResult {
  accepted: boolean
  violatingSessionId?: string
  changedFiles: string[]
  repairGateRequired: boolean
}

export interface RepairGateState {
  runId: string
  phase: "manual_intervention_required"
  resumeAllowed: false
  reason: string
  blockingFiles: string[]
}

export interface SessionChangeAttribution {
  sessionId: string
  sliceId: string
  changedFiles: string[]
}

export interface AttributionAuditResult {
  ok: boolean
  ambiguousFiles: string[]
  violations: WorkspaceAuditViolation[]
  repairGateRequired: boolean
}

export interface LeaseEscalation {
  sessionId: string
  sliceId: string
  requestedFiles: string[]
  reason: string
}

export interface LeaseEscalationResult {
  status: "paused"
  writesBlocked: true
  lease: LeaseEscalation
}

export interface CancellationRecoveryResult {
  status: "repair_gate"
  auditRequired: true
  resumeAllowed: false
  sessionId: string
  sliceId: string
  changedFiles: string[]
}

export interface ExternalDriftResult {
  ok: boolean
  externalFiles: string[]
  repairGateRequired: boolean
}

export function createWorkspaceSnapshot(input: WorkspaceSnapshotInput): WorkspaceSnapshot {
  return {
    files: Object.fromEntries(
      Object.entries(input.files)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([file, content]) => {
          const path = normalizeWorkspacePath(file)
          return [path, { path, hash: hashContent(content) }]
        })
    ),
  }
}

export function detectDirtyBaseline(input: { dirtyFiles: string[]; approvedDirtyFiles: string[] }): DirtyBaselineResult {
  const approvedDirtyFiles = new Set(input.approvedDirtyFiles.map(normalizeWorkspacePath))
  const unapprovedFiles = input.dirtyFiles.map(normalizeWorkspacePath).filter((file) => !approvedDirtyFiles.has(file)).sort()
  if (unapprovedFiles.length === 0) return { ok: true, unapprovedFiles: [], sessionsStarted: 0 }

  return { ok: false, failedCheck: "dirtyWorkspace", unapprovedFiles, sessionsStarted: 0 }
}

export function auditChangedFiles(request: WorkspaceAuditRequest): WorkspaceAuditResult {
  const changedFiles = diffSnapshots(request.baseline, request.current)
  const allowedFiles = Array.from(allowedFilesByOwnership(request.ownership)).sort()
  const allowedFileSet = new Set(allowedFiles)
  const generatedFileSet = new Set((request.generatedFiles ?? []).map(normalizeWorkspacePath))
  const generatedOwnerSet = new Set(request.ownership.flatMap((owner) => owner.generatedFiles.map(normalizeWorkspacePath)))

  const violations = changedFiles.flatMap((file): WorkspaceAuditViolation[] => {
    if (generatedFileSet.has(file) && !generatedOwnerSet.has(file)) {
      return [
        {
          kind: "generated_file_without_owner",
          file,
          sessionIds: [],
          message: `${file} is generated but has no producing slice`,
        },
      ]
    }
    if (allowedFileSet.has(file)) return []

    return [
      {
        kind: "unowned_write",
        file,
        sessionIds: [],
        message: `${file} is not owned by any active slice`,
      },
    ]
  })

  return {
    ok: violations.length === 0,
    changedFiles,
    allowedFiles,
    violations,
    repairGateRequired: violations.length > 0,
  }
}

export function applyPatchArtifact(input: { baseline: WorkspaceSnapshot; files: Record<string, string>; ownership: SliceOwnership }): PatchArtifactResult {
  const allowedFiles = allowedFilesByOwnership([input.ownership])
  const rejectedFiles = Object.keys(input.files)
    .map(normalizeWorkspacePath)
    .filter((file) => !allowedFiles.has(file))
    .sort()

  if (rejectedFiles.length > 0) {
    return { ok: false, snapshot: input.baseline, rejectedFiles, repairGateRequired: true }
  }

  return {
    ok: true,
    snapshot: createWorkspaceSnapshot({ files: input.files }),
    changedFiles: Object.keys(input.files).map(normalizeWorkspacePath).sort(),
    repairGateRequired: false,
  }
}

export function detectReviewMutation(input: { sessionId: string; before: WorkspaceSnapshot; after: WorkspaceSnapshot }): ReviewMutationResult {
  const changedFiles = diffSnapshots(input.before, input.after)
  if (changedFiles.length === 0) return { accepted: true, changedFiles, repairGateRequired: false }

  return {
    accepted: false,
    violatingSessionId: input.sessionId,
    changedFiles,
    repairGateRequired: true,
  }
}

export function enterRepairGate(input: { runId: string; reason: string; blockingFiles: string[] }): RepairGateState {
  return {
    runId: input.runId,
    phase: "manual_intervention_required",
    resumeAllowed: false,
    reason: input.reason,
    blockingFiles: input.blockingFiles.map(normalizeWorkspacePath).sort(),
  }
}

export function auditSessionAttribution(attributions: SessionChangeAttribution[]): AttributionAuditResult {
  const sessionsByFile = attributions.reduce((map, attribution) => {
    attribution.changedFiles.map(normalizeWorkspacePath).forEach((file) => map.set(file, [...(map.get(file) ?? []), attribution.sessionId]))
    return map
  }, new Map<string, string[]>())
  const ambiguousFiles = Array.from(sessionsByFile.entries())
    .filter((entry) => new Set(entry[1]).size > 1)
    .map(([file]) => file)
    .sort()
  const violations = ambiguousFiles.map((file): WorkspaceAuditViolation => {
    const sessionIds = Array.from(new Set(sessionsByFile.get(file) ?? [])).sort()
    return {
      kind: "ambiguous_attribution",
      file,
      sessionIds,
      message: `${file} was attributed to multiple sessions`,
    }
  })

  return {
    ok: violations.length === 0,
    ambiguousFiles,
    violations,
    repairGateRequired: violations.length > 0,
  }
}

export function requestLeaseEscalation(lease: LeaseEscalation): LeaseEscalationResult {
  return {
    status: "paused",
    writesBlocked: true,
    lease: {
      ...lease,
      requestedFiles: lease.requestedFiles.map(normalizeWorkspacePath).sort(),
    },
  }
}

export function recoverCancellation(input: { sessionId: string; sliceId: string; changedFiles: string[] }): CancellationRecoveryResult {
  return {
    status: "repair_gate",
    auditRequired: true,
    resumeAllowed: false,
    sessionId: input.sessionId,
    sliceId: input.sliceId,
    changedFiles: input.changedFiles.map(normalizeWorkspacePath).sort(),
  }
}

export function detectExternalDrift(input: { baseline: WorkspaceSnapshot; current: WorkspaceSnapshot; attributedFiles: string[] }): ExternalDriftResult {
  const attributedFiles = new Set(input.attributedFiles.map(normalizeWorkspacePath))
  const externalFiles = diffSnapshots(input.baseline, input.current).filter((file) => !attributedFiles.has(file)).sort()
  return {
    ok: externalFiles.length === 0,
    externalFiles,
    repairGateRequired: externalFiles.length > 0,
  }
}

function diffSnapshots(before: WorkspaceSnapshot, after: WorkspaceSnapshot): string[] {
  return Array.from(new Set([...Object.keys(before.files), ...Object.keys(after.files)]))
    .map(normalizeWorkspacePath)
    .filter((file) => before.files[file]?.hash !== after.files[file]?.hash)
    .sort()
}

function allowedFilesByOwnership(ownership: SliceOwnership[]): Set<string> {
  return new Set(ownership.flatMap((owner) => [...owner.ownedFiles, ...owner.generatedFiles].map(normalizeWorkspacePath)))
}

function normalizeWorkspacePath(file: string): string {
  return file.replaceAll("\\", "/").replace(/^\.\//, "")
}

function hashContent(content: string): string {
  return createHash("sha256").update(content).digest("hex")
}

export * as WorkflowWorkspaceAudit from "./workspace-audit"
