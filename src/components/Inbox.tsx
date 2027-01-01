import { useEffect, useState } from "react"

type InboxItem = {
  id: string
  kind: "leftover" | "next_action"
  text: string
  createdAt: string
}

type InboxView = {
  items: InboxItem[]
  counts: { leftovers: number; nextActions: number; acceptedChanges: number }
}

export function InboxPanel() {
  const [data, setData] = useState<InboxView | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  async function refresh() {
    const res = await fetch("/handoff/inbox", { credentials: "include" })
    if (!res.ok) throw new Error(`Inbox HTTP ${res.status}`)
    setData((await res.json()) as InboxView)
  }

  useEffect(() => {
    let cancelled = false
    void refresh()
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "Inbox failed")
      })
    return () => {
      cancelled = true
    }
  }, [])

  async function act(kind: "accept" | "reject", id: string) {
    setBusy(id)
    setError(null)
    try {
      const res = await fetch(`/handoff/inbox/${kind}`, {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id }),
      })
      const body = (await res.json()) as InboxView & { error?: { message?: string } }
      if (!res.ok) throw new Error(body.error?.message ?? `HTTP ${res.status}`)
      setData(body)
    } catch (err) {
      setError(err instanceof Error ? err.message : "Action failed")
    } finally {
      setBusy(null)
    }
  }

  return (
    <section>
      <p className="font-mono text-[11px] tracking-[0.22em] text-copper uppercase">
        Review
      </p>
      <h1 className="font-display mt-2 text-4xl tracking-tight">Inbox</h1>
      <p className="mt-3 max-w-2xl text-base leading-7 text-muted">
        Overnight loop leftovers and next actions. Accept what looks right;
        reject noise back to the error ledger.
      </p>

      {data ? (
        <p className="mt-4 font-mono text-[11px] text-moss">
          leftovers {data.counts.leftovers} · next {data.counts.nextActions} ·
          accepted {data.counts.acceptedChanges}
        </p>
      ) : null}

      {error ? (
        <p className="mt-4 text-sm text-bad" role="alert">
          {error}
        </p>
      ) : null}

      <ul className="mt-8 space-y-3">
        {(data?.items ?? []).length === 0 ? (
          <li className="text-sm text-muted">Inbox empty — run ./scripts/agint-loop.sh to fill it.</li>
        ) : (
          data?.items.map((item) => (
            <li
              key={item.id}
              className="hud-panel hud-brackets bg-ink-2/40 px-4 py-3"
            >
              <p className="font-mono text-[10px] tracking-wide text-muted uppercase">
                {item.kind.replace("_", " ")}
              </p>
              <p className="mt-1 text-sm leading-6 text-paper">{item.text}</p>
              <div className="mt-3 flex gap-2">
                <button
                  type="button"
                  disabled={busy === item.id}
                  onClick={() => void act("accept", item.id)}
                  className="rounded-sm bg-moss/20 px-3 py-1.5 font-mono text-[11px] text-moss disabled:opacity-40"
                >
                  Accept
                </button>
                <button
                  type="button"
                  disabled={busy === item.id}
                  onClick={() => void act("reject", item.id)}
                  className="rounded-sm border border-line px-3 py-1.5 font-mono text-[11px] text-muted disabled:opacity-40"
                >
                  Reject
                </button>
              </div>
            </li>
          ))
        )}
      </ul>
    </section>
  )
}
