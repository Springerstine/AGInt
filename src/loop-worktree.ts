/** Isolated git worktrees so parallel agent jobs cannot collide. */

import { spawnSync } from "node:child_process"
import { existsSync, mkdirSync, rmSync } from "node:fs"
import { join } from "node:path"

export type WorktreeResult = {
  ok: boolean
  path: string
  branch: string
  detail: string
}

function git(root: string, args: string[]) {
  return spawnSync("git", args, { cwd: root, encoding: "utf8" })
}

export function worktreeRoot(root: string) {
  return join(root, ".agint-worktrees")
}

export function createJobWorktree(
  root: string,
  jobId: string,
  baseBranch = "HEAD",
): WorktreeResult {
  const safe = jobId.replace(/[^a-zA-Z0-9._-]+/g, "-").slice(0, 48) || "job"
  const branch = `agint/loop-${safe}-${Date.now().toString(36)}`
  const path = join(worktreeRoot(root), branch.replace(/\//g, "__"))
  mkdirSync(worktreeRoot(root), { recursive: true })
  if (existsSync(path)) {
    return { ok: false, path, branch, detail: "worktree path already exists" }
  }
  const add = git(root, ["worktree", "add", "-b", branch, path, baseBranch])
  if (add.status !== 0) {
    return {
      ok: false,
      path,
      branch,
      detail: (add.stderr || add.stdout || "git worktree add failed").trim(),
    }
  }
  return { ok: true, path, branch, detail: "created" }
}

export function removeJobWorktree(root: string, path: string, force = true): WorktreeResult {
  const args = force
    ? ["worktree", "remove", "--force", path]
    : ["worktree", "remove", path]
  const res = git(root, args)
  if (res.status !== 0 && existsSync(path)) {
    try {
      rmSync(path, { recursive: true, force: true })
    } catch (error) {
      return {
        ok: false,
        path,
        branch: "",
        detail: error instanceof Error ? error.message : String(error),
      }
    }
  }
  return {
    ok: res.status === 0 || !existsSync(path),
    path,
    branch: "",
    detail: (res.stderr || res.stdout || "removed").trim(),
  }
}

export function selftestLoopWorktree(): string[] {
  const failures: string[] = []
  const root = worktreeRoot(process.cwd())
  if (!root.includes(".agint-worktrees")) failures.push("worktree root name")
  const safe = "job/with spaces!".replace(/[^a-zA-Z0-9._-]+/g, "-").slice(0, 48)
  if (safe.includes(" ") || safe.includes("/")) failures.push(`sanitize ${safe}`)
  // Full worktree create/remove is opt-in — it is heavy with node_modules present.
  if (process.env.AGINT_WORKTREE_SELFTEST === "1") {
    const created = createJobWorktree(process.cwd(), "selftest")
    if (!created.ok) {
      failures.push(`create ${created.detail}`)
      return failures
    }
    const removed = removeJobWorktree(process.cwd(), created.path)
    if (!removed.ok) failures.push(`remove ${removed.detail}`)
    git(process.cwd(), ["branch", "-D", created.branch])
  }
  return failures
}
