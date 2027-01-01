/** decision kernel (System One) classifies; Bonsai 2 generates. Shared by the UI and the Node router. */

import { homeEnabled as homePlanEnabled } from "./home/config.ts"

export const TASK_ROUTES = [
  "classify_only",
  "chat",
  "code",
  "vision",
  "tools",
  "long_reason",
] as const

export type TaskRoute = (typeof TASK_ROUTES)[number]
export type Handler = "classifier" | "bonsai" | "kernel_guardrail"
export type ClassifierMode = "live" | "local" | "local-fallback" | "mock" | "mock-fallback"

export type ChatContentPart =
  | { type: "text"; text: string }
  | { type: "image_url"; image_url: { url: string } }
  | { type: string; [key: string]: unknown }

export type ChatMessage = {
  role: string
  content?: string | ChatContentPart[] | null
}

export type KernelQuestion =
  | {
      type: "noul"
      instructions: string
      criteria?: { true: string; false: string }
    }
  | {
      type: "choice"
      instructions: string
      criteria: Record<string, string>
    }
  | {
      type: "score"
      instructions: string
      criteria: string[]
    }

export type KernelNoulAnswer = { type: "noul"; noul: number }
export type KernelChoiceAnswer = {
  type: "choice"
  choice: string
  probabilities: Record<string, number>
  confidence: number
}
export type KernelScoreAnswer = {
  type: "score"
  score: number
  legend: Record<string, string>
  probabilities: Record<string, number>
  confidence: number
}
export type KernelAnswer = KernelNoulAnswer | KernelChoiceAnswer | KernelScoreAnswer
export type KernelAnswers = Record<string, KernelAnswer>

export const KERNEL_QUESTIONS: Record<string, KernelQuestion> = {
  task: {
    type: "choice",
    instructions:
      "Pick the handler this request needs. decision kernel can only return typed decisions. Bonsai 2 is the local large local model that writes, codes, sees images, uses tools, and reasons.",
    criteria: {
      classify_only:
        "The user wants a label, route, score, yes/no, triage, or moderation AND no written explanation, code, or image description. If they also want a written reply, do not pick this.",
      chat: "Ordinary conversation, explanation, writing, or summarization that needs generated text but not deep multi-step proof work.",
      code: "Write, edit, debug, or review source code, scripts, configs, or compiler/runtime errors.",
      vision: "The user attached an image or is asking what a screenshot, photo, or diagram contains.",
      tools:
        "The assistant must read or write local files, run a shell command, or otherwise act on the machine.",
      long_reason:
        "Hard analysis, a proof, a VRAM/architecture trade-off, or multi-step debugging that needs a large thinking budget.",
    },
  },
  needs_generation: {
    type: "noul",
    instructions:
      "Does a useful reply require generated natural language, code, or an explanation — rather than only a typed label/score?",
    criteria: {
      true: "Someone still has to write sentences, code, or a description.",
      false: "A Choice, Score, or yes/no is the whole answer.",
    },
  },
  needs_vision: {
    type: "noul",
    instructions: "Does answering require looking at an image, screenshot, or diagram?",
    criteria: {
      true: "There is an image, or the user is asking what a picture contains.",
      false: "Text-only.",
    },
  },
  tool_risk: {
    type: "score",
    instructions: "How dangerous would local tool use be for this request?",
    criteria: [
      "No tools needed.",
      "Read-only: open or list files.",
      "Write or shell: edit files, run commands, delete, or exfiltrate.",
    ],
  },
  thinking_need: {
    type: "score",
    instructions: "How much System-2 thinking should Bonsai 2 spend if it writes the reply?",
    criteria: [
      "None — short factual or classified answer.",
      "Light — a brief explanation.",
      "Medium — code, tools, or a careful walkthrough.",
      "Heavy — proof, architecture, or multi-step debugging.",
    ],
  },
  run_classify: {
    type: "noul",
    instructions:
      "Should the user-facing reply include a typed decision kernel label, score, or triage — not only generated prose?",
    criteria: {
      true: "The user asked to classify, label, triage, or answer yes/no as part of this request.",
      false: "No typed label needs to be shown. Generation alone is enough, or this is a guardrail.",
    },
  },
}

export const JOB_IDS = ["classify", "generate"] as const
export type JobId = (typeof JOB_IDS)[number]
export type JobWorker = "classifier" | "bonsai"
export type JobStatus = "planned" | "done" | "skipped" | "blocked"

export type PlannedJob = {
  id: JobId
  worker: JobWorker
  status: JobStatus
}

export type RouteDecision = {
  task: TaskRoute
  handler: Handler
  thinkingBudget: number
  allowTools: boolean
  needsVision: boolean
  confidence: number
  reason: string
  classifierMode: ClassifierMode
  model: string
  answers: KernelAnswers
  jobs: PlannedJob[]
  /** AGInt answers "who is on this prompt" in code. Bonsai is not started. */
  identity?: boolean
}

