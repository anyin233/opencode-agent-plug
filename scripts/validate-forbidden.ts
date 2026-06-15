import { readFileSync, readdirSync, statSync } from "fs"
import { join } from "path"

const root = process.cwd()
const forbidden = [
  "/" + "Users" + "/",
  "anyin233" + "/" + "skill" + "_home",
  "Project" + "/" + "skill" + "_home",
  "skill" + "_home",
  "packages/opencode/src/" + "mcp",
]

/**
 * Walks package files while skipping dependency and VCS directories.
 * @param directory absolute directory to inspect
 * @returns package file paths relative to the package root
 */
function files(directory: string): string[] {
  return readdirSync(directory).flatMap((entry) => {
    if ([".git", "node_modules", ".bun"].includes(entry)) return []

    const fullPath = join(directory, entry)
    const relativePath = fullPath.slice(root.length + 1)
    if (statSync(fullPath).isDirectory()) return files(fullPath)

    return [relativePath]
  })
}

const offenders = files(root).flatMap((file) => {
  const content = readFileSync(join(root, file), "utf8")
  return forbidden.filter((term) => content.includes(term)).map((term) => `${file}: ${term}`)
})

if (offenders.length > 0) throw new Error(`forbidden references found:\n${offenders.join("\n")}`)

console.log(`validate-forbidden: scanned ${files(root).length} files, no forbidden references found`)
