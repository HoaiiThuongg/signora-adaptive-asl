import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

const studyPosts = new Set([
  '/api/v1/study/resume', '/api/v1/study/enroll', '/api/v1/study/start',
  '/api/v1/study/attempt', '/api/v1/study/skip', '/api/v1/study/survey', '/api/v1/study/questionnaire',
  '/ml/api/v1/ai/feedback', '/ml/api/v1/ai/words/feedback',
  '/ml/api/v1/ai/predict/attempt', '/ml/api/v1/ai/predict/word',
])
const studyReads = [
  /^\/api\/v1\/versions(?:\/\d+\/lessons)?$/,
  /^\/api\/v1\/lessons\/\d+$/,
  /^\/ml\/api\/v1\/ai\/words\/(?:capabilities|reference\/[a-z0-9_-]+)$/i,
  /^\/ml\/health$/,
]
const publicPages = /^\/(?:trai-nghiem|thu-nghiem|on-tap|game|hoc(?:\/(?:static|dynamic)(?:\/[a-z0-9-]+)?)?)?\/?$/

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const localServer = {
    port: 5174,
    strictPort: true,
    proxy: {
      '/api/v1': {
        target: env.SIGNORA_BACKEND_URL || 'http://127.0.0.1:8002',
        changeOrigin: true,
      },
      '/ml': {
        target: env.SIGNORA_AI_URL || 'http://127.0.0.1:8001',
        changeOrigin: true,
        rewrite: (path: string) => path.replace(/^\/ml/, ''),
      },
    },
  }

  return {
    plugins: [
      react(),
      tailwindcss(),
      mode === 'study-public' && {
        name: 'study-public-preview',
        configurePreviewServer(server) {
          // Apply before the proxy and SPA fallback. The dev server remains local.
          server.middlewares.use((request, response, next) => {
            const path = (request.url ?? '').split('?', 1)[0]
            const isRead = request.method === 'GET' || request.method === 'HEAD'
            if (
              (request.method === 'POST' && studyPosts.has(path)) ||
              (isRead && (
                studyReads.some((pattern) => pattern.test(path)) ||
                publicPages.test(path) ||
                /^\/(?:assets|images|videos)\/[\w./-]+$/.test(path) && !path.split('/').some((part) => part === '..' || part === '.')
              ))
            ) {
              if (path.startsWith('/api/v1/') || path.startsWith('/ml/')) response.setHeader('Cache-Control', 'no-store')
              next()
              return
            }
            response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Not found')
          })
        },
      },
    ],
    server: localServer,
    preview: localServer,
  }
})
