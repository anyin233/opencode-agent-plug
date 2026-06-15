import { detectReviewMutation, type WorkspaceSnapshot } from "./workspace-audit"

export interface ReadOnlyReviewPromptInput {
  runId: string
  reviewer: string
  files: string[]
  requiredChecks: string[]
}

export interface ReadOnlyReviewPlanInput {
  runId: string
  reviewers: string[]
  baseline: WorkspaceSnapshot
  files: string[]
}

export interface PlannedReadOnlyReview {
  runId: string
  reviewer: string
  before: WorkspaceSnapshot
  prompt: string
  files: string[]
}

export interface ReadOnlyReviewPlan {
  runId: string
  sessionsStarted: 0
  reviews: PlannedReadOnlyReview[]
}

export interface ReadOnlyReviewSnapshot {
  sessionId: string
  reviewer: string
  before: WorkspaceSnapshot
  after: WorkspaceSnapshot
}

export interface ReadOnlyReviewSnapshotViolation {
  sessionId: string
  reviewer: string
  changedFiles: string[]
}

export interface ReadOnlyReviewSnapshotResult {
  accepted: boolean
  repairGateRequired: boolean
  violations: ReadOnlyReviewSnapshotViolation[]
}

export type ReviewFindingSeverity = "blocking" | "major" | "minor"

export interface ReviewFinding {
  id: string
  severity: ReviewFindingSeverity
  resolved: boolean
}

export interface BlockingFindingEvaluation {
  accepted: boolean
  blockingFindingIds: string[]
}

export function createReadOnlyReviewPrompt(input: ReadOnlyReviewPromptInput): string {
  return [
    `READ-ONLY review for workflow run ${input.runId}.`,
    "Do not edit files, run write commands, or mutate the workspace.",
    `Reviewer: ${input.reviewer}`,
    `Files: ${input.files.join(", ")}`,
    `Required checks: ${input.requiredChecks.join(", ")}`,
    "Report blocking findings first and include file references.",
  ].join("\n")
}

export function planReadOnlyReview(input: ReadOnlyReviewPlanInput): ReadOnlyReviewPlan {
  return {
    runId: input.runId,
    sessionsStarted: 0,
    reviews: input.reviewers.map((reviewer) => ({
      runId: input.runId,
      reviewer,
      before: input.baseline,
      files: input.files,
      prompt: createReadOnlyReviewPrompt({ runId: input.runId, reviewer, files: input.files, requiredChecks: ["blocking findings", "mutation audit"] }),
    })),
  }
}

export function enforceReadOnlyReviewSnapshots(input: { runId: string; reviews: ReadOnlyReviewSnapshot[] }): ReadOnlyReviewSnapshotResult {
  const violations = input.reviews.flatMap((review): ReadOnlyReviewSnapshotViolation[] => {
    const mutation = detectReviewMutation({ sessionId: review.sessionId, before: review.before, after: review.after })
    if (mutation.accepted) return []

    return [{ sessionId: review.sessionId, reviewer: review.reviewer, changedFiles: mutation.changedFiles }]
  })

  return {
    accepted: violations.length === 0,
    repairGateRequired: violations.length > 0,
    violations,
  }
}

export function evaluateBlockingFindings(input: { findings: ReviewFinding[] }): BlockingFindingEvaluation {
  const blockingFindingIds = input.findings
    .filter((finding) => finding.severity === "blocking" && !finding.resolved)
    .map((finding) => finding.id)
    .sort()

  return {
    accepted: blockingFindingIds.length === 0,
    blockingFindingIds,
  }
}

export function requireBlockingFindingResolution(input: { findings: ReviewFinding[] }): BlockingFindingEvaluation {
  return evaluateBlockingFindings(input)
}

export * as WorkflowReview from "./review"
