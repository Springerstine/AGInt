import type { IncomingMessage, ServerResponse } from "node:http"
import {
  authorizeRequest,
  clearSessionCookie,
  clientIp,
  devicesOverview,
  devicesPublicStatus,
  handleClaimOwner,
  handleCreateInvite,
  handlePair,
  handleRename,
  handleRevoke,
  hubAuthEnabled,
  hubLanEnabled,
  isLoopbackIp,
  setSessionCookie,
} from "./access/index.ts"
import {
  compileReply,
  conversationHasImage,
  conversationWantsTools,
  decideRoute,
  formatKernelFacts,
  formatKernelReply,
  hasClassifiableInput,
  injectPlanMessages,
  KERNEL_QUESTIONS,
  lastUserText,
  markJobs,
  mockClassify,
  runsClassify,
  runsGenerate,
  type ChatMessage,
  type KernelAnswers,
  type RouteDecision,
} from "./handoff.ts"
import {
  prepareHarnessMessages,
  type HarnessStats,
} from "./harness/index.ts"
import {
  createThinkSplitter,
  formatTimingsLine,
  parseTimings,
  splitAssistantPayload,
  type GenerationTimings,
} from "./chat-metrics.ts"
import {
  executeToolCalls,
  extractInlineToolCalls,
  FILE_TOOL_NAMES,
  FILE_TOOLS,
  formatFileFooter,
  listFiles,
  parseToolCall,
  readStoredFile,
  sanitizeAssistantContent,
  type StoredFile,
  type ToolCall,
} from "./files/index.ts"
import {
  beginRun,
  failRun,
  finishRun,
  listRuns,
  loadRun,
  pauseRun,
  recordToolCall,
  saveRun,
  type RunHandle,
} from "./run/index.ts"
import {
  ASK_USER_TOOL,
  ASK_USER_TOOL_NAME,
  formatAnswers,
  parseQuestionnaire,
  validateAnswers,
  type Answers,
  type Questionnaire,
} from "./questions/index.ts"
import {
  choiceOf,
  CLASSIFY_PACK,
  decide,
  decideMany,
  kernelPlan,
  noulOf,
  OBSERVATION_PACK,
  resolvePack,
  shouldBlockToolCall,
  TOOL_CALL_PACK,
  type DecideState,
} from "./decide/index.ts"
import {
  MEMORY_TOOL_NAMES,
  MEMORY_TOOLS,
  readArchival,
  readCoreBlocks,
  runMemoryTool,
  searchMemory,
} from "./memory/index.ts"
import {
  groupEntities,
  haCallService,
  haStates,
  homeEnabled,
  homeStatus,
  HOME_TOOL_NAMES,
  HOME_TOOLS,
  isDashboardEntity,
  runHomeTool,
  statusChips,
  subscribeHomeLive,
} from "./home/index.ts"
import {
  currentMcpManager,
  ensureMcpManager,
  mcpEnabled,
  parseNamespaced,
} from "./mcp/index.ts"
import {
  buildReplanMessages,
  runRoleSequence,
  shouldReplan,
  type RoleMessage,
} from "./roles/index.ts"
import { corsOriginAllowed, hubTlsEnabled, hubUrl, pairPageUrl, pairReachability } from "./hub/index.ts"
import { loadDotEnv } from "./load-env.ts"
import {
  restartAllowed,
  restartViaParentDeploy,
  scheduleRedeploy,
  SETTINGS_RESTART_CODE,
} from "./restart-deploy.ts"
import { applySettings, parseSettingsPatch, readSettings } from "./settings-state.ts"
import {
  classifyLocal,
  LOCAL_CLASSIFIER_MODEL,
  localClassifierHealthy,
} from "./local-classifier.ts"
import {
  formatGateSection,
  loopGateEnabled,
  maxAgentTurns,
  maxWallClockSec,
  overAgentTurnCap,
  runLoopGates,
  shouldGateTask,
} from "./loop-gate.ts"
import { buildContextPack } from "./loop-context.ts"
import {
  appendErrorLedger,
  acceptInboxItem,
  inboxSnapshot,
  loopSnapshot,
  recordLoopOutcome,
  rejectInboxItem,
} from "./loop-state.ts"
import { formatVerifySection, runVerifier } from "./loop-verify.ts"
import { createJobWorktree, removeJobWorktree } from "./loop-worktree.ts"
import { readObservation, listObservationIds } from "./harness/observation-store.ts"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { serveConsole } from "./static-files.ts"

loadDotEnv()

const here = dirname(fileURLToPath(import.meta.url))
const defaultRoot = join(here, "..")

export type HandoffHandleOpts = {
  proxy?: boolean
  dist?: string
}

function settingsRoot() {
  return process.env.AGINT_ROOT?.trim() || process.cwd() || defaultRoot
}

const HOSTED_CLASSIFIER_URL = process.env.HOSTED_CLASSIFIER_URL ?? "https://api.typesafe.ai/v1/systemone"
const HOSTED_CLASSIFIER_MODEL = process.env.HOSTED_CLASSIFIER_MODEL ?? "jev-latest"
const DEFAULT_BONSAI_URL = "http://127.0.0.1:18080"

function bonsaiBase() {
  return (process.env.BONSAI_URL ?? DEFAULT_BONSAI_URL).replace(/\/$/, "")
}

type RouteRequest = {
  messages?: ChatMessage[]
  prompt?: string | string[]
  tools?: unknown
}

function applyCors(req: IncomingMessage, res: ServerResponse) {
  const origin = req.headers.origin
  if (typeof origin === "string" && corsOriginAllowed(origin)) {
    res.setHeader("access-control-allow-origin", origin)
    res.setHeader("vary", "Origin")
    res.setHeader("access-control-allow-credentials", "true")
  } else if (!origin) {
    // Same-origin / non-browser clients — no wildcard.
  }
  res.setHeader("access-control-allow-headers", "content-type, authorization")
  res.setHeader("access-control-allow-methods", "GET,PUT,PATCH,POST,DELETE,OPTIONS")
}

function send(res: ServerResponse, status: number, body: unknown) {
  const json = JSON.stringify(body)
  res.statusCode = status
  res.setHeader("content-type", "application/json; charset=utf-8")
  res.setHeader("cache-control", "no-store")
  res.end(json)
}

function secureCookies() {
  return hubTlsEnabled()
}

function readJson(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    req.on("data", (chunk) => {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
      const bytes = chunks.reduce((sum, part) => sum + part.length, 0)
      if (bytes > 20_000_000) {
        reject(new Error("request too large"))
        req.destroy()
      }
    })
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8")
      if (!raw.trim()) {
        resolve({})
        return
      }
      try {
        resolve(JSON.parse(raw))
      } catch (error) {
        reject(error)
      }
    })
    req.on("error", reject)
  })
}

function messagesFrom(body: RouteRequest): ChatMessage[] {
  if (Array.isArray(body.messages) && body.messages.length) return body.messages
  if (typeof body.prompt === "string" && body.prompt.trim()) {
    return [{ role: "user", content: body.prompt }]
  }
  if (Array.isArray(body.prompt)) {
    const text = body.prompt
      .filter((part): part is string => typeof part === "string")
      .join("\n")
      .trim()
    if (text) return [{ role: "user", content: text }]
  }
  return []
}

function hostedClassifierKey() {
  return process.env.HOSTED_CLASSIFIER_API_KEY?.trim() ?? ""
}

async function bonsaiReachable() {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), 1200)
  try {
    const res = await fetch(`${bonsaiBase()}/health`, { signal: ctrl.signal })
    return res.ok
  } catch {
    try {
      const res = await fetch(`${bonsaiBase()}/props`, { signal: ctrl.signal })
      return res.ok
    } catch {
      return false
    }
  } finally {
    clearTimeout(timer)
  }
}

