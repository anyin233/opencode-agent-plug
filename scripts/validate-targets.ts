import { readFileSync } from "fs"
import { join } from "path"
import { approvedWorkflowMcpToolNames } from "../src/workflow/mcp-contract"

const root = process.cwd()
const serverName = "opencode-workflow"

/**
 * Reads and parses a JSON file relative to the package root.
 * @param relativePath path to a JSON file inside the package
 * @returns parsed JSON object
 */
function readJson(relativePath: string): Record<string, unknown> {
  return JSON.parse(readFileSync(join(root, relativePath), "utf8")) as Record<string, unknown>
}

/**
 * Parses the JSONC subset used by target examples.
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
 * Extracts a Claude/Codex MCP server declaration.
 * @param artifact parsed plugin or MCP artifact
 * @returns MCP server declaration for the workflow server
 */
function mcpServer(artifact: Record<string, unknown>): Record<string, unknown> {
  const servers = artifact.mcpServers as Record<string, unknown>
  return servers[serverName] as Record<string, unknown>
}

/**
 * Requires that an artifact's workflow server uses the installed package command.
 * @param server MCP server object
 * @param file artifact file name for diagnostics
 */
function requireLocalServer(server: Record<string, unknown>, file: string): void {
  if (server.type !== "local") throw new Error(`${file} must declare a local MCP server`)
  if (JSON.stringify(server.command) !== JSON.stringify(["opencode-workflow-mcp"])) throw new Error(`${file} has wrong MCP command`)
  if (server.cwd !== undefined) throw new Error(`${file} must not set cwd for the installed MCP command`)
}

const claudeManifest = readJson("targets/claude-plugin/.claude-plugin/plugin.json")
const claudeMcp = readJson("targets/claude-plugin/.mcp.json")
const codexManifest = readJson("targets/codex-plugin/.codex-plugin/plugin.json")
const codexMcp = readJson("targets/codex-plugin/.mcp.json")
for (const [file, artifact] of [
  ["targets/claude-plugin/.claude-plugin/plugin.json", claudeManifest],
  ["targets/claude-plugin/.mcp.json", claudeMcp],
  ["targets/codex-plugin/.codex-plugin/plugin.json", codexManifest],
  ["targets/codex-plugin/.mcp.json", codexMcp],
] as const) requireLocalServer(mcpServer(artifact), file)

if (JSON.stringify(claudeManifest.toolNames) !== JSON.stringify(approvedWorkflowMcpToolNames)) throw new Error("Claude tool names differ from approved workflow tool names")
if (JSON.stringify(codexManifest.toolNames) !== JSON.stringify(approvedWorkflowMcpToolNames)) throw new Error("Codex tool names differ from approved workflow tool names")
if (JSON.stringify(mcpServer(claudeManifest)) !== JSON.stringify(mcpServer(claudeMcp))) throw new Error("Claude manifest and MCP config differ")
if (JSON.stringify(mcpServer(codexManifest)) !== JSON.stringify(mcpServer(codexMcp))) throw new Error("Codex manifest and MCP config differ")

const opencode = parseJsonc(readFileSync(join(root, "targets/opencode/examples/opencode.jsonc"), "utf8")) as { mcp: Record<string, Record<string, unknown>> }
requireLocalServer(opencode.mcp[serverName], "targets/opencode/examples/opencode.jsonc")
if (opencode.mcp[serverName].enabled !== true) throw new Error("OpenCode example must enable the workflow server")

console.log("validate-targets: Claude, Codex, and OpenCode artifacts are consistent")
