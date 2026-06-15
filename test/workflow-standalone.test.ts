import { describe, expect, test } from "bun:test"
import { existsSync, mkdtempSync, readFileSync, rmSync } from "fs"
import { tmpdir } from "os"
import { join, resolve } from "path"

const root = process.cwd()
const approvedToolNames = [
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

/**
 * Creates and cleans up a temporary state directory for workflow tests.
 * @param callback receives an absolute temporary directory path
 * @returns callback result
 */
async function withStateDir<T>(callback: (stateDir: string) => Promise<T>): Promise<T> {
  const stateDir = mkdtempSync(join(tmpdir(), "opencode-agent-plug-"))
  try {
    return await callback(stateDir)
  } finally {
    rmSync(stateDir, { recursive: true, force: true })
  }
}

describe("standalone workflow runtime", () => {
  test("exports exactly the approved workflow MCP tool names", async () => {
    expect(existsSync(join(root, "src/workflow/mcp-contract.ts"))).toBe(true)
    const contract = await import("../src/workflow/mcp-contract")

    expect(contract.approvedWorkflowMcpToolNames).toEqual([...approvedToolNames])
    expect(new Set(contract.approvedWorkflowMcpToolNames).size).toBe(approvedToolNames.length)
    expect(contract.workflowMcpToolContracts.map((tool) => tool.name)).toEqual([...approvedToolNames])
  })

  test("uses current package paths instead of private source or monorepo paths", async () => {
    expect(existsSync(join(root, "src/workflow/bootstrap.ts"))).toBe(true)
    const bootstrap = await import("../src/workflow/bootstrap")
    const contract = await import("../src/workflow/mcp-contract")

    expect(bootstrap.expectedPackageRoot).toBe(resolve(root))
    expect(bootstrap.expectedWorktreeRoot).toBe(resolve(root))
    expect(contract.workflowMcpSourcePath).toBe("src/workflow/mcp-contract.ts")
    expect(contract.workflowMcpWriteOwnership).toEqual(["src/workflow/mcp-contract.ts"])
    const bootstrapSource = readFileSync(join(root, "src/workflow/bootstrap.ts"), "utf8")
    expect(bootstrapSource).not.toContain("/" + "Users" + "/")
    expect(`${bootstrap.expectedPackageRoot}\n${bootstrap.expectedWorktreeRoot}`).not.toContain("packages/opencode")
  })

  test("bootstraps against the standalone package root and rejects unsafe commands", async () => {
    expect(existsSync(join(root, "src/workflow/bootstrap.ts"))).toBe(true)
    const bootstrap = await import("../src/workflow/bootstrap")
    const state = await import("../src/workflow/state")

    await withStateDir(async (stateDir) => {
      const approved = state.approveRun(
        state.createRunState({
          runId: "standalone-bootstrap",
          worktreeRoot: bootstrap.expectedWorktreeRoot,
          packageRoot: bootstrap.expectedPackageRoot,
          runtimeStateDir: stateDir,
        }),
        { idempotencyKey: "standalone-bootstrap:approval" },
      )

      const result = bootstrap.bootstrapSameWorkspace({
        worktreeRoot: bootstrap.expectedWorktreeRoot,
        packageRoot: bootstrap.expectedPackageRoot,
        repositoryRoot: bootstrap.expectedWorktreeRoot,
        runtimeStateDir: stateDir,
        dirtyFiles: [],
        approvedDirtyFiles: [],
        packageCommands: [{ command: "bun test test/workflow-standalone.test.ts", cwd: bootstrap.expectedPackageRoot }],
        server: { mode: "attach", baseUrl: "http://127.0.0.1:4096" },
        state: approved.state,
      })

      expect(result.ok).toBe(true)
      expect(bootstrap.validatePackageCommand({ command: "bun test", cwd: bootstrap.expectedPackageRoot })).toEqual({ ok: false, reason: "root_bun_test" })
      expect(bootstrap.validatePackageCommand({ command: "bun test test/workflow-standalone.test.ts", cwd: bootstrap.expectedPackageRoot })).toEqual({ ok: true })

      const escapingCommands = [
        "cd ./.. && bun test test/workflow-standalone.test.ts",
        "cd .. && bun test test/workflow-standalone.test.ts",
        "bun test ../test/workflow-standalone.test.ts",
        "bun test test/../workflow-standalone.test.ts",
        "bun test test/..",
        String.raw`bun test test\..\workflow-standalone.test.ts`,
      ] as const
      for (const command of escapingCommands) {
        expect(bootstrap.validatePackageCommand({ command, cwd: bootstrap.expectedPackageRoot })).toEqual({ ok: false, reason: "escapes_package_root" })
      }
    })
  })

  test("lists tools and routes workflow.status through the in-process MCP surface", async () => {
    expect(existsSync(join(root, "src/workflow/mcp-server.ts"))).toBe(true)
    const mcpServer = await import("../src/workflow/mcp-server")
    const runner = await import("../src/workflow/runner")
    const adapter = await import("../src/workflow/opencode-adapter")
    const bootstrap = await import("../src/workflow/bootstrap")

    await withStateDir(async (stateDir) => {
      const server = mcpServer.createWorkflowMcpServer({
        runner: runner.createWorkflowRunner({
          worktreeRoot: bootstrap.expectedWorktreeRoot,
          packageRoot: bootstrap.expectedPackageRoot,
          repositoryRoot: bootstrap.expectedWorktreeRoot,
          runtimeStateDir: stateDir,
          adapter: adapter.createOpenCodeAdapter({
            transport: {
              request: async () => ({ status: 200, body: { data: [] } }),
            },
          }),
        }),
      })

      expect(server.listTools().map((tool) => tool.name)).toEqual([...approvedToolNames])
      expect(await server.callTool("workflow.status", { runId: "standalone-status" })).toMatchObject({ runId: "standalone-status" })
    })
  })

  test("rejects malformed workspace and review MCP inputs with deliberate errors", async () => {
    expect(existsSync(join(root, "src/workflow/mcp-server.ts"))).toBe(true)
    const mcpServer = await import("../src/workflow/mcp-server")
    const runner = await import("../src/workflow/runner")
    const adapter = await import("../src/workflow/opencode-adapter")
    const bootstrap = await import("../src/workflow/bootstrap")

    await withStateDir(async (stateDir) => {
      const server = mcpServer.createWorkflowMcpServer({
        runner: runner.createWorkflowRunner({
          worktreeRoot: bootstrap.expectedWorktreeRoot,
          packageRoot: bootstrap.expectedPackageRoot,
          repositoryRoot: bootstrap.expectedWorktreeRoot,
          runtimeStateDir: stateDir,
          adapter: adapter.createOpenCodeAdapter({
            transport: {
              request: async () => ({ status: 200, body: { data: [] } }),
            },
          }),
        }),
      })

      const malformedTools = [
        "workspace.snapshot.create",
        "workspace.ownership.audit",
        "workspace.lease.escalate",
        "reviews.runReadOnly",
      ] as const
      for (const tool of malformedTools) {
        await expect(server.callTool(tool, {})).rejects.toThrow(`invalid workflow MCP input for ${tool}`)
      }
      await expect(server.callTool("workspace.repairGate", { runId: "repair-run" })).rejects.toThrow("invalid workflow MCP input for workspace.repairGate")
    })
  })

  test("keeps workflow sources free of source MCP coupling and forbidden target references", () => {
    const workflowDir = join(root, "src/workflow")
    expect(existsSync(workflowDir)).toBe(true)
    const source = [
      "bootstrap.ts",
      "runner.ts",
      "verification.ts",
      "plugin-contract.ts",
      "opencode-adapter.ts",
      "workspace-audit.ts",
      "mcp-contract.ts",
      "review.ts",
      "mcp-server.ts",
      "slices.ts",
      "state.ts",
    ].map((file) => readFileSync(join(workflowDir, file), "utf8")).join("\n")

    expect(source).not.toContain("packages/opencode/src/" + "mcp")
    expect(source).not.toContain("/" + "Users" + "/")
    expect(source).not.toContain("anyin233" + "/" + "skill" + "_home")
  })
})
