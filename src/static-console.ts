import { createServer } from "node:http"
import { serveConsole, selftestStaticFiles } from "./static-files.ts"
import { handleHandoffRequest } from "./handoff-server.ts"

export { serveConsole } from "./static-files.ts"
export function selftestStaticConsole() {
  return selftestStaticFiles()
}

export function createConsoleServer(dist: string) {
  return createServer((req, res) => {
    void handleHandoffRequest(req, res, { proxy: false, dist }).then((handled) => {
      if (handled) return
      if (serveConsole(dist, req, res)) return
      res.statusCode = 404
      res.end("not found")
    })
  })
}

export function listenConsole(dist: string, host: string, port: number) {
  const server = createConsoleServer(dist)
  return new Promise<typeof server>((resolve, reject) => {
    server.once("error", reject)
    server.listen(port, host, () => resolve(server))
  })
}
