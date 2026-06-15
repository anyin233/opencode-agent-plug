---
name: opencode-workflow
description: Use when coordinating OpenCode same-workspace workflow runs, MCP workflow tools, package-local agent orchestration, workflow verification evidence, or read-only review gates.
---

# OpenCode Workflow

Use this skill when a task needs the standalone OpenCode workflow MCP server.

## Setup

Install this package so its MCP binary is on PATH, for example from the package root:

```bash
bun install
bun link
```

Configure the local MCP server with command: [opencode-workflow-mcp].

## Workflow Tools

The server exposes the approved workflow tool names only:

- opencode.agents.discover
- workflow.bootstrapSameWorkspace
- workflow.create
- workflow.approve
- workflow.status
- workflow.pause
- workflow.resume
- workflow.stop
- workflow.restartPhase
- opencode.session.start
- opencode.session.result
- opencode.session.cancel
- workspace.snapshot.create
- workspace.ownership.audit
- workspace.lease.escalate
- workspace.repairGate
- reviews.runReadOnly
- verification.record
- workflow.report

## Operating Rules

- Start with `workflow.bootstrapSameWorkspace` before creating or launching workflow runs.
- Use package-local commands such as `bun test test/workflow-standalone.test.ts`; do not run broad unscoped test commands.
- Record verification evidence with `verification.record` before final reporting.
- Use `reviews.runReadOnly` for review-only passes and keep review agents from mutating files.
- Use `workspace.ownership.audit` before accepting writes from parallel implementation slices.

## Common Mistakes

| Mistake | Fix |
| --- | --- |
| MCP command not found | Install or link this package so `opencode-workflow-mcp` is on PATH. |
| Using unapproved tool names | Use only the tool list in this skill. |
| Skipping bootstrap | Call `workflow.bootstrapSameWorkspace` first. |