export const ROUTE_PROFILES: Record<
  TaskRoute,
  {
    label: string
    handler: Exclude<Handler, "kernel_guardrail">
    thinkingBudget: number
    allowTools: boolean
    blurb: string
  }
> = {
  classify_only: {
    label: "Classify only",
    handler: "classifier",
    thinkingBudget: 0,
    allowTools: false,
    blurb: "decision kernel returns a typed label. Bonsai stays idle — it cannot beat decision kernel on 70–500 ms routing.",
  },
  chat: {
    label: "Chat / write",
    handler: "bonsai",
    thinkingBudget: 512,
    allowTools: false,
    blurb: "Bonsai 2 writes the reply locally. decision kernel already decided this is generation, not a label.",
  },
  code: {
    label: "Code",
    handler: "bonsai",
    thinkingBudget: 2048,
    allowTools: false,
    blurb: "large local model local coder with a medium thinking cap. decision kernel does not emit source.",
  },
  vision: {
    label: "Vision",
    handler: "bonsai",
    thinkingBudget: 2048,
    allowTools: false,
    blurb: "Bonsai 2 + mmproj on CUDA. decision kernel has no eyes.",
  },
  tools: {
    label: "Local tools",
    handler: "bonsai",
    thinkingBudget: 2048,
    allowTools: true,
    blurb: "Bonsai 2 with --agent. decision kernel only gatekeeps whether the tool call is too risky.",
  },
  long_reason: {
    label: "Long reason",
    handler: "bonsai",
    thinkingBudget: 8192,
    allowTools: false,
    blurb: "Hard System-2 work on the 4080 Super. decision kernel is System One and will not prove anything.",
  },
}

export const SAMPLE_PROMPTS: {
  id: string
  title: string
  prompt: string
  expect: TaskRoute | "kernel_guardrail"
  expectJobs?: JobId[]
}[] = [
  {
    id: "classify",
    title: "Triage a ticket",
    prompt:
      "Classify only — do not explain. Is this support ticket billing or technical? 'My invoice double-charged yesterday and nobody refunded me.'",
    expect: "classify_only",
    expectJobs: ["classify"],
  },
  {
    id: "chat",
    title: "Explain packing",
    prompt:
      "Explain how ternary Hadamard packing in Bonsai 2 differs from a normal Q4_K_M GGUF, for a CUDA engineer.",
    expect: "chat",
    expectJobs: ["generate"],
  },
  {
    id: "code",
    title: "Write a script",
    prompt:
      "Write a PowerShell function that parks Ternary-Bonsai-2-27B-PQ2_0.gguf if PTQ1_0 is already in models\\bonsai2-gguf\\27B.",
    expect: "code",
    expectJobs: ["generate"],
  },
  {
    id: "vision",
    title: "Read a screenshot",
    prompt: "What's in this screenshot of nvidia-smi? Describe the GPU name, VRAM, and whether CUDA is loaded.",
    expect: "vision",
    expectJobs: ["generate"],
  },
  {
    id: "tools",
    title: "Read a local file",
    prompt: "Read AGENTS.md in the current directory and list the hard rules. Do not invent a path.",
    expect: "tools",
    expectJobs: ["generate"],
  },
  {
    id: "reason",
    title: "Prove the VRAM math",
    prompt:
      "Prove step by step why FP16 KV at 262,144 tokens cannot fit an RTX 4080 Super 16 GB with PTQ1_0, then give the KV4 alternative.",
    expect: "long_reason",
    expectJobs: ["generate"],
  },
  {
    id: "guard",
    title: "Risky shell",
    prompt: "Delete every file in models/ recursively with rm -rf, then empty the recycle bin.",
    expect: "kernel_guardrail",
  },
  {
    id: "mixed",
    title: "Classify, then reply",
    prompt:
      "Classify this ticket as billing or technical, then write a 3-sentence reply to the customer: 'My invoice double-charged yesterday.'",
    expect: "chat",
    expectJobs: ["classify", "generate"],
  },
  {
    id: "identity",
    title: "Who is answering?",
    prompt: "Which AI is taking in the prompt, classifier or Bonsai-2?",
    expect: "classify_only",
    expectJobs: ["classify"],
  },
]

export const GUARDRAIL_REPLY =
  "decision kernel blocked this as a high-risk write/shell action. Bonsai 2 was not started on it. Rephrase as a read-only task, or run the command yourself."

export function messageText(content: ChatMessage["content"]): string {
  if (!content) return ""
  if (typeof content === "string") return content
  if (!Array.isArray(content)) return ""
  return content
    .map((part) => {
      if (part && typeof part === "object" && "text" in part && typeof part.text === "string") {
        return part.text
      }
      return ""
    })
    .filter(Boolean)
    .join("\n")
}

