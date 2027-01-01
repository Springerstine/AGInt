/** Which mid-run decision kernel packs apply for a RouteDecision. */

import type { RouteDecision } from "../handoff.ts"
import type { KernelPlan } from "./types.ts"

function envOn(name: string, defaultOn: boolean): boolean {
  const raw = process.env[name]?.trim().toLowerCase()
  if (raw === undefined || raw === "") return defaultOn
  if (raw === "0" || raw === "false" || raw === "off") return false
  if (raw === "1" || raw === "true" || raw === "on") return true
  return defaultOn
}

/** Plan mid-run kernel hooks from the routed decision + env kill-switches. */
export function kernelPlan(decision: RouteDecision): KernelPlan {
  const toolGuardEnv = envOn("AGINT_TOOL_GUARD", true)
  const obsEnv = envOn("AGINT_OBS_TRIAGE", true)
  const toolsOrCode = decision.task === "tools" || decision.task === "code"
  return {
    toolGuard: toolGuardEnv && decision.allowTools && decision.handler === "bonsai",
    observation: obsEnv && toolsOrCode && decision.allowTools && decision.handler === "bonsai",
    verify: toolsOrCode || decision.task === "long_reason",
  }
}
