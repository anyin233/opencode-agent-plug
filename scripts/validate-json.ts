import { readFileSync, readdirSync, statSync } from "fs"
import { join } from "path"

const root = process.cwd()

/**
 * Walks package files while skipping generated dependency directories.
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
const jsonFiles = files(root).filter((file) => file.endsWith(".json"))
const jsoncFiles = files(root).filter((file) => file.endsWith(".jsonc"))
for (const file of jsonFiles) JSON.parse(readFileSync(join(root, file), "utf8"))
for (const file of jsoncFiles) parseJsonc(readFileSync(join(root, file), "utf8"))

console.log(`validate-json: ${jsonFiles.length} JSON and ${jsoncFiles.length} JSONC files parsed`)
