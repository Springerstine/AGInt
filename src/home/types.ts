/** Home Assistant entity shapes used by AGInt's Home dashboard. */

export type HomeEntity = {
  id: string
  domain: string
  name: string
  state: string
  attrs: Record<string, unknown>
  area?: string
  /** Last changed ISO from HA when present. */
  lastChanged?: string
}

export type HomeGroup = {
  id: string
  name: string
  entities: HomeEntity[]
}

export type HomeStatus = {
  enabled: boolean
  configured: boolean
  reachable: boolean
  haUrlHost: string
  entityCount: number
  error?: string
}

export type HomeCallRequest = {
  entity_id: string
  domain?: string
  service?: string
  data?: Record<string, unknown>
}

export type HomeCallResult = {
  ok: boolean
  error?: string
  states?: HomeEntity[]
}
