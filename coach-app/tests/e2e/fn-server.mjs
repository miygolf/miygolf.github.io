/* Runs the real swing-insight Edge Function in Node, with a stand-in for the Anthropic API that records what it was sent. */
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { Readable } from 'node:stream'
const [, , env, port, sdkDir] = process.argv, E = Object.fromEntries(fs.readFileSync(env, 'utf8').trim().split('\n').map(l => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]))
let mode = 'ok', seen = [], handler
http.createServer((q, r) => {
  if (q.url.startsWith('/_mode/')) { mode = q.url.slice(7); return r.end('ok') }
  if (q.url === '/_seen') return r.end(JSON.stringify(seen))
  let b = ''; q.on('data', d => { b += d }); q.on('end', () => {
    const j = JSON.parse(b); seen.push({ url: q.url, beta: q.headers['anthropic-beta'], model: j.model, effort: j.output_config.effort, fallbacks: j.fallbacks, images: j.messages[0].content.filter(c => c.type === 'image').length, text: j.messages[0].content.at(-1).text, schema: j.output_config.format.type })
    r.setHeader('content-type', 'application/json')
    if (mode === '401') { r.statusCode = 401; return r.end(JSON.stringify({ type: 'error', error: { type: 'authentication_error', message: 'bad key' } })) }
    const out = { summary: 'The hips stay behind the ball. The pictures agree with the readings.', agrees: 'yes', notes: [{ position: 'impact', seen: 'Your hips are over the back foot.', matters: 'The club can reach the ground early.', sure: 'medium' }], limits: 'Still pictures cannot show the ball flight.' }
    r.end(JSON.stringify({ id: 'msg_1', type: 'message', role: 'assistant', model: j.model, stop_reason: mode === 'refusal' ? 'refusal' : 'end_turn', stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 }, content: mode === 'refusal' ? [] : [{ type: 'text', text: JSON.stringify(out) }] }))
  })
}).listen(+port + 1, '127.0.0.1')
globalThis.Deno = { serve: f => { handler = f }, env: { get: k => ({ SUPABASE_URL: E.NEXT_PUBLIC_SUPABASE_URL, SUPABASE_ANON_KEY: E.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, SUPABASE_SERVICE_ROLE_KEY: E.SUPABASE_SECRET_KEY, ANTHROPIC_API_KEY: 'test-key' })[k] } }
process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${+port + 1}`
const src = fs.readFileSync(new URL('../../supabase/functions/swing-insight/index.ts', import.meta.url), 'utf8').replace(/'npm:((?:@[^/]+\/)?[^@/']+)@[^/']+/g, "'$1"), f = path.join(sdkDir, 'fn.run.ts')
fs.writeFileSync(f, src); await import(pathToFileURL(f))
http.createServer(async (q, r) => {
  const a = await handler(new Request('http://x' + q.url, { method: q.method, headers: q.headers, body: q.method === 'POST' ? Readable.toWeb(q) : undefined, duplex: 'half' }))
  r.writeHead(a.status, Object.fromEntries(a.headers)); r.end(Buffer.from(await a.arrayBuffer()))
}).listen(+port, '127.0.0.1', () => console.log('function on', port))