async function classifyLive(state: unknown): Promise<{ answers: KernelAnswers; model: string }> {
  const res = await fetch(HOSTED_CLASSIFIER_URL, {
    method: "POST",
    headers: {
      authorization: `Bearer ${hostedClassifierKey()}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      model: HOSTED_CLASSIFIER_MODEL,
      state,
      questions: KERNEL_QUESTIONS,
    }),
  })
  const text = await res.text()
  if (!res.ok) {
    throw new Error(`classifier HTTP ${res.status}: ${text.slice(0, 400)}`)
  }
  const data = JSON.parse(text) as { model?: string; answers?: KernelAnswers }
  if (!data.answers) throw new Error("classifier response missing answers")
  return { answers: data.answers, model: data.model ?? HOSTED_CLASSIFIER_MODEL }
}

function classifierBackend() {
  const raw = (
    process.env.KERNEL_BACKEND?.trim() ||
    process.env.CLASSIFIER_BACKEND?.trim() ||
    ""
  ).toLowerCase()
  if (raw === "local" || raw === "hosted" || raw === "mock" || raw === "auto") return raw
  return "local"
}

export async function classifyPrompt(input: {
  messages: ChatMessage[]
  tools?: unknown
}): Promise<RouteDecision & { fallbackError?: string }> {
  const text = lastUserText(input.messages)
  const hasImage = conversationHasImage(input.messages)
  const wantsTools = conversationWantsTools({ tools: input.tools, messages: input.messages })
  const state = {
    last_user_message: text.slice(0, 8000),
    has_image: hasImage,
    requested_tools: wantsTools,
    note: "decision kernel must only classify. It cannot write the user-facing answer. AGInt orchestrates.",
  }
  const key = hostedClassifierKey()
  const backend = classifierBackend()

  const mockDecision = (mode: "mock" | "mock-fallback" | "local-fallback", err?: string) => {
    const answers = mockClassify({ text, hasImage, wantsTools })
    const decision = decideRoute(answers, { classifierMode: mode, model: "mock-classifier" }, { text })
    return err ? { ...decision, fallbackError: err } : decision
  }

  if (backend === "mock") return mockDecision("mock")

  const tryLocal = backend === "local" || backend === "auto"
  const tryLive = Boolean(key) && backend !== "local"

  if (tryLocal && (await localClassifierHealthy())) {
    try {
      const answers = await classifyLocal({ text, hasImage, wantsTools })
      return decideRoute(answers, { classifierMode: "local", model: LOCAL_CLASSIFIER_MODEL }, { text })
    } catch (error) {
      const fallbackError = error instanceof Error ? error.message : String(error)
      if (tryLive) {
        try {
          const live = await classifyLive(state)
          return {
            ...decideRoute(live.answers, { classifierMode: "live", model: live.model }, { text }),
            fallbackError,
          }
        } catch (liveError) {
          const liveMsg = liveError instanceof Error ? liveError.message : String(liveError)
          return mockDecision("mock-fallback", `${fallbackError}; live hosted classifier: ${liveMsg}`)
        }
      }
      return mockDecision("local-fallback", fallbackError)
    }
  }

  if (tryLive) {
    try {
      const live = await classifyLive(state)
      return decideRoute(live.answers, { classifierMode: "live", model: live.model }, { text })
    } catch (error) {
      const fallbackError = error instanceof Error ? error.message : String(error)
      return mockDecision("mock-fallback", fallbackError)
    }
  }

  return mockDecision("mock")
}

function completionFrom(
  content: string,
  decision: RouteDecision,
  extras: Record<string, unknown> = {},
  finishReason: "stop" | "content_filter" = "stop",
  parts: { reasoning?: string; timings?: GenerationTimings | null } = {},
) {
  const message: Record<string, unknown> = { role: "assistant", content }
  if (parts.reasoning?.trim()) message.reasoning_content = parts.reasoning.trim()
  return {
    id: `handoff-${Date.now()}`,
    object: "chat.completion",
    created: Math.floor(Date.now() / 1000),
    model: decision.handler === "bonsai" ? "bonsai" : decision.model,
    handoff: decision,
    choices: [
      {
        index: 0,
        finish_reason: finishReason,
        message,
      },
    ],
    ...(parts.timings ? { timings: toLlamaTimings(parts.timings) } : {}),
    ...extras,
  }
}

function toLlamaTimings(timings: GenerationTimings) {
  return {
    prompt_n: timings.promptN,
    predicted_n: timings.predictedN,
    prompt_ms: timings.promptMs,
    predicted_ms: timings.predictedMs,
    prompt_per_second: timings.promptPerSecond,
    predicted_per_second: timings.predictedPerSecond,
  }
}

function proxyEnabled() {
  const flag = process.env.HANDOFF_PROXY ?? ""
  return flag === "1" || flag === "true"
}

function isChatPath(path: string) {
  return (
    path === "/v1/chat/completions" ||
    path === "/chat/completions" ||
    path === "/handoff/v1/chat/completions"
  )
}

function isNativeCompletionPath(path: string) {
  return path === "/completion" || path === "/completions"
}

function isOpenAiCompletionsPath(path: string) {
  return path === "/v1/completions"
}

function isClassifiedPath(path: string) {
  return isChatPath(path) || isNativeCompletionPath(path) || isOpenAiCompletionsPath(path)
}

function decorate(res: ServerResponse, decision: RouteDecision) {
  res.setHeader("x-classifier-handler", decision.handler)
  res.setHeader("x-classifier-task", decision.task)
  res.setHeader("x-classifier-mode", decision.classifierMode)
  res.setHeader(
    "x-classifier-jobs",
    decision.jobs.map((job) => `${job.id}:${job.worker}:${job.status}`).join(","),
  )
  res.setHeader("x-kernel-handler", decision.handler)
  res.setHeader("x-kernel-task", decision.task)
  res.setHeader("x-kernel-mode", decision.classifierMode)
  if (decision.classifierMode === "mock" || decision.classifierMode === "mock-fallback" || decision.classifierMode === "local-fallback") {
    res.setHeader("x-agint-classifier", "mock-fallback")
  } else {
    res.setHeader("x-agint-classifier", decision.classifierMode === "local" ? "kernel" : decision.classifierMode)
  }
}

function wantsStream(body: Record<string, unknown>) {
  return body.stream === true
}

function bodyWithPlan(
  path: string,
  body: Record<string, unknown>,
  messages: ChatMessage[],
  decision: RouteDecision,
): { payload: Record<string, unknown>; harness: HarnessStats } {
  const root = settingsRoot()
  const pack = buildContextPack(root)
  const planOpts = {
    contextPack: pack.text,
    maxTurns: maxAgentTurns(),
    maxWallSec: maxWallClockSec(),
  }
  const planned = injectPlanMessages(messages, decision, planOpts)
  const prepared = prepareHarnessMessages(planned, decision, {
    archiveRoot: root,
  })
  if (isChatPath(path)) {
    return {
      payload: { ...body, messages: prepared.messages },
      harness: prepared.stats,
    }
  }
  const plan = prepared.messages.find((m) => m.role === "system")
  const planText = typeof plan?.content === "string" ? plan.content : ""
  const prompt =
    typeof body.prompt === "string" && body.prompt.trim()
      ? body.prompt
      : lastUserText(messages)
  return {
    payload: { ...body, prompt: `${planText}\n\n${prompt}`.trim() },
    harness: prepared.stats,
  }
}

async function postGenerateLoop(
  decision: RouteDecision,
  bonsaiText: string,
): Promise<{
  compiled: string
  done: RouteDecision
  blocked: boolean
  finishReason: "stop" | "content_filter"
}> {
  const root = settingsRoot()
  const done = finishJobs(decision)
  let gateSection: string | undefined
  let verifySection: string | undefined
  let gate = null as ReturnType<typeof runLoopGates> | null
  let verify = null as Awaited<ReturnType<typeof runVerifier>> | null

  if (loopGateEnabled() && shouldGateTask(decision.task)) {
    gate = runLoopGates(root)
    gateSection = formatGateSection(gate)
    if (!gate.ok) {
      appendErrorLedger(root, `gate fail task=${decision.task} ${gate.summary}`)
    }
  }

  if (shouldGateTask(decision.task) || gate?.ran) {
    verify = await runVerifier({ decision: done, bonsaiText, gate })
    verifySection = formatVerifySection(verify)
    if (!verify.ok) {
      appendErrorLedger(root, `verify fail task=${decision.task} ${verify.summary}`)
    }
  }

  const gateBlocked = Boolean(loopGateEnabled() && gate && !gate.ok)
  const verifyBlocked = Boolean(loopGateEnabled() && verify && !verify.ok)
  const blocked = gateBlocked || verifyBlocked

  recordLoopOutcome(root, {
    task: decision.task,
    handler: decision.handler,
    jobs: decision.jobs.map((j) => `${j.id}:${j.worker}:${j.status}`).join(","),
    gate,
    verifySummary: verify?.summary,
    verifyOk: verify?.ok ?? null,
    leftover:
      gate && !gate.ok
        ? `Gate failed on ${decision.task}: ${gate.summary}`
        : verify && !verify.ok
          ? `Verifier rejected ${decision.task}: ${verify.summary}`
          : undefined,
    nextAction:
      gate && !gate.ok
        ? "Fix gate failures (npm run lint / handoff:selftest), then retry."
        : verify && !verify.ok
          ? "Address verifier rejection, then retry from #inbox."
          : undefined,
    accepted: Boolean(!blocked && gate?.ok && verify?.ok),
  })

  if (blocked) {
    const reason = gateBlocked
      ? `AGInt blocked this reply — loop gate failed (${gate?.summary}).`
      : `AGInt blocked this reply — verifier rejected (${verify?.summary}).`
    const compiled = [reason, gateSection, verifySection].filter(Boolean).join("\n\n")
    return { compiled, done, blocked: true, finishReason: "content_filter" }
  }

  const compiled = compileReply(done, bonsaiText, { gateSection, verifySection })
  return { compiled, done, blocked: false, finishReason: "stop" }
}

function assistantParts(data: Record<string, unknown>) {
  return splitAssistantPayload(data)
}

function finishJobs(decision: RouteDecision): RouteDecision {
  return markJobs(decision, {
    classify: runsClassify(decision) ? "done" : undefined,
    generate: runsGenerate(decision) ? "done" : undefined,
  })
}

function chatPayload(body: Record<string, unknown>, decision: RouteDecision) {
  const next: Record<string, unknown> = {
    ...body,
    thinking_budget_tokens:
      typeof body.thinking_budget_tokens === "number"
        ? body.thinking_budget_tokens
        : decision.thinkingBudget,
  }
  if (!decision.allowTools) {
    delete next.tools
    delete next.tool_choice
    delete next.functions
    delete next.function_call
  }
  return next
}

function upstreamChatPath(path: string) {
  if (isChatPath(path)) return "/v1/chat/completions"
  return path
}

function appendFileFooter(text: string, files: StoredFile[]): string {
  // Strip tool-call scaffolding and stray control tags the model may leak.
  const clean = sanitizeAssistantContent(text)
  const body = clean || (files.length ? "Here is your file." : "(Empty reply from AGInt.)")
  const footer = formatFileFooter(files)
  if (!footer) return body
  return `${body.trim()}\n\n${footer}`
}

/** Advertise AGInt's file + memory + home tools alongside whatever the caller sent. */
function withFileTools(payload: Record<string, unknown>, decision: RouteDecision) {
  if (!decision.allowTools) return payload
  const caller = Array.isArray(payload.tools) ? (payload.tools as unknown[]) : []
  const names = new Set(
    caller
      .map((tool) => (tool as { function?: { name?: string } })?.function?.name)
      .filter(Boolean) as string[],
  )
  const agintTools = [
    ...FILE_TOOLS,
    ...(memoryEnabled() ? MEMORY_TOOLS : []),
    ...(homeEnabled() ? HOME_TOOLS : []),
    ASK_USER_TOOL,
  ]
  const mcpTools = mcpEnabled() ? (currentMcpManager()?.advertisedTools() ?? []) : []
  const extra = [...agintTools, ...mcpTools].filter((tool) => !names.has(tool.function.name))
  if (!extra.length) return payload
  return { ...payload, tools: [...caller, ...extra] }
}

function memoryEnabled(): boolean {
  const raw = process.env.AGINT_MEMORY?.trim().toLowerCase()
  // Default on; set AGINT_MEMORY=0 to disable.
  return raw !== "0" && raw !== "false" && raw !== "off"
}

function rolesEnabled(): boolean {
  const raw = process.env.AGINT_ROLES?.trim().toLowerCase()
  return raw === "1" || raw === "true" || raw === "on"
}

function replanEnabled(): boolean {
  const raw = process.env.AGINT_REPLAN?.trim().toLowerCase()
  return raw === "1" || raw === "true" || raw === "on"
}

/** Deliberate tasks with no tools benefit from planner/worker/critic. */
export function rolesApply(decision: RouteDecision): boolean {
  if (!runsGenerate(decision) || decision.allowTools) return false
  return decision.task === "long_reason" || decision.task === "code" || decision.confidence < 0.5
}

/** One-shot Bonsai text generation for a role message list (no tools). */
async function generateOnce(
  path: string,
  planned: Record<string, unknown>,
  decision: RouteDecision,
  messages: RoleMessage[],
): Promise<string> {
  const data = await proxyBonsai(path, { ...planned, messages }, decision)
  return assistantParts(data).content
}

/** Run the sequential role pipeline, returning worker/critic text as a Bonsai-shaped result. */
async function runRolesForTurn(
  path: string,
  planned: Record<string, unknown>,
  decision: RouteDecision,
  userText: string,
): Promise<ToolLoopResult> {
  const result = await runRoleSequence(
    (messages) => generateOnce(path, planned, decision, messages),
    userText,
  )
  const reasoning = result.stages
    .filter((stage) => stage.role !== "worker")
    .map((stage) => `[${stage.role}] ${stage.output}`)
    .join("\n\n")
  const data = {
    choices: [
      { index: 0, message: { role: "assistant", content: result.finalText, reasoning_content: reasoning } },
    ],
    handoff: decision,
  }
  return {
    data,
    files: [],
    toolTurns: 0,
    messages: (planned.messages as unknown[]) ?? [],
  }
}

/** Run one AGInt tool call, routing file, memory, home, and MCP tools. */
async function dispatchAgintTool(
  root: string,
  call: ToolCall,
): Promise<{ name: string; callId?: string; ok: boolean; result: string; file?: StoredFile }> {
  const { name, args } = parseToolCall(call)
  if (parseNamespaced(name)) {
    const manager = currentMcpManager()
    const outcome = manager
      ? await manager.call(name, args)
      : { ok: false, result: JSON.stringify({ ok: false, error: "MCP not connected" }) }
    return { name, callId: call.id, ok: outcome.ok, result: outcome.result }
  }
  if (MEMORY_TOOL_NAMES.has(name)) {
    const outcome = await runMemoryTool(root, name, args)
    return { name: outcome.name, callId: call.id, ok: outcome.ok, result: outcome.result }
  }
  if (HOME_TOOL_NAMES.has(name)) {
    const outcome = await runHomeTool(name, args)
    return { name: outcome.name, callId: call.id, ok: outcome.ok, result: outcome.result }
  }
  const [outcome] = executeToolCalls(root, [call])
  return { name: outcome!.name, callId: outcome!.callId, ok: outcome!.ok, result: outcome!.result, file: outcome!.file }
}

function toolCallsOf(data: Record<string, unknown>): ToolCall[] {
  const choices = data.choices as { message?: { tool_calls?: ToolCall[] } }[] | undefined
  const calls = choices?.[0]?.message?.tool_calls
  return Array.isArray(calls) ? calls : []
}

/**
 * Let Bonsai call AGInt's file tools, run them locally, and feed the results
 * back until it writes prose. Bounded by the same turn cap as the agent loop.
 */
function assistantContentOf(data: Record<string, unknown>): string {
  const choices = data.choices as { message?: { content?: string } }[] | undefined
  return typeof choices?.[0]?.message?.content === "string" ? choices[0]!.message!.content! : ""
}

type ToolLoopPending = { questionnaire: Questionnaire; callId: string }

type ToolLoopResult = {
  data: Record<string, unknown>
  files: StoredFile[]
  toolTurns: number
  messages: unknown[]
  pending?: ToolLoopPending
}

async function runToolLoop(
  path: string,
  body: Record<string, unknown>,
  decision: RouteDecision,
  onTool?: (call: { name: string; args?: Record<string, unknown>; ok: boolean; file?: string }) => void,
): Promise<ToolLoopResult> {
  const root = settingsRoot()
  const messages = Array.isArray(body.messages) ? [...(body.messages as unknown[])] : []
  const files: StoredFile[] = []
  const maxTurns = Math.max(1, Math.min(maxAgentTurns(), 8))
  const plan = kernelPlan(decision)
  const userText = lastUserText(messages as ChatMessage[])
  if (decision.allowTools && mcpEnabled()) {
    try {
      await ensureMcpManager(root)
    } catch {
      /* MCP optional; continue without it */
    }
  }
  let data = await proxyBonsai(path, body, decision)
  let toolTurns = 0

  while (decision.allowTools && toolTurns < maxTurns) {
    const allowed = new Set<string>([
      ...FILE_TOOL_NAMES,
      ASK_USER_TOOL_NAME,
      ...(memoryEnabled() ? MEMORY_TOOL_NAMES : []),
      ...(homeEnabled() ? HOME_TOOL_NAMES : []),
      ...(mcpEnabled() ? (currentMcpManager()?.toolNames() ?? []) : []),
    ])
    const structured = toolCallsOf(data).filter((call) => allowed.has(call.function?.name ?? ""))
    // Fall back to text-embedded calls when the model writes them as prose.
    const inline = structured.length
      ? { calls: [] as ToolCall[], spans: [] as [number, number][] }
      : extractInlineToolCalls(assistantContentOf(data), allowed)
    const ours = structured.length ? structured : inline.calls
    if (!ours.length) break
    toolTurns++

    const askCall = ours.find((call) => (call.function?.name ?? "") === ASK_USER_TOOL_NAME)
    if (askCall) {
      const { args } = parseToolCall(askCall)
      const questionnaire = parseQuestionnaire(args)
      const callId = askCall.id?.trim() || `ask_user_${toolTurns}`
      if (!questionnaire) {
        // Invalid ask_user args: feed an error tool result and keep looping.
        const assistantTurn = (
          (data as Record<string, unknown>).choices as { message?: unknown }[] | undefined
        )?.[0]?.message
        const askOnly = { ...askCall, id: callId }
        messages.push(
          assistantTurn && typeof assistantTurn === "object"
            ? { ...(assistantTurn as object), tool_calls: [askOnly] }
            : { role: "assistant", content: "", tool_calls: [askOnly] },
        )
        onTool?.({ name: ASK_USER_TOOL_NAME, args, ok: false })
        messages.push({
          role: "tool",
          tool_call_id: callId,
          name: ASK_USER_TOOL_NAME,
          content: JSON.stringify({
            ok: false,
            error: "ask_user needs 1–4 questions with 2–8 options each",
          }),
        })
        data = await proxyBonsai(path, { ...body, messages }, decision)
        continue
      }
      const askOnly = { ...askCall, id: callId }
      const assistantTurn = (
        (data as Record<string, unknown>).choices as { message?: unknown }[] | undefined
      )?.[0]?.message
      messages.push(
        assistantTurn && typeof assistantTurn === "object"
          ? { ...(assistantTurn as object), tool_calls: [askOnly] }
          : { role: "assistant", content: "", tool_calls: [askOnly] },
      )
      onTool?.({ name: ASK_USER_TOOL_NAME, args, ok: true })
      return {
        data,
        files,
        toolTurns,
        messages,
        pending: { questionnaire, callId },
      }
    }

    const assistantTurn = (
      (data as Record<string, unknown>).choices as { message?: unknown }[] | undefined
    )?.[0]?.message
    messages.push(assistantTurn ?? { role: "assistant", content: "", tool_calls: ours })

    let stopAfterTools = false
    for (const call of ours) {
      const { name, args } = parseToolCall(call)
      const callId = call.id ?? name

      if (plan.toolGuard && name !== ASK_USER_TOOL_NAME) {
        const guardState: DecideState = {
          last_user_message: userText.slice(0, 2000),
          tool_name: name,
          tool_args: JSON.stringify(args).slice(0, 1500),
          note: "tool_call guard",
        }
        try {
          const guard = await decide(guardState, TOOL_CALL_PACK, { packName: "tool_call" })
          if (shouldBlockToolCall(guard.answers)) {
            const blocked = JSON.stringify({
              ok: false,
              error: "decision kernel blocked this tool call",
              allow: noulOf(guard.answers, "allow"),
              call_risk: guard.answers.call_risk,
            })
            onTool?.({ name, args, ok: false })
            messages.push({
              role: "tool",
              tool_call_id: callId,
              name,
              content: blocked,
            })
            continue
          }
        } catch {
          /* if guard fails open — still dispatch (availability); route-time risk already applied */
        }
      }

      const outcome = await dispatchAgintTool(root, call)
      if (outcome.file) files.push(outcome.file)
      onTool?.({
        name: outcome.name,
        args,
        ok: outcome.ok,
        file: outcome.file?.name,
      })
      messages.push({
        role: "tool",
        tool_call_id: outcome.callId ?? outcome.name,
        name: outcome.name,
        content: outcome.result,
      })

      if (
        plan.observation &&
        outcome.ok &&
        (outcome.result.length > 2000 || toolTurns >= 2)
      ) {
        try {
          const triage = await decide(
            {
              last_user_message: [
                `user: ${userText.slice(0, 800)}`,
                `tool: ${outcome.name}`,
                `result_excerpt: ${outcome.result.slice(0, 2500)}`,
              ].join("\n"),
              note: "observation triage",
            },
            OBSERVATION_PACK,
            { packName: "observation" },
          )
          const next = choiceOf(triage.answers, "next")
          if (next === "done" && (triage.answers.next?.type === "choice" ? triage.answers.next.confidence : 0) >= 0.45) {
            stopAfterTools = true
          } else if (next === "escalate") {
            messages.push({
              role: "system",
              content: "decision kernel observation triage: escalate — continue with more care.",
            })
          }
        } catch {
          /* triage optional */
        }
      }
    }
    if (stopAfterTools) break
    data = await proxyBonsai(path, { ...body, messages }, decision)
  }

  return { data, files, toolTurns, messages }
}

/** JSON body for a paused ask_user turn (stream clients get this instead of SSE). */
function pendingCompletion(
  decision: RouteDecision,
  pending: ToolLoopPending,
  runId: string,
  toolCalls: { name: string; args?: Record<string, unknown>; ok: boolean; file?: string }[],
  extras: Record<string, unknown> = {},
) {
  const prompt =
    pending.questionnaire.title?.trim() ||
    pending.questionnaire.questions[0]?.prompt ||
    "Please answer the questions."
  return {
    ...completionFrom(prompt, decision, extras, "stop"),
    questionnaire: pending.questionnaire,
    run: { id: runId, toolCalls, status: "paused" as const },
  }
}

async function proxyBonsai(
  path: string,
  body: Record<string, unknown>,
  decision: RouteDecision,
) {
  const payload = withFileTools(chatPayload(body, decision), decision)
  const res = await fetch(`${bonsaiBase()}${upstreamChatPath(path)}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ...payload, stream: false }),
  })
  const text = await res.text()
  if (!res.ok) {
    throw new Error(`Bonsai HTTP ${res.status}: ${text.slice(0, 500)}`)
  }
  try {
    const data = JSON.parse(text) as Record<string, unknown>
    return { ...data, handoff: decision }
  } catch {
    return { content: text, stop: true, handoff: decision }
  }
}

