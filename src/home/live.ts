/**
 * Live HA state: prefer WebSocket state_changed, else REST poll.
 * Fans out patches to SSE subscribers on the hub.
 */

import { haConfigured, haToken, haWsUrl, homeEnabled } from "./config.ts"
import { haStates, normalizeEntity, type HaFetch } from "./client.ts"
import type { HomeEntity } from "./types.ts"

export type HomePatch = {
  type: "state" | "snapshot" | "error" | "ping"
  entity?: HomeEntity
  entities?: HomeEntity[]
  error?: string
  at: string
}

type Subscriber = (patch: HomePatch) => void

type LiveHandle = {
  stop: () => void
}

let subscribers = new Set<Subscriber>()
let live: LiveHandle | null = null
let lastSnapshot: HomeEntity[] = []

export function getLastSnapshot(): HomeEntity[] {
  return lastSnapshot
}

export function subscribeHomeLive(fn: Subscriber): () => void {
  subscribers.add(fn)
  ensureLive()
  return () => {
    subscribers.delete(fn)
    if (!subscribers.size) stopLive()
  }
}

function emit(patch: HomePatch) {
  for (const sub of subscribers) {
    try {
      sub(patch)
    } catch {
      /* ignore broken subscriber */
    }
  }
}

function ensureLive(env: NodeJS.ProcessEnv = process.env, fetcher: HaFetch = fetch) {
  if (live || !homeEnabled(env) || !haConfigured(env)) return
  live = startLive(env, fetcher)
}

function stopLive() {
  live?.stop()
  live = null
}

function startLive(env: NodeJS.ProcessEnv, fetcher: HaFetch): LiveHandle {
  let stopped = false
  let ws: WebSocket | null = null
  let pollTimer: ReturnType<typeof setInterval> | null = null
  let msgId = 1

  const stop = () => {
    stopped = true
    if (pollTimer) clearInterval(pollTimer)
    pollTimer = null
    try {
      ws?.close()
    } catch {
      /* ignore */
    }
    ws = null
  }

  const startPoll = () => {
    if (pollTimer || stopped) return
    const tick = async () => {
      try {
        const entities = await haStates(env, fetcher)
        lastSnapshot = entities
        emit({ type: "snapshot", entities, at: new Date().toISOString() })
      } catch (error) {
        emit({
          type: "error",
          error: error instanceof Error ? error.message : String(error),
          at: new Date().toISOString(),
        })
      }
    }
    void tick()
    pollTimer = setInterval(() => void tick(), 5_000)
  }

  const wsUrl = haWsUrl(env)
  const token = haToken(env)
  if (!wsUrl || !token || typeof WebSocket === "undefined") {
    startPoll()
    return { stop }
  }

  try {
    ws = new WebSocket(wsUrl)
  } catch {
    startPoll()
    return { stop }
  }

  ws.addEventListener("open", () => {
    /* wait for auth_required */
  })

  ws.addEventListener("message", (event) => {
    if (stopped) return
    let msg: Record<string, unknown>
    try {
      msg = JSON.parse(String(event.data)) as Record<string, unknown>
    } catch {
      return
    }
    const type = String(msg.type ?? "")
    if (type === "auth_required") {
      ws?.send(JSON.stringify({ type: "auth", access_token: token }))
      return
    }
    if (type === "auth_ok") {
      ws?.send(
        JSON.stringify({
          id: msgId++,
          type: "subscribe_events",
          event_type: "state_changed",
        }),
      )
      // Initial snapshot via REST once.
      void haStates(env, fetcher)
        .then((entities) => {
          lastSnapshot = entities
          emit({ type: "snapshot", entities, at: new Date().toISOString() })
        })
        .catch((error) => {
          emit({
            type: "error",
            error: error instanceof Error ? error.message : String(error),
            at: new Date().toISOString(),
          })
        })
      return
    }
    if (type === "auth_invalid") {
      emit({ type: "error", error: "HA auth invalid", at: new Date().toISOString() })
      startPoll()
      try {
        ws?.close()
      } catch {
        /* ignore */
      }
      return
    }
    if (type === "event") {
      const eventObj = msg.event as { data?: { new_state?: Record<string, unknown> } } | undefined
      const newState = eventObj?.data?.new_state
      if (newState && typeof newState === "object") {
        const entity = normalizeEntity(newState)
        if (entity) {
          lastSnapshot = upsertEntity(lastSnapshot, entity)
          emit({ type: "state", entity, at: new Date().toISOString() })
        }
      }
    }
  })

  ws.addEventListener("error", () => {
    if (stopped) return
    emit({ type: "error", error: "HA websocket error", at: new Date().toISOString() })
    startPoll()
  })

  ws.addEventListener("close", () => {
    if (stopped) return
    startPoll()
  })

  return { stop }
}

function upsertEntity(list: HomeEntity[], entity: HomeEntity): HomeEntity[] {
  const idx = list.findIndex((e) => e.id === entity.id)
  if (idx < 0) return [...list, entity]
  const next = [...list]
  next[idx] = entity
  return next
}

/** Test helper: reset live bus. */
export function __resetHomeLiveForTest() {
  stopLive()
  subscribers = new Set()
  lastSnapshot = []
}
