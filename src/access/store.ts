import { createHash, randomBytes, timingSafeEqual } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import type {
  DeviceRole,
  DeviceStoreFile,
  PairingCode,
  PublicDevice,
  StoredDevice,
} from "./types.ts"

const STORE_VERSION = 1 as const
const PAIR_TTL_MS = 5 * 60 * 1000
const PAIR_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"

export function devicesPath(root: string) {
  return join(root, "data", "devices.json")
}

function emptyStore(): DeviceStoreFile {
  return {
    version: STORE_VERSION,
    pepper: randomBytes(32).toString("hex"),
    devices: [],
    pairing: null,
  }
}

export function loadStore(root: string): DeviceStoreFile {
  const path = devicesPath(root)
  if (!existsSync(path)) return emptyStore()
  try {
    const raw = JSON.parse(readFileSync(path, "utf8")) as DeviceStoreFile
    if (!raw || raw.version !== 1 || typeof raw.pepper !== "string") return emptyStore()
    return {
      version: 1,
      pepper: raw.pepper,
      devices: Array.isArray(raw.devices) ? raw.devices : [],
      pairing: raw.pairing ?? null,
    }
  } catch {
    return emptyStore()
  }
}

export function saveStore(root: string, store: DeviceStoreFile) {
  const path = devicesPath(root)
  mkdirSync(dirname(path), { recursive: true })
  const tmp = `${path}.${process.pid}.tmp`
  writeFileSync(tmp, `${JSON.stringify(store, null, 2)}\n`, { mode: 0o600 })
  renameSync(tmp, path)
}

export function hashSecret(pepper: string, secret: string) {
  return createHash("sha256").update(`${pepper}:${secret}`).digest("hex")
}

export function safeEqualHex(a: string, b: string) {
  try {
    const left = Buffer.from(a, "hex")
    const right = Buffer.from(b, "hex")
    if (left.length !== right.length) return false
    return timingSafeEqual(left, right)
  } catch {
    return false
  }
}

export function newToken() {
  return randomBytes(32).toString("base64url")
}

export function newDeviceId() {
  return randomBytes(8).toString("hex")
}

function randomPairCode() {
  let out = ""
  const bytes = randomBytes(8)
  for (let i = 0; i < 8; i++) {
    out += PAIR_ALPHABET[bytes[i]! % PAIR_ALPHABET.length]
  }
  return out
}

export function activeDevices(store: DeviceStoreFile) {
  return store.devices.filter((d) => !d.revokedAt)
}

export function findOwner(store: DeviceStoreFile) {
  return activeDevices(store).find((d) => d.role === "owner") ?? null
}

export function hasOwner(store: DeviceStoreFile) {
  return Boolean(findOwner(store))
}

export function toPublic(device: StoredDevice): PublicDevice {
  return {
    id: device.id,
    label: device.label,
    role: device.role,
    createdAt: device.createdAt,
    lastSeenAt: device.lastSeenAt,
    revoked: Boolean(device.revokedAt),
  }
}

export function listPublicDevices(store: DeviceStoreFile): PublicDevice[] {
  return store.devices.map(toPublic)
}

export function touchDevice(root: string, deviceId: string) {
  const store = loadStore(root)
  const row = store.devices.find((d) => d.id === deviceId && !d.revokedAt)
  if (!row) return
  row.lastSeenAt = new Date().toISOString()
  saveStore(root, store)
}

export function claimOwner(
  root: string,
  label: string,
): { ok: true; device: PublicDevice; token: string } | { ok: false; message: string } {
  const store = loadStore(root)
  if (hasOwner(store)) {
    return { ok: false, message: "Owner already claimed. Invite devices with a pairing code." }
  }
  const token = newToken()
  const now = new Date().toISOString()
  const device: StoredDevice = {
    id: newDeviceId(),
    label: label.trim() || "Owner",
    role: "owner",
    tokenHash: hashSecret(store.pepper, token),
    createdAt: now,
    lastSeenAt: now,
  }
  store.devices.push(device)
  saveStore(root, store)
  return { ok: true, device: toPublic(device), token }
}

