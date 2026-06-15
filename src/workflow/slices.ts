import { expectedPackageRoot, validatePackageCommand } from "./bootstrap"

export interface SliceManifest {
  id: string
  ownedFiles: string[]
  acceptanceCommands: string[]
  dependsOn?: string[]
  generatedFiles?: string[]
  wave?: number
}

export type SliceConflictKind =
  | "overlapping_owned_file"
  | "dependency_cycle"
  | "same_wave_dependency"
  | "missing_acceptance_command"
  | "owned_path_outside_package"
  | "acceptance_command_not_package_local"
  | "generated_file_without_owner"
  | "protected_task0_red_test"
  | "unknown_dependency"

export interface SliceConflict {
  kind: SliceConflictKind
  sliceIds: string[]
  message: string
  files?: string[]
  command?: string
}

export interface SliceManifestValidation {
  ok: boolean
  sessionsStarted: number
  overlappingFiles: string[]
  conflicts: SliceConflict[]
  reason?: string
}

export interface SliceWave {
  index: number
  sliceIds: string[]
}

export interface SlicePlan extends SliceManifestValidation {
  waves: SliceWave[]
}

const protectedTask0RedTests = new Set([
  "test/workflow/bootstrap.test.ts",
  "test/workflow/slice-manifest.test.ts",
  "test/workflow/parallel-implementation.test.ts",
  "test/workflow/read-only-review.test.ts",
  "test/workflow/verification-gate.test.ts",
])

export function validateSliceManifest(slices: SliceManifest[]): SliceManifestValidation {
  const conflicts = reportSliceConflicts(slices)
  const overlappingFiles = conflicts.flatMap((conflict) => (conflict.kind === "overlapping_owned_file" ? conflict.files ?? [] : []))

  return {
    ok: conflicts.length === 0,
    sessionsStarted: conflicts.length === 0 ? slices.length : 0,
    overlappingFiles,
    conflicts,
    ...(conflicts.length > 0 ? { reason: conflicts.map((conflict) => conflict.message).join("; ") } : {}),
  }
}

export function reportSliceConflicts(slices: SliceManifest[]): SliceConflict[] {
  return [
    ...overlappingFileConflicts(slices),
    ...sliceLocalityConflicts(slices),
    ...acceptanceCommandConflicts(slices),
    ...generatedFileConflicts(slices),
    ...protectedTask0Conflicts(slices),
    ...unknownDependencyConflicts(slices),
    ...sameWaveDependencyConflicts(slices),
    ...dependencyCycleConflicts(slices),
  ]
}

export function planSliceWaves(slices: SliceManifest[]): SlicePlan {
  const validation = validateSliceManifest(slices)
  if (!validation.ok) return { ...validation, waves: [] }

  const slicesById = new Map(slices.map((slice) => [slice.id, slice]))
  const waveBySliceId = new Map<string, number>()
  const waveFor = (slice: SliceManifest): number => {
    const cached = waveBySliceId.get(slice.id)
    if (cached !== undefined) return cached

    const dependencies = (slice.dependsOn ?? []).map((id) => slicesById.get(id)).filter((dependency): dependency is SliceManifest => Boolean(dependency))
    const wave = dependencies.length === 0 ? 0 : Math.max(...dependencies.map(waveFor)) + 1
    waveBySliceId.set(slice.id, wave)
    return wave
  }
  const sliceIdsByWave = slices.reduce((map, slice) => {
    const wave = waveFor(slice)
    return map.set(wave, [...(map.get(wave) ?? []), slice.id])
  }, new Map<number, string[]>())

  return {
    ...validation,
    waves: Array.from(sliceIdsByWave.entries())
      .sort((left, right) => left[0] - right[0])
      .map(([index, sliceIds]) => ({ index, sliceIds })),
  }
}

function overlappingFileConflicts(slices: SliceManifest[]): SliceConflict[] {
  const ownersByFile = slices.reduce((map, slice) => {
    return slice.ownedFiles.reduce((innerMap, file) => {
      const normalized = normalizeManifestPath(file)
      return innerMap.set(normalized, [...(innerMap.get(normalized) ?? []), slice.id])
    }, map)
  }, new Map<string, string[]>())

  return Array.from(ownersByFile.entries())
    .filter((entry) => entry[1].length > 1)
    .map(([file, sliceIds]) =>
      sliceConflict({
        kind: "overlapping_owned_file",
        sliceIds,
        files: [file],
        message: `owned file ${file} is claimed by ${sliceIds.join(", ")}`,
      }),
    )
}

function sliceLocalityConflicts(slices: SliceManifest[]): SliceConflict[] {
  return slices.flatMap((slice) =>
    slice.ownedFiles
      .map(normalizeManifestPath)
      .filter((file) => !isPackageLocalPath(file))
      .map((file) =>
        sliceConflict({
          kind: "owned_path_outside_package",
          sliceIds: [slice.id],
          files: [file],
          message: `owned file ${file} is outside the standalone package`,
        }),
      ),
  )
}

