/* Puts the list of app files, and a version made from their content, into sw.js. The body tracking files are cached separately on first use. */
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
const dir = process.argv[2], walk = d => readdirSync(d).flatMap(f => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p] })
const files = walk(dir).map(p => p.slice(dir.length).replace(/^\/+/, '')).filter(f => !/^vendor\/|^sw\.js$|share\.png$|vietnamese/.test(f)).sort(), h = createHash('sha256')
for (const f of files) h.update(f).update(readFileSync(join(dir, f)))
h.update(readFileSync(join(dir, 'sw.js')))
const list = ['./', ...files.filter(f => f !== 'index.html')], v = h.digest('hex').slice(0, 12)
writeFileSync(join(dir, 'sw.js'), readFileSync(join(dir, 'sw.js'), 'utf8').replace('__VERSION__', v).replace('/*__FILES__*/', list.map(f => JSON.stringify(f)).join(',')))
console.log(`sw.js ${v}: ${list.length} files`)
