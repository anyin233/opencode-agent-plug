import { readFileSync } from "fs"
import { join } from "path"

const readme = readFileSync(join(process.cwd(), "README.md"), "utf8")
const required = [
  "# opencode-agent-plug",
  "bun install",
  "opencode-workflow-mcp",
  "bun run validate",
  "targets/claude-plugin",
  "targets/codex-plugin",
  "targets/opencode",
  "workflow.bootstrapSameWorkspace",
  "verification.record",
]

for (const term of required) {
  if (!readme.includes(term)) throw new Error(`README missing ${term}`)
}

console.log(`validate-readme: ${required.length} required sections and terms found`)
