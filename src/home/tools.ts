/**
 * Home tools AGInt exposes to Bonsai when Home Assistant is configured.
 */

import type { ToolOutcome, ToolSpec } from "../files/tools.ts"
import { haCallService, haGetState, haStates } from "./client.ts"
import { groupEntities } from "./areas.ts"
import { homeEnabled } from "./config.ts"

export const HOME_TOOLS: ToolSpec[] = [
  {
    type: "function",
    function: {
      name: "home_list_entities",
      description:
        "List Home Assistant entities grouped by room/domain. Call this before home_call_service so you use real entity_ids.",
      parameters: {
        type: "object",
        properties: {
          domain: { type: "string", description: "Optional domain filter, e.g. light" },
          query: { type: "string", description: "Optional name/id substring filter" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "home_get_state",
      description: "Get the current state and attributes for one Home Assistant entity_id.",
      parameters: {
        type: "object",
        properties: {
          entity_id: { type: "string", description: "e.g. light.kitchen" },
        },
        required: ["entity_id"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "home_call_service",
      description:
        "Call a Home Assistant service on an entity (toggle light, lock door, set climate). Prefer toggle for lights/switches unless the user asks for a specific service.",
      parameters: {
        type: "object",
        properties: {
          entity_id: { type: "string" },
          domain: { type: "string", description: "Optional; inferred from entity_id" },
          service: {
            type: "string",
            description: "e.g. turn_on, turn_off, toggle, lock, unlock, set_temperature",
          },
          data: {
            type: "object",
            description: "Extra service data (brightness, temperature, etc.)",
          },
        },
        required: ["entity_id"],
      },
    },
  },
]

export const HOME_TOOL_NAMES = new Set(HOME_TOOLS.map((t) => t.function.name))

export async function runHomeTool(
  name: string,
  args: Record<string, unknown>,
): Promise<ToolOutcome> {
  if (!homeEnabled()) {
    return {
      name,
      ok: false,
      result: JSON.stringify({ ok: false, error: "Home Assistant integration is disabled" }),
    }
  }
  try {
    if (name === "home_list_entities") {
      let entities = await haStates()
      const domain = typeof args.domain === "string" ? args.domain.trim() : ""
      const query = typeof args.query === "string" ? args.query.trim().toLowerCase() : ""
      if (domain) entities = entities.filter((e) => e.domain === domain)
      if (query) {
        entities = entities.filter(
          (e) => e.id.toLowerCase().includes(query) || e.name.toLowerCase().includes(query),
        )
      }
      const groups = groupEntities(entities)
      return {
        name,
        ok: true,
        result: JSON.stringify({
          ok: true,
          count: entities.length,
          groups: groups.map((g) => ({
            id: g.id,
            name: g.name,
            entities: g.entities.map((e) => ({
              id: e.id,
              name: e.name,
              state: e.state,
              domain: e.domain,
            })),
          })),
          note: "Use these entity_ids with home_call_service. Do not invent ids.",
        }),
      }
    }
    if (name === "home_get_state") {
      const entityId = String(args.entity_id ?? "").trim()
      if (!entityId) throw new Error("entity_id is required")
      const entity = await haGetState(entityId)
      if (!entity) {
        return {
          name,
          ok: false,
          result: JSON.stringify({ ok: false, error: `unknown entity ${entityId}` }),
        }
      }
      return { name, ok: true, result: JSON.stringify({ ok: true, entity }) }
    }
    if (name === "home_call_service") {
      const entityId = String(args.entity_id ?? "").trim()
      if (!entityId) throw new Error("entity_id is required")
      const result = await haCallService({
        entity_id: entityId,
        domain: typeof args.domain === "string" ? args.domain : undefined,
        service: typeof args.service === "string" ? args.service : undefined,
        data:
          args.data && typeof args.data === "object"
            ? (args.data as Record<string, unknown>)
            : undefined,
      })
      return {
        name,
        ok: result.ok,
        result: JSON.stringify(result),
      }
    }
    throw new Error(`unknown home tool ${name}`)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    return { name, ok: false, result: JSON.stringify({ ok: false, error: message }) }
  }
}
