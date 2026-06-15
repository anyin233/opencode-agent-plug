export type OpenCodeMethod = "GET" | "POST"

export type OpenCodeProtocol = "v2" | "legacy"

export interface OpenCodeRequest {
  method: OpenCodeMethod
  path: string
  body?: unknown
  query?: Record<string, string | number | boolean | undefined>
}

export interface OpenCodeResponse {
  status: number
  body?: unknown
}

export interface OpenCodeTransport {
  request(request: OpenCodeRequest): Promise<OpenCodeResponse>
}

export interface OpenCodeRouteDeclaration {
  method: OpenCodeMethod
  path: string
}

export interface OpenCodeAgent {
  id: string
  name?: string
}

export interface OpenCodeSession {
  id: string
  agent: string
  protocol: OpenCodeProtocol
}

export interface OpenCodeClock {
  now(): number
  sleep(ms: number): Promise<void>
}

export interface OpenCodeLifecycle {
  start(input: OpenCodeStartInput): Promise<OpenCodeStartedServer>
}

export interface OpenCodeAdapterOptions {
  transport: OpenCodeTransport
  verifiedRoutes?: OpenCodeRouteDeclaration[]
  clock?: OpenCodeClock
  lifecycle?: OpenCodeLifecycle
}

export interface OpenCodeStartInput {
  command: string
  cwd: string
}

export interface OpenCodeStartedServer extends OpenCodeStartInput {
  mode: "start"
  baseUrl: string
}

export interface OpenCodeAttachInput {
  baseUrl: string
}

export interface OpenCodeAttachedServer extends OpenCodeAttachInput {
  mode: "attach"
}

export interface OpenCodeStartSessionInput {
  profilePreferences: string[]
  id?: string
  location?: OpenCodeLocation
  model?: OpenCodeModel
}

export interface OpenCodeLocation {
  directory?: string
  workspace?: string
}

export interface OpenCodeModel {
  id: string
  providerID: string
  variant?: string
}

export interface OpenCodePromptInput {
  sessionID: string
  protocol: OpenCodeProtocol
  text: string
  agent?: string
}

export interface OpenCodePromptResult {
  protocol: OpenCodeProtocol
  response: unknown
}

export interface OpenCodeWaitInput {
  sessionID: string
  timeoutMs: number
}

export interface OpenCodeWaitResult {
  timedOut: boolean
  completed?: boolean
  passed: boolean
  slicePassed: boolean
  messages: unknown[]
}

export interface OpenCodeCancelInput {
  sessionID: string
}

export interface OpenCodeCancelResult {
  cancelled: true
  auditRequired: true
}

export interface OpenCodeHealth {
  healthy: true
}

export interface OpenCodeAdapter {
  discoverAgents(): Promise<OpenCodeAgent[]>
  startSession(input: OpenCodeStartSessionInput): Promise<OpenCodeSession>
  prompt(input: OpenCodePromptInput): Promise<OpenCodePromptResult>
  waitForSession(input: OpenCodeWaitInput): Promise<OpenCodeWaitResult>
  cancelSession(input: OpenCodeCancelInput): Promise<OpenCodeCancelResult>
  health(): Promise<OpenCodeHealth>
  start(input: OpenCodeStartInput): Promise<OpenCodeStartedServer>
  attach(input: OpenCodeAttachInput): Promise<OpenCodeAttachedServer>
}

interface AdapterContext {
  transport: OpenCodeTransport
  verifiedRoutes: Set<string>
  clock: OpenCodeClock
  lifecycle?: OpenCodeLifecycle
}

interface RouteTemplate {
  method: OpenCodeMethod
  path: string
}

const v2WaitRoute = { method: "POST", path: "/api/session/{sessionID}/wait" } as const

const allowedRoutes: RouteTemplate[] = [
  { method: "GET", path: "/api/health" },
  { method: "GET", path: "/api/agent" },
  { method: "GET", path: "/agent" },
  { method: "POST", path: "/api/session" },
  { method: "POST", path: "/session" },
  { method: "POST", path: "/api/session/{sessionID}/prompt" },
  { method: "POST", path: "/session/{sessionID}/message" },
  { method: "GET", path: "/session/status" },
  { method: "GET", path: "/session/{sessionID}/message" },
  { method: "POST", path: "/session/{sessionID}/abort" },
  { method: "GET", path: "/api/session/{sessionID}/message" },
  v2WaitRoute,
]

