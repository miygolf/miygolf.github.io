// The app's modules import each other without file endings (Vite style), so bundle one for Node first.
import { build } from 'vite'
import { mkdirSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
export async function load(entry) {
  const name = entry.replace(/\W+/g, '_')
  // Test files run at the same time, so each one has its own folder.
  const outDir = join(root, 'tests/.gen', basename(process.argv[1] ?? 'run', '.mjs'), name)
  mkdirSync(outDir, { recursive: true })
  await build({ root, configFile: false, logLevel: 'error', ssr: { noExternal: true }, build: { ssr: join(root, entry), outDir, emptyOutDir: true, rollupOptions: { output: { entryFileNames: 'm.mjs' } } } })
  return import(pathToFileURL(join(outDir, 'm.mjs')).href)
}
