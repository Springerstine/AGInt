/**
 * Local embeddings for archival recall. Prefers a decision kernel/ModernBERT CPU embed
 * endpoint; falls back to a deterministic hashed bag-of-words vector so recall
 * works fully offline with zero extra dependencies.
 */

const DIM = 256

function tokenize(text: string): string[] {
  return (text.toLowerCase().match(/[a-z0-9]+/g) ?? []).filter((t) => t.length > 1)
}

/** Deterministic hashed bag-of-words embedding — cheap, offline, good enough for recall. */
export function hashEmbed(text: string, dim = DIM): number[] {
  const vec = new Array(dim).fill(0)
  for (const token of tokenize(text)) {
    let h = 2166136261
    for (let i = 0; i < token.length; i++) {
      h ^= token.charCodeAt(i)
      h = Math.imul(h, 16777619)
    }
    const idx = Math.abs(h) % dim
    vec[idx] += 1
  }
  return normalize(vec)
}

function normalize(vec: number[]): number[] {
  let norm = 0
  for (const v of vec) norm += v * v
  norm = Math.sqrt(norm)
  if (norm === 0) return vec
  return vec.map((v) => v / norm)
}

export function cosineSimilarity(a: number[], b: number[]): number {
  const n = Math.min(a.length, b.length)
  let dot = 0
  for (let i = 0; i < n; i++) dot += a[i]! * b[i]!
  return dot
}

function kernelBase(): string {
  return (
    process.env.KERNEL_URL?.replace(/\/$/, "") ||
    process.env.LOCAL_CLASSIFIER_URL?.replace(/\/$/, "") ||
    "http://127.0.0.1:18081"
  )
}

/** Try the decision kernel embed endpoint; fall back to the offline hash embedding on any failure. */
export async function embed(text: string): Promise<number[]> {
  if (process.env.AGINT_MEMORY_EMBED === "hash") return hashEmbed(text)
  try {
    const res = await fetch(`${kernelBase()}/embed`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ input: text }),
      signal: AbortSignal.timeout(1500),
    })
    if (res.ok) {
      const data = (await res.json()) as { embedding?: number[]; data?: { embedding: number[] }[] }
      const vector = data.embedding ?? data.data?.[0]?.embedding
      if (Array.isArray(vector) && vector.length) return normalize(vector)
    }
  } catch {
    /* offline fallback */
  }
  return hashEmbed(text)
}
