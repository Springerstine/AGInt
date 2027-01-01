import { spawnSync } from "node:child_process"
import { createHash, generateKeyPairSync, X509Certificate } from "node:crypto"
import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

export type HubTlsMaterial = {
  key: string
  cert: string
  fingerprintSha256: string
  path: { key: string; cert: string }
}

const CERT_DAYS = 825

function tlsDir(root: string) {
  return join(root, "data", "tls")
}

export function fingerprintOf(certPem: string) {
  const x509 = new X509Certificate(certPem)
  const hex = createHash("sha256").update(x509.raw).digest("hex")
  return hex.match(/.{2}/g)?.join(":").toUpperCase() ?? hex.toUpperCase()
}

function opensslAvailable() {
  const hit = spawnSync("openssl", ["version"], { encoding: "utf8" })
  return hit.status === 0
}

function isIp(host: string) {
  return /^\d+\.\d+\.\d+\.\d+$/.test(host)
}

function generateWithOpenssl(hosts: string[]) {
  const { privateKey } = generateKeyPairSync("rsa", {
    modulusLength: 2048,
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  })
  const dir = mkdtempSync(join(tmpdir(), "agint-tls-"))
  try {
    const keyFile = join(dir, "key.pem")
    const certFile = join(dir, "cert.pem")
    const conf = join(dir, "openssl.cnf")
    writeFileSync(keyFile, privateKey)
    const altLines = hosts.map((host, i) => {
      if (isIp(host)) return `IP.${i + 1}=${host}`
      return `DNS.${i + 1}=${host}`
    })
    writeFileSync(
      conf,
      `[req]
distinguished_name=req_distinguished_name
x509_extensions=v3_req
prompt=no
[req_distinguished_name]
CN=${hosts[0] ?? "agint.local"}
O=AGInt Local Hub
[v3_req]
basicConstraints=CA:FALSE
keyUsage=digitalSignature,keyEncipherment
extendedKeyUsage=serverAuth
subjectAltName=@alt
[alt]
${altLines.join("\n")}
`,
    )
    const hit = spawnSync(
      "openssl",
      [
        "req",
        "-x509",
        "-new",
        "-nodes",
        "-key",
        keyFile,
        "-sha256",
        "-days",
        String(CERT_DAYS),
        "-out",
        certFile,
        "-config",
        conf,
      ],
      { encoding: "utf8" },
    )
    if (hit.status !== 0 || !existsSync(certFile)) {
      throw new Error(hit.stderr?.trim() || hit.stdout?.trim() || "openssl req failed")
    }
    return { key: readFileSync(keyFile, "utf8"), cert: readFileSync(certFile, "utf8") }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/** Node-native self-signed cert (Windows Hub LAN when OpenSSL is not installed). */
export async function generateWithSelfsigned(hosts: string[]) {
  // Dynamic import so ./deploy can npm install before this module is needed.
  const { generate: generateSelfsigned } = await import("selfsigned")
  const cn = hosts[0] ?? "agint.local"
  const notBeforeDate = new Date()
  const notAfterDate = new Date(notBeforeDate.getTime() + CERT_DAYS * 24 * 60 * 60 * 1000)
  const altNames = hosts.map((host) =>
    isIp(host) ? ({ type: 7 as const, ip: host } as const) : ({ type: 2 as const, value: host } as const),
  )
  const pems = await generateSelfsigned(
    [
      { name: "commonName", value: cn },
      { name: "organizationName", value: "AGInt Local Hub" },
    ],
    {
      keySize: 2048,
      algorithm: "sha256",
      notBeforeDate,
      notAfterDate,
      extensions: [
        { name: "basicConstraints", cA: false },
        { name: "keyUsage", digitalSignature: true, keyEncipherment: true },
        { name: "extKeyUsage", serverAuth: true },
        { name: "subjectAltName", altNames },
      ],
    },
  )
  if (!pems.private?.includes("BEGIN") || !pems.cert?.includes("BEGIN CERTIFICATE")) {
    throw new Error("selfsigned generate returned empty PEM material")
  }
  return { key: pems.private, cert: pems.cert }
}

async function generateHubCert(hosts: string[]) {
  if (opensslAvailable()) {
    try {
      return generateWithOpenssl(hosts)
    } catch {
      // Fall through to Node when OpenSSL is present but misconfigured.
    }
  }
  try {
    return await generateWithSelfsigned(hosts)
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    throw new Error(
      `Could not generate a hub TLS certificate (${detail}). Install OpenSSL or ensure the selfsigned npm package is available, then rerun ./deploy.`,
    )
  }
}

/** Self-signed cert for agint.local (+ optional LAN IP SANs) under data/tls/. */
export async function ensureHubTls(
  root: string,
  hosts = ["agint.local", "localhost", "127.0.0.1"],
): Promise<HubTlsMaterial> {
  const dir = tlsDir(root)
  mkdirSync(dir, { recursive: true })
  const keyPath = join(dir, "hub-key.pem")
  const certPath = join(dir, "hub-cert.pem")
  const uniqueHosts = [...new Set(hosts.filter(Boolean))]

  if (existsSync(keyPath) && existsSync(certPath)) {
    const key = readFileSync(keyPath, "utf8")
    const cert = readFileSync(certPath, "utf8")
    const x509 = new X509Certificate(cert)
    const san = `${x509.subject} ${x509.subjectAltName ?? ""}`
    const missing = uniqueHosts.filter((host) => !san.includes(host))
    if (!missing.length) {
      return {
        key,
        cert,
        fingerprintSha256: fingerprintOf(cert),
        path: { key: keyPath, cert: certPath },
      }
    }
    // Regenerate when Hub LAN adds new private IPs to the SAN list.
    try {
      rmSync(keyPath, { force: true })
      rmSync(certPath, { force: true })
    } catch {
      /* continue to regenerate */
    }
  }

  const generated = await generateHubCert(uniqueHosts)
  writeFileSync(keyPath, generated.key, { mode: 0o600 })
  writeFileSync(certPath, generated.cert, { mode: 0o644 })
  return {
    key: generated.key,
    cert: generated.cert,
    fingerprintSha256: fingerprintOf(generated.cert),
    path: { key: keyPath, cert: certPath },
  }
}

export async function selftestHubTls(): Promise<string[]> {
  const failures: string[] = []
  const dir = mkdtempSync(join(tmpdir(), "agint-hub-tls-"))
  try {
    // Always exercise the Node path so Windows without OpenSSL stays covered.
    const nodePems = await generateWithSelfsigned([
      "agint.local",
      "localhost",
      "127.0.0.1",
      "192.168.1.50",
    ])
    const nodeX509 = new X509Certificate(nodePems.cert)
    const nodeSan = `${nodeX509.subject} ${nodeX509.subjectAltName ?? ""}`
    for (const host of ["agint.local", "localhost", "127.0.0.1", "192.168.1.50"]) {
      if (!nodeSan.includes(host)) failures.push(`selfsigned missing SAN ${host}`)
    }
    if (!fingerprintOf(nodePems.cert).includes(":")) failures.push("selfsigned fingerprint format")

    const first = await ensureHubTls(dir)
    if (!first.fingerprintSha256.includes(":")) failures.push("fingerprint format")
    const second = await ensureHubTls(dir)
    if (second.fingerprintSha256 !== first.fingerprintSha256) {
      failures.push("tls not stable across calls")
    }
    if (!first.cert.includes("BEGIN CERTIFICATE")) failures.push("cert pem")

    const withLan = await ensureHubTls(dir, [
      "agint.local",
      "localhost",
      "127.0.0.1",
      "10.0.0.42",
    ])
    const lanSan = `${new X509Certificate(withLan.cert).subjectAltName ?? ""}`
    if (!lanSan.includes("10.0.0.42")) failures.push("ensureHubTls missing LAN SAN")
  } catch (error) {
    failures.push(error instanceof Error ? error.message : String(error))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
  return failures
}