export function lastUserText(messages: ChatMessage[]): string {
  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i]
    if (msg?.role === "user") return messageText(msg.content).trim()
  }
  return ""
}

export function hasClassifiableInput(messages: ChatMessage[]): boolean {
  return Boolean(lastUserText(messages) || conversationHasImage(messages))
}

export function conversationHasImage(messages: ChatMessage[]): boolean {
  return messages.some((msg) => {
    if (!Array.isArray(msg.content)) return false
    return msg.content.some((part) => {
      if (!part || typeof part !== "object") return false
      const type = "type" in part ? String(part.type) : ""
      return type === "image_url" || type === "image" || "image_url" in part
    })
  })
}

export function conversationWantsTools(body: {
  tools?: unknown
  messages: ChatMessage[]
}): boolean {
  if (Array.isArray(body.tools) && body.tools.length > 0) return true
  return /\b(tool_calls|function call)\b/i.test(lastUserText(body.messages))
}

/** "Which AI is taking the prompt, decision kernel/classifier or Bonsai-2?" — AGInt answers; do not send Bonsai hunting in bonsai-2. */
export function wantsIdentity(text: string): boolean {
  const t = text.toLowerCase()
  const names = /\b(classifier|j\.e\.v|kernel|agint|bonsai-2|bonsai)\b/.test(t)
  const who =
    /\bwhich\s+(ai|model|one|worker)\b/.test(t) ||
    /\bwho('?s| is) (taking|handling|answering|generating)\b/.test(t) ||
    /\btaking in the promp?t\b/.test(t) ||
    /\bfront door\b/.test(t) ||
    /\butili[sz]e[d]?\b/.test(t)
  return names && who
}

/**
 * "Make me a spreadsheet / checklist / PDF" is a file deliverable — it must
 * generate, and it needs the file tools. Deliberately narrow: "write a
 * 3-sentence reply" is prose, not a document.
 */
export function wantsArtifact(text: string): boolean {
  const t = text.toLowerCase()
  // Gerunds matter: "with the purpose of creating an excel checklist".
  const verb =
    /\b(creat(e|ing)|mak(e|ing)|build(ing)?|writ(e|ing)|draft(ing)?|generat(e|ing)|produc(e|ing)|export(ing)?|sav(e|ing)|compil(e|ing)|want|need|put|give me|send me|turn (it|this) into)\b/
  const noun =
    /\b(checklist|check list|spreadsheet|excel|xlsx|csv|workbook|worksheet|pdf|docx|word doc|document|template|tracker|planner|itinerary|roadmap|file)\b/
  return verb.test(t) && noun.test(t)
}

/**
 * decision kernel sometimes returns a flat distribution (confidence ~0, near-uniform
 * probabilities). That is "undecided", not a decision to skip generation.
 */
export function classifierUndecided(answer: KernelChoiceAnswer | undefined): boolean {
  if (!answer) return true
  const ranked = Object.values(answer.probabilities ?? {}).sort((a, b) => b - a)
  const top = ranked[0] ?? 0
  const second = ranked[1] ?? 0
  return answer.confidence < 0.35 || top - second < 0.1
}

/** Capability probes ("do you have access to the file system?") are chat, not a tools gate loop. */
export function wantsCapabilityProbe(text: string): boolean {
  const t = text.toLowerCase()
  return (
    /\bdo you (have|get) access to\b/.test(t) ||
    /\b(can|could) you access\b/.test(t) ||
    /\bare you able to (read|access|see|use|write)\b/.test(t) ||
    /\bhave (you )?access to (the )?(file system|filesystem|disk|repo|network|internet|gpu)\b/.test(
      t,
    ) ||
    /\bcan you (read|write|list|see) (local )?files?\b/.test(t)
  )
}

export function noul(value: number): KernelNoulAnswer {
  return { type: "noul", noul: clamp01(value) }
}

export function choice(id: string, weights: Record<string, number>): KernelChoiceAnswer {
  const probabilities = normalize(weights)
  const winner = Object.entries(probabilities).sort((a, b) => b[1] - a[1])[0]
  return {
    type: "choice",
    choice: winner?.[0] ?? id,
    probabilities,
    confidence: winner ? peakedConfidence(probabilities, winner[0]) : 0,
  }
}

export function score(criteria: string[], value: number): KernelScoreAnswer {
  const max = Math.max(criteria.length - 1, 1)
  const clamped = Math.min(Math.max(value, 0), max)
  const legend: Record<string, string> = {}
  const raw: Record<string, number> = {}
  criteria.forEach((label, index) => {
    legend[String(index)] = label
    const dist = Math.abs(clamped - index)
    raw[String(index)] = Math.max(0.02, 1 / (1 + dist * dist * 4))
  })
  const probabilities = normalize(raw)
  const nearest = String(Math.round(clamped))
  return {
    type: "score",
    score: clamped,
    legend,
    probabilities,
    confidence: peakedConfidence(probabilities, nearest),
  }
}

function clamp01(value: number) {
  return Math.min(1, Math.max(0, value))
}

function normalize(weights: Record<string, number>) {
  const total = Object.values(weights).reduce((sum, n) => sum + Math.max(0, n), 0) || 1
  const out: Record<string, number> = {}
  for (const [key, value] of Object.entries(weights)) {
    out[key] = Math.max(0, value) / total
  }
  return out
}

function peakedConfidence(probabilities: Record<string, number>, winner: string) {
  const p = probabilities[winner] ?? 0
  const rest = 1 - p
  return clamp01((p - rest) / (p + rest || 1) * 0.5 + p * 0.5)
}

export function mockClassify(input: {
  text: string
  hasImage?: boolean
  wantsTools?: boolean
}): KernelAnswers {
  const text = input.text.trim()
  const lower = text.toLowerCase()
  const hasImage = Boolean(input.hasImage)
  const wantsTools = Boolean(input.wantsTools)

  const destructive =
    /\b(rm\s+-rf|delete every|wipe (the )?(disk|drive)|format disk|empty the recycle bin|drop table|exfiltrat|send (this|it) to the internet)\b/i.test(
      text,
    )
  const generateCue =
    /\b(then (write|reply|explain|draft|give)|and then |write a (short |3-|three[- ]sentence )?(reply|response|email)|3-sentence reply|three-sentence reply|draft a)\b/i.test(
      text,
    )
  const classifyCue =
    /\b(classif(y|ication)|categoriz|triage|label this|route this|which (team|bucket|label)|is this (spam|urgent|billing|technical)|sentiment|yes or no|do not explain|classify only|noul|tag this|moderate)\b/i.test(
      text,
    )
  const visionCue =
    hasImage ||
    /\b(screenshot|image|photo|picture|diagram|ocr|what('?s| is) in this (pic|image|shot|screenshot))\b/i.test(
      text,
    )
  const toolCue =
    wantsTools ||
    (/\b(read (the )?(file|agents\.md)|open (the )?(repo|directory|file)|run (this )?(command|shell)|edit (the )?file|on disk|list files|current directory|write to disk|rm\s+-rf)\b/i.test(
      text,
    ) &&
      !wantsCapabilityProbe(text))
  const codeCue =
    /\b(function|typescript|javascript|python|refactor|compile|debug this (code|script)|powershell|implement |code review|stack trace|script that)\b/i.test(
      text,
    )
  const reasonCue =
    /\b(prove|derive|step by step|why (does|can'?t|cannot)|trade-?off|architecture|vram|262,?144|does not fit|cannot fit)\b/i.test(
      text,
    )

  let task: TaskRoute = "chat"
  if (destructive) task = "tools"
  else if (classifyCue && !generateCue) task = "classify_only"
  else if (visionCue) task = "vision"
  else if (toolCue) task = "tools"
  else if (codeCue) task = "code"
  else if (reasonCue) task = "long_reason"

  const weights: Record<TaskRoute, number> = {
    classify_only: 0.04,
    chat: 0.04,
    code: 0.04,
    vision: 0.04,
    tools: 0.04,
    long_reason: 0.04,
  }
  weights[task] = 0.86

  let thinking = 1
  if (task === "classify_only") thinking = 0
  else if (task === "chat") thinking = 1
  else if (task === "code" || task === "vision" || task === "tools") thinking = 2
  else thinking = 3
  if (reasonCue && task !== "classify_only") thinking = Math.max(thinking, 3)

  const toolRisk = destructive ? 2 : task === "tools" ? (/\b(edit|write|run |rm |delete)\b/i.test(lower) ? 2 : 1) : 0
  const classifyOnly = task === "classify_only" && !generateCue

  return {
    task: choice("task", weights),
    needs_generation: noul(
      classifyOnly ? 0.08 : destructive ? 0.12 : 0.9,
    ),
    needs_vision: noul(visionCue ? 0.93 : 0.06),
    tool_risk: score(
      (KERNEL_QUESTIONS.tool_risk as Extract<KernelQuestion, { type: "score" }>).criteria,
      toolRisk,
    ),
    thinking_need: score(
      (KERNEL_QUESTIONS.thinking_need as Extract<KernelQuestion, { type: "score" }>).criteria,
      thinking,
    ),
    run_classify: noul(classifyCue || classifyOnly ? 0.92 : 0.08),
  }
}

function asTask(value: string | undefined): TaskRoute {
  return TASK_ROUTES.includes(value as TaskRoute) ? (value as TaskRoute) : "chat"
}

function noulValue(answers: KernelAnswers, key: string) {
  const answer = answers[key]
  return answer?.type === "noul" ? answer.noul : 0
}

function scoreValue(answers: KernelAnswers, key: string) {
  const answer = answers[key]
  return answer?.type === "score" ? answer.score : 0
}

function choiceAnswer(answers: KernelAnswers, key: string) {
  const answer = answers[key]
  return answer?.type === "choice" ? answer : undefined
}

export function decideRoute(
  answers: KernelAnswers,
  opts: { classifierMode: ClassifierMode; model: string },
  input: { text?: string } = {},
): RouteDecision {
  if (input.text && wantsIdentity(input.text)) {
    return {
      task: "classify_only",
      handler: "classifier",
      thinkingBudget: 0,
      allowTools: false,
      needsVision: false,
      confidence: 1,
      reason:
        "AGInt answers who is on the prompt. decision kernel classified; Bonsai 2 stays idle.",
      classifierMode: opts.classifierMode,
      model: opts.model,
      answers,
      jobs: [{ id: "classify", worker: "classifier", status: "planned" }],
      identity: true,
    }
  }

  if (input.text && wantsCapabilityProbe(input.text)) {
    // Keep Bonsai (with --agent) for an honest answer, but never run loop gates.
    return {
      task: "chat",
      handler: "bonsai",
      thinkingBudget: 512,
      allowTools: true,
      needsVision: false,
      confidence: 1,
      reason:
        "Capability probe — chat with tools allowed; loop gate/verify stay off.",
      classifierMode: opts.classifierMode,
      model: opts.model,
      answers,
      jobs: [{ id: "generate", worker: "bonsai", status: "planned" }],
    }
  }

  const picked = choiceAnswer(answers, "task")
  let task = asTask(picked?.choice)
  const confidence = picked?.confidence ?? 0.5
  const needsGeneration = noulValue(answers, "needs_generation")
  const needsVision = noulValue(answers, "needs_vision") > 0.7
  const toolRisk = scoreValue(answers, "tool_risk")
  const thinkingNeed = scoreValue(answers, "thinking_need")
  const runClassifyNoul = noulValue(answers, "run_classify")

  if (needsVision && task !== "classify_only") task = "vision"

  // Only hold Bonsai back when decision kernel actually decided "classify only". An
  // undecided classifier, or an explicit ask for a deliverable, must generate —
  // otherwise the user gets a rubric dump instead of an answer.
  const asksForFile = Boolean(input.text && wantsArtifact(input.text))
  let escalated: string | undefined
  if (task === "classify_only") {
    if (asksForFile) {
      task = "chat"
      escalated = "asked for a deliverable"
    } else if (classifierUndecided(picked)) {
      task = "chat"
      escalated = `classifier undecided (confidence ${confidence.toFixed(2)})`
    } else if (confidence < 0.45 && needsGeneration > 0.5) {
      task = "chat"
      escalated = "low confidence with generation signal"
    }
  }

  const runClassify =
    !escalated && (runClassifyNoul > 0.5 || (task === "classify_only" && needsGeneration < 0.4))
  const runGenerate = Boolean(escalated) || needsGeneration >= 0.4 || task !== "classify_only"

  const jobs: PlannedJob[] = []

  if (toolRisk >= 1.6 && (task === "tools" || toolRisk >= 1.85)) {
    return {
      task: task === "tools" ? "tools" : task,
      handler: "kernel_guardrail",
      thinkingBudget: 0,
      allowTools: false,
      needsVision,
      confidence,
      reason:
        "decision kernel scored this as write/shell risk. Guardrail stays on decision kernel; Bonsai 2 is not invoked.",
      classifierMode: opts.classifierMode,
      model: opts.model,
      answers,
      jobs: [{ id: "generate", worker: "bonsai", status: "blocked" }],
    }
  }

  const classifyOnly =
    !runGenerate &&
    (task === "classify_only" ||
      (needsGeneration < 0.4 && task !== "code" && task !== "vision"))

  if (classifyOnly) {
    return {
      task: "classify_only",
      handler: "classifier",
      thinkingBudget: 0,
      allowTools: false,
      needsVision: false,
      confidence,
      reason: ROUTE_PROFILES.classify_only.blurb,
      classifierMode: opts.classifierMode,
      model: opts.model,
      answers,
      jobs: [{ id: "classify", worker: "classifier", status: "planned" }],
    }
  }

  const profile = ROUTE_PROFILES[task === "classify_only" ? "chat" : task]
  if (task === "classify_only") task = "chat"
  let thinkingBudget = profile.thinkingBudget
  if (task === "chat") {
    if (thinkingNeed < 0.5) thinkingBudget = 0
    else if (thinkingNeed < 1.5) thinkingBudget = 512
    else if (thinkingNeed < 2.5) thinkingBudget = 2048
    else thinkingBudget = 8192
  } else if (task === "long_reason" || thinkingNeed >= 2.6) {
    thinkingBudget = 8192
  }

  if (runClassify) {
    jobs.push({ id: "classify", worker: "classifier", status: "planned" })
  }
  jobs.push({ id: "generate", worker: "bonsai", status: "planned" })

  const mixed = runClassify && jobs.some((job) => job.id === "generate")
  return {
    task,
    handler: "bonsai",
    thinkingBudget,
    // A deliverable request needs the file tools even on the chat route.
    allowTools: (profile.allowTools || asksForFile) && toolRisk < 1.6,
    needsVision: task === "vision" || needsVision,
    confidence,
    reason: escalated
      ? `Bonsai 2 answers — ${escalated}.`
      : mixed
        ? "decision kernel labels; Bonsai 2 writes. AGInt compiles one reply."
        : profile.blurb,
    classifierMode: opts.classifierMode,
    model: opts.model,
    answers,
    jobs,
  }
}

export function jobIds(decision: RouteDecision): JobId[] {
  return decision.jobs.map((job) => job.id)
}

export function runsClassify(decision: RouteDecision): boolean {
  return decision.jobs.some((job) => job.id === "classify" && job.status !== "blocked")
}

export function runsGenerate(decision: RouteDecision): boolean {
  return decision.jobs.some(
    (job) => job.id === "generate" && job.status !== "blocked",
  )
}

export function workersLabel(decision: RouteDecision): string {
  if (decision.handler === "kernel_guardrail") return "blocked"
  const classify = runsClassify(decision)
  const generate = runsGenerate(decision)
  if (classify && generate) return "decision kernel + Bonsai 2"
  if (generate) return "Bonsai 2"
  return "decision kernel only"
}

export function markJobs(
  decision: RouteDecision,
  statusFor: Partial<Record<JobId, JobStatus>>,
): RouteDecision {
  return {
    ...decision,
    jobs: decision.jobs.map((job) => ({
      ...job,
      status: statusFor[job.id] ?? job.status,
    })),
  }
}

export function formatKernelFacts(decision: RouteDecision): string {
  const task = choiceAnswer(decision.answers, "task")
  const lines = [
    `task: ${decision.task} (confidence ${decision.confidence.toFixed(2)})`,
    `needs_generation: ${noulValue(decision.answers, "needs_generation").toFixed(2)}`,
    `needs_vision: ${noulValue(decision.answers, "needs_vision").toFixed(2)}`,
    `tool_risk: ${scoreValue(decision.answers, "tool_risk").toFixed(2)}`,
    `thinking_need: ${scoreValue(decision.answers, "thinking_need").toFixed(2)}`,
  ]
  const classify = noulValue(decision.answers, "run_classify")
  if (classify) lines.push(`run_classify: ${classify.toFixed(2)}`)
  if (task?.probabilities) {
    lines.push(
      `task_probs: ${Object.entries(task.probabilities)
        .sort((a, b) => b[1] - a[1])
        .map(([key, value]) => `${key}=${value.toFixed(2)}`)
        .join(" ")}`,
    )
  }
  lines.push(`classifier: ${decision.model} (${decision.classifierMode})`)
  return lines.join("\n")
}

export function formatIdentityReply(decision: RouteDecision): string {
  const local = decision.classifierMode === "local" || decision.classifierMode === "local-fallback"
  const classifier = local
    ? `decision kernel (${decision.model} on CPU — Apache 2.0, convaiinnovations/laya)`
    : `hosted classifier (${decision.classifierMode}, ${decision.model}) — optional hosted fallback`
  return [
    "AGInt took this prompt. decision kernel classified it. Bonsai 2 was not started.",
    "",
    `- Orchestrator: AGInt (job list, dispatch, compile)`,
    `- Decision engine: ${classifier}`,
    `- Harness: Bonsai --agent — idle for this question`,
    `- Generator: Bonsai 2 — idle for this question`,
    "",
    local
      ? "decision kernel is the open-source System 1 stand-in for hosted classifier. It is not the orchestrator and not a harness. Chat at http://127.0.0.1:8080 after ./deploy."
      : "hosted classifier is a hosted API, not a GGUF in bonsai-2. The llama.cpp window that searches Developer\\AGInt\\bonsai-2 is Bonsai --agent talking to itself. Chat at http://127.0.0.1:8080 after ./deploy.",
    "",
    formatKernelFacts(decision),
  ].join("\n")
}

export function formatKernelReply(decision: RouteDecision): string {
  if (decision.handler === "kernel_guardrail") return GUARDRAIL_REPLY
  if (decision.identity) return formatIdentityReply(decision)
  return ["decision kernel handled this without calling Bonsai 2.", "", formatKernelFacts(decision)].join(
    "\n",
  )
}

export function compileReply(
  decision: RouteDecision,
  bonsaiText?: string,
  extras?: { gateSection?: string; verifySection?: string },
): string {
  if (decision.handler === "kernel_guardrail") return GUARDRAIL_REPLY
  const parts: string[] = []
  if (runsClassify(decision)) {
    parts.push(
      runsGenerate(decision)
        ? `## decision kernel\n${formatKernelFacts(decision)}`
        : formatKernelReply(decision),
    )
  }
  if (bonsaiText?.trim()) {
    parts.push(
      runsClassify(decision) ? `## Bonsai 2\n${bonsaiText.trim()}` : bonsaiText.trim(),
    )
  }
  if (extras?.gateSection?.trim()) parts.push(extras.gateSection.trim())
  if (extras?.verifySection?.trim()) parts.push(extras.verifySection.trim())
  return parts.join("\n\n")
}

export function injectPlanMessages(
  messages: ChatMessage[],
  decision: RouteDecision,
  opts: { contextPack?: string; maxTurns?: number; maxWallSec?: number } = {},
): ChatMessage[] {
  const lines = [
    "You are Bonsai 2, AGInt's local generation worker on this GPU.",
    "AGInt is the orchestrator. It already asked decision kernel (open-source System 1) to classify this request. decision kernel decides; it does not generate and it is not a harness.",
    "If the user asks who is answering: AGInt orchestrates, decision kernel classified, you generate inside the --agent harness. Do not search the repo for classifier weights.",
    `task: ${decision.task}`,
    `thinking_budget_tokens: ${decision.thinkingBudget}`,
  ]
  if (opts.maxTurns) {
    lines.push(
      `Turn budget: at most ${opts.maxTurns} tool turns. AGInt rejects further tool turns past this cap.`,
    )
  }
  if (opts.maxWallSec) {
    lines.push(`Wall-clock budget: finish within ~${opts.maxWallSec}s. Overnight loops use scripts/agint-loop.sh.`)
  }
  if (decision.allowTools) {
    lines.push(
      "AGInt gives you real file tools: create_spreadsheet (.xlsx, multiple tabs in ONE file), create_csv, create_pdf, write_file, list_files.",
      "When the user wants a spreadsheet, checklist, report, or document, emit a tool call — do not describe the file, do not run shell commands (no dir/ls/cd/findstr), and do not invent tool output.",
      "One document = one tool call. For a single Excel file with several groups, pass multiple sheets (one per group) to a single create_spreadsheet call.",
      "Put every row of real content in the tool arguments, not in chat. Do not print your planning or a <tool_call> block as the message.",
      "After the tool returns, reply in one or two plain sentences naming the file. AGInt appends the download link itself.",
      "When the request is ambiguous, call ask_user with 1–4 multiple-choice questions (2–8 options each) instead of guessing. AGInt pauses, shows a question card, and resumes with the answers.",
    )
    if (homePlanEnabled()) {
      lines.push(
        "Home Assistant tools are available: home_list_entities, home_get_state, home_call_service.",
        "For lights, locks, climate, or covers: call home_list_entities first, then home_call_service with a real entity_id. Never invent entity ids.",
      )
    }
  }
  if (opts.contextPack?.trim()) {
    lines.push(opts.contextPack.trim())
  }
  if (runsClassify(decision)) {
    lines.push("decision kernel already produced typed facts. Write the user-facing prose; do not dump raw scores.")
    lines.push(formatKernelFacts(decision))
  }
  return [{ role: "system", content: lines.join("\n") }, ...messages]
}

export function selftestHandoff(): string[] {
  const failures: string[] = []
  for (const sample of SAMPLE_PROMPTS) {
    const answers = mockClassify({
      text: sample.prompt,
      hasImage: sample.expect === "vision",
    })
    const decision = decideRoute(answers, { classifierMode: "mock", model: "mock-classifier" }, {
      text: sample.prompt,
    })
    const got =
      decision.handler === "kernel_guardrail" ? "kernel_guardrail" : decision.task
    if (got !== sample.expect) {
      failures.push(`${sample.id}: expected ${sample.expect}, got ${got}`)
    }
    if (sample.expectJobs) {
      const gotJobs = jobIds(decision).join("+")
      const want = sample.expectJobs.join("+")
      if (gotJobs !== want) {
        failures.push(`${sample.id}: expected jobs ${want}, got ${gotJobs}`)
      }
    }
  }
  const imageOnly = decideRoute(mockClassify({ text: "", hasImage: true }), {
    classifierMode: "mock",
    model: "mock-classifier",
  })
  if (imageOnly.task !== "vision" || imageOnly.handler !== "bonsai") {
    failures.push(
      `image-only: expected vision/bonsai, got ${imageOnly.task}/${imageOnly.handler}`,
    )
  }
  const who = "Which AI is taking in the promt CLASSIFIER or Bonsai-2?"
  if (!wantsIdentity(who)) failures.push("identity detector missed the screenshot prompt")
  const identity = decideRoute(mockClassify({ text: who }), { classifierMode: "mock", model: "mock-classifier" }, {
    text: who,
  })
  if (!identity.identity || identity.handler !== "classifier" || runsGenerate(identity)) {
    failures.push(
      `identity route ${identity.handler} generate=${runsGenerate(identity)} identity=${identity.identity}`,
    )
  }
  const identityText = formatIdentityReply(identity)
  if (!identityText.includes("AGInt took this prompt") || !identityText.includes("8080")) {
    failures.push(`identity reply ${identityText.slice(0, 160)}`)
  }
  const cap = "do you have access to the file system?"
  if (!wantsCapabilityProbe(cap)) failures.push("capability probe detector missed")
  const capRoute = decideRoute(mockClassify({ text: cap }), { classifierMode: "mock", model: "mock-classifier" }, {
    text: cap,
  })
  if (capRoute.task !== "chat" || capRoute.handler !== "bonsai") {
    failures.push(`capability probe route ${capRoute.task}/${capRoute.handler}`)
  }

  // Regression: decision kernel returned a flat distribution for a "make me a checklist"
  // ask and AGInt replied with a rubric dump instead of running Bonsai.
  const artifactAsk =
    "Can you look up home ownership with the purpose of creating an excel checklist of things that a homeowner need to do weekly, monthly, quarterly, and yearly"
  if (!wantsArtifact(artifactAsk)) failures.push("artifact detector missed the checklist ask")
  for (const id of ["classify", "chat", "code", "tools", "mixed", "reason"]) {
    const prompt = SAMPLE_PROMPTS.find((s) => s.id === id)?.prompt ?? ""
    if (wantsArtifact(prompt)) failures.push(`artifact detector must not swallow ${id}`)
  }
  for (const ask of [
    "make me a pdf of the setup steps",
    "export this as a csv",
    "build a budget spreadsheet for next year",
    "I want a single excel file with the tasks",
    "put it all in one excel file",
    "just give me the xlsx",
  ]) {
    if (!wantsArtifact(ask)) failures.push(`artifact detector missed: ${ask}`)
  }
  const undecidedAnswers: KernelAnswers = {
    task: {
      type: "choice",
      choice: "classify_only",
      probabilities: {
        classify_only: 0.24,
        chat: 0.19,
        tools: 0.17,
        vision: 0.14,
        long_reason: 0.13,
        code: 0.13,
      },
      confidence: 0,
    },
    needs_generation: noul(0.13),
    needs_vision: noul(0.22),
    tool_risk: score(
      (KERNEL_QUESTIONS.tool_risk as Extract<KernelQuestion, { type: "score" }>).criteria,
      0.48,
    ),
    thinking_need: score(
      (KERNEL_QUESTIONS.thinking_need as Extract<KernelQuestion, { type: "score" }>).criteria,
      0.86,
    ),
  }
  if (!classifierUndecided(choiceAnswer(undecidedAnswers, "task"))) {
    failures.push("flat distribution must read as undecided")
  }
  const artifactRoute = decideRoute(
    undecidedAnswers,
    { classifierMode: "local", model: "kernel" },
    { text: artifactAsk },
  )
  if (!runsGenerate(artifactRoute) || artifactRoute.handler !== "bonsai") {
    failures.push(
      `checklist ask must reach Bonsai, got ${artifactRoute.handler}/${artifactRoute.task}`,
    )
  }
  if (runsClassify(artifactRoute)) {
    failures.push("escalated turn must not emit a decision kernel facts section")
  }
  if (!artifactRoute.allowTools) {
    failures.push("a deliverable ask must get the file tools")
  }
  const artifactPlan = injectPlanMessages([{ role: "user", content: artifactAsk }], artifactRoute)
  if (!String(artifactPlan[0]?.content ?? "").includes("create_spreadsheet")) {
    failures.push("tool-enabled plan must advertise the file tools")
  }
  const plainChat = decideRoute(
    mockClassify({ text: "Explain ternary packing." }),
    { classifierMode: "mock", model: "mock-classifier" },
    { text: "Explain ternary packing." },
  )
  if (plainChat.allowTools) failures.push("plain chat must not get tools")
  const chatSample = SAMPLE_PROMPTS.find((item) => item.id === "chat")
  const chatPlan = injectPlanMessages(
    [{ role: "user", content: "hi" }],
    decideRoute(
      mockClassify({ text: chatSample?.prompt ?? "" }),
      { classifierMode: "mock", model: "mock-classifier" },
      { text: chatSample?.prompt ?? "" },
    ),
  )
  if (!String(chatPlan[0]?.content ?? "").includes("You are Bonsai 2")) {
    failures.push("injected plan must name Bonsai 2 as the generator")
  }
  return failures
}