function acceptanceCommandConflicts(slices: SliceManifest[]): SliceConflict[] {
  return slices.flatMap((slice) => {
    const commands = slice.acceptanceCommands.filter((command) => command.trim().length > 0)
    if (commands.length === 0) {
      return [
        sliceConflict({
          kind: "missing_acceptance_command",
          sliceIds: [slice.id],
          message: `slice ${slice.id} must declare at least one acceptance command`,
        }),
      ]
    }

    return commands.flatMap((command) => {
      const result = validatePackageCommand({ command, cwd: expectedPackageRoot })
      if (result.ok) return []

      return [
        sliceConflict({
          kind: "acceptance_command_not_package_local",
          sliceIds: [slice.id],
          command,
          message: `acceptance command for ${slice.id} is not package-local: ${result.reason}`,
        }),
      ]
    })
  })
}

function generatedFileConflicts(slices: SliceManifest[]): SliceConflict[] {
  return slices.flatMap((slice) => {
    const ownedFiles = new Set(slice.ownedFiles.map(normalizeManifestPath))
    return (slice.generatedFiles ?? [])
      .map(normalizeManifestPath)
      .filter((file) => !ownedFiles.has(file))
      .map((file) =>
        sliceConflict({
          kind: "generated_file_without_owner",
          sliceIds: [slice.id],
          files: [file],
          message: `generated file ${file} must also be owned by ${slice.id}`,
        }),
      )
  })
}

function protectedTask0Conflicts(slices: SliceManifest[]): SliceConflict[] {
  return slices.flatMap((slice) =>
    slice.ownedFiles
      .map(normalizeManifestPath)
      .filter((file) => protectedTask0RedTests.has(file))
      .map((file) =>
        sliceConflict({
          kind: "protected_task0_red_test",
          sliceIds: [slice.id],
          files: [file],
          message: `protected Task 0 RED test ${file} cannot be owned by ${slice.id}`,
        }),
      ),
  )
}

function unknownDependencyConflicts(slices: SliceManifest[]): SliceConflict[] {
  const sliceIds = new Set(slices.map((slice) => slice.id))
  return slices.flatMap((slice) =>
    (slice.dependsOn ?? [])
      .filter((dependencyId) => !sliceIds.has(dependencyId))
      .map((dependencyId) =>
        sliceConflict({
          kind: "unknown_dependency",
          sliceIds: [slice.id, dependencyId],
          message: `slice ${slice.id} depends on unknown slice ${dependencyId}`,
        }),
      ),
  )
}

function sameWaveDependencyConflicts(slices: SliceManifest[]): SliceConflict[] {
  const slicesById = new Map(slices.map((slice) => [slice.id, slice]))
  return slices.flatMap((slice) =>
    (slice.dependsOn ?? []).flatMap((dependencyId) => {
      const dependency = slicesById.get(dependencyId)
      if (!dependency || slice.wave === undefined || dependency.wave === undefined || slice.wave !== dependency.wave) return []

      return [
        sliceConflict({
          kind: "same_wave_dependency",
          sliceIds: [slice.id, dependencyId],
          message: `slice ${slice.id} depends on ${dependencyId} in the same wave ${slice.wave}`,
        }),
      ]
    }),
  )
}

function dependencyCycleConflicts(slices: SliceManifest[]): SliceConflict[] {
  const cycle = findDependencyCycle(slices)
  if (!cycle) return []

  return [
    sliceConflict({
      kind: "dependency_cycle",
      sliceIds: cycle,
      message: `dependency cycle detected: ${cycle.join(" -> ")}`,
    }),
  ]
}

function findDependencyCycle(slices: SliceManifest[]): string[] | undefined {
  const slicesById = new Map(slices.map((slice) => [slice.id, slice]))
  const visited = new Set<string>()
  let cycle: string[] | undefined
  const visit = (slice: SliceManifest, path: string[]) => {
    if (cycle) return
    if (path.includes(slice.id)) {
      cycle = [...path.slice(path.indexOf(slice.id)), slice.id]
      return
    }
    if (visited.has(slice.id)) return

    visited.add(slice.id)
    const dependencies = (slice.dependsOn ?? [])
      .map((dependencyId) => slicesById.get(dependencyId))
      .filter((dependency): dependency is SliceManifest => Boolean(dependency))
    dependencies.forEach((dependency) => visit(dependency, [...path, slice.id]))
  }

  slices.forEach((slice) => visit(slice, []))
  return cycle
}

function isPackageLocalPath(file: string): boolean {
  if (file.startsWith("/")) return false
  if (file.split("/").includes("..")) return false
  return file.length > 0
}

function normalizeManifestPath(file: string): string {
  return file.replaceAll("\\", "/").replace(/^\.\//, "")
}

function sliceConflict(conflict: SliceConflict): SliceConflict {
  return conflict
}

export * as WorkflowSlices from "./slices"
