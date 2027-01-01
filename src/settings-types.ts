export type SettingsView = {
  ctx: number
  ngl: number
  kv4: boolean
  reasoningBudget: number
  host: string
  publicPort: number
  internalPort: number
  consolePort: number
  classifierBackend: string
  hostedClassifierModel: string
  hostedClassifierKeySet: boolean
  hostedClassifierKeyMasked: string
  agentTools: boolean
  autostart: boolean
  browserHome: boolean
  loopGate: boolean
  loopVerify: boolean
  loopSchedule: boolean
  maxAgentTurns: number
  maxWallClockSec: number
  hubLan: boolean
  hubAuth: boolean
  hubTls: boolean
  hubUrl: string
  tlsFingerprint: string
  homeEnabled: boolean
  haUrl: string
  haTokenSet: boolean
  restartHint: string
}

export type SettingsPatch = {
  ctx?: number
  ngl?: number
  kv4?: boolean
  reasoningBudget?: number
  host?: string
  publicPort?: number
  internalPort?: number
  consolePort?: number
  classifierBackend?: string
  hostedClassifierModel?: string
  hostedClassifierKey?: string
  agentTools?: boolean
  autostart?: boolean
  browserHome?: boolean
  loopGate?: boolean
  loopVerify?: boolean
  loopSchedule?: boolean
  maxAgentTurns?: number
  maxWallClockSec?: number
  hubLan?: boolean
  homeEnabled?: boolean
  haUrl?: string
  haToken?: string
}