async function writeStream(
  res: ServerResponse,
  body: ReadableStream<Uint8Array> | null,
) {
  if (!body) {
    res.end()
    return
  }
  const reader = body.getReader()
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      if (value) res.write(Buffer.from(value))
    }
  } finally {
    res.end()
  }
}

function sseChunk(
  content: string,
  decision: RouteDecision,
  finishReason: "stop" | "content_filter" = "stop",
  parts: { reasoning?: string; timings?: GenerationTimings | null } = {},
) {
  const delta: Record<string, unknown> = { role: "assistant", content }
  if (parts.reasoning?.trim()) delta.reasoning_content = parts.reasoning.trim()
  const timings = parts.timings ? toLlamaTimings(parts.timings) : undefined
  const payload = {
    id: `handoff-${Date.now()}`,
    object: "chat.completion.chunk",
    created: Math.floor(Date.now() / 1000),
    model: decision.model,
    handoff: decision,
    ...(timings ? { timings } : {}),
    choices: [{ index: 0, delta, finish_reason: null }],
  }
  const done = {
    id: payload.id,
    object: "chat.completion.chunk",
    created: payload.created,
    model: decision.model,
    handoff: decision,
    ...(timings ? { timings } : {}),
    choices: [{ index: 0, delta: {}, finish_reason: finishReason }],
  }
  return `data: ${JSON.stringify(payload)}\n\ndata: ${JSON.stringify(done)}\n\ndata: [DONE]\n\n`
}

