// Bundles wear/brain (the phone's own rules and sync) into one file for the Wear OS app.
// Usage: node scripts/build-wear.mjs [out file]. SUPABASE_URL and SUPABASE_KEY replace the live project for tests.
import { build, loadEnv } from 'vite'
import { dirname, join, basename } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const brain = join(root, 'wear/brain')
export async function buildBrain(out, url, key) {
  const env = loadEnv('production', root)
  await build({
    root, configFile: false, logLevel: 'error', publicDir: false,
    define: { __SUPABASE_URL__: JSON.stringify(url ?? env.VITE_SUPABASE_URL), __SUPABASE_KEY__: JSON.stringify(key ?? env.VITE_SUPABASE_ANON_KEY) },
    resolve: { alias: [{ find: /^dexie$/, replacement: join(brain, 'dexie.ts') }, { find: /^\.\/supabase$/, replacement: join(brain, 'supabase.ts') }] },
    build: { target: 'es2022', outDir: dirname(out), emptyOutDir: false, modulePreload: false, lib: { entry: join(brain, 'brain.ts'), formats: ['iife'], name: 'NG', fileName: () => basename(out) } },
  })
}
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const out = process.argv[2] ?? join(root, 'wear/app/src/main/assets/brain.js')
  await buildBrain(out, process.env.SUPABASE_URL, process.env.SUPABASE_KEY)
  console.log('wrote', out)
}
