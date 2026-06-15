# opencode-agent-plug

Standalone Bun/TypeScript package for the verified OpenCode workflow MCP server. The runtime lives under `src/workflow` and is packaged for Claude Code, Codex, and OpenCode without depending on OpenCode monorepo internals.

## What Is Included

- `src/workflow`: workflow runtime and MCP server.
- `src/bin/opencode-workflow-mcp.ts`: stdio MCP entrypoint.
- `targets/claude-plugin`: Claude Code plugin manifest, MCP config, and skill.
- `targets/codex-plugin`: Codex plugin manifest, MCP config, and skill.
- `targets/opencode`: OpenCode skill and `opencode.jsonc` example.
- `scripts`: validation scripts for JSON/JSONC, skills, forbidden references, README content, and target consistency.

## Install

```bash
bun install
bun link
```

## Run The MCP Server

```bash
opencode-workflow-mcp
```

Optional environment variables:

- `OPENCODE_WORKFLOW_STATE_DIR`: state directory outside the workspace. Defaults to `/tmp/opencode-workflow`.
- `OPENCODE_WORKFLOW_BASE_URL`: OpenCode server URL. Defaults to `http://127.0.0.1:4096`.

## Validate

Run the full validation suite:

```bash
bun run validate
```

Individual commands:

```bash
bun run validate:json
bun run typecheck
bun run test:package
bun run test:workflow
bun run validate:skills
bun run validate:forbidden
bun run validate:readme
bun run validate:targets
```

## Approved Workflow Tools

The package preserves these approved workflow MCP tool names:

- `opencode.agents.discover`
- `workflow.bootstrapSameWorkspace`
- `workflow.create`
- `workflow.approve`
- `workflow.status`
- `workflow.pause`
- `workflow.resume`
- `workflow.stop`
- `workflow.restartPhase`
- `opencode.session.start`
- `opencode.session.result`
- `opencode.session.cancel`
- `workspace.snapshot.create`
- `workspace.ownership.audit`
- `workspace.lease.escalate`
- `workspace.repairGate`
- `reviews.runReadOnly`
- `verification.record`
- `workflow.report`

## Packaging Targets

Copy the matching target directory into the host tool's plugin or project configuration area:

- Claude Code: `targets/claude-plugin`
- Codex: `targets/codex-plugin`
- OpenCode: `targets/opencode`

Each copied target points at the installed MCP command: `opencode-workflow-mcp`. Install or link this package before using copied target artifacts.
