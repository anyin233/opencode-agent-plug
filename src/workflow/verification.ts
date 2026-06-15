import { expectedPackageRoot, validatePackageCommand, type PackageCommand } from "./bootstrap"

export interface RedEvidence {
  testId: string
  command: string
  expectedFailure: string
}

export interface GreenEvidence {
  testId: string
  command: string
  passed: boolean
}

export interface RedGreenEvidence {
  red?: RedEvidence
  green?: GreenEvidence
}

export interface RedGreenEvidenceResult {
  accepted: boolean
  missingEvidence: string[]
  reason?: string
}

export interface VerificationCommandInput extends PackageCommand {
  exitCode: number
  output: string
}

export type VerificationCommandRecord =
  | { ok: true; packageLocal: true; evidence: VerificationCommandInput }
  | { ok: false; packageLocal: false; reason: "command_not_package_local"; evidence: VerificationCommandInput }

export interface FinalReportInput {
  runId: string
  changedFiles: string[]
  commands: VerificationCommandInput[]
  ownershipAudit: { ok: boolean; repairGateRequired: boolean }
  redGreen: RedGreenEvidence
}

export interface FinalReportEvidence {
  runId: string
  readyForFinalReport: boolean
  evidence: {
    changedFiles: string[]
    commands: VerificationCommandRecord[]
    redGreen: RedGreenEvidenceResult
    ownershipAudit: { ok: boolean; repairGateRequired: boolean }
  }
}

export interface FinalVerificationAcceptance {
  accepted: boolean
  reasons: string[]
}

export function requireRedGreenEvidence(evidence: RedGreenEvidence): RedGreenEvidenceResult {
  const missingEvidence = [
    ...(!evidence.red ? ["red"] : []),
    ...(!evidence.green ? ["green"] : []),
    ...(evidence.green && !evidence.green.passed ? ["passing_green"] : []),
    ...(evidence.red && evidence.green && evidence.red.testId !== evidence.green.testId ? ["matching_test"] : []),
  ]

  return {
    accepted: missingEvidence.length === 0,
    missingEvidence,
    ...(missingEvidence.length > 0 ? { reason: `missing required RED evidence: ${missingEvidence.join(", ")}` } : {}),
  }
}

export function recordVerificationCommand(input: VerificationCommandInput): VerificationCommandRecord {
  if (input.cwd !== expectedPackageRoot || !validatePackageCommand(input).ok) {
    return { ok: false, packageLocal: false, reason: "command_not_package_local", evidence: input }
  }

  return { ok: true, packageLocal: true, evidence: input }
}

export function summarizeFinalReportEvidence(input: FinalReportInput): FinalReportEvidence {
  const commands = input.commands.map(recordVerificationCommand)
  const redGreen = requireRedGreenEvidence(input.redGreen)
  const readyForFinalReport = input.ownershipAudit.ok && !input.ownershipAudit.repairGateRequired && redGreen.accepted && commands.every((command) => command.ok && command.evidence.exitCode === 0)

  return {
    runId: input.runId,
    readyForFinalReport,
    evidence: {
      changedFiles: input.changedFiles.map(normalizeWorkspacePath).sort(),
      commands,
      redGreen,
      ownershipAudit: input.ownershipAudit,
    },
  }
}

export function acceptFinalVerification(report: FinalReportEvidence): FinalVerificationAcceptance {
  return {
    accepted: report.readyForFinalReport,
    reasons: report.readyForFinalReport ? [] : ["final verification evidence incomplete"],
  }
}

function normalizeWorkspacePath(file: string): string {
  return file.replaceAll("\\", "/").replace(/^\.\//, "")
}

export * as WorkflowVerification from "./verification"
