export type DeviceRole = "owner" | "member"

export type StoredDevice = {
  id: string
  label: string
  role: DeviceRole
  tokenHash: string
  createdAt: string
  lastSeenAt: string
  revokedAt?: string
}

export type PairingCode = {
  code: string
  codeHash: string
  label: string
  createdAt: string
  expiresAt: string
  usedAt?: string
}

export type DeviceStoreFile = {
  version: 1
  pepper: string
  devices: StoredDevice[]
  pairing: PairingCode | null
}

export type PublicDevice = {
  id: string
  label: string
  role: DeviceRole
  createdAt: string
  lastSeenAt: string
  revoked: boolean
}

export type AuthSession = {
  deviceId: string
  label: string
  role: DeviceRole
  token: string
}

export type AuthDecision =
  | { ok: true; session: AuthSession | null; loopback: boolean }
  | { ok: false; status: number; message: string }