function completionsFrom(content: string, decision: RouteDecision) {
  return {
    id: `handoff-${Date.now()}`,
    object: "text_completion",
    created: Math.floor(Date.now() / 1000),
    model: decision.handler === "bonsai" ? "bonsai" : decision.model,
    handoff: decision,
    choices: [{ index: 0, text: content, finish_reason: "stop" }],
  }
}

function nativeCompletionFrom(content: string, decision: RouteDecision) {
  return { content, stop: true, handoff: decision }
}

function nativeSse(content: string, decision: RouteDecision, openai: boolean) {
  if (openai) {
    const payload = {
      id: `handoff-${Date.now()}`,
      object: "text_completion",
      created: Math.floor(Date.now() / 1000),
      model: decision.model,
      handoff: decision,
      choices: [{ index: 0, text: content, finish_reason: null }],
    }
    const done = {
      ...payload,
      choices: [{ index: 0, text: "", finish_reason: "stop" }],
    }
    return `data: ${JSON.stringify(payload)}\n\ndata: ${JSON.stringify(done)}\n\ndata: [DONE]\n\n`
  }
  return `data: ${JSON.stringify(nativeCompletionFrom(content, decision))}\n\n`
}

function kernelReplyBody(path: string, decision: RouteDecision) {
  const content = formatKernelReply(decision)
  if (isOpenAiCompletionsPath(path)) return completionsFrom(content, decision)
  if (isNativeCompletionPath(path)) return nativeCompletionFrom(content, decision)
  return completionFrom(content, decision)
}

function writeKernelReply(
  res: ServerResponse,
  path: string,
  body: Record<string, unknown>,
  decision: RouteDecision,
  req?: IncomingMessage,
  extraContent?: string,
) {
  decorate(res, decision)
  const content = [formatKernelReply(decision), extraContent?.trim()].filter(Boolean).join("\n\n")
  if (wantsStream(body)) {
    res.statusCode = 200
    res.setHeader("content-type", "text/event-stream")
    res.setHeader("cache-control", "no-cache")
    if (req) applyCors(req, res)
    const openai = isChatPath(path) || isOpenAiCompletionsPath(path)
    res.end(
      isChatPath(path)
        ? sseChunk(content, decision)
        : nativeSse(content, decision, openai),
    )
    return
  }
  const base = kernelReplyBody(path, decision)
  if (extraContent?.trim() && typeof base === "object" && base && "choices" in (base as object)) {
    const asChat = base as { choices?: { message?: { content?: string } }[] }
    if (asChat.choices?.[0]?.message) {
      asChat.choices[0].message.content = content
    }
  }
  send(res, 200, base)
}

async function classifyOnlyExtra(decision: RouteDecision, userText: string): Promise<string> {
  if (decision.handler === "kernel_guardrail" || decision.identity) return ""
  if (decision.task !== "classify_only") return ""
  try {
    const result = await decide(
      { last_user_message: userText.slice(0, 4000), note: "classify job" },
      CLASSIFY_PACK,
      { packName: "classify" },
    )
    const label = choiceOf(result.answers, "label") || "other"
    const conf =
      result.answers.confidence?.type === "score" ? result.answers.confidence.score.toFixed(2) : "?"
    return `## Classify\nlabel: ${label}\nconfidence: ${conf}\nmode: ${result.mode}`
  } catch {
    return ""
  }
}

async function proxyBonsaiStream(
  path: string,
  body: Record<string, unknown>,
  decision: RouteDecision,
  res: ServerResponse,
  req?: IncomingMessage,
  harness?: HarnessStats,
  run?: RunHandle,
) {
  // Buffer-then-SSE so OpenAI stream clients still get compileReply + loop gates.
  const { data: proxied, files, messages, pending } = await runToolLoop(
    path,
    body,
    decision,
    run ? (call) => recordToolCall(run, call) : undefined,
  )
  if (pending && run) {
    pauseRun(run, {
      questionnaire: pending.questionnaire,
      callId: pending.callId,
      messages,
    })
    decorate(res, decision)
    if (harness) {
      res.setHeader(
        "x-agint-harness",
        [
          `pack=${harness.observationsPacked}`,
          `receipts=${harness.evidenceReceipts}`,
          `compact=${harness.messagesCompacted}`,
          `fusion=${harness.actionFusionPrompt ? 1 : 0}`,
          `tok=${harness.estimatedTokensBefore}->${harness.estimatedTokensAfter}`,
        ].join(";"),
      )
    }
    res.setHeader("x-agint-pending", "ask_user")
    res.setHeader("x-agint-run", run.run.id)
    if (req) applyCors(req, res)
    send(
      res,
      200,
      pendingCompletion(decision, pending, run.run.id, run.run.toolCalls, harness ? { harness } : {}),
    )
    return
  }
  const parts = assistantParts(proxied)
  const withFiles = appendFileFooter(parts.content, files)
  const { compiled, done, finishReason, blocked } = await postGenerateLoop(decision, withFiles)
  decorate(res, done)
  if (harness) {
    res.setHeader(
      "x-agint-harness",
      [
        `pack=${harness.observationsPacked}`,
        `receipts=${harness.evidenceReceipts}`,
        `compact=${harness.messagesCompacted}`,
        `fusion=${harness.actionFusionPrompt ? 1 : 0}`,
        `tok=${harness.estimatedTokensBefore}->${harness.estimatedTokensAfter}`,
      ].join(";"),
    )
  }
  const metricsLine = formatTimingsLine(parts.timings)
  if (metricsLine) res.setHeader("x-agint-timings", metricsLine)
  if (run) {
    finishRun(run, {
      reply: compiled,
      finishReason,
      blocked,
      messages,
      metrics: metricsLine,
    })
    res.setHeader("x-agint-run", run.run.id)
  }
  res.statusCode = 200
  res.setHeader("content-type", "text/event-stream")
  res.setHeader("cache-control", "no-cache")
  if (req) applyCors(req, res)
  const openai = isChatPath(path) || isOpenAiCompletionsPath(path)
  if (isChatPath(path)) {
    res.end(
      sseChunk(compiled, done, finishReason, {
        reasoning: parts.reasoning,
        timings: parts.timings,
      }),
    )
    return
  }
  res.end(nativeSse(compiled, done, openai))
}

