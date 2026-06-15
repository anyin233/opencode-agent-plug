import { describe, expect, test } from "bun:test"
import { existsSync, readFileSync } from "fs"
import { join } from "path"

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

const targetSkillFiles = [
  "targets/claude-plugin/skills/opencode-workflow/SKILL.md",
  "targets/codex-plugin/skills/opencode-workflow/SKILL.md",
  "targets/opencode/.opencode/skills/opencode-workflow/SKILL.md",
]
const obsoletePackageRunCommand = ["bun", "run", "opencode-workflow-mcp"].join(" ")

/**
 * Reads and parses a JSON target artifact.
 * @param relativePath path to a JSON file inside the package
 * @returns parsed JSON object
 */
function readJson(relativePath: string): Record<string, unknown> {
  return JSON.parse(readFileSync(join(root, relativePath), "utf8")) as Record<string, unknown>
}

/**
 * Parses the limited JSONC syntax used by shipped examples.
 * @param source JSONC document text
 * @returns parsed JSON-compatible value
 */
function parseJsonc(source: string): unknown {
  let output = ""
  let inString = false
  let escaped = false
  for (let index = 0; index < source.length; index += 1) {
    const character = source[index]
    const next = source[index + 1]
    if (inString) {
      output += character
      if (escaped) {
        escaped = false
        continue
      }
      if (character === "\\") escaped = true
      if (character === "\"") inString = false
      continue
    }
    if (character === "\"") {
      inString = true
      output += character
      continue
    }
    if (character === "/" && next === "/") {
      while (index < source.length && source[index] !== "\n") index += 1
      output += "\n"
      continue
    }
    output += character
  }

  return JSON.parse(output.replace(/,\s*([}\]])/g, "$1"))
}
/**
 * Extracts a local workflow server command from plugin or MCP config objects.
 * @param artifact parsed artifact object
 * @returns command entry from the opencode workflow server declaration
 */
function workflowServer(artifact: Record<string, unknown>): Record<string, unknown> {
  const servers = artifact.mcpServers as Record<string, unknown>
  return servers["opencode-workflow"] as Record<string, unknown>
}

/**
 * Verifies copied target artifacts resolve the MCP server through an installed binary.
 * @param server parsed workflow MCP server declaration
 */
function expectInstalledWorkflowCommand(server: Record<string, unknown>): void {
  expect(server.command).toEqual(["opencode-workflow-mcp"])
  expect(server.cwd).toBeUndefined()
}

describe("target packaging artifacts", () => {
  test("ships Claude Code plugin manifest, MCP config, and skill", () => {
    expect(existsSync(join(root, "targets/claude-plugin/.claude-plugin/plugin.json"))).toBe(true)
    expect(existsSync(join(root, "targets/claude-plugin/.mcp.json"))).toBe(true)
    expect(existsSync(join(root, "targets/claude-plugin/skills/opencode-workflow/SKILL.md"))).toBe(true)

    const manifest = readJson("targets/claude-plugin/.claude-plugin/plugin.json")
    const mcp = readJson("targets/claude-plugin/.mcp.json")

    expect(manifest.name).toBe("opencode-workflow")
    expect(manifest.skills).toBe("./skills/")
    expect(manifest.toolNames).toEqual([...approvedToolNames])
    expect(workflowServer(manifest)).toEqual(workflowServer(mcp))
    expect(workflowServer(manifest).type).toBe("local")
    expectInstalledWorkflowCommand(workflowServer(manifest))
  })

  test("ships Codex plugin manifest, MCP config, and skill", () => {
    expect(existsSync(join(root, "targets/codex-plugin/.codex-plugin/plugin.json"))).toBe(true)
    expect(existsSync(join(root, "targets/codex-plugin/.mcp.json"))).toBe(true)
    expect(existsSync(join(root, "targets/codex-plugin/skills/opencode-workflow/SKILL.md"))).toBe(true)

    const manifest = readJson("targets/codex-plugin/.codex-plugin/plugin.json")
    const mcp = readJson("targets/codex-plugin/.mcp.json")

    expect(manifest.name).toBe("opencode-workflow")
    expect(manifest.skills).toBe("./skills/")
    expect(manifest.toolNames).toEqual([...approvedToolNames])
    expect(workflowServer(manifest)).toEqual(workflowServer(mcp))
    expect(workflowServer(manifest).type).toBe("local")
    expectInstalledWorkflowCommand(workflowServer(manifest))
  })

  test("ships OpenCode skill and JSONC example with local MCP configuration", () => {
    expect(existsSync(join(root, "targets/opencode/.opencode/skills/opencode-workflow/SKILL.md"))).toBe(true)
    expect(existsSync(join(root, "targets/opencode/examples/opencode.jsonc"))).toBe(true)

    const config = parseJsonc(readFileSync(join(root, "targets/opencode/examples/opencode.jsonc"), "utf8")) as { mcp: Record<string, Record<string, unknown>> }
    expect(config.mcp["opencode-workflow"].type).toBe("local")
    expectInstalledWorkflowCommand(config.mcp["opencode-workflow"])
    expect(config.mcp["opencode-workflow"].enabled).toBe(true)
  })

  test("all shipped skills have valid frontmatter and mention approved workflow tools", () => {
    for (const skillFile of targetSkillFiles) {
      const skill = readFileSync(join(root, skillFile), "utf8")
      expect(skill).toStartWith("---\n")
      expect(skill).toContain("name: opencode-workflow")
      expect(skill).toContain("description: Use when")
      expect(skill).toContain("workflow.bootstrapSameWorkspace")
      expect(skill).toContain("workflow.create")
      expect(skill).toContain("workflow.status")
      expect(skill).toContain("verification.record")
      expect(skill).toContain("command: [opencode-workflow-mcp]")
      expect(skill).not.toContain(obsoletePackageRunCommand)
      expect(skill).not.toContain("root bun test")
    }
  })
})
