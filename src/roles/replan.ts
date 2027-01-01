/**
 * Bounded replan: when a reply fails, retry once with the failure compacted
 * into context (12-factor factor 9: compact errors into the context window),
 * instead of silently returning nothing.
 */

import type { RoleMessage } from "./roles.ts"

const FAILURE_MARKERS = [
  "(Empty reply from AGInt.)",
  "AGInt blocked this reply",
  "did not become healthy",
]

/** Worth one scoped retry when the reply is empty or was fail-closed. */
export function shouldReplan(finishReason: string, text: string): boolean {
  const trimmed = (text ?? "").trim()
  if (trimmed.length < 2) return true
  if (finishReason === "content_filter") return true
  return FAILURE_MARKERS.some((marker) => trimmed.includes(marker))
}

/** Build a scoped retry prompt that carries the failed attempt as compact context. */
export function buildReplanMessages(
  request: string,
  failedReply: string,
  reason: string,
): RoleMessage[] {
  const compactFailure = failedReply.trim().slice(0, 600)
  return [
    {
      role: "system",
      content:
        "A previous attempt to answer the user did not succeed. Diagnose briefly, then produce a correct, complete answer. Do not repeat the failed attempt.",
    },
    {
      role: "user",
      content: [
        `Original request:\n${request}`,
        `\nFailed attempt (do not repeat):\n${compactFailure || "(empty)"}`,
        `\nWhy it failed: ${reason}`,
        "\nWrite the corrected answer now.",
      ].join("\n"),
    },
  ]
}
