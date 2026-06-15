import { describe, expect, test } from "bun:test"
import { existsSync, readdirSync, readFileSync, statSync } from "fs"
import { join } from "path"

const root = process.cwd()
const requiredFiles = [
  "package.json",
  "tsconfig.json",
  "README.md",
  ".github/workflows/validate.yml",
  "src/bin/opencode-workflow-mcp.ts",
  "src/workflow/bootstrap.ts",
  "src/workflow/runner.ts",
  "src/workflow/verification.ts",
  "src/workflow/plugin-contract.ts",
  "src/workflow/opencode-adapter.ts",
  "src/workflow/workspace-audit.ts",
  "src/workflow/mcp-contract.ts",
  "src/workflow/review.ts",
  "src/workflow/mcp-server.ts",
  "src/workflow/slices.ts",
  "src/workflow/state.ts",
  "scripts/validate-json.ts",
  "scripts/validate-skills.ts",
  "scripts/validate-forbidden.ts",
  "scripts/validate-readme.ts",
  "scripts/validate-targets.ts",
  "test/package-layout.test.ts",
  "test/artifact-validation.test.ts",
  "test/workflow-standalone.test.ts",
]

const validationScripts = [
  "validate:json",
  "validate:skills",
  "validate:forbidden",
  "validate:readme",
  "validate:targets",
  "validate",
  "typecheck",
  "test:package",
  "test:workflow",
]

/**
 * Reads and parses a JSON file relative to the package root.
 * @param relativePath path to a JSON file inside the package
 * @returns parsed JSON object
 */
function readJson(relativePath: string): Record<string, unknown> {
  return JSON.parse(readFileSync(join(root, relativePath), "utf8")) as Record<string, unknown>
}

/**
 * Walks package files while skipping dependency and VCS directories.
 * @param directory absolute directory to walk
 * @returns package file paths relative to the repository root
 */
function listPackageFiles(directory: string): string[] {
  return readdirSync(directory).flatMap((entry) => {
    if ([".git", "node_modules", ".bun"].includes(entry)) return []

    const fullPath = join(directory, entry)
    const relativePath = fullPath.slice(root.length + 1)
    if (statSync(fullPath).isDirectory()) return listPackageFiles(fullPath)

    return [relativePath]
  })
}

describe("standalone package layout", () => {
  test("ships every required source, test, script, documentation, and CI file", () => {
    for (const file of requiredFiles) {
      expect(existsSync(join(root, file)), `${file} should exist`).toBe(true)
    }
  })

  test("declares a minimal standalone Bun TypeScript package", () => {
    const packageJson = readJson("package.json")
    const dependencies = packageJson.dependencies as Record<string, string>
    const devDependencies = packageJson.devDependencies as Record<string, string>
    const scripts = packageJson.scripts as Record<string, string>

    expect(packageJson.name).toBe("opencode-agent-plug")
    expect(packageJson.type).toBe("module")
    expect(packageJson.private).toBe(true)
    expect(packageJson.bin).toEqual({ "opencode-workflow-mcp": "./src/bin/opencode-workflow-mcp.ts" })
    expect(readFileSync(join(root, "src/bin/opencode-workflow-mcp.ts"), "utf8")).toStartWith("#!/usr/bin/env bun\n")
    expect(statSync(join(root, "src/bin/opencode-workflow-mcp.ts")).mode & 0o111).not.toBe(0)
    expect(dependencies["@modelcontextprotocol/sdk"]).toBe("1.29.0")
    expect(dependencies.zod).toBeDefined()
    expect(Object.keys(dependencies).sort()).toEqual(["@modelcontextprotocol/sdk", "zod"])
    expect(devDependencies.typescript).toBeDefined()
    expect(devDependencies["@types/bun"]).toBeDefined()

    for (const scriptName of validationScripts) {
      expect(scripts[scriptName], `${scriptName} script should exist`).toBeDefined()
    }
  })

  test("does not ship forbidden private or obsolete target references", () => {
    const forbidden = [
      "/" + "Users" + "/",
      "anyin233" + "/" + "skill" + "_home",
      "Project" + "/" + "skill" + "_home",
      "skill" + "_home",
      "packages/opencode/src/" + "mcp",
    ]
    const offenders = listPackageFiles(root).flatMap((relativePath) => {
      const content = readFileSync(join(root, relativePath), "utf8")
      return forbidden.filter((pattern) => content.includes(pattern)).map((pattern) => `${relativePath}: ${pattern}`)
    })

    expect(offenders).toEqual([])
  })
})
