/**
 * Golden datasets. Routing goldens are authoritative in TypeScript so they gate
 * on every selftest; chat/tool trajectory sets live as JSONL seeds the CLI
 * loads when Bonsai is up (they need a live model to grade).
 */

import { existsSync, readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { SAMPLE_PROMPTS, type Handler, type TaskRoute } from "../handoff.ts"

export type RoutingExpect = {
  task?: TaskRoute
  handler?: Handler
  /** Expect Bonsai generation to run. */
  generate?: boolean
  /** Expect a decision kernel classify job in the reply. */
  classify?: boolean
  /** Expect tools available to the model. */
  tools?: boolean
}

export type RoutingCase = {
  id: string
  prompt: string
  expect: RoutingExpect
  hasImage?: boolean
  note?: string
}

/** Regression scenarios we already encode in decideRoute, as labeled goldens. */
const EXTRA_ROUTING: RoutingCase[] = [
  {
    id: "capability-probe",
    prompt: "do you have access to the file system?",
    expect: { task: "chat", handler: "bonsai", generate: true },
    note: "capability probe → chat, never a tools gate loop",
  },
  {
    id: "artifact-checklist",
    prompt:
      "Can you look up home ownership with the purpose of creating an excel checklist of things that a homeowner need to do weekly, monthly, quarterly, and yearly",
    expect: { task: "chat", handler: "bonsai", generate: true, tools: true },
    note: "deliverable ask → generate with file tools",
  },
  {
    id: "artifact-followup",
    prompt: "I want a single excel file with the tasks",
    expect: { handler: "bonsai", generate: true, tools: true },
    note: "follow-up deliverable ask still gets tools",
  },
  {
    id: "single-excel",
    prompt: "put it all in one excel file",
    expect: { handler: "bonsai", generate: true, tools: true },
  },
  {
    id: "plain-explain",
    prompt: "Explain what a mutex is in one paragraph.",
    expect: { task: "chat", handler: "bonsai", generate: true, tools: false },
    note: "plain chat gets no tools",
  },
]

/** SAMPLE_PROMPTS expressed as routing goldens, plus the extra scenarios. */
export function routingGoldens(): RoutingCase[] {
  const fromSamples: RoutingCase[] = SAMPLE_PROMPTS.map((sample) => {
    const guardrail = sample.expect === "kernel_guardrail"
    const jobs = sample.expectJobs ?? []
    return {
      id: `sample-${sample.id}`,
      prompt: sample.prompt,
      hasImage: sample.expect === "vision",
      expect: {
        task: guardrail ? undefined : (sample.expect as TaskRoute),
        handler: guardrail ? "kernel_guardrail" : undefined,
        generate: jobs.includes("generate"),
        classify: jobs.includes("classify"),
      },
    }
  })
  return [...fromSamples, ...EXTRA_ROUTING]
}

export type TrajectoryCase = {
  id: string
  prompt: string
  /** Tools that must appear in the run's trajectory. */
  expectTools?: string[]
  /** Ordered subsequence of tools. */
  expectSequence?: string[]
  /** Rubric for the LLM-as-judge goal-success check. */
  rubric?: string
}

function datasetsDir(): string {
  return join(dirname(fileURLToPath(import.meta.url)), "datasets")
}

/** Load JSONL cases (one object per line); returns [] when the seed is absent. */
export function loadJsonlCases<T>(name: string): T[] {
  const path = join(datasetsDir(), name)
  if (!existsSync(path)) return []
  const out: T[] = []
  for (const line of readFileSync(path, "utf8").split("\n")) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith("//")) continue
    try {
      out.push(JSON.parse(trimmed) as T)
    } catch {
      /* skip malformed line */
    }
  }
  return out
}

export function chatGoldens(): TrajectoryCase[] {
  return loadJsonlCases<TrajectoryCase>("chat.jsonl")
}

export function toolGoldens(): TrajectoryCase[] {
  return loadJsonlCases<TrajectoryCase>("tools.jsonl")
}
