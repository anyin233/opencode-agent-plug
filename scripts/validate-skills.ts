import { readFileSync } from "fs"
import { join } from "path"

const root = process.cwd()
const skillFiles = [
  "targets/claude-plugin/skills/opencode-workflow/SKILL.md",
  "targets/codex-plugin/skills/opencode-workflow/SKILL.md",
  "targets/opencode/.opencode/skills/opencode-workflow/SKILL.md",
]
const requiredTerms = [
  "name: opencode-workflow",
  "description: Use when",
  "workflow.bootstrapSameWorkspace",
  "workflow.create",
  "workflow.status",
  "verification.record",
  "command: [opencode-workflow-mcp]",
]

/**
 * Ensures a condition is true with a validation-oriented error message.
 * @param condition validation result
 * @param message error message when validation fails
 */
function requireCondition(condition: boolean, message: string): void {
  if (!condition) throw new Error(message)
}

for (const file of skillFiles) {
  const content = readFileSync(join(root, file), "utf8")
  requireCondition(content.startsWith("---\n"), `${file} must start with YAML frontmatter`)
  requireCondition(content.includes("\n---\n"), `${file} must close YAML frontmatter`)
  for (const term of requiredTerms) requireCondition(content.includes(term), `${file} missing ${term}`)
  requireCondition(!content.includes("root bun test"), `${file} must not recommend broad root tests`)
}

console.log(`validate-skills: ${skillFiles.length} skills validated`)
