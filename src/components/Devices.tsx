import { useEffect, useState } from "react"
import QRCode from "qrcode"

type DeviceRow = {
  id: string
  label: string
  role: string
  createdAt: string
  lastSeenAt: string
}

type Reachability = {
  hubLan: boolean
  preferredUrl: string
  urls: string[]
  lanIps: string[]
  warning?: string
}

type DevicesView = {
  ownerClaimed: boolean
  owner: { id: string; label: string; createdAt: string } | null
  devices: DeviceRow[]
  pairing: { active: boolean; expiresAt?: string; label?: string }
  me: { id: string; label: string; role: string } | null
  hubAuth: boolean
  hubLan: boolean
  reachability?: Reachability
}

type Invite = {
  code: string
  expiresAt: string
  label: string
  pairUrl?: string
  pairUrls?: string[]
  reachability?: Reachability
}

function PairQr({ url }: { url: string }) {
  const [dataUrl, setDataUrl] = useState<string | null>(null)
  const [qrError, setQrError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    void QRCode.toDataURL(url, {
      width: 240,
      margin: 2,
      color: { dark: "#020810", light: "#E0F4FF" },
      errorCorrectionLevel: "M",
    })
      .then((value: string) => {
        if (!cancelled) setDataUrl(value)
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setQrError(err instanceof Error ? err.message : "QR failed")
        }
      })
    return () => {
      cancelled = true
    }
  }, [url])

  if (qrError) {
    return <p className="mt-3 text-xs text-bad">{qrError}</p>
  }
  if (!dataUrl) {
    return <p className="mt-3 font-mono text-[11px] text-muted">Generating QR…</p>
  }
  return (
    <img
      src={dataUrl}
      alt={`QR code for ${url}`}
      width={240}
      height={240}
      className="mt-4 rounded-sm border border-line bg-paper p-2"
    />
  )
}

