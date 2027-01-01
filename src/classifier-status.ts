import { KERNEL_MODEL, KERNEL_REPO, localClassifierPresent } from "./local-classifier.ts"

export const DEFAULT_HOSTED_CLASSIFIER_URL = "https://api.typesafe.ai/v1/systemone"
export const DEFAULT_HOSTED_CLASSIFIER_MODEL = "jev-latest"

export type ClassifierSetupStatus = {
  keySet: boolean
  localGguf: boolean
  backend: string
  mode: "local" | "live" | "mock"
  model: string
  url: string
  front: string
}

export function classifierSetupStatus(
  env: NodeJS.ProcessEnv = process.env,
  host = env.HANDOFF_HOST?.trim() || "127.0.0.1",
  port = env.HANDOFF_PORT?.trim() || "8080",
  root = process.env.AGINT_HOME?.trim(),
): ClassifierSetupStatus {
  const keySet = Boolean(env.HOSTED_CLASSIFIER_API_KEY?.trim())
  const localGguf = root ? localClassifierPresent(root) : false
  const backend = env.CLASSIFIER_BACKEND?.trim() || env.KERNEL_BACKEND?.trim() || "local"
  const mode = localGguf ? "local" : keySet ? "live" : "mock"
  return {
    keySet,
    localGguf,
    backend,
    mode,
    model: localGguf
      ? KERNEL_MODEL
      : keySet
        ? env.HOSTED_CLASSIFIER_MODEL?.trim() || DEFAULT_HOSTED_CLASSIFIER_MODEL
        : "mock-classifier",
    url: env.HOSTED_CLASSIFIER_URL?.trim() || DEFAULT_HOSTED_CLASSIFIER_URL,
    front: `http://${host}:${port}`,
  }
}

export function formatClassifierSetupReport(status = classifierSetupStatus()): string {
  return [
    "System 1 classifier (decision kernel, not an orchestrator)",
    "  decision kernel:         Apache 2.0 ModernBERT 421M on CPU :18081",
    `  Weights:      ${KERNEL_REPO} (${status.localGguf ? "venv + marker present" : "will pip install laya"})`,
    `  Backend:      ${status.backend} (local = decision kernel CPU; mock = heuristic)`,
    `  Mode now:     ${status.mode} / ${status.model}`,
    `  Front:        ${status.front} after ./deploy`,
    "  Orchestrator: AGInt (job list, dispatch, compile)",
    "  Harness:      Bonsai --agent (tool loop around the large local model)",
  ].join("\n")
}

/** POST the live hosted classifier endpoint. Never throws — setup must still finish. */
export async function probeLiveHostedClassifier(
  env: NodeJS.ProcessEnv = process.env,
  timeoutMs = 8000,
): Promise<string> {
  const key = env.HOSTED_CLASSIFIER_API_KEY?.trim()
  if (!key) return "skipped (no HOSTED_CLASSIFIER_API_KEY)"
  const url = env.HOSTED_CLASSIFIER_URL?.trim() || DEFAULT_HOSTED_CLASSIFIER_URL
  const model = env.HOSTED_CLASSIFIER_MODEL?.trim() || DEFAULT_HOSTED_CLASSIFIER_MODEL
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        authorization: `Bearer ${key}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        model,
        state: {
          last_user_message: "Classify only. Is this a setup probe? Reply is unused.",
          has_image: false,
          requested_tools: false,
        },
        questions: {
          task: {
            type: "choice",
            instructions: "Pick one.",
            criteria: { classify_only: "A label is enough.", chat: "Needs prose." },
          },
        },
      }),
      signal: ctrl.signal,
    })
    const text = await res.text()
    if (!res.ok) return `live API HTTP ${res.status}: ${text.slice(0, 160)}`
    const data = JSON.parse(text) as { answers?: unknown; model?: string }
    if (!data.answers) return "live API responded without answers"
    return `live API ok (${data.model ?? model})`
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    return `live API unreachable (${message}). decision kernel or mock will cover classify.`
  } finally {
    clearTimeout(timer)
  }
}

export function selftestClassifierSetup(): string[] {
  const failures: string[] = []
  const mock = classifierSetupStatus(
    { HANDOFF_HOST: "127.0.0.1", HANDOFF_PORT: "8080" },
    "127.0.0.1",
    "8080",
    "/tmp/agint-no-local-classifier",
  )
  if (mock.mode !== "mock" || mock.model !== "mock-classifier") {
    failures.push(`unset key without decision kernel must be mock ${JSON.stringify(mock)}`)
  }
  if (!mock.front.includes(":8080")) failures.push(`front ${mock.front}`)
  const live = classifierSetupStatus(
    {
      HOSTED_CLASSIFIER_API_KEY: "tsk_test",
      HOSTED_CLASSIFIER_MODEL: "jev-latest",
      HANDOFF_PORT: "8080",
    },
    "127.0.0.1",
    "8080",
    "/tmp/agint-no-local-classifier",
  )
  if (live.mode !== "live" || live.model !== "jev-latest" || !live.keySet) {
    failures.push(`set key must be live ${JSON.stringify(live)}`)
  }
  const report = formatClassifierSetupReport(mock)
  if (/hosted/i.test(report) || report.includes("jev-latest")) {
    failures.push("setup report must not advertise hosted classifier")
  }
  if (!report.includes("convaiinnovations/laya") && !report.includes("decision kernel")) {
    failures.push("report must name decision kernel")
  }
  if (!report.includes("orchestrator")) failures.push("report must name AGInt as orchestrator")
  if (!/harness/i.test(report)) failures.push("report must name Bonsai --agent as harness")
  if (!report.includes("./deploy")) failures.push("report must say the front door starts with ./deploy")
  return failures
}