export function createPairingCode(
  root: string,
  label: string,
): { ok: true; code: string; expiresAt: string; label: string } | { ok: false; message: string } {
  const store = loadStore(root)
  if (!hasOwner(store)) {
    return { ok: false, message: "Claim ownership on the host machine first." }
  }
  const code = randomPairCode()
  const now = Date.now()
  const pairing: PairingCode = {
    code,
    codeHash: hashSecret(store.pepper, code.toUpperCase()),
    label: label.trim() || "Phone",
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(now + PAIR_TTL_MS).toISOString(),
  }
  store.pairing = pairing
  saveStore(root, store)
  return { ok: true, code, expiresAt: pairing.expiresAt, label: pairing.label }
}

export function consumePairingCode(
  root: string,
  code: string,
  label?: string,
): { ok: true; device: PublicDevice; token: string } | { ok: false; message: string } {
  const store = loadStore(root)
  const pairing = store.pairing
  if (!pairing || pairing.usedAt) {
    return { ok: false, message: "No active pairing code. Ask the owner for a new invite." }
  }
  if (Date.parse(pairing.expiresAt) < Date.now()) {
    store.pairing = null
    saveStore(root, store)
    return { ok: false, message: "Pairing code expired. Ask the owner for a new invite." }
  }
  const want = hashSecret(store.pepper, code.trim().toUpperCase())
  if (!safeEqualHex(want, pairing.codeHash)) {
    return { ok: false, message: "Invalid pairing code." }
  }
  const token = newToken()
  const now = new Date().toISOString()
  const device: StoredDevice = {
    id: newDeviceId(),
    label: (label?.trim() || pairing.label || "Device").slice(0, 80),
    role: "member",
    tokenHash: hashSecret(store.pepper, token),
    createdAt: now,
    lastSeenAt: now,
  }
  pairing.usedAt = now
  store.devices.push(device)
  store.pairing = pairing
  saveStore(root, store)
  return { ok: true, device: toPublic(device), token }
}

export function resolveToken(
  root: string,
  token: string,
): { device: StoredDevice; role: DeviceRole } | null {
  if (!token.trim()) return null
  const store = loadStore(root)
  const hash = hashSecret(store.pepper, token.trim())
  const device = store.devices.find((d) => !d.revokedAt && safeEqualHex(d.tokenHash, hash))
  if (!device) return null
  return { device, role: device.role }
}

export function revokeDevice(
  root: string,
  deviceId: string,
): { ok: true; devices: PublicDevice[] } | { ok: false; message: string } {
  const store = loadStore(root)
  const row = store.devices.find((d) => d.id === deviceId)
  if (!row) return { ok: false, message: "Device not found." }
  if (row.role === "owner" && !row.revokedAt) {
    const others = activeDevices(store).filter((d) => d.id !== deviceId && d.role === "owner")
    if (!others.length) {
      return { ok: false, message: "Cannot revoke the only owner. Claim a new owner after reset." }
    }
  }
  row.revokedAt = new Date().toISOString()
  saveStore(root, store)
  return { ok: true, devices: listPublicDevices(store) }
}

export function renameDevice(
  root: string,
  deviceId: string,
  label: string,
): { ok: true; devices: PublicDevice[] } | { ok: false; message: string } {
  const store = loadStore(root)
  const row = store.devices.find((d) => d.id === deviceId && !d.revokedAt)
  if (!row) return { ok: false, message: "Device not found." }
  row.label = label.trim().slice(0, 80) || row.label
  saveStore(root, store)
  return { ok: true, devices: listPublicDevices(store) }
}

export function pairingStatus(store: DeviceStoreFile) {
  const pairing = store.pairing
  if (!pairing || pairing.usedAt) return { active: false as const }
  if (Date.parse(pairing.expiresAt) < Date.now()) return { active: false as const }
  return {
    active: true as const,
    expiresAt: pairing.expiresAt,
    label: pairing.label,
  }
}

export function pairTtlMs() {
  return PAIR_TTL_MS
}