export function DevicesPanel({ hubUrl }: { hubUrl: string }) {
  const [data, setData] = useState<DevicesView | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [invite, setInvite] = useState<Invite | null>(null)
  const [label, setLabel] = useState("Phone")
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const res = await fetch("/handoff/devices", { credentials: "include" })
        if (cancelled) return
        if (res.status === 401) {
          const status = await fetch("/handoff/devices/status", {
            credentials: "include",
          })
          if (cancelled) return
          if (status.ok) {
            const body = (await status.json()) as DevicesView
            setData({ ...body, me: null, devices: body.devices ?? [] })
            return
          }
        }
        if (!res.ok) throw new Error(`Devices HTTP ${res.status}`)
        setData((await res.json()) as DevicesView)
      } catch (err: unknown) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Could not load devices.")
        }
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  async function refresh() {
    const res = await fetch("/handoff/devices", { credentials: "include" })
    if (res.status === 401) {
      const status = await fetch("/handoff/devices/status", {
        credentials: "include",
      })
      if (status.ok) {
        const body = (await status.json()) as DevicesView
        setData({ ...body, me: null, devices: body.devices ?? [] })
        return
      }
    }
    if (!res.ok) throw new Error(`Devices HTTP ${res.status}`)
    setData((await res.json()) as DevicesView)
  }

  async function claimOwner() {
    setBusy(true)
    setError(null)
    try {
      const res = await fetch("/handoff/devices/claim-owner", {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ label: "Owner" }),
      })
      const body = (await res.json()) as { error?: { message?: string } }
      if (!res.ok) throw new Error(body.error?.message ?? `Claim HTTP ${res.status}`)
      await refresh()
    } catch (err) {
      setError(err instanceof Error ? err.message : "Claim failed.")
    } finally {
      setBusy(false)
    }
  }

  async function createInvite() {
    setBusy(true)
    setError(null)
    try {
      const res = await fetch("/handoff/devices/invite", {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ label }),
      })
      const body = (await res.json()) as Invite & { error?: { message?: string } }
      if (!res.ok) throw new Error(body.error?.message ?? `Invite HTTP ${res.status}`)
      setInvite({
        code: body.code,
        expiresAt: body.expiresAt,
        label: body.label,
        pairUrl: body.pairUrl,
        pairUrls: body.pairUrls,
        reachability: body.reachability,
      })
      await refresh()
    } catch (err) {
      setError(err instanceof Error ? err.message : "Invite failed.")
    } finally {
      setBusy(false)
    }
  }

  async function revoke(id: string) {
    setBusy(true)
    setError(null)
    try {
      const res = await fetch(`/handoff/devices/${id}/revoke`, {
        method: "POST",
        credentials: "include",
      })
      const body = (await res.json()) as { error?: { message?: string } }
      if (!res.ok) throw new Error(body.error?.message ?? `Revoke HTTP ${res.status}`)
      await refresh()
    } catch (err) {
      setError(err instanceof Error ? err.message : "Revoke failed.")
    } finally {
      setBusy(false)
    }
  }

  const reach = invite?.reachability ?? data?.reachability
  const pairUrl =
    invite?.pairUrl ||
    (invite
      ? `${(reach?.preferredUrl || hubUrl).replace(/\/$/, "")}/#pair?code=${encodeURIComponent(invite.code)}`
      : "")

  return (
    <section className="mt-10">
      <p className="font-mono text-[11px] tracking-[0.18em] text-copper uppercase">
        Access
      </p>
      <h2 className="font-display mt-1 text-3xl">Devices</h2>
      <p className="mt-2 max-w-2xl text-sm leading-6 text-muted">
        Only accepted devices can use the hub on your network. Claim ownership
        on this machine, then invite phones with a short-lived code.
      </p>

      {error ? (
        <p className="mt-3 text-sm text-bad" role="alert">
          {error}
        </p>
      ) : null}

      {data && !data.hubLan ? (
        <p className="mt-4 rounded-sm border border-copper/40 bg-copper/10 px-3 py-2 text-sm text-copper">
          Hub LAN is off. Phones cannot reach 127.0.0.1. Enable Hub LAN in
          Settings, save, redeploy, then create a new invite.
        </p>
      ) : null}

      {reach?.warning && data?.hubLan ? (
        <p className="mt-4 rounded-sm border border-line bg-panel/50 px-3 py-2 text-sm text-muted">
          {reach.warning}
        </p>
      ) : null}

      {!data?.ownerClaimed ? (
        <div className="mt-6 hud-panel hud-brackets bg-panel/60 p-4">
          <p className="text-sm text-paper">No owner yet.</p>
          <p className="mt-1 text-sm text-muted">
            Run this once from the GPU machine browser (loopback).
          </p>
          <button
            type="button"
            disabled={busy}
            onClick={() => void claimOwner()}
            className="mt-4 rounded-sm bg-moss px-4 py-2.5 text-sm font-medium text-ink disabled:opacity-40"
          >
            Claim ownership
          </button>
        </div>
      ) : (
        <>
          <div className="mt-6 flex flex-wrap items-end gap-3">
            <label className="block">
              <span className="text-sm text-paper">Invite label</span>
              <input
                value={label}
                onChange={(event) => setLabel(event.target.value)}
                className="mt-2 block w-48 rounded-sm border border-line bg-ink px-3 py-2 font-mono text-[13px] text-paper outline-none focus:border-moss/50"
              />
            </label>
            <button
              type="button"
              disabled={busy || data.me?.role !== "owner"}
              onClick={() => void createInvite()}
              className="rounded-sm bg-moss px-4 py-2.5 text-sm font-medium text-ink disabled:opacity-40"
            >
              Create invite
            </button>
          </div>

          {invite ? (
            <div className="mt-4 hud-panel hud-brackets border-moss/30 bg-moss/10 p-4">
              <p className="font-mono text-xs text-moss">Pairing code</p>
              <p className="font-display mt-2 text-3xl tracking-[0.2em] text-paper">
                {invite.code}
              </p>
              {pairUrl ? <PairQr url={pairUrl} /> : null}
              <p className="mt-3 break-all font-mono text-[12px] text-paper">{pairUrl}</p>
              <p className="mt-2 text-xs text-muted">
                Scan the QR on the phone (same Wi‑Fi). Prefer the LAN IP URL —
                phones often cannot resolve <span className="font-mono">agint.local</span>.
                On HTTPS, accept the self-signed certificate warning, then Pair.
              </p>
              <p className="mt-2 text-xs text-muted">
                Expires {new Date(invite.expiresAt).toLocaleTimeString()}. Or
                type the code at{" "}
                <a href="#pair" className="text-moss">
                  #pair
                </a>{" "}
                after opening the hub origin on the phone.
              </p>
              {(invite.pairUrls?.length ?? 0) > 1 ? (
                <details className="mt-3">
                  <summary className="cursor-pointer text-xs text-muted">
                    Other reachability URLs
                  </summary>
                  <ul className="mt-2 space-y-1">
                    {invite.pairUrls?.map((url) => (
                      <li key={url} className="break-all font-mono text-[11px] text-muted">
                        {url}
                      </li>
                    ))}
                  </ul>
                </details>
              ) : null}
            </div>
          ) : null}

          <ul className="mt-6 space-y-3">
            {(data.devices ?? []).map((device) => (
              <li
                key={device.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-sm border border-line bg-panel/50 px-4 py-3"
              >
                <div>
                  <p className="text-sm text-paper">
                    {device.label}{" "}
                    <span className="font-mono text-[11px] text-muted">
                      {device.role}
                    </span>
                  </p>
                  <p className="mt-1 font-mono text-[11px] text-muted">
                    last seen {new Date(device.lastSeenAt).toLocaleString()}
                  </p>
                </div>
                {data.me?.role === "owner" && device.role !== "owner" ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void revoke(device.id)}
                    className="rounded-lg border border-bad/40 px-3 py-1.5 text-xs text-bad"
                  >
                    Revoke
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  )
}

export function PairPanel() {
  const [code, setCode] = useState(() => {
    if (typeof window === "undefined") return ""
    const params = new URLSearchParams(window.location.hash.split("?")[1] ?? "")
    return params.get("code") ?? ""
  })
  const [label, setLabel] = useState("Phone")
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState(false)
  const [busy, setBusy] = useState(false)

  async function pair() {
    setBusy(true)
    setError(null)
    try {
      const res = await fetch("/handoff/devices/pair", {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ code, label }),
      })
      const body = (await res.json()) as { error?: { message?: string } }
      if (!res.ok) throw new Error(body.error?.message ?? `Pair HTTP ${res.status}`)
      setDone(true)
      window.location.hash = "#chat"
    } catch (err) {
      setError(err instanceof Error ? err.message : "Pairing failed.")
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="mx-auto max-w-md py-10">
      <p className="font-mono text-[11px] tracking-[0.22em] text-copper uppercase">
        Join hub
      </p>
      <h1 className="font-display mt-2 text-4xl">Pair this device</h1>
      <p className="mt-3 text-sm leading-6 text-muted">
        Enter the invite from Settings → Devices on the owner machine. If you
        scanned a QR, the code should already be filled in.
      </p>
      <label className="mt-6 block">
        <span className="text-sm text-paper">Code</span>
        <input
          value={code}
          onChange={(event) => setCode(event.target.value.toUpperCase())}
          className="mt-2 w-full rounded-sm border border-line bg-ink px-3 py-3 font-mono text-lg tracking-[0.25em] text-paper outline-none focus:border-moss/50"
          autoCapitalize="characters"
          autoCorrect="off"
        />
      </label>
      <label className="mt-4 block">
        <span className="text-sm text-paper">Device name</span>
        <input
          value={label}
          onChange={(event) => setLabel(event.target.value)}
          className="mt-2 w-full rounded-sm border border-line bg-ink px-3 py-2 text-paper outline-none focus:border-moss/50"
        />
      </label>
      {error ? (
        <p className="mt-3 text-sm text-bad" role="alert">
          {error}
        </p>
      ) : null}
      {done ? (
        <p className="mt-3 text-sm text-moss">Paired. Opening chat…</p>
      ) : null}
      <button
        type="button"
        disabled={busy || code.trim().length < 6}
        onClick={() => void pair()}
        className="mt-6 w-full rounded-sm bg-moss py-3 text-sm font-medium text-ink disabled:opacity-40"
      >
        Pair
      </button>
    </section>
  )
}
