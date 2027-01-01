import { loadDotEnv } from "./load-env.ts"
import { consolePort, openInBrowser, settingsPageUrl } from "./desktop.ts"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, "..")
loadDotEnv(root)

const port = consolePort()
const url = settingsPageUrl(port)

async function waitForConsole() {
  for (let i = 0; i < 20; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/handoff/settings`, {
        signal: AbortSignal.timeout(800),
      })
      if (res.ok) return true
    } catch {
      /* not up yet */
    }
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
  return false
}

const up = await waitForConsole()
if (!up) {
  console.log(`Console is not on http://127.0.0.1:${port}. Start it with ./deploy, then rerun ./settings.`)
}

console.log(`Opening ${url}`)
const hit = openInBrowser(url)
if (hit.error) {
  console.error(hit.error.message)
  process.exit(1)
}
