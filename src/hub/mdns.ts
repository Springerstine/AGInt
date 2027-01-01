import { createSocket, type Socket } from "node:dgram"
import { networkInterfaces } from "node:os"

const MDNS_ADDR = "224.0.0.251"
const MDNS_PORT = 5353

export function lanIPv4Addresses() {
  const out: string[] = []
  const nets = networkInterfaces()
  for (const rows of Object.values(nets)) {
    if (!rows) continue
    for (const row of rows) {
      if (row.family !== "IPv4" && Number(row.family) !== 4) continue
      if (row.internal) continue
      out.push(row.address)
    }
  }
  return out
}

function encodeName(name: string) {
  const parts = name.replace(/\.$/, "").split(".")
  const chunks: number[] = []
  for (const part of parts) {
    const buf = Buffer.from(part, "utf8")
    chunks.push(buf.length, ...buf)
  }
  chunks.push(0)
  return Buffer.from(chunks)
}

function buildResponse(hostname: string, ips: string[]) {
  // DNS header: response, authoritative, one question echoed, N answers
  const name = encodeName(hostname)
  const question = Buffer.concat([
    name,
    Buffer.from([0x00, 0x01, 0x00, 0x01]), // A IN
  ])
  const answers = ips.map((ip) => {
    const octets = ip.split(".").map((n) => Number(n) & 0xff)
    return Buffer.concat([
      name,
      Buffer.from([
        0x00,
        0x01, // A
        0x80,
        0x01, // IN + cache flush
        0x00,
        0x00,
        0x00,
        0x78, // TTL 120
        0x00,
        0x04,
        ...octets,
      ]),
    ])
  })
  const header = Buffer.alloc(12)
  header.writeUInt16BE(0, 0) // id
  header.writeUInt16BE(0x8400, 2) // flags QR AA
  header.writeUInt16BE(1, 4) // QDCOUNT
  header.writeUInt16BE(answers.length, 6) // ANCOUNT
  header.writeUInt16BE(0, 8)
  header.writeUInt16BE(0, 10)
  return Buffer.concat([header, question, ...answers])
}

function queryMatches(msg: Buffer, hostname: string) {
  if (msg.length < 12) return false
  const qd = msg.readUInt16BE(4)
  if (qd < 1) return false
  // Parse first QNAME
  let offset = 12
  const labels: string[] = []
  while (offset < msg.length) {
    const len = msg[offset]!
    if (len === 0) {
      offset += 1
      break
    }
    if ((len & 0xc0) === 0xc0) return false
    labels.push(msg.subarray(offset + 1, offset + 1 + len).toString("utf8"))
    offset += 1 + len
  }
  const asked = `${labels.join(".")}.`.toLowerCase()
  return asked === hostname.toLowerCase() || asked === hostname.replace(/\.$/, "").toLowerCase() + "."
}

export type MdnsHandle = { stop: () => void }

/** Advertise hostname (default agint.local) on the LAN via mDNS A records. */
export function startMdnsAdvertiser(
  hostname = "agint.local",
  ips = lanIPv4Addresses(),
): MdnsHandle {
  const name = hostname.endsWith(".") ? hostname : `${hostname}.`
  if (!ips.length) {
    return { stop() {} }
  }

  let socket: Socket | null = createSocket({ type: "udp4", reuseAddr: true })
  const respond = (dest?: { address: string; port: number }) => {
    if (!socket) return
    const packet = buildResponse(name, ips)
    const target = dest ?? { address: MDNS_ADDR, port: MDNS_PORT }
    try {
      socket.send(packet, target.port, target.address)
    } catch {
      /* ignore send errors */
    }
  }

  socket.on("message", (msg: Buffer, rinfo: { address: string; port: number }) => {
    if (queryMatches(msg, name)) {
      respond({ address: rinfo.address, port: rinfo.port })
      respond()
    }
  })
  socket.on("error", () => {
    /* keep process alive; discovery is best-effort */
  })

  let announceTimer: ReturnType<typeof setInterval> | undefined

  socket.bind(MDNS_PORT, () => {
    try {
      socket?.addMembership(MDNS_ADDR)
    } catch {
      /* may fail without LAN */
    }
    try {
      socket?.setMulticastTTL(1)
    } catch {
      /* ignore */
    }
    respond()
    announceTimer = setInterval(() => respond(), 60_000)
    if (announceTimer && typeof announceTimer === "object" && "unref" in announceTimer) {
      ;(announceTimer as { unref: () => void }).unref()
    }
  })

  return {
    stop() {
      if (announceTimer) clearInterval(announceTimer)
      if (!socket) return
      try {
        socket.close()
      } catch {
        /* ignore */
      }
      socket = null
    },
  }
}

export function selftestMdns(): string[] {
  const failures: string[] = []
  const packet = buildResponse("agint.local.", ["192.168.1.10"])
  if (packet.length < 40) failures.push("mdns packet too small")
  const ips = lanIPv4Addresses()
  if (!Array.isArray(ips)) failures.push("lan ips")
  return failures
}
