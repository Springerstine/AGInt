import { runRoleSequence, type GenerateFn } from "./roles.ts"
import { buildReplanMessages, shouldReplan } from "./replan.ts"

export async function selftestRoles(): Promise<string[]> {
  const failures: string[] = []

  // A generate that echoes which stage called it (by the system prompt).
  const stageGen: GenerateFn = async (messages) => {
    const system = messages.find((m) => m.role === "system")?.content ?? ""
    if (system.startsWith("You are the PLANNER")) return "- step one\n- step two"
    if (system.startsWith("You are the WORKER")) return "The worker answer."
    if (system.startsWith("You are the CRITIC")) return "APPROVED"
    return "?"
  }

  const approved = await runRoleSequence(stageGen, "explain X")
  if (approved.stages.map((s) => s.role).join(",") !== "planner,worker,critic") {
    failures.push(`stage order ${approved.stages.map((s) => s.role).join(",")}`)
  }
  if (approved.finalText !== "The worker answer.") failures.push("approved keeps worker answer")
  const workerStage = approved.stages.find((s) => s.role === "worker")
  if (!workerStage) failures.push("worker stage recorded")

  // Critic that revises should replace the answer.
  const reviseGen: GenerateFn = async (messages) => {
    const system = messages.find((m) => m.role === "system")?.content ?? ""
    if (system.startsWith("You are the PLANNER")) return "plan"
    if (system.startsWith("You are the WORKER")) return "wrong answer"
    if (system.startsWith("You are the CRITIC")) return "The corrected answer."
    return "?"
  }
  const revised = await runRoleSequence(reviseGen, "explain X")
  if (revised.finalText !== "The corrected answer.") failures.push("critic revision applied")

  // Planner failure falls back to a direct worker answer.
  const flakyPlanner: GenerateFn = async (messages) => {
    const system = messages.find((m) => m.role === "system")?.content ?? ""
    if (system.startsWith("You are the PLANNER")) throw new Error("planner down")
    if (system.startsWith("You are the WORKER")) return "direct answer"
    return "APPROVED"
  }
  const fallback = await runRoleSequence(flakyPlanner, "explain X")
  if (fallback.finalText !== "direct answer") failures.push("planner failure fallback")
  if (fallback.stages.some((s) => s.role === "planner")) failures.push("no planner stage on failure")

  // Critic disabled → single worker pass.
  const noCritic = await runRoleSequence(stageGen, "explain X", { enableCritic: false })
  if (noCritic.stages.some((s) => s.role === "critic")) failures.push("critic should be skipped")

  // Replan triggers.
  if (!shouldReplan("stop", "")) failures.push("empty reply should replan")
  if (!shouldReplan("content_filter", "AGInt blocked this reply — gate")) {
    failures.push("blocked reply should replan")
  }
  if (shouldReplan("stop", "A perfectly fine answer.")) failures.push("good reply must not replan")

  const replan = buildReplanMessages("do the thing", "(Empty reply from AGInt.)", "empty")
  if (replan[0]?.role !== "system" || !replan[1]?.content.includes("do the thing")) {
    failures.push("replan messages shape")
  }
  if (!replan[1]?.content.includes("Failed attempt")) failures.push("replan carries failure")

  return failures
}
