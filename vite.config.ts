import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { defineConfig, type Plugin } from 'vite'
import { handleHandoffRequest } from './src/handoff-server.ts'

function kernelHandoff(): Plugin {
  const attach = (middlewares: {
    use: (fn: (req: IncomingMessage, res: ServerResponse, next: () => void) => void) => void
  }) => {
    middlewares.use((req, res, next) => {
      const path = req.url?.split('?')[0] ?? ''
      const hubApi =
        path.startsWith('/handoff') ||
        path.startsWith('/v1/') ||
        path === '/completion' ||
        path === '/health'
      if (!hubApi) {
        next()
        return
      }
      void handleHandoffRequest(req, res).then((handled) => {
        if (!handled) next()
      })
    })
  }

  return {
    name: 'kernel-bonsai-handoff',
    configureServer(server) {
      attach(server.middlewares)
    },
    configurePreviewServer(server) {
      attach(server.middlewares)
    },
  }
}

export default defineConfig({
  plugins: [react(), tailwindcss(), kernelHandoff()],
  server: {
    host: '127.0.0.1',
    port: 43173,
    strictPort: true,
    watch: {
      ignored: ['**/.env', '**/.env.*', '**/agint.machine.json', '**/logs/**'],
    },
  },
  preview: {
    host: '127.0.0.1',
    port: 43173,
    strictPort: true,
  },
})