function streamFrame(
  id: string,
  decision: RouteDecision,
  delta: Record<string, unknown>,
  extras: { finishReason?: string | null; timings?: GenerationTimings | null } = {},
) {
  const frame = {
    id,
    object: "chat.completion.chunk",
    created: Math.floor(Date.now() / 1000),
    model: decision.model,
    handoff: decision,
    ...(extras.timings ? { timings: toLlamaTimings(extras.timings) } : {}),
    choices: [{ index: 0, delta, finish_reason: extras.finishReason ?? null }],
  }
  return `data: ${JSON.stringify(frame)}\n\n`
}

/**
 * Token-by-token passthrough. Only safe when the loop gate cannot block this
 * task — once a token is on the wire it cannot be retracted, so code/tools
 * keep the buffer-then-verify path in `proxyBonsaiStream`.
 *
 * Tool-enabled turns also stay buffered: the first upstream response is a
 * tool_calls message with no prose, so streaming it renders an empty reply.
 */
export function canStreamLive(decision: RouteDecision): boolean {
  if (rolesEnabled() && rolesApply(decision)) return false
  return runsGenerate(decision) && !shouldGateTask(decision.task) && !decision.allowTools
}

async function proxyBonsaiLive(
  path: string,
  body: Record<string, unknown>,
  decision: RouteDecision,
  res: ServerResponse,
  req?: IncomingMessage,
  harness?: HarnessStats,
  run?: RunHandle,
) {
  const payload = chatPayload(body, decision)
  const upstream = await fetch(`${bonsaiBase()}${upstreamChatPath(path)}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ...payload, stream: true }),
  })
  if (!upstream.ok || !upstream.body) {
    throw new Error(`Bonsai HTTP ${upstream.status}: ${(await upstream.text()).slice(0, 500)}`)
  }

  const done = finishJobs(decision)
  decorate(res, done)
  if (harness) {
    res.setHeader(
      "x-agint-harness",
      [
        `pack=${harness.observationsPacked}`,
        `receipts=${harness.evidenceReceipts}`,
        `compact=${harness.messagesCompacted}`,
        `fusion=${harness.actionFusionPrompt ? 1 : 0}`,
        `tok=${harness.estimatedTokensBefore}->${harness.estimatedTokensAfter}`,
      ].join(";"),
    )
  }
  if (run) res.setHeader("x-agint-run", run.run.id)
  res.setHeader("x-agint-stream", "live")
  res.statusCode = 200
  res.setHeader("content-type", "text/event-stream")
  res.setHeader("cache-control", "no-cache")
  if (req) applyCors(req, res)

  const id = `handoff-${Date.now()}`
  // AGInt still compiles: decision kernel's facts lead, then Bonsai's tokens arrive live.
  const prelude = runsClassify(done) ? `## decision kernel\n${formatKernelFacts(done)}\n\n## Bonsai 2\n` : ""
  res.write(streamFrame(id, done, { role: "assistant", content: prelude }))

  const splitter = createThinkSplitter()
  const reader = upstream.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ""
  let content = ""
  let finishReason: string | null = "stop"
  let timings: GenerationTimings | null = null

  const emit = (chunk: { content: string; reasoning: string }) => {
    const delta: Record<string, unknown> = {}
    if (chunk.content) {
      content += chunk.content
      delta.content = chunk.content
    }
    if (chunk.reasoning) delta.reasoning_content = chunk.reasoning
    if (Object.keys(delta).length) res.write(streamFrame(id, done, delta))
  }

  try {
    for (;;) {
      const { done: finished, value } = await reader.read()
      if (finished) break
      buffer += decoder.decode(value, { stream: true })
      const frames = buffer.split("\n\n")
      buffer = frames.pop() ?? ""
      for (const frame of frames) {
        const line = frame.split("\n").find((row) => row.startsWith("data: "))
        if (!line) continue
        const raw = line.slice(6).trim()
        if (!raw || raw === "[DONE]") continue
        let chunk: {
          timings?: unknown
          choices?: {
            delta?: { content?: string; reasoning_content?: string }
            finish_reason?: string | null
          }[]
        }
        try {
          chunk = JSON.parse(raw)
        } catch {
          continue
        }
        const upstreamTimings = parseTimings(chunk.timings)
        if (upstreamTimings) timings = upstreamTimings
        const delta = chunk.choices?.[0]?.delta
        if (delta?.reasoning_content) emit({ content: "", reasoning: delta.reasoning_content })
        if (delta?.content) emit(splitter.push(delta.content))
        const fr = chunk.choices?.[0]?.finish_reason
        if (fr) finishReason = fr
      }
    }
    emit(splitter.flush())
  } finally {
    res.write(streamFrame(id, done, {}, { finishReason, timings }))
    res.write("data: [DONE]\n\n")
    res.end()
  }

  if (run) {
    finishRun(run, {
      reply: content,
      finishReason: finishReason ?? "stop",
      blocked: false,
      metrics: formatTimingsLine(timings) ?? undefined,
    })
  }

  recordLoopOutcome(settingsRoot(), {
    task: done.task,
    handler: done.handler,
    jobs: done.jobs.map((j) => `${j.id}:${j.worker}:${j.status}`).join(","),
    verifyOk: null,
    note: `streamed live (${content.length} chars)`,
    accepted: true,
  })
}

const HOP_BY_HOP = new Set([
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailers",
  "transfer-encoding",
  "upgrade",
  "host",
  "content-length",
])

async function proxyRaw(req: IncomingMessage, res: ServerResponse) {
  const target = `${bonsaiBase()}${req.url ?? "/"}`
  const headers = new Headers()
  for (const [key, value] of Object.entries(req.headers)) {
    if (!value || HOP_BY_HOP.has(key.toLowerCase())) continue
    if (Array.isArray(value)) headers.set(key, value.join(", "))
    else headers.set(key, String(value))
  }
  const method = req.method ?? "GET"
  const hasBody = method !== "GET" && method !== "HEAD"
  const chunks: Buffer[] = []
  if (hasBody) {
    await new Promise<void>((resolve, reject) => {
      req.on("data", (chunk) => {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
      })
      req.on("end", () => resolve())
      req.on("error", reject)
    })
  }
  let upstream: Response
  try {
    upstream = await fetch(target, {
      method,
      headers,
      body: hasBody ? Buffer.concat(chunks) : undefined,
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    send(res, 502, {
      error: {
        message: `AGInt front door could not reach Bonsai at ${bonsaiBase()}. (${message})`,
      },
    })
    return
  }
  res.statusCode = upstream.status
  upstream.headers.forEach((value, key) => {
    if (!HOP_BY_HOP.has(key.toLowerCase())) res.setHeader(key, value)
  })
  await writeStream(res, upstream.body)
}

function statusBody() {
  return (async () => {
    const reachable = await bonsaiReachable()
    const local = await localClassifierHealthy()
    const key = hostedClassifierKey()
    const backend = classifierBackend()
    const mode = local ? "local" : key ? "live" : "mock"
    const mockFallback = mode === "mock" || !local
    const devices = devicesOverview(settingsRoot())
    return {
      classifier: {
        mode,
        backend,
        model: local ? LOCAL_CLASSIFIER_MODEL : key ? HOSTED_CLASSIFIER_MODEL : "mock-classifier",
        configured: local || Boolean(key),
        mockFallback,
        local: {
          reachable: local,
          url:
            process.env.KERNEL_URL ??
            process.env.LOCAL_CLASSIFIER_URL ??
            "http://127.0.0.1:18081",
          engine: "kernel",
        },
        hosted: { configured: Boolean(key) },
      },
      kernel: {
        mode: local ? "local" : mode,
        reachable: local,
        mockFallback,
        url:
          process.env.KERNEL_URL ??
          process.env.LOCAL_CLASSIFIER_URL ??
          "http://127.0.0.1:18081",
      },
      bonsai: { reachable, url: bonsaiBase() },
      proxy: proxyEnabled(),
      bonsaiDebug: bonsaiDebugEnabled(),
      hub: {
        auth: hubAuthEnabled(),
        lan: hubLanEnabled(),
        url: hubUrl(),
        ownerClaimed: devices.ownerClaimed,
      },
      lastClassifier: lastClassifierHint,
    }
  })()
}

let lastClassifierHint: { mode: string; at: string; fallbackError?: string } | null = null

function bonsaiDebugEnabled() {
  const flag = process.env.AGINT_BONSAI_DEBUG ?? ""
  return flag === "1" || flag === "true"
}

export async function handleHandoffRequest(
  req: IncomingMessage,
  res: ServerResponse,
  opts: HandoffHandleOpts = {},
) {
  const url = new URL(req.url ?? "/", "http://127.0.0.1")
  const path = url.pathname.replace(/\/+$/, "") || "/"
  const allowProxy = opts.proxy ?? proxyEnabled()
  applyCors(req, res)

  if (req.method === "OPTIONS") {
    res.statusCode = 204
    res.end()
    return true
  }

  const auth = authorizeRequest(settingsRoot(), req, path)
  if (!auth.ok) {
    send(res, auth.status, { error: { message: auth.message } })
    return true
  }
  const session = auth.session

  if (path === "/handoff/devices/status" && req.method === "GET") {
    send(res, 200, devicesPublicStatus(settingsRoot()))
    return true
  }

  if (path === "/handoff/devices" && req.method === "GET") {
    send(res, 200, {
      ...devicesOverview(settingsRoot()),
      me: session
        ? { id: session.deviceId, label: session.label, role: session.role }
        : null,
      reachability: pairReachability(),
    })
    return true
  }

  if (path === "/handoff/devices/claim-owner" && req.method === "POST") {
    let body: { label?: string } = {}
    try {
      body = (await readJson(req)) as { label?: string }
    } catch {
      send(res, 400, { error: { message: "Invalid JSON body" } })
      return true
    }
    const result = handleClaimOwner(settingsRoot(), req, body)
    if ("token" in result && result.token) {
      setSessionCookie(res, result.token, secureCookies())
    }
    send(res, result.status, result.body)
    return true
  }

  if (path === "/handoff/devices/invite" && req.method === "POST") {
    let body: { label?: string } = {}
    try {
      body = (await readJson(req)) as { label?: string }
    } catch {
      send(res, 400, { error: { message: "Invalid JSON body" } })
      return true
    }
    const result = handleCreateInvite(settingsRoot(), session, body)
    if (result.status === 200 && "body" in result && result.body && "code" in result.body) {
      const reach = pairReachability()
      const code = String(result.body.code)
      send(res, result.status, {
        ...result.body,
        reachability: reach,
        pairUrl: pairPageUrl(code, reach.preferredUrl),
        pairUrls: reach.urls.map((base) => pairPageUrl(code, base)),
      })
      return true
    }
    send(res, result.status, result.body)
    return true
  }

  if (path === "/handoff/devices/pair" && req.method === "POST") {
    let body: { code?: string; label?: string } = {}
    try {
      body = (await readJson(req)) as { code?: string; label?: string }
    } catch {
      send(res, 400, { error: { message: "Invalid JSON body" } })
      return true
    }
    const result = handlePair(settingsRoot(), req, body)
    if ("token" in result && result.token) {
      setSessionCookie(res, result.token, secureCookies())
    }
    send(res, result.status, result.body)
    return true
  }

  if (path === "/handoff/devices/logout" && req.method === "POST") {
    clearSessionCookie(res, secureCookies())
    send(res, 200, { ok: true })
    return true
  }

  const revokeMatch = /^\/handoff\/devices\/([^/]+)\/revoke$/.exec(path)
  if (revokeMatch && req.method === "POST") {
    const result = handleRevoke(settingsRoot(), session, revokeMatch[1]!)
    send(res, result.status, result.body)
    return true
  }

  const renameMatch = /^\/handoff\/devices\/([^/]+)\/rename$/.exec(path)
  if (renameMatch && (req.method === "POST" || req.method === "PUT" || req.method === "PATCH")) {
    let body: { label?: string } = {}
    try {
      body = (await readJson(req)) as { label?: string }
    } catch {
      send(res, 400, { error: { message: "Invalid JSON body" } })
      return true
    }
    const result = handleRename(settingsRoot(), session, renameMatch[1]!, body.label ?? "")
    send(res, result.status, result.body)
    return true
  }

  if (path === "/handoff/settings") {
    if (req.method === "GET") {
      send(res, 200, readSettings(settingsRoot()))
      return true
    }
    if (req.method === "PUT" || req.method === "PATCH" || req.method === "POST") {
      let body: unknown
      try {
        body = await readJson(req)
      } catch {
        send(res, 400, { error: { message: "Invalid JSON body" } })
        return true
      }
      const result = applySettings(settingsRoot(), parseSettingsPatch(body))
      const wantRestart =
        body !== null &&
        typeof body === "object" &&
        (body as { restart?: unknown }).restart === true
      if (!wantRestart) {
        send(res, 200, result)
        return true
      }
      if (!restartAllowed()) {
        send(res, 200, {
          ...result,
          notes: [
            ...result.notes,
            "Saved. Restart skipped (AGINT_SKIP_RESTART) — run ./deploy for VRAM/port changes.",
          ],
          restarting: false,
        })
        return true
      }
      // Under ./deploy: exit 75 so the parent reloads .env and relaunches kids.
      // Standalone hub: schedule an out-of-job helper (Windows Job Object safe).
      const viaParent = restartViaParentDeploy()
      const scheduled = viaParent
        ? { ok: true, detail: "Parent ./deploy will relaunch." }
        : scheduleRedeploy(settingsRoot())
      const notes = [
        ...result.notes,
        scheduled.ok
          ? "Restarting AGInt so VRAM and hub settings take effect…"
          : scheduled.detail,
      ]
      send(res, 200, {
        ...result,
        notes,
        restarting: scheduled.ok,
      })
      if (scheduled.ok) {
        const code = viaParent ? SETTINGS_RESTART_CODE : 0
        setTimeout(() => process.exit(code), 400)
      }
      return true
    }
    send(res, 405, { error: { message: "Use GET or PUT /handoff/settings" } })
    return true
  }

  if (path === "/handoff/home/status" && req.method === "GET") {
    send(res, 200, await homeStatus())
    return true
  }

  if (path === "/handoff/home/entities" && req.method === "GET") {
    if (!homeEnabled()) {
      send(res, 200, { enabled: false, groups: [], chips: [], entities: [] })
      return true
    }
    try {
      const entities = await haStates()
      const visible = entities.filter(isDashboardEntity)
      send(res, 200, {
        enabled: true,
        groups: groupEntities(entities),
        chips: statusChips(visible),
        entities: visible,
      })
    } catch (error) {
      send(res, 502, {
        error: { message: error instanceof Error ? error.message : String(error) },
      })
    }
    return true
  }

  if (path === "/handoff/home/call" && req.method === "POST") {
    if (!homeEnabled()) {
      send(res, 400, { error: { message: "Home Assistant integration is disabled" } })
      return true
    }
    let body: {
      entity_id?: string
      domain?: string
      service?: string
      data?: Record<string, unknown>
    }
    try {
      body = (await readJson(req)) as typeof body
    } catch {
      send(res, 400, { error: { message: "Invalid JSON body" } })
      return true
    }
    const entityId = String(body.entity_id ?? "").trim()
    if (!entityId) {
      send(res, 400, { error: { message: "entity_id is required" } })
      return true
    }
    const result = await haCallService({
      entity_id: entityId,
      domain: typeof body.domain === "string" ? body.domain : undefined,
      service: typeof body.service === "string" ? body.service : undefined,
      data: body.data && typeof body.data === "object" ? body.data : undefined,
    })
    send(res, result.ok ? 200 : 502, result)
    return true
  }

  if (path === "/handoff/home/stream" && req.method === "GET") {
    if (!homeEnabled()) {
      send(res, 400, { error: { message: "Home Assistant integration is disabled" } })
      return true
    }
    res.statusCode = 200
    res.setHeader("content-type", "text/event-stream")
    res.setHeader("cache-control", "no-cache")
    res.setHeader("connection", "keep-alive")
    res.write(`event: ping\ndata: ${JSON.stringify({ type: "ping", at: new Date().toISOString() })}\n\n`)
    const unsub = subscribeHomeLive((patch) => {
      try {
        res.write(`event: ${patch.type}\ndata: ${JSON.stringify(patch)}\n\n`)
      } catch {
        /* client gone */
      }
    })
    const heartbeat = setInterval(() => {
      try {
        res.write(`event: ping\ndata: ${JSON.stringify({ type: "ping", at: new Date().toISOString() })}\n\n`)
      } catch {
        /* ignore */
      }
    }, 25_000)
    const cleanup = () => {
      clearInterval(heartbeat)
      unsub()
    }
    req.on("close", cleanup)
    res.on("close", cleanup)
    return true
  }

  if (path === "/handoff/loop" && req.method === "GET") {
    send(res, 200, {
      ...loopSnapshot(settingsRoot()),
      caps: {
        gate: loopGateEnabled(),
        maxAgentTurns: maxAgentTurns(),
        maxWallClockSec: maxWallClockSec(),
      },
    })
    return true
  }

  if (path === "/handoff/inbox" && req.method === "GET") {
    send(res, 200, inboxSnapshot(settingsRoot()))
    return true
  }

  if (path === "/handoff/inbox/accept" && req.method === "POST") {
    let body: { id?: string } = {}
    try {
      body = (await readJson(req)) as { id?: string }
    } catch {
      send(res, 400, { error: { message: "Invalid JSON body" } })
      return true
    }
    const result = acceptInboxItem(settingsRoot(), body.id ?? "")
    if (!result.ok) {
      send(res, 400, { error: { message: result.message } })
      return true
    }
    send(res, 200, result)
    return true
  }

  if (path === "/handoff/inbox/reject" && req.method === "POST") {
    let body: { id?: string } = {}
    try {
      body = (await readJson(req)) as { id?: string }
    } catch {
      send(res, 400, { error: { message: "Invalid JSON body" } })
      return true
    }
    const result = rejectInboxItem(settingsRoot(), body.id ?? "")
    if (!result.ok) {
      send(res, 400, { error: { message: result.message } })
      return true
    }
    send(res, 200, result)
    return true
  }

  if (path === "/handoff/files" && req.method === "GET") {
    send(res, 200, { files: listFiles(settingsRoot()) })
    return true
  }

  const fileMatch = /^\/handoff\/files\/([^/]+)$/.exec(path)
  if (fileMatch && req.method === "GET") {
    const file = readStoredFile(settingsRoot(), decodeURIComponent(fileMatch[1]!))
    if (!file) {
      send(res, 404, { error: { message: "File not found" } })
      return true
    }
    res.statusCode = 200
    res.setHeader("content-type", file.contentType)
    res.setHeader("content-length", String(file.data.length))
    res.setHeader("content-disposition", `attachment; filename="${file.name}"`)
    applyCors(req, res)
    res.end(file.data)
    return true
  }

  if (path === "/handoff/runs" && req.method === "GET") {
    send(res, 200, { runs: listRuns(settingsRoot()) })
    return true
  }

  if (path === "/handoff/memory/search" && req.method === "POST") {
    let body: { query?: string; k?: number }
    try {
      body = (await readJson(req)) as { query?: string; k?: number }
    } catch {
      send(res, 400, { error: { message: "Invalid JSON body" } })
      return true
    }
    const query = String(body.query ?? "").trim()
    if (!query) {
      send(res, 400, { error: { message: "query is required" } })
      return true
    }
    const root = settingsRoot()
    const memory = await searchMemory(root, query, typeof body.k === "number" ? body.k : 5)
    // Conversation search over past runs: match on recorded replies.
    const q = query.toLowerCase()
    const conversations = listRuns(root, 200)
      .map((summary) => loadRun(root, summary.id))
      .filter((run): run is NonNullable<typeof run> => Boolean(run))
      .filter((run) => run.reply.toLowerCase().includes(q))
      .slice(0, 5)
      .map((run) => ({ id: run.id, task: run.task, reply: run.reply.slice(0, 240) }))
    send(res, 200, { memory, conversations })
    return true
  }

  if (path === "/handoff/memory" && req.method === "GET") {
    send(res, 200, { core: readCoreBlocks(settingsRoot()), recent: readArchival(settingsRoot()).slice(-20) })
    return true
  }

  if (path === "/handoff/decide" && req.method === "POST") {
    let body: {
      state?: DecideState
      states?: DecideState[]
      questions?: Record<string, import("./handoff.ts").KernelQuestion>
      pack?: string
      concurrency?: number
    }
    try {
      body = (await readJson(req)) as typeof body
    } catch {
      send(res, 400, { error: { message: "Invalid JSON body" } })
      return true
    }
    const resolved = resolvePack(body.pack, body.questions)
    if (!resolved) {
      send(res, 400, {
        error: { message: "Provide pack (route|verify|tool_call|observation|classify) or questions{}" },
      })
      return true
    }
    const forceMock =
      (process.env.CLASSIFIER_BACKEND ?? process.env.KERNEL_BACKEND ?? "").toLowerCase() === "mock"
    if (Array.isArray(body.states)) {
      if (!body.states.length) {
        send(res, 400, { error: { message: "states[] must not be empty" } })
        return true
      }
      if (body.states.length > 64) {
        send(res, 400, { error: { message: "states[] capped at 64" } })
        return true
      }
      const results = await decideMany(body.states, resolved.questions, {
        packName: resolved.packName,
        concurrency: typeof body.concurrency === "number" ? body.concurrency : 4,
        forceMock,
      })
      send(res, 200, {
        pack: resolved.packName ?? null,
        model: results[0]?.model ?? "kernel",
        results,
      })
      return true
    }
    if (body.state === undefined || body.state === null) {
      send(res, 400, { error: { message: "state or states[] is required" } })
      return true
    }
    const result = await decide(body.state, resolved.questions, {
      packName: resolved.packName,
      forceMock,
    })
    send(res, 200, {
      pack: resolved.packName ?? null,
      answers: result.answers,
      model: result.model,
      mode: result.mode,
    })
    return true
  }

  const runMatch = /^\/handoff\/runs\/([^/]+)$/.exec(path)
  if (runMatch && req.method === "GET") {
    const record = loadRun(settingsRoot(), decodeURIComponent(runMatch[1]!))
    if (!record) {
      send(res, 404, { error: { message: "Run not found" } })
      return true
    }
    send(res, 200, record)
    return true
  }

  const runResumeMatch = /^\/handoff\/runs\/([^/]+)\/resume$/.exec(path)
  if (runResumeMatch && req.method === "POST") {
    const record = loadRun(settingsRoot(), decodeURIComponent(runResumeMatch[1]!))
    if (!record) {
      send(res, 404, { error: { message: "Run not found" } })
      return true
    }
    if (record.status === "done") {
      send(res, 200, { resumed: false, reason: "already done", run: record })
      return true
    }
    const decision = record.decision as RouteDecision | undefined
    if (!decision || !Array.isArray(record.messages) || !record.messages.length) {
      send(res, 409, { error: { message: "Run cannot be resumed (missing decision or messages)." } })
      return true
    }
    const resumed = beginRun({
      root: settingsRoot(),
      path: record.path || "/v1/chat/completions",
      task: decision.task,
      handler: decision.handler,
      messages: record.messages,
      decision,
    })
    try {
      const { data, files, messages: loopMessages, pending } = await runToolLoop(
        record.path || "/v1/chat/completions",
        { messages: record.messages },
        decision,
        (call) => recordToolCall(resumed, call),
      )
      if (pending) {
        pauseRun(resumed, {
          questionnaire: pending.questionnaire,
          callId: pending.callId,
          messages: loopMessages,
        })
        res.setHeader("x-agint-pending", "ask_user")
        res.setHeader("x-agint-run", resumed.run.id)
        send(res, 200, {
          resumed: true,
          ...pendingCompletion(decision, pending, resumed.run.id, resumed.run.toolCalls),
        })
        return true
      }
      const parts = assistantParts(data)
      const { compiled, done, finishReason, blocked } = await postGenerateLoop(
        decision,
        appendFileFooter(parts.content, files),
      )
      finishRun(resumed, { reply: compiled, finishReason, blocked, messages: loopMessages })
      send(res, 200, {
        resumed: true,
        run: { id: resumed.run.id, toolCalls: resumed.run.toolCalls, status: resumed.run.status },
        ...completionFrom(compiled, done, {}, finishReason),
      })
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      failRun(resumed, message)
      send(res, 503, { error: { message: `Resume failed: ${message}` } })
    }
    return true
  }

  const runAnswerMatch = /^\/handoff\/runs\/([^/]+)\/answer$/.exec(path)
  if (runAnswerMatch && req.method === "POST") {
    const record = loadRun(settingsRoot(), decodeURIComponent(runAnswerMatch[1]!))
    if (!record) {
      send(res, 404, { error: { message: "Run not found" } })
      return true
    }
    if (record.status !== "paused" || !record.pending) {
      send(res, 409, { error: { message: "Run is not waiting for answers." } })
      return true
    }
    const decision = record.decision as RouteDecision | undefined
    if (!decision || !Array.isArray(record.messages) || !record.messages.length) {
      send(res, 409, { error: { message: "Run cannot be answered (missing decision or messages)." } })
      return true
    }
    let body: { answers?: Answers }
    try {
      body = (await readJson(req)) as { answers?: Answers }
    } catch {
      send(res, 400, { error: { message: "Invalid JSON body" } })
      return true
    }
    const answers = body.answers ?? {}
    const check = validateAnswers(record.pending.questionnaire, answers)
    if (!check.ok) {
      send(res, 400, { error: { message: check.error } })
      return true
    }
    const toolContent = formatAnswers(record.pending.questionnaire, answers)
    const messages = [
      ...record.messages,
      {
        role: "tool",
        tool_call_id: record.pending.callId,
        name: ASK_USER_TOOL_NAME,
        content: toolContent,
      },
    ]
    // Continue on the same run id so the chat UI can keep correlating.
    const handle: RunHandle = {
      root: settingsRoot(),
      run: {
        ...record,
        status: "running",
        pending: undefined,
        messages,
        updatedAt: new Date().toISOString(),
      },
    }
    saveRun(handle.root, handle.run)
    try {
      const { data, files, messages: loopMessages, pending } = await runToolLoop(
        record.path || "/v1/chat/completions",
        { messages },
        decision,
        (call) => recordToolCall(handle, call),
      )
      if (pending) {
        pauseRun(handle, {
          questionnaire: pending.questionnaire,
          callId: pending.callId,
          messages: loopMessages,
        })
        res.setHeader("x-agint-pending", "ask_user")
        res.setHeader("x-agint-run", handle.run.id)
        send(
          res,
          200,
          pendingCompletion(decision, pending, handle.run.id, handle.run.toolCalls),
        )
        return true
      }
      const parts = assistantParts(data)
      const { compiled, done, finishReason, blocked } = await postGenerateLoop(
        decision,
        appendFileFooter(parts.content, files),
      )
      finishRun(handle, { reply: compiled, finishReason, blocked, messages: loopMessages })
      send(res, 200, {
        ...completionFrom(compiled, done, {}, finishReason, {
          reasoning: parts.reasoning,
          timings: parts.timings,
        }),
        run: { id: handle.run.id, toolCalls: handle.run.toolCalls, status: handle.run.status },
        answers,
      })
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      failRun(handle, message)
      send(res, 503, { error: { message: `Answer resume failed: ${message}` } })
    }
    return true
  }

  if (path === "/handoff/observations" && req.method === "GET") {
    send(res, 200, { ids: listObservationIds(settingsRoot()) })
    return true
  }

  const obsMatch = /^\/handoff\/observations\/([^/]+)$/.exec(path)
  if (obsMatch && req.method === "GET") {
    const body = readObservation(settingsRoot(), decodeURIComponent(obsMatch[1]!))
    if (body === null) {
      send(res, 404, { error: { message: "Observation not found" } })
      return true
    }
    send(res, 200, { id: obsMatch[1], content: body })
    return true
  }

  const statusPath =
    path === "/handoff/status" ||
    path === "/handoff/health" ||
    (path === "/health" && !allowProxy)
  if (req.method === "GET" && statusPath) {
    const publicHealth = path === "/health" || path === "/handoff/health"
    if (publicHealth && !session && !auth.loopback) {
      send(res, 200, { ok: true })
      return true
    }
    if (publicHealth && !session && auth.loopback) {
      // Loopback may see full status for local tooling.
      send(res, 200, await statusBody())
      return true
    }
    if (path === "/handoff/status" && !session && !auth.loopback) {
      send(res, 200, { ok: true, hub: { auth: hubAuthEnabled(), lan: hubLanEnabled() } })
      return true
    }
    send(res, 200, await statusBody())
    return true
  }

  const isRoute = path === "/handoff/route"
  const isClassified = isClassifiedPath(path)

  if (req.method === "POST" && (isRoute || isClassified)) {
    let body: RouteRequest & Record<string, unknown>
    try {
      body = (await readJson(req)) as RouteRequest & Record<string, unknown>
    } catch {
      send(res, 400, { error: { message: "Invalid JSON body" } })
      return true
    }

    const messages = messagesFrom(body)
    if (!hasClassifiableInput(messages)) {
      send(res, 400, { error: { message: "Provide messages[], prompt, or an image." } })
      return true
    }

    const decision = await classifyPrompt({ messages, tools: body.tools })
    lastClassifierHint = {
      mode: decision.classifierMode,
      at: new Date().toISOString(),
      fallbackError: (decision as { fallbackError?: string }).fallbackError,
    }

    if (isRoute) {
      send(res, 200, decision)
      return true
    }

    if (decision.handler === "kernel_guardrail" || !runsGenerate(decision)) {
      const done =
        decision.handler === "kernel_guardrail"
          ? decision
          : markJobs(decision, { classify: "done" })
      const extra = await classifyOnlyExtra(done, lastUserText(messages))
      writeKernelReply(res, path, body, done, req, extra)
      return true
    }

    if (overAgentTurnCap(messages)) {
      const blocked = markJobs(decision, { generate: "blocked", classify: runsClassify(decision) ? "done" : undefined })
      const content = `AGInt rejected this request — tool-turn budget exceeded (${maxAgentTurns()}). Start a new chat or raise AGINT_MAX_AGENT_TURNS.`
      decorate(res, blocked)
      if (wantsStream(body)) {
        res.statusCode = 200
        res.setHeader("content-type", "text/event-stream")
        res.setHeader("cache-control", "no-cache")
        applyCors(req, res)
        res.end(sseChunk(content, blocked, "content_filter"))
        return true
      }
      send(res, 200, completionFrom(content, blocked, {}, "content_filter"))
      return true
    }

    let worktreePath: string | undefined
    if (
      (process.env.AGINT_LOOP_WORKTREE === "1" || process.env.AGINT_LOOP_WORKTREE === "true") &&
      shouldGateTask(decision.task)
    ) {
      const wt = createJobWorktree(settingsRoot(), `${decision.task}-${Date.now().toString(36)}`)
      if (wt.ok) worktreePath = wt.path
    }
    const { payload: planned, harness } = bodyWithPlan(path, body, messages, decision)
    if (worktreePath) {
      const msgs = planned.messages as ChatMessage[] | undefined
      if (Array.isArray(msgs) && msgs[0]?.role === "system" && typeof msgs[0].content === "string") {
        msgs[0] = {
          ...msgs[0],
          content: `${msgs[0].content}\nIsolated worktree for this job: ${worktreePath}`,
        }
      }
    }

    const run = beginRun({
      root: settingsRoot(),
      path,
      task: decision.task,
      handler: decision.handler,
      messages: Array.isArray(planned.messages) ? (planned.messages as unknown[]) : [],
      decision,
    })

    try {
      if (wantsStream(body)) {
        if (isChatPath(path) && canStreamLive(decision)) {
          await proxyBonsaiLive(path, planned, decision, res, req, harness, run)
        } else {
          await proxyBonsaiStream(path, planned, decision, res, req, harness, run)
        }
        return true
      }
      const useRoles = rolesEnabled() && rolesApply(decision)
      const { data: proxied, files, messages: loopMessages, pending } = useRoles
        ? await runRolesForTurn(path, planned, decision, lastUserText(messages))
        : await runToolLoop(path, planned, decision, (call) => recordToolCall(run, call))
      if (pending) {
        pauseRun(run, {
          questionnaire: pending.questionnaire,
          callId: pending.callId,
          messages: loopMessages,
        })
        decorate(res, decision)
        res.setHeader(
          "x-agint-harness",
          [
            `pack=${harness.observationsPacked}`,
            `receipts=${harness.evidenceReceipts}`,
            `compact=${harness.messagesCompacted}`,
            `fusion=${harness.actionFusionPrompt ? 1 : 0}`,
            `tok=${harness.estimatedTokensBefore}->${harness.estimatedTokensAfter}`,
          ].join(";"),
        )
        res.setHeader("x-agint-pending", "ask_user")
        res.setHeader("x-agint-run", run.run.id)
        send(
          res,
          200,
          pendingCompletion(decision, pending, run.run.id, run.run.toolCalls, { harness }),
        )
        return true
      }
      const parts = assistantParts(proxied)
      let { compiled, done, finishReason, blocked } = await postGenerateLoop(
        decision,
        appendFileFooter(parts.content, files),
      )
      // Bounded replan: one scoped retry with the failure compacted into context.
      if (replanEnabled() && !decision.allowTools && shouldReplan(finishReason, compiled)) {
        try {
          const retry = await generateOnce(
            path,
            planned,
            decision,
            buildReplanMessages(lastUserText(messages), compiled, finishReason),
          )
          if (retry.trim()) {
            ;({ compiled, done, finishReason, blocked } = await postGenerateLoop(decision, retry))
          }
        } catch {
          /* keep the original reply */
        }
      }
      decorate(res, done)
      res.setHeader(
        "x-agint-harness",
        [
          `pack=${harness.observationsPacked}`,
          `receipts=${harness.evidenceReceipts}`,
          `compact=${harness.messagesCompacted}`,
          `fusion=${harness.actionFusionPrompt ? 1 : 0}`,
          `tok=${harness.estimatedTokensBefore}->${harness.estimatedTokensAfter}`,
        ].join(";"),
      )
      if (blocked) res.setHeader("x-agint-blocked", "1")
      const metricsLine = formatTimingsLine(parts.timings)
      finishRun(run, {
        reply: compiled,
        finishReason,
        blocked,
        messages: loopMessages,
        metrics: metricsLine ?? undefined,
      })
      res.setHeader("x-agint-run", run.run.id)
      const runInfo = { id: run.run.id, toolCalls: run.run.toolCalls }
      if (metricsLine) res.setHeader("x-agint-timings", metricsLine)
      const status = 200
      const replyParts = { reasoning: parts.reasoning, timings: parts.timings }
      if (isOpenAiCompletionsPath(path)) {
        send(res, status, {
          ...completionsFrom(compiled, done),
          choices: [{ index: 0, text: compiled, finish_reason: finishReason }],
          harness,
          run: runInfo,
          ...(parts.timings ? { timings: toLlamaTimings(parts.timings) } : {}),
        })
      } else if (isNativeCompletionPath(path)) {
        send(res, status, {
          ...nativeCompletionFrom(compiled, done),
          harness,
          run: runInfo,
          finish_reason: finishReason,
          ...(parts.timings ? { timings: toLlamaTimings(parts.timings) } : {}),
        })
      } else {
        send(
          res,
          status,
          { ...completionFrom(compiled, done, { harness }, finishReason, replyParts), run: runInfo },
        )
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      failRun(run, message)
      decorate(res, decision)
      send(res, 503, {
        error: {
          message: `AGInt routed this to Bonsai 2, but ${bonsaiBase()} is not answering. Start llama-server, then retry. (${message})`,
        },
        handoff: decision,
      })
    } finally {
      if (worktreePath && process.env.AGINT_LOOP_WORKTREE_KEEP !== "1") {
        removeJobWorktree(settingsRoot(), worktreePath)
      }
    }
    return true
  }

  const dist =
    opts.dist?.trim() ||
    process.env.AGINT_DIST?.trim() ||
    join(settingsRoot(), "dist")

  // Hub SPA before raw Bonsai proxy so #pair / #chat load on the hub origin.
  if (serveConsole(dist, req, res)) {
    return true
  }

  // Raw llama.cpp proxy is loopback-only. Full UI needs AGINT_BONSAI_DEBUG=1 or /_bonsai/*.
  // /health (and a few status paths) stay proxied when HANDOFF_PROXY=1 so deploy waits work.
  const debugUi =
    bonsaiDebugEnabled() || path === "/_bonsai" || path.startsWith("/_bonsai/")
  const proxyStatusPath =
    path === "/health" || path === "/props" || path.startsWith("/slots")
  if (allowProxy && (debugUi || proxyStatusPath)) {
    if (!isLoopbackIp(clientIp(req))) {
      send(res, 404, {
        error: {
          message:
            "Use the AGInt hub chat. The raw Bonsai web UI is not available on the LAN.",
        },
      })
      return true
    }
    if (path.startsWith("/_bonsai")) {
      const stripped = path.replace(/^\/_bonsai/, "") || "/"
      const q = url.search || ""
      req.url = `${stripped}${q}`
    }
    await proxyRaw(req, res)
    return true
  }

  return false
}

export type { IncomingMessage, ServerResponse }
