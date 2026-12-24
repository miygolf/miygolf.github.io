import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

/* npm run build:pages → miygolf.github.io/coach/. The address bar uses # routes, so no server rules are needed. */
export default defineConfig(({ mode, command }) => {
  const pages = mode === 'pages', env = process.env.VITE_SUPABASE_URL
  const cloud = (pages ? 'https://apbtqdqjlilaixybodiv.supabase.co' : env) ?? ''
  const csp = ["default-src 'self'", "script-src 'self' 'wasm-unsafe-eval'", `connect-src 'self' ${cloud}`.trim(), "img-src 'self' blob: data:", "media-src 'self' blob:", "font-src 'self'", "style-src 'self' 'unsafe-inline'", "worker-src 'self'", "object-src 'none'", "base-uri 'none'", "form-action 'none'"].join('; ')
  return {
    base: pages ? '/coach/' : './',
    build: { outDir: pages ? '../coach' : 'dist', emptyOutDir: true, target: 'es2022' },
    plugins: [react(), tailwindcss(), { name: 'csp', transformIndexHtml: (h: string) => command === 'build' ? h.replace('<!--csp-->', `<meta http-equiv="Content-Security-Policy" content="${csp}">`) : h }],
  }
})