const defaultClock: OpenCodeClock = {
  now: () => Date.now(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
}

export function createOpenCodeAdapter(options: OpenCodeAdapterOptions): OpenCodeAdapter {
  const context = createContext(options)

  return {
    discoverAgents: () => discoverAgents(context),
    startSession: (input) => startSession(context, input),
    prompt: (input) => prompt(context, input),
    waitForSession: (input) => waitForSession(context, input),
    cancelSession: (input) => cancelSession(context, input),
    health: () => health(context),
    start: (input) => start(context, input),
    attach,
  }
}

export function isAllowedRoute(route: OpenCodeRouteDeclaration): boolean {
  return allowedRoutes.some((allowed) => routeKey(allowed) === routeKey(route))
}

function createContext(options: OpenCodeAdapterOptions): AdapterContext {
  for (const route of options.verifiedRoutes ?? []) {
    if (!isAllowedRoute(route)) throw new Error(`route is not allowed: ${route.method} ${route.path}`)
  }

  return {
    transport: options.transport,
    verifiedRoutes: new Set((options.verifiedRoutes ?? []).map(routeKey)),
    clock: options.clock ?? defaultClock,
    lifecycle: options.lifecycle,
  }
}

async function discoverAgents(context: AdapterContext): Promise<OpenCodeAgent[]> {
  const v2 = await send(context, { method: "GET", path: "/api/agent" })
  if (isFallbackResponse(v2)) {
    return agentsFromResponse(await send(context, { method: "GET", path: "/agent" }))
  }

  return agentsFromResponse(v2)
}

async function startSession(context: AdapterContext, input: OpenCodeStartSessionInput): Promise<OpenCodeSession> {
  const agent = resolveAgent(input.profilePreferences, await discoverAgents(context))
  const v2Body = withoutUndefined({ id: input.id, agent, model: input.model, location: input.location })
  const v2 = await send(context, { method: "POST", path: "/api/session", body: v2Body })
  if (!isFallbackResponse(v2)) return { id: sessionIDFromResponse(v2), agent, protocol: "v2" }

  return {
    id: sessionIDFromResponse(
      await send(context, {
        method: "POST",
        path: "/session",
        body: withoutUndefined({ id: input.id, agent, model: input.model }),
        query: locationQuery(input.location),
      }),
    ),
    agent,
    protocol: "legacy",
  }
}

async function prompt(context: AdapterContext, input: OpenCodePromptInput): Promise<OpenCodePromptResult> {
  if (input.protocol === "v2") {
    const response = await send(context, {
      method: "POST",
      path: sessionPath("/api/session/{sessionID}/prompt", input.sessionID),
      body: {
        prompt: { text: input.text },
        delivery: "steer",
        resume: true,
      },
    })
    return { protocol: "v2", response: successBody(response) }
  }

  const response = await send(context, {
    method: "POST",
    path: sessionPath("/session/{sessionID}/message", input.sessionID),
    body: withoutUndefined({
      agent: input.agent,
      parts: [{ type: "text", text: input.text }],
    }),
  })
  return { protocol: "legacy", response: successBody(response) }
}

async function waitForSession(context: AdapterContext, input: OpenCodeWaitInput): Promise<OpenCodeWaitResult> {
  if (context.verifiedRoutes.has(routeKey(v2WaitRoute))) return waitForSessionV2(context, input)

  return waitForSessionLegacy(context, input)
}

async function waitForSessionV2(context: AdapterContext, input: OpenCodeWaitInput): Promise<OpenCodeWaitResult> {
  const response = await send(context, {
    method: "POST",
    path: sessionPath("/api/session/{sessionID}/wait", input.sessionID),
  })
  requireSuccess(response, "POST /api/session/{sessionID}/wait")
  return passedWait(await loadV2Messages(context, input.sessionID))
}

async function waitForSessionLegacy(context: AdapterContext, input: OpenCodeWaitInput): Promise<OpenCodeWaitResult> {
  const deadline = context.clock.now() + input.timeoutMs
  const status = await send(context, { method: "GET", path: "/session/status" })
  if (isSessionBusy(input.sessionID, successBody(status)) && context.clock.now() >= deadline) {
    return timedOutWait(await loadLegacyMessages(context, input.sessionID))
  }

  if (!isSessionBusy(input.sessionID, successBody(status))) return passedWait(await loadLegacyMessages(context, input.sessionID))

  return waitForSessionLegacyAfterSleep(context, input, deadline)
}

async function waitForSessionLegacyAfterSleep(
  context: AdapterContext,
  input: OpenCodeWaitInput,
  deadline: number,
): Promise<OpenCodeWaitResult> {
  const remaining = deadline - context.clock.now()
  if (remaining <= 0) return timedOutWait(await loadLegacyMessages(context, input.sessionID))

  await context.clock.sleep(Math.min(remaining, 100))
  return waitForSessionLegacy(context, { ...input, timeoutMs: Math.max(0, deadline - context.clock.now()) })
}

async function cancelSession(context: AdapterContext, input: OpenCodeCancelInput): Promise<OpenCodeCancelResult> {
  requireSuccess(
    await send(context, {
      method: "POST",
      path: sessionPath("/session/{sessionID}/abort", input.sessionID),
    }),
    "POST /session/{sessionID}/abort",
  )

  return { cancelled: true, auditRequired: true }
}

async function health(context: AdapterContext): Promise<OpenCodeHealth> {
  const body = successBody(await send(context, { method: "GET", path: "/api/health" }))
  if (isRecord(body) && body.healthy === true) return { healthy: true }

  throw new Error("OpenCode health response did not report healthy: true")
}

async function start(context: AdapterContext, input: OpenCodeStartInput): Promise<OpenCodeStartedServer> {
  if (!context.lifecycle) throw new Error("OpenCode adapter start requires explicit lifecycle.start")

  return context.lifecycle.start(input)
}

async function attach(input: OpenCodeAttachInput): Promise<OpenCodeAttachedServer> {
  if (input.baseUrl.trim().length === 0) throw new Error("OpenCode adapter attach requires baseUrl")

  return { mode: "attach", baseUrl: input.baseUrl }
}

async function loadLegacyMessages(context: AdapterContext, sessionID: string): Promise<unknown[]> {
  return arrayBody(
    await send(context, {
      method: "GET",
      path: sessionPath("/session/{sessionID}/message", sessionID),
    }),
  )
}

async function loadV2Messages(context: AdapterContext, sessionID: string): Promise<unknown[]> {
  const body = successBody(
    await send(context, {
      method: "GET",
      path: sessionPath("/api/session/{sessionID}/message", sessionID),
    }),
  )
  if (Array.isArray(body)) return body
  if (isRecord(body) && Array.isArray(body.data)) return body.data

  throw new Error("OpenCode v2 messages response did not contain an array")
}

async function send(context: AdapterContext, request: OpenCodeRequest): Promise<OpenCodeResponse> {
  if (!isAllowedConcreteRequest(request)) throw new Error(`route is not allowed: ${request.method} ${request.path}`)

  return context.transport.request(request)
}

function resolveAgent(profilePreferences: string[], agents: OpenCodeAgent[]): string {
  const ids = new Set(agents.map((agent) => agent.id))
  const resolved = profilePreferences.find((profile) => ids.has(profile))
  if (resolved) return resolved

  throw new Error(`Unable to resolve agent profile from preferences: ${profilePreferences.join(", ")}`)
}

function agentsFromResponse(response: OpenCodeResponse): OpenCodeAgent[] {
  const body = successBody(response)
  const values = Array.isArray(body) ? body : isRecord(body) && Array.isArray(body.data) ? body.data : undefined
  if (!values) throw new Error("OpenCode agent response did not contain an agent array")

  return values.map(agentFromValue)
}

function agentFromValue(value: unknown): OpenCodeAgent {
  if (isRecord(value) && typeof value.id === "string") {
    return withoutUndefined({ id: value.id, name: typeof value.name === "string" ? value.name : undefined })
  }

  throw new Error("OpenCode agent response contained an agent without an id")
}

function sessionIDFromResponse(response: OpenCodeResponse): string {
  const body = successBody(response)
  if (isRecord(body) && typeof body.id === "string") return body.id
  if (isRecord(body) && isRecord(body.data) && typeof body.data.id === "string") return body.data.id

  throw new Error("OpenCode session response did not contain an id")
}

function arrayBody(response: OpenCodeResponse): unknown[] {
  const body = successBody(response)
  if (Array.isArray(body)) return body

  throw new Error("OpenCode response did not contain an array")
}

function successBody(response: OpenCodeResponse): unknown {
  requireSuccess(response, "OpenCode request")
  return response.body
}

function requireSuccess(response: OpenCodeResponse, route: string): void {
  if (response.status >= 200 && response.status < 300) return

  throw new Error(`${route} failed with status ${response.status}`)
}

function isFallbackResponse(response: OpenCodeResponse): boolean {
  return response.status === 404 || response.status === 405
}

function isSessionBusy(sessionID: string, body: unknown): boolean {
  if (!isRecord(body)) return false

  const entry = body[sessionID]
  if (!isRecord(entry)) return false
  if (entry.type === "busy") return true

  return entry.status === "busy"
}

function passedWait(messages: unknown[]): OpenCodeWaitResult {
  return { timedOut: false, completed: true, passed: true, slicePassed: true, messages }
}

function timedOutWait(messages: unknown[]): OpenCodeWaitResult {
  return { timedOut: true, passed: false, slicePassed: false, messages }
}

function routeKey(route: OpenCodeRouteDeclaration): string {
  return `${route.method} ${route.path}`
}

function isAllowedConcreteRequest(request: OpenCodeRequest): boolean {
  return allowedRoutes.some((route) => request.method === route.method && matchesRouteTemplate(route.path, request.path))
}

function matchesRouteTemplate(template: string, path: string): boolean {
  if (template === path) return true

  return new RegExp(`^${template.split("{sessionID}").map(escapeRegex).join("[^/]+")}$`).test(path)
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

function sessionPath(template: string, sessionID: string): string {
  return template.replace("{sessionID}", encodeURIComponent(sessionID))
}

function locationQuery(location: OpenCodeLocation | undefined): Record<string, string | undefined> | undefined {
  if (!location) return undefined

  return withoutUndefined({ directory: location.directory, workspace: location.workspace })
}

function withoutUndefined<T extends Record<string, unknown>>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter((entry) => entry[1] !== undefined)) as T
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value)
}

export * as OpenCodeAdapter from "./opencode-adapter"
